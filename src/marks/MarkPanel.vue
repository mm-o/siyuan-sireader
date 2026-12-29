<template>
  <Teleport to="body">
    <div v-if="state.showMenu || state.showPanel || state.showSendMenu" class="sr-glass-overlay mark-overlay" @click="closeAll" />

    <Transition name="sr-glass-pop">
      <div v-if="state.showMenu" class="mark-menu sr-glass sr-glass-pill" :style="menuPosition" @click.stop>
        <button
          v-for="item in selectionMenuItems"
          :key="item.id"
          class="ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="item.label"
          @pointerdown="item.pointerDown && ($event.stopPropagation(), $event.preventDefault(), item.run())"
          @click.stop="item.run()"
        ><svg><use :xlink:href="item.icon" /></svg><kbd class="mark-kbd">{{ item.key }}</kbd></button>
      </div>
    </Transition>

    <!-- 发送到文档菜单 -->
    <div v-if="state.showSendMenu" class="mark-menu send-menu sr-glass sr-scroll-clean" :style="sendMenuPosition" @click.stop>
      <button v-for="doc in quickDocs" :key="doc.id" class="send-item" @click="() => handleSendToDoc(doc.id)">{{ doc.name }}</button>
      <input v-model="sendSearch" class="b3-text-field send-input" :placeholder="i18n?.searchDocPlaceholder || '搜索文档...'" @input="searchSendDocs" />
      <div v-if="!sendDocs.length" class="send-empty">{{ sendSearch ? (i18n?.noResults || '无结果') : (i18n?.keywordPlaceholder || '输入关键词搜索') }}</div>
      <button v-for="doc in sendDocs" :key="doc.id" class="send-item" @click="() => handleSendToDoc(doc.path?.split('/').pop()?.replace('.sy', '') || doc.id)">{{ doc.hPath || doc.content || i18n?.untitled || '无标题' }}</button>
    </div>

    <div v-if="state.showPanel" v-motion :initial="{ opacity: 0, y: 4 }" :enter="{ opacity: 1, y: 0 }" class="sr-popup sr-popup-panel sr-glass" :style="cardPosition" @click.stop @pointerdown="onPanelDrag">
      <div class="sr-main sr-scroll-clean">
        <MarkCard
          ref="markCardRef"
          :time="formatDateTime(state.currentMark?.timestamp || Date.now())"
          :tags="displayTags"
          :tag-groups="panelTagGroups"
          :selected-tags="displayTags"
          :tag-input="state.tags"
          :i18n="i18n"
          :editing="state.isEditing"
          :editable="!readOnly"
          :text="state.text || i18n?.noContent || '无内容'"
          :chapter="state.isEditing ? '' : (state.currentMark?.chapter || (state.currentMark?.page ? t('pageNumberLabel', '第{page}页', { page: state.currentMark.page }, i18n) : ''))"
          :note="state.note"
          :mark-color="currentMarkColor"
          :kind="getMarkType(state.currentMark)"
          :color-value="state.color"
          :color-options="state.isEditing ? colorOptions : []"
          :style-value="state.style"
          :style-options="state.isEditing ? markStyleOptions : []"
          @update:tag-input="state.tags = $event"
          @update:note="state.note = $event"
          @update:color-value="state.color = $event"
          @update:style-value="setMarkStyle"
          @toggle-tags="togglePanelTags"
          @go="goToMark"
          @edit="handleEdit"
          @cancel="handleCancel"
          @save="handleSave"
        >
          <template #actions>
            <div class="sr-icon-actions">
              <template v-if="!state.isEditing">
                <button type="button" @click.stop="handleCopyMark" class="sr-btn--icon ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n?.copy || '复制'"><svg><use xlink:href="#iconCopy" /></svg></button>
                <button v-if="state.currentMark?.blockId" type="button" @click.stop="handleOpenBlock" @mouseenter="handleShowFloat" @mouseleave="hideFloat" class="sr-btn--icon ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n?.openBlock || '打开块'"><svg><use xlink:href="#iconRef" /></svg></button>
                <button v-else-if="!readOnly" type="button" @click.stop="handleImport" class="sr-btn--icon ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n?.import || '导入'"><svg><use xlink:href="#iconDownload" /></svg></button>
                <button v-if="!readOnly" type="button" @click.stop="handleDelete" class="sr-btn--icon is-danger ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n?.delete || '删除'"><svg><use xlink:href="#iconTrashcan" /></svg></button>
              </template>
              <button type="button" @click.stop="closeAll" class="sr-btn--icon ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n?.close || '关闭'"><svg><use xlink:href="#iconClose" /></svg></button>
            </div>
          </template>
        </MarkCard>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { showMessage } from 'siyuan'
