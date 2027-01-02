<template>
  <TTSMini :i18n="plugin.i18n" />
  <FlashcardDialog />
  <Stats :visible="showStats" @close="showStats=false" @open="handleOpenBook" />
</template>

<script setup lang="ts">
import { computed, createApp, defineComponent, h, onMounted, onUnmounted, provide, ref, toRaw, watch, type Component } from 'vue'
import { MotionPlugin } from '@vueuse/motion'
import { openTab, showMessage } from 'siyuan'
import { usePlugin, setOpenSettingHandler, registerCleanup, registerReaderTab } from '@/main'
import { useSetting, settingsManager, parseBookLink, DEFAULT_NAV_ITEMS, isDocAssetExcluded } from '@/composables/useSetting'
import { useStats } from '@/composables/useStats'
import { READER_ICON_ID } from '@/utils/icon'
import { isMobile } from '@/utils/mobile'
import { useReaderState } from '@/epub/helpers'
import { listPageScripts, registerPageScript, setPageScriptEnabled, unregisterPageScript } from '@/core/pageScripts'
import { registerWereadPageScript, unregisterWereadPageScript } from '@/weread/pageScript'
import DockShell from '@/components/ui/DockShell.vue'
import BookSearch from '@/online/BookSearch.vue'
import BookShelf from '@/bookshelf/Bookshelf.vue'
import Overview from '@/bookshelf/overview/Overview.vue'
import QuickNotes from '@/marks/QuickNotes.vue'
import { createQuickNotesWindow } from '@/marks/quickNotesWindow'
import { initNoteInsertBridge } from '@/marks/noteInsert'
import OnlineReader from '@/online/OnlineReader.vue'
import { parseRssArticleId } from '@/rss/types'
import ReaderToc from '@/components/ReaderToc.vue'
import ReaderMarks from '@/marks/ReaderMarks.vue'
import Settings from '@/components/Settings.vue'
import Stats from '@/components/Stats.vue'
import TTSMini from '@/tts/TTSMini.vue'
import FlashcardDialog from '@/flashcard/FlashcardDialog.vue'
import { bookshelfManager, normalizeBookLinkUrl } from '@/bookshelf/bookshelf'
import { getOrAddAssetBook, openOnlineReaderTab, openOrActivateBook, openReaderTab } from '@/bookshelf/bookOpen'
import { requestLinkJump } from '@/utils/jump'
import { installLifecycleIntegration, registerRecentBooksWidget, resolveLocalDate } from '@/utils/pluginBridge'

const plugin = usePlugin()
const { settings, isLoaded } = useSetting(plugin)
const showStats = ref(false), handleStatsToggle = () => showStats.value = !showStats.value
const quickNotesWindow = createQuickNotesWindow(plugin)
const handleOpenQuickNotes = () => quickNotesWindow.open()
window.addEventListener('sireader:open-quick-notes', handleOpenQuickNotes)
const stopNoteInsertBridge = initNoteInsertBridge()
registerCleanup(() => {
  window.removeEventListener('sireader:open-quick-notes', handleOpenQuickNotes)
  quickNotesWindow.destroy()
  stopNoteInsertBridge()
})

