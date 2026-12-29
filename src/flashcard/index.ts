import { t } from '@/i18n'
import {
  DEFAULT_RIFF_DECK_ID,
  addRiffCards,
  appendBlock,
  createDocWithMd,
  createRiffDeck,
  getRiffDecks,
  lsNotebooks,
  sql,
  updateBlock,
} from '@/api'

export type FlashcardKind = 'cloze' | 'qa' | 'heading' | 'excerpt'
export type FlashcardLinkStyle = 'minimal' | 'short' | 'none'

export interface FlashcardDeck {
  id: string
  name: string
}

export interface ClozeSegment {
  text: string
  blank?: boolean
}

export interface FlashcardDraft {
  kind: FlashcardKind
  front: string
  back: string
  clozeText: string
  note: string
  linkUrl?: string
  linkStyle?: FlashcardLinkStyle
  linkMarkdown?: string
  bookTitle?: string
  chapter?: string
  bookUrl?: string
  deckId?: string
  docId?: string
  docName?: string
  bindToBook?: boolean
}

export interface FlashcardPreview {
  kind: FlashcardKind
  front: string
  back: string
  cloze?: ClozeSegment[]
  hasAnswer: boolean
}

export interface FlashcardCreatedResult {
  blockId: string
  docId: string
  docName: string
  kind: FlashcardKind
  front: string
  back: string
  clozeText: string
  note: string
}

export interface FlashcardStoredMeta {
  kind: FlashcardKind
  front: string
  back: string
  clozeText: string
  note: string
  blockId: string
  linkUrl?: string
  linkStyle?: FlashcardLinkStyle
  docId?: string
  docName?: string
}

export interface FlashcardStudioPayload {
  text: string
  note?: string
  linkUrl?: string
  linkMarkdown?: string
  chapter?: string
  bookUrl: string
  bookTitle: string
  isPdf?: boolean
  anchor?: { x: number; y: number }
  /** 传入已有闪卡数据时进入「编辑闪卡」模式，复用同一个浮层卡片 */
  editing?: FlashcardStoredMeta
  isMasked?: boolean
  onToggleMask?: () => void | Promise<void>
  onDelete?: () => void | Promise<void>
  onCreated?: (result: FlashcardCreatedResult) => void | Promise<void>
}

export const FLASHCARD_INBOX_TITLE = '思阅闪卡箱'
export const FLASHCARD_STUDIO_EVENT = 'sireader:open-flashcard-studio'

/** 根据原文自动提取问答/标题题干，减少手动输入成本 */
export function suggestFlashcardTitle(text = '', chapter = ''): { front: string; back: string } {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return { front: chapter.trim(), back: '' }

  // 1. 识别「概念：解释 / 概念是指... / 概念——...」结构
  const defMatch = clean.match(/^([^，。！？；：:\-—]{2,20}?)(?:是指|指的是|意味着|定义为|：|:|——)(.{4,})$/)
  if (defMatch) {
    const term = defMatch[1].trim()
    return { front: term, back: clean }
  }

  // 2. 如果原文首句本身是问句，直接拆成正面+背面
  const qMatch = clean.match(/^([^。！？?!\n]{3,40}[？?])\s*(.+)$/)
  if (qMatch) {
    return { front: qMatch[1].trim(), back: qMatch[2].trim() }
  }

  // 3. 否则取首句精简短语（最多 18 字），或回退章节名
  const firstClause = clean.split(/[。！？；\n]/)[0]?.trim() || ''
  if (firstClause.length >= 4 && firstClause.length <= 22) {
    return { front: firstClause, back: clean }
  }
  if (chapter.trim()) {
    return { front: `${chapter.trim()} · 要点`, back: clean }
  }
  return { front: `${clean.slice(0, 16)}…`, back: clean }
}

/** 清洗冗长书名（去除括号副标题与冗余修饰，截断至 12 字以内） */
export function compactBookTitle(title = '', maxLen = 12): string {
  const cleaned = String(title || '')
    .replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const base = cleaned || String(title || '').trim()
  return base.length > maxLen ? `${base.slice(0, maxLen)}…` : base
}

