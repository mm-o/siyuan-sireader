import type { HttpBook, HttpSourceConfig, HttpSourceExtension, HttpSourceHelpers, HttpSourceManager } from '@/online/HttpSources'
import type { OnlineBookImportInfo } from '@/bookshelf/useBookImport'
import { forwardProxy } from '@/api'

const GATEWAY_URL = 'https://i.weread.qq.com/api/agent/gateway'
const SKILL_VERSION = '1.0.3'

type WereadAgentResponse = Record<string, any>

const SOURCE: HttpSourceConfig = {
  id: 'weread-agent',
  name: '微信读书 Agent API',
  type: 'weread-agent',
  enabled: false,
  requiresAuth: true,
  url: 'https://weread.qq.com',
  filters: { extensions: [] },
}

const readUrlOf = (bookId: string) => bookId ? `https://weread.qq.com/web/reader/${encodeURIComponent(bookId)}` : ''
const detailUrlOf = (bookId: string) => bookId ? `https://weread.qq.com/web/bookDetail/${encodeURIComponent(bookId)}` : ''
const apiKeyOf = (source: HttpSourceConfig) =>
  source.auth?.password?.trim() || source.auth?.cookies?.trim() || ''

const md5 = (value: string) => {
  try {
    const crypto = (window as any).require?.('crypto')
    if (crypto?.createHash) return crypto.createHash('md5').update(value).digest('hex')
  } catch {}
  const bytes = new TextEncoder().encode(value), words: number[] = []
  for (let i = 0; i < bytes.length; i++) words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << ((i & 3) * 8))
  const bitLen = bytes.length * 8
  words[bytes.length >> 2] = (words[bytes.length >> 2] || 0) | (0x80 << ((bytes.length & 3) * 8))
  words[(((bytes.length + 8) >> 6) + 1) * 16 - 2] = bitLen
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476
  const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n))
  const add = (x: number, y: number) => (x + y) | 0
  const k = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000))
  const s = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
  for (let o = 0; o < words.length; o += 16) {
    let aa = a, bb = b, cc = c, dd = d
    for (let i = 0; i < 64; i++) {
      let f: number, g: number
      if (i < 16) { f = (bb & cc) | (~bb & dd); g = i } else if (i < 32) { f = (dd & bb) | (~dd & cc); g = (5 * i + 1) % 16 } else if (i < 48) { f = bb ^ cc ^ dd; g = (3 * i + 5) % 16 } else { f = cc ^ (bb | ~dd); g = (7 * i) % 16 }
      const t = dd; dd = cc; cc = bb
      bb = add(bb, rol(add(add(aa, f), add(k[i], words[o + g] || 0)), s[(i >> 4) * 4 + (i & 3)]))
      aa = t
    }
    a = add(a, aa); b = add(b, bb); c = add(c, cc); d = add(d, dd)
  }
  return [a, b, c, d].flatMap(x => [0, 8, 16, 24].map(n => ((x >>> n) & 255).toString(16).padStart(2, '0'))).join('')
}

const getFa = (bookId: string): [string, string[]] => {
  const id = String(bookId || '')
  if (/^\d*$/.test(id)) {
    const parts: string[] = []
    for (let index = 0; index < id.length; index += 9) {
      const part = id.slice(index, Math.min(index + 9, id.length))
      parts.push(parseInt(part, 10).toString(16))
    }
    return ['3', parts]
  }
  let encoded = ''
  for (let index = 0; index < id.length; index += 1) encoded += id.charCodeAt(index).toString(16)
  return ['4', [encoded]]
}

