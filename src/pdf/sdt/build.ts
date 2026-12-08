import {
  SDT_SCHEMA_VERSION,
  type ContentBlockNode,
  type PageCatalogEntry,
  type SDTDocument,
  type TextNode,
} from './schema'
import { buildRunsFromChars, encodeTextMap } from './textMap'

/** One character with source geometry as reported by the PDF text extractor. */
export interface SdtCharInput {
  char: string
  /** Quad as `[x0, y0, x1, y1, x2, y2, x3, y3]` (or a 4-value bbox). */
  quad: number[]
  fontSize: number
  font?: string
  bold?: boolean
  italic?: boolean
  color?: string
}

export interface SdtLineInput {
  rect: number[]
  chars: SdtCharInput[]
  /** 1 = rotated text. */
  mode?: number
}

export interface SdtPageInput {
  pageIndex: number
  viewRect: number[]
  rotation: number
  userUnit: number
  lines: SdtLineInput[]
}

/** @deprecated Use `SdtCharInput` / `SdtLineInput` / `SdtPageInput`. */
export type MuPdfChar = SdtCharInput
export type MuPdfLine = SdtLineInput
export type MuPdfPageInput = SdtPageInput

export interface BuildOptions {
  title?: string
  /** Blocks whose top/bottom is within this fraction of page height are candidates for header/footer. */
  marginRatio?: number
  /** Line spacing multiplier under which two lines belong to the same paragraph. */
  paragraphGap?: number
}

const DEFAULT_MARGIN_RATIO = 0.08
const DEFAULT_PARAGRAPH_GAP = 1.65

/** Bounding box of a quad or bbox. */
export function quadToRect(quad: number[]): number[] {
  if (quad.length >= 8) {
    const xs = [quad[0], quad[2], quad[4], quad[6]]
    const ys = [quad[1], quad[3], quad[5], quad[7]]
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  return [quad[0], quad[1], quad[2], quad[3]]
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)))
  return sorted[idx]
}

const median = (values: number[]) => percentile(values, 0.5)

interface LineInfo {
  rect: number[]
  text: string
  chars: MuPdfChar[]
  rects: number[][]
  size: number
  height: number
}

function describeLine(line: MuPdfLine): LineInfo | null {
  // Keep whitespace chars so Latin words don't glue together; textMap skips whitespace automatically.
  const chars = line.chars.filter(item => !!item.char)
  if (!chars.some(item => item.char.trim().length > 0)) return null
  const rects = chars.map(item => quadToRect(item.quad))
  const text = chars.map(item => item.char).join('')
  const nonEmptyRects = rects.filter(r => r[2] > r[0] && r[3] > r[1])
  const heights = nonEmptyRects.map(r => r[3] - r[1])
  const sizes = chars.map(c => c.fontSize || 0).filter(s => s > 0)
  return {
    rect: line.rect?.length >= 4
      ? line.rect
      : nonEmptyRects.length
        ? [
            Math.min(...nonEmptyRects.map(r => r[0])),
            Math.min(...nonEmptyRects.map(r => r[1])),
            Math.max(...nonEmptyRects.map(r => r[2])),
            Math.max(...nonEmptyRects.map(r => r[3])),
          ]
        : [0, 0, 0, 0],
    text,
    chars,
    rects,
    size: sizes.length ? median(sizes) : 12,
    height: heights.length ? median(heights) : 12,
  }
}

/**
 * Partition lines into reading-order bands, supporting mixed full-width + two-column layouts.
 *
 * Unlike hoisting all full-width blocks to the top, we split vertically at each spanning line:
 *   [full-width title] -> [left col, right col] -> [full-width subheading] -> [left col, right col]
 * Each returned stream is already sorted top-to-bottom within its column.
 */
