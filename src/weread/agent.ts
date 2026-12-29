import type { HttpBook, HttpSourceConfig, HttpSourceExtension, HttpSourceHelpers, HttpSourceManager } from '@/online/HttpSources'
import type { OnlineBookImportInfo } from '@/bookshelf/useBookImport'
import { forwardProxy } from '@/api'
import { t } from '@/i18n'

const GATEWAY_URL = 'https://i.weread.qq.com/api/agent/gateway'
const SKILL_VERSION = '1.0.6'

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
  const fromUrl = typeof book?.url === 'string' && book.url.startsWith('weread://') ? book.url.slice('weread://'.length) : ''
  return compact(info?.bookId || book?.bookId || book?.meta?.bookId || book?.privateData?.bookId || info?.albumId || book?.albumId || book?.identifier || fromUrl)
}

/** 通用分页拉取（支持 synckey / nextCursor / maxIdx） */
async function fetchWereadPaged(
  apiKey: string,
  apiName: string,
  baseParams: Record<string, unknown>,
  listKey: 'books' | 'reviews',
  idOf: (item: any, idx: number) => string,
  maxPages = 10,
) {
  const all: any[] = []
  const seen = new Set<string>()
  let last: any = {}
  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, unknown> = { ...baseParams }
    if (page > 0 && last?.synckey) params.synckey = last.synckey
    if (page > 0 && last?.nextCursor) params.cursor = last.nextCursor
    if (page > 0 && last?.maxIdx) params.maxIdx = last.maxIdx
    last = await callWereadAgentDirect(apiKey, apiName, params)
    let added = 0
    for (const item of Array.isArray(last?.[listKey]) ? last[listKey] : []) {
      const id = idOf(item, all.length)
      if (id && !seen.has(id)) { seen.add(id); all.push(item); added++ }
    }
    if (!last?.hasMore || added === 0 || (!last?.synckey && !last?.nextCursor && !last?.maxIdx)) break
  }
  return { ...last, [listKey]: all }
}

export const fetchAllWereadNotebooks = (apiKey: string, pageSize = 50) =>
  fetchWereadPaged(apiKey, '/user/notebooks', { count: pageSize }, 'books', item => wereadBookIdOf(item))

export const fetchAllWereadMineReviews = (apiKey: string, bookId: string, pageSize = 50) =>
  fetchWereadPaged(apiKey, '/review/list/mine', { bookid: bookId, count: pageSize }, 'reviews', (item, i) => String(item?.reviewId || item?.review?.reviewId || i))

/** 拉取章节划线热度（兼容 /book/underlines 与新版 /book/chapterunderlines） */
export async function fetchWereadChapterUnderlines(apiKey: string, bookId: string, chapterUid: number) {
  try {
    return await callWereadAgentDirect(apiKey, '/book/underlines', { bookId, chapterUid })
  } catch {
    return await callWereadAgentDirect(apiKey, '/book/chapterunderlines', { bookId, chapterUid })
  }
}

/** 统一将微信读书书籍加入本地书架并同步当前进度 */
export async function addWereadBookToLocal(book: any, progress = 0) {
  const { addOnlineBookToShelf } = await import('@/bookshelf/useBookImport')
  const { bookshelfManager } = await import('@/bookshelf/bookshelf')
  const info = createWereadOnlineBookInfo(book?.meta?.raw || { ...book, bookId: wereadBookIdOf(book) })
  await addOnlineBookToShelf(info)
  const pct = Number(progress || book?.progress || 0)
  if (pct > 0) await bookshelfManager.updateProgress(info.url, pct)
  window.dispatchEvent(new CustomEvent('sireader:bookshelf-updated'))
  return info
}

