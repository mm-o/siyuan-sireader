import { describe, expect, it } from 'vitest'
import {
  buildReflowPdfBatch,
  flattenSdtBlock,
  mapReflowRectsToSdtRange,
  mapSdtRangeToReflowRects,
} from '@/pdf/pdfBuilder'
import type { ContentBlockNode } from '@/pdf/sdt/schema'

describe('pdfBuilder (zero-dep EmbedPDF native reflow PDF)', () => {
  const sampleNodes: ContentBlockNode[] = [
    {
      type: 'h1',
      flowClass: 'body',
      content: [{ text: '第一章 临界知识与底层思维', anchor: { pageRects: [[4, 50, 80, 300, 100]] } }],
    },
    {
      type: 'p',
      flowClass: 'body',
      content: [{
        text: 'EmbedPDF 原生重排直接输出标准 PDF 字节流，支持中英文混排、原生高亮批注、以及大文件按需分页扩展。',
        anchor: { pageRects: [[4, 50, 120, 400, 180]] },
      }],
    },
    {
      type: 'p',
      flowClass: 'header',
      content: [{ text: '页眉应被过滤', anchor: { pageRects: [[4, 50, 10, 200, 24]] } }],
    },
  ]

  const sampleItems = sampleNodes.map((node, idx) => flattenSdtBlock(node, idx))

  it('produces valid PDF 1.4 bytes with filtered headers and accurate pageMap', async () => {
    const batch = await buildReflowPdfBatch(sampleItems, { useVectorCjk: true, fontSize: 11 })
    const head = new TextDecoder('latin1').decode(batch.bytes.slice(0, 10))
    const tail = new TextDecoder('latin1').decode(batch.bytes.slice(-16))

    expect(head.startsWith('%PDF-1.4')).toBe(true)
    expect(tail).toContain('%%EOF')
    expect(batch.pageMap).toEqual([4])
    expect(batch.pages.length).toBe(1)
    expect(batch.pages[0].lines.some(l => l.text.includes('页眉应被过滤'))).toBe(false)
    expect(batch.pages[0].lines.some(l => l.text.includes('第一章'))).toBe(true)
  })

  it('round-trips SDTPosition [blockIndex, childIndex, offset] to reflow rects and back accurately', async () => {
    const batch = await buildReflowPdfBatch(sampleItems, { useVectorCjk: true, fontSize: 11 })
    const page = batch.pages[0]

    const targetText = sampleItems[1].text
    const startOff = targetText.indexOf('原生重排')
    const endOff = startOff + '原生重排直接输出'.length
    const rects = mapSdtRangeToReflowRects(page, [1, 0, startOff], [1, 0, endOff])
    expect(rects.length).toBeGreaterThan(0)

    const mapped = mapReflowRectsToSdtRange(page, rects)
    expect(mapped).not.toBeNull()
    expect(mapped!.start).toEqual([1, 0, startOff])
    expect(mapped!.end).toEqual([1, 0, endOff])
    const recovered = targetText.slice(mapped!.start[2], mapped!.end[2])
    expect(recovered).toBe('原生重排直接输出')
  })
})
