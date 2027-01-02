<template>
  <Transition name="sr-luxe-fade">
    <div
      v-if="visible"
      ref="rootRef"
      class="sr-luxe"
      :class="{ 'is-leaving': leaving }"
      :style="stageVars"
      @mousemove="onPointerMove"
      @mouseleave="onPointerLeave"
    >
      <!-- 远景：双层封面极光 + 巨幅水印 + 细腻暖金浮尘 -->
      <div class="sr-luxe__atmos" aria-hidden="true">
        <div class="sr-luxe__orb sr-luxe__orb--1" :style="auraStyle" />
        <div class="sr-luxe__orb sr-luxe__orb--2" :style="auraStyle" />
        <div class="sr-luxe__watermark">{{ watermark }}</div>
        <div class="sr-luxe__motes">
          <i
            v-for="(m, idx) in MOTES"
            :key="idx"
            :style="{ left: m.x, top: m.y, width: `${m.s}px`, height: `${m.s}px`, animationDuration: `${m.d}s`, animationDelay: `${m.dl}s`, '--dx': `${m.dx}px` }"
          />
        </div>
        <div class="sr-luxe__vignette" />
      </div>

      <!-- 中景与前景：全屏无框展厅舞台 -->
      <main class="sr-luxe__stage">
        <!-- 左侧：四面实体 3D 精装藏书（悬停半启透光 + 实时视差 + 丝绸书签 + 点击翻页入书） -->
        <div class="sr-luxe__pedestal" @click="enter()">
          <div class="sr-luxe__halo" aria-hidden="true" />
          <div class="sr-luxe__tilt">
            <div class="sr-luxe__rhythm">
              <div class="sr-luxe__book">
                <div class="sr-luxe__back" />
                <div class="sr-luxe__top-pages" />
                <div class="sr-luxe__right-pages" />
                <div class="sr-luxe__ribbon" aria-hidden="true" />
                <div class="sr-luxe__inner-glow" aria-hidden="true" />

                <div class="sr-luxe__leaf sr-luxe__leaf--2" aria-hidden="true" />
                <div class="sr-luxe__leaf sr-luxe__leaf--1" aria-hidden="true" />

                <div class="sr-luxe__spine">
                  <i class="sr-luxe__spine-band" />
                  <span>{{ spineTitle }}</span>
                  <i class="sr-luxe__spine-band" />
                </div>

                <div class="sr-luxe__front">
                  <div class="sr-luxe__cover" :class="{ 'has-cover': !!cover }" :style="cover ? { backgroundImage: `url(${JSON.stringify(cover)})` } : undefined">
                    <div v-if="!cover" class="sr-luxe__cloth">
                      <div class="sr-luxe__cloth-outer">
                        <div class="sr-luxe__cloth-inner">
                          <span class="sr-luxe__cloth-fmt">{{ format }}</span>
                          <strong>{{ title }}</strong>
                          <em v-if="author">{{ author }}</em>
                        </div>
                      </div>
                    </div>
                    <div class="sr-luxe__groove" aria-hidden="true" />
                    <div class="sr-luxe__glare" aria-hidden="true" />
                  </div>
                  <div class="sr-luxe__cover-in" />
                </div>
              </div>
            </div>
          </div>
          <div class="sr-luxe__shadow" aria-hidden="true" />
        </div>

        <!-- 右侧：艺术画册级排版 -->
        <section class="sr-luxe__editorial">
          <div class="sr-luxe__eyebrow">
            <span class="sr-luxe__status"><i />{{ statusLabel }}</span>
            <span v-for="item in metaLine" :key="item" class="sr-luxe__meta-item">{{ item }}</span>
          </div>

          <h1 class="sr-luxe__title">{{ title }}</h1>

          <div v-if="author || book?.rating || tags.length" class="sr-luxe__byline">
            <span v-if="author" class="sr-luxe__author">{{ author }}</span>
            <span v-if="book?.rating" class="sr-luxe__stars">{{ '★'.repeat(Math.min(5, Math.round(book.rating))) }}</span>
            <span v-for="tg in tags" :key="tg" class="sr-luxe__tag">#{{ tg }}</span>
          </div>

          <p v-if="description" class="sr-luxe__quote">{{ description }}</p>

          <div v-if="tocPreview.length" class="sr-luxe__toc">
            <div class="sr-luxe__toc-head">
              <span>{{ tx('toc', '目录') }}</span>
              <em>{{ tocCount }}</em>
            </div>
            <div class="sr-luxe__toc-grid">
              <button
                v-for="(item, idx) in tocPreview"
                :key="idx"
                type="button"
                class="sr-luxe__toc-item"
                :style="{ '--i': idx }"
                :disabled="loading"
                @click="enter(item.href)"
              >
                <i>{{ String(idx + 1).padStart(2, '0') }}</i>
                <span>{{ item.label }}</span>
              </button>
            </div>
          </div>

          <div class="sr-luxe__cta">
            <button type="button" class="sr-luxe__btn" :disabled="loading" @click="enter()">
              <span>{{ loading ? tx('loading', '加载中…') : tx('openRead', '开始阅读') }}</span>
              <MotionIcon v-if="!loading" icon="chevron-right" />
            </button>
          </div>
        </section>
      </main>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import MotionIcon from '@/components/ui/MotionIcon.vue'
