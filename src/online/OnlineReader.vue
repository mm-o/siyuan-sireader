<template>
  <div ref="rootRef" class="sr-online">
    <div class="sr-online__bar" :class="{ 'is-floating': isWereadPage, 'is-open': !!activeMenuId }">
      <div v-if="!isWereadPage" class="sr-online__title">
        <span>{{ title || t('online_title', '在线阅读') }}</span>
      </div>
      <div v-if="status && !isWereadPage" class="sr-online__status">{{ status }}</div>
      <div class="sr-online__actions">
        <template v-if="isWereadPage">
          <button class="sr-online__btn ariaLabel" data-position="south" data-tooltip-encoding="none" :aria-label="t('online_reload', '刷新页面')" @click="reloadFrame">
            <svg><use xlink:href="#lucide-refresh-cw"></use></svg>
          </button>
          <button class="sr-online__btn ariaLabel" data-position="south" data-tooltip-encoding="none" :aria-label="t('online_openExternal', '在浏览器中打开')" @click="openExternal">
            <svg><use xlink:href="#iconOpenWindow"></use></svg>
          </button>
        </template>
        <template v-else>
          <button class="sr-online__btn ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ active: mode === 'web' }" :aria-label="t('online_showWeb', '显示原网页')" @click="mode = 'web'">
            <svg><use xlink:href="#lucide-eye"></use></svg><span>{{ t('online_web', '网页') }}</span>
          </button>
          <button class="sr-online__btn ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ active: mode === 'reader' }" :aria-label="t('online_convertTip', '转换为阅读模式')" :disabled="busy" @click="convert">
            <svg><use xlink:href="#lucide-book-open-text"></use></svg><span>{{ actionText }}</span>
          </button>
        </template>
        <button class="sr-online__btn ariaLabel" data-position="south" data-tooltip-encoding="none" :aria-label="isFullscreen ? t('online_exitFullscreen', '退出全屏') : t('online_fullscreen', '全屏')" @click="toggleFullscreen">
          <svg><use :xlink:href="isFullscreen ? '#iconFullscreenExit' : '#iconFullscreen'"></use></svg>
        </button>
        <button v-for="item in toolbarItems" :key="item.id" class="sr-online__btn ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ active: toolbarActive(item) || activeMenuId === item.id }" :aria-label="item.title" @click.stop="toggleToolbarMenu(item)">
          <svg v-if="item.icon"><use :xlink:href="item.icon"></use></svg><span v-if="item.text || !item.icon">{{ item.text || item.title }}</span>
        </button>
      </div>
    </div>
    <div v-if="visibleMenuEntries.length" ref="menuRef" class="sr-online__menu b3-menu" @pointerdown.stop>
      <div class="b3-menu__items">
        <template v-for="entry in visibleMenuEntries" :key="entry.id">
          <button v-if="entry.type === 'separator'" class="b3-menu__separator" type="button" tabindex="-1"></button>
          <button v-else class="b3-menu__item" :class="{ 'b3-menu__item--current': menuActive(entry), 'sr-online__sub': entry._sub }" type="button" @click="onMenuEntryClick(entry)">
            <span class="b3-menu__label">{{ entry.title }}</span>
            <span v-if="menuMeta(entry)" class="b3-menu__accelerator">{{ menuMeta(entry) }}</span>
            <svg v-if="entry.children?.length" class="b3-menu__icon b3-menu__icon--small sr-online__arrow" :class="{ open: expandedId === entry.id }"><use xlink:href="#iconRight"></use></svg>
          </button>
        </template>
      </div>
    </div>
    <div v-show="mode === 'web'" ref="webPaneRef" class="sr-online__pane"></div>
    <div v-if="!isWereadPage" v-show="mode === 'reader'" ref="readerPaneRef" class="sr-online__pane"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { showMessage } from 'siyuan'
import { clearActiveReader, setActiveReader } from '@/epub/helpers'
import {
  createPageBridgeScript,
  getRuntimePageScriptsForUrl,
  loadPageScriptSettings,
  persistPageScriptSettings,
  type PageScript,
  type PageScriptMenuItem,
  type PageScriptToolbarItem,
  wrapPageScript,
} from '@/core/pageScripts'

