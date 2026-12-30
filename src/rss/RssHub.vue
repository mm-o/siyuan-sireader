<template>
  <div
    ref="rootRef"
    class="rh-root"
    :class="{ 'is-resizing': !!resizingPane }"
    :style="{ gridTemplateColumns: layout.columns }"
  >
    <!-- 顶部统一流光加载进度条 -->
    <div v-if="isSyncing" class="rh-progress-track">
      <div class="rh-progress-bar" />
    </div>

    <!-- 左栏：订阅导航（统一折叠态：full / rail / hidden） -->
    <aside v-show="layout.nav !== 'hidden'" class="rh-nav" :class="{ 'is-rail': layout.nav === 'rail' }">
      <div class="rh-nav-actions">
        <button
          type="button"
          class="rh-add-btn ariaLabel"
          :data-position="layout.nav === 'rail' ? 'east' : 'south'"
          data-tooltip-encoding="none"
          :aria-label="t('rssAddFeed', '添加订阅')"
          @click="openModal('feed')"
        >
          <MotionIcon icon="plus" />
          <span v-if="layout.nav === 'full'">{{ t('rssAddFeed', '添加订阅') }}</span>
        </button>
        <template v-if="layout.nav === 'full'">
          <button
            type="button"
            class="rh-mini-btn ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('rssAddReadLater', '稍后读')"
            @click="openModal('readLater')"
          >
            <MotionIcon icon="bookmark-plus" />
          </button>
          <button
            type="button"
            class="rh-mini-btn ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            aria-label="OPML"
            @click="openModal('opml')"
          >
            <MotionIcon icon="folder-input" />
          </button>
        </template>
        <button
          type="button"
          class="rh-mini-btn ariaLabel"
          :class="{ spinning: isSyncing }"
          :data-position="layout.nav === 'rail' ? 'east' : 'south'"
          data-tooltip-encoding="none"
          :aria-label="t('rssRefreshAll', '刷新全部订阅')"
          @click="handleRefreshAll"
        >
          <MotionIcon icon="refresh-cw" />
        </button>
      </div>

      <div class="rh-nav-scroll">
        <div class="rh-section">
          <button
            v-for="v in smartViews"
            :key="v.id"
            type="button"
            class="rh-nav-item"
            :class="{ on: activeScope === `smart:${v.id}`, ariaLabel: layout.nav === 'rail' }"
            data-position="east"
            data-tooltip-encoding="none"
            :aria-label="layout.nav === 'rail' ? `${v.label}${v.count ? ` (${v.count})` : ''}` : undefined"
            @click="selectScope(`smart:${v.id}`)"
          >
            <MotionIcon :icon="v.icon" />
            <span v-if="layout.nav === 'full'" class="rh-nav-label">{{ v.label }}</span>
            <em v-if="v.count" :class="{ 'is-rail-badge': layout.nav === 'rail' }">{{ v.count > 99 ? '99+' : v.count }}</em>
          </button>
        </div>

        <div class="rh-divider" />

        <div class="rh-section">
          <div v-if="layout.nav === 'full'" class="rh-section-head">
            <span class="rh-section-title">{{ t('rssSubscriptions', '订阅源') }} ({{ feeds.length }})</span>
            <span v-if="syncingFeedIds.size" class="rh-sync-pill">{{ syncingFeedIds.size }}</span>
          </div>
          <div v-if="!feeds.length && layout.nav === 'full'" class="rh-nav-empty">{{ t('rssNoFeedsHint', '点击上方「添加订阅」或导入 OPML 开始阅读') }}</div>

          <template v-for="group in groupedFeeds" :key="group.name || '__ungrouped'">
            <div v-if="group.name && layout.nav === 'full'" class="rh-group-head" :class="{ on: activeScope === `group:${group.name}` }">
              <button
                type="button"
                class="rh-group-toggle ariaLabel"
                data-position="north"
                data-tooltip-encoding="none"
                :aria-label="collapsedGroups.has(group.name) ? t('expand', '展开') : t('collapse', '折叠')"
                @click.stop="toggleGroup(group.name)"
              >
                <MotionIcon
                  :key="collapsedGroups.has(group.name) ? 'closed' : 'open'"
                  :icon="collapsedGroups.has(group.name) ? 'folder' : 'folder-open'"
                  :size="15"
                />
              </button>
              <button type="button" class="rh-group-label-btn" @click="selectScope(`group:${group.name}`)">
                <span class="rh-nav-label">{{ group.name }}</span>
                <em v-if="group.unread">{{ group.unread }}</em>
              </button>
            </div>
            <template v-if="layout.nav === 'rail' || !group.name || !collapsedGroups.has(group.name)">
              <button
                v-for="feed in group.feeds"
                :key="feed.id"
                type="button"
                class="rh-nav-item rh-feed-item"
                :class="{ on: activeScope === `feed:${feed.id}`, 'in-group': !!group.name && layout.nav === 'full', ariaLabel: layout.nav === 'rail' }"
                data-position="east"
                data-tooltip-encoding="none"
                :aria-label="layout.nav === 'rail' ? `${feed.title}${feedUnreadMap[feed.id] ? ` (${feedUnreadMap[feed.id]})` : ''}` : undefined"
                @click="selectScope(`feed:${feed.id}`)"
              >
                <span v-if="syncingFeedIds.has(feed.id)" class="rh-spinner" />
                <img
                  v-else-if="feed.icon && !failedIcons.has(feed.icon)"
                  :src="feed.icon"
                  class="rh-feed-icon"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  @error="markIconFailed(feed.icon)"
                />
                <span v-else class="rh-feed-avatar" :style="avatarStyle(feed.title || feed.url)">{{ feedInitial(feed.title) }}</span>
                <template v-if="layout.nav === 'full'">
                  <span class="rh-nav-label">{{ feed.title }}</span>
                  <span
                    v-if="feed.lastError && !syncingFeedIds.has(feed.id)"
                    class="rh-err-dot ariaLabel"
                    data-position="north"
                    data-tooltip-encoding="none"
                    :aria-label="feed.lastError"
                  />
                  <em v-if="feedUnreadMap[feed.id]">{{ feedUnreadMap[feed.id] }}</em>
                  <span
                    class="rh-edit-trigger ariaLabel"
                    data-position="north"
                    data-tooltip-encoding="none"
                    :aria-label="t('edit', '编辑')"
                    @click.stop="openEditFeed(feed)"
                  >
                    <MotionIcon icon="settings" />
                  </span>
                </template>
                <span v-else-if="feedUnreadMap[feed.id]" class="rh-rail-dot" />
              </button>
            </template>
          </template>
        </div>
      </div>

      <!-- 左栏底部快捷切三栏/两栏（完整 ↔ 图标轨） -->
      <div class="rh-nav-foot">
        <button
          type="button"
          class="rh-mini-btn ariaLabel"
          data-position="north"
          data-tooltip-encoding="none"
          :disabled="layout.nav === 'rail' && layout.maxCols < 3"
          :aria-label="layout.nav === 'rail' ? t('rssExpandSidebar', '展开订阅栏 ([)') : t('rssCompactSidebar', '收缩为图标栏 ([)')"
          @click="setCols(layout.nav === 'rail' ? 3 : 2)"
        >
          <MotionIcon :icon="layout.nav === 'rail' ? 'chevron-right' : 'chevron-left'" />
        </button>
      </div>
    </aside>

    <!-- 左栏拖拽调宽手柄（拉窄自动吸附图标轨/双栏，双击重置） -->
    <div
      v-if="layout.nav !== 'hidden' && layout.list"
      class="rh-splitter ariaLabel"
      data-position="east"
      data-tooltip-encoding="none"
      :aria-label="t('rssResizeHint', '拖动调节宽度，双击重置')"
      @mousedown.prevent="startResize('nav', $event)"
      @dblclick="resetPaneWidth('nav')"
    />

    <!-- 中栏：自适应信息流 -->
    <section v-show="layout.list" class="rh-list-pane">
      <header class="rh-list-head">
        <div class="rh-list-title">
          <b>{{ currentScopeTitle }}</b>
          <span class="rh-count-pill">{{ filteredArticles.length }}</span>
          <span class="rh-sp" />
          <div class="rh-layout-seg" role="group">
            <button type="button" class="ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ on: layout.effectiveCols === 3 }" :disabled="layout.maxCols < 3" :aria-label="t('rssLayoutThree', '三栏布局')" @click="setCols(3)">
              <MotionIcon icon="columns-3" />
            </button>
            <button type="button" class="ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ on: layout.effectiveCols === 2 }" :disabled="layout.maxCols < 2" :aria-label="t('rssLayoutTwo', '两栏布局')" @click="setCols(2)">
              <MotionIcon icon="columns-2" />
            </button>
            <button type="button" class="ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ on: layout.effectiveCols === 1 }" :aria-label="t('rssLayoutFocus', '专注阅读布局')" @click="setCols(1)">
              <MotionIcon icon="panel-right" />
            </button>
          </div>
          <button
            type="button"
            class="rh-chip-btn"
            :class="{ on: onlyUnread }"
            @click="onlyUnread = !onlyUnread; sessionReadIds = new Set()"
          >{{ t('rssUnreadOnly', '未读') }}</button>
          <button
            type="button"
            class="rh-ghost-btn ariaLabel"
            :class="{ on: selectMode }"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('rssBatchSelect', '多选')"
            @click="toggleSelectMode"
          >
            <MotionIcon icon="list-checks" />
          </button>
          <button
            type="button"
            class="rh-ghost-btn ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('rssMarkAllRead', '全部标为已读')"
            @click="handleMarkAllRead"
          >
            <MotionIcon icon="check-check" />
          </button>
        </div>
        <div v-if="selectMode" class="rh-batch-bar">
          <button
            type="button"
            class="rh-ghost-btn ariaLabel"
            :class="{ on: allVisibleSelected }"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="allVisibleSelected ? t('deselectAll', '取消全选') : t('selectAll', '全选')"
            @click="toggleSelectAll"
          >
            <MotionIcon :icon="allVisibleSelected ? 'square-check' : 'square'" :animated="false" />
          </button>
          <span class="rh-batch-count">{{ selectedIds.size }} / {{ filteredArticles.length }}</span>
          <span class="rh-sp" />
          <button
            type="button"
            class="rh-ghost-btn ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('rssBatchSnapshot', '生成快照')"
            :disabled="!selectedIds.size || !!batchBusy"
            @click="runBatch('snapshot')"
          >
            <MotionIcon icon="download" />
          </button>
          <button
            type="button"
            class="rh-ghost-btn is-danger ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('rssBatchDeleteSnapshot', '删除本地快照')"
            :disabled="!pickedHasSnapshot || !!batchBusy"
            @click="runBatch('clearSnapshot')"
          >
            <MotionIcon icon="trash" />
          </button>
          <button
            type="button"
            class="rh-batch-primary ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('rssBatchImportDoc', '导入文档')"
            :disabled="!selectedIds.size || !!batchBusy"
            @click="runBatch('doc')"
          >
            <MotionIcon icon="file-text" />
          </button>
          <button
            type="button"
            class="rh-ghost-btn ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('cancel', '取消')"
            @click="exitSelectMode"
          >
            <MotionIcon icon="x" />
          </button>
        </div>
        <div v-else class="rh-search-box">
          <MotionIcon icon="search" class="rh-search-icon" />
          <input v-model="search" class="rh-search" :placeholder="t('rssSearchArticles', '搜索标题或摘要…')" />
          <button v-if="search" type="button" class="rh-search-clear" @click="search = ''">
            <MotionIcon icon="x" />
          </button>
        </div>
      </header>

      <div class="rh-list-scroll">
        <!-- 当前视图正在同步且暂无文章时，展示柔和骨架屏 -->
        <div v-if="showListSkeleton" class="rh-list-inner">
          <div v-for="n in 6" :key="n" class="rh-skeleton-card">
            <div class="rh-sk-line w-40" />
            <div class="rh-sk-line w-90" />
            <div class="rh-sk-line w-70" />
          </div>
        </div>

        <div v-else-if="!filteredArticles.length" class="rh-list-empty">
          <p>{{ search ? t('noResults', '无结果') : t('rssNoArticles', '暂无文章') }}</p>
          <div v-if="!feeds.length && !allArticles.length" class="rh-empty-btns">
            <button type="button" class="rh-primary-btn" @click="openModal('feed')">
              {{ t('rssAddFirstFeed', '添加第一个订阅源') }}
            </button>
            <button type="button" class="rh-secondary-btn" :disabled="isSyncing" @click="handleAddPresets">
              {{ t('rssImportPresets', '添加推荐订阅源') }}
            </button>
          </div>
        </div>

        <div v-else class="rh-list-inner" :class="`view-${currentViewType}`">
          <article
            v-for="item in filteredArticles"
            :key="item.id"
            class="rh-card"
            :class="{ on: !selectMode && selectedArticle?.id === item.id, picked: selectMode && selectedIds.has(item.id), unread: !item.read, [`is-${currentViewType}`]: true }"
            @click="selectMode ? togglePick(item.id) : (selectedArticle = item)"
          >
          <!-- 视频 / 媒体画廊封面 -->
          <div v-if="(currentViewType === 'media' || currentViewType === 'video') && item.cover" class="rh-card-hero">
            <img :src="proxyThumb(item.cover, item.url)" loading="lazy" referrerpolicy="no-referrer" @error="onImgError($event, item.cover, item.url)" />
            <span v-if="currentViewType === 'video' || item.videoUrl" class="rh-play-badge"><MotionIcon icon="play" :solid="true" /></span>
            <span v-else-if="(item.images?.length || 0) > 1" class="rh-img-count">{{ item.images?.length }}</span>
          </div>

          <div class="rh-card-body">
            <span v-if="selectMode" class="rh-pick-box" :class="{ on: selectedIds.has(item.id) }">
              <MotionIcon :icon="selectedIds.has(item.id) ? 'square-check' : 'square'" :animated="false" />
            </span>

            <div class="rh-card-main">
              <div class="rh-card-meta">
                <span v-if="!item.read" class="rh-unread-dot" />
                <span class="rh-card-source">{{ feedNameOf(item) }}</span>
                <span class="rh-card-dot">·</span>
                <span class="rh-card-time">{{ relativeTime(item.publishedAt) }}</span>
                <span class="rh-sp" />
                <span v-if="item.starred" class="rh-star-pin ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="t('rssStarred', '星标收藏')">
                  <MotionIcon icon="star" :solid="true" :animated="false" />
                </span>
              </div>
              <h3 class="rh-card-title">{{ item.title }}</h3>
              <p v-if="item.summary && currentViewType !== 'media'" class="rh-card-summary">{{ item.summary }}</p>

              <!-- 短动态多图预览 -->
              <div v-if="currentViewType === 'social' && (item.images?.length || 0) > 0" class="rh-social-imgs">
                <img
                  v-for="img in item.images?.slice(0, 4)"
                  :key="img"
                  :src="proxyThumb(img, item.url)"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  @error="onImgError($event, img, item.url)"
                />
              </div>
            </div>

            <!-- 文章流右侧大缩略图 -->
            <img
              v-if="currentViewType === 'article' && item.cover"
              :src="proxyThumb(item.cover, item.url)"
              class="rh-card-thumb"
              loading="lazy"
              referrerpolicy="no-referrer"
              @error="onImgError($event, item.cover, item.url)"
            />
          </div>

          <!-- 统一卡片状态底栏（跨满整卡，仅存在标注 / 快照 / 思源文档时展示） -->
          <div v-if="(item.annotationCount || 0) > 0 || item.hasSnapshot || item.bindDocId" class="rh-card-foot">
            <span v-if="(item.annotationCount || 0) > 0" class="rh-badge is-mark">
              <MotionIcon icon="highlighter" :animated="false" />
              <span>{{ item.annotationCount }}</span>
            </span>
            <span v-if="item.hasSnapshot" class="rh-badge is-snap">
              <MotionIcon icon="hard-drive" :animated="false" />
              <span>{{ t('rssSnapshot', '本地快照') }}</span>
            </span>
            <span v-if="item.bindDocId" class="rh-badge is-doc">
              <MotionIcon icon="file-check" :animated="false" />
              <span>{{ t('rssSavedDoc', '思源文档') }}</span>
            </span>
          </div>
          </article>
        </div>
      </div>
    </section>

    <!-- 中栏拖拽调宽手柄（拉窄自动折叠为单栏，双击重置） -->
    <div
      v-if="layout.list && layout.reader"
      class="rh-splitter ariaLabel"
      data-position="east"
      data-tooltip-encoding="none"
      :aria-label="t('rssResizeHint', '拖动调节宽度，双击重置')"
      @mousedown.prevent="startResize('list', $event)"
      @dblclick="resetPaneWidth('list')"
    />

    <!-- 右栏：双模式沉浸阅读器 -->
    <main v-show="layout.reader" class="rh-reader-pane">
      <RssReader
        v-if="selectedArticle"
        :article="selectedArticle"
        :feed="feedMap[selectedArticle.feedId] || null"
        embedded
        @updated="onArticleUpdated"
        @open-tab="openArticleInTab"
      >
        <template v-if="!layout.list" #leading>
          <button
            v-if="layout.narrowSingle"
            type="button"
            class="rh-ghost-btn ariaLabel"
            data-position="south"
            data-tooltip-encoding="none"
            :aria-label="t('back', '返回')"
            @click="selectedArticle = null"
          >
            <MotionIcon icon="chevron-left" />
          </button>
          <div v-else class="rh-layout-seg" role="group">
            <button type="button" class="ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ on: layout.effectiveCols === 3 }" :disabled="layout.maxCols < 3" :aria-label="t('rssLayoutThree', '三栏布局')" @click="setCols(3)">
              <MotionIcon icon="columns-3" />
            </button>
            <button type="button" class="ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ on: layout.effectiveCols === 2 }" :disabled="layout.maxCols < 2" :aria-label="t('rssLayoutTwo', '两栏布局')" @click="setCols(2)">
              <MotionIcon icon="columns-2" />
            </button>
            <button type="button" class="ariaLabel" data-position="south" data-tooltip-encoding="none" :class="{ on: layout.effectiveCols === 1 }" :aria-label="t('rssLayoutFocus', '专注阅读布局')" @click="setCols(1)">
              <MotionIcon icon="panel-right" />
            </button>
          </div>
        </template>
      </RssReader>
      <div v-else class="rh-reader-empty">
        <MotionIcon icon="rss" :size="36" />
        <p>{{ t('rssSelectArticleHint', '选择左侧文章开始沉浸阅读，支持 J/K 切换、M 标已读、S 收藏') }}</p>
      </div>
    </main>

    <FeedModal
      :visible="modal.visible"
      :initial-tab="modal.tab"
      :editing-feed="modal.editingFeed"
      :feeds="feeds"
      :groups="groups"
      @close="modal.visible = false"
      @feed-saved="loadAll"
      @feeds-added="onFeedsAdded"
      @feed-deleted="onFeedDeleted"
      @read-later-saved="onReadLaterSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { showMessage } from 'siyuan'
