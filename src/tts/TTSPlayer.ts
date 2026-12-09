import { ref } from 'vue'
import { showMessage } from 'siyuan'
import { TTS } from 'foliate-js/tts.js'
import { textWalker } from 'foliate-js/text-walker.js'
import { Overlayer } from 'foliate-js/overlayer.js'
import * as TTSEngine from './TTSEngine'
import { EdgeTTSCore, loadLocalVoices, toArrayBuffer } from './TTSEngine'
import { ttsNodeFilter } from '@/epub/helpers'
import * as OfflineTTS from './OfflineTTS'
import { offlineVoiceModel, type OfflineTTSModelManifest } from './offlineTTSModels'

declare const window: any
const BLOCK_SELECTOR = 'article,aside,blockquote,div,dl,dt,dd,figure,footer,form,h1,h2,h3,h4,h5,h6,header,li,main,ol,p,pre,section,tr'
const NOOP = () => {}

interface SentenceItem { text: string; range?: Range }
interface PreparedAudio { kind: 'encoded' | 'pcm'; encoded?: ArrayBuffer; pcm?: OfflineTTS.OfflineAudio }

let sharedAudioCtx: AudioContext | null = null
const getAudioContext = () => {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed' || !(sharedAudioCtx instanceof AudioContext)) {
    sharedAudioCtx = new AudioContext()
  }
  return sharedAudioCtx
}
const wakeAudioContext = () => { try { const c = getAudioContext(); if (c.state !== 'running') void c.resume?.() } catch {} }
const suspendAudioContext = () => { try { if (sharedAudioCtx?.state === 'running') void sharedAudioCtx.suspend?.() } catch {} }

const cleanText = (raw: string) => raw.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim()
const stripXmlText = (ssml: string) => {
  if (!ssml) return ''
  try {
    if (typeof DOMParser !== 'undefined') {
      const text = new DOMParser().parseFromString(ssml, 'application/xml').documentElement?.textContent
      if (text) return cleanText(text)
    }
  } catch {}
  return cleanText(ssml.replace(/<[^>]+>/g, ' '))
}
const splitForOffline = (text: string, maxLen = 64): string[] => {
  if (text.length <= maxLen) return [text]
  const chunks: string[] = []
  let buf = ''
  for (const part of text.split(/(?<=[。！？；：.!?;，,、])\s*/).filter(Boolean)) {
    if (buf && buf.length + part.length > maxLen) { chunks.push(buf); buf = part }
    else buf += part
  }
  if (buf) chunks.push(buf)
  return chunks.length ? chunks : [text]
}
const hasSpeechSynthesis = () => typeof window !== 'undefined' && Boolean(window.speechSynthesis)

export class EdgeTTSPlayer {
  private edge = new EdgeTTSCore()
  private offlineManager = new OfflineTTS.OfflineTTSManager()
  private foliateTTS: any
  private view: any
  private doc?: Document
  private renderer: any
  private startRange?: Range
  private config: any
  private stopped = false
  private paused = false
  private isLocal = false
  private currentSource: any = null
  private readonly highlightKey = 'sireader-tts-current'
  private highlightedOverlayer: any = null
  private offlineManifest: OfflineTTSModelManifest | null = null
  private customAbort: AbortController | null = null
  private ticket = 0

  // 单一真相：所有播放、高亮、预取、上下句跳转统一围绕 sentences[cursor]
  private sentences: SentenceItem[] = []
  private cursor = 0
  private exhausted = false
  private prefetchCache = new Map<number, Promise<PreparedAudio | null>>()

  constructor(source: Document | any, config: any, startRange?: Range) {
    this.view = source?.initTTS ? source : null
    this.doc = this.view ? undefined : source
    this.renderer = this.view?.renderer
    this.config = config
    this.startRange = startRange
    this.edge.setVoice(config.voice)
  }

  private get mode(): 'offline' | 'custom' | 'local' | 'online' {
    if (offlineVoiceModel(this.config.voice)) return 'offline'
    if (String(this.config.voice || '').startsWith('custom:')) return 'custom'
    return this.isLocal ? 'local' : 'online'
  }

  private async resolveLocalVoice() {
    const voice = String(this.config.voice || '')
    this.isLocal = Boolean(voice && !offlineVoiceModel(voice) && !voice.startsWith('custom:'))
      && (await loadLocalVoices()).some(v => v.name === voice)
  }

