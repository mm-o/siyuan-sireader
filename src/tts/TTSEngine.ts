// TTS 引擎层：轻量 Edge 神经语音 WebSocket 客户端 + 跨端本机/在线语音发现
import { t } from '@/i18n'

declare const window: any

const req = (id: string) => {
  try { return typeof window?.require === 'function' ? window.require(id) : null } catch { return null }
}
const cryptoMod = req('crypto')
const urlMod = req('url')
const netMod = req('net')
const tlsMod = req('tls')
const randomBytes = cryptoMod?.randomBytes
const createHash = cryptoMod?.createHash
const NodeURL = urlMod?.URL

const CHROMIUM_VERSION = '143.0.3650.75'
const TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
const WINDOWS_EPOCH = 11644473600n
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3'
const EDGE_WS_BASE = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1'
const VOICES_URL = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${TRUSTED_TOKEN}`
const CACHE_TTL = 24 * 60 * 60 * 1000

const ensureNodeEnv = () => {
  if (!randomBytes || !createHash || !NodeURL || !netMod || !tlsMod) {
    throw new Error(t('ttsEdgeUnsupported', '当前环境不支持在线 Edge 语音，请切换到系统本机语音或离线模型'))
  }
}

// Adapted from Migushthe2nd/MsEdgeTTS src/SecMsGec.ts (MIT). See THIRD_PARTY_NOTICES.md.
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.'
const SWAP_W1 = [0xEF0569FB, 0x76F50F34, 0xC3EFEA97] as const
const SWAP_W2 = [0xC31713DB, 0x1881CE3C, 0x35BD1EC9] as const
const MIX_W1 = [0xCF98B111, 0x87085B9F, 0x12CEB96D, 0x257E1D83] as const
const MIX_W2 = [0xA27416F5, 0xD38396FF, 0x7C932B89, 0xBFA49F69] as const
const swap16 = (v: number) => ((v << 16) | (v >>> 16)) >>> 0
const swapTerm = (w: number, k: number, m: readonly [number, number, number]) => {
  const p = Math.imul(swap16(Math.imul(w, k) + Math.imul(swap16(w), m[0])), m[1]) >>> 0
  return (Math.imul(swap16(p), m[2]) + p) >>> 0
}
const mixMul = (v: number, ms: readonly number[]) => ms.reduce((acc, m) => Math.imul(swap16(acc), m) >>> 0, v)
const hexUpper = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase()

export const hashSecMsGecV2 = (ticksAndToken: string, sha256: (msg: Uint8Array) => Uint8Array): string => {
  const msg = new TextEncoder().encode(EDGE_COPYRIGHT + ticksAndToken)
  const digest = sha256(msg)
  const dv = new DataView(digest.buffer, digest.byteOffset, digest.byteLength)
  const k1 = (dv.getUint32(0, true) | 1) >>> 0
  const k2 = (dv.getUint32(4, true) | 1) >>> 0
  const padded = new Uint8Array(Math.ceil(msg.length / 8) * 8)
  padded.set(msg)
  const words = new DataView(padded.buffer)
  let swapSum = 0, lastSwap = 0, mix = 0, mixSum = 0
  for (let i = 0; i < padded.length; i += 8) {
    const w1 = words.getUint32(i, true), w2 = words.getUint32(i + 4, true)
    const s1 = swapTerm(w1, k1, SWAP_W1)
    lastSwap = swapTerm(w2, k2, SWAP_W2)
    swapSum = (swapSum + s1 + lastSwap) >>> 0
    mix = mixMul(Math.imul(mix + w1, k1), MIX_W1)
    mixSum = (mixSum + mix) >>> 0
    mix = mixMul(Math.imul(mix + w2, k2), MIX_W2)
    mixSum = (mixSum + mix) >>> 0
  }
  const cs = new Uint8Array(8)
  const cv = new DataView(cs.buffer)
  cv.setUint32(0, lastSwap ^ mix, true)
  cv.setUint32(4, swapSum ^ mixSum, true)
  return `${hexUpper(cs)}-${hexUpper(digest)}`
}

const generateToken = () => {
  ensureNodeEnv()
  const ticks = BigInt(Math.floor(Date.now() / 1000 + Number(WINDOWS_EPOCH))) * 10000000n
  return hashSecMsGecV2(`${ticks - (ticks % 3000000000n)}${TRUSTED_TOKEN}`, msg => createHash('sha256').update(msg).digest())
}

const combineUrl = (url: string, connectionId = randomBytes(16).toString('hex')) =>
  `${url}?TrustedClientToken=${TRUSTED_TOKEN}&ConnectionId=${connectionId}&Sec-MS-GEC=${generateToken()}&Sec-MS-GEC-Version=2-${CHROMIUM_VERSION}`
const generateMuid = () => randomBytes(16).toString('hex').toUpperCase()

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

export const stripXml = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

/** Buffer / Uint8Array 转独立 ArrayBuffer */
export const toArrayBuffer = (buf: Buffer | Uint8Array): ArrayBuffer => {
  const ab = new ArrayBuffer(buf.byteLength)
  new Uint8Array(ab).set(buf)
  return ab
}

// ============ 轻量 Node TLS/TCP WebSocket 客户端（零第三方依赖） ============
class NodeWebSocket {
  private url: any
  private options: any
  private socket: any
  private buffer = Buffer.alloc(0)
  private handshakeDone = false
  private fragments: Buffer[] = []
  private fragmentOpcode = 0
  public readyState = 0
  public onopen?: () => void
  public onmessage?: (evt: { data: string | Buffer }) => void
  public onerror?: (err: Error) => void
  public onclose?: () => void

  constructor(url: string, options: any = {}) {
    ensureNodeEnv()
    this.url = new NodeURL(url)
    this.options = options
  }

  connect() {
    const isSecure = this.url.protocol === 'wss:'
    const port = this.url.port || (isSecure ? 443 : 80)
    const opts = { host: this.options.host || this.url.hostname, port, rejectUnauthorized: this.options.rejectUnauthorized !== false }
    this.socket = (isSecure ? tlsMod : netMod).connect(opts, () => this.sendHandshake())
    this.socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk])
      this.handshakeDone ? this.processFrames() : this.handleHandshake()
    })
    this.socket.on('close', () => {
      if (this.readyState === 3) return
      this.readyState = 3
      this.onclose?.()
    })
    this.socket.on('error', (err: any) => {
      this.readyState = 3
      if (err.code === 'ECONNRESET' || err.code === 'EPIPE') this.onclose?.()
      else this.onerror?.(err)
    })
  }

  send(data: string | Buffer) {
    if (this.readyState !== 1) throw new Error('WebSocket is not open')
    this.writeFrame(typeof data === 'string' ? 0x1 : 0x2, typeof data === 'string' ? Buffer.from(data, 'utf8') : data)
  }

  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.fragments = []
    this.fragmentOpcode = 0
    try {
      const payload = Buffer.alloc(2)
      payload.writeUInt16BE(1000, 0)
      this.writeFrame(0x8, payload)
      this.socket?.end?.()
    } catch {}
  }

  private sendHandshake() {
    const key = randomBytes(16).toString('base64')
    const port = this.url.port || (this.url.protocol === 'wss:' ? 443 : 80)
    const headers = [
      `GET ${this.url.pathname}${this.url.search} HTTP/1.1`,
      `Host: ${this.url.hostname}:${port}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
    ]
    if (this.options.origin) headers.push(`Origin: ${this.options.origin}`)
    for (const [k, v] of Object.entries(this.options.headers || {})) {
      if (k.toLowerCase() !== 'origin') headers.push(`${k}: ${v}`)
    }
    this.socket.write(headers.join('\r\n') + '\r\n\r\n')
  }

  private handleHandshake() {
    const idx = this.buffer.indexOf('\r\n\r\n')
    if (idx === -1) return
    const firstLine = this.buffer.subarray(0, idx).toString().split('\r\n')[0] || ''
    this.buffer = this.buffer.subarray(idx + 4)
    if (!firstLine.includes('101')) {
      this.onerror?.(new Error(`Unexpected server response: ${firstLine}`))
      this.socket.end()
      return
    }
    this.handshakeDone = true
    this.readyState = 1
    this.onopen?.()
    if (this.buffer.length) this.processFrames()
  }

  private writeFrame(opcode: number, payload: Buffer) {
    if (!this.socket || this.socket.destroyed || !this.socket.writable) return
    const len = payload.length
    let hdr = 6
    const lenByte = len < 126 ? len : len < 65536 ? (hdr += 2, 126) : (hdr += 8, 127)
    const frame = Buffer.alloc(hdr + len)
    frame[0] = 0x80 | opcode
    frame[1] = 0x80 | lenByte
    let off = 2
    if (lenByte === 126) { frame.writeUInt16BE(len, 2); off += 2 }
    else if (lenByte === 127) { frame.writeUInt32BE(0, 2); frame.writeUInt32BE(len, 6); off += 8 }
    const mask = randomBytes(4)
    mask.copy(frame, off)
    off += 4
    for (let i = 0; i < len; i++) frame[off + i] = payload[i] ^ mask[i & 3]
    this.socket.write(frame)
  }

  private processFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0], b1 = this.buffer[1]
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let len = b1 & 0x7f, hdr = 2
      if (len === 126) { if (this.buffer.length < 4) return; len = this.buffer.readUInt16BE(2); hdr += 2 }
      else if (len === 127) { if (this.buffer.length < 10) return; len = this.buffer.readUInt32BE(6); hdr += 8 }
      if (masked) hdr += 4
      if (this.buffer.length < hdr + len) return
      let payload = this.buffer.subarray(hdr, hdr + len)
      if (masked) {
        const mask = this.buffer.subarray(hdr - 4, hdr)
        const out = Buffer.alloc(payload.length)
        for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ mask[i & 3]
        payload = out
      }
      this.buffer = this.buffer.subarray(hdr + len)
      if (opcode === 0x0) {
        if (!this.fragmentOpcode) continue
        this.fragments.push(payload)
        if (fin) {
          const full = Buffer.concat(this.fragments)
          this.onmessage?.({ data: this.fragmentOpcode === 0x1 ? full.toString('utf8') : full })
          this.fragments = []
          this.fragmentOpcode = 0
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) { this.fragmentOpcode = opcode; this.fragments.push(payload) }
        else this.onmessage?.({ data: opcode === 0x1 ? payload.toString('utf8') : payload })
      } else if (opcode === 0x8) {
        this.readyState = 3
        this.onclose?.()
        this.socket.end()
      }
    }
  }
}

