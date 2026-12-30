<template>
  <div ref="rootRef" class="rr-root" :class="{ 'is-embedded': embedded }">
    <div v-if="loadingContent || fetchingFull" class="rr-progress-track">
      <div class="rr-progress-bar" />
    </div>
    <!-- 顶部极简磨砂工具栏 -->
    <header class="rr-bar">
      <slot name="leading" />
      <div class="rr-mode-seg" role="tablist">
        <button
          type="button"
          class="ariaLabel"
          :class="{ on: mode === 'reader' }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('rssModeReader', '沉浸阅读')"
          @click="mode = 'reader'"
        >
          <MotionIcon icon="book-open-text" />
          <span>{{ t('rssModeReader', '沉浸阅读') }}</span>
        </button>
        <button
          v-if="article.url"
          type="button"
          class="ariaLabel"
          :class="{ on: mode === 'web' }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('rssModeWeb', '原网页')"
          @click="switchToWeb"
        >
          <MotionIcon icon="globe" />
          <span>{{ t('rssModeWeb', '原网页') }}</span>
        </button>
      </div>

      <span class="rr-sp" />

      <div class="rr-actions">
        <button
          v-if="mode === 'reader' && article.url"
          type="button"
          class="rr-btn ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :disabled="fetchingFull"
          :aria-label="t('rssFetchFulltext', '抓取全文并冻结快照')"
          @click="handleFetchFulltext"
        >
          <MotionIcon icon="file-text" />
          <span>{{ fetchingFull ? t('loading', '加载中…') : t('rssFulltext', '全文') }}</span>
        </button>

        <button
          v-if="mode === 'web' && isElectron"
          type="button"
          class="rr-btn is-accent ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :disabled="fetchingFull"
          :aria-label="t('rssCaptureWebTip', '从当前渲染网页提取正文快照到沉浸阅读')"
          @click="captureFromWebview"
        >
          <MotionIcon icon="sparkles" />
          <span>{{ fetchingFull ? t('loading', '加载中…') : t('rssCaptureWeb', '提取快照') }}</span>
        </button>

        <button
          type="button"
          class="rr-icon-btn ariaLabel"
          :class="{ on: article.starred }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="article.starred ? t('rssUnstar', '取消星标') : t('rssStar', '星标收藏')"
          @click="toggleStar"
        >
          <MotionIcon icon="star" :solid="!!article.starred" />
        </button>

        <button
          v-if="article.feedId !== READ_LATER_FEED_ID"
          type="button"
          class="rr-icon-btn ariaLabel"
          :class="{ on: !!article.readLater }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="article.readLater ? t('rssRemoveReadLater', '移出稍后读') : t('rssAddReadLater', '稍后读')"
          @click="toggleReadLater"
        >
          <MotionIcon icon="bookmark" :solid="!!article.readLater" />
        </button>

        <button
          type="button"
          class="rr-icon-btn ariaLabel"
          :class="{ on: !article.read }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="article.read ? t('rssMarkUnread', '标为未读') : t('rssMarkRead', '标为已读')"
          @click="toggleRead"
        >
          <MotionIcon :icon="article.read ? 'mail-open' : 'mail'" />
        </button>

        <button
          v-if="mode === 'reader'"
          type="button"
          class="rr-icon-btn ariaLabel"
          :class="{ on: ttsActive }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('rssListen', '语音朗读')"
          @click="toggleTTS"
        >
          <MotionIcon icon="volume-2" :play="ttsActive" />
        </button>

        <button
          v-if="mode === 'reader' && headings.length"
          type="button"
          class="rr-icon-btn ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('toc', '目录')"
          @click="openUnifiedDock('toc')"
        >
          <MotionIcon icon="list-tree" />
        </button>

        <button
          v-if="mode === 'reader'"
          type="button"
          class="rr-icon-btn ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('rssMarks', '标注与笔记')"
          @click="openUnifiedDock('mark')"
        >
          <MotionIcon icon="highlighter" />
          <em v-if="marks.length" class="rr-badge">{{ marks.length }}</em>
        </button>

        <button
          type="button"
          class="rr-btn ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :disabled="savingDoc"
          :aria-label="article.bindDocId ? t('rssOpenBoundDoc', '打开已保存的思源文档') : t('rssSaveToSiyuan', '存为思源文档')"
          @click="handleSaveOrOpenDoc"
        >
          <MotionIcon :icon="article.bindDocId ? 'file-check' : 'notebook-pen'" />
          <span>{{ savingDoc ? t('saving', '保存中…') : (article.bindDocId ? t('rssSavedDoc', '思源文档') : t('rssSaveDoc', '存思源')) }}</span>
        </button>

        <button
          v-if="embedded"
          type="button"
          class="rr-icon-btn ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('rssOpenInTab', '在独立标签页中阅读')"
          @click="emit('open-tab', article)"
        >
          <MotionIcon icon="app-window" />
        </button>

        <button
          v-if="article.url"
          type="button"
          class="rr-icon-btn ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('online_openExternal', '在浏览器中打开')"
          @click="openExternal"
        >
          <MotionIcon icon="external-link" />
        </button>
      </div>
    </header>

    <!-- 主内容区 -->
    <div class="rr-body">
      <!-- 模式 A：沉浸阅读模式 -->
      <div v-show="mode === 'reader'" ref="scrollRef" class="rr-scroll" @scroll.passive="onReaderScroll">
        <article class="rr-article" :class="'is-trans-' + translateMode" :style="articleStyle">
          <header class="rr-header">
            <div class="rr-meta-top">
              <span v-if="feedTitle" class="rr-source-tag">{{ feedTitle }}</span>
              <span v-if="article.author">{{ article.author }}</span>
              <span>{{ formatDate(article.publishedAt) }}</span>
              <button
                v-if="article.hasSnapshot"
                type="button"
                class="rr-snap-tag ariaLabel"
                data-position="south"
                data-tooltip-encoding="none"
                :aria-label="t('rssDeleteSnapshotTip', '点击删除本地快照')"
                @click="handleDeleteSnapshot"
              >
                <span>{{ t('rssSnapshot', '本地快照') }}</span>
                <MotionIcon icon="x" :animated="false" />
              </button>
            </div>
            <h1 class="rr-title">
              <a v-if="article.url" :href="article.url" target="_blank" rel="noopener noreferrer">{{ translateMode === 'replace' && translatedTitle ? translatedTitle : article.title }}</a>
              <template v-else>{{ translateMode === 'replace' && translatedTitle ? translatedTitle : article.title }}</template>
            </h1>
            <p v-if="translatedTitle && translateMode === 'bilingual'" class="rr-title-trans">{{ translatedTitle }}</p>
          </header>

          <!-- 播客/音频附件常驻播放条 -->
          <div v-if="audioEnclosures.length" class="rr-media-box">
            <div v-for="audio in audioEnclosures" :key="audio.url" class="rr-audio-item">
              <audio :src="audio.url" controls preload="metadata" />
            </div>
          </div>

          <!-- 视频附件播放区 -->
          <div v-if="videoEnclosures.length" class="rr-media-box">
            <video
              v-for="vid in videoEnclosures"
              :key="vid.url"
              :src="vid.url"
              :poster="article.cover || undefined"
              controls
              playsinline
              class="rr-video-player"
            />
          </div>

          <!-- 富媒体清洗正文 -->
          <div v-if="loadingContent" class="rr-skeleton">
            <div class="rr-sk w-85" />
            <div class="rr-sk w-100" />
            <div class="rr-sk w-95" />
            <div class="rr-sk w-60" />
            <div class="rr-sk rr-sk-img" />
            <div class="rr-sk w-100" />
            <div class="rr-sk w-80" />
          </div>
          <div
            v-else
            ref="contentRef"
            class="rr-content"
            v-html="renderedHtml"
            @mouseup="onContentMouseUp"
            @click="onContentClick"
            @contextmenu="onContentContextMenu"
            @pointermove="onContentPointerMove"
            @pointerleave="onContentPointerLeave"
            @pointerdown="onContentPointerDown"
            @error.capture="onContentResourceError"
          />

          <footer v-if="!loadingContent && article.url" class="rr-footer">
            <button type="button" class="rr-foot-btn" @click="handleFetchFulltext">
              {{ t('rssReloadFulltext', '重新抓取全文') }}
            </button>
            <button type="button" class="rr-foot-btn" @click="switchToWeb">
              {{ t('rssViewOriginalWeb', '查看原网页') }}
            </button>
          </footer>
        </article>
      </div>

      <!-- 模式 B：原网页模式（Electron Webview / 浏览器降级） -->
      <div v-show="mode === 'web'" ref="webPaneRef" class="rr-web-pane">
        <div v-if="!isElectron && mode === 'web'" class="rr-web-fallback">
          <iframe v-if="article.url" :src="article.url" class="rr-web-iframe" referrerpolicy="no-referrer" />
        </div>
      </div>

      <!-- 右下角悬浮操作组：全文翻译（上）+ 环形进度回到顶部（下） -->
      <div v-if="mode === 'reader'" class="rr-fab-stack">
        <button
          type="button"
          class="rr-fab ariaLabel"
          :class="{ on: translateMode === 'bilingual' || translating, 'is-replace': translateMode === 'replace' }"
          data-position="west"
          data-tooltip-encoding="none"
          :aria-label="translateBtnLabel"
          @click="handleToggleFullTranslate"
        >
          <svg v-if="translating && translateTotal > 0" class="rr-back-ring" viewBox="0 0 36 36" aria-hidden="true">
            <circle class="rr-back-ring-track" cx="18" cy="18" r="16" />
            <circle
              class="rr-back-ring-fill"
              cx="18"
              cy="18"
              r="16"
              :stroke-dasharray="RING_CIRC"
              :stroke-dashoffset="RING_CIRC * (1 - translateDone / translateTotal)"
            />
          </svg>
          <MotionIcon icon="languages" :size="15" />
        </button>

        <Transition name="rr-top-fade">
          <button
            v-if="showBackTop"
            type="button"
            class="rr-fab ariaLabel"
            data-position="west"
            data-tooltip-encoding="none"
            :aria-label="`${t('rssBackToTop', '回到顶部')} · ${Math.round(readProgress * 100)}%`"
            @click="scrollToTop"
          >
            <svg class="rr-back-ring" viewBox="0 0 36 36" aria-hidden="true">
              <circle class="rr-back-ring-track" cx="18" cy="18" r="16" />
              <circle
                class="rr-back-ring-fill"
                cx="18"
                cy="18"
                r="16"
                :stroke-dasharray="RING_CIRC"
                :stroke-dashoffset="RING_CIRC * (1 - readProgress)"
              />
            </svg>
            <MotionIcon icon="arrow-up" :size="15" />
          </button>
        </Transition>
      </div>
    </div>

    <!-- 统一复用思阅原生标注浮窗（高亮/批注/标签/闪卡/发送到思源/词典/翻译/朗读/快捷键） -->
    <MarkPanel
      ref="markPanelRef"
      :root="scrollRef"
      :book-url="bookUrl"
      :manager="rssMarksAdapter as any"
      :reader="rssReaderBridge"
      :i18n="pluginI18n"
      :tts-controller="tts"
      :tts-config="ttsConfig"
      :can="can"
      :show-upgrade="showUpgrade"
      @copy="handleCopySelection"
      @copy-mark-only="handleCopyMarkOnly"
    />

    <!-- 图片灯箱 -->
    <Teleport to="body">
      <div v-if="lightbox.visible" class="rr-lightbox" @click="lightbox.visible = false">
        <img
          :src="lightbox.src"
          :style="{ transform: `scale(${lightbox.scale})` }"
          @click.stop
          @wheel.prevent="onLightboxWheel"
        />
        <button
          type="button"
          class="rr-lightbox-close ariaLabel"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="t('close', '关闭')"
          @click="lightbox.visible = false"
        ><MotionIcon icon="x" /></button>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { openTab, showMessage } from 'siyuan'