  async updateConfig(config: any) {
    const voiceChanged = config.voice && config.voice !== this.config.voice
    const audioChanged = voiceChanged || (config.rate !== undefined && config.rate !== this.config.rate) || (config.pitch !== undefined && config.pitch !== this.config.pitch)
    this.config = { ...this.config, ...config }
    if (!this.config.highlightText) this.clearHighlight()
    if (audioChanged) this.abortPending()
    if (!voiceChanged) return
    this.offlineManifest = null
    this.edge.setVoice(config.voice)
    await this.resolveLocalVoice()
    if (this.mode !== 'local') this.stopCurrent()
  }

  private abortPending() {
    this.prefetchCache.clear()
    this.customAbort?.abort()
    this.customAbort = null
    OfflineTTS.cancelOfflineTTS?.()
  }

  private clearHighlight() {
    this.highlightedOverlayer?.remove?.(this.highlightKey)
    this.highlightedOverlayer = null
  }

  private highlight(range?: Range) {
    if (!range || !this.config.highlightText) return
    this.renderer?.scrollToAnchor?.(range, false)
    const content = this.renderer?.getContents?.().find((item: any) => item.doc === range.startContainer?.ownerDocument)
    if (!content?.overlayer) return
    this.clearHighlight()
    content.overlayer.add(this.highlightKey, range, Overlayer.highlight, { color: '#ffd54f', padding: 2, radius: 3 })
    this.highlightedOverlayer = content.overlayer
  }

  private stopCurrent() {
    try {
      if (this.mode === 'local' && hasSpeechSynthesis()) window.speechSynthesis.cancel()
      else this.currentSource?.stop?.()
    } catch {}
    this.currentSource = null
  }

  // 传 NOOP 给 foliateTTS：彻底由播放器在真正发声时控制高亮，不再需要 suppressHighlight 补丁
  private async initPipeline() {
    if (this.foliateTTS) return
    if (this.view) {
      await this.view.initTTS('sentence', ttsNodeFilter, NOOP)
      this.foliateTTS = this.view.tts
      this.renderer = this.view.renderer
    } else if (this.doc) {
      this.foliateTTS = new TTS(this.doc, textWalker, ttsNodeFilter, NOOP, 'sentence')
    }
  }

