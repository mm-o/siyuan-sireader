import { ref, type Ref } from 'vue'
import { diagnosticLog } from '@/core/diagnostics'
import type { PDFPosition, SDTDocument } from './sdt'
import {
  buildSdtFromEmbedPdf,
  embedPdfAnnotationToPdfPosition,
  pdfPositionToEmbedPdfQuads,
  type SdtProgress,
} from './reflow'

export interface SdtHighlightInput {
  id: string
  position: PDFPosition
  color: string
}

export interface PdfReflowContext {
  host: Ref<HTMLElement | undefined>
  getElement: () => any
  getViewer: () => any
  getDocumentId: () => string
  scoped: (name: string) => any
  isReadOnly: () => boolean
  ownsActiveDocument: () => boolean
  annotationId: (annotation: any) => string
  setAnnotationMeta: (id: string, meta: any) => void
  setStatus: (text: string) => void
  getTitle: () => string | undefined
  getLoadingLabel: () => string
  onFailure: (error: unknown) => void
}

/**
 * EmbedPDF-native SDT reflow controller.
 *
 * Manages progressive extraction, Stage-aligned overlay tracking, bidirectional
 * page sync, and single-source EmbedPDF highlight projection/creation.
 */
export function usePdfReflow(ctx: PdfReflowContext) {
  const active = ref(false)
  const doc = ref<SDTDocument | null>(null)
  const progress = ref<SdtProgress | null>(null)
  const initialPage = ref(0)
  const highlights = ref<SdtHighlightInput[]>([])
  const stageStyle = ref<Record<string, string>>({ inset: '0' })
  const readerRef = ref<{ scrollToPage?: (page: number) => void } | null>(null)

  let cachedDocId = ''
  let wantOpen = false
  let abortCtrl: AbortController | null = null
  let stageObserver: ResizeObserver | null = null
  let stageUnsub: (() => void) | null = null

  const syncStageBounds = () => {
    const hostEl = ctx.host.value
    const root = ctx.getElement()?.shadowRoot as ShadowRoot | undefined
    const stageEl = root?.querySelector('[style*="--epdf-canvas"]') as HTMLElement | null
    if (!hostEl || !stageEl) {
      stageStyle.value = { inset: '0' }
      return
    }
    const hostRect = hostEl.getBoundingClientRect()
    const stageRect = stageEl.getBoundingClientRect()
    if (stageRect.width < 100 || stageRect.height < 100) {
      stageStyle.value = { inset: '0' }
      return
    }
    stageStyle.value = {
      top: `${Math.max(0, Math.round(stageRect.top - hostRect.top))}px`,
      left: `${Math.max(0, Math.round(stageRect.left - hostRect.left))}px`,
      width: `${Math.round(stageRect.width)}px`,
      height: `${Math.round(stageRect.height)}px`,
    }
  }

  const unbindStageTracking = () => {
    stageObserver?.disconnect()
    stageObserver = null
    stageUnsub?.()
    stageUnsub = null
  }

  const bindStageTracking = () => {
    unbindStageTracking()
    const root = ctx.getElement()?.shadowRoot as ShadowRoot | undefined
    const stageEl = root?.querySelector('[style*="--epdf-canvas"]') as HTMLElement | null
    syncStageBounds()
    if (typeof ResizeObserver !== 'undefined') {
      stageObserver = new ResizeObserver(syncStageBounds)
      if (ctx.host.value) stageObserver.observe(ctx.host.value)
      if (stageEl) stageObserver.observe(stageEl)
    }
    const stage = ctx.scoped('stage')
    stageUnsub = stage?.onPageChanged?.(({ pageIndex }: any) => {
      if (active.value && typeof pageIndex === 'number') {
        readerRef.value?.scrollToPage?.(pageIndex)
      }
    }) || null
  }

  const refreshHighlights = () => {
    const annotations = ctx.scoped('annotation')
    const viewer = ctx.getViewer()
    const docId = ctx.getDocumentId()
    if (!annotations || !viewer || !docId) {
      highlights.value = []
      return
    }
    const items: SdtHighlightInput[] = []
    for (const item of annotations.list?.() || []) {
      if (!['highlight', 'underline', 'squiggly', 'strikeout'].includes(item.subtype)) continue
      const pageIndex = viewer.documents.getPageIndex(item.ref?.page, docId)
      const position = embedPdfAnnotationToPdfPosition(item, pageIndex)
      if (!position) continue
      const color = item.color ? `${item.color}66` : 'rgba(255, 224, 102, 0.45)'
      items.push({ id: ctx.annotationId(item), position, color })
    }
    highlights.value = items
  }

  const close = (pageIndex?: number) => {
    wantOpen = false
    active.value = false
    unbindStageTracking()
    if (typeof pageIndex === 'number' && pageIndex >= 0) {
      ctx.scoped('stage')?.goToPage?.(pageIndex)
    }
  }

  const createHighlight = async ({ source, text, color }: { source: PDFPosition; text: string; color: string }) => {
    if (ctx.isReadOnly() || !ctx.ownsActiveDocument()) return
    const annotations = ctx.scoped('annotation')
    const viewer = ctx.getViewer()
    if (!annotations || !viewer) return
    try {
      const pages = viewer.documents?.listPages?.(ctx.getDocumentId()) || []
      const pageInfo = pages[source.pageIndex]
      if (!pageInfo?.ref) return
      const nm = crypto.randomUUID()
      ctx.setAnnotationMeta(nm, { text })
      await annotations.create(pageInfo.ref, {
        subtype: 'highlight',
        nm,
        quadPoints: pdfPositionToEmbedPdfQuads(source.rects),
        color,
      })
      if (source.nextPageRects?.length && pages[source.pageIndex + 1]?.ref) {
        const nextNm = crypto.randomUUID()
        ctx.setAnnotationMeta(nextNm, { text })
        await annotations.create(pages[source.pageIndex + 1].ref, {
          subtype: 'highlight',
          nm: nextNm,
          quadPoints: pdfPositionToEmbedPdfQuads(source.nextPageRects),
          color,
        })
      }
      refreshHighlights()
    }
    catch (error) {
      ctx.onFailure(error)
    }
  }

  const reset = () => {
    abortCtrl?.abort()
    abortCtrl = null
    wantOpen = false
    active.value = false
    doc.value = null
    cachedDocId = ''
    progress.value = null
    highlights.value = []
    unbindStageTracking()
  }

  const toggle = async () => {
    if (active.value) {
      close()
      return
    }
    const docPlugin = ctx.scoped('sireaderDoc')
    if (!docPlugin) {
      ctx.onFailure(new Error('EmbedPDF 文档插件未就绪'))
      return
    }
    wantOpen = true
    const startPage = ctx.scoped('stage')?.getCurrentPageIndex?.() || 0
    const docId = ctx.getDocumentId()
    initialPage.value = startPage
    refreshHighlights()

    if (doc.value && cachedDocId === docId) {
      active.value = true
      bindStageTracking()
      return
    }

    abortCtrl?.abort()
    const controller = new AbortController()
    abortCtrl = controller
    cachedDocId = docId
    progress.value = { done: 0, total: 0, ocrPages: 0, stage: 'extracting' }
    ctx.setStatus(ctx.getLoadingLabel())

    try {
      await buildSdtFromEmbedPdf(
        docPlugin,
        { title: ctx.getTitle(), startPage, signal: controller.signal },
        {
          onUpdate(nextDoc, nextProgress) {
            if (controller.signal.aborted) return
            doc.value = nextDoc
            progress.value = nextProgress
            if (wantOpen && !active.value && (nextDoc.content.length > 0 || nextProgress.stage === 'ready')) {
              active.value = true
              ctx.setStatus('')
              bindStageTracking()
            }
            else if (nextProgress.stage === 'ready') {
              ctx.setStatus('')
            }
          },
          onError(pageIndex, error) {
            diagnosticLog('warn', 'sdt.page.extract.failed', { page: pageIndex + 1, error: String((error as any)?.message || error) })
          },
        },
      )
    }
    catch (error) {
      if (!controller.signal.aborted) {
        ctx.setStatus('')
        ctx.onFailure(error)
      }
    }
    finally {
      if (!controller.signal.aborted) ctx.setStatus('')
    }
  }

  return {
    active,
    doc,
    progress,
    initialPage,
    highlights,
    stageStyle,
    readerRef,
    toggle,
    close,
    createHighlight,
    refreshHighlights,
    reset,
  }
}
