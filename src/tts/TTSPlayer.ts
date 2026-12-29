import { ref } from 'vue'
import { showMessage } from 'siyuan'
import { t } from '@/i18n'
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

export interface SentenceItem {
  text: string
  range?: Range
  paragraphId?: string
  highlight?: () => void
}

export interface TTSTextSource {
  nextSentence(autoTurnPage: boolean): Promise<SentenceItem | null>
  prevSentence?(): Promise<SentenceItem | null>
  clearHighlight?(): void
}

interface PreparedAudio { kind: 'encoded' | 'pcm'; encoded?: ArrayBuffer; pcm?: OfflineTTS.OfflineAudio }

const isTextSource = (value: any): value is TTSTextSource => typeof value?.nextSentence === 'function'

let sharedAudioCtx: AudioContext | null = null
const getAudioContext = () => {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed' || sharedAudioCtx.constructor !== AudioContext) {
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
  private textSource: TTSTextSource | null = null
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

  constructor(source: Document | TTSTextSource | any, config: any, startRange?: Range) {
    this.textSource = isTextSource(source) ? source : null
    this.view = !this.textSource && source?.initTTS ? source : null
    this.doc = !this.textSource && !this.view ? source : undefined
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

  private abortPending(keepCache = false) {
    if (!keepCache) this.prefetchCache.clear()
    this.customAbort?.abort()
    this.customAbort = null
    OfflineTTS.cancelOfflineTTS?.()
  }

  private clearHighlight() {
    this.highlightedOverlayer?.remove?.(this.highlightKey)
    this.highlightedOverlayer = null
    this.textSource?.clearHighlight?.()
  }

  private highlight(item?: SentenceItem) {
    if (!item || !this.config.highlightText) return
    if (item.highlight) { item.highlight(); return }
    const range = item.range
    if (!range) return
    this.renderer?.scrollToAnchor?.(range, false)
    const content = this.renderer?.getContents?.().find((entry: any) => entry.doc === range.startContainer?.ownerDocument)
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
    if (this.textSource || this.foliateTTS) return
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
    if (this.textSource) {
      const next = await this.textSource.nextSentence(!!this.config.autoTurnPage)
      if (!next) this.exhausted = true
      return next
    }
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
      if (!voice) throw new Error(t('ttsInvalidOfflineModel', '无效的离线语音模型'))
      if (this.offlineManifest?.id !== voice.modelId) {
        if (!isPrefetch) this.config.onStatus?.('loading-model')
        const manifest = await this.offlineManager.getManifest(voice.modelId)
        if (!manifest.installed) throw new Error(t('ttsOfflineModelNotInstalled', '离线模型“{name}”尚未安装', { name: manifest.name }))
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
      if (!hasSpeechSynthesis()) return reject(new Error(t('ttsLocalUnsupported', '当前环境不支持系统本机语音')))
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(item.text)
      const voice = window.speechSynthesis.getVoices().find((v: any) => v.name === this.config.voice)
      if (voice) utterance.voice = voice
      utterance.rate = this.config.rate || 1
      utterance.pitch = this.config.pitch || 1
      this.currentSource = utterance
      this.config.onStatus?.('playing')
      this.config.onBlock?.(item.text)
      this.highlight(item)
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
      this.highlight(item)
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
        { text: i === 0 ? item.text : chunks[i], range: i === 0 ? item.range : undefined, highlight: i === 0 ? item.highlight : undefined },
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
      await this.delay(this.gapOf(current, next))
    }
    if (!this.paused) suspendAudioContext()
  }

  private blockOf(range?: Range) {
    const node = range?.startContainer
    return (node?.nodeType === Node.ELEMENT_NODE ? node as Element : node?.parentElement)?.closest?.(BLOCK_SELECTOR)
  }

  private gapOf(prev?: SentenceItem, next?: SentenceItem) {
    const sameParagraph = prev?.paragraphId && next?.paragraphId
      ? prev.paragraphId === next.paragraphId
      : !(this.blockOf(prev?.range) && this.blockOf(prev?.range) !== this.blockOf(next?.range))
    const gap = sameParagraph ? this.config.sentenceGap ?? 0 : this.config.paragraphGap ?? 0.3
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
      if (this.textSource) {
        const first = await this.ensureSentence(0)
        if (!first) throw new Error(t('ttsNoReadableText', '当前页面没有可朗读的文字内容'))
      } else {
        const range = this.startRange
        this.startRange = undefined
        const ssml = range
          ? this.foliateTTS?.from?.(range)
          : (this.foliateTTS?.start?.(), this.foliateTTS?.nextMark?.(false) || this.foliateTTS?.resume?.())
        const first = this.extractSentence(ssml || '')
        if (first) this.sentences.push(first)
        else await this.ensureSentence(0)
      }
    }
    this.stopped = false
    this.paused = false
    await this.runLoop(++this.ticket)
  }

  async jump(delta: number): Promise<void> {
    if (!this.foliateTTS && !this.textSource) return
    wakeAudioContext()
    const ticket = ++this.ticket
    this.stopped = false
    this.paused = false
    this.stopCurrent()
    this.abortPending(true)

    if (delta < 0) {
      if (this.cursor > 0) this.cursor = Math.max(0, this.cursor + delta)
      else {
        const prev = this.textSource
          ? await this.textSource.prevSentence?.()
          : this.extractSentence(this.foliateTTS?.prevMark?.(false) || '')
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

  private async resolvePermittedConfig(config: any): Promise<any | null> {
    const { canUseFeature, guardFeature } = await import('@/core/license')
    if (!guardFeature('tts')) return null
    const voice = String(config?.voice || '')
    const isOfflineOrCustom = Boolean(offlineVoiceModel(voice) || voice.startsWith('custom:'))
    if (isOfflineOrCustom || canUseFeature('tts-online')) return config
    const localVoices = await loadLocalVoices().catch(() => [])
    if (voice && localVoices.some(v => v.name === voice)) return config
    if (localVoices.length) return { ...config, voice: localVoices[0].name }
    guardFeature('tts-online')
    return null
  }

  async speak(text: string, config: any, title = t('selectedText', '选中文本')) {
    const content = cleanText(text || '')
    if (!config?.enabled || !content) return
    const permitted = await this.resolvePermittedConfig(config)
    if (!permitted) return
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
        ...permitted,
        autoTurnPage: false,
        onBlock: (sentence: string) => { this.currentText.value = sentence },
        onStatus: (nextStatus: string) => { this.status.value = nextStatus },
      })
      this.player = player
      await player.play()
    } catch (error) {
      showMessage((error instanceof Error ? error.message : String(error)) || t('ttsPlayFailed', 'TTS 播放失败'), 3000, 'error')
    } finally {
      if (this.operation === operation) this.reset()
    }
  }

  async toggle(getReader: () => any, config: any, selection?: { text: string; range?: Range }, title = t('ttsReading', '朗读中')) {
    if (!config?.enabled) return
    if (this.isActive.value) return this.togglePause()
    const permitted = await this.resolvePermittedConfig(config)
    if (!permitted) return
    this.stop()
    const operation = ++this.operation
    try {
      const target = getReader?.()
      const customSource: TTSTextSource | null = isTextSource(target)
        ? target
        : typeof target?.createTTSSource === 'function'
          ? target.createTTSSource()
          : null
      const { view, doc, renderer, location } = customSource ? { view: null, doc: null, renderer: null, location: null } : this.getDocument(() => target)
      if (!customSource && !view && !doc?.body) throw new Error(t('ttsCannotGetDocContent', '无法获取文档内容'))
      const startRange = customSource ? undefined : (selection?.range || (renderer && doc && this.getVisibleRange(renderer, doc, location)))
      this.title.value = title
      const player = new EdgeTTSPlayer(customSource || view || doc, {
        ...permitted,
        onBlock: (sentence: string) => { this.currentText.value = sentence },
        onStatus: (nextStatus: string) => { this.status.value = nextStatus },
      }, startRange)
      this.player = player
      this.isActive.value = true
      await player.play()
      if (this.operation === operation && this.player === player) this.reset()
    } catch (error) {
      this.reset()
      showMessage((error instanceof Error ? error.message : String(error)) || t('ttsPlayFailed', 'TTS 播放失败'), 3000, 'error')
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

// ============ PDF 文本流适配器（原生 selection.select 逐字精准高亮 + 视口跟随） ============
const textOffsetToCharIndex = (charMap: ReadonlyArray<readonly [number, number]> | undefined, offset: number, charCount: number): number => {
  if (!charMap?.length) return Math.max(0, Math.min(offset, charCount))
  let lo = 0, hi = charMap.length - 1, anchorChar = 0, anchorText = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (charMap[mid][1] <= offset) { anchorChar = charMap[mid][0]; anchorText = charMap[mid][1]; lo = mid + 1 }
    else hi = mid - 1
  }
  return Math.max(0, Math.min(anchorChar + (offset - anchorText), charCount))
}

const cleanPdfSentence = (raw: string) =>
  raw
    .replace(/\r\n?/g, '\n')
    .replace(/([\u4e00-\u9fff])\n([\u4e00-\u9fff])/g, '$1$2')
    .replace(/-\n([a-zA-Z])/g, '$1')
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const rectForCharRange = (layout: any, startChar: number, endChar: number) => {
  const runs = layout?.runs
  if (!Array.isArray(runs) || !runs.length) return null
  const hit = runs.find((run: any) => {
    const runStart = Number(run?.start ?? 0)
    const runEnd = runStart + (run?.glyphs?.length || 1)
    return runEnd > startChar && runStart < endChar
  })
  const r = hit?.rect
  return r && r.width > 1 && r.height > 1 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
}

export const splitPdfPageSentences = (
  textSnapshot: string | { text?: string; charCount?: number; charMap?: ReadonlyArray<readonly [number, number]> },
  pageIndex: number,
  onFocus?: (pageIndex: number, range: { start: number; count: number; rect: { x: number; y: number; width: number; height: number } | null }) => void,
  layout?: any,
): SentenceItem[] => {
  const raw = typeof textSnapshot === 'string' ? textSnapshot : String(textSnapshot?.text || '')
  if (!raw.trim()) return []
  const charCount = typeof textSnapshot === 'string' ? raw.length : Number(textSnapshot?.charCount ?? raw.length)
  const charMap = typeof textSnapshot === 'string' ? undefined : textSnapshot?.charMap
  const items: SentenceItem[] = []
  let pIdx = 0
  const paraRe = /[^\r\n]+(?:\r?\n(?!\s*\r?\n)[^\r\n]+)*/g
  for (const paraMatch of raw.matchAll(paraRe)) {
    const paraRaw = paraMatch[0]
    const paraOffset = paraMatch.index ?? 0
    const sentRe = /[^。！？；.!?;]+[。！？；.!?;]*/g
    for (const sentMatch of paraRaw.matchAll(sentRe)) {
      const text = cleanPdfSentence(sentMatch[0])
      if (!text) continue
      const lead = sentMatch[0].search(/\S/)
      const rawStart = paraOffset + (sentMatch.index ?? 0) + (lead >= 0 ? lead : 0)
      const rawEnd = paraOffset + (sentMatch.index ?? 0) + sentMatch[0].trimEnd().length
      const start = textOffsetToCharIndex(charMap, rawStart, charCount)
      const end = Math.max(start + 1, textOffsetToCharIndex(charMap, rawEnd, charCount))
      const rect = rectForCharRange(layout, start, end)
      items.push({
        text,
        paragraphId: `pdf-${pageIndex}-${pIdx}`,
        ...(onFocus ? { highlight: () => onFocus(pageIndex, { start, count: end - start, rect }) } : {}),
      })
    }
    pIdx++
  }
  return items
}

export const createPdfTTSSource = (docCap: any, stage: any, selection?: any): TTSTextSource | null => {
  if (!docCap || !stage) return null
  let pages: any[] | null = null
  const cache = new Map<number, SentenceItem[]>()
  const startPage = Math.max(0, Number(stage.getCurrentPageIndex?.()) || 0)
  let nextPage = startPage, nextIdx = 0, initialized = false
  let prevPage = startPage - 1
  let prevIdx: number | null = null

  const loadPage = async (idx: number): Promise<SentenceItem[] | null> => {
    if (!pages) {
      const snapshot = await docCap.listPages()
      pages = Array.isArray(snapshot) ? snapshot : (snapshot?.pages || [])
    }
    const page = pages?.[idx]
    if (!page || idx < 0) return null
    if (!cache.has(idx)) {
      const pageRef = page.ref ?? page
      const { text, layout } = await docCap.extractPageText(pageRef)
      const focus = (pageIndex: number, range: { start: number; count: number; rect: { x: number; y: number; width: number; height: number } | null }) => {
        if (stage.getCurrentPageIndex?.() !== pageIndex) stage.goToPage?.(pageIndex, { behavior: 'instant' })
        try {
          if (selection?.select && range.count > 0) {
            selection.select({ page: pageRef, start: range.start, count: range.count })
          }
        } catch {}
        const rect = selection?.listRects?.(pageRef)?.[0] || range.rect
        if (rect && rect.width > 1 && rect.height > 1) stage.reveal?.(pageIndex, { rect, align: { x: 'center', y: 0.35 } })
      }
      cache.set(idx, splitPdfPageSentences(text || '', idx, focus, layout))
    }
    return cache.get(idx) || []
  }

  return {
    async nextSentence(autoTurnPage: boolean) {
      if (!initialized) {
        initialized = true
        for (let skip = 0; skip < 4; skip++) {
          const items = await loadPage(nextPage)
          if (!items) return null
          if (items.length) { prevPage = nextPage - 1; break }
          if (!autoTurnPage) return null
          nextPage++
        }
      }
      while (true) {
        const items = await loadPage(nextPage)
        if (!items) return null
        if (nextIdx < items.length) return items[nextIdx++]
        if (!autoTurnPage) return null
        nextPage++
        nextIdx = 0
      }
    },
    async prevSentence() {
      while (prevPage >= 0) {
        const items = await loadPage(prevPage)
        if (!items) return null
        if (prevIdx === null) prevIdx = items.length - 1
        if (prevIdx >= 0) {
          const item = items[prevIdx--]
          if (prevIdx < 0) { prevPage--; prevIdx = null }
          return item
        }
        prevPage--
        prevIdx = null
      }
      return null
    },
    clearHighlight() {
      try { selection?.clear?.() } catch {}
    },
  }
}
