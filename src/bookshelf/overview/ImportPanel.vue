<template>
  <div class="ip">
    <div class="ip-tabs">
      <button type="button" :class="{ on: mode === 'file' }" @click="mode = 'file'">
        <svg><use href="#iconFile" xlink:href="#iconFile" /></svg>{{ t('tabFile', '本地文件') }}
      </button>
      <button type="button" :class="{ on: mode === 'link' }" @click="mode = 'link'">
        <svg><use href="#iconLink" xlink:href="#iconLink" /></svg>{{ t('tabLink', '链接') }}
      </button>
      <button type="button" :class="{ on: mode === 'cloud' }" @click="mode = 'cloud'">
        <svg><use href="#iconDatabase" xlink:href="#iconDatabase" /></svg>{{ t('tabCloud', '思盘') }}
      </button>
    </div>

    <!-- 本地 -->
    <button v-if="mode === 'file'" class="ip-drop" type="button" :disabled="parsing" @click="doPickFiles">
      <svg><use href="#iconUpload" xlink:href="#iconUpload" /></svg>
      <div>{{ parsing ? t('fileParsing', '正在解析…') : t('chooseFile', '选择文件') }}</div>
      <small>{{ t('fileFormats', '支持 EPUB / MOBI / AZW3 / FB2 / CBZ / PDF / TXT') }}</small>
    </button>

    <!-- 链接 -->
    <template v-else-if="mode === 'link'">
      <textarea v-model="draft" class="ip-textarea" :placeholder="t('linkPlaceholder', '每行一个链接：本地路径、assets 资源、网页或思源云端地址')" />
      <div class="ip-row">
        <span class="ip-hint">{{ lineCount }} {{ t('lineUnit', '行') }}</span>
        <span class="ip-sp" />
        <button class="b3-button b3-button--outline" type="button" @click="readClipboard">{{ t('paste', '粘贴') }}</button>
        <button class="b3-button b3-button--text" type="button" :disabled="parsing || !draft.trim()" @click="doParse">
          {{ parsing ? t('parsingLabel', '解析中…') : t('parse', '解析') }}
        </button>
      </div>
    </template>

    <!-- 思盘 -->
    <template v-else>
      <div class="ip-row">
        <input v-model.trim="cloudPath" class="b3-text-field ip-input" :placeholder="t('cloudPathPlaceholder', '思盘路径，如 /')" @keyup.enter="browseCloud" />
        <button class="b3-button b3-button--outline" type="button" :disabled="cloudBusy" @click="browseCloud">
          {{ cloudBusy ? t('loading', '读取中…') : t('browse', '浏览') }}
        </button>
      </div>
      <div class="ip-row">
        <input v-model.trim="cloudKeyword" class="b3-text-field ip-input" :placeholder="t('cloudSearchPlaceholder', '关键词搜索思盘书籍')" @keyup.enter="searchCloud" />
        <button class="b3-button b3-button--outline" type="button" :disabled="cloudBusy || !cloudKeyword" @click="searchCloud">{{ t('search', '搜索') }}</button>
      </div>
      <div v-if="cloudError" class="ip-error">{{ cloudError }}</div>
      <div v-if="cloudDisplayItems.length" class="ip-cloud">
        <View
          :items="cloudDisplayItems"
          mode="compact"
          dense
          select-groups
          selecting
          :selected-urls="cloudPicked"
          :show-group-meta="false"
          :status-map="statusMap"
          :get-cover-url="getCoverUrl"
          :get-group-cover-urls="EMPTY_ARR"
          :get-progress="EMPTY_STR"
          :i18n="props.i18n"
          @select-group="listCloud"
          @toggle-select-book="onToggleCloudBook"
        />
        <div class="ip-row">
          <span class="ip-hint">{{ cloudPicked.length }} {{ t('cloudPickedPrefix', '已选') }}</span>
          <span class="ip-sp" />
          <button class="b3-button b3-button--text" type="button" :disabled="cloudBusy || !cloudPicked.length" @click="parseCloudPicked">
            {{ t('parseSelected', '解析选中') }} {{ cloudPicked.length || '' }}
          </button>
        </div>
      </div>
      <div v-else-if="!cloudBusy" class="ip-hint">{{ t('cloudHint', '点「浏览」查看思盘根目录，或输入路径后回车') }}</div>
    </template>

    <!-- 解析结果 -->
    <div v-if="items.length" class="ip-result">
      <header class="ip-result-head">
        <button type="button" class="ip-chip" :class="{ on: allSelected }" @click="allSelected = !allSelected">
          {{ allSelected ? t('deselectAll', '取消全选') : t('selectAll', '全选') }}
        </button>
        <span class="ip-hint">{{ selectedCount }} / {{ items.length }}</span>
        <span v-if="progress" class="ip-hint">{{ progress }}</span>
        <span class="ip-sp" />
        <button type="button" class="b3-button b3-button--outline" :disabled="importing" @click="reset">{{ t('clear', '清空') }}</button>
      </header>
      <View
        class="ip-list"
        :items="importDisplayItems"
        mode="list"
        :status-map="statusMap"
        :get-cover-url="getCoverUrl"
        :get-progress="EMPTY_STR"
        :i18n="props.i18n"
        @toggle-import="toggle"
      />
    </div>

    <div class="ip-row ip-groups">
      <span class="ip-label">{{ t('importMode', '导入方式') }}</span>
      <div class="ip-chips">
        <button type="button" class="ip-chip" :class="{ on: pickMode === 'file' }" @click="pickMode = 'file'">
          {{ t('copyImport', '复制导入') }}<em>{{ t('copyImportHint', '文件存入思源') }}</em>
        </button>
        <button type="button" class="ip-chip" :class="{ on: pickMode === 'link' }" @click="pickMode = 'link'">
          {{ t('linkImport', '链接导入') }}<em>{{ t('linkImportHint', '只记录路径') }}</em>
        </button>
      </div>
    </div>

    <div class="ip-row ip-groups">
      <span class="ip-label">{{ t('intoGroup', '放入分组') }}</span>
      <div class="ip-chips">
        <button type="button" class="ip-chip" :class="{ on: !group }" @click="group = ''">{{ t('noGroup', '未分组') }}</button>
        <button v-for="g in props.groups" :key="g.id" type="button" class="ip-chip" :class="{ on: group === g.id }" @click="group = g.id">{{ g.name }}</button>
      </div>
    </div>

    <div class="ip-row ip-groups">
      <span class="ip-label">{{ t('afterStatus', '导入后状态') }}</span>
      <div class="ip-chips">
        <button type="button" class="ip-chip" :class="{ on: !status }" @click="status = ''">{{ t('noChange', '不改') }}</button>
        <button v-for="s in STATUS_LIST" :key="s.value" type="button" class="ip-chip" :class="{ on: status === s.value }" @click="status = s.value">{{ s.label }}</button>
      </div>
    </div>

    <div class="ip-row ip-groups">
      <span class="ip-label">{{ t('afterRating', '导入后评分') }}</span>
      <div class="ip-chips">
        <button type="button" class="ip-chip" :class="{ on: !rating }" @click="rating = 0">{{ t('noRating', '不评分') }}</button>
        <button v-for="n in 5" :key="n" type="button" class="ip-chip" :class="{ on: rating === n }" @click="rating = n">{{ '★'.repeat(n) }}</button>
      </div>
    </div>

    <div class="ip-actions">
      <span class="ip-hint">{{ hint }}</span>
      <span class="ip-sp" />
      <button class="b3-button b3-button--outline" type="button" @click="emit('close')">{{ t('cancel', '取消') }}</button>
      <button class="b3-button b3-button--text" type="button" :disabled="importing || !selectedCount" @click="doImport">
        {{ importing ? t('importing', '导入中…') : `${t('importCount', '导入')}${selectedCount ? ` ${selectedCount}` : ''}` }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { showMessage } from 'siyuan'
import {
  cloudNodesToItems, isCloudBookPath, listCloudNodes, mergeCloudNodes,
  normalizeCloudPath, searchCloudNodes, siyuanCloudUrl, STATUS_OPTIONS,
  type GroupConfig,
} from '@/bookshelf/bookshelf'
import { useBookImport } from '@/bookshelf/useBookImport'
import View from '@/bookshelf/View.vue'

const props = defineProps<{ groups: GroupConfig[]; i18n?: any }>()
const emit = defineEmits<{ close: []; done: [] }>()

/** 复用项目 i18n：缺失时回退中文 */
const t = (key: string, fallback: string) => props.i18n?.['overview_' + key] || props.i18n?.[key] || fallback

/** 与 dock 书架完全同一套导入逻辑 */
const {
  items, draft, parsing, importing, progress,
  selectedCount, allSelected,
  reset, pickAndParseFiles, parseDraftUrls, importSelected,
} = useBookImport()

const mode = ref<'file' | 'link' | 'cloud'>('file')
/** 落库方式：复制进思源，或只记录链接 */
const pickMode = ref<'file' | 'link'>('file')
const group = ref('')
const status = ref<'' | 'unread' | 'reading' | 'finished'>('')
const rating = ref(0)
const STATUS_LIST = STATUS_OPTIONS.map(([value, label]) => ({ value, label }))

/* 思盘浏览 */
const cloudPath = ref('/')
const cloudKeyword = ref('')
const cloudBusy = ref(false)
const cloudError = ref('')
const cloudResults = ref<any[]>([])
const cloudPicked = ref<string[]>([])

const EMPTY_ARR = () => [] as string[]
const EMPTY_STR = () => ''
const importDisplayItems = computed(() => items.value.map(item => ({ type: 'import' as const, data: item })))
const cloudDisplayItems = computed(() => cloudNodesToItems(cloudResults.value))
const statusMap = computed(() => ({ unread: t('unread', '未读'), reading: t('reading', '在读'), finished: t('finished', '读完') }))
const getCoverUrl = (book: any) => book?.data?.preview?.cover || book?.preview?.cover || ''

const lineCount = computed(() => draft.value.split('\n').map(s => s.trim()).filter(Boolean).length)
const hint = computed(() => {
  if (mode.value === 'cloud') return `${cloudPicked.value.length} ${t('cloudPickedPrefix', '已选')}`
  if (!items.value.length) return mode.value === 'file' ? t('pickFirst', '选好文件后自动解析') : t('parseFirst', '先点「解析」再确认导入')
  return pickMode.value === 'file' ? t('copyImportTip', '复制导入：文件会存进思源 assets') : t('linkImportTip', '链接导入：仅记录原路径')
})

const toastErr = (prefix: string, e: unknown) => {
  showMessage(`${prefix}：${e instanceof Error ? e.message : String(e)}`, 2200, 'error')
}

/* ---------- 本地 / 链接 ---------- */

const doPickFiles = async () => {
  try {
    await pickAndParseFiles()
  } catch (e) {
    toastErr(t('parseFailed', '解析失败'), e)
  }
}

const readClipboard = async () => {
  try {
    const text = await navigator.clipboard.readText()
    if (!text.trim()) return showMessage(t('clipboardEmpty', '剪贴板为空'), 1400, 'error')
    draft.value = draft.value.trim() ? draft.value.trimEnd() + '\n' + text.trim() : text.trim()
  } catch {
    showMessage(t('clipboardFail', '无法读取剪贴板，请手动粘贴'), 2000, 'error')
  }
}

const doParse = async () => {
  try {
    await parseDraftUrls()
  } catch (e) {
    toastErr(t('parseFailed', '解析失败'), e)
  }
  if (!items.value.length) showMessage(t('parseEmpty', '没有解析到可导入的内容'), 1800, 'error')
}

const toggle = (item: any) => {
  const target = item?.data && item.id === undefined ? item.data : item
  if (target && !target.error && !target.loading) target.selected = !target.selected
}

/* ---------- 思盘 ---------- */

const runCloud = async (fallback: string, fn: () => Promise<void>) => {
  cloudBusy.value = true
  cloudError.value = ''
  try {
    await fn()
  } catch (e) {
    cloudError.value = e instanceof Error ? e.message : fallback
  } finally {
    cloudBusy.value = false
  }
}

const browseCloud = () => runCloud(t('loadFailed', '加载失败'), async () => {
  const path = cloudPath.value || '/'
  cloudResults.value = mergeCloudNodes(cloudResults.value, await listCloudNodes(path), path)
})

/** 与原组件一致：合并子节点时补齐父节点链，树才能正常展开 */
const listCloud = (group: any) => runCloud(t('loadFailed', '加载失败'), async () => {
  const path = typeof group === 'string' ? group : String(group?.id || '/')
  cloudResults.value = mergeCloudNodes(cloudResults.value, await listCloudNodes(path), path)
})

const searchCloud = () => runCloud(t('search', '搜索'), async () => {
  cloudResults.value = mergeCloudNodes(cloudResults.value, await searchCloudNodes(cloudKeyword.value))
})

const onToggleCloudBook = (book: any) => {
  const path = String(book?.url || book?.path || '')
  if (!path) return
  cloudPicked.value = cloudPicked.value.includes(path)
    ? cloudPicked.value.filter(p => p !== path)
    : [...cloudPicked.value, path]
}

/** 递归收集某个思盘目录下的全部书籍路径 */
const collectCloudBooks = async (path: string): Promise<string[]> => {
  const parent = normalizeCloudPath(path)
  const children = (await listCloudNodes(parent)).map((node: any) => ({
    path: normalizeCloudPath(node.path || `${parent}/${node.name}`),
    isDir: !!(node.is_dir ?? node.isDir),
  })).filter(node => node.isDir || isCloudBookPath(node.path))
  return [
    ...children.filter(n => !n.isDir).map(n => n.path),
    ...(await Promise.all(children.filter(n => n.isDir).map(n => collectCloudBooks(n.path)))).flat(),
  ]
}

const parseCloudPicked = async () => {
  if (!cloudPicked.value.length) return
  try {
    const files = cloudPicked.value.filter(isCloudBookPath)
    const folders = cloudPicked.value.filter(p => !isCloudBookPath(p))
    const nested = (await Promise.all(folders.map(p => collectCloudBooks(p)))).flat()
    const all = [...files, ...nested]
    if (!all.length) return showMessage(t('cloudNoBook', '未找到电子书'), 1800, 'error')
    await parseDraftUrls(all.map(siyuanCloudUrl).join('\n'))
    cloudPicked.value = []
  } catch (e) {
    toastErr(t('parseFailed', '解析失败'), e)
  }
}

/* ---------- 确认导入 ---------- */

const doImport = async () => {
  try {
    const patch: any = {}
    if (group.value) patch.groups = { add: [group.value] }
    if (status.value) patch.status = status.value
    if (rating.value) patch.rating = rating.value
    const n = selectedCount.value
    await importSelected(pickMode.value, (Object.keys(patch).length ? patch : undefined) as any)
    showMessage(`${t('imported', '已导入')} ${n}`, 1600, 'info')
    emit('done')
  } catch (e) {
    toastErr(t('importFailed', '导入失败'), e)
  }
}
</script>

<style scoped>
.ip { display: flex; flex-direction: column; gap: 12px; }

.ip-tabs { display: flex; gap: 2px; padding: 3px; border-radius: 7px; background: var(--b3-theme-background); width: fit-content; }
.ip-tabs button { display: inline-flex; align-items: center; gap: 5px; border: 0; background: transparent; cursor: pointer; font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); padding: 4px 10px; border-radius: 4px; }
.ip-tabs button svg { width: 12px; height: 12px; flex: 0 0 auto; }
.ip-tabs button.on { background: var(--b3-theme-surface); color: var(--b3-theme-on-background); font-weight: 700; box-shadow: 0 1px 2px rgba(16, 24, 40, .08); }