  private extractSentence(ssml = ''): SentenceItem | null {
    if (!ssml) return null
    const mark = /<mark\b[^>]*\bname="([^"]+)"/.exec(ssml)?.[1]
    if (mark) this.foliateTTS?.setMark?.(mark)
    const range = this.foliateTTS?.getLastRange?.()?.cloneRange?.() as Range | undefined
    const text = cleanText(range?.toString?.() || '') || stripXmlText(ssml)
    return text ? { text, range } : null
  }

  private async pullNext(depth = 0): Promise<SentenceItem | null> {
    if (this.exhausted || depth > 20) return (this.exhausted = true, null)
    const ssml = this.foliateTTS?.nextMark?.(false) || ''
    if (ssml) return this.extractSentence(ssml) || this.pullNext(depth + 1)
    if (!this.view || !this.config.autoTurnPage) return (this.exhausted = true, null)
    const prevDoc = this.foliateTTS?.doc
    await this.view.next()
    await this.view.initTTS('sentence', ttsNodeFilter, NOOP)
    this.foliateTTS = this.view.tts
    if (this.foliateTTS?.doc === prevDoc) return (this.exhausted = true, null)
    this.foliateTTS?.start?.()
    return this.extractSentence(this.foliateTTS?.nextMark?.(false) || this.foliateTTS?.resume?.() || '') || this.pullNext(depth + 1)
  }

  private async ensureSentence(index: number): Promise<SentenceItem | null> {
    if (index < 0) return null
    while (this.sentences.length <= index && !this.exhausted) {
      const next = await this.pullNext()
      if (!next) break
      this.sentences.push(next)
    }
    return this.sentences[index] || null
  }

  private async synthesize(text: string, isPrefetch = false): Promise<PreparedAudio> {
    const rate = this.config.rate || 1
    if (this.mode === 'offline') {
      const voice = offlineVoiceModel(this.config.voice)
      if (!voice) throw new Error('无效的离线语音模型')
      if (this.offlineManifest?.id !== voice.modelId) {
        if (!isPrefetch) this.config.onStatus?.('loading-model')
        const manifest = await this.offlineManager.getManifest(voice.modelId)
        if (!manifest.installed) throw new Error(`离线模型“${manifest.name}”尚未安装`)
        await OfflineTTS.initializeOfflineTTS(manifest)
        this.offlineManifest = manifest
      }
      if (!isPrefetch) this.config.onStatus?.('synthesizing')
      return { kind: 'pcm', pcm: await OfflineTTS.synthesizeOfflineTTS(this.offlineManifest, text, rate, voice.sid) }
    }
    if (this.mode === 'custom') {
      this.customAbort?.abort()
      const controller = new AbortController()
      this.customAbort = controller
      const encoded = await TTSEngine.synthesizeCustomTTS(this.config.customApi, text, rate, String(this.config.voice || '').slice(7), controller.signal)
      return { kind: 'encoded', encoded }
    }
    const pitch = this.config.pitch || 1
    try {
      return { kind: 'encoded', encoded: toArrayBuffer(await this.edge.toSSMLStream(text, rate, pitch)) }
    } catch (error) {
      if (!/timeout|no audio|websocket/i.test(String(error))) throw error
      this.edge.close()
      return { kind: 'encoded', encoded: toArrayBuffer(await this.edge.toSSMLStream(text, rate, pitch)) }
    }
  }

  private prefetch(index: number, ticket: number) {
    if (this.stopped || this.paused || this.mode === 'local' || this.prefetchCache.has(index)) return
    for (const key of this.prefetchCache.keys()) if (key < index - 1) this.prefetchCache.delete(key)
    const task = (async (): Promise<PreparedAudio | null> => {
      const item = await this.ensureSentence(index)
      if (!item || this.stopped || ticket !== this.ticket || (this.mode === 'offline' && item.text.length > 64)) return null
      try {
        const audio = await this.synthesize(item.text, true)
        return this.stopped || ticket !== this.ticket ? null : audio
      } catch { return null }
    })()
    this.prefetchCache.set(index, task)
  }

  private playLocal(item: SentenceItem, ticket: number) {
    return new Promise<void>((resolve, reject) => {
      if (this.stopped || this.paused || ticket !== this.ticket) return resolve()
      if (!hasSpeechSynthesis()) return reject(new Error('当前环境不支持系统本机语音'))
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(item.text)
      const voice = window.speechSynthesis.getVoices().find((v: any) => v.name === this.config.voice)
      if (voice) utterance.voice = voice
      utterance.rate = this.config.rate || 1
      utterance.pitch = this.config.pitch || 1
      this.currentSource = utterance
      this.config.onStatus?.('playing')
      this.config.onBlock?.(item.text)
      this.highlight(item.range)
      utterance.onend = utterance.onerror = () => { if (this.currentSource === utterance) this.currentSource = null; resolve() }
      window.speechSynthesis.speak(utterance)
    })
  }

  private async playAudio(item: SentenceItem, prepared: PreparedAudio, ticket: number, prefetchIndex?: number) {
    if (this.stopped || this.paused || ticket !== this.ticket) return
    const ctx = getAudioContext()
    if (ctx.state !== 'running') await ctx.resume()
    const audioBuffer = prepared.kind === 'pcm' && prepared.pcm
      ? (() => { const b = ctx.createBuffer(1, prepared.pcm.samples.length, prepared.pcm.sampleRate); b.copyToChannel(new Float32Array(prepared.pcm.samples), 0); return b })()
      : prepared.encoded ? await ctx.decodeAudioData(prepared.encoded.slice(0)) : null
    if (!audioBuffer || this.stopped || this.paused || ticket !== this.ticket) return
    const source = ctx.createBufferSource()
    source.buffer = audioBuffer
    source.connect(ctx.destination)
    return new Promise<void>((resolve) => {
      if (this.stopped || this.paused || ticket !== this.ticket) return resolve()
      this.currentSource = source
      this.config.onStatus?.('playing')
      this.config.onBlock?.(item.text)
      this.highlight(item.range)
      source.addEventListener('ended', () => {
        if (this.currentSource === source) this.currentSource = null
        this.config.onStatus?.('ready')
        resolve()
      }, { once: true })
      try {
        source.start(0)
        if (prefetchIndex !== undefined) this.prefetch(prefetchIndex, ticket)
      } catch {
        this.currentSource = null
        resolve()
      }
    })
  }

  private async playAt(index: number, ticket: number) {
    const item = await this.ensureSentence(index)
    if (!item || this.stopped || this.paused || ticket !== this.ticket) return false
    if (this.mode === 'local') { await this.playLocal(item, ticket); return true }

    const cached = this.prefetchCache.get(index)
    this.prefetchCache.delete(index)
    const prepared = cached ? await cached : null
    if (this.stopped || this.paused || ticket !== this.ticket) return false

    const chunks = !prepared && this.mode === 'offline' ? splitForOffline(item.text) : [item.text]
    for (let i = 0; i < chunks.length; i++) {
      if (this.stopped || this.paused || ticket !== this.ticket) return false
      const audio = i === 0 && prepared ? prepared : await this.synthesize(chunks[i])
      await this.playAudio(
        { text: i === 0 ? item.text : chunks[i], range: i === 0 ? item.range : undefined },
        audio,
        ticket,
        i === chunks.length - 1 ? index + 1 : undefined,
      )
      if (i < chunks.length - 1) await this.delay(60)
    }
    return true
  }

  private async runLoop(ticket: number) {
    while (!this.stopped && !this.paused && ticket === this.ticket) {
      const current = await this.ensureSentence(this.cursor)
      if (!current) break
      try {
        if (!await this.playAt(this.cursor, ticket)) break
      } catch (error) {
        if (String(error).includes('TTS_CANCELLED') || (error as any)?.name === 'AbortError' || this.stopped || ticket !== this.ticket) break
        throw error
      }
      if (this.stopped || this.paused || ticket !== this.ticket) break
      this.cursor++
      const next = await this.ensureSentence(this.cursor)
      if (!next) break
      await this.delay(this.gapOf(current.range, next.range))
    }
    if (!this.paused) suspendAudioContext()
  }

  private blockOf(range?: Range) {
    const node = range?.startContainer
    return (node?.nodeType === Node.ELEMENT_NODE ? node as Element : node?.parentElement)?.closest?.(BLOCK_SELECTOR)
  }

  private gapOf(prev?: Range, next?: Range) {
    const prevBlock = this.blockOf(prev)
    const gap = prevBlock && prevBlock !== this.blockOf(next) ? this.config.paragraphGap ?? 0.3 : this.config.sentenceGap ?? 0
    return (1000 * gap) / (this.config.rate || 1)
  }

  private delay(ms: number) { return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve() }

  async play(fromCurrent = false) {
    wakeAudioContext()
    await this.initPipeline()
    await this.resolveLocalVoice()
    if (!fromCurrent) {
      this.sentences = []
      this.cursor = 0
      this.exhausted = false
      this.prefetchCache.clear()
      const range = this.startRange
      this.startRange = undefined
      const ssml = range
        ? this.foliateTTS?.from?.(range)
        : (this.foliateTTS?.start?.(), this.foliateTTS?.nextMark?.(false) || this.foliateTTS?.resume?.())
      const first = this.extractSentence(ssml || '')
      if (first) this.sentences.push(first)
      else await this.ensureSentence(0)
    }
    this.stopped = false
    this.paused = false
    await this.runLoop(++this.ticket)
  }

  async jump(delta: number): Promise<void> {
    if (!this.foliateTTS) return
    wakeAudioContext()
    const ticket = ++this.ticket
    this.stopped = false
    this.paused = false
    this.stopCurrent()
    this.customAbort?.abort()
    this.customAbort = null
    OfflineTTS.cancelOfflineTTS?.()

    if (delta < 0) {
      if (this.cursor > 0) this.cursor = Math.max(0, this.cursor + delta)
      else {
        const prev = this.extractSentence(this.foliateTTS?.prevMark?.(false) || '')
        if (prev) { this.sentences.unshift(prev); this.prefetchCache.clear() }
        this.cursor = 0
      }
    } else if (await this.ensureSentence(this.cursor + delta)) {
      this.cursor += delta
    } else {
      return
    }
    await this.runLoop(ticket)
  }

  pause() {
    this.paused = true
    this.config.onStatus?.('paused')
    if (this.mode === 'local' && hasSpeechSynthesis()) window.speechSynthesis.pause()
    else suspendAudioContext()
  }

  resume() {
    if (!this.paused) return
    this.paused = false
    this.config.onStatus?.('playing')
    if (this.mode === 'local' && hasSpeechSynthesis()) window.speechSynthesis.resume()
    else wakeAudioContext()
    if (!this.currentSource) void this.play(true)
  }

  stop() {
    this.stopped = true
    this.paused = false
    this.ticket++
    this.stopCurrent()
    this.clearHighlight()
    this.abortPending()
    this.edge.close()
    suspendAudioContext()
    this.config.onStatus?.('ready')
  }
}