const props = defineProps<{
  url: string
  title?: string
  context?: any
  i18n?: Record<string, string>
  mountReader: (el: HTMLElement, props: any) => Promise<any>
}>()

const t = (key: string, fallback: string) => props.i18n?.[key] || fallback

const rootRef = ref<HTMLElement>()
const webPaneRef = ref<HTMLElement>()
const isFullscreen = ref(false)
const syncFullscreen = () => { isFullscreen.value = document.fullscreenElement === rootRef.value }
const toggleFullscreen = () => { (document.fullscreenElement ? document.exitFullscreen() : rootRef.value?.requestFullscreen?.())?.catch?.(() => {}) }
const readerPaneRef = ref<HTMLElement>()
const mode = ref<'web' | 'reader'>('web')
const status = ref('')
const busy = ref(false)
const turning = ref<'prev' | 'next' | null>(null)
const toolbarItems = ref<PageScriptToolbarItem[]>([])
const pageState = ref<Record<string, any>>({})
const menuRef = ref<HTMLElement>()
const activeMenuId = ref('')
const expandedId = ref('')
const closeMenu = () => { activeMenuId.value = expandedId.value = '' }
const visibleMenuEntries = computed(() => {
  const menu = toolbarItems.value.find(item => item.id === activeMenuId.value)?.menu || []
  return menu.flatMap(entry => entry.children?.length && expandedId.value === entry.id
    ? [entry, ...entry.children.map(sub => ({ ...sub, _sub: true }))]
    : [entry]) as Array<PageScriptMenuItem & { _sub?: boolean }>
})

let frame: any = null
let readerApp: any = null
let tabObserver: MutationObserver | null = null
let themeObserver: MutationObserver | null = null
let pageScriptRunId = 0
let frameReady = false
let resolveFrameReady: (() => void) | null = null
const frameReadyPromise = new Promise<void>(resolve => { resolveFrameReady = resolve })
let navigationTask = Promise.resolve()

const isWereadPage = computed(() => {
  try { return /(^|\.)weread\.qq\.com$/i.test(new URL(props.url).hostname) }
  catch { return false }
})
const reloadFrame = () => {
  if (typeof frame?.reload === 'function') frame.reload()
  else if (frame) frame.setAttribute('src', currentFrameUrl())
}
const openExternal = () => {
  const url = currentFrameUrl()
  if (url) window.open(url, '_blank', 'noopener,noreferrer')
}

const actionText = computed(() => {
  if (turning.value === 'next') return t('online_nextPage', '下一页')
  if (turning.value === 'prev') return t('online_prevPage', '上一页')
  return busy.value ? t('online_converting', '转换中') : t('online_convert', '转换')
})

const currentFrameUrl = () =>
  (typeof frame?.getURL === 'function' ? frame.getURL() : frame?.getAttribute?.('src')) || props.url

const createFrame = (url: string) => {
  const isWebview = !!(window as any).require
  const el = document.createElement(isWebview ? 'webview' : 'iframe') as HTMLElement
  el.className = 'sr-online-frame fn__flex-1'
  if (isWebview) el.setAttribute('partition', 'persist:siyuan-sireader-online')
  el.setAttribute('src', url)
  el.setAttribute(isWebview ? 'allowpopups' : 'allowfullscreen', 'true')
  el.addEventListener('focus', closeMenu)
  if (isWebview) {
    el.addEventListener('dom-ready', () => { frameReady = true; resolveFrameReady?.(); resolveFrameReady = null; void runPageScripts() })
    el.addEventListener('did-finish-load', () => runPageScripts())
    el.addEventListener('did-navigate-in-page', () => runPageScripts())
  } else {
    el.addEventListener('load', () => { frameReady = true; resolveFrameReady?.(); resolveFrameReady = null; void runPageScripts() })
  }
  return el
}

const executePageScript = async (script: string) => {
  if (typeof frame?.executeJavaScript === 'function') return frame.executeJavaScript(script, true)
  const win = (frame as HTMLIFrameElement | null)?.contentWindow
  if (!win) return null
  return win.eval(script)
}

