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
} from '../src/pdf/sdt'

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

  it('扫描页 OCR 同行碎片合并，且未完结句子在页内和跨页时不断行', () => {
    const ocrPage1 = extractSiyuanOcrPage(
      page0,
      {
        ocrJSON: [
          // 同一视觉行被 OCR 错拆到不同 block_num/line_num
          { level: 5, block_num: 1, par_num: 1, line_num: 1, left: 100, top: 200, width: 320, height: 28, text: '这是一句很长的中文句子，' },
          { level: 5, block_num: 2, par_num: 1, line_num: 3, left: 430, top: 202, width: 320, height: 30, text: '在扫描页中不应该被截断' },
          // 下一行框高略有抖动（34 vs 28），但上一行未以句号结尾 -> 必须合并到同一段
          { level: 5, block_num: 2, par_num: 2, line_num: 1, left: 100, top: 250, width: 420, height: 34, text: '而且跨到下一页时也要' },
        ],
      },
      { width: 1224, height: 1584 },
    )
    const ocrPage2 = extractSiyuanOcrPage(
      { ...page0, index: 1 },
      {
        ocrJSON: [
          { level: 5, block_num: 1, par_num: 1, line_num: 1, left: 100, top: 200, width: 420, height: 30, text: '自然衔接成一个完整段落。' },
        ],
      },
      { width: 1224, height: 1584 },
    )
    expect(ocrPage1.lines).toHaveLength(2)
    const doc = buildSDT([ocrPage1, ocrPage2])
    expect(doc.content).toHaveLength(1)
    const mergedText = doc.content[0].content!.map((c: any) => c.text).join('')
    expect(mergedText).toBe('这是一句很长的中文句子，在扫描页中不应该被截断而且跨到下一页时也要自然衔接成一个完整段落。')
  })

  it('双字体混排（中英文/数字分属不同 run 且含换行符）正确合并同行，且非 0 起始批次可反查高亮位置', () => {
    // 模拟内嵌 OCR 层：中文和英文/数字分别在不同 run，中间夹杂 \n 且基线略有偏移
    const rawText = '2002\n月——2003\nCSCC\nFellow,'
    const snapshot: EmbedPdfTextSnapshot = { text: rawText, charCount: rawText.length }
    const mkGlyphs = (startX: number, y: number, h: number, count: number, step = 10) =>
      Array.from({ length: count }, (_, i) => ({
        loose: { x: startX + i * step, y, width: step, height: h },
      }))
    const layout: EmbedPdfTextLayout = {
      charCount: rawText.length,
      runs: [
        { rect: { x: 72, y: 121, width: 32, height: 11 }, start: 0, fontSize: 11, glyphs: mkGlyphs(72, 121, 11, 4, 8) },
        { rect: { x: 108, y: 120, width: 70, height: 12 }, start: 5, fontSize: 12, glyphs: mkGlyphs(108, 120, 12, 7, 10) },
        { rect: { x: 184, y: 121, width: 32, height: 11 }, start: 13, fontSize: 11, glyphs: mkGlyphs(184, 121, 11, 4, 8) },
        { rect: { x: 222, y: 121, width: 56, height: 11 }, start: 18, fontSize: 11, glyphs: mkGlyphs(222, 121, 11, 7, 8) },
      ],
    }

    const page3: EmbedPdfPageInfo = { ...page0, index: 3 }
    const pageInput = extractEmbedPdfPage(page3, snapshot, layout)
    // 必须合并为同一视觉行，而不是拆成 4 行
    expect(pageInput.lines).toHaveLength(1)
    const doc = buildSDT([pageInput])
    const lineText = (doc.content[0].content![0] as any).text as string
    expect(lineText).toContain('2002')
    expect(lineText).toContain('月——2003')
    expect(lineText).toContain('CSCC Fellow,')

    // 非 0 起始的局部批次（pageIndex = 3），sourceToSDTPosition 必须能按 pageIndex 命中
    const mapper = new PDFPositionMapper(doc)
    const hit = mapper.sourceToSDTPosition({ pageIndex: 3, rects: [[72, 121, 104, 132]] })
    expect(hit).not.toBeNull()
    expect(hit!.start[0]).toBe(0)
  })
})
