// ===== 阅读器设置管理 =====
import { computed, defineComponent, h, ref, toRaw, type Ref } from 'vue'
import { showMessage, fetchSyncPost } from 'siyuan'
import { isZhLocale, t, type I18nDict } from '@/i18n'
import type { Plugin } from 'siyuan'
import { createDocInfo, readDir, searchDocs as apiSearchDocs } from '@/api'
export { createDocInfo } from '@/api'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import { normalizeSiyuanCloudUrl, removeManagedFileTransactionally, writeManagedFile, diffLeaves } from '@/core/storage'
import { OFFICIAL_TTS_MODELS_URL, OfflineTTSManager } from '@/tts/OfflineTTS'
import { RECOMMENDED_OFFLINE_MODELS, parseCustomTTSVoices, type CustomTTSConfig, type OfflineTTSModelManifest, type OfflineTTSPreset } from '@/tts/offlineTTSModels'

export type PageTurnStyle = 'none' | 'push' | 'slide' | 'curl'
export type ViewMode = 'single' | 'double' | 'scroll'
export type NavPosition = 'left' | 'right' | 'top' | 'bottom'
export type NavItem = { id: string; icon: string; tip: string; enabled: boolean; order: number }
export type DocInfo = { id: string; name: string; path: string; notebook: string }
export type NoteInsertTarget = 'clipboard' | 'current' | 'notebook' | 'document' | 'dailynote'
export type NoteInsertMode = 'insertBlock' | 'prependBlock' | 'appendBlock' | 'updateBlock' | 'prependDoc' | 'appendDoc'
export type LinkFormatPreset = 'simple' | 'heading' | 'list' | 'quote' | 'code'
export interface ReadTheme { name: string; color: string; bg: string; bgImg?: string }
export interface FontFileInfo { name: string; displayName: string; label?: string; source?: 'local' | 'file' }
export interface TextSettings { fontFamily: string; fontSize: number; fontWeight: number; letterSpacing: number; overrideFont?: boolean; overrideFontSize?: boolean; overrideLetterSpacing?: boolean; overrideAlignment?: boolean; textAlign?: 'left' | 'right' | 'center' | 'justify'; customFont: { fontFamily: string; fontFile: string } }
export interface ParagraphSettings { overrideLineHeight?: boolean; overrideParagraphSpacing?: boolean; overrideIndent?: boolean; lineHeight: number; paragraphSpacing: number; textIndent: number }
export interface LayoutSettings { gap?: number; headerFooterMargin?: number; maxInlineSize?: number; marginTopPx: number; marginBottomPx: number; marginLeftPx: number; marginRightPx: number; gapPercent: number; showHeader: boolean; showFooter: boolean; showRemainingTime: boolean; showProgressInfo: boolean; progressStyle: 'fraction' | 'percentage' | 'reference'; referencePageCount: number; showCurrentTime: boolean; showCurrentBatteryStatus: boolean; use24HourClock: boolean }
export interface VisualSettings { brightness: number; contrast: number; sepia: number; saturate: number; invert: boolean }
export interface TTSVoice { name: string; displayName: string; locale: string; isLocal?: boolean; isCustom?: boolean; isOffline?: boolean }
export interface TTSSettings { enabled: boolean; voice: string; rate: number; pitch: number; sentenceGap: number; paragraphGap: number; autoTurnPage: boolean; highlightText: boolean; favoriteVoices?: TTSVoice[]; customApi?: CustomTTSConfig }
export type HoverDictKey = 'alt' | 'ctrl' | 'shift' | 'none'
export interface TranslationSettings { engine: 'google' | 'azure' | 'transmart' | 'youdao' | 'volcengine' | 'wechat' | 'mymemory' | 'ai'; hoverDict?: boolean; hoverDictKey?: HoverDictKey; defaultDict?: string }
export interface ReaderSettings { enabled: boolean; openMode: 'newTab' | 'rightTab' | 'bottomTab' | 'newWindow'; navPosition: NavPosition; pageAnimation: PageTurnStyle; viewMode: ViewMode; theme: string; customTheme: ReadTheme; backgroundImage?: string; notebookId?: string; parentDoc?: DocInfo; noteInsertTarget: NoteInsertTarget; noteInsertMode: NoteInsertMode; linkFormat: string; wereadExportTemplate?: string; annotationTagPresets: string; annotationSyncOnAdd: boolean; annotationSyncOnDelete: boolean; bookshelfCoverSize: number; bookshelfHiddenItems: string[]; openDocAssets: boolean; docAssetExcludeKeywords: string; docAssetExcludePaths: string; docAssetExcludeRegex: string; epubOpeningSplash: boolean; enableWeread?: boolean; enableRss?: boolean; toolbarOpacity: number; pdfZoomLevel?: 'automatic' | 'fit-page' | 'fit-width' | 'fit-all' | number; pdfStageLayout?: { flow?: 'continuous' | 'paged'; layout?: 'vertical' | 'horizontal' | 'grid'; spread?: 'none' | 'odd' | 'even' }; pdfAnnotationToolDefaults?: Record<string, Record<string, any>>; pdfAnnotationKeepTool?: boolean; pdfMarkImageWithAnnotations?: boolean; pdfSidebarPanel?: 'thumbnails' | 'outline' | 'attachments'; pdfHideToolbar?: boolean; pdfRenderMaxWidth?: number;  quickSendDocs?: DocInfo[]; navItems?: NavItem[]; textSettings: TextSettings; paragraphSettings: ParagraphSettings; layoutSettings: LayoutSettings; visualSettings: VisualSettings; translation: TranslationSettings; tts?: TTSSettings }


export const ONLINE_VOICE_FILTERS = [
  { id: 'common', label: '常用(中/英)', match: (loc: string) => /^(zh-|en-(US|GB)$)/i.test(loc) },
  { id: 'zh', label: '中文', match: (loc: string) => /^zh-/i.test(loc) },
  { id: 'en', label: '英文', match: (loc: string) => /^en-/i.test(loc) },
  { id: 'jk', label: '日/韩', match: (loc: string) => /^(ja|ko)-/i.test(loc) },
  { id: 'all', label: '全部', match: () => true },
] as const

