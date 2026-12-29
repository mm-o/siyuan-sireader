<template>
  <GlassPopup
    :open="open"
    class="fc-popup"
    :style="panelStyle"
    role="dialog"
    @close="close"
    @keydown="onKeydown"
  >
      <header class="fc-head sr-drag-handle">
        <div class="sr-seg" role="tablist">
          <button v-for="k in KINDS" :key="k.id" type="button" :class="{ on: kind === k.id }" @click="kind = k.id">
            {{ k.label }}
          </button>
        </div>
        <div class="fc-head-actions">
          <button
            v-if="onToggleMaskCb"
            type="button"
            class="sr-btn--icon"
            :class="{ on: !isMasked }"
            :title="isMasked ? t('fcRevealMask', '透视原文答案') : t('fcRestoreMask', '恢复原文遮罩')"
            @click="handleToggleMask"
          >
            <svg><use :xlink:href="isMasked ? '#iconEye' : '#iconEyeoff'" /></svg>
          </button>
          <button
            v-if="editingBlockId"
            type="button"
            class="sr-btn--icon"
            :title="t('fcOpenBlock', '在思源中打开闪卡块')"
            @click="openBlockInSiYuan"
          >
            <svg><use xlink:href="#iconRef" /></svg>
          </button>
          <button
            v-if="onDeleteCb"
            type="button"
            class="sr-btn--icon is-danger"
            :title="t('fcDeleteMark', '删除闪卡标记')"
            @click="handleDelete"
          >
            <svg><use xlink:href="#iconTrashcan" /></svg>
          </button>
          <button
            v-if="kind === 'cloze' && hasCloze"
            type="button"
            class="sr-btn--icon"
            :title="t('fcResetCloze', '重置全部挖空')"
            @click="clearCloze"
          >
            <svg><use xlink:href="#iconUndo" /></svg>
          </button>
          <button
            v-if="!editingBlockId"
            type="button"
            class="sr-btn--icon"
            :class="{ on: optionsOpen }"
            :title="t('fcOptionsTitle', '目标文档、卡包与回链设置')"
            @click="optionsOpen = !optionsOpen"
          >
            <svg><use xlink:href="#lucide-sliders-horizontal" /></svg>
          </button>
          <button type="button" class="sr-btn--icon" :title="`${t('close', '关闭')} (Esc)`" @click="close">
            <svg><use xlink:href="#iconClose" /></svg>
          </button>
        </div>
      </header>

      <div class="fc-main">
        <template v-if="kind === 'cloze'">
          <textarea
            ref="clozeInputRef"
            v-model="clozeText"
            class="b3-text-field fc-ta"
            rows="4"
            :placeholder="t('fcClozePlaceholder', '拖选或双击关键词即可自动挖空…')"
            @mouseup="onClozeMouseUp"
            @dblclick="onClozeMouseUp"
          />
          <div v-if="hasCloze" class="fc-preview-line" :title="t('fcPreviewToggle', '点击切换正面/背面预览')" @click="revealed = !revealed">
            <template v-for="(seg, idx) in clozeSegments" :key="idx">
              <span v-if="seg.blank && !revealed" class="fc-blank">···</span>
              <mark v-else-if="seg.blank" class="fc-hit">{{ seg.text }}</mark>
              <template v-else>{{ seg.text }}</template>
            </template>
            <span v-if="linkPreviewLabel" class="fc-link-tag">{{ linkPreviewLabel }}</span>
          </div>
          <div v-else class="fc-hint">{{ t('fcClozeHint', '拖选或双击上方关键词即自动挖空') }}</div>
        </template>

        <template v-else-if="kind === 'qa' || kind === 'heading'">
          <div class="fc-front-row">
            <input
              ref="frontInputRef"
              v-model="front"
              class="b3-text-field fc-input"
              :placeholder="kind === 'heading' ? t('fcHeadingPlaceholder', '标题（正面）…') : t('fcQuestionPlaceholder', '问题（正面）…')"
            />
            <button type="button" class="fc-chip-btn" :title="t('fcPromoteSelectionTitle', '将下方选中文本设为题干')" @click="promoteSelectionToFront">
              {{ t('fcPromoteSelection', '选词作题') }}
            </button>
          </div>
          <div class="fc-prompts">
            <button v-for="p in quickPrompts" :key="p" type="button" class="fc-prompt" @click="front = p">{{ p }}</button>
          </div>
          <textarea ref="backInputRef" v-model="back" class="b3-text-field fc-ta" rows="3" :placeholder="t('fcBackPlaceholder', '答案 / 原文（背面）…')" />
        </template>

        <template v-else>
          <textarea ref="excerptInputRef" v-model="back" class="b3-text-field fc-ta" rows="4" :placeholder="t('fcExcerptPlaceholder', '摘录正文…')" />
        </template>

        <input v-model="note" class="b3-text-field fc-input fc-note" :placeholder="t('fcNotePlaceholder', '补充批注（可选）')" />

        <div v-if="optionsOpen" class="fc-opts">
          <div class="fc-opt-row">
            <span>{{ t('fcBacklink', '回链') }}</span>
            <div class="sr-seg fc-seg--sm">
              <button type="button" :class="{ on: linkStyle === 'minimal' }" @click="linkStyle = 'minimal'">{{ t('fcLinkMinimal', '极简') }} 🔖</button>
              <button type="button" :class="{ on: linkStyle === 'short' }" @click="linkStyle = 'short'">{{ t('fcLinkShort', '短书名') }}</button>
              <button type="button" :class="{ on: linkStyle === 'none' }" @click="linkStyle = 'none'">{{ t('fcLinkNone', '不附') }}</button>
            </div>
          </div>
          <div class="fc-opt-row">
            <span>{{ t('fcDoc', '文档') }}</span>
            <button type="button" class="fc-doc-pick" @click="docPickerOpen = !docPickerOpen">
              <span>{{ docName || FLASHCARD_INBOX_TITLE }}</span>
              <em v-if="isInboxDoc">{{ t('auto', '自动') }}</em>
            </button>
          </div>
          <div v-if="docPickerOpen" class="fc-doc-search">
            <input v-model="docKeyword" class="b3-text-field fc-input" :placeholder="t('quickNotesSearchPlaceholder', '搜索思源文档…')" @input="onDocSearch" />
            <div class="fc-doc-list">
              <button type="button" class="fc-doc-opt" @click="pickInboxDoc">
                <span>{{ FLASHCARD_INBOX_TITLE }}</span><em>{{ t('themeDefault', '默认') }}</em>
              </button>
              <button v-for="d in docResults" :key="d.id" type="button" class="fc-doc-opt" @click="pickDoc(d)">
                <span>{{ d.name }}</span>
              </button>
            </div>
          </div>
          <div class="fc-opt-row">
            <span>{{ t('fcDeck', '卡包') }}</span>
            <select v-model="deckId" class="b3-select fc-select">
              <option v-for="d in decks" :key="d.id" :value="d.id">{{ d.name }}</option>
            </select>
          </div>
          <label v-if="bookUrl && docId && !alreadyBound" class="fc-check">
            <input v-model="bindToBook" type="checkbox" />
            <span>{{ t('fcBindBookDoc', '同时绑定为本书笔记文档') }}</span>
          </label>
        </div>
      </div>

      <footer class="sr-glass-foot">
        <span class="fc-doc-mini" :title="docName || FLASHCARD_INBOX_TITLE" @click="optionsOpen = !optionsOpen">
          <svg><use xlink:href="#iconFile" /></svg>{{ docName || FLASHCARD_INBOX_TITLE }}
        </span>
        <span class="fc-sp" />
        <button type="button" class="sr-btn sr-btn--solid" :disabled="submitting" @click="submit">
          {{ submitting ? t('savingEllipsis', '保存中…') : (editingBlockId ? t('fcSaveUpdate', '保存更新') : t('fcCreate', '生成闪卡')) }}
        </button>
      </footer>
  </GlassPopup>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { showMessage } from 'siyuan'
