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
const numericMarker = /^.{0,2}\d+$/
const inlineFootnoteSelector = '.js_readerFooterNote,.zhangyue-footnote,.duokan-footnote,.qqreader-footnote'
const footnoteLinkClasses = ['duokan-footnote', 'footnote-link', 'footnote']
const footnoteSelector = `${inlineFootnoteSelector},.footnote-link,.footnote`
const epubTypeOf = (el: Element) => el.getAttribute('epub:type') || el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || el.getAttribute('type') || ''
const footnoteId = (href = '') => { const id = href.split('#')[1] || ''; try { return decodeURIComponent(id) } catch { return id } }
const hasToken = (value: string, tokens: string[]) => value.split(/\s+/).some(token => tokens.includes(token))
const isExplicitFootnoteReference = (el: Element) => hasToken(epubTypeOf(el), ['noteref', 'biblioref', 'glossref']) || hasToken(el.getAttribute('role') || '', ['doc-noteref', 'doc-biblioref', 'doc-glossref'])
const shouldCheckAsFootnote = (anchor: HTMLAnchorElement) => {
  if (!numericMarker.test(anchor.textContent?.trim() || '')) return false
  for (let container = anchor.parentElement, depth = 0; container && depth < 3; container = container.parentElement, depth++) {
    if ([...container.querySelectorAll('a')].filter(link => link !== anchor && numericMarker.test(link.textContent?.trim() || '')).length >= 2) return false
  }
  return true
}
const normalizeFootnoteTypes = (doc?: Document) => {
  doc?.querySelectorAll('[type~="noteref"],[type~="footnote"],[type~="endnote"],[type~="note"],[type~="rearnote"]').forEach(el => {
    const type = el.getAttribute('type')
    if (type && !el.getAttribute('epub:type')) el.setAttribute('epub:type', type)
  })
  const ids = new Set<string>()
  doc?.querySelectorAll('aside,section').forEach(el => {
    if (/\b(footnote|endnote|rearnote)\b/.test(epubTypeOf(el)) || /\bdoc-(footnote|endnote)\b/.test(el.getAttribute('role') || '')) {
      if (el.matches('aside')) el.classList.add('epubtype-footnote')
      el.setAttribute('data-sr-footnote', 'true')
      if (el.id) ids.add(el.id)
    }
  })
  if (ids.size) doc?.querySelectorAll('a[href]').forEach(anchor => {
    const role = anchor.getAttribute('role') || ''
    if (ids.has(footnoteId(anchor.getAttribute('href') || '')) && !role.split(/\s+/).includes('doc-noteref')) anchor.setAttribute('role', `${role} doc-noteref`.trim())
  })
}
const sameDocumentFootnote = (anchor: HTMLAnchorElement) => {
  const target = anchor.ownerDocument.getElementById(footnoteId(anchor.getAttribute('href') || ''))
  if (!target) return null
  const source = anchor.closest('[id]')
  const sourceId = source?.id
  if (!sourceId) return null
  const linkedBack = [...target.querySelectorAll<HTMLAnchorElement>('a[href]')].some(link => footnoteId(link.getAttribute('href') || '') === sourceId)
  return linkedBack ? target : null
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
  detail.data = Promise.resolve(detail.data).catch(e => { const error = new Error(`Failed to load ${detail.name}`) as Error & { cause?: unknown }; error.cause = e; console.error(error); return '' })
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
    fillWidth: Boolean(layout?.fillWidth),
    margins: {
      top: Math.max(0, layout?.marginTopPx ?? legacyMargin),
      right: Math.max(0, layout?.marginRightPx ?? legacyMargin),
      bottom: Math.max(0, layout?.marginBottomPx ?? legacyMargin),
      left: Math.max(0, layout?.marginLeftPx ?? legacyMargin),
    },
  }
}

/** 单栏可读性下限：容器放不下两栏这个宽度时，双页自动退回单栏 */
const MIN_COLUMN_WIDTH = 340

