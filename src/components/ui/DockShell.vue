<template>
  <div v-if="props.tabs?.length" class="sr-shell" :class="`nav-${props.navPosition || 'left'}`">
    <nav class="sr-nav">
      <button
        v-for="tab in props.tabs"
        :key="tab.id"
        class="sr-nav-tab ariaLabel"
        :class="{ 'sr-nav-tab--active': props.activeTab === tab.id }"
        :data-position="props.tooltipDir || 'north'"
        data-tooltip-encoding="none"
        :aria-label="tab.tip"
        @click="$emit('update:activeTab', tab.id)"
      >
        <svg><use :xlink:href="'#' + tab.icon" /></svg>
      </button>
    </nav>
    <slot />
  </div>
  <div v-else class="sr-pane">
    <div v-if="hasToolbar" class="sr-toolbar">
      <div v-if="props.toolbarStartActions?.length || $slots['toolbar-start']" class="sr-toolbar-group">
        <button
          v-for="action in props.toolbarStartActions || []"
          v-show="action.show !== false"
          :key="action.id"
          type="button"
          class="sr-toolbar-btn ariaLabel"
          :class="{ 'is-active': action.active, 'is-warning': action.warning }"
          :data-position="action.tooltipDir || props.toolbarTooltipDir || 'south'"
          data-tooltip-encoding="none"
          :aria-label="action.label"
          @click.stop="$emit('toolbar-action', action.id, $event)"
        >
          <svg><use :xlink:href="action.icon" /></svg>
        </button>
        <slot name="toolbar-start" />
      </div>
      <input
        ref="searchInput"
        v-if="props.searchValue !== undefined"
        :value="props.searchValue"
        :placeholder="props.searchPlaceholder"
        :disabled="props.searchDisabled"
        @input="$emit('update:searchValue', ($event.target as HTMLInputElement).value)"
        @keyup.enter="$emit('search-enter')"
      >
      <slot name="toolbar" />
      <div v-if="props.toolbarMenuAction || props.toolbarActions?.length || $slots['toolbar-end']" class="sr-toolbar-group">
        <div v-if="props.toolbarMenuAction?.show !== false && props.toolbarMenuAction" class="sr-toolbar-menu">
          <button
            type="button"
            class="sr-toolbar-btn ariaLabel"
            :class="{ 'is-active': props.toolbarMenuAction.active, 'is-warning': props.toolbarMenuAction.warning }"
            :data-position="props.toolbarMenuAction.tooltipDir || props.toolbarTooltipDir || 'south'"
            data-tooltip-encoding="none"
            :aria-label="props.toolbarMenuAction.label"
            @click.stop="$emit('toolbar-action', props.toolbarMenuAction.id, $event)"
          >
            <svg><use :xlink:href="props.toolbarMenuAction.icon" /></svg>
          </button>
          <slot name="toolbar-menu" />
        </div>
        <button
          v-for="action in props.toolbarActions || []"
          v-show="action.show !== false"
          :key="action.id"
          type="button"
          class="sr-toolbar-btn ariaLabel"
          :class="{ 'is-active': action.active, 'is-warning': action.warning }"
          :data-position="action.tooltipDir || props.toolbarTooltipDir || 'south'"
          data-tooltip-encoding="none"
          :aria-label="action.label"
          @click.stop="$emit('toolbar-action', action.id, $event)"
        >
          <svg><use :xlink:href="action.icon" /></svg>
        </button>
        <slot name="toolbar-end" />
      </div>
    </div>
    <div class="sr-body" :class="props.bodyClass">
      <slot />
    </div>
    <slot name="overlay" />
  </div>
</template>

<script lang="ts">
import { defineComponent, h } from 'vue'

export const FileTree = defineComponent({
  props: { dense: Boolean },
  setup(props, { slots }) {
    return () => h('div', { class: ['fn__flex-1 fn__flex-column file-tree sy__file bs-view bs-tree-view', { 'bs-tree-view--dense': props.dense }] }, [
      h('div', {
        class: 'fn__flex-1 fn__hidescrollbar',
        onMouseover: (event: MouseEvent) => (event.target as HTMLElement).hasAttribute('data-playlist-item') && event.stopPropagation(),
        onClickCapture: (event: MouseEvent) => {
          if ((event.target as HTMLElement).closest('[role="button"][aria-disabled="true"]')) { event.preventDefault(); event.stopPropagation() }
        },
        onKeydown: (event: KeyboardEvent) => {
          const target = event.target as HTMLElement
          if ((event.key === 'Enter' || event.key === ' ') && target.getAttribute('role') === 'button') { event.preventDefault(); target.click() }
        },
      }, slots.default?.()),
    ])
  },
})
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'

