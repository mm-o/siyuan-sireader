<template>
  <div ref="root" class="ov-wall" :class="`is-${props.material}`">
    <svg
      v-for="(chunk, ci) in chunks"
      :key="`chunk-${ci}`"
      :ref="el => bindRowEl(ci, el as Element | null)"
      :data-row="ci"
      class="ov-shelf"
      :viewBox="`0 0 ${width} ${shelfGeo.svgH}`"
      :style="{ height: `${shelfGeo.svgH}px` }"
      @mousemove="handleMove(ci, $event)"
      @click="handleClick(ci, $event)"
      @contextmenu="handleMenu(ci, $event)"
    >
      <defs>
        <linearGradient
          v-for="v in layouts[ci]"
          :id="`${uid}-${ci}-${v.index}`"
          :key="`grad-${ci}-${v.index}`"
          x1="0" y1="0" x2=".55" y2="1"
        >
          <stop offset="0" :stop-color="`hsl(${v.hue} 44% 60%)`" />
          <stop offset=".55" :stop-color="`hsl(${v.hue} 38% 44%)`" />
          <stop offset="1" :stop-color="`hsl(${v.hue} 42% 29%)`" />
        </linearGradient>
        <linearGradient :id="`${uid}-${ci}-top`" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" class="ov-top-a" />
          <stop offset="1" class="ov-top-b" />
        </linearGradient>
        <linearGradient :id="`${uid}-${ci}-shade`" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="rgba(0,0,0,.055)" />
          <stop offset=".13" stop-color="rgba(255,255,255,.6)" />
          <stop offset=".55" stop-color="rgba(255,255,255,0)" />
          <stop offset="1" stop-color="rgba(0,0,0,.075)" />
        </linearGradient>

        <!-- 仅在启用木质 / 液态玻璃书架时生成柜体渐变与纹理，极简模式零额外 SVG 节点 -->
        <template v-if="props.material !== 'none'">
          <linearGradient :id="`${uid}-${ci}-back`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="ov-cab-back-top" />
            <stop offset=".24" class="ov-cab-back-mid" />
            <stop offset=".84" class="ov-cab-back-mid" />
            <stop offset="1" class="ov-cab-back-bot" />
          </linearGradient>
          <linearGradient :id="`${uid}-${ci}-deck`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="ov-plank-deck-back" />
            <stop offset="1" class="ov-plank-deck-front" />
          </linearGradient>
          <linearGradient :id="`${uid}-${ci}-front`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="ov-plank-front-top" />
            <stop offset=".48" class="ov-plank-front-mid" />
            <stop offset="1" class="ov-plank-front-bot" />
          </linearGradient>
          <linearGradient :id="`${uid}-${ci}-archdepth`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="ov-depth-a" />
            <stop offset=".55" class="ov-depth-b" />
            <stop offset="1" stop-color="rgba(0,0,0,0)" />
          </linearGradient>
          <linearGradient :id="`${uid}-${ci}-under`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="ov-under-a" />
            <stop offset=".35" class="ov-under-b" />
            <stop offset="1" stop-color="rgba(0,0,0,0)" />
          </linearGradient>
          <radialGradient :id="`${uid}-${ci}-glow`" cx="50%" cy="18%" r="68%">
            <stop offset="0" class="ov-cab-glow-center" />
            <stop offset="1" class="ov-cab-glow-edge" />
          </radialGradient>

          <!-- 木质纹理：企口竖板木纹 + 层板横木纹 -->
          <template v-if="props.material === 'wood'">
            <pattern :id="`${uid}-${ci}-backtex`" width="68" height="120" patternUnits="userSpaceOnUse">
              <line x1="0.5" y1="0" x2="0.5" y2="120" class="ov-grain-seam" />
              <line x1="1.5" y1="0" x2="1.5" y2="120" class="ov-grain-seam-hi" />
              <path d="M12,0 Q15,42 11,84 T13,120 M28,0 Q25,50 29,96 T27,120 M47,0 Q50,36 46,78 T48,120 M59,0 Q57,54 60,100 T58,120" fill="none" class="ov-grain-fiber" />
            </pattern>
            <pattern :id="`${uid}-${ci}-planktex`" width="180" height="24" patternUnits="userSpaceOnUse">
              <path d="M0,4 Q48,2 96,5 T180,4 M0,11 Q62,13 118,10 T180,12 M0,19 Q42,17 94,20 T180,18" fill="none" class="ov-plank-fiber" />
            </pattern>
          </template>
          <!-- 液态玻璃 / 水晶纹理：棱镜斜向高光 + 玻璃焦散折射 + 边缘色散（随思源主题色与暗黑模式自动适配） -->
          <template v-else>
            <linearGradient :id="`${uid}-${ci}-backtex`" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" class="ov-g-bt-a" />
              <stop offset=".16" class="ov-g-bt-b" />
              <stop offset=".34" stop-color="rgba(255,255,255,0)" />
              <stop offset=".48" class="ov-g-bt-c" />
              <stop offset=".58" class="ov-g-bt-d" />
              <stop offset=".76" stop-color="rgba(255,255,255,0)" />
              <stop offset=".9" class="ov-g-bt-e" />
              <stop offset="1" class="ov-g-bt-c" />
            </linearGradient>
            <linearGradient :id="`${uid}-${ci}-planktex`" x1="0" y1="0" x2="1" y2="0.18">
              <stop offset="0" class="ov-g-pt-a" />
              <stop offset=".14" class="ov-g-pt-dim" />
              <stop offset=".31" class="ov-g-pt-a" />
              <stop offset=".38" class="ov-g-pt-b" />
              <stop offset=".55" class="ov-g-pt-dim" />
              <stop offset=".72" class="ov-g-pt-c" />
              <stop offset=".86" class="ov-g-pt-dim" />
              <stop offset="1" class="ov-g-pt-a" />
            </linearGradient>
            <linearGradient :id="`${uid}-${ci}-prism`" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" class="ov-g-pr-a" />
              <stop offset=".33" class="ov-g-pr-b" />
              <stop offset=".66" class="ov-g-pr-c" />
              <stop offset="1" class="ov-g-pr-a" />
            </linearGradient>
            <linearGradient :id="`${uid}-${ci}-caustic`" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stop-color="rgba(255,255,255,0)" />
              <stop offset=".28" class="ov-g-ca-a" />
              <stop offset=".5" class="ov-g-ca-b" />
              <stop offset=".72" class="ov-g-ca-c" />
              <stop offset="1" stop-color="rgba(255,255,255,0)" />
            </linearGradient>
          </template>
        </template>
      </defs>

      <!-- 开放式立体拱顶壁龛 + 悬挑层板（极简无背景时不渲染，纯装饰不拦截交互） -->
      <g v-if="props.material !== 'none'" class="ov-cabinet" pointer-events="none">
        <path :d="shelfGeo.archPath" :fill="`url(#${uid}-${ci}-back)`" class="ov-cab-arch" />
        <path :d="shelfGeo.archPath" :fill="`url(#${uid}-${ci}-backtex)`" />
        <path :d="shelfGeo.archPath" :fill="`url(#${uid}-${ci}-glow)`" />
        <path :d="shelfGeo.archDepthPath" :fill="`url(#${uid}-${ci}-archdepth)`" />
        <path :d="shelfGeo.archRimPath" fill="none" class="ov-arch-rim" :stroke="props.material === 'glass' ? `url(#${uid}-${ci}-prism)` : undefined" />
        <path :d="shelfGeo.archOuterHiPath" fill="none" class="ov-arch-hi" />

        <polygon :points="shelfGeo.deckPoints" :fill="`url(#${uid}-${ci}-deck)`" class="ov-plank-deck" />
        <polygon :points="shelfGeo.deckPoints" :fill="`url(#${uid}-${ci}-planktex)`" />

        <polygon
          v-for="v in layouts[ci]"
          :key="`sh-${ci}-${v.index}`"
          :points="v.shadowPoints"
          class="ov-book-shadow"
        />

        <path :d="shelfGeo.bracketLeftPath" class="ov-bracket" />
        <path :d="shelfGeo.bracketLeftSidePath" class="ov-bracket-side" />
        <path :d="shelfGeo.bracketRightPath" class="ov-bracket" />
        <path :d="shelfGeo.bracketRightSidePath" class="ov-bracket-side" />

        <rect
          :x="shelfGeo.plankLeft + 4"
          :y="shelfGeo.deckFrontY + shelfGeo.plankH - 1"
          :width="Math.max(0, shelfGeo.plankW - 8)"
          :height="shelfGeo.underH"
          rx="2"
          :fill="`url(#${uid}-${ci}-under)`"
        />
        <!-- 液态玻璃专属：层板下方的冷光焦散透射光带 -->
        <rect
          v-if="props.material === 'glass'"
          :x="shelfGeo.plankLeft + 18"
          :y="shelfGeo.deckFrontY + shelfGeo.plankH + 1"
          :width="Math.max(0, shelfGeo.plankW - 36)"
          :height="Math.max(4, shelfGeo.underH * 0.45)"
          rx="3"
          :fill="`url(#${uid}-${ci}-caustic)`"
        />

        <rect
          :x="shelfGeo.plankLeft"
          :y="shelfGeo.deckFrontY"
          :width="shelfGeo.plankW"
          :height="shelfGeo.plankH"
          rx="3.5"
          :fill="`url(#${uid}-${ci}-front)`"
          class="ov-plank-front"
        />
        <rect
          :x="shelfGeo.plankLeft"
          :y="shelfGeo.deckFrontY"
          :width="shelfGeo.plankW"
          :height="shelfGeo.plankH"
          rx="3.5"
          :fill="`url(#${uid}-${ci}-planktex)`"
          :opacity="props.material === 'glass' ? '.88' : '.72'"
        />
        <!-- 液态玻璃专属：厚玻璃立面内部的横向折射光芯线 -->
        <line
          v-if="props.material === 'glass'"
          :x1="shelfGeo.plankLeft + 6"
          :y1="shelfGeo.deckFrontY + shelfGeo.plankH * 0.52"
          :x2="shelfGeo.plankRight - 6"
          :y2="shelfGeo.deckFrontY + shelfGeo.plankH * 0.52"
          :stroke="`url(#${uid}-${ci}-prism)`"
          stroke-width="1.35"
          opacity=".85"
        />
        <line
          :x1="shelfGeo.plankLeft + 2.5"
          :y1="shelfGeo.deckFrontY + 1"
          :x2="shelfGeo.plankRight - 2.5"
          :y2="shelfGeo.deckFrontY + 1"
          class="ov-plank-hi"
        />
        <line
          :x1="shelfGeo.plankLeft + 3"
          :y1="shelfGeo.deckFrontY + shelfGeo.plankH - 0.8"
          :x2="shelfGeo.plankRight - 3"
          :y2="shelfGeo.deckFrontY + shelfGeo.plankH - 0.8"
          class="ov-plank-lip"
        />
      </g>

      <g
        v-for="v in layouts[ci]"
        :key="`vol-${ci}-${v.index}`"
        :data-index="v.index"
        class="ov-vol"
        :class="{ 'is-pulled': v.pulled, 'is-selected': selectedSet.has(chunk[v.index]?.url || '') }"
        :style="{ transform: `translate(${v.sx}px, ${v.sy}px)` }"
      >
        <g :transform="`matrix(${DEPTH_X},${DEPTH_Y},0,1,${v.spine},${v.spine * 0.1})`" class="ov-cover" data-spine="1">
          <rect :width="v.coverW" :height="v.bodyH" :fill="`url(#${uid}-${ci}-${v.index})`" />
          <image
            v-if="v.coverSrc && visibleRows.has(ci)"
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { bookshelfManager, type Book } from '@/bookshelf/bookshelf'
import { hueOf } from '@/bookshelf/shared'

