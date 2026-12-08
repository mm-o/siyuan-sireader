/**
 * Structured Document Text (SDT) — data model.
 *
 * Mirrors Zotero's `structured-document-text` schema: a normalized document
 * tree plus per-character source geometry, so any position can be projected
 * between the reflow view and the original PDF.
 */

/** Per-character source geometry, encoded as segments of one page. */
export interface PdfAnchor {
  /**
   * Encoded geometry for every non-whitespace character of the node, in order.
   *
   * Format: `page|x1,y1,x2,y2;x1,y1,x2,y2|page|...`
   * Values are integers (PDF points × 100, rounded) to keep the string short.
   */
  textMap?: string
  /** Fallback: page rectangles for the whole node, `[pageIndex, x1, y1, x2, y2]`. */
  pageRects?: number[][]
}

export interface TextStyle {
  bold?: boolean
  italic?: boolean
  fontSize?: number
  /** CSS color, when the source declares one. */
  color?: string
}

export interface TextNode {
  text: string
  anchor?: PdfAnchor
  style?: TextStyle
  target?: { url?: string; position?: { pageIndex: number; rect?: number[] } }
  refs?: number[][]
}

export interface ContentBlockNode {
  /** `p` | `h1`..`h6` | `li` | `blockquote` | `pre` | `figure` | `table` */
  type?: string
  flowClass?: 'body' | 'header' | 'footer' | 'caption'
  anchor?: PdfAnchor
  content?: Array<ContentBlockNode | TextNode>
  /**
   * Non-text block payload (image, table area kept as a source snapshot).
   * Positions are page-relative rects in the same units as anchors.
   */
  snapshot?: { pageIndex: number; rect: number[] }
}

export interface PageCatalogEntry {
  /** Original 0-based PDF page index (preserved when assembling partial page batches). */
  pageIndex?: number
  /** `[x0, y0, x1, y1]` in PDF points. */
  viewRect: number[]
  rotation: number
  userUnit: number
  /** `[startPoint, endPoint]` where each point is `[refs..., offset]`. */
  contentRange: [number[], number[]]
  label?: string
}

export interface SDTCatalog {
  pages: PageCatalogEntry[]
  outline: Array<{ title: string; items?: unknown[]; location?: { position: () => unknown } }>
}

export interface SDTMetadata {
  processor: { type: 'pdf'; name?: string; version?: string }
  source?: { pageCount: number; title?: string }
  createdAt?: number
}

export interface SDTDocument {
  schemaVersion: string
  metadata: SDTMetadata
  catalog: SDTCatalog
  content: ContentBlockNode[]
}

export const SDT_SCHEMA_VERSION = '1.1.0'

/** `SDTPosition` = range inside the structured tree. */
export interface SDTPosition {
  start: number[]
  end: number[]
}

/** `PDFPosition` = source-document range, at most two adjacent pages. */
export interface PDFPosition {
  pageIndex: number
  rects: number[][]
  nextPageRects?: number[][]
}

export type AnnotationType = 'highlight' | 'underline' | 'note' | 'text' | 'image' | 'ink'

export const PDF_NOTE_DIMENSIONS = 14

export const isTextNode = (node: unknown): node is TextNode =>
  !!node && typeof node === 'object' && typeof (node as TextNode).text === 'string'