import { hueOf } from '@/bookshelf/shared'

const MOTES = [
  { x: '12%', y: '72%', s: 3, d: 5.2, dl: 0.1, dx: 24 },
  { x: '22%', y: '84%', s: 2.5, d: 6.4, dl: 1.1, dx: -18 },
  { x: '31%', y: '66%', s: 4, d: 5.8, dl: 0.6, dx: 30 },
  { x: '42%', y: '88%', s: 2.5, d: 7.0, dl: 1.8, dx: -22 },
  { x: '56%', y: '76%', s: 3.5, d: 5.5, dl: 0.4, dx: 16 },
  { x: '68%', y: '82%', s: 2.5, d: 6.8, dl: 1.5, dx: -26 },
  { x: '78%', y: '70%', s: 3, d: 5.9, dl: 0.9, dx: 20 },
  { x: '86%', y: '86%', s: 3.5, d: 6.2, dl: 2.1, dx: -16 },
]

const props = withDefaults(defineProps<{
  bookInfo?: any
  fileName?: string
  loading?: boolean
  view?: any
  i18n?: any
}>(), {
  bookInfo: () => ({}),
  fileName: '',
  loading: false,
})

const emit = defineEmits<{ jump: [href: string] }>()

const rootRef = ref<HTMLElement | null>(null)
const visible = ref(true)
const leaving = ref(false)
const rx = ref(0)
const ry = ref(0)
const px = ref(0)
const py = ref(0)
const gx = ref(26)
const gy = ref(20)

let targetRx = 0, targetRy = 0, targetPx = 0, targetPy = 0, targetGx = 26, targetGy = 20
let rafId = 0
let exitTimer: ReturnType<typeof setTimeout> | undefined

const tickParallax = () => {
  const ease = 0.12
  rx.value += (targetRx - rx.value) * ease
  ry.value += (targetRy - ry.value) * ease
  px.value += (targetPx - px.value) * ease
  py.value += (targetPy - py.value) * ease
  gx.value += (targetGx - gx.value) * ease
  gy.value += (targetGy - gy.value) * ease
  const settled =
    Math.abs(targetRx - rx.value) < 0.02 &&
    Math.abs(targetRy - ry.value) < 0.02 &&
    Math.abs(targetPx - px.value) < 0.05
  rafId = settled ? 0 : requestAnimationFrame(tickParallax)
}
const wakeParallax = () => { if (!rafId) rafId = requestAnimationFrame(tickParallax) }