import { t } from '@/i18n'
import { usePlugin } from '@/main'
import { settingsManager } from '@/composables/useSetting'
import { openReaderTab } from '@/bookshelf/bookOpen'
import { buildProxyImageUrl, rewriteImageUrl } from './extractor'
import { addFeedOptimistic, backgroundSnapshotArticle, batchDeleteSnapshots, batchSaveArticlesToDocs, batchSnapshotArticles, refreshFeed } from './fetcher'
import { RSS_PRESET_FEEDS } from './presets'
import { rssStorage } from './storage'
import { READ_LATER_FEED_ID, type RssArticle, type RssFeed, type RssViewType } from './types'
import MotionIcon from '@/components/ui/MotionIcon.vue'
import FeedModal from './FeedModal.vue'
import RssReader from './RssReader.vue'

type PaneCols = 3 | 2 | 1
type NavState = 'full' | 'rail' | 'hidden'
const LAYOUT_STORAGE_KEY = 'sireader:rss-layout'
const DEFAULT_NAV_W = 220
const DEFAULT_LIST_W = 320
const RAIL_W = 52
const MIN_NAV_W = 160
const MIN_LIST_W = 228
const MIN_READER_W = 380
const SPLITTER_W = 4
/** 统一三档自适应断点：3(完整左栏+列表+阅读) → 2(图标轨+列表+阅读) → 1(专注单栏) */
const FULL3_MIN_W = 1120
const TWO_MIN_W = 660

