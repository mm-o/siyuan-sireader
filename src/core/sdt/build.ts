import {
  SDT_SCHEMA_VERSION,
  type ContentBlockNode,
  type PageCatalogEntry,
  type SDTDocument,
  type TextNode,
} from './schema'
import { buildRunsFromChars, encodeTextMap } from './textMap'

/** One text run as reported by the PDF text extractor. */
export interface MuPdfChar {
  char: string
  /** Quad as `[x0, y0, x1, y1, x2, y2, x3, y3]` (or a 4-value bbox). */
  quad: number[]
  fontSize: number
  font?: string
  bold?: boolean
  italic?: boolean
  color?: string
}

export interface MuPdfLine {
  rect: number[]
  chars: MuPdfChar[]
  /** 1 = rotated text. */
  mode?: number
}

export interface MuPdfPageInput {
  pageIndex: number
  viewRect: number[]
  rotation: number
  userUnit: number
  lines: MuPdfLine[]
}

export interface BuildOptions {
  title?: string
  /** Blocks whose top is within this fraction of the page height are candidates for header/footer. */
  marginRatio?: number
  /** Line spacing multiplier under which two lines belong to the same paragraph. */
  paragraphGap?: number
}

const DEFAULT_MARGIN_RATIO = 0.08
const DEFAULT_PARAGRAPH_GAP = 1.55

/** Bounding box of a quad or bbox. */
export function quadToRect(quad: number[]): number[] {
  if (quad.length >= 8) {
    const xs = [quad[0], quad[2], quad[4], quad[6]]
    const ys = [quad[1], quad[3], quad[5], quad[7]]
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  return [quad[0], quad[1], quad[2], quad[3]]
}

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

interface LineInfo {
  rect: number[]
  text: string
  chars: MuPdfChar[]
  rects: number[][]
  size: number
  height: number
}

function describeLine(line: MuPdfLine): LineInfo | null {
  const chars = line.chars.filter(item => item.char && !/^\s*$/.test(item.char))
  if (!chars.length) return null
  const rects = chars.map(item => quadToRect(item.quad))
  const text = line.chars.map(item => item.char).join('')
  const heights = rects.map(rect => rect[3] - rect[1]).filter(height => height > 0)
  return {
    rect: line.rect?.length >= 4 ? line.rect : [
      Math.min(...rects.map(rect => rect[0])),
      Math.min(...rects.map(rect => rect[1])),
      Math.max(...rects.map(rect => rect[2])),
      Math.max(...rects.map(rect => rect[3])),
    ],
    text,
    chars,
    rects,
    size: median(chars.map(item => item.fontSize || 0)),
    height: heights.length ? median(heights) : 12,
  }
}

/**
 * Group lines into paragraph blocks.
 *
 * Two consecutive lines stay in one block when the vertical gap is small, the
 * font size matches, and the left edges align (no new paragraph indent).
 */
function groupLines(lines: LineInfo[], paragraphGap: number): LineInfo[][] {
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
    const previous = current[current.length - 1]
    const gap = line.rect[1] - previous.rect[3]
    const sizeRatio = previous.size && line.size ? line.size / previous.size : 1
    const leftDelta = Math.abs(line.rect[0] - previous.rect[0])
    const sameSize = sizeRatio > 0.88 && sizeRatio < 1.14
    const close = gap < previous.height * (paragraphGap - 1)
    const aligned = leftDelta < previous.height * 1.2
    const continues = !/[。！？.!?：:”』"']$/.test(previous.text.trim())

    if (sameSize && close && aligned && (continues || gap < previous.height * 0.4)) {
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

function blockTypeForBlock(lines: LineInfo[], pageHeight: number): string {
  const first = lines[0]
  const text = lines.map(line => line.text).join('').trim()
  const single = lines.length === 1
  const short = text.length < 40
  const big = first.size > 0 && first.size >= pageHeight * 0.028

  if (single && big && short) return 'h2'
  if (single && first.size >= pageHeight * 0.02 && short && !/[。，,.;；]$/.test(text)) return 'h3'
  if (/^[•·\-–—*\u25cf\u2022]\s/.test(text)) return 'li'
  if (/^\d+[.、)]\s/.test(text)) return 'li'
  return 'p'
}

/** Build one leaf block from a group of lines. */
function makeBlock(lines: LineInfo[], pageIndex: number, type: string, flowClass: ContentBlockNode['flowClass']): ContentBlockNode {
  const chars: Array<{ char: string; pageIndex: number; rect: number[] }> = []
  let text = ''
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    if (li > 0) text += '\n'
    for (let ci = 0; ci < line.chars.length; ci++) {
      const item = line.chars[ci]
      text += item.char
      chars.push({ char: item.char, pageIndex, rect: line.rects[ci] })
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

/**
 * Convert extracted PDF pages into a Structured Document Text tree.
 *
 * Produces the same logical model Zotero uses: leaf blocks holding text nodes,
 * each text node carrying per-character source geometry, plus one `contentRange`
 * per page into `content`.
 */
export function buildSDT(pages: MuPdfPageInput[], options: BuildOptions = {}): SDTDocument {
  const marginRatio = options.marginRatio ?? DEFAULT_MARGIN_RATIO
  const paragraphGap = options.paragraphGap ?? DEFAULT_PARAGRAPH_GAP

  const content: ContentBlockNode[] = []
  const catalogPages: PageCatalogEntry[] = []

  for (const page of pages) {
    const viewRect = page.viewRect?.length >= 4 ? page.viewRect.slice(0, 4) : [0, 0, 612, 792]
    const pageHeight = viewRect[3] - viewRect[1]
    const infos = page.lines.map(describeLine).filter((line): line is LineInfo => !!line)

    if (!infos.length) {
      catalogPages.push({
        viewRect,
        rotation: page.rotation || 0,
        userUnit: page.userUnit || 1,
        contentRange: [[content.length, 0], [content.length, 0]],
        label: String(page.pageIndex + 1),
      })
      continue
    }

    const groups = groupLines(infos, paragraphGap)
    const startBlock = content.length

    for (const group of groups) {
      const first = group[0]
      const top = first.rect[1] - viewRect[1]
      const bottom = viewRect[3] - group[group.length - 1].rect[3]
      const singleLine = group.length === 1
      const shortText = group.map(line => line.text).join('').trim().length < 60

      let flowClass: ContentBlockNode['flowClass'] = 'body'
      if (singleLine && shortText && top < pageHeight * marginRatio) flowClass = 'header'
      else if (singleLine && shortText && bottom < pageHeight * marginRatio) flowClass = 'footer'

      const type = flowClass === 'body' ? blockTypeForBlock(group, pageHeight) : 'p'
      content.push(makeBlock(group, page.pageIndex, type, flowClass))
    }

    const lastBlock = content.length - 1
    const lastText = (content[lastBlock]?.content?.[0] as TextNode | undefined)?.text || ''
    catalogPages.push({
      viewRect,
      rotation: page.rotation || 0,
      userUnit: page.userUnit || 1,
      contentRange: [
        [startBlock, 0],
        [Math.max(startBlock, lastBlock), lastText.length],
      ],
      label: String(page.pageIndex + 1),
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