export type ShelfMaterial = 'none' | 'wood' | 'glass'

const DEPTH_X = 0.66
const DEPTH_Y = -0.3
const RADIUS = 1.48
const REF = { spine: 18, pitch: 29, cover: 128, bodyH: 205.93, baseY: 173.96, pull: 107.52, dx: 84.48, dy: -38.4 }
const CONTENT_TOP = 46.06
const CONTENT_H = 335.6

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const fin = (v: number, fb: number) => (Number.isFinite(v) ? v : fb)
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '0')

const origin = (weight: number) => {
  const pull = REF.pull * weight * (1.24 - 0.24 * weight)
  const lift = weight * weight * (3 - 2 * weight)
  return { x: -pull * DEPTH_X, y: REF.baseY - pull * DEPTH_Y - REF.bodyH * 0.6 * lift }
}
const railY = (d: number) => {
  const v = clamp(d, -7, 7)
  return v * v * 0.52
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
const bookJitter = (title: string) => {
  let h = 2166136261
  for (let i = 0; i < title.length; i++) h = Math.imul(h ^ title.charCodeAt(i), 16777619)
  return (((Math.abs(h) % 1000) / 1000) * 2 - 1) * 9.5
}

const props = withDefaults(defineProps<{
  books: Book[]
  rowHeight?: number
  focusUrl?: string
  selected?: string[]
  material?: ShelfMaterial
}>(), { rowHeight: 220, focusUrl: '', material: 'none' })

const emit = defineEmits<{
  focus: [book: Book]
  menu: [book: Book, event: MouseEvent]
  open: [book: Book, event?: MouseEvent]
}>()

const uid = `ov${Math.random().toString(36).slice(2, 7)}`
const root = ref<HTMLElement>()
const width = ref(620)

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
  shadowPoints: string
  pulled: boolean
  progress: number
  status: string
}