const loadSavedLayout = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) || '{}')
    const legacyCols: PaneCols = raw.mode === 'focus' ? 1 : raw.mode === 'two' ? 2 : 3
    const cols: PaneCols = ([1, 2, 3].includes(raw.cols) ? raw.cols : legacyCols) as PaneCols
    return {
      cols,
      navW: Math.min(340, Math.max(MIN_NAV_W, Number(raw.navW) || DEFAULT_NAV_W)),
      listW: Math.min(480, Math.max(MIN_LIST_W, Number(raw.listW) || DEFAULT_LIST_W)),
    }
  } catch {
    return { cols: 3 as PaneCols, navW: DEFAULT_NAV_W, listW: DEFAULT_LIST_W }
  }
}

const savedLayout = loadSavedLayout()
const rootRef = ref<HTMLElement>()
const containerWidth = ref(1200)
const preferredCols = ref<PaneCols>(savedLayout.cols)
const prevMultiCols = ref<3 | 2>(savedLayout.cols === 2 ? 2 : 3)
const navWidth = ref(savedLayout.navW)
const listWidth = ref(savedLayout.listW)
const resizingPane = ref<'' | 'nav' | 'list'>('')
const collapsedGroups = ref<Set<string>>(new Set())

const persistLayout = () => {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({
      cols: preferredCols.value,
      navW: navWidth.value,
      listW: listWidth.value,
    }))
  } catch {}
}

/**
 * 统一三档折叠状态机（手动 3/2/1 栏、左栏图标轨、容器宽度自适应完全合一）：
 * - 3（三栏）：完整左栏 + 列表 + 阅读器
 * - 2（两栏）：52px 图标轨左栏 + 列表 + 阅读器（窄屏或打开思源侧边栏时自动降级到此档）
 * - 1（单栏）：隐藏左栏与列表，全宽阅读（无选中文章时显示列表）
 */
const layout = computed(() => {
  const w = containerWidth.value || 1200
  const maxCols: PaneCols = w < TWO_MIN_W ? 1 : w < FULL3_MIN_W ? 2 : 3
  const effectiveCols = Math.min(preferredCols.value, maxCols) as PaneCols

  if (effectiveCols === 1) {
    const showReader = !!selectedArticle.value
    return {
      maxCols,
      effectiveCols,
      narrowSingle: maxCols === 1,
      nav: 'hidden' as NavState,
      list: !showReader,
      reader: showReader,
      columns: 'minmax(0, 1fr)',
    }
  }

  const nav: NavState = effectiveCols === 3 ? 'full' : 'rail'
  const effNav = nav === 'rail'
    ? RAIL_W
    : Math.round(Math.min(navWidth.value, Math.max(MIN_NAV_W, Math.min(340, w - MIN_LIST_W - MIN_READER_W - SPLITTER_W * 2))))
  const maxList = Math.max(MIN_LIST_W, Math.min(480, w - effNav - MIN_READER_W - SPLITTER_W * 2))
  const effList = Math.round(Math.min(listWidth.value, maxList))
  return {
    maxCols,
    effectiveCols,
    narrowSingle: false,
    nav,
    list: true,
    reader: true,
    columns: `${effNav}px ${SPLITTER_W}px ${effList}px ${SPLITTER_W}px minmax(0, 1fr)`,
  }
})

