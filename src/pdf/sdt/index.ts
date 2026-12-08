import { PDFPositionMapper } from './positionMapper'
import type { SDTDocument } from './schema'

export * from './schema'
export * from './range'
export * from './textMap'
export * from './build'
export * from './embedPdf'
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
