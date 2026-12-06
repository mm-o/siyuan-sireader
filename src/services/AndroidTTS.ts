import type { TTSVoice } from './TTSEngine'
import { androidProviderOf, androidVoiceEntry } from './androidVoiceCatalog'

/** 「思阅朗读桥」伴生 App 的默认地址：只在本机回环，不会出网 */
export const ANDROID_TTS_DEFAULT_BASE = 'http://127.0.0.1:18606'
/** 设置里存的声音名前缀，保证与 Edge 声音、离线模型互不冲突 */
export const ANDROID_VOICE_PREFIX = 'android:'

const CACHE_TTL = 60 * 1000
const VOICE_TIMEOUT = 12000
const SYNTH_TIMEOUT = 90000

export interface AndroidVoiceInfo {
  name: string
  locale: string
  localeLabel: string
  network: boolean
  notInstalled: boolean
}

export interface AndroidEngineInfo {
  name: string
  label: string
  isDefault: boolean
  ok: boolean
  defaultVoice?: string
  voices: AndroidVoiceInfo[]
}

export interface AndroidBridgeStatus {
  ok: boolean
  version?: string
  port?: number
  defaultEngine?: string
  defaultEngineLabel?: string
  error?: string
}

let voicesCache: { at: number; engines: AndroidEngineInfo[] } | null = null
let voicesTask: Promise<AndroidEngineInfo[]> | null = null

const normalizeBase = (base?: string) => {
  const trimmed = (base || ANDROID_TTS_DEFAULT_BASE).trim().replace(/\/+$/, '')
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(trimmed) ? trimmed : ANDROID_TTS_DEFAULT_BASE
}

/** 仅手机端有意义：朗读桥只在 Android WebView 里可用 */
export const isAndroidVoice = (name?: string) => !!name && name.startsWith(ANDROID_VOICE_PREFIX)

export const makeAndroidVoiceName = (engine: string, voice: string) =>
  `${ANDROID_VOICE_PREFIX}${encodeURIComponent(engine)}/${encodeURIComponent(voice)}`

export const androidVoiceOf = (name?: string) => {
  if (!isAndroidVoice(name)) return null
  const rest = (name as string).slice(ANDROID_VOICE_PREFIX.length)
  const slash = rest.lastIndexOf('/')
  if (slash < 0) return null
  try {
    return { engine: decodeURIComponent(rest.slice(0, slash)), voice: decodeURIComponent(rest.slice(slash + 1)) }
  } catch {
    return null
  }
}

const withTimeout = async (url: string, init: RequestInit, timeout: number): Promise<Response> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = setTimeout(() => controller?.abort(), timeout)
  try {
    return await fetch(url, controller ? { ...init, signal: controller.signal } : init)
  } catch (error) {
    if ((error as any)?.name === 'AbortError') throw new Error('本机朗读服务响应超时')
    throw new Error('连不上本机朗读服务，请确认「思阅朗读桥」已启动')
  } finally {
    clearTimeout(timer)
  }
}

const errorTextOf = async (res: Response) => {
  try {
    const data = await res.json()
    return data?.message || data?.error || `HTTP ${res.status}`
  } catch {
    return `HTTP ${res.status}`
  }
}

export async function probeAndroidTTS(base?: string): Promise<AndroidBridgeStatus> {
  const root = normalizeBase(base)
  try {
    const res = await withTimeout(`${root}/health`, { method: 'GET' }, 4000)
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const data = await res.json()
    return {
      ok: true,
      version: data?.version,
      port: data?.port,
      defaultEngine: data?.defaultEngine,
      defaultEngineLabel: data?.defaultEngineLabel
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function loadAndroidVoices(base?: string, options?: { refresh?: boolean }): Promise<AndroidEngineInfo[]> {
  const root = normalizeBase(base)
  if (!options?.refresh && voicesCache && Date.now() - voicesCache.at < CACHE_TTL) return voicesCache.engines
  if (voicesTask) return voicesTask
  voicesTask = (async () => {
    const res = await withTimeout(`${root}/voices`, { method: 'GET' }, VOICE_TIMEOUT)
    if (!res.ok) throw new Error(await errorTextOf(res))
    const data = await res.json()
    const engines: AndroidEngineInfo[] = (data?.engines || []).map((engine: any) => ({
      name: String(engine?.name || ''),
      label: String(engine?.label || engine?.name || ''),
      isDefault: !!engine?.isDefault,
      ok: engine?.ok !== false,
      defaultVoice: engine?.defaultVoice ? String(engine.defaultVoice) : undefined,
      voices: (engine?.voices || []).map((voice: any) => ({
        name: String(voice?.name || ''),
        locale: String(voice?.locale || ''),
        localeLabel: String(voice?.localeLabel || ''),
        network: !!voice?.network,
        notInstalled: !!voice?.notInstalled
      }))
    }))
    voicesCache = { at: Date.now(), engines }
    return engines
  })().finally(() => voicesTask = null)
  return voicesTask
}

/** 把桥返回的引擎/发音人摊平成设置页可选的声音列表 */
export const flattenAndroidVoices = (engines: AndroidEngineInfo[]): TTSVoice[] => {
  const list: TTSVoice[] = []
  for (const engine of engines) {
    if (!engine.ok) continue
    const usable = engine.voices.filter(voice => !voice.notInstalled)
    for (const voice of usable.length ? usable : [{ name: '', locale: '', localeLabel: '', network: false, notInstalled: false }]) {
      const name = voice.name || engine.defaultVoice || ''
      if (!name) continue
      const meta = androidVoiceEntry(name, voice.localeLabel)
      list.push({
        name: makeAndroidVoiceName(engine.name, name),
        displayName: meta.label,
        locale: voice.locale,
        gender: meta.gender === 2 ? 'Female' : meta.gender === 1 ? 'Male' : 'Female',
        isAndroid: true,
        provider: androidProviderOf(name, engine.label),
        desc: meta.desc
      })
    }
  }
  return list
}

export async function synthesizeAndroid(
  text: string,
  voiceName: string,
  options?: { rate?: number; pitch?: number; base?: string }
): Promise<ArrayBuffer> {
  const target = androidVoiceOf(voiceName)
  if (!target) throw new Error('不是本机系统 TTS 声音')
  const root = normalizeBase(options?.base)
  const params = new URLSearchParams()
  params.set('engine', target.engine)
  params.set('voice', target.voice)
  params.set('rate', String(options?.rate ?? 1))
  params.set('pitch', String(options?.pitch ?? 1))
  const res = await withTimeout(`${root}/tts?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: text
  }, SYNTH_TIMEOUT)
  if (!res.ok) throw new Error(await errorTextOf(res))
  const audio = await res.arrayBuffer()
  if (!audio.byteLength) throw new Error('本机朗读服务没有返回音频')
  return audio
}

export const clearAndroidVoiceCache = () => {
  voicesCache = null
}
