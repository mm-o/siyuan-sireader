<template>
  <Teleport to="body">
    <div v-if="visible" class="fm-mask" @click="close">
      <div class="fm-dialog sr-glass" @click.stop>
        <header class="fm-head">
          <div v-if="!editingFeed" class="fm-tabs">
            <button type="button" :class="{ on: tab === 'feed' }" @click="tab = 'feed'">{{ t('rssAddFeed', '添加订阅') }}</button>
            <button type="button" :class="{ on: tab === 'readLater' }" @click="tab = 'readLater'">{{ t('rssAddReadLater', '稍后读') }}</button>
            <button type="button" :class="{ on: tab === 'opml' }" @click="tab = 'opml'">OPML</button>
          </div>
          <b v-else>{{ t('rssEditFeed', '编辑订阅源') }}</b>
          <button
            type="button"
            class="fm-close ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('close', '关闭')"
            @click="close"
          ><MotionIcon icon="x" /></button>
        </header>

        <!-- 添加/编辑订阅源 -->
        <div v-if="tab === 'feed' || editingFeed" class="fm-body">
          <label class="fm-field">
            <span>{{ t('rssFeedUrl', '订阅地址或博客网址') }}</span>
            <input
              v-model="form.url"
              class="b3-text-field"
              :disabled="!!editingFeed"
              :placeholder="t('rssFeedUrlPlaceholder', '输入 RSS / Atom / JSON Feed 或博客首页地址')"
              @keyup.enter="submitFeed"
            />
          </label>

          <label v-if="editingFeed" class="fm-field">
            <span>{{ t('title', '标题') }}</span>
            <input v-model="form.title" class="b3-text-field" />
          </label>

          <div class="fm-grid">
            <label class="fm-field">
              <span>{{ t('groups', '分组') }}</span>
              <div v-if="customGroupMode" class="fm-custom-group">
                <input
                  ref="customGroupInputRef"
                  v-model="form.group"
                  class="b3-text-field"
                  :placeholder="t('rssGroupPlaceholder', '输入新分组名称')"
                />
                <button
                  type="button"
                  class="fm-mini-back ariaLabel"
                  data-position="north"
                  data-tooltip-encoding="none"
                  :aria-label="t('back', '返回')"
                  @click="exitCustomGroup"
                >
                  <MotionIcon icon="x" />
                </button>
              </div>
              <select v-else :value="groupSelectValue" class="b3-select" @change="onGroupSelectChange">
                <option value="">{{ t('rssNoGroup', '无分组') }}</option>
                <option v-for="g in groupOptions" :key="g" :value="g">{{ g }}</option>
                <option value="__custom__">{{ t('rssNewGroupOption', '+ 新建分组…') }}</option>
              </select>
            </label>

            <label class="fm-field">
              <span>{{ t('rssViewType', '视图形态') }}</span>
              <select v-model="form.viewType" class="b3-select">
                <option value="article">{{ t('rssViewArticle', '文章流') }}</option>
                <option value="media">{{ t('rssViewMedia', '图片画廊') }}</option>
                <option value="video">{{ t('rssViewVideo', '视频卡片') }}</option>
                <option value="social">{{ t('rssViewSocial', '短动态') }}</option>
              </select>
            </label>
          </div>

          <div class="fm-grid">
            <label class="fm-field">
              <span>{{ t('rssFetchMode', '阅读模式') }}</span>
              <select v-model="form.fetchMode" class="b3-select">
                <option value="auto">{{ t('rssFetchAuto', '自动（优先 Feed 正文）') }}</option>
                <option value="fulltext">{{ t('rssFetchFulltext', '打开时自动抓取全文') }}</option>
                <option value="feed">{{ t('rssFetchFeedOnly', '仅使用 Feed 内容') }}</option>
                <option value="web">{{ t('rssFetchWeb', '默认原网页模式') }}</option>
              </select>
            </label>

            <label class="fm-field">
              <span>{{ t('rssCustomSelector', '正文 CSS 选择器（可选）') }}</span>
              <input v-model="form.contentSelector" class="b3-text-field" placeholder="article, .post-content" />
            </label>
          </div>

          <label class="fm-field">
            <span>{{ t('rssAutoSnapshotLabel', '本地快照缓存（多设备同步）') }}</span>
            <select v-model="form.autoSnapshot" class="b3-select">
              <option value="off">{{ t('rssAutoSnapshotOff', '关闭（仅标星 / 稍后读自动快照）') }}</option>
              <option value="recent">{{ t('rssAutoSnapshotRecent', '刷新时自动缓存最近 10 篇') }}</option>
              <option value="all">{{ t('rssAutoSnapshotAll', '刷新时自动缓存该源全部') }}</option>
            </select>
          </label>

          <p v-if="errorMsg" class="fm-error">{{ errorMsg }}</p>

          <!-- 推荐内置订阅源（按分组筛选，点击立即加入并后台统一动画拉取） -->
          <div v-if="!editingFeed" class="fm-presets">
            <div class="fm-presets-head">
              <span>{{ t('rssPresetFeeds', '推荐订阅源') }} ({{ filteredPresets.length }})</span>
              <button type="button" class="fm-link-btn" :disabled="busy || !pendingPresets.length" @click="subscribeAllPresets">
                {{ t('rssSubscribeAllPresets', '一键订阅全部') }}
              </button>
            </div>
            <div class="fm-preset-cats">
              <button type="button" :class="{ on: !presetGroup }" @click="presetGroup = ''">{{ t('all', '全部') }}</button>
              <button v-for="g in presetGroups" :key="g" type="button" :class="{ on: presetGroup === g }" @click="presetGroup = g">{{ g }}</button>
            </div>
            <div class="fm-presets-list">
              <div v-for="p in filteredPresets" :key="p.url" class="fm-preset-item">
                <div class="fm-preset-info">
                  <div class="fm-preset-title-row">
                    <b>{{ p.title }}</b>
                    <span class="fm-preset-group">{{ p.group }}</span>
                  </div>
                  <span>{{ p.desc }}</span>
                </div>
                <button
                  type="button"
                  class="fm-preset-btn"
                  :class="{ done: isSubscribed(p.url) }"
                  :disabled="busy || isSubscribed(p.url)"
                  @click="subscribePreset(p)"
                >
                  {{ isSubscribed(p.url) ? t('rssSubscribed', '已订阅') : t('rssSubscribe', '订阅') }}
                </button>
              </div>
            </div>
          </div>

          <footer class="fm-foot">
            <button v-if="editingFeed" type="button" class="fm-btn is-danger" :disabled="busy" @click="deleteFeed">
              {{ confirmDelete ? t('rssConfirmDeleteFeed', '再次点击确认删除') : t('delete', '删除') }}
            </button>
            <span class="fm-sp" />
            <button type="button" class="fm-btn" @click="close">{{ t('cancel', '取消') }}</button>
            <button type="button" class="fm-btn is-primary" :disabled="busy || !form.url.trim()" @click="submitFeed">
              {{ busy ? t('loading', '加载中…') : (editingFeed ? t('save', '保存') : t('rssSubscribe', '订阅')) }}
            </button>
          </footer>
        </div>

        <!-- 稍后读 -->
        <div v-else-if="tab === 'readLater'" class="fm-body">
          <p class="fm-hint">{{ t('rssReadLaterDesc', '输入任意网页文章链接，使用 Obsidian Defuddle 抽取正文并保存本地快照，随时沉浸阅读与划词标注。') }}</p>
          <label class="fm-field">
            <span>{{ t('rssArticleUrl', '网页链接') }}</span>
            <input
              v-model="readLaterUrl"
              class="b3-text-field"
              placeholder="https://..."
              @keyup.enter="submitReadLater"
            />
          </label>
          <p v-if="errorMsg" class="fm-error">{{ errorMsg }}</p>
          <footer class="fm-foot">
            <span class="fm-sp" />
            <button type="button" class="fm-btn" @click="close">{{ t('cancel', '取消') }}</button>
            <button type="button" class="fm-btn is-primary" :disabled="busy || !readLaterUrl.trim()" @click="submitReadLater">
              {{ busy ? t('rssExtracting', '抽取并保存中…') : t('rssSaveReadLater', '保存到稍后读') }}
            </button>
          </footer>
        </div>

        <!-- OPML 导入导出 -->
        <div v-else class="fm-body">
          <p class="fm-hint">{{ t('rssOpmlDesc', '从其他 RSS 阅读器导入标准 OPML 订阅清单，或导出思阅的全部订阅源。') }}</p>
          <div class="fm-opml-actions">
            <label class="fm-btn is-primary fm-upload">
              {{ busy ? t('loading', '加载中…') : t('rssImportOpml', '选择 OPML 文件导入') }}
              <input type="file" accept=".opml,.xml" :disabled="busy" hidden @change="handleImportOpml" />
            </label>
            <button type="button" class="fm-btn" :disabled="!feeds.length" @click="handleExportOpml">
              {{ t('rssExportOpml', '导出 OPML') }} ({{ feeds.length }})
            </button>
          </div>
          <p v-if="errorMsg" class="fm-error">{{ errorMsg }}</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { showMessage } from 'siyuan'
