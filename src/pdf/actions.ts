import { LicenseManager } from '@/core/license'
import pluginInfo from '@/../plugin.json'
import { inlineLinkText, sendMarkToDoc } from '@/marks/copy'
import type { InitOptions, ThemeConfig } from '@embedpdf/viewer'

const PDF_PLUGIN_DIR = `/plugins/${pluginInfo.name}/embedpdf`
const PDF_PLUGIN_RUNTIME_URL = `${PDF_PLUGIN_DIR}/viewer.js`
let pdfRuntimePromise: Promise<typeof import('@embedpdf/viewer')> | undefined

const absoluteUrl = (path: string) => typeof location === 'undefined' ? path : new URL(path, location.origin).href
const dynamicImport = (url: string) => import(/* @vite-ignore */ url)

const ensureEmbedPdfRuntime = () =>
  pdfRuntimePromise ||= dynamicImport(absoluteUrl(PDF_PLUGIN_RUNTIME_URL)).catch((error: any) => {
    pdfRuntimePromise = undefined
    throw error
  })

let pdfEnginePromise: Promise<typeof import('@embedpdf/engine')> | undefined
let pdfEngine: ReturnType<typeof import('@embedpdf/engine').localEngine> | undefined
const loadPdfEngine = () => pdfEnginePromise ||= dynamicImport(absoluteUrl(`${PDF_PLUGIN_DIR}/engine.js`)).catch((error: unknown) => {
    pdfEnginePromise = undefined
    throw error
  })
export const pdfAnnotationTransfer = async () => (await loadPdfEngine()).AnnotationTransfer
export const openPdf = async (source: Blob | string | Uint8Array) => {
  const runtime = await loadPdfEngine()
  pdfEngine ||= runtime.localEngine()
  if (typeof source !== 'string') return pdfEngine.open({ kind: 'bytes', bytes: source instanceof Uint8Array ? source : await source.arrayBuffer() })
  const response = await fetch(source)
  if (!response.ok) throw new Error(`PDF download failed (HTTP ${response.status})`)
  return pdfEngine.open({ kind: 'bytes', bytes: await response.arrayBuffer() })
}

// 文本框/自由文本提交后由 pdfium 画外观流，注释默认字体 Helvetica 没有中文字形 → 方框。
// 把系统里的中文字体挂成引擎的 glyph 回退，渲染和外观生成就都能拿到汉字（找不到就退化成空）。
const CJK_FONTS = [
  'C:/Windows/Fonts/simhei.ttf', 'C:/Windows/Fonts/Deng.ttf', 'C:/Windows/Fonts/simkai.ttf',
  '/System/Library/Fonts/Supplemental/Arial Unicode.ttf', '/Library/Fonts/Arial Unicode.ttf',
  '/usr/share/fonts/truetype/noto/NotoSansCJKsc-Regular.otf', '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf',
]
let cjkFonts: Promise<any[]> | undefined
export const cjkFallbackFonts = () => cjkFonts ||= (async () => {
  const fs = (() => { try { return (window as any).require?.('fs') } catch { return null } })()
  if (!fs?.promises) return []
  for (const path of CJK_FONTS) {
    try { return [{ key: 'sireader-cjk', data: new Uint8Array(await fs.promises.readFile(path)) }] } catch { /* 换下一个候选 */ }
  }
  return []
})()

export const preloadEmbedPdf = () => {
  void ensureEmbedPdfRuntime().catch(() => {})
  void cjkFallbackFonts().catch(() => {})
}

export const initEmbedPdfViewer = async (target: HTMLElement, config: Omit<InitOptions, 'target'>) => {
  const runtime = await ensureEmbedPdfRuntime()
  const engine = (config as any).engine
  const fallbackFonts = [...engine?.fallbackFonts || [], ...await cjkFallbackFonts()]
  return runtime.default.init({ ...config, target, ...(fallbackFonts.length ? { engine: { ...engine, fallbackFonts } } : {}) } as InitOptions)
}

