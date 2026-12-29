import { ref } from 'vue'
import { t } from '@/i18n'
import { diagnosticLog } from '@/core/diagnostics'
import { deleteEmbedPdfAnnotation, upsertEmbedPdfAnnotation } from '@/core/storage'
import {
  buildReflowPdfBatch,
  flattenSdtBlock,
  mapReflowRectsToSdtRange,
  mapSdtRangeToReflowRects,
  type ReflowLayoutPage,
  type ReflowPdfBatch,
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
  annotationId: (annotation: any) => string
  getAnnotationText?: (id: string) => string
  setAnnotationMeta?: (id: string, meta: any) => void
  onFailure: (error: unknown) => void
}

/**
 * EmbedPDF-native reflow PDF controller (zero MuPDF, zero DOM overlay).
 *
 * Pipeline (minimal steps, O(batchSize) per window):
 * 1. Parallel text/layout extraction from live `sourceDocId` via `sireaderDoc`
 *    (sequential SiYuan OCR fallback only for scanned pages).
 * 2. Assemble an immutable batch-scoped `SDTDocument` for ONLY the new pages
 *    (zero full-book re-assembly, immutable `blockIndex` across prepends/appends).
 * 3. Lay out & encode the batch into crisp PDF bytes via `pdfBuilder.ts`
 *    (reused canvas + native binary `toBlob` + Identity-H/ToUnicode invisible text layer).
 * 4. Open directly in EmbedPDF or insert in-place via `pageEdit.insertFromBytes`.
 * 5. Bidirectionally sync annotations between reflow pages and original PDF coordinates.
 */