import { t } from '@/i18n'
import type { HighlightColor, Mark, MarkManager } from '@/marks/MarkManager'
import { COLORS, STYLES, collectMarkTagGroups, formatMarkTags, getMarkTags, parseMarkTags, toggleMarkTags } from '@/marks/MarkManager'
import { getMarkType } from '@/marks/useReaderMarks'
import { hideFloat, openBlock, showFloat } from '@/marks/copy'
import { jump } from '@/utils/jump'
import { isMobile } from '@/utils/mobile'
import { MARK_ACTION_KEYS, type MarkShortcutActionName } from '@/utils/keyboard'
import { startGlassDrag } from '@/utils/glassPopover'
import MarkCard from './MarkCard.vue'

interface MarkSelection {
  text: string
  location: { format: 'pdf' | 'epub'; cfi?: string; section?: number; page?: number; rects?: any[] }
}
/** 视口坐标下的锚点：x 为选区末行中心，y 为末行底边 */
interface SelectionAnchor {
  x: number
  y: number
}
interface Bounds {
  left: number
  right: number
  top: number
  bottom: number
}
type MarkStyle = 'highlight' | 'underline' | 'outline' | 'dotted' | 'dashed' | 'double' | 'squiggly'

const props = defineProps<{
  root?: HTMLElement | null
  bookUrl?: string
  manager: MarkManager | null
  i18n?: Record<string, string>
  reader?: any
  currentView?: any
  readOnly?: boolean
  ttsController?: any
  ttsConfig?: any
  quickMarkMode?: boolean
  quickMarkColor?: HighlightColor
  quickMarkStyle?: 'highlight' | 'underline' | 'outline' | 'dotted' | 'dashed' | 'double' | 'squiggly'
  can?: any
  showUpgrade?: any
}>()

const emit = defineEmits<{
  copy: [text: string, selection: any]
  dict: [text: string, x: number, y: number, selection: any]
  copyMarkOnly: [mark: Mark]
}>()

const sendSearch = ref('')
const sendDocs = ref<any[]>([])
const markCardRef = ref<any>(null)
let selectionEditorPending = false
let quickMarkCooldown = false
let selectionDoc: Document | null = null

const state = reactive({
  showMenu: false,
  showPanel: false,
  showSendMenu: false,
  panel: '' as '' | 'card' | 'translate',
  isEditing: false,
  x: 0,
  y: 0,
  bounds: null as Bounds | null,
  selection: null as MarkSelection | null,
  currentMark: null as Mark | null,
  text: '',
  note: '',
  tags: '',
  color: 'yellow' as HighlightColor,
  style: 'highlight' as MarkStyle,
})
const queryRoot = () => props.root || document
const getBookUrl = () => props.bookUrl || (window as any).__currentBookUrl || ''

const readOnly = computed(() => !!props.readOnly)
const isPdf = computed(() => (state.selection?.location.format || state.currentMark?.format) === 'pdf')
const quickDocs = computed(() => (window as any).__sireader_settings?.quickSendDocs || [])
const colorOptions = COLORS.map(color => ({ key: color.color, value: color.color, bg: color.bg }))
const markStyleOptions = STYLES.map(item => ({ value: item.type, label: item.name }))
const colorMap = Object.fromEntries(COLORS.map(color => [color.color, color.bg]))
const currentMarkColor = computed(() => colorMap[state.color] || state.color || '#e0e0e0')
const displayTags = computed(() => state.isEditing ? parseMarkTags(state.tags) : getMarkTags(state.currentMark))
const panelTagGroups = computed(() => collectMarkTagGroups(props.manager, displayTags.value))
const togglePanelTags = (tags: string[]) => state.tags = formatMarkTags(toggleMarkTags(displayTags.value, tags))
const setMarkStyle = (style: string) => {
  state.style = style as MarkStyle
}
const formatDateTime = (ts?: number) => ts ? new Date(ts).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''