export const renderPdfFirstPage = async (source: File | Blob | string): Promise<Blob | undefined> => {
  try {
    const doc = await openPdf(source)
    try {
      const { pages } = await doc.pages.list()
      if (!pages.length) return
      const image = await doc.page(pages[0].ref).render.image({ viewport: { kind: 'width', width: 320 } })
      return await image.blob()
    } finally {
      await doc.close()
    }
  } catch {
    return undefined
  }
}

export const makePdfSelectionMark = (text: string, selection: any[] = []) => {
  const first = selection[0] || {}
  const page = Number(first.pageIndex ?? 0) + 1
  return {
    format: 'pdf',
    type: 'highlight',
    page,
    cfi: `#page-${page}`,
    chapter: `Page ${page}`,
    text: inlineLinkText(text),
    rects: first.segmentRects || (first.rect ? [first.rect] : []),
  }
}

export const pdfMarkFromAnnotation = (annotation: any, annotations: any[] = []) => {
  const page = Number(annotation.pageIndex || 0) + 1
  const replies = annotations.filter(item => item?.inReplyToId === annotation.id).map(item => item.contents)
  const note = [annotation.custom?.note || annotation.contents, ...replies].filter(Boolean).join('\n\n')
  const type = annotation.custom?.type === 'bookmark' ? 'bookmark' : (note.trim() || annotation.type === 1 || annotation.type === 3) ? 'note' : 'highlight'
  return { id: annotation.id, type, format: 'pdf', page, cfi: `#page-${page}`, chapter: `Page ${page}`, text: inlineLinkText(annotation.custom?.text || ''), note }
}

// 重排是临时视图、不落盘：写进笔记的链接要落到原书，页码按 pageMap 换算回源页。
// 列表里的 mark 仍用重排页码（面板定位、书签比较都靠它），所以只在导出链接时映射。
export const pdfMarkForSource = (mark: any, pageMap?: number[]) => {
  const index = (Number(mark?.page) || 0) - 1, source = pageMap && index >= 0 ? pageMap[index] : undefined
  if (source == null || source === index) return mark
  const page = source + 1
  return { ...mark, page, cfi: `#page-${page}`, chapter: '' }
}

// 4/5/6/7/8/15：直线、方框、圆、多边形、折线、墨迹
export const isPdfImageAnnotation = (annotation: any) => annotation?.rect && [4, 5, 6, 7, 8, 15].includes(Number(annotation.type))
export async function capturePdfAnnotationImage(render: any, annotation: any, includeAnnotations = false) {
  if (!render || !isPdfImageAnnotation(annotation)) return null
  try {
    // 按 4 px/pt（≈288dpi）出图，小标注保底 600px 宽，避免插进笔记后被放大糊掉。
    const box = pdfBox(annotation.rect)
    const image = await render.renderPage(annotation.pageIndex, {
      rect: box,
      width: Math.min(2000, Math.max(600, Math.round(box.width * 4))),
      format: 'png',
      includeAnnotations,
    })
    return await image.blob()
  } catch {
    return null
  }
}

export const sendPdfMarkToDoc = async (mark: any, docId: string, ctx: any) => {
  if (!LicenseManager.can('quick-send', await LicenseManager.getLicense())) return ctx.showMsg?.('快捷发送需要升级会员', 'info')
  return sendMarkToDoc(mark, docId, { ...ctx, isPdf: true })
}

const annotationSubtypes: Record<number, string> = {
  1: 'text', 2: 'link', 3: 'free-text', 4: 'line', 5: 'square', 6: 'circle',
  7: 'polygon', 8: 'polyline', 9: 'highlight', 10: 'underline', 11: 'squiggly',
  12: 'strikeout', 13: 'stamp', 14: 'caret', 15: 'ink', 17: 'file-attachment', 28: 'redact',
}
export const pdfAnnotationSubtype = (type: number) => annotationSubtypes[type]

