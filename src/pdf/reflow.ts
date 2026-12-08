import { putFile, removeFile } from '@/api'
import { diagnosticLog } from '@/core/diagnostics'
import {
  buildSdtPage,
  embedPdfAnnotationToPdfPosition,
  extractEmbedPdfPage,
  extractSiyuanOcrPage,
  isScannedTextSnapshot,
  pdfPositionToEmbedPdfQuads,
  type BuiltSdtPage,
  type EmbedPdfPageInfo,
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

/**
 * Extract a contiguous page range `[from, to]` from EmbedPDF's live `DocumentHandle`
 * (via `sireaderDoc`), reusing `cache` for already-extracted/OCR'd pages, fetching
 * uncached text/layout in parallel, and falling back to SiYuan OCR sequentially only
 * for scanned pages.
 */
export async function extractEmbedPdfPageRange(
  docPlugin: SireaderDocCapability,
  rawPages: EmbedPdfPageInfo[],
  from: number,
  to: number,
  signal: AbortSignal,
  options: {
    cache?: Map<number, BuiltSdtPage>
    onProgress?: (info: { pageIndex: number; done: number; total: number; stage: 'extracting' | 'ocr' }) => void
    onError?: (pageIndex: number, error: unknown) => void
  } = {},
): Promise<{ pages: BuiltSdtPage[]; ocrPages: number }> {
  const { cache, onProgress, onError } = options
  const start = Math.max(0, from)
  const end = Math.min(rawPages.length - 1, to)
  const indices: number[] = []
  for (let idx = start; idx <= end; idx++) indices.push(idx)
  const total = indices.length
  if (!total) return { pages: [], ocrPages: 0 }

  const uncached = indices.filter(idx => !cache?.has(idx))
  if (uncached.length) {
    onProgress?.({ pageIndex: uncached[0], done: 0, total, stage: 'extracting' })
  }

  // Step 1: Fetch text/layout for all uncached pages in parallel (fast worker IPC)
  const rawByIdx = new Map<number, { pageInfo: EmbedPdfPageInfo; text: any; layout: any; error: unknown }>()
  await Promise.all(uncached.map(async (idx) => {
    const pageInfo = rawPages[idx]
    try {
      const { text, layout } = await docPlugin.extractPageText(pageInfo.ref)
      rawByIdx.set(idx, { pageInfo, text, layout, error: null })
    }
    catch (error) {
      rawByIdx.set(idx, { pageInfo, text: null, layout: null, error })
    }
  }))
  signal.throwIfAborted()

  // Step 2: Build SDT pages immediately for text pages; run SiYuan OCR sequentially for scanned pages
  const pages: BuiltSdtPage[] = []
  let done = 0
  let ocrPages = 0

  for (const idx of indices) {
    signal.throwIfAborted()
    const cached = cache?.get(idx)
    if (cached) {
      pages.push(cached)
      done++
      continue
    }

    const item = rawByIdx.get(idx)!
    const { pageInfo, text, layout, error } = item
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
      cache?.set(idx, built)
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