const runInPage = async (script: string) => {
  if (typeof frame?.executeJavaScript === 'function') return frame.executeJavaScript(script, true)
  const doc = (frame as HTMLIFrameElement | null)?.contentDocument
  if (!doc) return null
  return {
    url: doc.location.href,
    title: doc.title,
    text: doc.body?.innerText || '',
    visibleText: doc.body?.innerText || '',
    shadowText: '',
    html: doc.documentElement?.outerHTML || '',
  }
}

const contextScripts = async (url: string): Promise<PageScript[]> => {
  const context = props.context || {}
  const raw = typeof context.getScripts === 'function'
    ? await context.getScripts(url)
    : context.scripts ?? context.script
  return (Array.isArray(raw) ? raw : [raw])
    .map((item: any, index: number): PageScript | null => {
      if (typeof item === 'string') return { id: `context-${index}`, name: `上下文脚本 ${index + 1}`, matches: ['*'], code: item }
      if (item?.code || item?.css) return { id: item.id || `context-${index}`, name: item.name || `上下文脚本 ${index + 1}`, matches: item.matches || ['*'], ...item }
      return null
    })
    .filter((item): item is PageScript => !!item)
}

const executableScripts = async (url: string) => [
  ...getRuntimePageScriptsForUrl(url),
  ...await contextScripts(url),
]

const applyWereadScrollbarTheme = async (url: string) => {
  if (!/^https:\/\/weread\.qq\.com\/web\//i.test(url)) return
  await executePageScript(`(() => {
    const id = 'sireader-weread-scrollbar-theme'
    let style = document.getElementById(id)
    if (!style) { style = document.createElement('style'); style.id = id; (document.head || document.documentElement).appendChild(style) }
    style.textContent = ':root{color-scheme:light dark}*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,currentColor 34%,transparent) transparent}*::-webkit-scrollbar{width:8px;height:8px}*::-webkit-scrollbar-track{background:transparent}*::-webkit-scrollbar-thumb{border:2px solid transparent;border-radius:999px;background-clip:padding-box;background-color:color-mix(in srgb,currentColor 34%,transparent)}*::-webkit-scrollbar-thumb:hover{background-color:color-mix(in srgb,currentColor 52%,transparent)}'
  })()`).catch(() => {})
}

const applyBridgeSnapshot = async (snapshot: any) => {
  if (!snapshot || typeof snapshot !== 'object') return false
  if (Array.isArray(snapshot.toolbarItems)) toolbarItems.value = snapshot.toolbarItems
  if (snapshot.state) pageState.value = snapshot.state
  if (snapshot.settings && typeof snapshot.settings === 'object') {
    await persistPageScriptSettings(snapshot.settings)
    await executePageScript('window.__sireaderPageBridge?.clearLegacySettings?.()').catch(() => {})
  }
  return true
}

const syncPageBridge = async () => {
  await applyBridgeSnapshot(await executePageScript('window.__sireaderPageBridge?.dump?.() || null').catch(() => null))
}

const getSiyuanTheme = () => {
  const s = getComputedStyle(document.documentElement)
  const theme = document.documentElement.getAttribute('data-theme-mode') === 'dark' ? 'dark' : 'light'
  return {
    theme,
    color: s.getPropertyValue('--b3-theme-background').trim() || (theme === 'dark' ? '#1e1e1e' : '#ffffff'),
    surface: s.getPropertyValue('--b3-theme-surface').trim() || (theme === 'dark' ? '#2b2b2b' : '#f7f8fa'),
    border: s.getPropertyValue('--b3-border-color').trim() || (theme === 'dark' ? '#3a3a3a' : '#e6e8eb'),
  }
}

const syncSiyuanTheme = () => {
  if (!isWereadPage.value) return
  void executePageScript(`window.__sireaderWereadEnhance?.setHostTheme?.(${JSON.stringify(getSiyuanTheme())})`).catch(() => {})
}

const runPageScripts = async () => {
  const runId = ++pageScriptRunId
  await waitForPage()
  if (runId !== pageScriptRunId || !frame) return
  const url = currentFrameUrl()
  await applyWereadScrollbarTheme(url)
  const scripts = await executableScripts(url)
  const storedSettings = await loadPageScriptSettings().catch(() => ({}))
  await executePageScript(createPageBridgeScript(storedSettings)).catch(() => {})
  for (const script of scripts) {
    if (runId !== pageScriptRunId || !frame) return
    await executePageScript(wrapPageScript(script)).catch(() => {})
  }
  syncSiyuanTheme()
  await syncPageBridge()
}

const runScriptCommand = async (command?: string, payload: Record<string, unknown> = {}) => {
  if (!command) return
  const script = `window.__sireaderPageBridge?.runCommand?.(${JSON.stringify(command)}, ${JSON.stringify(payload)}) || null`
  if (!await applyBridgeSnapshot(await executePageScript(script).catch(() => null))) await syncPageBridge()
}

const toolbarActive = (item: PageScriptToolbarItem) => !!(item.activeKey && pageState.value[item.activeKey])
const menuActive = (item: PageScriptMenuItem) => {
  if (item.activeKey) return !!pageState.value[item.activeKey]
  if (item.valueKey && 'activeValue' in item) return pageState.value[item.valueKey] === item.activeValue
  return false
}
const menuMeta = (item: PageScriptMenuItem) => {
  if (item.type === 'checkbox') return menuActive(item) ? t('online_enabled', '已开启') : t('online_disabled', '已关闭')
  if ('activeValue' in item) return menuActive(item) ? '✓' : (item.description || '')
  if (!item.valueKey) return item.description || ''
  const value = pageState.value[item.valueKey]
  return value === undefined || value === null || value === '' ? (item.description || '') : `${value}${item.unit || ''}`
}

const onMenuEntryClick = (item: PageScriptMenuItem) =>
  item.children?.length ? (expandedId.value = expandedId.value === item.id ? '' : item.id) : void runScriptCommand(item.command, item.payload || {})

const toggleToolbarMenu = async (item: PageScriptToolbarItem) => {
  if (!item.menu?.length) return runScriptCommand(item.command)
  if (activeMenuId.value === item.id) return closeMenu()
  await syncPageBridge()
  activeMenuId.value = item.id
  expandedId.value = ''
}

const onOutsidePointer = (e: PointerEvent) => {
  if (activeMenuId.value && !menuRef.value?.contains(e.target as Node) && !(e.target as Element | null)?.closest?.('.sr-online__bar')) closeMenu()
}
const onEscapeKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && activeMenuId.value) closeMenu() }