export const useTTSSettings = (settings: Ref<ReaderSettings>, { i18n, save, can, showUpgrade, openArchiveImport, openFolderImport }: { i18n: any; save: () => Promise<unknown>; can: (feature: string) => boolean; showUpgrade: (feature: string) => void; openArchiveImport: () => void; openFolderImport: () => void }) => {
  const offlineTTS = new OfflineTTSManager(), voices = ref<any[]>([]), loading = ref(false), progress = ref(0), models = ref<OfflineTTSModelManifest[]>([]), operation = ref(''), confirmingRemoval = ref<string|null>(null), onlineLangFilter = ref<string>('common')
  const myVoices = computed(() => [
    ...parseCustomTTSVoices(settings.value.tts?.customApi),
    ...voices.value.filter(v => v.isLocal),
    ...models.value.filter(m => m.installed).flatMap(m => offlineTTS.voices(m)),
    ...(settings.value.tts?.favoriteVoices || []).filter(v => !v.isLocal && !(v as any).isOffline && !(v as any).isCustom),
  ])
  const allOnlineVoices = computed(() => voices.value.filter(v => !v.isLocal))
  const onlineVoices = computed(() => {
    const rule = ONLINE_VOICE_FILTERS.find(f => f.id === onlineLangFilter.value) || ONLINE_VOICE_FILTERS[0]
    return allOnlineVoices.value.filter(v => rule.match(v.locale || ''))
  })
  const loadOffline = async () => { models.value = await offlineTTS.list() }
  const runOffline = async (task: string, action: () => Promise<unknown>, message: string) => {
    if (operation.value) return false
    operation.value = task; progress.value = 0
    try { await action(); await loadOffline(); showMessage(message, 2000, 'info'); return true }
    catch (e: any) { showMessage(e.message || i18n.ttsOfflineOpFailed || '离线语音操作失败', 3000, 'error'); return false }
    finally { operation.value = '' }
  }
  const downloadPreset = (preset: OfflineTTSPreset) => runOffline(`download:${preset.id}`, () => offlineTTS.downloadPreset(preset, v => progress.value = v), t('ttsDownloadedModel', '已下载并安装：{name}', { name: preset.name }, i18n))
  const importPiper = (files: FileList) => runOffline('import', () => offlineTTS.importPiper(files, v => progress.value = v), i18n.ttsImportedModel || '已导入离线神经模型')
  const importArchive = (file: File) => runOffline('import', () => offlineTTS.importKokoroArchive(file, v => progress.value = v), i18n.ttsImportedArchive || '已导入离线神经模型包')
  const remove = async (model: OfflineTTSModelManifest) => {
    if (confirmingRemoval.value !== model.id) return confirmingRemoval.value = model.id
    const removed = await runOffline(`remove:${model.id}`, async () => {
      if (settings.value.tts?.voice?.startsWith(`offline:${model.id}`)) {
        const { getTTSController } = await import('@/tts/TTSPlayer')
        getTTSController().destroy(); settings.value.tts.voice = 'zh-CN-XiaoxiaoNeural'; await save()
      }
      await offlineTTS.remove(model.id)
    }, i18n.ttsModelDeleted || '离线语音模型已删除')
    if (removed) confirmingRemoval.value = null
  }
  const load = async () => {
    if (loading.value || voices.value.length) return
    loading.value = true
    try {
      await loadOffline()
      const { loadOnlineVoices, loadLocalVoices } = await import('@/tts/TTSEngine')
      const [local, online] = await Promise.allSettled([loadLocalVoices(), loadOnlineVoices()])
      voices.value = [...(local.status === 'fulfilled' ? local.value : []), ...(online.status === 'fulfilled' ? online.value : [])]
      if (!voices.value.length) showMessage(i18n.loadFailed || '加载失败', 3000, 'error')
    } catch (e: any) { showMessage(e.message || i18n.loadFailed || '加载失败', 3000, 'error') }
    finally { loading.value = false }
  }
  const selectVoice = (voice: any) => {
    if (!voice.isLocal && !voice.isOffline && !voice.isCustom && !can('tts-online')) return showUpgrade('tts-online')
    if (settings.value.tts) {
      settings.value.tts.voice = voice.name
      void save()
      void import('@/tts/TTSPlayer').then(({ getTTSController }) => getTTSController().updateConfig(settings.value.tts)).catch(() => {})
    }
  }
  const toggleFavorite = (voice: any) => {
    if (!settings.value.tts) return
    const favorites = settings.value.tts.favoriteVoices || [], index = favorites.findIndex(v => v.name === voice.name)
    index >= 0 ? favorites.splice(index, 1) : favorites.push({ name: voice.name, displayName: voice.displayName, locale: voice.locale, isLocal: voice.isLocal })
    settings.value.tts.favoriteVoices = favorites
    showMessage(index >= 0 ? (i18n.deleted || '已删除') : (i18n.ttsVoiceFavorited || '已收藏'), 1500, 'info'); void save()
  }
  const isFavorite = (name: string) => (settings.value.tts?.favoriteVoices || []).some(v => v.name === name)
  const externalActions = (url: string, openTitle: string, copyTitle: string) => [
    { title: openTitle, icon: '#iconLink', disabled: !!operation.value, onClick: () => window.open(url, '_blank', 'noopener') },
    { title: copyTitle, icon: '#iconCopy', disabled: !!operation.value, onClick: async () => { try { await navigator.clipboard.writeText(url); showMessage(i18n.linkCopied || '链接已复制', 1800, 'info') } catch { showMessage(i18n.copyLinkManualHint || '复制失败，请右键链接并复制地址', 2500, 'error') } } }
  ]
  const voiceSections = computed(() => [
    { key: 'ttsFavorites', title: i18n.ttsFavoriteVoices || '我的语音', hint: `${i18n.ttsCurrentVoice || '当前'}: ${settings.value.tts?.voice || ''}`, rows: myVoices.value.map((v: any) => ({ key: v.name, text: v.displayName, meta: v.isCustom ? (i18n.ttsCustomNeural || '自定义神经') : (v.isOffline ? (i18n.ttsOfflineModelTag || '离线模型') : (v.isLocal ? (i18n.localVoice || '本机') : v.locale)), active: settings.value.tts?.voice === v.name, pick: () => selectVoice(v), action: v.isLocal || v.isOffline || v.isCustom ? undefined : () => toggleFavorite(v), actionTitle: i18n.delete || '删除' })), empty: i18n.ttsNoFavorites || '暂无，请点击下方加载' },
    { key: 'ttsVoices', title: i18n.ttsVoiceList || '在线语音', hint: i18n.ttsOnlineHint || '点击语音名称选择，点击星号收藏', rows: onlineVoices.value.map(v => ({ key: v.name, text: v.displayName, meta: v.locale, active: settings.value.tts?.voice === v.name, pick: () => selectVoice(v), action: () => toggleFavorite(v), actionTitle: isFavorite(v.name) ? (i18n.ttsUnfavorite || '取消收藏') : (i18n.ttsFavorite || '收藏') })), empty: i18n.ttsNoVoices || '暂无语音', loadLabel: i18n.ttsLoadVoices || '加载语音' }
  ])
  const offlineRows = computed(() => {
    const installedMap = new Map(models.value.filter(m => m.installed).map(m => [m.id, m]))
    const presetIds = new Set(RECOMMENDED_OFFLINE_MODELS.map(p => p.id))
    const presetRows = RECOMMENDED_OFFLINE_MODELS.map(preset => {
      const installed = installedMap.get(preset.id)
      const downloading = operation.value === `download:${preset.id}`
      const removing = operation.value === `remove:${preset.id}`
      const presetName = i18n[`ttsOffline_${preset.id}_name`] || preset.name
      const presetDesc = i18n[`ttsOffline_${preset.id}_desc`] || preset.desc
      if (installed) {
        return {
          key: `preset-${preset.id}`,
          text: presetName,
          hint: presetDesc,
          meta: removing ? (i18n.deleting || '正在删除…') : (i18n.installed || '已安装'),
          alwaysShowActions: true,
          actionTitle: confirmingRemoval.value === installed.id ? (i18n.confirmDeleteBtn || '确认删除') : (i18n.deleteModel || '删除模型'),
          actionIcon: '#lucide-trash-2',
          actionDisabled: !!operation.value,
          action: () => remove(installed),
        }
      }
      return {
        key: `preset-${preset.id}`,
        text: presetName,
        hint: presetDesc,
        meta: downloading ? `${i18n.downloadingInstall || '下载安装中'} ${progress.value}%` : (i18n.notInstalled || '未安装'),
        alwaysShowActions: true,
        actionTitle: downloading ? `${progress.value}%` : (i18n.oneClickDownload || '一键下载'),
        actionIcon: '#iconDownload',
        actionDisabled: !!operation.value,
        action: () => downloadPreset(preset),
      }
    })
    const customInstalledRows = models.value
      .filter(m => m.installed && !presetIds.has(m.id))
      .map(model => ({
        key: model.id,
        text: model.name,
        meta: operation.value === `remove:${model.id}` ? (i18n.deleting || '正在删除…') : (i18n.installed || '已安装'),
        alwaysShowActions: true,
        actionTitle: confirmingRemoval.value === model.id ? (i18n.confirmDeleteBtn || '确认删除') : (i18n.deleteModel || '删除模型'),
        actionIcon: '#lucide-trash-2',
        actionDisabled: !!operation.value,
        action: () => remove(model),
      }))
    return [
      ...presetRows,
      ...customInstalledRows,
      { key: 'import-kokoro', text: i18n.ttsImportArchive || '手动导入模型包（.tar.bz2）', meta: i18n.ttsImportArchiveDesc || '支持 Matcha / Kokoro / Kitten / VITS', alwaysShowActions: true, actionTitle: i18n.ttsImportArchiveBtn || '导入模型包', actionIcon: '#iconFolder', actionDisabled: !!operation.value, action: openArchiveImport },
      { key: 'import-piper', text: i18n.ttsImportFolder || '手动导入模型文件夹', meta: i18n.ttsImportFolderDesc || '支持解压后的离线模型目录', alwaysShowActions: true, actionTitle: i18n.importFolder || '导入文件夹', actionIcon: '#iconFolder', actionDisabled: !!operation.value, action: openFolderImport },
      { key: 'official-models', text: i18n.ttsOfficialModels || '更多官方 TTS 模型（Sherpa-ONNX）', actions: externalActions(OFFICIAL_TTS_MODELS_URL, i18n.ttsOpenOfficialModels || '打开官网模型列表', i18n.ttsCopyOfficialModels || '复制官网模型列表链接') },
    ]
  })
  return { voices, loading, progress, models, operation, confirmingRemoval, onlineLangFilter, voiceSections, offlineRows, load, loadOffline, selectVoice, toggleFavorite, downloadPreset, importPiper, importArchive }
}