/** 仅随 books 变化缓存每本书的静态视觉元数据，悬停移动时零重复哈希与封面查询 */
const bookVisuals = computed(() => props.books.map((book) => {
  const title = book.title || ''
  return {
    title,
    hue: hueOf(title),
    jitter: bookJitter(title),
    coverChars: Array.from(title).slice(0, 8),
    author: book.author || '',
    coverSrc: bookshelfManager.getCoverUrl(book) || '',
    progress: clamp(Number(book.progress) || (book.status === 'finished' ? 100 : 0), 0, 100),
    status: book.status || 'unread',
  }
}))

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
  const topPoints = [[0, 0], [dx, dy], [spine + dx, spine * 0.1 + dy], [spine, spine * 0.1]]
    .map(p => `${f1(p[0])},${f1(p[1])}`).join(' ')
  return { W, H, k, spine, pitch, coverW, bodyH, dx, dy, padL, per, top, left, topPoints }
})

const shelfGeo = computed(() => {
  const g = geo.value
  if (props.material === 'none') {
    return {
      svgH: g.H,
      plankLeft: 0, plankRight: 0, plankW: 0, plankH: 0, underH: 0, deckFrontY: 0,
      deckPoints: '', archPath: '', archRimPath: '', archOuterHiPath: '', archDepthPath: '',
      bracketLeftPath: '', bracketLeftSidePath: '', bracketRightPath: '', bracketRightSidePath: '',
    }
  }
  const padX = Math.max(8, Math.min(20, g.W * 0.02))
  const plankLeft = padX
  const plankRight = g.W - padX
  const plankW = Math.max(40, plankRight - plankLeft)
  const backInsetX = Math.max(14, Math.min(34, plankW * 0.032))
  const backLeft = plankLeft + backInsetX
  const backRight = plankRight - backInsetX
  const backW = Math.max(40, backRight - backLeft)

  const baseBookTop = g.top + (REF.baseY - CONTENT_TOP) * g.k
  const baseBookBottom = baseBookTop + g.bodyH + g.spine * 0.1
  const minRail = -10 * g.k
  const maxRail = (railY(7) + 10) * g.k

  const plankH = Math.max(12, Math.round(16 * g.k))
  const underH = Math.max(12, Math.round(18 * g.k))
  const deckFrontY = baseBookBottom + maxRail + Math.max(10, 14 * g.k)
  const deckBackY = Math.max(baseBookTop + g.bodyH * 0.3, baseBookBottom + minRail - Math.max(16, 22 * g.k))
  const svgH = Math.max(g.H, Math.ceil(deckFrontY + plankH + underH + 4))

  const crownY = Math.max(5, baseBookTop + minRail + g.dy - Math.max(14, 22 * g.k))
  const shoulderDrop = Math.min(34, Math.max(18, (deckBackY - crownY) * 0.24))
  const shoulderY = crownY + shoulderDrop
  const archSpan = Math.min(68, backW * 0.14)
  const midX = (backLeft + backRight) / 2
  const revealDepth = Math.max(12, Math.round(18 * g.k))

  const pts = (list: [number, number][]) => list.map(p => `${f1(p[0])},${f1(p[1])}`).join(' ')
  const archCurve = (yOff: number) => [
    `M${f1(backLeft)},${f1(shoulderY + 12 + yOff)}`,
    `Q${f1(backLeft)},${f1(shoulderY + yOff)} ${f1(backLeft + archSpan)},${f1(shoulderY - 6 + yOff)}`,
    `Q${f1(midX)},${f1(crownY - 10 + yOff)} ${f1(backRight - archSpan)},${f1(shoulderY - 6 + yOff)}`,
    `Q${f1(backRight)},${f1(shoulderY + yOff)} ${f1(backRight)},${f1(shoulderY + 12 + yOff)}`,
  ].join(' ')

  const archRimPath = `M${f1(backLeft)},${f1(deckBackY)} L${f1(backLeft)},${f1(shoulderY + 12)} ${archCurve(0).replace(/^M[^ ]+ /, '')} L${f1(backRight)},${f1(deckBackY)}`
  const archPath = `${archRimPath} Z`
  const archOuterHiPath = archCurve(-1.2)
  const archDepthPath = [
    archCurve(0),
    `L${f1(backRight)},${f1(shoulderY + 12 + revealDepth)}`,
    `Q${f1(backRight)},${f1(shoulderY + revealDepth)} ${f1(backRight - archSpan)},${f1(shoulderY - 6 + revealDepth)}`,
    `Q${f1(midX)},${f1(crownY - 10 + revealDepth)} ${f1(backLeft + archSpan)},${f1(shoulderY - 6 + revealDepth)}`,
    `Q${f1(backLeft)},${f1(shoulderY + revealDepth)} ${f1(backLeft)},${f1(shoulderY + 12 + revealDepth)}`,
    'Z',
  ].join(' ')

  const deckPoints = pts([[backLeft, deckBackY], [backRight, deckBackY], [plankRight, deckFrontY], [plankLeft, deckFrontY]])

  const brInset = Math.max(26, plankW * 0.085)
  const brW = Math.max(12, Math.round(16 * g.k))
  const brSide = Math.max(4, Math.round(5 * g.k))
  const brH = Math.max(9, Math.min(underH - 2, Math.round(13 * g.k)))
  const brTop = deckFrontY + plankH
  const bLx = plankLeft + brInset
  const bRx = plankRight - brInset - brW

  return {
    svgH,
    plankLeft,
    plankRight,
    plankW,
    plankH,
    underH,
    deckFrontY,
    deckPoints,
    archPath,
    archRimPath,
    archOuterHiPath,
    archDepthPath,
    bracketLeftPath: `M${f1(bLx)},${f1(brTop)} L${f1(bLx + brW)},${f1(brTop)} L${f1(bLx + brW * 0.68)},${f1(brTop + brH)} L${f1(bLx + brW * 0.18)},${f1(brTop + brH)} Z`,
    bracketLeftSidePath: `M${f1(bLx + brW)},${f1(brTop)} L${f1(bLx + brW + brSide)},${f1(brTop)} L${f1(bLx + brW * 0.68 + brSide)},${f1(brTop + brH * 0.88)} L${f1(bLx + brW * 0.68)},${f1(brTop + brH)} Z`,
    bracketRightPath: `M${f1(bRx)},${f1(brTop)} L${f1(bRx + brW)},${f1(brTop)} L${f1(bRx + brW * 0.82)},${f1(brTop + brH)} L${f1(bRx + brW * 0.32)},${f1(brTop + brH)} Z`,
    bracketRightSidePath: `M${f1(bRx - brSide)},${f1(brTop)} L${f1(bRx)},${f1(brTop)} L${f1(bRx + brW * 0.32)},${f1(brTop + brH)} L${f1(bRx + brW * 0.32 - brSide)},${f1(brTop + brH * 0.88)} Z`,
  }
})

