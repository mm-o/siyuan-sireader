<template>
  <div class="sdt">
    <header class="sdt-bar">
      <b>重排阅读</b>
      <span class="sdt-meta">{{ summary }}</span>
      <span class="sdt-sp" />
      <span class="sdt-hint">{{ picking ? '在正文里划选文字' : '划选文字查看映射' }}</span>
      <button class="sdt-btn" type="button" @click="fontSize = Math.max(13, fontSize - 1)">A−</button>
      <button class="sdt-btn" type="button" @click="fontSize = Math.min(30, fontSize + 1)">A+</button>
      <button class="sdt-btn" :class="{ on: showChrome }" type="button" @click="showChrome = !showChrome">
        {{ showChrome ? '隐藏页眉页脚' : '显示页眉页脚' }}
      </button>
      <span class="sdt-sep" />
      <span class="sdt-badge">{{ marks.length }} 标注</span>
    </header>

    <div ref="bodyRef" class="sdt-body" :style="bodyStyle" @mouseup="onSelect">
      <template v-for="(block, index) in visibleBlocks" :key="index">
        <h2 v-if="block.type === 'h2'" :data-block="block.index" class="sdt-h2">{{ block.text }}</h2>
        <h3 v-else-if="block.type === 'h3'" :data-block="block.index" class="sdt-h3">{{ block.text }}</h3>
        <li v-else-if="block.type === 'li'" :data-block="block.index" class="sdt-li">{{ block.text }}</li>
        <p v-else :data-block="block.index" class="sdt-p">{{ block.text }}</p>
      </template>
    </div>

    <footer v-if="selectionInfo" class="sdt-foot">
      <span class="sdt-src">{{ selectionInfo.label }}</span>
      <span class="sdt-sp" />
      <button class="sdt-btn" type="button" @click="clearSelection">取消</button>
      <button class="sdt-btn is-primary" type="button" @click="addMark">加为高亮</button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { mapperFor } from '@/core/sdt'
import type { PDFPosition, SDTDocument, SDTPosition } from '@/core/sdt/schema'

const props = withDefaults(defineProps<{
  doc: SDTDocument
  i18n?: any
}>(), {})

const t = (key: string, fallback: string) => props.i18n?.['overview_' + key] || props.i18n?.[key] || fallback

const fontSize = ref(17)
const showChrome = ref(false)
const marks = ref<PDFPosition[]>([])
const selection = ref<SDTPosition | null>(null)
const bodyRef = ref<HTMLElement>()

const mapper = computed(() => mapperFor(props.doc))

const bodyStyle = computed(() => ({
  fontSize: `${fontSize.value}px`,
  lineHeight: '1.85',
}))

interface BlockView {
  index: number
  type: string
  text: string
}

const allBlocks = computed<BlockView[]>(() => props.doc.content.map((block, index) => {
  const text = (block.content || [])
    .map(child => (typeof (child as any).text === 'string' ? (child as any).text : ''))
    .join('')
  return { index, type: block.type || 'p', text }
}))

const visibleBlocks = computed(() => props.doc.content
  .map((block, index) => ({ block, index }))
  .filter(({ block }) => showChrome.value || !block.flowClass || block.flowClass === 'body')
  .map(({ block, index }) => ({
    index,
    type: block.type || 'p',
    text: (block.content || [])
      .map(child => (typeof (child as any).text === 'string' ? (child as any).text : ''))
      .join(''),
  })))

const summary = computed(() => {
  const pages = props.doc.catalog.pages.length
  const body = allBlocks.value.filter(block => {
    const raw = props.doc.content[block.index]
    return !raw.flowClass || raw.flowClass === 'body'
  }).length
  return `${pages} 页 · ${body} 段`
})

interface SelectionInfo {
  position: SDTPosition
  label: string
  source: PDFPosition
}

const selectionInfo = ref<SelectionInfo | null>(null)

/** Map a DOM point to `[blockIndex, textNodeIndex, charOffset]`. */
function locate(node: Node | null, offset: number): number[] | null {
  if (!node) return null
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element)
  const blockEl = element?.closest?.('[data-block]') as HTMLElement | null
  if (!blockEl) return null
  const blockIndex = Number(blockEl.getAttribute('data-block'))
  if (!Number.isFinite(blockIndex)) return null
  return [blockIndex, 0, offset]
}