import MotionIcon from '@/components/ui/MotionIcon.vue'
import { t } from '@/i18n'
import { addFeedOptimistic, saveUrlToReadLater } from './fetcher'
import { exportOpml, parseOpml } from './parser'
import { RSS_PRESET_FEEDS, type RssPresetFeed } from './presets'
import { rssStorage } from './storage'
import { resolveAutoSnapshotMode, type RssArticle, type RssAutoSnapshotMode, type RssFeed, type RssFetchMode, type RssViewType } from './types'

const props = defineProps<{
  visible: boolean
  initialTab?: 'feed' | 'readLater' | 'opml'
  editingFeed?: RssFeed | null
  feeds: RssFeed[]
  groups: string[]
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'feed-saved', feed: RssFeed): void
  (e: 'feeds-added', feeds: RssFeed[]): void
  (e: 'feed-deleted', feedId: string): void
  (e: 'read-later-saved', article: RssArticle): void
}>()

const tab = ref<'feed' | 'readLater' | 'opml'>(props.initialTab || 'feed')
const busy = ref(false)
const errorMsg = ref('')
const readLaterUrl = ref('')
const confirmDelete = ref(false)
const presetGroup = ref('')
const addedUrls = ref<Set<string>>(new Set())
const customGroupMode = ref(false)
const customGroupInputRef = ref<HTMLInputElement>()

