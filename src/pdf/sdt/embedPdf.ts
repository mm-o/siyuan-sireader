import type { SdtCharInput, SdtLineInput, SdtPageInput } from './build'
import type { PDFPosition } from './schema'

const SCALE = 100
const round = (v: number) => Math.round(v * SCALE) / SCALE

/* ---------- EmbedPDF Document Plugin (Zero-Patch) ---------- */

export interface SireaderDocCapability {
  listPages(): Promise<any>
  extractPageText(pageRef: any): Promise<{ text: any; layout: any }>
  renderPageImage(pageRef: any, options?: { width?: number; rect?: { x: number; y: number; width: number; height: number }; includeAnnotations?: boolean }): Promise<Blob>
}

const SIREADER_DOC_TOKEN = {
  name: 'sireaderDoc',
  promises: ['listPages', 'extractPageText', 'renderPageImage'],
}

/**
 * Custom document-scoped plugin for EmbedPDF 3.6+.
 * Registered via `plugins: { sireaderDoc: sireaderDocPlugin() }` to access the live
 * `DocumentHandle`'s per-page text, geometry, and image rendering APIs with zero patching.
 */
export function sireaderDocPlugin() {
  return {
    id: 'sireader-doc',
    token: SIREADER_DOC_TOKEN,
    scope: 'document' as const,
    create(ctx: any): { api: SireaderDocCapability } {
      return {
        api: {
          async listPages() {
            return await ctx.doc.pages.list()
          },
          async extractPageText(pageRef: any) {
            const page = ctx.doc.page(pageRef)
            const [text, layout] = await Promise.all([page.text.get(), page.text.layout()])
            return { text, layout }
          },
          async renderPageImage(pageRef: any, options = {}) {
            const viewport = options.width
              ? { kind: 'width' as const, width: Math.max(1, Math.round(options.width)) }
              : { kind: 'scale' as const, scale: 1.5 }
            const image = await ctx.doc.page(pageRef).render.image({
              viewport,
              ...(options.rect ? { rect: options.rect } : {}),
              includeAnnotations: options.includeAnnotations ?? false,
            })
            return await image.blob()
          },
        },
      }
    },
  }
}

/* ---------- EmbedPDF Text/Geometry & SiYuan OCR Extractors ---------- */

export interface EmbedPdfPageInfo {
  index: number
  ref: any
  size: { width: number; height: number }
  rotation?: number
  userUnit?: number
  label?: string | null
}

export interface EmbedPdfTextSnapshot {
  text: string
  charCount: number
  charMap?: ReadonlyArray<readonly [char: number, text: number]>
}

export interface EmbedPdfPageBox {
  x: number
  y: number
  width: number
  height: number
}

export interface EmbedPdfPageQuad {
  upperLeft: { x: number; y: number }
  upperRight: { x: number; y: number }
  lowerLeft: { x: number; y: number }
  lowerRight: { x: number; y: number }
}

export interface EmbedPdfGeometryGlyph {
  loose: EmbedPdfPageBox | EmbedPdfPageQuad
  tight?: EmbedPdfPageBox | EmbedPdfPageQuad
  space?: true
  empty?: true
}

export interface EmbedPdfGeometryRun {
  rect: EmbedPdfPageBox
  start: number
  glyphs: EmbedPdfGeometryGlyph[]
  fontSize?: number
  rotation?: number
}

export interface EmbedPdfTextLayout {
  charCount: number
  runs: readonly EmbedPdfGeometryRun[]
}

/** Resolve character boundary `boundary` ∈ [0, charCount] to UTF-16 offset in `snapshot.text`. */
export function boundaryTextOffset(snapshot: EmbedPdfTextSnapshot, boundary: number): number {
  const c = Math.max(0, Math.min(boundary, snapshot.charCount))
  const map = snapshot.charMap
  if (!map || !map.length) return Math.min(c, snapshot.text.length)

  let lo = 0
  let hi = map.length - 1
  let anchorChar = 0
  let anchorText = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (map[mid][0] <= c) {
      anchorChar = map[mid][0]
      anchorText = map[mid][1]
      lo = mid + 1
    }
    else {
      hi = mid - 1
    }
  }
  return Math.min(snapshot.text.length, anchorText + (c - anchorChar))
}

