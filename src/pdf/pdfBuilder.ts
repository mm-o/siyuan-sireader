import type { ContentBlockNode, SDTDocument, SDTPosition, TextNode } from './sdt/schema'

export interface ReflowPdfOptions {
  pageWidth?: number
  pageHeight?: number
  marginX?: number
  marginY?: number
  fontSize?: number
  lineHeight?: number
  /**
   * When false (default — works identically on Desktop Electron AND Web browsers),
   * renders crisp Retina canvas pages using native OS CJK fonts + invisible Identity-H/ToUnicode PDF text layer.
   */
  useVectorCjk?: boolean
  /** Optional theme palette (CSS variables are automatically resolved for Canvas 2D). */
  backgroundColor?: string
  textColor?: string
}

/** Normalized block entry extracted from an `SDTDocument`'s `ContentBlockNode[]`. */
export interface ReflowBlockInput {
  blockIndex: number
  pageIndex: number
  block: ContentBlockNode
  /** Flattened text across all `TextNode` children of `block.content`. */
  text: string
  /** Flat offset ranges of each `TextNode` child `[childIdx, startFlat, endFlat]`. */
  children: Array<{ childIndex: number; start: number; end: number }>
}

/**
 * A single laid-out line on a generated reflow PDF page, in top-down PDF page coordinates
 * (matching EmbedPDF's `quadPoints` / `rect` coordinate convention).
 */
export interface ReflowLineSpan {
  blockIndex: number
  sourcePageIndex: number
  startOffset: number
  endOffset: number
  text: string
  x: number
  yTop: number
  width: number
  height: number
  fontSize: number
  bold: boolean
  /** Cumulative x coordinates for each UTF-16 code unit in `text` (length = text.length + 1). */
  charXs: number[]
  /** Child offset map of the owning block for converting flat offset <-> `[blockIndex, childIdx, localOffset]`. */
  children: Array<{ childIndex: number; start: number; end: number }>
}

export interface ReflowLayoutPage {
  sourcePageIndex: number
  lines: ReflowLineSpan[]
  /** Immutable batch-scoped `SDTDocument` owning the `blockIndex` references on this page. */
  sdt?: SDTDocument
}

export interface ReflowPdfBatch {
  bytes: Uint8Array
  /** Primary original PDF pageIndex for each generated reflow page. */
  pageMap: number[]
  /** Laid-out line spans per generated reflow page for exact bidirectional annotation mapping. */
  pages: ReflowLayoutPage[]
}

const NO_LINE_START = /^[,.;:!?)}\]>，。！？、；：）》】」』”’·…]$/
const CJK_CHAR = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/
const FONT_STACK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'

// Shared measurement canvas & width cache across batches (eliminates per-batch DOM allocation & re-measure)
let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined
const sharedWidthCache = new Map<string, number>()

/** Extract primary source `pageIndex` from a `ContentBlockNode` (via its anchors or children). */
export function blockPageIndexOf(block: ContentBlockNode): number {
  const fromAnchor = (anchor?: { textMap?: string; pageRects?: number[][] }): number | null => {
    if (anchor?.pageRects?.length && typeof anchor.pageRects[0]?.[0] === 'number') {
      return anchor.pageRects[0][0]
    }
    if (anchor?.textMap) {
      const first = Number.parseInt(anchor.textMap.split('|', 1)[0], 10)
      if (Number.isFinite(first) && first >= 0) return first
    }
    return null
  }
  const direct = fromAnchor(block.anchor)
  if (direct !== null) return direct
  if (block.snapshot && typeof block.snapshot.pageIndex === 'number') return block.snapshot.pageIndex
  if (Array.isArray(block.content)) {
    for (const child of block.content) {
      const hit = fromAnchor((child as TextNode)?.anchor)
      if (hit !== null) return hit
    }
  }
  return -1
}