const navigateFrame = async (url: string) => {
  if (!url) return
  if (!frame?.isConnected) return
  if (!frameReady && typeof frame?.loadURL === 'function') await Promise.race([frameReadyPromise, new Promise(resolve => setTimeout(resolve, 3000))])
  if (!frameReady && typeof frame?.loadURL === 'function') throw new Error(t('online_frameNotReady', '在线阅读页面尚未准备好，请稍后重试'))
  const current = currentFrameUrl()
  if (current === url) return
  if (typeof frame?.loadURL === 'function') {
    try { await frame.loadURL(url) }
    catch (error: any) {
      const message = String(error?.message || error || '')
      if (!/ERR_ABORTED|error code -3|\(-3\)/i.test(message)) throw error
    }
  } else frame?.setAttribute?.('src', url)
  await waitForPage()
}
const loadFrameUrl = (url: string) => {
  const task = navigationTask.then(() => navigateFrame(url))
  navigationTask = task.catch(() => {})
  return task
}

const getSnapshot = async () => {
  const script = `(() => {
    const clean = text => String(text || '').replace(/\\s+/g, ' ').trim()
    const visibleText = Array.from(document.body?.querySelectorAll('article,main,section,h1,h2,h3,h4,p,li,blockquote,pre') || [])
      .filter(el => {
        const style = getComputedStyle(el)
        const rect = el.getBoundingClientRect()
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
      })
      .map(el => clean(el.innerText || el.textContent))
      .filter(text => text.length >= 16)
      .slice(0, 160)
      .join('\\n\\n')
    const shadowText = []
    const walk = root => Array.from(root.querySelectorAll?.('*') || []).forEach(el => {
      if (!el.shadowRoot) return
      const text = clean(el.shadowRoot.innerText || el.shadowRoot.textContent)
      if (text) shadowText.push(text)
      walk(el.shadowRoot)
    })
    walk(document)
    return {
      url: location.href,
      title: document.title || '',
      text: document.body?.innerText || '',
      visibleText,
      shadowText: shadowText.join('\\n\\n'),
      html: document.documentElement?.outerHTML || ''
    }
  })()`
  return await runInPage(script).catch(() => null)
}