const isSubscribed = (url: string) => addedUrls.value.has(url) || props.feeds.some(f => f.url === url)
const presetGroups = computed(() => Array.from(new Set(RSS_PRESET_FEEDS.map(p => p.group))))
const groupOptions = computed(() => {
  const set = new Set<string>([...props.groups, ...presetGroups.value].map(g => g.trim()).filter(Boolean))
  if (form.group.trim()) set.add(form.group.trim())
  return Array.from(set)
})
const groupSelectValue = computed(() => form.group.trim())
const onGroupSelectChange = (e: Event) => {
  const val = (e.target as HTMLSelectElement).value
  if (val === '__custom__') {
    customGroupMode.value = true
    form.group = ''
    void nextTick(() => customGroupInputRef.value?.focus())
  } else {
    form.group = val
  }
}
const exitCustomGroup = () => {
  customGroupMode.value = false
  form.group = form.group.trim()
}
const filteredPresets = computed(() => presetGroup.value ? RSS_PRESET_FEEDS.filter(p => p.group === presetGroup.value) : RSS_PRESET_FEEDS)
const pendingPresets = computed(() => filteredPresets.value.filter(p => !isSubscribed(p.url)))

const form = reactive({
  url: '',
  title: '',
  group: '',
  viewType: 'article' as RssViewType,
  fetchMode: 'auto' as RssFetchMode,
  contentSelector: '',
  autoSnapshot: 'off' as RssAutoSnapshotMode,
})

watch(() => props.visible, open => {
  if (!open) return
  errorMsg.value = ''
  confirmDelete.value = false
  customGroupMode.value = false
  presetGroup.value = ''
  addedUrls.value = new Set()
  tab.value = props.editingFeed ? 'feed' : (props.initialTab || 'feed')
  if (props.editingFeed) {
    form.url = props.editingFeed.url
    form.title = props.editingFeed.title
    form.group = props.editingFeed.group || ''
    form.viewType = props.editingFeed.viewType || 'article'
    form.fetchMode = props.editingFeed.fetchMode || 'auto'
    form.contentSelector = props.editingFeed.contentSelector || ''
    form.autoSnapshot = resolveAutoSnapshotMode(props.editingFeed.autoSnapshot)
  } else {
    form.url = ''
    form.title = ''
    form.group = ''
    form.viewType = 'article'
    form.fetchMode = 'auto'
    form.contentSelector = ''
    form.autoSnapshot = 'off'
    readLaterUrl.value = ''
  }
})

const close = () => { if (!busy.value) emit('close') }
const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && props.visible) close() }
onMounted(() => window.addEventListener('keydown', onEsc))
onUnmounted(() => window.removeEventListener('keydown', onEsc))