const chunks = computed(() => {
  const per = geo.value.per
  const out: Book[][] = []
  for (let i = 0; i < props.books.length; i += per) out.push(props.books.slice(i, i + per))
  return out
})

const focusIndex = computed(() => (props.focusUrl ? props.books.findIndex(b => b.url === props.focusUrl) : -1))
const selectedSet = computed(() => new Set(props.selected || []))

const layouts = computed<Volume[][]>(() => {
  const g = geo.value
  const visuals = bookVisuals.value
  const gk = fin(g.k, 0.7)
  const gspine = fin(g.spine, 12.6)
  const gbody = fin(g.bodyH, 144)
  const gcoverW = fin(g.coverW, 90)
  const fs = fin(clamp(gspine * 0.78, 4.2, 9), 8)
  const lineH = fin(fs * 1.1, 8.8)
  const numFs = fin(clamp((gspine - 1.6) / 1.32, 3.2, 7.6), 6)
  const numY = fin(Math.max(numFs + 1, 8.4 * gk), 9)
  const start = numY + gk * 0.8
  const room = Math.max(0, gbody - gk * 0.8 - start)
  const fits = Math.max(0, Math.min(16, Math.floor(room / lineH)))
  const coverFs = fin(gcoverW * 0.135, 9)

  return chunks.value.map((chunk, chunkIndex) => {
    const offset = chunkIndex * g.per
    const localFocus = focusIndex.value - offset
    const active = localFocus >= 0
    const half = (chunk.length - 1) / 2

    return chunk.map((_, i) => {
      const vis = visuals[offset + i]
      const pulled = active && i === localFocus
      const w = active ? weightOf(i - localFocus) : 0
      const o = origin(w)
      const arcOffset = (railY(i - half) + vis.jitter) * g.k
      const restSx = g.left + i * g.pitch
      const restSy = g.top + (REF.baseY - CONTENT_TOP) * g.k + arcOffset
      const sx = restSx + o.x * g.k
      const sy = g.top + (o.y - CONTENT_TOP) * g.k + arcOffset
      const chars = spineChars(vis.title, fits)
      const rot = chars.map(ch => (/[\u4e00-\u9fa5]/.test(ch) || /[0-9]/.test(ch) ? 0 : 90))
      const titleY = fin(start + (room - chars.length * lineH) / 2 + fs * 0.88, numY + 10)

      return {
        index: i,
        code: String(offset + i + 1).padStart(2, '0'),
        chars,
        rot,
        coverChars: vis.coverChars,
        author: vis.author,
        coverSrc: vis.coverSrc,
        hue: vis.hue,
        spine: gspine,
        coverW: gcoverW,
        coverFs,
        bodyH: gbody,
        fs,
        numFs,
        numY,
        lineH,
        titleY,
        sx: fin(sx, 0),
        sy: fin(sy, 0),
        topPoints: g.topPoints,
        shadowPoints: props.material === 'none'
          ? ''
          : [
              [restSx - 1.5, restSy + gbody + 1],
              [restSx + gspine + 1, restSy + gbody + gspine * 0.1 + 2],
              [restSx + gspine + g.dx * 0.72, restSy + gbody + gspine * 0.1 + g.dy * 0.72 + 2.5],
              [restSx + g.dx * 0.65, restSy + gbody + g.dy * 0.65 + 1.5],
            ].map(p => `${f1(p[0])},${f1(p[1])}`).join(' '),
        pulled,
        progress: vis.progress,
        status: vis.status,
      }
    })
  })
})