const setCols = (cols: PaneCols) => {
  if (cols !== 1) prevMultiCols.value = cols
  preferredCols.value = cols
  persistLayout()
}

const toggleFocusCols = () => setCols(layout.value.effectiveCols === 1 ? prevMultiCols.value : 1)

const startResize = (pane: 'nav' | 'list', e: MouseEvent) => {
  resizingPane.value = pane
  const startX = e.clientX
  const startW = pane === 'nav' ? (layout.value.nav === 'rail' ? RAIL_W : navWidth.value) : listWidth.value
  const onMove = (ev: MouseEvent) => {
    const next = startW + (ev.clientX - startX)
    if (pane === 'nav') {
      if (next < 124) {
        preferredCols.value = 2
      } else {
        preferredCols.value = 3
        navWidth.value = Math.min(340, Math.max(MIN_NAV_W, Math.round(next)))
      }
    } else if (next < 150) {
      preferredCols.value = 1
    } else {
      const w = containerWidth.value || 1200
      const usedNav = (layout.value.nav === 'rail' ? RAIL_W : navWidth.value) + SPLITTER_W
      const maxAllowed = Math.max(MIN_LIST_W, Math.min(480, w - usedNav - MIN_READER_W - SPLITTER_W))
      listWidth.value = Math.min(maxAllowed, Math.max(MIN_LIST_W, Math.round(next)))
    }
  }
  const onUp = () => {
    resizingPane.value = ''
    persistLayout()
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

const resetPaneWidth = (pane: 'nav' | 'list') => {
  if (pane === 'nav') navWidth.value = DEFAULT_NAV_W
  else listWidth.value = DEFAULT_LIST_W
  persistLayout()
}

const feeds = ref<RssFeed[]>([])
const groups = ref<string[]>([])
const allArticles = ref<RssArticle[]>([])
const activeScope = ref('smart:unread')
const selectedArticle = ref<RssArticle | null>(null)
const search = ref('')
const onlyUnread = ref(false)
const syncingFeedIds = ref<Set<string>>(new Set())
const isSyncing = computed(() => syncingFeedIds.value.size > 0)
const failedIcons = ref<Set<string>>(new Set())
const AVATAR_TONES = ['#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#6366f1', '#ef4444']

const markIconFailed = (url?: string) => {
  if (!url || failedIcons.value.has(url)) return
  const next = new Set(failedIcons.value)
  next.add(url)
  failedIcons.value = next
}

const feedInitial = (title?: string) => {
  const s = (title || '').trim()
  const m = s.match(/[\p{L}\p{N}]/u)
  return (m ? m[0] : s[0] || 'R').toUpperCase()
}

const avatarStyle = (key?: string) => {
  const s = key || ''
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return { '--av-c': AVATAR_TONES[Math.abs(h) % AVATAR_TONES.length] }
}

const modal = reactive({
  visible: false,
  tab: 'feed' as 'feed' | 'readLater' | 'opml',
  editingFeed: null as RssFeed | null,
})

const feedMap = computed<Record<string, RssFeed>>(() =>
  Object.fromEntries(feeds.value.map(f => [f.id, f])),
)

const feedUnreadMap = computed<Record<string, number>>(() => {
  const map: Record<string, number> = {}
  for (const a of allArticles.value) {
    if (!a.read) map[a.feedId] = (map[a.feedId] || 0) + 1
  }
  return map
})

const todayStart = () => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

const smartViews = computed(() => {
  const t0 = todayStart()
  return [
    { id: 'all', label: t('all', '全部'), icon: 'inbox', count: allArticles.value.filter(a => !a.read).length },
    { id: 'today', label: t('rssToday', '今日'), icon: 'sun', count: allArticles.value.filter(a => !a.read && a.publishedAt >= t0).length },
    { id: 'unread', label: t('rssUnread', '未读'), icon: 'mail', count: allArticles.value.filter(a => !a.read).length },
    { id: 'starred', label: t('rssStarred', '星标收藏'), icon: 'star', count: allArticles.value.filter(a => a.starred).length },
    { id: 'annotated', label: t('rssAnnotated', '已标注'), icon: 'highlighter', count: allArticles.value.filter(a => (a.annotationCount || 0) > 0).length },
    { id: 'readLater', label: t('rssReadLater', '稍后读'), icon: 'bookmark', count: allArticles.value.filter(a => a.feedId === READ_LATER_FEED_ID || a.readLater).length },
    { id: 'cached', label: t('rssCached', '已缓存'), icon: 'hard-drive', count: allArticles.value.filter(a => a.hasSnapshot).length },
  ]
})

const groupedFeeds = computed(() => {
  const map = new Map<string, RssFeed[]>()
  for (const f of feeds.value) {
    const key = f.group?.trim() || ''
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(f)
  }
  return Array.from(map.entries())
    .sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0].localeCompare(b[0])))
    .map(([name, list]) => ({
      name,
      feeds: list,
      unread: list.reduce((sum, f) => sum + (feedUnreadMap.value[f.id] || 0), 0),
    }))
})

const currentScopeTitle = computed(() => {
  if (activeScope.value.startsWith('smart:')) {
    const id = activeScope.value.slice(6)
    return smartViews.value.find(v => v.id === id)?.label || t('all', '全部')
  }
  if (activeScope.value.startsWith('group:')) return activeScope.value.slice(6)
  if (activeScope.value.startsWith('feed:')) return feedMap.value[activeScope.value.slice(5)]?.title || ''
  return t('all', '全部')
})

const currentViewType = computed<RssViewType>(() => {
  if (activeScope.value.startsWith('feed:')) {
    return feedMap.value[activeScope.value.slice(5)]?.viewType || 'article'
  }
  return 'article'
})

const sessionReadIds = ref<Set<string>>(new Set())

const filteredArticles = computed(() => {
  const scope = activeScope.value
  const t0 = todayStart()
  const q = search.value.trim().toLowerCase()
  const keepRead = sessionReadIds.value
  return allArticles.value.filter(a => {
    if (scope === 'smart:today' && a.publishedAt < t0) return false
    if (scope === 'smart:unread' && a.read && !keepRead.has(a.id)) return false
    if (scope === 'smart:starred' && !a.starred) return false
    if (scope === 'smart:annotated' && !(a.annotationCount || 0)) return false
    if (scope === 'smart:readLater' && a.feedId !== READ_LATER_FEED_ID && !a.readLater) return false
    if (scope === 'smart:cached' && !a.hasSnapshot) return false
    if (scope.startsWith('feed:') && a.feedId !== scope.slice(5)) return false
    if (scope.startsWith('group:')) {
      const g = scope.slice(6)
      if ((feedMap.value[a.feedId]?.group || '') !== g) return false
    }
    if (onlyUnread.value && a.read && !keepRead.has(a.id)) return false
    if (q && !`${a.title} ${a.summary || ''} ${a.author || ''}`.toLowerCase().includes(q)) return false
    return true
  })
})

const showListSkeleton = computed(() => {
  if (filteredArticles.value.length > 0) return false
  if (activeScope.value.startsWith('feed:')) return syncingFeedIds.value.has(activeScope.value.slice(5))
  return isSyncing.value
})