/** 阅读器可视区：打开弹窗时测一次，之后只做纯数学，不再触发同步布局 */
const measureBounds = (): Bounds => {
  const rect = props.root?.getBoundingClientRect()
  if (!rect) return { left: 8, right: innerWidth - 8, top: 8, bottom: innerHeight - 8 }
  return { left: rect.left + 8, right: rect.right - 8, top: rect.top + 8, bottom: rect.bottom - 8 }
}

/**
 * 选区锚点：iframe 偏移 + 选区末行矩形。
 * foliate 把一节的所有列横向铺在一个超宽 iframe 里、由父容器 scrollLeft 翻页，
 * 所以先确认选区落在当前可见列内——否则说明命中的是相邻 section 的 iframe，直接判为无效。
 */
const anchorOfRange = (range: Range, doc: Document): SelectionAnchor | null => {
  const rects = range.getClientRects()
  const line = rects[rects.length - 1] ?? range.getBoundingClientRect()
  const box = doc.defaultView?.frameElement?.getBoundingClientRect()
  const root = props.root?.getBoundingClientRect()
  if (box && root && (line.left < root.left - box.left - 2 || line.left > root.right - box.left + 2)) return null
  return {
    x: (box?.left ?? 0) + line.left + Math.max(1, line.width) / 2,
    y: (box?.top ?? 0) + line.bottom,
  }
}

/** fixed 定位：水平钳制在容器内，垂直优先选区下方，放不下再翻到上方（移动端贴顶避开系统选词条） */
const place = (size: { w: number; h: number }, options: { gap?: number; fit?: boolean; avoidAbove?: boolean } = {}) => {
  const bounds = state.bounds ?? measureBounds()
  const gap = options.gap ?? 8
  const below = state.y + gap
  const fitsBelow = below + size.h <= bounds.bottom
  const above = state.y - size.h - gap
  const useAbove = !fitsBelow && !options.avoidAbove && above >= bounds.top
  const top = useAbove ? above : !fitsBelow && options.avoidAbove ? bounds.top : below
  const maxHeight = options.fit && !useAbove && !fitsBelow ? Math.max(96, bounds.bottom - below) : undefined
  return {
    left: `${Math.round(Math.min(bounds.right - size.w / 2, Math.max(bounds.left + size.w / 2, state.x)))}px`,
    top: `${Math.round(top)}px`,
    transform: 'translate(-50%,0)',
    maxHeight: maxHeight ? `${maxHeight}px` : undefined,
  }
}
const menuPosition = computed(() => place({ w: 224, h: 42 }, { avoidAbove: isMobile() }))
const cardPosition = computed(() => place({ w: 300, h: state.panel === 'translate' ? 360 : state.isEditing ? 340 : 196 }, { gap: 10, fit: true }))
const sendMenuPosition = computed(() => {
  const height = quickDocs.value.length * 34 + (sendDocs.value.length ? Math.min(sendDocs.value.length, 5) * 34 : 48) + 40
  return place({ w: 256, h: height }, { fit: true })
})