function glyphBoxToRect(box: EmbedPdfPageBox | EmbedPdfPageQuad): number[] {
  if ('upperLeft' in box) {
    const xs = [box.upperLeft.x, box.upperRight.x, box.lowerLeft.x, box.lowerRight.x]
    const ys = [box.upperLeft.y, box.upperRight.y, box.lowerLeft.y, box.lowerRight.y]
    return [round(Math.min(...xs)), round(Math.min(...ys)), round(Math.max(...xs)), round(Math.max(...ys))]
  }
  return [round(box.x), round(box.y), round(box.x + box.width), round(box.y + box.height)]
}

/** A page with almost no extractable non-whitespace text is treated as a scanned page for OCR. */
export function isScannedTextSnapshot(snapshot: EmbedPdfTextSnapshot | null | undefined, minChars = 15): boolean {
  if (!snapshot || !snapshot.text) return true
  return snapshot.text.replace(/\s+/g, '').length < minChars
}

function groupCharsIntoLines(chars: SdtCharInput[], pageWidth: number): SdtLineInput[] {
  const valid = chars.filter((ch) => {
    if (!ch.char || ch.char === '\n' || ch.char === '\r') return false
    const [x0, y0, x1, y1] = ch.quad
    return x1 > x0 && y1 > y0
  })
  if (!valid.length) return []

  // Group glyphs by visual row (handles embedded-OCR PDFs where CJK & Latin/digit runs
  // arrive in separate font runs, out of X-order, or with stray \n between runs).
  const sorted = [...valid].sort((a, b) => a.quad[1] - b.quad[1] || a.quad[0] - b.quad[0])
  interface VisualRow { top: number; bottom: number; midY: number; avgH: number; chars: SdtCharInput[] }
  const rows: VisualRow[] = []

  for (const ch of sorted) {
    const [, y0, , y1] = ch.quad
    const h = Math.max(1, y1 - y0)
    const midY = (y0 + y1) / 2

    let best: VisualRow | null = null
    let bestScore = -1
    for (let ri = rows.length - 1; ri >= 0; ri--) {
      const row = rows[ri]
      if (y0 > row.bottom + Math.max(h, row.avgH) * 0.7) break
      const overlapY = Math.min(row.bottom, y1) - Math.max(row.top, y0)
      const minH = Math.max(1, Math.min(row.bottom - row.top, h))
      const centerDist = Math.abs(midY - row.midY)
      const maxH = Math.max(row.avgH, h)
      if (overlapY >= minH * 0.3 || centerDist <= maxH * 0.45) {
        const score = overlapY - centerDist * 0.5
        if (score > bestScore) {
          bestScore = score
          best = row
        }
      }
    }

    if (best) {
      best.chars.push(ch)
      best.top = Math.min(best.top, y0)
      best.bottom = Math.max(best.bottom, y1)
      best.avgH = (best.avgH * (best.chars.length - 1) + h) / best.chars.length
      best.midY = (best.top + best.bottom) / 2
    }
    else {
      rows.push({ top: y0, bottom: y1, midY, avgH: h, chars: [ch] })
    }
  }

  // Within each visual row, sort left-to-right and split only on true column gutters.
  const lines: SdtLineInput[] = []
  for (const row of rows) {
    row.chars.sort((a, b) => a.quad[0] - b.quad[0])
    let seg: SdtCharInput[] = []
    let segLeft = 0
    let segRight = 0
    let segTop = 0
    let segBottom = 0

    const flushSeg = () => {
      if (!seg.length || !seg.some(c => c.char.trim().length > 0)) {
        seg = []
        return
      }
      lines.push({
        rect: [round(segLeft), round(segTop), round(segRight), round(segBottom)],
        chars: seg,
      })
      seg = []
    }

    for (const ch of row.chars) {
      const [x0, y0, x1, y1] = ch.quad
      const h = Math.max(1, y1 - y0)
      if (!seg.length) {
        seg = [ch]
        segLeft = x0
        segRight = x1
        segTop = y0
        segBottom = y1
        continue
      }
      const gapX = x0 - segRight
      const colGutter = Math.max(row.avgH * 3.5, pageWidth * 0.08)
      if (gapX > colGutter) {
        flushSeg()
        seg = [ch]
        segLeft = x0
        segRight = x1
        segTop = y0
        segBottom = y1
        continue
      }
      const prevChar = seg[seg.length - 1].char
      if (
        gapX > h * 0.25
        && !/\s$/.test(prevChar)
        && !/^\s/.test(ch.char)
        && /[A-Za-z0-9.,;:!?()[\]]/.test(prevChar + ch.char)
      ) {
        seg.push({ char: ' ', quad: [round(segRight), round(segTop), round(x0), round(segBottom)], fontSize: ch.fontSize })
      }
      seg.push(ch)
      segLeft = Math.min(segLeft, x0)
      segRight = Math.max(segRight, x1)
      segTop = Math.min(segTop, y0)
      segBottom = Math.max(segBottom, y1)
    }
    flushSeg()
  }

  return lines
}

