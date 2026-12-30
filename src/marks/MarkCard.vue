<template>
  <div class="sr-main" @click="!editing && emit('go')">
    <div class="sr-head">
      <div class="sr-head-meta">
        <span class="sr-kind-badge" :class="`is-${badgeKind}`">
          <svg><use :xlink:href="badgeIcon" /></svg>
          <span>{{ badgeLabel }}</span>
        </span>
        <div class="sr-time">{{ time }}</div>
      </div>
      <slot name="actions" />
    </div>

    <div v-if="editing" class="sr-edit-body" @click.stop>
      <div v-if="colorOptions.length || styleOptions.length" class="sr-edit-bar">
        <div v-if="colorOptions.length" class="sr-color-picker">
          <button
            v-for="(color, idx) in colorOptions"
            :key="color.key"
            type="button"
            class="sr-color-swatch"
            :class="{ active: colorValue === color.value }"
            :style="{ background: color.bg }"
            :title="`Alt+${idx + 1}`"
            @click.stop="emit('update:colorValue', color.value)"
          ><span class="sr-swatch-key">{{ idx + 1 }}</span></button>
        </div>
        <span v-if="colorOptions.length && styleOptions.length" class="sr-edit-sep" />
        <div v-if="styleOptions.length" class="sr-style-picker">
          <button
            v-for="style in styleOptions"
            :key="style.value"
            type="button"
            class="sr-style-btn"
            :class="{ active: styleValue === style.value }"
            :title="MARK_STYLE_KEYS[style.value] ? `${style.label} (${MARK_STYLE_KEYS[style.value]} / Alt+${MARK_STYLE_KEYS[style.value]})` : style.label"
            @click.stop="emit('update:styleValue', style.value)"
          >
            <svg v-if="style.icon" class="sr-style-svg"><use :xlink:href="style.icon" /></svg>
            <span v-else class="sr-style-icon" :data-type="style.value">A</span>
            <kbd v-if="MARK_STYLE_KEYS[style.value]" class="sr-kbd">{{ MARK_STYLE_KEYS[style.value] }}</kbd>
          </button>
        </div>
      </div>

      <div v-if="text" class="sr-title sr-title--quote" :style="{ '--mark-color': markColor }">
        <div class="sr-quote-text" :title="text">{{ text }}</div>
      </div>

      <textarea
        ref="noteInput"
        class="b3-text-field sr-note-edit"
        :value="note"
        :placeholder="(props.i18n?.inputNote || '写下想法或批注…') + (props.i18n?.noteSaveHint || '（Enter 保存，Shift+Enter 换行）')"
        rows="3"
        @input="emit('update:note', ($event.target as HTMLTextAreaElement).value)"
        @keydown.enter.exact="(e: KeyboardEvent) => { if (!e.isComposing) { e.preventDefault(); emit('save') } }"
        @keydown.ctrl.enter.prevent="emit('save')"
        @keydown.meta.enter.prevent="emit('save')"
        @keydown.esc.stop="emit('cancel')"
      />

      <div class="sr-tag-editor">
        <div class="sr-field-wrap">
          <input
            :value="tagInput"
            class="b3-text-field sr-tag-input"
            :placeholder="props.i18n?.inputTags || '标签（逗号或空格分隔）'"
            @click.stop
            @pointerdown.stop
            @input="emit('update:tagInput', ($event.target as HTMLInputElement).value)"
            @keydown.enter.exact="(e: KeyboardEvent) => { if (!e.isComposing) { e.preventDefault(); emit('save') } }"
            @keydown.ctrl.enter.prevent="emit('save')"
            @keydown.meta.enter.prevent="emit('save')"
            @keydown.esc.stop="emit('cancel')"
          />
          <kbd class="sr-field-kbd">Tab</kbd>
        </div>
        <div v-if="tagGroups.length" class="sr-tag-options">
          <template v-for="group in tagGroups" :key="group.name">
            <button
              type="button"
              class="sr-tag-group-title"
              :class="{ active: isGroupActive(group.tags) }"
              @click.stop="emit('toggle-tags', group.tags)"
            >{{ group.name }}</button>
            <button
              v-for="tag in group.tags"
              :key="tag"
              type="button"
              class="sr-tag-chip"
              :class="{ active: selectedTags.includes(tag) }"
              @click.stop="emit('toggle-tags', [tag])"
            >#{{ tag }}</button>
          </template>
        </div>
      </div>
    </div>

    <template v-else>
      <div class="sr-title" :style="{ '--mark-color': markColor }" @click="onBodyClick">
        <div v-if="chapter" class="sr-inline-chapter" :title="chapter">{{ chapter }}</div>

        <template v-if="flashcard">
          <div v-if="flashcard.kind === 'cloze'" class="sr-body-text" :class="{ 'is-revealed': revealed }" :title="revealed ? (flashcard.clozeText || text) : (props.i18n?.clickToRevealCloze || '点击显示挖空答案')">
            <span v-for="(seg, idx) in clozeSegments" :key="idx" :class="seg.blank ? ['sr-fc-blank', { 'is-hidden': !revealed }] : undefined">{{ seg.text }}</span>
          </div>
          <template v-else-if="flashcard.kind === 'qa'">
            <div class="sr-fc-row" :title="flashcard.front || text">
              <span class="sr-fc-tag">{{ props.i18n?.fcQuestionTag || '问' }}</span>
              <span class="sr-fc-front">{{ flashcard.front || text }}</span>
            </div>
            <div v-if="flashcard.back" class="sr-fc-row">
              <span class="sr-fc-tag sr-fc-tag--ans">{{ props.i18n?.fcAnswerTag || '答' }}</span>
              <span v-if="revealed" class="sr-fc-back is-revealed">{{ flashcard.back }}</span>
              <span v-else class="sr-fc-mask">{{ props.i18n?.clickToReveal || '点击显示答案' }}</span>
            </div>
          </template>
          <template v-else-if="flashcard.kind === 'heading'">
            <div class="sr-fc-heading" :title="flashcard.front || text">{{ flashcard.front || text }}</div>
            <div v-if="flashcard.back && revealed" class="sr-fc-back is-revealed">{{ flashcard.back }}</div>
            <div v-else-if="flashcard.back" class="sr-fc-mask">{{ props.i18n?.clickToReveal || '点击显示答案' }}</div>
          </template>
          <div v-else class="sr-body-text" :title="flashcard.back || text">{{ flashcard.back || text }}</div>
        </template>

        <div v-else-if="text" class="sr-body-text" :class="{ 'is-bookmark': kind === 'bookmark' }" :title="text">{{ text }}</div>
        <slot name="meta" />
      </div>

      <div v-if="displayNote && (!hasFlashcardAnswer || revealed)" class="sr-note-box" :title="displayNote">{{ displayNote }}</div>

      <div v-if="tags.length" class="sr-tag-list">
        <span v-for="tag in tags" :key="tag" class="sr-tag-chip">#{{ tag }}</span>
      </div>
    </template>

    <slot name="extra" />

    <div v-if="editable || flashcard" class="sr-card-foot">
      <template v-if="editing">
        <span class="sr-foot-hint">Alt+1-7 / H U O W</span>
        <div class="sr-foot-actions">
          <button type="button" class="sr-btn-ghost" @click.stop="emit('cancel')"><span>{{ props.i18n?.cancel || '取消' }}</span><kbd class="sr-btn-kbd">Esc</kbd></button>
          <button type="button" class="sr-btn-primary" @click.stop="emit('save')"><span>{{ props.i18n?.save || '保存' }}</span><kbd class="sr-btn-kbd sr-btn-kbd--primary">↵</kbd></button>
        </div>
      </template>
      <template v-else-if="flashcard">
        <button type="button" class="sr-text-btn" @click.stop="emit('go')">
          <MotionIcon icon="target" />
          <span>{{ props.i18n?.locateSource || '定位原文' }}</span>
        </button>
        <button v-if="editable" type="button" class="sr-text-btn sr-text-btn--outline" @click.stop="emit('edit')">
          <MotionIcon icon="pencil" />
          <span>{{ props.i18n?.editFlashcard || '编辑闪卡' }}</span>
        </button>
      </template>
      <template v-else>
        <button type="button" class="sr-text-btn" @pointerdown.stop.prevent="beginEdit" @click.stop="beginEdit">
          <MotionIcon icon="tag" />
          <span>{{ props.i18n?.inputTags || '标签' }}</span>
        </button>
        <button type="button" class="sr-text-btn sr-text-btn--outline" @pointerdown.stop.prevent="beginEdit" @click.stop="beginEdit">
          <MotionIcon icon="pencil" />
          <span>{{ props.i18n?.note || '编辑' }}</span>
          <kbd class="sr-btn-kbd">N</kbd>
        </button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import MotionIcon from '@/components/ui/MotionIcon.vue'