import { t } from '@/i18n'
import { usePlugin } from '@/main'
import { settingsManager } from '@/composables/useSetting'
import { useLicense } from '@/core/license'
import { clearActiveReader, setActiveReader } from '@/epub/helpers'
import type { TOCItem } from '@/epub/types'
import { hoverDictController, normalizeHoverWord } from '@/dict'
import { parseClozeSegments } from '@/flashcard'
import { createTooltip, getColorMap, hideTooltip, showTooltip } from '@/marks/MarkManager'
import MotionIcon from '@/components/ui/MotionIcon.vue'
import MarkPanel from '@/marks/MarkPanel.vue'
import { appendBlockWithRetry } from '@/marks/copy'
import { parseMarkShortcut } from '@/utils/keyboard'
import { translators } from '@/utils/translator'
import { getTTSController } from '@/tts/TTSPlayer'
import type { Annotation } from '@/core/database'
import { applyHighlights, createAnchorFromRange, parseAnchor, serializeAnchor } from './anchor'
import { buildProxyImageUrl, extractHeadingsFromElement, sanitizeArticleHtml, type TocHeading } from './extractor'
import { backgroundSnapshotArticle, fetchAndFreezeArticle, freezeFeedContent, saveArticleToSiyuanDoc } from './fetcher'
import { rssStorage } from './storage'
import { createRssTTSSource } from './ttsSource'
import { READ_LATER_FEED_ID, rssArticleBookUrl, type RssArticle, type RssFeed, type RssTextAnchor } from './types'

const props = defineProps<{
  article: RssArticle
  feed?: RssFeed | null
  embedded?: boolean
  jumpMarkId?: string
}>()

const emit = defineEmits<{
  (e: 'updated', article: RssArticle): void
  (e: 'open-tab', article: RssArticle): void
}>()

const plugin = usePlugin()
const pluginI18n = computed<Record<string, string>>(() => (plugin?.i18n as any) || {})
const { can, showUpgrade } = useLicense(pluginI18n.value)

const rootRef = ref<HTMLElement>()
const scrollRef = ref<HTMLElement>()
const contentRef = ref<HTMLElement>()
const webPaneRef = ref<HTMLElement>()
const markPanelRef = ref<any>(null)

const article = ref<RssArticle>({ ...props.article })
const mode = ref<'reader' | 'web'>(props.feed?.fetchMode === 'web' ? 'web' : 'reader')
const renderedHtml = ref('')
const headings = ref<TocHeading[]>([])
const loadingContent = ref(false)
const fetchingFull = ref(false)
const savingDoc = ref(false)
const marks = ref<Annotation[]>([])
const revealedMasks = ref<Set<string>>(new Set())

const isElectron = typeof window !== 'undefined' && Boolean((window as any).require || navigator.userAgent.includes('Electron'))
let webviewEl: any = null

const tts = getTTSController()
const ttsActive = computed(() => tts.isActive.value)
const feedTitle = computed(() => props.feed?.title || article.value.siteName || '')
const bookUrl = computed(() => rssArticleBookUrl(article.value.id))

const audioEnclosures = computed(() => (article.value.enclosures || []).filter(e => e.type.startsWith('audio/')))
const videoEnclosures = computed(() => (article.value.enclosures || []).filter(e => e.type.startsWith('video/')))

const readerSettings = ref<any>({})
const ttsConfig = computed(() => ({ ...(readerSettings.value?.tts || {}), enabled: readerSettings.value?.tts?.enabled !== false }))
const articleStyle = computed(() => ({
  '--rr-font-size': `${Number(readerSettings.value?.fontSize || 16)}px`,
  '--rr-line-height': String(readerSettings.value?.lineHeight || 1.8),
  '--rr-font-family': readerSettings.value?.fontFamily && readerSettings.value.fontFamily !== 'default' ? readerSettings.value.fontFamily : 'inherit',
}))

const lightbox = reactive({ visible: false, src: '', scale: 1 })

