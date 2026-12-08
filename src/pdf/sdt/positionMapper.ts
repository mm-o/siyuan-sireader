import {
  PDF_NOTE_DIMENSIONS,
  type AnnotationType,
  type ContentBlockNode,
  type PDFPosition,
  type SDTDocument,
  type SDTPosition,
  type TextNode,
} from './schema'
import { compareRefs, refKey, walkContentRangeLeafBlocks, type PageContentRange } from './range'
import { isWhitespaceChar, runsOf, type RunDatum } from './textMap'

export interface TextNodeSpan {
  block: ContentBlockNode
  blockRef: number[]
  node: TextNode
  ref: number[]
  start: number
  end: number
}

/**
 * Bidirectional position mapper between the structured tree and the source PDF.
 * Port of Zotero's `PDFPositionMapper`.
 */
export interface SDTPositionMapper {
  sdtToSourcePosition(pos: SDTPosition): PDFPosition | null
  textNodeSpansToSourcePosition(spans: TextNodeSpan[]): PDFPosition | null
  sourceToSDTPosition(position: PDFPosition): SDTPosition | null
  transformAnnotationPosition(position: PDFPosition, type: AnnotationType): PDFPosition
  getSortIndex(position: PDFPosition): string
}

export function getBlockNodeByRef(content: ContentBlockNode[], ref: number[]): ContentBlockNode | null {
  if (!ref.length) return null
  let node: any = content[ref[0]]
  for (let i = 1; i < ref.length; i++) {
    if (!node || !Array.isArray(node.content)) return null
    node = node.content[ref[i]]
  }
  return (node as ContentBlockNode) ?? null
}

/** Collect the text-node spans covered by an SDT position, in document order. */
export function getTextNodeSpans(structure: SDTDocument, pos: SDTPosition): TextNodeSpan[] {
  const spans: TextNodeSpan[] = []
  walkContentRangeLeafBlocks(
    structure.content,
    [pos.start, pos.end] as PageContentRange,
    ({ block, ref, startPoint, endPoint }) => {
      const content = block.content as TextNode[] | undefined
      if (!content) return
      for (let i = 0; i < content.length; i++) {
        const node = content[i]
        if (!node || typeof node.text !== 'string') continue
        const nodeRef = [...ref, i]
        let start = 0
        let end = node.text.length
        if (startPoint.ref) {
          const cmp = compareRefs(nodeRef, startPoint.ref)
          if (cmp < 0) continue
          if (cmp === 0 && Number.isInteger(startPoint.offset)) start = startPoint.offset!
        }
        if (endPoint.ref) {
          const cmp = compareRefs(nodeRef, endPoint.ref)
          if (cmp > 0) continue
          if (cmp === 0) {
            if (!Number.isInteger(endPoint.offset)) continue
            end = endPoint.offset!
          }
        }
        if (end <= start) continue
        spans.push({ block, blockRef: ref, node, ref: nodeRef, start, end })
      }
    },
  )
  return spans
}

function quickIntersectRect(r1: number[], r2: number[]): boolean {
  return r2[0] < r1[2] && r2[2] > r1[0] && r2[1] < r1[3] && r2[3] > r1[1]
}

function sameLine(a: number[], b: number[]): boolean {
  const overlap = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
  const minHeight = Math.max(0.001, Math.min(a[3] - a[1], b[3] - b[1]))
  return overlap / minHeight >= 0.6
}

/** Merge per-character rects into one rect per visual line. */
function mergeLineRects(rects: number[][]): number[][] {
  const merged: number[][] = []
  let current: number[] | null = null
  for (const rect of rects) {
    if (current && sameLine(current, rect)) {
      current[0] = Math.min(current[0], rect[0])
      current[1] = Math.min(current[1], rect[1])
      current[2] = Math.max(current[2], rect[2])
      current[3] = Math.max(current[3], rect[3])
    }
    else {
      current = [...rect]
      merged.push(current)
    }
  }
  return merged
}