const toggleGroup = (name: string) => {
  const next = new Set(collapsedGroups.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  collapsedGroups.value = next
}

const feedNameOf = (item: RssArticle) =>
  feedMap.value[item.feedId]?.title || item.siteName || (item.feedId === READ_LATER_FEED_ID ? t('rssReadLater', '稍后读') : '')

const proxyThumb = (url: string, pageUrl: string) => rewriteImageUrl(url, pageUrl, true).src || url

const onImgError = (e: Event, originalUrl: string, pageUrl: string) => {
  const img = e.target as HTMLImageElement | null
  if (!img) return
  if (!img.dataset.proxyTried && originalUrl && !img.src.includes('/api/network/download')) {
    img.dataset.proxyTried = '1'
    img.src = buildProxyImageUrl(originalUrl, pageUrl)
    return
  }
  img.style.display = 'none'
}

const relativeTime = (ts?: number) => {
  if (!ts) return ''
  const diff = Math.max(0, Date.now() - ts)
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${Math.max(1, mins)}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

const selectScope = (scope: string) => {
  activeScope.value = scope
  sessionReadIds.value = new Set()
  if (selectMode.value) exitSelectMode()
  if (layout.value.effectiveCols === 1) {
    selectedArticle.value = null
    return
  }
  if (selectedArticle.value && !filteredArticles.value.some(a => a.id === selectedArticle.value?.id)) {
    selectedArticle.value = filteredArticles.value[0] || null
  }
}

const loadAll = async () => {
  const store = await rssStorage.loadFeeds()
  feeds.value = store.feeds
  groups.value = store.groups
  allArticles.value = await rssStorage.loadAllItems(store.feeds.map(f => f.id))
  if (selectedArticle.value) {
    selectedArticle.value = allArticles.value.find(a => a.id === selectedArticle.value?.id) || null
  } else if (layout.value.effectiveCols > 1 && filteredArticles.value.length) {
    selectedArticle.value = filteredArticles.value[0]
  }
}

const syncFeedsInBackground = async (targetFeeds: RssFeed[], notifySummary = true) => {
  const list = targetFeeds.filter(f => !syncingFeedIds.value.has(f.id))
  if (!list.length) return
  const next = new Set(syncingFeedIds.value)
  list.forEach(f => next.add(f.id))
  syncingFeedIds.value = next

  let cursor = 0
  let totalAdded = 0
  let failed = 0
  const concurrency = Math.min(4, list.length)

  const worker = async () => {
    while (cursor < list.length) {
      const feed = list[cursor++]
      const res = await refreshFeed(feed)
      totalAdded += res.added
      if (res.error) failed++
      const updatedSet = new Set(syncingFeedIds.value)
      updatedSet.delete(feed.id)
      syncingFeedIds.value = updatedSet
      await loadAll()
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker))
  if (notifySummary) {
    const msg = failed
      ? t('rssRefreshedWithErr', '已更新 {added} 篇新文章（{failed} 个源失败）', { added: totalAdded, failed })
      : t('rssRefreshed', '已更新 {added} 篇新文章', { added: totalAdded })
    showMessage(msg, 2400)
  }
}

const handleRefreshAll = () => {
  if (!feeds.value.length) return
  void syncFeedsInBackground(feeds.value, true)
}

const handleMarkAllRead = async () => {
  const feedId = activeScope.value.startsWith('feed:') ? activeScope.value.slice(5) : undefined
  await rssStorage.markAllRead(feedId)
  await loadAll()
  showMessage(t('rssMarkedAllRead', '已全部标为已读'), 1500)
}

const handleAddPresets = async () => {
  const created: RssFeed[] = []
  for (const p of RSS_PRESET_FEEDS) {
    if (feeds.value.some(f => f.url === p.url)) continue
    const feed = await addFeedOptimistic(p.url, { title: p.title, group: p.group, viewType: p.viewType, fetchMode: p.fetchMode })
    created.push(feed)
  }
  await onFeedsAdded(created)
}

const onFeedsAdded = async (created: RssFeed[]) => {
  if (!created.length) return
  await loadAll()
  if (created.length === 1) activeScope.value = `feed:${created[0].id}`
  void syncFeedsInBackground(created, true)
}

const openModal = (tab: 'feed' | 'readLater' | 'opml') => {
  modal.editingFeed = null
  modal.tab = tab
  modal.visible = true
}

const openEditFeed = (feed: RssFeed) => {
  modal.editingFeed = feed
  modal.tab = 'feed'
  modal.visible = true
}

const onFeedDeleted = async (feedId: string) => {
  if (activeScope.value === `feed:${feedId}`) activeScope.value = 'smart:all'
  await loadAll()
}

const onReadLaterSaved = async (article: RssArticle) => {
  await loadAll()
  activeScope.value = 'smart:readLater'
  selectedArticle.value = allArticles.value.find(a => a.id === article.id) || article
}

let suppressExternalUntil = 0
const patchArticleOptimistic = async (target: RssArticle, patch: Partial<RssArticle>) => {
  suppressExternalUntil = Date.now() + 800
  onArticleUpdated({ ...target, ...patch })
  const updated = await rssStorage.patchArticle(target.feedId, target.id, patch)
  if (updated) onArticleUpdated(updated)
  if ((patch.starred || patch.readLater) && !(updated || target).hasSnapshot) {
    void backgroundSnapshotArticle(updated || { ...target, ...patch }, feedMap.value[target.feedId]?.contentSelector)
  }
}

const selectMode = ref(false)
const selectedIds = ref<Set<string>>(new Set())
const batchBusy = ref<'' | 'snapshot' | 'clearSnapshot' | 'doc'>('')
const pickedArticles = computed(() => filteredArticles.value.filter(a => selectedIds.value.has(a.id)))
const pickedHasSnapshot = computed(() => pickedArticles.value.some(a => a.hasSnapshot))
const allVisibleSelected = computed(() =>
  filteredArticles.value.length > 0 && filteredArticles.value.every(a => selectedIds.value.has(a.id)),
)
const toggleSelectMode = () => {
  selectMode.value = !selectMode.value
  selectedIds.value = new Set()
}
const exitSelectMode = () => {
  selectMode.value = false
  selectedIds.value = new Set()
}
const togglePick = (id: string) => {
  const next = new Set(selectedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}
const toggleSelectAll = () => {
  selectedIds.value = allVisibleSelected.value ? new Set() : new Set(filteredArticles.value.map(a => a.id))
}

const runBatch = async (action: 'snapshot' | 'clearSnapshot' | 'doc') => {
  const targets = pickedArticles.value
  if (!targets.length || batchBusy.value) return
  batchBusy.value = action
  try {
    if (action === 'snapshot') {
      const n = await batchSnapshotArticles(targets, a => feedMap.value[a.feedId]?.contentSelector, onArticleUpdated)
      showMessage(t('rssBatchSnapshotDone', '已生成 {count} 篇本地快照').replace('{count}', String(n)), 2200)
    } else if (action === 'clearSnapshot') {
      const n = await batchDeleteSnapshots(targets, onArticleUpdated)
      showMessage(t('rssBatchDeleteSnapshotDone', '已清理 {count} 篇本地快照').replace('{count}', String(n)), 2200)
    } else {
      const { imported, failed } = await batchSaveArticlesToDocs(
        targets,
        a => ({ feedTitle: feedNameOf(a), contentSelector: feedMap.value[a.feedId]?.contentSelector }),
        onArticleUpdated,
      )
      const msg = t('rssBatchImportDocDone', '已导入 {count} 篇到思源文档').replace('{count}', String(imported))
      showMessage(failed ? `${msg} (${failed} ${t('failed', '失败')})` : msg, 2500, failed && !imported ? 'error' : 'info')
    }
    exitSelectMode()
  } finally {
    batchBusy.value = ''
  }
}

const onArticleUpdated = (updated: RssArticle) => {
  suppressExternalUntil = Date.now() + 800
  const prev = allArticles.value.find(a => a.id === updated.id)
  if (prev && !prev.read && updated.read && (activeScope.value === 'smart:unread' || onlyUnread.value)) {
    const next = new Set(sessionReadIds.value)
    next.add(updated.id)
    sessionReadIds.value = next
  } else if (!updated.read && sessionReadIds.value.has(updated.id)) {
    const next = new Set(sessionReadIds.value)
    next.delete(updated.id)
    sessionReadIds.value = next
  }
  allArticles.value = allArticles.value.map(a => a.id === updated.id ? updated : a)
  if (selectedArticle.value?.id === updated.id) selectedArticle.value = updated
}

const openArticleInTab = async (article: RssArticle) => {
  const plugin = usePlugin()
  const settings = await settingsManager.get().catch(() => undefined)
  openReaderTab(
    plugin,
    article.title,
    { url: `rss://${article.id}`, bookInfo: { article, feed: feedMap.value[article.feedId] || null } },
    `${plugin.name}rss_reader`,
    settings,
  )
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && selectMode.value) {
    exitSelectMode()
    return
  }
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable) return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === '[') {
    e.preventDefault()
    setCols(layout.value.effectiveCols === 3 ? 2 : 3)
    return
  }
  if (e.key === ']') {
    e.preventDefault()
    toggleFocusCols()
    return
  }
  const list = filteredArticles.value
  if (!list.length) return
  const idx = selectedArticle.value ? list.findIndex(a => a.id === selectedArticle.value?.id) : -1

  if (e.key === 'j' || e.key === 'J') {
    e.preventDefault()
    selectedArticle.value = list[Math.min(list.length - 1, idx + 1)]
  } else if (e.key === 'k' || e.key === 'K') {
    e.preventDefault()
    selectedArticle.value = list[Math.max(0, idx <= 0 ? 0 : idx - 1)]
  } else if ((e.key === 'm' || e.key === 'M') && selectedArticle.value) {
    e.preventDefault()
    void patchArticleOptimistic(selectedArticle.value, { read: !selectedArticle.value.read })
  } else if ((e.key === 's' || e.key === 'S') && selectedArticle.value) {
    e.preventDefault()
    void patchArticleOptimistic(selectedArticle.value, { starred: !selectedArticle.value.starred })
  } else if ((e.key === 'l' || e.key === 'L') && selectedArticle.value && selectedArticle.value.feedId !== READ_LATER_FEED_ID) {
    e.preventDefault()
    void patchArticleOptimistic(selectedArticle.value, { readLater: !selectedArticle.value.readLater })
  } else if ((e.key === 'o' || e.key === 'O') && selectedArticle.value) {
    e.preventDefault()
    void openArticleInTab(selectedArticle.value)
  }
}

