import { describe, expect, test, vi } from 'vitest'
import { zlibSync } from 'fflate'
import { MdictReader, ripemd128, type RangeReader } from '@/dict/mdx'
import { expandLookupCandidates } from '@/dict/service'

vi.mock('siyuan', () => ({ fetchSyncPost: vi.fn(), getFrontend: () => 'desktop' }))
vi.mock('@/api', () => ({ getFile: vi.fn(), forwardProxy: vi.fn() }))
vi.mock('@/core/storage', () => ({ writeManagedFile: vi.fn(), removeManagedFileTransactionally: vi.fn() }))

const hex = (b: Uint8Array) => Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('')
const u16be = (v: number) => new Uint8Array([(v >> 8) & 0xff, v & 0xff])
const u32be = (v: number) => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, v >>> 0, false)
  return b
}
const u64be = (v: number) => {
  const b = new Uint8Array(8)
  const dv = new DataView(b.buffer)
  dv.setUint32(0, Math.floor(v / 0x100000000), false)
  dv.setUint32(4, v >>> 0, false)
  return b
}
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const encodeUtf16le = (s: string) => {
  const out = new Uint8Array(s.length * 2)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    out[i * 2] = c & 0xff
    out[i * 2 + 1] = (c >> 8) & 0xff
  }
  return out
}
const fastEncrypt = (data: Uint8Array, key: Uint8Array) => {
  const out = new Uint8Array(data.length)
  let prev = 0x36
  for (let i = 0; i < data.length; i++) {
    let t = data[i] ^ prev ^ (i & 0xff) ^ key[i % key.length]
    t = ((t >> 4) | (t << 4)) & 0xff
    out[i] = t
    prev = t
  }
  return out
}
const wrapZlibBlock = (raw: Uint8Array, adler = 0x11223344) => concat(new Uint8Array([2, 0, 0, 0]), u32be(adler), zlibSync(raw))

/** 构造符合 MDict v2.0 规范的 .mdx / .mdd 二进制测试文件 */
function buildMockMdict(
  entries: Array<{ key: string; value: string | Uint8Array }>,
  { isMdd = false, encrypted = true, keysPerBlock = 2, recsPerBlock = 2 } = {},
) {
  const enc = new TextEncoder()
  const encodeKey = (s: string) => (isMdd ? encodeUtf16le(s) : enc.encode(s))
  const nullTerm = isMdd ? new Uint8Array(2) : new Uint8Array(1)

  // 1. 构造 Record Blocks
  const offsets: number[] = []
  const recBlocksRaw: Uint8Array[] = []
  let totalDecomp = 0
  for (let i = 0; i < entries.length; i += recsPerBlock) {
    const slice = entries.slice(i, i + recsPerBlock)
    const parts: Uint8Array[] = []
    for (const item of slice) {
      offsets.push(totalDecomp)
      const valBytes = typeof item.value === 'string' ? concat(enc.encode(item.value), new Uint8Array([0])) : item.value
      parts.push(valBytes)
      totalDecomp += valBytes.length
    }
    recBlocksRaw.push(concat(...parts))
  }
  const recBlocksComp = recBlocksRaw.map(b => wrapZlibBlock(b))
  const recInfo = concat(...recBlocksComp.map((c, i) => concat(u64be(c.length), u64be(recBlocksRaw[i].length))))
  const recBlocksAll = concat(...recBlocksComp)
  const recSection = concat(
    u64be(recBlocksComp.length),
    u64be(entries.length),
    u64be(recInfo.length),
    u64be(recBlocksAll.length),
    recInfo,
    recBlocksAll,
  )

  // 2. 构造 Key Blocks + KeyBlockInfo
  const keyBlocksRaw: Uint8Array[] = []
  const keyBlockMeta: Array<{ count: number; first: string; last: string }> = []
  for (let i = 0; i < entries.length; i += keysPerBlock) {
    const slice = entries.slice(i, i + keysPerBlock)
    const parts = slice.map((item, j) => concat(u64be(offsets[i + j]), encodeKey(item.key), nullTerm))
    keyBlocksRaw.push(concat(...parts))
    keyBlockMeta.push({ count: slice.length, first: slice[0].key, last: slice[slice.length - 1].key })
  }
  const keyBlocksComp = keyBlocksRaw.map(b => wrapZlibBlock(b))
  const keyInfoDecomp = concat(...keyBlockMeta.map((m, i) => concat(
    u64be(m.count),
    u16be(m.first.length), encodeKey(m.first), nullTerm,
    u16be(m.last.length), encodeKey(m.last), nullTerm,
    u64be(keyBlocksComp[i].length),
    u64be(keyBlocksRaw[i].length),
  )))
  let keyInfoBlock = wrapZlibBlock(keyInfoDecomp, 0x55667788)
  if (encrypted) {
    const seed = concat(keyInfoBlock.subarray(4, 8), new Uint8Array([0x95, 0x36, 0x00, 0x00]))
    keyInfoBlock = concat(keyInfoBlock.subarray(0, 8), fastEncrypt(keyInfoBlock.subarray(8), ripemd128(seed)))
  }
  const keyBlocksAll = concat(...keyBlocksComp)
  const keyHeader = concat(
    u64be(keyBlocksComp.length),
    u64be(entries.length),
    u64be(keyInfoDecomp.length),
    u64be(keyInfoBlock.length),
    u64be(keyBlocksAll.length),
    u32be(0),
  )

  // 3. 构造 Header XML
  const xml = `<Dictionary GeneratedByEngineVersion="2.0" Encrypted="${encrypted ? 2 : 0}" Encoding="${isMdd ? 'UTF-16' : 'UTF-8'}" KeyCaseSensitive="No" StripKey="Yes" Title="Test MDict" />`
  const xmlBytes = encodeUtf16le(xml)
  return concat(u32be(xmlBytes.length), xmlBytes, u32be(0), keyHeader, keyInfoBlock, keyBlocksAll, recSection)
}

