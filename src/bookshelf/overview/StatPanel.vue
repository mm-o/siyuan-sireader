<template>
  <div class="ov-stat">
    <!-- 收起态 -->
    <div class="ov-statbar">
      <div class="ov-kpi"><span class="ov-k">{{ t('today', '今日') }}</span><b>{{ todayStat.text }}<em>{{ todayStat.unit }}</em></b></div>
      <div class="ov-kpi"><span class="ov-k">{{ t('week', '本周') }}</span><b>{{ weekStat.text }}<em>{{ weekStat.unit }}</em></b></div>
      <div class="ov-kpi"><span class="ov-k">{{ t('streak', '连续') }}</span><b>{{ streak }}<em>{{ t('dayUnit', '天') }}</em></b></div>
      <div class="ov-kpi"><span class="ov-k">{{ t('readingCount', '在读') }}</span><b>{{ byStatus.reading }}<em>{{ t('bookUnit', '本') }}</em></b></div>
      <div v-if="irStats.total" class="ov-kpi"><span class="ov-k">{{ t('irRoam', '漫游') }}</span><b>{{ irStats.due }}<em>/{{ irStats.total }}</em></b></div>
      <div class="ov-kpi is-muted"><span class="ov-k">{{ t('accumulated', '累计') }}</span><b>{{ totalStat.text }}<em>{{ totalStat.unit }}</em></b></div>

      <div class="ov-mini" :title="t('stats', '统计')">
        <i v-for="(d, i) in miniCalendar" :key="i" :data-level="d.level" />
      </div>

      <button class="ov-toggle" type="button" :class="{ 'is-open': open }" @click="emit('update:open', !open)">
        {{ t('stats', '统计') }}
        <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
    </div>

    <!-- 展开（首次展开后再挂载，避免收起态渲染 400+ 节点） -->
    <div class="ov-drawer" :class="{ 'is-open': open }">
      <template v-if="drawerMounted">
      <!-- 本地 -->
      <section class="ov-sec">
        <header class="ov-sec-head">
          <b>{{ t('sectionLocal', '本地') }}</b>
          <span>{{ total }} {{ t('bookUnit', '本') }} · {{ byStatus.reading }} {{ t('inReading', '在读') }} · {{ byStatus.finished }} {{ t('finishedSuffix', '读完') }}</span>
        </header>

        <div class="ov-grid">
          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('monthlyReading', '月度阅读') }}</b><span>{{ year }} · {{ activeDays }} {{ t('dayUnit', '天') }}</span></header>
            <div class="ov-fill">
              <div class="ov-area">
                <svg viewBox="0 0 300 100" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="ovm-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stop-color="var(--b3-theme-primary)" stop-opacity=".28" />
                      <stop offset="1" stop-color="var(--b3-theme-primary)" stop-opacity="0" />
                    </linearGradient>
                  </defs>
                  <path :d="areaPath" fill="url(#ovm-fill)" />
                  <path :d="linePath" fill="none" stroke="var(--b3-theme-primary)" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
                </svg>
                <div class="ov-area-labels">
                  <span v-for="m in months" :key="m.month" :class="{ 'is-current': m.current }">{{ m.month }}</span>
                </div>
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('bookDistribution', '书籍分布') }}</b><span>{{ total }} {{ t('bookUnit', '本') }}</span></header>
            <div class="ov-fill">
              <div class="ov-dots">
                <i v-for="(s, i) in dots" :key="i" :class="`is-${s}`" />
              </div>
              <div class="ov-legend ov-legend-row">
                <span><i style="background:var(--ov-track)" />{{ t('unread', '未读') }} {{ byStatus.unread }}</span>
                <span><i style="background:var(--b3-theme-primary)" />{{ t('reading', '在读') }} {{ byStatus.reading }}</span>
                <span><i style="background:var(--ov-ok)" />{{ t('finished', '读完') }} {{ byStatus.finished }}</span>
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('format', '格式') }}</b><span>{{ formats.length }}</span></header>
            <div class="ov-fill ov-col-center">
              <svg class="ov-gauge" viewBox="0 0 100 58">
                <path v-for="a in fmtArcs" :key="a.format" :d="a.d" fill="none" :stroke="a.color" stroke-width="9" />
                <text x="50" y="46" text-anchor="middle" class="ov-gauge-num">{{ total }}</text>
              </svg>
              <div class="ov-legend ov-legend-row">
                <span v-for="f in formats" :key="f.format"><i :style="{ background: f.color }" />{{ f.label }} {{ f.count }}</span>
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('calendarTitle', '阅读日历') }}</b><span>{{ activeDays }} {{ t('dayRecordSuffix', '天有记录') }}</span></header>
            <div class="ov-fill ov-cal-wrap">
              <div class="ov-cal">
                <i v-for="(d, i) in calFirst" :key="`a${i}`" :data-level="d.level" :title="d.tip" />
              </div>
              <div class="ov-cal">
                <i v-for="(d, i) in calSecond" :key="`b${i}`" :data-level="d.level" :title="d.tip" />
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('ratingLabel', '评分') }}</b><span>{{ ratedCount }} {{ t('bookUnit', '本') }}</span></header>
            <div class="ov-fill ov-col-center">
              <div v-for="r in ratings" :key="r.rating" class="ov-r">
                <em>{{ '★'.repeat(r.rating) }}</em>
                <div class="ov-track"><i :style="{ width: `${r.percent}%` }" class="is-star" /></div>
                <b>{{ r.count }}</b>
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('topTimeTitle', '时长排行') }}</b><span>Top 5</span></header>
            <div class="ov-fill ov-col-center">
              <div v-for="bk in topBooks" :key="bk.url" class="ov-r is-clickable" :title="bk.title" @click="emit('open', bk)">
                <em class="ov-r-name">{{ shortTitle(bk.title, 12) }}</em>
                <div class="ov-track"><i :style="{ width: `${timePercent(bk)}%` }" /></div>
                <b>{{ shortTime(bk.time || 0) }}</b>
              </div>
              <span v-if="!topBooks.length" class="ov-muted">{{ t('noData', '暂无数据') }}</span>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('irTitle', '渐进漫游') }}</b><span>{{ irStats.due }} {{ t('irDueShort', '待') }} · {{ irStats.today }} {{ t('today', '今日') }} · {{ irStats.roams }} {{ t('irTimesUnit', '次') }}</span></header>
            <div class="ov-fill ov-col-center">
              <div v-for="item in irStats.top" :key="item.book.url" class="ov-r is-clickable" :title="item.book.title" @click="emit('open', item.book)">
                <em class="ov-r-name">{{ shortTitle(item.book.title, 11) }}</em>
                <div class="ov-track"><i :style="{ width: `${item.priority}%` }" /></div>
                <b>{{ item.due ? t('irDueShort', '待') : `${item.days}d` }}</b>
              </div>
              <span v-if="!irStats.top.length" class="ov-muted">{{ t('irEmptyShort', '暂未加入漫游队列') }}</span>
            </div>
          </article>
        </div>
      </section>

      <!-- 微信 -->
      <section v-if="props.weread" class="ov-sec">
        <header class="ov-sec-head">
          <b>{{ t('sectionWeread', '微信读书') }}</b>
          <span>{{ (props.weread?.shelf || 0) > 0 ? `${t('cloudSuffix', '云端')} ${props.weread?.shelf} ${t('bookUnit', '本')}` : t('notConnected', '未连接') }}</span>
          <span class="ov-sp" />
          <button class="ov-wr-btn" type="button" @click="openWeread">
            {{ (props.weread?.shelf || 0) > 0 ? t('openCloudShelf', '打开云端书架') : t('connectWeread', '去连接微信读书') }}
          </button>
        </header>

        <div class="ov-grid">
          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('cloudOverview', '云端概况') }}</b><span>{{ t('finishedRate', '读完率') }} {{ finishedRate }}%</span></header>
            <div class="ov-fill ov-row-center">
              <div class="ov-donut is-sm" :style="{ background: wrRing }"><b>{{ finishedRate }}<em>%</em></b></div>
              <div class="ov-legend">
                <span>{{ t('bookshelfLabel', '书架') }} <b>{{ props.weread?.shelf || 0 }}</b></span>
                <span>{{ t('groups', '分组') }} <b>{{ props.weread?.archive || 0 }}</b></span>
                <span>{{ t('notesLabel', '笔记') }} <b>{{ props.weread?.notes || 0 }}</b></span>
                <span>{{ t('daysLabel', '天数') }} <b>{{ props.weread?.readDays || 0 }}</b></span>
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('timeDistribution', '时长分布') }}</b><span>{{ t('fullYear', '全年') }} / {{ t('thisMonth', '本月') }} / {{ t('thisWeek', '本周') }}</span></header>
            <div class="ov-fill ov-bars">
              <div v-for="b in wrBars" :key="b.label" class="ov-bar">
                <i :style="{ height: `${b.h}%` }" />
                <span>{{ b.label }}</span>
                <em>{{ shortTime(b.seconds) }}</em>
              </div>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('categoryPrefer', '分类偏好') }}</b><span>{{ t('sortTime', '阅读时长') }}</span></header>
            <div class="ov-fill ov-col-center">
              <div v-for="(c, i) in (props.weread?.categories || [])" :key="i" class="ov-r" :title="c.name">
                <em class="ov-r-name">{{ c.name }}</em>
                <div class="ov-track"><i :style="{ width: `${catPercent(c.seconds)}%` }" /></div>
                <b>{{ shortTime(c.seconds) }}</b>
              </div>
              <span v-if="!(props.weread?.categories || []).length" class="ov-muted">{{ t('noData', '暂无数据') }}</span>
            </div>
          </article>

          <article class="ov-card">
            <header class="ov-ph"><b>{{ t('longestRead', '读得最久') }}</b><span>Top 5</span></header>
            <div class="ov-fill ov-col-center">
              <div v-for="(bk, i) in (props.weread?.longest || [])" :key="i" class="ov-r" :title="bk.name">
                <em class="ov-r-name">{{ shortTitle(bk.name, 10) }}</em>
                <div class="ov-track"><i :style="{ width: `${longestPercent(bk.seconds)}%` }" /></div>
                <b>{{ shortTime(bk.seconds) }}</b>
              </div>
              <span v-if="!(props.weread?.longest || []).length" class="ov-muted">{{ t('noData', '暂无数据') }}</span>
            </div>
          </article>
        </div>
      </section>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Book } from '@/bookshelf/bookshelf'