const formatDate = (ts?: number) => {
  if (!ts) return ''
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const updateArticleLocal = async (patch: Partial<RssArticle>, target = article.value) => {
  const optimistic: RssArticle = { ...target, ...patch }
  if (article.value.id === target.id) article.value = optimistic
  emit('updated', optimistic)
  const next = await rssStorage.patchArticle(target.feedId, target.id, patch)
  if (next && article.value.id === target.id) {
    article.value = next
    emit('updated', next)
  }
  if ((patch.starred || patch.readLater) && !(next || optimistic).hasSnapshot) {
    void backgroundSnapshotArticle(next || optimistic, props.feed?.contentSelector)
  }
}

// ===== 统一标注适配层（100% 兼容 MarkPanel & ReaderMarks） =====
const markListeners = new Set<() => void>()
const notifyMarkListeners = () => { markListeners.forEach(fn => { try { fn() } catch {} }) }

const mapToReaderMark = (m: Annotation) => ({
  id: m.id,
  type: (m.type === 'note' ? 'note' : 'highlight') as 'highlight' | 'note',
  format: 'epub' as const,
  cfi: m.loc || m.cfi || '',
  text: m.text || '',
  note: m.note || '',
  tags: m.tags || [],
  color: (m.color || 'yellow') as any,
  style: (m.style || m.data?.style || 'highlight') as any,
  flashcard: m.data?.flashcard,
  timestamp: m.created || Date.now(),
  blockId: m.block || '',
  chapter: m.chapter || article.value.title,
  customOrder: m.customOrder,
})

const persistMarks = async (nextMarks: Annotation[]) => {
  marks.value = nextMarks
  renderHighlights()
  notifyMarkListeners()
  try {
    await rssStorage.saveAnnotations(article.value, nextMarks)
    await updateArticleLocal({ annotationCount: nextMarks.length })
  } catch (err: any) {
    showMessage(`${t('saveFailed', '保存失败')}: ${err?.message || err}`, 3000, 'error')
  }
}

const buildBacklink = (markId?: string) =>
  `sireader://open?url=${encodeURIComponent(bookUrl.value)}${markId ? `&id=${encodeURIComponent(markId)}` : ''}`

const formatMarkMd = (m: { id?: string; text?: string; note?: string }) => {
  const link = `[${article.value.title}](${buildBacklink(m.id)})`
  return `> ${(m.text || '').replace(/\n/g, '\n> ')}\n>\n> —— ${link}${m.note ? `\n\n${m.note}` : ''}`
}

const createAndSaveMark = async (
  pos: string,
  text: string,
  color = 'yellow',
  style = 'highlight',
  note = '',
  tags: string[] = [],
  extra: Record<string, any> = {},
) => {
  const now = Date.now()
  const item: Annotation = {
    id: `rssm-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    book: bookUrl.value,
    type: note.trim() ? 'note' : 'highlight',
    loc: pos,
    cfi: pos,
    text: text.trim(),
    note: note.trim(),
    tags,
    color,
    style,
    data: {
      style,
      anchor: parseAnchor(pos),
      ...(extra.flashcard ? { flashcard: extra.flashcard } : {}),
    },
    created: now,
    updated: now,
    chapter: article.value.title,
    block: extra.blockId || '',
    format: 'epub',
  }
  await persistMarks([...marks.value, item])
  void ensureSnapshotBeforeMark()
  if (article.value.bindDocId && !extra.blockId) {
    void appendBlockWithRetry(formatMarkMd(item), article.value.bindDocId)
  }
  return mapToReaderMark(item)
}

const rssMarksAdapter = {
  getBookmarks: () => [],
  getAnnotations: () => marks.value.map(mapToReaderMark),
  getAll: () => marks.value.map(mapToReaderMark),
  on: (_ev: string, fn: () => void) => { markListeners.add(fn); return () => markListeners.delete(fn) },
  off: (_ev: string, fn: () => void) => { markListeners.delete(fn) },
  addHighlight: async (pos: string, text: string, color = 'yellow', style = 'highlight', _rects?: any, _offset?: any, tags?: string[], extra?: any) =>
    createAndSaveMark(pos, text, color, style, extra?.note || '', tags || [], extra || {}),
  addNote: async (pos: string, note: string, text: string, color = 'yellow', style = 'highlight', _rects?: any, _offset?: any, tags?: string[]) =>
    createAndSaveMark(pos, text, color, style, note, tags || []),
  updateMark: async (target: any, patch: any) => {
    const id = typeof target === 'string' ? target : target?.id
    if (!id) return null
    const next = marks.value.map(m => {
      if (m.id !== id) return m
      const nextNote = patch.note !== undefined ? (patch.note || '') : (m.note || '')
      const nextStyle = patch.style !== undefined ? patch.style : (m.style || m.data?.style || 'highlight')
      return {
        ...m,
        ...(patch.text !== undefined ? { text: patch.text } : {}),
        note: nextNote,
        type: (nextNote.trim() ? 'note' : 'highlight') as Annotation['type'],
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        style: nextStyle,
        ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
        ...(patch.blockId !== undefined ? { block: patch.blockId } : {}),
        data: {
          ...(m.data || {}),
          style: nextStyle,
          ...(patch.flashcard !== undefined ? { flashcard: patch.flashcard } : {}),
        },
        updated: Date.now(),
      }
    })
    await persistMarks(next)
    const found = next.find(m => m.id === id)
    return found ? mapToReaderMark(found) : null
  },
  deleteMark: async (target: any) => {
    const id = typeof target === 'string' ? target : target?.id
    if (!id) return false
    const next = marks.value.filter(m => m.id !== id)
    if (next.length === marks.value.length) return false
    await persistMarks(next)
    return true
  },
  removeMark: async (target: any) => rssMarksAdapter.deleteMark(target),
  isMaskRevealed: (id: string) => revealedMasks.value.has(id),
  toggleMask: (target: any) => {
    const id = typeof target === 'string' ? target : target?.id
    if (!id) return
    const next = new Set(revealedMasks.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    revealedMasks.value = next
    renderHighlights()
  },
}

/** 将扁平标题列表构建为标准嵌套 TOCItem 树，直连思阅侧边栏 ReaderToc */
const buildTocTree = (list: TocHeading[]): TOCItem[] => {
  const roots: TOCItem[] = []
  const stack: Array<{ level: number; item: TOCItem }> = []
  for (const h of list) {
    const item: TOCItem = { label: h.text, href: `#${h.id}` }
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop()
    if (stack.length) {
      const parent = stack[stack.length - 1].item
      ;(parent.subitems ||= []).push(item)
    } else {
      roots.push(item)
    }
    stack.push({ level: h.level, item })
  }
  return roots
}

const relocateListeners = new Set<(e: any) => void>()
let scrollRaf = 0
let lastActiveHref = ''

const emitRelocate = (href: string) => {
  if (!href || href === lastActiveHref) return
  lastActiveHref = href
  const ev = { detail: { tocItem: { href } } }
  relocateListeners.forEach(fn => { try { fn(ev) } catch {} })
}

const RING_CIRC = 2 * Math.PI * 16
const readProgress = ref(0)
const showBackTop = ref(false)

// ===== 全文翻译（双语对照 / 源头原生 Text 节点替换，100% 保留表格/加粗/链接/代码等全部排版） =====
type TranslateMode = 'off' | 'bilingual' | 'replace'
interface TranslatedTextEntry { node: Text; orig: string; trans: string }
const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, td, th, dt, dd, blockquote, figcaption, summary, div'
const translating = ref(false)
const hasTranslation = ref(false)
const translateMode = ref<TranslateMode>('off')
const translatedTitle = ref('')
const translateDone = ref(0)
const translateTotal = ref(0)
const translatedEntries: TranslatedTextEntry[] = []
let translateSeq = 0

const translateBtnLabel = computed(() => {
  if (translating.value) return `${t('rssTranslating', '正在翻译')} ${translateDone.value}/${translateTotal.value}`
  if (hasTranslation.value) {
    if (translateMode.value === 'bilingual') return t('rssTransBilingual', '双语对照 · 点击切换为译文替换')
    if (translateMode.value === 'replace') return t('rssTransReplace', '译文替换 · 点击恢复原文')
    return t('rssTransOriginal', '原文模式 · 点击显示双语对照')
  }
  return t('rssTranslateArticle', '全文翻译')
})

const isAlreadyTargetLang = (text: string, lang: string, minLen = 4) => {
  const clean = text.replace(/https?:\/\/\S+|\s+/g, '')
  if (clean.length < minLen) return true
  if (lang.startsWith('zh')) {
    const cjk = (clean.match(/[\u4e00-\u9fff]/g) || []).length
    return cjk / clean.length > 0.45
  }
  if (lang === 'en') {
    const latin = (clean.match(/[A-Za-z]/g) || []).length
    return latin / clean.length > 0.85
  }
  return false
}

/** 源头切换所有已译 Text 节点为原文或译文（零破坏任何 DOM 结构、表格、链接、加粗与标注） */
const applyTextNodeMode = (mode: TranslateMode) => {
  const useTrans = mode === 'replace'
  for (const item of translatedEntries) {
    if (item.node.isConnected) item.node.nodeValue = useTrans ? item.trans : item.orig
  }
}

const resetTranslation = () => {
  translateSeq++
  applyTextNodeMode('off')
  translatedEntries.length = 0
  translating.value = false
  hasTranslation.value = false
  translateMode.value = 'off'
  translatedTitle.value = ''
  translateDone.value = 0
  translateTotal.value = 0
  contentRef.value?.querySelectorAll('.rr-trans-block').forEach(el => el.remove())
}

const collectTextNodes = (container: HTMLElement) => {
  const list: Text[] = []
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  for (let cur = walker.nextNode() as Text | null; cur; cur = walker.nextNode() as Text | null) {
    if (!cur.nodeValue?.trim()) continue
    if (cur.parentElement?.closest('pre, code, kbd, samp, var, script, style, button, svg, math, .rr-trans-block')) continue
    list.push(cur)
  }
  return list
}

const formatWithSpaces = (orig: string, translated: string) => {
  const lead = orig.match(/^\s*/)?.[0] || ''
  const trail = orig.match(/\s*$/)?.[0] || ''
  return `${lead}${translated.trim()}${trail}`
}

/** 翻译一组属于同一容器的原生 Text 节点，并按容器类型生成双语对照节点（表格内嵌、块级后置） */
const translateBlockGroup = async (
  block: HTMLElement,
  origNodes: Text[],
  translate: (s: string) => Promise<string>,
  seq: number,
) => {
  const parts = origNodes.map(n => n.nodeValue!.trim().replace(/\s+/g, ' '))
  const joined = parts.join('\n')
  const res = (await translate(joined))?.trim()
  if (seq !== translateSeq || !res || res === joined) return false

  let translatedParts = res.split(/\r?\n/)
  if (translatedParts.length !== origNodes.length) {
    translatedParts = await Promise.all(parts.map(p => translate(p).then(r => r?.trim() || p).catch(() => p)))
    if (seq !== translateSeq) return false
  }

  const nextValues = origNodes.map((n, i) => formatWithSpaces(n.nodeValue || '', translatedParts[i] || parts[i]))
  if (nextValues.every((v, i) => v === origNodes[i].nodeValue)) return false

  // 1. 生成双语对照块：直接克隆原容器并就地替换其对应 Text 节点，100% 保留加粗/斜体/链接/行内代码
  const isCell = block.tagName === 'TD' || block.tagName === 'TH'
  const isContainerWrapper = !isCell && Boolean(block.querySelector('p, h1, h2, h3, h4, h5, h6, li, table, blockquote, pre'))
  if (isContainerWrapper) {
    const inline = document.createElement('div')
    inline.className = 'rr-trans-block'
    inline.textContent = translatedParts.join(' ')
    block.appendChild(inline)
  } else {
    const clone = block.cloneNode(true) as HTMLElement
    clone.removeAttribute('id')
    clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'))
    clone.querySelectorAll('button').forEach(n => n.remove())
    clone.querySelectorAll('mark.sr-rss-hl').forEach(m => m.replaceWith(...Array.from(m.childNodes)))
    const cloneNodes = collectTextNodes(clone)
    if (cloneNodes.length === origNodes.length) {
      cloneNodes.forEach((n, i) => { n.nodeValue = nextValues[i] })
    } else {
      clone.textContent = translatedParts.join(' ')
    }
    if (isCell) {
      const cellBox = document.createElement('div')
      cellBox.className = 'rr-trans-block is-cell'
      cellBox.append(...Array.from(clone.childNodes))
      block.appendChild(cellBox)
    } else {
      clone.classList.add('rr-trans-block')
      block.insertAdjacentElement('afterend', clone)
    }
  }

  // 2. 记录原 Text 节点的原文/译文映射，替换模式下直接原地改写 nodeValue，零 DOM 破坏
  origNodes.forEach((node, i) => {
    const entry: TranslatedTextEntry = { node, orig: node.nodeValue || '', trans: nextValues[i] }
    translatedEntries.push(entry)
    if (translateMode.value === 'replace' && node.isConnected) node.nodeValue = entry.trans
  })
  return true
}

const handleToggleFullTranslate = async () => {
  if (translating.value) {
    translateSeq++
    translating.value = false
    if (translatedEntries.length || translatedTitle.value) hasTranslation.value = true
    else translateMode.value = 'off'
    return
  }
  if (hasTranslation.value) {
    const next: TranslateMode = translateMode.value === 'bilingual' ? 'replace' : translateMode.value === 'replace' ? 'off' : 'bilingual'
    translateMode.value = next
    applyTextNodeMode(next)
    return
  }
  const root = contentRef.value
  if (!root) return

  const liveSettings = (window as any).__sireader_settings || readerSettings.value || {}
  const rawEngine = liveSettings?.translation?.engine as keyof typeof translators | undefined
  const engineKey: keyof typeof translators = rawEngine && translators[rawEngine] ? rawEngine : 'azure'
  const targetLang = liveSettings?.translation?.targetLang || 'zh-CN'
  const engine = translators[engineKey]
  const seq = ++translateSeq

  // 从源头遍历整篇所有可见 Text 节点并按最近块级容器自动分组（覆盖段落/标题/列表/引用/表格单元格/自定义 div）
  const groups = new Map<HTMLElement, Text[]>()
  for (const node of collectTextNodes(root)) {
    const host = (node.parentElement?.closest(BLOCK_SELECTOR) as HTMLElement | null) || root
    const bucket = groups.get(host)
    if (bucket) bucket.push(node)
    else groups.set(host, [node])
  }

  const tasks: Array<() => Promise<void>> = []
  const rawTitle = article.value.title?.trim() || ''
  if (rawTitle && !isAlreadyTargetLang(rawTitle, targetLang)) {
    tasks.push(async () => {
      const res = (await engine.translate(rawTitle, targetLang))?.trim()
      if (seq === translateSeq && res && res !== rawTitle) translatedTitle.value = res
    })
  }
  for (const [block, nodes] of groups) {
    const minLen = block.tagName === 'TD' || block.tagName === 'TH' ? 2 : 4
    const combined = nodes.map(n => n.nodeValue?.trim() || '').join(' ').trim()
    if (isAlreadyTargetLang(combined, targetLang, minLen)) continue
    tasks.push(async () => {
      await translateBlockGroup(block, nodes, s => engine.translate(s, targetLang), seq)
    })
  }
  if (!tasks.length) return

  translating.value = true
  translateMode.value = 'bilingual'
  translateDone.value = 0
  translateTotal.value = tasks.length
  let cursor = 0
  let succeeded = 0

  const worker = async () => {
    while (cursor < tasks.length && seq === translateSeq) {
      const task = tasks[cursor++]
      try { await task(); succeeded++ } catch {}
      if (seq === translateSeq) translateDone.value++
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, worker))
  if (seq !== translateSeq) return
  translating.value = false
  if (succeeded > 0) {
    hasTranslation.value = true
  } else {
    translateMode.value = 'off'
    showMessage(t('translateFailed', '翻译失败，请在设置中检查翻译引擎'), 2800, 'error')
  }
}

const updateScrollMetrics = () => {
  const container = scrollRef.value
  if (!container) return
  const max = Math.max(0, container.scrollHeight - container.clientHeight)
  readProgress.value = max > 0 ? Math.min(1, Math.max(0, container.scrollTop / max)) : 0
  showBackTop.value = container.scrollTop > 160
}

const scrollToTop = () => {
  scrollRef.value?.scrollTo({ top: 0, behavior: 'smooth' })
}

const onReaderScroll = () => {
  markPanelRef.value?.closeAll?.()
  if (!scrollRef.value || scrollRaf) return
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0
    const container = scrollRef.value
    if (!container) return
    updateScrollMetrics()
    if (!headings.value.length) return
    const top = container.getBoundingClientRect().top + 80
    let activeId = headings.value[0]?.id || ''
    for (const h of headings.value) {
      const el = contentRef.value?.querySelector<HTMLElement>(`#${CSS.escape(h.id)}`)
      if (el && el.getBoundingClientRect().top <= top) activeId = h.id
      else if (el) break
    }
    if (activeId) emitRelocate(`#${activeId}`)
  })
}