const svgPoint = (event: MouseEvent) => {
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
  return {
    x: ((event.clientX - rect.left) / rect.width) * geo.value.W,
    y: ((event.clientY - rect.top) / rect.height) * shelfGeo.value.svgH,
  }
}

const setFocus = (chunkIndex: number, index: number) => {
  const book = chunks.value[chunkIndex]?.[index]
  if (book && book.url !== props.focusUrl) emit('focus', book)
}

const hitTest = (chunkIndex: number, event: MouseEvent): number => {
  const row = layouts.value[chunkIndex]
  if (!row?.length) return -1
  // 优先直接读取浏览器 SVG 命中测试的最上层书本（含抽出书本位移后的精确书脊与封面），彻底消除悬停抽出后点到上一本的偏差
  const hitEl = (event.target as Element | null)?.closest?.('.ov-vol[data-index]') as HTMLElement | null
  if (hitEl) {
    const idx = Number(hitEl.dataset.index)
    if (Number.isInteger(idx) && idx >= 0 && idx < row.length) return idx
  }
  const g = geo.value
  const { x, y } = svgPoint(event)
  const bySpine = row.find(v => x >= v.sx && x <= v.sx + v.spine && y >= v.sy && y <= v.sy + v.bodyH)
  if (bySpine) return bySpine.index
  const byCover = row.find(v => v.pulled && x >= v.sx - 2 && x <= v.sx + g.coverW && y >= v.sy - 12 && y <= v.sy + v.bodyH)
  if (byCover) return byCover.index
  return clamp(Math.floor((x - g.left) / g.pitch), 0, row.length - 1)
}

const handleMove = (chunkIndex: number, event: MouseEvent) => {
  const idx = hitTest(chunkIndex, event)
  if (idx >= 0) setFocus(chunkIndex, idx)
}

const handleMenu = (chunkIndex: number, event: MouseEvent) => {
  const idx = hitTest(chunkIndex, event)
  const book = idx >= 0 ? chunks.value[chunkIndex]?.[idx] : undefined
  if (!book) return
  event.preventDefault()
  emit('menu', book, event)
}

const handleClick = (chunkIndex: number, event: MouseEvent) => {
  const idx = hitTest(chunkIndex, event)
  const book = idx >= 0 ? chunks.value[chunkIndex]?.[idx] : undefined
  if (book) emit('open', book, event)
}