function splitIntoColumnStreams(lines: LineInfo[], viewRect: number[]): LineInfo[][] {
  if (lines.length < 4) {
    return [[...lines].sort((a, b) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0])]
  }

  const pageWidth = Math.max(1, viewRect[2] - viewRect[0])
  const mid = (viewRect[0] + viewRect[2]) / 2
  const tol = Math.max(6, pageWidth * 0.025)
  const wideThreshold = pageWidth * 0.56

  const classify = (line: LineInfo): 'full' | 'left' | 'right' => {
    const w = line.rect[2] - line.rect[0]
    if (w > wideThreshold || (line.rect[0] < mid - tol && line.rect[2] > mid + tol)) return 'full'
    return line.rect[2] <= mid + tol ? 'left' : 'right'
  }

  let leftCount = 0
  let rightCount = 0
  for (const line of lines) {
    const col = classify(line)
    if (col === 'left') leftCount++
    else if (col === 'right') rightCount++
  }

  // Not a two-column page: keep as one Y-sorted stream
  if (leftCount < 2 || rightCount < 2) {
    return [[...lines].sort((a, b) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0])]
  }

  // Sort all lines by Y, then walk and flush two-column bands whenever a spanning line appears
  const byY = [...lines].sort((a, b) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0])
  const streams: LineInfo[][] = []
  let fullBuf: LineInfo[] = []
  let leftBuf: LineInfo[] = []
  let rightBuf: LineInfo[] = []

  const flushCols = () => {
    if (leftBuf.length) streams.push(leftBuf)
    if (rightBuf.length) streams.push(rightBuf)
    leftBuf = []
    rightBuf = []
  }

  const flushFull = () => {
    if (fullBuf.length) streams.push(fullBuf)
    fullBuf = []
  }

  for (const line of byY) {
    const col = classify(line)
    if (col === 'full') {
      flushCols()
      fullBuf.push(line)
    }
    else {
      flushFull()
      if (col === 'left') leftBuf.push(line)
      else rightBuf.push(line)
    }
  }
  flushFull()
  flushCols()

  return streams
}

