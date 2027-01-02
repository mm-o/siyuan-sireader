import * as api from '@/api'
import { isZhLocale } from '@/i18n'
import { getDefaultWereadExportTemplate, WEREAD_KEY_ALIASES, type ReaderSettings } from '@/composables/useSetting'
import { ensureNoteDocument } from '@/marks/noteInsert'
import { imageSrcToMarkdown } from '@/marks/copy'
import { callWereadAgentDirect, fetchAllWereadMineReviews, getWereadChapterReadUrl, getWereadReadUrl, wereadBookIdOf } from './agent'

const BLOCK_ATTR = 'custom-sireader-weread-sync'
const HASH_ATTR = 'custom-sireader-weread-hash'
const coverCache = new Map<string, Promise<string>>()
const text = (value: unknown) => String(value ?? '').replace(/\r?\n/g, ' ').trim()
const escapeMarkdown = (value: unknown) => text(value).replace(/[\\`*_{}[\]()#+.!|>~-]/g, '\\$&')
const reviewOf = (item: any) => item?.review?.review || item?.review || item
const itemId = (item: any) => { const value = reviewOf(item); return text(item?.bookmarkId || item?.reviewId || item?.id || value?.reviewId || item?.range || `${value?.chapterUid || value?.chapterId || ''}:${value?.markText || value?.text || value?.content || ''}`) || JSON.stringify(item) }
const unique = <T>(items: T[], key: (item: T) => string) => [...new Map(items.map(item => [key(item), item])).values()]
const arrayOf = (value: any, ...keys: string[]) => {
  if (Array.isArray(value)) return value
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key]
  return []
}
const rangeStart = (value: unknown) => {
  const n = Number.parseInt(String(value ?? '').split('-')[0], 10)
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
}
const formatDuration = (seconds: number, zh = isZhLocale()) => {
  const value = Number(seconds || 0)
  if (!value) return ''
  if (value < 60) return zh ? `${value} 秒` : `${value}s`
  if (value < 3600) return zh ? `${Math.round(value / 60)} 分钟` : `${Math.round(value / 60)}m`
  return zh ? `${Math.round(value / 360) / 10} 小时` : `${Math.round(value / 360) / 10}h`
}
const simpleHash = (input: string) => {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) { h ^= input.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0).toString(36)
}
const chapterTitle = (chapters: any[], uid: unknown) => text(chapters.find(item => String(item?.chapterUid || item?.chapterId || item?.uid) === String(uid))?.title) || `章节 ${uid || ''}`
const sortHighlights = (highlights: any[], chapters: any[]) => {
  const order = new Map(chapters.map((item, index) => [String(item?.chapterUid || item?.chapterId || item?.uid), index]))
  return highlights.map((item, index) => ({
    item, index,
    order: order.get(String(item?.chapterUid || item?.chapterId || item?.uid)) ?? Infinity,
    offset: rangeStart(item?.range),
  })).sort((a, b) => a.order - b.order || a.offset - b.offset || a.index - b.index).map(({ item }) => item)
}
const resultIds = (result: any) => (Array.isArray(result) ? result : [result]).flatMap(item => item?.doOperations || item || []).map((item: any) => item?.id).filter(Boolean)
const coverMarkdown = (url: string, bookId: string) => {
  if (!url) return Promise.resolve('')
  const cacheKey = `${bookId}:${url}`
  const cached = coverCache.get(cacheKey)
  if (cached) return cached
  const task = imageSrcToMarkdown(url, `weread-${bookId}`).catch(() => '')
  coverCache.set(cacheKey, task)
  return task
}

const load = async (apiKey: string, bookId: string) => {
  const requests: Array<[string, Promise<any>]> = [
    ['info', callWereadAgentDirect(apiKey, '/book/info', { bookId })],
    ['chapters', callWereadAgentDirect(apiKey, '/book/chapterinfo', { bookId })],
    ['progress', callWereadAgentDirect(apiKey, '/book/getprogress', { bookId })],
    ['highlights', callWereadAgentDirect(apiKey, '/book/bookmarklist', { bookId })],
    ['bookmarks', callWereadAgentDirect(apiKey, '/book/bookmarklist', { bookId, type: 0 })],
    ['mineReviews', fetchAllWereadMineReviews(apiKey, bookId, 50)],
    ['publicReviews', callWereadAgentDirect(apiKey, '/review/list', { bookId, count: 50 })],
  ]
  const responses = await Promise.allSettled(requests.map(([, request]) => request))
  const data = Object.fromEntries(requests.map(([key], index) => [key, responses[index].status === 'fulfilled' ? responses[index].value : {}]))
  return {
    info: data.info?.bookInfo || data.info?.book || data.info || {},
    progress: data.progress?.book || data.progress || {},
    chapters: arrayOf(data.chapters, 'chapters'),
    highlights: unique(arrayOf(data.highlights, 'updated', 'items'), itemId),
    bookmarks: unique(arrayOf(data.bookmarks, 'updated', 'items'), itemId),
    reviews: unique(arrayOf(data.mineReviews, 'reviews', 'items'), itemId),
    publicReviews: unique(arrayOf(data.publicReviews, 'reviews', 'items'), itemId),
  }
}

const render = async (book: any, data: Awaited<ReturnType<typeof load>>, template = getDefaultWereadExportTemplate()) => {
  const zh = isZhLocale(), emptyText = zh ? '暂无内容' : 'No content'
  const bookId = wereadBookIdOf(book) || text(data.info.bookId)
  const title = text(data.info.title || book?.title || book?.name) || (zh ? '微信读书' : 'WeRead')
  const coverUrl = text(data.info.cover || data.info.coverUrl || book?.coverUrl || book?.cover)
  const cover = await coverMarkdown(coverUrl, bookId)
  const chapterMarkdown = data.chapters.map((item: any) => {
    const chapterId = item.chapterUid || item.chapterId || item.uid
    const chapter = escapeMarkdown(item.title || (zh ? '未命名章节' : 'Untitled Chapter'))
    return `- [${chapter}](${getWereadChapterReadUrl(bookId, chapterId)})`
  }).join('\n') || emptyText
  const markLink = (item: any, value: string) => {
    const chapterId = item.chapterUid || item.chapterId || item.uid
    const link = chapterId ? getWereadChapterReadUrl(bookId, chapterId) : getWereadReadUrl(bookId)
    return `- [${value}](${link})`
  }
  const reviewLine = (item: any, indent = '  - ') => {
    const review = reviewOf(item)
    const content = escapeMarkdown(review.abstract || review.content || review.text || review.review?.content)
    const stats = [[review.likesCount ?? review.likeCount, zh ? '赞' : ' likes'], [review.commentsCount ?? review.commentCount, zh ? '评' : ' comments']].filter(([value]) => value != null && value !== '').map(([value, label]) => `${value}${label}`).join(' · ')
    return zh ? `${indent}想法：${content}${stats ? `（${stats}）` : ''}` : `${indent}Note: ${content}${stats ? ` (${stats})` : ''}`
  }
  const reviewMatches = (review: any, highlight: any) => {
    const item = reviewOf(review)
    return !!item.range && !!highlight.range && String(item.range) === String(highlight.range)
  }
  const highlightWithReviews = sortHighlights(data.highlights, data.chapters).map(item => [
    markLink(item, escapeMarkdown(item.markText || item.text || item.content)),
    ...data.reviews.filter(review => reviewMatches(review, item)).map(review => reviewLine(review)),
  ].join('\n')).join('\n') || emptyText
  const looseReviews = data.reviews.filter(review => !data.highlights.some(item => reviewMatches(review, item)))
  const progressVal = Number(data.progress?.progress || book?.readingProgress || book?.progress || 0)
  const values: Record<string, string> = {
    书名: escapeMarkdown(title), 封面: cover, 作者: escapeMarkdown(data.info.author || data.info.authorName || (zh ? '未知作者' : 'Unknown Author')),
    链接: `[${zh ? '打开微信读书' : 'Open in WeRead'}](${getWereadReadUrl(bookId)})`, 详情链接: `[${zh ? '打开书籍详情' : 'Open Book Details'}](https://weread.qq.com/web/bookDetail/${encodeURIComponent(bookId)})`,
    bookId: escapeMarkdown(bookId), ISBN: escapeMarkdown(data.info.isbn || data.info.ISBN),
    出版社: escapeMarkdown(data.info.publisher), 分类: escapeMarkdown(data.info.category),
    出版时间: escapeMarkdown(data.info.publishTime || data.info.publishDate), 字数: escapeMarkdown(data.info.totalWords),
    阅读人数: escapeMarkdown(data.info.readingCount), 评分: escapeMarkdown(data.info.newRating || data.info.rating),
    进度: progressVal ? `${progressVal}%` : '', 阅读时长: formatDuration(Number(data.progress?.readingTime || 0), zh),
    简介: escapeMarkdown(data.info.intro || data.info.description) || (zh ? '暂无简介' : 'No description'),
    目录: chapterMarkdown, 划线: highlightWithReviews, 划线与想法: highlightWithReviews,
    书签: data.bookmarks.map(item => markLink(item, escapeMarkdown(item.title || item.chapterTitle || chapterTitle(data.chapters, item.chapterUid)))).join('\n') || emptyText,
    想法: looseReviews.map(item => reviewLine(item, '- ')).join('\n') || emptyText,
    公开想法: data.publicReviews.map(item => reviewLine(item, '- ')).join('\n') || emptyText,
  }
  return String(template || getDefaultWereadExportTemplate()).replace(/{{\s*([^}]+?)\s*}}/g, (_, key) => values[WEREAD_KEY_ALIASES[key] || key] ?? '')
}