/** 按行懒加载封面：SVG <image> 原生不支持 loading="lazy"，仅在书架行滚入视口附近时才挂载封面图，大幅降低大量书籍/微信读书的首屏加载压力 */
const visibleRows = ref(new Set<number>([0, 1]))
const rowEls = new Map<number, Element>()
let rowObserver: IntersectionObserver | null = null
const ensureRowObserver = () => {
  if (rowObserver || typeof IntersectionObserver === 'undefined') return
  rowObserver = new IntersectionObserver((entries) => {
    let changed = false
    const next = new Set(visibleRows.value)
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const idx = Number((entry.target as HTMLElement).dataset.row)
      if (Number.isInteger(idx) && !next.has(idx)) { next.add(idx); changed = true }
      rowObserver?.unobserve(entry.target)
    }
    if (changed) visibleRows.value = next
  }, { rootMargin: '240px 0px' })
}
const bindRowEl = (ci: number, el: Element | null) => {
  const prev = rowEls.get(ci)
  if (prev && prev !== el) rowObserver?.unobserve(prev)
  if (!el) { rowEls.delete(ci); return }
  rowEls.set(ci, el)
  if (!visibleRows.value.has(ci)) { ensureRowObserver(); rowObserver?.observe(el) }
}
watch(() => props.books.length, () => {
  visibleRows.value = new Set([0, 1])
  for (const [ci, el] of rowEls) if (!visibleRows.value.has(ci)) { ensureRowObserver(); rowObserver?.observe(el) }
})

let observer: ResizeObserver | null = null
onMounted(() => {
  if (!root.value) return
  const measure = () => { if (root.value) width.value = Math.max(120, root.value.clientWidth) }
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(root.value)
})
onBeforeUnmount(() => {
  observer?.disconnect(); observer = null
  rowObserver?.disconnect(); rowObserver = null
  rowEls.clear()
})
</script>

