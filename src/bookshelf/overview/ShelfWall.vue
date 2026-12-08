<template>
  <div ref="root" class="ov-wall">
    <svg
      v-for="(chunk, ci) in chunks"
      :key="`chunk-${ci}`"
      class="ov-shelf"
      :viewBox="`0 0 ${width} ${props.rowHeight}`"
      :style="{ height: `${props.rowHeight}px` }"
      @mousemove="handleMove(ci, $event)"
      @click="handleClick(ci, $event)"
      @contextmenu="handleMenu(ci, $event)"
    >
      <defs>
        <linearGradient
          v-for="v in layouts[ci]"
          :id="`${uid}-${ci}-${v.index}`"
          :key="`grad-${ci}-${v.index}`"
          x1="0"
          y1="0"
          x2=".55"
          y2="1"
        >
          <stop offset="0" :stop-color="`hsl(${v.hue} 44% 60%)`" />
          <stop offset=".55" :stop-color="`hsl(${v.hue} 38% 44%)`" />
          <stop offset="1" :stop-color="`hsl(${v.hue} 42% 29%)`" />
        </linearGradient>
                                <linearGradient :id="`${uid}-${ci}-shade`" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="rgba(0,0,0,.055)" />
          <stop offset=".13" stop-color="rgba(255,255,255,.6)" />
          <stop offset=".55" stop-color="rgba(255,255,255,0)" />
          <stop offset="1" stop-color="rgba(0,0,0,.075)" />
        </linearGradient>
      </defs>


      <g
        v-for="v in layouts[ci]"
        :key="`vol-${ci}-${v.index}`"
        :data-index="v.index"
        class="ov-vol"
        :class="{ 'is-pulled': v.pulled, 'is-selected': props.selected?.includes(chunk[v.index]?.url || '') }"
        :style="{ transform: `translate(${v.sx}px, ${v.sy}px)` }"
        @contextmenu.stop.prevent="onVolMenu(ci, v, $event)"
      >
        <g :transform="`matrix(${DEPTH_X},${DEPTH_Y},0,1,${v.spine},${v.spine * 0.1})`" class="ov-cover" data-spine="1">
          <rect :width="v.coverW" :height="v.bodyH" :fill="`url(#${uid}-${ci}-${v.index})`" />
          <image
            v-if="v.coverSrc"
            :href="v.coverSrc"
            :width="v.coverW"
            :height="v.bodyH"
            preserveAspectRatio="xMidYMid slice"
          />
          <template v-else>
            <rect :x="v.coverW * 0.08" :y="v.coverW * 0.11" :width="v.coverW * 0.62" height=".9" fill="rgba(255,255,255,.3)" />
            <circle :cx="v.coverW * 0.8" :cy="v.coverW * 0.18" :r="v.coverW * 0.05" fill="rgba(255,255,255,.18)" />
            <text
              v-for="(ch, i) in v.coverChars"
              :key="`c-${i}`"
              :x="v.coverW * 0.26"
              :y="v.coverW * 0.22 + i * v.coverFs * 1.14"
              :font-size="v.coverFs"
              fill="rgba(255,255,255,.95)"
              font-weight="700"
              letter-spacing=".6"
            >{{ ch }}</text>
            <text
              :x="v.coverW * 0.26"
              :y="v.bodyH - v.coverW * 0.11"
              :font-size="Math.max(4.2, v.coverW * 0.056)"
              fill="rgba(255,255,255,.62)"
              letter-spacing=".8"
            >{{ v.author }}</text>
            <text
              :x="v.coverW * 0.82"
              :y="v.bodyH - v.coverW * 0.11"
              :font-size="Math.max(4, v.coverW * 0.05)"
              fill="rgba(255,255,255,.5)"
              text-anchor="end"
            >{{ Math.round(v.progress) }}%</text>
          </template>
        </g>

        <polygon class="ov-top" :points="v.topPoints" :fill="`url(#${uid}-${ci}-top)`" />

        <g transform="matrix(1,.1,0,1,0,0)" class="ov-spine" data-spine="1">
          <rect :width="v.spine" :height="v.bodyH" class="ov-spine-bg" />
          <rect :width="v.spine" :height="v.bodyH" :fill="`url(#${uid}-${ci}-shade)`" />
          <text class="ov-num" :x="v.spine / 2" :y="v.numY" :font-size="v.numFs" text-anchor="middle">{{ v.code }}</text>
          <text
            v-for="(ch, i) in v.chars"
            :key="`t-${i}`"
            class="ov-ink"
            :x="v.spine / 2"
            :y="v.titleY + i * v.lineH"
            :font-size="v.fs"
            :transform="v.rot[i] ? `rotate(${v.rot[i]} ${v.spine / 2} ${v.titleY + i * v.lineH})` : undefined"
            text-anchor="middle"
            dominant-baseline="central"
          >{{ ch }}</text>
          <rect
            v-if="v.progress > 0"
            class="ov-progress"
            :class="`is-${v.status}`"
            x="0"
            :y="v.bodyH - 3.4"
            :width="Math.max(1, v.spine * (v.progress / 100))"
            height="2.4"
            rx="1"
          />
        </g>
      </g>


    </svg>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { bookshelfManager, type Book } from '@/bookshelf/bookshelf'