let ro: ResizeObserver | null = null
let externalReloadTimer: ReturnType<typeof setTimeout> | null = null
const onExternalRssUpdated = () => {
  if (Date.now() < suppressExternalUntil) return
  if (externalReloadTimer) clearTimeout(externalReloadTimer)
  externalReloadTimer = setTimeout(() => { void loadAll() }, 250)
}
onMounted(() => {
  void loadAll()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('sireader:rss-updated', onExternalRssUpdated)
  if (rootRef.value) {
    containerWidth.value = rootRef.value.clientWidth || 1200
    ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width
      if (w) containerWidth.value = w
    })
    ro.observe(rootRef.value)
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('sireader:rss-updated', onExternalRssUpdated)
  if (externalReloadTimer) clearTimeout(externalReloadTimer)
  ro?.disconnect()
})
</script>

<style scoped>
.rh-root { position: relative; flex: 1; min-height: 0; display: grid; background: var(--b3-theme-background); overflow: hidden; }
.rh-root.is-resizing { user-select: none; cursor: col-resize; }

/* 顶部统一流光进度条 */
.rh-progress-track { position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 20; overflow: hidden; background: color-mix(in srgb, var(--b3-theme-primary) 15%, transparent); }
.rh-progress-bar { width: 35%; height: 100%; background: var(--b3-theme-primary); border-radius: 999px; animation: rh-indeterminate 1.2s ease-in-out infinite; }
@keyframes rh-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(380%); } }

/* 极细拖拽调宽分隔线 */
.rh-splitter { width: 4px; cursor: col-resize; background: transparent; position: relative; z-index: 5; }
.rh-splitter::after { content: ''; position: absolute; top: 0; bottom: 0; left: 1.5px; width: 1px; background: color-mix(in srgb, var(--b3-border-color) 75%, transparent); transition: width .14s, background .14s, left .14s; }
.rh-splitter:hover::after, .rh-root.is-resizing .rh-splitter:hover::after { left: 0.5px; width: 3px; background: var(--b3-theme-primary); }

/* 左栏：完整模式 & 自适应图标轨模式 */
.rh-nav { background: var(--b3-theme-surface); display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.rh-nav-actions { height: 44px; box-sizing: border-box; display: flex; align-items: center; gap: 6px; padding: 0 10px; border-bottom: 1px solid color-mix(in srgb, var(--b3-border-color) 70%, transparent); }
.rh-nav.is-rail .rh-nav-actions { height: auto; flex-direction: column; align-items: center; padding: 8px 0; gap: 6px; }
.rh-add-btn { flex: 1; height: 29px; border-radius: 8px; border: none; background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); font-size: 12.5px; font-weight: 550; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; transition: filter .14s; }
.rh-nav.is-rail .rh-add-btn { flex: none; width: 34px; height: 32px; padding: 0; }
.rh-add-btn:hover { filter: brightness(1.07); }
.rh-add-btn svg { width: 13px; height: 13px; }
.rh-mini-btn { width: 29px; height: 29px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--b3-border-color) 75%, transparent); background: transparent; color: var(--b3-theme-on-surface-variant); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; transition: all .14s; }
.rh-nav.is-rail .rh-mini-btn { width: 34px; height: 30px; border-color: transparent; }
.rh-mini-btn:disabled { opacity: .32; cursor: not-allowed; }
.rh-mini-btn:hover:not(:disabled) { background: var(--b3-list-hover); color: var(--b3-theme-primary); border-color: color-mix(in srgb, var(--b3-theme-primary) 40%, transparent); }
.rh-mini-btn svg { width: 14px; height: 14px; }
.rh-mini-btn.spinning svg { animation: rh-spin .85s linear infinite; }
@keyframes rh-spin { to { transform: rotate(360deg); } }

.rh-nav-scroll { flex: 1; overflow-y: auto; padding: 8px 6px 14px; }
.rh-nav.is-rail .rh-nav-scroll { padding: 8px 0; }
.rh-section { display: flex; flex-direction: column; gap: 2px; }
.rh-nav.is-rail .rh-section { align-items: center; gap: 4px; }
.rh-section-head { display: flex; align-items: center; justify-content: space-between; padding: 4px 8px 6px; }
.rh-section-title { font-size: 11px; font-weight: 600; color: var(--b3-theme-on-surface-light); text-transform: uppercase; letter-spacing: .04em; }
.rh-sync-pill { font-size: 10.5px; padding: 0 6px; height: 16px; line-height: 16px; border-radius: 999px; background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 600; }
.rh-divider { height: 1px; background: color-mix(in srgb, var(--b3-border-color) 70%, transparent); margin: 8px 6px; }
.rh-nav.is-rail .rh-divider { width: 26px; margin: 8px auto; }
.rh-nav-empty { font-size: 12px; color: var(--b3-theme-on-surface-light); padding: 12px 8px; line-height: 1.5; }