const markData = (mark: any, extra: Record<string, any> = {}) => ({
  currentMark: mark,
  text: mark.text || '',
  note: mark.note || '',
  tags: formatMarkTags(mark.tags),
  color: mark.color || 'yellow',
  style: mark.style || 'highlight',
  ...extra,
})
const markExportCtx = () => ({ bookUrl: getBookUrl(), isPdf: isPdf.value, showMsg: (msg: string, type?: string) => showMessage(msg, type === 'error' ? 2000 : 1500, type as any), i18n: props.i18n, marks: props.manager })
const selectionArgs = () => {
  const loc = state.selection?.location
  const pos = loc?.cfi || loc?.page || loc?.section
  return pos && loc ? [pos, state.text.trim(), state.color, state.style, loc.rects, (loc as any).textOffset] as const : null
}
const addSelectionMark = async (text: string, color: HighlightColor = state.color, style: typeof state.style = state.style) => {
  const args = selectionArgs()
  return args && props.manager ? await props.manager.addHighlight(args[0], text.trim(), color, style, args[4], args[5]) : null
}
const resetSendState = () => {
  sendSearch.value = ''
  sendDocs.value = []
}
const closeMenus = () => {
  state.showMenu = false
  state.showSendMenu = false
}
const closePanel = (clearSelection = false) => {
  Object.assign(state, {
    showPanel: false,
    panel: '',
    isEditing: false,
    currentMark: null,
    ...(clearSelection ? { selection: null } : {}),
  })
}
const setPanelState = (panel: '' | 'card' | 'translate', extra: Record<string, any> = {}) => {
  closeMenus()
  Object.assign(state, { showPanel: !!panel, panel, ...extra })
}
const openSelectionEditor = async (color?: HighlightColor, style?: MarkStyle) => {
  if (readOnly.value || !state.selection) return
  const mark = await addSelectionMark(state.selection.text, color ?? props.quickMarkColor ?? state.color, style ?? props.quickMarkStyle ?? state.style)
  if (!mark) return
  selectionDoc?.defaultView?.getSelection()?.removeAllRanges()
  window.getSelection()?.removeAllRanges()
  selectionDoc = null
  setPanelState('card', markData(mark, { selection: null, isEditing: true }))
}
const startSelectionEditor = () => {
  if (selectionEditorPending) return
  selectionEditorPending = true
  void openSelectionEditor().finally(() => { selectionEditorPending = false })
}
const onPanelDrag = (e: PointerEvent) => {
  const t = e.target as HTMLElement | null
  if (t?.closest?.('.tr-text,.sr-title,.sr-note-box,.sr-edit-body')) return
  startGlassDrag(e, e.currentTarget as HTMLElement | null)
}
const closeAll = () => {
  resetSendState()
  closeMenus()
  closePanel(true)
}
const openSelectionPanel = async (selection: MarkSelection, anchor: SelectionAnchor) => {
  const sameSelection = state.selection && getSelectionKey(state.selection) === getSelectionKey(selection)
  Object.assign(state, { selection, x: anchor.x, y: anchor.y, bounds: measureBounds() })
  if (props.quickMarkMode) return await handleCopy(props.quickMarkColor, props.quickMarkStyle)
  if (sameSelection && state.showMenu && !state.showPanel && !state.showSendMenu) return
  closePanel()
  Object.assign(state, { currentMark: null, isEditing: false, text: selection.text, note: '', tags: '', showMenu: true, showSendMenu: false })
}
const openMarkPanel = (mark: Mark, x: number, y: number, edit = false) => {
  if (!edit && mark?.flashcard) {
    if (mark.flashcard.kind !== 'excerpt' && mark.style === 'mask') {
      closeAll()
      void props.manager?.toggleMask?.(mark)
      return
    }
    openFlashcardEditorForMark(mark, x, y)
    return
  }
  Object.assign(state, { x, y, bounds: measureBounds() })
  setPanelState('card', markData(mark, { isEditing: edit }))
}

const showAnnotationCard = (mark: any) => {
  if (quickMarkCooldown) return
  const el = queryRoot().querySelector(`[data-id="${mark.id}"]`) as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  openMarkPanel(mark, rect.left + rect.width / 2, rect.bottom)
}

const getSelectionKey = (selection: MarkSelection) => `${selection.location.format}:${selection.location.cfi || selection.location.page || selection.location.section || ''}:${selection.text}`
const openMarkAtRange = (mark: Mark, range: Range, edit = false) => {
  const anchor = anchorOfRange(range, range.startContainer.ownerDocument ?? document)
  if (anchor) openMarkPanel(mark, anchor.x, anchor.y, edit)
}
/** 位置一变就收起，编辑中除外；没有弹窗时直接返回，避免滚动时每帧写状态 */
const collapseOnMove = () => {
  if (state.isEditing || selectionEditorPending) return
  if (!state.showMenu && !state.showPanel && !state.showSendMenu) return
  closeAll()
}
const checkSelection = (doc?: Document, e?: Event) => {
  if (props.quickMarkMode && e && !['mouseup', 'touchend'].includes(e.type)) return
  const process = (targetDoc: Document, index?: number) => {
    const selection = targetDoc.defaultView?.getSelection()
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      if (state.selection) {
        state.selection = null
        selectionDoc = null
      }
      if (state.showMenu && !state.showPanel && !state.showSendMenu) closeAll()
      return false
    }
    try {
      const range = selection.getRangeAt(0)
      const cfi = index !== undefined ? props.reader?.getView().getCFI(index, range) : undefined
      const anchor = anchorOfRange(range, targetDoc)
      if (!anchor) return false
      selectionDoc = targetDoc
      openSelectionPanel({ text: selection.toString().trim(), location: { format: 'epub', cfi } }, anchor)
      return true
    } catch {
      return false
    }
  }
  if (props.reader) {
    const view = props.reader.getView()
    const contents = view.renderer?.getContents?.() ?? []
    // 优先命中触发事件的 iframe；无事件源（快捷键）时找当前有非空选区的 iframe，避免滚动/多章模式下查错 section。
    const target = (doc && contents.find((item: any) => item.doc === doc))
      || contents.find((item: any) => {
        const s = item.doc?.defaultView?.getSelection?.()
        return s && !s.isCollapsed && s.toString().trim()
      })
      || contents.find((item: any) => item.index === view.renderer?.primaryIndex)
      || contents[0]
    if (target) process(target.doc, target.index)
  } else if (props.currentView && doc) process(doc)
}