const rssReaderBridge = {
  marks: rssMarksAdapter,
  book: { toc: [] as TOCItem[], metadata: { title: '', author: '' } },
  getMarks: () => rssMarksAdapter,
  getBookUrl: () => bookUrl.value,
  getBook: () => rssReaderBridge.book,
  getView: () => rssReaderBridge,
  getCFI: (_index: number, range: Range) => {
    if (!contentRef.value) return ''
    const anchor = createAnchorFromRange(contentRef.value, range)
    return anchor ? serializeAnchor(anchor) : ''
  },
  resolveCFI: (cfi: string) => {
    const found = marks.value.find(m => m.id === cfi || m.loc === cfi || m.cfi === cfi)
    return {
      index: 0,
      anchor: () => found ? contentRef.value?.querySelector<HTMLElement>(`mark.sr-rss-hl[data-mark-id="${CSS.escape(found.id)}"]`) || null : null,
    }
  },
  renderer: {
    primaryIndex: 0,
    getContents: () => (contentRef.value ? [{ doc: document, index: 0 }] : []),
  },
  addEventListener: (type: string, fn: any) => { if (type === 'relocate' && typeof fn === 'function') relocateListeners.add(fn) },
  removeEventListener: (type: string, fn: any) => { if (type === 'relocate') relocateListeners.delete(fn) },
  goTo: (target: any) => {
    if (typeof target === 'string' && target.startsWith('#')) {
      const id = target.slice(1)
      scrollToHeading(id)
      emitRelocate(target)
      return
    }
    const id = typeof target === 'object' ? target?.id : ''
    if (id) {
      scrollToMark(id)
      return
    }
    const loc = typeof target === 'string' ? target : target?.cfi
    const found = loc ? marks.value.find(m => m.id === loc || m.loc === loc || m.cfi === loc) : null
    if (found) scrollToMark(found.id)
  },
}

/** 同步当前 RSS 阅读器为全局活动阅读器（同时打通侧边栏目录与标注） */
const syncActiveRssReader = () => {
  rssReaderBridge.book = {
    toc: buildTocTree(headings.value),
    metadata: { title: article.value.title, author: article.value.author || '' },
  }
  setActiveReader(rssReaderBridge as any, rssReaderBridge as any, readerSettings.value, bookUrl.value)
  window.dispatchEvent(new CustomEvent('sireader:tab-switched'))
}

/** 统一开关思阅侧边栏指定面板（已打开且在目标页则关闭，否则打开并切换） */
const openUnifiedDock = (tab: 'toc' | 'mark') => {
  syncActiveRssReader()
  const dockBtn = document.querySelector<HTMLElement>(`.dock__item[data-type="${plugin.name}reader"]`)
  const isOpen = !!dockBtn?.classList.contains('dock__item--active')
  if (isOpen && (window as any).__sireader_dock_tab === tab) {
    dockBtn?.click()
    return
  }
  ;(window as any).__sireader_pending_dock_tab = tab
  if (!isOpen) dockBtn?.click()
  window.dispatchEvent(new CustomEvent('sireader:switch-dock-tab', { detail: { tab } }))
}

const loadMarks = async () => {
  try {
    marks.value = await rssStorage.loadAnnotations(article.value.id)
    await nextTick()
    renderHighlights()
    notifyMarkListeners()
  } catch {
    marks.value = []
    notifyMarkListeners()
  }
}

const renderHighlights = () => {
  if (!contentRef.value) return
  const list = marks.value
    .map(m => {
      const fc = m.data?.flashcard
      const style = m.style || m.data?.style || 'highlight'
      const fcKind = fc?.kind as string | undefined
      const clozeWords = fcKind === 'cloze'
        ? parseClozeSegments(fc.clozeText || '').filter(s => s.blank).map(s => s.text)
        : undefined
      return {
        id: m.id,
        anchor: parseAnchor(m.loc || m.cfi || ''),
        color: m.color || 'yellow',
        style,
        note: m.note,
        flashcardKind: fcKind,
        clozeWords,
        revealed: revealedMasks.value.has(m.id),
      }
    })
    .filter((item): item is NonNullable<typeof item> & { anchor: RssTextAnchor } => Boolean(item.anchor))
  applyHighlights(contentRef.value, list)
}

const enhanceCodeBlocks = () => {
  if (!contentRef.value) return
  contentRef.value.querySelectorAll('pre').forEach(pre => {
    if (pre.querySelector('.rr-code-copy')) return
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'rr-code-copy'
    btn.textContent = t('copy', '复制')
    btn.addEventListener('click', e => {
      e.stopPropagation()
      const text = pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
      navigator.clipboard.writeText(text).then(() => showMessage(t('copied', '已复制'), 1500))
    })
    pre.appendChild(btn)
  })
}