/** Flatten a `ContentBlockNode`'s `TextNode` children into a `ReflowBlockInput`. */
export function flattenSdtBlock(block: ContentBlockNode, blockIndex: number, fallbackPageIndex = 0): ReflowBlockInput {
  let text = ''
  const children: Array<{ childIndex: number; start: number; end: number }> = []
  if (Array.isArray(block.content)) {
    for (let ci = 0; ci < block.content.length; ci++) {
      const child = block.content[ci] as TextNode | undefined
      if (!child || typeof child.text !== 'string') continue
      const start = text.length
      text += child.text
      children.push({ childIndex: ci, start, end: text.length })
    }
  }
  const pageIndex = blockPageIndexOf(block)
  return {
    blockIndex,
    pageIndex: pageIndex >= 0 ? pageIndex : fallbackPageIndex,
    block,
    text,
    children,
  }
}

/** Approximate advance width ratio (relative to fontSize) for fallback metrics. */
export function charWidthRatio(ch: string): number {
  const code = ch.charCodeAt(0)
  if (code <= 0x20) return 0.32
  if (code < 0x7F) {
    if ('ilI|!.,;:\'`'.includes(ch)) return 0.30
    if ('fjt()[]{}r'.includes(ch)) return 0.36
    if ('wmWM@%#'.includes(ch)) return 0.78
    if (ch >= 'A' && ch <= 'Z') return 0.64
    return 0.52
  }
  if (CJK_CHAR.test(ch)) return 1.0
  return 0.62
}

interface MeasureContext {
  widthOf(ch: string, fontSize: number, bold: boolean): number
}

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) return sharedMeasureCtx
  sharedMeasureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  return sharedMeasureCtx
}

function createMeasurer(useVectorCjk: boolean): MeasureContext {
  const ctx = !useVectorCjk ? getMeasureCtx() : null
  if (ctx) {
    let activeFont = ''
    return {
      widthOf(ch: string, fontSize: number, bold: boolean) {
        const key = `${bold ? 1 : 0}:${fontSize}:${ch}`
        const hit = sharedWidthCache.get(key)
        if (hit !== undefined) return hit
        const font = `${bold ? '700 ' : ''}${fontSize}px ${FONT_STACK}`
        if (font !== activeFont) {
          ctx.font = font
          activeFont = font
        }
        const w = ctx.measureText(ch).width || fontSize * charWidthRatio(ch)
        if (sharedWidthCache.size > 4096) sharedWidthCache.clear()
        sharedWidthCache.set(key, w)
        return w
      },
    }
  }
  return {
    widthOf(ch: string, fontSize: number, _bold: boolean) {
      const code = ch.charCodeAt(0)
      if (code >= 0x20 && code <= 0x7E) return fontSize * 0.5
      return fontSize * charWidthRatio(ch)
    },
  }
}

function resolveCanvasColor(value: string | undefined, fallback: string): string {
  const raw = (value || '').trim()
  if (!raw) return fallback
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw) || /^rgba?\(/i.test(raw) || /^hsla?\(/i.test(raw)) {
    return raw
  }
  if (typeof document !== 'undefined' && typeof getComputedStyle !== 'undefined') {
    const varMatch = /^var\(\s*(--[^,)\s]+)/.exec(raw)
    if (varMatch) {
      const resolved = getComputedStyle(document.documentElement).getPropertyValue(varMatch[1]).trim()
      if (resolved) return resolveCanvasColor(resolved, fallback)
    }
  }
  return fallback
}