function makeTrackedReader(file: Uint8Array) {
  const reads: Array<{ start: number; length: number }> = []
  const reader: RangeReader = async (start, length) => {
    reads.push({ start, length })
    return file.subarray(start, start + length)
  }
  return { reader, reads }
}

describe('MDict (.mdx / .mdd) Range binary-search engine', () => {
  test('computes standard RIPEMD-128 test vectors', () => {
    expect(hex(ripemd128(new Uint8Array(0)))).toBe('cdf26213a150dc3ecb610f18f6b38b46')
    expect(hex(ripemd128(new TextEncoder().encode('abc')))).toBe('c14a12199c66e4ba84636b0f69144c77')
  })

  test('looks up encrypted v2.0 MDX entries via range reads, follows @@@LINK, and hits LRU cache', async () => {
    const mdxFile = buildMockMdict([
      { key: 'apple', value: '<div>苹果</div>' },
      { key: 'banana', value: '<div>香蕉</div>' },
      { key: 'cherry', value: '@@@LINK=apple' },
      { key: 'delta', value: '<div>三角洲</div>' },
    ], { encrypted: true, keysPerBlock: 2, recsPerBlock: 2 })

    const { reader, reads } = makeTrackedReader(mdxFile)
    const dict = new MdictReader(reader, false)
    await dict.init()
    expect(dict.title).toBe('Test MDict')

    // 初始化只读取头部和目录表，未读取整文件
    const initBytes = reads.reduce((s, r) => s + r.length, 0)
    expect(initBytes).toBeLessThan(mdxFile.length)

    expect(await dict.lookup('APPLE')).toBe('<div>苹果</div>')
    expect(await dict.lookup('cherry')).toBe('<div>苹果</div>')
    expect(await dict.lookup('delta')).toBe('<div>三角洲</div>')
    expect(await dict.lookup('nonexistent')).toBeNull()

    // 再次查询已缓存词条，0 次额外 Range 读取
    const countBefore = reads.length
    expect(await dict.lookup('apple')).toBe('<div>苹果</div>')
    expect(reads.length).toBe(countBefore)
  })

  test('reads binary resources on demand from .mdd', async () => {
    const pngStub = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    const mddFile = buildMockMdict([
      { key: '\\audio\\apple.mp3', value: new Uint8Array([0x49, 0x44, 0x33, 9]) },
      { key: '\\img\\pic.png', value: pngStub },
    ], { isMdd: true, encrypted: true, keysPerBlock: 1, recsPerBlock: 1 })

    const { reader } = makeTrackedReader(mddFile)
    const mdd = new MdictReader(reader, true)
    const got = await mdd.lookupResource('img/pic.png')
    expect(got).toEqual(pngStub)
  })

  test('supports prefix suggestions and English lemmatization fallback', async () => {
    const mdxFile = buildMockMdict([
      { key: 'apple', value: '<div>苹果</div>' },
      { key: 'application', value: '<div>应用</div>' },
      { key: 'apply', value: '<div>申请</div>' },
      { key: 'banana', value: '<div>香蕉</div>' },
    ], { encrypted: false, keysPerBlock: 2, recsPerBlock: 2 })
    const { reader } = makeTrackedReader(mdxFile)
    const dict = new MdictReader(reader, false)
    expect(await dict.suggest('app', 5)).toEqual(['apple', 'application', 'apply'])

    expect(expandLookupCandidates('running')).toContain('run')
    expect(expandLookupCandidates('studied')).toContain('study')
    expect(expandLookupCandidates('better')).toContain('good')
  })
})
