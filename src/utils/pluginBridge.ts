/**
 * 外部插件协作桥：合并原 `src/integrations/` 下的三个小模块：
 * 1. Reader 生命周期事件与本地专注时长切片（lifecycle）
 * 2. 只读生态事件桥（ecoBridge：供思页等外部插件读书架、开书）
 * 3. 最近阅读首页卡片注册（recentBooksWidget：供快捷切换插件挂载）
 */

/* ---------- 1. Lifecycle & Session Focus ---------- */

export type ReaderLifecycle = 'open' | 'focus' | 'blur' | 'close'
export type LocalFocus = { localDate?: string }

const localDate = (time: number) => {
  const date = new Date(time)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export const splitFocusByLocalDate = (start: number, end: number) => {
  const slices: Array<{ date: string; durationMs: number }> = []
  for (let cursor = start; cursor < end;) {
    const date = new Date(cursor)
    const nextDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime()
    const stop = Math.min(end, nextDay)
    slices.push({ date: localDate(cursor), durationMs: stop - cursor })
    cursor = stop
  }
  return slices
}

export const dispatchReaderLifecycle = (type: ReaderLifecycle, bookUrl = '') => {
  const at = Date.now()
  window.dispatchEvent(new CustomEvent(`reader:${type}`, { detail: { at } }))
  window.dispatchEvent(new CustomEvent(`sireader:reader-${type}`, { detail: { at, bookUrl } }))
}

import type { IRState } from '@/core/incrementalReading'

export interface IntegrationBookSummary {
  url: string
  title: string
  author: string
  format: string
  status: string
  progress: number
  read: number
  ir?: IRState
}

export interface IntegrationExtras {
  listBooks?: () => Promise<IntegrationBookSummary[]>
  openBook?: (bookUrl: string, location?: string) => Promise<boolean>
}

export const installLifecycleIntegration = (
  api: Record<string, any>,
  getSessionFocus: (options: LocalFocus) => Promise<{ focusMs: number }>,
  extras: IntegrationExtras = {},
) => {
  const capabilities = ['lifecycle.events', 'session.query']
  if (extras.listBooks) capabilities.push('books.read', 'ir.read')
  if (extras.openBook) capabilities.push('books.open')
  const integration: Record<string, any> = {
    protocol: 'sireader-integration',
    version: 2,
    capabilities,
    getSessionFocus,
    ...(extras.listBooks ? { listBooks: extras.listBooks } : {}),
    ...(extras.openBook ? { openBook: extras.openBook } : {}),
  }
  api.integration = integration
  return () => { if (api.integration === integration) delete api.integration }
}

export const resolveLocalDate = (value?: string) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDate(Date.now())

/* ---------- 2. Read-Only Eco Event Bridge ---------- */

const REQUEST = 'sireader:request-books'
const RESPONSE = 'sireader:books'
const OPEN = 'sireader:open-book'

export interface EcoGroup {
  id: string
  name: string
  count: number
}

export interface EcoBook {
  id: string
  title: string
  author: string
  format: string
  cover: string
  progress: number
  status: string
  readAt: number
}

async function handleEcoRequest(event: Event) {
  const detail = (event as CustomEvent)?.detail || {}
  const requestId = detail.requestId
  if (!requestId) return
  const group = String(detail.group || '')
  let books: EcoBook[] = []
  let groups: EcoGroup[] = []
  let error = ''
  try {
    const { bookshelfManager } = await import('@/bookshelf/bookshelf')
    const state = await bookshelfManager.getBookshelfState({ currentGroup: group || null })
    books = state.books.map((book: any): EcoBook => ({
      id: String(book?.url || book?.id || ''),
      title: String(book?.title || ''),
      author: String(book?.author || ''),
      format: String(book?.format || ''),
      cover: bookshelfManager.getCoverUrl(book) || '',
      progress: Number(book?.progress) || 0,
      status: String(book?.status || 'unread'),
      readAt: Number(book?.read) || 0,
    }))
    groups = state.groups.map((g: any) => ({ id: g.id, name: g.name, count: state.counts[g.id] || 0 }))
  }
  catch (e) {
    error = String((e as Error)?.message || e)
  }
  window.dispatchEvent(new CustomEvent(RESPONSE, { detail: { requestId, group, books, groups, error } }))
}

async function handleEcoOpen(event: Event) {
  const id = String((event as CustomEvent)?.detail?.id || '')
  if (!id) return
  try {
    const [{ bookshelfManager }, { usePlugin }, { openOrActivateBook }] = await Promise.all([
      import('@/bookshelf/bookshelf'),
      import('@/main'),
      import('@/bookshelf/bookOpen'),
    ])
    const book = await bookshelfManager.getBook(id)
    if (!book) return
    const plugin = usePlugin()
    const config = (await plugin?.loadData?.('config.json').catch(() => null)) || {}
    await openOrActivateBook(plugin as any, book as any, {
      openMode: config.openMode || 'newTab',
      openDocAssets: !!config.openDocAssets,
    } as any)
  }
  catch { /* 打开失败不影响阅读器本身 */ }
}

/** 在插件 onload 里注册，返回句柄供 onunload 反注册 */
export function registerEcoBridge(): () => void {
  window.addEventListener(REQUEST, handleEcoRequest)
  window.addEventListener(OPEN, handleEcoOpen)
  return () => {
    window.removeEventListener(REQUEST, handleEcoRequest)
    window.removeEventListener(OPEN, handleEcoOpen)
  }
}

/* ---------- 3. Recent Reading Home Widget ---------- */

type WidgetBook = { url: string; title: string; progress?: number; read?: number }
type WidgetOptions = {
  app: any
  getBooks: () => Promise<WidgetBook[]>
  title?: string
  description?: string
  moduleId?: string
}

const hostName = 'siyuan-speed-switch'
const retryDelays = [250, 750, 1500, 3000, 6000]
const resumeHref = (url: string) => `sireader://resume?url=${encodeURIComponent(url)}`

export const registerRecentBooksWidget = ({ app, getBooks, title = 'Recent reading', description = 'Continue reading a recently opened book', moduleId = 'sireader-recent-books' }: WidgetOptions) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let unregister: (() => void) | undefined
  let attempts = 0
  let stopped = false

  const register = () => {
    if (stopped) return
    const host = app?.plugins?.find((plugin: any) => plugin.name === hostName)
    if (typeof host?.registerHomeModule !== 'function') return retry()
    try {
      const dispose = host.registerHomeModule({
        moduleId,
        title,
        icon: 'iconClock',
        category: 'plugin',
        supportedDevices: ['desktop', 'sidebar', 'mobile'],
        sizes: ['small', 'medium'],
        description,
        read: async () => {
          const books = (await getBooks()).slice(0, 5)
          return {
            items: books.map(book => ({
              label: book.title,
              value: `${Math.round(Number(book.progress || 0))}%`,
              href: resumeHref(book.url),
            })),
          }
        },
      })
      const registered = host.getHomeModules?.('desktop')?.some((item: any) => item.moduleId === moduleId)
      if (registered) {
        unregister = typeof dispose === 'function' ? dispose : undefined
        return
      }
      if (typeof dispose === 'function') dispose()
    }
    catch { /* optional host may be mid-reload */ }
    retry()
  }

  const retry = () => {
    if (stopped || attempts >= retryDelays.length) return
    timer = setTimeout(() => { attempts++; register() }, retryDelays[attempts])
  }

  register()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    unregister?.()
  }
}