/** 阅读器位置变化（翻页、跳转、滚动）就收起弹窗；用 foliate 的 relocate 比监听 window scroll 更准，也能覆盖键盘翻页 */
let boundView: any = null
const onShowAnnotation = ((e: CustomEvent) => {
  if (quickMarkCooldown) return
  const { value, range } = e.detail || {}
  if (!range || !props.manager) return
  const mark = props.manager.getAll().find(item => item.cfi === value)
  if (!mark) return
  try {
    openMarkAtRange(mark, range)
  } catch {}
}) as EventListener
const setupAnnotationListeners = () => {
  const view = props.reader?.getView()
  if (!view || !props.manager || boundView === view) return
  boundView = view
  view.addEventListener('show-annotation', onShowAnnotation)
  view.addEventListener('relocate', collapseOnMove)
}
const teardownAnnotationListeners = () => {
  if (!boundView) return
  boundView.removeEventListener('show-annotation', onShowAnnotation)
  boundView.removeEventListener('relocate', collapseOnMove)
  boundView = null
}
const handleGlobalEdit = (e: Event) => {
  const detail = (e as CustomEvent).detail
  if (detail?.manager && detail.manager !== props.manager) return
  detail?.item && openMarkPanel(detail.item, detail.position?.x, detail.position?.y, detail.edit === true)
}

const openFlashcardEditorForMark = (mark: Mark, x: number, y: number) => {
  closeAll()
  if (!mark.flashcard) return
  void import('@/flashcard').then(({ openFlashcardStudio }) => {
    openFlashcardStudio({
      text: mark.text || '',
      bookUrl: props.bookUrl || '',
      bookTitle: '',
      chapter: mark.chapter || '',
      anchor: { x, y },
      editing: mark.flashcard,
      isMasked: mark.style === 'mask' ? !props.manager?.isMaskRevealed?.(mark.id) : false,
      onToggleMask: mark.style === 'mask' ? () => { void props.manager?.toggleMask?.(mark) } : undefined,
      onDelete: () => { void props.manager?.deleteMark?.(mark) },
      onCreated: async (res) => {
        await props.manager?.updateMark?.(mark, {
          style: 'mask',
          note: res.note || undefined,
          flashcard: { ...mark.flashcard, ...res },
        })
      },
    })
  })
}
const handleGlobalEditFlashcard = (e: Event) => {
  const detail = (e as CustomEvent).detail
  if (!detail?.mark?.flashcard) return
  if (detail.bookUrl && props.bookUrl && detail.bookUrl !== props.bookUrl) return
  openFlashcardEditorForMark(detail.mark, detail.x || 0, detail.y || 0)
}

onMounted(() => {
  window.addEventListener('sireader:edit-mark', handleGlobalEdit)
  window.addEventListener('sireader:edit-flashcard-mark', handleGlobalEditFlashcard)
  if (!isMobile()) window.addEventListener('resize', closeAll)
})
onUnmounted(() => {
  window.removeEventListener('sireader:edit-mark', handleGlobalEdit)
  window.removeEventListener('sireader:edit-flashcard-mark', handleGlobalEditFlashcard)
  if (!isMobile()) window.removeEventListener('resize', closeAll)
  teardownAnnotationListeners()
})

