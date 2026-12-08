import { describe, expect, it } from 'vitest'
import {
  boundaryTextOffset,
  buildSDT,
  embedPdfAnnotationToPdfPosition,
  extractEmbedPdfPage,
  extractSiyuanOcrPage,
  isScannedTextSnapshot,
  PDFPositionMapper,
  pdfPositionToEmbedPdfQuads,
  type EmbedPdfPageInfo,
  type EmbedPdfTextLayout,
  type EmbedPdfTextSnapshot,
} from '../src/core/sdt'

const page0: EmbedPdfPageInfo = {
  index: 0,
  ref: { kind: 'objectNumber', objectNumber: 10 },
  size: { width: 612, height: 792 },
  rotation: 0,
  userUnit: 1,
}

describe('EmbedPDF 文本与几何抽取 (fromEmbedPdf)', () => {
  it('按 charMap 准确映射字符边界', () => {
    // 字符 2 是一个连字 "fi"（占 2 个 UTF-16 单元），所以在 char=3 处锚定到 text=4
    const snap: EmbedPdfTextSnapshot = {
      text: 'abficd',
      charCount: 5,
      charMap: [[3, 4]],
    }
    expect(boundaryTextOffset(snap, 0)).toBe(0)
    expect(boundaryTextOffset(snap, 2)).toBe(2)
    expect(boundaryTextOffset(snap, 3)).toBe(4)
    expect(boundaryTextOffset(snap, 5)).toBe(6)
  })

  it('从 EmbedPDF PageTextSnapshot + TextLayout 直接构建 SDT 并往返映射标注坐标', () => {
    const text = 'Hello world'
    const snapshot: EmbedPdfTextSnapshot = { text, charCount: text.length }
    const layout: EmbedPdfTextLayout = {
      charCount: text.length,
      runs: [{
        rect: { x: 72, y: 120, width: 88, height: 12 },
        start: 0,
        fontSize: 12,
        glyphs: Array.from(text).map((ch, i) => ({
          loose: { x: 72 + i * 8, y: 120, width: 8, height: 12 },
          ...(ch === ' ' ? { space: true as const } : {}),
        })),
      }],
    }

    const pageInput = extractEmbedPdfPage(page0, snapshot, layout)
    expect(pageInput.lines).toHaveLength(1)
    const doc = buildSDT([pageInput])
    const bodyText = (doc.content[0].content![0] as any).text
    expect(bodyText).toBe('Hello world')

    // SDT -> PDFPosition -> EmbedPDF quadPoints -> PDFPosition -> SDT 完整闭环
    const mapper = new PDFPositionMapper(doc)
    const pdfPos = mapper.sdtToSourcePosition({ start: [0, 0, 0], end: [0, 0, 5] })!
    expect(pdfPos.pageIndex).toBe(0)
    const quads = pdfPositionToEmbedPdfQuads(pdfPos.rects)
    const backPdfPos = embedPdfAnnotationToPdfPosition({ quadPoints: quads }, 0)!
    const backSdt = mapper.sourceToSDTPosition(backPdfPos)
    expect(backSdt).not.toBeNull()
    expect(backSdt!.start).toEqual([0, 0, 0])
    expect(backSdt!.end).toEqual([0, 0, 5])
  })

  it('识别扫描页并将思源 OCR TSV 坐标缩放到 PDF 页空间', () => {
    expect(isScannedTextSnapshot({ text: '   ', charCount: 3 })).toBe(true)
    expect(isScannedTextSnapshot({ text: '这是一段正常的电子书正文内容，不需要 OCR。', charCount: 22 })).toBe(false)

    const ocrPage = extractSiyuanOcrPage(
      page0,
      {
        ocrJSON: [
          { level: 5, block_num: 1, par_num: 1, line_num: 1, left: 100, top: 200, width: 200, height: 30, text: '扫描书' },
          { level: 5, block_num: 1, par_num: 1, line_num: 1, left: 310, top: 200, width: 200, height: 30, text: '正文' },
        ],
      },
      { width: 1224, height: 1584 }, // 恰好 2x PDF 点尺寸
    )
    expect(ocrPage.lines).toHaveLength(1)
    expect(ocrPage.lines[0].rect[0]).toBe(50)
    expect(ocrPage.lines[0].rect[1]).toBe(100)
    const doc = buildSDT([ocrPage])
    expect((doc.content[0].content![0] as any).text).toBe('扫描书正文')
  })

  it('混合通栏+双栏页保持正确阅读顺序，且英文连字符自动拼接', () => {
    const mkLine = (text: string, x0: number, y0: number, x1: number, size = 12) => ({
      rect: [x0, y0, x1, y0 + size],
      chars: Array.from(text).map((char, i) => ({
        char,
        quad: [x0 + i * ((x1 - x0) / text.length), y0, x0 + (i + 1) * ((x1 - x0) / text.length), y0 + size],
        fontSize: size,
      })),
    })

    const doc = buildSDT([{
      pageIndex: 0,
      viewRect: [0, 0, 612, 792],
      rotation: 0,
      userUnit: 1,
      lines: [
        mkLine('Paper Title Spanning Full Width', 72, 80, 540, 20),
        mkLine('Left col line one with hyphen-', 50, 140, 280, 12),
        mkLine('Right col line one.', 330, 140, 560, 12),
        mkLine('ation continued here.', 50, 156, 260, 12),
        mkLine('Right col line two.', 330, 156, 560, 12),
        mkLine('Middle Spanning Section Header', 72, 240, 540, 16),
        mkLine('Lower left paragraph.', 50, 290, 280, 12),
        mkLine('Lower right paragraph.', 330, 290, 560, 12),
      ],
    }])

    const texts = doc.content.map(b => (b.content![0] as any).text as string)
    // 顺序必须是：顶通栏 -> 上左栏(合并连字符) -> 上右栏 -> 中间通栏 -> 下左栏 -> 下右栏
    const titleIdx = texts.findIndex(t => t.includes('Paper Title'))
    const leftTopIdx = texts.findIndex(t => t.includes('hyphenation'))
    const rightTopIdx = texts.findIndex(t => t.includes('Right col line one'))
    const midIdx = texts.findIndex(t => t.includes('Middle Spanning'))
    const lowerLeftIdx = texts.findIndex(t => t.includes('Lower left'))
    const lowerRightIdx = texts.findIndex(t => t.includes('Lower right'))

    expect(titleIdx).toBeGreaterThanOrEqual(0)
    expect(leftTopIdx).toBeGreaterThan(titleIdx)
    expect(rightTopIdx).toBeGreaterThan(leftTopIdx)
    expect(midIdx).toBeGreaterThan(rightTopIdx)
    expect(lowerLeftIdx).toBeGreaterThan(midIdx)
    expect(lowerRightIdx).toBeGreaterThan(lowerLeftIdx)
  })
})