const pcHashOf = (bookId: string) => {
  const id = String(bookId || '')
  const digest = md5(id)
  if (!id || !digest) return ''
  const fa = getFa(id)
  let value = `${digest.slice(0, 3)}${fa[0]}2${digest.slice(-2)}`
  fa[1].forEach((part, index) => {
    const length = part.length.toString(16)
    value += `${length.length === 1 ? `0${length}` : length}${part}${index < fa[1].length - 1 ? 'g' : ''}`
  })
  if (value.length < 20) value += digest.slice(0, 20 - value.length)
  value += md5(value).slice(0, 3)
  return value
}
const pcReadUrlOf = (bookId: string) => {
  const hash = pcHashOf(bookId)
  return hash ? `https://weread.qq.com/web/reader/${hash}` : readUrlOf(bookId)
}
const pcChapterReadUrlOf = (bookId: string, chapterUid: string | number) => {
  const bookHash = pcHashOf(bookId)
  const chapterHash = pcHashOf(String(chapterUid || ''))
  return bookHash && chapterHash ? `https://weread.qq.com/web/reader/${bookHash}k${chapterHash}` : pcReadUrlOf(bookId)
}

/* all Agent calls run in the kernel plugin */
const nodePostJson = async (_url: string, _headers: Record<string, string>, _body: Record<string, unknown>): Promise<string> => {
  throw new Error('legacy direct transport disabled')
  /*
  const req = (window as any).require
  if (!req || redirects > 5) return Promise.reject(new Error('Node request unavailable'))
  const target = new URL(url)
  const client = req(target.protocol === 'http:' ? 'http' : 'https')
  const payload = JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const request = client.request(url, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Length': new TextEncoder().encode(payload).byteLength,
      },
    }, (response: any) => {
      const status = Number(response.statusCode || 0)
      const location = response.headers?.location
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        response.resume()
        nodePostJson(new URL(location, url).toString(), headers, body, redirects + 1).then(resolve, reject)
        return
      }
      const chunks: Uint8Array[] = []
      response.on('data', (chunk: Uint8Array) => chunks.push(chunk))
      response.on('end', () => {
        const size = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
        const buffer = new Uint8Array(size)
        let offset = 0
        chunks.forEach(chunk => {
          buffer.set(chunk, offset)
          offset += chunk.byteLength
        })
        resolve(new TextDecoder().decode(buffer))
      })
    })
    request.on('error', reject)
    request.setTimeout(15000, () => request.destroy(new Error('微信读书 API 请求超时')))
    request.write(payload)
    request.end()
  })*/
}
void nodePostJson

export const callWereadAgent = async (
  apiKey: string,
  apiName: string,
  params: Record<string, unknown> = {},
  helpers: Pick<HttpSourceHelpers, 'forwardProxy'>,
) => {
  if (!apiKey) throw new Error('请在来源管理里把微信读书 API Key 填到密码/API Key 输入框')
  const res = await helpers.forwardProxy(
    GATEWAY_URL,
    'POST',
    15000,
    [
      { name: 'Authorization', value: `Bearer ${apiKey}` },
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Accept', value: 'application/json' },
    ],
    JSON.stringify({ api_name: apiName, skill_version: SKILL_VERSION, ...params }),
    'application/json',
  )
  if (!res?.body) throw new Error('微信读书 Agent API 无响应')
  const data = JSON.parse(res.body) as WereadAgentResponse
  if (data.errcode && data.errcode !== 0) throw new Error(data.errmsg || `微信读书 Agent API 错误：${data.errcode}`)
  return data
}

export const callWereadAgentDirect = async (
  apiKey: string,
  apiName: string,
  params: Record<string, unknown> = {},
) => {
  if (!apiKey) throw new Error('请先填写微信读书 API Key')
  const requestBody = { api_name: apiName, skill_version: SKILL_VERSION, ...params }
  const requestHeaders = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const res = await forwardProxy(GATEWAY_URL, 'POST', JSON.stringify(requestBody), Object.entries(requestHeaders).map(([name, value]) => ({ name, value })), 15000, 'application/json')
  if (!res?.body) throw new Error('微信读书 Agent API 无响应')
  const data = JSON.parse(res.body) as WereadAgentResponse
  if (data.errcode && data.errcode !== 0) {
    const error = new Error(data.errmsg || `微信读书 Agent API 错误：${data.errcode}`) as Error & { status?: number; errcode?: number; errlog?: string }
    error.status = Number(res?.status || 0)
    error.errcode = Number(data.errcode)
    error.errlog = String(data.errlog || '')
    throw error
  }
  return data
}