export class TTSController {
  private player: EdgeTTSPlayer | null = null
  private operation = 0
  public isActive = ref(false)
  public paused = ref(false)
  public title = ref('')
  public currentText = ref('')
  public status = ref('ready')

  async speak(text: string, config: any, title = '选中文本') {
    const content = cleanText(text || '')
    if (!config?.enabled || !content) return
    this.stop()
    const operation = ++this.operation
    this.title.value = title
    this.isActive.value = true
    try {
      const doc = document.implementation.createHTMLDocument()
      const p = doc.createElement('p')
      p.textContent = content
      doc.body.appendChild(p)
      const player = new EdgeTTSPlayer(doc, {
        ...config,
        autoTurnPage: false,
        onBlock: (sentence: string) => { this.currentText.value = sentence },
        onStatus: (nextStatus: string) => { this.status.value = nextStatus },
      })
      this.player = player
      await player.play()
    } catch (error) {
      showMessage((error instanceof Error ? error.message : String(error)) || 'TTS 播放失败', 3000, 'error')
    } finally {
      if (this.operation === operation) this.reset()
    }
  }

  async toggle(getReader: () => any, config: any, selection?: { text: string; range?: Range }, title = '朗读中') {
    if (!config?.enabled) return
    if (this.isActive.value) return this.togglePause()
    this.stop()
    const operation = ++this.operation
    try {
      const { view, doc, renderer, location } = this.getDocument(getReader)
      if (!view && !doc?.body) throw new Error('无法获取文档内容')
      const startRange = selection?.range || (renderer && doc && this.getVisibleRange(renderer, doc, location))
      this.title.value = title
      const player = new EdgeTTSPlayer(view || doc, {
        ...config,
        onBlock: (sentence: string) => { this.currentText.value = sentence },
        onStatus: (nextStatus: string) => { this.status.value = nextStatus },
      }, startRange)
      this.player = player
      this.isActive.value = true
      await player.play()
      if (this.operation === operation && this.player === player) this.reset()
    } catch (error) {
      this.reset()
      showMessage((error instanceof Error ? error.message : String(error)) || 'TTS 播放失败', 3000, 'error')
    }
  }