const LIST_START = /^(?:[•·\-–—*\u25cf\u2022▪▸]|\d+[.、)]|[（(]\d+[)）]|[①-⑳]|[一二三四五六七八九十]+[、.．]|第[一二三四五六七八九十百千0-9]+[章节篇部节])\s*/
const SENTENCE_END = /[。！？.!?…]["”』’')\]]*$/

/**
 * Group a Y-sorted single-column stream of lines into paragraph blocks.
 * Mirrors Zotero's PDF paragraph-continuation heuristics:
 * - Uses right-margin slack (`colRight - prev.rect[2]`) rather than raw line width,
 *   so 2em-indented first lines are not falsely treated as short paragraph endings.
 * - Uses column left edge (`colLeft`) for first-line indent detection while allowing
 *   hanging-indent continuation lines when the previous line reached the right margin.
 * - Tolerates OCR box-height jitter and only breaks mid-sentence on strong layout cues.
 */
function groupStreamLines(lines: LineInfo[], paragraphGap: number): LineInfo[][] {
  if (lines.length <= 1) return lines.length ? [lines] : []

  const gaps: number[] = []
  const lefts: number[] = []
  const rights: number[] = []
  const sizes: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    lefts.push(line.rect[0])
    rights.push(line.rect[2])
    if (line.size > 0) sizes.push(line.size)
    if (i > 0) {
      const prev = lines[i - 1]
      const g = line.rect[1] - prev.rect[3]
      if (g >= -prev.height * 0.25 && g < prev.height * 2.2) gaps.push(g)
    }
  }
  const medianGap = gaps.length ? median(gaps) : 0
  const colLeft = percentile(lefts, 0.2)
  const colRight = percentile(rights, 0.85)
  const colWidth = Math.max(1, colRight - colLeft)
  const bodySize = sizes.length ? median(sizes) : 12

  const isCenteredShort = (l: LineInfo) => {
    const w = l.rect[2] - l.rect[0]
    if (w >= colWidth * 0.72) return false
    const leftInset = l.rect[0] - colLeft
    const rightInset = colRight - l.rect[2]
    return leftInset > colWidth * 0.12 && rightInset > colWidth * 0.12 && Math.abs(leftInset - rightInset) < colWidth * 0.16
  }

  const blocks: LineInfo[][] = []
  let current: LineInfo[] = []

  const flush = () => {
    if (current.length) blocks.push(current)
    current = []
  }

  for (const line of lines) {
    if (!current.length) {
      current = [line]
      continue
    }
    const prev = current[current.length - 1]
    const gap = line.rect[1] - prev.rect[3]
    const prevText = prev.text.trimEnd()
    const nextText = line.text.trimStart()
    const prevEnded = SENTENCE_END.test(prevText)
    const charW = Math.max(4, Math.min(prev.height, bodySize) * 0.85)

    // Right-margin slack: how far `prev` stopped before the column's right edge
    const rightSlack = Math.max(0, colRight - prev.rect[2])
    const prevReachedRight = rightSlack <= charW * 2.3

    // Font-size continuity (strict for headings, lenient for OCR box-height jitter)
    const sizeRatio = prev.size && line.size ? line.size / prev.size : 1
    const headingJump = (prev.size >= bodySize * 1.24 || line.size >= bodySize * 1.24) && (sizeRatio < 0.86 || sizeRatio > 1.16)
    const sameSize = !headingJump && (prevEnded ? (sizeRatio > 0.84 && sizeRatio < 1.2) : (sizeRatio > 0.72 && sizeRatio < 1.38))

    // Vertical spacing continuity
    const baseMaxGap = medianGap > 0
      ? Math.max(medianGap * 1.5, prev.height * (paragraphGap - 1))
      : prev.height * (paragraphGap - 1)
    const maxGap = prevEnded ? baseMaxGap : baseMaxGap * 1.35
    const close = gap >= -prev.height * 0.35 && gap <= maxGap

    // First-line indent: new line indented >= ~1.4 chars from colLeft and further right than prev
    const lineIndent = line.rect[0] - colLeft
    const prevIndent = prev.rect[0] - colLeft
    const isNewIndent = lineIndent > charW * 1.35 && (lineIndent - prevIndent) > charW * 1.0 && (prevEnded || !prevReachedRight)

    const startsList = LIST_START.test(nextText)
    const centeredBreak = isCenteredShort(prev) || isCenteredShort(line)

    // Paragraph end: prev stopped well short of the right margin
    // - If prev ended with sentence punctuation, >2.4 chars short of right edge is a paragraph end
    // - If prev did NOT end a sentence, only break if it stopped very short (>48% of column width empty, e.g. standalone heading/title)
    const prevStoppedShort = prevEnded
      ? rightSlack > charW * 2.4
      : rightSlack > colWidth * 0.48

    if (sameSize && close && !isNewIndent && !startsList && !centeredBreak && !prevStoppedShort) {
      current.push(line)
    }
    else {
      flush()
      current = [line]
    }
  }
  flush()
  return blocks
}

function blockTypeForBlock(lines: LineInfo[], bodySize: number, pageHeight: number): string {
  const first = lines[0]
  const text = lines.map(line => line.text).join('').trim()
  const single = lines.length === 1
  const short = text.length < 48

  if (LIST_START.test(text)) return 'li'
  if (single && short && first.size > 0) {
    if (first.size >= Math.max(bodySize * 1.32, pageHeight * 0.026)) return 'h2'
    if (first.size >= Math.max(bodySize * 1.14, pageHeight * 0.019) && !/[。，,.;；]$/.test(text)) return 'h3'
  }
  return 'p'
}

const LATIN_JOIN = /[A-Za-z0-9\]\)\.,;:!?'"”’]/