// ============ 跨端语音列表（系统本机：电脑 / 手机 / 鸿蒙 + 在线 Edge） ============
export interface TTSVoice {
  name: string
  displayName: string
  locale: string
  gender: 'Male' | 'Female'
  isLocal?: boolean
}

let voiceCache: { at: number; voices: TTSVoice[] } | null = null
let onlineVoiceTask: Promise<TTSVoice[]> | null = null

const readVoiceCache = () => {
  if (voiceCache) return voiceCache
  try { return (voiceCache = JSON.parse(localStorage.getItem('sireader:tts:voices') || 'null')) } catch { return null }
}
const writeVoiceCache = (voices: TTSVoice[]) => {
  voiceCache = { at: Date.now(), voices }
  try { localStorage.setItem('sireader:tts:voices', JSON.stringify(voiceCache)) } catch {}
}

export async function loadOnlineVoices(): Promise<TTSVoice[]> {
  const cached = readVoiceCache()
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.voices
  if (onlineVoiceTask) return onlineVoiceTask
  onlineVoiceTask = (async () => {
    try {
      const res = await fetch(VOICES_URL)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const voices: TTSVoice[] = data.map((v: any) => ({
        name: v.ShortName || v.Name,
        displayName: v.FriendlyName || v.DisplayName || v.ShortName,
        locale: v.Locale,
        gender: v.Gender === 'Male' ? 'Male' : 'Female',
        isLocal: false,
      }))
      const rank = (loc: string) =>
        /^zh-CN$/i.test(loc) ? 0
          : /^zh-/i.test(loc) ? 1
            : /^en-(US|GB)$/i.test(loc) ? 2
              : /^en-/i.test(loc) ? 3
                : /^(ja|ko)-/i.test(loc) ? 4
                  : 5
      voices.sort((a, b) => rank(a.locale) - rank(b.locale) || a.locale.localeCompare(b.locale))
      writeVoiceCache(voices)
      return voices
    } catch {
      return cached?.voices || []
    }
  })().finally(() => { onlineVoiceTask = null })
  return onlineVoiceTask
}

