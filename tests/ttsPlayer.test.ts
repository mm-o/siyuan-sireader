import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('siyuan', () => ({ showMessage: vi.fn() }), { virtual: true })
vi.mock('foliate-js/tts.js', () => ({ TTS: class { start() { return '' } } }), { virtual: true })
vi.mock('foliate-js/text-walker.js', () => ({ textWalker: {} }), { virtual: true })
vi.mock('foliate-js/overlayer.js', () => ({ Overlayer: { highlight: vi.fn() } }), { virtual: true })
vi.mock('@/tts/TTSEngine', () => ({
  EdgeTTSCore: class { setVoice() {} close() {} toSSMLStream = vi.fn(async () => new Uint8Array([1, 2, 3])) },
  loadLocalVoices: vi.fn(async () => []),
  toArrayBuffer: vi.fn(() => new ArrayBuffer(4)),
}), { virtual: true })
vi.mock('@/epub/helpers', () => ({ ttsNodeFilter: {} }), { virtual: true })
vi.mock('@/tts/OfflineTTS', () => ({
  OfflineTTSManager: class { getManifest = vi.fn(async (id: string) => ({ id, name: '测试语音', kind: 'piper-vits', model: 'model.onnx', tokens: 'tokens.txt', installed: true })) },
  initializeOfflineTTS: vi.fn(async () => {}),
  synthesizeOfflineTTS: vi.fn(async () => ({ samples: new Float32Array([0.1, 0.2]), sampleRate: 22050 })),
  cancelOfflineTTS: vi.fn(),
}), { virtual: true })

class AudioContextMock {
  state = 'running'
  destination = {}
  async resume() {}
  async decodeAudioData() { return {} }
  createBuffer() { return { copyToChannel() {} } }
  createBufferSource() {
    let ended: (() => void) | undefined
    return { buffer: null, connect() {}, addEventListener(_name: string, handler: () => void) { ended = handler }, start() { ended?.() }, stop() {} }
  }
}

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