const refreshContentStructure = () => {
  if (!contentRef.value) return
  headings.value = extractHeadingsFromElement(contentRef.value)
  enhanceCodeBlocks()
  lastActiveHref = ''
  if (isTabFocused) syncActiveRssReader()
}

let loadSeq = 0
const loadArticleContent = async () => {
  const seq = ++loadSeq
  const current = article.value
  loadingContent.value = true
  markPanelRef.value?.closeAll?.()
  // 点开阅读即标为已读（不依赖后续全文抓取或标注加载，防止异常漏标）
  if (!current.read) void updateArticleLocal({ read: true }, current)
  try {
    let html = ''
    if (current.hasSnapshot) {
      html = (await rssStorage.loadSnapshot(current.id)) || ''
    }
    if (seq !== loadSeq) return
    if (!html && props.feed?.fetchMode === 'fulltext' && current.url) {
      try {
        const res = await fetchAndFreezeArticle(current, { contentSelector: props.feed.contentSelector })
        if (seq !== loadSeq) return
        html = res.html
        article.value = { ...res.updated, read: article.value.read }
        emit('updated', article.value)
      } catch {}
    }
    if (seq !== loadSeq) return
    if (!html) {
      const sanitized = sanitizeArticleHtml(current.feedContent || `<p>${current.summary || ''}</p>`, current.url)
      html = sanitized.html
    }
    renderedHtml.value = html
    // 必须先关闭骨架屏让 v-else 的 contentRef 挂载，再提取目录、挂代码块按钮与恢复高亮！
    loadingContent.value = false
    await nextTick()
    if (seq !== loadSeq) return
    if (scrollRef.value) scrollRef.value.scrollTop = 0
    readProgress.value = 0
    showBackTop.value = false
    refreshContentStructure()
    await loadMarks()
    if (seq !== loadSeq) return
    if (props.jumpMarkId) {
      scrollToMark(props.jumpMarkId)
      updateScrollMetrics()
    }
  } finally {
    if (seq === loadSeq) loadingContent.value = false
  }
}

const handleFetchFulltext = async () => {
  if (!article.value.url || fetchingFull.value) return
  fetchingFull.value = true
  try {
    const res = await fetchAndFreezeArticle(article.value, { contentSelector: props.feed?.contentSelector, force: true })
    if (!res.html) {
      showMessage(t('rssFulltextEmpty', '未能提取到正文，可切换原网页阅读'), 3000, 'error')
      return
    }
    article.value = res.updated
    resetTranslation()
    renderedHtml.value = res.html
    emit('updated', article.value)
    await nextTick()
    refreshContentStructure()
    renderHighlights()
    showMessage(t('rssFulltextDone', '已抓取全文并保存本地快照'), 2000)
  } catch (err: any) {
    showMessage(`${t('rssFulltextFailed', '抓取全文失败')}: ${err?.message || err}`, 3500, 'error')
  } finally {
    fetchingFull.value = false
  }
}

const mountWebview = () => {
  if (!isElectron || !webPaneRef.value || !article.value.url) return
  if (webviewEl) {
    if (webviewEl.getAttribute('src') !== article.value.url) webviewEl.setAttribute('src', article.value.url)
    return
  }
  const wv = document.createElement('webview') as any
  wv.setAttribute('src', article.value.url)
  wv.setAttribute('allowpopups', '')
  wv.style.cssText = 'width:100%;height:100%;border:none;'
  webPaneRef.value.innerHTML = ''
  webPaneRef.value.appendChild(wv)
  webviewEl = wv
}

const switchToWeb = () => {
  mode.value = 'web'
  void nextTick(mountWebview)
}

/** 从 Electron <webview> 当前渲染态 DOM 一键提取快照（攻克 SPA / 登录墙） */
const captureFromWebview = async () => {
  if (!webviewEl?.executeJavaScript || fetchingFull.value) return
  fetchingFull.value = true
  try {
    const rawHtml = await webviewEl.executeJavaScript('document.documentElement.outerHTML')
    if (!rawHtml) throw new Error('Empty page')
    const res = await fetchAndFreezeArticle(article.value, { contentSelector: props.feed?.contentSelector, force: true, rawHtml })
    article.value = res.updated
    resetTranslation()
    renderedHtml.value = res.html
    mode.value = 'reader'
    emit('updated', article.value)
    await nextTick()
    refreshContentStructure()
    renderHighlights()
    showMessage(t('rssCaptureDone', '已从渲染网页提取快照'), 2000)
  } catch (err: any) {
    showMessage(`${t('rssCaptureFailed', '提取快照失败')}: ${err?.message || err}`, 3500, 'error')
  } finally {
    fetchingFull.value = false
  }
}

const handleDeleteSnapshot = async () => {
  if (!article.value.hasSnapshot) return
  const updated = await rssStorage.deleteSnapshot(article.value.feedId, article.value.id)
  article.value = updated || { ...article.value, hasSnapshot: false }
  emit('updated', article.value)
  const sanitized = sanitizeArticleHtml(article.value.feedContent || `<p>${article.value.summary || ''}</p>`, article.value.url)
  resetTranslation()
  renderedHtml.value = sanitized.html
  await nextTick()
  refreshContentStructure()
  renderHighlights()
  showMessage(t('rssSnapshotDeleted', '已删除本地快照'), 1800)
}

const toggleStar = () => updateArticleLocal({ starred: !article.value.starred })
const toggleReadLater = () => updateArticleLocal({ readLater: !article.value.readLater })
const toggleRead = () => updateArticleLocal({ read: !article.value.read })
const openExternal = () => article.value.url && window.open(article.value.url, '_blank', 'noopener,noreferrer')

const toggleTTS = () => {
  if (!contentRef.value) return
  void tts.toggle(() => createRssTTSSource(contentRef.value!), ttsConfig.value, undefined, article.value.title)
}

// ===== 悬停查词接入（与 EPUB 阅读器同源） =====
let hoverX = -1, hoverY = -1
const resolveHoverWordAt = (x: number, y: number) => {
  const container = contentRef.value
  if (!container) return null
  const sel = document.getSelection() as (Selection & { modify?: (a: string, d: string, g: string) => void }) | null
  if (!sel?.modify) return null
  const pos = (document as any).caretPositionFromPoint?.(x, y)
  const range = pos ? null : document.caretRangeFromPoint?.(x, y)
  const node: Node | null = pos ? pos.offsetNode : range?.startContainer ?? null
  const offset: number = pos ? pos.offset : range?.startOffset ?? 0
  if (!node || node.nodeType !== Node.TEXT_NODE || !container.contains(node)) return null
  const text = node.textContent || ''
  if (!/\p{L}/u.test(text[offset] || text[offset - 1] || '')) return null
  ;(document as any).__sireaderHoverSelecting = true
  try {
    sel.collapse(node, Math.min(offset + (/\p{L}/u.test(text[offset] || '') ? 1 : 0), text.length))
    sel.modify('move', 'backward', 'word')
    sel.modify('extend', 'forward', 'word')
    const word = normalizeHoverWord(sel.toString())
    const rect = word && sel.rangeCount
      ? Array.from(sel.getRangeAt(0).getClientRects()).find(r => r.width > 0 && r.height > 0 && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 6 && y <= r.bottom + 6)
      : null
    if (!word || !rect) {
      sel.removeAllRanges()
      ;(document as any).__sireaderHoverSelecting = false
      return null
    }
    return { word, anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } }
  } catch {
    sel.removeAllRanges()
    ;(document as any).__sireaderHoverSelecting = false
    return null
  }
}

const clearHoverSelection = () => {
  if (!(document as any).__sireaderHoverSelecting) return
  ;(document as any).__sireaderHoverSelecting = false
  document.getSelection()?.removeAllRanges()
}

// ===== 复用思阅原生标注悬停弹窗（与 EPUB MarkManager 像素级一致） =====
const colorMap = getColorMap()
let noteTooltipEl: HTMLElement | null = null
let noteTooltipTimer: number | undefined
let noteTooltipMarkId = ''

const escHtml = (s = '') => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')

const ensureNoteTooltip = () => {
  if (noteTooltipEl?.isConnected) return noteTooltipEl
  const el = document.createElement('div')
  el.style.cssText = 'position:fixed;display:none;width:312px;max-width:calc(100vw - 20px);background:var(--b3-theme-surface);border:1px solid color-mix(in srgb,var(--b3-border-color) 90%,transparent);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.16),0 2px 8px rgba(0,0,0,.08);color:var(--b3-theme-on-surface);z-index:99999;pointer-events:auto;overflow:hidden;transition:opacity .15s ease,transform .15s ease'
  el.onmouseenter = () => window.clearTimeout(noteTooltipTimer)
  el.onmouseleave = () => { noteTooltipTimer = window.setTimeout(() => hideNoteTooltip(), 120) }
  document.body.appendChild(el)
  noteTooltipEl = el
  return el
}

const hideNoteTooltip = () => {
  window.clearTimeout(noteTooltipTimer)
  if (noteTooltipEl) hideTooltip(noteTooltipEl)
  noteTooltipMarkId = ''
}