/** 识别电脑（Windows/macOS/Linux）与手机（Android/iOS/鸿蒙）系统自带语音，中文与本机语言优先 */
export async function loadLocalVoices(): Promise<TTSVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return []
  let raw = window.speechSynthesis.getVoices() as SpeechSynthesisVoice[]
  if (!raw.length) {
    raw = await new Promise<SpeechSynthesisVoice[]>(resolve => {
      const done = () => {
        window.speechSynthesis.removeEventListener('voiceschanged', onChanged)
        resolve(window.speechSynthesis.getVoices())
      }
      const onChanged = () => { if (window.speechSynthesis.getVoices().length) done() }
      window.speechSynthesis.addEventListener('voiceschanged', onChanged)
      setTimeout(done, 800)
    })
  }
  const seen = new Set<string>()
  const list: TTSVoice[] = []
  for (const v of raw) {
    if (!v?.name || seen.has(v.name)) continue
    seen.add(v.name)
    list.push({ name: v.name, displayName: v.name, locale: v.lang || '', gender: 'Female', isLocal: true })
  }
  const score = (v: TTSVoice) => (/^zh/i.test(v.locale) ? 0 : /^en/i.test(v.locale) ? 1 : 2)
  return list.sort((a, b) => score(a) - score(b))
}

// ============ Edge 神经语音核心（按请求隔离 Socket + 完整 rate & pitch 支持） ============
export class EdgeTTSCore {
  private sockets = new Set<NodeWebSocket>()
  private voice = ''

  setVoice(voice: string) { this.voice = voice }

