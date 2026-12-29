import { extractClozeRanges, openFlashcardStudio, slicePdfQuadsForCloze, type FlashcardCreatedResult } from '@/flashcard'
import { t } from '@/i18n'

export interface PdfFlashcardContext {
  bookUrl: string
  annotations: any
  metadata: Map<string, any>
  annotationId: (item: any) => string
  changeMetadata: (item: any, updates: any) => Promise<void>
}

export interface PdfSelectionSegment {
  page: any
  quadPoints: any[]
}

const maskPalette = (): Record<string, string> => document.documentElement.getAttribute('data-theme-mode') === 'dark'
  ? { cloze: '#3730a3', qa: '#4c1d95', heading: '#115e59' }
  : { cloze: '#c7d2fe', qa: '#ddd6fe', heading: '#99f6e4' }

const formatFlashcardContents = (res: Pick<FlashcardCreatedResult, 'kind' | 'front' | 'note'>) => {
  const isQAOrHeading = res.kind === 'qa' || res.kind === 'heading'
  const label = isQAOrHeading ? (res.front || (res.kind === 'heading' ? t('fcHeadingCard', '标题卡') : t('fcQaCard', '问答卡'))) : ''
  const prefix = res.kind === 'heading' ? '# ' : 'Q · '
  return [label ? `${prefix}${label}` : '', res.note].filter(Boolean).join('\n')
}

export async function createPdfFlashcardMarks(
  res: FlashcardCreatedResult,
  markText: string,
  segments: PdfSelectionSegment[],
  ctx: Pick<PdfFlashcardContext, 'annotations' | 'metadata'>,
) {
  const palette = maskPalette()
  const { plain, ranges } = res.kind === 'cloze' ? extractClozeRanges(res.clozeText) : { plain: '', ranges: [] }

  if (ranges.length && segments.length) {
    // 挖空：整句淡靛蓝底 + 仅关键词子区域覆遮罩
    const flatQuads = segments.flatMap(s => s.quadPoints)
    const totalChars = Math.max(plain.length, markText.length)
    for (const { page, quadPoints } of segments) {
      const nmBg = crypto.randomUUID()
      ctx.metadata.set(nmBg, { blockId: res.blockId, text: markText, flashcardBackdrop: true })
      await ctx.annotations.create(page, {
        subtype: 'highlight', nm: nmBg, quadPoints,
        color: '#6366f1', opacity: 0.2, blendMode: 'normal',
      })
    }
    const clozeQuads = segments.length === 1
      ? slicePdfQuadsForCloze(segments[0].quadPoints, totalChars, ranges)
      : slicePdfQuadsForCloze(flatQuads, totalChars, ranges)
    if (clozeQuads.length) {
      const nmMask = crypto.randomUUID()
      ctx.metadata.set(nmMask, { blockId: res.blockId, text: markText, masked: true, flashcard: res, ...(res.note ? { note: res.note } : {}) })
      await ctx.annotations.create(segments[0].page, {
        subtype: 'highlight', nm: nmMask, quadPoints: clozeQuads,
        color: palette.cloze, opacity: 0.96, blendMode: 'normal',
        ...(res.note ? { contents: res.note } : {}),
      })
    }
    return
  }

  const isQAOrHeading = res.kind === 'qa' || res.kind === 'heading'
  const contents = formatFlashcardContents(res)
  for (const { page, quadPoints } of segments) {
    const nm = crypto.randomUUID()
    ctx.metadata.set(nm, {
      blockId: res.blockId, text: markText, flashcard: res,
      ...(isQAOrHeading ? { masked: true } : {}),
      ...(contents ? { note: contents } : {}),
    })
    await ctx.annotations.create(page, {
      subtype: 'highlight', nm, quadPoints,
      color: isQAOrHeading ? palette[res.kind] : '#f59e0b',
      opacity: isQAOrHeading ? 0.95 : 0.18,
      blendMode: 'normal',
      ...(contents ? { contents } : {}),
    })
    // 摘录卡叠加原生暖金下划线，与普通高亮区分
    if (res.kind === 'excerpt') {
      const nmLine = crypto.randomUUID()
      ctx.metadata.set(nmLine, { blockId: res.blockId, text: markText, flashcardBackdrop: true })
      await ctx.annotations.create(page, {
        subtype: 'underline', nm: nmLine, quadPoints,
        color: '#d97706', opacity: 0.78, blendMode: 'normal',
      })
    }
  }
}

export function openPdfFlashcardEditor(item: any, ctx: PdfFlashcardContext, anchor?: { x: number; y: number }) {
  const meta = ctx.metadata.get(ctx.annotationId(item))
  if (!meta?.flashcard) return
  openFlashcardStudio({
    text: meta.text || '',
    bookUrl: ctx.bookUrl,
    bookTitle: '',
    isPdf: true,
    anchor,
    editing: meta.flashcard,
    isMasked: meta.masked ? (item.opacity ?? 1) >= 0.8 : false,
    onToggleMask: meta.masked ? async () => {
      const cur = ctx.annotations.get(item.ref) || item
      await ctx.annotations.update(item.ref, { opacity: (cur?.opacity ?? 1) >= 0.8 ? 0.14 : 0.96 }).catch(() => {})
    } : undefined,
    onDelete: async () => {
      await ctx.annotations.delete(item.ref).catch(() => {})
    },
    onCreated: async (res) => {
      const contents = formatFlashcardContents(res)
      await ctx.changeMetadata(item, { flashcard: { ...meta.flashcard, ...res }, note: contents })
      if (contents) await ctx.annotations.update(item.ref, { contents }).catch(() => {})
    },
  })
}

export function handlePdfFlashcardSelect(item: any, ctx: PdfFlashcardContext, anchor?: { x: number; y: number }): boolean {
  if (!item || item.subtype !== 'highlight') return false
  const meta = ctx.metadata.get(ctx.annotationId(item))
  if (!meta?.flashcard) return false
  ctx.annotations.selection?.clear?.()
  if (meta.masked) {
    const nextOpacity = (item.opacity ?? 1) >= 0.8 ? 0.14 : 0.96
    void ctx.annotations.update(item.ref, { opacity: nextOpacity }).catch(() => {})
  } else {
    openPdfFlashcardEditor(item, ctx, anchor)
  }
  return true
}