function configureView(view: FoliateView, settings: ReaderSettings) {
  const renderer = view.renderer
  if (!renderer) return
  const { pageAnimation = 'push', visualSettings } = settings
  if (view.isFixedLayout) {
    applyVisualFilter(visualSettings)
    return
  }
  const pageTurnStyle = pageAnimation === 'slide' || pageAnimation === 'curl' ? pageAnimation : 'push'
  const { scroll, columns: wantedColumns, gap, margins, fillWidth } = getLayoutMetrics(settings)
  setAttr(view, 'flow', scroll ? 'scrolled' : 'paginated')
  setAttr(renderer, 'flow', scroll ? 'scrolled' : 'paginated')
  // 栏数按设置走，但保留可读性下限：放不下两栏时自动退单栏（和 foliate 原生自适应一致）。
  // max-inline-size 始终等于真正的单栏宽 → CSS 的 column-width 与栏数一致，不会溢出裁切。
  const content = Math.max(1, view.clientWidth - margins.left - margins.right)
  const gapPx = Math.round(view.clientWidth * gap / 100)
  const columns = Math.max(1, Math.min(wantedColumns, Math.floor((content + gapPx) / (MIN_COLUMN_WIDTH + gapPx))))
  const perColumn = Math.floor((content - gapPx * (columns - 1)) / columns)
  // 单栏且未开「铺满宽度」时保留 foliate 的 720px 行宽上限
  const inlineSize = fillWidth || columns > 1 ? Math.max(1, perColumn) : Math.max(1, Math.min(720, perColumn))
  setAttr(renderer, 'max-inline-size', `${inlineSize}px`)
  setAttr(renderer, 'max-column-count', String(columns))
  const animated = !scroll && pageAnimation !== 'none'
  setAttr(renderer, 'animated', '', animated)
  setAttr(renderer, 'turn-style', pageTurnStyle, animated && pageTurnStyle !== 'push')
  setAttr(renderer, 'gap', `${gap}%`)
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
  getStyleTag('sireader-visual-filter').textContent = `
    foliate-view::part(container){background:transparent!important}
    foliate-view[flow="scrolled"]::part(container){grid-column:1/-1!important}
    foliate-view::part(filter){${filters.length ? `filter:${filters.join(' ')}` : ''}}
  `
}