const tx = (key: string, fallback: string) => props.i18n?.[`overview_${key}`] || props.i18n?.[key] || fallback
const book = computed(() => props.bookInfo || {})
const epubMeta = computed(() => props.view?.book?.metadata || {})
const title = computed(() => book.value.title || epubMeta.value.title || props.fileName?.replace(/\.[^.]+$/, '') || tx('unnamedBook', '未命名书籍'))
const author = computed(() => {
  const a = book.value.author || epubMeta.value.author
  if (!a) return ''
  return typeof a === 'string' ? a : Array.isArray(a) ? a.map((x: any) => x?.name || x).filter(Boolean).join(', ') : a?.name || ''
})
const cover = computed(() => book.value.cover || '')
const format = computed(() => (book.value.format || props.fileName?.split('.').pop() || 'EPUB').toUpperCase())
const hue = computed(() => hueOf(title.value))
const spineTitle = computed(() => title.value.length > 16 ? `${title.value.slice(0, 15)}…` : title.value)
const watermark = computed(() => title.value.replace(/[《》<>[\]().,，。:：'"“”‘’\s]/g, '').slice(0, 6) || format.value)
const statusLabel = computed(() => {
  const st = book.value.status || 'unread'
  return st === 'finished' ? tx('finished', '读完') : st === 'reading' ? tx('reading', '在读') : tx('unread', '未读')
})
const description = computed(() => {
  const raw = String(book.value.meta?.description || book.value.meta?.intro || epubMeta.value.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return raw.length > 150 ? `${raw.slice(0, 150)}…` : raw
})
const tags = computed<string[]>(() => Array.isArray(book.value.tags) ? book.value.tags.filter(Boolean).slice(0, 4) : [])

const tocList = computed(() => {
  const raw = props.view?.book?.toc
  if (!Array.isArray(raw)) return []
  return raw.map((it: any) => ({ label: String(it?.label || it?.title || '').trim(), href: it?.href || '' })).filter((it: any) => it.label)
})
const tocCount = computed(() => tocList.value.length)
const tocPreview = computed(() => tocList.value.slice(0, 4))

const formatSize = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : ''
const formatDate = (ts: number) => {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
}

const metaLine = computed(() => {
  const list: string[] = [format.value]
  const size = formatSize(Number(book.value.size || 0))
  if (size) list.push(size)
  if (tocCount.value) list.push(`${tocCount.value} ${tx('chapters', '章')}`)
  const pub = book.value.meta?.publisher || epubMeta.value.publisher
  const pubText = typeof pub === 'string' ? pub : pub?.name || ''
  if (pubText) list.push(pubText)
  const added = formatDate(Number(book.value.added || 0))
  if (added) list.push(added)
  return list.slice(0, 5)
})

const stageVars = computed<Record<string, string>>(() => ({
  '--lx-hue': String(hue.value),
  '--lx-rx': `${rx.value.toFixed(2)}deg`,
  '--lx-ry': `${ry.value.toFixed(2)}deg`,
  '--lx-px': `${px.value.toFixed(1)}px`,
  '--lx-py': `${py.value.toFixed(1)}px`,
  '--lx-gx': `${gx.value.toFixed(1)}%`,
  '--lx-gy': `${gy.value.toFixed(1)}%`,
}))

const auraStyle = computed(() => cover.value ? { backgroundImage: `url(${JSON.stringify(cover.value)})` } : undefined)

const onPointerMove = (e: MouseEvent) => {
  const rect = rootRef.value?.getBoundingClientRect()
  if (!rect || !rect.width || !rect.height) return
  const nx = (e.clientX - rect.left) / rect.width - 0.5
  const ny = (e.clientY - rect.top) / rect.height - 0.5
  targetRy = nx * 20
  targetRx = -ny * 14
  targetPx = -nx * 28
  targetPy = -ny * 18
  targetGx = 50 + nx * 76
  targetGy = 50 + ny * 76
  wakeParallax()
}

const onPointerLeave = () => {
  targetRx = 0; targetRy = 0; targetPx = 0; targetPy = 0; targetGx = 26; targetGy = 20
  wakeParallax()
}

const dismiss = () => {
  if (!visible.value || leaving.value) return
  leaving.value = true
  exitTimer = setTimeout(() => { visible.value = false }, 580)
}

const enter = (href?: string) => {
  if (props.loading) return
  if (href) emit('jump', href)
  dismiss()
}

const onKeydown = (e: KeyboardEvent) => {
  if (!visible.value || props.loading) return
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
    e.preventDefault()
    e.stopPropagation()
    enter()
  }
}

const cleanup = () => {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
  clearTimeout(exitTimer)
  window.removeEventListener('keydown', onKeydown, true)
}

onMounted(() => window.addEventListener('keydown', onKeydown, true))
onBeforeUnmount(cleanup)
defineExpose({ dismiss, cleanup, isVisible: () => visible.value })
</script>

<style scoped lang="scss">
.sr-luxe {
  --lx-accent: hsl(var(--lx-hue, 215) 58% 52%);
  --lx-gold: color-mix(in srgb, var(--lx-accent) 45%, #e2b45a);
  --lx-ink: var(--b3-theme-on-background);
  --lx-sub: var(--b3-theme-on-surface-light);
  position: absolute;
  inset: 0;
  z-index: 15;
  display: grid;
  place-items: center;
  padding: clamp(20px, 4vw, 56px);
  box-sizing: border-box;
  overflow: hidden;
  background: var(--b3-theme-background);
  color: var(--lx-ink);
  user-select: none;
  transition: opacity .52s ease;

  &.is-leaving {
    opacity: 0;
    pointer-events: none;

    .sr-luxe__stage {
      transform: scale(1.08);
      opacity: 0;
    }

    .sr-luxe__book {
      transform: rotateX(4deg) rotateY(-4deg) translateX(34px) scale(1.08);
    }

    .sr-luxe__front {
      transform: translateZ(15px) rotateY(-146deg);
    }

    .sr-luxe__leaf--1 {
      transform: translateZ(11px) rotateY(-128deg);
    }

    .sr-luxe__leaf--2 {
      transform: translateZ(7px) rotateY(-108deg);
    }

    .sr-luxe__inner-glow {
      opacity: .95;
    }
  }
}

/* ===== 远景光影舞台 ===== */
.sr-luxe__atmos {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.sr-luxe__orb {
  position: absolute;
  border-radius: 50%;
  background-position: center;
  background-size: cover;
  background-color: var(--lx-accent);
  filter: blur(96px) saturate(1.55);

  &--1 {
    width: 68vmax;
    height: 68vmax;
    top: -26vmax;
    left: -12vmax;
    opacity: .22;
    animation: lx-drift-a 15s ease-in-out infinite alternate;
  }

  &--2 {
    width: 62vmax;
    height: 62vmax;
    right: -18vmax;
    bottom: -26vmax;
    opacity: .15;
    animation: lx-drift-b 18s ease-in-out infinite alternate;
  }
}

/* 巨幅背景水印（反向深度视差） */
.sr-luxe__watermark {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate3d(calc(-50% + var(--lx-px, 0px)), calc(-50% + var(--lx-py, 0px)), 0);
  font-family: 'Songti SC', 'Noto Serif SC', Georgia, serif;
  font-size: clamp(120px, 22vw, 280px);
  font-weight: 700;
  letter-spacing: .12em;
  white-space: nowrap;
  color: var(--lx-ink);
  opacity: .03;
  line-height: 1;
}

/* 暖金浮尘 */
.sr-luxe__motes i {
  position: absolute;
  border-radius: 50%;
  background: radial-gradient(circle, #fff8dc, var(--lx-gold));
  box-shadow: 0 0 10px var(--lx-gold);
  opacity: 0;
  animation: lx-mote linear infinite;
}

.sr-luxe__vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(78% 76% at 50% 48%, transparent 34%, color-mix(in srgb, var(--b3-theme-background) 80%, transparent) 100%);
}

/* ===== 展厅主舞台 ===== */
.sr-luxe__stage {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: minmax(240px, .92fr) minmax(0, 1.08fr);
  align-items: center;
  gap: clamp(32px, 6.5vw, 92px);
  width: min(1040px, 100%);
  max-height: 100%;
  transition: transform .56s cubic-bezier(.22, 1, .36, 1), opacity .46s ease;
}

/* ===== 左侧：四面实体 3D 精装藏书 ===== */
.sr-luxe__pedestal {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  perspective: 1700px;
  cursor: pointer;

  /* 悬停时：封面轻启一条暖光缝，邀请读者翻开 */
  &:hover {
    .sr-luxe__book {
      transform: rotateX(5deg) rotateY(-15deg) translateY(-8px) scale(1.035);
    }

    .sr-luxe__front {
      transform: translateZ(15px) rotateY(-20deg);
    }

    .sr-luxe__leaf--1 {
      transform: translateZ(11px) rotateY(-7deg);
    }

    .sr-luxe__inner-glow {
      opacity: .72;
    }

    .sr-luxe__halo {
      opacity: .52;
      transform: scale(1.12);
    }
  }
}

.sr-luxe__halo {
  position: absolute;
  width: clamp(220px, 28vw, 340px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--lx-gold) 36%, var(--lx-accent)), transparent 68%);
  filter: blur(42px);
  opacity: .28;
  transition: opacity .5s ease, transform .5s ease;
  pointer-events: none;
}

.sr-luxe__tilt {
  transform-style: preserve-3d;
  transform: rotateX(var(--lx-rx, 0deg)) rotateY(var(--lx-ry, 0deg));
}

.sr-luxe__rhythm {
  transform-style: preserve-3d;
  animation: lx-book-in .95s cubic-bezier(.16, 1, .3, 1) both, lx-rhythm 4.2s ease-in-out 1s infinite;
}

.sr-luxe__book {
  --bw: clamp(190px, min(25vw, 38vh), 282px);
  --bh: calc(var(--bw) * 1.46);
  --bd: 30px;
  position: relative;
  width: var(--bw);
  height: var(--bh);
  transform-style: preserve-3d;
  transform: rotateX(8deg) rotateY(-25deg) rotateZ(-1deg);
  transition: transform .48s cubic-bezier(.22, 1, .36, 1);
}

.sr-luxe__back,
.sr-luxe__front,
.sr-luxe__leaf {
  position: absolute;
  inset: 0;
  border-radius: 3px 10px 10px 3px;
}

.sr-luxe__back {
  background: linear-gradient(150deg, hsl(var(--lx-hue, 215) 30% 20%), #0b1120);
  transform: translateZ(-15px);
  box-shadow: -22px 30px 60px rgba(0, 0, 0, .42);
}

/* 顶面与右侧真实纸页叠层切口 */
.sr-luxe__top-pages {
  position: absolute;
  top: 0;
  left: 4px;
  right: 4px;
  height: 28px;
  transform-origin: top center;
  transform: translateZ(14px) rotateX(-90deg);
  background:
    repeating-linear-gradient(180deg, #eae0cd 0 1px, #fcf8f0 1px 3px),
    linear-gradient(90deg, #dfd4be, #faf5ea 18%, #f2e9d6);
}

.sr-luxe__right-pages {
  position: absolute;
  top: 5px;
  bottom: 5px;
  right: 0;
  width: 28px;
  transform-origin: right center;
  transform: translateZ(14px) rotateY(90deg);
  background:
    repeating-linear-gradient(90deg, #e7dcc7 0 1px, #fdfaf3 1px 3px),
    linear-gradient(180deg, #e2d6be, #faf5ea 22%, #f1e7d3 85%, #d6c8ad);
  box-shadow: inset 0 0 10px rgba(0, 0, 0, .16);
}

/* 垂落丝绸书签带 */
.sr-luxe__ribbon {
  position: absolute;
  right: 30px;
  bottom: -34px;
  width: 13px;
  height: 44px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--lx-gold) 78%, #8b2635), var(--lx-gold));
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%);
  transform-origin: top center;
  transform: translateZ(3px) rotate(-2deg);
  box-shadow: 0 6px 12px rgba(0, 0, 0, .24);
  animation: lx-ribbon 3.4s ease-in-out infinite alternate;
}

/* 书缝暖光（悬停微启 / 点击翻开时透出） */
.sr-luxe__inner-glow {
  position: absolute;
  inset: 8px;
  border-radius: 6px;
  background: radial-gradient(circle at 22% 50%, color-mix(in srgb, #ffe7a8 78%, var(--lx-gold)), transparent 74%);
  transform: translateZ(5px);
  opacity: 0;
  transition: opacity .48s ease;
}

/* 可翻动内页 */
.sr-luxe__leaf {
  inset: 5px 4px 5px 2px;
  transform-origin: left center;
  background:
    repeating-linear-gradient(180deg, transparent 0 14px, rgba(110, 92, 70, .06) 14px 15px),
    linear-gradient(90deg, #eadfc9, #faf5ea 18%, #fffdf8);
  box-shadow: 0 2px 10px rgba(0, 0, 0, .14);
  transition: transform .54s cubic-bezier(.32, .08, .22, 1);

  &--1 { transform: translateZ(11px) rotateY(0deg); transition-delay: .04s; }
  &--2 { transform: translateZ(7px) rotateY(0deg); transition-delay: .09s; }
}

/* 精装立体书脊 + 烫金装饰横线 */
.sr-luxe__spine {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: var(--bd);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 18px 0;
  box-sizing: border-box;
  border-radius: 3px 0 0 3px;
  background: linear-gradient(90deg, hsl(var(--lx-hue, 215) 34% 14%), hsl(var(--lx-hue, 215) 40% 30%) 44%, hsl(var(--lx-hue, 215) 34% 16%));
  transform-origin: left center;
  transform: translateZ(-15px) rotateY(-90deg);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .12);

  span {
    writing-mode: vertical-rl;
    color: rgba(255, 248, 232, .8);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: .18em;
    max-height: 70%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.sr-luxe__spine-band {
  width: 68%;
  height: 1.5px;
  background: linear-gradient(90deg, transparent, rgba(255, 232, 184, .65), transparent);
}

/* 前封面 */
.sr-luxe__front {
  transform-origin: left center;
  transform-style: preserve-3d;
  transform: translateZ(15px) rotateY(0deg);
  transition: transform .52s cubic-bezier(.3, .08, .2, 1);
}

.sr-luxe__cover,
.sr-luxe__cover-in {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  backface-visibility: hidden;
  overflow: hidden;
}

.sr-luxe__cover {
  background:
    radial-gradient(120% 90% at 18% 12%, rgba(255, 255, 255, .18), transparent 55%),
    linear-gradient(148deg, hsl(var(--lx-hue, 215) 44% 38%), hsl(var(--lx-hue, 215) 40% 23%) 58%, hsl(var(--lx-hue, 215) 46% 14%));
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, .26),
    0 26px 52px -12px rgba(0, 0, 0, .4);

  &.has-cover {
    background-position: center;
    background-size: cover;
  }
}

.sr-luxe__cover-in {
  background: linear-gradient(90deg, #f3ebdc, #e5dac3);
  transform: rotateY(180deg);
  box-shadow: inset -10px 0 22px rgba(0, 0, 0, .14);
}

/* 典藏双线框布面（无封面时） */
.sr-luxe__cloth {
  position: absolute;
  inset: 0;
  padding: 16px 16px 16px 26px;
  display: flex;
  background-image:
    repeating-linear-gradient(90deg, rgba(255, 255, 255, .035) 0 1px, transparent 1px 4px),
    repeating-linear-gradient(0deg, rgba(0, 0, 0, .05) 0 1px, transparent 1px 4px);
}

.sr-luxe__cloth-outer {
  flex: 1;
  padding: 4px;
  border: 1px solid rgba(255, 234, 188, .42);
  border-radius: 3px;
  display: flex;
}

.sr-luxe__cloth-inner {
  flex: 1;
  padding: 14px 12px;
  border: 1px solid rgba(255, 234, 188, .22);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: rgba(255, 250, 240, .95);

  strong {
    font-family: 'Songti SC', 'Noto Serif SC', Georgia, serif;
    font-size: clamp(17px, 2.2vw, 23px);
    font-weight: 600;
    line-height: 1.38;
    letter-spacing: .06em;
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
  }

  em {
    font-style: normal;
    font-size: 11px;
    opacity: .74;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.sr-luxe__cloth-fmt {
  font-size: 9.5px;
  letter-spacing: .24em;
  opacity: .68;
}

/* 书脊压槽 + 动态全息镜面反光 */
.sr-luxe__groove {
  position: absolute;
  inset: 0 auto 0 0;
  width: 20px;
  background: linear-gradient(90deg, rgba(0, 0, 0, .38) 0%, rgba(255, 255, 255, .26) 24%, rgba(0, 0, 0, .3) 54%, rgba(255, 255, 255, .14) 74%, transparent 100%);
  mix-blend-mode: overlay;
  pointer-events: none;
}

.sr-luxe__glare {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle at var(--lx-gx, 26%) var(--lx-gy, 20%), rgba(255, 252, 240, .42), rgba(255, 232, 185, .12) 28%, transparent 58%);
  mix-blend-mode: soft-light;
  pointer-events: none;

  &::after {
    content: '';
    position: absolute;
    inset: -32%;
    background: linear-gradient(112deg, transparent 36%, rgba(255, 255, 255, .56) 49%, transparent 62%);
    transform: translateX(-95%);
    animation: lx-sweep 1.6s cubic-bezier(.22, 1, .36, 1) .32s both;
  }
}

.sr-luxe__shadow {
  width: clamp(160px, 21vw, 240px);
  height: 24px;
  margin-top: 34px;
  border-radius: 50%;
  background: radial-gradient(closest-side, rgba(0, 0, 0, .36), transparent);
  filter: blur(11px);
  animation: lx-shadow 4.2s ease-in-out 1s infinite;
}

/* ===== 右侧：艺术画册级排版 ===== */
.sr-luxe__editorial {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(11px, 1.9vh, 18px);
}

.sr-luxe__eyebrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--lx-sub);
  animation: lx-up .56s cubic-bezier(.16, 1, .3, 1) .12s both;
}

.sr-luxe__status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 23px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--b3-theme-primary) 26%, transparent);
  background: color-mix(in srgb, var(--b3-theme-primary) 11%, transparent);
  color: var(--b3-theme-primary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .04em;

  i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 8px currentColor;
    animation: lx-pulse 2.2s ease-in-out infinite;
  }
}

.sr-luxe__meta-item {
  &::before { content: '·'; margin-right: 8px; opacity: .4; }
  &:first-of-type::before { display: none; }
}

.sr-luxe__title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', Georgia, serif;
  font-size: clamp(26px, 3.6vw, 44px);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: .02em;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  animation: lx-up .62s cubic-bezier(.16, 1, .3, 1) .18s both;
}

.sr-luxe__byline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  margin-top: -4px;
  animation: lx-up .58s cubic-bezier(.16, 1, .3, 1) .24s both;
}

.sr-luxe__author {
  font-size: 15px;
  font-weight: 500;
  color: var(--lx-sub);
}

.sr-luxe__stars {
  font-size: 12.5px;
  letter-spacing: 1.5px;
  color: #e5a93c;
}

.sr-luxe__tag {
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--lx-ink) 12%, transparent);
  background: color-mix(in srgb, var(--b3-theme-surface) 58%, transparent);
  backdrop-filter: blur(8px);
  color: var(--lx-sub);
  font-size: 11px;
  line-height: 20px;
}

.sr-luxe__quote {
  margin: 0;
  padding-left: 15px;
  border-left: 2px solid color-mix(in srgb, var(--lx-gold) 75%, var(--b3-theme-primary));
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--lx-sub);
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  animation: lx-up .6s cubic-bezier(.16, 1, .3, 1) .3s both;
}

.sr-luxe__toc {
  padding: 13px 15px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--lx-ink) 9%, transparent);
  background: color-mix(in srgb, var(--b3-theme-surface) 64%, transparent);
  backdrop-filter: blur(14px);
  box-shadow: 0 10px 30px -18px rgba(0, 0, 0, .2);
  animation: lx-up .62s cubic-bezier(.16, 1, .3, 1) .36s both;
}