describe('TTS reader progression', () => {
  it('continues through current-page sentences when automatic page turning is disabled', async () => {
    vi.stubGlobal('AudioContext', AudioContextMock)
    vi.stubGlobal('Node', { ELEMENT_NODE: 1 })
    vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return { documentElement: { textContent: String(value || '').replace(/<[^>]*>/g, '') } } } })

    const sentences = ['第一句。', '第二句。']
    let cursor = -1
    const tts = {
      doc: {},
      start() {},
      resume: () => '',
      nextMark: () => { cursor++; return sentences[cursor] ? `<speak><mark name="m${cursor}"/>${sentences[cursor]}</speak>` : '' },
      setMark() {},
      getLastRange: () => undefined,
    }
    const view = { renderer: {}, tts, initTTS: vi.fn(async () => {}), next: vi.fn(async () => {}) }
    const spoken: string[] = []
    const { EdgeTTSPlayer } = await import('@/tts/TTSPlayer')
    const player = new EdgeTTSPlayer(view, { voice: 'en-US-test', autoTurnPage: false, highlightText: false, onBlock: (text: string) => spoken.push(text) })

    await player.play()

    expect(spoken).toEqual(sentences)
    expect(view.next).not.toHaveBeenCalled()
  })

  it('highlights the cloned offline sentence range when its audio starts', async () => {
    vi.stubGlobal('AudioContext', AudioContextMock)
    vi.stubGlobal('Node', { ELEMENT_NODE: 1 })
    vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return { documentElement: { textContent: String(value || '').replace(/<[^>]*>/g, '') } } } })
    vi.stubGlobal('document', { implementation: { createHTMLDocument: () => ({ body: { appendChild() {} } }) } })

    const ownerDocument = {}
    const playbackRange = { startContainer: { ownerDocument }, toString: () => '当前离线句。', cloneContents: () => ({}) }
    const activeRange = { ...playbackRange }
    const overlayer = { add: vi.fn(), remove: vi.fn() }
    let consumed = false
    const tts = {
      doc: {},
      start() {},
      resume: () => '',
      nextMark: () => { if (consumed) return ''; consumed = true; return '<speak><mark name="current"/>当前离线句。</speak>' },
      setMark() {},
      getLastRange: () => ({ ...activeRange, cloneRange: () => playbackRange }),
    }
    const view = {
      renderer: { scrollToAnchor: vi.fn(), getContents: () => [{ doc: ownerDocument, overlayer }] },
      tts,
      initTTS: vi.fn(async () => {}),
      next: vi.fn(async () => {}),
    }
    const { EdgeTTSPlayer } = await import('@/tts/TTSPlayer')
    const player = new EdgeTTSPlayer(view, { voice: 'offline:zh-CN-xiao-ya', autoTurnPage: false, highlightText: true })

    await player.play()

    expect(overlayer.add).toHaveBeenCalledWith('sireader-tts-current', playbackRange, expect.any(Function), expect.any(Object))
  })

  it('passes pitch to Edge synthesis, reuses AudioContext, and preserves prefetched sentence ranges', async () => {
    let ctxCreated = 0
    class CountingAudioContext extends AudioContextMock {
      constructor() {
        super()
        ctxCreated++
      }
    }
    vi.stubGlobal('AudioContext', CountingAudioContext)
    vi.stubGlobal('Node', { ELEMENT_NODE: 1 })
    vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return { documentElement: { textContent: String(value || '').replace(/<[^>]*>/g, '') } } } })

    const ownerDocument = {}
    const overlayer = { add: vi.fn(), remove: vi.fn() }
    const ranges = [
      { startContainer: { ownerDocument }, toString: () => '第一句。' },
      { startContainer: { ownerDocument }, toString: () => '第二句。' },
    ]
    let cursor = -1
    const tts = {
      doc: {},
      start() {},
      resume: () => '',
      nextMark: () => { cursor++; return ranges[cursor] ? `<speak><mark name="m${cursor}"/>${ranges[cursor].toString()}</speak>` : '' },
      setMark() {},
      getLastRange: () => {
        const r = ranges[cursor]
        return r ? { ...r, cloneRange: () => r } : undefined
      },
    }
    const view = {
      renderer: { scrollToAnchor: vi.fn(), getContents: () => [{ doc: ownerDocument, overlayer }] },
      tts,
      initTTS: vi.fn(async () => {}),
      next: vi.fn(async () => {}),
    }
    const { EdgeTTSPlayer } = await import('@/tts/TTSPlayer')
    const p1 = new EdgeTTSPlayer(view, { voice: 'zh-CN-XiaoxiaoNeural', rate: 1.2, pitch: 1.3, autoTurnPage: false, highlightText: true })
    await p1.play()

    cursor = -1
    const p2 = new EdgeTTSPlayer(view, { voice: 'zh-CN-XiaoxiaoNeural', rate: 1.0, pitch: 0.9, autoTurnPage: false, highlightText: false })
    await p2.play()

    expect(ctxCreated).toBe(1)
    expect(overlayer.add).toHaveBeenNthCalledWith(1, 'sireader-tts-current', ranges[0], expect.any(Function), expect.any(Object))
    expect(overlayer.add).toHaveBeenNthCalledWith(2, 'sireader-tts-current', ranges[1], expect.any(Function), expect.any(Object))
  })

  it('keeps spoken text and highlight strictly aligned during jump(+1) and jump(-1) even with prefetching', async () => {
    const manualSources: { end: () => void; stop: () => void }[] = []
    class ManualAudioContext extends AudioContextMock {
      createBufferSource() {
        let ended: (() => void) | undefined
        let stopped = false
        const handle = {
          end: () => { if (!stopped) ended?.() },
          stop: () => { stopped = true; ended?.() },
        }
        return {
          buffer: null,
          connect() {},
          addEventListener(_name: string, handler: () => void) { ended = handler },
          start() { manualSources.push(handle) },
          stop() { handle.stop() },
        }
      }
    }
    vi.stubGlobal('AudioContext', ManualAudioContext)
    vi.stubGlobal('Node', { ELEMENT_NODE: 1 })
    vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return { documentElement: { textContent: String(value || '').replace(/<[^>]*>/g, '') } } } })

    const ownerDocument = {}
    const overlayer = { add: vi.fn(), remove: vi.fn() }
    const ranges = [
      { startContainer: { ownerDocument }, toString: () => '句一。' },
      { startContainer: { ownerDocument }, toString: () => '句二。' },
      { startContainer: { ownerDocument }, toString: () => '句三。' },
    ]
    let cursor = -1
    const tts = {
      doc: {},
      start() {},
      resume: () => '',
      nextMark: () => { cursor++; return ranges[cursor] ? `<speak><mark name="m${cursor}"/>${ranges[cursor].toString()}</speak>` : '' },
      prevMark: () => '',
      setMark() {},
      getLastRange: () => {
        const r = ranges[cursor]
        return r ? { ...r, cloneRange: () => r } : undefined
      },
    }
    const view = {
      renderer: { scrollToAnchor: vi.fn(), getContents: () => [{ doc: ownerDocument, overlayer }] },
      tts,
      initTTS: vi.fn(async () => {}),
      next: vi.fn(async () => {}),
    }
    const events: { text: string; range: any }[] = []
    const { EdgeTTSPlayer } = await import('@/tts/TTSPlayer')
    const player = new EdgeTTSPlayer(view, {
      voice: 'zh-CN-XiaoxiaoNeural',
      autoTurnPage: false,
      highlightText: true,
      onBlock: (text: string) => events.push({ text, range: overlayer.add.mock.calls.at(-1)?.[1] }),
    })

    const playPromise = player.play()
    await vi.waitFor(() => expect(manualSources.length).toBe(1))
    expect(overlayer.add).toHaveBeenLastCalledWith('sireader-tts-current', ranges[0], expect.any(Function), expect.any(Object))

    // 播放第 1 句时预取已拉取第 2 句；此时点下一句必须精准跳到第 2 句（不能跳过第 2 句）
    const jumpNext = player.jump(1)
    await vi.waitFor(() => expect(manualSources.length).toBe(2))
    expect(overlayer.add).toHaveBeenLastCalledWith('sireader-tts-current', ranges[1], expect.any(Function), expect.any(Object))

    // 再点上一句必须精准退回第 1 句
    const jumpPrev = player.jump(-1)
    await vi.waitFor(() => expect(manualSources.length).toBe(3))
    expect(overlayer.add).toHaveBeenLastCalledWith('sireader-tts-current', ranges[0], expect.any(Function), expect.any(Object))

    player.stop()
    await Promise.all([playPromise, jumpNext, jumpPrev])
  })

  it('plays custom TTSTextSource (PDF) sentences in order and invokes highlight callbacks', async () => {
    vi.stubGlobal('AudioContext', AudioContextMock)
    vi.stubGlobal('Node', { ELEMENT_NODE: 1 })
    const highlights: number[] = []
    const items = [
      { text: 'PDF 第一句。', paragraphId: 'pdf-0-0', highlight: () => highlights.push(0) },
      { text: 'PDF 第二句。', paragraphId: 'pdf-1-0', highlight: () => highlights.push(1) },
    ]
    let idx = 0
    const source = {
      async nextSentence() { return items[idx++] || null },
    }
    const spoken: string[] = []
    const { EdgeTTSPlayer } = await import('@/tts/TTSPlayer')
    const player = new EdgeTTSPlayer(source, {
      voice: 'zh-CN-XiaoxiaoNeural',
      autoTurnPage: true,
      highlightText: true,
      sentenceGap: 0,
      paragraphGap: 0,
      onBlock: (text: string) => spoken.push(text),
    })

    await player.play()

    expect(spoken).toEqual(['PDF 第一句。', 'PDF 第二句。'])
    expect(highlights).toEqual([0, 1])
  })

  it('splits PDF hard line breaks and supports full sentence-by-sentence prevSentence across pages', async () => {
    const { createPdfTTSSource } = await import('@/tts/TTSPlayer')
    const pageTexts = [
      { text: '上一页第一句。上一页第二句。', layout: { runs: [{ rect: { x: 10, y: 20, width: 100, height: 14 } }] } },
      { text: '中文硬\n断行。Hello wor-\nld!\n\n第二段。', layout: { runs: [{ rect: { x: 10, y: 50, width: 120, height: 14 } }] } },
    ]
    let currentPage = 1
    const stage = {
      getCurrentPageIndex: () => currentPage,
      goToPage: vi.fn((p: number) => { currentPage = p }),
      reveal: vi.fn(),
    }
    const docCap = {
      listPages: vi.fn(async () => ({ pages: [{ ref: 0 }, { ref: 1 }] })),
      extractPageText: vi.fn(async (ref: number) => ({ text: { text: pageTexts[ref].text }, layout: pageTexts[ref].layout })),
    }
    const selection = { select: vi.fn(), clear: vi.fn(), listRects: vi.fn(() => [{ x: 10, y: 50, width: 120, height: 14 }]) }
    const source = createPdfTTSSource(docCap, stage, selection)!
    const s1 = await source.nextSentence(true)
    const s2 = await source.nextSentence(true)
    const s3 = await source.nextSentence(true)
    expect([s1?.text, s2?.text, s3?.text]).toEqual(['中文硬断行。', 'Hello world!', '第二段。'])
    expect(s1?.paragraphId).toBe(s2?.paragraphId)
    expect(s2?.paragraphId).not.toBe(s3?.paragraphId)

    s1?.highlight?.()
    expect(selection.select).toHaveBeenCalledWith({ page: 1, start: 0, count: 7 })
    expect(stage.reveal).toHaveBeenCalledWith(1, expect.objectContaining({ rect: { x: 10, y: 50, width: 120, height: 14 } }))
    source.clearHighlight?.()
    expect(selection.clear).toHaveBeenCalledOnce()

    // 连续往前翻上一页：一句不漏
    const p1 = await source.prevSentence?.()
    const p2 = await source.prevSentence?.()
    const p3 = await source.prevSentence?.()
    expect([p1?.text, p2?.text, p3]).toEqual(['上一页第二句。', '上一页第一句。', null])
    p1?.highlight?.()
    expect(stage.goToPage).toHaveBeenCalledWith(0, { behavior: 'instant' })
  })
})
