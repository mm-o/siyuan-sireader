<template>
  <div class="sdt">
    <header class="sdt-bar">
      <span class="sdt-meta">{{ summary }}</span>
      <span v-if="progressText" class="sdt-progress">{{ progressText }}</span>
      <span class="sdt-sp" />
      <button class="sdt-btn" type="button" title="减小字号" @click="fontSize = Math.max(13, fontSize - 1)">A−</button>
      <span class="sdt-val">{{ fontSize }}</span>
      <button class="sdt-btn" type="button" title="增大字号" @click="fontSize = Math.min(30, fontSize + 1)">A+</button>
      <button class="sdt-btn" type="button" title="调整栏宽" @click="cycleWidth">{{ widthLabel }}</button>
      <button class="sdt-btn" :class="{ on: showChrome }" type="button" @click="showChrome = !showChrome">
        {{ showChrome ? '隐藏页眉脚' : '显示页眉脚' }}
      </button>
      <button class="sdt-btn is-primary" type="button" @click="emit('close', activePage)">返回原页</button>
    </header>

    <div ref="scrollRef" class="sdt-scroll" @scroll.passive="onScroll" @mouseup="onSelect">
      <article class="sdt-article" :style="articleStyle">
        <template v-for="item in renderedBlocks" :key="item.index">
          <div v-if="item.pageBreak !== undefined" :data-page="item.pageBreak" class="sdt-page-sep">
            <span>第 {{ item.pageBreak + 1 }} 页</span>
          </div>
          <component
            :is="item.tag"
            :data-block="item.index"
            :data-page-owner="item.pageIndex"
            :class="`sdt-${item.tag}`"
          >
            <template v-for="(seg, si) in item.segments" :key="si">
              <mark
                v-if="seg.color"
                class="sdt-mark"
                :style="{ backgroundColor: seg.color }"
                :data-offset="seg.start"
              >{{ seg.text }}</mark>
              <span v-else :data-offset="seg.start">{{ seg.text }}</span>
            </template>
          </component>
        </template>
      </article>
    </div>

    <footer v-if="selectionInfo" class="sdt-foot">
      <span class="sdt-src">{{ selectionInfo.label }}</span>
      <span class="sdt-sp" />
      <button
        v-for="swatch in swatches"
        :key="swatch"
        class="sdt-swatch"
        type="button"
        :style="{ backgroundColor: swatch }"
        :title="`高亮 (${swatch})`"
        @click="commitHighlight(swatch)"
      />
      <button class="sdt-btn" type="button" @click="copySelected">复制</button>
      <button class="sdt-btn" type="button" @click="jumpToSource">定位原页</button>
      <button class="sdt-btn" type="button" @click="clearSelection">取消</button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { mapperFor } from '@/core/sdt'
import type { PDFPosition, SDTDocument, SDTPosition } from '@/core/sdt/schema'
import type { SdtHighlightInput } from '@/composables/usePdfReflow'
import type { SdtProgress } from '@/services/pdf/reflow'

const props = withDefaults(defineProps<{
  doc: SDTDocument
  progress?: SdtProgress | null
  initialPage?: number
  highlights?: SdtHighlightInput[]
}>(), {
  progress: null,
  initialPage: 0,
  highlights: () => [],
})

const emit = defineEmits<{
  close: [pageIndex: number]
  highlight: [payload: { source: PDFPosition; text: string; color: string }]
  jump: [pageIndex: number]
  'page-change': [pageIndex: number]
}>()

const swatches = ['#ffe066', '#a5f3fc', '#bbf7d0', '#fbcfe8']
const widths = [
  { px: 680, label: '窄栏' },
  { px: 820, label: '标准' },
  { px: 1000, label: '宽栏' },
]

const fontSize = ref(17)
const widthIdx = ref(1)
const showChrome = ref(false)
const activePage = ref(props.initialPage)
const scrollRef = ref<HTMLElement>()
let initialScrolled = false

const widthLabel = computed(() => widths[widthIdx.value].label)
const cycleWidth = () => { widthIdx.value = (widthIdx.value + 1) % widths.length }

const mapper = computed(() => mapperFor(props.doc))

const articleStyle = computed(() => ({
  maxWidth: `${widths[widthIdx.value].px}px`,
  fontSize: `${fontSize.value}px`,
  lineHeight: '1.85',
}))

/** Map each blockIndex to its highlight ranges `[start, end, color]` projected from PDF annotations. */
const blockHighlightMap = computed(() => {
  const map = new Map<number, Array<{ start: number; end: number; color: string }>>()
  if (!props.highlights?.length) return map
  const m = mapper.value
  for (const item of props.highlights) {
    const sdtPos = m.sourceToSDTPosition(item.position)
    if (!sdtPos) continue
    const startBlock = sdtPos.start[0]
    const endBlock = sdtPos.end[0]
    const color = item.color || 'rgba(255, 224, 102, 0.45)'
    for (let bi = startBlock; bi <= endBlock; bi++) {
      const block = props.doc.content[bi]
      if (!block) continue
      const textLen = (block.content || []).reduce((acc, c: any) => acc + (typeof c.text === 'string' ? c.text.length : 0), 0)
      const s = bi === startBlock ? (sdtPos.start[2] ?? 0) : 0
      const e = bi === endBlock ? (sdtPos.end[2] ?? textLen) : textLen
      if (e <= s) continue
      const arr = map.get(bi) || []
      arr.push({ start: s, end: e, color })
      map.set(bi, arr)
    }
  }
  return map
})