export class PDFPositionMapper implements SDTPositionMapper {
  private readonly _structure: SDTDocument
  private readonly _runCache = new Map<string, RunDatum[] | null>()

  constructor(structure: SDTDocument) {
    this._structure = structure
  }

  sdtToSourcePosition(pos: SDTPosition): PDFPosition | null {
    return this.textNodeSpansToSourcePosition(getTextNodeSpans(this._structure, pos))
  }

  textNodeSpansToSourcePosition(spans: TextNodeSpan[]): PDFPosition | null {
    // Keep geometry on either side of an omitted block separate: merging every
    // rect on a line would paint one large rect over the omitted content.
    const rectGroupsByPage = new Map<number, Map<number, number[][]>>()
    const addRect = (pageIndex: number, groupIndex: number, rect: number[]) => {
      let groups = rectGroupsByPage.get(pageIndex)
      if (!groups) {
        groups = new Map()
        rectGroupsByPage.set(pageIndex, groups)
      }
      let rects = groups.get(groupIndex)
      if (!rects) {
        rects = []
        groups.set(groupIndex, rects)
      }
      rects.push(rect)
    }

    let groupIndex = 0
    let previousBlockIndex: number | null = null

    for (const span of spans) {
      const blockIndex = span.blockRef[0]
      if (previousBlockIndex !== null && blockIndex > previousBlockIndex + 1) groupIndex++
      previousBlockIndex = blockIndex

      const runData = this._getRunData(span.node, span.ref)
      if (runData) {
        // Run entries correspond to the node's non-whitespace characters.
        let runIndex = 0
        for (let ci = 0; ci < span.node.text.length && runIndex < runData.length; ci++) {
          if (isWhitespaceChar(span.node.text[ci])) continue
          const run = runData[runIndex++]
          if (ci >= span.start && ci < span.end) addRect(run.pageIndex, groupIndex, run.rect)
        }
      }
      else {
        for (const pageRect of this._getFallbackPageRects(span)) {
          addRect(pageRect[0], groupIndex, pageRect.slice(1, 5))
        }
      }
    }

    if (!rectGroupsByPage.size) return null

    const pages = [...rectGroupsByPage.keys()].sort((a, b) => a - b)
    // Returning a partial position would silently move or truncate an
    // annotation, so reject ranges the source model cannot represent.
    if (pages.length > 2 || (pages.length === 2 && pages[1] !== pages[0] + 1)) return null

    const getPageRects = (pageIndex: number) =>
      [...rectGroupsByPage.get(pageIndex)!.values()].flatMap(rects => mergeLineRects(rects))

    const position: PDFPosition = {
      pageIndex: pages[0],
      rects: getPageRects(pages[0]),
    }
    if (pages.length > 1) position.nextPageRects = getPageRects(pages[1])
    return position
  }

  sourceToSDTPosition(position: PDFPosition): SDTPosition | null {
    if (!Number.isInteger(position.pageIndex) || !position.rects?.length) return null

    const targets = [{ pageIndex: position.pageIndex, rects: position.rects }]
    if (position.nextPageRects?.length) {
      targets.push({ pageIndex: position.pageIndex + 1, rects: position.nextPageRects })
    }

    let start: number[] | null = null
    let end: number[] | null = null

    for (const { pageIndex, rects } of targets) {
      const pageEntry = this._structure.catalog.pages.find(p => p.pageIndex === pageIndex)
        ?? this._structure.catalog.pages[pageIndex]
      const contentRange = pageEntry?.contentRange
      if (!contentRange) continue

      // Page content ranges can start/end mid-block when a block spans pages.
      // Widen to whole blocks and filter by rect.
      const walkRange: PageContentRange = [
        [contentRange[0][0], 0],
        [contentRange[1][0] + 1, 0],
      ]

      this._walkTextNodes(walkRange, (node, ref) => {
        const runData = this._getRunData(node, ref)
        if (runData) {
          let runIndex = 0
          for (let ci = 0; ci < node.text.length && runIndex < runData.length; ci++) {
            if (isWhitespaceChar(node.text[ci])) continue
            const run = runData[runIndex++]
            if (run.pageIndex !== pageIndex || !rects.some(rect => quickIntersectRect(rect, run.rect))) continue
            if (!start) start = [...ref, ci]
            end = [...ref, ci + 1]
          }
        }
        else {
          const pageRects = node.anchor?.pageRects
          const intersects = pageRects?.some(pageRect =>
            pageRect[0] === pageIndex && rects.some(rect => quickIntersectRect(rect, pageRect.slice(1, 5))))
          if (intersects) {
            if (!start) start = [...ref, 0]
            end = [...ref, node.text.length]
          }
        }
      })
    }

    if (!start || !end) return null
    return { start, end }
  }

