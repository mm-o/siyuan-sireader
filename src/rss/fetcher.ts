import { createDocWithMd, forwardProxy, lsNotebooks, setBlockAttrs } from '@/api'
import { settingsManager } from '@/composables/useSetting'
import { t } from '@/i18n'
import { ensureNoteDocument } from '@/marks/noteInsert'
import { extractArticleFromHtml, htmlToMarkdown, sanitizeArticleHtml } from './extractor'
import { discoverFeedsFromHtml, faviconForUrl, hashString, inferFeedViewType, parseFeed } from './parser'
import { rssStorage } from './storage'
import { AUTO_SNAPSHOT_LIMIT, READ_LATER_FEED_ID, resolveAutoSnapshotMode, rssArticleBookUrl, type RssArticle, type RssAutoSnapshotMode, type RssFeed, type RssFetchMode, type RssViewType } from './types'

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
  options: { group?: string; title?: string; viewType?: RssViewType; fetchMode?: RssFetchMode; contentSelector?: string; autoSnapshot?: RssAutoSnapshotMode | boolean } = {},
): Promise<RssFeed> => {
  const targetUrl = normalizeInputUrl(rawUrl)
  if (!targetUrl) throw new Error('Invalid URL')
  const host = (() => { try { return new URL(targetUrl).hostname } catch { return targetUrl } })()
  const feedId = hashString(targetUrl)
  const snapMode = resolveAutoSnapshotMode(options.autoSnapshot)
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
    ...(snapMode !== 'off' ? { autoSnapshot: snapMode } : {}),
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

    const { items, added } = await rssStorage.mergeFeedItems(feed.id, buildArticles(feed.id, parsed))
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
    const snapMode = resolveAutoSnapshotMode(feed.autoSnapshot)
    if (snapMode !== 'off') {
      const targets = snapMode === 'all' ? items : items.slice(0, AUTO_SNAPSHOT_LIMIT)
      void batchSnapshotArticles(targets, () => feed.contentSelector)
    }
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

const inflightSnapshots = new Set<string>()

/** 后台静默为单篇文章冻结本地快照（优先抓取原文全文，失败自动降级冻结 Feed 内容） */
export const backgroundSnapshotArticle = async (article: RssArticle, contentSelector?: string): Promise<RssArticle | null> => {
  if (article.hasSnapshot || inflightSnapshots.has(article.id)) return null
  inflightSnapshots.add(article.id)
  try {
    if (article.url) {
      try {
        const res = await fetchAndFreezeArticle(article, { contentSelector })
        if (res.html) return res.updated
      } catch {}
    }
    if (article.feedContent || article.summary) {
      const res = await freezeFeedContent(article)
      return res.updated
    }
    return null
  } catch {
    return null
  } finally {
    inflightSnapshots.delete(article.id)
  }
}

/** 批量串行生成本地快照（单源自动缓存与列表多选共用，温和防反爬） */
export const batchSnapshotArticles = async (
  items: RssArticle[],
  getSelector?: (item: RssArticle) => string | undefined,
  onUpdated?: (updated: RssArticle) => void,
): Promise<number> => {
  let count = 0
  for (const item of items) {
    if (item.hasSnapshot) continue
    const updated = await backgroundSnapshotArticle(item, getSelector?.(item))
    if (updated) {
      onUpdated?.(updated)
      count++
    }
  }
  return count
}

/** 批量删除本地快照（仅清理快照文件，保留文章与标注） */
export const batchDeleteSnapshots = async (
  items: RssArticle[],
  onUpdated?: (updated: RssArticle) => void,
): Promise<number> => {
  let count = 0
  for (const item of items) {
    if (!item.hasSnapshot) continue
    const updated = await rssStorage.deleteSnapshot(item.feedId, item.id)
    onUpdated?.(updated || { ...item, hasSnapshot: false })
    count++
  }
  return count
}

/** 批量导出文章为思源文档（跳过已绑定项） */
export const batchSaveArticlesToDocs = async (
  items: RssArticle[],
  getMeta: (item: RssArticle) => { feedTitle?: string; contentSelector?: string },
  onUpdated?: (updated: RssArticle) => void,
): Promise<{ imported: number; failed: number }> => {
  let imported = 0
  let failed = 0
  for (const item of items) {
    try {
      const res = await saveArticleToSiyuanDoc(item, getMeta(item))
      if (!res.skipped) {
        onUpdated?.(res.updated)
        imported++
      }
    } catch {
      failed++
    }
  }
  return { imported, failed }
}

const formatIsoDate = (ts?: number) => {
  if (!ts) return ''
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 统一导出单篇 RSS 文章到思源文档并绑定（单篇与批量多选共用） */
export const saveArticleToSiyuanDoc = async (
  article: RssArticle,
  options: { html?: string; feedTitle?: string; contentSelector?: string } = {},
): Promise<{ docId: string; docName: string; skipped?: boolean; updated: RssArticle }> => {
  if (article.bindDocId) {
    return { docId: article.bindDocId, docName: article.bindDocName || article.title, skipped: true, updated: article }
  }
  let current = article
  let html = options.html || ''
  if (!html && current.hasSnapshot) html = (await rssStorage.loadSnapshot(current.id)) || ''
  if (!html) {
    const snapped = await backgroundSnapshotArticle(current, options.contentSelector)
    if (snapped) current = snapped
    if (current.hasSnapshot) html = (await rssStorage.loadSnapshot(current.id)) || ''
  }
  if (!html) html = sanitizeArticleHtml(current.feedContent || `<p>${current.summary || ''}</p>`, current.url).html

  const settings = await settingsManager.get()
  const bookUrl = rssArticleBookUrl(current.id)
  const safeTitle = current.title.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'RSS Article'
  const bodyMd = htmlToMarkdown(html, current.url)
  const backlink = `sireader://open?url=${encodeURIComponent(bookUrl)}`
  const metaLines = [
    current.url ? `- **${t('rssOriginalLink', '原文链接')}**: [${current.url}](${current.url})` : '',
    options.feedTitle ? `- **${t('rssSource', '来源')}**: ${options.feedTitle}` : '',
    current.author ? `- **${t('author', '作者')}**: ${current.author}` : '',
    `- **${t('rssPublishedAt', '发布时间')}**: ${formatIsoDate(current.publishedAt)}`,
    `- **${t('rssOpenInSireader', '思阅回链')}**: [${t('rssBackToReader', '回到思阅阅读')}](${backlink})`,
  ].filter(Boolean).join('\n')
  const fullMd = `${metaLines}\n\n---\n\n${bodyMd}`

  let docId = ''
  if (settings.notebookId) {
    docId = await createDocWithMd(settings.notebookId, `/${safeTitle}`, fullMd)
  } else {
    const notebooks = (await lsNotebooks().catch(() => null))?.notebooks || []
    const nb = notebooks.find((n: any) => !n.closed)?.id
    if (nb) docId = await createDocWithMd(nb, `/${safeTitle}`, fullMd)
    else docId = await ensureNoteDocument(safeTitle, settings, bookUrl)
  }
  if (!docId) throw new Error('Failed to create document')
  await setBlockAttrs(docId, { 'custom-sireader-rss-url': current.url || bookUrl }).catch(() => {})
  const updated = await rssStorage.patchArticle(current.feedId, current.id, { bindDocId: docId, bindDocName: safeTitle })
    || { ...current, bindDocId: docId, bindDocName: safeTitle }
  return { docId, docName: safeTitle, updated }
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
