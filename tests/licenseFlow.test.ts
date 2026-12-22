import { beforeEach, describe, expect, test, vi } from 'vitest'
vi.mock('siyuan', () => ({ showMessage: vi.fn() }))
vi.mock('@/core/storage', () => ({ storageEngine: { readState: vi.fn(), read: vi.fn(), transact: vi.fn() } }))
vi.mock('@/api', () => ({ forwardProxy: vi.fn() }))
import { LicenseManager, verifyLicenseToken } from '@/core/license'
import { storageEngine } from '@/core/storage'
import { forwardProxy } from '@/api'

const toBase64Url = (bytes: Uint8Array) => {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function createTestSigner() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const sign = async (payload: Record<string, unknown>) => {
    const data = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)))
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(data)))
    return `${data}.${toBase64Url(sig)}`
  }
  return { pubJwk, sign }
}

beforeEach(() => {
  vi.clearAllMocks()
  LicenseManager.resetInternalState()
})

describe('ECDSA P-256 license token verification', () => {
  test('accepts a validly signed sireader token for the matching account', async () => {
    const { pubJwk, sign } = await createTestSigner()
    const now = Date.now()
    const token = await sign({ sub: 'user-1', name: 'Reader', prod: 'sireader', plan: 'annual', act: now - 1000, exp: now + 86400000, iat: now })
    const info = await verifyLicenseToken(token, 'user-1', pubJwk, now)
    expect(info).toMatchObject({ userId: 'user-1', userName: 'Reader', type: 'annual' })
  })

  test('rejects tampered payload (e.g. changing plan to lifetime)', async () => {
    const { pubJwk, sign } = await createTestSigner()
    const now = Date.now()
    const token = await sign({ sub: 'user-1', name: 'Reader', prod: 'sireader', plan: 'free', act: 0, exp: 0, iat: now })
    const [, sig] = token.split('.')
    const forgedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify({ sub: 'user-1', name: 'Reader', prod: 'sireader', plan: 'lifetime', act: 0, exp: 0, iat: now })))
    expect(await verifyLicenseToken(`${forgedPayload}.${sig}`, 'user-1', pubJwk, now)).toBeNull()
  })

  test('rejects token copied from another account or another product', async () => {
    const { pubJwk, sign } = await createTestSigner()
    const now = Date.now()
    const otherUser = await sign({ sub: 'user-2', name: 'Other', prod: 'sireader', plan: 'lifetime', act: 0, exp: 0, iat: now })
    const otherProd = await sign({ sub: 'user-1', name: 'Reader', prod: 'simedia', plan: 'lifetime', act: 0, exp: 0, iat: now })
    expect(await verifyLicenseToken(otherUser, 'user-1', pubJwk, now)).toBeNull()
    expect(await verifyLicenseToken(otherProd, 'user-1', pubJwk, now)).toBeNull()
  })

  test('rejects future-dated iat and enforces offline grace limit', async () => {
    const { pubJwk, sign } = await createTestSigner()
    const now = Date.now()
    const futureToken = await sign({ sub: 'user-1', name: 'Reader', prod: 'sireader', plan: 'lifetime', act: 0, exp: 0, iat: now + 10 * 60_000 })
    expect(await verifyLicenseToken(futureToken, 'user-1', pubJwk, now)).toBeNull()

    const staleToken = await sign({ sub: 'user-1', name: 'Reader', prod: 'sireader', plan: 'lifetime', act: 0, exp: 0, iat: now - 15 * 86400000 })
    const staleInfo = await verifyLicenseToken(staleToken, 'user-1', pubJwk, now)
    expect(staleInfo).not.toBeNull()
    expect(LicenseManager.isUsable(staleInfo!, now)).toBe(false)
    expect(LicenseManager.can('quick-mark', staleInfo, now)).toBe(false)
  })
})

describe('concurrent license checks', () => {
  test('deduplicates concurrent in-flight getLicense calls', async () => {
    vi.spyOn(LicenseManager, 'getUser').mockResolvedValue({ userId: 'test', userName: 'Test' })
    vi.mocked(storageEngine.readState).mockResolvedValue({ found: false, value: null })
    vi.mocked(forwardProxy).mockResolvedValue({ status: 200, body: { binding: null, memberships: [] } } as any)
    await Promise.all([LicenseManager.getLicense(), LicenseManager.getLicense(), LicenseManager.getLicense()])
    expect(storageEngine.readState).toHaveBeenCalledTimes(1)
    expect(forwardProxy).toHaveBeenCalledTimes(1)
  })
})