export const syncWereadBook = async (book: any, apiKey: string, settings: ReaderSettings, parentID?: string, options?: { force?: boolean }) => {
  const bookId = wereadBookIdOf(book)
  if (!bookId) throw new Error('缺少微信读书 bookId')
  const data = await load(apiKey, bookId)
  const title = text(data.info.title || book?.title || book?.name) || '微信读书'
  const docId = await ensureNoteDocument(title, settings, `weread:book:${bookId}`, parentID || settings.parentDoc?.id)
  const children = await api.getChildBlocks(docId).catch(() => [])
  const existing = await Promise.all(children.map(async child => [child.id, await api.getBlockAttrs(child.id).catch(() => ({}))] as const))
  const syncedBlocks = existing.filter(([, attrs]) => attrs[BLOCK_ATTR] === bookId)
  const content = await render(book, data, settings.wereadExportTemplate)
  const hash = simpleHash(content)
  if (!options?.force && syncedBlocks.length && syncedBlocks[0][1]?.[HASH_ATTR] === hash) {
    return { bookId, docId, title, skipped: true, counts: { chapters: data.chapters.length, highlights: data.highlights.length, bookmarks: data.bookmarks.length, reviews: data.reviews.length } }
  }
  // 先在原位插入新同步块并逐块打标，再清理旧同步块：既防多块重复堆积，也保留用户手写笔记块
  const anchorId = syncedBlocks[syncedBlocks.length - 1]?.[0]
  const res = anchorId
    ? await api.insertBlock('markdown', content, undefined, anchorId, undefined)
    : await api.appendBlock('markdown', content, docId)
  const newIds = resultIds(res)
  await Promise.all(newIds.map((id, idx) => api.setBlockAttrs(id, idx === 0 ? { [BLOCK_ATTR]: bookId, [HASH_ATTR]: hash } : { [BLOCK_ATTR]: bookId })))
  for (const [oldId] of syncedBlocks) await api.deleteBlock(oldId).catch(() => {})
  return { bookId, docId, title, skipped: false, counts: { chapters: data.chapters.length, highlights: data.highlights.length, bookmarks: data.bookmarks.length, reviews: data.reviews.length } }
}

export const syncWereadBooks = async (
  books: any[],
  apiKey: string,
  settings: ReaderSettings,
  parentID?: string,
  onProgress?: (done: number, total: number, title: string) => void,
) => {
  const results: any[] = []
  for (let i = 0; i < books.length; i++) {
    const book = books[i]
    const title = text(book?.bookInfo?.title || book?.book?.title || book?.title || book?.name) || wereadBookIdOf(book)
    onProgress?.(i, books.length, title)
    try { results.push({ ok: true, ...(await syncWereadBook(book, apiKey, settings, parentID)) }) }
    catch (error) { results.push({ ok: false, bookId: wereadBookIdOf(book), error: error instanceof Error ? error.message : String(error) }) }
  }
  onProgress?.(books.length, books.length, '')
  return results
}