import { DEFAULT_RIFF_DECK_ID, searchDocs } from '@/api'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import GlassPopup from '@/components/ui/GlassPopup.vue'
import { computeAnchorPosition } from '@/utils/glassPopover'
import { t } from '@/i18n'
import {
  FLASHCARD_INBOX_TITLE,
  FLASHCARD_STUDIO_EVENT,
  compactBookTitle,
  createFlashcardFromDraft,
  loadFlashcardDecks,
  parseClozeSegments,
  suggestFlashcardTitle,
  updateFlashcardFromDraft,
  wrapClozeSelection,
  type FlashcardCreatedResult,
  type FlashcardDeck,
  type FlashcardKind,
  type FlashcardLinkStyle,
  type FlashcardStudioPayload,
} from '@/flashcard'

const KINDS = computed<Array<{ id: FlashcardKind; label: string }>>(() => [
  { id: 'cloze', label: t('fcKindCloze', '挖空') },
  { id: 'qa', label: t('fcKindQa', '问答') },
  { id: 'heading', label: t('fcKindHeading', '标题') },
  { id: 'excerpt', label: t('fcKindExcerpt', '摘录') },
])

const KIND_KEY = 'sireader:flashcard:last-kind'
const LINK_STYLE_KEY = 'sireader:flashcard:link-style'