// ===== 预设主题 =====
export const PRESET_THEMES: Record<string, ReadTheme> = { default: { name: 'themeDefault', color: '#202124', bg: '#ffffff' }, auto: { name: 'themeAuto', color: 'var(--b3-theme-on-background)', bg: 'var(--b3-theme-background)' }, almond: { name: 'themeAlmond', color: '#414441', bg: '#FAF9DE' }, autumn: { name: 'themeAutumn', color: '#414441', bg: '#FFF2E2' }, green: { name: 'themeGreen', color: '#414441', bg: '#E3EDCD' }, blue: { name: 'themeBlue', color: '#414441', bg: '#DCE2F1' }, night: { name: 'themeNight', color: '#fff6e6', bg: '#415062' }, dark: { name: 'themeDark', color: '#d5cecd', bg: '#414441' }, gold: { name: 'themeGold', color: '#b58931', bg: '#081010' } }

// ===== 工具 =====
const fixUrl = (u: string) => !u || u[0] === '/' || u.startsWith('http') ? u : `/${u}`;
// ===== 文档链接排除：关键词（支持 *）/ 路径前缀 / 正则 =====
const docLines = (v = '') => v.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
const docEsc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const docPath = (v = '') => {
  try { v = decodeURIComponent(v) } catch {}
  const cloud = v.match(/(?:siyuan-cloud:\/\/+|\/plugin\/private\/siyuan-cloud\/[pd]?\/?)/i)
  v = cloud ? `siyuan-cloud/${v.slice(cloud.index! + cloud[0].length)}` : v.replace(/^asset:\/\//i, '').replace(/^(?:https?:\/\/[^/]+)?\/+/, '')
  return v.replace(/\/+$/, '').toLowerCase()
}
export const isDocAssetExcluded = (url = '', s?: ReaderSettings) => {
  if (!url || !s) return false
  let text = url
  try { text = decodeURIComponent(url) } catch {}
  const name = text.split(/[?#]/)[0].split('/').pop() || '', path = docPath(text)
  if (docLines(s.docAssetExcludeKeywords).some(k => {
    const re = new RegExp(k.split('*').map(docEsc).join('.*'), 'i')
    return re.test(name) || re.test(text)
  })) return true
  if (docLines(s.docAssetExcludePaths).some(p => {
    const pre = docPath(p)
    return !!pre && (path === pre || path.startsWith(pre + '/'))
  })) return true
  try { return !!s.docAssetExcludeRegex.trim() && new RegExp(s.docAssetExcludeRegex).test(text) } catch { return false }
}
const msg = { success: (m: string) => showMessage(m, 2000, 'info'), error: (m: string) => showMessage(m, 3000, 'error') };
export const getReaderTheme = (s: ReaderSettings) => ({ ...(s.theme === 'custom' ? s.customTheme : PRESET_THEMES[s.theme] || PRESET_THEMES.default), bgImg: s.backgroundImage || '' });
export const CUSTOM_FONT_DIR = '/data/public/siyuan-sireader/fonts'
export const customFontUrl = (file = '') => `/public/siyuan-sireader/fonts/${encodeURIComponent(file)}`

export const applyTheme = (el: HTMLElement, s: ReaderSettings) => { const t = getReaderTheme(s); const img = t.bgImg; Object.assign(el.style, { color: t.color, backgroundColor: img ? 'transparent' : t.bg, backgroundImage: img ? `url("${fixUrl(img)}")` : '', backgroundSize: img ? 'cover' : '', backgroundPosition: img ? 'center' : '', backgroundRepeat: img ? 'no-repeat' : '' }); };

// ===== 默认配置 =====
export const LINK_KEY_ALIASES: Record<string, string> = {
  title: '书名', author: '作者', chapter: '章节', location: '位置',
  url: '链接', text: '文本', note: '笔记', image: '图片',
}
export const WEREAD_KEY_ALIASES: Record<string, string> = {
  title: '书名', cover: '封面', author: '作者', link: '链接', detailLink: '详情链接',
  publisher: '出版社', category: '分类', publishDate: '出版时间', wordCount: '字数',
  readers: '阅读人数', rating: '评分', progress: '进度', readingTime: '阅读时长', intro: '简介',
  toc: '目录', highlights: '划线', highlightsAndNotes: '划线与想法', bookmarks: '书签', notes: '想法', publicNotes: '公开想法',
}
const invertMap = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k]))
const LINK_ZH_TO_EN = invertMap(LINK_KEY_ALIASES)
const WEREAD_ZH_TO_EN = invertMap(WEREAD_KEY_ALIASES)
const swapVars = (tpl: string, map: Record<string, string>) => tpl.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, k) => map[k] ? `{{${map[k]}}}` : m)
export const DEFAULT_WEREAD_EXPORT_TEMPLATE = `# {{书名}}\n\n{{封面}}\n\n- 作者：{{作者}}\n- 微信读书：{{链接}}\n- 书籍详情：{{详情链接}}\n- bookId：{{bookId}}\n- ISBN：{{ISBN}}\n- 出版社：{{出版社}}\n- 分类：{{分类}}\n- 出版时间：{{出版时间}}\n- 字数：{{字数}}\n- 阅读人数：{{阅读人数}}\n- 评分：{{评分}}\n\n{{简介}}\n\n## 目录\n\n{{目录}}\n\n## 划线与想法\n\n{{划线与想法}}\n\n## 书签\n\n{{书签}}`
const DEFAULT_WEREAD_EXPORT_TEMPLATE_EN = `# {{title}}\n\n{{cover}}\n\n- Author: {{author}}\n- WeRead: {{link}}\n- Book Details: {{detailLink}}\n- bookId: {{bookId}}\n- ISBN: {{ISBN}}\n- Publisher: {{publisher}}\n- Category: {{category}}\n- Published: {{publishDate}}\n- Word Count: {{wordCount}}\n- Readers: {{readers}}\n- Rating: {{rating}}\n\n{{intro}}\n\n## Table of Contents\n\n{{toc}}\n\n## Highlights & Notes\n\n{{highlightsAndNotes}}\n\n## Bookmarks\n\n{{bookmarks}}`
const DEFAULT_LINK_FORMAT_ZH = '> [!NOTE] 📑 {{书名}}\n> [{{章节}}]({{链接}}) {{文本}}\n> {{图片}}\n> {{笔记}}'
export const getDefaultLinkFormat = (custom?: I18nDict) => isZhLocale(custom) ? DEFAULT_LINK_FORMAT_ZH : swapVars(DEFAULT_LINK_FORMAT_ZH, LINK_ZH_TO_EN)
export const getDefaultWereadExportTemplate = (custom?: I18nDict) => isZhLocale(custom) ? DEFAULT_WEREAD_EXPORT_TEMPLATE : DEFAULT_WEREAD_EXPORT_TEMPLATE_EN
export const getDefaultAnnotationTagPresets = (custom?: I18nDict) => `${t('ungrouped', '未分组', undefined, custom)}:`