function onSelect() {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) {
    selectionInfo.value = null
    return
  }
  const range = sel.getRangeAt(0)
  const start = locate(range.startContainer, range.startOffset)
  let end = locate(range.endContainer, range.endOffset)
  if (!start || !end) {
    selectionInfo.value = null
    return
  }
  // A selection spanning several blocks is allowed as long as the mapper can
  // represent it (at most two adjacent pages).
  if (start[0] === end[0] && end[2] < start[2]) end = [...start[:2], start[2] + 1]

  const position: SDTPosition = { start, end }
  const source = mapper.value.sdtToSourcePosition(position)
  if (!source) {
    selectionInfo.value = {
      position,
      source: { pageIndex: -1, rects: [] },
      label: `块 ${start[0] + 1} → 无法映射（跨页或缺少字框）`,
    }
    return
  }
  const rects = source.rects.length + (source.nextPageRects?.length || 0)
  const text = sel.toString().slice(0, 24).replace(/\s+/g, ' ')
  selectionInfo.value = {
    position,
    source,
    label: `第 ${source.pageIndex + 1} 页 · ${rects} 个框 · 「${text}${sel.toString().length > 24 ? '…' : ''}」`,
  }
}

function addMark() {
  const info = selectionInfo.value
  if (!info || info.source.pageIndex < 0) return
  marks.value = [...marks.value, info.source]
  clearSelection()
}

function clearSelection() {
  selectionInfo.value = null
  window.getSelection?.()?.removeAllRanges()
}

/** Highlight ranges already projected into the reflow view. */
const markRanges = computed(() => marks.value
  .map(position => mapper.value.sourceToSDTPosition(position))
  .filter((position): position is SDTPosition => !!position))

defineExpose({ marks, markRanges })
</script>

<style scoped>
.sdt {
  display: flex; flex-direction: column;
  height: 100%; min-height: 0;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-background);
}

.sdt-bar {
  flex: 0 0 auto; height: 40px;
  display: flex; align-items: center; gap: 8px;
  padding: 0 16px;
  border-bottom: 1px solid var(--b3-border-color);
  background: var(--b3-theme-surface);
  font-size: 11px;
}
.sdt-bar b { font-size: 12px; font-weight: 700; }
.sdt-meta { color: var(--b3-theme-on-surface-variant); font-size: 10.5px; }
.sdt-sp { flex: 1; }
.sdt-hint { color: var(--b3-theme-on-surface-variant); font-size: 10px; }
.sdt-sep { width: 1px; height: 14px; background: var(--b3-border-color); }
.sdt-badge {
  height: 18px; padding: 0 7px; border-radius: 9px;
  background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary);
  font-size: 9.5px; font-weight: 600; display: inline-flex; align-items: center;
}

.sdt-btn {
  height: 22px; padding: 0 8px; border-radius: 5px;
  border: 1px solid var(--b3-border-color); background: var(--b3-theme-background);
  font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); cursor: pointer;
  white-space: nowrap;
}
.sdt-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.sdt-btn.on { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); }
.sdt-btn.is-primary { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary); color: #fff; font-weight: 600; }

.sdt-body {
  flex: 1; min-height: 0; overflow-y: auto;
  padding: 28px clamp(16px, 8vw, 120px) 80px;
  font-family: var(--b3-font-family, system-ui), serif;
  user-select: text;
}
.sdt-body::-webkit-scrollbar { width: 7px; }
.sdt-body::-webkit-scrollbar-thumb { background: var(--b3-border-color); border-radius: 4px; }

.sdt-p { margin: 0 0 0.9em; text-indent: 2em; white-space: pre-wrap; text-align: justify; }
.sdt-h2 { margin: 1.6em 0 0.7em; font-size: 1.35em; line-height: 1.4; font-weight: 700; }
.sdt-h3 { margin: 1.3em 0 0.6em; font-size: 1.15em; line-height: 1.45; font-weight: 600; }
.sdt-li { margin: 0.2em 0 0.2em 1.6em; list-style: disc; white-space: pre-wrap; }

.sdt-foot {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 8px;
  padding: 8px 16px;
  border-top: 1px solid var(--b3-border-color);
  background: var(--b3-theme-surface);
  font-size: 10.5px;
}
.sdt-src { color: var(--b3-theme-on-surface-variant); font-variant-numeric: tabular-nums; }
</style>