const selectionMenuItems = computed(() => {
  const i = props.i18n
  return [
    !readOnly.value && { id: 'note', key: MARK_ACTION_KEYS.note, icon: '#lucide-square-pen', label: `${i?.note || '笔记'} (N)`, run: startSelectionEditor, pointerDown: true },
    !readOnly.value && { id: 'mark', key: 'H', icon: '#iconMark', label: `${i?.mark || '标注'} (1-7 / H / U / O / W)`, run: () => handleCopy() },
    !readOnly.value && { id: 'flashcard', key: MARK_ACTION_KEYS.flashcard, icon: '#lucide-sparkles', label: `${i?.flashcard || '摘录制卡'} (F)`, run: handleFlashcard },
    !readOnly.value && { id: 'send', key: MARK_ACTION_KEYS.send, icon: '#lucide-send', label: `${i?.sendTo || '发送到'} (E)`, run: toggleSendMenu },
    { id: 'copy', key: MARK_ACTION_KEYS.copy, icon: '#iconCopy', label: `${i?.copy || '复制'} (C)`, run: handleCopyText },
    props.ttsConfig?.enabled && { id: 'speak', key: MARK_ACTION_KEYS.speak, icon: '#iconPlay', label: `${i?.ttsPlay || '朗读'} (R)`, run: handleSpeak },
    { id: 'dict', key: MARK_ACTION_KEYS.dict, icon: '#iconLanguage', label: `${i?.dict || '词典'} (D)`, run: handleDict },
    { id: 'translate', key: MARK_ACTION_KEYS.translate, icon: '#iconTranslate', label: `${i?.translate || '翻译'} (T)`, run: handleTranslate },
  ].filter(Boolean) as Array<{ id: string; key: string; icon: string; label: string; run: () => unknown; pointerDown?: boolean }>
})

const EPUB_STYLES = new Set<string>(STYLES.map(s => s.type))
const applyShortcutMark = async (opts: { color?: HighlightColor; style?: MarkStyle; action?: MarkShortcutActionName } = {}) => {
  if (!props.manager) return false
  if (opts.style && !EPUB_STYLES.has(opts.style)) return false
  const style = opts.style
  if (!state.selection && !state.currentMark) checkSelection()
  if (state.isEditing) {
    if (opts.action === 'note') { markCardRef.value?.focusNote?.(); return true }
    if (readOnly.value || (!opts.color && !style)) return false
    if (opts.color) state.color = opts.color
    if (style) setMarkStyle(style)
    return true
  }
  if (state.selection) {
    if (opts.action) {
      const actions: Partial<Record<MarkShortcutActionName, () => unknown>> = {
        note: () => !readOnly.value && openSelectionEditor(opts.color ?? props.quickMarkColor, style ?? props.quickMarkStyle),
        flashcard: () => !readOnly.value && handleFlashcard(),
        send: () => !readOnly.value && toggleSendMenu(),
        copy: handleCopyText,
        speak: () => props.ttsConfig?.enabled && handleSpeak(),
        dict: handleDict,
        translate: handleTranslate,
      }
      const fn = actions[opts.action]
      if (!fn) return false
      await fn()
      return true
    }
    if (readOnly.value) return false
    await addSelectionMark(state.selection.text, opts.color ?? props.quickMarkColor, style ?? props.quickMarkStyle)
    selectionDoc?.defaultView?.getSelection()?.removeAllRanges()
    window.getSelection()?.removeAllRanges()
    closeAll()
    return true
  }
  if (!state.currentMark) return false
  if (opts.action === 'note') { if (readOnly.value) return false; handleEdit(); return true }
  if (opts.action === 'copy') { handleCopyMark(); return true }
  if (readOnly.value) return false
  const updates: any = { ...(opts.color && { color: opts.color }), ...(style && { style }) }
  if (!Object.keys(updates).length) return false
  await props.manager.updateMark(state.currentMark, updates)
  Object.assign(state.currentMark, updates)
  if (opts.color) state.color = opts.color
  if (style) state.style = style
  return true
}

defineExpose({
  openSelectionPanel,
  openMarkPanel,
  closeAll,
  showAnnotationCard,
  checkSelection,
  setupAnnotationListeners,
  applyShortcutMark,
  showSelectionMenu: openSelectionPanel,
  showMenu: (selection: MarkSelection, anchor: SelectionAnchor | number, y?: number) => openSelectionPanel(selection, typeof anchor === 'number' ? { x: anchor, y: y || 0 } : anchor),
  showCard: openMarkPanel,
})

