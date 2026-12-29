import { createApp, h, reactive, type App } from 'vue'
import { isMobile } from '@/utils/mobile'
import { t } from '@/i18n'
import HoverDictCard, { type HoverAnchor } from './HoverDictCard.vue'
import { lookupHoverDict, type DictLookupResult } from './service'

export type HoverDictKey = 'alt' | 'ctrl' | 'shift' | 'none'
export interface HoverModifiers { alt: boolean; ctrl: boolean; shift: boolean; meta: boolean }
export interface HoverWordHit { word: string; anchor: HoverAnchor }
interface PointerContext { resolve: () => Promise<HoverWordHit | null> | HoverWordHit | null; onClear?: () => void }

const MOD_KEYS = new Set(['Alt', 'Control', 'Shift', 'Meta'])
const CURSOR_CLASS = 'sr-hover-dict-cursor', CURSOR_STYLE_ID = 'sr-hover-dict-cursor-style'

const ensureCursorStyle = (doc: Document) => {
  if (!doc?.head || doc.getElementById(CURSOR_STYLE_ID)) return
  doc.head.appendChild(Object.assign(doc.createElement('style'), { id: CURSOR_STYLE_ID, textContent: `html.${CURSOR_CLASS},html.${CURSOR_CLASS} *{cursor:pointer!important}` }))
}

/** 统一清洗与校验多语种词头（纯拉丁字母至少 2 字符，CJK 等其他语种单字即可查） */
export function normalizeHoverWord(raw: string): string | null {
  const word = raw.trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/\u2019/g, "'")
  const minLen = /^[A-Za-z]+$/.test(word) ? 2 : 1
  return word.length >= minLen && word.length <= 48 && /\p{L}/u.test(word) ? word : null
}

/** 复用浏览器原生双击同源选词（Selection.modify）+ 原生选中样式 */
function selectWordFromPoint(doc: Document, x: number, y: number): HoverWordHit | null {
  const sel = doc.getSelection() as (Selection & { modify?: (a: string, d: string, g: string) => void }) | null
  if (!sel?.modify) return null
  const pos = (doc as any).caretPositionFromPoint?.(x, y), range = pos ? null : doc.caretRangeFromPoint?.(x, y)
  const node: Node | null = pos ? pos.offsetNode : range?.startContainer ?? null
  const offset: number = pos ? pos.offset : range?.startOffset ?? 0
  if (!node || node.nodeType !== Node.TEXT_NODE) return null

  const text = node.textContent || ''
  if (!/\p{L}/u.test(text[offset] || text[offset - 1] || '')) return null

  ;(doc as any).__sireaderHoverSelecting = true
  try {
    sel.collapse(node, Math.min(offset + (/\p{L}/u.test(text[offset] || '') ? 1 : 0), text.length))
    sel.modify('move', 'backward', 'word')
    sel.modify('extend', 'forward', 'word')
    const word = normalizeHoverWord(sel.toString())
    const rect = word && sel.rangeCount
      ? Array.from(sel.getRangeAt(0).getClientRects()).find(r => r.width > 0 && r.height > 0 && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 6 && y <= r.bottom + 6)
      : null
    if (!word || !rect) {
      sel.removeAllRanges()
      ;(doc as any).__sireaderHoverSelecting = false
      return null
    }
    const frame = (doc.defaultView?.frameElement as HTMLElement | null)?.getBoundingClientRect()
    const dx = frame?.left || 0, dy = frame?.top || 0
    return { word, anchor: { left: rect.left + dx, top: rect.top + dy, right: rect.right + dx, bottom: rect.bottom + dy } }
  } catch {
    sel.removeAllRanges()
    ;(doc as any).__sireaderHoverSelecting = false
    return null
  }
}

export const getHoverDictConfig = (): { enabled: boolean; key: HoverDictKey } => {
  const tr = (window as any).__sireader_settings?.translation
  return { enabled: tr?.hoverDict !== false, key: (['alt', 'ctrl', 'shift', 'none'].includes(tr?.hoverDictKey) ? tr.hoverDictKey : 'alt') as HoverDictKey }
}

export const isHoverModifierActive = (m: HoverModifiers, key: HoverDictKey) =>
  key === 'none' ? !m.alt && !m.ctrl && !m.shift && !m.meta
    : key === 'alt' ? m.alt && !m.ctrl && !m.shift && !m.meta
      : key === 'ctrl' ? (m.ctrl || m.meta) && !m.alt && !m.shift
        : m.shift && !m.alt && !m.ctrl && !m.meta