/** 按样式生成紧凑回链：minimal -> [🔖](url)，short -> [短书名 🔖](url)，none -> '' */
export function formatFlashcardLink(
  linkUrl?: string,
  style: FlashcardLinkStyle = 'minimal',
  bookTitle = '',
  fallbackMarkdown = '',
): string {
  if (style === 'none') return ''
  const url = String(linkUrl || '').trim()
  if (!url) return fallbackMarkdown.trim()
  if (style === 'short') {
    const label = compactBookTitle(bookTitle)
    return label ? `[${label} 🔖](${url})` : `[🔖](${url})`
  }
  return `[🔖](${url})`
}

export function openFlashcardStudio(payload: FlashcardStudioPayload) {
  window.dispatchEvent(new CustomEvent(FLASHCARD_STUDIO_EVENT, { detail: payload }))
}

/** 将选中区间包裹为思源高亮挖空语法 ==text== */
export function wrapClozeSelection(source: string, start: number, end: number): { text: string; start: number; end: number } {
  if (start >= end) return { text: source, start, end }
  const selected = source.slice(start, end)
  const trimmed = selected.trim()
  if (!trimmed) return { text: source, start, end }
  // 如果本身已被 ==...== 包裹，则取消挖空
  if (selected.startsWith('==') && selected.endsWith('==') && selected.length > 4) {
    const inner = selected.slice(2, -2)
    return { text: source.slice(0, start) + inner + source.slice(end), start, end: start + inner.length }
  }
  const wrapped = `==${selected}==`
  return { text: source.slice(0, start) + wrapped + source.slice(end), start, end: start + wrapped.length }
}

export interface ClozeRange {
  start: number
  end: number
  text: string
}

/** 提取 ==...== 挖空词在纯文本中的精确起止字符区间（支持一句多空） */
export function extractClozeRanges(clozeText = ''): { plain: string; ranges: ClozeRange[] } {
  const ranges: ClozeRange[] = []
  let plain = ''
  for (const seg of parseClozeSegments(clozeText)) {
    const start = plain.length
    plain += seg.text
    if (seg.blank) ranges.push({ start, end: plain.length, text: seg.text })
  }
  return { plain, ranges }
}

export interface PdfQuad {
  upperLeft: { x: number; y: number }
  upperRight: { x: number; y: number }
  lowerLeft: { x: number; y: number }
  lowerRight: { x: number; y: number }
}

/** 按挖空词在原文中的字符比例，从 PDF 行级 quadPoints 中精准切出仅覆盖挖空词的子 quad */
export function slicePdfQuadsForCloze(quads: PdfQuad[], totalLen: number, ranges: ClozeRange[]): PdfQuad[] {
  if (!quads.length || totalLen <= 0 || !ranges.length) return []
  const widths = quads.map(q => Math.max(0, (q.upperRight?.x ?? 0) - (q.upperLeft?.x ?? 0)))
  const totalWidth = widths.reduce((sum, w) => sum + w, 0)
  if (totalWidth <= 0) return []

  const result: PdfQuad[] = []
  for (const r of ranges) {
    const targetStart = (Math.max(0, r.start) / totalLen) * totalWidth
    const targetEnd = (Math.min(totalLen, r.end) / totalLen) * totalWidth
    if (targetEnd <= targetStart) continue
    let acc = 0
    for (let i = 0; i < quads.length; i++) {
      const w = widths[i]
      const segStart = acc
      const segEnd = acc + w
      acc = segEnd
      if (w <= 0 || targetEnd <= segStart || targetStart >= segEnd) continue
      const f0 = Math.max(0, (targetStart - segStart) / w)
      const f1 = Math.min(1, (targetEnd - segStart) / w)
      if (f1 <= f0) continue
      const q = quads[i]
      const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      })
      result.push({
        upperLeft: lerp(q.upperLeft, q.upperRight, f0),
        upperRight: lerp(q.upperLeft, q.upperRight, f1),
        lowerLeft: lerp(q.lowerLeft, q.lowerRight, f0),
        lowerRight: lerp(q.lowerLeft, q.lowerRight, f1),
      })
    }
  }
  return result
}

