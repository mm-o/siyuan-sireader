import { createApp, h, ref, type App, type Component } from 'vue'
import GlassPopup from '@/components/ui/GlassPopup.vue'

export interface RectAnchor { left: number; top: number; right: number; bottom: number }
export type PopoverAnchor = RectAnchor | { x: number; y: number }

export function computeAnchorPosition(
  anchor: PopoverAnchor | null | undefined,
  w: number,
  hVal: number,
  { pad = 10, gap = 8, align = 'left' as 'left' | 'center' } = {},
) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  if (!anchor) return { left: Math.round(Math.max(pad, (vw - w) / 2)), top: Math.round(Math.max(24, Math.min(vh * 0.16, vh - hVal - pad))) }
  const r: RectAnchor = 'x' in anchor ? { left: anchor.x, top: anchor.y, right: anchor.x, bottom: anchor.y } : anchor
  const left = Math.max(pad, Math.min(align === 'center' ? (r.left + r.right - w) / 2 : r.left, vw - pad - w))
  const below = vh - r.bottom - pad
  const rawTop = below >= hVal + gap || below >= r.top - pad ? r.bottom + gap : r.top - hVal - gap
  return { left: Math.round(left), top: Math.round(Math.max(pad, Math.min(rawTop, vh - pad - hVal))) }
}

const NO_DRAG = 'input,textarea,select,button,a,[contenteditable="true"]'
export function startGlassDrag(e: PointerEvent, panel: HTMLElement | null) {
  if (!panel || e.button !== 0 || (e.target as HTMLElement | null)?.closest?.(NO_DRAG)) return
  e.preventDefault()
  const rect = panel.getBoundingClientRect()
  const sx = e.clientX, sy = e.clientY, ox = rect.left, oy = rect.top
  Object.assign(panel.style, { left: `${Math.round(ox)}px`, top: `${Math.round(oy)}px`, margin: '0', transform: 'none', position: 'fixed' })
  const move = (ev: PointerEvent) => {
    const w = panel.offsetWidth || rect.width
    panel.style.left = `${Math.round(Math.max(36 - w, Math.min(window.innerWidth - 36, ox + ev.clientX - sx)))}px`
    panel.style.top = `${Math.round(Math.max(4, Math.min(window.innerHeight - 32, oy + ev.clientY - sy)))}px`
  }
  const end = () => {
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
  }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
}

const activeWindows = new Map<string, () => void>()
export function openGlassWindow(opts: {
  key?: string; title?: string; anchor?: PopoverAnchor | null; width?: number; height?: number
  maxHeight?: string; padding?: string; overlay?: boolean; component: Component; props?: Record<string, any>
}) {
  if (opts.key) activeWindows.get(opts.key)?.()
  const host = document.body.appendChild(document.createElement('div'))
  const open = ref(true), w = opts.width ?? 420
  const pos = computeAnchorPosition(opts.anchor, w, opts.height ?? 360, { pad: 12, gap: 10, align: 'center' })
  let app: App | null = null, closed = false
  const close = () => {
    if (closed) return
    closed = true; open.value = false
    if (opts.key && activeWindows.get(opts.key) === close) activeWindows.delete(opts.key)
    setTimeout(() => { app?.unmount(); app = null; host.remove() }, 160)
  }
  const style: Record<string, string> = {
    left: `${pos.left}px`, top: `${pos.top}px`, width: `min(${w}px, calc(100vw - 24px))`,
    ...(opts.height ? { height: `min(${opts.height}px, 80vh)` } : {}), ...(opts.maxHeight ? { maxHeight: opts.maxHeight } : {}),
  }
  app = createApp({
    render: () => h(GlassPopup, { open: open.value, title: opts.title, overlay: opts.overlay ?? false, style, onClose: close }, {
      default: () => h('div', { style: `display:flex;flex-direction:column;min-height:0;flex:1;overflow:hidden;${opts.padding ? `padding:${opts.padding}` : ''}` }, [h(opts.component, { ...(opts.props || {}), onClose: close })]),
    }),
  })
  app.mount(host)
  if (opts.key) activeWindows.set(opts.key, close)
  return close
}
