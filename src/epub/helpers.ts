import { computed, ref, shallowRef } from 'vue'
import { textWalker } from 'foliate-js/text-walker.js'
import type { ReaderSettings } from '@/composables/useSetting'
import type { TOCItem } from './types'

/* ---------- 1. Active Reader State ---------- */

const activeView = shallowRef<any>(null)
const activeReader = shallowRef<any>(null)
const activeBookUrl = ref('')
export const getActiveBookUrl = () => activeBookUrl.value

export const setActiveReader = (view: any, reader?: any, settings?: any, bookUrl = '') => {
  activeView.value = view
  activeReader.value = reader || null
  activeBookUrl.value = bookUrl
  ;(window as any).__currentBookUrl = bookUrl
  ;(window as any).__sireader_active_view = view
  ;(window as any).__sireader_active_reader = reader || null
  ;(window as any).__sireader_settings = settings || null
  window.dispatchEvent(new CustomEvent('sireader:reader-state'))
}

export const clearActiveReader = (view?: any) => {
  if (view && activeView.value !== view) return
  activeView.value = null
  activeReader.value = null
  activeBookUrl.value = ''
  ;(window as any).__currentBookUrl = ''
  ;(window as any).__sireader_active_view = null
  ;(window as any).__sireader_active_reader = null
  ;(window as any).__sireader_settings = null
  window.dispatchEvent(new CustomEvent('sireader:reader-state'))
}

export const useReaderState = () => ({
  activeView: computed(() => activeView.value),
  activeReader: computed(() => activeReader.value),
  activeBookUrl: computed(() => activeBookUrl.value),
  canShowToc: computed(() => !!activeView.value),
})

/* ---------- 2. EPUB Typography CSS ---------- */

// Keep captions, centered titles, code, and image-only paragraphs independent.
const prose = ['p', 'li', 'dd', 'blockquote', 'div:not(:has(*:not(b,a,em,i,strong,u,span,font)))']
  .map(tag => `${tag}:not(:has(img,svg,video,pre,code)):not([align="center"]):not(.center):not(.aligned-center)`)
const proseSelector = prose.join(',')
const indentSelector = prose.map(selector => `${selector}:not(.noindent):not(.nonindent)`).join(',')
const inlineSelector = prose.map(selector => `${selector} :is(span,font,b,strong,i,em,u,a)`).join(',')

/** Override only the properties the reader explicitly chose; leave book structure intact. */
export function getEpubTypographyCSS(settings: ReaderSettings): string {
  const text = settings.textSettings
  const paragraph = settings.paragraphSettings
  const rules: string[] = []
  if (text.overrideFontSize) rules.push(`font-size:${text.fontSize}px!important`)
  if (text.overrideLetterSpacing) rules.push(`letter-spacing:${text.letterSpacing}em!important`)
  if (paragraph.overrideLineHeight) rules.push(`line-height:${paragraph.lineHeight}!important`)
  if (paragraph.overrideParagraphSpacing) rules.push(`margin-block:${paragraph.paragraphSpacing}em!important`)
  if (text.overrideAlignment) {
    const align = ['left', 'right', 'center', 'justify'].includes(text.textAlign || '') ? text.textAlign : 'justify'
    rules.push(`text-align:${align}!important`)
  }
  const css = rules.length ? `${proseSelector}{${rules.join(';')}}` : ''
  const root = text.overrideFontSize
    ? `html,body{font-size:${text.fontSize}px!important}[style*="font-size: 16px"],[style*="font-size:16px"]{font-size:1rem!important}`
    : ''
  const indent = paragraph.overrideIndent
    ? `${indentSelector}{text-indent:${paragraph.textIndent}em!important}`
    : ''
  const inlineRules = [
    text.overrideFontSize && 'font-size:inherit!important',
    text.overrideLetterSpacing && 'letter-spacing:inherit!important',
    paragraph.overrideLineHeight && 'line-height:inherit!important',
  ].filter(Boolean)
  const inline = inlineRules.length ? `${inlineSelector}{${inlineRules.join(';')}}` : ''
  return root + css + indent + inline
}

/* ---------- 3. Foliate Text Extraction & Footnote Filter ---------- */

