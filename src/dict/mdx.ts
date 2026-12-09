// 高性能 MDict (.mdx / .mdd) 解析器：双轨 Range 分块读取 + 两级二分索引 + 词头联想 + 块级 LRU 缓存
import type { RangeReader } from './io'
export { createHttpRangeReader, type RangeReader } from './io'

const TD_UTF16 = new TextDecoder('utf-16le')
const TD_UTF8 = new TextDecoder('utf-8')
const decoderOf = (enc: string) => {
  const e = (enc || 'utf-8').toLowerCase()
  if (e.includes('utf-16') || e.includes('utf16')) return TD_UTF16
  if (e.includes('gb')) { try { return new TextDecoder('gb18030') } catch { return TD_UTF8 } }
  if (e.includes('big5')) { try { return new TextDecoder('big5') } catch { return TD_UTF8 } }
  return TD_UTF8
}

// RIPEMD-128（用于 MDict v2.0 Encrypted=2 的 KeyBlockInfo 解密，零外部依赖）
const RL = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15, 7,4,13,1,10,6,15,3,12,0,9,5,2,14,11,8, 3,10,14,4,9,15,8,1,2,7,0,6,13,11,5,12, 1,9,11,10,0,8,12,4,13,3,7,15,14,5,6,2]
const RR = [5,14,7,0,9,2,11,4,13,6,15,8,1,10,3,12, 6,11,3,7,0,13,5,10,14,15,8,12,4,9,1,2, 15,5,1,3,7,14,6,9,11,8,12,2,10,0,4,13, 8,6,4,1,3,11,15,0,5,12,2,13,9,7,10,14]
const SL = [11,14,15,12,5,8,7,9,11,13,14,15,6,7,9,8, 7,6,8,13,11,9,7,15,7,12,15,9,11,7,13,12, 11,13,6,7,14,9,13,15,14,8,13,6,5,12,7,5, 11,12,14,15,14,15,9,8,9,14,5,6,8,6,5,12]
const SR = [8,9,9,11,13,15,15,5,7,7,8,11,14,14,12,6, 9,13,15,7,12,8,9,11,7,7,12,7,6,15,13,11, 9,7,15,11,8,6,6,14,12,13,5,14,13,13,7,5, 15,5,8,11,14,14,6,14,6,9,12,9,12,5,15,8]
const KL = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc]
const KR = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x00000000]
const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n))
const f = (j: number, x: number, y: number, z: number) =>
  j < 16 ? (x ^ y ^ z) : j < 32 ? ((x & y) | (~x & z)) : j < 48 ? ((x | ~y) ^ z) : ((x & z) | (y & ~z))

export function ripemd128(msg: Uint8Array): Uint8Array {
  const bitLen = msg.length * 8
  const padLen = ((msg.length + 8) >> 6) * 64 + 64
  const buf = new Uint8Array(padLen)
  buf.set(msg)
  buf[msg.length] = 0x80
  const dv = new DataView(buf.buffer)
  dv.setUint32(padLen - 8, bitLen >>> 0, true)
  dv.setUint32(padLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true)
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476
  const x = new Uint32Array(16)
  for (let o = 0; o < padLen; o += 64) {
    for (let i = 0; i < 16; i++) x[i] = dv.getUint32(o + i * 4, true)
    let al = h0, bl = h1, cl = h2, dl = h3
    let ar = h0, br = h1, cr = h2, dr = h3
    for (let j = 0; j < 64; j++) {
      const r = j >> 4
      let t = (al + f(j, bl, cl, dl) + x[RL[j]] + KL[r]) | 0
      al = dl; dl = cl; cl = bl; bl = rol(t, SL[j])
      t = (ar + f(63 - j, br, cr, dr) + x[RR[j]] + KR[r]) | 0
      ar = dr; dr = cr; cr = br; br = rol(t, SR[j])
    }
    const t = (h1 + cl + dr) | 0
    h1 = (h2 + dl + ar) | 0; h2 = (h3 + al + br) | 0; h3 = (h0 + bl + cr) | 0; h0 = t
  }
  const out = new Uint8Array(16)
  const od = new DataView(out.buffer)
  od.setUint32(0, h0, true); od.setUint32(4, h1, true); od.setUint32(8, h2, true); od.setUint32(12, h3, true)
  return out
}

