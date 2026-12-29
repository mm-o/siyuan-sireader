<template>
  <DockShell
    class="sr-marks"
    body-class="sr-body-pad-8 sr-body-stack-8"
    v-model:search-value="keyword"
    :search-placeholder="m.searchPlaceholder"
    :toolbar-menu-action="m.toolbarMenuAction.value"
    :toolbar-actions="m.toolbarActions.value"
    toolbar-tooltip-dir="south"
    @click="showOrganize = false"
    @toolbar-action="m.handleToolbarAction"
  >
    <div v-if="m.activeFilterChips.value.length" class="sr-active-filters" @click.stop>
      <button
        v-for="chip in m.activeFilterChips.value"
        :key="`${chip.key}-${chip.value}`"
        class="sr-chip is-active"
        type="button"
        @click="m.toggleFilter(chip.key, chip.value)"
      >
        <span>{{ chip.label }}</span>
        <svg class="sr-chip-x"><use xlink:href="#lucide-x" /></svg>
      </button>
      <button class="sr-chip sr-chip--reset" type="button" @click="m.resetFilter">{{ props.i18n?.resetFilter || '重置' }}</button>
    </div>

    <div class="sr-list" :class="{ 'is-empty': !m.list.value.length }" @scroll.passive="handleMarkListScroll">
      <div v-if="!m.list.value.length" class="sr-empty">{{ m.emptyText.value }}</div>
      <template v-else v-for="row in visibleMarkRows.rows" :key="row.key">
        <div v-if="row.type === 'group'" class="sr-card sr-group" @click="m.toggleGroup(row.item.key)">
          <span class="sr-bar" :class="{ collapsed: m.isCollapsed(row.item.key) }"></span>
          <div class="sr-group-content">
            <span class="sr-group-title">{{ row.item.title || row.item.key }}</span>
            <span class="sr-group-count">{{ row.item.count ?? row.item.items?.length ?? 0 }}</span>
          </div>
        </div>
        <div
          v-else
          class="sr-card"
          :class="{
            'sr-card-edit': m.isEditing(row.mark),
            'sr-card-drag': m.canDragMarks.value,
            'sr-card-child': row.mark.bookUrl,
            'is-dragging': m.dragState.value.from === m.getDragKey(row.mark),
            'is-drag-over': m.dragState.value.over === m.getDragKey(row.mark),
          }"
          :draggable="m.canDragMarks.value"
          @dragstart="m.startMarkDrag($event, row.mark)"
          @dragenter.prevent="m.dragState.value.over = m.getDragKey(row.mark)"
          @dragover.prevent
          @drop.prevent="m.dropMark(row.mark)"
          @dragend="m.endMarkDrag()"
        >
          <MarkCard
            :time="formatDateTime(row.mark.timestamp)"
            :i18n="props.i18n"
            :tags="m.getMarkTags(row.mark)"
            :tag-groups="m.markTagGroups.value"
            :selected-tags="m.editTagList.value"
            :tag-input="editTags"
            :editing="m.isEditing(row.mark)"
            :editable="m.canEdit(row.mark)"
            :text="m.isEditing(row.mark) ? editText : m.mainText(row.mark)"
            :chapter="getMarkChapter(row.mark)"
            :note="m.isEditing(row.mark) ? editNote : row.mark.note"
            :mark-color="m.getBarColor(row.mark)"
            :color-value="editColor"
            :color-options="m.isEditing(row.mark) && m.showEditOptions(row.mark) ? m.getEditColorOptions() : []"
            :style-value="editStyle"
            :style-options="m.isEditing(row.mark) && m.showEditOptions(row.mark) ? m.getEditStyleOptions() : []"
            :kind="getMarkType(row.mark)"
            :flashcard="row.mark.flashcard"
            @update:tag-input="editTags = $event"
            @update:note="editNote = $event"
            @update:color-value="editColor = $event"
            @update:style-value="editStyle = $event"
            @toggle-tags="m.toggleEditTags"
            @go="m.showMark(row.mark)"
            @edit="m.startEdit(row.mark)"
            @cancel="m.cancelEdit"
            @save="m.saveEdit(row.mark)"
          >
            <template #actions>
              <div class="sr-head-actions">
                <button class="ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="props.i18n?.copy || '复制'" @click.stop="m.copyMark(row.mark)"><svg><use xlink:href="#iconCopy" /></svg></button>
                <button v-if="row.mark.blockId && row.mark.type !== 'bookmark'" class="ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="props.i18n?.openBlock || '打开块'" @click.stop="m.openBlock(row.mark.blockId)" @mouseenter="m.onBlockEnter($event, row.mark.blockId)" @mouseleave="m.hideFloat"><svg><use xlink:href="#iconRef" /></svg></button>
                <button v-else-if="m.canImport(row.mark)" class="ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="props.i18n?.import || '导入'" @click.stop="m.importMark(row.mark)"><svg><use xlink:href="#iconDownload" /></svg></button>
                <button v-if="m.canDelete(row.mark)" class="ariaLabel is-danger" data-position="north" data-tooltip-encoding="none" :aria-label="props.i18n?.delete || '删除'" @click.stop="m.deleteMark(row.mark)"><svg><use xlink:href="#iconTrashcan" /></svg></button>
              </div>
            </template>
            <template #extra>
              <img v-if="row.mark.image" class="sr-image-preview" :src="row.mark.image" :alt="m.mainText(row.mark)" @click.stop="m.showMark(row.mark)">
            </template>
          </MarkCard>
        </div>
      </template>
      <button v-if="visibleMarkRows.hasMore" class="sr-more" type="button" @click="loadMoreMarks">{{ props.i18n?.loadMore || '加载更多' }}</button>
    </div>

    <template #overlay>
      <Transition name="fade">
        <div v-if="showOrganize" class="sr-manage-panel" @click.stop>
          <header class="sr-modal__head">
            <span>{{ props.i18n?.filterAnnotations || '筛选标注' }}</span>
            <span class="block__icon block__icon--show sr-icon-btn" :aria-label="props.i18n?.close || '关闭'" @click="showOrganize = false"><svg><use xlink:href="#lucide-x" /></svg></span>
          </header>
          <div class="sr-modal__body">
            <div v-for="group in m.filterGroups.value" :key="group.key" class="sr-form-item">
              <span class="ft__secondary">{{ group.label }}</span>
              <div class="sr-chips">
                <button
                  v-for="opt in group.options"
                  :key="`${group.key}-${opt.value}`"
                  class="sr-chip"
                  :class="{ 'is-active': m.isFilterActive(group.key, opt.value) }"
                  type="button"
                  @click="m.toggleFilter(group.key, opt.value)"
                >
                  <span v-if="opt.color" class="sr-chip-dot" :style="{ background: opt.color }" />
                  <span>{{ opt.label }}</span>
                  <span v-if="opt.count !== undefined" class="sr-chip-count">{{ opt.count }}</span>
                </button>
                <button
                  v-if="group.extra"
                  class="sr-chip"
                  :class="{ 'is-active': group.extra.active }"
                  type="button"
                  @click="group.extra.toggle()"
                >{{ group.extra.label }}</button>
              </div>
            </div>

            <div class="sr-row sr-actions-end sr-section-line">
              <button class="b3-button b3-button--cancel" type="button" @click="m.resetFilter">{{ props.i18n?.resetFilter || '重置筛选' }}</button>
              <button class="b3-button b3-button--text" type="button" @click="showOrganize = false">{{ props.i18n?.done || '完成' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </template>
  </DockShell>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MarkCard from './MarkCard.vue'
import DockShell from '@/components/ui/DockShell.vue'
import { toTimestamp } from '@/marks/MarkManager'
import { getMarkType, useReaderMarks } from '@/marks/useReaderMarks'

const props = withDefaults(defineProps<{ i18n?: any; context?: any }>(), { i18n: () => ({}) })

const m = useReaderMarks(props.i18n, () => props.context)
const { keyword, showOrganize, editText, editNote, editTags, editColor, editStyle } = m

const MARK_RENDER_STEP = 120
const markRenderLimit = ref(MARK_RENDER_STEP)
const dateFormatter = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
const formatDateTime = (ts?: number | string | Date) => dateFormatter.format(toTimestamp(ts, Date.now()))
const rowKey = (item: any, fallback: string) => String(item?.key || item?.groupId || item?.id || item?.page || fallback)
import { t } from '@/i18n'
const getMarkChapter = (mark: any) => m.isEditing(mark) ? '' : (mark?.chapter || (mark?.page ? t('pageNumberLabel', '第{page}页', { page: mark.page }, props.i18n) : ''))

const visibleMarkRows = computed(() => {
  const rows: any[] = []
  let total = 0, visible = 0
  m.list.value.forEach((item: any, itemIndex: number) => {
    if (item?.isGroup) rows.push({ type: 'group', key: `g-${rowKey(item, `${itemIndex}`)}`, item })
    const items = m.getMarkItems(item)
    total += items.length
    const take = Math.max(0, markRenderLimit.value - visible)
    for (let i = 0; i < Math.min(items.length, take); i++) {
      rows.push({ type: 'mark', key: `m-${rowKey(items[i], `${itemIndex}-${i}`)}`, mark: items[i] })
      visible++
    }
  })
  return { rows, hasMore: visible < total }
})

const loadMoreMarks = () => { if (visibleMarkRows.value.hasMore) markRenderLimit.value += MARK_RENDER_STEP }
const handleMarkListScroll = (event: Event) => {
  const el = event.currentTarget as HTMLElement
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 240) loadMoreMarks()
}
watch(m.list, () => { markRenderLimit.value = MARK_RENDER_STEP })
</script>

<style scoped lang="scss">
.sr-active-filters{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding-bottom:6px;border-bottom:1px solid color-mix(in srgb,var(--b3-border-color) 55%,transparent);flex-shrink:0}
.sr-list{flex:1;min-height:0;overflow:auto;padding:2px 2px 6px}
.sr-list.is-empty{overflow:hidden}
.sr-chip-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;box-shadow:inset 0 0 0 1px #0002}
.sr-chip-count{opacity:.65;font-weight:500}
.sr-chip-x{width:10px;height:10px;opacity:.75}
.sr-card{display:flex;gap:5px;padding:7px 9px;margin-bottom:6px;border:1px solid color-mix(in srgb,var(--b3-border-color) 60%,transparent);border-radius:6px;background:color-mix(in srgb,var(--b3-theme-on-surface) 3.5%,transparent);color:var(--b3-theme-on-surface);position:relative;transition:border-color .15s,background .15s;content-visibility:auto;contain-intrinsic-size:90px}
.sr-card:hover{background:var(--b3-list-hover);border-color:color-mix(in srgb,var(--b3-theme-primary) 50%,transparent)}
.sr-card-drag{cursor:grab}
.sr-card.is-dragging{opacity:.45}
.sr-card.is-drag-over{border-color:var(--b3-theme-primary);box-shadow:0 0 0 1px var(--b3-theme-primary) inset}
.sr-group{align-items:center;cursor:pointer;padding:5px 8px;margin-bottom:6px;border-radius:7px;background:color-mix(in srgb,var(--b3-theme-surface) 55%,transparent);border-color:color-mix(in srgb,var(--b3-border-color) 80%,transparent);box-shadow:none}
.sr-group:hover{background:var(--b3-list-hover);box-shadow:none}
.sr-card-child{margin-left:12px}
.sr-group-content{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:1;min-width:0}
.sr-group-title,.sr-group-count{font-size:12.5px;line-height:1.35;font-weight:600}
.sr-group-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-group-count{padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--b3-theme-on-surface) 7%,transparent);color:var(--b3-theme-on-surface-variant);font-size:11px;font-weight:500}
.sr-bar{width:3px;height:14px;border-radius:999px;background:var(--b3-theme-primary);flex-shrink:0}
.sr-bar.collapsed{opacity:.38}
.sr-head-actions{display:flex;align-items:center;gap:2px;flex-shrink:0}
.sr-head-actions button{display:grid;place-items:center;width:22px;height:22px;padding:0;border:0;background:transparent;border-radius:4px;cursor:pointer;color:var(--b3-theme-on-surface-variant)}
.sr-head-actions button:hover{background:var(--b3-list-hover);color:var(--b3-theme-primary)}
.sr-head-actions button.is-danger:hover{color:var(--b3-theme-error,#d23f31)}
.sr-head-actions svg{width:13px;height:13px}
.sr-more{display:block;width:100%;margin:4px 0 8px;padding:6px;border:1px solid color-mix(in srgb,var(--b3-border-color) 75%,transparent);border-radius:6px;background:transparent;color:var(--b3-theme-on-surface-variant);font-size:12px;cursor:pointer}
.sr-more:hover{border-color:var(--b3-theme-primary);color:var(--b3-theme-primary)}
.sr-image-preview{display:block;max-width:100%;max-height:180px;object-fit:contain;border-radius:6px;background:var(--b3-theme-background);cursor:pointer}
</style>
