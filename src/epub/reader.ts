/**
 * Foliate Reader - 统一阅读器
 * 整合 View 创建、配置、标记管理等功能
 */

import type { Plugin } from 'siyuan'
import type { FoliateView, Location } from './types'
import type { ReaderSettings } from '@/composables/useSetting'
import { customFontUrl, getReaderTheme } from '@/composables/useSetting'
import { createTooltip, hideTooltip, showTooltip } from '@/marks/MarkManager'
import { EPUBSearch, getEpubTypographyCSS } from './helpers'
import { createTxtBook, isTxtSource } from '@/core/txt/book'
import { isMobile } from '@/utils/mobile'
import { FootnoteHandler } from 'foliate-js/footnotes.js'
import { diagnosticLog } from '@/core/diagnostics'

const groupBy = (iterable: Iterable<any>, callback: (value: any, index: number) => any, map = false) => {
  const groups: any = map ? new Map() : Object.create(null)
  let index = 0
  for (const value of iterable) {
    const key = callback(value, index++), group = map ? groups.get(key) : groups[key]
    group ? group.push(value) : map ? groups.set(key, [value]) : groups[key] = [value]
  }
  return groups
}
;(Object as any).groupBy ??= (items: Iterable<any>, callback: Function) => groupBy(items, callback as any)
;(Map as any).groupBy ??= (items: Iterable<any>, callback: Function) => groupBy(items, callback as any, true)

export interface ReaderOptions {
  container: HTMLElement
  settings: ReaderSettings
  plugin: Plugin
}

const resolveColor = (color: string) =>
  color.startsWith('var(')
    ? getComputedStyle(document.documentElement).getPropertyValue(color.slice(4, -1)).trim()
    : color

const resolveTheme = (theme: any) => ({ ...theme, bg: resolveColor(theme.bg), color: resolveColor(theme.color) })
const getTheme = (settings: ReaderSettings) =>
  resolveTheme(getReaderTheme(settings))
const getViewBackground = (theme: any) => theme.bgImg ? `${theme.bg} url("${theme.bgImg}") center/cover no-repeat` : theme.bg
const isDark = (c = '') => { const m = c.match(/\d+(\.\d+)?/g)?.slice(0, 3).map(Number); return !!m && (m[0] * 299 + m[1] * 587 + m[2] * 114) / 1000 < 128 }
const watchTheme = (cb: () => void) => {
  const refresh = () => requestAnimationFrame(cb), observer = new MutationObserver(refresh)
  const onLoad = ({ target }: Event) => target instanceof HTMLLinkElement && (['themeDefaultStyle', 'themeStyle'].includes(target.id) || target.href.includes('/appearance/themes/')) && refresh()
  const disconnect = observer.disconnect.bind(observer)
  observer.observe(document.documentElement, { attributeFilter: ['data-theme-mode', 'class'] })
  document.addEventListener('load', onLoad, true)
  observer.disconnect = () => (disconnect(), document.removeEventListener('load', onLoad, true))
  return observer
}

const getStyleTag = (id: string) =>
  document.getElementById(id) || Object.assign(document.head.appendChild(document.createElement('style')), { id })
const setAttr = (el: Element, name: string, value: string, on: any = true) => {
  if (!on) return el.hasAttribute(name) && el.removeAttribute(name)
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}
const numericMarker = /^[\[\(（【〔]?\d+[\]\)）】〕]?$|^[①-⑳*]$/
const inlineFootnoteSelector = '.js_readerFooterNote,.zhangyue-footnote,.duokan-footnote,.qqreader-footnote'
const footnoteLinkClasses = ['duokan-footnote', 'footnote-link', 'footnote']
const footnoteSelector = `${inlineFootnoteSelector},.footnote-link,.footnote`
const epubTypeOf = (el: Element) => el.getAttribute('epub:type') || el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || el.getAttribute('type') || ''
const footnoteId = (href = '') => { const id = href.split('#')[1] || ''; try { return decodeURIComponent(id) } catch { return id } }
const shouldCheckAsFootnote = (anchor: HTMLAnchorElement) =>
  !anchor.closest('nav') && numericMarker.test(anchor.textContent?.trim() || '')