const handleCopy = async (color?: HighlightColor, style?: typeof state.style) => {
  if (readOnly.value) return
  if (!state.selection) return
  await addSelectionMark(state.selection.text, color, style)
  if (!props.quickMarkMode) return closeAll()
  quickMarkCooldown = true
  setTimeout(() => { quickMarkCooldown = false }, 300)
  selectionDoc?.defaultView?.getSelection()?.removeAllRanges()
  window.getSelection()?.removeAllRanges()
  state.selection = null
  selectionDoc = null
}
const toggleSendMenu = () => {
  if (readOnly.value) return
  state.showSendMenu = !state.showSendMenu
  if (state.showSendMenu) resetSendState()
}
const searchSendDocs = async () => {
  const keyword = sendSearch.value.trim()
  if (!keyword) return sendDocs.value = []
  try { sendDocs.value = await (await import('@/composables/useSetting')).searchDocs(keyword) } catch { sendDocs.value = [] }
}
const handleSendToDoc = async (docId: string) => {
  if (readOnly.value) return
  if (props.can && !props.can('quick-send')) return props.showUpgrade?.('quick-send')
  if (!docId) return
  const mark = state.selection ? await addSelectionMark(state.selection.text, props.quickMarkColor, props.quickMarkStyle) : state.currentMark
  if (mark) await (await import('@/marks/copy')).sendMarkToDoc(mark, docId, markExportCtx())
  closeAll()
}
const handleFlashcard = async () => {
  if (readOnly.value || !state.selection) return
  const sel = state.selection
  const args = selectionArgs()
  const manager = props.manager
  const color = props.quickMarkColor
  await (await import('@/marks/copy')).exportFlashcard({
    text: sel.text,
    cfi: sel.cfi,
    page: sel.page,
    chapter: sel.chapter,
  }, {
    ...markExportCtx(),
    anchor: { x: state.x, y: state.y },
    onCreated: async (res: any) => {
      if (!args || !manager) return
      await manager.addHighlight(args[0], sel.text.trim(), color, 'mask', args[4], args[5], undefined, {
        blockId: res.blockId,
        flashcard: res,
        ...(res.note ? { note: res.note } : {}),
      })
    },
  })
  closeAll()
}
const handleCopyText = () => {
  if (!state.selection) return
  navigator.clipboard.writeText(state.selection.text).then(() => showMessage(props.i18n?.copied || '已复制', 1000))
  closeAll()
}
const handleSpeak = () => {
  if (!state.selection || !props.ttsController) return
  if (props.can && !props.can('tts')) return props.showUpgrade?.('tts')
  props.ttsController.speak(state.selection.text, props.ttsConfig)
  closeMenus()
}
const handleDict = async () => {
  if (!state.selection) return
  const { openDict } = await import('@/dict')
  openDict(state.selection.text, state.x, state.y, { text: state.selection.text, cfi: state.selection.location?.cfi, section: state.selection.location?.section, page: state.selection.location?.page, rects: state.selection.location?.rects })
  closeMenus()
}
const handleTranslate = () => {
  if (props.can && !props.can('translate')) return props.showUpgrade?.('translate')
  if (!state.selection?.text) return
  const text = state.selection.text
  const x = state.x, y = state.y
  closeAll()
  void Promise.all([import('@/components/Translate.vue'), import('@/utils/glassPopover')]).then(([{ default: Translate }, { openGlassWindow }]) => {
    openGlassWindow({
      key: 'translate',
      title: props.i18n?.translate || 'Translate',
      anchor: { x, y },
      width: 380,
      maxHeight: 'min(74vh, 560px)',
      padding: '8px 11px 10px',
      component: Translate,
      props: { text, i18n: props.i18n },
    })
  })
}
const handleEdit = () => {
  if (readOnly.value) return
  state.tags = formatMarkTags((state.currentMark as any)?.tags)
  state.isEditing = true
}
const handleCopyMark = () => state.currentMark ? emit('copyMarkOnly', state.currentMark) : emit('copy', state.text)
const handleOpenBlock = () => state.currentMark?.blockId && openBlock(state.currentMark.blockId)
const handleShowFloat = (e: MouseEvent) => state.currentMark?.blockId && showFloat(state.currentMark.blockId, e.target as HTMLElement)
const goToMark = () => {
  if (!state.currentMark) return
  jump(state.currentMark, props.currentView, props.reader, props.manager)
  closeAll()
}
const handleSave = async () => {
  if (readOnly.value) return
  if (!props.manager) return
  try {
    if (state.currentMark) {
      const updates: any = { note: state.note.trim() || undefined, color: state.color, tags: parseMarkTags(state.tags) }
      Object.assign(updates, { text: state.text.trim(), style: state.style })
      const { saveMarkEdit } = await import('@/marks/copy')
      void saveMarkEdit(state.currentMark, updates, { ...markExportCtx(), reader: props.reader })
      Object.assign(state.currentMark, updates)
      showMessage(props.i18n?.saved || '已保存', 1000)
      closeAll()
      return
    }
    const args = selectionArgs()
    const pos = args?.[0]
    if (!pos) return showMessage(props.i18n?.cannotGetPosition || '无法获取位置信息', 2000, 'error')
    const tags = parseMarkTags(state.tags)
    await (state.note.trim() ? props.manager.addNote(pos, state.note.trim(), ...args.slice(1), tags) : props.manager.addHighlight(...args, tags))
    await (await import('@/composables/useSetting')).collectAnnotationTagPresets(tags).catch(() => {})
    closeAll()
  } catch {
    showMessage(props.i18n?.saveError || '保存失败', 2000, 'error')
  }
}
const handleDelete = async () => {
  if (readOnly.value) return
  if (!props.manager || !state.currentMark) return
  try {
    if (await props.manager.deleteMark(state.currentMark)) {
      showMessage(props.i18n?.deleted || '已删除', 1000)
      closeAll()
    } else showMessage(props.i18n?.deleteMarkNotFound || '删除失败：未找到标注', 2000, 'error')
  } catch {
    showMessage(props.i18n?.deleteFailed || '删除失败', 2000, 'error')
  }
}
const handleCancel = () => state.currentMark ? setPanelState('card', { ...markData(state.currentMark, { isEditing: false }) }) : closeAll()
const handleImport = async () => {
  if (readOnly.value) return
  if (!state.currentMark) return
  const { importMark } = await import('@/marks/copy')
  await importMark(state.currentMark, markExportCtx())
}
</script>