import { pad } from '@/bookshelf/shared'
import { countIRDue, countIRToday, getIRQueue } from '@/core/incrementalReading'

export interface StatsPayload {
  total: number
  byStatus: Record<string, number>
  byFormat: Record<string, number>
  byRating: Record<string, number>
}

const props = defineProps<{
  open?: boolean
  i18n?: any
  stats: StatsPayload
  books?: Book[]
  daily: Record<string, { total: number; books: Array<{ url: string; duration: number }> }>
  todaySeconds: number
  weekSeconds: number
  totalSeconds: number
  streak: number
  topBooks: Book[]
  weread?: {
    shelf: number; albums: number; archive: number; notes: number
    readTime: number; readDays: number; monthTime: number; weekTime: number
    readBooks: number; finishedBooks: number
    categories: Array<{ name: string; books: number; seconds: number }>
    longest: Array<{ name: string; seconds: number }>
  }
}>()

const emit = defineEmits<{ 'update:open': [value: boolean]; open: [book: Book] }>()

const drawerMounted = ref(!!props.open)
watch(() => props.open, v => { if (v) drawerMounted.value = true })

/** 复用项目 i18n：缺失时回退中文 */
const t = (key: string, fallback: string) => props.i18n?.['overview_' + key] || props.i18n?.[key] || fallback