import { focusMobileEditable } from '@/utils/mobile'
import { MARK_STYLE_KEYS } from '@/utils/keyboard'
import { parseClozeSegments, type FlashcardStoredMeta } from '@/flashcard'
import type { MarkTagGroup } from '@/marks/MarkManager'

type ColorOption = { key: string; value: string; bg: string }
type StyleOption = { value: string; label: string; icon?: string }
type MarkKind = 'highlight' | 'note' | 'bookmark' | 'flashcard'

const FC_LABELS: Record<string, string> = { cloze: '挖空', qa: '问答', heading: '标题', excerpt: '摘录' }
const KIND_META: Record<MarkKind, { label: string; icon: string }> = {
  highlight: { label: '标注', icon: '#lucide-map-pin-check' },
  note: { label: '笔记', icon: '#lucide-map-pin-pen' },
  bookmark: { label: '书签', icon: '#lucide-bookmark-check' },
  flashcard: { label: '闪卡', icon: '#lucide-sparkles' },
}

const props = withDefaults(defineProps<{
  time: string
  i18n?: any
  tags?: string[]
  tagGroups?: MarkTagGroup[]
  selectedTags?: string[]
  tagInput?: string
  editing?: boolean
  editable?: boolean
  text?: string
  chapter?: string
  note?: string
  markColor?: string
  colorValue?: string
  colorOptions?: ColorOption[]
  styleValue?: string
  styleOptions?: StyleOption[]
  kind?: MarkKind
  flashcard?: FlashcardStoredMeta
}>(), {
  tags: () => [],
  tagGroups: () => [],
  selectedTags: () => [],
  tagInput: '',
  text: '',
  chapter: '',
  note: '',
  markColor: '#e0e0e0',
  colorValue: '',
  colorOptions: () => [],
  styleValue: 'highlight',
  styleOptions: () => [],
  kind: 'highlight',
})