function applyViewTheme(view: FoliateView, theme: any) {
  const bg = getViewBackground(theme)
  const pageBg = theme.bgImg ? 'transparent' : bg
  view.style.setProperty('--sr-epub-bg', bg)
  view.style.setProperty('--sr-epub-page-bg', pageBg)
  Object.assign(view.style, { background: bg, color: theme.color })
  Object.assign(view.renderer?.style || {}, { background: pageBg, color: theme.color })
  if (view.parentElement) view.parentElement.style.background = bg
}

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
  const localFont = fontFile.startsWith('local:')
  const fontUrl = customFont && !localFont ? location.origin + customFontUrl(fontFile) : ''
  const fontFace = customFont && !localFont ? `@font-face{font-family:"${customFont}";src:url("${fontUrl}");font-display:swap}` : ''
  const contentBackground = getViewBackground(theme)
  const css = [
    `@namespace epub "http://www.idpf.org/2007/ops";`,
    fontFace,
    `
    html{
      color-scheme:${dark ? 'dark' : 'light'};
      background:${contentBackground}!important;
      background-color:${theme.bg}!important;
      box-sizing:border-box!important;
      hanging-punctuation:allow-end last;
      orphans:2;
      widows:2;
      ${mobile ? '-webkit-touch-callout:none!important;' : ''}
    }
    html,body{color:${theme.color}!important;background:${contentBackground}!important;background-color:${theme.bg}!important;-webkit-text-size-adjust:none;text-size-adjust:none}
    body{
      color:${theme.color}!important;
      margin:0!important;
      padding:unset;
      overflow:unset;
      box-sizing:border-box!important;
      ${mobile ? 'width:100%!important;min-width:100%!important;max-width:none!important;display:block!important;' : ''}
    }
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
    ${[.5, .75, 1, 1.2, 1.5, 2, 3].map((scale, i) => `font[size="${i + 1}"]{font-size:${i === 0 ? Math.max(8, text.fontSize * scale) : text.fontSize * scale}px}`).join('')}
    ${overrideFont ? `body *:not(pre):not(code):not(kbd):not(.code):not(pre *):not(code *):not(kbd *):not(.code *){font-family:${font}!important}` : ''}
    ${getEpubTypographyCSS(settings)}
    pre,code,kbd{font-family:monospace;font-variant-ligatures:none;white-space:pre-wrap!important}
    ${mobile ? 'body>*{max-width:100%!important}img,svg,video,table,pre,code{max-width:100%!important}' : ''}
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
  private container: HTMLElement
  private settings: ReaderSettings
  private plugin: Plugin
  private eventListeners = new Map<string, Set<Function>>()
  private themeObserver?: MutationObserver
  private footnote = new FootnoteHandler()
  private footnoteAnchor: HTMLElement | null = null
  private footnoteHref = ''
  private destroyed = false
  private layoutActivity = { relocations: 0 }
  private hostSize = ''
  private repairedFor = ''
  private source: any = null
  private repairing = false
  private hostObserver?: ResizeObserver
  private settle = 0
  private onSettingsChanged = (event: Event) => this.updateSettings((event as CustomEvent).detail)
  private closeFootnote = () => document.querySelectorAll<HTMLElement>('[data-footnote-tooltip]').forEach(el => Object.assign(el.style, { display: 'none', opacity: '0', transform: 'translateY(-8px)' }))
  private closeFloaters = () => { this.closeFootnote(); this.emit('content-interaction') }
  private syncThemeObserver = (auto: boolean) => auto
    ? this.themeObserver ||= watchTheme(() => this.applySettings())
    : (this.themeObserver?.disconnect(), this.themeObserver = undefined)

  public marks: any
  public searchManager: EPUBSearch

  constructor(options: ReaderOptions) {
    this.container = options.container
    this.settings = options.settings
    this.plugin = options.plugin
    this.view = createFoliateView(options.container)
    this.searchManager = new EPUBSearch(this.view)
    this.setupEventListeners()
    this.listenToSettingsChanges()
    // 和 foliate 一样用 ResizeObserver 跟手：尺寸一变就更新配置，重排仍由 foliate 自己做
    if (typeof ResizeObserver !== 'undefined') {
      this.hostObserver = new ResizeObserver(() => this.resize())
      this.hostObserver.observe(this.container)
    }
  }

  async open(file: File | string | any | (() => Promise<File | string | any>), format?: string) {
    await enqueueOpen(async () => {
      if (this.destroyed) return
      const input = typeof file === 'function' ? await file() : file
      const source = (isTxtSource(input) || (format === 'txt' && !isKnownEbookSource(input))) ? await createTxtBook(input) : input
      if (this.destroyed) return
      this.source = source
      await this.view.open(source)
      if (this.destroyed) return this.view.close?.()
      recoverTransformErrors(this.view.book)
      this.applySettings()
      await this.view.init?.({})
      if (this.destroyed) return this.view.close?.()
      this.hostSize = this.sizeKey()
      if (this.marks) await this.marks.init()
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

  private sizeKey() {
    const width = Math.round(this.container.clientWidth)
    return width ? `${width}x${Math.round(this.container.clientHeight)}` : ''
  }

  /** 尺寸一变就跟手更新配置；重排交给 foliate 原生 render（属性变化即触发） */
  resize = () => {
    if (this.destroyed) return
    const size = this.sizeKey()
    if (!size || size === this.hostSize) return
    this.hostSize = size
    configureView(this.view, this.settings)
    // 陈旧判定要读 iframe 布局，等停手再做（拖动中逐帧读会卡）
    clearTimeout(this.settle)
    this.settle = window.setTimeout(() => this.repairIfStale(size), 150)
  }

  /** 同一个尺寸只重开一次：避免"重开后仍判陈旧"导致的无限重建（闪烁） */
  private repairIfStale(size: string) {
    if (this.repairing || size === this.repairedFor) return
    if (!this.contentStale(this.view.renderer as any)) return
    // 拿不到当前位置就不要重开：重开只能落在第一页，比不修更糟
    const location = this.view.lastLocation as any
    const target = location?.cfi || (typeof location?.fraction === 'number' ? { fraction: location.fraction } : null)
    if (!target) return
    this.repairedFor = size
    void this.reopenAt(target)
  }

  /**
   * 分栏排版下，每个 iframe 文档沿排版轴的一栏宽（横向书是宽，纵向书是高）
   * 应当等于「容器尺寸 / 栏数」。不能用 documentElement.scrollWidth：多栏内容的
   * 总宽本来就会超出容器，那样任何超过 1.25 页的章节都会被误判成陈旧，
   * 每次调整窗口都会重开书（先闪第一页再跳回来）。
   */
  private contentStale(renderer: any) {
    if (!renderer || this.view.isFixedLayout) return false
    // 连续滚动没有分栏：iframe 沿排版轴的长度就是全文长度，不能按栏宽判断
    if (renderer.getAttribute?.('flow') === 'scrolled') return false
    const axis = renderer.sideProp
    const size = Number(renderer.size)
    const columns = Math.max(1, Number(renderer.columnCount) || 1)
    if ((axis !== 'width' && axis !== 'height') || !(size > 0)) return false
    const expected = size / columns
    const frames = Array.from(renderer.shadowRoot?.querySelectorAll('iframe') || [])
    return frames.some((frame: any) => {
      const doc = frame.contentDocument
      // foliate 排版后才会在这个轴上写入栏宽；还没排版的文档不判陈旧
      if (!doc?.documentElement?.style?.[axis]) return false
      // 变大变小都可能停在旧栏宽，所以比绝对值；未陈旧时两者应当完全一致
      const actual = doc.documentElement.getBoundingClientRect?.()[axis] || 0
      return Math.abs(actual - expected) > expected * 0.1
    })
  }

  /** 视图重建只能靠重开书；位置交给 init，首屏直接落在原位而不是第一页 */
  private async reopenAt(target: string | { fraction: number }) {
    if (this.repairing || this.destroyed || !this.source) return
    this.repairing = true
    try {
      this.view.close?.()
      await this.view.open(this.source)
      if (this.destroyed) return
      recoverTransformErrors(this.view.book)
      this.applySettings()
      if (this.destroyed) return
      try {
        await this.view.init?.({ lastLocation: target })
      } catch {
        // 位置恢复失败时至少回到可读状态，别留一片空白
        if (!this.destroyed) await this.view.init?.({}).catch(() => {})
      }
    } finally {
      this.repairing = false
    }
  }

  private handleLoad(detail: any) { normalizeFootnoteTypes(detail?.doc); this.bindContentMedia(detail?.doc, detail?.index); this.emit('load', detail) }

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
      if (note) return event.preventDefault(), event.stopPropagation(), this.renderInlineFootnote(note.element, note.text)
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
        let id = this.footnoteHref.split('#')[1]
        try { id = id && decodeURIComponent(id) } catch {}
        if (id && event.detail.a?.id === id) return
        const detail = { ...event.detail, follow: true }
        this.footnote.handle(this.view.book, { detail, preventDefault: () => event.preventDefault() } as any)?.catch(() => this.view.goTo(detail.href))
      }) as EventListener)
      const tooltip = this.getFootnoteTooltip()
      tooltip.innerHTML = createTooltip({
        icon: '#iconMark',
        iconColor: '#ef4444',
        title: this.plugin.i18n.footnote || '脚注',
        content: '<div data-footnote-content style="height:88px;overflow:auto;user-select:text"></div>',
      })
      tooltip.querySelector('[data-footnote-content]')?.append(view)
      view.renderer?.setAttribute?.('flow', 'scrolled')
      view.renderer?.setAttribute?.('no-preload', '')
      view.renderer?.setAttribute?.('no-background', '')
      view.renderer?.setAttribute?.('margin-top', '0px')
      view.renderer?.setAttribute?.('margin-right', '0px')
      view.renderer?.setAttribute?.('margin-bottom', '0px')
      view.renderer?.setAttribute?.('margin-left', '0px')
      view.renderer?.setAttribute?.('gap', '0%')
      view.renderer?.setStyles?.(`@namespace epub "http://www.idpf.org/2007/ops";${footnotePopupStyles}`)
    }) as EventListener)
    this.footnote.addEventListener('render', ((e: CustomEvent) => this.renderFootnote(e.detail)) as EventListener)
    this.view.addEventListener('relocate', ((e: CustomEvent) => {
      if (this.destroyed) return
      this.layoutActivity.relocations++
      this.emit('relocate', e.detail)
    }) as EventListener)
    this.view.addEventListener('load', ((e: CustomEvent) => this.handleLoad(e.detail)) as EventListener)
    this.view.addEventListener('external-link', ((e: CustomEvent) => this.emit('external-link', e.detail)) as EventListener)

    this.view.addEventListener('link', ((e: CustomEvent) => {
      const { a, href } = e.detail
      if (!a || !href) return this.emit('link', e.detail)
      this.closeFloaters()
      this.footnoteAnchor = a
      const sameDocNote = sameDocumentFootnote(a)
      if (sameDocNote) return e.preventDefault(), this.renderSameDocFootnote(a, sameDocNote)
      if (footnoteLinkClasses.some(cls => a.classList.contains(cls)) || isExplicitFootnoteReference(a)) e.detail.follow = true
      else if (shouldCheckAsFootnote(a)) e.detail.check = true
      const handled = this.footnote.handle(this.view.book, e as any)
      if (handled) return handled.catch(() => this.view.goTo(e.detail.href))
      this.emit('link', e.detail)
    }) as EventListener)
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

  private renderInlineFootnote(el: HTMLElement, text: string) {
    this.renderFootnoteContent(el, text)
  }

  private renderSameDocFootnote(anchor: HTMLElement, target: Element) {
    this.renderFootnoteContent(anchor, target.innerHTML, true)
  }

  private renderFootnoteContent(anchor: HTMLElement, value: string, html = false) {
    const tooltip = this.getFootnoteTooltip()
    tooltip.innerHTML = createTooltip({ icon: '#iconMark', iconColor: '#ef4444', title: this.plugin.i18n.footnote || '脚注', content: `<div data-footnote-content style="max-height:min(360px,calc(100vh - 120px));overflow:auto;user-select:text;padding:14px;font-size:13px;line-height:1.7;${html ? '' : 'white-space:pre-wrap'}"></div>` })
    const content = tooltip.querySelector('[data-footnote-content]')!
    html ? content.innerHTML = value : content.textContent = value
    const rect = anchor.getBoundingClientRect()
    const frameRect = (anchor.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | null)?.getBoundingClientRect()
    showTooltip(tooltip, (frameRect?.left || 0) + rect.left, (frameRect?.top || 0) + rect.bottom + 8)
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
    const currentHeader = tooltip.firstElementChild
    currentHeader?.replaceWith(header.firstElementChild!)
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
      popupHeader.onclick = () => { hideTooltip(tooltip!, 0); this.goTo(href).catch(() => {}) }
    }
    const rect = a.getBoundingClientRect()
    const frameRect = (a.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | null)?.getBoundingClientRect()
    const x = (frameRect?.left || 0) + rect.left, y = (frameRect?.top || 0) + rect.bottom + 8
    let timer: any
    showTooltip(tooltip, x, y)
    a.onmouseenter = () => { clearTimeout(timer); showTooltip(tooltip!, x, y) }
    a.onmouseleave = () => { timer = setTimeout(() => hideTooltip(tooltip!), 100) }
    tooltip.onmouseenter = () => clearTimeout(timer)
    tooltip.onmouseleave = () => hideTooltip(tooltip)
  }

  private listenToSettingsChanges() {
    window.addEventListener('sireaderSettingsUpdated', this.onSettingsChanged)
    this.syncThemeObserver(this.settings.theme === 'auto')
  }

  private check = () => !this.destroyed && !!this.view.book && !!this.view.renderer

  async goTo(target: string | number | Location) { return this.check() ? await this.view.goTo(target) : null }
  async goToTextStart() { this.check() && await this.view.goToTextStart?.() }
  async goLeft() { this.check() && await this.view.goLeft() }
  async goRight() { this.check() && await this.view.goRight() }
  async prev(distance?: number) { this.check() && await this.view.prev(distance) }
  async next(distance?: number) { this.check() && await this.view.next(distance) }
  async goToFraction(fraction: number) { this.check() && await this.view.goToFraction(fraction) }

  getLocation = () => getCurrentLocation(this.view)
  getProgress = () => this.view.lastLocation

  canGoBack = () => this.view.history?.canGoBack ?? false
  canGoForward = () => this.view.history?.canGoForward ?? false
  goBack = () => this.view.history?.back()
  goForward = () => this.view.history?.forward()

  async *search(query: string, options?: any) {
    yield* this.searchManager.search(query, options)
  }

  clearSearch = () => this.searchManager.clear()
  nextSearchResult = () => this.searchManager.next()
  prevSearchResult = () => this.searchManager.prev()
  getSearchResults = () => this.searchManager.getResults()
  getCurrentSearchResult = () => this.searchManager.getCurrent()

  async select(target: string | Location) {
    if ((this.view as any).select) await (this.view as any).select(target)
  }

  deselect = () => (this.view as any).deselect?.()

  getSelectedText(): { text: string; range: Range } | null {
    try {
      for (const { doc } of this.view.renderer?.getContents?.() || []) {
        const selection = doc.defaultView?.getSelection()
        if (selection && !selection.isCollapsed) return { text: selection.toString(), range: selection.getRangeAt(0) }
      }
    } catch (error) {
      console.error('[Reader] Selection error:', error)
    }
    return null
  }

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
    this.hostObserver?.disconnect()
    this.hostObserver = undefined
    clearTimeout(this.settle)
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