const readLS = (key: string, fallback: string) => {
  try { return localStorage.getItem(key) || fallback } catch { return fallback }
}

const open = ref(false)
const submitting = ref(false)
const revealed = ref(false)
const optionsOpen = ref(false)
const anchor = ref<{ x: number; y: number } | null>(null)

const kind = ref<FlashcardKind>((() => {
  const v = readLS(KIND_KEY, 'cloze')
  return v === 'cloze' || v === 'qa' || v === 'heading' || v === 'excerpt' ? v : 'cloze'
})())
const linkStyle = ref<FlashcardLinkStyle>((() => {
  const v = readLS(LINK_STYLE_KEY, 'minimal')
  return v === 'minimal' || v === 'short' || v === 'none' ? v : 'minimal'
})())

const front = ref('')
const back = ref('')
const clozeText = ref('')
const note = ref('')
const chapter = ref('')
const linkUrl = ref('')
const linkMarkdown = ref('')
const bookUrl = ref('')
const bookTitle = ref('')
const editingBlockId = ref('')
const isMasked = ref(true)
let onCreatedCb: ((result: FlashcardCreatedResult) => void | Promise<void>) | undefined
let onToggleMaskCb: (() => void | Promise<void>) | undefined
let onDeleteCb: (() => void | Promise<void>) | undefined

const decks = ref<FlashcardDeck[]>([{ id: DEFAULT_RIFF_DECK_ID, name: t('fcDefaultDeck', '默认卡包') }])
const deckId = ref(DEFAULT_RIFF_DECK_ID)
const docId = ref('')
const docName = ref('')
const isInboxDoc = ref(true)
const alreadyBound = ref(false)
const bindToBook = ref(false)

const docPickerOpen = ref(false)
const docKeyword = ref('')
const docResults = ref<Array<{ id: string; name: string }>>([])
const clozeInputRef = ref<HTMLTextAreaElement | null>(null)
const frontInputRef = ref<HTMLInputElement | null>(null)
const backInputRef = ref<HTMLTextAreaElement | null>(null)
const excerptInputRef = ref<HTMLTextAreaElement | null>(null)

const panelStyle = computed(() => {
  const { left, top } = computeAnchorPosition(anchor.value, 308, 300, { pad: 12, gap: 12, align: 'center' })
  return { left: `${left}px`, top: `${top}px`, width: 'min(308px, calc(100vw - 20px))', gap: '6px', padding: '9px 10px' }
})

const quickPrompts = computed(() => {
  const list: string[] = []
  if (chapter.value) list.push(chapter.value)
  list.push(t('fcPromptMainPoint', '核心观点是什么？'), t('fcPromptWhy', '为什么会这样？'), t('fcPromptConcept', '关键概念？'))
  return list
})

const clozeSegments = computed(() => kind.value === 'cloze' ? parseClozeSegments(clozeText.value.trim()) : [])
const hasCloze = computed(() => clozeSegments.value.some(s => s.blank))
const linkPreviewLabel = computed(() => {
  if (!linkUrl.value || linkStyle.value === 'none') return ''
  return linkStyle.value === 'short' ? `${compactBookTitle(bookTitle.value)} 🔖` : '🔖'
})