function blockStyle(block: ContentBlockNode, text: string, baseSize: number, baseLineHeight: number) {
  const type = block.type || 'p'
  if (/^h[1-6]$/.test(type)) {
    const level = Math.max(1, Math.min(3, Number(type[1]) || 2))
    const scale = level === 1 ? 1.38 : level === 2 ? 1.22 : 1.1
    const fontSize = Math.round(baseSize * scale * 10) / 10
    return {
      fontSize,
      lineStep: fontSize * 1.45,
      spaceBefore: fontSize * 0.85,
      spaceAfter: fontSize * 0.42,
      indentX: 0,
      firstLineIndent: 0,
      bold: true,
    }
  }
  if (type === 'blockquote') {
    const fontSize = Math.max(9.5, baseSize * 0.94)
    return {
      fontSize,
      lineStep: fontSize * baseLineHeight,
      spaceBefore: baseSize * 0.35,
      spaceAfter: baseSize * 0.52,
      indentX: baseSize * 1.2,
      firstLineIndent: 0,
      bold: false,
    }
  }
  if (type === 'li') {
    return {
      fontSize: baseSize,
      lineStep: baseSize * baseLineHeight,
      spaceBefore: baseSize * 0.15,
      spaceAfter: baseSize * 0.32,
      indentX: baseSize * 1.1,
      firstLineIndent: 0,
      bold: false,
    }
  }
  if (block.flowClass === 'caption') {
    const fontSize = Math.max(9, baseSize * 0.88)
    return {
      fontSize,
      lineStep: fontSize * 1.48,
      spaceBefore: baseSize * 0.2,
      spaceAfter: baseSize * 0.5,
      indentX: 0,
      firstLineIndent: 0,
      bold: false,
    }
  }
  const isCjkParagraph = CJK_CHAR.test(text.slice(0, 24))
  return {
    fontSize: baseSize,
    lineStep: baseSize * baseLineHeight,
    spaceBefore: 0,
    spaceAfter: baseSize * 0.58,
    indentX: 0,
    firstLineIndent: isCjkParagraph ? baseSize * 2 : 0,
    bold: false,
  }
}

/**
 * Lay out `ReflowBlockInput[]` into paginated `ReflowLayoutPage`s with exact character positions.
 */
export function layoutSdtBlocksToPages(
  items: ReflowBlockInput[],
  options: ReflowPdfOptions = {},
): ReflowLayoutPage[] {
  const pageWidth = options.pageWidth ?? 595
  const pageHeight = options.pageHeight ?? 842
  const marginX = options.marginX ?? 44
  const marginY = options.marginY ?? 42
  const baseSize = options.fontSize ?? 11
  const baseLineHeight = options.lineHeight ?? 1.62
  const useVectorCjk = options.useVectorCjk ?? false
  const contentBottom = pageHeight - marginY - 14
  const measurer = createMeasurer(useVectorCjk)

  const pages: ReflowLayoutPage[] = []
  let currentLines: ReflowLineSpan[] = []
  let currentSourcePage = items[0]?.pageIndex ?? 0
  let y = marginY

  const flushPage = (nextSourcePage: number) => {
    if (currentLines.length) {
      pages.push({ sourcePageIndex: currentSourcePage, lines: currentLines })
      currentLines = []
    }
    currentSourcePage = nextSourcePage
    y = marginY
  }

  for (const item of items) {
    const { blockIndex, pageIndex, block, text, children } = item
    if (block.flowClass === 'header' || block.flowClass === 'footer') continue
    if (!text || !text.trim()) continue

    const style = blockStyle(block, text, baseSize, baseLineHeight)
    const blockStartX = marginX + style.indentX
    const maxWidthFull = Math.max(80, pageWidth - marginX * 2 - style.indentX)

    if (currentLines.length > 0) {
      y += style.spaceBefore
      if (y + style.lineStep > contentBottom) {
        flushPage(pageIndex)
      }
    }
    else {
      currentSourcePage = pageIndex
    }

    let pos = 0
    let isFirstLine = true
    while (pos < text.length) {
      if (!isFirstLine) {
        while (pos < text.length && text[pos] === ' ') pos++
        if (pos >= text.length) break
      }

      const lineX = blockStartX + (isFirstLine ? style.firstLineIndent : 0)
      const availWidth = Math.max(60, maxWidthFull - (isFirstLine ? style.firstLineIndent : 0))
      const lineStart = pos
      const charXs: number[] = [lineX]
      let cursorX = lineX
      let lastBreakPos = -1
      let lastBreakLen = 0

      while (pos < text.length) {
        const ch = text[pos]
        if (ch === '\n' || ch === '\r') {
          pos++
          break
        }
        const w = measurer.widthOf(ch, style.fontSize, style.bold)
        if (cursorX - lineX + w > availWidth && pos > lineStart) {
          if (lastBreakPos > lineStart && !CJK_CHAR.test(ch) && /[A-Za-z0-9]/.test(ch)) {
            pos = lastBreakPos
            charXs.length = lastBreakLen
            cursorX = charXs[charXs.length - 1]
          }
          else if (NO_LINE_START.test(ch) && pos - lineStart > 2) {
            pos--
            charXs.pop()
            cursorX = charXs[charXs.length - 1]
          }
          break
        }
        cursorX += w
        pos++
        charXs.push(cursorX)

        if (ch === ' ' || ch === '-' || CJK_CHAR.test(ch)) {
          lastBreakPos = pos
          lastBreakLen = charXs.length
        }
      }

      const lineEnd = pos
      const lineText = text.slice(lineStart, lineEnd).replace(/[\r\n]+$/g, '')
      if (lineText.length > 0) {
        if (y + style.lineStep > contentBottom && currentLines.length > 0) {
          flushPage(pageIndex)
        }
        if (currentLines.length === 0) currentSourcePage = pageIndex
        const trimmedXs = charXs.slice(0, lineText.length + 1)
        currentLines.push({
          blockIndex,
          sourcePageIndex: pageIndex,
          startOffset: lineStart,
          endOffset: lineStart + lineText.length,
          text: lineText,
          x: lineX,
          yTop: y,
          width: Math.max(1, (trimmedXs[trimmedXs.length - 1] ?? lineX) - lineX),
          height: style.fontSize * 1.15,
          fontSize: style.fontSize,
          bold: style.bold,
          charXs: trimmedXs,
          children,
        })
        y += style.lineStep
      }
      isFirstLine = false
    }

    y += style.spaceAfter
  }

  if (currentLines.length) {
    pages.push({ sourcePageIndex: currentSourcePage, lines: currentLines })
  }
  return pages
}