/** 解析 ==...== 为挖空片段数组，用于所见即所得预览 */
export function parseClozeSegments(text: string): ClozeSegment[] {
  const out: ClozeSegment[] = []
  const re = /==([^=\n]+)==/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) out.push({ text: text.slice(last, match.index) })
    out.push({ text: match[1], blank: true })
    last = match.index + match[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

export function previewFlashcard(draft: Pick<FlashcardDraft, 'kind' | 'front' | 'back' | 'clozeText' | 'note'>): FlashcardPreview {
  const note = draft.note.trim()
  if (draft.kind === 'cloze') {
    const raw = draft.clozeText.trim()
    const segments = parseClozeSegments(raw)
    const hasBlank = segments.some(s => s.blank)
    return {
      kind: 'cloze',
      front: raw,
      back: note ? `${raw}\n\n${note}` : raw,
      cloze: hasBlank ? segments : undefined,
      hasAnswer: hasBlank || !!note,
    }
  }
  if (draft.kind === 'qa' || draft.kind === 'heading') {
    const front = draft.front.trim() || '（请输入问题）'
    const back = [draft.back.trim(), note].filter(Boolean).join('\n\n') || '（请输入答案）'
    return { kind: draft.kind, front, back, hasAnswer: true }
  }
  const content = [draft.back.trim() || draft.clozeText.trim(), note].filter(Boolean).join('\n\n')
  return { kind: 'excerpt', front: content, back: content, hasAnswer: false }
}

/** 生成符合思源原生闪卡识别规范的 Markdown */
export function buildFlashcardMarkdown(draft: Pick<FlashcardDraft, 'kind' | 'front' | 'back' | 'clozeText' | 'note' | 'linkUrl' | 'linkStyle' | 'linkMarkdown' | 'bookTitle'>): string {
  const note = draft.note.trim()
  const link = formatFlashcardLink(draft.linkUrl, draft.linkStyle || 'minimal', draft.bookTitle || '', draft.linkMarkdown || '')

  if (draft.kind === 'cloze') {
    const body = draft.clozeText.trim()
    if (!body) return ''
    const main = link ? `${body} ${link}` : body
    return note ? `${main}\n${note}` : main
  }

  if (draft.kind === 'qa' || draft.kind === 'heading') {
    const q = draft.front.trim(), a = draft.back.trim()
    if (!q && !a) return ''
    const answerLine = [a, link].filter(Boolean).join(' ')
    if (draft.kind === 'qa') return `{{{row\n${[q || '思考一下：', answerLine, note].filter(Boolean).join('\n\n')}\n}}}`
    return [`### ${q || '要点回顾'}`, answerLine, note].filter(Boolean).join('\n\n')
  }

  const body = (draft.back || draft.clozeText).trim()
  if (!body) return ''
  const main = link ? `${body} ${link}` : body
  const quoteLines = main.split('\n').map(line => `> ${line}`).join('\n')
  return note ? `${quoteLines}\n>\n> ${note}` : quoteLines
}

/** 加载思源真实可写入卡包（仅读取 /api/riff/getRiffDecks，避免把 3.9+ reviewSet ID 误传给 addRiffCards 触发 entity not found） */
export async function loadFlashcardDecks(): Promise<FlashcardDeck[]> {
  const riffDecks = await getRiffDecks().catch(() => [])
  const list = riffDecks
    .filter(d => d?.id)
    .map(d => ({ id: d.id, name: d.name || t('fcDefaultDeck', '默认卡包') }))
  if (list.length) return list
  return [{ id: DEFAULT_RIFF_DECK_ID, name: t('fcDefaultDeck', '默认卡包') }]
}

/** 自动查找或创建默认兜底文档「思阅闪卡箱」，保证未绑定文档时制卡绝不失败 */
export async function ensureFlashcardInboxDoc(): Promise<{ id: string; name: string }> {
  const escaped = FLASHCARD_INBOX_TITLE.replace(/'/g, "''")
  const rows = await sql(`SELECT id, content FROM blocks WHERE type = 'd' AND content = '${escaped}' LIMIT 1`).catch(() => [])
  if (Array.isArray(rows) && rows[0]?.id) {
    return { id: rows[0].id, name: rows[0].content || FLASHCARD_INBOX_TITLE }
  }
  const nbRes = await lsNotebooks().catch(() => null)
  const notebooks = (nbRes?.notebooks || []).filter((n: any) => !n.closed)
  if (!notebooks.length) {
    throw new Error(t('fcNoOpenNotebook', '未找到已打开的思源笔记本，请先打开至少一个笔记本'))
  }
  const docId = await createDocWithMd(notebooks[0].id, `/${FLASHCARD_INBOX_TITLE}`, `# ${FLASHCARD_INBOX_TITLE}\n`)
  if (!docId || typeof docId !== 'string') {
    throw new Error(t('fcCreateInboxFailed', '自动创建闪卡箱文档失败'))
  }
  return { id: docId, name: FLASHCARD_INBOX_TITLE }
}

/** 3 级目标文档解析：手动指定 → 本书绑定文档 → 自动创建/复用「思阅闪卡箱」 */
export async function resolveFlashcardTargetDoc(bookUrl?: string, preferredDocId?: string, preferredDocName?: string): Promise<{ id: string; name: string; isInbox: boolean }> {
  if (preferredDocId) return { id: preferredDocId, name: preferredDocName || preferredDocId, isInbox: false }
  if (bookUrl) {
    const { bookshelfManager } = await import('@/bookshelf/bookshelf')
    const book = await bookshelfManager.getBook(bookUrl).catch(() => null)
    if (book?.bindDocId) return { id: book.bindDocId, name: book.bindDocName || book.title || book.bindDocId, isInbox: false }
  }
  const inbox = await ensureFlashcardInboxDoc()
  return { ...inbox, isInbox: true }
}

function extractCreatedBlockId(result: any): string {
  const ops = Array.isArray(result) ? result[0]?.doOperations : result?.doOperations
  const first = Array.isArray(ops) ? ops.find((op: any) => op?.id) : null
  return String(first?.id || '')
}

/** 执行完整制卡流程：构建规范 Markdown → 写入目标文档 → 注册为思源闪卡 → 可选绑定文档 */
export async function createFlashcardFromDraft(draft: FlashcardDraft): Promise<FlashcardCreatedResult> {
  const md = buildFlashcardMarkdown(draft)
  if (!md) throw new Error(t('fcEmptyContent', '卡片内容不能为空'))

  const target = await resolveFlashcardTargetDoc(draft.bookUrl, draft.docId, draft.docName)
  const appendRes = await appendBlock('markdown', md, target.id)
  const blockId = extractCreatedBlockId(appendRes)
  if (!blockId) throw new Error(t('fcWriteBlockFailed', '写入思源块失败'))

  let deckId = draft.deckId || ''
  if (!deckId) {
    const existing = await getRiffDecks().catch(() => [])
    deckId = existing[0]?.id || DEFAULT_RIFF_DECK_ID
  }
  try {
    await addRiffCards([blockId], deckId)
  } catch (err) {
    // 若所选卡包在 v3.9 中不存在（如旧内置 ID），自动获取或创建一个有效卡包重试
    const existing = await getRiffDecks().catch(() => [])
    let fallbackId = existing.find(d => d?.id && d.id !== deckId)?.id || ''
    if (!fallbackId) {
      const created = await createRiffDeck('思阅闪卡').catch(() => null)
      fallbackId = created?.id || ''
    }
    if (!fallbackId) throw err
    await addRiffCards([blockId], fallbackId)
  }

  if (draft.bindToBook && draft.bookUrl && target.id) {
    const { bookshelfManager } = await import('@/bookshelf/bookshelf')
    await bookshelfManager.updateBook(draft.bookUrl, { bindDocId: target.id, bindDocName: target.name }).catch(() => {})
  }

  return {
    blockId,
    docId: target.id,
    docName: target.name,
    kind: draft.kind,
    front: draft.front.trim(),
    back: draft.back.trim(),
    clozeText: draft.clozeText.trim(),
    note: draft.note.trim(),
  }
}

/** 编辑已有闪卡：同步更新思源块内容 */
export async function updateFlashcardFromDraft(blockId: string, draft: FlashcardDraft): Promise<FlashcardCreatedResult> {
  const md = buildFlashcardMarkdown(draft)
  if (!md) throw new Error(t('fcEmptyContent', '卡片内容不能为空'))
  if (blockId) {
    await updateBlock('markdown', md, blockId)
  }
  return {
    blockId,
    docId: draft.docId || '',
    docName: draft.docName || FLASHCARD_INBOX_TITLE,
    kind: draft.kind,
    front: draft.front.trim(),
    back: draft.back.trim(),
    clozeText: draft.clozeText.trim(),
    note: draft.note.trim(),
  }
}