/* ---------- 书架几何（原 geometry.ts） ---------- */
const DEPTH_X = 0.66
const DEPTH_Y = -0.3
const RADIUS = 1.48
const ROW_STEP = 2.5
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const REF = { spine: 18, pitch: 29, cover: 128, bodyH: 205.93, baseY: 173.96, pull: 107.52, dx: 84.48, dy: -38.4 }
const CONTENT_TOP = 46.06
const CONTENT_H = 335.6
const origin = (weight: number) => {
  const pull = REF.pull * weight * (1.24 - 0.24 * weight)
  const lift = weight * weight * (3 - 2 * weight)
  return { x: -pull * DEPTH_X, y: REF.baseY - pull * DEPTH_Y - REF.bodyH * 0.6 * lift }
}
const railY = (d: number) => {
  const v = clamp(d, -7, 7)
  return v * ROW_STEP + v * v * 0.45
}
const weightOf = (d: number) => {
  const a = Math.abs(d)
  if (a >= RADIUS) return 0
  const v = Math.cos((a / RADIUS) * (Math.PI / 2))
  return v * v
}
const spineChars = (title: string, fits: number) => {
  const glyphs = Array.from(title || '')
  if (fits < 2) return [] as string[]
  return glyphs.length <= fits ? glyphs : [...glyphs.slice(0, fits - 1), '…']
}

const props = withDefaults(defineProps<{
  books: Book[]
  rowHeight?: number
  focusUrl?: string
  selected?: string[]
}>(), { rowHeight: 220, focusUrl: '' })

const emit = defineEmits<{
  focus: [book: Book]
  menu: [book: Book, event: MouseEvent]
  open: [book: Book, event?: MouseEvent]
}>()

const uid = `ov${Math.random().toString(36).slice(2, 7)}`
const root = ref<HTMLElement>()
const width = ref(620)

const hueOf = (title: string) => {
  let hash = 0
  for (let i = 0; i < title.length; i++) hash = title.charCodeAt(i) + ((hash << 5) - hash)
  return Math.abs(hash) % 360
}

interface Volume {
  index: number
  code: string
  chars: string[]
  rot: number[]
  coverChars: string[]
  author: string
  coverSrc: string
  hue: number
  spine: number
  coverW: number
  coverFs: number
  bodyH: number
  fs: number
  numFs: number
  numY: number
  lineH: number
  titleY: number
  sx: number
  sy: number
  topPoints: string
  pulled: boolean
  progress: number
  status: string
}

/** 每行几何：k 由行高决定，per 由可用宽度决定 */
const geo = computed(() => {
  const W = Math.max(120, width.value)
  const H = props.rowHeight
  const k = clamp((H - 20) / CONTENT_H, 0.13, 1)
  const spine = REF.spine * k
  const pitch = REF.pitch * k
  const coverW = REF.cover * k
  const bodyH = REF.bodyH * k
  const dx = REF.dx * k
  const dy = REF.dy * k
  const footK = (REF.spine + REF.cover * DEPTH_X) * k
  const padL = Math.abs(origin(1).x) * k
  const usable = W - padL * 2
  const per = Math.max(1, Math.floor((usable - footK) / pitch) + 1)
  const top = Math.max(4, (H - CONTENT_H * k) / 2)
  const fullW = (per - 1) * pitch + footK
  const left = Math.max(padL * 0.6, (W - fullW) / 2)
  return { W, H, k, spine, pitch, coverW, bodyH, dx, dy, padL, per, top, left }
})