/* ---------- Minimal Zero-Dependency PDF 1.4 Writer ---------- */

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xFF
  return out
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0
  for (const p of parts) total += p.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.byteLength
  }
  return out
}

function toUtf16BeHex(str: string): string {
  let out = '<'
  for (let i = 0; i < str.length; i++) {
    out += str.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase()
  }
  return out + '>'
}

function num(v: number): string {
  return (Math.round(v * 100) / 100).toString()
}

function buildTextContentStream(
  page: ReflowLayoutPage,
  pageWidth: number,
  pageHeight: number,
  invisible: boolean,
): string {
  const ops: string[] = ['BT']
  if (invisible) ops.push('3 Tr')
  else ops.push('0.12 0.13 0.16 rg')

  let lastFontSize = -1
  for (const line of page.lines) {
    if (line.fontSize !== lastFontSize) {
      ops.push(`/F1 ${num(line.fontSize)} Tf`)
      lastFontSize = line.fontSize
    }
    if (invisible && line.text.length > 0) {
      let nominal = 0
      for (let i = 0; i < line.text.length; i++) {
        const code = line.text.charCodeAt(i)
        nominal += (code >= 0x20 && code <= 0x7E ? 0.5 : 1.0) * line.fontSize
      }
      const tz = nominal > 0 ? Math.max(40, Math.min(200, (line.width / nominal) * 100)) : 100
      ops.push(`${num(tz)} Tz`)
    }
    const baselineY = pageHeight - line.yTop - line.fontSize * 0.85
    ops.push(`1 0 0 1 ${num(line.x)} ${num(baselineY)} Tm`)
    ops.push(`${toUtf16BeHex(line.text)} Tj`)
  }

  if (!invisible) {
    const label = `p. ${page.sourcePageIndex + 1}`
    ops.push('0.52 0.55 0.60 rg')
    ops.push('/F1 8.5 Tf')
    ops.push(`1 0 0 1 ${num(pageWidth - 54)} 16 Tm`)
    ops.push(`${toUtf16BeHex(label)} Tj`)
  }

  ops.push('ET')
  return ops.join('\n')
}