.sr-luxe__toc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 7px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .1em;
  color: var(--lx-sub);

  em { font-style: normal; font-variant-numeric: tabular-nums; opacity: .75; }
}

.sr-luxe__toc-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px 12px;
}

.sr-luxe__toc-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--lx-ink);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  animation: lx-up .48s cubic-bezier(.16, 1, .3, 1) calc(.4s + var(--i, 0) * .05s) both;
  transition: background .18s, color .18s, transform .18s;

  &::before {
    content: '';
    position: absolute;
    left: 2px;
    top: 25%;
    bottom: 25%;
    width: 2px;
    border-radius: 2px;
    background: var(--b3-theme-primary);
    opacity: 0;
    transform: scaleY(.3);
    transition: opacity .18s, transform .18s;
  }

  &:hover:not(:disabled) {
    background: color-mix(in srgb, var(--b3-theme-primary) 11%, transparent);
    color: var(--b3-theme-primary);
    transform: translateX(3px);

    &::before { opacity: 1; transform: scaleY(1); }
  }

  i {
    flex: 0 0 auto;
    font-style: normal;
    font-size: 10.5px;
    color: var(--lx-sub);
    font-variant-numeric: tabular-nums;
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.sr-luxe__cta {
  display: flex;
  align-items: center;
  padding-top: 6px;
  animation: lx-up .62s cubic-bezier(.16, 1, .3, 1) .44s both;
}

.sr-luxe__btn {
  appearance: none;
  -webkit-appearance: none;
  outline: none;
  isolation: isolate;
  position: relative;
  overflow: hidden;
  height: 42px;
  padding: 0 28px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, var(--b3-theme-primary), color-mix(in srgb, var(--b3-theme-primary) 72%, var(--lx-accent)));
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: .05em;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, .28),
    0 8px 20px -8px color-mix(in srgb, var(--b3-theme-primary) 70%, transparent);
  transition: transform .22s cubic-bezier(.22, 1, .36, 1), box-shadow .22s, opacity .15s;

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: linear-gradient(110deg, transparent 34%, rgba(255, 255, 255, .36) 50%, transparent 66%);
    transform: translateX(-130%);
    animation: lx-btn-shine 3.6s ease-in-out 1.2s infinite;
    pointer-events: none;
  }

  svg { width: 15px; height: 15px; transition: transform .2s; }
  &:hover:not(:disabled) { transform: translateY(-2px); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .38), 0 12px 26px -8px color-mix(in srgb, var(--b3-theme-primary) 82%, transparent); }
  &:hover:not(:disabled) svg { transform: translateX(3px); }
  &:active:not(:disabled) { transform: translateY(0) scale(.98); }
  &:disabled { opacity: .6; cursor: default; }
}

