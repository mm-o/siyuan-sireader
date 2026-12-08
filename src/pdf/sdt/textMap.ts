import type { PdfAnchor } from './schema'

/**
 * Per-character geometry for one text node.
 *
 * Zotero stores this as a compact string next to the text; we keep the same
 * semantics (one entry per non-whitespace character, in order) with a small
 * hand-rolled encoding so a `.sdt.json` stays readable.
 *
 * Encoding: segments joined by `|`, each `page:x1,y1,x2,y2;x1,y1,x2,y2`
 * Coordinates are hundredths of a PDF point (integers) to keep it short.
 */
const SCALE = 100

export interface RunDatum {
  /** `[x1, y1, x2, y2]` in PDF points. */
  rect: number[]
  pageIndex: number
  vertical: boolean
}

export function encodeTextMap(runs: RunDatum[]): string {
  if (!runs.length) return ''
  const parts: string[] = []
  let currentPage = -1
  let currentRects: string[] = []

  const flush = () => {
    if (currentPage >= 0 && currentRects.length) {
      parts.push(`${currentPage}:${currentRects.join(';')}`)
      currentRects = []
    }
  }

  for (const run of runs) {
    if (run.pageIndex !== currentPage) {
      flush()
      currentPage = run.pageIndex
    }
    const [x1, y1, x2, y2] = run.rect
    currentRects.push(
      `${Math.round(x1 * SCALE)},${Math.round(y1 * SCALE)},${Math.round(x2 * SCALE)},${Math.round(y2 * SCALE)}`,
    )
  }
  flush()
  return parts.join('|')
}

export function decodeTextMap(textMap: string | undefined): RunDatum[] {
  if (!textMap) return []
  const runs: RunDatum[] = []
  for (const segment of textMap.split('|')) {
    const sep = segment.indexOf(':')
    if (sep < 0) continue
    const pageIndex = Number(segment.slice(0, sep))
    if (!Number.isFinite(pageIndex)) continue
    for (const piece of segment.slice(sep + 1).split(';')) {
      if (!piece) continue
      const nums = piece.split(',').map(Number)
      if (nums.length !== 4 || nums.some(n => !Number.isFinite(n))) continue
      runs.push({
        pageIndex,
        rect: [nums[0] / SCALE, nums[1] / SCALE, nums[2] / SCALE, nums[3] / SCALE],
        vertical: Math.abs(nums[3] - nums[1]) > Math.abs(nums[2] - nums[0]) * 2,
      })
    }
  }
  return runs
}

/** Decode a node's anchor into run data; returns `null` when no text map exists. */
export function runsOf(anchor: PdfAnchor | undefined): RunDatum[] | null {
  if (!anchor?.textMap) return null
  const runs = decodeTextMap(anchor.textMap)
  return runs.length ? runs : null
}

/**
 * Build run data from a page's per-character boxes.
 * Whitespace characters are skipped, matching Zotero's run alignment.
 */
export function buildRunsFromChars(
  chars: Array<{ char: string; pageIndex: number; rect: number[] }>,
): RunDatum[] {
  const runs: RunDatum[] = []
  for (const item of chars) {
    if (!item.char || /\s/.test(item.char)) continue
    if (!item.rect || item.rect.length < 4) continue
    runs.push({
      pageIndex: item.pageIndex,
      rect: item.rect.slice(0, 4),
      vertical: Math.abs(item.rect[3] - item.rect[1]) > Math.abs(item.rect[2] - item.rect[0]) * 2,
    })
  }
  return runs
}

export const isWhitespaceChar = (ch: string): boolean => /\s/.test(ch)