const showMarkHoverTooltip = (markEl: HTMLElement) => {
  const id = markEl.dataset.markId
  const m = id ? marks.value.find(item => item.id === id) : null
  const fc = m?.data?.flashcard
  if (!m || (!m.note?.trim() && !fc)) return hideNoteTooltip()
  window.clearTimeout(noteTooltipTimer)
  const tip = ensureNoteTooltip()
  if (noteTooltipMarkId === m.id && tip.style.display === 'block') return
  noteTooltipMarkId = m.id
  const isFc = !!fc
  const accent = isFc ? 'var(--b3-theme-primary)' : (colorMap[m.color || 'yellow'] || '#2196f3')
  const quote = !isFc && m.text
    ? `<div style="margin-bottom:6px;padding:2px 0 2px 8px;border-left:3px solid ${accent};font-size:12px;color:var(--b3-theme-on-surface-variant);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${escHtml(m.text)}</div>`
    : ''
  const fcBody = isFc
    ? `<div style="font-size:12.5px;line-height:1.5;color:var(--b3-theme-on-surface)">${fc.front ? `<div style="font-weight:600;margin-bottom:4px">${escHtml(fc.front)}</div>` : ''}${fc.back ? `<div style="color:var(--b3-theme-on-surface-variant)">${escHtml(fc.back)}</div>` : ''}${fc.note ? `<div style="margin-top:6px;padding:5px 8px;border-radius:6px;background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent)">${escHtml(fc.note)}</div>` : ''}</div>`
    : `<div style="padding:5px 8px;border-radius:6px;background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent);font-size:12.5px;line-height:1.55;color:var(--b3-theme-on-surface);word-break:break-word">${escHtml(m.note || '')}</div>`
  const ts = new Date(m.created || Date.now()).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  tip.innerHTML = createTooltip({
    icon: isFc ? '#lucide-sparkles' : '#lucide-map-pin-pen',
    iconColor: accent,
    title: isFc ? t('flashcardShort', '闪卡') : t('note', '笔记'),
    content: `<div style="padding:8px 10px;max-height:240px;overflow-y:auto">${quote}${fcBody}</div>`,
    id: ts,
  })
  const rect = markEl.getBoundingClientRect()
  showTooltip(tip, rect.left, rect.bottom + 8)
}

const hoverCtx = { resolve: () => resolveHoverWordAt(hoverX, hoverY), onClear: clearHoverSelection }
const onContentPointerMove = (e: PointerEvent) => {
  if ((e.pointerType && e.pointerType !== 'mouse') || (e.clientX === hoverX && e.clientY === hoverY)) return
  if (e.buttons !== 0) { hideNoteTooltip(); return hoverDictController.hide() }
  hoverX = e.clientX
  hoverY = e.clientY
  const markEl = (e.target as HTMLElement | null)?.closest?.('mark.sr-rss-hl') as HTMLElement | null
  if (markEl) showMarkHoverTooltip(markEl)
  else if (noteTooltipMarkId) noteTooltipTimer = window.setTimeout(() => hideNoteTooltip(), 140)
  const hasUserSel = !(document.getSelection()?.isCollapsed ?? true) && !(document as any).__sireaderHoverSelecting
  hoverDictController.handlePointerMove({ alt: e.altKey, ctrl: e.ctrlKey, shift: e.shiftKey, meta: e.metaKey }, hoverCtx, hasUserSel)
}
const onContentPointerLeave = () => {
  hoverDictController.setLastContext(null)
  hoverDictController.scheduleHide(360)
  noteTooltipTimer = window.setTimeout(() => hideNoteTooltip(), 140)
}
const onContentPointerDown = () => { clearHoverSelection(); hoverDictController.hide(); hideNoteTooltip() }

const onContentContextMenu = (e: MouseEvent) => {
  const markEl = (e.target as HTMLElement | null)?.closest?.('mark.sr-rss-hl') as HTMLElement | null
  const found = markEl?.dataset.markId ? marks.value.find(m => m.id === markEl.dataset.markId) : null
  if (!found?.data?.flashcard) return
  e.preventDefault()
  e.stopPropagation()
  hideNoteTooltip()
  window.dispatchEvent(new CustomEvent('sireader:edit-flashcard-mark', {
    detail: { mark: mapToReaderMark(found), bookUrl: bookUrl.value, x: e.clientX, y: e.clientY },
  }))
}

// ===== 划词直接走 MarkPanel 原生定位，点击高亮唤起原生 MarkCard =====
const onContentMouseUp = (e: MouseEvent) => {
  window.setTimeout(() => {
    if ((document as any).__sireaderHoverSelecting) return
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount || !contentRef.value) return
    if (!contentRef.value.contains(sel.getRangeAt(0).commonAncestorContainer)) return
    markPanelRef.value?.checkSelection?.(document, e)
  }, 10)
}

const onContentClick = (e: MouseEvent) => {
  const target = e.target as HTMLElement | null
  if (!target) return
  const markEl = target.closest('mark.sr-rss-hl') as HTMLElement | null
  if (markEl?.dataset.markId) {
    const found = marks.value.find(m => m.id === markEl.dataset.markId)
    if (found) {
      const rect = markEl.getBoundingClientRect()
      markPanelRef.value?.showCard?.(mapToReaderMark(found), rect.left + rect.width / 2, rect.bottom, false)
    }
    return
  }
  if (target.tagName === 'IMG') {
    const img = target as HTMLImageElement
    lightbox.src = img.src
    lightbox.scale = 1
    lightbox.visible = true
  }
}

/** 正文图片双向兜底：直连失败切本地代理；本地代理 502 时切 HTTPS 直连（适配 Electron 系统代理） */
const onContentResourceError = (e: Event) => {
  const el = e.target as HTMLImageElement | null
  if (!el || el.tagName !== 'IMG') return
  const orig = el.getAttribute('data-original-src') || el.getAttribute('src') || ''
  const isProxied = el.src.includes('/api/network/download')
  if (!isProxied && !el.dataset.proxyTried && orig) {
    el.dataset.proxyTried = '1'
    el.src = buildProxyImageUrl(orig, article.value.url)
    return
  }
  if (isProxied && !el.dataset.directTried && orig) {
    el.dataset.directTried = '1'
    el.src = orig.replace(/^http:\/\//i, 'https://')
    return
  }
  el.style.display = 'none'
}

const ensureSnapshotBeforeMark = async () => {
  if (article.value.hasSnapshot) return
  const res = await freezeFeedContent(article.value)
  article.value = res.updated
  emit('updated', article.value)
}

const handleCopySelection = async (text: string) => {
  await navigator.clipboard.writeText(formatMarkMd({ text }))
  showMessage(t('copied', '已复制'), 1500)
}

const handleCopyMarkOnly = async (mark: any) => {
  await navigator.clipboard.writeText(formatMarkMd(mark))
  showMessage(t('copied', '已复制'), 1500)
}

const handleSaveOrOpenDoc = async () => {
  if (article.value.bindDocId) {
    openTab({ app: (plugin as any).app, doc: { id: article.value.bindDocId } })
    return
  }
  if (savingDoc.value) return
  savingDoc.value = true
  try {
    await ensureSnapshotBeforeMark()
    const res = await saveArticleToSiyuanDoc(article.value, {
      html: renderedHtml.value,
      feedTitle: feedTitle.value,
      contentSelector: props.feed?.contentSelector,
    })
    article.value = res.updated
    emit('updated', res.updated)
    showMessage(t('rssSavedToSiyuan', '已保存到思源文档'), 2500)
  } catch (err: any) {
    showMessage(`${t('rssSaveDocFailed', '保存思源文档失败')}: ${err?.message || err}`, 3500, 'error')
  } finally {
    savingDoc.value = false
  }
}

const scrollToHeading = (id: string) => {
  contentRef.value?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

const scrollToMark = (id: string) => {
  const el = contentRef.value?.querySelector<HTMLElement>(`mark.sr-rss-hl[data-mark-id="${CSS.escape(id)}"]`)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.classList.add('is-flash')
  setTimeout(() => el.classList.remove('is-flash'), 1200)
}

const onLightboxWheel = (e: WheelEvent) => {
  lightbox.scale = Math.max(0.5, Math.min(4, lightbox.scale + (e.deltaY < 0 ? 0.15 : -0.15)))
}

const onGlobalKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    lightbox.visible = false
    markPanelRef.value?.closeAll?.()
    return
  }
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable) return
  const shortcut = parseMarkShortcut(e)
  if (shortcut && markPanelRef.value?.applyShortcutMark) {
    void markPanelRef.value.applyShortcutMark(shortcut).then((handled: boolean) => { if (handled) e.preventDefault() })
  }
}

watch(() => props.article, next => {
  if (next.id === article.value.id) {
    article.value = { ...article.value, ...next }
  }
})

watch(() => props.article.id, () => {
  article.value = { ...props.article }
  mode.value = props.feed?.fetchMode === 'web' ? 'web' : 'reader'
  resetTranslation()
  if (scrollRef.value) scrollRef.value.scrollTop = 0
  readProgress.value = 0
  showBackTop.value = false
  webviewEl = null
  if (webPaneRef.value) webPaneRef.value.innerHTML = ''
  if (mode.value === 'web') void nextTick(mountWebview)
  syncActiveRssReader()
  void loadArticleContent()
})

watch(() => props.jumpMarkId, id => { if (id) scrollToMark(id) })

let tabObserver: MutationObserver | null = null
let isTabFocused = true
const setupTabFocusObserver = () => {
  let el = rootRef.value?.parentElement
  while (el) {
    const id = el.getAttribute('data-id')
    if (id) {
      const header = document.querySelector<HTMLElement>(`li[data-type="tab-header"][data-id="${CSS.escape(id)}"]`)
      if (header) {
        const applyFocus = () => {
          isTabFocused = header.classList.contains('item--focus')
          if (isTabFocused) syncActiveRssReader()
          else clearActiveReader(rssReaderBridge as any)
        }
        tabObserver = new MutationObserver(applyFocus)
        tabObserver.observe(header, { attributes: true, attributeFilter: ['class'] })
        applyFocus()
      }
      break
    }
    el = el.parentElement
  }
}