const DEFAULT_SETTINGS: ReaderSettings = { enabled: true, openMode: 'newTab', navPosition: 'top', pageAnimation: 'push', viewMode: 'single', theme: 'auto', customTheme: { name: 'custom', color: '#202124', bg: '#ffffff' }, backgroundImage: '', notebookId: '', parentDoc: undefined, noteInsertTarget: 'clipboard', noteInsertMode: 'insertBlock', linkFormat: DEFAULT_LINK_FORMAT_ZH, wereadExportTemplate: DEFAULT_WEREAD_EXPORT_TEMPLATE, annotationTagPresets: '未分组:', annotationSyncOnAdd: false, annotationSyncOnDelete: false, bookshelfCoverSize: 120, bookshelfHiddenItems: [], openDocAssets: true, docAssetExcludeKeywords: '', docAssetExcludePaths: '', docAssetExcludeRegex: '', epubOpeningSplash: false, enableWeread: true, enableRss: true, toolbarOpacity: 70, pdfSidebarPanel: 'outline', pdfAnnotationToolDefaults: {}, quickSendDocs: [], textSettings: { fontFamily: 'serif', fontSize: 16, fontWeight: 400, letterSpacing: 0, overrideFontSize: false, overrideLetterSpacing: false, overrideAlignment: false, textAlign: 'justify', customFont: { fontFamily: '', fontFile: '' } }, paragraphSettings: { overrideLineHeight: false, overrideParagraphSpacing: false, overrideIndent: false, lineHeight: 1.6, paragraphSpacing: 1, textIndent: 2 }, layoutSettings: { maxInlineSize: 0, marginTopPx: 44, marginBottomPx: 44, marginLeftPx: 16, marginRightPx: 16, gapPercent: 5, showHeader: true, showFooter: true, showRemainingTime: false, showProgressInfo: true, progressStyle: 'fraction', referencePageCount: 0, showCurrentTime: false, showCurrentBatteryStatus: false, use24HourClock: false }, visualSettings: { brightness: 1, contrast: 1, sepia: 0, saturate: 1, invert: false }, translation: { engine: 'azure', hoverDict: true, hoverDictKey: 'alt', defaultDict: 'auto' }, tts: { enabled: false, voice: 'zh-CN-XiaoxiaoNeural', rate: 1.0, pitch: 1.0, sentenceGap: 0, paragraphGap: 0.3, autoTurnPage: false, highlightText: true }, }
export const LINK_FORMAT_PRESETS: Record<LinkFormatPreset, string> = {
  simple: '[{{书名}}]({{链接}}) {{文本}}',
  heading: '## {{书名}}\n- [{{章节}}]({{链接}}) {{文本}}\n- {{位置}}\n- {{笔记}}\n- {{图片}}',
  list: '- [{{书名}} / {{章节}}]({{链接}})\n- {{文本}}\n- {{笔记}}\n- {{图片}}',
  quote: '> [{{书名}} · {{章节}}]({{链接}}) {{文本}}\n>\n> {{笔记}}\n>\n> {{图片}}',
  code: '### {{书名}}\n```md\n[{{章节}}]({{链接}}) {{文本}}\n{{笔记}}\n```\n{{图片}}'
}
export const getLinkFormatPresets = (custom?: I18nDict): Record<LinkFormatPreset, string> => isZhLocale(custom)
  ? LINK_FORMAT_PRESETS
  : Object.fromEntries(Object.entries(LINK_FORMAT_PRESETS).map(([k, v]) => [k, swapVars(v, LINK_ZH_TO_EN)])) as Record<LinkFormatPreset, string>
