import { putFile, removeFile } from '@/api'
import { diagnosticLog } from '@/core/diagnostics'
import {
  assembleSDT,
  buildSdtPage,
  embedPdfAnnotationToPdfPosition,
  extractEmbedPdfPage,
  extractSiyuanOcrPage,
  isScannedTextSnapshot,
  pdfPositionToEmbedPdfQuads,
  type BuiltSdtPage,
  type EmbedPdfPageInfo,
  type SDTDocument,
  type SireaderDocCapability,
} from './sdt'

export { embedPdfAnnotationToPdfPosition, pdfPositionToEmbedPdfQuads }

/** SiYuan's configured OCR provider; its TSV coordinates refer to the rendered PNG. */
export const OCR_TIMEOUT_MS = 25000

async function recognizeOnce(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const header = new DataView(await blob.slice(0, 24).arrayBuffer())
  if (header.byteLength < 24 || header.getUint32(0) !== 0x89504E47) throw new Error('Invalid OCR page image')
  const image = { width: header.getUint32(16), height: header.getUint32(20) }
  if (!image.width || !image.height) throw new Error('Invalid OCR page dimensions')
  const path = `assets/sireader-ocr-${crypto.randomUUID()}.png`
  try {
    await putFile(`/data/${path}`, false, blob)
    signal.throwIfAborted()
    const response = await fetch('/api/asset/ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
      signal,
    })
    if (!response.ok) throw new Error(`SiYuan OCR: HTTP ${response.status}`)
    const result = await response.json()
    if (result.code !== 0) throw new Error(result.msg || 'SiYuan OCR failed')
    signal.throwIfAborted()
    return { result: result.data, image }
  }
  finally {
    // Unique plugin-owned temp image only; always cleaned up immediately.
    await removeFile(`/data/${path}`).catch(error => diagnosticLog('error', 'pdf.reflow.ocr.cleanup.failed', { path, error }))
  }
}

export async function recognizePdfPage(blob: Blob, signal: AbortSignal) {
  const timeout = AbortSignal.timeout(OCR_TIMEOUT_MS)
  const combined = AbortSignal.any ? AbortSignal.any([signal, timeout]) : signal
  try {
    return await recognizeOnce(blob, combined)
  }
  catch (error) {
    if (timeout.aborted && !signal.aborted) throw new Error(`SiYuan OCR 超时（${OCR_TIMEOUT_MS}ms）`)
    throw error
  }
}

export interface SdtProgress {
  done: number
  total: number
  ocrPages: number
  stage: 'extracting' | 'ocr' | 'ready'
  currentPage?: number
}

export interface SdtBuildCallbacks {
  onUpdate: (doc: SDTDocument, progress: SdtProgress) => void
  onError?: (pageIndex: number, error: unknown) => void
}

/**
 * Extract a contiguous page range `[from, to]` from EmbedPDF's live `DocumentHandle`
 * (via `sireaderDoc`), fetching text/layout in parallel and falling back to SiYuan OCR
 * sequentially only for scanned pages.
 */
export async function extractEmbedPdfPageRange(
  docPlugin: SireaderDocCapability,
  rawPages: EmbedPdfPageInfo[],
  from: number,
  to: number,
  signal: AbortSignal,
  onProgress?: (info: { pageIndex: number; done: number; total: number; stage: 'extracting' | 'ocr' }) => void,
  onError?: (pageIndex: number, error: unknown) => void,
): Promise<{ pages: BuiltSdtPage[]; ocrPages: number }> {
  const start = Math.max(0, from)
  const end = Math.min(rawPages.length - 1, to)
  const indices: number[] = []
  for (let idx = start; idx <= end; idx++) indices.push(idx)
  const total = indices.length
  if (!total) return { pages: [], ocrPages: 0 }

  onProgress?.({ pageIndex: start, done: 0, total, stage: 'extracting' })

  // Step 1: Fetch text/layout for all pages in the batch in parallel (fast worker IPC)
  const extractedRaw = await Promise.all(indices.map(async (idx) => {
    const pageInfo = rawPages[idx]
    try {
      const { text, layout } = await docPlugin.extractPageText(pageInfo.ref)
      return { idx, pageInfo, text, layout, error: null as unknown }
    }
    catch (error) {
      return { idx, pageInfo, text: null, layout: null, error }
    }
  }))
  signal.throwIfAborted()

  // Step 2: Build SDT pages immediately for text pages; run SiYuan OCR sequentially for scanned pages
  const pages: BuiltSdtPage[] = []
  let done = 0
  let ocrPages = 0

  for (const item of extractedRaw) {
    signal.throwIfAborted()
    const { idx, pageInfo, text, layout, error } = item
    let built: BuiltSdtPage = {
      pageIndex: pageInfo.index,
      viewRect: [0, 0, pageInfo.size.width, pageInfo.size.height],
      rotation: pageInfo.rotation || 0,
      userUnit: pageInfo.userUnit || 1,
      label: pageInfo.label ?? String(pageInfo.index + 1),
      blocks: [],
    }
    try {
      if (error) throw error
      if (isScannedTextSnapshot(text)) {
        ocrPages++
        onProgress?.({ pageIndex: idx, done, total, stage: 'ocr' })
        const longEdge = Math.max(pageInfo.size.width, pageInfo.size.height)
        const scale = Math.min(1.8, 1400 / Math.max(1, longEdge))
        const blob = await docPlugin.renderPageImage(pageInfo.ref, {
          width: Math.max(1, Math.round(pageInfo.size.width * scale)),
          includeAnnotations: false,
        })
        signal.throwIfAborted()
        const { result, image } = await recognizePdfPage(blob, signal)
        built = buildSdtPage(extractSiyuanOcrPage(pageInfo, result, image), { label: pageInfo.label ?? undefined })
      }
      else {
        built = buildSdtPage(extractEmbedPdfPage(pageInfo, text, layout), { label: pageInfo.label ?? undefined })
      }
    }
    catch (err) {
      if (signal.aborted) throw err
      onError?.(idx, err)
    }
    pages.push(built)
    done++
  }

  return { pages, ocrPages }
}

