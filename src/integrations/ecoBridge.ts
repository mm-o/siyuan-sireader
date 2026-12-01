/**
 * 只读事件桥：给外部插件（例如思页的「书架」卡）读书架、开书的出口。
 *
 * 为什么要有它：思阅的书架在插件自己的存储里，内核只代理了 download / forwardProxy，
 * 别的插件没有任何合法入口。这里只开三个事件、只读不写：
 *
 *   sireader:request-books  ← 调用方 { requestId }
 *   sireader:books          → 调用方 { requestId, books: [{ id, title, author, format, cover, progress, status, readAt }] }
 *   sireader:open-book      ← 调用方 { id }（id = 书的 url）
 *
 * 约定：requestId 原样回传；调用方自己负责超时与降级；本模块不抛错、不影响阅读器。
 */
import { usePlugin } from '@/main'
import { bookshelfManager } from '@/core/bookshelf'
import { openOrActivateBook } from '@/utils/bookOpen'

const REQUEST = 'sireader:request-books'
const RESPONSE = 'sireader:books'
const OPEN = 'sireader:open-book'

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

/** 书架 → 外部可直接用的最小快照（不含路径、不含标注内容） */
function toEcoBook(book: any): EcoBook {
  return {
    id: String(book?.url || book?.id || ''),
    title: String(book?.title || ''),
    author: String(book?.author || ''),
    format: String(book?.format || ''),
    cover: bookshelfManager.getCoverUrl(book) || '',
    progress: Number(book?.progress) || 0,
    status: String(book?.status || 'unread'),
    readAt: Number(book?.read) || 0,
  }
}

async function handleRequest(event: Event) {
  const requestId = (event as CustomEvent)?.detail?.requestId
  if (!requestId) return
  let books: EcoBook[] = []
  let error = ''
  try {
    books = (await bookshelfManager.getBooks()).map(toEcoBook)
  } catch (e) {
    error = String((e as Error)?.message || e)
  }
  window.dispatchEvent(new CustomEvent(RESPONSE, { detail: { requestId, books, error } }))
}

async function handleOpen(event: Event) {
  const id = String((event as CustomEvent)?.detail?.id || '')
  if (!id) return
  try {
    const book = await bookshelfManager.getBook(id)
    if (!book) return
    /* 只用到 openMode / openDocAssets 两个字段；读持久化配置，拿不到就用默认 */
    const plugin = usePlugin()
    const config = (await plugin?.loadData?.('config.json').catch(() => null)) || {}
    const settings: any = {
      openMode: config.openMode || 'newTab',
      openDocAssets: !!config.openDocAssets,
    }
    await openOrActivateBook(plugin as any, book as any, settings)
  } catch {
    /* 打开失败不影响阅读器本身 */
  }
}

/** 在插件 onload 里注册，返回句柄供 onunload 反注册 */
export function registerEcoBridge(): () => void {
  window.addEventListener(REQUEST, handleRequest)
  window.addEventListener(OPEN, handleOpen)
  return () => {
    window.removeEventListener(REQUEST, handleRequest)
    window.removeEventListener(OPEN, handleOpen)
  }
}