const normalizeLinkFormat = (value = '') => value.replace(/截图/g, '图片').replace(/(?<!\{\{)(?:书名|作者|章节|位置|链接|文本|笔记|图片)(?!\}\})/g, m => `{{${m}}}`)
const splitTags = (value = '') => value.split(/[#;,\uFF1B\uFF0C\u3001\n]/).map(tag => tag.trim()).filter(Boolean)

// ===== UI配置常量 =====
const r = (k: string, min: number, max: number, step: number, unit = '') => ({ key: k, type: 'range' as const, min, max, step, unit })
const c = (key: string) => ({ key, type: 'checkbox' as const })
export const UI_CONFIG = { interfaceItems: [{ key: 'openMode', opts: ['newTab', 'rightTab', 'bottomTab', 'newWindow'] }, { key: 'openDocAssets', type: 'checkbox' as const }, { key: 'epubOpeningSplash', type: 'checkbox' as const }, c('enableWeread'), c('enableRss'), { key: 'navPosition', opts: ['left', 'right', 'top', 'bottom'] }, { key: 'viewMode', opts: ['single', 'double', 'scroll'] }, { key: 'pageAnimation', opts: ['none', 'push', 'slide', 'curl'] }, r('bookshelfCoverSize', 80, 160, 10, 'px'), r('toolbarOpacity', 0, 100, 5, '%'), r('pdfRenderMaxWidth', 640, 3200, 640), { key: 'pdfSidebarPanel', opts: ['outline', 'thumbnails', 'attachments'], labels: ['sidebarOutline', 'tocThumbnail', 'sidebarAttachments'] }, { key: 'pdfHideToolbar', type: 'checkbox' as const }], customThemeItems: [{ key: 'color', label: 'textColor', type: 'color' }, { key: 'bg', label: 'bgColor', type: 'color' }, { key: 'bgImg', label: 'bgImage', type: 'text' }], appearanceGroups: [{ title: 'textSettings', items: [c('overrideFontSize'), r('fontSize', 12, 32, 1, 'px'), r('fontWeight', 300, 900, 100), c('overrideLetterSpacing'), r('letterSpacing', 0, 0.2, 0.01, 'em'), c('overrideAlignment'), { key: 'textAlign', opts: ['justify', 'left', 'right', 'center'], labels: ['alignJustify', 'alignLeft', 'alignRight', 'alignCenter'] }] }, { title: 'paragraphSettings', items: [c('overrideLineHeight'), r('lineHeight', 1.0, 3.0, 0.1), c('overrideParagraphSpacing'), r('paragraphSpacing', 0, 2, 0.1, 'em'), c('overrideIndent'), r('textIndent', 0, 4, 0.5, 'em')] }, { title: 'layoutSettings', items: [r('maxInlineSize', 0, 1200, 20, 'px'), r('marginTopPx', 0, 144, 4, 'px'), r('marginBottomPx', 0, 144, 4, 'px'), r('marginLeftPx', 0, 144, 4, 'px'), r('marginRightPx', 0, 144, 4, 'px'), r('gapPercent', 0, 30, 1, '%'), c('showHeader'), c('showFooter'), c('showRemainingTime'), c('showProgressInfo'), { key: 'progressStyle', opts: ['fraction', 'percentage', 'reference'], labels: ['progressStyleFraction', 'progressStylePercentage', 'progressStyleReference'] }, r('referencePageCount', 0, 10000, 50), c('showCurrentTime'), c('showCurrentBatteryStatus'), c('use24HourClock')] }, { title: 'visualSettings', items: [r('brightness', 0.5, 1.5, 0.05), r('contrast', 0.5, 1.5, 0.05), r('sepia', 0, 1, 0.05), r('saturate', 0, 2, 0.1), { key: 'invert', type: 'checkbox' as const }] }], ttsItems: [{ key: 'enabled', type: 'checkbox' as const }, r('rate', 0.5, 2.0, 0.1, 'x'), r('pitch', 0.5, 1.5, 0.1), r('sentenceGap', 0, 3, 0.1, 's'), r('paragraphGap', 0, 5, 0.1, 's')], ttsOptions: [{ key: 'autoTurnPage', type: 'checkbox' as const }, { key: 'highlightText', type: 'checkbox' as const }] }
export const DEFAULT_NAV_ITEMS: NavItem[] = [
  { id: 'bookshelf', icon: 'lucide-library-big', tip: 'bookshelf', enabled: true, order: 0 },
  { id: 'search', icon: 'lucide-book-search', tip: 'search', enabled: true, order: 1 },
  { id: 'notes', icon: 'lucide-notebook-pen', tip: 'quickNotes', enabled: true, order: 5 },
  { id: 'toc', icon: 'lucide-scroll-text', tip: 'sidebarToc', enabled: true, order: 3 },
  { id: 'mark', icon: 'lucide-square-pen', tip: 'sidebarAnnotation', enabled: true, order: 4 },
  { id: 'appearance', icon: 'lucide-settings-2', tip: 'sidebarSettings', enabled: true, order: 7 }
]
export const NOTE_TARGET_OPTIONS = ['clipboard', 'current', 'notebook', 'document', 'dailynote'] as const
export const NOTE_MODE_OPTIONS = ['insertBlock', 'prependBlock', 'appendBlock', 'updateBlock', 'prependDoc', 'appendDoc'] as const
export const NOTE_MODE_LABELS: Record<typeof NOTE_MODE_OPTIONS[number], string> = { insertBlock: 'noteInsertModeCursor', prependBlock: 'noteInsertModeBefore', appendBlock: 'noteInsertModeAfter', updateBlock: 'noteInsertModeReplace', prependDoc: 'noteInsertModeDocTop', appendDoc: 'noteInsertModeDocBottom' }
export const SETTING_SECTION_ICONS = {
  root: { preview: '#lucide-eye', license: '#lucide-square-star', interface: '#lucide-monitor-cog', theme: '#lucide-palette', dictionary: '#lucide-languages', other: '#lucide-notebook-tabs', mark: '#lucide-square-pen', tts: '#lucide-volume-2' },
  sub: { navItems: '#lucide-list-tree', customFont: '#lucide-book-text', docAssetExclude: '#lucide-eye-off' },
  appearance: { textSettings: '#lucide-book-open-text', paragraphSettings: '#lucide-scroll-text', layoutSettings: '#lucide-layout-template', visualSettings: '#lucide-sliders-horizontal' },
  dictionary: { offlineDict: '#lucide-hard-drive', onlineDict: '#lucide-wifi' },
  voice: { ttsFavorites: '#lucide-star', ttsVoices: '#lucide-radio', ttsCustom: '#lucide-cpu', ttsOffline: '#lucide-hard-drive' }
} as const
export const settingSectionIcon = (group: keyof typeof SETTING_SECTION_ICONS, key: string) => (SETTING_SECTION_ICONS[group] as Record<string, string>)[key] || '#lucide-settings-2'
export const SectionTitle = defineComponent({
  props: { title: { type: String, required: true }, icon: { type: String, required: true }, open: Boolean, ariaLabel: String },
  emits: ['toggle'],
  setup: (props, { emit, slots }) => () => h('li', { class: 'b3-list-item sr-section-title', onClick: (e: MouseEvent) => (e.stopPropagation(), emit('toggle')) }, [
    h('span', { class: 'b3-list-item__toggle b3-list-item__toggle--hl' }, [h('svg', { class: ['b3-list-item__arrow', { 'b3-list-item__arrow--open': props.open }] }, [h('use', { 'xlink:href': '#iconRight' })])]),
    h('svg', { class: 'b3-list-item__graphic' }, [h('use', { 'xlink:href': props.icon })]),
    h('span', { class: ['b3-list-item__text', { ariaLabel: !!props.ariaLabel }], 'aria-label': props.ariaLabel || undefined }, props.title),
    slots.default?.()
  ])
})
export const SettingSection = defineComponent({
  props: { title: { type: String, required: true }, icon: { type: String, required: true }, open: Boolean, name: String },
  emits: ['toggle'],
  setup: (props, { emit, slots }) => () => h('ul', { class: 'b3-list b3-list--background', 'data-name': props.name || undefined }, [
    h(SectionTitle, { title: props.title, icon: props.icon, open: props.open, onToggle: () => emit('toggle') }, slots.action ? { default: slots.action } : undefined),
    props.open ? slots.default?.() : null
  ])
})
export const SettingItem = defineComponent({
  props: { item: { type: Object, required: true }, modelValue: [String, Number, Boolean], label: String, hint: String, i18n: Object },
  emits: ['change', 'input', 'enter'],
  setup: (props, { emit, slots }) => {
    const val = (e: Event) => (e.target as HTMLInputElement).value
    const checked = (e: Event) => (e.target as HTMLInputElement).checked
    const control = () => {
      const item = props.item as any
      const opts = item.options || (item.opts ? item.opts.map((v: string, i: number) => ({ value: v, label: item.labels?.[i] ? (props.i18n as any)?.[item.labels[i]] : ((props.i18n as any)?.[v] || v) })) : null)
      if (opts) return h('select', { value: props.modelValue, class: ['b3-select', item.stacked ? 'sr-full' : 'sr-control'], onChange: (e: Event) => emit('change', val(e)) }, [
        item.empty ? h('option', { value: '' }, item.empty) : null,
        ...opts.map((o: any) => h('option', { key: o.value, value: o.value }, o.label)),
      ])
      if (item.type === 'checkbox') return h('input', { checked: props.modelValue, type: 'checkbox', class: 'b3-switch', onChange: (e: Event) => emit('change', checked(e)) })
      if (item.type === 'textarea') return h('textarea', { value: props.modelValue, class: 'b3-text-field sr-full', rows: item.rows || 3, placeholder: item.placeholder || '', onInput: (e: Event) => emit('input', val(e)) })
      if (item.type === 'color') return h('input', { value: props.modelValue, type: 'color', class: 'sr-color', onChange: (e: Event) => emit('change', val(e)) })
      if (item.type === 'text' || item.type === 'password' || item.type === 'search') {
        return h('input', {
          value: props.modelValue,
          type: item.type === 'password' ? 'password' : 'text',
          class: ['b3-text-field', item.stacked ? 'sr-full' : (item.wide ? 'sr-control-wide' : 'sr-control')],
          placeholder: item.placeholder || '',
          onInput: (e: Event) => emit('input', val(e)),
          onChange: (e: Event) => emit('change', val(e)),
          onKeyup: (e: KeyboardEvent) => e.key === 'Enter' && emit('enter'),
        })
      }
      return h('input', { value: props.modelValue, type: 'range', class: 'b3-slider sr-control ariaLabel', min: item.min, max: item.max, step: item.step, 'data-position': 'north', 'data-tooltip-encoding': 'none', 'aria-label': `${props.modelValue}${item.unit || ''}`, onInput: (e: Event) => emit('input', Number(val(e))) })
    }
    return () => {
      const stacked = !!(props.item as any).stacked || (props.item as any).type === 'textarea' || (props.item as any).type === 'search'
      return h('li', { class: ['b3-list-item b3-list-item--hide-action', { 'sr-col': stacked }] }, [
        props.label ? h('span', { class: ['b3-list-item__text', { ariaLabel: !!props.hint }], 'aria-label': props.hint || undefined }, props.label) : null,
        slots.before?.(),
        control(),
        slots.default?.(),
      ])
    }
  }
})
export const SettingRows = defineComponent({
  props: { rows: { type: Array, default: () => [] }, empty: String, loading: Boolean, loadLabel: String, i18n: Object },
  emits: ['load'],
  setup: (props, { emit }) => {
    const stop = (e: MouseEvent, fn?: () => void) => (e.stopPropagation(), fn?.())
    const actionButton = (a: any) => h('span', { key: a.key || a.title, class: ['b3-list-item__action ariaLabel', { 'ft__secondary': a.disabled }], 'data-position': 'west', 'data-tooltip-encoding': 'none', 'aria-label': a.title || '', 'aria-disabled': a.disabled ? 'true' : undefined, onClick: (e: MouseEvent) => stop(e, a.disabled ? undefined : a.onClick) }, [h('svg', [h('use', { 'xlink:href': a.icon || '#iconBookmark' })])])
    return () => {
      const rows = props.rows as any[]
      if (props.loading || !rows.length) return h('li', { class: 'b3-list-item b3-list-item--hide-action' }, [
        h('span', { class: ['b3-list-item__text', { ft__secondary: !props.loadLabel }] }, props.loading ? `${(props.i18n as any)?.loading || '加载中'}...` : (props.loadLabel || props.empty)),
        props.loadLabel && !props.loading ? actionButton({ key: 'load', title: props.loadLabel, icon: '#iconRefresh', onClick: () => emit('load') }) : null
      ])
      if (rows[0]?.layout === 'grid') return h('li', { class: 'sr-resource-grid' }, rows.map((row: any) => h('div', { key: row.key, class: ['sr-resource-tile', { 'sr-resource-tile--active': row.active }], title: row.text, 'aria-label': row.text, onClick: (e: MouseEvent) => stop(e, row.pick) }, [
        row.graphic,
        h('span', { class: 'sr-resource-actions' }, (row.actions || []).map(actionButton))
      ])))
      return rows.map((row: any) => h('li', { key: row.key, class: ['b3-list-item', { 'b3-list-item--hide-action': !row.alwaysShowActions, 'b3-list-item--focus': row.active }], draggable: row.draggable, onClick: (e: MouseEvent) => stop(e, row.pick), onDragstart: row.dragstart, onDragend: row.dragend, onDragover: row.dragover, onDrop: row.drop }, [
        row.graphic ? h('span', { class: 'b3-list-item__graphic' }, row.graphic) : null,
        h('span', { class: ['b3-list-item__text', { ariaLabel: !!row.hint }], 'aria-label': row.hint || undefined, style: row.textStyle }, row.text),
        row.meta ? h('span', { class: ['b3-list-item__meta', { 'ariaLabel': !!row.metaTitle }], 'data-position': 'west', 'data-tooltip-encoding': 'none', 'aria-label': row.metaTitle || undefined }, row.meta) : null,
        row.checkbox !== undefined ? h('input', { type: 'checkbox', class: 'b3-switch', checked: row.checkbox, disabled: row.disabled, onClick: (e: MouseEvent) => e.stopPropagation(), onChange: (e: Event) => row.onCheck?.((e.target as HTMLInputElement).checked) }) : null,
        ...(row.actions || []).filter((a: any) => a.show !== false).map(actionButton),
        row.action ? actionButton({ key: 'action', title: row.actionTitle, icon: row.actionIcon, disabled: row.actionDisabled, onClick: row.action }) : null
      ]))
    }
  }
})
export const savePublicImage = async (file: File, folder = 'backgrounds') => {
  const ext = file.name.split('.').pop() || 'png', name = `${folder}-${Date.now()}.${ext}`, dir = `/data/public/siyuan-sireader/${folder}`
  await writeManagedFile(file, `${dir}/${name}`, name)
  return `/public/siyuan-sireader/${folder}/${name}`
}
export interface PublicImageInfo { name: string; url: string }
let publicImages: PublicImageInfo[] = [], publicImageTask: Promise<PublicImageInfo[]> | null = null
export const scanPublicImages = async (force = false): Promise<PublicImageInfo[]> => {
  if (!force && publicImages.length) return publicImages
  if (!force && publicImageTask) return publicImageTask
  publicImageTask = (async () => {
    const result = await readDir('/data/public/siyuan-sireader/backgrounds').catch(() => null) as any
    const list = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : []
    return publicImages = list.filter((f: any) => !f.isDir && /\.(png|jpe?g|gif|webp|avif)$/i.test(f.name)).map((f: any) => ({ name: f.name, url: `/public/siyuan-sireader/backgrounds/${encodeURIComponent(f.name)}` }))
  })().finally(() => publicImageTask = null)
  return publicImageTask
}
export const deletePublicImage = async (name: string) => {
  await removeManagedFileTransactionally(`/data/public/siyuan-sireader/backgrounds/${name}`)
  publicImages = publicImages.filter(image => image.name !== name)
}
export const uploadPublicImage = async (file: File) => {
  const url = await savePublicImage(file, 'backgrounds')
  await scanPublicImages(true)
  return url
}
export const setCustomBackgroundImage = async (settings: ReaderSettings, file: File) => {
  settings.backgroundImage = await uploadPublicImage(file)
}
export const setCustomBackgroundFromInput = async (settings: ReaderSettings, e: Event) => {
  const input = e.target as HTMLInputElement, file = input.files?.[0]
  if (!file) return false
  try { await setCustomBackgroundImage(settings, file); return true }
  finally { input.value = '' }
}
const LICENSE_ICONS: Record<string, string> = { lifetime: '#iconLicenseLifetime', annual: '#iconLicenseAnnual', monthly: '#iconLicenseMonthly', trial: '#iconLicenseTrial' }
const LICENSE_TYPES: Record<string, [string, string]> = {
  free: ['basicVersion', '基础版'], trial: ['trialVersion', '体验会员'],
  monthly: ['monthlyVersion', '月付会员'], annual: ['annualVersion', '年付会员'], lifetime: ['lifetimeVersion', '永久会员'],
}
export const getLicenseMedia = (license: any, avatar: string, i18n: any, status?: string, waitingPayment = false) => {
  const type = String(license?.type || '')
  const [key, fallback] = LICENSE_TYPES[type] || ['trialVersion', '会员']
  const exp = Number(license?.expiresAt || 0)
  const sub = status === 'unauthenticated' ? (i18n?.licenseLoginFirst || '请先在思源「设置 → 账号」登录')
    : waitingPayment ? (i18n?.licenseBoundWaitingShort || '已绑定，等待小程序开通后自动生效…')
      : !license ? (i18n?.licenseScanToBind || '扫码绑定微信，跨端自动同步')
        : status === 'expired' ? `${license.userName || license.userId} · ${i18n?.expired || '已过期'}`
          : status === 'free' ? `${license.userName || license.userId} · ${i18n?.licenseNotActivated || '未开通会员'}`
            : `${license.userName || license.userId} · ${exp > 0 ? `${i18n?.validUntil || '有效期至'} ${new Date(exp).toLocaleDateString()}` : (i18n?.permanent || '永久有效')}`
  return {
    avatar: avatar || ((globalThis as any)?.window?.siyuan?.user?.userAvatarURL || ''),
    icon: LICENSE_ICONS[type] || '#iconLicenseTrial',
    title: license ? (i18n?.[key] || fallback) : (status === 'unauthenticated' ? (i18n?.notLoggedIn || '未登录账号') : (i18n?.sireaderMembership || '思阅会员')),
    sub,
  }
}

// ===== 字体 =====
let cachedFonts: FontFileInfo[] | null = null, fontScanTask: Promise<FontFileInfo[]> | null = null, loadedFontKey = '';
export const scanCustomFonts = async (force = false): Promise<FontFileInfo[]> => {
  if (!force && cachedFonts) return cachedFonts
  if (!force && fontScanTask) return fontScanTask
  fontScanTask = (async () => {
  const files = await readDir(CUSTOM_FONT_DIR).catch(() => null) as any
  const list = Array.isArray(files?.data) ? files.data : Array.isArray(files) ? files : []
  const filesFonts = list.filter((f: any) => !f.isDir && /\.(ttf|otf|woff2?)$/i.test(f.name)).map((f: any) => ({ name: f.name, displayName: f.name.replace(/\.(ttf|otf|woff2?)$/i, ''), source: 'file' as const }))
  const locals: FontFileInfo[] = []
  const addLocal = (family: unknown, label?: unknown) => {
    const name = String(family || '').trim()
    const displayName = String(label || name).trim()
    const existing = locals.find(font => font.name === `local:${name}`)
    if (existing) { if (displayName && existing.label === name) existing.label = `${displayName} (${name})`; return }
    if (!name) return
    locals.push({ name: `local:${name}`, displayName: name, label: displayName === name ? name : `${displayName} (${name})`, source: 'local' })
  }
  const win = typeof window === 'undefined' ? null : window as any
  if (typeof win?.queryLocalFonts === 'function') {
    try { for (const f of await win.queryLocalFonts({ postscriptNames: true })) addLocal(f.family || f.fullName, f.fullName) } catch { /* use the registry fallback */ }
  }
  const req = win?.require || (() => { try { return win?.parent?.require } catch { return null } })()
  if (!locals.length && typeof req === 'function') {
    try {
      const execFile = req('child_process').execFile
      const query = (key: string) => new Promise<string>(resolve => execFile('reg.exe', ['query', key], { windowsHide: true }, (_error: unknown, stdout: string) => resolve(stdout || '')))
      const fontKeys = ['HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows NT\\CurrentVersion\\Fonts']
      const aliasKeys = ['HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\FontSubstitutes', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\FontSubstitutes']
      const texts = await Promise.all([...fontKeys, ...aliasKeys].map(query))
      for (const line of texts.slice(0, fontKeys.length).join('\n').split(/\r?\n/)) { const match = line.match(/^\s+(.+?)\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)$/i); if (match) addLocal(match[1].replace(/\s*\(.*\)$/, '').trim()) }
      for (const line of texts.slice(fontKeys.length).join('\n').split(/\r?\n/)) { const match = line.trim().match(/^(.+?)\s+REG_SZ\s+(.+)$/i); if (match) addLocal(match[2].trim(), match[1].trim()) }
    } catch { /* local font enumeration is optional */ }
  }
  return cachedFonts = [...locals, ...filesFonts]
  })().finally(() => fontScanTask = null)
  return fontScanTask
}
export const loadFonts = (fonts: FontFileInfo[]) => {
  const key = fonts.map(f => f.name).join('|')
  if (key === loadedFontKey) return
  loadedFontKey = key
  const s = document.getElementById('sr-fonts') || Object.assign(document.createElement('style'), { id: 'sr-fonts' })
  s.parentNode || document.head.appendChild(s)
  s.textContent = fonts.filter(f => f.source !== 'local' && !f.name.startsWith('local:')).map(f => `@font-face{font-family:"${f.displayName}";src:url("${customFontUrl(f.name)}");font-display:swap}`).join('')
};
export const preloadFont = (font?: FontFileInfo) => font && document.fonts?.load(`16px "${font.displayName}"`)
export const resetToDefaults = (s: any) => Object.assign(s, cloneSettings({ textSettings: DEFAULT_SETTINGS.textSettings, paragraphSettings: DEFAULT_SETTINGS.paragraphSettings, layoutSettings: DEFAULT_SETTINGS.layoutSettings, visualSettings: DEFAULT_SETTINGS.visualSettings }));

// ===== 链接格式化 =====
const applyTpl=(t:string,v:Record<string,string>)=>{const ph:Record<string,string>={};let i=0;Object.entries(v).forEach(([k,val])=>{const p=`\x00${i++}\x00`;ph[p]=val;k.split('|').forEach(s=>t=t.replace(new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g'),p))});return Object.entries(ph).reduce((r,[p,val])=>r.replace(new RegExp(p,'g'),()=>val),t)}
const encodeReadableParam=(v:string)=>{let value=`${v}`;try{value=decodeURIComponent(value)}catch{}return value.replace(/%/g,'%25').replace(/&/g,'%26').replace(/=/g,'%3D').replace(/#/g,'%23').replace(/\?/g,'%3F').replace(/\+/g,'%2B')}
export const buildSireaderLink=(bookUrl:string,cfi:string,id='')=>/^https?:\/\//i.test(cfi)?cfi:`sireader://open?url=${encodeReadableParam(normalizeSiyuanCloudUrl(bookUrl))}&cfi=${encodeReadableParam(cfi)}${id?`&id=${encodeReadableParam(id)}`:''}`
export const buildResumeLink=(bookUrl:string)=>`sireader://resume?url=${encodeReadableParam(normalizeSiyuanCloudUrl(bookUrl))}`
// 没有位置时落到续读链接，让书籍级链接与标注共用同一套 Markdown 模板。
const buildBookHref=(bookUrl:string,cfi:string,id='')=>cfi?buildSireaderLink(bookUrl,cfi,id):buildResumeLink(bookUrl)
// 模板原样输出：只替换占位符；一行里的占位符全为空时这行不产出（空笔记不会留下 `****` 变成分隔线），
// 末尾多余的分隔行 `>` 也不留。
export const formatBookLink=(u:string,t:string,a:string,c:string,f:string,x:string,fmt:string,n='',i='',id='')=>{
  const v:Record<string,string>={'{{书名}}|{{title}}|书名':t,'{{作者}}|{{author}}|作者':a,'{{章节}}|{{chapter}}|章节':c||t,'{{位置}}|{{location}}|位置':f,'{{链接}}|{{url}}|链接':buildBookHref(u,f,id),'{{文本}}|{{text}}|文本':x,'{{笔记}}|{{note}}|笔记':n,'{{图片}}|{{image}}|图片':i}
  const keep=(line:string)=>{const hit=Object.keys(v).filter(aliases=>aliases.split('|').some(alias=>line.includes(alias)));return !hit.length||hit.some(alias=>v[alias])}
  return fmt.split('\n').filter(keep).map(line=>applyTpl(line,v)).join('\n').replace(/(\n>)+$/,'').trim()
}

export const parseBookLink=(u:string):{bookUrl:string;cfi:string;id?:string}|null=>{
  try {
    const match=u.replace(/^<|>$/g,'').match(/^sireader:\/\/open\?(.+)$/)
    if (!match) return null
    const params=new URLSearchParams(match[1].replace(/&amp;/g,'&').replace(/\+/g,'%2B'))
    let url=params.get('url'), cfi=params.get('cfi'), id=params.get('id')||undefined
    if (!url||!cfi) return null
    url = normalizeSiyuanCloudUrl(url)
    const e=url.indexOf('://')
    if (!id&&e!==-1) {
      const path=url.slice(e+3)
      for (const pattern of [/_((?:highlight|note|bookmark|vocab)-[^_&]+)$/]) {
        const found=path.match(pattern)
        if (found) { id=found[1]; url=url.slice(0,-(id.length+1)); break }
      }
    }
    return {bookUrl:url,cfi,id}
  } catch { return null }
}

// ===== 笔记本和文档管理 =====
export const loadNotebooks = async () => { const r = await fetchSyncPost('/api/notebook/lsNotebooks', {}); return r?.code === 0 ? r.data?.notebooks || [] : [] }
export const searchDocs = async (k: string) => {
  const keyword = k.trim()
  return keyword ? await apiSearchDocs(keyword).catch(() => []) : []
}
export const useDocSearch = () => { const s = ref({ input: '', results: [] as any[], show: false }); return { state: s, search: async () => { const k = s.value.input.trim(); if (k) (s.value.results = await searchDocs(k), s.value.show = true) }, select: (d: any, f: (doc: DocInfo) => void) => (f(createDocInfo(d)), s.value = { input: '', results: [], show: false }), reset: () => s.value = { input: '', results: [], show: false } } }
export const useNotebooks = () => { const n = ref<{ id: string; name: string; icon: string }[]>([]); return { notebooks: n, load: async () => !n.value.length && (n.value = await loadNotebooks()) } }

export const useConfirm = (f: () => void) => { const c = ref(false); return { confirming: c, handleClick: () => c.value ? (f(), c.value = false) : (c.value = true) } }

// ===== 设置管理 =====
const merge = (d: any, s: any): any => { const r = { ...d }; for (const k in s) if (s[k] !== undefined && s[k] !== null) r[k] = typeof s[k] === 'object' && !Array.isArray(s[k]) && d[k] ? merge(d[k], s[k]) : s[k]; return r; };
let persistedSettings: ReaderSettings | null = null
const cloneSettings = <T>(value: T): T => JSON.parse(JSON.stringify(toRaw(value)))
const BUILTIN_LINK_EN = new Set([DEFAULT_LINK_FORMAT_ZH, ...Object.values(LINK_FORMAT_PRESETS)].map(v => swapVars(v, LINK_ZH_TO_EN)))
export const localizeTemplates = (v: ReaderSettings, custom?: I18nDict) => {
  const zh = isZhLocale(custom)
  const norm = normalizeLinkFormat(v.linkFormat || '')
  v.linkFormat = !norm ? getDefaultLinkFormat(custom) : !zh ? swapVars(norm, LINK_ZH_TO_EN) : BUILTIN_LINK_EN.has(norm) ? swapVars(norm, LINK_KEY_ALIASES) : norm
  const weread = (v.wereadExportTemplate || '').trim()
  if (!weread || (!zh && weread === DEFAULT_WEREAD_EXPORT_TEMPLATE.trim()) || (zh && weread === DEFAULT_WEREAD_EXPORT_TEMPLATE_EN.trim())) v.wereadExportTemplate = getDefaultWereadExportTemplate(custom)
  else if (!zh) v.wereadExportTemplate = swapVars(v.wereadExportTemplate!, WEREAD_ZH_TO_EN)
  const ungrouped = t('ungrouped', '未分组', undefined, custom)
  v.annotationTagPresets = (v.annotationTagPresets || `${ungrouped}:`).replace(/^(\s*)(?:未分组|Ungrouped)(\s*[:：])/gim, `$1${ungrouped}$2`)
  return v
}
export const settingsManager = {
  get: async (): Promise<ReaderSettings> => { const s = await bookshelfManager.getSetting('reader_settings'); const v = merge(cloneSettings(DEFAULT_SETTINGS), s || {}); if (Array.isArray(v.navItems) && v.navItems.length && !v.navItems.some((item: NavItem) => item.id === 'notes')) { const item = DEFAULT_NAV_ITEMS.find(item => item.id === 'notes')!, next = Math.max(-1, ...v.navItems.map((nav: NavItem) => Number(nav.order) || 0)) + 1; v.navItems = [...v.navItems.map(nav => nav.id === 'appearance' ? { ...nav, order: next + 1 } : nav), { ...item, order: next }] } if (!v.backgroundImage && v.customTheme?.bgImg) v.backgroundImage = v.customTheme.bgImg; const old = s?.layoutSettings?.headerFooterMargin; if (old > 0 && s.layoutSettings?.marginTopPx == null) Object.assign(v.layoutSettings, { marginTopPx: old, marginBottomPx: old, marginLeftPx: old, marginRightPx: old }); if (v.layoutSettings.gapPercent == null) v.layoutSettings.gapPercent = v.layoutSettings.gap || 5; if (v.layoutSettings.showHeader && v.layoutSettings.marginTopPx <= 0) v.layoutSettings.marginTopPx = 44; if (v.layoutSettings.showFooter && v.layoutSettings.marginBottomPx <= 0) v.layoutSettings.marginBottomPx = 44; v.linkFormat = normalizeLinkFormat(v.linkFormat); localizeTemplates(v); persistedSettings = cloneSettings(v); return (window as any).__sireader_settings = v; },
  save: async (settings: ReaderSettings) => { const v = cloneSettings(settings); const baseline = persistedSettings; const patch = (baseline ? diffLeaves(v as unknown as Record<string, unknown>, baseline as unknown as Record<string, unknown>) : v) as Record<string, unknown>; if (Object.keys(patch).length) await bookshelfManager.patchSetting('reader_settings', patch); persistedSettings = cloneSettings(merge(baseline || DEFAULT_SETTINGS, patch)); const current = merge((window as any).__sireader_settings || DEFAULT_SETTINGS, patch); (window as any).__sireader_settings = current; window.dispatchEvent(new CustomEvent('sireaderSettingsUpdated', { detail: current })); },
  patch: async (patch: Partial<ReaderSettings>) => { const value = cloneSettings(patch); await bookshelfManager.patchSetting('reader_settings', value); const v = merge((window as any).__sireader_settings || DEFAULT_SETTINGS, value); persistedSettings = cloneSettings(merge(persistedSettings || DEFAULT_SETTINGS, value)); (window as any).__sireader_settings = v; window.dispatchEvent(new CustomEvent('sireaderSettingsUpdated', { detail: v })); return v; }
};
export const collectAnnotationTagPresets = async (tags: unknown[] = []) => {
  const settings = (window as any).__sireader_settings as ReaderSettings
  if (!settings) return
  const ungroupedName = t('ungrouped', '未分组')
  const input = splitTags(tags.join(','))
  const lines = (settings.annotationTagPresets || `${ungroupedName}:`).split('\n')
  const known = new Set(splitTags(lines.map(line => line.split(/[:\uFF1A]/)[1] || '').join(',')))
  const add = input.filter(tag => !known.has(tag))
  if (!add.length) return
  let i = lines.findIndex(line => /^\s*(?:未分组|Ungrouped)\s*[:：]/i.test(line))
  if (i < 0) i = lines.push(`${ungroupedName}:`) - 1
  const [name, rest = ''] = lines[i].split(/[:\uFF1A]/)
  lines[i] = `${name || ungroupedName}: ${splitTags(`${rest},${add.join(',')}`).join(', ')}`
  await settingsManager.save({ ...settings, annotationTagPresets: lines.join('\n') })
}

// ===== useSetting =====
const settings = ref<ReaderSettings>({ ...DEFAULT_SETTINGS })
const isLoaded = ref(false)
const customFonts = ref<FontFileInfo[]>([])
const isLoadingFonts = ref(false)
const backgroundImages = ref<PublicImageInfo[]>([])
const isLoadingBackgrounds = ref(false)
let loadTask: Promise<void> | null = null
let fontLoadTask: Promise<void> | null = null
typeof window !== 'undefined' && window.addEventListener('sireaderSettingsUpdated', (e: Event) => { settings.value = (e as CustomEvent).detail || settings.value })
export function useSetting(plugin: Plugin) { 
  const i18n = plugin.i18n as any
  const load = () => loadTask ||= (async () => { try { settings.value = await settingsManager.get() } catch { settings.value = localizeTemplates(cloneSettings(DEFAULT_SETTINGS)); (window as any).__sireader_settings = settings.value } finally { isLoaded.value = true } })()
  const save = async () => { try { await settingsManager.save(settings.value), msg.success(i18n?.saved || '设置已保存') } catch { msg.error(i18n?.saveError || '保存失败') } };
  const loadCustomFonts = async (force = false) => {
    if (!force && customFonts.value.length) return
    if (!force && fontLoadTask) return fontLoadTask
    isLoadingFonts.value = true
    fontLoadTask = (async () => { customFonts.value = await scanCustomFonts(force); loadFonts(customFonts.value) })().finally(() => (isLoadingFonts.value = false, fontLoadTask = null))
    return fontLoadTask
  };
  const uploadCustomFonts = async (files: FileList | File[]) => {
    const fonts = Array.from(files).filter(file => /\.(ttf|otf|woff2?)$/i.test(file.name))
    if (!fonts.length) return 0
    await Promise.all(fonts.map(file => writeManagedFile(file, `${CUSTOM_FONT_DIR}/${file.name}`, file.name)))
    cachedFonts = null
    await loadCustomFonts(true)
    return fonts.length
  }
  const deleteCustomFont = async (name: string) => {
    await removeManagedFileTransactionally(`${CUSTOM_FONT_DIR}/${name}`)
    cachedFonts = null
    await loadCustomFonts(true)
  }
  const loadFont = (font?: FontFileInfo) => { void preloadFont(font) }
  const uploadBackground = async (file: File) => {
    const previous = settings.value.backgroundImage
    settings.value.backgroundImage = await uploadPublicImage(file)
    if (previous?.startsWith('/public/siyuan-sireader/backgrounds/')) await deletePublicImage(decodeURIComponent(previous.split('/').pop() || '')).catch(() => {})
    await loadBackgrounds(true)
    return settings.value.backgroundImage
  }
  const deleteBackground = async (name: string) => {
    await deletePublicImage(name)
    if (settings.value.backgroundImage?.endsWith(`/${name}`)) { settings.value.backgroundImage = ''; await save() }
    await loadBackgrounds(true)
  }
  const loadBackgrounds = async (force = false) => {
    isLoadingBackgrounds.value = true
    try { backgroundImages.value = await scanPublicImages(force) } finally { isLoadingBackgrounds.value = false }
  }
  const resetStyles = () => resetToDefaults(settings.value);
  load().then(() => Promise.all([loadCustomFonts(), loadBackgrounds()])).catch(() => {})
  return { settings, isLoaded, save, customFonts, isLoadingFonts, loadCustomFonts, loadFont, uploadCustomFonts, deleteCustomFont, backgroundImages, isLoadingBackgrounds, loadBackgrounds, uploadBackground, deleteBackground, resetStyles };
}