const normalizeFootnoteTypes = (doc?: Document) => {
  doc?.querySelectorAll('[type~="noteref"],[type~="footnote"],[type~="endnote"],[type~="note"],[type~="rearnote"]').forEach(el => {
    const type = el.getAttribute('type')
    if (type && !el.getAttribute('epub:type')) el.setAttribute('epub:type', type)
  })
  doc?.querySelectorAll('aside,section').forEach(el => {
    if (/\b(footnote|endnote|rearnote)\b/.test(epubTypeOf(el)) || /\bdoc-(footnote|endnote)\b/.test(el.getAttribute('role') || '')) {
      if (el.matches('aside')) el.classList.add('epubtype-footnote')
      el.setAttribute('data-sr-footnote', 'true')
    }
  })
}
const getInlineFootnote = (target: Element | null) => {
  const element = target?.closest?.(inlineFootnoteSelector) as HTMLElement | null
  if (!element || element.closest('a[href]')) return null
  const text = (element.getAttribute('data-wr-footernote') || element.getAttribute('zy-footnote') || element.querySelector('img')?.alt || element.getAttribute('alt') || (target as HTMLElement | null)?.getAttribute?.('alt') || element.textContent || '').trim()
  return text ? { element, text } : null
}
const footnotePopupStyles = `
  .duokan-footnote-content,.duokan-footnote-item{display:block!important}
  body{padding:1em!important;overflow-wrap:break-word;font-size:13px!important;line-height:1.7!important;color:var(--b3-theme-on-surface)!important;background:var(--b3-theme-surface)!important}
  a:any-link{text-decoration:none;padding:unset;margin:unset;color:var(--b3-theme-primary)!important}
  ol{margin:0;padding:0}
  p,li,blockquote,dd{margin:unset!important;text-indent:unset!important}
  div{margin:unset!important;padding:unset!important}
  dt{font-weight:bold;line-height:1.6}
  .epubtype-footnote,aside[epub|type~="endnote"],aside[epub|type~="footnote"],aside[epub|type~="note"],aside[epub|type~="rearnote"]{display:block}
`