async function renderCanvasJpeg(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  page: ReflowLayoutPage,
  pageWidth: number,
  pageHeight: number,
  dpr: number,
  bgColor: string,
  fgColor: string,
): Promise<Uint8Array | null> {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = bgColor
  ctx.fillRect(0, 0, pageWidth, pageHeight)

  ctx.fillStyle = fgColor
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  let activeFont = ''
  for (const line of page.lines) {
    const font = `${line.bold ? '700 ' : ''}${line.fontSize}px ${FONT_STACK}`
    if (font !== activeFont) {
      ctx.font = font
      activeFont = font
    }
    ctx.fillText(line.text, line.x, line.yTop + line.fontSize * 0.85)
  }

  ctx.fillStyle = '#8a919e'
  ctx.font = '8.5px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText(`第 ${page.sourcePageIndex + 1} 页`, pageWidth - 32, pageHeight - 16)

  // Prefer native binary `toBlob` (avoids base64 string encode + atob decode overhead)
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    if (blob) return new Uint8Array(await blob.arrayBuffer())
  }
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88)
  const base64 = dataUrl.split(',')[1]
  if (!base64) return null
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const TO_UNICODE_CMAP_BYTES = asciiBytes([
  '/CIDInit /ProcSet findresource begin',
  '12 dict begin',
  'begincmap',
  '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
  '/CMapName /Adobe-Identity-UCS def',
  '/CMapType 2 def',
  '1 begincodespacerange',
  '<0000> <FFFF>',
  'endcodespacerange',
  '1 beginbfrange',
  '<0000> <FFFF> <0000>',
  'endbfrange',
  'endcmap',
  'CMapName currentdict /CMap defineresource pop',
  'end',
  'end',
].join('\n'))

/**
 * Encode `ReflowLayoutPage[]` into a standalone PDF 1.4 `Uint8Array`.
 * Reuses one canvas across all pages in the batch and uses binary `toBlob` to minimize memory/CPU.
 */