/** 统一打开微信读书书籍：支持整书或指定章节/划线 URL，自动挂接 Agent API 上下文（目录/划线/进度） */
export async function openWereadBook(book: any, rawApiKey?: string, targetUrl?: string) {
  const bookId = wereadBookIdOf(book)
  const url = targetUrl || pcReadUrlOf(bookId)
  if (!url) return false
  const apiKey = (rawApiKey || '').trim() || await getWereadApiKey()
  const { createWereadReaderContext } = await import('./context')
  const context = apiKey ? createWereadReaderContext({ book: { ...(book?.bookInfo || book?.book || book), bookId }, apiKey }) : undefined
  const title = compact(book?.bookInfo?.title || book?.book?.title || book?.title || book?.name) || '微信读书'
  window.dispatchEvent(new CustomEvent('sireader:open-online-reader', { detail: { title, url, context } }))
  if (targetUrl) window.dispatchEvent(new CustomEvent('sireader:goto', { detail: { cfi: targetUrl } }))
  return true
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
  notebooks: any[]
  recommends: any[]
  archives: Array<{ id: string; name: string; count: number }>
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

export async function getWereadApiKey(): Promise<string> {
  const { httpSourceManager } = await import('@/online/HttpSources')
  await httpSourceManager.init()
  const src: any = httpSourceManager.getSource(SOURCE.id)
  return src?.auth?.password?.trim() || src?.auth?.cookies?.trim() || ''
}

export async function saveWereadApiKey(apiKey: string) {
  const value = apiKey.trim()
  if (!value) throw new Error(t('wereadEnterApiKey', '请填写微信读书 API Key'))
  if (/^Bearer\s+/i.test(value) || /^Authorization\s*:/i.test(value)) throw new Error(t('wereadApiKeyNoBearer', '只需要填写 wrk- 开头的 Key，不要带 Bearer 或请求头名称'))
  if (value.includes('*')) throw new Error(t('wereadApiKeyMasked', '这个 Key 仍包含星号，可能复制的是页面展示的打码值'))
  if (!/^wrk-[A-Za-z0-9_-]{12,}$/.test(value)) throw new Error(t('wereadApiKeyInvalidFormat', 'Key 格式看起来不对，应为 wrk- 开头的一长串字符'))
  await testWereadAgentKey(value)
  const { httpSourceManager } = await import('@/online/HttpSources')
  await httpSourceManager.init()
  const src: any = httpSourceManager.getSource(SOURCE.id)
  if (!src) throw new Error(t('wereadSourceNotRegistered', '微信读书来源未注册'))
  await httpSourceManager.updateSource(SOURCE.id, { enabled: true, auth: { ...(src.auth || {}), password: value, cookies: value } })
  return value
}

/** 书架列表用轻量缩略图（将微信读书 t6/t7/t9 大图降为 s_ 缩略图，单张体积减小约 80-90%） */
const wereadThumbCover = (url: string) => url ? url.replace(/\/t[6-9]_/i, '/s_') : ''

export const toWereadOverviewBook = (raw: any, extra: { progress?: number; noteCount?: number; groups?: string[] } = {}) => {
  const info = raw?.bookInfo || raw?.book || raw || {}
  const bookId = wereadBookIdOf(raw)
  const finished = Number(raw?.finishReading ?? info?.finishReading) === 1
  const progress = finished ? 100 : Math.max(Number(raw?.readingProgress || raw?.progress || info?.progress || 0), extra.progress || 0)
  const noteCount = Number(extra.noteCount ?? ((Number(raw?.noteCount || 0) + Number(raw?.reviewCount || 0) + Number(raw?.bookmarkCount || 0)) || 0))
  const rating = Number(info?.newRating || info?.rating || 0)
  const tags = [info?.category, info?.newRatingDetail?.title, raw?.isTop && '置顶', raw?.secret && '私密'].filter(Boolean).map(String)
  return {
    url: `weread://${bookId}`,
    title: compact(info?.title || info?.name || raw?.title || raw?.bookName) || '未命名',
    author: compact(info?.author || info?.authorName || raw?.author) || '未知作者',
    cover: wereadThumbCover(compact(info?.cover || info?.coverUrl || raw?.cover)),
    format: 'epub',
    path: '',
    size: 0,
    added: Number(info?.updateTime || raw?.updateTime || 0) * 1000,
    read: Number(raw?.readUpdateTime || info?.readUpdateTime || 0) * 1000,
    status: finished ? 'finished' : progress > 0 ? 'reading' : 'unread',
    progress,
    time: 0,
    rating: rating ? Math.min(5, Math.max(1, Math.round(rating / 200))) : 0,
    annotationCount: noteCount,
    tags,
    groups: extra.groups || [],
    meta: { source: 'weread', bookId, raw },
  }
}

export async function searchWereadBooks(keyword: string) {
  const q = keyword.trim()
  if (!q) return []
  const key = await getWereadApiKey()
  if (!key) throw new Error(t('wereadConfigApiKeyFirst', '请先配置微信读书 API Key'))
  const data = await callWereadAgentDirect(key, '/store/search', { keyword: q, scope: 10, count: 20 })
  const rows: any[] = []
  if (Array.isArray(data?.results)) {
    for (const g of data.results) {
      if (Array.isArray(g?.books)) rows.push(...g.books)
      if (Array.isArray(g?.items)) rows.push(...g.items)
    }
  }
  if (Array.isArray(data?.books)) rows.push(...data.books)
  const seen = new Set<string>()
  return rows.map(item => toWereadOverviewBook(item)).filter(b => {
    const id = b.meta.bookId
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/** Fetch WeRead shelf + notebooks + recommends + reading stats snapshot for the Overview page (returns null when unconfigured). */
export async function fetchWereadOverview(): Promise<WereadOverviewData | null> {
  const key = await getWereadApiKey()
  if (!key) return null

  const [shelfRes, nb, rec, overall, month, week] = await Promise.allSettled([
    callWereadAgentDirect(key, '/shelf/sync', {}),
    fetchAllWereadNotebooks(key, 50),
    callWereadAgentDirect(key, '/book/recommend', { count: 18 }),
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
  let notebooks: any[] = []
  let recommends: any[] = []
  const archives: Array<{ id: string; name: string; count: number }> = []

  const nbMap = new Map<string, { progress: number; notes: number }>()
  if (nb.status === 'fulfilled') {
    const n: any = nb.value
    meta.notes = Number(n?.totalNoteCount || n?.noteCount || 0) || (Array.isArray(n?.books) ? n.books.length : 0)
    if (Array.isArray(n?.books)) {
      for (const item of n.books) {
        const id = wereadBookIdOf(item)
        const progress = Number(item?.readingProgress || item?.progress || 0)
        const notes = Number(item?.noteCount || 0) + Number(item?.reviewCount || 0) + Number(item?.bookmarkCount || 0)
        if (id) nbMap.set(id, { progress, notes })
      }
      notebooks = n.books.map((item: any) => toWereadOverviewBook(item))
    }
  }

  if (shelfRes.status === 'fulfilled') {
    const d: any = shelfRes.value
    const rawBooks = [...(Array.isArray(d?.books) ? d.books : []), ...(d?.mp?.book ? [d.mp.book] : [])]
    const rawArchives = Array.isArray(d?.archive) ? d.archive : []
    const bookGroupMap = new Map<string, string[]>()
    for (const a of rawArchives) {
      const gid = `wr-archive:${a.archiveId || a.name || archives.length}`
      const ids = new Set([...(a.bookIds || a.bookIdList || []), ...(a.books || []).map((x: any) => (typeof x === 'string' ? x : wereadBookIdOf(x)))].map(String))
      let count = 0
      for (const id of ids) {
        if (!id) continue
        const list = bookGroupMap.get(id) || []
        list.push(gid)
        bookGroupMap.set(id, list)
        count++
      }
      if (count) archives.push({ id: gid, name: String(a.name || a.title || '未命名分组'), count })
    }
    books = rawBooks.map((b: any) => {
      const id = wereadBookIdOf(b)
      const nbInfo = nbMap.get(id)
      return toWereadOverviewBook(b, { progress: nbInfo?.progress, noteCount: nbInfo?.notes, groups: bookGroupMap.get(id) || [] })
    })
    meta.shelf = books.length
    meta.albums = Array.isArray(d?.albums) ? d.albums.length : 0
    meta.archive = rawArchives.length
  }
  if (rec.status === 'fulfilled') {
    const r: any = rec.value
    recommends = (Array.isArray(r?.books) ? r.books : []).map((item: any) => toWereadOverviewBook(item))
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
  return { books, notebooks, recommends, archives, meta }
}
