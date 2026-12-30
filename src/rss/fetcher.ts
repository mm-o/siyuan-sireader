import { forwardProxy } from '@/api'
import { extractArticleFromHtml, sanitizeArticleHtml } from './extractor'
import { discoverFeedsFromHtml, faviconForUrl, hashString, inferFeedViewType, parseFeed } from './parser'
import { rssStorage } from './storage'
import { READ_LATER_FEED_ID, type RssArticle, type RssFeed, type RssFetchMode, type RssViewType } from './types'

const DEFAULT_HEADERS = [
  { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 SiReader/1.0' },
  { Accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.9, */*;q=0.8' },
]

const getHeader = (headers: Record<string, any> | undefined, name: string): string => {
  if (!headers) return ''
  const target = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return Array.isArray(v) ? String(v[0] || '') : String(v || '')
  }
  return ''
}

export const normalizeInputUrl = (raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

export const fetchRemote = async (url: string, extraHeaders: Array<Record<string, string>> = [], timeout = 15000) => {
  const res = await forwardProxy(url, 'GET', '', [...DEFAULT_HEADERS, ...extraHeaders], timeout, 'text/plain')
  return {
    status: Number(res.status || 0),
    body: typeof res.body === 'string' ? res.body : String(res.body ?? ''),
    headers: (res.headers || {}) as Record<string, any>,
    etag: getHeader(res.headers as any, 'etag'),
    lastModified: getHeader(res.headers as any, 'last-modified'),
    contentType: getHeader(res.headers as any, 'content-type'),
  }
}

const buildArticles = (feedId: string, parsed: ReturnType<typeof parseFeed>): RssArticle[] => {
  const now = Date.now()
  return parsed.items.map(item => ({
    id: hashString(`${feedId}::${item.guid || item.url || item.title}`),
    feedId,
    guid: item.guid,
    url: item.url,
    title: item.title,
    author: item.author,
    summary: item.summary,
    cover: item.cover,
    publishedAt: item.publishedAt,
    fetchedAt: now,
    read: false,
    starred: false,
    enclosures: item.enclosures,
    images: item.images,
    videoUrl: item.videoUrl,
    feedContent: item.content,
  }))
}

/** 乐观添加订阅源：先立刻落盘占位并在左侧显示，随后由调用方触发后台拉取与自动发现 */
export const addFeedOptimistic = async (
  rawUrl: string,
  options: { group?: string; title?: string; viewType?: RssViewType; fetchMode?: RssFetchMode; contentSelector?: string } = {},
): Promise<RssFeed> => {
  const targetUrl = normalizeInputUrl(rawUrl)
  if (!targetUrl) throw new Error('Invalid URL')
  const host = (() => { try { return new URL(targetUrl).hostname } catch { return targetUrl } })()
  const feedId = hashString(targetUrl)
  const feed: RssFeed = {
    id: feedId,
    title: options.title?.trim() || host,
    url: targetUrl,
    siteUrl: '',
    description: '',
    icon: faviconForUrl(targetUrl),
    group: options.group?.trim() || '',
    viewType: options.viewType || 'article',
    fetchMode: options.fetchMode || 'auto',
    contentSelector: options.contentSelector?.trim() || '',
    lastError: '',
    createdAt: Date.now(),
  }
  await rssStorage.saveFeed(feed)
  return feed
}

/** 刷新单个订阅源（支持 ETag / Last-Modified 条件请求，并兼容首次添加时的博客主页自动发现） */
export const refreshFeed = async (feed: RssFeed): Promise<{ added: number; notModified?: boolean; error?: string }> => {
  try {
    const condHeaders: Array<Record<string, string>> = []
    if (feed.etag) condHeaders.push({ 'If-None-Match': feed.etag })
    if (feed.lastModified) condHeaders.push({ 'If-Modified-Since': feed.lastModified })

    let targetUrl = feed.url
    let res = await fetchRemote(targetUrl, condHeaders)
    if (res.status === 304) {
      await rssStorage.patchFeed(feed.id, { lastFetched: Date.now(), lastError: '' })
      return { added: 0, notModified: true }
    }
    if (res.status >= 400 || !res.body.trim()) throw new Error(`HTTP ${res.status || 'Error'}`)

    let parsed: ReturnType<typeof parseFeed>
    try {
      parsed = parseFeed(res.body, targetUrl)
    } catch {
      const discovered = discoverFeedsFromHtml(res.body, targetUrl)
      if (!discovered.length) throw new Error('No RSS/Atom feed found on this page')
      targetUrl = discovered[0].url
      res = await fetchRemote(targetUrl)
      if (res.status >= 400 || !res.body.trim()) throw new Error(`HTTP ${res.status || 'Error'}`)
      parsed = parseFeed(res.body, targetUrl)
    }

    const { added } = await rssStorage.mergeFeedItems(feed.id, buildArticles(feed.id, parsed))
    const isPlaceholderTitle = !feed.lastFetched && (() => { try { return feed.title === new URL(feed.url).hostname } catch { return false } })()
    await rssStorage.patchFeed(feed.id, {
      url: targetUrl,
      ...(isPlaceholderTitle && parsed.title ? { title: parsed.title } : {}),
      description: feed.description || parsed.description,
      etag: res.etag || feed.etag,
      lastModified: res.lastModified || feed.lastModified,
      lastFetched: Date.now(),
      lastError: '',
      icon: parsed.icon || feed.icon,
      siteUrl: parsed.siteUrl || feed.siteUrl,
      ...(!feed.lastFetched && feed.viewType === 'article' ? { viewType: inferFeedViewType(targetUrl, parsed.items) } : {}),
    })
    return { added }
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err)
    await rssStorage.patchFeed(feed.id, { lastFetched: Date.now(), lastError: message }).catch(() => {})
    return { added: 0, error: message }
  }
}

/** 抓取并抽取文章全文，同时冻结为本地静态快照 */
export const fetchAndFreezeArticle = async (
  article: RssArticle,
  options: { contentSelector?: string; force?: boolean; rawHtml?: string } = {},
): Promise<{ html: string; updated: RssArticle }> => {
  if (!options.force && !options.rawHtml && article.hasSnapshot) {
    const cached = await rssStorage.loadSnapshot(article.id)
    if (cached) return { html: cached, updated: article }
  }

  let html = ''
  let patch: Partial<RssArticle> = {}

  let sourceHtml = options.rawHtml || ''
  if (!sourceHtml && article.url) {
    const res = await fetchRemote(article.url, [], 20000)
    if (res.status >= 400 || !res.body.trim()) throw new Error(`HTTP ${res.status || 'Error'}`)
    sourceHtml = res.body
  }
  if (sourceHtml) {
    const extracted = extractArticleFromHtml(sourceHtml, article.url, { contentSelector: options.contentSelector })
    html = extracted.html
    patch = {
      hasSnapshot: true,
      ...(extracted.cover && !article.cover ? { cover: extracted.cover } : {}),
      ...(extracted.author && !article.author ? { author: extracted.author } : {}),
      ...(extracted.images.length ? { images: extracted.images } : {}),
    }
  }

  if (!html && article.feedContent) {
    html = sanitizeArticleHtml(article.feedContent, article.url).html
    patch.hasSnapshot = true
  }

  if (html) {
    await rssStorage.saveSnapshot(article.id, html)
    const updated = await rssStorage.patchArticle(article.feedId, article.id, patch) || { ...article, ...patch }
    return { html, updated }
  }

  return { html: '', updated: article }
}

/** 冻结当前 Feed 自带正文为静态快照（无需二次网络请求） */
export const freezeFeedContent = async (article: RssArticle): Promise<{ html: string; updated: RssArticle }> => {
  const sanitized = sanitizeArticleHtml(article.feedContent || `<p>${article.summary || ''}</p>`, article.url)
  await rssStorage.saveSnapshot(article.id, sanitized.html)
  const updated = await rssStorage.patchArticle(article.feedId, article.id, { hasSnapshot: true }) || { ...article, hasSnapshot: true }
  return { html: sanitized.html, updated }
}

/** 稍后读：抓取任意网页 URL，用 Defuddle 抽取正文并冻结快照保存 */
export const saveUrlToReadLater = async (rawUrl: string): Promise<RssArticle> => {
  const url = normalizeInputUrl(rawUrl)
  if (!url) throw new Error('Invalid URL')

  const res = await fetchRemote(url, [], 20000)
  if (res.status >= 400 || !res.body.trim()) throw new Error(`HTTP ${res.status || 'Error'}`)

  const extracted = extractArticleFromHtml(res.body, url)
  const id = hashString(`${READ_LATER_FEED_ID}::${url}`)
  const now = Date.now()
  const host = (() => { try { return new URL(url).hostname } catch { return '' } })()
  const parsedPub = extracted.published ? Date.parse(extracted.published) : NaN

  if (extracted.html) await rssStorage.saveSnapshot(id, extracted.html)

  const article: RssArticle = {
    id,
    feedId: READ_LATER_FEED_ID,
    guid: url,
    url,
    title: extracted.title || host || url,
    author: extracted.author || extracted.siteName || host,
    siteName: extracted.siteName || host,
    summary: extracted.description || '',
    cover: extracted.cover || '',
    publishedAt: Number.isFinite(parsedPub) ? parsedPub : now,
    fetchedAt: now,
    read: false,
    starred: false,
    readLater: true,
    hasSnapshot: Boolean(extracted.html),
    images: extracted.images,
  }

  await rssStorage.upsertArticle(article)
  return article
}