.sr-luxe-fade-leave-active { transition: opacity .44s ease; }
.sr-luxe-fade-leave-to { opacity: 0; }

@media (max-width: 720px) {
  .sr-luxe__stage { grid-template-columns: 1fr; gap: 20px; text-align: center; }
  .sr-luxe__book { --bw: clamp(134px, 24vh, 178px); }
  .sr-luxe__shadow { margin-top: 20px; }
  .sr-luxe__eyebrow, .sr-luxe__byline, .sr-luxe__cta { justify-content: center; }
  .sr-luxe__quote { border-left: 0; padding-left: 0; }
  .sr-luxe__toc-grid { grid-template-columns: 1fr; }
}

@keyframes lx-book-in {
  from { opacity: 0; transform: translate3d(-26px, 38px, -70px) scale(.86); }
  to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}

@keyframes lx-rhythm {
  0%, 100% { transform: translate3d(0, 0, 0) rotateZ(0deg); }
  35% { transform: translate3d(-4px, -12px, 8px) rotateZ(-1.1deg); }
  70% { transform: translate3d(2px, -5px, 2px) rotateZ(.9deg); }
}

@keyframes lx-shadow {
  0%, 100% { transform: scale(1); opacity: .95; }
  35% { transform: scale(.8); opacity: .52; }
  70% { transform: scale(.92); opacity: .78; }
}