export const ttsNodeFilter = (node: Node) => {
  if (node.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT
  const el = node as Element
  const tokens = [
    el.getAttribute('epub:type'),
    el.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type'),
    el.getAttribute('role'),
  ].join(' ')
  return el.matches('.epubtype-footnote,.duokan-footnote-content,.duokan-footnote-item,.md-footnotes')
    || /\b(footnote|endnote|rearnote|note|doc-footnote|doc-endnote)\b/i.test(tokens)
    ? NodeFilter.FILTER_REJECT
    : NodeFilter.FILTER_ACCEPT
}

const textNodeFilter = (node: Node) => {
  if (node.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT
  const el = node as Element
  return el.matches('script,style,svg,nav,link,meta') || ttsNodeFilter(node) === NodeFilter.FILTER_REJECT
    ? NodeFilter.FILTER_REJECT
    : NodeFilter.FILTER_SKIP
}

export const extractText = (root: Document | DocumentFragment | Element | Range | null) => {
  if (!root) return ''
  const join = function* (strs: string[]) { yield strs.join('') }
  return Array.from(textWalker(root, join, textNodeFilter)).join('')
    .replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
}

/* ---------- 4. TOC Chapter Text Extraction ---------- */

const flattenToc = (items: TOCItem[], level = 0): Array<{ item: TOCItem; level: number }> =>
  items.flatMap(item => [{ item, level }, ...(item.subitems?.length ? flattenToc(item.subitems, level + 1) : [])])

const elementFromAnchor = (anchor: any): Element | null => {
  if (!anchor) return null
  if (anchor instanceof Element) return anchor
  if (anchor instanceof Range) {
    const node = anchor.startContainer
    return node instanceof Element ? node : node.parentElement
  }
  return null
}

const createRange = (doc: Document, startAnchor: any, endAnchor?: any) => {
  const range = doc.createRange()
  const body = doc.body || doc.documentElement
  const startEl = elementFromAnchor(startAnchor)
  const endEl = elementFromAnchor(endAnchor)
  if (startAnchor instanceof Range) range.setStart(startAnchor.startContainer, startAnchor.startOffset)
  else if (startEl) range.setStartBefore(startEl)
  else range.setStart(body, 0)
  if (endAnchor instanceof Range) range.setEnd(endAnchor.startContainer, endAnchor.startOffset)
  else if (endEl) range.setEndBefore(endEl)
  else range.setEndAfter(body.lastChild || body)
  return range
}

const resolveTarget = async (book: any, href = '') => {
  try {
    return href ? await book?.resolveHref?.(href) : null
  }
  catch {
    return null
  }
}

export const getTocChapterText = async (book: any, href: string, label: string) => {
  const sections = book?.sections || []
  const startTarget = await resolveTarget(book, href)
  const startIndex = Number(startTarget?.index)
  if (!book || !sections.length || !Number.isInteger(startIndex)) throw new Error('无法定位章节内容')

  const flat = flattenToc((book.toc || []) as TOCItem[])
  const currentIndex = flat.findIndex(entry => entry.item.href === href)
  const currentLevel = currentIndex >= 0 ? flat[currentIndex].level : 0
  const next = currentIndex >= 0 ? flat.slice(currentIndex + 1).find(entry => entry.item.href && entry.level <= currentLevel) : undefined
  const endTarget = next?.item.href ? await resolveTarget(book, next.item.href) : null
  const endIndex = Number(endTarget?.index)
  const lastIndex = Number.isInteger(endIndex) && endIndex > startIndex ? Math.min(endIndex - 1, sections.length - 1) : startIndex
  const parts: string[] = [label]

  for (let index = startIndex; index <= lastIndex; index++) {
    const doc = await sections[index]?.createDocument?.()
    if (!doc) continue
    const startAnchor = index === startIndex ? startTarget.anchor?.(doc) : null
    const endAnchor = endTarget && endIndex === index ? endTarget.anchor?.(doc) : null
    const range = index === startIndex || endAnchor ? createRange(doc, startAnchor, endAnchor) : null
    const text = extractText(range || doc.body || doc.documentElement)
    if (text) parts.push(text)
  }

  const text = parts.filter(Boolean).join('\n\n').trim()
  if (!text || text === label) throw new Error('未提取到章节内容')
  return text
}

/* ---------- 5. EPUB Search ---------- */

interface SearchResult { cfi: string; excerpt: { pre: string; match: string; post: string }; label?: string }

export class EPUBSearch {
  private view: any
  private results: SearchResult[] = []
  private current = -1

  constructor(view: any) { this.view = view }

  async *search(q: string, opts: any = {}) {
    this.clear()
    const { matchCase = false, matchWholeWords = false } = opts
    for await (const result of this.view.search({ query: q, matchCase, matchWholeWords, matchDiacritics: false })) {
      if (result === 'done') break
      if (result.progress !== undefined) continue
      if (result.subitems) {
        for (const item of result.subitems) {
          this.results.push({ ...item, label: result.label })
          yield { ...item, label: result.label }
        }
      }
      else if (result.cfi) {
        this.results.push(result)
        yield result
      }
    }
  }

  private async goto(r: SearchResult) {
    try { await (this.view.select ? this.view.select(r.cfi) : this.view.goTo(r.cfi)) } catch { /* ignore */ }
  }

  next() {
    if (!this.results.length) return null
    this.current = (this.current + 1) % this.results.length
    void this.goto(this.results[this.current])
    return this.results[this.current]
  }

  prev() {
    if (!this.results.length) return null
    this.current = (this.current - 1 + this.results.length) % this.results.length
    void this.goto(this.results[this.current])
    return this.results[this.current]
  }

  clear() {
    this.view.clearSearch?.()
    this.results = []
    this.current = -1
  }

  getCurrentIndex = () => this.current
}