const WEEKS = 52
const DAY_MS = 86400000
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const byStatus = computed(() => ({
  unread: props.stats.byStatus?.unread || 0,
  reading: props.stats.byStatus?.reading || 0,
  finished: props.stats.byStatus?.finished || 0,
}))
const total = computed(() => props.stats.total || 0)
const irStats = computed(() => {
  const list = props.books || []
  const now = Date.now()
  const queue = getIRQueue(list).slice().sort((a, b) => (b.ir?.priority || 0) - (a.ir?.priority || 0))
  const roams = list.reduce((sum, b) => sum + (Number(b.ir?.roamCount) || 0), 0)
  const top = queue.slice(0, 5).map(book => {
    const priority = Math.max(1, Math.min(100, Number(book.ir?.priority) || 50))
    const nextAt = Number(book.ir?.nextReviewAt) || 0
    const due = nextAt <= now
    const days = Math.max(1, Math.ceil((nextAt - now) / DAY_MS))
    return { book, priority, due, days }
  })
  return { total: queue.length, due: countIRDue(list, now), today: countIRToday(list, now), roams, top }
})
const year = computed(() => new Date().getFullYear())

const shortNum = (sec: number) => {
  const m = Math.floor(sec / 60)
  return m < 60
    ? { text: String(m), unit: t('minuteUnit', '分钟') }
    : { text: String(Math.floor(m / 60)), unit: t('hourUnit', '小时') }
}
const todayStat = computed(() => shortNum(props.todaySeconds))
const weekStat = computed(() => shortNum(props.weekSeconds))
const totalStat = computed(() => shortNum(props.totalSeconds))