const WEREAD_TITLE = (plugin.i18n as any)?.weread || '微信读书'
const normalizeWereadReaderUrl = (url = '') => {
  try {
    const parsed = new URL(url)
    const id = parsed.hostname === 'weread.qq.com' ? parsed.pathname.match(/^\/web\/reader\/([^/#?]+)/)?.[1] : ''
    return id ? `https://weread.qq.com/web/reader/${id.split('k')[0]}` : ''
  } catch { return '' }
}
const isWereadReaderUrl = (url = '') => !!normalizeWereadReaderUrl(url)
const findWereadBook = async (bookUrl: string, cfi = '') => {
  const direct = await bookshelfManager.getBook(bookUrl)
  if (direct) return direct
  const candidates = [...new Set([normalizeWereadReaderUrl(bookUrl), normalizeWereadReaderUrl(cfi)].filter(Boolean))]
  for (const url of candidates) {
    const book = await bookshelfManager.getBook(url)
    if (book) return book
  }
  if (!candidates.length) return null
  const books = await bookshelfManager.getBooks()
  return books.find((book: any) => candidates.includes(normalizeWereadReaderUrl(book.url || book.path || ''))) || null
}
const openWereadReaderLink = async (bookUrl: string, cfi = bookUrl, id?: string) => {
  if (settings.value.enableWeread === false) return false
  const url = cfi || bookUrl
  if (!isWereadReaderUrl(bookUrl) && !isWereadReaderUrl(url)) return false
  const afterOpen = () => window.dispatchEvent(new CustomEvent('sireader:goto', { detail: { cfi: url, id } }))
  const book = await findWereadBook(bookUrl, url)
  book ? openOrActivateBook(plugin, book, settings.value, afterOpen) : openOnlineReaderTab(plugin, WEREAD_TITLE, url, settings.value, afterOpen)
  return true
}
// ===== 思阅（整页 tab，内嵌本地书架、微信读书与 RSS 订阅） =====
const OVERVIEW_TITLE = (plugin.i18n as any)?.overview || '思阅'
const openOverviewTab = (source?: 'local' | 'weread' | 'rss') => {
  if (source === 'weread' && settings.value.enableWeread === false) source = 'local'
  if (source === 'rss' && settings.value.enableRss === false) source = 'local'
  openTab({
    app: (plugin as any).app,
    custom: { icon: READER_ICON_ID, title: OVERVIEW_TITLE, data: source ? { source } : {}, id: `${plugin.name}overview` },
  })
  if (source) window.dispatchEvent(new CustomEvent('sireader:overview-source', { detail: source }))
}
const openWereadTab = () => openOverviewTab('weread')
const openRssTab = () => openOverviewTab('rss')
plugin.addTab({
  type: 'overview',
  init() {
    this.element.innerHTML = ''
    this.element.style.cssText = 'height:100%;overflow:hidden'
    ;(this as any)._app = createApp(Overview as Component, {
      i18n: plugin.i18n,
      initialSource: this.data?.source,
      onRead: (book: any) => { void openOrActivateBook(plugin, book, settings.value) },
      onOpenNotes: () => window.dispatchEvent(new CustomEvent('sireader:open-quick-notes')),
    })
    ;(this as any)._app.use(MotionPlugin)
    ;(this as any)._app.mount(this.element)
  },
  resize() {},
  destroy() { (this as any)._app?.unmount() },
})
plugin.addCommand({ langKey: 'openOverview', langText: (plugin.i18n as any)?.openOverview || `打开${OVERVIEW_TITLE}`, hotkey: '', callback: () => openOverviewTab() })

plugin.addCommand({ langKey: 'openWeread', langText: (plugin.i18n as any)?.openWeread || `打开${WEREAD_TITLE}`, hotkey: '', callback: openWereadTab })
plugin.addCommand({ langKey: 'openRss', langText: (plugin.i18n as any)?.openRss || '打开订阅', hotkey: '', callback: openRssTab })

let settingsApp: any = null
let mobileReaderApp: any = null
const cloneSettings = () => JSON.parse(JSON.stringify(toRaw(settings.value)))
const waitForSettings = async () => {
  if (isLoaded.value) return
  await new Promise(r => { const check = () => isLoaded.value ? r(true) : setTimeout(check, 50); check() })
}

const SettingsDock = defineComponent({
  props: ['modelValue', 'i18n', 'onSave', 'onUpdate:modelValue'],
  setup(props: any) {
    const { canShowToc } = useReaderState()
    const activeTab = ref('bookshelf')
    const model = ref(props.modelValue)
    const navItems = computed(() => (model.value.navItems?.length ? model.value.navItems : DEFAULT_NAV_ITEMS).filter((item: any) => !['dictionary', 'weread'].includes(item.id)).sort((a: any, b: any) => a.order - b.order))
    const tabs = computed(() => navItems.value.filter((item: any) => item.enabled && (item.id !== 'toc' || canShowToc.value)).map((item: any) => ({ id: item.id, icon: item.icon, tip: props.i18n?.[item.tip] || item.tip })))
    const tooltipDir = computed(() => ({ left: 'east', right: 'west', top: 'south', bottom: 'north' }[model.value.navPosition] || 'north'))
    const handleUpdate = (value: any) => {
      model.value = value
      props['onUpdate:modelValue']?.(value)
    }
    const handleRead = (book: any) => openOrActivateBook(plugin, book, model.value)
    const openLicense = () => {
      activeTab.value = 'appearance'
      setTimeout(() => (window as any)._openLicenseContent?.(), 50)
    }
    watch(canShowToc, show => !show && activeTab.value === 'toc' && (activeTab.value = 'bookshelf'), { immediate: true })
    watch(tabs, list => list.length && !list.some((t: any) => t.id === activeTab.value) && (activeTab.value = list[0].id), { immediate: true })
    watch(activeTab, val => { (window as any).__sireader_dock_tab = val }, { immediate: true })
    const applyDockTab = (tab?: string, toggle = false) => {
      delete (window as any).__sireader_pending_dock_tab
      if (!tab || !tabs.value.some((t: any) => t.id === tab)) return
      const dockBtn = document.querySelector<HTMLElement>(`.dock__item[data-type="${plugin.name}${DOCK_TYPE}"]`)
      const isOpen = !!dockBtn?.classList.contains('dock__item--active')
      if (toggle && isOpen && activeTab.value === tab) {
        dockBtn?.click()
        return
      }
      activeTab.value = tab
      if (!isOpen) dockBtn?.click()
    }
    const handleSwitchTab = (event: Event) => {
      const detail = (event as CustomEvent)?.detail || {}
      applyDockTab(detail.tab, !!detail.toggle)
    }
    onMounted(() => {
      ;(window as any)._openLicense = openLicense
      window.addEventListener('sireader:switch-dock-tab', handleSwitchTab as EventListener)
      const pending = (window as any).__sireader_pending_dock_tab
      if (pending) {
        delete (window as any).__sireader_pending_dock_tab
        applyDockTab(pending)
      }
    })
    onUnmounted(() => {
      if ((window as any)._openLicense === openLicense) delete (window as any)._openLicense
      window.removeEventListener('sireader:switch-dock-tab', handleSwitchTab as EventListener)
    })
    return () => h(
      DockShell,
      {
        activeTab: activeTab.value,
        navPosition: model.value.navPosition,
        tooltipDir: tooltipDir.value,
        tabs: tabs.value,
        'onUpdate:activeTab': (tab: string) => { activeTab.value = tab },
      },
      {
        default: () => [
          h(Settings, {
            modelValue: model.value,
            i18n: props.i18n,
            onSave: props.onSave,
            'onUpdate:modelValue': handleUpdate,
            style: { display: activeTab.value === 'appearance' ? '' : 'none' },
          }),
          h(BookSearch, {
            i18n: props.i18n,
            style: { display: activeTab.value === 'search' ? '' : 'none' },
          }),
          h(BookShelf, {
            i18n: props.i18n,
            coverSize: model.value.bookshelfCoverSize,
            hiddenItems: model.value.bookshelfHiddenItems,
            openDocAssets: model.value.openDocAssets,
            onRead: handleRead,
            style: { display: activeTab.value === 'bookshelf' ? '' : 'none' },
          }),
          activeTab.value === 'notes' ? h(QuickNotes, { plugin }) : null,
          activeTab.value === 'toc'
            ? h(ReaderToc, { mode: 'toc', i18n: props.i18n })
            : null,
          activeTab.value === 'mark'
            ? h(ReaderMarks, { i18n: props.i18n })
            : null,
        ],
      },
    )
  },
})

const DOCK_TYPE = 'reader'
const DOCK_ID = `${plugin.name}${DOCK_TYPE}`

// 打开设置并展开授权
const openSetting = (openLicense = false) => {
  const btn = document.querySelector<HTMLElement>(`.dock__item[data-type="${DOCK_ID}"]`)
  if (!btn?.classList.contains('dock__item--active')) btn?.click()
  if (openLicense) setTimeout(() => (window as any)._openLicense?.(), 100)
}

// ===== 阅读器核心 =====
const BOOK_RE = /\.(epub|pdf|mobi|azw3|azw|fb2|cbz|txt)(?:[?#].*)?$/i
const fetchFile = async (url: string) => {
  try {
    const res = await fetch(url[0] === '/' || url.startsWith('http') ? url : `/${url}`)
    return res.ok ? new File([await res.blob()], url.split('/').pop()?.split('?')[0] || 'book') : null
  } catch { return null }
}

const showReaderError = (element: HTMLElement) => {
  element.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--b3-theme-error)">${plugin.i18n?.loadFailed || 'Failed to load'}</div>`
}

const showReaderLoading = (element: HTMLElement, title = '') => {
  element.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;flex-direction:column;height:100%;gap:12px;color:var(--b3-theme-on-surface)"><div style="width:32px;height:32px;border:3px solid var(--b3-theme-primary-lighter);border-top-color:var(--b3-theme-primary);border-radius:50%;animation:sireader-tab-spin .8s linear infinite"></div>${title ? `<div style="font-size:13px;font-weight:500;max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${title.replace(/</g, '&lt;')}</div>` : ''}<div style="font-size:12px;opacity:.65">${plugin.i18n?.loading || '加载中…'}</div><style>@keyframes sireader-tab-spin{to{transform:rotate(360deg)}}</style></div>`
}

const createReaderApp = async (props: any) => {
  const { default: Reader } = await import('@/components/Reader.vue')
  return createApp(Reader as Component, { ...props, plugin, settings: cloneSettings(), i18n: plugin.i18n })
}

const mountReader = async (el: HTMLElement, props: any) => {
  showReaderLoading(el, props.bookInfo?.title || props.file?.name || '')
  await waitForSettings()
  const app = await createReaderApp(props)
  el.innerHTML = ''
  const vm = app.mount(el) as any
  ;(app as any).resize = () => vm?.resize?.()
  return app
}

// 暴露渲染接口供其他插件调用
;(window as any).sireader = {
  mountReader: async (el: HTMLElement, props: any) => await mountReader(el, props),
  openEpubTab: async (file: File, title?: string) => openReaderTab(plugin, title || file.name.replace(/\.[^.]+$/, ''), { file }, `${plugin.name}epub_reader`),
  registerPageScript,
  unregisterPageScript,
  listPageScripts,
  setPageScriptEnabled,
}
const sireaderApi = (window as any).sireader
const syncWereadScript = (enabled: boolean) => enabled ? registerWereadPageScript(plugin.i18n) : unregisterWereadPageScript(plugin.i18n)
watch(() => [isLoaded.value, settings.value.enableWeread !== false], ([loaded, on]) => { if (loaded) syncWereadScript(!!on) }, { immediate: true })
registerCleanup(() => {
  unregisterWereadPageScript(plugin.i18n)
  if ((window as any).sireader === sireaderApi) delete (window as any).sireader
})

// 注册标签页
registerReaderTab('epub_reader', async tab => {
  const { url, blockId, file } = tab.data
  const sourceFile = typeof file?.arrayBuffer === 'function' ? file : undefined
  if (!sourceFile && !url) return showReaderError(tab.element)
  tab._app = await mountReader(tab.element, { file: sourceFile, url, blockId })
})
registerReaderTab('custom_tab_book_reader', async tab => {
  const { bookInfo } = tab.data
  if (!bookInfo) return showReaderError(tab.element)
  tab._app = await mountReader(tab.element, { bookInfo })
})
registerReaderTab('online_reader', tab => {
  const { url, bookInfo, context } = tab.data
  if (!url) return showReaderError(tab.element)
  tab.element.innerHTML = ''
  tab._app = createApp(OnlineReader as Component, { url, title: bookInfo?.title || plugin.i18n?.online_title || '在线阅读', context, mountReader, i18n: plugin.i18n })
  tab._app.mount(tab.element)
})
registerReaderTab('rss_reader', async tab => {
  if (settings.value.enableRss === false) return showReaderError(tab.element)
  const { url, bookInfo } = tab.data
  let article = bookInfo?.article
  let feed = bookInfo?.feed || null
  const articleId = article?.id || parseRssArticleId(url || '')
  if (!article && articleId) {
    const { rssStorage } = await import('@/rss/storage')
    article = await rssStorage.findArticleById(articleId)
    if (article) {
      const store = await rssStorage.loadFeeds()
      feed = store.feeds.find(f => f.id === article.feedId) || null
    }
  }
  if (!article) return showReaderError(tab.element)
  const { default: RssReader } = await import('@/rss/RssReader.vue')
  tab.element.innerHTML = ''
  tab.element.style.cssText = 'height:100%;overflow:hidden'
  tab._app = createApp(RssReader as Component, { article, feed, jumpMarkId: bookInfo?.jumpMarkId })
  tab._app.use(MotionPlugin)
  tab._app.mount(tab.element)
})

// 链接打开书籍
const getLinkTarget = (target: EventTarget | null) => {
  const link = (target as HTMLElement | null)?.closest?.('a[href], [data-reader-href], [data-href], [data-url], span[data-type="a"]') as HTMLElement | null
  const url = link?.getAttribute('data-reader-href') || link?.getAttribute('data-href') || link?.getAttribute('href') || link?.getAttribute('data-url') || ''
  return { link, url }
}

const handleEbookLink = async (e: MouseEvent) => {
  const { link, url } = getLinkTarget(e.target)
  if (!url) return
  // 交给思源原生的 Shift+点击资产逻辑，由系统默认程序打开。
  if (e.shiftKey && !e.ctrlKey && !e.altKey && url.startsWith('assets/')) return
  
  // 处理自定义协议 sireader://
  if (url.startsWith('sireader://resume')) {
    e.preventDefault(), e.stopPropagation()
    try {
      const bookUrl = new URL(url).searchParams.get('url') || ''
      const book = bookUrl && await bookshelfManager.getBook(bookUrl)
      if (!book) return showMessage(plugin.i18n?.bookNotFound || 'Book not found', 3000, 'error')
      return openOrActivateBook(plugin, book, settings.value)
    } catch { return showMessage(plugin.i18n?.invalidBookLink || 'Invalid book link', 3000, 'error') }
  }
  const parsed = parseBookLink(url)
  if (parsed) {
    e.preventDefault(), e.stopPropagation()
    if (!parsed.bookUrl) return showMessage(plugin.i18n?.invalidBookLink || 'Invalid book link', 3000, 'error')
    const rssId = parseRssArticleId(parsed.bookUrl)
    if (rssId) {
      if (settings.value.enableRss === false) return
      const { rssStorage } = await import('@/rss/storage')
      const article = await rssStorage.findArticleById(rssId)
      if (!article) return showMessage(plugin.i18n?.bookNotFound || 'Book not found', 3000, 'error')
      const feed = (await rssStorage.loadFeeds()).feeds.find(f => f.id === article.feedId) || null
      return openReaderTab(plugin, article.title, { url: parsed.bookUrl, bookInfo: { article, feed, jumpMarkId: parsed.id } }, `${plugin.name}rss_reader`, settings.value)
    }
    if (await openWereadReaderLink(parsed.bookUrl, parsed.cfi, parsed.id)) return
    const book = await bookshelfManager.getBook(parsed.bookUrl)
    if (!book) return showMessage(plugin.i18n?.bookNotFound || 'Book not found', 3000, 'error')
    requestLinkJump({ cfi: parsed.cfi, id: parsed.id, bookUrl: book.url })
    return openOrActivateBook(plugin, book, settings.value)
  }

  const wereadBookUrl = settings.value.enableWeread === false ? '' : normalizeWereadReaderUrl(url)
  if (wereadBookUrl) {
    e.preventDefault(), e.stopPropagation()
    return openWereadReaderLink(wereadBookUrl, url)
  }
  
  const cleanUrl = url.split('#')[0]
  if (!BOOK_RE.test(cleanUrl)) return
  
  // 处理文档内 assets 链接
  if (url.startsWith('assets/') || url.includes('/assets/')) {
    if (!settings.value.openDocAssets) return // 设置关闭时不处理
    e.preventDefault(), e.stopPropagation()
    if (!isDocAssetExcluded(url, settings.value)) {
      const existingAsset = await bookshelfManager.getBook(`asset://${url}`)
      if (existingAsset) return openOrActivateBook(plugin, existingAsset, settings.value)
    }
    const file = await fetchFile(cleanUrl)
    if (!file) return showMessage(plugin.i18n?.fileNotFound || 'File not found', 3000, 'error')
    if (isDocAssetExcluded(url, settings.value)) {
      const title = file.name.replace(/\.[^.]+$/, '') || 'Reader'
      return openReaderTab(plugin, title, { file, bookInfo: { title, url: `asset://${url}`, temporary: true } }, `${plugin.name}epub_reader`, settings.value)
    }
    const book = await getOrAddAssetBook(bookshelfManager, url, file)
    if (!book) return showMessage(plugin.i18n?.addFailed || 'Failed to add', 3000, 'error')
    return openOrActivateBook(plugin, book, settings.value)
  }
  
  // 普通文件链接
  e.preventDefault(), e.stopPropagation()
  const readUrl = normalizeBookLinkUrl(cleanUrl)
  const blockId = link.closest('[data-node-id]')?.getAttribute('data-node-id')
  const name = readUrl.split('/').pop()?.split('?')[0] || ''
  const title = (decodeURIComponent(name).replace(/\.[^.]+$/, '') || 'Reader')
  // 命中排除规则时仍可打开，但不写入书架、不记录阅读进度
  // siyuan://plugins/siyuan-cloud/open?path= 形式的入口按归一化后的插件路径再判一次
  if (isDocAssetExcluded(url, settings.value) || isDocAssetExcluded(readUrl, settings.value)) {
    return openReaderTab(plugin, title, { url: readUrl, blockId, bookInfo: { title, url: readUrl, temporary: true } }, `${plugin.name}epub_reader`, settings.value)
  }
  const existing = await bookshelfManager.getBook(readUrl)
  // 走快速入库通道（不阻塞下载与封面渲染），立即打开阅读页并在页内单次加载；封面在加载后后台补全
  const addedUrl = existing ? readUrl : await bookshelfManager.addUrlBook(readUrl, undefined, { title }).catch(() => '')
  const book = existing || (addedUrl ? await bookshelfManager.getBook(addedUrl) : null)
  if (book) return openOrActivateBook(plugin, book, settings.value)
  openReaderTab(plugin, title, { url: readUrl, blockId }, `${plugin.name}epub_reader`, settings.value)
}

const handleEbookLinkEnter = async (e: MouseEvent) => {
  const { link, url } = getLinkTarget(e.target)
  if (!link || !url) return
  const parsed = parseBookLink(url)
  if (!parsed?.bookUrl || isWereadReaderUrl(parsed.cfi || parsed.bookUrl)) return
  e.stopPropagation()
  const { showLinkedMarkPreview } = await import('@/marks/markPreview')
  showLinkedMarkPreview(parsed, link)
}

const handleEbookLinkLeave = async (e: MouseEvent) => {
  const { link, url } = getLinkTarget(e.target)
  if (!link || !url || (e.relatedTarget instanceof Node && link.contains(e.relatedTarget))) return
  const parsed = parseBookLink(url)
  if (!parsed) return
  e.stopPropagation()
  const { scheduleHide } = await import('@/marks/markPreview')
  scheduleHide()
}

setOpenSettingHandler(openSetting)
registerCleanup(() => {
  const sample = (window as any)._sy_plugin_sample
  if (sample?.openSetting === openSetting) delete sample.openSetting
})

const iconId = READER_ICON_ID
plugin.addDock({
  type: DOCK_TYPE,
  config: { position: 'RightTop', size: { width: 680, height: 580 }, icon: iconId, title: plugin.i18n?.name || '思阅' },
  data: { plugin },
  async init() {
    if (!isLoaded.value) {
      this.element.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--b3-theme-on-surface)">${plugin.i18n?.loading || 'Loading'}...</div>`
      await waitForSettings()
      this.element.innerHTML = ''
    }
    settingsApp = createApp(SettingsDock, {
      modelValue: cloneSettings(),
      i18n: (this.data.plugin as typeof plugin).i18n,
      onSave: async () => await settingsManager.save(settings.value),
      'onUpdate:modelValue': (v: any) => settings.value = v
    })
    settingsApp.use(MotionPlugin).mount(this.element)
  },
  resize() {},
  destroy() { settingsApp?.unmount(); settingsApp = null }
})

plugin.addTopBar({ icon: `<svg><use xlink:href="#${iconId}"/></svg>`, title: plugin.i18n?.overview || OVERVIEW_TITLE, callback: () => openOverviewTab() })

// 启用底部右下角的阅读统计功能
const statsInstance = useStats(plugin)
registerCleanup(statsInstance.init())
registerCleanup(installLifecycleIntegration(
  sireaderApi,
  ({ localDate } = {}) => statsInstance.getSessionFocus({ localDate: resolveLocalDate(localDate) }),
  {
    listBooks: async () => (await bookshelfManager.getBooks()).map(b => ({
      url: b.url,
      title: b.title,
      author: b.author || '',
      format: b.format,
      status: b.status,
      progress: Number(b.progress) || 0,
      read: Number(b.read) || 0,
      ...(b.ir ? { ir: { ...b.ir } } : {}),
    })),
    openBook: async (bookUrl: string, location?: string) => {
      if (!bookUrl) return false
      const book = await bookshelfManager.getBook(bookUrl)
      if (!book) return false
      const target = location ? { ...book, cfi: location } : book
      await openOrActivateBook(plugin, target, settings.value)
      return true
    },
  },
))
window.dispatchEvent(new CustomEvent('sireader:api-ready', { detail: sireaderApi }))
registerCleanup(registerRecentBooksWidget({
  app: (plugin as any).app,
  getBooks: () => bookshelfManager.getRecentBooks(5),
  title: plugin.i18n?.recentReading || 'Recent reading',
  description: plugin.i18n?.continueReading || 'Continue reading a recently opened book',
}))
provide('stats', statsInstance)
provide('plugin', plugin)

// 状态栏朗读入口：与阅读统计图标同一套写法
const ttsBar = Object.assign(document.createElement('div'), {
  id: 'tts-btn',
  className: 'toolbar__item ariaLabel',
  innerHTML: '<svg class="toolbar__icon"><use xlink:href="#lucide-volume-2"></use></svg>',
  onclick: () => window.dispatchEvent(new CustomEvent('tts:toggle-mini', { detail: { open: true } })),
})
Object.assign(ttsBar.dataset, { position: 'north', tooltipEncoding: 'none' })
ttsBar.style.cursor = 'pointer'
ttsBar.setAttribute('aria-label', plugin.i18n?.ttsPlay || '开始朗读')
plugin.addStatusBar({ element: ttsBar, position: 'right' })

const handleOpenWeread = openWereadTab
const handleOpenOnlineReader = async (e: CustomEvent) => {
  const { title, url, context } = e.detail || {}
  if (!url) return showMessage(plugin.i18n?.onlineUrlEmpty || 'Online reading URL is empty', 2000, 'error')
  openOnlineReaderTab(plugin, title || plugin.i18n?.readOnline || 'Online Reading', url, settings.value, undefined, context)
}
const handleOpenBook = async (book: any) => {
  showStats.value = false
  const full = await bookshelfManager.getBook(book.url)
  if (!full) return showMessage(plugin.i18n?.loadFailed || 'Failed to load', 3000, 'error')
  openOrActivateBook(plugin, full, settings.value)
}

// 移动端 Reader 处理
const handleMobileReaderOpen = async (e: CustomEvent) => {
  const { book } = e.detail
  mobileReaderApp?.unmount()
  mobileReaderApp = null
  let container = document.getElementById('sireader-mobile-container')
  if (!container) {
    container = document.createElement('div')
    container.id = 'sireader-mobile-container'
    container.style.cssText = 'position:fixed;inset:0;z-index:100;background:var(--b3-theme-background)'
    document.body.appendChild(container)
  }
  container.style.display = 'block'
  mobileReaderApp = await createReaderApp({ bookInfo: book })
  mobileReaderApp.mount(container)
}

const handleMobileReaderClose = () => {
  mobileReaderApp?.unmount()
  mobileReaderApp = null
  document.getElementById('sireader-mobile-container')?.style.setProperty('display', 'none')
}

onMounted(() => {
  window.addEventListener('click', handleEbookLink, true)
  window.addEventListener('mouseover', handleEbookLinkEnter, true)
  window.addEventListener('mouseout', handleEbookLinkLeave, true)
  window.addEventListener('sireader:open-weread', handleOpenWeread as any)
  window.addEventListener('sireader:open-online-reader', handleOpenOnlineReader as any)
  window.addEventListener('stats:toggle', handleStatsToggle as any)
  registerCleanup(() => {
    window.removeEventListener('click', handleEbookLink, true)
    window.removeEventListener('mouseover', handleEbookLinkEnter, true)
    window.removeEventListener('mouseout', handleEbookLinkLeave, true)
      window.removeEventListener('sireader:open-weread', handleOpenWeread as any)
    window.removeEventListener('sireader:open-online-reader', handleOpenOnlineReader as any)
    window.removeEventListener('stats:toggle', handleStatsToggle as any)
  })
  
  if (isMobile()) {
    window.addEventListener('reader:mobile-open', handleMobileReaderOpen as any)
    window.addEventListener('reader:mobile-close', handleMobileReaderClose)
    registerCleanup(() => {
      window.removeEventListener('reader:mobile-open', handleMobileReaderOpen as any)
      window.removeEventListener('reader:mobile-close', handleMobileReaderClose)
      handleMobileReaderClose()
    })
  }
})
</script>

