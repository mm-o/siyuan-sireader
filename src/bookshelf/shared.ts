import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { bookshelfManager, type Book, type GroupConfig } from './bookshelf'

/** Shared bookshelf presentation & query helpers used by both sidebar Bookshelf and full-page Overview. */

export const getBookCoverUrl = (book: Book | string) => bookshelfManager.getCoverUrl(book)

export const formatBookProgress = (book: Book) =>
  book.status === 'finished' ? '100%' : book.progress ? `${Math.round(book.progress)}%` : ''

/** Multi-token case-insensitive match across book title, author, tags, groups, path, and metadata. */
export const matchBookQuery = (book: Book, keyword: string, groups: readonly GroupConfig[] = []): boolean => {
  const tokens = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return true
  const groupNames = (book.groups || []).map(id => groups.find(g => g.id === id)?.name || '')
  const meta = Object.values((book as any).meta || {}).filter(value => typeof value === 'string')
  const haystack = [
    book.title,
    book.author || '',
    book.path || '',
    book.url || '',
    book.status || '',
    (book as any).format || '',
    ...(book.tags || []),
    ...groupNames,
    ...meta,
  ].join('\n').toLowerCase()
  return tokens.every(token => haystack.includes(token))
}

export const pad = (n: number) => String(n).padStart(2, '0')
export const hueOf = (title = '') => {
  let hash = 0
  for (let i = 0; i < title.length; i++) hash = title.charCodeAt(i) + ((hash << 5) - hash)
  return Math.abs(hash) % 360
}
export const localDateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export type DailyReadingMap = Record<string, { total: number; books: Array<{ url: string; duration: number }> }>

/** Compute month total, 7-day total, active reading streak, and daily average seconds. */
export const computeReadingSummary = (daily: DailyReadingMap) => {
  const now = new Date()
  const monthPrefix = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
  const monthSeconds = Object.entries(daily)
    .filter(([k]) => k.startsWith(monthPrefix))
    .reduce((sum, [, v]) => sum + (v.total || 0), 0)

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  let weekSeconds = 0
  for (let i = 0; i < 7; i++) {
    weekSeconds += daily[localDateKey(new Date(today.getTime() - i * 86400000))]?.total || 0
  }

  let streak = 0
  for (let i = 0; i < 400; i++) {
    const key = localDateKey(new Date(today.getTime() - i * 86400000))
    if ((daily[key]?.total || 0) > 0) streak++
    else if (i > 0) break
  }

  const values = Object.values(daily)
  const activeDays = values.filter(d => (d.total || 0) > 0).length || 1
  const avgSeconds = values.reduce((sum, d) => sum + (d.total || 0), 0) / activeDays

  return { monthSeconds, weekSeconds, streak, avgSeconds }
}

/**
 * 长列表渐进渲染：先渲染首批，末尾哨兵滚入视口附近再追加。
 * 只影响渲染量，不改变数据源、排序与选中语义；数据源长度变化时回到首批。
 */
export function useLazyList<T>(items: () => T[], options: { step?: number, rootMargin?: string } = {}) {
  const step = options.step ?? 120
  const count = ref(step)
  const sentinel = ref<HTMLElement | null>(null)
  let observer: IntersectionObserver | null = null

  const hasMore = computed(() => count.value < items().length)
  const visible = computed(() => items().slice(0, count.value))

  watch(sentinel, (el, previous) => {
    if (previous) observer?.unobserve(previous)
    if (!el || typeof IntersectionObserver === 'undefined') return
    observer ??= new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting) && hasMore.value) count.value += step
    }, { rootMargin: options.rootMargin ?? '600px 0px' })
    observer.observe(el)
  }, { immediate: true })

  watch(() => items().length, () => { count.value = step })

  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })

  return { count, visible, hasMore, sentinel }
}