const ensureSuggestedFront = () => {
  if ((kind.value === 'qa' || kind.value === 'heading') && !front.value.trim()) {
    front.value = suggestFlashcardTitle(back.value || clozeText.value, chapter.value).front
  }
}

const focusActiveInput = async () => {
  await nextTick()
  if (kind.value === 'cloze') clozeInputRef.value?.focus()
  else if (kind.value === 'qa' || kind.value === 'heading') {
    frontInputRef.value?.focus()
    frontInputRef.value?.select()
  }
  else excerptInputRef.value?.focus()
}

watch(kind, value => {
  revealed.value = false
  try { localStorage.setItem(KIND_KEY, value) } catch { /* ignore */ }
  ensureSuggestedFront()
  void focusActiveInput()
})
watch(linkStyle, value => {
  try { localStorage.setItem(LINK_STYLE_KEY, value) } catch { /* ignore */ }
})

const onClozeMouseUp = () => {
  const el = clozeInputRef.value
  if (!el || el.selectionStart === el.selectionEnd) return
  const next = wrapClozeSelection(clozeText.value, el.selectionStart, el.selectionEnd)
  if (next.text === clozeText.value) return
  clozeText.value = next.text
  requestAnimationFrame(() => {
    el.focus()
    el.setSelectionRange(next.end, next.end)
  })
}

const clearCloze = () => {
  clozeText.value = clozeText.value.replace(/==([^=\n]+)==/g, '$1')
}

const promoteSelectionToFront = () => {
  const el = backInputRef.value
  if (!el) return
  const selected = back.value.slice(el.selectionStart, el.selectionEnd).trim()
  if (!selected) return showMessage(t('fcSelectTextFirst', '请先在下方选中文字'), 1500, 'info')
  front.value = selected
}

let searchTimer = 0
const onDocSearch = () => {
  window.clearTimeout(searchTimer)
  const kw = docKeyword.value.trim()
  if (!kw) { docResults.value = []; return }
  searchTimer = window.setTimeout(async () => {
    const rows = await searchDocs(kw).catch(() => [])
    docResults.value = (rows || []).slice(0, 6).map((r: any) => ({ id: r.id, name: r.name || r.hPath || r.id }))
  }, 180)
}

const pickInboxDoc = () => { docId.value = ''; docName.value = FLASHCARD_INBOX_TITLE; isInboxDoc.value = true; docPickerOpen.value = false }
const pickDoc = (doc: { id: string; name: string }) => { docId.value = doc.id; docName.value = doc.name; isInboxDoc.value = false; docPickerOpen.value = false }
const close = () => {
  open.value = false
  optionsOpen.value = false
  docPickerOpen.value = false
  editingBlockId.value = ''
  onToggleMaskCb = undefined
  onDeleteCb = undefined
}

const handleToggleMask = async () => {
  if (!onToggleMaskCb) return
  await Promise.resolve(onToggleMaskCb()).catch(() => {})
  isMasked.value = !isMasked.value
}

const openBlockInSiYuan = () => {
  if (!editingBlockId.value) return
  window.open(`siyuan://blocks/${editingBlockId.value}`)
  close()
}

const handleDelete = async () => {
  if (!onDeleteCb) return
  await Promise.resolve(onDeleteCb()).catch(() => {})
  close()
}