/** Build one leaf block from a group of lines, joining intra-paragraph breaks cleanly. */
function makeBlock(lines: LineInfo[], pageIndex: number, type: string, flowClass: ContentBlockNode['flowClass']): ContentBlockNode {
  const chars: Array<{ char: string; pageIndex: number; rect: number[] }> = []
  let text = ''

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    let lineChars = line.chars
    let lineRects = line.rects

    if (li > 0) {
      const trimmedEnd = text.trimEnd()
      const nextTrimmed = line.text.trimStart()
      const prevChar = trimmedEnd[trimmedEnd.length - 1] || ''
      const nextChar = nextTrimmed[0] || ''

      // English soft-hyphenation: drop trailing '-' when next line starts with a lowercase letter
      if (prevChar === '-' && /[a-z]/.test(nextChar) && trimmedEnd.length >= 2 && /[A-Za-z]/.test(trimmedEnd[trimmedEnd.length - 2])) {
        // Trim trailing whitespace + hyphen from text and chars
        while (text.length > 0 && /\s/.test(text[text.length - 1])) {
          text = text.slice(0, -1)
          chars.pop()
        }
        if (text.endsWith('-')) {
          text = text.slice(0, -1)
          chars.pop()
        }
      }
      else if (LATIN_JOIN.test(prevChar) && LATIN_JOIN.test(nextChar) && !/\s$/.test(text) && !/^\s/.test(line.text)) {
        text += ' '
        const prevRect = chars[chars.length - 1]?.rect || lineRects[0] || [0, 0, 0, 0]
        chars.push({ char: ' ', pageIndex, rect: prevRect })
      }
    }

    for (let ci = 0; ci < lineChars.length; ci++) {
      const item = lineChars[ci]
      text += item.char
      chars.push({ char: item.char, pageIndex, rect: lineRects[ci] })
    }
  }

  const runs = buildRunsFromChars(chars)
  const textNode: TextNode = {
    text,
    anchor: { textMap: encodeTextMap(runs) },
  }
  const rects = lines.map(line => line.rect)
  const bounding = [
    Math.min(...rects.map(rect => rect[0])),
    Math.min(...rects.map(rect => rect[1])),
    Math.max(...rects.map(rect => rect[2])),
    Math.max(...rects.map(rect => rect[3])),
  ]
  return {
    type,
    flowClass,
    anchor: { pageRects: [[pageIndex, ...bounding]] },
    content: [textNode],
  }
}

export interface BuiltSdtPage {
  pageIndex: number
  viewRect: number[]
  rotation: number
  userUnit: number
  label?: string
  blocks: ContentBlockNode[]
}

/** Build blocks for a single page (O(1) per page — used by incremental streaming extraction). */
export function buildSdtPage(
  page: MuPdfPageInput,
  options: BuildOptions & { bodySize?: number; label?: string } = {},
): BuiltSdtPage {
  const marginRatio = options.marginRatio ?? DEFAULT_MARGIN_RATIO
  const paragraphGap = options.paragraphGap ?? DEFAULT_PARAGRAPH_GAP
  const viewRect = page.viewRect?.length >= 4 ? page.viewRect.slice(0, 4) : [0, 0, 612, 792]
  const pageHeight = viewRect[3] - viewRect[1]
  const infos = page.lines.map(describeLine).filter((line): line is LineInfo => !!line)

  if (!infos.length) {
    return {
      pageIndex: page.pageIndex,
      viewRect,
      rotation: page.rotation || 0,
      userUnit: page.userUnit || 1,
      label: options.label ?? String(page.pageIndex + 1),
      blocks: [],
    }
  }

  const bodySize = options.bodySize || median(infos.map(l => l.size).filter(s => s > 0)) || 12
  const streams = splitIntoColumnStreams(infos, viewRect)
  const groups = streams.flatMap(stream => groupStreamLines(stream, paragraphGap))
  const blocks: ContentBlockNode[] = []

  for (const group of groups) {
    const first = group[0]
    const top = first.rect[1] - viewRect[1]
    const bottom = viewRect[3] - group[group.length - 1].rect[3]
    const singleLine = group.length === 1
    const shortText = group.map(line => line.text).join('').trim().length < 60

    let flowClass: ContentBlockNode['flowClass'] = 'body'
    if (singleLine && shortText && top < pageHeight * marginRatio) flowClass = 'header'
    else if (singleLine && shortText && bottom < pageHeight * marginRatio) flowClass = 'footer'

    const type = flowClass === 'body' ? blockTypeForBlock(group, bodySize, pageHeight) : 'p'
    blocks.push(makeBlock(group, page.pageIndex, type, flowClass))
  }

  return {
    pageIndex: page.pageIndex,
    viewRect,
    rotation: page.rotation || 0,
    userUnit: page.userUnit || 1,
    label: options.label ?? String(page.pageIndex + 1),
    blocks,
  }
}