<style scoped lang="scss">
.mark-overlay{z-index:949}
.mark-menu{position:fixed;z-index:950;display:flex;align-items:center;gap:2px;padding:4px 5px;button{position:relative;width:28px;height:28px;padding:0;border:none;background:transparent;border-radius:999px;cursor:pointer;transition:background .14s,color .14s,transform .12s;color:var(--b3-theme-on-surface);display:flex;align-items:center;justify-content:center;svg{width:14px;height:14px}&:hover{background:color-mix(in srgb,var(--b3-theme-primary) 14%,transparent);color:var(--b3-theme-primary);transform:scale(1.06)}}}
.mark-kbd{position:absolute;right:2px;bottom:1px;font:700 8px/1 ui-monospace,monospace;color:var(--b3-theme-on-surface);opacity:.72;pointer-events:none}
.mark-menu button:hover .mark-kbd{color:var(--b3-theme-primary);opacity:1}
.send-menu{flex-direction:column;align-items:stretch;width:min(256px,calc(100vw - 20px));max-height:340px;padding:6px;overflow-y:auto;button{width:100%;height:auto;padding:6px 10px;justify-content:flex-start;border-radius:10px;font-size:12px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;&:hover{transform:none}}}
.send-input{margin:3px 2px 5px;width:calc(100% - 4px);border-radius:999px!important;padding-left:10px;padding-right:10px}
.send-empty{padding:12px 8px;text-align:center;color:var(--b3-theme-on-surface-variant);font-size:11.5px;opacity:.65}
.send-item:hover{background:color-mix(in srgb,var(--b3-theme-primary) 12%,transparent)}
.sr-popup-panel{position:fixed;z-index:10002!important;width:min(300px,calc(100vw - 20px));max-height:calc(100vh - 24px);pointer-events:auto;cursor:default;padding:9px 10px}
.sr-popup-panel>.sr-main{display:flex;flex-direction:column;gap:6px;max-height:calc(100vh - 44px);overflow-y:auto;overscroll-behavior:contain}
.sr-icon-actions{display:flex;align-items:center;gap:2px}
</style>