const handleOpen = async (event: Event) => {
  const detail = (event as CustomEvent<FlashcardStudioPayload>)?.detail
  if (!detail) return
  const editing = detail.editing
  const text = String(detail.text || editing?.back || '').trim()
  anchor.value = detail.anchor || null
  bookUrl.value = detail.bookUrl || ''
  bookTitle.value = detail.bookTitle || ''
  chapter.value = detail.chapter || ''
  linkUrl.value = detail.linkUrl || editing?.linkUrl || ''
  linkMarkdown.value = detail.linkMarkdown || ''
  onCreatedCb = detail.onCreated
  onToggleMaskCb = detail.onToggleMask
  onDeleteCb = detail.onDelete
  editingBlockId.value = editing?.blockId || ''
  isMasked.value = detail.isMasked ?? true
  if (editing) {
    kind.value = editing.kind
    front.value = editing.front || ''
    back.value = editing.back || text
    clozeText.value = editing.clozeText || text
    note.value = editing.note || ''
    if (editing.linkStyle) linkStyle.value = editing.linkStyle
  } else {
    clozeText.value = text
    back.value = text
    front.value = ''
    note.value = detail.note || ''
    ensureSuggestedFront()
  }
  revealed.value = false
  optionsOpen.value = false
  docPickerOpen.value = false
  docKeyword.value = ''
  docResults.value = []
  bindToBook.value = false
  open.value = true
  void focusActiveInput()

  if (editing) {
    docId.value = editing.docId || ''
    docName.value = editing.docName || FLASHCARD_INBOX_TITLE
    isInboxDoc.value = !editing.docId
    alreadyBound.value = true
    return
  }

  const [loadedDecks, book] = await Promise.all([
    loadFlashcardDecks().catch(() => [{ id: DEFAULT_RIFF_DECK_ID, name: t('fcDefaultDeck', '默认卡包') }]),
    bookUrl.value ? bookshelfManager.getBook(bookUrl.value).catch(() => null) : Promise.resolve(null),
  ])
  decks.value = loadedDecks
  if (!loadedDecks.some(d => d.id === deckId.value)) deckId.value = loadedDecks[0]?.id || DEFAULT_RIFF_DECK_ID
  if (book?.bindDocId) {
    docId.value = book.bindDocId
    docName.value = book.bindDocName || book.title || book.bindDocId
    isInboxDoc.value = false
    alreadyBound.value = true
  } else {
    docId.value = ''
    docName.value = FLASHCARD_INBOX_TITLE
    isInboxDoc.value = true
    alreadyBound.value = false
  }
}

const submit = async () => {
  if (submitting.value) return
  submitting.value = true
  try {
    const draft = {
      kind: kind.value,
      front: front.value,
      back: back.value,
      clozeText: clozeText.value,
      note: note.value,
      linkUrl: linkUrl.value,
      linkStyle: linkStyle.value,
      linkMarkdown: linkMarkdown.value,
      bookTitle: bookTitle.value,
      bookUrl: bookUrl.value,
      deckId: deckId.value,
      docId: docId.value || undefined,
      docName: docName.value || undefined,
      bindToBook: bindToBook.value,
    }
    const res = editingBlockId.value
      ? await updateFlashcardFromDraft(editingBlockId.value, draft)
      : await createFlashcardFromDraft(draft)
    await Promise.resolve(onCreatedCb?.(res)).catch(() => {})
    showMessage(editingBlockId.value ? t('fcUpdated', '闪卡已更新') : t('fcCreatedInDoc', '已生成闪卡，写入「{doc}」', { doc: res.docName }), 1800, 'info')
    close()
  } catch (e: any) {
    showMessage(
      editingBlockId.value
        ? t('fcUpdateFailed', '更新失败：{reason}', { reason: e?.message || String(e) })
        : t('fcCreateFailed', '制卡失败：{reason}', { reason: e?.message || String(e) }),
      2600,
      'error',
    )
  } finally {
    submitting.value = false
  }
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') { e.preventDefault(); close(); return }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void submit() }
}

onMounted(() => window.addEventListener(FLASHCARD_STUDIO_EVENT, handleOpen))
onBeforeUnmount(() => {
  window.clearTimeout(searchTimer)
  window.removeEventListener(FLASHCARD_STUDIO_EVENT, handleOpen)
})
</script>