const chunks = computed(() => {
  const per = geo.value.per
  const out: Book[][] = []
  for (let i = 0; i < props.books.length; i += per) out.push(props.books.slice(i, i + per))
  return out
})

/** 按行缓存排版结果，避免模板里每次重渲染都重算 */
const layouts = computed<Volume[][]>(() => chunks.value.map((_, i) => layoutOf(i)))

const focusIndex = computed(() => {
  if (!props.focusUrl) return -1
  return props.books.findIndex(b => b.url === props.focusUrl)
})


/** 每行排版结果做缓存，只在 books / 悬停焦点变化时重算 */
function layoutOf(chunkIndex: number): Volume[] {
  const chunk = chunks.value[chunkIndex]
  if (!chunk) return []
  const g = geo.value
  const f1 = (v: number) => v.toFixed(1)
  const offset = chunkIndex * g.per
  const localFocus = focusIndex.value - offset

  const out: Volume[] = []
  for (let i = 0; i < chunk.length; i++) {
    const book = chunk[i]
    const active = localFocus >= 0
    const pulled = active && i === localFocus
    const w = active ? weightOf(i - localFocus) : 0
    const o = origin(w)
    const sx = g.left + i * g.pitch + o.x * g.k
    const sy = g.top + (o.y - CONTENT_TOP) * g.k + railY(i - (chunk.length - 1) / 2) * g.k

    const safe = (v: number, fb: number) => (Number.isFinite(v) ? v : fb)
    const gk = safe(g.k, 0.7)
    const gspine = safe(g.spine, 12.6)
    const gbody = safe(g.bodyH, 144)
    const fs = safe(clamp(gspine * 0.78, 4.2, 9), 8)
    const lineH = safe(fs * 1.1, 8.8)
    const numFs = safe(clamp((gspine - 1.6) / 1.32, 3.2, 7.6), 6)
    const numY = safe(Math.max(numFs + 1, 8.4 * gk), 9)
    // 书名可用区域：编号下方到底部，上下各留 gk*0.8
    const start = numY + gk * 0.8
    const end = gbody - gk * 0.8
    const room = Math.max(0, end - start)
    const fits = Math.max(0, Math.min(16, Math.floor(room / lineH)))
    const chars = spineChars(book.title || '', fits)
    // 汉字与数字保持竖直；英文字母和所有符号顺时针 90°（从上往下读时自左向右连贯）
    const rot = chars.map(ch => (/[\u4e00-\u9fa5]/.test(ch) || /[0-9]/.test(ch) ? 0 : 90))
    const titleY = safe(start + (room - chars.length * lineH) / 2 + fs * 0.88, numY + 10)
    const coverFs = safe(g.coverW * 0.135, 9)

    const fin = (v: number, fb: number) => (Number.isFinite(v) ? v : fb)
    out.push({
      index: i,
      code: String(offset + i + 1).padStart(2, '0'),
      chars,
      rot,
      coverChars: Array.from(book.title || '').slice(0, 8),
      author: book.author || '',
      coverSrc: bookshelfManager.getCoverUrl(book) || '',
      hue: hueOf(book.title || ''),
      spine: fin(g.spine, 12.6),
      coverW: fin(g.coverW, 90),
      coverFs: fin(coverFs, 9),
      bodyH: fin(g.bodyH, 144),
      fs,
      numFs,
      numY: fin(numY, 9),
      lineH,
      titleY: fin(titleY, 14),
      sx: fin(sx, 0),
      sy: fin(sy, 0),
      topPoints: [[0, 0], [g.dx, g.dy], [g.spine + g.dx, g.spine * 0.1 + g.dy], [g.spine, g.spine * 0.1]]
        .map(p => `${f1(p[0])},${f1(p[1])}`).join(' '),
      pulled,
      progress: Math.max(0, Math.min(100, Number(book.progress) || (book.status === 'finished' ? 100 : 0))),
      status: book.status || 'unread',
    })
  }
  return out
}