const matchesKey = (k: string, cfgKey: HoverDictKey) =>
  (cfgKey === 'alt' && k === 'Alt') || (cfgKey === 'ctrl' && (k === 'Control' || k === 'Meta')) || (cfgKey === 'shift' && k === 'Shift')

// 单例悬停取词控制器
let app: App | null = null, mountEl: HTMLElement | null = null
let debounceTimer: ReturnType<typeof setTimeout> | undefined, hideTimer: ReturnType<typeof setTimeout> | undefined
let seq = 0, cardHovered = false, triggeredByAlt = false, globalBound = false, cursorActive = false
let activeClearCb: (() => void) | null = null, lastContext: PointerContext | null = null
const cursorDocs = new Set<Document>(), cursorListeners = new Set<(active: boolean) => void>()
const state = reactive<{
  visible: boolean; word: string; anchor: HoverAnchor | null; loading: boolean
  status: 'ok' | 'empty' | 'gated' | 'error'; dictId: string; dictName: string; data?: DictLookupResult; message?: string
}>({ visible: false, word: '', anchor: null, loading: false, status: 'empty', dictId: '', dictName: '' })

const setCursorActive = (active: boolean) => {
  if (cursorActive === active) return
  cursorActive = active
  ensureCursorStyle(document)
  document.documentElement?.classList.toggle(CURSOR_CLASS, active)
  for (const d of cursorDocs) (!d.defaultView || !d.documentElement?.isConnected) ? cursorDocs.delete(d) : d.documentElement.classList.toggle(CURSOR_CLASS, active)
  cursorListeners.forEach(cb => cb(active))
}

const hide = () => {
  clearTimeout(debounceTimer); clearTimeout(hideTimer); seq++
  state.visible = false; state.anchor = null; cardHovered = false
  const cb = activeClearCb; activeClearCb = null; cb?.()
}
const scheduleHide = (delay = 340) => { clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!cardHovered) hide() }, delay) }

const ensureGlobal = () => {
  if (globalBound) return
  globalBound = true
  window.addEventListener('keydown', handleKeyDown, true)
  window.addEventListener('keyup', handleKeyUp, true)
  window.addEventListener('blur', () => { triggeredByAlt = false; lastContext = null; setCursorActive(false); hide() })
  const onOut = (e: Event) => { if (!mountEl?.contains(e.target as Node)) hide() }
  window.addEventListener('mousedown', onOut, true)
  window.addEventListener('wheel', onOut, { passive: true, capture: true })
}

const ensureMounted = () => {
  if (app && mountEl?.isConnected) return
  mountEl = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'sr-hover-dict-root' }))
  app = createApp({
    render: () => h(HoverDictCard, {
      ...state,
      onEnter: () => { cardHovered = true; clearTimeout(debounceTimer); clearTimeout(hideTimer) },
      onLeave: () => { cardHovered = false; scheduleHide(340) },
      onExpand: (w: string) => { hide(); void import('./index').then(m => m.openDict(w)) },
    }),
  })
  app.mount(mountEl)
  ensureGlobal()
}

const showHit = (hit: HoverWordHit) => {
  ensureMounted(); clearTimeout(hideTimer)
  if (state.visible && state.word.toLowerCase() === hit.word.toLowerCase()) { state.anchor = hit.anchor; return }
  const id = ++seq
  Object.assign(state, { visible: true, word: hit.word, anchor: hit.anchor, loading: true, status: 'empty', data: undefined, message: undefined })
  void lookupHoverDict(hit.word)
    .then(r => { if (id === seq) Object.assign(state, { loading: false, dictId: r.dictId, dictName: r.dictName, status: r.status, data: r.data, message: r.message }) })
    .catch(e => { if (id === seq) Object.assign(state, { loading: false, status: 'error', message: (e as Error)?.message || t('dictQueryFailed', '查询失败') }) })
}

