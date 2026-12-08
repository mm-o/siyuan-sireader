import type { MuPdfChar, MuPdfLine, MuPdfPageInput } from './build'

const SCALE = 100
const round = (value: number) => Math.round(value * SCALE) / SCALE

function toRect(quad: number[]): number[] {
  if (quad.length >= 8) {
    const xs = [quad[0], quad[2], quad[4], quad[6]]
    const ys = [quad[1], quad[3], quad[5], quad[7]]
    return [
      round(Math.min(...xs)),
      round(Math.min(...ys)),
      round(Math.max(...xs)),
      round(Math.max(...ys)),
    ]
  }
  return [round(quad[0]), round(quad[1]), round(quad[2]), round(quad[3])]
}

/**
 * Read one page through MuPDF's StructuredText walker and collect the raw
 * lines and character boxes that `buildSDT` consumes.
 *
 * Uses the same `toStructuredText` flags as the existing reflow pipeline so
 * paragraph breaks and styles stay consistent between the two paths.
 */
export function extractMuPdfPage(document: any, index: number): MuPdfPageInput {
  const page = document.loadPage(index)
  const bounds: number[] = page.getBounds()
  const viewRect = [round(bounds[0]), round(bounds[1]), round(bounds[2]), round(bounds[3])]

  const lines: MuPdfLine[] = []
  let current: MuPdfLine | null = null

  let text: any
  try {
    text = page.toStructuredText('paragraph-break,collect-styles,preserve-images')
    text.walk({
      beginLine(rect: number[]) {
        current = { rect: toRect(rect), chars: [], mode: 0 }
        lines.push(current)
      },
      onChar(char: string, _origin: any, font: any, fontSize: number, quad: number[], _color: number[]) {
        if (!current) return
        if (!char) return
        const name = typeof font?.getName === 'function' ? font.getName() : String(font?.name || '')
        const lower = name.toLowerCase()
        const charNode: MuPdfChar = {
          char,
          quad: toRect(quad),
          fontSize: Number(fontSize) || 0,
          font: name,
          bold: /bold|black|heavy|semibold|demibold/.test(lower),
          italic: /italic|oblique/.test(lower),
        }
        current.chars.push(charNode)
      },
      endLine() {
        current = null
      },
    })
  }
  finally {
    try { text?.destroy?.() } catch { /* ignore */ }
  }

  const rotation = typeof page.getRotation === 'function' ? Number(page.getRotation()) || 0 : 0
  try { page.destroy?.() } catch { /* ignore */ }

  return {
    pageIndex: index,
    viewRect,
    rotation,
    userUnit: 1,
    lines: lines.filter(line => line.chars.length > 0),
  }
}

/** Extract every page of a MuPDF document. */
export function extractMuPdfDocument(document: any, pageCount: number): MuPdfPageInput[] {
  const pages: MuPdfPageInput[] = []
  for (let index = 0; index < pageCount; index++) {
    pages.push(extractMuPdfPage(document, index))
  }
  return pages
}