/** Convert EmbedPDF `PageTextSnapshot` + `TextLayout` into `SdtPageInput` (native page space). */
export function extractEmbedPdfPage(
  pageInfo: EmbedPdfPageInfo,
  snapshot: EmbedPdfTextSnapshot,
  layout: EmbedPdfTextLayout,
): SdtPageInput {
  const width = round(pageInfo.size.width)
  const height = round(pageInfo.size.height)
  const chars: SdtCharInput[] = []

  for (const run of layout.runs || []) {
    const fontSize = Number(run.fontSize) || 0
    for (let gi = 0; gi < run.glyphs.length; gi++) {
      const glyph = run.glyphs[gi]
      const charIndex = run.start + gi
      const text = snapshot.text.slice(boundaryTextOffset(snapshot, charIndex), boundaryTextOffset(snapshot, charIndex + 1))
      if (!text) continue

      const rect = glyph.empty ? [0, 0, 0, 0] : glyphBoxToRect(glyph.loose)
      const parts = Array.from(text)
      const stepW = parts.length > 1 ? (rect[2] - rect[0]) / parts.length : 0
      for (let pi = 0; pi < parts.length; pi++) {
        chars.push({
          char: parts[pi],
          quad: parts.length > 1
            ? [round(rect[0] + pi * stepW), rect[1], round(rect[0] + (pi + 1) * stepW), rect[3]]
            : rect,
          fontSize: fontSize || round(Math.max(0, rect[3] - rect[1])),
        })
      }
    }
  }

  return {
    pageIndex: pageInfo.index,
    viewRect: [0, 0, width, height],
    rotation: pageInfo.rotation || 0,
    userUnit: pageInfo.userUnit || 1,
    lines: groupCharsIntoLines(chars, width),
  }
}