.ip-drop { height: 108px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; border: 1.5px dashed var(--b3-border-color); border-radius: 10px; background: var(--b3-theme-background); color: var(--b3-theme-on-surface-variant); font-size: 12.5px; cursor: pointer; text-align: center; padding: 0 16px; }
.ip-drop:hover { border-color: var(--b3-theme-primary); }
.ip-drop svg { width: 22px; height: 22px; opacity: .5; }
.ip-drop small { font-size: 9px; opacity: .7; }

.ip-textarea { width: 100%; height: 96px; resize: vertical; padding: 10px; box-sizing: border-box; border: 1px solid var(--b3-border-color); border-radius: 7px; background: var(--b3-theme-background); color: var(--b3-theme-on-background); font: inherit; font-size: 12.5px; line-height: 1.6; outline: none; }
.ip-textarea:focus { border-color: var(--b3-theme-primary); }

.ip-row { display: flex; align-items: center; gap: 8px; }
.ip-groups { align-items: flex-start; }
.ip-label { width: 62px; flex: 0 0 auto; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); padding-top: 4px; }
.ip-input { flex: 1; min-width: 0; }
.ip-chips { display: flex; flex-wrap: wrap; gap: 5px; min-width: 0; }
.ip-chip { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px; border-radius: 4px; cursor: pointer; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }
.ip-chip em { font-style: normal; font-size: 9px; opacity: .65; }
.ip-chip.on { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 600; }

.ip-cloud { display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; border: 1px solid var(--b3-border-color); border-radius: 7px; padding: 6px; }

.ip-result { display: flex; flex-direction: column; gap: 6px; border-top: 1px dashed var(--b3-border-color); padding-top: 10px; }
.ip-result-head { display: flex; align-items: center; gap: 8px; }
.ip-list { max-height: 280px; overflow-y: auto; }

.ip-hint { font-size: 9px; color: var(--b3-theme-on-surface-variant); }
.ip-error { font-size: 9px; color: #d23f31; }
.ip-sp { flex: 1; }

.ip-actions { display: flex; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--b3-border-color); }
</style>