const submitFeed = async () => {
  if (!form.url.trim() || busy.value) return
  busy.value = true
  errorMsg.value = ''
  try {
    if (props.editingFeed) {
      const updated: RssFeed = {
        ...props.editingFeed,
        title: form.title.trim() || props.editingFeed.title,
        group: form.group.trim(),
        viewType: form.viewType,
        fetchMode: form.fetchMode,
        contentSelector: form.contentSelector.trim(),
        autoSnapshot: form.autoSnapshot,
      }
      await rssStorage.patchFeed(props.editingFeed.id, updated)
      emit('feed-saved', updated)
      showMessage(t('saved', '已保存'), 1800)
      emit('close')
    } else {
      // 先乐观加入列表，立即关闭弹窗，由 RssHub 统一后台动画拉取
      const feed = await addFeedOptimistic(form.url, {
        group: form.group,
        viewType: form.viewType,
        fetchMode: form.fetchMode,
        contentSelector: form.contentSelector,
        autoSnapshot: form.autoSnapshot,
      })
      emit('feeds-added', [feed])
      emit('close')
    }
  } catch (err: any) {
    errorMsg.value = err?.message || String(err)
  } finally {
    busy.value = false
  }
}

const subscribePreset = async (p: RssPresetFeed) => {
  if (busy.value || isSubscribed(p.url)) return
  try {
    const feed = await addFeedOptimistic(p.url, { title: p.title, group: p.group, viewType: p.viewType, fetchMode: p.fetchMode })
    addedUrls.value = new Set([...addedUrls.value, p.url])
    emit('feeds-added', [feed])
  } catch (err: any) {
    errorMsg.value = `${p.title}: ${err?.message || String(err)}`
  }
}

const subscribeAllPresets = async () => {
  if (busy.value || !pendingPresets.value.length) return
  busy.value = true
  try {
    const created: RssFeed[] = []
    for (const p of pendingPresets.value) {
      const feed = await addFeedOptimistic(p.url, { title: p.title, group: p.group, viewType: p.viewType, fetchMode: p.fetchMode })
      created.push(feed)
    }
    emit('feeds-added', created)
    emit('close')
  } finally {
    busy.value = false
  }
}

const deleteFeed = async () => {
  if (!props.editingFeed || busy.value) return
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  busy.value = true
  try {
    await rssStorage.removeFeed(props.editingFeed.id)
    emit('feed-deleted', props.editingFeed.id)
    showMessage(t('deleted', '已删除'), 1800)
    emit('close')
  } finally {
    busy.value = false
  }
}

const submitReadLater = async () => {
  if (!readLaterUrl.value.trim() || busy.value) return
  busy.value = true
  errorMsg.value = ''
  try {
    const article = await saveUrlToReadLater(readLaterUrl.value)
    emit('read-later-saved', article)
    showMessage(t('rssReadLaterSaved', '已保存到稍后读'), 2000)
    emit('close')
  } catch (err: any) {
    errorMsg.value = err?.message || String(err)
  } finally {
    busy.value = false
  }
}

const handleImportOpml = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = true
  errorMsg.value = ''
  try {
    const text = await file.text()
    const outlines = parseOpml(text)
    if (!outlines.length) throw new Error(t('rssOpmlEmpty', 'OPML 文件中未找到有效订阅源'))
    const created: RssFeed[] = []
    for (const o of outlines) {
      try {
        const feed = await addFeedOptimistic(o.xmlUrl, { title: o.title, group: o.group })
        created.push(feed)
      } catch {}
    }
    emit('feeds-added', created)
    emit('close')
  } catch (err: any) {
    errorMsg.value = err?.message || String(err)
  } finally {
    busy.value = false
  }
}

