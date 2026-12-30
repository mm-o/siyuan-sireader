import { bookRecordKey, removeManagedFileTransactionally, storageEngine, writeManagedFile, type BookRecord, type StorageKey } from '@/core/storage'
import type { Annotation } from '@/core/database'
import {
  MAX_ITEMS_PER_FEED,
  READ_LATER_FEED_ID,
  isArticleProtected,
  pruneFeedItems,
  rssArticleBookUrl,
  type RssArticle,
  type RssFeed,
  type RssFeedsStore,
  type RssItemsStore,
} from './types'

export { isArticleProtected, pruneFeedItems }

const FEEDS_KEY: StorageKey<RssFeedsStore> = {
  name: 'rss/feeds.json',
  defaultValue: () => ({ version: 1 as const, feeds: [], groups: [], updatedAt: 0 }),
}

const itemsKey = (feedId: string): StorageKey<RssItemsStore> => ({
  name: `rss/items/${feedId}.json`,
  defaultValue: () => ({ version: 1 as const, feedId, items: [], updatedAt: 0 }),
})

export const snapshotPath = (articleId: string) => `/public/siyuan-sireader/rss/snapshots/${articleId}.html`

export const emitRssUpdated = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('sireader:rss-updated'))
}

export const rssStorage = {
  async loadFeeds(): Promise<RssFeedsStore> {
    return await storageEngine.read(FEEDS_KEY)
  },

  async saveFeed(feed: RssFeed): Promise<RssFeedsStore> {
    const next = await storageEngine.mutate(FEEDS_KEY, 'rss:feed:upsert', store => {
      const idx = store.feeds.findIndex(f => f.id === feed.id || f.url === feed.url)
      const feeds = [...store.feeds]
      if (idx >= 0) feeds[idx] = { ...feeds[idx], ...feed }
      else feeds.push(feed)
      const groups = Array.from(new Set([...store.groups, ...(feed.group ? [feed.group] : [])]))
      return { ...store, feeds, groups, updatedAt: Date.now() }
    })
    emitRssUpdated()
    return next
  },

  async patchFeed(feedId: string, patch: Partial<RssFeed>): Promise<RssFeedsStore> {
    const next = await storageEngine.mutate(FEEDS_KEY, 'rss:feed:patch', store => {
      const feeds = store.feeds.map(f => f.id === feedId ? { ...f, ...patch } : f)
      const groups = Array.from(new Set([...store.groups, ...(patch.group ? [patch.group] : [])]))
      return { ...store, feeds, groups, updatedAt: Date.now() }
    })
    emitRssUpdated()
    return next
  },

  async removeFeed(feedId: string): Promise<void> {
    const items = await this.loadItems(feedId)
    await storageEngine.mutate(FEEDS_KEY, 'rss:feed:remove', store => ({
      ...store,
      feeds: store.feeds.filter(f => f.id !== feedId),
      updatedAt: Date.now(),
    }))
    await storageEngine.remove(itemsKey(feedId).name).catch(() => {})
    for (const item of items) {
      if (item.hasSnapshot && !isArticleProtected(item)) {
        await removeManagedFileTransactionally(snapshotPath(item.id)).catch(() => {})
      }
    }
    emitRssUpdated()
  },

  async loadItems(feedId: string): Promise<RssArticle[]> {
    const store = await storageEngine.read(itemsKey(feedId))
    return store.items || []
  },

  async loadAllItems(feedIds?: string[]): Promise<RssArticle[]> {
    const ids = feedIds
      ? Array.from(new Set([...feedIds, READ_LATER_FEED_ID]))
      : [...(await this.loadFeeds()).feeds.map(f => f.id), READ_LATER_FEED_ID]
    const lists = await Promise.all(ids.map(id => this.loadItems(id).catch(() => [])))
    return lists.flat().sort((a, b) => (b.publishedAt || b.fetchedAt) - (a.publishedAt || a.fetchedAt))
  },

  async findArticleById(articleId: string): Promise<RssArticle | null> {
    const all = await this.loadAllItems()
    return all.find(item => item.id === articleId) || null
  },

  async mergeFeedItems(feedId: string, incoming: RssArticle[], maxItems = MAX_ITEMS_PER_FEED): Promise<{ items: RssArticle[]; added: number }> {
    let added = 0
    let removedIds: string[] = []
    const store = await storageEngine.mutate(itemsKey(feedId), 'rss:items:merge', current => {
      const byGuid = new Map(current.items.map(item => [item.guid || item.url || item.id, item]))
      for (const next of incoming) {
        const key = next.guid || next.url || next.id
        const prev = byGuid.get(key)
        if (prev) {
          byGuid.set(key, {
            ...next,
            id: prev.id,
            read: prev.read,
            starred: prev.starred,
            readLater: prev.readLater,
            hasSnapshot: prev.hasSnapshot,
            bindDocId: prev.bindDocId,
            bindDocName: prev.bindDocName,
            annotationCount: prev.annotationCount,
            fetchedAt: prev.fetchedAt,
          })
        } else {
          byGuid.set(key, next)
          added++
        }
      }
      const pruned = pruneFeedItems(Array.from(byGuid.values()), maxItems)
      removedIds = pruned.removedIds
      return { version: 1 as const, feedId, items: pruned.kept, updatedAt: Date.now() }
    })
    for (const id of removedIds) {
      await removeManagedFileTransactionally(snapshotPath(id)).catch(() => {})
    }
    emitRssUpdated()
    return { items: store.items, added }
  },

  async upsertArticle(article: RssArticle): Promise<RssArticle> {
    const feedId = article.feedId || READ_LATER_FEED_ID
    await storageEngine.mutate(itemsKey(feedId), 'rss:item:upsert', current => {
      const idx = current.items.findIndex(item => item.id === article.id || (article.url && item.url === article.url))
      const items = [...current.items]
      if (idx >= 0) items[idx] = { ...items[idx], ...article, id: items[idx].id }
      else items.unshift(article)
      return { version: 1 as const, feedId, items, updatedAt: Date.now() }
    })
    emitRssUpdated()
    return article
  },

  async patchArticle(feedId: string, articleId: string, patch: Partial<RssArticle>): Promise<RssArticle | null> {
    const targetFeedId = feedId || READ_LATER_FEED_ID
    let updated: RssArticle | null = null
    await storageEngine.mutate(itemsKey(targetFeedId), 'rss:item:patch', current => {
      const items = current.items.map(item => {
        if (item.id !== articleId) return item
        updated = { ...item, ...patch }
        return updated
      })
      return { version: 1 as const, feedId: targetFeedId, items, updatedAt: Date.now() }
    })
    if (updated) emitRssUpdated()
    return updated
  },

  async removeArticle(feedId: string, articleId: string): Promise<void> {
    await storageEngine.mutate(itemsKey(feedId), 'rss:item:remove', current => ({
      version: 1 as const,
      feedId,
      items: current.items.filter(item => item.id !== articleId),
      updatedAt: Date.now(),
    }))
    await removeManagedFileTransactionally(snapshotPath(articleId)).catch(() => {})
    emitRssUpdated()
  },

  async markAllRead(feedId?: string): Promise<void> {
    const ids = feedId ? [feedId] : [...(await this.loadFeeds()).feeds.map(f => f.id), READ_LATER_FEED_ID]
    await Promise.all(ids.map(id =>
      storageEngine.mutate(itemsKey(id), 'rss:items:markAllRead', current => ({
        ...current,
        items: current.items.map(item => item.read ? item : { ...item, read: true }),
        updatedAt: Date.now(),
      })).catch(() => {}),
    ))
    emitRssUpdated()
  },

  async saveSnapshot(articleId: string, html: string): Promise<string> {
    const path = snapshotPath(articleId)
    await writeManagedFile(new Blob([html], { type: 'text/html;charset=utf-8' }), path, `${articleId}.html`)
    return path
  },

  async loadSnapshot(articleId: string): Promise<string | null> {
    try {
      const res = await fetch(snapshotPath(articleId))
      if (!res.ok) return null
      return await res.text()
    } catch {
      return null
    }
  },

  /** 删除单篇文章的本地快照文件并清除标记（保留文章、标注与文档绑定） */
  async deleteSnapshot(feedId: string, articleId: string): Promise<RssArticle | null> {
    await removeManagedFileTransactionally(snapshotPath(articleId)).catch(() => {})
    return await this.patchArticle(feedId, articleId, { hasSnapshot: false })
  },

  /** 独立读写单篇 RSS 文章的标注记录（复用 records/<hash>.json，不污染 bookshelf.json） */
  async loadAnnotations(articleId: string): Promise<Annotation[]> {
    const key = bookRecordKey(rssArticleBookUrl(articleId))
    const record = await storageEngine.read<BookRecord>(key)
    return Array.isArray(record?.annotations) ? record.annotations : []
  },

  async saveAnnotations(article: Pick<RssArticle, 'id' | 'title' | 'author' | 'url'>, annotations: Annotation[]): Promise<Annotation[]> {
    const bookUrl = rssArticleBookUrl(article.id)
    const key = bookRecordKey(bookUrl)
    await storageEngine.mutate<BookRecord>(key, 'rss:marks:save', current => ({
      version: 1 as const,
      book: {
        ...(current?.book || {}),
        url: bookUrl,
        title: article.title,
        author: article.author || '',
        format: 'rss',
        path: article.url || '',
      },
      annotations,
      updatedAt: Date.now(),
    }))
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('sireader:marks-updated'))
    return annotations
  },
}