function fastDecrypt(data: Uint8Array, key: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length)
  let prev = 0x36
  for (let i = 0; i < data.length; i++) {
    let t = ((data[i] >> 4) | (data[i] << 4)) & 0xff
    t = t ^ prev ^ (i & 0xff) ^ key[i % key.length]
    prev = data[i]
    out[i] = t
  }
  return out
}

async function inflateZlib(data: Uint8Array): Promise<Uint8Array> {
  const DS = (globalThis as any).DecompressionStream
  if (DS) {
    try {
      const slice = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
      const stream = new Blob([slice as unknown as BlobPart]).stream().pipeThrough(new DS('deflate'))
      return new Uint8Array(await new Response(stream).arrayBuffer())
    } catch { /* fallback to fflate */ }
  }
  const { unzlibSync } = await import('fflate')
  return unzlibSync(data)
}

async function decompressBlock(block: Uint8Array): Promise<Uint8Array> {
  if (block.length < 8) return new Uint8Array(0)
  const type = block[0]
  const payload = block.subarray(8)
  if (type === 0) return payload
  if (type === 2) return await inflateZlib(payload)
  throw new Error(`Unsupported MDict compression type: ${type}`)
}

const readU64 = (dv: DataView, o: number) => dv.getUint32(o, false) * 0x100000000 + dv.getUint32(o + 4, false)

interface KeyBlockInfo { firstKey: string; lastKey: string; compSize: number; decompSize: number; fileOffset: number }
interface KeyEntry { key: string; norm: string; offset: number; nextOffset: number }
interface RecordBlockInfo { compSize: number; decompSize: number; fileOffset: number; decompOffset: number }

class LruCache<K, V> {
  private map = new Map<K, V>()
  constructor(private max = 16) {}
  get(k: K): V | undefined {
    const v = this.map.get(k)
    if (v !== undefined) { this.map.delete(k); this.map.set(k, v) }
    return v
  }
  set(k: K, v: V) {
    if (this.map.has(k)) this.map.delete(k)
    else if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value!)
    this.map.set(k, v)
  }
}

export class MdictReader {
  title = ''
  private v2 = true
  private utf16 = false
  private decoder = TD_UTF8
  private caseSensitive = false
  private stripKey = true
  private keyBlocks: KeyBlockInfo[] = []
  private recordBlocks: RecordBlockInfo[] = []
  private totalRecordDecompSize = 0
  private keyCache = new LruCache<number, KeyEntry[]>(16)
  private recCache = new LruCache<number, Uint8Array>(16)
  private styleSheet = new Map<string, [string, string]>()
  private ready: Promise<void> | null = null

  constructor(private readRange: RangeReader, private isMdd = false) {}

  init(): Promise<void> {
    return (this.ready ||= this.loadIndex().catch(e => { this.ready = null; throw e }))
  }