/** Convert SiYuan `/api/asset/ocr` TSV result (`ocrJSON`) into `SdtPageInput` in PDF page space. */
export function extractSiyuanOcrPage(
  pageInfo: EmbedPdfPageInfo,
  ocrResult: { text?: string; ocrJSON?: Array<Record<string, any>> } | null | undefined,
  imageSize: { width: number; height: number },
): SdtPageInput {
  const width = round(pageInfo.size.width)
  const height = round(pageInfo.size.height)
  const sx = imageSize.width > 0 ? width / imageSize.width : 1
  const sy = imageSize.height > 0 ? height / imageSize.height : 1

  const rows = Array.isArray(ocrResult?.ocrJSON) ? ocrResult!.ocrJSON! : []
  interface OcrBox { x0: number; y0: number; w: number; h: number; text: string }
  const boxes: OcrBox[] = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const raw = String(row.text || '').trim()
    if (!raw || (row.level != null && Number(row.level) !== 5)) continue

    const x0 = Number(row.left) * sx
    const y0 = Number(row.top) * sy
    const w = Number(row.width) * sx
    const h = Number(row.height) * sy
    if (![x0, y0, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue
    boxes.push({ x0, y0, w, h, text: raw })
  }

  // Group OCR boxes by visual row overlap (instead of trusting Tesseract block_num/line_num,
  // which frequently splits a single Chinese sentence into multiple fragments).
  boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  interface VisualRow { top: number; bottom: number; items: OcrBox[] }
  const visualRows: VisualRow[] = []
  for (const box of boxes) {
    const bBottom = box.y0 + box.h
    let best: VisualRow | null = null
    let bestOverlap = 0
    for (let ri = visualRows.length - 1; ri >= 0; ri--) {
      const vr = visualRows[ri]
      if (box.y0 > vr.bottom + box.h * 0.6) break
      const overlap = Math.min(vr.bottom, bBottom) - Math.max(vr.top, box.y0)
      const minH = Math.max(1, Math.min(vr.bottom - vr.top, box.h))
      if (overlap >= minH * 0.35 && overlap > bestOverlap) {
        bestOverlap = overlap
        best = vr
      }
    }
    if (best) {
      best.items.push(box)
      best.top = Math.min(best.top, box.y0)
      best.bottom = Math.max(best.bottom, bBottom)
    }
    else {
      visualRows.push({ top: box.y0, bottom: bBottom, items: [box] })
    }
  }

  const lines: SdtLineInput[] = []
  for (const vr of visualRows) {
    vr.items.sort((a, b) => a.x0 - b.x0)
    const chars: SdtCharInput[] = []
    for (const box of vr.items) {
      if (chars.length > 0) {
        const prev = chars[chars.length - 1]
        const gap = box.x0 - prev.quad[2]
        if (
          (/[A-Za-z0-9.,;:!?)]/.test(prev.char) && /[A-Za-z0-9(]/.test(box.text[0]))
          || (gap > box.h * 0.6 && /[A-Za-z0-9]/.test(prev.char + box.text[0]))
        ) {
          chars.push({ char: ' ', quad: [prev.quad[2], prev.quad[1], round(box.x0), prev.quad[3]], fontSize: round(box.h) })
        }
      }
      const parts = Array.from(box.text)
      const step = box.w / Math.max(1, parts.length)
      for (let pi = 0; pi < parts.length; pi++) {
        chars.push({
          char: parts[pi],
          quad: [round(box.x0 + pi * step), round(box.y0), round(box.x0 + (pi + 1) * step), round(box.y0 + box.h)],
          fontSize: round(box.h),
        })
      }
    }
    if (!chars.length) continue
    lines.push({
      rect: [
        round(Math.min(...chars.map(c => c.quad[0]))),
        round(Math.min(...chars.map(c => c.quad[1]))),
        round(Math.max(...chars.map(c => c.quad[2]))),
        round(Math.max(...chars.map(c => c.quad[3]))),
      ],
      chars,
    })
  }

  if (!lines.length && ocrResult?.text?.trim()) {
    const textLines = ocrResult.text.trim().split(/\r?\n/).filter(l => l.trim())
    const lineH = height / Math.max(1, textLines.length + 2)
    textLines.forEach((text, idx) => {
      const y0 = round(lineH * (idx + 1))
      const y1 = round(y0 + lineH * 0.75)
      const parts = Array.from(text.trim())
      const step = (width * 0.8) / Math.max(1, parts.length)
      lines.push({
        rect: [round(width * 0.1), y0, round(width * 0.9), y1],
        chars: parts.map((char, pi) => ({
          char,
          quad: [round(width * 0.1 + pi * step), y0, round(width * 0.1 + (pi + 1) * step), y1],
          fontSize: 12,
        })),
      })
    })
  }

  return {
    pageIndex: pageInfo.index,
    viewRect: [0, 0, width, height],
    rotation: pageInfo.rotation || 0,
    userUnit: pageInfo.userUnit || 1,
    lines,
  }
}

/* ---------- SDT ↔ EmbedPDF Annotation Coordinate Helpers ---------- */

export function pdfPositionToEmbedPdfQuads(rects: number[][]) {
  return rects.map(([x0, y0, x1, y1]) => ({
    upperLeft: { x: x0, y: y0 },
    upperRight: { x: x1, y: y0 },
    lowerLeft: { x: x0, y: y1 },
    lowerRight: { x: x1, y: y1 },
  }))
}

export function embedPdfAnnotationToPdfPosition(annotation: any, pageIndex: number): PDFPosition | null {
  if (pageIndex < 0) return null
  const rects: number[][] = []
  if (Array.isArray(annotation.quadPoints) && annotation.quadPoints.length) {
    for (const q of annotation.quadPoints) {
      const pts = [q.upperLeft, q.upperRight, q.lowerLeft, q.lowerRight].filter(Boolean)
      if (!pts.length) continue
      const xs = pts.map((p: any) => p.x)
      const ys = pts.map((p: any) => p.y)
      rects.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
    }
  }
  else if (annotation.rect) {
    const r = annotation.rect
    const x = r.origin ? r.origin.x : r.x
    const y = r.origin ? r.origin.y : r.y
    const w = r.size ? r.size.width : r.width
    const h = r.size ? r.size.height : r.height
    if ([x, y, w, h].every(Number.isFinite)) rects.push([x, y, x + w, y + h])
  }
  return rects.length ? { pageIndex, rects } : null
}
