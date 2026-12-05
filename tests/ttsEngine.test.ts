import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hashSecMsGecV2 } from '../src/services/edgeTTSAuth'

const require = createRequire(import.meta.url)
const token = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
const sha256 = (message: Uint8Array) => createHash('sha256').update(message).digest()
const dom = new JSDOM('')

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('Edge TTS v2 authentication', () => {
  // Reference vectors from MsEdgeTTS hashSecMsGecV2, including a five-minute boundary.
  it.each([
    [0, '52BC7A17B50DFEC9-28C4394775C8751CD2F6859C030C06DB1489ACAB3B3A7651831FC26895177ED6'],
    [1796468399999, 'A4D710BD7B22FB60-A882E0CD9A70BCB4D481D873E2415214EC4F7AB156E17E473FAA49D8DB3F147D'],
    [1796468400000, '5D8C5CB383027BAE-370163064FECC037C15107821B8D665656BCE204D1B032208CBB48475F65CB77'],
    [1796468699999, '5D8C5CB383027BAE-370163064FECC037C15107821B8D665656BCE204D1B032208CBB48475F65CB77'],
    [1796468700000, 'C8CADDE0D4E91EDA-9502F754C4770D74664CB35C7054C06B49D093E7E78A941C63BCFBED7812BDC2'],
  ])('matches the reference token at %i ms', (now, expected) => {
    const seconds = BigInt(Math.floor(Number(now) / 1000)) + 11644473600n
    const ticks = (seconds - seconds % 300n) * 10000000n
    expect(hashSecMsGecV2(`${ticks}${token}`, sha256)).toBe(expected)
  })
})

async function createEngine() {
  const socket = Object.assign(new EventEmitter(), {
    destroyed: false,
    writable: true,
    write: vi.fn(),
    end: vi.fn(),
  })
  const connect = vi.fn((_options, onConnect) => {
    queueMicrotask(onConnect)
    return socket
  })
  vi.stubGlobal('window', { require: (id: string) => id === 'tls' ? { connect } : require(id) })
  vi.stubGlobal('document', dom.window.document)
  vi.stubGlobal('DOMParser', dom.window.DOMParser)
  vi.stubGlobal('XMLSerializer', dom.window.XMLSerializer)
  const { EdgeTTSCore } = await import('../src/services/TTSEngine')
  const engine = new EdgeTTSCore()
  engine.setVoice('zh-CN-YunjianNeural')
  return { engine, socket, connect }
}

function serverFrame(opcode: number, payload: Buffer) {
  const header = Buffer.alloc(payload.length < 126 ? 2 : 4)
  header[0] = 0x80 | opcode
  header[1] = payload.length < 126 ? payload.length : 126
  if (payload.length >= 126) header.writeUInt16BE(payload.length, 2)
  return Buffer.concat([header, payload])
}

describe('Edge TTS WebSocket synthesis', () => {
  it('sends a v2 token and returns audio after a successful split handshake', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1796468400000)
    const { engine, socket } = await createEngine()
    const pending = engine.toStream('朗读连接测试。')
    await Promise.resolve()
    const handshake = socket.write.mock.calls[0][0] as string
    const url = new URL(handshake.split(' ')[1], 'https://speech.platform.bing.com')
    expect(url.searchParams.get('Sec-MS-GEC-Version')).toBe('2-143.0.3650.75')
    expect(url.searchParams.get('Sec-MS-GEC')).toBe('5D8C5CB383027BAE-370163064FECC037C15107821B8D665656BCE204D1B032208CBB48475F65CB77')
    expect(url.searchParams.get('TrustedClientToken')).toBe(token)
    expect(url.pathname).toBe('/consumer/speech/synthesize/readaloud/edge/v1')

    socket.emit('data', Buffer.from('HTTP/1.1 101 Switching Protocols\r\n'))
    expect(socket.write).toHaveBeenCalledTimes(1)
    socket.emit('data', Buffer.from('\r\n'))
    expect(socket.write).toHaveBeenCalledTimes(3) // handshake, config, SSML
    const audio = Buffer.from([0xFF, 0xF3, 0x44, 0xC4])
    const audioHeaders = Buffer.from('Path:audio\r\n')
    const length = Buffer.alloc(2)
    length.writeUInt16BE(audioHeaders.length)
    socket.emit('data', Buffer.concat([
      serverFrame(2, Buffer.concat([length, audioHeaders, audio])),
      serverFrame(1, Buffer.from('Path:turn.end\r\n\r\n')),
    ]))
    await expect(pending).resolves.toEqual(audio)
  })

  it('rejects a refused handshake promptly with the server status', async () => {
    const { engine, socket } = await createEngine()
    const pending = engine.toStream('朗读连接测试。')
    const rejection = expect(pending).rejects.toThrow('Unexpected server response: HTTP/1.1 403 Forbidden')
    await Promise.resolve()
    socket.emit('data', Buffer.from('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'))
    await rejection
    expect(socket.end).toHaveBeenCalledOnce()
  })

  it('keeps system voice discovery usable without the Node runtime', async () => {
    vi.stubGlobal('window', { speechSynthesis: { getVoices: () => [{ name: '本地中文', lang: 'zh-CN' }] } })
    const { loadLocalVoices } = await import('../src/services/TTSEngine')
    await expect(loadLocalVoices()).resolves.toEqual([
      { name: '本地中文', displayName: '本地中文', locale: 'zh-CN', gender: 'Female', isLocal: true },
    ])
  })
})