onMounted(async () => {
  readerSettings.value = await settingsManager.get().catch(() => ({}))
  syncActiveRssReader()
  setupTabFocusObserver()
  window.addEventListener('keydown', onGlobalKeydown)
  if (mode.value === 'web') void nextTick(mountWebview)
  await loadArticleContent()
})

onUnmounted(() => {
  translateSeq++
  tabObserver?.disconnect()
  tabObserver = null
  if (scrollRaf) cancelAnimationFrame(scrollRaf)
  relocateListeners.clear()
  clearActiveReader(rssReaderBridge as any)
  hoverDictController.hide()
  hideNoteTooltip()
  noteTooltipEl?.remove()
  noteTooltipEl = null
  window.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<style scoped>
.rr-root { position: relative; display: flex; flex-direction: column; height: 100%; background: var(--b3-theme-background); color: var(--b3-theme-on-background); overflow: hidden; container-type: inline-size; container-name: rr; }
.rr-progress-track { position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 20; overflow: hidden; background: color-mix(in srgb, var(--b3-theme-primary) 15%, transparent); }
.rr-progress-bar { width: 35%; height: 100%; background: var(--b3-theme-primary); border-radius: 99px; animation: rr-indeterminate 1.2s ease-in-out infinite; }
@keyframes rr-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(380%); } }
.rr-skeleton { display: flex; flex-direction: column; gap: 12px; padding: 8px 0; }
.rr-sk { height: 14px; border-radius: 6px; background: linear-gradient(90deg, color-mix(in srgb, var(--b3-theme-on-surface-light) 10%, transparent) 25%, color-mix(in srgb, var(--b3-theme-on-surface-light) 22%, transparent) 50%, color-mix(in srgb, var(--b3-theme-on-surface-light) 10%, transparent) 75%); background-size: 200% 100%; animation: rr-shimmer 1.3s ease-in-out infinite; }
.rr-sk.w-100 { width: 100%; }
.rr-sk.w-95 { width: 95%; }
.rr-sk.w-85 { width: 85%; }
.rr-sk.w-80 { width: 80%; }
.rr-sk.w-60 { width: 60%; }
.rr-sk-img { width: 100%; height: 180px; border-radius: 10px; margin: 6px 0; }
@keyframes rr-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

.rr-bar { display: flex; align-items: center; gap: 6px; height: 44px; padding: 0 12px; border-bottom: 1px solid color-mix(in srgb, var(--b3-border-color) 70%, transparent); background: var(--b3-theme-background); flex-shrink: 0; min-width: 0; }
.rr-mode-seg { display: inline-flex; padding: 2px; border-radius: 7px; background: var(--b3-theme-surface); gap: 1px; flex-shrink: 0; }
.rr-mode-seg button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; border: none; background: transparent; color: var(--b3-theme-on-surface-variant); height: 24px; padding: 0 9px; border-radius: 5px; font-size: 12px; white-space: nowrap; flex-shrink: 0; cursor: pointer; transition: all .12s; }
.rr-mode-seg button svg { width: 13px; height: 13px; flex-shrink: 0; }
.rr-mode-seg button.on { background: var(--b3-theme-background); color: var(--b3-theme-primary); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.09); }
.rr-sp { flex: 1; min-width: 4px; }
.rr-actions { display: flex; align-items: center; gap: 3px; flex-wrap: nowrap; min-width: 0; padding: 4px 2px; overflow-x: auto; scrollbar-width: none; }
.rr-actions::-webkit-scrollbar { display: none; }
.rr-btn, .rr-icon-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 27px; padding: 0 9px; border-radius: 7px; border: 1px solid transparent; background: transparent; color: var(--b3-theme-on-surface-variant); font-size: 12px; cursor: pointer; position: relative; transition: background .12s, color .12s, border-color .12s; white-space: nowrap; flex-shrink: 0; }
.rr-btn { border-color: color-mix(in srgb, var(--b3-border-color) 70%, transparent); }
.rr-icon-btn { width: 27px; padding: 0; }
.rr-btn svg, .rr-icon-btn svg { width: 14px; height: 14px; flex-shrink: 0; }
.rr-btn:hover, .rr-icon-btn:hover { background: var(--b3-list-hover); color: var(--b3-theme-primary); }
.rr-icon-btn.on { background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); }
.rr-btn.is-accent { background: var(--b3-theme-primary); border-color: var(--b3-theme-primary); color: var(--b3-theme-on-primary); }
.rr-btn:disabled { opacity: .5; cursor: not-allowed; }
.rr-badge { position: absolute; top: 0; right: 0; min-width: 13px; height: 13px; padding: 0 3px; border-radius: 999px; background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); font-size: 9px; line-height: 13px; font-style: normal; font-weight: 600; display: flex; align-items: center; justify-content: center; pointer-events: none; }

/* 阅读区较窄时顶栏文字按钮自动收为纯图标（均有思源 ariaLabel 提示），绝不换行或裁剪 */
@container rr (max-width: 620px) {
  .rr-bar { padding: 0 8px; gap: 4px; }
  .rr-mode-seg button { width: 26px; padding: 0; }
  .rr-mode-seg button > span:not(.sr-motion-icon), .rr-btn > span:not(.sr-motion-icon) { display: none !important; }
  .rr-btn { width: 27px; padding: 0; border-color: transparent; }
  .rr-actions { gap: 2px; }
}

.rr-body { position: relative; flex: 1; min-height: 0; display: flex; overflow: hidden; }
.rr-fab-stack { position: absolute; right: 18px; bottom: 18px; z-index: 12; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.rr-fab { position: relative; width: 36px; height: 36px; padding: 0; border: none; border-radius: 50%; background: color-mix(in srgb, var(--b3-theme-surface) 88%, transparent); backdrop-filter: blur(10px); color: var(--b3-theme-on-surface-variant); box-shadow: 0 4px 14px rgba(0, 0, 0, .12), 0 1px 3px rgba(0, 0, 0, .06); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: transform .18s cubic-bezier(.34, 1.56, .64, 1), color .15s, background .15s, box-shadow .18s; }
.rr-fab:hover { color: var(--b3-theme-primary); background: var(--b3-theme-surface); transform: translateY(-2px); box-shadow: 0 6px 18px rgba(0, 0, 0, .16); }
.rr-fab.on { color: var(--b3-theme-primary); background: color-mix(in srgb, var(--b3-theme-primary-lightest) 82%, var(--b3-theme-surface)); }
.rr-fab.is-replace { background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); }
.rr-fab.is-replace:hover { background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); filter: brightness(1.08); }
.rr-fab:active { transform: translateY(0) scale(.95); }
.rr-back-ring { position: absolute; inset: 0; width: 36px; height: 36px; transform: rotate(-90deg); pointer-events: none; }
.rr-back-ring-track { fill: none !important; stroke: color-mix(in srgb, var(--b3-border-color) 75%, transparent); stroke-width: 2; }
.rr-back-ring-fill { fill: none !important; stroke: var(--b3-theme-primary); stroke-width: 2.2; stroke-linecap: round; transition: stroke-dashoffset .12s linear; }
.rr-top-fade-enter-active, .rr-top-fade-leave-active { transition: opacity .2s ease, transform .2s ease; }
.rr-top-fade-enter-from, .rr-top-fade-leave-to { opacity: 0; transform: translateY(8px) scale(.88); }
.rr-title-trans { margin: 8px 0 0; font-size: 15.5px; line-height: 1.55; font-weight: 500; color: var(--b3-theme-on-surface-variant); animation: rr-trans-in .22s ease; }
.rr-article:not(.is-trans-bilingual) .rr-content :deep(.rr-trans-block) { display: none; }
/* 双语对照（普通块轻盈左侧竖线；表格单元格内嵌紧凑对照；避免图文块重复出图） */
.rr-article.is-trans-bilingual .rr-content :deep(.rr-trans-block) { margin: -8px 0 16px; padding: 3px 0 3px 12px; border-left: 2px solid color-mix(in srgb, var(--b3-theme-primary) 42%, transparent); border-radius: 0; background: transparent; color: color-mix(in srgb, var(--b3-theme-on-background) 76%, var(--b3-theme-on-surface-variant)); font-size: .94em; font-weight: 400; line-height: 1.78; list-style: none; animation: rr-trans-in .22s ease; }
.rr-article.is-trans-bilingual .rr-content :deep(.rr-trans-block.is-cell) { margin: 4px 0 0; padding: 2px 0 0 8px; font-size: .92em; line-height: 1.55; }
.rr-article.is-trans-bilingual .rr-content :deep(.rr-trans-block :is(img, video, audio, iframe, svg)) { display: none; }
.rr-article.is-trans-bilingual .rr-content :deep(:is(h1, h2, h3, h4, h5, h6).rr-trans-block) { margin: -6px 0 12px; font-weight: 600; color: var(--b3-theme-on-surface-variant); }
@keyframes rr-trans-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
.rr-scroll { flex: 1; overflow-y: auto; padding: clamp(18px, 3vw, 32px) clamp(16px, 3.2vw, 36px) 68px; user-select: text; -webkit-user-select: text; }
.rr-article { max-width: 740px; margin: 0 auto; font-size: var(--rr-font-size, 16px); line-height: var(--rr-line-height, 1.82); font-family: var(--rr-font-family, inherit); user-select: text; -webkit-user-select: text; }
.rr-article :deep(*) { user-select: text; -webkit-user-select: text; }
.rr-article :deep(button) { user-select: none; -webkit-user-select: none; }
.rr-header { margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid var(--b3-border-color); }
.rr-meta-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--b3-theme-on-surface-light); margin-bottom: 10px; }
.rr-source-tag { padding: 2px 8px; border-radius: 99px; background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 500; }
.rr-snap-tag { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 4px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); color: inherit; font-size: inherit; cursor: pointer; transition: border-color .14s, color .14s; }
.rr-snap-tag svg { width: 10px; height: 10px; opacity: .65; }
.rr-snap-tag:hover { border-color: var(--b3-theme-error); color: var(--b3-theme-error); }
.rr-title { margin: 0; font-size: 1.65em; line-height: 1.35; font-weight: 700; }
.rr-title a { color: inherit; text-decoration: none; }
.rr-title a:hover { color: var(--b3-theme-primary); }