interface TextSegment {
  start: number
  text: string
  color?: string
}

function splitSegments(text: string, ranges?: Array<{ start: number; end: number; color: string }>): TextSegment[] {
  if (!ranges?.length) return [{ start: 0, text }]
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const segments: TextSegment[] = []
  let cursor = 0
  for (const r of sorted) {
    const start = Math.max(cursor, Math.min(text.length, r.start))
    const end = Math.max(start, Math.min(text.length, r.end))
    if (start > cursor) segments.push({ start: cursor, text: text.slice(cursor, start) })
    if (end > start) segments.push({ start, text: text.slice(start, end), color: r.color })
    cursor = Math.max(cursor, end)
  }
  if (cursor < text.length) segments.push({ start: cursor, text: text.slice(cursor) })
  return segments.length ? segments : [{ start: 0, text }]
}

/** Map blockIndex -> source pageIndex using `catalog.pages[i].contentRange`. */
const blockPageOwner = computed(() => {
  const map = new Map<number, number>()
  const pages = props.doc.catalog?.pages || []
  for (let pi = 0; pi < pages.length; pi++) {
    const from = pages[pi].contentRange?.[0]?.[0] ?? 0
    const to = pages[pi].contentRange?.[1]?.[0] ?? from
    for (let bi = from; bi <= to; bi++) {
      if (!map.has(bi)) map.set(bi, pi)
    }
  }
  return map
})

const renderedBlocks = computed(() => {
  const out: Array<{
    index: number
    tag: 'h2' | 'h3' | 'li' | 'p'
    pageIndex: number
    pageBreak?: number
    segments: TextSegment[]
  }> = []
  let lastPage = -1
  for (let index = 0; index < props.doc.content.length; index++) {
    const block = props.doc.content[index]
    if (!showChrome.value && block.flowClass && block.flowClass !== 'body') continue
    const text = (block.content || [])
      .map(child => (typeof (child as any).text === 'string' ? (child as any).text : ''))
      .join('')
    if (!text.trim()) continue
    const pageIndex = blockPageOwner.value.get(index) ?? 0
    const pageBreak = pageIndex !== lastPage ? pageIndex : undefined
    lastPage = pageIndex
    const tag = block.type === 'h2' ? 'h2' : block.type === 'h3' ? 'h3' : block.type === 'li' ? 'li' : 'p'
    out.push({
      index,
      tag,
      pageIndex,
      pageBreak,
      segments: splitSegments(text, blockHighlightMap.value.get(index)),
    })
  }
  return out
})

const summary = computed(() => {
  const totalPages = props.doc.catalog?.pages?.length || 0
  return `原书第 ${activePage.value + 1} / ${totalPages} 页 · ${renderedBlocks.value.length} 段`
})

const progressText = computed(() => {
  const p = props.progress
  if (!p || p.stage === 'ready') return ''
  if (p.stage === 'ocr') return `思源 OCR 识别第 ${p.currentPage || p.done + 1} 页 (${p.done}/${p.total})`
  return `提取中 ${p.done}/${p.total}`
})

interface SelectionInfo {
  position: SDTPosition
  source: PDFPosition
  text: string
  label: string
}

const selectionInfo = ref<SelectionInfo | null>(null)

/** Map a DOM point inside a `[data-block]` element (even across `<mark>`/`<span>` splits) to `[blockIndex, 0, charOffset]`. */
function locate(node: Node | null, offset: number): number[] | null {
  if (!node) return null
  const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element)
  const blockEl = el?.closest?.('[data-block]') as HTMLElement | null
  if (!blockEl) return null
  const blockIndex = Number(blockEl.getAttribute('data-block'))
  if (!Number.isFinite(blockIndex)) return null
  const segEl = el?.closest?.('[data-offset]') as HTMLElement | null
  const baseOffset = segEl ? Number(segEl.getAttribute('data-offset')) || 0 : 0
  return [blockIndex, 0, baseOffset + offset]
}

function onSelect() {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) {
    selectionInfo.value = null
    return
  }
  const range = sel.getRangeAt(0)
  const start = locate(range.startContainer, range.startOffset)
  const end = locate(range.endContainer, range.endOffset)
  if (!start || !end) {
    selectionInfo.value = null
    return
  }
  const position: SDTPosition = { start, end }
  const source = mapper.value.sdtToSourcePosition(position)
  if (!source) {
    selectionInfo.value = null
    return
  }
  const text = sel.toString().trim()
  if (!text) {
    selectionInfo.value = null
    return
  }
  selectionInfo.value = {
    position,
    source,
    text,
    label: `第 ${source.pageIndex + 1} 页 · 已选 ${text.length} 字`,
  }
}