const waitForPage = async () => {
  await new Promise(resolve => setTimeout(resolve, 700))
  if (typeof frame?.executeJavaScript !== 'function') return
  await frame.executeJavaScript(`new Promise(resolve => {
    if (document.readyState === 'complete') return setTimeout(resolve, 120)
    window.addEventListener('load', () => setTimeout(resolve, 120), { once: true })
    setTimeout(resolve, 1800)
  })`, true).catch(() => {})
}

const navigateWeread = async (target: { text?: string; url?: string }) => {
  mode.value = 'web'
  if (target.url) await loadFrameUrl(target.url)
  if (!target.text) return
  const script = `(() => {
    const needle = ${JSON.stringify(target.text || '')}.replace(/\\s+/g, ' ').trim().slice(0, 32)
    if (!needle) return false
    const clean = text => String(text || '').replace(/\\s+/g, ' ').trim()
    const nodes = []
    const walk = root => {
      const found = Array.from(root.querySelectorAll?.('p,span,div') || [])
      nodes.push(...found)
      found.forEach(el => el.shadowRoot && walk(el.shadowRoot))
    }
    walk(document)
    const node = nodes.find(el => clean(el.innerText || el.textContent).includes(needle))
    if (!node) return false
    node.scrollIntoView({ block: 'center', behavior: 'smooth' })
    node.style.outline = '2px solid #18a058'
    node.style.outlineOffset = '3px'
    setTimeout(() => { node.style.outline = ''; node.style.outlineOffset = '' }, 1400)
    return true
  })()`
  await runInPage(script).catch(() => false)
}

const clickPageTurn = async (dir: 'prev' | 'next') => {
  const words = dir === 'next'
    ? ['下一页', '下一章', '下页', '下章', 'next']
    : ['上一页', '上一章', '上页', '上章', 'prev', 'previous']
  const selectors = dir === 'next'
    ? ['.renderTarget_pager_button_right', '.next', '.next-page', '.nextChapter', '[aria-label*="下一"]', '[title*="下一"]']
    : ['.renderTarget_pager_button:not(.renderTarget_pager_button_right)', '.prev', '.prev-page', '.prevChapter', '[aria-label*="上一"]', '[title*="上一"]']
  const script = `(() => {
    const words = ${JSON.stringify(words)}
    const selectors = ${JSON.stringify(selectors)}
    const textOf = el => [el.innerText, el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')].filter(Boolean).join(' ').replace(/\\s+/g, ' ').trim().toLowerCase()
    const visible = el => {
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
    }
    const nodes = [
      ...selectors.flatMap(selector => Array.from(document.querySelectorAll(selector))),
      ...Array.from(document.querySelectorAll('button,a,[role="button"],.renderTarget_pager_content'))
    ].filter((el, index, arr) => arr.indexOf(el) === index && visible(el))
    const target = nodes.find(el => words.some(word => textOf(el).includes(word.toLowerCase())))
    if (!target) return false
    ;(target.closest('button,a,[role="button"]') || target).click()
    return true
  })()`
  const ok = await runInPage(script).catch(() => false)
  if (!ok) throw new Error(t('online_noPagerButton', '没有找到网页翻页按钮'))
  await waitForPage()
}

const mountConverted = async (file: File, title: string) => {
  const mountEl = readerPaneRef.value
  if (!mountEl) return
  readerApp?.unmount?.()
  readerApp = null
  mountEl.innerHTML = ''
  await new Promise(resolve => requestAnimationFrame(resolve))
  readerApp = await props.mountReader(mountEl, {
    file,
    blockId: null,
    bookInfo: {
      title: title || file.name.replace(/\.[^.]+$/, ''),
      url: `webpage-temp://${Date.now()}`,
      temporary: true,
      webpageTurn,
    },
  })
}