// 3.x 的注解 rect 是 {origin,size}，导入/旧数据可能是 {x,y,width,height}；两种都认。
export const pdfBox = (rect: any) => rect.origin
  ? { x: rect.origin.x, y: rect.origin.y, width: rect.size.width, height: rect.size.height }
  : { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
const recordBox = (box: any) => box.origin ? box : { origin: { x: box.x, y: box.y }, size: { width: box.width, height: box.height } }
const quad = ({ x, y, width, height }: ReturnType<typeof pdfBox>) => ({
  upperLeft: { x, y }, upperRight: { x: x + width, y },
  lowerLeft: { x, y: y + height }, lowerRight: { x: x + width, y: y + height },
})
const quadBounds = (value: ReturnType<typeof quad>) => {
  const points = Object.values(value)
  const xs = points.map(point => point.x), ys = points.map(point => point.y)
  const x = Math.min(...xs), y = Math.min(...ys)
  return recordBox({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y })
}
const lineEndings = ['none', 'square', 'circle', 'diamond', 'open-arrow', 'closed-arrow', 'butt', 'r-open-arrow', 'r-closed-arrow', 'slash']
const lineEnding = (value: number | string) => typeof value === 'number' ? lineEndings[value] || 'none' : value || 'none'
export const pdfAnnotationColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value)
  ? value.length === 4 ? value.replace(/[0-9a-f]/gi, digit => digit + digit) : value
  : undefined
const blendModes = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']

export function pdfAnnotationToolOptions(saved: Record<string, Record<string, any>> = {}) {
  // 必须在切面之前转成纯数据：Vue 的响应式代理无法 postMessage 给引擎 worker（DataCloneError）。
  saved = JSON.parse(JSON.stringify(saved ?? {}))
  return Object.entries(saved).flatMap(([id, defaults]) => {
    if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) return []
    if (defaults.type === undefined) return [{ id, defaults }]

    const { strokeColor, color, opacity, strokeWidth, strokeDashArray, blendMode, lineEndings } = defaults
    const stroke = strokeColor ?? color
    const appearance = {
      ...(stroke === 'transparent' ? { color: null } : pdfAnnotationColor(stroke) ? { color: pdfAnnotationColor(stroke) } : {}),
      ...(typeof opacity === 'number' ? { opacity } : {}),
      ...(typeof strokeWidth === 'number' ? { strokeWidth } : {}),
    }
    if (id === 'ink' || id === 'inkHighlighter') {
      const mode = typeof blendMode === 'number' ? blendModes[blendMode] : blendMode
      return [{ id: id === 'inkHighlighter' ? 'ink-highlight' : id, defaults: { ...appearance, ...(blendModes.includes(mode) ? { blendMode: mode } : {}) } }]
    }
    if (!['line', 'lineArrow', 'polyline', 'polygon', 'square', 'circle'].includes(id)) return []
    const shape = {
      ...appearance,
      ...(Array.isArray(strokeDashArray) && strokeDashArray.length ? { borderStyle: 'dashed', dashArray: strokeDashArray } : {}),
      ...(['line', 'lineArrow', 'polyline'].includes(id) && lineEndings ? { lineEndings: { start: lineEnding(lineEndings.start), end: lineEnding(lineEndings.end) } } : {}),
    }
    return [{ id: id === 'lineArrow' ? 'arrow' : id, defaults: shape }]
  })
}

export async function pdfAnnotationResource(context: any) {
  const data = context?.data ?? context?.appearance
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (data instanceof Uint8Array || data instanceof Blob) return data
  const image = context?.imageData
  if (!image?.data || !image.width || !image.height) return
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
}

