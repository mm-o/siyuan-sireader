<template>
  <DockShell ref="shell" class="sr-quick-notes" body-class="fn__flex-column" :search-value="state.mode === 'document' ? undefined : state.keyword" :search-placeholder="state.placeholder" :search-disabled="state.searching" :toolbar-start-actions="state.startActions" :toolbar-actions="state.actions" @update:search-value="panel?.setKeyword($event)" @search-enter="panel?.action('search')" @toolbar-action="(id, event) => panel?.action(id, event)">
    <div ref="host" class="fn__flex-1 fn__flex-column" style="min-height:0;overflow:hidden"></div>
  </DockShell>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { Plugin } from 'siyuan'
import DockShell from '@/components/ui/DockShell.vue'
import { createQuickNotesPanel, type NotesToolbar } from '@/marks/quickNotesWindow'

const props = defineProps<{ plugin: Plugin }>()
const host = ref<HTMLElement>()
const shell = ref<InstanceType<typeof DockShell>>()
const state = shallowRef<NotesToolbar>({ mode: 'list', keyword: '', placeholder: '', searching: false, startActions: [], actions: [] })
let panel: ReturnType<typeof createQuickNotesPanel> | undefined
onMounted(() => { panel = createQuickNotesPanel(host.value!, props.plugin, { onChange: value => {
  const focus = value.mode === 'search' && state.value.mode !== 'search'
  state.value = value
  if (focus) void nextTick(() => shell.value?.focusSearch())
} }) })
onBeforeUnmount(() => panel?.destroy())
</script>

<style scoped lang="scss">
.sr-quick-notes :deep(.bs-tree-view){padding:6px 4px}
.sr-quick-notes :deep(.bs-tree-view > .fn__hidescrollbar > .b3-list){margin-bottom:4px;background:transparent}
.sr-quick-notes :deep(.b3-list-item){border-radius:6px;margin:1px 0;transition:background .12s}
.sr-quick-notes :deep(.b3-list-item[data-type="navigation-root"] .b3-list-item__text){font-size:12.5px;font-weight:600}
.sr-quick-notes :deep(.b3-list-item[data-type="navigation-file"] .b3-list-item__text){font-size:12.5px}
.sr-quick-notes :deep(.counter){padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--b3-theme-on-surface) 7%,transparent);font-size:11px}
</style>
