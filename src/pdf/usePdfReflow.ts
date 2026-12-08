import { ref } from 'vue'
import { diagnosticLog } from '@/core/diagnostics'
import { deleteEmbedPdfAnnotation, upsertEmbedPdfAnnotation } from '@/core/storage'
import {
  buildReflowPdfBatch,
  flattenSdtBlock,
  mapReflowRectsToSdtRange,
  mapSdtRangeToReflowRects,
  type ReflowBlockInput,
  type ReflowLayoutPage,
  type ReflowPdfOptions,
} from './pdfBuilder'
import { extractEmbedPdfPageRange } from './reflow'
import {
  assembleSDT,
  embedPdfAnnotationToPdfPosition,
  mapperFor,
  pdfPositionToEmbedPdfQuads,
  type BuiltSdtPage,
  type EmbedPdfPageInfo,
  type SDTDocument,
  type SireaderDocCapability,
} from './sdt'

const INITIAL_BEFORE = 1
const INITIAL_AFTER = 4
const EXTEND_BATCH = 6
const EXTEND_TRIGGER = 3

const TEXT_ANNOT_SUBTYPES = new Set(['highlight', 'underline', 'squiggly', 'strikeout'])

export interface PdfReflowContext {
  getViewer: () => any
  getDocumentId: () => string
  getInitialDocumentId: () => string
  getSignal: () => AbortSignal | null
  attach: (id: string, signal: AbortSignal, targetPage?: number) => Promise<void>
  flush: () => Promise<void>
  setStatus: (text: string) => void
  getTitle: () => string | undefined
  getLoadingLabel: () => string
  getFontSize: () => number
  getThemePalette: () => { bg: string; fg: string }
  annotationId: (annotation: any) => string
  onFailure: (error: unknown) => void
}

/**
 * EmbedPDF-native reflow PDF controller (zero MuPDF, zero DOM overlay).
 *
 * - Extracts text/layout on demand from the live source PDF via `sireaderDoc`
 *   (with automatic SiYuan OCR fallback for scanned pages).
 * - Renders reflowed pages into a genuine PDF byte stream (`pdfBuilder.ts`)
 *   and opens it directly in EmbedPDF so 100% of native EmbedPDF tools
 *   (annotations, search, zoom, ink, stamps, export) work out of the box.
 * - Uses EmbedPDF 3.6's native `pageEdit.insertFromBytes` to append/prepend
 *   new reflowed pages IN-PLACE as the user scrolls through large PDFs.
 * - Projects annotations bidirectionally between the reflow PDF and the
 *   original PDF using exact SDT character coordinates (`PDFPositionMapper`).
 */