export function legacyPdfDraft(record: any) {
  const subtype = record.type === 0 ? 'text' : annotationSubtypes[record.type]
  if (!subtype || !record.rect) return null
  const box = pdfBox(record.rect)
  const common = {
    subtype, nm: record.id, contents: record.contents,
    color: pdfAnnotationColor(record.strokeColor ?? record.color),
    opacity: record.opacity,
    blendMode: typeof record.blendMode === 'number' ? blendModes[record.blendMode] : record.blendMode,
    ...Object.fromEntries((Array.isArray(record.flags) ? record.flags : []).map((flag: string) => [flag, true])),
  }
  if ([9, 10, 11, 12].includes(record.type)) {
    const rects = record.segmentRects?.length ? record.segmentRects : [record.rect]
    return { ...common, quadPoints: rects.map((rect: any) => quad(pdfBox(rect))) }
  }
  if ([3, 4, 5, 6, 7, 8, 15].includes(record.type)) {
    Object.assign(common, { strokeWidth: record.strokeWidth })
    if (record.strokeColor === 'transparent') Object.assign(common, { color: null })
    if (record.strokeDashArray?.length) Object.assign(common, { borderStyle: 'dashed', dashArray: record.strokeDashArray })
  }
  if ((record.type === 4 || record.type === 8) && record.lineEndings) {
    Object.assign(common, { lineEndings: { start: lineEnding(record.lineEndings.start), end: lineEnding(record.lineEndings.end) } })
  }
  if (record.type === 4) return { ...common, linePoints: record.linePoints }
  if (record.type === 7 || record.type === 8) return { ...common, vertices: record.vertices }
  if (record.type === 15) return { ...common, inkList: record.inkList?.map((stroke: any) => stroke.points) }
  if (record.type === 3) return { ...common, box, fontSize: record.fontSize, fontColor: pdfAnnotationColor(record.fontColor), interiorColor: pdfAnnotationColor(record.backgroundColor) ?? null }
  if (record.type === 5 || record.type === 6) return { ...common, box, interiorColor: pdfAnnotationColor(record.color) ?? null }
  if (record.type === 13 || record.type === 14) return { ...common, box }
  return { ...common, rect: box }
}

export function pdfAnnotationRecord(native: any, pageIndex: number, custom?: any) {
  const type = Number(Object.keys(annotationSubtypes).find(key => annotationSubtypes[Number(key)] === native.subtype))
  if (!type || !native.rect) return null
  const rects = native.quadPoints?.map(quadBounds)
  return {
    id: native.nm || JSON.stringify(native.ref), type, pageIndex,
    rect: recordBox(native.rect), ...(rects?.length ? { segmentRects: rects } : {}),
    color: native.opacity === 0 ? 'transparent' : native.interiorColor || native.color,
    strokeColor: native.opacity === 0 ? 'transparent' : native.color,
    contents: native.contents, author: native.author, created: native.createdAt, modified: native.modifiedAt,
    opacity: native.opacity, strokeWidth: native.strokeWidth, custom,
    linePoints: native.linePoints, lineEndings: native.lineEndings, vertices: native.vertices,
    ...(native.inkList ? { inkList: native.inkList.map((points: any) => ({ points })) } : {}),
    fontSize: native.fontSize, fontColor: native.fontColor, backgroundColor: native.interiorColor,
    flags: ['hidden', 'noView', 'readOnly'].filter(flag => native[flag]),
  }
}

/* ---------- EmbedPDF Locale & Theme Helpers ---------- */

export type EmbedPdfLocale = 'en' | 'es' | 'nl' | 'de' | 'fr' | 'zh-CN' | 'zh-TW' | 'ja' | 'sv' | 'pt-BR'

const localeByLanguage: Array<[RegExp, EmbedPdfLocale]> = [
  [/^en(?:[-_]|$)/i, 'en'],
  [/^es(?:[-_]|$)/i, 'es'],
  [/^nl(?:[-_]|$)/i, 'nl'],
  [/^de(?:[-_]|$)/i, 'de'],
  [/^fr(?:[-_]|$)/i, 'fr'],
  [/^zh[-_]?(?:tw|cht)(?:[-_]|$)/i, 'zh-TW'],
  [/^zh(?:[-_]|$)/i, 'zh-CN'],
  [/^ja(?:[-_]|$)/i, 'ja'],
  [/^sv(?:[-_]|$)/i, 'sv'],
  [/^pt[-_]br(?:[-_]|$)/i, 'pt-BR'],
]

export const embedPdfLocale = (language = '', pluginName = ''): EmbedPdfLocale => {
  const match = localeByLanguage.find(([pattern]) => pattern.test(language.trim()))
  return match?.[1] || (pluginName === 'SiReader' ? 'en' : 'zh-CN')
}

const cssVar = (name: string, fallback = '') => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
const resolveColor = (value = '') => value.startsWith('var(') ? cssVar(value.slice(4, -1)) : value
const luminance = (color = '') => {
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1]
  if (hex) {
    const rgb = hex.length === 3 ? [...hex].map(char => Number.parseInt(char + char, 16)) : [0, 2, 4].map(index => Number.parseInt(hex.slice(index, index + 2), 16))
    return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000
  }
  const rgb = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  return rgb ? (+rgb[1] * 299 + +rgb[2] * 587 + +rgb[3] * 114) / 1000 : -1
}