  cancelLoop() { this.destroy() }
  updateConfig(config: any) { this.player?.updateConfig(config) }

  jump(delta: number) {
    if (!this.isActive.value || !this.player) return
    this.paused.value = false
    const operation = ++this.operation
    const player = this.player
    void player.jump(delta).then(() => { if (this.operation === operation && this.player === player) this.reset() })
  }

  togglePause() {
    if (!this.isActive.value) return
    this.paused.value = !this.paused.value
    if (this.paused.value) this.player?.pause()
    else this.player?.resume()
  }

  stop() {
    this.operation++
    this.player?.stop()
    this.player = null
    this.currentText.value = ''
    this.status.value = 'ready'
  }

  destroy() { this.stop(); this.reset() }
  sync(enabled: boolean) { if (!enabled) this.destroy() }

  private getDocument(getReader: () => any) {
    const view = getReader()?.getView?.()
    const renderer = view?.renderer || null
    const doc = renderer?.getContents?.()?.[0]?.doc || document
    return { view, doc, renderer: renderer?.getContents?.()?.[0]?.doc ? renderer : null, location: view?.lastLocation || null }
  }

  private getVisibleRange(renderer: any, doc: Document, location?: any) {
    try {
      if (renderer?.lastVisibleRange) return renderer.lastVisibleRange
      if (location?.range) return location.range
      for (const el of Array.from(doc.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,li,blockquote'))) {
        if ((el.textContent?.trim().length || 0) > 10) {
          const range = doc.createRange()
          range.selectNodeContents(el)
          return range
        }
      }
    } catch {}
  }

  private reset() {
    this.isActive.value = false
    this.paused.value = false
    this.player = null
    this.title.value = ''
    this.currentText.value = ''
    this.status.value = 'ready'
  }
}

let globalTTSController: TTSController | null = null
export const getTTSController = () => globalTTSController || (globalTTSController = new TTSController())
