import { beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  FLASHCARD_INBOX_TITLE,
  buildFlashcardMarkdown,
  compactBookTitle,
  createFlashcardFromDraft,
  extractClozeRanges,
  formatFlashcardLink,
  parseClozeSegments,
  previewFlashcard,
  slicePdfQuadsForCloze,
  suggestFlashcardTitle,
  updateFlashcardFromDraft,
  wrapClozeSelection,
} from '@/flashcard'

const apiMock = vi.hoisted(() => ({
  DEFAULT_RIFF_DECK_ID: '20230218211946-2kw8jgx',
  addRiffCards: vi.fn(async () => ({})),
  appendBlock: vi.fn(async () => [{ doOperations: [{ id: 'blk-001' }] }]),
  createDocWithMd: vi.fn(async () => 'doc-inbox-1'),
  createRiffDeck: vi.fn(async () => ({ id: 'deck-auto-1', name: '思阅闪卡' })),
  getRiffDecks: vi.fn(async () => []),
  lsNotebooks: vi.fn(async () => ({ notebooks: [{ id: 'nb-1', name: '默认笔记本', closed: false }] })),
  sql: vi.fn(async () => []),
  searchDocs: vi.fn(async () => []),
  updateBlock: vi.fn(async () => ({})),
}))

vi.mock('@/api', () => apiMock)
vi.mock('siyuan', () => ({
  showMessage: vi.fn(),
  Menu: vi.fn(),
  Dialog: vi.fn(),
  fetchSyncPost: vi.fn(),
  fetchPost: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  apiMock.sql.mockResolvedValue([])
  apiMock.appendBlock.mockResolvedValue([{ doOperations: [{ id: 'blk-001' }] }])
  apiMock.createDocWithMd.mockResolvedValue('doc-inbox-1')
})

describe('flashcard engine', () => {
  test('wraps and unwraps cloze selection cleanly', () => {
    const wrapped = wrapClozeSelection('间隔重复可以提升长期记忆', 0, 4)
    expect(wrapped.text).toBe('==间隔重复==可以提升长期记忆')
    const unwrapped = wrapClozeSelection(wrapped.text, wrapped.start, wrapped.end)
    expect(unwrapped.text).toBe('间隔重复可以提升长期记忆')
  })

  test('parses cloze segments and previews all 4 card kinds', () => {
    expect(parseClozeSegments('核心是==FSRS==与==渐进阅读==。')).toEqual([
      { text: '核心是' },
      { text: 'FSRS', blank: true },
      { text: '与' },
      { text: '渐进阅读', blank: true },
      { text: '。' },
    ])

    const clozePreview = previewFlashcard({ kind: 'cloze', front: '', back: '', clozeText: '==间隔重复==', note: '记忆法' })
    expect(clozePreview.hasAnswer).toBe(true)
    expect(clozePreview.cloze).toEqual([{ text: '间隔重复', blank: true }])

    const qaPreview = previewFlashcard({ kind: 'qa', front: '什么是渐进阅读？', back: '多书并行与摘录制卡', clozeText: '', note: '' })
    expect(qaPreview).toMatchObject({ front: '什么是渐进阅读？', back: '多书并行与摘录制卡', hasAnswer: true })

    const excerptPreview = previewFlashcard({ kind: 'excerpt', front: '', back: '金句内容', clozeText: '', note: '' })
    expect(excerptPreview.hasAnswer).toBe(false)
  })

  test('compacts verbose book titles and formats minimal/short/none backlinks', () => {
    expect(compactBookTitle('三国演义（易中天推荐版本。以毛本为底本）（果麦精编四大名著 2）')).toBe('三国演义')
    expect(formatFlashcardLink('sireader://open', 'minimal', '三国演义（超长副标题）')).toBe('[🔖](sireader://open)')
    expect(formatFlashcardLink('sireader://open', 'short', '三国演义（超长副标题）')).toBe('[三国演义 🔖](sireader://open)')
    expect(formatFlashcardLink('sireader://open', 'none', '三国演义')).toBe('')
  })

  test('builds SiYuan-native markdown for cloze, superblock qa, heading, and excerpt', () => {
    expect(buildFlashcardMarkdown({
      kind: 'cloze',
      front: '',
      back: '',
      clozeText: '==渐进阅读==强调少即是多',
      note: '核心原则',
      linkUrl: 'sireader://open',
      linkStyle: 'minimal',
    })).toBe('==渐进阅读==强调少即是多 [🔖](sireader://open)\n核心原则')

    expect(buildFlashcardMarkdown({
      kind: 'qa',
      front: '为什么要用超级块？',
      back: '思源原生支持第一子块做正面、其余做背面',
      clozeText: '',
      note: '',
      linkUrl: 'sireader://open',
      linkStyle: 'minimal',
    })).toBe('{{{row\n为什么要用超级块？\n\n思源原生支持第一子块做正面、其余做背面 [🔖](sireader://open)\n}}}')

    expect(buildFlashcardMarkdown({
      kind: 'heading',
      front: '标题卡原理',
      back: '折叠下属子块作为答案',
      clozeText: '',
      note: '',
    })).toBe('### 标题卡原理\n\n折叠下属子块作为答案')

    expect(buildFlashcardMarkdown({
      kind: 'excerpt',
      front: '',
      back: '第一行\n第二行',
      clozeText: '',
      note: '感悟',
    })).toBe('> 第一行\n> 第二行\n>\n> 感悟')
  })

  test('auto-creates flashcard inbox doc when no bound doc exists and registers riff card', async () => {
    const res = await createFlashcardFromDraft({
      kind: 'cloze',
      front: '',
      back: '',
      clozeText: '==自动兜底==绝不失败',
      note: '',
      linkUrl: 'sireader://open',
      linkStyle: 'minimal',
    })
    expect(apiMock.createDocWithMd).toHaveBeenCalledWith('nb-1', `/${FLASHCARD_INBOX_TITLE}`, `# ${FLASHCARD_INBOX_TITLE}\n`)
    expect(apiMock.appendBlock).toHaveBeenCalledWith('markdown', '==自动兜底==绝不失败 [🔖](sireader://open)', 'doc-inbox-1')
    expect(apiMock.addRiffCards).toHaveBeenCalledWith(['blk-001'], apiMock.DEFAULT_RIFF_DECK_ID)
    expect(res).toMatchObject({ blockId: 'blk-001', docId: 'doc-inbox-1', docName: FLASHCARD_INBOX_TITLE, kind: 'cloze' })
  })

  test('extracts exact cloze ranges and slices only cloze sub-quads for PDF', () => {
    const { plain, ranges } = extractClozeRanges('玄德曰：“==此天佑我也==”')
    expect(plain).toBe('玄德曰：“此天佑我也”')
    expect(ranges).toEqual([{ start: 5, end: 10, text: '此天佑我也' }])

    const fullQuad = {
      upperLeft: { x: 100, y: 10 },
      upperRight: { x: 210, y: 10 },
      lowerLeft: { x: 100, y: 24 },
      lowerRight: { x: 210, y: 24 },
    }
    const sliced = slicePdfQuadsForCloze([fullQuad], plain.length, ranges)
    expect(sliced).toHaveLength(1)
    expect(sliced[0].upperLeft.x).toBeCloseTo(150, 1)
    expect(sliced[0].upperRight.x).toBeCloseTo(200, 1)
  })

  test('suggests titles automatically for qa and heading cards', () => {
    expect(suggestFlashcardTitle('渐进阅读是指多书并行与摘录制卡的学习方法').front).toBe('渐进阅读')
    expect(suggestFlashcardTitle('为什么需要间隔重复？因为遗忘曲线呈指数衰减。')).toEqual({
      front: '为什么需要间隔重复？',
      back: '因为遗忘曲线呈指数衰减。',
    })
  })

  test('creates fallback deck when v3.9 rejects default deck id', async () => {
    apiMock.addRiffCards
      .mockRejectedValueOnce(new Error('flashcard entity was not found'))
      .mockResolvedValueOnce({})
    const res = await createFlashcardFromDraft({
      kind: 'cloze',
      front: '',
      back: '',
      clozeText: '==容错测试==',
      note: '',
    })
    expect(apiMock.createRiffDeck).toHaveBeenCalledWith('思阅闪卡')
    expect(apiMock.addRiffCards).toHaveBeenLastCalledWith(['blk-001'], 'deck-auto-1')
    expect(res.blockId).toBe('blk-001')
  })

  test('updates existing SiYuan flashcard block in edit mode', async () => {
    const res = await updateFlashcardFromDraft('blk-edit-1', {
      kind: 'qa',
      front: '修改后的问题',
      back: '修改后的答案',
      clozeText: '',
      note: '补充备注',
      linkUrl: 'sireader://open',
      linkStyle: 'minimal',
    })
    expect(apiMock.updateBlock).toHaveBeenCalledWith(
      'markdown',
      '{{{row\n修改后的问题\n\n修改后的答案 [🔖](sireader://open)\n\n补充备注\n}}}',
      'blk-edit-1',
    )
    expect(res.blockId).toBe('blk-edit-1')
  })

  test('renders FlashcardDialog.vue without setup errors', async () => {
    const { JSDOM } = await import('jsdom')
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
    vi.stubGlobal('window', dom.window)
    vi.stubGlobal('document', dom.window.document)
    vi.stubGlobal('location', dom.window.location)
    vi.stubGlobal('WebSocket', class { close() {} })
    vi.stubGlobal('NodeFilter', dom.window.NodeFilter)
    vi.stubGlobal('localStorage', dom.window.localStorage)
    const { default: FlashcardDialog } = await import('@/flashcard/FlashcardDialog.vue')
    expect(typeof await renderToString(h(FlashcardDialog))).toBe('string')
    const { default: ReaderMarks } = await import('@/marks/ReaderMarks.vue')
    const { getMarkType } = await import('@/marks/useReaderMarks')
    expect(getMarkType({ type: 'highlight', text: '纯划线' })).toBe('highlight')
    expect(getMarkType({ type: 'note', text: '旧库纯划线无批注', note: '' })).toBe('highlight')
    expect(getMarkType({ type: 'highlight', text: '带批注划线', note: '我的想法' })).toBe('note')
    expect(getMarkType({ type: 'bookmark', text: '书签' })).toBe('bookmark')
    expect(getMarkType({ type: 'highlight', text: '闪卡', flashcard: { kind: 'cloze' } })).toBe('flashcard')
    const sampleMarks = [
      { id: 'm1', type: 'highlight', text: '普通高亮', color: 'yellow', timestamp: 1700000001000 },
      { id: 'fc1', type: 'highlight', text: '挖空原句', timestamp: 1700000002000, flashcard: { kind: 'cloze', front: '', back: '挖空原句', clozeText: '这是==核心概念==的挖空', note: '', blockId: 'b1' } },
      { id: 'fc2', type: 'highlight', text: '问答答案', timestamp: 1700000003000, flashcard: { kind: 'qa', front: '什么是闪卡？', back: '主动回忆工具', clozeText: '', note: '', blockId: 'b2' } },
      { id: 'fc3', type: 'highlight', text: '标题正文', timestamp: 1700000004000, flashcard: { kind: 'heading', front: '核心结论', back: '结论展开说明', clozeText: '', note: '', blockId: 'b3' } },
      { id: 'fc4', type: 'highlight', text: '摘录内容', timestamp: 1700000005000, flashcard: { kind: 'excerpt', front: '', back: '一段经典摘录', clozeText: '', note: '', blockId: 'b4' } },
    ]
    const html = await renderToString(h(ReaderMarks, {
      context: {
        activeReader: { marks: { getAnnotations: () => sampleMarks, getBookmarks: () => [] } },
      },
    }))
    expect(html).toContain('sr-fc-blank is-hidden')
    expect(html).toContain('核心概念')
    expect(html).toContain('什么是闪卡？')
    expect(html).not.toContain('主动回忆工具')
    expect(html).toContain('点击显示答案')
    expect(html).toContain('核心结论')
    expect(html).not.toContain('结论展开说明')
    expect(html).toContain('一段经典摘录')
    vi.unstubAllGlobals()
  }, 15000)
})