.rh-nav-item { position: relative; display: flex; align-items: center; gap: 8px; width: 100%; border: none; background: transparent; color: var(--b3-theme-on-background); padding: 6px 8px; border-radius: 8px; font-size: 12.5px; cursor: pointer; text-align: left; transition: background .12s, color .12s; }
.rh-nav.is-rail .rh-nav-item { width: 36px; height: 34px; padding: 0; justify-content: center; border-radius: 9px; }
.rh-nav-item:hover { background: var(--b3-list-hover); }
.rh-nav-item.on { background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 600; }
.rh-nav.is-rail .rh-nav-item.on::before { content: ''; position: absolute; left: -9px; top: 8px; bottom: 8px; width: 3px; border-radius: 0 3px 3px 0; background: var(--b3-theme-primary); }
.rh-nav-item svg { width: 14px; height: 14px; flex-shrink: 0; opacity: .82; }
.rh-nav.is-rail .rh-nav-item svg { width: 16px; height: 16px; }
.rh-nav-item em, .rh-group-label-btn em { font-style: normal; font-size: 10.5px; color: var(--b3-theme-on-surface-light); padding: 0 5px; border-radius: 999px; background: color-mix(in srgb, var(--b3-theme-on-surface-light) 10%, transparent); font-variant-numeric: tabular-nums; }
.rh-nav-item.on em { background: color-mix(in srgb, var(--b3-theme-primary) 16%, transparent); color: var(--b3-theme-primary); }
.rh-nav-item em.is-rail-badge { position: absolute; top: 1px; right: 0; min-width: 14px; height: 14px; padding: 0 3px; font-size: 9px; line-height: 14px; text-align: center; background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); }
.rh-rail-dot { position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--b3-theme-primary); }
.rh-nav-foot { padding: 6px 10px 8px; border-top: 1px solid color-mix(in srgb, var(--b3-border-color) 65%, transparent); display: flex; justify-content: flex-end; }
.rh-nav.is-rail .rh-nav-foot { padding: 6px 0 8px; justify-content: center; }
.rh-nav-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.rh-group-head { display: flex; align-items: center; margin-top: 4px; border-radius: 8px; transition: background .12s, color .12s; }
.rh-group-head:hover { background: var(--b3-list-hover); }
.rh-group-head.on { background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); }
.rh-group-head.on .rh-group-label-btn em { background: color-mix(in srgb, var(--b3-theme-primary) 16%, transparent); color: var(--b3-theme-primary); }
.rh-group-toggle { width: 26px; height: 26px; margin-left: 2px; border: none; border-radius: 6px; background: transparent; color: inherit; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; flex-shrink: 0; opacity: .82; transition: opacity .14s, color .14s; }
.rh-group-toggle:hover { opacity: 1; color: var(--b3-theme-primary); }
.rh-group-toggle svg { width: 15px; height: 15px; }
.rh-group-label-btn { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; border: none; background: transparent; color: inherit; padding: 5px 8px 5px 2px; font-size: 12px; font-weight: 600; cursor: pointer; text-align: left; }

.rh-feed-item.in-group { padding-left: 24px; }
.rh-feed-icon { width: 16px; height: 16px; border-radius: 4px; object-fit: cover; flex-shrink: 0; }
.rh-nav.is-rail .rh-feed-icon { width: 18px; height: 18px; border-radius: 5px; }
.rh-feed-avatar { width: 16px; height: 16px; border-radius: 4px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; line-height: 1; background: color-mix(in srgb, var(--av-c) 16%, transparent); color: var(--av-c); border: 1px solid color-mix(in srgb, var(--av-c) 24%, transparent); box-sizing: border-box; }
.rh-nav.is-rail .rh-feed-avatar { width: 18px; height: 18px; border-radius: 5px; font-size: 10.5px; }
.rh-spinner { width: 13px; height: 13px; border: 2px solid color-mix(in srgb, var(--b3-theme-primary) 25%, transparent); border-top-color: var(--b3-theme-primary); border-radius: 50%; animation: rh-spin .75s linear infinite; flex-shrink: 0; }
.rh-err-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--b3-theme-error); flex-shrink: 0; }
.rh-edit-trigger { opacity: 0; width: 20px; height: 20px; display: inline-flex; align-items: center; justify-content: center; border-radius: 5px; transition: opacity .12s; }
.rh-feed-item:hover .rh-edit-trigger { opacity: .8; }
.rh-edit-trigger:hover { opacity: 1 !important; background: var(--b3-theme-background); }
.rh-edit-trigger svg { width: 12px; height: 12px; }

/* 中栏：自适应信息流 */
.rh-list-pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--b3-theme-background); }
.rh-list-head { padding: 10px 12px 9px; border-bottom: 1px solid color-mix(in srgb, var(--b3-border-color) 70%, transparent); display: flex; flex-direction: column; gap: 8px; }
.rh-list-title { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.rh-list-title b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 650; }
.rh-count-pill { font-size: 10.5px; color: var(--b3-theme-on-surface-light); padding: 1px 6px; border-radius: 999px; background: var(--b3-theme-surface); font-variant-numeric: tabular-nums; }
.rh-ghost-btn { width: 26px; height: 26px; border: none; background: transparent; color: var(--b3-theme-on-surface-variant); border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; transition: background .12s, color .12s; }
.rh-ghost-btn:hover { background: var(--b3-list-hover); color: var(--b3-theme-primary); }
.rh-ghost-btn.is-danger:hover:not(:disabled) { color: var(--b3-theme-error); }
.rh-ghost-btn:disabled { opacity: .35; cursor: not-allowed; }
.rh-ghost-btn.on { background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); }
.rh-ghost-btn svg { width: 14px; height: 14px; }

.rh-batch-bar { display: flex; align-items: center; gap: 4px; height: 28px; padding: 0 4px; border-radius: 8px; background: color-mix(in srgb, var(--b3-theme-primary) 6%, var(--b3-theme-surface)); }
.rh-batch-count { font-size: 11.5px; color: var(--b3-theme-on-surface-light); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rh-batch-primary { width: 28px; height: 24px; border-radius: 6px; border: none; background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; transition: opacity .12s; }
.rh-batch-primary svg { width: 13.5px; height: 13.5px; }
.rh-batch-primary:hover:not(:disabled) { opacity: .88; }
.rh-batch-primary:disabled { opacity: .4; cursor: not-allowed; }
.rh-card.picked { background: color-mix(in srgb, var(--b3-theme-primary-lightest) 70%, var(--b3-theme-background)); border-color: color-mix(in srgb, var(--b3-theme-primary) 50%, transparent); }
.rh-pick-box { display: inline-flex; align-items: flex-start; padding-top: 2px; color: var(--b3-theme-on-surface-variant); flex-shrink: 0; }
.rh-pick-box.on { color: var(--b3-theme-primary); }
.rh-pick-box svg { width: 14px; height: 14px; }

.rh-layout-seg { display: inline-flex; padding: 2px; border-radius: 7px; background: var(--b3-theme-surface); gap: 1px; flex-shrink: 0; }
.rh-layout-seg button { width: 22px; height: 21px; border: none; border-radius: 5px; background: transparent; color: var(--b3-theme-on-surface-variant); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; transition: all .12s; }
.rh-layout-seg button svg { width: 13px; height: 13px; }
.rh-layout-seg button:hover:not(:disabled) { color: var(--b3-theme-on-background); }
.rh-layout-seg button:disabled { opacity: .32; cursor: not-allowed; }
.rh-layout-seg button.on { background: var(--b3-theme-background); color: var(--b3-theme-primary); box-shadow: 0 1px 2px rgba(0,0,0,.09); }

.rh-chip-btn { height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--b3-border-color) 75%, transparent); background: transparent; color: var(--b3-theme-on-surface-variant); font-size: 11px; cursor: pointer; flex-shrink: 0; transition: all .12s; }
.rh-chip-btn:hover { color: var(--b3-theme-primary); border-color: color-mix(in srgb, var(--b3-theme-primary) 45%, transparent); }
.rh-chip-btn.on { background: var(--b3-theme-primary-lightest); border-color: color-mix(in srgb, var(--b3-theme-primary) 50%, transparent); color: var(--b3-theme-primary); font-weight: 600; }

/* 统一搜索框（对齐 Overview.vue） */
.rh-search-box { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border-radius: 8px; background: color-mix(in srgb, var(--b3-theme-on-surface) 4.5%, transparent); color: var(--b3-theme-on-surface-variant); transition: background .14s, box-shadow .14s; }
.rh-search-box:focus-within { background: var(--b3-theme-background); box-shadow: inset 0 0 0 1px var(--b3-theme-primary); }
.rh-search-icon { width: 12.5px; height: 12.5px; flex-shrink: 0; opacity: .7; }
.rh-search { flex: 1; min-width: 0; border: none; background: transparent; color: var(--b3-theme-on-background); font-size: 12px; outline: none; }
.rh-search::placeholder { color: var(--b3-theme-on-surface-variant); opacity: .75; }
.rh-search-clear { border: none; background: transparent; color: inherit; cursor: pointer; padding: 0; display: inline-flex; align-items: center; }
.rh-search-clear svg { width: 11px; height: 11px; }