const badgeKind = computed<MarkKind>(() => props.flashcard ? 'flashcard' : props.kind)
const badgeIcon = computed(() => KIND_META[badgeKind.value].icon)
const badgeLabel = computed(() => {
  if (props.flashcard) {
    const k = props.flashcard.kind
    return props.i18n?.[`fcKind${k[0].toUpperCase()}${k.slice(1)}`] || FC_LABELS[k] || props.i18n?.flashcardShort || '闪卡'
  }
  const kindKey = badgeKind.value === 'flashcard' ? 'flashcardShort' : badgeKind.value
  return props.i18n?.[kindKey] || KIND_META[badgeKind.value].label
})
const hasFlashcardAnswer = computed(() => !!props.flashcard && props.flashcard.kind !== 'excerpt')
const revealed = ref(false)
watch(() => props.flashcard?.blockId, () => { revealed.value = false })
const onBodyClick = (e: MouseEvent) => {
  if (!hasFlashcardAnswer.value) return
  e.stopPropagation()
  revealed.value = !revealed.value
}
const clozeSegments = computed(() => props.flashcard?.kind === 'cloze' ? parseClozeSegments(props.flashcard.clozeText || props.text || '') : [])
const displayNote = computed(() => (props.flashcard?.note || props.note || '').trim())

const noteInput = ref<HTMLTextAreaElement | null>(null)
const beginEdit = () => {
  if (props.editing || noteInput.value === document.activeElement) return
  noteInput.value?.focus({ preventScroll: true })
  emit('edit')
}
watch(() => props.editing, editing => {
  if (editing) nextTick(() => noteInput.value !== document.activeElement && focusMobileEditable(noteInput.value))
}, { immediate: true })
const isGroupActive = (tags: string[]) => !!tags.length && tags.every(tag => props.selectedTags.includes(tag))