const anchorCoords = (el: Element) => {
  const rect = el.getBoundingClientRect()
  const frame = (el.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | null)?.getBoundingClientRect()
  return { x: (frame?.left || 0) + rect.left, y: (frame?.top || 0) + rect.bottom + 8 }
}
const isFootnoteClick = (target: Element | null) => {
  const a = target?.closest?.('a')
  const key = [a?.className, a?.id, a?.getAttribute('href'), a?.getAttribute('type'), a?.getAttribute('role'), a?.getAttribute('epub:type'), a?.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type')].join(' ')
  return !!target?.closest?.(`sup,${footnoteSelector}`) || /\b(doc-)?(note|noteref|footnote|endnote|rearnote|biblio(ref|entry)?)\b|fn\d/i.test(key)
}

const mediaTarget = (target: (Element & { title?: string }) | null) => {
  if (!target || isFootnoteClick(target)) return null
  if (target.localName === 'img') return { type: 'image', el: target, image: (target as HTMLImageElement).currentSrc || (target as HTMLImageElement).src, text: (target as HTMLImageElement).alt || target.title || '图片标注' }
  const svgImage = target.localName === 'image' ? target : target.closest('image') || target.closest('svg')?.querySelector('image')
  const href = svgImage?.getAttribute('href') || svgImage?.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
  if (href) return { type: 'image', el: svgImage as Element, image: /^data:|^blob:|^[a-z]+:/i.test(href) ? href : new URL(href, target.ownerDocument.baseURI).href, text: '图片标注' }
  const table = target.localName === 'table' ? target : target.closest('table')
  return table ? { type: 'table', el: table, html: table.outerHTML, text: table.textContent?.replace(/\s+/g, ' ').trim() || '表格' } : null
}

const recoverTransformErrors = (book: any) => book?.transformTarget?.addEventListener('data', (event: Event) => {
  const { detail } = event as CustomEvent
  detail.data = Promise.resolve(detail.data).catch(e => { diagnosticLog('warn', 'epub.asset.missing', { name: detail.name, error: e?.message || String(e) }); return '' })
})
let openQueue = Promise.resolve()
const enqueueOpen = <T>(task: () => Promise<T>) => {
  const next = openQueue.catch(() => {}).then(task)
  openQueue = next.catch(() => {}).then(() => {})
  return next
}

const readText = (value: any): string => {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map(readText).find(Boolean) || ''
  if (value && typeof value === 'object') return readText(value.label ?? value.name ?? value.value ?? value.text ?? '')
  return ''
}
const sourceNameOf = (source: File | string | any) => source instanceof File
  ? source.name
  : typeof source === 'string'
    ? source.split(/[?#]/)[0]
    : ''
const isKnownEbookSource = (source: File | string | any) => /\.(epub|mobi|azw3|azw|fb2|cbz)$/i.test(sourceNameOf(source))

function createFoliateView(container: HTMLElement): FoliateView {
  const view = document.createElement('foliate-view') as FoliateView
  view.style.cssText = 'display:block;width:100%;height:100%'
  view.setAttribute('persist', 'false')
  container.appendChild(view)
  return view
}

function getLayoutMetrics(settings: ReaderSettings) {
  const { viewMode = 'single', layoutSettings: layout } = settings
  const scroll = viewMode === 'scroll'
  const legacyMargin = layout?.headerFooterMargin ?? 0
  return {
    scroll,
    columns: isMobile() || scroll || viewMode === 'single' ? 1 : 2,
    gap: Math.max(0, layout?.gapPercent ?? layout?.gap ?? 5),
    margins: {
      top: Math.max(0, layout?.marginTopPx ?? legacyMargin),
      right: Math.max(0, layout?.marginRightPx ?? legacyMargin),
      bottom: Math.max(0, layout?.marginBottomPx ?? legacyMargin),
      left: Math.max(0, layout?.marginLeftPx ?? legacyMargin),
    },
  }
}

function configureView(view: FoliateView, settings: ReaderSettings) {
  const renderer = view.renderer
  if (!renderer) return
  const { pageAnimation = 'push', visualSettings } = settings
  if (view.isFixedLayout) {
    applyVisualFilter(visualSettings)
    return
  }
  const pageTurnStyle = pageAnimation === 'slide' || pageAnimation === 'curl' ? pageAnimation : 'push'
  const { scroll, columns, gap, margins } = getLayoutMetrics(settings)
  setAttr(view, 'flow', scroll ? 'scrolled' : 'paginated')
  setAttr(renderer, 'flow', scroll ? 'scrolled' : 'paginated')
  // 透传 Readest/foliate-js 原生 max-inline-size 实现自适应居中栏宽（0 为不限宽：单页/滚动铺满、双页沿用原生 720px 单栏上限）
  const maxInline = Number(settings.layoutSettings?.maxInlineSize) || 0
  setAttr(renderer, 'max-inline-size', maxInline >= 320 ? `${maxInline}px` : '10000px', maxInline >= 320 || columns === 1)
  setAttr(renderer, 'max-column-count', String(columns))
  const animated = !scroll && pageAnimation !== 'none'
  setAttr(renderer, 'animated', '', animated)
  setAttr(renderer, 'turn-style', pageTurnStyle, animated && pageTurnStyle !== 'push')
  setAttr(renderer, 'gap', columns > 1 ? `${gap}%` : '0%')
  for (const side of ['top', 'right', 'bottom', 'left'] as const) setAttr(renderer, `margin-${side}`, `${margins[side]}px`)
  applyVisualFilter(visualSettings)
  applyViewTheme(view, getTheme(settings))
}

function applyVisualFilter(visual: any = {}) {
  const filters = [
    visual.brightness !== 1 && `brightness(${visual.brightness})`,
    visual.contrast !== 1 && `contrast(${visual.contrast})`,
    visual.sepia > 0 && `sepia(${visual.sepia})`,
    visual.saturate !== 1 && `saturate(${visual.saturate})`,
    visual.invert && 'invert(1) hue-rotate(180deg)'
  ].filter(Boolean)
  const css = `
    foliate-view::part(container){background:transparent!important}
    foliate-view[flow="scrolled"]::part(container){grid-column:1/-1!important}
    foliate-view::part(filter){${filters.length ? `filter:${filters.join(' ')}` : ''}}
  `
  const tag = getStyleTag('sireader-visual-filter')
  if (tag.textContent !== css) tag.textContent = css
}

function applyViewTheme(view: FoliateView, theme: any) {
  const bg = getViewBackground(theme)
  const pageBg = theme.bgImg ? 'transparent' : bg
  Object.assign(view.style, { background: bg, color: theme.color })
  Object.assign(view.renderer?.style || {}, { background: pageBg, color: theme.color })
  if (view.parentElement) view.parentElement.style.background = bg
}

const BASE_EPUB_CSS = `
  html{box-sizing:border-box!important;hanging-punctuation:allow-end last;orphans:2;widows:2}
  html,body{-webkit-text-size-adjust:none;text-size-adjust:none}
  body{margin:0!important;padding:unset;overflow:unset;box-sizing:border-box!important}
  [align="left"]{text-align:left}
  [align="right"]{text-align:right}
  [align="center"]{text-align:center}
  [align="justify"]{text-align:justify}
  :is(hgroup,header) p{text-align:unset;hyphens:unset}
  div.left *,p.left *{text-align:left}
  div.right *,p.right *{text-align:right}
  div.center *,p.center *{text-align:center}
  div.justify *,p.justify *{text-align:justify}
  img,svg,p:has(img),figure,figure *{background-color:transparent!important}
  p:has(img){text-indent:0!important;margin:0!important}
  p>font:only-child{display:flow-root}
  pre,code,kbd{font-family:monospace;font-variant-ligatures:none;white-space:pre-wrap!important}
  aside[epub|type~="footnote"],
  aside[epub|type~="endnote"],
  aside[epub|type~="note"],
  aside[epub|type~="rearnote"],
  section[epub|type~="footnote"],
  section[epub|type~="endnote"],
  section[epub|type~="rearnote"],
  [role~="doc-footnote"],
  [role~="doc-endnote"],
  .epubtype-footnote,
  .duokan-footnote-content,
  .duokan-footnote-item,
  [data-sr-footnote]{display:none!important}
`

function applyCustomCSS(view: FoliateView, settings: ReaderSettings) {
  if (view.isFixedLayout) return
  const {
    textSettings: text = { fontFamily: 'inherit', fontSize: 16, fontWeight: 400, letterSpacing: 0, customFont: { fontFamily: '', fontFile: '' } }
  } = settings
  const theme = getTheme(settings)
  const mobile = isMobile()
  const dark = isDark(theme.bg)
  const customFont = text.fontFamily === 'custom' ? text.customFont?.fontFamily : ''
  const font = customFont ? `"${customFont}", sans-serif` : text.fontFamily || 'serif'
  const overrideFont = Boolean(text.overrideFont)
  const fontFile = text.customFont?.fontFile || ''
  const fontFace = customFont && fontFile && !fontFile.startsWith('local:')
    ? `@font-face{font-family:"${customFont}";src:url("${location.origin + customFontUrl(fontFile)}");font-display:swap}`
    : ''
  const contentBackground = getViewBackground(theme)
  const css = [
    `@namespace epub "http://www.idpf.org/2007/ops";`,
    fontFace,
    BASE_EPUB_CSS,
    `html{color-scheme:${dark ? 'dark' : 'light'};--theme-bg-color:${theme.bg};${mobile ? '-webkit-touch-callout:none!important;' : ''}}`,
    `html,body{color:${theme.color}!important;background:${contentBackground}!important;background-color:${theme.bg}!important}`,
    mobile ? `body{width:100%!important;min-width:100%!important;max-width:none!important;display:block!important}body>*{max-width:100%!important}img,svg,video,table,pre,code{max-width:100%!important}` : '',
    [.5, .75, 1, 1.2, 1.5, 2, 3].map((scale, i) => `font[size="${i + 1}"]{font-size:${i === 0 ? Math.max(8, text.fontSize * scale) : text.fontSize * scale}px}`).join(''),
    overrideFont ? `body *:not(pre):not(code):not(kbd):not(.code):not(pre *):not(code *):not(kbd *):not(.code *){font-family:${font}!important}` : '',
    getEpubTypographyCSS(settings),
  ].join('')
  const renderer = view.renderer as any
  const styles = [`html{font-family:${font};font-size:${text.fontSize}px;font-weight:${text.fontWeight};line-height:${settings.paragraphSettings.lineHeight}}`, css]
  const signature = JSON.stringify(styles)
  if (renderer?.__sireaderStyleSig !== signature) {
    renderer?.setStyles?.(styles)
    renderer && (renderer.__sireaderStyleSig = signature)
  }
}

function getCurrentLocation(view: FoliateView): Location | null {
  try {
    const renderer = view.renderer as any
    if (renderer?.index !== undefined) return { index: renderer.index ?? 0, fraction: renderer.fraction ?? 0, cfi: view.lastLocation?.cfi }
    return view.lastLocation ? { index: view.lastLocation.index ?? 0, fraction: view.lastLocation.fraction ?? 0, cfi: view.lastLocation.cfi } : null
  } catch (error) {
    console.error('[FoliateView] Failed to get location:', error)
    return null
  }
}

export class FoliateReader {
  private view: FoliateView
  private settings: ReaderSettings
  private plugin: Plugin
  private eventListeners = new Map<string, Set<Function>>()
  private themeObserver?: MutationObserver
  private footnote = new FootnoteHandler()
  private footnoteAnchor: HTMLElement | null = null
  private footnoteHref = ''
  private destroyed = false
  private layoutActivity = { relocations: 0 }
  private loadedDocs = new WeakSet<Document>()
  private lastCfi = ''
  private reloading = false
  private onSettingsChanged = (event: Event) => this.updateSettings((event as CustomEvent).detail)
  private closeFootnote = () => document.querySelectorAll<HTMLElement>('[data-footnote-tooltip]').forEach(el => Object.assign(el.style, { display: 'none', opacity: '0', transform: 'translateY(-8px)' }))
  private closeFloaters = () => { this.closeFootnote(); this.emit('content-interaction') }
  private syncThemeObserver = (auto: boolean) => auto
    ? this.themeObserver ||= watchTheme(() => this.applySettings())
    : (this.themeObserver?.disconnect(), this.themeObserver = undefined)

  public marks: any
  public searchManager: EPUBSearch

  constructor(options: ReaderOptions) {
    this.settings = options.settings
    this.plugin = options.plugin
    this.view = createFoliateView(options.container)
    this.searchManager = new EPUBSearch(this.view)
    this.setupEventListeners()
    this.listenToSettingsChanges()
  }

  async open(file: File | string | any | (() => Promise<File | string | any>), format?: string, initialLocation?: string | number) {
    await enqueueOpen(async () => {
      if (this.destroyed) return
      const input = typeof file === 'function' ? await file() : file
      const source = (isTxtSource(input) || (format === 'txt' && !isKnownEbookSource(input))) ? await createTxtBook(input) : input
      if (this.destroyed) return
      await this.view.open(source)
      if (this.destroyed) return this.view.close?.()
      recoverTransformErrors(this.view.book)
      this.applySettings()
      await this.view.init?.(initialLocation != null ? { lastLocation: initialLocation } : {})
      if (this.destroyed) return this.view.close?.()
      diagnosticLog('debug', 'epub.opened', { title: readText(this.view.book?.metadata?.title) })
      this.emit('loaded', { book: this.view.book })
    })
  }

  /** 主题/滤镜只在设置变化或打开时应用 */
  private applySettings() {
    if (this.destroyed) return
    configureView(this.view, this.settings)
    applyCustomCSS(this.view, this.settings)
  }

  /** 思源分屏移动标签会 reparent DOM 导致 iframe 被浏览器重载；仅在此场景下按原 CFI 原地重建 renderer，日常缩放完全交由 foliate 原生处理 */
  resize = () => {
    if (!this.destroyed && !this.reloading && this.hasReloadedIframe()) void this.reloadRenderer()
  }

  private hasReloadedIframe() {
    const frames = this.view.renderer?.shadowRoot?.querySelectorAll('iframe')
    return !!frames?.length && Array.from(frames).some(
      frame => frame.style.visibility === 'visible' && frame.contentDocument && !this.loadedDocs.has(frame.contentDocument)
    )
  }

  private async reloadRenderer() {
    if (this.reloading || this.destroyed || !this.view.book) return
    this.reloading = true
    const cfi = this.lastCfi || (this.view.lastLocation as any)?.cfi
    const book = this.view.book
    try {
      this.view.close?.()
      await this.view.open(book)
      if (this.destroyed) return
      this.applySettings()
      await this.view.init?.(cfi ? { lastLocation: cfi } : {})
    } finally {
      this.reloading = false
    }
  }

  private handleLoad(detail: any) { if (detail?.doc) this.loadedDocs.add(detail.doc); normalizeFootnoteTypes(detail?.doc); this.bindContentMedia(detail?.doc, detail?.index); this.emit('load', detail) }

  private cfiFor(doc: Document, index: number | undefined, node: Node) {
    try { const range = doc.createRange(); range.selectNode(node); return index !== undefined ? (this.view as any).getCFI(index, range) : '' } catch { return '' }
  }

  private bindContentMedia(doc?: Document, index?: number) {
    if (!doc) return
    doc.querySelectorAll('img').forEach((img: HTMLImageElement) => { img.onerror = () => { img.style.display = 'none' } })
    if ((doc as any).__sireaderImageMenu) return
    ;(doc as any).__sireaderImageMenu = true
    const emitMedia = (event: MouseEvent, media: any, name: string) => {
      const rect = (doc.defaultView?.frameElement as HTMLIFrameElement | null)?.getBoundingClientRect()
      this.emit(name, { item: { id: '', type: 'note', format: 'epub', cfi: this.cfiFor(doc, index, media.el), text: media.text, image: media.image, html: media.html, chapter: this.view.lastLocation?.tocItem?.label || '' }, x: event.clientX + (rect?.left || 0), y: event.clientY + (rect?.top || 0) })
    }
    const openMenu = (event: MouseEvent) => {
      const media = mediaTarget(event.target as Element | null)
      if (!media) return false
      this.closeFloaters()
      event.preventDefault(); event.stopPropagation()
      emitMedia(event, media, media.type === 'table' ? 'table-menu' : 'image-menu')
      return true
    }
    doc.addEventListener('contextmenu', openMenu as EventListener)
    doc.addEventListener('click', ((event: MouseEvent) => {
      const target = event.target as Element | null
      const note = getInlineFootnote(target)
      if (note) return event.preventDefault(), event.stopPropagation(), this.renderFootnoteContent(note.element, note.text)
      const media = mediaTarget(target)
      if (!media) return target?.closest?.('a[href]') ? undefined : this.closeFloaters()
      this.closeFloaters()
      event.preventDefault(); event.stopPropagation()
      emitMedia(event, media, media.type === 'table' ? 'table-open' : 'image-open')
    }) as EventListener)
  }

  private setupEventListeners() {
    this.footnote.addEventListener('before-render', ((e: CustomEvent) => {
      const view = e.detail.view as FoliateView
      view.style.cssText = 'display:block;width:100%;height:88px'
      view.addEventListener('link', ((event: CustomEvent) => {
        event.preventDefault()
        const tooltip = this.getFootnoteTooltip()
        hideTooltip(tooltip, 0)
        const id = footnoteId(this.footnoteHref)
        if (id && event.detail.a?.id === id) return
        if (event.detail.href) void this.view.goTo(event.detail.href).catch(() => {})
      }) as EventListener)
      const tooltip = this.getFootnoteTooltip()
      ;(tooltip.querySelector('foliate-view') as any)?.close?.()
      // 先保持隐藏占位以便 foliate-view 获得真实宽度排版，render 时再显示
      Object.assign(tooltip.style, { display: 'block', visibility: 'hidden', opacity: '0' })
      tooltip.innerHTML = createTooltip({
        icon: '#iconMark',
        iconColor: '#ef4444',
        title: this.plugin.i18n.footnote || '脚注',
        content: '<div data-footnote-content style="height:88px;overflow:auto;user-select:text"></div>',
      })
      tooltip.querySelector('[data-footnote-content]')?.append(view)
      for (const [k, v] of [['flow', 'scrolled'], ['no-preload', ''], ['no-background', ''], ['max-inline-size', '10000px'], ['margin-top', '0px'], ['margin-right', '0px'], ['margin-bottom', '0px'], ['margin-left', '0px'], ['gap', '0%']]) {
        view.renderer?.setAttribute?.(k, v)
      }
      view.renderer?.setStyles?.(`@namespace epub "http://www.idpf.org/2007/ops";${footnotePopupStyles}`)
    }) as EventListener)
    this.footnote.addEventListener('render', ((e: CustomEvent) => this.renderFootnote(e.detail)) as EventListener)
    this.view.addEventListener('relocate', ((e: CustomEvent) => {
      // 忽略重建中以及 DOM reparenting 导致 iframe 重载后的无效 relocate，避免覆盖真实阅读位置
      if (this.destroyed || this.reloading || this.hasReloadedIframe()) return
      if (e.detail?.cfi) this.lastCfi = e.detail.cfi
      this.layoutActivity.relocations++
      this.emit('relocate', e.detail)
    }) as EventListener)
    this.view.addEventListener('load', ((e: CustomEvent) => this.handleLoad(e.detail)) as EventListener)
    this.view.addEventListener('external-link', ((e: CustomEvent) => this.emit('external-link', e.detail)) as EventListener)

    this.view.addEventListener('link', ((e: CustomEvent) => {
      const { a, href } = e.detail
      if (!a || !href) return this.emit('link', e.detail)
      this.closeFloaters()
      // 指向更靠前锚点/章节的链接是注释回跳，直接放行给 foliate 原生跳转
      if (this.isBacklink(a, href)) return this.emit('link', e.detail)
      this.footnoteAnchor = a
      if (footnoteLinkClasses.some(cls => a.classList.contains(cls)) || shouldCheckAsFootnote(a)) e.detail.follow = true
      const handled = this.footnote.handle(this.view.book, e as any)
      if (handled) return handled.catch(() => { this.closeFootnote(); return this.view.goTo(href) })
      this.emit('link', e.detail)
    }) as EventListener)
  }

  private isBacklink(anchor: HTMLAnchorElement, href: string) {
    const id = footnoteId(href)
    const doc = anchor.ownerDocument
    const target = id ? (doc.getElementById(id) || doc.querySelector(`[name="${CSS.escape(id)}"]`)) : null
    if (target) return !!(target.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING)
    const cur = this.view.renderer?.getContents?.()?.find((c: any) => c.doc === doc)?.index ?? this.view.lastLocation?.index
    const dest = this.view.book?.resolveHref?.(href)?.index
    return typeof cur === 'number' && typeof dest === 'number' && dest < cur
  }

  private getFootnoteTooltip() {
    let tooltip = document.querySelector('[data-footnote-tooltip]') as HTMLDivElement | null
    if (tooltip) return tooltip
    tooltip = document.createElement('div')
    tooltip.setAttribute('data-footnote-tooltip', '')
    tooltip.style.cssText = 'position:fixed;display:none;width:min(360px,calc(100vw - 20px));background:var(--b3-theme-surface);border:1px solid var(--b3-border-color);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:99999;pointer-events:auto;overflow:hidden;transition:all .2s'
    document.body.appendChild(tooltip)
    return tooltip
  }

  private renderFootnoteContent(anchor: HTMLElement, value: string) {
    const tooltip = this.getFootnoteTooltip()
    ;(tooltip.querySelector('foliate-view') as any)?.close?.()
    tooltip.innerHTML = createTooltip({ icon: '#iconMark', iconColor: '#ef4444', title: this.plugin.i18n.footnote || '脚注', content: '<div data-footnote-content style="max-height:min(360px,calc(100vh - 120px));overflow:auto;user-select:text;padding:14px;font-size:13px;line-height:1.7;white-space:pre-wrap"></div>' })
    tooltip.querySelector('[data-footnote-content]')!.textContent = value
    const { x, y } = anchorCoords(anchor)
    tooltip.style.visibility = 'visible'
    showTooltip(tooltip, x, y)
  }

  private renderFootnote({ view, href, type, target }: any) {
    const a = this.footnoteAnchor
    if (!a) return
    this.footnoteHref = href || ''
    const tooltip = this.getFootnoteTooltip()
    const i = this.plugin.i18n
    const title = type === 'endnote' ? i.endnote || '尾注' : type === 'biblioentry' ? i.reference || '参考' : type === 'definition' ? i.glossary || '术语' : i.footnote || '脚注'
    const header = document.createElement('div')
    header.innerHTML = createTooltip({
      icon: '#iconMark',
      iconColor: '#ef4444',
      title: `${title} (${i.clickToJump || '点击跳转'})`,
      content: '',
      id: target?.id ? `#${target.id}` : '',
    })
    tooltip.firstElementChild?.replaceWith(header.firstElementChild!)
    const content = tooltip.querySelector<HTMLElement>('[data-footnote-content]')
    if (content && !content.contains(view)) content.append(view)
    let adjustments = 0
    view.addEventListener('relocate', () => {
      if (!content || adjustments++ >= 3) return
      const height = Math.max(48, Math.min(Math.ceil(view.renderer?.viewSize || 88), 360, window.innerHeight - 120))
      view.style.height = content.style.height = `${height}px`
    })
    const popupHeader = tooltip.firstElementChild as HTMLElement | null
    if (popupHeader) {
      popupHeader.style.cursor = 'pointer'
      popupHeader.onclick = () => { hideTooltip(tooltip, 0); this.goTo(href).catch(() => {}) }
    }
    const { x, y } = anchorCoords(a)
    let timer: any
    tooltip.style.visibility = 'visible'
    showTooltip(tooltip, x, y)
    a.onmouseenter = () => { clearTimeout(timer); tooltip.style.visibility = 'visible'; showTooltip(tooltip, x, y) }
    a.onmouseleave = () => { timer = setTimeout(() => hideTooltip(tooltip), 100) }
    tooltip.onmouseenter = () => clearTimeout(timer)
    tooltip.onmouseleave = () => hideTooltip(tooltip)
  }

  private listenToSettingsChanges() {
    window.addEventListener('sireaderSettingsUpdated', this.onSettingsChanged)
    this.syncThemeObserver(this.settings.theme === 'auto')
  }

  private check = () => !this.destroyed && !!this.view.book && !!this.view.renderer

  async goTo(target: string | number | Location) { return this.check() ? await this.view.goTo(target) : null }
  async goLeft() { this.check() && await this.view.goLeft() }
  async goRight() { this.check() && await this.view.goRight() }
  async prev(distance?: number) { this.check() && await this.view.prev(distance) }
  async next(distance?: number) { this.check() && await this.view.next(distance) }
  async goToFraction(fraction: number) { this.check() && await this.view.goToFraction(fraction) }

  getLocation = () => getCurrentLocation(this.view)
  getProgress = () => this.view.lastLocation

  async *search(query: string, options?: any) {
    yield* this.searchManager.search(query, options)
  }

  clearSearch = () => this.searchManager.clear()
  nextSearchResult = () => this.searchManager.next()
  prevSearchResult = () => this.searchManager.prev()

  on(event: string, cb: Function) {
    (this.eventListeners.get(event) || (this.eventListeners.set(event, new Set()), this.eventListeners.get(event)!)).add(cb)
  }

  off = (event: string, cb: Function) => this.eventListeners.get(event)?.delete(cb)
  private emit(event: string, data?: any) {
    this.eventListeners.get(event)?.forEach(cb => {
      try { cb(data) } catch (error) { console.error(`[Reader] Event error (${event}):`, error) }
    })
  }

  updateSettings(settings: ReaderSettings) {
    if (this.destroyed) return
    this.syncThemeObserver(settings.theme === 'auto')
    this.settings = settings
    this.applySettings()
  }

  getBook = () => this.view.book
  getView = () => this.view

  async destroy() {
    if (this.destroyed) return
    this.destroyed = true
    window.removeEventListener('sireaderSettingsUpdated', this.onSettingsChanged)
    this.themeObserver?.disconnect()
    this.eventListeners.clear()
    // Stop layout synchronously, before waiting for persistence or network work.
    this.view.close?.()
    diagnosticLog('debug', 'epub.closed', { title: readText(this.view.book?.metadata?.title), ...this.layoutActivity })
    try { await this.marks?.destroy() }
    finally {
      this.view.book?.destroy?.()
      this.view.remove()
    }
  }
}

export async function createReader(options: ReaderOptions): Promise<FoliateReader> {
  await import('foliate-js/view.js')
  return new FoliateReader(options)
}