<style>
/* ===== 材质 1：温润实木（融合思源主题色；浅色橡木 / 夜间深胡桃木） ===== */
.ov-wall.is-wood {
  --ov-cab-top: color-mix(in srgb, var(--b3-theme-surface, #f5f2eb) 36%, #d4be9e);
  --ov-cab-mid: color-mix(in srgb, var(--b3-theme-background, #ffffff) 44%, #e5d5bc);
  --ov-cab-bot: color-mix(in srgb, var(--b3-theme-surface, #f5f2eb) 30%, #c4aa84);
  --ov-deck-back: color-mix(in srgb, var(--b3-theme-surface, #f5f2eb) 18%, #b9996d);
  --ov-deck-front: color-mix(in srgb, var(--b3-theme-background, #ffffff) 22%, #dfc69c);
  --ov-front-top: color-mix(in srgb, var(--b3-theme-background, #ffffff) 14%, #d3b384);
  --ov-front-mid: color-mix(in srgb, var(--b3-theme-surface, #f5f2eb) 12%, #ba9665);
  --ov-front-bot: color-mix(in srgb, var(--b3-theme-surface, #f5f2eb) 10%, #967245);
  --ov-plank-stroke: rgba(94, 67, 36, .38);
  --ov-plank-hi: rgba(255, 248, 232, .66);
  --ov-plank-lip: rgba(48, 30, 12, .34);
  --ov-grain-seam: rgba(98, 72, 42, .16);
  --ov-grain-seam-hi: rgba(255, 250, 240, .4);
  --ov-grain-fiber: rgba(110, 82, 48, .08);
  --ov-plank-fiber: rgba(96, 68, 36, .13);
  --ov-glow-center: rgba(255, 250, 236, .34);
  --ov-glow-edge: rgba(88, 60, 28, .1);
  --ov-depth-a: rgba(26, 15, 6, .24);
  --ov-depth-b: rgba(26, 15, 6, .08);
  --ov-under-a: rgba(22, 12, 4, .34);
  --ov-under-b: rgba(22, 12, 4, .14);
  --ov-book-sh: rgba(22, 12, 4, .22);
}
html[data-theme-mode="dark"] .ov-wall.is-wood {
  --ov-cab-top: color-mix(in srgb, var(--b3-theme-background, #1e1e1e) 76%, #4e3824);
  --ov-cab-mid: color-mix(in srgb, var(--b3-theme-surface, #262626) 72%, #5a412b);
  --ov-cab-bot: color-mix(in srgb, var(--b3-theme-background, #1e1e1e) 82%, #3a2819);
  --ov-deck-back: color-mix(in srgb, var(--b3-theme-background, #1e1e1e) 60%, #563c26);
  --ov-deck-front: color-mix(in srgb, var(--b3-theme-surface, #262626) 46%, #745437);
  --ov-front-top: color-mix(in srgb, var(--b3-theme-surface, #262626) 40%, #7d5b3c);
  --ov-front-mid: color-mix(in srgb, var(--b3-theme-surface, #262626) 52%, #5c4028);
  --ov-front-bot: color-mix(in srgb, var(--b3-theme-background, #1e1e1e) 68%, #3a2616);
  --ov-plank-stroke: color-mix(in srgb, var(--b3-border-color, #444) 65%, #160e07);
  --ov-plank-hi: rgba(255, 224, 184, .18);
  --ov-plank-lip: rgba(0, 0, 0, .58);
  --ov-grain-seam: rgba(0, 0, 0, .38);
  --ov-grain-seam-hi: rgba(255, 226, 188, .06);
  --ov-grain-fiber: rgba(255, 224, 184, .045);
  --ov-plank-fiber: rgba(0, 0, 0, .24);
  --ov-glow-center: rgba(255, 214, 158, .07);
  --ov-glow-edge: rgba(0, 0, 0, .32);
  --ov-depth-a: rgba(0, 0, 0, .46);
  --ov-depth-b: rgba(0, 0, 0, .16);
  --ov-under-a: rgba(0, 0, 0, .56);
  --ov-under-b: rgba(0, 0, 0, .22);
  --ov-book-sh: rgba(0, 0, 0, .48);
}

/* ===== 材质 2：液态玻璃 / 水晶（融合思源主题主色 --b3-theme-primary 与暗黑模式） ===== */
.ov-wall.is-glass {
  --ov-cab-top: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 16%, color-mix(in srgb, var(--b3-theme-surface, #f5f7fa) 86%, transparent));
  --ov-cab-mid: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 7%, color-mix(in srgb, var(--b3-theme-background, #ffffff) 78%, transparent));
  --ov-cab-bot: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 20%, color-mix(in srgb, var(--b3-theme-surface, #f5f7fa) 82%, transparent));
  --ov-deck-back: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 22%, color-mix(in srgb, var(--b3-theme-surface, #f5f7fa) 72%, transparent));
  --ov-deck-front: color-mix(in srgb, var(--b3-theme-background, #ffffff) 84%, var(--b3-theme-primary, #4285f4));
  --ov-front-top: color-mix(in srgb, var(--b3-theme-background, #ffffff) 92%, var(--b3-theme-primary, #4285f4));
  --ov-front-mid: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 26%, color-mix(in srgb, var(--b3-theme-surface, #f5f7fa) 76%, transparent));
  --ov-front-bot: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 44%, color-mix(in srgb, var(--b3-theme-surface, #f5f7fa) 66%, transparent));
  --ov-plank-stroke: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 48%, var(--b3-border-color, #cbd5e1));
  --ov-plank-hi: rgba(255, 255, 255, .96);
  --ov-plank-lip: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 55%, rgba(30, 58, 100, .55));
  --ov-glow-center: rgba(255, 255, 255, .68);
  --ov-glow-edge: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 14%, transparent);
  --ov-depth-a: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 20%, transparent);
  --ov-depth-b: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 7%, transparent);
  --ov-under-a: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 26%, rgba(20, 40, 72, .18));
  --ov-under-b: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 10%, rgba(20, 40, 72, .06));
  --ov-book-sh: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 18%, rgba(20, 42, 74, .18));
  --ov-g-bt-a: rgba(255, 255, 255, .68);
  --ov-g-bt-b: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 24%, rgba(255, 255, 255, .28));
  --ov-g-bt-c: rgba(255, 255, 255, .44);
  --ov-g-bt-d: rgba(226, 214, 255, .24);
  --ov-g-bt-e: rgba(255, 228, 244, .2);
  --ov-g-pt-a: rgba(255, 255, 255, .74);
  --ov-g-pt-b: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 30%, rgba(255, 255, 255, .36));
  --ov-g-pt-c: rgba(232, 218, 255, .44);
  --ov-g-pt-dim: rgba(255, 255, 255, .07);
  --ov-g-pr-a: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 55%, rgba(120, 210, 255, .45));
  --ov-g-pr-b: rgba(255, 255, 255, .94);
  --ov-g-pr-c: rgba(196, 178, 255, .56);
  --ov-g-ca-a: color-mix(in srgb, var(--b3-theme-primary, #4285f4) 30%, transparent);
  --ov-g-ca-b: rgba(255, 255, 255, .42);
  --ov-g-ca-c: rgba(204, 186, 255, .26);
}
html[data-theme-mode="dark"] .ov-wall.is-glass {
  --ov-cab-top: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 14%, var(--b3-theme-surface, #24262b));
  --ov-cab-mid: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 8%, var(--b3-theme-background, #1b1d22));
  --ov-cab-bot: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 18%, var(--b3-theme-background, #181a1f));
  --ov-deck-back: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 18%, var(--b3-theme-surface, #252830));
  --ov-deck-front: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 30%, var(--b3-theme-surface, #2d323c));
  --ov-front-top: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 38%, color-mix(in srgb, var(--b3-theme-surface, #323742) 72%, #ffffff));
  --ov-front-mid: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 26%, var(--b3-theme-surface, #262a33));
  --ov-front-bot: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 16%, var(--b3-theme-background, #16181d));
  --ov-plank-stroke: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 42%, var(--b3-border-color, #4a5160));
  --ov-plank-hi: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 35%, rgba(255, 255, 255, .58));
  --ov-plank-lip: rgba(0, 0, 0, .68);
  --ov-glow-center: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 16%, transparent);
  --ov-glow-edge: rgba(0, 0, 0, .38);
  --ov-depth-a: rgba(0, 0, 0, .48);
  --ov-depth-b: rgba(0, 0, 0, .16);
  --ov-under-a: rgba(0, 0, 0, .58);
  --ov-under-b: rgba(0, 0, 0, .24);
  --ov-book-sh: rgba(0, 0, 0, .5);
  /* 暗夜玻璃高光大幅压低白度，改用思源主题主色柔光折射，避免发白刺眼 */
  --ov-g-bt-a: rgba(255, 255, 255, .11);
  --ov-g-bt-b: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 18%, transparent);
  --ov-g-bt-c: rgba(255, 255, 255, .07);
  --ov-g-bt-d: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 12%, rgba(190, 175, 255, .08));
  --ov-g-bt-e: rgba(255, 255, 255, .05);
  --ov-g-pt-a: rgba(255, 255, 255, .18);
  --ov-g-pt-b: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 26%, transparent);
  --ov-g-pt-c: rgba(196, 180, 255, .14);
  --ov-g-pt-dim: rgba(255, 255, 255, .015);
  --ov-g-pr-a: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 58%, transparent);
  --ov-g-pr-b: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 32%, rgba(255, 255, 255, .52));
  --ov-g-pr-c: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 38%, rgba(196, 178, 255, .36));
  --ov-g-ca-a: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 26%, transparent);
  --ov-g-ca-b: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 36%, rgba(255, 255, 255, .14));
  --ov-g-ca-c: color-mix(in srgb, var(--b3-theme-primary, #5b9cf5) 22%, rgba(196, 178, 255, .16));
}
</style>

<style scoped>
.ov-wall { display: flex; flex-direction: column; gap: 2px; }
.ov-wall.is-glass .ov-arch-rim { stroke-width: 1.4; stroke-opacity: .88; }
.ov-wall.is-glass .ov-plank-hi { stroke-width: 1.45; }

.ov-g-bt-a { stop-color: var(--ov-g-bt-a); }
.ov-g-bt-b { stop-color: var(--ov-g-bt-b); }
.ov-g-bt-c { stop-color: var(--ov-g-bt-c); }
.ov-g-bt-d { stop-color: var(--ov-g-bt-d); }
.ov-g-bt-e { stop-color: var(--ov-g-bt-e); }
.ov-g-pt-a { stop-color: var(--ov-g-pt-a); }
.ov-g-pt-b { stop-color: var(--ov-g-pt-b); }
.ov-g-pt-c { stop-color: var(--ov-g-pt-c); }
.ov-g-pt-dim { stop-color: var(--ov-g-pt-dim); }
.ov-g-pr-a { stop-color: var(--ov-g-pr-a); }
.ov-g-pr-b { stop-color: var(--ov-g-pr-b); }
.ov-g-pr-c { stop-color: var(--ov-g-pr-c); }
.ov-g-ca-a { stop-color: var(--ov-g-ca-a); }
.ov-g-ca-b { stop-color: var(--ov-g-ca-b); }
.ov-g-ca-c { stop-color: var(--ov-g-ca-c); }

.ov-shelf { display: block; width: 100%; font-family: inherit; user-select: none; overflow: visible; }
.ov-cab-back-top { stop-color: var(--ov-cab-top); }
.ov-cab-back-mid { stop-color: var(--ov-cab-mid); }
.ov-cab-back-bot { stop-color: var(--ov-cab-bot); }
.ov-cab-glow-center { stop-color: var(--ov-glow-center); }
.ov-cab-glow-edge { stop-color: var(--ov-glow-edge); }
.ov-depth-a { stop-color: var(--ov-depth-a); }
.ov-depth-b { stop-color: var(--ov-depth-b); }
.ov-under-a { stop-color: var(--ov-under-a); }
.ov-under-b { stop-color: var(--ov-under-b); }
.ov-cab-arch { stroke: none; }
.ov-arch-rim { stroke: var(--ov-plank-stroke); stroke-width: 1; stroke-opacity: .65; }
.ov-arch-hi { stroke: var(--ov-plank-hi); stroke-width: .9; stroke-opacity: .6; }
.ov-bracket { fill: var(--ov-front-mid); stroke: var(--ov-plank-stroke); stroke-width: .5; }
.ov-bracket-side { fill: var(--ov-front-bot); stroke: var(--ov-plank-stroke); stroke-width: .45; }
.ov-grain-seam { stroke: var(--ov-grain-seam); stroke-width: 1; }
.ov-grain-seam-hi { stroke: var(--ov-grain-seam-hi); stroke-width: 1; }
.ov-grain-fiber { stroke: var(--ov-grain-fiber); stroke-width: 1; }
.ov-plank-fiber { stroke: var(--ov-plank-fiber); stroke-width: .9; }
.ov-plank-deck-back { stop-color: var(--ov-deck-back); }
.ov-plank-deck-front { stop-color: var(--ov-deck-front); }
.ov-plank-deck { stroke: var(--ov-plank-stroke); stroke-width: .55; }
.ov-plank-front-top { stop-color: var(--ov-front-top); }
.ov-plank-front-mid { stop-color: var(--ov-front-mid); }
.ov-plank-front-bot { stop-color: var(--ov-front-bot); }
.ov-plank-front { stroke: var(--ov-plank-stroke); stroke-width: .65; }
.ov-plank-hi { stroke: var(--ov-plank-hi); stroke-width: 1.1; }
.ov-plank-lip { stroke: var(--ov-plank-lip); stroke-width: 1; }
.ov-book-shadow { fill: var(--ov-book-sh); }

.ov-vol { transition: transform 150ms cubic-bezier(.2, .75, .25, 1); }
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
  .ov-vol { transition: none; }
}
</style>