export const testWereadAgentKey = async (apiKey: string) => {
  const data = await callWereadAgentDirect(apiKey, '/store/search', { keyword: '三体', scope: 10, count: 1 })
  const book = Array.isArray(data.results) ? data.results.flatMap((group: any) => group.books || [])[0] : data.books?.[0]
  return {
    ok: true,
    title: compact(book?.bookInfo?.title || book?.title || ''),
    bookId: compact(book?.bookInfo?.bookId || book?.bookId || ''),
  }
}

export const createWereadOnlineBookInfo = (book: any): OnlineBookImportInfo => {
  const info = book?.bookInfo || book?.book || book
  const bookId = wereadBookIdOf(book)
  const title = compact(info?.title || info?.name)
  return {
    url: pcReadUrlOf(bookId),
    readUrl: pcReadUrlOf(bookId),
    title,
    author: compact(info?.author || info?.authorName) || '未知作者',
    coverUrl: compact(info?.cover || info?.coverUrl),
    format: 'txt',
    intro: compact(info?.intro || info?.description || info?.bookIntro),
    language: 'zh',
    publisher: compact(info?.publisher),
    published: compact(info?.publishTime || info?.publishDate || info?.year),
    identifier: bookId,
    sourceName: SOURCE.name,
    tags: [SOURCE.name, info?.category, '在线阅读'].filter(Boolean),
  }
}

export const getWereadReadUrl = pcReadUrlOf
export const getWereadChapterReadUrl = pcChapterReadUrlOf
const compact = (value = '') => String(value || '').replace(/\s+/g, ' ').trim()
export const wereadBookIdOf = (book: any) => {
  const info = book?.bookInfo || book?.book || book?.albumInfo || book || {}
  return compact(info?.bookId || book?.bookId || book?.privateData?.bookId || info?.albumId || book?.albumId || book?.identifier)
}

export const toWereadHttpBook = (item: any, source: Pick<HttpSourceConfig, 'id' | 'name' | 'url'> = SOURCE): HttpBook | null => {
  const info = item?.bookInfo || item?.book || item
  const bookId = wereadBookIdOf(item)
  const title = compact(info?.title || info?.name)
  if (!bookId || !title) return null
  const rating = Number(info?.newRating || info?.rating || 0)
  const ratingText = rating ? `评分 ${(rating / 100).toFixed(1)}` : ''
  return {
    name: title,
    author: compact(info?.author || info?.authorName) || '未知作者',
    bookUrl: detailUrlOf(bookId),
    readUrl: pcReadUrlOf(bookId),
    canDownload: false,
    privateData: { bookId, searchIdx: item?.searchIdx, raw: item },
    coverUrl: compact(info?.cover),
    intro: compact(info?.intro || info?.description || info?.bookIntro),
    extension: 'WEB',
    language: 'zh',
    publisher: compact(info?.publisher),
    year: compact(info?.publishTime || info?.publishDate),
    identifier: bookId,
    pages: compact(info?.totalWords ? `${Math.round(Number(info.totalWords) / 10000)}万字` : ''),
    sourceName: source.name,
    sourceId: source.id,
    sourceUrl: source.url,
    kind: ['微信读书', ratingText, info?.newRatingDetail?.title].filter(Boolean).join(' / '),
  }
}

