export type RssViewType = 'article' | 'media' | 'video' | 'social'
export type RssFetchMode = 'auto' | 'feed' | 'fulltext' | 'web'
export type RssAutoSnapshotMode = 'off' | 'recent' | 'all'
export type RssSmartView = 'all' | 'today' | 'unread' | 'starred' | 'annotated' | 'readLater' | 'cached'

export const READ_LATER_FEED_ID = '__read_later__'
export const RSS_BOOK_PREFIX = 'rss://'
export const MAX_ITEMS_PER_FEED = 200
export const AUTO_SNAPSHOT_LIMIT = 10

export interface RssEnclosure {
  url: string
  type: string
  length?: number
}

export interface RssFeed {
  id: string
  title: string
  url: string
  siteUrl?: string
  description?: string
  icon?: string
  group?: string
  viewType: RssViewType
  fetchMode: RssFetchMode
  contentSelector?: string
  autoSnapshot?: RssAutoSnapshotMode | boolean
  etag?: string
  lastModified?: string
  lastFetched?: number
  lastError?: string
  createdAt: number
}

export interface RssArticle {
  id: string
  feedId: string
  guid: string
  url: string
  title: string
  author?: string
  summary?: string
  cover?: string
  publishedAt: number
  fetchedAt: number
  read: boolean
  starred: boolean
  readLater?: boolean
  hasSnapshot?: boolean
  bindDocId?: string
  bindDocName?: string
  annotationCount?: number
  enclosures?: RssEnclosure[]
  images?: string[]
  videoUrl?: string
  /** Feed 内自带的原始正文 HTML（未冻结快照前的快速渲染来源） */
  feedContent?: string
  /** 仅用于展示的来源名称（如稍后读页面的站点域名） */
  siteName?: string
}

export interface RssTextAnchor {
  exact: string
  prefix: string
  suffix: string
  startOffset: number
  endOffset: number
  textLength: number
}

export interface RssFeedsStore {
  version: 1
  feeds: RssFeed[]
  groups: string[]
  updatedAt: number
}

export interface RssItemsStore {
  version: 1
  feedId: string
  items: RssArticle[]
  updatedAt: number
}

export interface ParsedFeed {
  title: string
  siteUrl: string
  description: string
  icon: string
  items: Array<{
    guid: string
    url: string
    title: string
    author: string
    summary: string
    content: string
    cover: string
    publishedAt: number
    enclosures: RssEnclosure[]
    images: string[]
    videoUrl: string
  }>
}

export interface OpmlOutline {
  title: string
  xmlUrl: string
  htmlUrl?: string
  group?: string
}

export const rssArticleBookUrl = (articleId: string) => `${RSS_BOOK_PREFIX}${articleId}`
export const parseRssArticleId = (bookUrl = '') =>
  bookUrl.startsWith(RSS_BOOK_PREFIX) ? bookUrl.slice(RSS_BOOK_PREFIX.length) : ''

/** 兼容旧版 boolean 与新版 off / recent / all 自动快照配置 */
export const resolveAutoSnapshotMode = (v?: RssAutoSnapshotMode | boolean): RssAutoSnapshotMode =>
  v === 'all' ? 'all' : (v === true || v === 'recent' ? 'recent' : 'off')

/** 受保护的文章（星标 / 稍后读 / 已绑定思源文档 / 有标注）永不自动清理 */
export const isArticleProtected = (item: Pick<RssArticle, 'starred' | 'readLater' | 'bindDocId' | 'annotationCount'>) =>
  Boolean(item.starred || item.readLater || item.bindDocId || (item.annotationCount || 0) > 0)

/** 裁剪超出上限的旧条目，受保护条目永远保留，返回被移除条目的 ID */
export const pruneFeedItems = (items: RssArticle[], maxItems = MAX_ITEMS_PER_FEED): { kept: RssArticle[]; removedIds: string[] } => {
  const sorted = [...items].sort((a, b) => (b.publishedAt || b.fetchedAt) - (a.publishedAt || a.fetchedAt))
  if (sorted.length <= maxItems) return { kept: sorted, removedIds: [] }
  const kept: RssArticle[] = []
  const removedIds: string[] = []
  let unprotectedCount = 0
  for (const item of sorted) {
    if (isArticleProtected(item)) {
      kept.push(item)
    } else if (unprotectedCount < maxItems) {
      kept.push(item)
      unprotectedCount++
    } else {
      removedIds.push(item.id)
    }
  }
  return { kept, removedIds }
}