/* 外层纯滚动 + 容器查询；内层高度 auto 承载瀑布流/网格，彻底避免定高容器多列向右溢出 */
.rh-list-scroll { flex: 1; overflow-y: auto; overflow-x: hidden; min-width: 0; padding: 10px; container-type: inline-size; container-name: rh-list; background: color-mix(in srgb, var(--b3-theme-surface) 52%, var(--b3-theme-background)); }
.rh-list-inner { width: 100%; display: flex; flex-direction: column; gap: 9px; }
.rh-list-inner.view-media { display: block; column-count: 2; column-gap: 9px; }
.rh-list-inner.view-media .rh-card { display: inline-flex; width: 100%; box-sizing: border-box; break-inside: avoid; margin-bottom: 9px; }
.rh-list-empty { text-align: center; padding: 52px 16px; color: var(--b3-theme-on-surface-light); font-size: 13px; }
.rh-empty-btns { margin-top: 14px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.rh-primary-btn { height: 32px; padding: 0 16px; border-radius: 8px; border: none; background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); cursor: pointer; font-size: 12.5px; font-weight: 500; }
.rh-secondary-btn { height: 32px; padding: 0 16px; border-radius: 8px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); color: var(--b3-theme-on-background); cursor: pointer; font-size: 12.5px; }
.rh-secondary-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }

/* 骨架屏统一脉冲动画 */
.rh-skeleton-card { padding: 12px; border-radius: 11px; background: var(--b3-theme-background); border: 1px solid color-mix(in srgb, var(--b3-border-color) 60%, transparent); display: flex; flex-direction: column; gap: 8px; }
.rh-sk-line { height: 11px; border-radius: 6px; background: linear-gradient(90deg, color-mix(in srgb, var(--b3-theme-on-surface-light) 10%, transparent) 25%, color-mix(in srgb, var(--b3-theme-on-surface-light) 22%, transparent) 50%, color-mix(in srgb, var(--b3-theme-on-surface-light) 10%, transparent) 75%); background-size: 200% 100%; animation: rh-shimmer 1.3s ease-in-out infinite; }
.rh-sk-line.w-40 { width: 42%; height: 9px; }
.rh-sk-line.w-90 { width: 92%; height: 13px; }
.rh-sk-line.w-70 { width: 68%; }
@keyframes rh-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

/* 信息流实体卡片（精致通透层次） */
.rh-card { position: relative; display: flex; flex-direction: column; gap: 8px; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: hidden; padding: 11px 12px; border-radius: 11px; background: var(--b3-theme-background); border: 1px solid color-mix(in srgb, var(--b3-border-color) 68%, transparent); box-shadow: 0 1px 2px rgba(0,0,0,.03); cursor: pointer; transition: transform .16s ease, background .14s, border-color .14s, box-shadow .16s; }
.rh-card:hover { transform: translateY(-1px); border-color: color-mix(in srgb, var(--b3-theme-primary) 38%, var(--b3-border-color)); box-shadow: 0 4px 12px rgba(0,0,0,.06); }
.rh-card.on { background: color-mix(in srgb, var(--b3-theme-primary-lightest) 62%, var(--b3-theme-background)); border-color: color-mix(in srgb, var(--b3-theme-primary) 58%, transparent); box-shadow: 0 2px 10px color-mix(in srgb, var(--b3-theme-primary) 12%, transparent); }
.rh-card.is-media, .rh-card.is-video { padding: 0; gap: 0; }
.rh-card.is-media .rh-card-body, .rh-card.is-video .rh-card-body { padding: 9px 10px 10px; }
.rh-card.is-media .rh-card-foot, .rh-card.is-video .rh-card-foot { padding: 7px 10px 9px; margin-top: 0; }
.rh-card-body { display: flex; align-items: stretch; gap: 11px; min-width: 0; }
.rh-card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.rh-card-meta { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: 11px; color: var(--b3-theme-on-surface-variant); }
.rh-unread-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--b3-theme-primary); box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--b3-theme-primary) 18%, transparent); flex-shrink: 0; }
.rh-card-source { min-width: 0; max-width: 135px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.rh-card-dot { opacity: .4; flex-shrink: 0; }
.rh-card-time { font-variant-numeric: tabular-nums; opacity: .78; white-space: nowrap; flex-shrink: 0; }
.rh-star-pin { color: #f59e0b; display: inline-flex; align-items: center; flex-shrink: 0; }
.rh-star-pin svg { width: 12px; height: 12px; }
.rh-sp { flex: 1; }
.rh-card-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding-top: 7px; border-top: 1px solid color-mix(in srgb, var(--b3-border-color) 45%, transparent); }
.rh-badge { height: 20px; padding: 0 6px; border-radius: 5px; font-size: 10.5px; line-height: 1; font-variant-numeric: tabular-nums; display: inline-flex; align-items: center; gap: 4px; background: color-mix(in srgb, var(--b3-theme-on-surface) 6%, transparent); color: var(--b3-theme-on-surface-variant); white-space: nowrap; }
.rh-badge svg { width: 11px; height: 11px; flex-shrink: 0; }
.rh-badge.is-mark { background: color-mix(in srgb, var(--b3-theme-primary) 12%, transparent); color: var(--b3-theme-primary); font-weight: 500; }
.rh-badge.is-snap { background: color-mix(in srgb, #10b981 12%, transparent); color: #059669; }
.rh-badge.is-doc { background: color-mix(in srgb, var(--b3-theme-on-surface) 7%, transparent); color: var(--b3-theme-on-surface-variant); }
.rh-card-title { margin: 0; font-size: 13px; line-height: 1.46; font-weight: 500; color: color-mix(in srgb, var(--b3-theme-on-background) 74%, transparent); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rh-card.unread .rh-card-title { font-weight: 650; color: var(--b3-theme-on-background); }
.rh-card-summary { margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--b3-theme-on-surface-variant); opacity: .82; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rh-card-thumb { width: 96px; height: 74px; border-radius: 8px; object-fit: cover; flex-shrink: 0; align-self: center; background: var(--b3-theme-surface); border: 1px solid color-mix(in srgb, var(--b3-border-color) 40%, transparent); }
.rh-card-hero { position: relative; width: 100%; overflow: hidden; background: var(--b3-theme-surface); }
.rh-card.is-video .rh-card-hero { aspect-ratio: 16 / 9; }
.rh-card.is-media .rh-card-hero img { width: 100%; height: auto; max-height: 240px; object-fit: cover; display: block; transition: transform .24s ease; }
.rh-card.is-video .rh-card-hero img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .24s ease; }
.rh-card:hover .rh-card-hero img { transform: scale(1.03); }
.rh-play-badge { position: absolute; inset: 0; margin: auto; width: 36px; height: 36px; border-radius: 50%; background: rgba(0,0,0,.52); backdrop-filter: blur(6px); color: #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 10px rgba(0,0,0,.22); }
.rh-play-badge svg { width: 14px; height: 14px; }
.rh-img-count { position: absolute; right: 7px; bottom: 7px; padding: 2px 7px; border-radius: 999px; background: rgba(0,0,0,.54); backdrop-filter: blur(6px); color: #fff; font-size: 10.5px; font-variant-numeric: tabular-nums; }
.rh-social-imgs { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 6px; margin-top: 5px; }
.rh-social-imgs img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 7px; background: var(--b3-theme-surface); }

/* 窄栏自适应（< 270px） */
@container rh-list (max-width: 269px) {
  .rh-list-inner.view-media { column-count: 1; }
  .rh-card { padding: 9px 10px; }
  .rh-card-thumb { width: 72px; height: 58px; }
}
/* 宽栏自适应（>= 460px） */
@container rh-list (min-width: 460px) {
  .rh-list-inner.view-media { column-count: 3; }
  .rh-list-inner.view-video { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 10px; }
  .rh-card-thumb { width: 112px; height: 80px; }
}

.rh-reader-pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.rh-reader-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--b3-theme-on-surface-light); font-size: 13px; padding: 24px; text-align: center; }
.rh-reader-empty svg { width: 40px; height: 40px; opacity: .28; }
</style>