export function usePdfReflow(ctx: PdfReflowContext) {
  const active = ref(false)

  let sourceDocId = ''
  let reflowDocId = ''
  let rawPages: EmbedPdfPageInfo[] = []
  let builtBySourcePage = new Map<number, BuiltSdtPage>()
  let currentSdt: SDTDocument | null = null
  let windowStart = 0
  let windowEnd = -1
  let pageMap: number[] = []
  let layoutPages: ReflowLayoutPage[] = []
  /** Map reflow annotation id -> projected original PDF annotation id(s) for updates/deletes. */
  const syncedSourceIds = new Map<string, string[]>()
  /** Reflow annotation ids created by forward-projecting existing source highlights (skip echoing back). */
  const projectedReflowIds = new Set<string>()
  let busy = false

  const isReflowDoc = (id?: string) => !!reflowDocId && (id || ctx.getDocumentId()) === reflowDocId
  const getReflowDocId = () => reflowDocId
  const getPageMap = () => (active.value ? pageMap : undefined)
  const sourcePageOf = (reflowPageIndex: number) => pageMap[reflowPageIndex] ?? 0
  const totalSourcePages = () => rawPages.length

  const reflowOptions = (): ReflowPdfOptions => {
    const palette = ctx.getThemePalette()
    const baseSize = Math.max(11, Math.min(24, Math.round((ctx.getFontSize() || 17) * 0.82)))
    return {
      pageWidth: 460,
      pageHeight: 720,
      marginX: 34,
      marginY: 36,
      fontSize: baseSize,
      lineHeight: 1.65,
      // Always render crisp Retina Canvas typography + invisible Identity-H/ToUnicode PDF text layer
      // so both Desktop Electron and Web browsers show native OS CJK fonts with zero blank pages.
      useVectorCjk: false,
      backgroundColor: palette.bg,
      textColor: palette.fg,
    }
  }

  /** Rebuild the unified `SDTDocument` across all extracted source pages and return flattened blocks for `[from..to]`. */
  const assembleRangeBlocks = (from: number, to: number): ReflowBlockInput[] => {
    const ordered: BuiltSdtPage[] = rawPages.map(p => builtBySourcePage.get(p.index) || {
      pageIndex: p.index,
      viewRect: [0, 0, p.size.width, p.size.height],
      rotation: p.rotation || 0,
      userUnit: p.userUnit || 1,
      label: p.label ?? String(p.index + 1),
      blocks: [],
    })
    currentSdt = assembleSDT(ordered, { title: ctx.getTitle() })
    const items: ReflowBlockInput[] = []
    for (let i = 0; i < currentSdt.content.length; i++) {
      const flat = flattenSdtBlock(currentSdt.content[i], i, from)
      if (flat.pageIndex >= from && flat.pageIndex <= to) {
        items.push(flat)
      }
    }
    return items
  }

  /** Project existing highlights from the source PDF onto a slice of newly inserted reflow pages. */
  const projectSourceHighlightsToPages = async (
    reflowStartIdx: number,
    reflowEndIdx: number,
    signal: AbortSignal,
  ) => {
    const viewer = ctx.getViewer()
    if (!viewer || !sourceDocId || !reflowDocId || !currentSdt) return
    const srcAnnot = viewer.forDocument(sourceDocId).tryGet('annotation')
    const refAnnot = viewer.forDocument(reflowDocId).tryGet('annotation')
    if (!srcAnnot || !refAnnot) return

    const mapper = mapperFor(currentSdt)
    const refPages = viewer.documents.listPages(reflowDocId) || []

    for (const item of srcAnnot.list?.() || []) {
      if (signal.aborted) return
      if (!TEXT_ANNOT_SUBTYPES.has(item.subtype)) continue
      const srcPageIdx = viewer.documents.getPageIndex(item.ref?.page, sourceDocId)
      const pos = embedPdfAnnotationToPdfPosition(item, srcPageIdx)
      if (!pos) continue
      const sdtPos = mapper.sourceToSDTPosition(pos)
      if (!sdtPos) continue

      for (let rp = reflowStartIdx; rp <= reflowEndIdx; rp++) {
        const rects = mapSdtRangeToReflowRects(layoutPages[rp], sdtPos.start, sdtPos.end)
        if (!rects.length) continue
        const targetPage = refPages[rp]
        if (!targetPage?.ref) continue
        const nm = `sireader-proj:${ctx.annotationId(item)}:${rp}`
        projectedReflowIds.add(nm)
        try {
          await refAnnot.create(targetPage.ref, {
            subtype: item.subtype,
            nm,
            quadPoints: pdfPositionToEmbedPdfQuads(rects),
            color: item.color || '#ffe066',
          })
        }
        catch { /* ignore duplicate/readonly */ }
      }
    }
  }

  /**
   * Sync an annotation created/updated/deleted on the reflow PDF back to the
   * original PDF's storage AND live `sourceDocId` annotation layer.
   */
  const syncAnnotationToSource = async (
    type: 'create' | 'update' | 'delete',
    record: any,
    native: any,
    storageKey: string,
    onPersisted?: (event: any) => void,
  ) => {
    if (!record?.id || projectedReflowIds.has(record.id)) return
    const viewer = ctx.getViewer()
    const srcAnnot = viewer && sourceDocId ? viewer.forDocument(sourceDocId).tryGet('annotation') : null
    const srcPages = viewer && sourceDocId ? viewer.documents.listPages(sourceDocId) || [] : []

    if (type === 'delete') {
      const targetIds = syncedSourceIds.get(record.id) || [`sireader-reflow:${record.id}`]
      syncedSourceIds.delete(record.id)
      for (const srcId of targetIds) {
        if (storageKey) {
          await deleteEmbedPdfAnnotation(storageKey, srcId, () => onPersisted?.({
            type: 'delete',
            annotation: { ...record, id: srcId },
            storageKey,
          }))
        }
        if (srcAnnot) {
          const live = (srcAnnot.list?.() || []).find((a: any) => ctx.annotationId(a) === srcId)
          if (live?.ref) await srcAnnot.delete(live.ref).catch(() => {})
        }
      }
      return
    }

    const reflowPageIdx = typeof record.pageIndex === 'number' ? record.pageIndex : 0
    const layoutPage = layoutPages[reflowPageIdx]
    const fallbackSourcePage = pageMap[reflowPageIdx] ?? 0

    // Map text annotations back to exact original PDF coordinates via SDT + PDFPositionMapper
    let mappedPos: { pageIndex: number; rects: number[][]; nextPageRects?: number[][] } | null = null
    if (TEXT_ANNOT_SUBTYPES.has(native?.subtype || record.subtype) && currentSdt && layoutPage) {
      const reflowPos = embedPdfAnnotationToPdfPosition(native || record, reflowPageIdx)
      const sdtRange = reflowPos ? mapReflowRectsToSdtRange(layoutPage, reflowPos.rects) : null
      if (sdtRange) {
        const mapper = mapperFor(currentSdt)
        mappedPos = mapper.sdtToSourcePosition({
          start: sdtRange.start,
          end: sdtRange.end,
        })
      }
    }

    const targets: Array<{ pageIndex: number; rects?: number[][]; suffix: string }> = []
    if (mappedPos) {
      targets.push({ pageIndex: mappedPos.pageIndex, rects: mappedPos.rects, suffix: '' })
      if (mappedPos.nextPageRects?.length) {
        targets.push({ pageIndex: mappedPos.pageIndex + 1, rects: mappedPos.nextPageRects, suffix: ':next' })
      }
    }
    else {
      targets.push({ pageIndex: fallbackSourcePage, suffix: '' })
    }

    const createdIds: string[] = []
    for (const target of targets) {
      const srcId = `sireader-reflow:${record.id}${target.suffix}`
      createdIds.push(srcId)
      const quadPoints = target.rects ? pdfPositionToEmbedPdfQuads(target.rects) : undefined
      const srcRecord = {
        ...record,
        id: srcId,
        pageIndex: target.pageIndex,
        ...(quadPoints ? { quadPoints } : {}),
      }

      if (storageKey) {
        await upsertEmbedPdfAnnotation(
          storageKey,
          { annotation: srcRecord },
          () => onPersisted?.({
            type,
            annotation: srcRecord,
            storageKey,
          }),
        )
      }

      // Mirror live onto background sourceDocId so exiting reflow shows it immediately
      if (srcAnnot && quadPoints && srcPages[target.pageIndex]?.ref) {
        const existing = (srcAnnot.list?.() || []).find((a: any) => ctx.annotationId(a) === srcId)
        if (!existing) {
          await srcAnnot.create(srcPages[target.pageIndex].ref, {
            subtype: native?.subtype || 'highlight',
            nm: srcId,
            quadPoints,
            color: native?.color || record.color || '#ffe066',
          }).catch(() => {})
        }
      }
    }
    syncedSourceIds.set(record.id, createdIds)
  }

  /**
   * Called on `stage.onPageChanged` inside the reflow PDF:
   * seamlessly appends/prepends the next batch of source pages IN-PLACE via `pageEdit.insertFromBytes`.
   */
  const maybeExtend = async (currentReflowPage: number) => {
    if (!active.value || busy || !sourceDocId || !reflowDocId) return
    const signal = ctx.getSignal()
    const viewer = ctx.getViewer()
    if (!signal || !viewer) return

    const nearEnd = currentReflowPage >= layoutPages.length - EXTEND_TRIGGER && windowEnd < rawPages.length - 1
    const nearStart = currentReflowPage <= 1 && windowStart > 0
    if (!nearEnd && !nearStart) return

    const srcDocPlugin: SireaderDocCapability | null = viewer.forDocument(sourceDocId).tryGet('sireaderDoc')
    const pageEdit = viewer.forDocument(reflowDocId).tryGet('pageEdit')
    if (!srcDocPlugin || !pageEdit?.insertFromBytes) return

    busy = true
    const from = nearEnd ? windowEnd + 1 : Math.max(0, windowStart - EXTEND_BATCH)
    const to = nearEnd ? Math.min(rawPages.length - 1, windowEnd + EXTEND_BATCH) : windowStart - 1

    try {
      ctx.setStatus(`${ctx.getLoadingLabel()} ${from + 1}–${to + 1}/${rawPages.length}`)
      const { pages: extracted } = await extractEmbedPdfPageRange(
        srcDocPlugin,
        rawPages,
        from,
        to,
        signal,
        ({ pageIndex, stage }) => {
          const suffix = stage === 'ocr' ? ' · OCR 识别中…' : ''
          ctx.setStatus(`${ctx.getLoadingLabel()} ${pageIndex + 1}/${rawPages.length}${suffix}`)
        },
        (pageIndex, error) => diagnosticLog('warn', 'reflow.page.extract.failed', { page: pageIndex + 1, error: String((error as any)?.message || error) }),
      )
      signal.throwIfAborted()
      for (const p of extracted) builtBySourcePage.set(p.pageIndex, p)

      const blocks = assembleRangeBlocks(from, to)
      const opts = await reflowOptions()
      const batch = buildReflowPdfBatch(blocks, opts)
      signal.throwIfAborted()

      if (nearEnd) {
        const oldLen = layoutPages.length
        await pageEdit.insertFromBytes(batch.bytes, { position: 'end', signal })
        pageMap = [...pageMap, ...batch.pageMap]
        layoutPages = [...layoutPages, ...batch.pages]
        windowEnd = to
        void projectSourceHighlightsToPages(oldLen, layoutPages.length - 1, signal).catch(() => {})
      }
      else {
        const added = batch.pages.length
        await pageEdit.insertFromBytes(batch.bytes, { position: 'start', signal })
        pageMap = [...batch.pageMap, ...pageMap]
        layoutPages = [...batch.pages, ...layoutPages]
        windowStart = from
        // Keep the user visually on the same page after prepending pages at the start
        const stage = viewer.forDocument(reflowDocId).tryGet('stage')
        stage?.goToPage?.(currentReflowPage + added, { behavior: 'instant' })
        void projectSourceHighlightsToPages(0, added - 1, signal).catch(() => {})
      }
    }
    catch (error) {
      if (!signal.aborted) ctx.onFailure(error)
    }
    finally {
      busy = false
      if (!ctx.getSignal()?.aborted) ctx.setStatus('')
    }
  }

  /** Toggle between the original PDF and the EmbedPDF-native reflow PDF. */
  const toggle = async () => {
    const viewer = ctx.getViewer()
    const signal = ctx.getSignal()
    if (busy || !viewer || !signal) return

    // Exit reflow -> return instantly to background sourceDocId at the mapped source page
    if (active.value && sourceDocId) {
      busy = true
      try {
        await ctx.flush()
        const stage = viewer.forDocument(reflowDocId).tryGet('stage')
        const reflowIdx = stage?.getCurrentPageIndex?.() ?? 0
        const targetSourcePage = sourcePageOf(reflowIdx)
        const closingId = reflowDocId
        active.value = false
        reflowDocId = ''
        viewer.documents.setActive(sourceDocId)
        await ctx.attach(sourceDocId, signal, targetSourcePage)
        if (closingId) await viewer.documents.close(closingId).catch(() => {})
      }
      catch (error) {
        if (!signal.aborted) ctx.onFailure(error)
      }
      finally {
        busy = false
        ctx.setStatus('')
      }
      return
    }

    // Enter reflow
    const docId = ctx.getInitialDocumentId() || ctx.getDocumentId()
    const srcDocPlugin: SireaderDocCapability | null = viewer.forDocument(docId).tryGet('sireaderDoc')
    if (!srcDocPlugin) {
      ctx.onFailure(new Error('EmbedPDF 文档插件未就绪'))
      return
    }

    busy = true
    sourceDocId = docId
    builtBySourcePage = new Map()
    syncedSourceIds.clear()
    projectedReflowIds.clear()

    try {
      await ctx.flush()
      const stage = viewer.forDocument(docId).tryGet('stage')
      const startPage = stage?.getCurrentPageIndex?.() || 0

      ctx.setStatus(ctx.getLoadingLabel())
      const snapshot = await srcDocPlugin.listPages()
      rawPages = (snapshot?.pages || []).map((p: any, i: number) => ({
        index: typeof p.index === 'number' ? p.index : i,
        ref: p.ref,
        size: p.size || { width: 612, height: 792 },
        rotation: Number(p.rotation) || 0,
        userUnit: Number(p.userUnit) || 1,
        label: p.label ?? String(i + 1),
      }))
      if (!rawPages.length) throw new Error('当前 PDF 没有可重排的页面')

      const from = Math.max(0, startPage - INITIAL_BEFORE)
      const to = Math.min(rawPages.length - 1, startPage + INITIAL_AFTER)
      windowStart = from
      windowEnd = to

      const { pages: extracted } = await extractEmbedPdfPageRange(
        srcDocPlugin,
        rawPages,
        from,
        to,
        signal,
        ({ pageIndex, done, total, stage: s }) => {
          const suffix = s === 'ocr' ? ' · OCR 识别中…' : ''
          ctx.setStatus(`${ctx.getLoadingLabel()} ${done + 1}/${total}（第 ${pageIndex + 1} 页）${suffix}`)
        },
        (pageIndex, error) => diagnosticLog('warn', 'reflow.page.extract.failed', { page: pageIndex + 1, error: String((error as any)?.message || error) }),
      )
      signal.throwIfAborted()
      for (const p of extracted) builtBySourcePage.set(p.pageIndex, p)

      const blocks = assembleRangeBlocks(from, to)
      const opts = await reflowOptions()
      const batch = buildReflowPdfBatch(blocks, opts)
      signal.throwIfAborted()

      pageMap = batch.pageMap
      layoutPages = batch.pages

      const nextId = `sireader-reflow-${crypto.randomUUID()}`
      reflowDocId = nextId
      const opened = await viewer.documents.open(
        { kind: 'bytes', bytes: batch.bytes.slice(0), id: nextId },
        { name: `${ctx.getTitle()?.split(/[\\/]/).pop() || 'document'}-reflow.pdf`, activate: false, signal },
      )
      if (opened?.document?.status !== 'ready') throw new Error('重排 PDF 加载失败')
      signal.throwIfAborted()

      active.value = true
      viewer.documents.setActive(nextId)
      const targetReflowPage = Math.max(0, pageMap.indexOf(startPage))
      viewer.forDocument(nextId).tryGet('stage')?.zoomTo?.({ mode: 'fit-width' })
      await ctx.attach(nextId, signal, targetReflowPage)
      void projectSourceHighlightsToPages(0, layoutPages.length - 1, signal).catch(() => {})
    }
    catch (error) {
      active.value = false
      reflowDocId = ''
      if (!signal.aborted) ctx.onFailure(error)
    }
    finally {
      busy = false
      if (!ctx.getSignal()?.aborted) ctx.setStatus('')
    }
  }

  const reset = () => {
    active.value = false
    sourceDocId = ''
    reflowDocId = ''
    rawPages = []
    builtBySourcePage = new Map()
    currentSdt = null
    windowStart = 0
    windowEnd = -1
    pageMap = []
    layoutPages = []
    syncedSourceIds.clear()
    projectedReflowIds.clear()
    busy = false
  }

  return {
    active,
    isReflowDoc,
    getReflowDocId,
    getPageMap,
    sourcePageOf,
    totalSourcePages,
    syncAnnotationToSource,
    maybeExtend,
    toggle,
    reset,
  }
}