export function usePdfReflow(ctx: PdfReflowContext) {
  const active = ref(false)

  let sourceDocId = ''
  let reflowDocId = ''
  let rawPages: EmbedPdfPageInfo[] = []
  /** Per-book cache of already-extracted / OCR'd source pages (0 ms on revisit/re-jump). */
  const pageCache = new Map<number, BuiltSdtPage>()
  let windowStart = 0
  let windowEnd = -1
  let pageMap: number[] = []
  let layoutPages: ReflowLayoutPage[] = []
  /** Reflow annotation ids currently being projected/mirrored programmatically (skip echo back). */
  const silentReflowIds = new Set<string>()
  let busy = false

  const isReflowDoc = (id?: string) => !!reflowDocId && (id || ctx.getDocumentId()) === reflowDocId
  const getReflowDocId = () => reflowDocId
  const getPageMap = () => (active.value ? pageMap : undefined)
  const sourcePageOf = (reflowPageIndex: number) => pageMap[reflowPageIndex] ?? 0
  const reflowPageOf = (sourcePageIndex: number) => {
    const byLine = layoutPages.findIndex(p => p.lines.some(l => l.sourcePageIndex === sourcePageIndex))
    return byLine >= 0 ? byLine : pageMap.indexOf(sourcePageIndex)
  }
  const totalSourcePages = () => rawPages.length

  const reflowOptions = (): ReflowPdfOptions => {
    // 统一输出纯净白底黑字 PDF，由 EmbedPdfReader 的 pageSheet 统一接入夜间/护眼/自定义主题，避免双重反色
    const baseSize = Math.max(9.5, Math.min(14, Math.round((ctx.getFontSize() || 17) * 0.65 * 2) / 2))
    return {
      pageWidth: 595,
      pageHeight: 842,
      marginX: 44,
      marginY: 42,
      fontSize: baseSize,
      lineHeight: 1.62,
      backgroundColor: '#ffffff',
      textColor: '#1f2329',
    }
  }

  /** Build an immutable batch-scoped `SDTDocument` + PDF bytes for ONLY the extracted pages. */
  const buildBatch = async (extracted: BuiltSdtPage[], from: number): Promise<{ batch: ReflowPdfBatch; sdt: SDTDocument }> => {
    const sdt = assembleSDT(extracted, { title: ctx.getTitle() })
    const items = sdt.content.map((block, i) => flattenSdtBlock(block, i, from))
    const batch = await buildReflowPdfBatch(items, reflowOptions(), sdt)
    return { batch, sdt }
  }

  /** Project existing highlights from the source PDF onto a slice of newly inserted reflow pages. */
  const projectSourceHighlightsToPages = async (
    reflowStartIdx: number,
    reflowEndIdx: number,
    batchSdt: SDTDocument,
    fromSourcePage: number,
    toSourcePage: number,
    signal: AbortSignal,
  ) => {
    const viewer = ctx.getViewer()
    if (!viewer || !sourceDocId || !reflowDocId) return
    const srcAnnot = viewer.forDocument(sourceDocId).tryGet('annotation')
    const refAnnot = viewer.forDocument(reflowDocId).tryGet('annotation')
    if (!srcAnnot || !refAnnot) return

    const mapper = mapperFor(batchSdt)
    const refPages = viewer.documents.listPages(reflowDocId) || []

    for (const item of srcAnnot.list?.() || []) {
      if (signal.aborted) return
      if (!TEXT_ANNOT_SUBTYPES.has(item.subtype)) continue
      const srcPageIdx = viewer.documents.getPageIndex(item.ref?.page, sourceDocId)
      if (srcPageIdx < fromSourcePage || srcPageIdx > toSourcePage) continue
      const pos = embedPdfAnnotationToPdfPosition(item, srcPageIdx)
      const sdtPos = pos ? mapper.sourceToSDTPosition(pos) : null
      const itemId = ctx.annotationId(item)
      const fallbackText = !sdtPos ? (ctx.getAnnotationText?.(itemId) || '').replace(/\s+/g, '') : ''

      for (let rp = reflowStartIdx; rp <= reflowEndIdx; rp++) {
        let rects = sdtPos ? mapSdtRangeToReflowRects(layoutPages[rp], sdtPos.start, sdtPos.end) : []
        // Fallback for scanned/offset highlights: match annotation text on lines belonging to `srcPageIdx`
        if (!rects.length && fallbackText.length >= 2) {
          const pageLines = layoutPages[rp]?.lines || []
          for (const line of pageLines) {
            if (line.sourcePageIndex !== srcPageIdx) continue
            const compact = line.text.replace(/\s+/g, '')
            const hit = compact.indexOf(fallbackText)
            if (hit < 0) continue
            let nonWs = 0
            let sIdx = -1
            let eIdx = -1
            for (let ci = 0; ci < line.text.length; ci++) {
              if (/\s/.test(line.text[ci])) continue
              if (nonWs === hit) sIdx = ci
              nonWs++
              if (nonWs === hit + fallbackText.length) { eIdx = ci + 1; break }
            }
            if (sIdx >= 0 && eIdx > sIdx) {
              const x0 = line.charXs[sIdx] ?? line.x
              const x1 = line.charXs[eIdx] ?? (line.x + line.width)
              if (x1 > x0) rects.push([x0, line.yTop, x1, line.yTop + line.height])
            }
          }
        }
        if (!rects.length) continue
        const targetPage = refPages[rp]
        if (!targetPage?.ref) continue
        const nm = `sireader-proj:${itemId}:${rp}`
        silentReflowIds.add(nm)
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

  /** Mirror a sidebar delete/update on `sourceDocId` directly onto matching annotations in `reflowDocId`. */
  const mirrorFromSource = async (type: 'update' | 'delete', srcId: string, patch?: Record<string, any>) => {
    if (!active.value || !reflowDocId) return
    const refAnnot = ctx.getViewer()?.forDocument(reflowDocId).tryGet('annotation')
    if (!refAnnot) return
    const projPrefix = `sireader-proj:${srcId}:`
    const matches = (refAnnot.list?.() || []).filter((a: any) => {
      const nm = ctx.annotationId(a)
      return nm.startsWith(projPrefix) || srcId === `sireader-reflow:${nm}` || srcId.startsWith(`sireader-reflow:${nm}:`)
    })
    for (const item of matches) {
      const nm = ctx.annotationId(item)
      silentReflowIds.add(nm)
      try {
        if (type === 'delete') await refAnnot.delete(item.ref).catch(() => {})
        else if (patch && Object.keys(patch).length) await refAnnot.update(item.ref, patch).catch(() => {})
      }
      finally {
        // Keep projected ids suppressed; release user-created reflow ids after programmatic op
        if (!nm.startsWith('sireader-proj:')) {
          setTimeout(() => silentReflowIds.delete(nm), 0)
        }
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
    if (!record?.id || silentReflowIds.has(record.id)) return
    const viewer = ctx.getViewer()
    const srcAnnot = viewer && sourceDocId ? viewer.forDocument(sourceDocId).tryGet('annotation') : null
    const srcPages = viewer && sourceDocId ? viewer.documents.listPages(sourceDocId) || [] : []

    if (type === 'delete') {
      const targetIds = [`sireader-reflow:${record.id}`, `sireader-reflow:${record.id}:next`]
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
    const isTextAnnot = TEXT_ANNOT_SUBTYPES.has(native?.subtype || record.subtype)

    // Map text annotations back to exact original PDF coordinates via the page's immutable batch SDT
    let mappedPos: { pageIndex: number; rects: number[][]; nextPageRects?: number[][] } | null = null
    let mappedText = ''
    if (isTextAnnot && layoutPage?.sdt) {
      const reflowPos = embedPdfAnnotationToPdfPosition(native || record, reflowPageIdx)
      let sdtRange = reflowPos ? mapReflowRectsToSdtRange(layoutPage, reflowPos.rects) : null

      // Fallback: if geometric hit missed (e.g. slight rect offset), match by selected text on this reflow page
      const rawQuote = String(record.custom?.text || '').replace(/\s+/g, '')
      if (!sdtRange && rawQuote.length >= 2) {
        const hitRects: number[][] = []
        for (const line of layoutPage.lines) {
          const compact = line.text.replace(/\s+/g, '')
          const idx = compact.indexOf(rawQuote)
          if (idx < 0) continue
          let nonWs = 0
          let sIdx = -1
          let eIdx = -1
          for (let ci = 0; ci < line.text.length; ci++) {
            if (/\s/.test(line.text[ci])) continue
            if (nonWs === idx) sIdx = ci
            nonWs++
            if (nonWs === idx + rawQuote.length) { eIdx = ci + 1; break }
          }
          if (sIdx >= 0 && eIdx > sIdx) {
            const x0 = line.charXs[sIdx] ?? line.x
            const x1 = line.charXs[eIdx] ?? (line.x + line.width)
            if (x1 > x0) hitRects.push([x0, line.yTop, x1, line.yTop + line.height])
          }
        }
        if (hitRects.length) sdtRange = mapReflowRectsToSdtRange(layoutPage, hitRects)
      }

      if (sdtRange) {
        mappedText = sdtRange.text
        mappedPos = mapperFor(layoutPage.sdt).sdtToSourcePosition(sdtRange)
      }
    }

    const selectedText = String(record.custom?.text || mappedText || '').trim()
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

    const toRecordBox = (r: number[]) => ({
      origin: { x: r[0], y: r[1] },
      size: { width: Math.max(1, r[2] - r[0]), height: Math.max(1, r[3] - r[1]) },
    })

    for (const target of targets) {
      const srcId = `sireader-reflow:${record.id}${target.suffix}`
      const quadPoints = target.rects?.length ? pdfPositionToEmbedPdfQuads(target.rects) : undefined
      const segmentRects = target.rects?.length ? target.rects.map(toRecordBox) : undefined
      const boundingRect = target.rects?.length
        ? toRecordBox([
            Math.min(...target.rects.map(r => r[0])),
            Math.min(...target.rects.map(r => r[1])),
            Math.max(...target.rects.map(r => r[2])),
            Math.max(...target.rects.map(r => r[3])),
          ])
        : record.rect
      const custom = {
        ...(record.custom || {}),
        ...(selectedText ? { text: selectedText } : {}),
      }

      // Register metadata under `srcId` so the sidebar Marks panel immediately shows the selected text
      ctx.setAnnotationMeta?.(srcId, custom)

      const srcRecord = {
        ...record,
        id: srcId,
        pageIndex: target.pageIndex,
        rect: boundingRect,
        ...(segmentRects ? { segmentRects } : {}),
        custom,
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

      if (srcAnnot && quadPoints && srcPages[target.pageIndex]?.ref) {
        const existing = (srcAnnot.list?.() || []).find((a: any) => ctx.annotationId(a) === srcId)
        if (!existing) {
          await srcAnnot.create(srcPages[target.pageIndex].ref, {
            subtype: native?.subtype || 'highlight',
            nm: srcId,
            quadPoints,
            color: native?.color || record.color || '#ffe066',
            ...(native?.contents ? { contents: native.contents } : {}),
          }).catch(() => {})
        }
        else if (type === 'update') {
          await srcAnnot.update(existing.ref, {
            ...(native?.color ? { color: native.color } : {}),
            ...(native?.contents !== undefined ? { contents: native.contents } : {}),
          }).catch(() => {})
        }
      }
    }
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
        {
          cache: pageCache,
          onProgress: ({ pageIndex, stage }) => {
            if (stage === 'ocr') ctx.setStatus(`${ctx.getLoadingLabel()} ${pageIndex + 1}/${rawPages.length} · ${t('pdfOcrRecognizing', 'OCR 识别中…')}`)
          },
          onError: (pageIndex, error) => diagnosticLog('warn', 'reflow.page.extract.failed', { page: pageIndex + 1, error: String((error as any)?.message || error) }),
        },
      )
      signal.throwIfAborted()

      const { batch, sdt } = await buildBatch(extracted, from)
      signal.throwIfAborted()

      if (nearEnd) {
        const oldLen = layoutPages.length
        await pageEdit.insertFromBytes(batch.bytes, { position: 'end', signal })
        pageMap = [...pageMap, ...batch.pageMap]
        layoutPages = [...layoutPages, ...batch.pages]
        windowEnd = to
        void projectSourceHighlightsToPages(oldLen, layoutPages.length - 1, sdt, from, to, signal).catch(() => {})
      }
      else {
        const added = batch.pages.length
        await pageEdit.insertFromBytes(batch.bytes, { position: 'start', signal })
        pageMap = [...batch.pageMap, ...pageMap]
        layoutPages = [...batch.pages, ...layoutPages]
        windowStart = from
        const stage = viewer.forDocument(reflowDocId).tryGet('stage')
        stage?.goToPage?.(currentReflowPage + added, { behavior: 'instant' })
        void projectSourceHighlightsToPages(0, added - 1, sdt, from, to, signal).catch(() => {})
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

  /** Reveal the exact projected annotation (or first line of `sourcePageIndex`) in the reflow viewport. */
  const revealInReflow = (sourcePageIndex: number, annotationId?: string) => {
    const viewer = ctx.getViewer()
    if (!viewer || !reflowDocId) return
    const stage = viewer.forDocument(reflowDocId).tryGet('stage')
    if (!stage) return

    if (annotationId) {
      const refAnnot = viewer.forDocument(reflowDocId).tryGet('annotation')
      const prefix = `sireader-proj:${annotationId}:`
      const proj = (refAnnot?.list?.() || []).find((a: any) => String(a.nm || '').startsWith(prefix))
      if (proj?.ref) {
        const rp = viewer.documents.getPageIndex(proj.ref.page, reflowDocId)
        const r = proj.rect
        const rect = r
          ? {
              x: r.origin ? r.origin.x : r.x,
              y: r.origin ? r.origin.y : r.y,
              width: r.size ? r.size.width : r.width,
              height: r.size ? r.size.height : r.height,
            }
          : null
        if (rp >= 0 && rect && rect.width > 2 && rect.height > 2 && stage.reveal) {
          stage.reveal(rp, { rect, align: { x: 'center', y: 0.3 } })
          return
        }
        if (rp >= 0) {
          stage.goToPage?.(rp, { behavior: 'instant' })
          return
        }
      }
    }

    const rp = reflowPageOf(sourcePageIndex)
    if (rp >= 0) {
      const firstLine = layoutPages[rp]?.lines.find(l => l.sourcePageIndex === sourcePageIndex)
      if (firstLine && stage.reveal) {
        stage.reveal(rp, {
          rect: { x: firstLine.x, y: firstLine.yTop, width: firstLine.width, height: firstLine.height },
          align: { x: 'center', y: 0.25 },
        })
      }
      else {
        stage.goToPage?.(rp, { behavior: 'instant' })
      }
    }
  }

  /** Open (or replace) the reflow PDF window centered around `startPage`, staying in reflow mode. */
  const openReflowWindow = async (startPage: number, signal: AbortSignal, focusAnnotationId?: string) => {
    const viewer = ctx.getViewer()
    if (!viewer || !sourceDocId) return
    const srcDocPlugin: SireaderDocCapability | null = viewer.forDocument(sourceDocId).tryGet('sireaderDoc')
    if (!srcDocPlugin) throw new Error(t('pdfDocPluginNotReady', 'EmbedPDF 文档插件未就绪'))

    if (!rawPages.length) {
      const snapshot = await srcDocPlugin.listPages()
      rawPages = (snapshot?.pages || []).map((p: any, i: number) => ({
        index: typeof p.index === 'number' ? p.index : i,
        ref: p.ref,
        size: p.size || { width: 612, height: 792 },
        rotation: Number(p.rotation) || 0,
        userUnit: Number(p.userUnit) || 1,
        label: p.label ?? String(i + 1),
      }))
    }
    if (!rawPages.length) throw new Error(t('pdfNoReflowablePages', '当前 PDF 没有可重排的页面'))

    const clamped = Math.max(0, Math.min(rawPages.length - 1, startPage))
    const from = Math.max(0, clamped - INITIAL_BEFORE)
    const to = Math.min(rawPages.length - 1, clamped + INITIAL_AFTER)

    const { pages: extracted } = await extractEmbedPdfPageRange(
      srcDocPlugin,
      rawPages,
      from,
      to,
      signal,
      {
        cache: pageCache,
        onProgress: ({ pageIndex, done, total, stage: s }) => {
          const suffix = s === 'ocr' ? ` · ${t('pdfOcrRecognizing', 'OCR 识别中…')}` : ''
          ctx.setStatus(`${ctx.getLoadingLabel()} ${done + 1}/${total} (${t('pageNumberLabel', '第{page}页', { page: pageIndex + 1 })})${suffix}`)
        },
        onError: (pageIndex, error) => diagnosticLog('warn', 'reflow.page.extract.failed', { page: pageIndex + 1, error: String((error as any)?.message || error) }),
      },
    )
    signal.throwIfAborted()

    const { batch, sdt } = await buildBatch(extracted, from)
    signal.throwIfAborted()

    const previousReflowId = reflowDocId
    const nextId = `sireader-reflow-${crypto.randomUUID()}`
    const opened = await viewer.documents.open(
      { kind: 'bytes', bytes: batch.bytes.slice(0), id: nextId },
      { name: `${ctx.getTitle()?.split(/[\\/]/).pop() || 'document'}-reflow.pdf`, activate: false, signal },
    )
    if (opened?.document?.status !== 'ready') throw new Error(t('pdfReflowLoadFailed', '重排 PDF 加载失败'))
    signal.throwIfAborted()

    windowStart = from
    windowEnd = to
    pageMap = batch.pageMap
    layoutPages = batch.pages
    silentReflowIds.clear()
    reflowDocId = nextId
    active.value = true

    viewer.documents.setActive(nextId)
    const targetReflowPage = Math.max(0, reflowPageOf(clamped))
    viewer.forDocument(nextId).tryGet('stage')?.zoomTo?.({ mode: 'fit-width' })
    await ctx.attach(nextId, signal, targetReflowPage)
    await projectSourceHighlightsToPages(0, layoutPages.length - 1, sdt, from, to, signal).catch(() => {})
    if (!signal.aborted && (focusAnnotationId || targetReflowPage >= 0)) {
      revealInReflow(clamped, focusAnnotationId)
    }
    if (previousReflowId && previousReflowId !== nextId) {
      await viewer.documents.close(previousReflowId).catch(() => {})
    }
  }

  /** Jump to any original PDF page (and optional annotation) while staying in reflow mode. */
  const jumpToSourcePage = async (targetSourcePage: number, annotationId?: string) => {
    if (!active.value || !sourceDocId || !reflowDocId) return
    const existing = reflowPageOf(targetSourcePage)
    if (existing >= 0) {
      revealInReflow(targetSourcePage, annotationId)
      return
    }
    const signal = ctx.getSignal()
    if (busy || !signal) return
    busy = true
    try {
      await ctx.flush()
      ctx.setStatus(ctx.getLoadingLabel())
      await openReflowWindow(targetSourcePage, signal, annotationId)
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

    const docId = ctx.getInitialDocumentId() || ctx.getDocumentId()
    const srcDocPlugin: SireaderDocCapability | null = viewer.forDocument(docId).tryGet('sireaderDoc')
    if (!srcDocPlugin) {
      ctx.onFailure(new Error(t('pdfDocPluginNotReady', 'EmbedPDF 文档插件未就绪')))
      return
    }

    busy = true
    sourceDocId = docId
    silentReflowIds.clear()

    try {
      await ctx.flush()
      const stage = viewer.forDocument(docId).tryGet('stage')
      const startPage = stage?.getCurrentPageIndex?.() || 0
      ctx.setStatus(ctx.getLoadingLabel())
      await openReflowWindow(startPage, signal)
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

  /**
   * Export the complete reflowed PDF (`Uint8Array` + suggested filename).
   * - If all source pages are already in `reflowDocId`, downloads directly from EmbedPDF (< 50 ms).
   * - Otherwise extracts remaining uncached pages (reusing `pageCache`, with OCR for scanned pages)
   *   and builds a complete standalone reflowed PDF.
   */
  const exportPdf = async (): Promise<{ bytes: Uint8Array; name: string } | null> => {
    const viewer = ctx.getViewer()
    const signal = ctx.getSignal()
    if (!active.value || busy || !viewer || !signal || !sourceDocId || !reflowDocId) return null

    const rawName = (ctx.getTitle()?.split(/[\\/]/).pop() || 'document').replace(/\.pdf$/i, '')
    const name = `${rawName}-reflow.pdf`
    busy = true
    try {
      await ctx.flush()
      if (rawPages.length > 0 && windowStart === 0 && windowEnd >= rawPages.length - 1) {
        const downloaded = await viewer.documents.download(reflowDocId, { signal })
        const bytes = downloaded instanceof Uint8Array ? downloaded : new Uint8Array(downloaded)
        diagnosticLog('info', 'pdf.reflow.export', { name, bytes: bytes.byteLength, source: 'live' })
        return { bytes, name }
      }

      const srcDocPlugin: SireaderDocCapability | null = viewer.forDocument(sourceDocId).tryGet('sireaderDoc')
      if (!srcDocPlugin) throw new Error(t('pdfDocPluginNotReady', 'EmbedPDF 文档插件未就绪'))

      ctx.setStatus(t('pdfGeneratingFullReflow', '正在生成完整重排 PDF（{done}/{total}）…', { done: 0, total: rawPages.length }))
      const { pages: extracted } = await extractEmbedPdfPageRange(
        srcDocPlugin,
        rawPages,
        0,
        rawPages.length - 1,
        signal,
        {
          cache: pageCache,
          onProgress: ({ pageIndex, done, total, stage }) => {
            const suffix = stage === 'ocr' ? ` · ${t('pdfOcrRecognizing', 'OCR 识别中…')}` : ''
            ctx.setStatus(`${t('pdfGeneratingFullReflowPage', '正在生成完整重排 PDF（{done}/{total}，第 {page} 页）', { done: done + 1, total, page: pageIndex + 1 })}${suffix}`)
          },
          onError: (pageIndex, error) => diagnosticLog('warn', 'reflow.export.page.failed', { page: pageIndex + 1, error: String((error as any)?.message || error) }),
        },
      )
      signal.throwIfAborted()

      ctx.setStatus(t('pdfPackagingReflow', '正在封装重排 PDF…'))
      const { batch } = await buildBatch(extracted, 0)
      signal.throwIfAborted()
      diagnosticLog('info', 'pdf.reflow.export', { name, bytes: batch.bytes.byteLength, pages: batch.pages.length })
      return { bytes: batch.bytes, name }
    }
    catch (error) {
      if (!signal.aborted) ctx.onFailure(error)
      return null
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
    pageCache.clear()
    windowStart = 0
    windowEnd = -1
    pageMap = []
    layoutPages = []
    silentReflowIds.clear()
    busy = false
  }

  return {
    active,
    isReflowDoc,
    getReflowDocId,
    getPageMap,
    sourcePageOf,
    reflowPageOf,
    totalSourcePages,
    mirrorFromSource,
    syncAnnotationToSource,
    maybeExtend,
    jumpToSourcePage,
    exportPdf,
    toggle,
    reset,
  }
}