  transformAnnotationPosition(position: PDFPosition, type: AnnotationType): PDFPosition {
    if (type !== 'note' || !position.rects?.length) return position
    const right = Math.max(...position.rects.map(rect => rect[2]))
    const top = Math.max(...position.rects.map(rect => rect[3]))
    return {
      pageIndex: position.pageIndex,
      rects: [[right - PDF_NOTE_DIMENSIONS, top - PDF_NOTE_DIMENSIONS, right, top]],
    }
  }

  /**
   * Sort key for a position when no page data is available (reflow view):
   * `pageIndex + non-whitespace offset on page + distance from page top`.
   */
  getSortIndex(position: PDFPosition): string {
    const { pageIndex } = position
    const page = this._structure.catalog.pages[pageIndex]
    const rect = this._sortIndexRect(position)
    const top = page?.viewRect && rect ? Math.max(0, rect[1] - page.viewRect[1]) : 0

    let offset = 0
    const start = this.sourceToSDTPosition(position)?.start
    const contentRange = page?.contentRange
    if (start && contentRange) {
      const walkRange: PageContentRange = [
        [contentRange[0][0], 0],
        [contentRange[1][0] + 1, 0],
      ]
      this._walkTextNodes(walkRange, (node, ref) => {
        const runData = this._getRunData(node, ref)
        let runIndex = 0
        for (let ci = 0; ci < node.text.length; ci++) {
          if (isWhitespaceChar(node.text[ci])) continue
          const run = runData?.[runIndex++]
          const point = [...ref, ci]
          if ((run ? run.pageIndex === pageIndex : true) && compareRefs(point, start) < 0) offset++
        }
      })
    }
    const pageWidth = 10000
    return `${String(pageIndex).padStart(6, '0')}:${String(offset).padStart(6, '0')}:${String(Math.round(top * 100)).padStart(8, '0')}:${pageWidth}`
  }

  private _sortIndexRect(position: PDFPosition): number[] | null {
    if (!position.rects?.length) return null
    let rect = [...position.rects[0]]
    for (const item of position.rects.slice(1)) {
      rect = [
        Math.min(rect[0], item[0]),
        Math.min(rect[1], item[1]),
        Math.max(rect[2], item[2]),
        Math.max(rect[3], item[3]),
      ]
    }
    return rect
  }

  private _walkTextNodes(range: PageContentRange, visit: (node: TextNode, ref: number[]) => void): void {
    walkContentRangeLeafBlocks(this._structure.content, range, ({ block, ref }) => {
      const nodes = block.content as TextNode[] | undefined
      if (!nodes) return
      for (let i = 0; i < nodes.length; i++) {
        if (typeof nodes[i]?.text === 'string') visit(nodes[i], [...ref, i])
      }
    })
  }

  private _getRunData(node: TextNode, ref: number[]): RunDatum[] | null {
    const key = refKey(ref)
    if (this._runCache.has(key)) return this._runCache.get(key)!
    const runData = runsOf(node.anchor)
    this._runCache.set(key, runData)
    return runData
  }

  private _getFallbackPageRects(span: TextNodeSpan): number[][] {
    const nodeRects = span.node.anchor?.pageRects
    if (nodeRects?.length) return nodeRects
    return span.node.text.trim() ? (span.block.anchor?.pageRects ?? []) : []
  }
}
