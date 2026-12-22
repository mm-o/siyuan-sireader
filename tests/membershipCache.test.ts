import { beforeEach, expect, test, vi } from 'vitest'
vi.mock('siyuan', () => ({ showMessage: vi.fn() }))
vi.mock('@/core/storage', () => ({ storageEngine: { readState: vi.fn(), read: vi.fn(), transact: vi.fn() } }))
vi.mock('@/api', () => ({ forwardProxy: vi.fn() }))
import * as licenseMod from '@/core/license'
import { LicenseManager } from '@/core/license'
import { storageEngine } from '@/core/storage'
import { forwardProxy } from '@/api'

const mockVerified = (overrides: Partial<licenseMod.LicenseInfo> = {}): licenseMod.LicenseInfo => ({
  userId: 'account-1',
  userName: 'Reader',
  type: 'annual',
  activatedAt: 1,
  expiresAt: Date.now() + 86400000,
  lastVerifiedAt: Date.now() - 8 * 86400000,
  token: 'signed.token',
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  LicenseManager.resetInternalState()
})

test('rejects tampered unsigned local license JSON and re-syncs from server', async () => {
  vi.spyOn(LicenseManager, 'getUser').mockResolvedValue({ userId: 'account-1', userName: 'Reader' })
  // Simulate a user hand-editing sireader_license to claim lifetime without a valid signature
  vi.mocked(storageEngine.readState).mockResolvedValue({
    found: true,
    value: { userId: 'account-1', type: 'lifetime', expiresAt: 0, lastVerifiedAt: Date.now() },
  })
  vi.mocked(forwardProxy).mockResolvedValue({ status: 200, body: { binding: null, memberships: [] } } as any)

  const result = await LicenseManager.getLicense()
  expect(result).toBeNull()
  expect(forwardProxy).toHaveBeenCalledTimes(1)
  expect(storageEngine.transact).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'sireader_license' }),
    [expect.objectContaining({ type: 'set', path: [], value: null })],
  )
})

test('keeps a still-valid cached membership within offline grace when the server is temporarily unavailable', async () => {
  const cached = mockVerified({ lastVerifiedAt: Date.now() - 8 * 86400000 })
  vi.spyOn(LicenseManager, 'getUser').mockResolvedValue({ userId: 'account-1', userName: 'Reader' })
  vi.spyOn(LicenseManager as any, 'loadStored').mockResolvedValue({ license: cached, reportedDay: '', invalid: false })
  vi.mocked(forwardProxy).mockRejectedValue(new Error('network unavailable'))

  const result = await LicenseManager.getLicense()
  expect(result).toMatchObject({ userId: 'account-1', type: 'annual' })
  expect(storageEngine.transact).not.toHaveBeenCalled()
})

test('caches bound free accounts within FREE_REFRESH_INTERVAL without hitting server repeatedly', async () => {
  const cachedFree = mockVerified({ type: 'free', expiresAt: 0, lastVerifiedAt: Date.now() - 60_000 })
  vi.spyOn(LicenseManager, 'getUser').mockResolvedValue({ userId: 'account-1', userName: 'Reader' })
  vi.spyOn(LicenseManager as any, 'loadStored').mockResolvedValue({ license: cachedFree, reportedDay: '', invalid: false })

  const result = await LicenseManager.getLicense()
  expect(result).toMatchObject({ userId: 'account-1', type: 'free' })
  expect(forwardProxy).not.toHaveBeenCalled()
})

test('clears stale cache when the server authoritatively returns unbound', async () => {
  const cached = mockVerified({ lastVerifiedAt: Date.now() - 8 * 86400000 })
  vi.spyOn(LicenseManager, 'getUser').mockResolvedValue({ userId: 'account-1', userName: 'Reader' })
  vi.spyOn(LicenseManager as any, 'loadStored').mockResolvedValue({ license: cached, reportedDay: '', invalid: false })
  vi.mocked(forwardProxy).mockResolvedValue({ status: 200, body: { binding: null, memberships: [] } } as any)

  const result = await LicenseManager.getLicense()
  expect(result).toBeNull()
  expect(storageEngine.transact).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'sireader_license' }),
    [expect.objectContaining({ type: 'set', path: [], value: null })],
  )
})
