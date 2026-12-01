import { expect, test, vi } from 'vitest'
vi.mock('siyuan', () => ({}))
import { forwardProxy } from '@/api'

test('surfaces the kernel error message instead of returning it as a payload', async () => {
  const msg = 'forward request failed: Get "https://vip.745201.xyz/state?account=1": read tcp 10.168.2.230:63219->104.21.0.216:443: wsarecv: An existing connection was forcibly closed by the remote host.'
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 0, data: { code: 8, data: null, msg } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })))

  await expect(forwardProxy('https://vip.745201.xyz/state?account=1')).rejects.toThrow(/wsarecv/)
  vi.unstubAllGlobals()
})

test('returns the proxied body on success', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 0, data: { status: 200, body: '{"ok":true}', headers: {} } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })))

  await expect(forwardProxy('https://vip.745201.xyz/state?account=1')).resolves.toMatchObject({ status: 200 })
  vi.unstubAllGlobals()
})