export const loadWereadHttpBookDetail = async (book: HttpBook, source?: Pick<HttpSourceConfig, 'id' | 'name' | 'url' | 'auth'> | null) => {
  const apiKey = source ? apiKeyOf(source as HttpSourceConfig) : ''
  const bookId = wereadBookIdOf(book)
  if (!apiKey || !bookId) return book
  const [infoRes, chapterRes, progressRes, markRes, bookmarkRes, mineRes, bestRes, publicRes] = await Promise.allSettled([
    callWereadAgentDirect(apiKey, '/book/info', { bookId }),
    callWereadAgentDirect(apiKey, '/book/chapterinfo', { bookId }),
    callWereadAgentDirect(apiKey, '/book/getprogress', { bookId }),
    callWereadAgentDirect(apiKey, '/book/bookmarklist', { bookId }),
    callWereadAgentDirect(apiKey, '/book/bookmarklist', { bookId, type: 0 }),
    callWereadAgentDirect(apiKey, '/review/list/mine', { bookid: bookId, count: 20 }),
    callWereadAgentDirect(apiKey, '/book/bestbookmarks', { bookId, chapterUid: 0 }),
    callWereadAgentDirect(apiKey, '/review/list', { bookId, count: 10 }),
  ])
  const info = infoRes.status === 'fulfilled' ? infoRes.value : {}
  const chapters = chapterRes.status === 'fulfilled' ? chapterRes.value?.chapters || [] : []
  const progress = progressRes.status === 'fulfilled' ? progressRes.value : {}
  const marks = markRes.status === 'fulfilled' ? markRes.value?.updated || [] : []
  const bookmarks = bookmarkRes.status === 'fulfilled' ? bookmarkRes.value?.updated || [] : []
  const mineReviews = mineRes.status === 'fulfilled' ? mineRes.value?.reviews || [] : []
  const best = bestRes.status === 'fulfilled' ? bestRes.value : {}
  const publicReviews = publicRes.status === 'fulfilled' ? publicRes.value?.reviews || [] : []
  const raw = book.privateData?.raw || book
  const detail = toWereadHttpBook({ ...raw, bookInfo: { ...(raw.bookInfo || {}), ...(info.bookInfo || info.book || info) } }, source || undefined) || book
  return {
    ...book,
    ...detail,
    intro: detail.intro || book.intro,
    privateData: {
      ...(book.privateData || {}),
      ...(detail.privateData || {}),
      detail: info,
      stats: {
        progress: Number(progress?.book?.progress || progress?.progress || 0),
        chapters: chapters.length,
        marks: marks.length,
        bookmarks: bookmarks.length,
        reviews: mineReviews.length + publicReviews.length,
        bestMarks: Number(best?.totalCount || best?.total || best?.items?.length || 0),
        readingTime: Number(progress?.book?.readingTime || 0),
      },
    },
  }
}

const parseSearchResults = (data: WereadAgentResponse, source: HttpSourceConfig) => {
  const rows: any[] = []
  if (Array.isArray(data.results)) {
    data.results.forEach(group => {
      if (Array.isArray(group?.books)) rows.push(...group.books)
      if (Array.isArray(group?.items)) rows.push(...group.items)
    })
  }
  if (Array.isArray(data.books)) rows.push(...data.books)
  if (Array.isArray(data.items)) rows.push(...data.items)

  const seen = new Set<string>()
  return rows
    .map(item => toWereadHttpBook(item, source))
    .filter((book): book is HttpBook => {
      const id = String(book?.privateData?.bookId || '')
      if (!book || !id || seen.has(id)) return false
      seen.add(id)
      return true
    })
    .slice(0, 20)
}

const extension: HttpSourceExtension = {
  sources: [SOURCE],
  async search(source, keyword, helpers) {
    const data = await callWereadAgent(apiKeyOf(source), '/store/search', {
      keyword,
      scope: 10,
      count: 20,
    }, helpers).catch(() => null)
    return data ? parseSearchResults(data, source) : []
  },
  getOnlineBookInfo(book: HttpBook): OnlineBookImportInfo {
    if (!book.readUrl) throw new Error('微信读书在线阅读地址为空')
    return {
      url: book.readUrl,
      title: book.name,
      author: book.author,
      coverUrl: book.coverUrl,
      format: 'txt',
      readUrl: book.readUrl,
      intro: book.intro,
      language: book.language,
      publisher: book.publisher,
      published: book.year,
      identifier: book.identifier,
      sourceName: book.sourceName,
      tags: [book.sourceName, '在线阅读'].filter(Boolean),
    }
  },
}

export const registerWereadAgentSources = (manager: HttpSourceManager) => manager.registerExtension(extension)