<style scoped>
.fc-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.fc-seg--sm { flex: 1; }
.fc-seg--sm button { flex: 1; height: 20px; padding: 0 4px; font-size: 10.5px; }
.fc-head-actions { display: flex; align-items: center; gap: 2px; }
.fc-main { display: flex; flex-direction: column; gap: 6px; overflow-y: auto; min-height: 0; scrollbar-width: none; }
.fc-main::-webkit-scrollbar { display: none; }
.fc-input { width: 100%; box-sizing: border-box; font-size: 12px; height: 26px; }
.fc-note { font-size: 11.5px; }
.fc-ta { width: 100%; box-sizing: border-box; resize: vertical; font-size: 12.5px; line-height: 1.6; font-family: inherit; padding: 6px 8px; }
.fc-hint { font-size: 10.5px; color: var(--b3-theme-on-surface-variant); opacity: .8; }
.fc-preview-line {
  padding: 6px 8px; border-radius: 6px; border: 1px solid var(--b3-border-color);
  background: var(--b3-theme-surface); font-size: 12px; line-height: 1.6; cursor: pointer;
  max-height: 76px; overflow-y: auto; word-break: break-word;
}
.fc-blank {
  display: inline-block; padding: 0 6px; margin: 0 2px; border-radius: 4px;
  border: 1px dashed var(--b3-theme-primary); background: var(--b3-theme-primary-lightest);
  color: var(--b3-theme-primary); font-weight: 600;
}
.fc-hit { padding: 0 4px; border-radius: 3px; background: color-mix(in srgb, var(--b3-theme-primary) 20%, transparent); color: var(--b3-theme-on-background); }
.fc-link-tag { margin-left: 4px; font-size: 10.5px; color: var(--b3-theme-primary); opacity: .78; }

.fc-front-row { display: flex; align-items: center; gap: 5px; }
.fc-chip-btn {
  flex: 0 0 auto; height: 26px; padding: 0 9px; border: 1px solid color-mix(in srgb, var(--b3-border-color) 68%, transparent); border-radius: 999px;
  background: color-mix(in srgb, var(--b3-theme-background) 55%, transparent); color: var(--b3-theme-on-surface-variant);
  font: inherit; font-size: 10.5px; cursor: pointer;
}
.fc-chip-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.fc-prompts { display: flex; flex-wrap: wrap; gap: 4px; }
.fc-prompt {
  height: 20px; padding: 0 7px; border: 1px solid var(--b3-border-color); border-radius: 999px;
  background: var(--b3-theme-surface); color: var(--b3-theme-on-surface-variant);
  font: inherit; font-size: 10px; cursor: pointer; max-width: 140px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.fc-prompt:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }

.fc-opts { display: flex; flex-direction: column; gap: 5px; padding-top: 6px; border-top: 1px dashed var(--b3-border-color); }
.fc-opt-row { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--b3-theme-on-surface-variant); }
.fc-opt-row > span { width: 28px; flex: 0 0 auto; }
.fc-doc-pick {
  flex: 1; min-width: 0; height: 24px; padding: 0 7px; border: 1px solid var(--b3-border-color); border-radius: 4px;
  background: var(--b3-theme-surface); color: var(--b3-theme-on-surface); font: inherit; font-size: 11px;
  display: flex; align-items: center; justify-content: space-between; gap: 4px; cursor: pointer;
}
.fc-doc-pick span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fc-doc-pick em { font-style: normal; font-size: 9.5px; color: var(--b3-theme-primary); flex: 0 0 auto; }
.fc-doc-search { display: flex; flex-direction: column; gap: 4px; }
.fc-doc-list { max-height: 96px; overflow-y: auto; border: 1px solid var(--b3-border-color); border-radius: 4px; background: var(--b3-theme-surface); }
.fc-doc-opt {
  width: 100%; border: 0; background: transparent; padding: 5px 8px; text-align: left;
  font: inherit; font-size: 11px; color: var(--b3-theme-on-surface); cursor: pointer;
  display: flex; justify-content: space-between;
}
.fc-doc-opt:hover { background: var(--b3-list-hover); }
.fc-doc-opt em { font-style: normal; font-size: 9.5px; color: var(--b3-theme-on-surface-variant); }
.fc-select { flex: 1; min-width: 0; height: 24px; font-size: 11px; }
.fc-check { display: flex; align-items: center; gap: 5px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); padding-left: 34px; cursor: pointer; }
.fc-check input { margin: 0; accent-color: var(--b3-theme-primary); }

.fc-doc-mini {
  display: inline-flex; align-items: center; gap: 4px; max-width: 170px;
  font-size: 10.5px; color: var(--b3-theme-on-surface-variant); cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.fc-doc-mini:hover { color: var(--b3-theme-primary); }
.fc-doc-mini svg { width: 11px; height: 11px; flex: 0 0 auto; }
.fc-sp { flex: 1; }
</style>