const convertCurrentPage = async (afterTurn = false) => {
  const { createReadableWebpageTxtFile } = await import('@private-sources')
  const snapshot = await getSnapshot()
  const currentUrl = snapshot?.url || currentFrameUrl()
  const result = await createReadableWebpageTxtFile(currentUrl, snapshot || '')
  status.value = (afterTurn ? t('online_turnedAndConvertedChars', '已翻页并转换 {count} 字') : t('online_convertedChars', '已转换 {count} 字')).replace('{count}', String(result.page.text.length))
  mode.value = 'reader'
  await nextTick()
  await mountConverted(result.file, result.page.title)
}

const webpageTurn = async (dir: 'prev' | 'next') => {
  if (busy.value) return
  busy.value = true
  turning.value = dir
  try {
    mode.value = 'web'
    status.value = dir === 'next' ? t('online_turningNext', '网页下一页中...') : t('online_turningPrev', '网页上一页中...')
    await clickPageTurn(dir)
    await convertCurrentPage(true)
  } catch (error: any) {
    showMessage(error?.message || t('online_turnConvertFailed', '网页翻页转换失败'), 3000, 'error')
    throw error
  } finally {
    busy.value = false
    turning.value = null
  }
}

const convert = async () => {
  busy.value = true
  try {
    await convertCurrentPage()
    showMessage(t('online_converted', '已转换为阅读模式'), 1400, 'info')
  } catch (error: any) {
    showMessage(error?.message || t('online_convertFailed', '转换失败'), 3000, 'error')
  } finally {
    busy.value = false
  }
}