export interface WereadOverviewData {
  books: any[]
  meta: {
    shelf: number
    albums: number
    archive: number
    notes: number
    readTime: number
    readDays: number
    monthTime: number
    weekTime: number
    readBooks: number
    finishedBooks: number
    categories: Array<{ name: string; books: number; seconds: number }>
    longest: Array<{ name: string; seconds: number }>
  }
}

/** Fetch WeRead shelf + reading stats snapshot for the Overview page (returns null when unconfigured). */
export async function fetchWereadOverview(): Promise<WereadOverviewData | null> {
  const { httpSourceManager } = await import('@/online/HttpSources')
  await httpSourceManager.init()
  const src: any = httpSourceManager.getSource('weread-agent')
  const key = src?.auth?.password || src?.auth?.cookies || ''
  if (!key) return null

  const [shelfRes, nb, overall, month, week] = await Promise.allSettled([
    callWereadAgentDirect(key, '/shelf/sync', {}),
    callWereadAgentDirect(key, '/user/notebooks', { count: 50 }),
    callWereadAgentDirect(key, '/readdata/detail', { mode: 'overall' }),
    callWereadAgentDirect(key, '/readdata/detail', { mode: 'monthly' }),
    callWereadAgentDirect(key, '/readdata/detail', { mode: 'weekly' }),
  ])

  const meta: WereadOverviewData['meta'] = {
    shelf: 0, albums: 0, archive: 0, notes: 0,
    readTime: 0, readDays: 0, monthTime: 0, weekTime: 0,
    readBooks: 0, finishedBooks: 0, categories: [], longest: [],
  }
  let books: any[] = []

  if (shelfRes.status === 'fulfilled') {
    const d: any = shelfRes.value
    const raw = Array.isArray(d?.books) ? d.books : []
    books = raw.map((b: any, i: number) => ({
      url: `weread://${b.bookId || i}`,
      title: b.title || b.bookName || '',
      author: b.author || '',
      cover: b.cover || '',
      format: 'epub',
      path: '',
      size: 0,
      added: Number(b.updateTime || 0) * 1000,
      read: Number(b.readUpdateTime || 0) * 1000,
      status: Number(b.finishReading) === 1 ? 'finished' : 'reading',
      progress: 0,
      time: 0,
      tags: [],
      groups: [],
      meta: { source: 'weread' },
    }))
    meta.shelf = books.length
    meta.albums = Array.isArray(d?.albums) ? d.albums.length : 0
    meta.archive = Array.isArray(d?.archive) ? d.archive.length : 0
  }
  if (nb.status === 'fulfilled') {
    const n: any = nb.value
    meta.notes = Number(n?.totalNoteCount || n?.noteCount || 0) || (Array.isArray(n?.books) ? n.books.length : 0)
  }
  if (overall.status === 'fulfilled') {
    const o: any = overall.value
    meta.readTime = Number(o?.totalReadTime || 0)
    meta.readDays = Number(o?.readDays || 0)
    meta.readBooks = Number(o?.readBookCount || o?.readBooks || 0)
    meta.finishedBooks = Number(o?.finishBookCount || o?.finishBooks || 0)
    meta.categories = (Array.isArray(o?.preferCategory) ? o.preferCategory : [])
      .map((x: any) => ({ name: String(x?.categoryName || x?.name || ''), books: Number(x?.bookCount || 0), seconds: Number(x?.readTime || x?.time || 0) }))
      .filter((x: any) => x.name)
      .slice(0, 6)
    meta.longest = (Array.isArray(o?.readLongest) ? o.readLongest : [])
      .map((x: any) => ({ name: String(x?.title || x?.bookName || ''), seconds: Number(x?.readTime || x?.time || 0) }))
      .filter((x: any) => x.name)
      .slice(0, 5)
  }
  if (month.status === 'fulfilled') meta.monthTime = Number((month.value as any)?.totalReadTime || 0)
  if (week.status === 'fulfilled') meta.weekTime = Number((week.value as any)?.totalReadTime || 0)
  return { books, meta }
}
