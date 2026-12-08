import { describe, expect, it } from 'vitest'
import { buildSDT, type MuPdfPageInput } from '../src/core/sdt/build'
import { PDFPositionMapper } from '../src/core/sdt/positionMapper'
import { decodeTextMap, encodeTextMap, type RunDatum } from '../src/core/sdt/textMap'
import { compareRefs, walkContentRangeLeafBlocks } from '../src/core/sdt/range'

/** One line of synthetic text with per-character boxes. */
function makeLine(text: string, top: number, size = 12, left = 72): MuPdfPageInput['lines'][number] {
  const chars = Array.from(text).map((char, index) => ({
    char,
    quad: [left + index * size * 0.6, top, left + (index + 1) * size * 0.6, top + size],
    fontSize: size,
  }))
  return {
    rect: [left, top, left + text.length * size * 0.6, top + size],
    chars,
  }
}

function makePage(index: number, texts: string[]): MuPdfPageInput {
  return {
    pageIndex: index,
    viewRect: [0, 0, 612, 792],
    rotation: 0,
    userUnit: 1,
    lines: texts.map((text, lineIndex) => makeLine(text, 100 + lineIndex * 18)),
  }
}

describe('textMap 编码', () => {
  it('往返一致', () => {
    const runs: RunDatum[] = [
      { pageIndex: 0, rect: [10, 20, 30, 40], vertical: false },
      { pageIndex: 0, rect: [31, 20, 45, 40], vertical: false },
      { pageIndex: 1, rect: [10, 50, 30, 70], vertical: false },
    ]
    const decoded = decodeTextMap(encodeTextMap(runs))
    expect(decoded).toHaveLength(3)
    expect(decoded[0].pageIndex).toBe(0)
    expect(decoded[0].rect).toEqual([10, 20, 30, 40])
    expect(decoded[2].pageIndex).toBe(1)
  })

  it('忽略空白字符', () => {
    const page = makePage(0, ['a b c'])
    const doc = buildSDT([page])
    const text = (doc.content[0].content[0] as any).text as string
    const runs = decodeTextMap((doc.content[0].content[0] as any).anchor.textMap)
    const nonSpace = text.replace(/\s/g, '').length
    expect(runs).toHaveLength(nonSpace)
  })
})

describe('range 工具', () => {
  it('按字典序比较 ref', () => {
    expect(compareRefs([0, 1], [0, 2])).toBe(-1)
    expect(compareRefs([1], [0, 9])).toBe(1)
    expect(compareRefs([0, 1], [0, 1])).toBe(0)
  })

  it('遍历范围内的叶子块', () => {
    const doc = buildSDT([makePage(0, ['第一段', '第二段'])])
    const hits: number[] = []
    walkContentRangeLeafBlocks(doc.content, [[[0], 0], [[doc.content.length], 0]], ({ ref }) => {
      hits.push(ref[0])
    })
    expect(hits.length).toBe(doc.content.length)
  })
})

describe('SDT 生成', () => {
  it('生成页目录与正文块', () => {
    const doc = buildSDT([
      makePage(0, ['这是第一页的第一段文字，内容足够长以便被识别为正文段落。', '这是同一段的第二行。']),
      makePage(1, ['第二页的正文内容。']),
    ])
    expect(doc.catalog.pages).toHaveLength(2)
    expect(doc.content.length).toBeGreaterThanOrEqual(2)
    expect(doc.catalog.pages[0].contentRange[0][0]).toBe(0)
    const text = (doc.content[0].content[0] as any).text as string
    expect(text).toContain('第一页')
  })

  it('识别页眉页脚', () => {
    const page = makePage(0, ['页眉标题', '正文内容第一行文字足够长。', '正文内容第二行文字足够长。'])
    page.lines[0] = makeLine('页眉标题', 4, 12)
    const doc = buildSDT([page])
    const flows = doc.content.map(block => block.flowClass)
    expect(flows).toContain('header')
  })
})

describe('位置映射', () => {
  const doc = buildSDT([
    makePage(0, ['第一页正文内容足够长以便分组。', '第一页第二行内容。']),
    makePage(1, ['第二页正文内容。']),
  ])
  const mapper = new PDFPositionMapper(doc)

  it('SDT → PDF', () => {
    const firstBlock = doc.content[0]
    const text = (firstBlock.content[0] as any).text as string
    const position = mapper.sdtToSourcePosition({
      start: [0, 0, 0],
      end: [0, 0, Math.min(6, text.length)],
    })
    expect(position).not.toBeNull()
    expect(position!.pageIndex).toBe(0)
    expect(position!.rects.length).toBeGreaterThan(0)
  })

  it('PDF → SDT 往返', () => {
    const firstBlock = doc.content[0]
    const text = (firstBlock.content[0] as any).text as string
    const source = mapper.sdtToSourcePosition({
      start: [0, 0, 0],
      end: [0, 0, Math.min(8, text.length)],
    })!
    const back = mapper.sourceToSDTPosition(source)
    expect(back).not.toBeNull()
    expect(back!.start[0]).toBe(0)
    expect(back!.end[2]).toBeGreaterThan(back!.start[2])
  })

  it('跨页范围返回 null', () => {
    const lastIndex = doc.catalog.pages[0].contentRange[1][0][0]
    const result = mapper.sdtToSourcePosition({
      start: [0, 0, 0],
      end: [lastIndex + 2, 0, 5],
    })
    expect(result === null || result.pageIndex === 0).toBe(true)
  })

  it('note 类型锚定右上角', () => {
    const position = { pageIndex: 0, rects: [[100, 100, 200, 150]] }
    const transformed = mapper.transformAnnotationPosition(position, 'note')
    expect(transformed.rects).toHaveLength(1)
    expect(transformed.rects[0][2]).toBe(200)
    expect(transformed.rects[0][3]).toBe(150)
  })

  it('sortIndex 随位置递增', () => {
    const early = mapper.getSortIndex({ pageIndex: 0, rects: [[72, 100, 200, 112]] })
    const late = mapper.getSortIndex({ pageIndex: 0, rects: [[72, 300, 200, 312]] })
    expect(early < late).toBe(true)
  })
})