const levelOf = (sec: number) => {
  const m = Math.floor(sec / 60)
  return m <= 0 ? 0 : m < 5 ? 1 : m < 15 ? 2 : m < 30 ? 3 : 4
}

const months = computed(() => {
  const now = new Date()
  const yPrefix = `${now.getFullYear()}-`
  const totals = new Array<number>(12).fill(0)
  for (const [k, v] of Object.entries(props.daily)) {
    if (!k.startsWith(yPrefix)) continue
    const m = Number(k.slice(5, 7))
    if (m >= 1 && m <= 12) totals[m - 1] += v.total || 0
  }
  const max = Math.max(60, ...totals)
  const curMonth = now.getMonth() + 1
  return totals.map((sec, i) => ({ month: i + 1, h: Math.max(2, Math.round((sec / max) * 100)), current: i + 1 === curMonth }))
})

const points = computed(() => {
  const list = months.value
  const W = 300, H = 100, PAD = 10
  const max = Math.max(...list.map(m => m.h), 1)
  return list.map((m, i) => ({ x: (i / Math.max(1, list.length - 1)) * W, y: H - PAD - (m.h / max) * (H - PAD * 2) }))
})
const linePath = computed(() => points.value.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
const areaPath = computed(() => `${linePath.value} L300,100 L0,100 Z`)

const dots = computed(() => {
  const out: Array<'unread' | 'reading' | 'finished'> = []
  const s = byStatus.value
  for (let i = 0; i < s.reading; i++) out.push('reading')
  for (let i = 0; i < s.finished; i++) out.push('finished')
  for (let i = 0; i < s.unread; i++) out.push('unread')
  return out
})

const polar = (deg: number, r: number) => {
  const a = ((180 - deg) * Math.PI) / 180
  return { x: 50 + r * Math.cos(a), y: 50 - r * Math.sin(a) }
}
const fmtArcs = computed(() => {
  const list = formats.value
  const sum = list.reduce((s, f) => s + f.count, 0) || 1
  let acc = 0
  return list.map(f => {
    const a0 = (acc / sum) * 180
    acc += f.count
    const a1 = (acc / sum) * 180
    const p0 = polar(a0, 40)
    const p1 = polar(Math.max(a0 + 0.4, a1), 40)
    return { ...f, d: `M${p0.x.toFixed(2)},${p0.y.toFixed(2)} A40,40 0 0 1 ${p1.x.toFixed(2)},${p1.y.toFixed(2)}` }
  })
})

const calendar = computed(() => {
  const cells: Array<{ level: number; tip: string }> = []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const start = new Date(today.getTime() - (WEEKS * 7 - 1) * DAY_MS)
  const dow = (start.getDay() + 6) % 7
  start.setDate(start.getDate() - dow)
  for (let i = 0; i < WEEKS * 7; i++) {
    const d = new Date(start.getTime() + i * DAY_MS)
    const key = dateKey(d)
    const sec = props.daily[key]?.total || 0
    cells.push({ level: levelOf(sec), tip: sec ? `${key} · ${Math.floor(sec / 60)}` : key })
  }
  return cells
})
const calFirst = computed(() => calendar.value.slice(0, 26 * 7))
const calSecond = computed(() => calendar.value.slice(26 * 7))
const activeDays = computed(() => calendar.value.filter(c => c.level > 0).length)

const miniCalendar = computed(() => {
  const out: Array<{ level: number }> = []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  for (let i = 13; i >= 0; i--) out.push({ level: levelOf(props.daily[dateKey(new Date(today.getTime() - i * DAY_MS))]?.total || 0) })
  return out
})

const FORMAT_META: Record<string, { label: string; color: string }> = {
  epub: { label: 'EPUB', color: '#3d7bf6' },
  pdf: { label: 'PDF', color: '#f0665e' },
  mobi: { label: 'MOBI', color: '#8e7cf0' },
  azw3: { label: 'AZW3', color: '#8ec0f2' },
  txt: { label: 'TXT', color: '#2aa775' },
}
const formats = computed(() => Object.entries(FORMAT_META)
  .map(([format, meta]) => ({ format, ...meta, count: props.stats.byFormat?.[format] || 0 }))
  .filter(f => f.count > 0))

const ratedCount = computed(() => Object.values(props.stats.byRating || {}).reduce((s, c) => s + Number(c || 0), 0))
const ratings = computed(() => [5, 4, 3, 2, 1].map(rating => {
  const count = props.stats.byRating?.[rating] || 0
  return { rating, count, percent: ratedCount.value ? Math.round((count / ratedCount.value) * 100) : 0 }
}))

const maxTime = computed(() => Math.max(1, ...props.topBooks.map(b => b.time || 0)))
const timePercent = (book: Book) => Math.max(4, Math.round(((book.time || 0) / maxTime.value) * 100))

const catMax = computed(() => Math.max(1, ...(props.weread?.categories || []).map(c => c.seconds)))
const longestMax = computed(() => Math.max(1, ...(props.weread?.longest || []).map(b => b.seconds)))
const catPercent = (sec: number) => Math.max(4, Math.round((sec / catMax.value) * 100))
const longestPercent = (sec: number) => Math.max(4, Math.round((sec / longestMax.value) * 100))

const finishedRate = computed(() => {
  const read = props.weread?.readBooks || 0
  const done = props.weread?.finishedBooks || 0
  return read ? Math.round((done / read) * 100) : 0
})
const wrRing = computed(() => {
  const p = finishedRate.value
  return `conic-gradient(var(--ov-ok) 0 ${p}%, var(--ov-track) ${p}% 100%)`
})

const wrBars = computed(() => {
  const list = [
    { label: t('fullYear', '全年'), seconds: props.weread?.readTime || 0 },
    { label: t('thisMonth', '本月'), seconds: props.weread?.monthTime || 0 },
    { label: t('thisWeek', '本周'), seconds: props.weread?.weekTime || 0 },
  ]
  const max = Math.max(1, ...list.map(x => x.seconds))
  return list.map(x => ({ ...x, h: Math.max(6, Math.round((x.seconds / max) * 100)) }))
})

const shortTime = (sec: number) => {
  const m = Math.floor(sec / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h` : `${m}m`
}

const openWeread = () => window.dispatchEvent(new CustomEvent('sireader:open-weread'))
const shortTitle = (title = '', len = 8) => (title.length > len ? `${title.slice(0, len)}…` : title)
</script>

<style scoped>
.ov-stat {
  --ov-track: var(--b3-theme-surface-lighter, #eef1f5);
  --ov-line: var(--b3-border-color);
  --ov-ok: #2aa775;
  --ov-card-min: 240px;
  --ov-card-h: 172px;
  --ov-pad: 12px;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--ov-line);
  background: var(--b3-theme-background);
}

.ov-statbar { height: 46px; display: flex; align-items: center; gap: 16px; padding: 0 16px; }
.ov-kpi { display: flex; align-items: baseline; gap: 4px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }
.ov-kpi b { font-size: 12.5px; font-weight: 700; color: var(--b3-theme-on-background); letter-spacing: -.2px; font-variant-numeric: tabular-nums; }
.ov-kpi b em { font-style: normal; font-size: 9px; font-weight: 600; color: var(--b3-theme-on-surface-variant); margin-left: 1px; }
.ov-kpi.is-muted { opacity: .7; }

.ov-mini { margin-left: auto; display: flex; align-items: center; gap: 2px; }
.ov-mini i { width: 7px; height: 7px; border-radius: 4px; background: var(--ov-track); }
.ov-mini i[data-level="1"], .ov-cal i[data-level="1"] { background: color-mix(in srgb, var(--b3-theme-primary) 24%, var(--ov-track)); }
.ov-mini i[data-level="2"], .ov-cal i[data-level="2"] { background: color-mix(in srgb, var(--b3-theme-primary) 48%, var(--ov-track)); }
.ov-mini i[data-level="3"], .ov-cal i[data-level="3"] { background: color-mix(in srgb, var(--b3-theme-primary) 74%, var(--ov-track)); }
.ov-mini i[data-level="4"], .ov-cal i[data-level="4"] { background: var(--b3-theme-primary); }

.ov-toggle {
  display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px;
  border: 1px solid var(--ov-line); border-radius: 7px; background: var(--b3-theme-background);
  font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); cursor: pointer; white-space: nowrap;
}
.ov-toggle:hover, .ov-toggle.is-open { color: var(--b3-theme-primary); border-color: var(--b3-theme-primary); }
.ov-toggle.is-open { background: var(--b3-theme-primary-lightest); font-weight: 600; }
.ov-toggle.is-open svg { transform: rotate(180deg); }

.ov-drawer { max-height: 0; overflow: hidden; transition: max-height 300ms ease-out; }
.ov-drawer.is-open { max-height: min(72vh, 640px); overflow-y: auto; overflow-x: hidden; }
.ov-drawer::-webkit-scrollbar { width: 6px; }
.ov-drawer::-webkit-scrollbar-thumb { background: var(--ov-track); border-radius: 4px; }

.ov-sec { padding: 12px 16px 4px; }
.ov-sec + .ov-sec { margin-top: 4px; padding-top: 12px; border-top: 2px solid var(--ov-line); }
.ov-sec-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.ov-sec-head b { font-size: 12.5px; font-weight: 700; color: var(--b3-theme-on-background); display: inline-flex; align-items: center; gap: 6px; }
.ov-sec-head b::before { content: ''; width: 3px; height: 12px; border-radius: 4px; background: var(--b3-theme-primary); }
.ov-sec-head > span { font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }
.ov-sp { flex: 1; }

.ov-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(var(--ov-card-min), 1fr)); gap: 12px; }

.ov-card {
  display: flex; flex-direction: column;
  min-height: var(--ov-card-h);
  padding: var(--ov-pad);
  border: 1px solid var(--ov-line);
  border-radius: 10px;
  background: var(--b3-theme-surface);
  box-shadow: 0 1px 2px rgba(16, 24, 40, .04);
  overflow: hidden;
}

.ov-ph { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; flex: 0 0 auto; margin-bottom: 8px; }
.ov-ph b { font-size: 10.5px; font-weight: 700; color: var(--b3-theme-on-background); white-space: nowrap; }
.ov-ph span { font-size: 9px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }

.ov-fill { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: space-evenly; gap: 6px; }
.ov-fill.ov-row-center { flex-direction: row; align-items: center; justify-content: space-around; gap: 12px; }
.ov-fill.ov-col-center { justify-content: center; }

.ov-area { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.ov-area svg { flex: 1; width: 100%; min-height: 0; display: block; }
.ov-area-labels { display: flex; margin-top: 4px; font-size: 9px; color: var(--b3-theme-on-surface-variant); }
.ov-area-labels span { flex: 1; text-align: center; }
.ov-area-labels span.is-current { color: var(--b3-theme-primary); font-weight: 700; }

.ov-donut { width: 84px; height: 84px; border-radius: 50%; position: relative; flex: 0 0 auto; }
.ov-donut.is-sm { width: 72px; height: 72px; }
.ov-donut::after { content: ''; position: absolute; inset: 12px; border-radius: 50%; background: var(--b3-theme-surface); }
.ov-donut b { position: absolute; inset: 0; display: grid; place-items: center; font-size: 18px; font-weight: 700; z-index: 1; color: var(--b3-theme-on-background); }
.ov-donut b em { font-style: normal; font-size: 9px; margin-left: 1px; color: var(--b3-theme-on-surface-variant); }

.ov-legend { display: flex; flex-direction: column; gap: 5px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); min-width: 0; }
.ov-legend span { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
.ov-legend i { width: 7px; height: 7px; border-radius: 4px; flex: 0 0 auto; }
.ov-legend b { margin-left: auto; color: var(--b3-theme-on-background); font-weight: 700; font-variant-numeric: tabular-nums; }
.ov-legend-row { flex-direction: row; flex-wrap: wrap; gap: 4px 10px; font-size: 9px; }

.ov-dots { flex: 1; display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 3px; min-height: 0; overflow: hidden; }
.ov-dots i { width: 9px; height: 9px; border-radius: 4px; flex: 0 0 auto; }
.ov-dots i.is-reading { background: var(--b3-theme-primary); }
.ov-dots i.is-finished { background: var(--ov-ok); }
.ov-dots i.is-unread { background: var(--ov-track); }

.ov-gauge { width: 100%; max-width: 160px; flex: 0 1 auto; }
.ov-gauge-num { font-size: 18px; font-weight: 700; fill: var(--b3-theme-on-background); }

.ov-cal-wrap { justify-content: center; gap: 6px; }
.ov-cal { display: grid; grid-template-rows: repeat(7, 1fr); grid-auto-flow: column; grid-auto-columns: 1fr; gap: 2px; aspect-ratio: 26 / 7; }
.ov-cal i { border-radius: 4px; background: var(--ov-track); min-height: 4px; }

.ov-r { display: flex; align-items: center; gap: 8px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); min-width: 0; }
.ov-r.is-clickable { cursor: pointer; border-radius: 4px; padding: 1px 2px; margin: -1px -2px; }
.ov-r.is-clickable:hover .ov-r-name { color: var(--b3-theme-primary); }
.ov-r em { font-style: normal; flex: 0 0 auto; color: #d5a52e; letter-spacing: -.6px; }
.ov-r-name { color: var(--b3-theme-on-surface-variant); width: 96px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ov-track { flex: 1; height: 8px; border-radius: 4px; background: var(--ov-track); overflow: hidden; min-width: 20px; }
.ov-track i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #a3c1fc, var(--b3-theme-primary)); }
.ov-track i.is-star { background: linear-gradient(90deg, #ffd479, #e8a33d); }
.ov-r b { flex: 0 0 auto; width: 36px; text-align: right; font-weight: 700; color: var(--b3-theme-on-background); font-variant-numeric: tabular-nums; }

.ov-bars { flex-direction: row; align-items: flex-end; justify-content: space-around; gap: 12px; }
.ov-bar { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; height: 100%; min-width: 0; }
.ov-bar i { display: block; width: 100%; max-width: 44px; border-radius: 4px 4px 1px 1px; background: linear-gradient(180deg, #7ea8f8, var(--b3-theme-primary)); min-height: 4px; }
.ov-bar span { font-size: 9px; color: var(--b3-theme-on-surface-variant); line-height: 1; }
.ov-bar em { font-style: normal; font-size: 10.5px; font-weight: 700; color: var(--b3-theme-on-background); }

.ov-wr-btn {
  height: 22px; padding: 0 9px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--ov-line); background: var(--b3-theme-background);
  font: inherit; font-size: 9px; color: var(--b3-theme-on-surface-variant); white-space: nowrap;
}
.ov-wr-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }

.ov-muted { font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }

@media (max-width: 720px) {
  .ov-stat { --ov-card-h: 156px; --ov-card-min: 200px; }
  .ov-mini { display: none; }
}
</style>