@keyframes lx-ribbon {
  from { transform: translateZ(3px) rotate(-4deg); }
  to { transform: translateZ(3px) rotate(4deg); }
}

@keyframes lx-mote {
  0% { opacity: 0; transform: translate3d(0, 14px, 0) scale(.5); }
  25% { opacity: .82; }
  80% { opacity: .35; }
  100% { opacity: 0; transform: translate3d(var(--dx, 18px), -160px, 0) scale(1.1); }
}

@keyframes lx-up {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes lx-sweep {
  0% { opacity: 0; transform: translateX(-95%); }
  38% { opacity: .96; }
  100% { opacity: 0; transform: translateX(105%); }
}

@keyframes lx-btn-shine {
  0%, 66% { transform: translateX(-130%); }
  100% { transform: translateX(130%); }
}

@keyframes lx-drift-a {
  from { transform: translate(0, 0) scale(1); }
  to { transform: translate(6vmax, 4vmax) scale(1.12); }
}

@keyframes lx-drift-b {
  from { transform: translate(0, 0) scale(1.06); }
  to { transform: translate(-5vmax, -4vmax) scale(.96); }
}

@keyframes lx-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: .42; transform: scale(.76); }
}

@media (prefers-reduced-motion: reduce) {
  .sr-luxe, .sr-luxe * { animation: none !important; transition-duration: .01ms !important; }
}
</style>
