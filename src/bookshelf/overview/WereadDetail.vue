<template>
  <div class="wd-wrap">
    <div class="wd-head">
      <div class="wd-cover"><img v-if="cover" :src="cover" :alt="title" /></div>
      <div class="wd-meta">
        <div class="wd-title">{{ title }}</div>
        <div class="wd-author">{{ author }}</div>
        <div class="wd-pills">
          <span v-if="progressPct">{{ progressPct }}%</span>
          <span v-if="readingTimeText">{{ t('wereadReadDuration', '已读 {time}', { time: readingTimeText }) }}</span>
          <span v-if="detail.category">{{ detail.category }}</span>
          <span v-if="ratingText">{{ ratingText }}</span>
          <span v-if="detail.publishTime">{{ detail.publishTime }}</span>
        </div>
      </div>
    </div>

    <p v-if="detail.intro" class="wd-intro" :class="{ open: introOpen }" @click="introOpen = !introOpen">{{ detail.intro }}</p>

    <div class="wd-tabs">
      <button v-for="t in TABS" :key="t.id" type="button" :class="{ on: tab === t.id }" @click="tab = t.id">
        {{ t.label }}<em v-if="countOf(t.id)">{{ countOf(t.id) }}</em>
      </button>
    </div>

    <div v-if="loading" class="wd-empty">{{ t('loading', '加载中') }}…</div>
    <div v-else class="wd-body">
      <template v-if="tab === 'chapters'">
        <div v-if="underlines.length" class="wd-heat-box">
          <div class="wd-subhead"><span>{{ t('wereadChapterHeat', '章节划线热度') }}</span><button type="button" @click="underlines = []">{{ t('wereadBackToToc', '返回目录') }}</button></div>
          <div v-for="u in underlines.slice(0, 15)" :key="u.range" class="wd-heat-row">
            <span>{{ u.range }}</span><i><b :style="{ width: `${heatPct(u)}%` }" /></i><em>{{ t('wereadPeopleCount', '{count} 人', { count: u.count || 0 }) }}</em>
          </div>
        </div>
        <template v-else>
          <div v-for="c in chapters" :key="uidOf(c)" class="wd-item is-click" :style="{ paddingLeft: `${Math.max(0, Number(c.level || 1) - 1) * 14 + 8}px` }" @click="jumpChapter(c)">
            <span class="wd-item-title">{{ c.title || t('unnamedChapter', '未命名章节') }}</span>
            <span class="wd-muted">{{ c.wordCount ? t('wereadWordCount', '{count}字', { count: c.wordCount }) : '' }}</span>
            <button type="button" class="wd-mini-btn" :title="t('wereadChapterHeatShort', '章节热度')" @click.stop="loadHeat(uidOf(c))">{{ t('wereadHeat', '热度') }}</button>
          </div>
          <div v-if="!chapters.length" class="wd-empty">{{ t('noToc', '暂无目录') }}</div>
        </template>
      </template>

      <template v-else-if="tab === 'marks'">
        <div v-for="m in highlightMarks" :key="m.id" class="wd-card is-click" @click="jumpMark(m)">
          <div class="wd-card-text">{{ m.text }}</div>
          <div class="wd-card-foot"><span>{{ m.chapter }}</span><span>{{ t('wereadMyHighlights', '我的划线') }}</span></div>
        </div>
        <div v-if="bestMarks.length" class="wd-subhead"><span>{{ t('wereadPopularHighlights', '热门划线') }}</span><em>{{ bestMarks.length }}</em></div>
        <div v-for="m in bestMarks" :key="m.id" class="wd-card is-click" @click="jumpMark(m)">
          <div class="wd-card-text">{{ m.text }}</div>
          <div class="wd-card-foot"><span>{{ m.chapter }}</span><span>{{ m.totalCount ? t('wereadPeopleCount', '{count} 人', { count: m.totalCount }) : t('wereadPopular', '热门') }}</span></div>
        </div>
        <div v-if="!highlightMarks.length && !bestMarks.length" class="wd-empty">{{ t('wereadNoHighlights', '暂无划线') }}</div>
      </template>

      <template v-else-if="tab === 'bookmarks'">
        <div v-for="m in bookmarkMarks" :key="m.id" class="wd-card is-click" @click="jumpMark(m)">
          <div class="wd-card-text">{{ m.text || m.chapter }}</div>
          <div class="wd-card-foot"><span>{{ m.chapter }}</span><span v-if="m.range">{{ m.range }}</span></div>
        </div>
        <div v-if="!bookmarkMarks.length" class="wd-empty">{{ t('noBookmarks', '暂无书签') }}</div>
      </template>

      <template v-else-if="tab === 'reviews'">
        <div v-for="m in reviewMarks" :key="m.id" class="wd-card is-click" @click="jumpMark(m)">
          <div v-if="m.text" class="wd-card-quote">{{ m.text }}</div>
          <div class="wd-card-text">{{ m.note }}</div>
          <div class="wd-card-foot"><span>{{ m.chapter }}</span><span>{{ m.tags?.[0] || '' }}</span></div>
        </div>
        <div v-if="!reviewMarks.length" class="wd-empty">{{ t('wereadNoReviews', '暂无想法') }}</div>
      </template>

      <template v-else-if="tab === 'similar'">
        <div v-for="b in similarBooks" :key="b.url" class="wd-sim is-click" @click="emit('pick', b)">
          <img v-if="b.cover" :src="b.cover" :alt="b.title" />
          <div><b>{{ b.title }}</b><span>{{ b.author }}</span></div>
        </div>
        <div v-if="!similarBooks.length" class="wd-empty">{{ t('wereadNoSimilar', '暂无相似推荐') }}</div>
      </template>
    </div>

    <div class="wd-foot">
      <button class="b3-button b3-button--outline" type="button" :disabled="syncing" @click="syncToSiyuan">{{ syncing ? t('syncingEllipsis', '同步中…') : t('wereadSyncToSiyuan', '同步到思源') }}</button>
      <button class="b3-button b3-button--outline" type="button" :disabled="inLocal" @click="addToLocal">{{ inLocal ? t('alreadyInLocalShelf', '已在本地书架') : t('addToLocalShelfBtn', '加入本地书架') }}</button>
      <span class="wd-sp" />
      <button class="b3-button b3-button--text" type="button" @click="openNow">{{ t('openRead', '打开阅读') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { showMessage } from 'siyuan'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import {
  addWereadBookToLocal, callWereadAgentDirect, fetchAllWereadMineReviews,
  fetchWereadChapterUnderlines, getWereadApiKey, getWereadChapterReadUrl, getWereadReadUrl,
  openWereadBook, toWereadOverviewBook, wereadBookIdOf,
} from '@/weread/agent'
import { getWereadChapterUid, toWereadBookmarkMark, toWereadHighlightMark, toWereadReviewMark } from '@/weread/context'
import { syncWereadBook } from '@/weread/sync'
import { t } from '@/i18n'

const props = defineProps<{ book: any }>()
const emit = defineEmits<{ pick: [book: any]; close: [] }>()

const TABS = [
  { id: 'chapters', label: t('toc', '目录') },
  { id: 'marks', label: t('wereadTabHighlights', '划线') },
  { id: 'bookmarks', label: t('bookmark', '书签') },
  { id: 'reviews', label: t('wereadTabReviews', '想法') },
  { id: 'similar', label: t('wereadTabSimilar', '相似') },
] as const

const tab = ref<(typeof TABS)[number]['id']>('chapters')
const loading = ref(false)
const syncing = ref(false)
const introOpen = ref(false)
const inLocal = ref(false)
const apiKey = ref('')
const detail = ref<any>({})
const progress = ref<any>({})
const chapters = ref<any[]>([])
const highlights = ref<any[]>([])
const bookmarks = ref<any[]>([])
const bestBookmarks = ref<any[]>([])
const mineReviews = ref<any[]>([])
const publicReviews = ref<any[]>([])
const similarBooks = ref<any[]>([])
const underlines = ref<any[]>([])

const bookId = computed(() => wereadBookIdOf(props.book))
const title = computed(() => detail.value?.title || props.book?.title || t('weread', '微信读书'))
const author = computed(() => detail.value?.author || props.book?.author || t('unknownAuthor', '未知作者'))
const cover = computed(() => detail.value?.cover || props.book?.cover || '')
const progressPct = computed(() => Number(progress.value?.book?.progress || progress.value?.progress || props.book?.progress || 0))
const readingTimeText = computed(() => {
  const s = Number(progress.value?.book?.readingTime || 0)
  if (!s) return ''
  return s < 3600
    ? t('minutesCount', '{count} 分钟', { count: Math.round(s / 60) })
    : t('hoursCount', '{count} 小时', { count: Math.round(s / 360) / 10 })
})
const ratingText = computed(() => {
  const r = Number(detail.value?.newRating || detail.value?.rating || 0)
  return r ? t('scorePoints', '{score} 分', { score: (r / 100).toFixed(1) }) : ''
})

const uidOf = (c: any) => getWereadChapterUid(c)
const highlightMarks = computed(() => highlights.value.map((x, i) => toWereadHighlightMark(x, i, t('wereadMyHighlights', '我的划线'), bookId.value, chapters.value)))
const bestMarks = computed(() => bestBookmarks.value.slice(0, 20).map((x, i) => toWereadHighlightMark(x, i, t('wereadPopularHighlights', '热门划线'), bookId.value, chapters.value)))
const bookmarkMarks = computed(() => bookmarks.value.map((x, i) => toWereadBookmarkMark(x, i, bookId.value, chapters.value)))
const reviewMarks = computed(() => [
  ...mineReviews.value.map((x, i) => toWereadReviewMark(x, i, t('wereadMyReviews', '我的想法'), bookId.value, chapters.value)),
  ...publicReviews.value.map((x, i) => toWereadReviewMark(x, i, t('wereadPublicReviews', '公开想法'), bookId.value, chapters.value)),
].filter(x => x.text || x.note))

const countOf = (id: string) =>
  id === 'chapters' ? chapters.value.length
    : id === 'marks' ? highlightMarks.value.length + bestMarks.value.length
      : id === 'bookmarks' ? bookmarkMarks.value.length
        : id === 'reviews' ? reviewMarks.value.length
          : similarBooks.value.length

const heatPct = (u: any) => {
  const max = Math.max(1, ...underlines.value.map(x => Number(x.count || x.score || 0)))
  return Math.max(6, Math.round(Number(u.count || u.score || 0) / max * 100))
}

const loadDetail = async () => {
  const id = bookId.value
  if (!id) return
  tab.value = 'chapters'
  introOpen.value = false
  underlines.value = []
  loading.value = true
  try {
    apiKey.value = await getWereadApiKey()
    const readUrl = getWereadReadUrl(id)
    inLocal.value = !!readUrl && await bookshelfManager.hasBook(readUrl)
    if (!apiKey.value) return
    const [infoRes, chRes, progRes, hlRes, bmRes, mineRes, bestRes, pubRes, simRes] = await Promise.allSettled([
      callWereadAgentDirect(apiKey.value, '/book/info', { bookId: id }),
      callWereadAgentDirect(apiKey.value, '/book/chapterinfo', { bookId: id }),
      callWereadAgentDirect(apiKey.value, '/book/getprogress', { bookId: id }),
      callWereadAgentDirect(apiKey.value, '/book/bookmarklist', { bookId: id }),
      callWereadAgentDirect(apiKey.value, '/book/bookmarklist', { bookId: id, type: 0 }),
      fetchAllWereadMineReviews(apiKey.value, id, 50),
      callWereadAgentDirect(apiKey.value, '/book/bestbookmarks', { bookId: id, chapterUid: 0 }),
      callWereadAgentDirect(apiKey.value, '/review/list', { bookId: id, count: 10 }),
      callWereadAgentDirect(apiKey.value, '/book/similar', { bookId: id, count: 10 }),
    ])
    detail.value = infoRes.status === 'fulfilled' ? (infoRes.value?.bookInfo || infoRes.value?.book || infoRes.value || {}) : {}
    chapters.value = chRes.status === 'fulfilled' ? chRes.value?.chapters || [] : []
    progress.value = progRes.status === 'fulfilled' ? progRes.value || {} : {}
    highlights.value = hlRes.status === 'fulfilled' ? hlRes.value?.updated || [] : []
    bookmarks.value = bmRes.status === 'fulfilled' ? bmRes.value?.updated || [] : []
    mineReviews.value = mineRes.status === 'fulfilled' ? mineRes.value?.reviews || [] : []
    bestBookmarks.value = bestRes.status === 'fulfilled' ? bestRes.value?.items || [] : []
    publicReviews.value = pubRes.status === 'fulfilled' ? pubRes.value?.reviews || [] : []
    similarBooks.value = simRes.status === 'fulfilled' ? (simRes.value?.books || []).map((x: any) => toWereadOverviewBook(x)) : []
  } finally {
    loading.value = false
  }
}

watch(() => props.book?.url, () => { void loadDetail() }, { immediate: true })

const loadHeat = async (uid: number) => {
  if (!apiKey.value || !bookId.value || !uid) return
  try {
    const data = await fetchWereadChapterUnderlines(apiKey.value, bookId.value, uid)
    underlines.value = data?.underlines || []
    if (!underlines.value.length) showMessage(t('wereadNoChapterHeat', '本章暂无热度数据'), 1500, 'info')
  } catch (e: any) { showMessage(e?.message || t('wereadLoadHeatFailed', '加载热度失败'), 2000, 'error') }
}
const jumpChapter = (c: any) => { void openWereadBook({ ...detail.value, bookId: bookId.value, title: title.value }, apiKey.value, getWereadChapterReadUrl(bookId.value, uidOf(c))) }
const jumpMark = (m: any) => { void openWereadBook({ ...detail.value, bookId: bookId.value, title: title.value }, apiKey.value, m.cfi) }
const openNow = () => { void openWereadBook({ ...detail.value, bookId: bookId.value, title: title.value }, apiKey.value); emit('close') }
const syncToSiyuan = async () => {
  if (!apiKey.value) return showMessage(t('wereadConfigApiKeyFirst', '请先配置微信读书 API Key'), 2200, 'error')
  syncing.value = true
  try {
    const res = await syncWereadBook({ ...detail.value, bookId: bookId.value, title: title.value }, apiKey.value, { ...((window as any).__sireader_settings || {}) }, undefined, { force: true })
    showMessage(t('syncedTitle', '已同步：{title}', { title: res.title }), 2200, 'info')
  } catch (e: any) { showMessage(t('syncFailedReason', '同步失败：{reason}', { reason: e?.message || t('unknownError', '未知错误') }), 3000, 'error') }
  finally { syncing.value = false }
}
const addToLocal = async () => {
  try {
    await addWereadBookToLocal({ ...detail.value, bookId: bookId.value, title: title.value, author: author.value, cover: cover.value }, progressPct.value)
    inLocal.value = true
    showMessage(t('addedToLocalShelf', '《{title}》已加入本地书架', { title: title.value }), 2000, 'info')
  } catch (e: any) { showMessage(e?.message || t('addFailed', '添加失败'), 2500, 'error') }
}
</script>

<style scoped>
.wd-wrap{display:flex;flex-direction:column;gap:10px;min-height:0}
.wd-head{display:flex;gap:12px;align-items:flex-start}
.wd-cover{width:64px;height:90px;border-radius:6px;overflow:hidden;flex:0 0 auto;background:var(--b3-theme-surface-lighter);border:1px solid var(--b3-border-color)}
.wd-cover img{width:100%;height:100%;object-fit:cover;display:block}
.wd-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.wd-title{font-size:15px;font-weight:700;color:var(--b3-theme-on-background);line-height:1.35}
.wd-author{font-size:12px;color:var(--b3-theme-on-surface-light)}
.wd-pills{display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}
.wd-pills span{padding:1px 7px;border-radius:999px;font-size:11px;background:var(--b3-theme-surface);border:1px solid var(--b3-border-color);color:var(--b3-theme-on-surface-light)}
.wd-intro{margin:0;font-size:12px;line-height:1.6;color:var(--b3-theme-on-surface-light);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer}
.wd-intro.open{-webkit-line-clamp:unset;max-height:140px;overflow:auto}
.wd-tabs{display:flex;gap:4px;padding:3px;border-radius:8px;background:var(--b3-theme-surface);border:1px solid var(--b3-border-color)}
.wd-tabs button{flex:1;height:28px;border:0;border-radius:6px;background:transparent;color:var(--b3-theme-on-surface-light);font-size:12px;cursor:pointer}
.wd-tabs button.on{background:var(--b3-theme-background);color:var(--b3-theme-primary);font-weight:600;box-shadow:0 1px 2px #0001}
.wd-tabs em{font-style:normal;margin-left:3px;font-size:10px;opacity:.7}
.wd-body{max-height:340px;overflow:auto;display:flex;flex-direction:column;gap:6px;padding-right:2px}
.wd-item{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;font-size:12px;color:var(--b3-theme-on-surface)}
.wd-item-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wd-muted{font-size:11px;color:var(--b3-theme-on-surface-light)}
.wd-mini-btn{border:1px solid var(--b3-border-color);background:transparent;color:var(--b3-theme-on-surface-light);border-radius:4px;padding:1px 6px;font-size:10px;cursor:pointer}
.wd-mini-btn:hover{color:var(--b3-theme-primary);border-color:var(--b3-theme-primary)}
.wd-card{padding:8px 10px;border-radius:7px;background:var(--b3-theme-surface);border:1px solid var(--b3-border-color);display:flex;flex-direction:column;gap:4px}
.wd-card-quote{font-size:11.5px;color:var(--b3-theme-on-surface-light);padding-left:8px;border-left:2px solid var(--b3-theme-primary)}
.wd-card-text{font-size:12.5px;line-height:1.5;color:var(--b3-theme-on-surface);white-space:pre-wrap}
.wd-card-foot{display:flex;justify-content:space-between;font-size:11px;color:var(--b3-theme-on-surface-light)}
.wd-subhead{display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:600;color:var(--b3-theme-on-surface-light);padding:4px 2px}
.wd-subhead button{border:0;background:transparent;color:var(--b3-theme-primary);font-size:11.5px;cursor:pointer}
.wd-heat-row{display:grid;grid-template-columns:72px 1fr 48px;gap:8px;align-items:center;font-size:11px;color:var(--b3-theme-on-surface-light)}
.wd-heat-row i{height:6px;border-radius:99px;background:var(--b3-theme-surface);overflow:hidden}
.wd-heat-row b{display:block;height:100%;background:var(--b3-theme-primary)}
.wd-heat-row em{font-style:normal;text-align:right}
.wd-sim{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:7px;border:1px solid var(--b3-border-color);background:var(--b3-theme-surface)}
.wd-sim img{width:32px;height:44px;object-fit:cover;border-radius:4px}
.wd-sim div{min-width:0;display:flex;flex-direction:column;gap:2px}
.wd-sim b{font-size:12.5px;color:var(--b3-theme-on-surface);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wd-sim span{font-size:11px;color:var(--b3-theme-on-surface-light)}
.is-click{cursor:pointer}.is-click:hover{background:var(--b3-list-hover);border-color:color-mix(in srgb,var(--b3-theme-primary) 40%,var(--b3-border-color))}
.wd-empty{padding:28px 0;text-align:center;font-size:12px;color:var(--b3-theme-on-surface-light)}
.wd-foot{display:flex;align-items:center;gap:8px;padding-top:8px;border-top:1px solid var(--b3-border-color)}
.wd-sp{flex:1}
</style>