const searchInput = ref<HTMLInputElement>()
defineExpose({ focusSearch: () => searchInput.value?.focus() })

const slots = defineSlots<{
  default?: () => any
  overlay?: () => any
  toolbar?: () => any
  'toolbar-start'?: () => any
  'toolbar-menu'?: () => any
  'toolbar-end'?: () => any
}>()

const props = defineProps<{
  activeTab?: string
  navPosition?: string
  tooltipDir?: string
  tabs?: Array<{ id: string; icon: string; tip: string }>
  bodyClass?: string
  searchValue?: string
  searchPlaceholder?: string
  searchDisabled?: boolean
  toolbarTooltipDir?: string
  toolbarStartActions?: Array<{ id: string; icon: string; label: string; active?: boolean; warning?: boolean; show?: boolean; tooltipDir?: string }>
  toolbarMenuAction?: { id: string; icon: string; label: string; active?: boolean; warning?: boolean; show?: boolean; tooltipDir?: string } | null
  toolbarActions?: Array<{ id: string; icon: string; label: string; active?: boolean; warning?: boolean; show?: boolean; tooltipDir?: string }>
}>()

const hasToolbar = computed(() => props.searchValue !== undefined || !!props.toolbarStartActions?.length || !!props.toolbarMenuAction || !!props.toolbarActions?.length || !!slots.toolbar || !!slots['toolbar-start'] || !!slots['toolbar-menu'] || !!slots['toolbar-end'])

defineEmits<{ 'update:activeTab': [tab: string]; 'update:searchValue': [value: string]; 'search-enter': []; 'toolbar-action': [id: string, event: MouseEvent] }>()
</script>

<style scoped lang="scss">
.sr-shell{position:relative;display:flex;height:100%;overflow:hidden;&.nav-left{flex-direction:row}&.nav-right{flex-direction:row-reverse}&.nav-top{flex-direction:column}&.nav-bottom{flex-direction:column-reverse}}
.sr-shell > :deep(:not(.sr-nav)){flex:1;min-width:0;min-height:0}
.sr-shell :deep(.b3-text-field),.sr-pane :deep(.b3-text-field){background:color-mix(in srgb,var(--b3-theme-on-surface) 5%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--b3-border-color) 75%,transparent)}
.sr-shell :deep(.b3-text-field:focus),.sr-pane :deep(.b3-text-field:focus){background:color-mix(in srgb,var(--b3-theme-on-surface) 8%,transparent);box-shadow:inset 0 0 0 1px var(--b3-theme-primary)}
.sr-nav{display:flex;flex-shrink:0;.nav-left &,.nav-right &{width:40px;flex-direction:column;border-right:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent);padding:6px 0}.nav-top &,.nav-bottom &{height:40px;border-bottom:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent);padding:0 6px}.nav-right &{border-right:0;border-left:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent)}.nav-bottom &{border-bottom:0;border-top:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent)}}
.sr-nav-tab{display:flex;align-items:center;justify-content:center;padding:10px 8px;border:none;background:transparent;cursor:pointer;transition:var(--b3-transition);color:var(--b3-theme-on-surface);svg{width:16px;height:16px}&:hover{color:var(--b3-theme-on-background)}&--active{color:var(--b3-theme-primary)}}
.sr-pane{position:relative;flex:1;min-width:0;min-height:0;height:100%;display:flex;flex-direction:column;overflow:hidden}
.sr-body{flex:1;min-height:0;overflow:hidden}
.sr-toolbar{display:flex;gap:6px;padding:6px 8px;align-items:center;background:transparent;border-bottom:1px solid color-mix(in srgb,var(--b3-border-color) 55%,transparent);flex-shrink:0}
.sr-toolbar input{flex:1;min-width:0;height:28px;padding:0 9px;border:none;border-radius:6px;background:color-mix(in srgb,var(--b3-theme-on-surface) 6%,transparent);font-size:12px;outline:none;color:var(--b3-theme-on-background);transition:box-shadow .15s,background .15s;box-sizing:border-box}
.sr-toolbar input:focus{background:color-mix(in srgb,var(--b3-theme-on-surface) 9%,transparent);box-shadow:inset 0 0 0 1px var(--b3-theme-primary)}
.sr-toolbar input::placeholder{color:var(--b3-theme-on-surface-variant);opacity:.6}
.sr-toolbar-group{display:flex;align-items:center;gap:2px;flex:0 0 auto}
.sr-toolbar-menu{position:relative;display:flex;flex:0 0 auto}
.sr-toolbar-menu :deep(.sr-toolbar-popover){position:absolute;top:34px;right:0;min-width:180px;padding:4px;background:var(--b3-menu-background,var(--b3-theme-surface));border:1px solid var(--b3-border-color);border-radius:var(--b3-border-radius-b,6px);box-shadow:var(--b3-dialog-shadow,0 8px 24px rgba(0,0,0,.16));z-index:20}
.sr-toolbar-menu :deep(.sr-toolbar-popover-section){padding:4px 8px;font-size:11px;font-weight:600;color:var(--b3-theme-on-surface-variant)}
.sr-toolbar-menu :deep(.sr-toolbar-popover-divider){height:1px;background:var(--b3-border-color);margin:4px 0}
.sr-toolbar-menu :deep(.sr-toolbar-popover-item){padding:6px 10px;border-radius:var(--b3-border-radius,4px);cursor:pointer;font-size:12px}
.sr-toolbar-menu :deep(.sr-toolbar-popover-item:hover),
.sr-toolbar-menu :deep(.sr-toolbar-popover-item.active){background:var(--b3-list-hover);color:var(--b3-theme-primary)}
.sr-toolbar-btn{display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:none;border-radius:4px;background:transparent;color:var(--b3-theme-on-surface);opacity:.6;cursor:pointer;transition:var(--b3-transition);svg{width:14px;height:14px}&:hover{opacity:1;background:var(--b3-list-hover)}&:active,&.is-active{opacity:1;color:var(--b3-theme-primary);background:var(--b3-theme-primary-lightest)}&.is-warning{color:var(--b3-theme-error)}}
.sr-body-scroll{min-height:0;overflow:auto}
.sr-body-pad-8{padding:8px;box-sizing:border-box}
.sr-body-stack-8{display:flex;flex-direction:column;gap:8px}
@media (max-width:640px){.sr-shell{flex-direction:column !important}.sr-nav{width:100% !important;height:42px !important;flex-direction:row !important;padding:0 4px !important}}
</style>