export const buildEmbedPdfLook = (read: { bg?: string; color?: string } = {}) => {
  const bg = read.bg || '#ffffff', color = read.color || '#202124'
  const lum = luminance(resolveColor(bg))
  const dark = lum >= 0 ? lum < 128 : document.documentElement.getAttribute('data-theme-mode') === 'dark'
  const themeConfig: ThemeConfig = {
    preference: dark ? 'dark' : 'light',
    tokens: {
      canvas: bg,
      'page-background': bg,
      surface: bg,
      'surface-raised': bg,
      text: color,
      'page-shadow': dark ? '0 4px 14px rgb(0 0 0 / 0.45)' : '0 6px 18px rgb(0 0 0 / 0.18)',
      radius: cssVar('--b3-border-radius', '6px'),
    },
  }
  const paint = dark ? 'filter:invert(1) hue-rotate(180deg)' : 'mix-blend-mode:multiply'
  const pageCss = `[style*="--epdf-page-background"]{background:${bg} !important;${paint}}`
  return { theme: themeConfig, pageCss }
}

/** 监听思源明暗模式与主题样式表切换（EPUB 与 PDF 共用） */
export function watchHostTheme(cb: () => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
  let frame = 0
  const refresh = () => {
    if (frame) return
    frame = requestAnimationFrame(() => { frame = 0; cb() })
  }
  const onLoad = ({ target }: Event) => {
    if (target instanceof HTMLLinkElement && (['themeDefaultStyle', 'themeStyle'].includes(target.id) || target.href.includes('/appearance/themes/'))) refresh()
  }
  const observer = new MutationObserver(refresh)
  observer.observe(document.documentElement, { attributeFilter: ['data-theme-mode', 'data-light-theme', 'data-dark-theme', 'class'] })
  document.addEventListener('load', onLoad, true)
  return () => {
    observer.disconnect()
    document.removeEventListener('load', onLoad, true)
    cancelAnimationFrame(frame)
  }
}

/** 上游注释面板跳转写死了 smooth；只把阅读器自己的 shadow 树改成瞬时，外层页面不受影响。 */
export function installPdfInstantScrollHook() {
  if (typeof Element === 'undefined' || (Element.prototype as any).__sireaderScrollHook) return
  const insidePdfViewer = (node: any) => {
    for (let current = node, i = 0; current && i < 40; i++) {
      if (String(current.tagName || '').toLowerCase().startsWith('embedpdf')) return true
      const root = current.getRootNode?.()
      current = root instanceof ShadowRoot ? root.host : current.parentElement
    }
    return false
  }
  const instant = (arg: any) => typeof arg === 'object' && arg ? { ...arg, behavior: 'instant' } : arg
  for (const name of ['scrollIntoView', 'scrollTo', 'scrollBy'] as const) {
    const native = Element.prototype[name] as any
    Element.prototype[name] = function (this: Element, ...args: any[]) {
      return native.apply(this, insidePdfViewer(this) ? args.map(instant) : args)
    } as any
  }
  ;(Element.prototype as any).__sireaderScrollHook = true
}

export function downloadPdfData(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function openPdfTranslation(text: string, i18n?: any, onAddToAnnotation?: (translation: string) => Promise<void>) {
  if (!text.trim()) return
  const [{ createApp }, { Dialog }, { default: Translate }] = await Promise.all([
    import('vue'),
    import('siyuan'),
    import('@/components/Translate.vue'),
  ])
  let app: ReturnType<typeof createApp>
  const dialog = new Dialog({
    title: i18n?.translate || 'Translate',
    content: '<div class="b3-dialog__content sireader-pdf-translate" style="display:flex;flex-direction:column;max-height:min(82vh,780px);overflow:hidden"></div>',
    width: 'min(720px, 92vw)',
    destroyCallback: () => app?.unmount(),
  })
  app = createApp(Translate, { text, onAddToAnnotation, i18n })
  app.mount(dialog.element.querySelector('.sireader-pdf-translate')!)
}