/** Assemble pre-built pages into an `SDTDocument` in O(pages + blocks) without re-parsing text. */
export function assembleSDT(pages: readonly BuiltSdtPage[], options: { title?: string } = {}): SDTDocument {
  const content: ContentBlockNode[] = []
  const catalogPages: PageCatalogEntry[] = []

  for (const page of pages) {
    const startBlock = content.length
    if (!page.blocks.length) {
      catalogPages.push({
        pageIndex: page.pageIndex,
        viewRect: page.viewRect,
        rotation: page.rotation,
        userUnit: page.userUnit,
        contentRange: [[startBlock, 0], [startBlock, 0]],
        label: page.label ?? String(page.pageIndex + 1),
      })
      continue
    }
    for (let bi = 0; bi < page.blocks.length; bi++) {
      const block = page.blocks[bi]
      // Merge unfinished paragraph across page boundary while preserving per-TextNode anchors
      if (bi === 0 && block.type === 'p' && (!block.flowClass || block.flowClass === 'body') && content.length > 0) {
        const prevBlock = content[content.length - 1]
        if (prevBlock.type === 'p' && (!prevBlock.flowClass || prevBlock.flowClass === 'body') && Array.isArray(prevBlock.content) && Array.isArray(block.content)) {
          const prevText = prevBlock.content.map(c => (c as TextNode).text || '').join('').trimEnd()
          const nextText = block.content.map(c => (c as TextNode).text || '').join('').trimStart()
          if (prevText && nextText && !SENTENCE_END.test(prevText) && !LIST_START.test(nextText)) {
            const needSpace = LATIN_JOIN.test(prevText[prevText.length - 1]) && LATIN_JOIN.test(nextText[0])
            const mergedChildren: Array<ContentBlockNode | TextNode> = [...prevBlock.content]
            if (needSpace) mergedChildren.push({ text: ' ' })
            mergedChildren.push(...block.content)
            content[content.length - 1] = {
              ...prevBlock,
              content: mergedChildren,
            }
            continue
          }
        }
      }
      content.push(block)
    }
    const lastBlock = content.length - 1
    const lastText = (content[lastBlock]?.content?.[0] as TextNode | undefined)?.text || ''
    catalogPages.push({
      pageIndex: page.pageIndex,
      viewRect: page.viewRect,
      rotation: page.rotation,
      userUnit: page.userUnit,
      contentRange: [[startBlock, 0], [lastBlock, lastText.length]],
      label: page.label ?? String(page.pageIndex + 1),
    })
  }

  return {
    schemaVersion: SDT_SCHEMA_VERSION,
    metadata: {
      processor: { type: 'pdf', name: 'sireader-sdt', version: SDT_SCHEMA_VERSION },
      source: { pageCount: catalogPages.length, title: options.title },
      createdAt: Date.now(),
    },
    catalog: { pages: catalogPages, outline: [] },
    content,
  }
}

/**
 * Convert extracted PDF pages into a Structured Document Text tree.
 */
export function buildSDT(pages: MuPdfPageInput[], options: BuildOptions = {}): SDTDocument {
  const sizes: number[] = []
  for (const page of pages) {
    for (const line of page.lines) {
      for (const ch of line.chars) {
        if (ch.fontSize > 0) sizes.push(ch.fontSize)
      }
    }
  }
  const bodySize = sizes.length ? median(sizes) : 12
  const built = pages.map(page => buildSdtPage(page, { ...options, bodySize }))
  return assembleSDT(built, { title: options.title })
}

/** Body text of the whole document, used for search and previews. */
export function plainTextOf(doc: SDTDocument): string {
  const parts: string[] = []
  for (const block of doc.content) {
    if (block.flowClass && block.flowClass !== 'body') continue
    for (const child of block.content || []) {
      if (typeof (child as TextNode).text === 'string') parts.push((child as TextNode).text)
    }
  }
  return parts.join('\n')
}
