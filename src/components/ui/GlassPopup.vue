<template>
  <Teleport to="body">
    <div v-if="open && overlay" class="sr-glass-overlay" @click="emit('close')" />
    <Transition name="sr-glass-pop">
      <div v-if="open" ref="panelRef" v-bind="$attrs" class="sr-glass sr-glass-floating" :class="{ 'sr-glass-pill': pill }" @click.stop @pointerdown="onPointerDown">
        <header v-if="title" class="sr-glass-head">
          <span class="sr-glass-title">{{ title }}</span>
          <button type="button" class="sr-btn--icon" :title="closeLabel" @click.stop="emit('close')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </header>
        <slot />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { startGlassDrag } from '@/utils/glassPopover'
import { t } from '@/i18n'

const closeLabel = `${t('close', '关闭')} (Esc)`

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ open: boolean; title?: string; overlay?: boolean; pill?: boolean; draggable?: boolean; escClose?: boolean }>(), { overlay: true, pill: false, draggable: true, escClose: true })
const emit = defineEmits<{ close: [] }>()
const panelRef = ref<HTMLElement | null>(null)
const onPointerDown = (e: PointerEvent) => {
  if (props.draggable && !(e.target as HTMLElement | null)?.closest?.('.fc-main,.dm-body,.tr-text,.sr-hd-body,.sr-body-text,.sr-quote-text,.sr-note-box')) startGlassDrag(e, panelRef.value)
}
const onKeydown = (e: KeyboardEvent) => { if (props.open && props.escClose && e.key === 'Escape') emit('close') }
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<style>
.sr-glass-overlay{position:fixed;inset:0;z-index:10001;background:transparent}
.sr-glass{background:color-mix(in srgb,var(--b3-theme-surface,#fff) 80%,transparent);backdrop-filter:blur(18px) saturate(1.65);-webkit-backdrop-filter:blur(18px) saturate(1.65);color:var(--b3-theme-on-background,var(--b3-theme-on-surface,#1f2328));border:1px solid color-mix(in srgb,var(--b3-border-color,rgba(127,127,127,.28)) 70%,transparent);border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.14),0 2px 8px rgba(0,0,0,.06),inset 0 1px 0 rgba(255,255,255,.32);overflow:hidden;box-sizing:border-box}
.sr-glass-pill{border-radius:999px}
.sr-glass-floating{position:fixed;z-index:10002;max-height:calc(100vh - 24px);display:flex;flex-direction:column}
.sr-glass-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 10px;flex:0 0 auto;cursor:grab;user-select:none;border-bottom:1px solid color-mix(in srgb,var(--b3-border-color,rgba(127,127,127,.2)) 48%,transparent)}
.sr-glass-head:active,.sr-drag-handle:active{cursor:grabbing}
.sr-drag-handle{cursor:grab;user-select:none}
.sr-glass-title{font-size:12.5px;font-weight:700;color:var(--b3-theme-on-background);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-glass-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:6px;flex:0 0 auto;border-top:1px solid color-mix(in srgb,var(--b3-border-color,rgba(127,127,127,.2)) 48%,transparent)}
.sr-glass-pop-enter-active,.sr-glass-pop-leave-active{transition:opacity .14s ease,transform .14s cubic-bezier(.2,.8,.2,1)}
.sr-glass-pop-enter-from,.sr-glass-pop-leave-to{opacity:0;transform:translateY(3px) scale(.97)}
.sr-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:24px;padding:0 10px;border-radius:999px;font:inherit;font-size:11.5px;font-weight:500;line-height:1;border:1px solid color-mix(in srgb,var(--b3-border-color,rgba(127,127,127,.26)) 68%,transparent);background:color-mix(in srgb,var(--b3-theme-background,#fff) 52%,transparent);color:var(--b3-theme-on-surface,inherit);cursor:pointer;white-space:nowrap;transition:background .12s,color .12s,border-color .12s}
.sr-btn:hover:not(:disabled){border-color:var(--b3-theme-primary);color:var(--b3-theme-primary);background:color-mix(in srgb,var(--b3-theme-primary) 12%,transparent)}
.sr-btn:disabled{opacity:.4;cursor:default}
.sr-btn--sm{height:20px;padding:0 7px;font-size:10.5px}
.sr-btn--accent{border-color:color-mix(in srgb,var(--b3-theme-primary,#4285f4) 36%,transparent);background:color-mix(in srgb,var(--b3-theme-primary,#4285f4) 12%,transparent);color:var(--b3-theme-primary,#4285f4);font-weight:600}
.sr-btn--accent:hover:not(:disabled){background:color-mix(in srgb,var(--b3-theme-primary,#4285f4) 22%,transparent)}
.sr-btn--solid{border-color:transparent;background:var(--b3-theme-primary);color:var(--b3-theme-on-primary,#fff)}
.sr-btn--solid:hover:not(:disabled){filter:brightness(1.06);color:var(--b3-theme-on-primary,#fff);background:var(--b3-theme-primary)}
.sr-btn--ok{color:#059669!important;border-color:color-mix(in srgb,#059669 45%,transparent)!important;background:color-mix(in srgb,#059669 12%,transparent)!important}
.sr-btn--icon{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:999px;background:transparent;color:var(--b3-theme-on-surface-variant);cursor:pointer;transition:background .12s,color .12s}
.sr-btn--icon:hover:not(:disabled),.sr-btn--icon.on{background:color-mix(in srgb,var(--b3-theme-primary) 14%,transparent);color:var(--b3-theme-primary)}
.sr-btn--icon.is-danger:hover{background:color-mix(in srgb,var(--b3-theme-error,#d23f31) 14%,transparent);color:var(--b3-theme-error,#d23f31)}
.sr-btn--icon:disabled{opacity:.35;cursor:default}
.sr-btn--icon svg{width:13px;height:13px;flex-shrink:0}
.sr-seg{display:inline-flex;gap:2px;padding:2px;border-radius:999px;flex:0 0 auto;background:color-mix(in srgb,var(--b3-theme-background,#fff) 52%,transparent);border:1px solid color-mix(in srgb,var(--b3-border-color,rgba(127,127,127,.25)) 65%,transparent)}
.sr-seg button{height:21px;padding:0 9px;border:0;border-radius:999px;background:transparent;color:var(--b3-theme-on-surface-variant);font:inherit;font-size:11px;cursor:pointer;transition:all .14s}
.sr-seg button.on{background:var(--b3-theme-primary);color:var(--b3-theme-on-primary,#fff);font-weight:600}
.sr-chip{display:inline-flex;align-items:center;gap:3px;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--b3-theme-on-surface,#64748b) 8%,transparent);color:var(--b3-theme-on-surface-variant,#64748b);font-size:10.5px;line-height:1.55;white-space:nowrap}
.sr-field{background:color-mix(in srgb,var(--b3-theme-background,#fff) 62%,transparent);border:1px solid color-mix(in srgb,var(--b3-border-color,rgba(127,127,127,.28)) 65%,transparent);border-radius:11px;color:var(--b3-theme-on-background);box-sizing:border-box}
.sr-field:focus-within,.sr-field:focus{border-color:var(--b3-theme-primary);outline:none}
/* 思阅全局统一 4px 极细无轨胶囊滚动条（不设 scrollbar-width:thin 避免 Chromium 121+ 覆盖 WebKit 细条） */
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup) ::-webkit-scrollbar,
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup)::-webkit-scrollbar{width:4px!important;height:4px!important;background:transparent!important}
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup) ::-webkit-scrollbar-track,
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup)::-webkit-scrollbar-track{background:transparent!important}
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup) ::-webkit-scrollbar-corner,
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup)::-webkit-scrollbar-corner{background:transparent!important}
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup) ::-webkit-scrollbar-thumb,
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup)::-webkit-scrollbar-thumb{border:0!important;border-radius:999px!important;background:transparent!important;transition:background .15s}
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup) :hover::-webkit-scrollbar-thumb,
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup):hover::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--b3-theme-on-surface-light,#888) 32%,transparent)!important}
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup) ::-webkit-scrollbar-thumb:hover,
:is(.ov-root,.rh-root,.rr-root,.fm-dialog,.sr-shell,.sr-pane,.reader-container,.sr-glass,.bs-tree,.popup)::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--b3-theme-on-surface-light,#888) 54%,transparent)!important}
/* 全局对称滚动槽：所有纵向滚动区域在出现滚动条时保持内容绝对水平居中，绝不向左偏移 */
:is(.ov-wall-wrap.is-scroll,.ov-ir-list,.bs-grid,.bs-list,.bs-tree,.sr-list,.sr-body-scroll,.sr-manage-panel,.sr-cloud-results,.sr-import-list,.sr-import-card,.sr-selection-bar,.rh-nav-scroll,.rh-list-scroll,.rr-scroll,.rr-drawer-list,.fm-body,.fm-presets-list,.dm-body,.sr-hd-mdx,.tr-body,.tr-text,.panel-body,.sr-popup-panel>.sr-main){scrollbar-gutter:stable both-edges}
.rh-nav.is-rail .rh-nav-scroll{scrollbar-gutter:auto}
.rh-nav.is-rail .rh-nav-scroll::-webkit-scrollbar{width:0!important;height:0!important}
.sr-scroll-clean{scrollbar-width:none!important;-ms-overflow-style:none}
.sr-scroll-clean::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}
</style>