function clearSelection() {
  selectionInfo.value = null
  window.getSelection()?.removeAllRanges()
}

function commitHighlight(color: string) {
  if (!selectionInfo.value) return
  emit('highlight', {
    source: selectionInfo.value.source,
    text: selectionInfo.value.text,
    color,
  })
  clearSelection()
}

function copySelected() {
  if (!selectionInfo.value) return
  void navigator.clipboard?.writeText(selectionInfo.value.text)
  clearSelection()
}

function jumpToSource() {
  if (!selectionInfo.value) return
  const page = selectionInfo.value.source.pageIndex
  clearSelection()
  emit('jump', page)
}

function scrollToPage(pageIndex: number) {
  const container = scrollRef.value
  if (!container) return
  const target = container.querySelector(`[data-page="${pageIndex}"]`) as HTMLElement | null
    || container.querySelector(`[data-page-owner="${pageIndex}"]`) as HTMLElement | null
  if (target) {
    target.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior })
    activePage.value = pageIndex
  }
}

function onScroll() {
  const container = scrollRef.value
  if (!container) return
  const top = container.getBoundingClientRect().top + 40
  const markers = container.querySelectorAll<HTMLElement>('[data-page]')
  let found = activePage.value
  for (const el of markers) {
    const rect = el.getBoundingClientRect()
    if (rect.top <= top) {
      const p = Number(el.getAttribute('data-page'))
      if (Number.isFinite(p)) found = p
    }
    else {
      break
    }
  }
  if (found !== activePage.value) {
    activePage.value = found
    emit('page-change', found)
  }
}

onMounted(() => {
  void nextTick(() => {
    if (!initialScrolled && props.initialPage > 0) {
      scrollToPage(props.initialPage)
      initialScrolled = true
    }
  })
})

watch(() => props.doc, () => {
  if (!initialScrolled && props.initialPage > 0 && renderedBlocks.value.length > 0) {
    void nextTick(() => {
      scrollToPage(props.initialPage)
      initialScrolled = true
    })
  }
})

defineExpose({ scrollToPage })
</script>

<style scoped>
.sdt {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-background);
}

.sdt-bar {
  flex: 0 0 auto;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 14px;
  border-bottom: 1px solid var(--b3-border-color);
  background: var(--b3-theme-surface);
  font-size: 12px;
}

.sdt-meta {
  color: var(--b3-theme-on-surface-variant);
  font-variant-numeric: tabular-nums;
}

.sdt-progress {
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--b3-theme-primary) 12%, transparent);
  color: var(--b3-theme-primary);
  font-size: 11px;
}

.sdt-sp { flex: 1; }

.sdt-val {
  min-width: 22px;
  text-align: center;
  font-size: 11px;
  color: var(--b3-theme-on-surface-variant);
  font-variant-numeric: tabular-nums;
}

.sdt-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--b3-border-color);
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-surface);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.sdt-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.sdt-btn.on { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.sdt-btn.is-primary { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary); color: #fff; font-weight: 600; }

.sdt-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 20px 80px;
}
.sdt-scroll::-webkit-scrollbar { width: 7px; }
.sdt-scroll::-webkit-scrollbar-thumb { background: var(--b3-border-color); border-radius: 4px; }

.sdt-article {
  margin: 0 auto;
  font-family: system-ui, -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
  text-rendering: optimizeLegibility;
  word-break: break-word;
}

.sdt-page-sep {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 22px 0 12px;
  font-size: 11px;
  color: var(--b3-theme-on-surface-variant);
  user-select: none;
}
.sdt-page-sep::before,
.sdt-page-sep::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--b3-border-color);
  opacity: 0.6;
}

.sdt-h2 {
  font-size: 1.32em;
  font-weight: 700;
  line-height: 1.4;
  margin: 1.3em 0 0.6em;
}
.sdt-h3 {
  font-size: 1.14em;
  font-weight: 600;
  line-height: 1.45;
  margin: 1.1em 0 0.5em;
}
.sdt-p {
  margin: 0 0 0.9em;
  text-align: justify;
  text-indent: 2em;
}
.sdt-li {
  margin: 0 0 0.55em 1.5em;
  list-style: disc;
}

.sdt-mark {
  color: inherit;
  border-radius: 2px;
  padding: 0 1px;
}

.sdt-foot {
  flex: 0 0 auto;
  height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  border-top: 1px solid var(--b3-border-color);
  background: var(--b3-theme-surface);
  font-size: 12px;
}

.sdt-src {
  color: var(--b3-theme-on-surface-variant);
  font-variant-numeric: tabular-nums;
}

.sdt-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.18);
  cursor: pointer;
}
.sdt-swatch:hover { transform: scale(1.12); }
</style>