export async function encodeReflowPagesToPdf(
  pages: ReflowLayoutPage[],
  options: ReflowPdfOptions = {},
): Promise<Uint8Array> {
  const pageWidth = options.pageWidth ?? 595
  const pageHeight = options.pageHeight ?? 842
  const useVectorCjk = options.useVectorCjk ?? false
  const bgColor = resolveCanvasColor(options.backgroundColor, '#ffffff')
  const fgColor = resolveCanvasColor(options.textColor, '#1f2329')

  const effectivePages: ReflowLayoutPage[] = pages.length
    ? pages
    : [{ sourcePageIndex: 0, lines: [] }]

  const objects: Array<{ id: number; body: Uint8Array }> = []
  let nextId = 7
  const pageIds: number[] = []

  const pushStrObj = (id: number, content: string) => {
    objects.push({ id, body: asciiBytes(`${id} 0 obj\n${content}\nendobj\n`) })
  }

  // Allocate a single reusable canvas for the whole batch
  const dpr = 2.25
  const pixelW = Math.round(pageWidth * dpr)
  const pixelH = Math.round(pageHeight * dpr)
  let batchCanvas: HTMLCanvasElement | null = null
  let batchCtx: CanvasRenderingContext2D | null = null
  if (!useVectorCjk && typeof document !== 'undefined') {
    batchCanvas = document.createElement('canvas')
    batchCanvas.width = pixelW
    batchCanvas.height = pixelH
    batchCtx = batchCanvas.getContext('2d')
  }

  for (const page of effectivePages) {
    const pageId = nextId++
    const contentId = nextId++
    pageIds.push(pageId)

    let imgId = 0
    if (batchCanvas && batchCtx) {
      const jpegBytes = await renderCanvasJpeg(batchCanvas, batchCtx, page, pageWidth, pageHeight, dpr, bgColor, fgColor)
      if (jpegBytes) {
        imgId = nextId++
        const imgHead = asciiBytes(
          `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelW} /Height ${pixelH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`,
        )
        const imgTail = asciiBytes('\nendstream\nendobj\n')
        objects.push({ id: imgId, body: concatBytes([imgHead, jpegBytes, imgTail]) })
      }
    }

    const textStream = buildTextContentStream(page, pageWidth, pageHeight, imgId > 0)
    const fullStream = imgId > 0
      ? `q\n${num(pageWidth)} 0 0 ${num(pageHeight)} 0 0 cm\n/Im1 Do\nQ\n${textStream}`
      : textStream
    const streamBytes = asciiBytes(fullStream)

    objects.push({
      id: contentId,
      body: concatBytes([
        asciiBytes(`${contentId} 0 obj\n<< /Length ${streamBytes.byteLength} >>\nstream\n`),
        streamBytes,
        asciiBytes('\nendstream\nendobj\n'),
      ]),
    })

    const xobjDict = imgId > 0 ? ` /XObject << /Im1 ${imgId} 0 R >>` : ''
    pushStrObj(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageWidth)} ${num(pageHeight)}] /Resources << /Font << /F1 3 0 R >>${xobjDict} >> /Contents ${contentId} 0 R >>`,
    )
  }

  // Release canvas backing store promptly
  if (batchCanvas) {
    batchCanvas.width = 0
    batchCanvas.height = 0
  }

  const fixedObjects: Array<{ id: number; body: Uint8Array }> = [
    { id: 1, body: asciiBytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n') },
    { id: 2, body: asciiBytes(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`) },
    { id: 3, body: asciiBytes('3 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /SireaderSans /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 6 0 R >>\nendobj\n') },
    { id: 4, body: asciiBytes('4 0 obj\n<< /Type /Font /Subtype /CIDFontType0 /BaseFont /SireaderSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /DW 1000 /W [32 126 500] >>\nendobj\n') },
    { id: 5, body: asciiBytes('5 0 obj\n<< /Type /FontDescriptor /FontName /SireaderSans /Flags 4 /FontBBox [-250 -250 1000 1000] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 750 /StemV 80 >>\nendobj\n') },
    {
      id: 6,
      body: concatBytes([
        asciiBytes(`6 0 obj\n<< /Length ${TO_UNICODE_CMAP_BYTES.byteLength} >>\nstream\n`),
        TO_UNICODE_CMAP_BYTES,
        asciiBytes('\nendstream\nendobj\n'),
      ]),
    },
  ]

  const allObjects = [...fixedObjects, ...objects].sort((a, b) => a.id - b.id)
  const parts: Uint8Array[] = [asciiBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')]
  let bytePos = parts[0].byteLength
  const offsets: number[] = [0]

  for (const obj of allObjects) {
    offsets[obj.id] = bytePos
    parts.push(obj.body)
    bytePos += obj.body.byteLength
  }

  const xrefOffset = bytePos
  const count = allObjects.length + 1
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`
  for (let id = 1; id < count; id++) {
    xref += `${String(offsets[id] || 0).padStart(10, '0')} 00000 n \n`
  }
  xref += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  parts.push(asciiBytes(xref))

  return concatBytes(parts)
}

/**
 * Convenience entry: lay out `ReflowBlockInput[]` and encode them into a PDF batch.
 */
export async function buildReflowPdfBatch(
  items: ReflowBlockInput[],
  options: ReflowPdfOptions = {},
  sdt?: SDTDocument,
): Promise<ReflowPdfBatch> {
  const pages = layoutSdtBlocksToPages(items, options)
  if (sdt) {
    for (const p of pages) p.sdt = sdt
  }
  const bytes = await encodeReflowPagesToPdf(pages, options)
  const pageMap = pages.map(p => p.sourcePageIndex)
  return { bytes, pageMap, pages }
}

/* ---------- Exact Reflow-Page ↔ SDT Coordinate Projection ---------- */

function flatOffsetToSdtPoint(
  blockIndex: number,
  children: Array<{ childIndex: number; start: number; end: number }>,
  offset: number,
  isEnd: boolean,
): number[] {
  if (!children.length) return [blockIndex, 0, offset]
  for (const ch of children) {
    if (isEnd ? offset <= ch.end : offset < ch.end) {
      return [blockIndex, ch.childIndex, Math.max(0, offset - ch.start)]
    }
  }
  const last = children[children.length - 1]
  return [blockIndex, last.childIndex, Math.max(0, last.end - last.start)]
}

function sdtPointToFlatOffset(
  children: Array<{ childIndex: number; start: number; end: number }>,
  point: number[],
): number {
  if (point.length <= 2) return point[1] ?? 0
  const childIdx = point[1]
  const localOffset = point[2] ?? 0
  const match = children.find(c => c.childIndex === childIdx)
  return match ? match.start + localOffset : localOffset
}

/**
 * Map a set of top-down rects `[x0, y0, x1, y1]` on a generated reflow page
 * back to an exact `SDTPosition` (`{ start: [blockIdx, childIdx, offset], end: [...] }`).
 */
export function mapReflowRectsToSdtRange(
  page: ReflowLayoutPage | undefined,
  rects: number[][],
): SDTPosition | null {
  if (!page?.lines.length || !rects.length) return null

  const hits: Array<{ blockIndex: number; start: number; end: number; children: ReflowLineSpan['children'] }> = []

  for (const [rx0, ry0, rx1, ry1] of rects) {
    const rMidY = (ry0 + ry1) / 2
    for (const line of page.lines) {
      const lineBottom = line.yTop + line.height
      const overlapY = Math.min(lineBottom, ry1) - Math.max(line.yTop, ry0)
      if (overlapY < line.height * 0.25 && (rMidY < line.yTop || rMidY > lineBottom)) continue
      if (rx1 <= line.x || rx0 >= line.x + line.width) continue

      let sIdx = -1
      let eIdx = -1
      for (let i = 0; i < line.text.length; i++) {
        const cx0 = line.charXs[i]
        const cx1 = line.charXs[i + 1]
        const midX = (cx0 + cx1) / 2
        if (midX >= rx0 - 1 && midX <= rx1 + 1) {
          if (sIdx === -1) sIdx = i
          eIdx = i + 1
        }
      }
      if (sIdx !== -1 && eIdx > sIdx) {
        hits.push({
          blockIndex: line.blockIndex,
          start: line.startOffset + sIdx,
          end: line.startOffset + eIdx,
          children: line.children,
        })
      }
    }
  }

  if (!hits.length) return null
  hits.sort((a, b) => a.blockIndex - b.blockIndex || a.start - b.start)
  const first = hits[0]
  const last = hits[hits.length - 1]
  return {
    start: flatOffsetToSdtPoint(first.blockIndex, first.children, first.start, false),
    end: flatOffsetToSdtPoint(last.blockIndex, last.children, last.end, true),
  }
}

/**
 * Project an `SDTPosition` forward onto a generated reflow page's top-down rects `[x0, y0, x1, y1][]`.
 */
export function mapSdtRangeToReflowRects(
  page: ReflowLayoutPage | undefined,
  start: number[],
  end: number[],
): number[][] {
  if (!page?.lines.length || !start.length || !end.length) return []
  const rects: number[][] = []
  const sb = start[0]
  const eb = end[0]

  for (const line of page.lines) {
    if (line.blockIndex < sb || line.blockIndex > eb) continue
    const so = line.blockIndex === sb ? sdtPointToFlatOffset(line.children, start) : line.startOffset
    const eo = line.blockIndex === eb ? sdtPointToFlatOffset(line.children, end) : line.endOffset
    const from = Math.max(line.startOffset, so)
    const to = Math.min(line.endOffset, eo)
    if (to <= from) continue

    const localStart = from - line.startOffset
    const localEnd = to - line.startOffset
    const x0 = line.charXs[localStart] ?? line.x
    const x1 = line.charXs[localEnd] ?? (line.x + line.width)
    if (x1 > x0) {
      rects.push([x0, line.yTop, x1, line.yTop + line.height])
    }
  }
  return rects
}