/**
 * Incrementally extract pages directly from EmbedPDF's live `DocumentHandle` (via `sireaderDoc`),
 * automatically falling back to SiYuan Note OCR for scanned pages.
 *
 * Performance:
 * - Each page is parsed & built ONCE (`buildSdtPage`), then assembled in O(pages + blocks)
 *   via `assembleSDT`, avoiding O(N^2) rebuilds on large PDFs.
 * - Prioritizes `[startPage - 2, startPage + 5]` first for near-instant open.
 */
export async function buildSdtFromEmbedPdf(
  docPlugin: SireaderDocCapability,
  options: { title?: string; startPage?: number; signal?: AbortSignal },
  callbacks: SdtBuildCallbacks,
): Promise<SDTDocument> {
  const signal = options.signal || new AbortController().signal
  signal.throwIfAborted()

  const snapshot = await docPlugin.listPages()
  const rawPages: EmbedPdfPageInfo[] = (snapshot?.pages || []).map((p: any, i: number) => ({
    index: typeof p.index === 'number' ? p.index : i,
    ref: p.ref,
    size: p.size || { width: 612, height: 792 },
    rotation: Number(p.rotation) || 0,
    userUnit: Number(p.userUnit) || 1,
    label: p.label ?? String(i + 1),
  }))

  const total = rawPages.length
  if (!total) {
    const empty = assembleSDT([], { title: options.title })
    callbacks.onUpdate(empty, { done: 0, total: 0, ocrPages: 0, stage: 'ready' })
    return empty
  }

  // Pre-allocate empty BuiltSdtPage slots so source page indices always align 1:1
  const builtPages: BuiltSdtPage[] = rawPages.map(p => ({
    pageIndex: p.index,
    viewRect: [0, 0, p.size.width, p.size.height],
    rotation: p.rotation || 0,
    userUnit: p.userUnit || 1,
    label: p.label ?? String(p.index + 1),
    blocks: [],
  }))

  const center = Math.max(0, Math.min(total - 1, options.startPage ?? 0))
  const winFrom = Math.max(0, center - 2)
  const winTo = Math.min(total - 1, center + 5)
  const order: number[] = []
  for (let i = winFrom; i <= winTo; i++) order.push(i)
  for (let i = winTo + 1; i < total; i++) order.push(i)
  for (let i = winFrom - 1; i >= 0; i--) order.push(i)

  let done = 0
  let ocrPages = 0
  const windowSize = winTo - winFrom + 1
  let latestDoc: SDTDocument | null = null

  const emitDoc = (stage: SdtProgress['stage'], currentPage?: number) => {
    latestDoc = assembleSDT(builtPages, { title: options.title })
    callbacks.onUpdate(latestDoc, { done, total, ocrPages, stage, currentPage })
    return latestDoc
  }

  for (const idx of order) {
    signal.throwIfAborted()
    const pageInfo = rawPages[idx]
    try {
      const { text, layout } = await docPlugin.extractPageText(pageInfo.ref)
      signal.throwIfAborted()

      if (isScannedTextSnapshot(text)) {
        ocrPages++
        if (latestDoc) {
          callbacks.onUpdate(latestDoc, { done, total, ocrPages, stage: 'ocr', currentPage: idx + 1 })
        }
        const longEdge = Math.max(pageInfo.size.width, pageInfo.size.height)
        const scale = Math.min(1.8, 1400 / Math.max(1, longEdge))
        const blob = await docPlugin.renderPageImage(pageInfo.ref, {
          width: Math.max(1, Math.round(pageInfo.size.width * scale)),
          includeAnnotations: false,
        })
        signal.throwIfAborted()
        const { result, image } = await recognizePdfPage(blob, signal)
        builtPages[idx] = buildSdtPage(extractSiyuanOcrPage(pageInfo, result, image), { label: pageInfo.label ?? undefined })
      }
      else {
        builtPages[idx] = buildSdtPage(extractEmbedPdfPage(pageInfo, text, layout), { label: pageInfo.label ?? undefined })
      }
    }
    catch (error) {
      if (signal.aborted) throw error
      callbacks.onError?.(idx, error)
    }

    done++
    if (done === windowSize || done === total || (done > windowSize && done % 8 === 0)) {
      emitDoc(done === total ? 'ready' : 'extracting', idx + 1)
    }
  }

  return emitDoc('ready')
}