<style>
/* 思源原生风格：侧边栏弹窗 / 筛选 / 芯片 / 空状态统一样式语言 */
.sr-pane .sr-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;height:100%;font-size:13px;color:var(--b3-theme-on-surface-variant);opacity:.6}
.sr-pane .sr-manage-panel{position:absolute;top:40px;left:6px;right:6px;z-index:20;max-height:calc(100% - 48px);overflow:auto;padding:10px 12px;box-sizing:border-box;background:var(--b3-menu-background,var(--b3-theme-surface));border:1px solid var(--b3-border-color);border-radius:var(--b3-border-radius-b,6px);box-shadow:var(--b3-dialog-shadow,0 8px 24px rgba(0,0,0,.16))}
.sr-pane .sr-modal__head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--b3-border-color);font-size:13px;font-weight:600;color:var(--b3-theme-on-surface)}
.sr-pane .sr-modal__body{display:flex;flex-direction:column;gap:10px;padding-top:10px;box-sizing:border-box}
.sr-pane .sr-form-item{display:flex;flex-direction:column;gap:5px;padding-bottom:10px;border-bottom:1px solid color-mix(in srgb,var(--b3-border-color) 60%,transparent);font-size:12px}
.sr-pane .sr-form-item:last-child{border-bottom:none;padding-bottom:0}
.sr-pane .sr-chips{display:flex;flex-wrap:wrap;gap:4px}
.sr-pane .sr-chip{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:24px;padding:0 8px;border:1px solid transparent;border-radius:var(--b3-border-radius,4px);background:color-mix(in srgb,var(--b3-theme-on-surface) 6%,transparent);color:var(--b3-theme-on-surface);font-size:12px;line-height:1;white-space:nowrap;transition:var(--b3-transition)}
.sr-pane button.sr-chip{cursor:pointer}
.sr-pane button.sr-chip:hover{background:var(--b3-list-hover)}
.sr-pane .sr-chip.is-active{background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary);border-color:color-mix(in srgb,var(--b3-theme-primary) 35%,transparent)}
.sr-pane .sr-chip.is-primary{background:var(--b3-theme-primary);color:var(--b3-theme-on-primary,#fff)}
.sr-pane .sr-chip.is-danger{background:var(--b3-theme-error);color:#fff}
.sr-pane .sr-chip--reset{background:transparent;color:var(--b3-theme-on-surface-variant);border:1px dashed var(--b3-border-color)}
.sr-pane .sr-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.sr-pane .sr-actions-end{justify-content:flex-end}
.sr-pane .sr-section-line{padding-top:8px;border-top:1px solid var(--b3-border-color)}
.sr-pane .sr-panel-cover{width:112px;height:160px;overflow:hidden;border-radius:var(--b3-border-radius,4px);background:var(--b3-theme-surface-lighter)}
.sr-pane .sr-panel-cover img{width:100%;height:100%;object-fit:cover}
.sr-pane .fade-enter-active,.sr-pane .fade-leave-active{transition:opacity .15s ease}
.sr-pane .fade-enter-from,.sr-pane .fade-leave-to{opacity:0}
/* 书架 & 搜书共享列表与树形基础样式 */
.bs-view{min-height:0;height:100%;padding:0;box-sizing:border-box}
.bs-view.bs-tree-view{padding-top:8px}
.bs-view.bs-tree-view--dense{padding-top:2px}
.bs-tree-view .b3-list{padding:0;margin:0}
.bs-tree-view--dense .b3-list-item{padding-right:4px}
.bs-tree-view .bs-tree-leaf-mark{fill:currentColor;opacity:.7}
.bs-list{display:flex;flex-direction:column;gap:2px;overflow:auto;scrollbar-gutter:stable;padding:6px 4px 6px 6px;box-sizing:border-box;margin:0;background:transparent}
.bs-list .b3-list-item{margin:0}
.bs-row{position:relative;display:flex;align-items:flex-start;gap:10px;min-height:92px;padding:6px 8px 6px 6px;border:none;border-radius:6px;background:transparent;box-sizing:border-box;overflow:hidden;content-visibility:auto;contain-intrinsic-size:auto 96px}
.bs-row__cover{position:relative;overflow:hidden;flex:0 0 auto;width:58px;height:86px;border-radius:6px;background:var(--b3-theme-surface-lighter)}
.bs-row__cover img{display:block;width:100%;height:100%;object-fit:cover;background:inherit;border-radius:inherit;animation:bs-cover-fade .18s ease}
.bs-row__main{display:flex;flex:1;flex-direction:column;justify-content:flex-start;gap:4px;min-width:0;padding:2px 0}
.bs-row__head{display:flex;align-items:flex-start;gap:8px;min-width:0}
.bs-row__title,.bs-row__author,.bs-row .ft__error{color:var(--b3-theme-on-surface);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-row__title{flex:1;min-width:0;font-size:13px;line-height:1.3;font-weight:600;letter-spacing:0}
.bs-row__progress{flex:0 0 auto;padding-top:1px;font-size:11px;line-height:1.2;color:var(--b3-theme-on-surface-variant);font-variant-numeric:tabular-nums}
.bs-row__author{font-size:11px;line-height:1.25;color:var(--b3-theme-on-surface-variant);min-height:14px}
.bs-tags{display:flex;flex-wrap:nowrap;gap:4px;min-height:16px;overflow:hidden}
.bs-tag{display:inline-flex;align-items:center;max-width:78px;padding:0 6px;height:16px;border-radius:5px;border:1px solid var(--bs-tag-border);background:var(--bs-tag-bg);color:var(--bs-tag-color);font-size:9px;font-weight:500;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box;position:relative;flex:0 0 auto}
.bs-tags.is-stacked{gap:0}
.bs-tags.is-stacked .bs-tag{margin-right:-10px;transition:margin-right .15s ease,max-width .15s ease;z-index:1}
.bs-tags.is-stacked .bs-tag:hover{max-width:160px;margin-right:4px;overflow:visible;text-overflow:clip;z-index:2}
.bs-tag--type,.bs-tag--state{background:var(--b3-list-hover);border-color:color-mix(in srgb,var(--b3-border-color) 90%,transparent)}
.bs-tag--type{color:var(--b3-theme-on-surface-variant)}
.bs-tag--reading{color:var(--b3-theme-primary);background:var(--b3-theme-primary-lightest);border-color:color-mix(in srgb,var(--b3-theme-primary) 24%,transparent)}
.bs-row__meta{display:flex;flex-wrap:nowrap;gap:4px;margin-top:auto;font-size:10px;line-height:1.2;color:var(--b3-theme-on-surface-variant);white-space:nowrap;overflow:hidden}
@keyframes bs-cover-fade{from{opacity:0}to{opacity:1}}
</style>