const scheduleResolve = (ctx: PointerContext, delay: number, isAlt: boolean) => {
  clearTimeout(debounceTimer); clearTimeout(hideTimer)
  debounceTimer = setTimeout(async () => {
    const hit = await Promise.resolve(ctx.resolve()).catch(() => null)
    if (!hit) { if (!cardHovered) scheduleHide(320); return }
    if (isAlt) triggeredByAlt = true
    if (activeClearCb && activeClearCb !== ctx.onClear) activeClearCb()
    activeClearCb = ctx.onClear || null
    showHit(hit)
  }, delay)
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (isMobile()) return
  const cfg = getHoverDictConfig()
  if (!cfg.enabled) return
  if (state.visible && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'd') {
    const t = (e.composedPath?.()[0] || e.target) as HTMLElement | null
    if (!t || (!['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && !t.isContentEditable)) {
      const w = state.word; hide()
      if (w) { e.preventDefault(); e.stopPropagation(); void import('./index').then(m => m.openDict(w)) }
      return
    }
  }
  if (e.key === 'Escape' && state.visible) return hide()
  if (!MOD_KEYS.has(e.key)) { setCursorActive(false); return clearTimeout(debounceTimer) }
  if (cfg.key !== 'none') {
    const active = isHoverModifierActive({ alt: e.altKey, ctrl: e.ctrlKey, shift: e.shiftKey, meta: e.metaKey }, cfg.key)
    setCursorActive(active)
    if (!e.repeat && active && matchesKey(e.key, cfg.key) && lastContext) scheduleResolve(lastContext, 40, cfg.key === 'alt')
  }
}

const handleKeyUp = (e: KeyboardEvent) => {
  const cfg = getHoverDictConfig()
  if (e.key === 'Alt' && triggeredByAlt) { e.preventDefault(); triggeredByAlt = false }
  if (cfg.key !== 'none' && matchesKey(e.key, cfg.key)) {
    setCursorActive(false)
    if (!cardHovered) { clearTimeout(debounceTimer); scheduleHide(360) }
  }
}

export const hoverDictController = {
  hide,
  scheduleHide,
  setLastContext: (ctx: PointerContext | null) => { lastContext = ctx },
  onCursorChange(cb: (active: boolean) => void) {
    ensureCursorStyle(document); ensureGlobal(); cursorListeners.add(cb)
    if (cursorActive) cb(true)
    return () => { cursorListeners.delete(cb); cb(false) }
  },
  handlePointerMove(mod: HoverModifiers, ctx: PointerContext, hasSelection = false) {
    if (isMobile()) return
    lastContext = ctx
    const cfg = getHoverDictConfig()
    if (!cfg.enabled || hasSelection) { setCursorActive(false); return clearTimeout(debounceTimer) }
    const active = isHoverModifierActive(mod, cfg.key)
    setCursorActive(cfg.key !== 'none' && active)
    if (!active) { clearTimeout(debounceTimer); if (!cardHovered && state.visible) scheduleHide(340); return }
    scheduleResolve(ctx, state.visible ? 450 : 260, cfg.key === 'alt')
  },
}

export function attachEpubHoverDict(doc: Document) {
  if (!doc || isMobile() || (doc as any).__sireaderHoverDictSetup) return
  ;(doc as any).__sireaderHoverDictSetup = true
  ensureCursorStyle(document); ensureCursorStyle(doc); cursorDocs.add(doc); ensureGlobal()
  if (cursorActive) doc.documentElement?.classList.add(CURSOR_CLASS)

  const clearEpubSelection = () => {
    if (!(doc as any).__sireaderHoverSelecting) return
    ;(doc as any).__sireaderHoverSelecting = false
    doc.getSelection()?.removeAllRanges()
  }
  let lastX = -1, lastY = -1
  const ctx: PointerContext = { resolve: () => selectWordFromPoint(doc, lastX, lastY), onClear: clearEpubSelection }
  doc.addEventListener('pointermove', (e: PointerEvent) => {
    if ((e.pointerType && e.pointerType !== 'mouse') || (e.clientX === lastX && e.clientY === lastY)) return
    if (e.buttons !== 0) return hide()
    lastX = e.clientX; lastY = e.clientY
    const hasUserSel = !(doc.getSelection()?.isCollapsed ?? true) && !(doc as any).__sireaderHoverSelecting
    hoverDictController.handlePointerMove({ alt: e.altKey, ctrl: e.ctrlKey, shift: e.shiftKey, meta: e.metaKey }, ctx, hasUserSel)
  })
  doc.addEventListener('pointerleave', () => { lastContext = null; scheduleHide(360) })
  doc.addEventListener('pointerdown', () => { clearEpubSelection(); hide() })
  doc.addEventListener('wheel', hide, { passive: true })
  doc.addEventListener('keydown', handleKeyDown)
  doc.addEventListener('keyup', handleKeyUp)
}