const resize = () => readerApp?.resize?.()
const handleGoto = (event: Event) => {
  const cfi = (event as CustomEvent).detail?.cfi
  if (/^https:\/\/weread\.qq\.com\/web\/reader\//i.test(cfi || '')) void navigateWeread({ url: cfi }).catch((error: any) => showMessage(error?.message || t('online_wereadJumpFailed', '微信读书章节跳转失败'), 3000, 'error'))
}

const activateContext = () => {
  const context = props.context
  if (!context?.activeView) return
  setActiveReader(context.activeView, context.activeReader, context.settings, context.bookUrl || props.url)
  ;(window as any).__currentBookUrl = context.bookUrl || props.url
  window.dispatchEvent(new CustomEvent('sireader:tab-switched'))
}

const setupTabObserver = () => {
  let el = webPaneRef.value?.parentElement
  while (el) {
    if (el.hasAttribute('data-id')) {
      const header = document.querySelector<HTMLElement>(`li[data-type="tab-header"][data-id="${el.getAttribute('data-id')}"]`)
      if (header) {
        tabObserver = new MutationObserver(() => header.classList.contains('item--focus') && activateContext())
        tabObserver.observe(header, { attributes: true, attributeFilter: ['class'] })
      }
      return
    }
    el = el.parentElement
  }
}

onMounted(() => {
  if (!webPaneRef.value) return
  frame = createFrame(props.url)
  webPaneRef.value.appendChild(frame)
  const context = props.context
  if (context?.activeView) {
    context.setNavigator?.(navigateWeread)
    activateContext()
    setupTabObserver()
    context.init?.().catch((error: any) => showMessage(error?.message || t('online_loadContextFailed', '加载在线目录标注失败'), 3000, 'error'))
  }
  window.addEventListener('sireader:goto', handleGoto)
  window.addEventListener('blur', closeMenu)
  document.addEventListener('pointerdown', onOutsidePointer, true)
  document.addEventListener('keydown', onEscapeKey)
  document.addEventListener('fullscreenchange', syncFullscreen)
  if (isWereadPage.value) {
    themeObserver = new MutationObserver(() => syncSiyuanTheme())
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode', 'data-light-theme', 'data-dark-theme', 'class', 'style'] })
  }
})

onUnmounted(() => {
  window.removeEventListener('sireader:goto', handleGoto)
  window.removeEventListener('blur', closeMenu)
  document.removeEventListener('pointerdown', onOutsidePointer, true)
  document.removeEventListener('keydown', onEscapeKey)
  document.removeEventListener('fullscreenchange', syncFullscreen)
  themeObserver?.disconnect()
  themeObserver = null
  tabObserver?.disconnect()
  tabObserver = null
  if (props.context?.activeView) clearActiveReader(props.context.activeView)
  props.context?.destroy?.()
  readerApp?.unmount?.()
  frame?.remove?.()
  readerApp = null
  frame = null
})

defineExpose({ resize })
</script>

<style scoped>
.sr-online {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--b3-theme-background);
}
.sr-online__bar {
  flex: 0 0 auto;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-bottom: 1px solid var(--b3-border-color);
  background: color-mix(in srgb, var(--b3-theme-surface) 92%, transparent);
  box-sizing: border-box;
}
.sr-online__bar.is-floating {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 1;
  height: auto;
  padding: 3px 4px;
  border: 1px solid var(--b3-border-color);
  border-radius: 999px;
  background: color-mix(in srgb, var(--b3-theme-surface) 82%, transparent);
  box-shadow: 0 4px 14px #0002;
  backdrop-filter: blur(8px);
  opacity: .25;
  transition: opacity .18s, background .18s;
}
.sr-online__bar.is-floating:hover,
.sr-online__bar.is-floating.is-open {
  opacity: 1;
  background: color-mix(in srgb, var(--b3-theme-surface) 96%, transparent);
}
.sr-online__bar.is-floating .sr-online__btn {
  height: 24px;
  padding: 0 6px;
  border: 0;
  border-radius: 999px;
  background: transparent;
}
.sr-online__bar.is-floating .sr-online__btn:hover {
  background: var(--b3-list-hover);
}
.sr-online__menu { position: absolute; display: block; top: 40px; right: 12px; z-index: 2; min-width: 220px; max-height: calc(100% - 52px); padding: 4px; overflow-y: auto; border: 1px solid var(--b3-border-color); border-radius: 12px; background: color-mix(in srgb, var(--b3-theme-surface) 88%, transparent); box-shadow: 0 4px 14px #0002; backdrop-filter: blur(8px); }
.sr-online__menu .b3-menu__items, .sr-online__menu .b3-menu__item { background: transparent; }
.sr-online__menu .b3-menu__items { padding: 0; }
.sr-online__menu .b3-menu__item { border-radius: 8px; }
.sr-online__menu .b3-menu__item:hover { background: var(--b3-list-hover); }
.sr-online__menu .b3-menu__item--current { background: color-mix(in srgb, var(--b3-theme-primary) 14%, transparent); color: var(--b3-theme-primary); font-weight: 600; }
.sr-online__menu .b3-menu__item--current .b3-menu__accelerator { color: var(--b3-theme-primary); }
.sr-online__sub { padding-left: 24px; }
.sr-online__arrow { margin-left: 6px; transition: transform .15s; }
.sr-online__arrow.open { transform: rotate(90deg); }
.sr-online__pane {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.sr-online__title,
.sr-online__status {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
.sr-online__title {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--b3-theme-on-surface);
  font-weight: 600;
}
.sr-online__title span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sr-online__status {
  flex: 0 1 280px;
  color: var(--b3-theme-on-surface-light);
}
.sr-online__actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.sr-online__btn {
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 0 8px;
  border: 1px solid var(--b3-border-color);
  border-radius: 6px;
  background: var(--b3-theme-surface);
  color: var(--b3-theme-on-surface);
  font-size: 12px;
  cursor: pointer;
  box-sizing: border-box;
}
.sr-online__btn svg {
  width: 14px;
  height: 14px;
}
.sr-online__btn:hover {
  border-color: var(--b3-theme-primary);
  color: var(--b3-theme-primary);
}
.sr-online__btn.active {
  border-color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest);
  color: var(--b3-theme-primary);
}
.sr-online__btn:disabled {
  opacity: .55;
  cursor: not-allowed;
}
</style>

<style>
.sr-online-frame {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  border: 0;
}
</style>