  close() {
    for (const ws of this.sockets) ws.close()
    this.sockets.clear()
  }

  private buildSSML(input: string, rate = 1, pitch = 1) {
    const plain = stripXml(input)
    const lang = /([a-z]{2}-[A-Z]{2})/.exec(this.voice)?.[1] || 'zh-CN'
    const ratePct = `${rate >= 1 ? '+' : ''}${Math.round((rate - 1) * 100)}%`
    const pitchPct = `${pitch >= 1 ? '+' : ''}${Math.round((pitch - 1) * 50)}%`
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${xmlEscape(this.voice)}"><prosody rate="${ratePct}" pitch="${pitchPct}">${xmlEscape(plain)}</prosody></voice></speak>`
  }

  private createSocket(connectionId: string) {
    const major = CHROMIUM_VERSION.split('.')[0]
    return new NodeWebSocket(combineUrl(EDGE_WS_BASE, connectionId), {
      host: 'speech.platform.bing.com',
      origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      headers: {
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`,
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
        'Cookie': `muid=${generateMuid()};`,
      },
      rejectUnauthorized: false,
    })
  }

  toStream(text: string, rate = 1, pitch = 1): Promise<Buffer> {
    return this.sendSSML(this.buildSSML(text, rate, pitch))
  }

  toSSMLStream(ssml: string, rate = 1, pitch = 1): Promise<Buffer> {
    return this.sendSSML(this.buildSSML(ssml, rate, pitch))
  }

  private sendSSML(ssml: string): Promise<Buffer> {
    ensureNodeEnv()
    const id = randomBytes(16).toString('hex')
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      let settled = false
      const ws = this.createSocket(id)
      this.sockets.add(ws)

      const finish = (err?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.sockets.delete(ws)
        ws.close()
        err ? reject(err) : resolve(Buffer.concat(chunks))
      }
      const timer = setTimeout(() => finish(new Error('TTS timeout')), 45000)

      ws.onopen = () => {
        const ts = new Date().toString()
        ws.send(`Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\nX-Timestamp:${ts}\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":false,"wordBoundaryEnabled":false},"outputFormat":"${OUTPUT_FORMAT}"}}}}`)
        ws.send(`X-RequestId:${id}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\nX-Timestamp:${ts}\r\n\r\n${ssml}`)
      }
      ws.onmessage = ({ data }) => {
        if (typeof data === 'string') {
          if (/^Path:\s*turn\.end\b/im.test(data)) finish(chunks.length ? undefined : new Error('No audio'))
          return
        }
        if (data.length < 2) return
        const body = data.subarray(2 + data.readInt16BE(0))
        if (body.length) chunks.push(body)
      }
      ws.onerror = err => finish(err instanceof Error ? err : new Error('WebSocket error'))
      ws.onclose = () => { if (!settled) finish(chunks.length ? undefined : new Error('No audio')) }
      ws.connect()
    })
  }
}

// ============ 自定义神经 TTS（OpenAI /v1/audio/speech 兼容：本地或云端） ============
export { parseCustomTTSVoices, type CustomTTSConfig } from './offlineTTSModels'
import type { CustomTTSConfig } from './offlineTTSModels'

export const customVoiceId = (voice: string) => (voice.startsWith('custom:') ? voice.slice(7) : null)

export const resolveCustomSpeechUrl = (baseUrl: string) => {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (!trimmed) throw new Error(t('ttsCustomBaseUrlRequired', '请先在设置中填写自定义神经 TTS 接口地址'))
  if (/\/audio\/speech$/i.test(trimmed)) return trimmed
  if (/\/v\d+$/i.test(trimmed)) return `${trimmed}/audio/speech`
  return `${trimmed}/v1/audio/speech`
}

export async function synthesizeCustomTTS(
  custom: CustomTTSConfig | undefined,
  text: string,
  rate = 1,
  voiceName?: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const url = resolveCustomSpeechUrl(custom?.baseUrl || '')
  const voice = voiceName || custom?.voice?.split(/[,，\n]/)[0]?.trim() || 'alloy'
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (custom?.apiKey?.trim()) headers.Authorization = `Bearer ${custom.apiKey.trim()}`
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: custom?.model?.trim() || 'tts-1',
      input: stripXml(text),
      voice,
      speed: Math.min(4, Math.max(0.25, Number(rate) || 1)),
      response_format: 'mp3',
    }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(t('ttsCustomRequestFailed', '自定义 TTS 请求失败（HTTP {status}）', { status: res.status }) + (detail ? `: ${detail.slice(0, 120)}` : ''))
  }
  const buf = await res.arrayBuffer()
  if (!buf.byteLength) throw new Error(t('ttsCustomEmptyAudio', '自定义 TTS 返回空音频'))
  return buf
}