const focusNote = () => focusMobileEditable(noteInput.value)
defineExpose({ focusNote })

const emit = defineEmits<{
  'update:tagInput': [value: string]
  'update:note': [value: string]
  'update:colorValue': [value: string]
  'update:styleValue': [value: string]
  'toggle-tags': [tags: string[]]
  edit: []
  cancel: []
  save: []
  go: []
}>()
</script>

<style scoped lang="scss">
.sr-main{display:flex;flex:1;flex-direction:column;gap:4px;min-width:0}
.sr-main>*{flex:0 0 auto;margin:0}
.sr-head{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:18px;cursor:grab;user-select:none}
.sr-head:active{cursor:grabbing}
.sr-head-meta{display:flex;align-items:center;gap:5px;min-width:0}
.sr-time{font-size:11px;line-height:17px;color:var(--b3-theme-on-surface-variant);white-space:nowrap;flex-shrink:0;opacity:.8}

.sr-kind-badge{display:inline-flex;align-items:center;gap:3px;height:18px;padding:0 7px;border-radius:999px;font-size:10.5px;font-weight:600;line-height:1;white-space:nowrap;svg{width:10.5px;height:10.5px;flex-shrink:0}}
.sr-kind-badge.is-flashcard{background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary)}
.sr-kind-badge.is-highlight{background:color-mix(in srgb,#f59e0b 15%,transparent);color:#b45309}
.sr-kind-badge.is-note{background:color-mix(in srgb,#10b981 14%,transparent);color:#047857}
.sr-kind-badge.is-bookmark{background:color-mix(in srgb,#ec4899 14%,transparent);color:#be185d}
:global([data-theme-mode="dark"]) .sr-kind-badge.is-highlight{background:color-mix(in srgb,#f59e0b 20%,transparent);color:#fbbf24}
:global([data-theme-mode="dark"]) .sr-kind-badge.is-note{background:color-mix(in srgb,#10b981 20%,transparent);color:#34d399}
:global([data-theme-mode="dark"]) .sr-kind-badge.is-bookmark{background:color-mix(in srgb,#ec4899 20%,transparent);color:#f472b6}

.sr-title{position:relative;display:flex;flex-direction:column;gap:3px;padding:0 0 0 8px;font-size:12.5px;line-height:1.42;color:var(--b3-theme-on-surface);cursor:pointer}
.sr-title::before{content:"";position:absolute;left:0;top:2px;bottom:2px;width:3px;border-radius:999px;background:var(--mark-color,#e0e0e0)}
.sr-title--quote{cursor:default;padding:5px 9px 5px 11px;border-radius:10px;background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent);&::before{left:3px;top:6px;bottom:6px}}
.sr-quote-text{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;font-size:12px;line-height:1.45;color:var(--b3-theme-on-surface-variant);word-break:break-word}
.sr-inline-chapter{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--b3-theme-on-surface-variant);font-size:11px;font-weight:500;line-height:1.3;opacity:.82}
.sr-body-text,.sr-fc-back{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:400;line-height:1.42;word-break:break-word;white-space:normal}
.sr-body-text.is-bookmark{font-weight:500;color:var(--b3-theme-primary)}
.sr-body-text.is-revealed,.sr-fc-back.is-revealed{display:block;-webkit-line-clamp:unset;max-height:112px;overflow-y:auto}
.sr-fc-back{font-size:12px;color:var(--b3-theme-on-surface-variant)}
.sr-fc-mask{display:inline-flex;align-items:center;padding:1px 8px;border-radius:4px;background:color-mix(in srgb,var(--b3-theme-on-surface) 7%,transparent);color:var(--b3-theme-on-surface-variant);font-size:11px;font-weight:500;line-height:18px;user-select:none;transition:background .15s,color .15s}
.sr-title:hover .sr-fc-mask{background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary)}
.sr-fc-heading{font-weight:600;color:var(--b3-theme-on-surface);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-fc-row{display:flex;align-items:baseline;gap:5px;min-width:0}
.sr-fc-front{min-width:0;font-weight:600;color:var(--b3-theme-on-surface);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-fc-tag{flex:0 0 auto;padding:0 4px;border-radius:3px;background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary);font-size:10px;font-weight:700;line-height:16px}
.sr-fc-tag--ans{background:color-mix(in srgb,var(--b3-theme-on-surface) 9%,transparent);color:var(--b3-theme-on-surface-variant)}
.sr-fc-blank{padding:0 4px;margin:0 1px;border-radius:3px;background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary);border-bottom:1.5px solid color-mix(in srgb,var(--b3-theme-primary) 55%,transparent);font-weight:600;transition:background .15s,color .15s}
.sr-fc-blank.is-hidden{color:transparent;background:color-mix(in srgb,var(--b3-theme-primary) 22%,var(--b3-theme-surface));border-bottom-style:dashed;user-select:none}

.sr-note-box{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;padding:4px 8px;border-radius:9px;background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent);color:var(--b3-theme-on-surface);font-size:11.5px;line-height:1.4;white-space:pre-wrap;word-break:break-word}

.sr-tag-list{display:flex;flex-wrap:wrap;align-items:center;gap:4px;max-height:19px;overflow:hidden}
.sr-tag-chip{display:inline-flex;align-items:center;height:18px;padding:0 7px;border:0;border-radius:999px;background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary);font-size:10.5px;line-height:18px;cursor:default}
button.sr-tag-chip{cursor:pointer;opacity:.62;transition:opacity .12s}
button.sr-tag-chip:hover,button.sr-tag-chip.active{opacity:1}

.sr-edit-body{display:flex;flex-direction:column;gap:6px;min-width:0}
.sr-edit-bar{display:flex;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:6px;padding:2px 0;border:0;background:transparent}
.sr-edit-sep{width:1px;height:14px;background:color-mix(in srgb,var(--b3-border-color) 75%,transparent);flex-shrink:0}
.sr-color-picker{display:flex;align-items:center;gap:4px;flex-wrap:nowrap}
.sr-color-swatch{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;border:1px solid #0002;border-radius:50%;cursor:pointer;transition:transform .12s;box-shadow:inset 0 0 0 1px #fff5;flex-shrink:0}
.sr-swatch-key{font-size:8.5px;font-weight:800;line-height:1;color:rgba(0,0,0,.76);text-shadow:0 1px 0 rgba(255,255,255,.35);pointer-events:none}
.sr-color-swatch:hover{transform:scale(1.12)}
.sr-color-swatch.active{border-color:var(--b3-theme-primary);box-shadow:0 0 0 1.5px var(--b3-theme-primary),inset 0 0 0 1.5px #fff}
.sr-style-picker{display:inline-flex;align-items:center;gap:2px;flex-shrink:0}
.sr-style-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;width:23px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--b3-theme-on-surface-variant);cursor:pointer;transition:background .12s,color .12s}
.sr-kbd{position:absolute;right:1px;bottom:1px;font:700 7.5px/1 ui-monospace,monospace;color:var(--b3-theme-on-surface);opacity:.78;pointer-events:none}
.sr-style-btn:hover{background:color-mix(in srgb,var(--b3-theme-on-surface) 8%,transparent);color:var(--b3-theme-on-surface)}
.sr-style-btn.active{background:var(--b3-theme-primary);color:var(--b3-theme-on-primary,#fff)}
.sr-style-btn.active .sr-kbd{color:var(--b3-theme-on-primary,#fff);opacity:.95}
.sr-style-svg{width:12px;height:12px}
.sr-style-icon{font-size:11px;font-weight:700;line-height:1;transform:translate(-2px,-1px)}
.sr-style-icon[data-type="underline"]{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:2px}
.sr-style-icon[data-type="strikeout"]{text-decoration:line-through;text-decoration-thickness:2px}
.sr-style-icon[data-type="outline"]{padding:0 2px;border:1px solid currentColor;border-radius:2px}
.sr-style-icon[data-type="dotted"]{border-bottom:2px dotted currentColor}
.sr-style-icon[data-type="dashed"]{border-bottom:2px dashed currentColor}
.sr-style-icon[data-type="double"]{border-bottom:3px double currentColor}
.sr-style-icon[data-type="squiggly"]{text-decoration:underline wavy;text-decoration-thickness:1px;text-underline-offset:2px}

.sr-field-wrap{position:relative;width:100%}
.sr-field-kbd{position:absolute;right:6px;top:50%;transform:translateY(-50%);padding:1px 4px;border-radius:3px;background:color-mix(in srgb,var(--b3-theme-on-surface) 9%,transparent);color:var(--b3-theme-on-surface);font:700 9px/1.2 ui-monospace,monospace;opacity:.75;pointer-events:none}
.sr-note-edit{width:100%;box-sizing:border-box;min-height:66px;resize:vertical;padding:6px 9px;border-radius:8px;border:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent);background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent);color:var(--b3-theme-on-surface);font-family:inherit;font-size:12.5px;line-height:1.58;box-shadow:none}
.sr-note-edit:focus,.sr-tag-input:focus{border-color:var(--b3-theme-primary);background:color-mix(in srgb,var(--b3-theme-on-surface) 6%,transparent);outline:none;box-shadow:none}
.sr-tag-editor{display:flex;flex-direction:column;gap:5px}
.sr-tag-input{width:100%;box-sizing:border-box;height:26px;padding:0 34px 0 9px;border-radius:8px;border:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent);background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent);color:var(--b3-theme-on-surface);font-size:12px;box-shadow:none}
.sr-tag-options{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.sr-tag-group-title{flex:0 0 auto;height:18px;padding:0 6px;border:1px dashed var(--b3-border-color);border-radius:4px;background:transparent;color:var(--b3-theme-on-surface-variant);font-size:10.5px;font-weight:500;line-height:16px;white-space:nowrap;cursor:pointer}
.sr-tag-group-title.active{border-color:var(--b3-theme-primary);color:var(--b3-theme-primary);background:var(--b3-theme-primary-lightest)}

.sr-card-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:4px;border-top:1px solid color-mix(in srgb,var(--b3-border-color) 55%,transparent)}
.sr-foot-hint{font-size:10.5px;color:var(--b3-theme-on-surface-variant);opacity:.8}
.sr-foot-actions{display:flex;align-items:center;gap:6px}
.sr-text-btn{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 7px;border:0;border-radius:999px;background:transparent;color:var(--b3-theme-on-surface-variant);font:inherit;font-size:11px;line-height:1;cursor:pointer;transition:background .12s,color .12s}
.sr-text-btn:hover{background:color-mix(in srgb,var(--b3-theme-primary) 12%,transparent);color:var(--b3-theme-primary)}
.sr-text-btn svg{width:12px;height:12px;flex-shrink:0}
.sr-text-btn--outline{padding:0 9px;border:1px solid color-mix(in srgb,var(--b3-border-color) 70%,transparent);border-radius:999px;background:color-mix(in srgb,var(--b3-theme-background) 55%,transparent);color:var(--b3-theme-on-surface)}
.sr-text-btn--outline:hover{border-color:var(--b3-theme-primary);color:var(--b3-theme-primary);background:color-mix(in srgb,var(--b3-theme-primary) 12%,transparent)}
.sr-btn-ghost{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 10px;border:1px solid color-mix(in srgb,var(--b3-border-color) 70%,transparent);border-radius:999px;background:transparent;color:var(--b3-theme-on-surface-variant);font:inherit;font-size:11.5px;cursor:pointer}
.sr-btn-ghost:hover{background:var(--b3-list-hover);color:var(--b3-theme-on-surface)}
.sr-btn-primary{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 12px;border:0;border-radius:999px;background:var(--b3-theme-primary);color:var(--b3-theme-on-primary,#fff);font:inherit;font-size:11.5px;font-weight:500;cursor:pointer}
.sr-btn-primary:hover{filter:brightness(1.06)}
.sr-btn-kbd{padding:1px 4px;border-radius:3px;background:color-mix(in srgb,var(--b3-theme-on-surface) 10%,transparent);color:var(--b3-theme-on-surface);font:700 9px/1.1 ui-monospace,monospace;opacity:.8}
.sr-btn-kbd--primary{background:rgba(255,255,255,.22);color:var(--b3-theme-on-primary,#fff);opacity:.95}
</style>