  private norm(s: string): string {
    let out = this.caseSensitive ? s : s.toLowerCase()
    if (this.isMdd) return out.replace(/\//g, '\\')
    if (this.stripKey) out = out.replace(/[\s\-_.'’"(),;:!?/\\]+/g, '')
    return out
  }

  private async loadIndex(): Promise<void> {
    // 1. 读取 Header 长度与 Header XML（通常 < 4KB）
    const headLenBuf = await this.readRange(0, 4)
    const headerByteSize = new DataView(headLenBuf.buffer, headLenBuf.byteOffset, 4).getUint32(0, false)
    const headAndKeyMeta = await this.readRange(4, headerByteSize + 4 + 44)
    const headerXml = TD_UTF16.decode(headAndKeyMeta.subarray(0, headerByteSize))
    const attrs: Record<string, string> = {}
    for (const m of headerXml.matchAll(/(\w+)="([^"]*)"/g)) attrs[m[1]] = m[2]

    this.title = (attrs.Title || '').replace(/<[^>]+>/g, '').trim()
    this.v2 = parseFloat(attrs.GeneratedByEngineVersion || '2.0') >= 2
    const enc = this.isMdd ? 'UTF-16' : (attrs.Encoding || 'UTF-8')
    this.utf16 = enc.toLowerCase().includes('utf-16') || enc.toLowerCase().includes('utf16')
    this.decoder = decoderOf(enc)
    this.caseSensitive = attrs.KeyCaseSensitive === 'Yes'
    this.stripKey = !this.isMdd && attrs.StripKey !== 'No'
    if (!this.isMdd && attrs.StyleSheet) {
      const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
      const lines = attrs.StyleSheet.split(/\r?\n/)
      for (let i = 0; i + 2 < lines.length; i += 3) {
        if (lines[i]) this.styleSheet.set(lines[i].trim(), [unesc(lines[i + 1]), unesc(lines[i + 2])])
      }
    }
    const encrypted = Number(attrs.Encrypted || '0')

    // 2. 解析 Key Section Header
    const keyHdrStart = headerByteSize + 4
    const dv = new DataView(headAndKeyMeta.buffer, headAndKeyMeta.byteOffset + keyHdrStart)
    const numKeyBlocks = this.v2 ? readU64(dv, 0) : dv.getUint32(0, false)
    const keyInfoCompSize = this.v2 ? readU64(dv, 24) : dv.getUint32(8, false)
    const keyBlocksTotalSize = this.v2 ? readU64(dv, 32) : dv.getUint32(12, false)
    const keyInfoOffset = 4 + keyHdrStart + (this.v2 ? 44 : 16)
    const keyBlocksStart = keyInfoOffset + keyInfoCompSize

    // 3. 仅读取 KeyBlockInfo 目录表 + Record Section Header
    const rawKeyInfo = await this.readRange(keyInfoOffset, keyInfoCompSize)
    let keyInfoBuf = rawKeyInfo
    if (this.v2) {
      if (encrypted & 2) {
        const seed = new Uint8Array(8)
        seed.set(rawKeyInfo.subarray(4, 8), 0)
        seed.set([0x95, 0x36, 0x00, 0x00], 4)
        const dec = new Uint8Array(rawKeyInfo.length)
        dec.set(rawKeyInfo.subarray(0, 8), 0)
        dec.set(fastDecrypt(rawKeyInfo.subarray(8), ripemd128(seed)), 8)
        keyInfoBuf = await decompressBlock(dec)
      } else {
        keyInfoBuf = await decompressBlock(rawKeyInfo)
      }
    }

    const kdv = new DataView(keyInfoBuf.buffer, keyInfoBuf.byteOffset, keyInfoBuf.byteLength)
    const numW = this.v2 ? 8 : 4
    const charW = this.utf16 ? 2 : 1
    let pos = 0, fileOff = keyBlocksStart
    const blocks: KeyBlockInfo[] = []
    for (let i = 0; i < numKeyBlocks; i++) {
      pos += numW // numEntries
      const readStr = () => {
        const len = this.v2 ? kdv.getUint16(pos, false) : kdv.getUint8(pos)
        pos += this.v2 ? 2 : 1
        const byteLen = (len + (this.v2 ? 1 : 0)) * charW
        const str = this.decoder.decode(keyInfoBuf.subarray(pos, pos + len * charW))
        pos += byteLen
        return str
      }
      const firstKey = readStr()
      const lastKey = readStr()
      const compSize = this.v2 ? readU64(kdv, pos) : kdv.getUint32(pos, false); pos += numW
      const decompSize = this.v2 ? readU64(kdv, pos) : kdv.getUint32(pos, false); pos += numW
      blocks.push({ firstKey, lastKey, compSize, decompSize, fileOffset: fileOff })
      fileOff += compSize
    }
    this.keyBlocks = blocks

    // 4. 读取 Record Section 目录表（未压缩，仅几十 KB）
    const recHdrOffset = keyBlocksStart + keyBlocksTotalSize
    const recHdrSize = this.v2 ? 32 : 16
    const recHdr = await this.readRange(recHdrOffset, recHdrSize)
    const rdv = new DataView(recHdr.buffer, recHdr.byteOffset, recHdr.byteLength)
    const numRecBlocks = this.v2 ? readU64(rdv, 0) : rdv.getUint32(0, false)
    const recInfoSize = this.v2 ? readU64(rdv, 16) : rdv.getUint32(8, false)
    const recInfoBuf = await this.readRange(recHdrOffset + recHdrSize, recInfoSize)
    const idv = new DataView(recInfoBuf.buffer, recInfoBuf.byteOffset, recInfoBuf.byteLength)
    let rPos = 0, rFileOff = recHdrOffset + recHdrSize + recInfoSize, rDecompOff = 0
    const rBlocks: RecordBlockInfo[] = []
    for (let i = 0; i < numRecBlocks; i++) {
      const compSize = this.v2 ? readU64(idv, rPos) : idv.getUint32(rPos, false); rPos += numW
      const decompSize = this.v2 ? readU64(idv, rPos) : idv.getUint32(rPos, false); rPos += numW
      rBlocks.push({ compSize, decompSize, fileOffset: rFileOff, decompOffset: rDecompOff })
      rFileOff += compSize
      rDecompOff += decompSize
    }
    this.recordBlocks = rBlocks
    this.totalRecordDecompSize = rDecompOff
  }

  private async readKeyBlock(index: number): Promise<KeyEntry[]> {
    const cached = this.keyCache.get(index)
    if (cached) return cached
    const info = this.keyBlocks[index]
    const raw = await this.readRange(info.fileOffset, info.compSize)
    const buf = await decompressBlock(raw)
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const numW = this.v2 ? 8 : 4
    const entries: KeyEntry[] = []
    let pos = 0
    while (pos + numW < buf.length) {
      const offset = this.v2 ? readU64(dv, pos) : dv.getUint32(pos, false)
      pos += numW
      let end = pos
      if (this.utf16) {
        while (end + 1 < buf.length && (buf[end] !== 0 || buf[end + 1] !== 0)) end += 2
      } else {
        while (end < buf.length && buf[end] !== 0) end++
      }
      const key = this.decoder.decode(buf.subarray(pos, end))
      pos = end + (this.utf16 ? 2 : 1)
      if (entries.length) entries[entries.length - 1].nextOffset = offset
      entries.push({ key, norm: this.norm(key), offset, nextOffset: -1 })
    }
    // 末尾词条的结束位置取下一块的第一个词条偏移（或总解压长度）
    if (entries.length) {
      const last = entries[entries.length - 1]
      if (index + 1 < this.keyBlocks.length) {
        const nextInfo = this.keyBlocks[index + 1]
        const nextRaw = await this.readRange(nextInfo.fileOffset, nextInfo.compSize)
        const nextBuf = await decompressBlock(nextRaw)
        const ndv = new DataView(nextBuf.buffer, nextBuf.byteOffset, nextBuf.byteLength)
        last.nextOffset = this.v2 ? readU64(ndv, 0) : ndv.getUint32(0, false)
      } else {
        last.nextOffset = this.totalRecordDecompSize
      }
    }
    this.keyCache.set(index, entries)
    return entries
  }

  private async readRecordSlice(offset: number, endOffset: number): Promise<Uint8Array> {
    let lo = 0, hi = this.recordBlocks.length - 1, idx = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const b = this.recordBlocks[mid]
      if (offset < b.decompOffset) hi = mid - 1
      else if (offset >= b.decompOffset + b.decompSize) lo = mid + 1
      else { idx = mid; break }
    }
    if (idx < 0) return new Uint8Array(0)
    const getBlock = async (i: number) => {
      let data = this.recCache.get(i)
      if (!data) {
        const b = this.recordBlocks[i]
        data = await decompressBlock(await this.readRange(b.fileOffset, b.compSize))
        this.recCache.set(i, data)
      }
      return data
    }
    const first = this.recordBlocks[idx]
    const firstData = await getBlock(idx)
    const relStart = offset - first.decompOffset
    const targetEnd = endOffset > offset ? endOffset : first.decompOffset + firstData.length
    if (targetEnd <= first.decompOffset + firstData.length) {
      return firstData.subarray(relStart, targetEnd - first.decompOffset)
    }
    const chunks: Uint8Array[] = [firstData.subarray(relStart)]
    let total = chunks[0].length
    for (let i = idx + 1; i < this.recordBlocks.length && this.recordBlocks[i].decompOffset < targetEnd; i++) {
      const b = this.recordBlocks[i]
      const d = await getBlock(i)
      const slice = d.subarray(0, Math.min(d.length, targetEnd - b.decompOffset))
      chunks.push(slice)
      total += slice.length
    }
    const merged = new Uint8Array(total)
    let off = 0
    for (const c of chunks) { merged.set(c, off); off += c.length }
    return merged
  }

  private findKeyBlockIndex(targetNorm: string): number {
    let lo = 0, hi = this.keyBlocks.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.norm(this.keyBlocks[mid].lastKey) < targetNorm) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  private async lookupEntry(word: string): Promise<KeyEntry | null> {
    await this.init()
    if (!this.keyBlocks.length) return null
    const targetNorm = this.norm(word)
    const idx = this.findKeyBlockIndex(targetNorm)
    // 检查命中块及相邻 1 块，兼容大小写/标点边界差异
    const candidates = [idx, idx - 1, idx + 1].filter(i => i >= 0 && i < this.keyBlocks.length)
    for (const bi of candidates) {
      const entries = await this.readKeyBlock(bi)
      const exact = entries.find(e => e.key === word)
      if (exact) return exact
      const normMatch = entries.find(e => e.norm === targetNorm)
      if (normMatch) return normMatch
    }
    return null
  }

  private applyStyleSheet(text: string): string {
    if (!this.styleSheet.size || !text.includes('`')) return text
    let close = ''
    return text.replace(/`(\d+)`/g, (_, id) => {
      const pair = this.styleSheet.get(id)
      const out = close + (pair ? pair[0] : '')
      close = pair ? pair[1] : ''
      return out
    }) + close
  }

  async lookup(word: string, depth = 0): Promise<string | null> {
    if (depth > 3) return null
    const entry = await this.lookupEntry(word)
    if (!entry) return null
    const bytes = await this.readRecordSlice(entry.offset, entry.nextOffset)
    let text = this.decoder.decode(bytes).replace(/\0+$/, '').trim()
    if (text.startsWith('@@@LINK=')) {
      const target = text.slice(8).trim()
      return target ? await this.lookup(target, depth + 1) : null
    }
    return text ? this.applyStyleSheet(text) : null
  }

  async lookupResource(key: string): Promise<Uint8Array | null> {
    const clean = key.replace(/^[/\\]+/, '').replace(/\//g, '\\')
    const entry = await this.lookupEntry(`\\${clean}`) || await this.lookupEntry(clean)
    if (!entry) return null
    return await this.readRecordSlice(entry.offset, entry.nextOffset)
  }

  /** 前缀词头联想（仅读取命中的 1 个词头块，毫秒级响应） */
  async suggest(prefix: string, limit = 8): Promise<string[]> {
    const p = this.norm(prefix.trim())
    if (!p) return []
    await this.init()
    if (!this.keyBlocks.length) return []
    const idx = this.findKeyBlockIndex(p)
    const out: string[] = []
    for (let bi = idx; bi < Math.min(this.keyBlocks.length, idx + 2) && out.length < limit; bi++) {
      const entries = await this.readKeyBlock(bi)
      for (const e of entries) {
        if (e.norm.startsWith(p)) {
          out.push(e.key)
          if (out.length >= limit) break
        }
      }
    }
    return out
  }
}
