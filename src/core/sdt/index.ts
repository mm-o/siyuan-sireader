import { buildSDT, type BuildOptions, plainTextOf } from './build'
import { extractMuPdfDocument } from './fromMuPdf'
import { PDFPositionMapper } from './positionMapper'
import type { SDTDocument } from './schema'

export * from './schema'
export * from './range'
export * from './textMap'
export * from './build'
export * from './fromMuPdf'
export * from './positionMapper'

/** Cached mapper per document, so repeated projections skip tree walks. */
const mappers = new WeakMap<SDTDocument, PDFPositionMapper>()

export function mapperFor(doc: SDTDocument): PDFPositionMapper {
  let mapper = mappers.get(doc)
  if (!mapper) {
    mapper = new PDFPositionMapper(doc)
    mappers.set(doc, mapper)
  }
  return mapper
}

/**
 * One-shot generation: MuPDF document → SDT.
 * The caller owns the MuPDF document lifetime.
 */
export function buildSdtFromMuPdf(
  document: any,
  pageCount: number,
  options: BuildOptions = {},
): SDTDocument {
  const pages = extractMuPdfDocument(document, pageCount)
  const sdt = buildSDT(pages, options)
  sdt.metadata.source = { pageCount, title: options.title }
  return sdt
}

/** Storage key for a document's SDT, derived from its content hash. */
export function sdtStorageName(hash: string): string {
  return `${hash}.sdt.json`
}

/** Quick sanity check used by the debug script and the reader. */
export function describeSdt(doc: SDTDocument): string {
  const blocks = doc.content.length
  const body = doc.content.filter(block => !block.flowClass || block.flowClass === 'body').length
  const headers = doc.content.filter(block => block.flowClass === 'header').length
  const footers = doc.content.filter(block => block.flowClass === 'footer').length
  const chars = plainTextOf(doc).replace(/\s/g, '').length
  return `${doc.catalog.pages.length} 页 · ${blocks} 块（正文 ${body} / 页眉 ${headers} / 页脚 ${footers}）· ${chars} 字符`
}
