import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SAMPLE = resolve(__dirname, '../tmp/native-complete.pdf')
const hasSample = existsSync(SAMPLE)

/**
 * End-to-end check on a real PDF: MuPDF extraction → SDT → bidirectional mapping.
 * Skipped when the sample file is absent.
 */
describe.skipIf(!hasSample)('真实 PDF：生成与映射', () => {
  it('生成 SDT 并保持字符映射可用', async () => {
    const mupdf: any = await import('mupdf')
    await mupdf.init?.()
    const bytes = readFileSync(SAMPLE)
    const document = mupdf.Document.openDocument(bytes, 'application/pdf')
    const pageCount = document.countPages()

    const { buildSdtFromMuPdf, describeSdt, mapperFor } = await import('../src/core/sdt')
    const sdt = buildSdtFromMuPdf(document, pageCount, { title: 'native-complete' })

    console.info('[sdt]', describeSdt(sdt))

    expect(sdt.catalog.pages).toHaveLength(pageCount)
    expect(sdt.content.length).toBeGreaterThan(0)

    const mapper = mapperFor(sdt)

    // Forward: every body block maps back to a page.
    let mapped = 0
    let attempted = 0
    for (let blockIndex = 0; blockIndex < sdt.content.length; blockIndex++) {
      const block = sdt.content[blockIndex]
      if (block.flowClass && block.flowClass !== 'body') continue
      const text = (block.content?.[0] as any)?.text
      if (!text || text.length < 6) continue
      attempted++
      const position = mapper.sdtToSourcePosition({
        start: [blockIndex, 0, 0],
        end: [blockIndex, 0, Math.min(6, text.length)],
      })
      if (position) mapped++
    }
    console.info(`[sdt] SDT→PDF ${mapped}/${attempted} 块成功`)
    expect(mapped / Math.max(1, attempted)).toBeGreaterThan(0.9)

    // Round trip: PDF → SDT → PDF keeps the same page.
    let roundTrips = 0
    let rounds = 0
    for (let blockIndex = 0; blockIndex < Math.min(sdt.content.length, 12); blockIndex++) {
      const text = (sdt.content[blockIndex].content?.[0] as any)?.text
      if (!text || text.length < 8) continue
      const forward = mapper.sdtToSourcePosition({
        start: [blockIndex, 0, 0],
        end: [blockIndex, 0, 8],
      })
      if (!forward) continue
      rounds++
      const back = mapper.sourceToSDTPosition(forward)
      if (back && back.start[0] === blockIndex) roundTrips++
    }
    console.info(`[sdt] 往返 ${roundTrips}/${rounds} 一致`)
    expect(roundTrips / Math.max(1, rounds)).toBeGreaterThan(0.85)
  })
})