.rr-media-box { margin-bottom: 20px; display: flex; flex-direction: column; gap: 12px; }
.rr-audio-item audio { width: 100%; }
.rr-video-player { width: 100%; max-height: 480px; border-radius: 10px; background: #000; }

.rr-content { word-break: break-word; }
.rr-content :deep(img) { max-width: 100%; height: auto; border-radius: 8px; display: block; margin: 16px auto; cursor: zoom-in; }
.rr-content :deep(figure) { margin: 18px 0; text-align: center; }
.rr-content :deep(figcaption) { font-size: 0.85em; color: var(--b3-theme-on-surface-light); margin-top: 6px; }
.rr-content :deep(video), .rr-content :deep(audio) { max-width: 100%; border-radius: 8px; margin: 14px 0; display: block; }
.rr-content :deep(.sr-rss-embed) { position: relative; width: 100%; padding-bottom: 56.25%; margin: 18px 0; border-radius: 10px; overflow: hidden; background: #000; }
.rr-content :deep(.sr-rss-embed iframe) { position: absolute; inset: 0; width: 100%; height: 100%; border: none; }
.rr-content :deep(pre) { position: relative; padding: 14px 16px; border-radius: 8px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); overflow-x: auto; font-size: 0.88em; line-height: 1.55; margin: 16px 0; }
.rr-content :deep(.rr-code-copy) { position: absolute; top: 8px; right: 8px; padding: 2px 8px; font-size: 11px; border-radius: 5px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); color: var(--b3-theme-on-surface); cursor: pointer; opacity: .75; }
.rr-content :deep(.rr-code-copy:hover) { opacity: 1; border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.rr-content :deep(code) { font-family: var(--b3-font-family-code); font-size: 0.9em; padding: 1px 5px; border-radius: 4px; background: var(--b3-theme-surface); }
.rr-content :deep(pre code) { padding: 0; background: transparent; }
.rr-content :deep(blockquote) { margin: 16px 0; padding: 8px 16px; border-left: 3px solid var(--b3-theme-primary); background: var(--b3-theme-surface); border-radius: 0 6px 6px 0; color: var(--b3-theme-on-surface); }
.rr-content :deep(.sr-rss-table-wrap) { width: 100%; overflow-x: auto; margin: 16px 0; }
.rr-content :deep(table) { width: 100%; border-collapse: collapse; font-size: 0.9em; }
.rr-content :deep(th), .rr-content :deep(td) { border: 1px solid var(--b3-border-color); padding: 8px 10px; text-align: left; }
.rr-content :deep(th) { background: var(--b3-theme-surface); font-weight: 600; }
.rr-content :deep(a) { color: var(--b3-theme-primary); text-decoration: underline; text-underline-offset: 2px; }
.rr-content :deep(h1), .rr-content :deep(h2), .rr-content :deep(h3), .rr-content :deep(h4) { margin: 1.4em 0 .6em; line-height: 1.35; }
.rr-content :deep(p) { margin: 0 0 1em; }
.rr-content :deep(.sr-rss-tts-active) { background: color-mix(in srgb, var(--b3-theme-primary) 16%, transparent); border-radius: 4px; transition: background .2s; }

/* 统一思阅 7 色与全套标注样式（高亮/下划线/边框/波浪线/虚线/点线/双线/闪卡遮罩） */
.rr-content :deep(mark.sr-rss-hl) { color: inherit; border-radius: 3px; padding: 0 1px; cursor: pointer; transition: filter .15s; }
.rr-content :deep(mark.sr-rss-hl[data-color="yellow"]) { --hl: #ffeb3b; }
.rr-content :deep(mark.sr-rss-hl[data-color="red"]) { --hl: #ef5350; }
.rr-content :deep(mark.sr-rss-hl[data-color="green"]) { --hl: #66bb6a; }
.rr-content :deep(mark.sr-rss-hl[data-color="blue"]) { --hl: #42a5f5; }
.rr-content :deep(mark.sr-rss-hl[data-color="purple"]) { --hl: #ab47bc; }
.rr-content :deep(mark.sr-rss-hl[data-color="orange"]) { --hl: #ff9800; }
.rr-content :deep(mark.sr-rss-hl[data-color="pink"]) { --hl: #ec4899; }
.rr-content :deep(mark.sr-rss-hl[data-style="highlight"]) { background: color-mix(in srgb, var(--hl, #ffeb3b) 38%, transparent); }
.rr-content :deep(mark.sr-rss-hl[data-style="underline"]) { background: transparent; border-bottom: 2px solid var(--hl, #ffeb3b); }
.rr-content :deep(mark.sr-rss-hl[data-style="outline"]) { background: transparent; outline: 1.5px solid var(--hl, #ffeb3b); }
.rr-content :deep(mark.sr-rss-hl[data-style="squiggly"]) { background: transparent; text-decoration: underline wavy var(--hl, #ffeb3b); }
.rr-content :deep(mark.sr-rss-hl[data-style="dotted"]) { background: transparent; border-bottom: 2px dotted var(--hl, #ffeb3b); }
.rr-content :deep(mark.sr-rss-hl[data-style="dashed"]) { background: transparent; border-bottom: 2px dashed var(--hl, #ffeb3b); }
.rr-content :deep(mark.sr-rss-hl[data-style="double"]) { background: transparent; text-decoration: underline double var(--hl, #ffeb3b); }
/* 闪卡分类样式（对齐 MarkManager.drawMask：摘录/挖空/问答/标题，绝不整体遮罩正文） */
.rr-content :deep(mark.sr-rss-hl[data-style="mask"]) { background: color-mix(in srgb, #7c3aed 11%, transparent); border-bottom: 1.5px dashed color-mix(in srgb, #7c3aed 55%, transparent); }
.rr-content :deep(mark.sr-rss-hl[data-fc-kind="excerpt"]) { background: color-mix(in srgb, #d97706 12%, transparent); border-left: 2.5px solid #d97706; border-bottom: 1.5px dotted color-mix(in srgb, #d97706 55%, transparent); padding-left: 3px; }
.rr-content :deep(mark.sr-rss-hl[data-fc-kind="cloze"]) { background: color-mix(in srgb, #4f46e5 11%, transparent); border-bottom: none; }
.rr-content :deep(mark.sr-rss-hl[data-fc-kind="qa"]) { background: color-mix(in srgb, #7c3aed 10%, transparent); border-left: 2.5px dashed #7c3aed; border-bottom: 1.5px dotted color-mix(in srgb, #7c3aed 50%, transparent); padding-left: 3px; }
.rr-content :deep(mark.sr-rss-hl[data-fc-kind="heading"]) { background: color-mix(in srgb, #0d9488 11%, transparent); border-left: 3px solid #0d9488; border-bottom: 1.5px solid color-mix(in srgb, #0d9488 45%, transparent); padding-left: 3px; }
.rr-content :deep(span.sr-rss-cloze) { display: inline-block; padding: 0 4px; margin: 0 1px; border-radius: 4px; background: color-mix(in srgb, #4f46e5 24%, var(--b3-theme-surface)); color: transparent; border: 1px dashed #4f46e5; user-select: none; transition: all .15s; }
.rr-content :deep(span.sr-rss-cloze.is-revealed) { background: color-mix(in srgb, #4f46e5 22%, transparent); color: inherit; border-style: solid; user-select: text; }
.rr-content :deep(mark.sr-rss-hl.is-flash) { outline: 2px solid var(--b3-theme-primary); }

.rr-footer { margin-top: 36px; padding-top: 16px; border-top: 1px solid var(--b3-border-color); display: flex; gap: 10px; justify-content: center; }
.rr-foot-btn { padding: 6px 14px; border-radius: 8px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); color: var(--b3-theme-on-background); font-size: 12px; cursor: pointer; }
.rr-foot-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }

.rr-web-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.rr-web-fallback, .rr-web-iframe { width: 100%; height: 100%; border: none; }

.rr-lightbox { position: fixed; inset: 0; z-index: 10001; background: rgba(0,0,0,.85); display: flex; align-items: center; justify-content: center; cursor: zoom-out; }
.rr-lightbox img { max-width: 90vw; max-height: 90vh; object-fit: contain; transition: transform .12s; cursor: default; border-radius: 6px; }
.rr-lightbox-close { position: fixed; top: 18px; right: 22px; width: 34px; height: 34px; border-radius: 50%; border: none; background: rgba(255,255,255,.18); color: #fff; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: background .15s; }
.rr-lightbox-close:hover { background: rgba(255,255,255,.3); }
.rr-lightbox-close svg { width: 15px; height: 15px; }
</style>