const handleExportOpml = () => {
  const xml = exportOpml(props.feeds)
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `sireader-feeds-${new Date().toISOString().slice(0, 10)}.opml`
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.fm-mask { position: fixed; inset: 0; z-index: 10000; background: rgba(0,0,0,.38); backdrop-filter: blur(2px); display: flex; align-items: center; justify-content: center; }
.fm-dialog { width: min(520px, 92vw); max-height: 88vh; display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; background: var(--b3-theme-background); border: 1px solid color-mix(in srgb, var(--b3-border-color) 85%, transparent); box-shadow: 0 20px 48px rgba(0,0,0,.28); }
.fm-head { display: flex; align-items: center; justify-content: space-between; padding: 11px 16px; border-bottom: 1px solid color-mix(in srgb, var(--b3-border-color) 75%, transparent); flex-shrink: 0; }
.fm-tabs { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--b3-theme-surface); gap: 2px; }
.fm-tabs button { border: none; background: transparent; color: var(--b3-theme-on-surface-variant); padding: 4px 11px; border-radius: 6px; font-size: 12.5px; font-weight: 500; cursor: pointer; transition: background .14s, color .14s; }
.fm-tabs button:hover { color: var(--b3-theme-on-background); }
.fm-tabs button.on { background: var(--b3-theme-background); color: var(--b3-theme-primary); box-shadow: 0 1px 2px rgba(0,0,0,.09); }
.fm-close { width: 28px; height: 28px; border: none; background: transparent; color: var(--b3-theme-on-surface-variant); border-radius: 7px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background .12s, color .12s; }
.fm-close:hover { background: var(--b3-list-hover); color: var(--b3-theme-on-background); }
.fm-close svg { width: 13px; height: 13px; }
.fm-body { padding: 16px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
.fm-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 500; color: var(--b3-theme-on-surface-variant); }
.fm-field input, .fm-field select { width: 100%; height: 30px; box-sizing: border-box; font-size: 12.5px; border-radius: 7px; }
.fm-custom-group { display: flex; align-items: center; gap: 5px; }
.fm-custom-group input { flex: 1; min-width: 0; }
.fm-mini-back { width: 30px; height: 30px; flex-shrink: 0; border-radius: 7px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); color: var(--b3-theme-on-surface-variant); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.fm-mini-back:hover { color: var(--b3-theme-primary); border-color: var(--b3-theme-primary); }
.fm-mini-back svg { width: 11px; height: 11px; }
.fm-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.fm-hint { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--b3-theme-on-surface-light); }
.fm-error { margin: 0; font-size: 12px; color: var(--b3-theme-error); }
.fm-foot { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
.fm-sp { flex: 1; }
.fm-btn { height: 32px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); color: var(--b3-theme-on-background); font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: border-color .15s, background .15s; }
.fm-btn.is-primary { background: var(--b3-theme-primary); border-color: var(--b3-theme-primary); color: var(--b3-theme-on-primary); }
.fm-btn.is-danger { color: var(--b3-theme-error); border-color: var(--b3-theme-error); }
.fm-btn:disabled { opacity: .55; cursor: not-allowed; }
.fm-opml-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.fm-upload { cursor: pointer; }

.fm-presets { border-top: 1px solid var(--b3-border-color); padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.fm-presets-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 600; color: var(--b3-theme-on-surface-light); }
.fm-link-btn { border: none; background: transparent; color: var(--b3-theme-primary); font-size: 12px; font-weight: 500; cursor: pointer; padding: 2px 6px; border-radius: 5px; }
.fm-link-btn:hover:not(:disabled) { background: var(--b3-theme-primary-lightest); }
.fm-link-btn:disabled { opacity: .45; cursor: not-allowed; }
.fm-preset-cats { display: flex; gap: 5px; flex-wrap: wrap; }
.fm-preset-cats button { border: 1px solid var(--b3-border-color); background: transparent; color: var(--b3-theme-on-surface-light); padding: 2px 9px; border-radius: 99px; font-size: 11.5px; cursor: pointer; }
.fm-preset-cats button.on { background: var(--b3-theme-primary-lightest); border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); font-weight: 500; }
.fm-presets-list { max-height: 205px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px; }
.fm-preset-item { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); transition: border-color .15s; }
.fm-preset-item:hover { border-color: color-mix(in srgb, var(--b3-theme-primary) 40%, var(--b3-border-color)); }
.fm-preset-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.fm-preset-title-row { display: flex; align-items: center; gap: 6px; }
.fm-preset-info b { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fm-preset-group { font-size: 10.5px; padding: 0 5px; border-radius: 4px; background: var(--b3-theme-background); color: var(--b3-theme-on-surface-light); flex-shrink: 0; }
.fm-preset-info > span { font-size: 11px; color: var(--b3-theme-on-surface-light); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fm-preset-btn { height: 24px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--b3-theme-primary); background: transparent; color: var(--b3-theme-primary); font-size: 11.5px; cursor: pointer; flex-shrink: 0; transition: all .15s; }
.fm-preset-btn:hover:not(:disabled) { background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); }
.fm-preset-btn.done { border-color: var(--b3-border-color); color: var(--b3-theme-on-surface-light); cursor: default; }
</style>