/** 统一提交焦点，避免重复 emit */
const setFocus = (chunkIndex: number, index: number) => {
  const book = chunks.value[chunkIndex]?.[index]
  if (book && book.url !== props.focusUrl) emit('focus', book)
}

/**
 * 命中判定全部基于「目标几何」（v.sx / v.sy 是布局算出的最终值），
 * 不受 CSS 过渡动画的中间态影响，因此不会有抽出后又弹回的抖动。
 */
const handleMove = (chunkIndex: number, event: MouseEvent) => {
  const g = geo.value
  const row = layouts.value[chunkIndex]
  if (!row?.length) return
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * g.W
  const y = ((event.clientY - rect.top) / rect.height) * g.H

  // 1) 书脊优先：相邻书脊盖在封面之上，因此在书脊范围内一律选该书
  const bySpine = row.find(v => x >= v.sx && x <= v.sx + v.spine && y >= v.sy && y <= v.sy + v.bodyH)
  if (bySpine) return setFocus(chunkIndex, bySpine.index)

  // 2) 已抽出书的封面展开区
  const byCover = row.find(v => v.pulled
    && x >= v.sx - 2
    && x <= v.sx + g.coverW
    && y >= v.sy - 12
    && y <= v.sy + v.bodyH)
  if (byCover) return setFocus(chunkIndex, byCover.index)

  // 3) 兜底：按列归属
  setFocus(chunkIndex, clamp(Math.floor((x - g.left) / g.pitch), 0, chunk.length - 1))
}
const onVolMenu = (chunkIndex: number, v: any, event: MouseEvent) => {
  const chunk = chunks.value[chunkIndex]
  const book = chunk?.[v.index]
  if (book) emit('menu', book, event)
}

const handleMenu = (chunkIndex: number, event: MouseEvent) => {
  const g = geo.value
  const chunk = chunks.value[chunkIndex]
  if (!chunk?.length) return
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * g.W
  const col = clamp(Math.floor((x - g.left) / g.pitch), 0, chunk.length - 1)
  const book = chunk[col]
  if (!book) return
  event.preventDefault()
  emit('menu', book, event)
}

const handleClick = (chunkIndex: number, event: MouseEvent) => {
  const g = geo.value
  const chunk = chunks.value[chunkIndex]
  if (!chunk?.length) return
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * g.W
  const col = clamp(Math.round((x - g.left) / g.pitch), 0, chunk.length - 1)
  const book = chunk[col]
  if (book) emit('open', book, event)
}

let observer: ResizeObserver | null = null
onMounted(() => {
  if (!root.value) return
  const measure = () => { if (root.value) width.value = Math.max(120, root.value.clientWidth) }
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(root.value)
})
onBeforeUnmount(() => { observer?.disconnect(); observer = null })
</script>

<style scoped>
.ov-wall { display: flex; flex-direction: column; gap: 4px; }
.ov-shelf { display: block; width: 100%; font-family: inherit; user-select: none; overflow: visible; }

.ov-vol { will-change: transform; transition: transform 150ms cubic-bezier(.2, .75, .25, 1); }
.ov-cover, .ov-spine, .ov-top { pointer-events: all; }
.ov-vol.is-selected .ov-spine-bg { stroke: var(--b3-theme-primary); stroke-width: 1.4; }
.ov-spine-bg { fill: var(--ov-paper, #f4f2ec); stroke: rgba(146, 138, 120, .42); stroke-width: .45; }
.ov-top { stroke: rgba(154, 146, 127, .34); stroke-width: .45; }
.ov-top-a { stop-color: var(--ov-top-a, #ded8c7); }
.ov-top-b { stop-color: var(--ov-top-b, #efeade); }
.ov-ink { fill: var(--ov-ink, #3d382f); font-weight: 600; }
.ov-num { fill: var(--ov-num, #9d937e); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.ov-progress.is-reading { fill: var(--b3-theme-primary); opacity: .85; }
.ov-progress.is-finished { fill: #2aa775; opacity: .85; }
.ov-progress.is-unread { fill: #b9c4d4; opacity: .7; }

@media (prefers-reduced-motion: reduce) {
  .ov-vol { will-change: transform; transition: none; }
}
</style>
