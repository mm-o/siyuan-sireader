<script setup lang="ts">
import { computed, h, onMounted, onUnmounted, ref, watch } from 'vue'
import { showMessage } from 'siyuan'
import type { ReaderSettings, FontFileInfo } from '@/composables/useSetting'
import { DEFAULT_NAV_ITEMS, isDocAssetExcluded, LINK_FORMAT_PRESETS, NOTE_MODE_LABELS, NOTE_MODE_OPTIONS, NOTE_TARGET_OPTIONS, ONLINE_VOICE_FILTERS, PRESET_THEMES, SectionTitle, SettingItem, SettingRows, SettingSection, UI_CONFIG, getLicenseMedia, settingSectionIcon, useSetting, useConfirm, useDocSearch, useNotebooks, useTTSSettings } from '@/composables/useSetting'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import { isDesktopFsAvailable, offlineDictManager, onlineDictManager } from '@/dict'
import { usePlugin } from '@/main'
import { useLicense } from '@/core/license'
import { translators } from '@/utils/translator'
import { exportDiagnostics } from '@/core/diagnostics'

const props = defineProps<{modelValue:ReaderSettings;i18n:any;onSave:()=>Promise<void>}>()
const emit = defineEmits<{'update:modelValue':[value:ReaderSettings]}>()
// 基础状态
const settings = ref<ReaderSettings>(props.modelValue),
  openGroups = ref<Record<string, boolean>>({ license: true }),
  openSubs = ref<Record<string, boolean>>({}),
  licenseRef = ref<HTMLElement>()
const plugin = usePlugin()
const {customFonts,isLoadingFonts,loadCustomFonts,loadFont,uploadCustomFonts,deleteCustomFont,backgroundImages,uploadBackground,deleteBackground,resetStyles:resetStylesRaw} = useSetting(plugin)
const {interfaceItems,customThemeItems,appearanceGroups,ttsItems,ttsOptions} = UI_CONFIG
const {confirming:resetConfirm,handleClick:handleReset} = useConfirm(() => {resetStylesRaw();save()})

// TTS orchestration lives with the other setting logic; the view only binds state/actions.
const ttsModelArchiveInput = ref<HTMLInputElement>()
const {
  voices: ttsVoices, loading: loadingTTS, onlineLangFilter,
  voiceSections, offlineRows: offlineTTSRows, load: loadTTS, loadOffline: loadOfflineTTS,
  importPiper, importArchive
} = useTTSSettings(settings, {
  i18n: props.i18n, save: () => save(), can: feature => can.value(feature), showUpgrade: feature => showUpgrade(feature),
  openArchiveImport: () => ttsModelArchiveInput.value?.click(), openFolderImport: () => openFile('sr-tts-model-folder')
})
const importOfflineTTS = (event: Event, archive = false) => {
  const input = event.target as HTMLInputElement, files = input.files
  if (files?.length) void (archive ? importArchive(files[0]) : importPiper(files)).finally(() => input.value = '')
}
watch(() => props.modelValue,v => settings.value=v,{immediate:true})
const syncAnnotationTagPresets = (e: Event) => {
  const value = (e as CustomEvent).detail?.annotationTagPresets
  if (value == null || value === settings.value.annotationTagPresets) return
  settings.value.annotationTagPresets = value
  emit('update:modelValue', settings.value)
}
// 词典与笔记插入
const offlineDicts = ref<any[]>([]),
  onlineDicts = ref<any[]>([]),
  fileInput = ref<HTMLInputElement>(),
  folderInput = ref<HTMLInputElement>(),
  bgInput = ref<HTMLInputElement>(),
  fontInput = ref<HTMLInputElement>(),
  uploading = ref(false),
  loadingDict = ref(true),
  removingDict = ref<string|null>(null)
const removingFont = ref<string|null>(null)
const removingBackground = ref<string|null>(null)
const quickDoc = useDocSearch(), insertDoc = useDocSearch()
const {notebooks,load:loadNotebooks} = useNotebooks()
const {license,userAvatar,qr,loading:loadingLicense,processing,load:loadLicense,bind:bindLicense,cancelBind:cancelLicenseBind,recover:recoverLicense,can,showUpgrade} = useLicense(props.i18n)
const licenseMedia = computed(() => getLicenseMedia(license.value, userAvatar.value, props.i18n))
const ttsFields = computed(() => [...ttsItems, ...ttsOptions.map(item => ({ ...item, desc: ttsI18nKey(item.key,'Desc') }))])
const linkFormatPresetOptions = Object.keys(LINK_FORMAT_PRESETS) as (keyof typeof LINK_FORMAT_PRESETS)[]
const linkFormatPresetValue = computed(() => Object.values(LINK_FORMAT_PRESETS).includes(settings.value.linkFormat as any) ? settings.value.linkFormat : '')
const translateEngines = Object.keys(translators)
const translateEngineLabels = translateEngines.map(key => `translationEngine${key.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')}`)
const themeItems = computed(() => customThemeItems.filter(item => item.key !== 'bgImg'))
const presetThemeItem = computed(() => ({
  key: 'theme',
  opts: [...Object.keys(PRESET_THEMES), 'custom'],
  labels: [...Object.values(PRESET_THEMES).map(theme => theme.name), 'custom']
}))
const selectField = (key:string, label:string, value:string, options:any[], set:(value:string)=>void, show=true, empty='') => ({ key, type: 'select', label, value, options, set, show, empty })
const checkboxField = (key:string, label:string, value:boolean, set:(value:boolean)=>void, show=true, hint='') => ({ key, type: 'checkbox', label, value, set, show, hint })
const searchField = (key:string, label:string, docs:any[], input:string, results:any[], setInput:(value:string)=>void, search:()=>void, select:(doc:any)=>void, remove:(doc:any,i:number)=>void, show=true, hint='', drag?:'quickDoc') => ({ key, type: 'search', label, docs, input, results, setInput, search, select, remove, show, hint, drag })
const bookshelfHiddenFields = [
  { key: 'bookshelfHideProgress', value: 'progress', label: '隐藏书架进度' },
  { key: 'bookshelfHideStatus', value: 'status', label: '隐藏书架状态' },
  { key: 'bookshelfHideRating', value: 'rating', label: '隐藏书架评分' },
  { key: 'bookshelfHideLastRead', value: 'lastRead', label: '隐藏最近阅读' },
]
const toggleBookshelfHidden = (key:string, checked:boolean) => {
  const set = new Set(settings.value.bookshelfHiddenItems || [])
  checked ? set.add(key) : set.delete(key)
  settings.value.bookshelfHiddenItems = [...set]
  save()
}
const dictSections = computed(() => [
  {
    key: 'offlineDict', title: props.i18n.offlineDict||'离线词典', items: offlineDicts.value, empty: props.i18n.noDicts||'暂无离线词典',
    extra: true, manager: offlineDictManager, desc: (d:any) => `${d.type==='mdx'?'MDict (MDX)':d.type==='stardict'?'StarDict':'dictd'}${d.source==='local'?' · 本地':''}`, drop: (e:DragEvent,i:number) => dragDrop(e,i,'dict',offlineDicts,offlineDictManager)
  },
  {
    key: 'onlineDict', title: props.i18n.onlineDict||'在线词典', items: onlineDicts.value, empty: '', manager: onlineDictManager, desc: (d:any) => d.desc, drop: (e:DragEvent,i:number) => dragDrop(e,i,'dict',onlineDicts,onlineDictManager)
  }
])
const docAssetExcludeTest = ref('')
const DOC_PATHS = [['assets/', 'docAssetPathAssets'], ['/plugin/private/siyuan-cloud/', 'docAssetPathCloud']] as const
const docPathChecked = (p: string) => (settings.value.docAssetExcludePaths || '').split(/\r?\n/).map(s => s.trim()).includes(p)
const toggleDocPath = (p: string, on: boolean) => {
  const list = (settings.value.docAssetExcludePaths || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && s !== p)
  settings.value.docAssetExcludePaths = (on ? [...list, p] : list).join('\n')
  debouncedSave()
}
const docAssetExcludeTestMatched = computed(() => !!docAssetExcludeTest.value.trim() && isDocAssetExcluded(docAssetExcludeTest.value.trim(), settings.value))
const docAssetExcludeFields = computed(() => {
  const i = props.i18n, set = (key: 'docAssetExcludeKeywords' | 'docAssetExcludePaths' | 'docAssetExcludeRegex') => (v: string) => (settings.value[key] = v, debouncedSave())
  return [
    { key: 'docAssetExcludeKeywords' as const, label: i.docAssetExcludeKeywords || '排除关键词', hint: i.docAssetExcludeKeywordsDesc || '每行一个，可为文件名或链接片段；支持 * 通配', value: settings.value.docAssetExcludeKeywords || '', placeholder: i.docAssetExcludeKeywordsPlaceholder || '发票\n收据\n*办法*.pdf' },
    { key: 'docAssetExcludePaths' as const, label: i.docAssetExcludePaths || '排除路径', hint: i.docAssetExcludePathsDesc || '每行一个路径前缀，该目录下文件全部排除', value: settings.value.docAssetExcludePaths || '', placeholder: i.docAssetExcludePathsPlaceholder || 'assets/books/\n/plugin/private/siyuan-cloud/我的网盘/' },
    { key: 'docAssetExcludeRegex' as const, label: i.docAssetExcludeRegex || '排除正则（可选）', hint: i.docAssetExcludeRegexDesc || '高级用法，匹配后不自动加入书架', value: settings.value.docAssetExcludeRegex || '', placeholder: i.docAssetExcludeRegexPlaceholder || '.*办法.*\\.pdf$' },
  ].map(f => ({ ...f, set: set(f.key) }))
})
// 「写入」：标注/笔记落到哪里、长什么样。
const noteFields = computed(() => [
  selectField('noteInsertTarget', props.i18n.noteInsertTarget || '插入位置', settings.value.noteInsertTarget, NOTE_TARGET_OPTIONS.map(value => ({ value, label: props.i18n[`noteInsertTarget${value.charAt(0).toUpperCase()}${value.slice(1)}`] || value })), value => (settings.value.noteInsertTarget = value as any, save()), true, props.i18n.noteInsertTargetDesc || '标注和笔记写到哪里'),
  selectField('noteInsertMode', props.i18n.noteInsertMode || '插入方式', settings.value.noteInsertMode, NOTE_MODE_OPTIONS.map(value => ({ value, label: props.i18n[NOTE_MODE_LABELS[value]] || value })), value => (settings.value.noteInsertMode = value as any, save()), settings.value.noteInsertTarget === 'current', props.i18n.noteInsertModeDesc || '「打开文档」时插在光标处，还是文档首尾'),
  selectField('notebookId', props.i18n.notebookId || '笔记笔记本', settings.value.notebookId || '', notebooks.value.map((nb:any) => ({ value: nb.id, label: nb.name })), value => (settings.value.notebookId = value, save()), ['notebook', 'dailynote'].includes(settings.value.noteInsertTarget), props.i18n.notebookDesc || '「笔记本下」的文档归属，「Daily Note」写该笔记本的日记', props.i18n.notSelected || '未选择'),
  searchField('parentDoc', props.i18n.parentDoc || '父文档', settings.value.parentDoc ? [settings.value.parentDoc] : [], insertDoc.state.value.input, insertDoc.state.value.results, value => (insertDoc.state.value.input = value, !value.trim() && (insertDoc.state.value.results = [])), insertDoc.search, doc => insertDoc.select(doc, selectInsertDoc), () => clearInsertDoc(), settings.value.noteInsertTarget === 'document', props.i18n.parentDocDesc || '「文档下」时在这篇文档下新建子文档'),
  selectField('linkFormatPreset', props.i18n.linkFormatPreset || '模板预设', linkFormatPresetValue.value, linkFormatPresetOptions.map(value => ({ value: LINK_FORMAT_PRESETS[value], label: props.i18n[`linkFormatPreset${value.charAt(0).toUpperCase()}${value.slice(1)}`] || value })), applyLinkFormatPreset, true, props.i18n.linkFormatPresetDesc || '先套预设，再在下面微调', props.i18n.selectPreset || '请选择'),
  { key: 'linkFormat', type: 'textarea', label: props.i18n.linkFormat || '链接格式', value: settings.value.linkFormat, set: (value:string) => (settings.value.linkFormat = value, debouncedSave()), hint: props.i18n.linkFormatDesc || '变量：书名 作者 章节 位置 链接 文本 笔记 图片；一行里的变量全为空时这行不输出' },
  { key: 'wereadExportTemplate', type: 'textarea', rows: 8, label: props.i18n.wereadExportTemplate || '微信读书导出模板', value: settings.value.wereadExportTemplate || '', set: (value:string) => (settings.value.wereadExportTemplate = value, debouncedSave()), hint: props.i18n.wereadExportTemplateDesc || '微信读书导出成文档时使用，变量用 {{书名}} {{划线}} 这种写法' },
].filter((item:any) => item.show !== false))
// 「同步」与标注相关：什么时候写、长什么样、发到哪。
const markFields = computed(() => [
  checkboxField('annotationSyncOnAdd', props.i18n.annotationSyncOnAdd || '添加时同步', settings.value.annotationSyncOnAdd, value => (settings.value.annotationSyncOnAdd = value, save()), true, props.i18n.annotationSyncOnAddDesc || '新标注自动写入：绑定了文档就写绑定文档，否则按上面的插入位置'),
  checkboxField('annotationSyncOnDelete', props.i18n.annotationSyncOnDelete || '删除时同步', settings.value.annotationSyncOnDelete, value => (settings.value.annotationSyncOnDelete = value, save()), true, props.i18n.annotationSyncOnDeleteDesc || '删除标注时一并删掉它写入的块'),
  { key: 'annotationTagPresets', type: 'textarea', label: props.i18n.annotationTagPresets || '标注标签预设', value: settings.value.annotationTagPresets, set: (value:string) => (settings.value.annotationTagPresets = value, debouncedSave()), hint: props.i18n.annotationTagPresetsDesc || '每行一组：分组: 标签1, 标签2' },
  checkboxField('pdfMarkImageWithAnnotations', props.i18n.pdfMarkImageWithAnnotations || '标注图片包含标注样式', !!settings.value.pdfMarkImageWithAnnotations, value => (settings.value.pdfMarkImageWithAnnotations = value, save()), true, props.i18n.pdfMarkImageWithAnnotationsDesc || '形状标注导出成图片时是否带上标注框'),
  searchField('quickSendDocs', props.i18n.quickSendDocs || '快捷发送文档', settings.value.quickSendDocs || [], quickDoc.state.value.input, quickDoc.state.value.results, value => (quickDoc.state.value.input = value, !value.trim() && (quickDoc.state.value.results = [])), quickDoc.search, doc => quickDoc.select(doc, addQuickDoc), (_doc:any, i:number) => removeQuickDoc(i), true, props.i18n.quickSendDocsDesc || '标注卡片「快捷发送」的目标文档，和插入位置无关', 'quickDoc')
].filter((item:any) => item.show !== false))
const noteSections = computed(() => [
  { key: 'other', title: props.i18n.noteInsert || '笔记插入', icon: 'other', fields: noteFields.value },
  { key: 'mark', title: props.i18n.markSync || '标注与同步', icon: 'mark', fields: markFields.value },
])

// 交互方法
const isOpen = (key:string) => !!openGroups.value[key]
const isSubOpen = (key:string) => !!openSubs.value[key]
const toggleAccordion = (key:string) => openGroups.value[key] = !openGroups.value[key]
const toggleSub = async (key:string) => {
  openSubs.value[key] = !openSubs.value[key]
  if (key === 'customFont' && openSubs.value[key]) return await loadCustomFonts(true)
  if (['ttsFavorites','ttsVoices'].includes(key) && openSubs.value[key] && !ttsVoices.value.length) await loadTTS()
  if (key === 'ttsOffline' && openSubs.value[key]) { await loadOfflineTTS(); void checkRuntime() }
}
watch(openGroups, groups => groups.other && loadNotebooks(), { deep: true })
const handleUpload = async (e:Event) => {
  const files = (e.target as HTMLInputElement).files
  if (!files?.length) return
  uploading.value = true
  try {
    await offlineDictManager.addDict(files)
    refreshDicts()
    showMessage(`${props.i18n.addedDict || '添加'} ${files.length} ${props.i18n.dictFiles || '个词典文件'}`, 2000, 'info')
  } catch (e:any) { showMessage(e.message || props.i18n.addFailed || '添加失败', 3000, 'error') } finally { uploading.value = false; if (fileInput.value) fileInput.value.value = ''; if (folderInput.value) folderInput.value.value = '' }
}
const removeDict = async (id:string) => {
  await offlineDictManager.removeDict(id)
  refreshDicts()
  removingDict.value = null
  showMessage(props.i18n.deleted || '已删除', 1500, 'info')
}
const refreshDicts = () => (offlineDicts.value = offlineDictManager.getDicts(), onlineDicts.value = onlineDictManager.getDicts())
const toggleDict = async (manager:any, id:string) => { await manager.toggleDict(id); refreshDicts() }
const setQuickDocs = (docs:any[]) => (settings.value = { ...settings.value, quickSendDocs: docs }, save())
const addQuickDoc = (doc:any) => {
  const docs = settings.value.quickSendDocs || []
  if (!doc?.id) return showMessage(props.i18n.invalidDoc || '无效文档', 2000, 'error')
  if (docs.some(d => d.id === doc.id)) return showMessage(props.i18n.alreadyExists || '已存在', 2000, 'error')
  setQuickDocs([...docs, doc])
}
const removeQuickDoc = (i:number) => {
  const docs = [...(settings.value.quickSendDocs || [])]
  docs.splice(i, 1)
  setQuickDocs(docs)
}
const selectInsertDoc = (doc:any) => { settings.value.parentDoc = doc; settings.value.notebookId = doc.notebook; save() }
const clearInsertDoc = () => { settings.value.parentDoc = undefined; insertDoc.reset(); save() }
const uploadBgImage = async (e:Event) => {
  if (!can.value('reader-theme')) return showUpgrade('reader-theme')
  try {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (file) { await uploadBackground(file); await save() }
  }
  catch (e:any) { showMessage(e.message || props.i18n.uploadFailed || '上传失败', 3000, 'error') }
}
const exportFile = (url:string, name:string) => { const link = document.createElement('a'); link.href = url; link.download = name; link.click() }
const openFile = (id:string) => (document.getElementById(id) as HTMLInputElement | null)?.click()
const removeBackground = async (name:string) => {
  if (removingBackground.value !== name) return (removingBackground.value = name)
  await deleteBackground(name)
  backgroundImages.value = backgroundImages.value.filter(image => image.name !== name)
  removingBackground.value = null
}
const handleFontUpload = async (e:Event) => {
  const input = e.target as HTMLInputElement
  if (!input.files?.length) return
  try {
    const count = await uploadCustomFonts(input.files)
    showMessage(`${props.i18n.added || '已导入'} ${count} ${props.i18n.fonts || '个字体'}`, 2000, 'info')
  } catch (e:any) { showMessage(e.message || props.i18n.uploadFailed || '上传失败', 3000, 'error') }
  finally { input.value = '' }
}
const exportFont = (name:string) => {
  exportFile(`/public/siyuan-sireader/fonts/${encodeURIComponent(name)}`, name)
}
const removeFont = async (font:FontFileInfo) => {
  if (font.source === 'local' || font.name.startsWith('local:')) return
  if (removingFont.value !== font.name) return (removingFont.value = font.name)
  await deleteCustomFont(font.name)
  if (settings.value.textSettings.customFont.fontFile === font.name) { settings.value.textSettings.customFont = { fontFamily: '', fontFile: '' }; settings.value.textSettings.fontFamily = 'inherit'; await save() }
  removingFont.value = null
}
const clearBgImage = async () => {
  settings.value.backgroundImage = ''
  await save()
}
const exportDiagnosticLog = () => { exportDiagnostics({ source: 'settings' }); showMessage(props.i18n.diagnosticsExported || 'Diagnostic logs exported', 2000, 'info') }
const bgNoneRows = computed(() => [{
  key: 'bg-none',
  text: props.i18n.none || '无',
  hint: props.i18n.bgImageDesc || '',
  active: !settings.value.backgroundImage,
  pick: clearBgImage,
  alwaysShowActions: true,
  action: () => openFile('sr-bg-input'),
  actionTitle: props.i18n.upload || '上传',
  actionIcon: '#iconUpload'
}])
const bgImageRows = computed(() => backgroundImages.value.map(image => ({
  key: `background:${image.name}`,
  text: image.name,
  hint: image.url,
  graphic: h('img', { class: 'sr-resource-preview', src: image.url, loading: 'lazy', decoding: 'async' }),
  active: settings.value.backgroundImage === image.url,
  pick: () => (settings.value.backgroundImage = image.url, save()),
  alwaysShowActions: true,
  layout: 'grid',
  actions: [
    { key: 'export', title: props.i18n.export || '导出', icon: '#iconDownload', onClick: () => exportFile(image.url, image.name) },
    { key: 'delete', title: removingBackground.value === image.name ? (props.i18n.confirm || '确认') : (props.i18n.delete || '删除'), icon: '#lucide-trash-2', onClick: () => removeBackground(image.name) }
  ]
})))
const applyLinkFormatPreset = (format:string) => {
  if (!format) return
  settings.value.linkFormat = format
  save()
}
let dragFrom = -1
const dragStart = (e:DragEvent, i:number) => { dragFrom = i; (e.target as HTMLElement).style.opacity = '0.4' }
const dragEnd = (e:DragEvent) => { (e.target as HTMLElement).style.opacity = '1'; dragFrom = -1 }
const dragOver = (e:DragEvent) => e.preventDefault()
const dragDrop = async (e:DragEvent, to:number, type:'nav'|'dict'|'quickDoc', ref?:any, mgr?:any) => {
  e.preventDefault()
  if (dragFrom === -1 || dragFrom === to) return
  if (type === 'nav') { const arr = [...navItems.value]; arr.splice(to, 0, ...arr.splice(dragFrom, 1)); arr.forEach((v, i) => v.order = i); settings.value.navItems = arr; save() }
  else if (type === 'quickDoc') { const arr = [...(settings.value.quickSendDocs || [])]; arr.splice(to, 0, ...arr.splice(dragFrom, 1)); setQuickDocs(arr) }
  else { const arr = [...ref.value]; arr.splice(to, 0, ...arr.splice(dragFrom, 1)); await mgr.sortDicts(arr.map((d:any) => d.id)); ref.value = arr }
}
const ttsI18nKey = (key:string, suffix='') => `tts${key.charAt(0).toUpperCase()}${key.slice(1)}${suffix}`
const updateCustomTTS = (key: 'baseUrl' | 'apiKey' | 'model' | 'voice', value: string) => {
  if (!settings.value.tts) return
  settings.value.tts.customApi = { ...(settings.value.tts.customApi || {}), [key]: value }
  debouncedSave()
}
const activateCustomTTS = () => {
  const api = settings.value.tts?.customApi
  if (!api?.baseUrl?.trim()) return showMessage('请先填写自定义神经 TTS 接口地址', 2400, 'error')
  const firstVoice = (api.voice || 'alloy').split(/[,，\n]/)[0]?.trim() || 'alloy'
  settings.value.tts!.voice = `custom:${firstVoice}`
  void save()
  showMessage(`已切换到自定义神经语音：${firstVoice}`, 2000, 'info')
}

// 计算属性
const navItems = computed(() => (settings.value.navItems?.length ? settings.value.navItems : DEFAULT_NAV_ITEMS).map(item => ({ ...item })).filter(item => !['dictionary', 'weread'].includes(item.id)).sort((a, b) => a.order - b.order))
const docRows = (field:any) => (field.docs || []).map((doc:any, i:number) => ({
  key: doc.id,
  text: doc.name,
  graphic: field.drag ? '⋮⋮' : undefined,
  draggable: !!field.drag,
  dragstart: (e:DragEvent) => field.drag && dragStart(e, i),
  dragend: (e:DragEvent) => field.drag && dragEnd(e),
  dragover: (e:DragEvent) => field.drag && dragOver(e),
  drop: (e:DragEvent) => field.drag && dragDrop(e, i, field.drag),
  action: () => field.remove(doc, i),
  actionTitle: props.i18n.delete || '删除',
  actionIcon: '#iconTrashcan'
}))
const docResultRows = (field:any) => (field.results || []).map((doc:any) => ({ key: doc.id, text: doc.hPath || doc.content || '无标题', pick: () => field.select(doc) }))
const navRows = computed(() => navItems.value.map((item, idx) => ({
  key: item.id,
  text: props.i18n[item.tip] || item.tip,
  graphic: '⋮⋮',
  draggable: true,
  dragstart: (e:DragEvent) => dragStart(e, idx),
  dragend: dragEnd,
  dragover: dragOver,
  drop: (e:DragEvent) => dragDrop(e, idx, 'nav'),
  checkbox: item.enabled,
  disabled: item.id === 'appearance',
  onCheck: (value:boolean) => (settings.value.navItems = navItems.value.map(v => v.id === item.id ? { ...v, enabled: value } : v), save())
})))
const bookshelfRows = computed(() => bookshelfHiddenFields.map(item => ({
  key: item.key,
  text: props.i18n[item.key] || item.label,
  checkbox: settings.value.bookshelfHiddenItems?.includes(item.value),
  onCheck: (checked:boolean) => toggleBookshelfHidden(item.value, checked)
})))
// 离线朗读运行时（sherpa-onnx.wasm）状态：合并在“语音朗读 → 离线语音模型”中，首次使用或一键下载模型时自动拉取。
const runtimeReady = ref<boolean | null>(null)
const runtimeBusy = ref(false)
const checkRuntime = async () => {
  runtimeBusy.value = true
  try {
    const { SHERPA_FILES, runtimeStatus } = await import('@/utils/runtimeAssets')
    runtimeReady.value = (await runtimeStatus('sherpa-onnx', SHERPA_FILES)).ready
  } finally { runtimeBusy.value = false }
}
const ensureSherpaRuntime = async () => {
  if (runtimeBusy.value) return
  runtimeBusy.value = true
  try {
    const { SHERPA_FILES, ensureRuntime } = await import('@/utils/runtimeAssets')
    await ensureRuntime('sherpa-onnx', SHERPA_FILES)
    await checkRuntime()
  } finally { runtimeBusy.value = false }
}
const runtimeRow = computed(() => [{
  key: 'runtime-tts',
  text: props.i18n.ttsRuntime || '离线朗读引擎（sherpa-onnx）',
  hint: '下载模型或首次朗读时自动拉取（国内加速镜像）',
  meta: runtimeReady.value === null ? '检查中…' : runtimeReady.value ? '已就绪' : '未下载',
  alwaysShowActions: true,
  action: () => void (runtimeReady.value ? checkRuntime() : ensureSherpaRuntime()),
  actionTitle: runtimeBusy.value ? '处理中…' : runtimeReady.value ? '刷新' : '下载引擎',
  actionIcon: runtimeReady.value ? '#iconRefresh' : '#iconDownload',
  actionDisabled: runtimeBusy.value,
}])
const fontGuideRows = computed(() => [{
  key: 'custom-fonts',
  text: 'data/public/siyuan-sireader/fonts/',
  hint: isLoadingFonts.value ? (props.i18n.loadingFonts || '正在加载字体') : '',
  alwaysShowActions: true,
  actions: [
    { key: 'upload', title: props.i18n.import || '导入', icon: '#iconUpload', onClick: () => openFile('sr-font-input') },
    { key: 'refresh', title: props.i18n.refresh || '刷新', icon: '#lucide-refresh-cw', onClick: () => loadCustomFonts(true) }
  ]
}])
const fontRows = computed(() => customFonts.value.map(f => ({
  key: f.name,
  source: f.source,
  text: f.label || f.displayName,
  hint: f.name,
  textStyle: settings.value.textSettings.customFont.fontFile === f.name ? { fontFamily: f.displayName } : undefined,
  active: settings.value.textSettings.customFont.fontFile === f.name,
  pick: () => pickFont(f),
  checkbox: settings.value.textSettings.customFont.fontFile === f.name,
  onCheck: (value:boolean) => value ? pickFont(f) : setFont(),
  alwaysShowActions: true,
  actions: f.source === 'local' ? undefined : [
    { key: 'export', title: props.i18n.export || '导出', icon: '#iconDownload', onClick: () => exportFont(f.name) },
    { key: 'delete', title: removingFont.value === f.name ? (props.i18n.confirm || '确认') : (props.i18n.delete || '删除'), icon: '#lucide-trash-2', onClick: () => removeFont(f) }
  ]
})))
const localFontRows = computed(() => fontRows.value.filter((row:any) => row.source === 'local'))
const managedFontRows = computed(() => fontRows.value.filter((row:any) => row.source !== 'local'))
const mountLocalDict = async () => {
  if (uploading.value) return
  if (!can.value('dict-offline')) return showUpgrade('dict-offline')
  try {
    const added = await offlineDictManager.addLocalDict()
    if (added) {
      offlineDicts.value = [...offlineDictManager.getDicts()]
      showMessage(`${props.i18n.addedDict || '已挂载'} ${added} 本本地词典（不占同步空间）`, 2200, 'info')
    }
  } catch (e: any) { showMessage(e?.message || '挂载失败', 2500, 'error') }
}
const dictAddRows = computed(() => [{
  key: 'add-dict',
  text: uploading.value ? (props.i18n.uploading || '上传中') : (props.i18n.addDict || '添加词典'),
  alwaysShowActions: true,
  actions: [
    { key: 'help', title: props.i18n.dictFormatHint || '支持 StarDict 和 dictd 格式', icon: '#iconHelp', onClick: () => openPage(dictHelpUrl) },
    { key: 'file', title: props.i18n.addDict || '添加词典', icon: '#iconUpload', onClick: () => !uploading.value && (can.value('dict-offline') ? fileInput.value?.click() : showUpgrade('dict-offline')) },
    ...(isDesktopFsAvailable() ? [{ key: 'local', title: props.i18n.mountLocalDict || '挂载本地词典（不复制文件）', icon: '#lucide-hard-drive', onClick: mountLocalDict }] : []),
    { key: 'folder', title: props.i18n.importFolder || 'Import folder', icon: '#iconFolder', onClick: () => !uploading.value && (can.value('dict-offline') ? folderInput.value?.click() : showUpgrade('dict-offline')) }
  ]
}])
const confirmDeleteHint = (text:string, id:string) => removingDict.value === id ? `${text} · ${props.i18n.confirmDelete || '再次点击删除'}` : text
const dictNameKey: Record<string, string> = { youdao: 'dictYoudao', bing: 'dictBing', cambridge: 'dictCambridge', haici: 'dictHaici', mxnzp: 'dictMxnzp', ciyu: 'dictCiyu', zdic: 'dictZdic' }
const dictDescKey: Record<string, string> = { youdao: 'dictYoudaoDesc', bing: 'dictBingDesc', cambridge: 'dictCambridgeDesc', haici: 'dictHaiciDesc', mxnzp: 'dictMxnzpDesc', ciyu: 'dictCiyuDesc', zdic: 'dictZdicDesc' }
const dictRows = (section:any) => section.items.map((d:any, idx:number) => ({
  key: d.id,
  text: props.i18n[dictNameKey[d.id]] || d.name,
  hint: confirmDeleteHint(props.i18n[dictDescKey[d.id]] || section.desc(d), d.id),
  graphic: '⋮⋮',
  draggable: true,
  dragstart: (e:DragEvent) => dragStart(e, idx),
  dragend: dragEnd,
  dragover: dragOver,
  drop: (e:DragEvent) => section.drop(e, idx),
  checkbox: d.enabled,
  onCheck: () => toggleDict(section.manager, d.id),
  action: section.extra ? () => removingDict.value === d.id ? removeDict(d.id) : (removingDict.value = d.id) : undefined,
  actionTitle: removingDict.value === d.id ? (props.i18n.confirm || '确认') : (props.i18n.delete || '删除'),
  actionIcon: removingDict.value === d.id ? '#lucide-trash-2' : '#iconTrashcan',
  actions: section.extra && d.source !== 'local' ? [{ key: 'export', title: props.i18n.export || '导出', icon: '#iconDownload', onClick: () => Object.values(d.files || {}).forEach((path:any) => exportFile(path, path.split('/').pop() || 'dictionary')) }] : undefined
}))
// 保存
const save = async () => (emit('update:modelValue',settings.value),await props.onSave())
const debouncedSave = (() => {let t:any;return () => (clearTimeout(t),t=setTimeout(save,300))})()
const OVERRIDE_KEYS: Record<string, string[]> = {
  textSettings: ['overrideFontSize', 'overrideLetterSpacing', 'overrideAlignment', 'overrideFont'],
  paragraphSettings: ['overrideLineHeight', 'overrideParagraphSpacing', 'overrideIndent'],
}
const isAllOverrideOn = (group: string) => OVERRIDE_KEYS[group]?.every(k => !!(settings.value as any)[group]?.[k]) || false
const toggleAllOverride = (group: string, value: boolean) => {
  OVERRIDE_KEYS[group]?.forEach(k => { (settings.value as any)[group][k] = value })
  void save()
}
const setFont = (f?:FontFileInfo) => (settings.value.textSettings.fontFamily=f?'custom':'inherit',settings.value.textSettings.customFont=f?{fontFamily:f.displayName,fontFile:f.name}:{fontFamily:'',fontFile:''},f?debouncedSave():save())
const pickFont = (f:FontFileInfo) => { loadFont(f); setFont(f) }
const saveTheme = () => { if (!can.value('reader-theme')) return settings.value.theme='default', showUpgrade('主题配色'); save() }
const openPage = (url:string) => window.open(url,'_blank')
// 帮助与会员说明的文档地址（docs/site 下的工具页与会员页，静态站要求尾斜杠）
const DOCS = 'https://docs.745201.xyz/docs/sireader'
const dictHelpUrl = `${DOCS}/tools/`
const openMembershipInfo = () => openPage(`${DOCS}/features-and-access/`)

// 打开授权面板
;(window as any)._openLicenseContent = () => {
  openGroups.value.license = true
  setTimeout(() => {
    licenseRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    licenseRef.value?.classList.add('license-highlight')
    setTimeout(() => licenseRef.value?.classList.remove('license-highlight'), 2000)
  }, 50)
}

// 生命周期
onMounted(() => {
  window.addEventListener('sireaderSettingsUpdated', syncAnnotationTagPresets)
  bookshelfManager.init()
  loadingDict.value = true
  offlineDictManager.init(plugin).then(refreshDicts).finally(() => loadingDict.value=false)
  loadLicense()
})
onUnmounted(() => window.removeEventListener('sireaderSettingsUpdated', syncAnnotationTagPresets))
</script>

<template>
  <div class="fn__flex-1 fn__flex-column bs-view bs-tree">
    <div class="fn__flex-1 bs-tree__scroll" @pointerdown.stop @click.stop @input.stop @change.stop @contextmenu.prevent.stop>
        <ul ref="licenseRef" class="b3-list b3-list--background" data-name="license">
          <SectionTitle :title="i18n.membership || '会员订阅'" :icon="settingSectionIcon('root', 'license')" :open="isOpen('license')" @toggle="toggleAccordion('license')">
            <span class="fn__space"></span>
            <span class="b3-list-item__action ariaLabel" data-position="west" data-tooltip-encoding="none" :aria-label="i18n.usageTitle || '使用说明'" @click.stop="openMembershipInfo"><svg><use xlink:href="#iconHelp"></use></svg></span>
          </SectionTitle>
          <template v-if="isOpen('license')">
            <SettingRows v-if="loadingLicense" :rows="[]" :loading="true" :i18n="i18n" />
            <li v-else class="b3-list-item sr-license-card">
              <span class="b3-list-item__toggle fn__hidden"></span>
              <div class="fn__flex-1 fn__flex sr-license-info" style="gap:12px;align-items:flex-start">
                <div class="fn__flex-center">
                  <div style="position:relative;width:48px;height:48px;display:inline-block;overflow:visible">
                    <img v-if="licenseMedia.avatar" :src="licenseMedia.avatar" loading="lazy" style="width:48px;height:48px;border-radius:50%;object-fit:cover;display:block">
                    <svg v-else style="width:48px;height:48px"><use :xlink:href="licenseMedia.icon"></use></svg>
                    <svg style="position:absolute;right:-2px;bottom:-2px;width:18px;height:18px"><use :xlink:href="licenseMedia.icon"></use></svg>
                  </div>
                </div>
                <div class="fn__flex-1 fn__flex-column">
                  <div class="fn__flex-1">
                    <strong>{{ licenseMedia.title }}</strong>
                    <div v-for="line in licenseMedia.lines" :key="line" class="ft__smaller ft__on-surface">{{ line }}</div>
                  </div>
                </div>
              </div>
              <span class="fn__space fn__hidden"></span>
              <div class="fn__flex sr-license-actions">
                <button class="b3-button b3-button--outline" :disabled="processing" @click.stop="bindLicense"><svg><use xlink:href="#lucide-qr-code"></use></svg>{{ license ? (i18n.scanQr || 'Scan to Recover') : (i18n.scanQr || 'Scan QR Code') }}</button>
                <button class="b3-button b3-button--text" :disabled="processing" @click.stop="recoverLicense"><svg><use xlink:href="#lucide-refresh-cw"></use></svg>{{ i18n.recoverLicense || 'Recover License' }}</button>
              </div>
            </li>
            <li v-if="qr" class="b3-list-item sr-license-qr">
              <div class="sr-license-qr-frame">
                <div v-if="!qr.data" class="sr-license-qr-loading">{{ i18n.loadingQr || 'Loading QR code...' }}</div>
                <img v-else :src="qr.data" :alt="i18n.membershipQr || 'Membership QR code'">
              </div>
              <span class="ft__secondary">{{ license ? (i18n.recoverLicense || 'Scan to automatically recover membership') : (i18n.scanQr || 'Scan to bind and sync membership') }}</span>
              <button class="b3-button b3-button--text" @click.stop="cancelLicenseBind">{{ i18n.cancel || 'Cancel' }}</button>
            </li>
          </template>
        </ul>

        <SettingSection :title="i18n.interfaceLayout || '界面布局'" :icon="settingSectionIcon('root', 'interface')" :open="isOpen('interface')" @toggle="toggleAccordion('interface')">
            <SettingItem
              v-for="item in interfaceItems"
              :key="item.key"
              :item="item"
              :model-value="settings[item.key]"
              :label="i18n[item.key] || item.key"
              :hint="i18n[item.key + 'Desc'] || ''"
              :i18n="i18n"
              @change="value => (settings[item.key] = value, save())"
              @input="value => (settings[item.key] = value, debouncedSave())"
            />
            <SectionTitle :title="i18n.navConfig || '导航配置'" :icon="settingSectionIcon('sub', 'navItems')" :open="isSubOpen('navItems')" @toggle="toggleSub('navItems')" />
            <template v-if="isSubOpen('navItems')">
              <SettingRows :rows="navRows" :i18n="i18n" />
            </template>
            <SectionTitle :title="i18n.bookshelfConfig || '书架配置'" icon="#lucide-library-big" :open="isSubOpen('bookshelfConfig')" @toggle="toggleSub('bookshelfConfig')" />
            <template v-if="isSubOpen('bookshelfConfig')">
              <SettingRows :rows="bookshelfRows" :i18n="i18n" />
            </template>
            <SectionTitle :title="i18n.docAssetExclude || '文档链接入库排除'" :icon="settingSectionIcon('sub', 'docAssetExclude')" :open="isSubOpen('docAssetExclude')" @toggle="toggleSub('docAssetExclude')" />
            <template v-if="isSubOpen('docAssetExclude')">
              <li v-for="field in docAssetExcludeFields" :key="field.key" class="b3-list-item b3-list-item--hide-action">
                <span class="b3-list-item__toggle fn__hidden"></span>
                <div class="fn__flex-1">
                  <span class="b3-list-item__text ariaLabel" :aria-label="field.hint">{{ field.label }}</span>
                  <textarea :value="field.value" class="b3-text-field sr-textarea-control" rows="2" :placeholder="field.placeholder" @input="field.set(($event.target as HTMLTextAreaElement).value)"></textarea>
                </div>
              </li>
              <li v-for="[p, label] in DOC_PATHS" :key="p" class="b3-list-item b3-list-item--hide-action">
                <span class="b3-list-item__toggle fn__hidden"></span>
                <span class="b3-list-item__text ariaLabel" :aria-label="p">{{ i18n[label] || p }}</span>
                <span class="fn__space"></span>
                <label class="fn__flex-center"><input type="checkbox" class="b3-switch" :checked="docPathChecked(p)" @change="toggleDocPath(p, ($event.target as HTMLInputElement).checked)"></label>
              </li>
              <li class="b3-list-item b3-list-item--hide-action">
                <span class="b3-list-item__toggle fn__hidden"></span>
                <div class="fn__flex-1">
                  <input :value="docAssetExcludeTest" class="b3-text-field" :placeholder="i18n.docAssetExcludeTest || '测试链接或文件名'" @input="docAssetExcludeTest = ($event.target as HTMLInputElement).value">
                  <div v-if="docAssetExcludeTest.trim()" class="ft__smaller" :class="docAssetExcludeTestMatched ? 'ft__error' : 'ft__on-surface'">{{ docAssetExcludeTestMatched ? (i18n.docAssetExcludeMatched || '匹配：不会加入书架') : (i18n.docAssetExcludeNotMatched || '不匹配：会加入书架') }}</div>
                </div>
              </li>
            </template>
        </SettingSection>

        <SettingSection :title="i18n.readingTheme || '阅读主题'" :icon="settingSectionIcon('root', 'theme')" :open="isOpen('theme')" @toggle="toggleAccordion('theme')">
            <SettingItem :item="presetThemeItem" :model-value="settings.theme" :label="i18n.presetTheme || '预设主题'" :hint="i18n.presetThemeDesc || ''" :i18n="i18n" @change="value => (settings.theme = value, saveTheme())" />
            <template v-if="settings.theme === 'custom'">
              <SettingItem
                v-for="item in themeItems"
                :key="item.key"
                :item="item"
                :model-value="settings.customTheme[item.key]"
                :label="i18n[item.label] || item.label"
                :hint="i18n[item.label + 'Desc'] || i18n[item.key + 'Desc'] || ''"
                :i18n="i18n"
                @change="value => (settings.customTheme[item.key] = value, can('reader-theme') ? save() : showUpgrade('reader-theme'))"
              />
            </template>
            <SectionTitle :title="i18n.bgImage || '背景图片'" icon="#lucide-image" :open="isSubOpen('backgroundImage')" @toggle="toggleSub('backgroundImage')" />
            <template v-if="isSubOpen('backgroundImage')">
              <input id="sr-bg-input" ref="bgInput" type="file" accept="image/*" class="fn__none" @change="uploadBgImage">
              <SettingRows :rows="bgNoneRows" :i18n="i18n" />
              <SettingRows :rows="bgImageRows" :i18n="i18n" />
            </template>
        </SettingSection>

        <SettingSection v-for="group in appearanceGroups" :key="group.title" :title="i18n[group.title] || group.title" :icon="settingSectionIcon('appearance', group.title)" :open="isOpen(group.title)" @toggle="toggleAccordion(group.title)">
            <SettingItem
              v-if="OVERRIDE_KEYS[group.title]"
              :item="{ key: `overrideAll_${group.title}`, type: 'checkbox' }"
              :model-value="isAllOverrideOn(group.title)"
              :label="i18n[group.title === 'textSettings' ? 'overrideAllText' : 'overrideAllParagraph'] || (group.title === 'textSettings' ? '全部覆写文本样式' : '全部覆写段落样式')"
              :hint="i18n[group.title === 'textSettings' ? 'overrideAllTextDesc' : 'overrideAllParagraphDesc'] || ''"
              :i18n="i18n"
              @change="value => toggleAllOverride(group.title, value)"
            />
            <SettingItem
              v-for="item in group.items"
              :key="item.key"
              :item="item"
              :model-value="settings[group.title][item.key] ?? (item.type === 'checkbox' ? false : undefined)"
              :label="i18n[item.key] || item.key"
              :hint="i18n[item.key + 'Desc'] || ''"
              :i18n="i18n"
              @change="value => (settings[group.title][item.key] = value, item.type === 'checkbox' ? save() : debouncedSave())"
              @input="value => (settings[group.title][item.key] = value, debouncedSave())"
            />
            <SettingItem v-if="group.title === 'textSettings'" :item="{key:'overrideFont',type:'checkbox'}" :model-value="settings.textSettings.overrideFont || false" :label="i18n.overrideFont || 'Override book font'" :hint="i18n.overrideFontDesc || ''" :i18n="i18n" @change="value => (settings.textSettings.overrideFont = value, save())" />
            <template v-if="group.title === 'textSettings'">
              <SectionTitle :title="i18n.customFont || '自定义字体'" :icon="settingSectionIcon('sub', 'customFont')" :open="isSubOpen('customFont')" @toggle="toggleSub('customFont')" />
              <template v-if="isSubOpen('customFont')">
                <input id="sr-font-input" ref="fontInput" type="file" multiple accept=".ttf,.otf,.woff,.woff2" class="fn__none" @change="handleFontUpload">
                <SettingRows :rows="fontGuideRows" :i18n="i18n" />
                <SectionTitle :title="i18n.localFonts || '本机字体'" icon="#lucide-monitor" :open="isSubOpen('localFonts')" @toggle="toggleSub('localFonts')" />
                <template v-if="isSubOpen('localFonts')"><SettingRows :rows="localFontRows" :loading="isLoadingFonts" :empty="i18n.noLocalFonts || '未读取到本机字体'" :i18n="i18n" /></template>
                <SectionTitle :title="i18n.importedFonts || '导入字体'" icon="#lucide-upload" :open="isSubOpen('importedFonts')" @toggle="toggleSub('importedFonts')" />
                <template v-if="isSubOpen('importedFonts')"><SettingRows :rows="managedFontRows" :loading="isLoadingFonts" :empty="i18n.noCustomFonts || '暂无导入字体'" :i18n="i18n" /></template>
              </template>
            </template>
        </SettingSection>

        <SettingSection :title="i18n.dictionaryTools || '词典翻译'" :icon="settingSectionIcon('root', 'dictionary')" :open="isOpen('dictionary')" @toggle="toggleAccordion('dictionary')">
            <input ref="fileInput" type="file" multiple accept=".mdx,.mdd,.css,.ifo,.idx,.dict,.dict.dz,.dz,.index,.syn" class="fn__none" @change="handleUpload">
            <input ref="folderInput" type="file" multiple webkitdirectory directory accept=".mdx,.mdd,.css,.ifo,.idx,.dict,.dict.dz,.dz,.index,.syn" class="fn__none" @change="handleUpload">
            <SettingItem :item="{key:'translationAutoOnSelection',type:'checkbox'}" :model-value="settings.translation.autoOnSelection" :label="i18n.translationAutoOnSelection || '划词自动翻译'" :hint="i18n.translationAutoOnSelectionDesc || '选中文本后直接打开翻译面板'" :i18n="i18n" @change="value => (settings.translation.autoOnSelection = value, save())" />
            <SettingItem :item="{key:'translationEngine',opts:translateEngines,labels:translateEngineLabels}" :model-value="settings.translation.engine" :label="i18n.translationEngine || '默认翻译引擎'" :i18n="i18n" @change="value => (settings.translation.engine = value, save())" />
            <SettingRows v-if="loadingDict" :rows="[]" :loading="true" :i18n="i18n" />
            <template v-else>
              <template v-for="section in dictSections" :key="section.key">
                <SectionTitle :title="section.title" :icon="settingSectionIcon('dictionary', section.key)" :open="isSubOpen(section.key)" @toggle="toggleSub(section.key)" />
                <template v-if="isSubOpen(section.key)">
                  <SettingRows v-if="section.extra" :rows="dictAddRows" :i18n="i18n" />
                  <SettingRows v-if="section.items.length || section.empty" :rows="dictRows(section)" :empty="section.empty" :i18n="i18n" />
                </template>
              </template>
            </template>
        </SettingSection>

        <SettingSection v-for="section in noteSections" :key="section.key" :title="section.title" :icon="settingSectionIcon('root', section.icon)" :open="isOpen(section.key)" @toggle="toggleAccordion(section.key)">
            <li v-for="field in section.fields" :key="field.key" class="b3-list-item b3-list-item--hide-action sr-note-row">
              <span class="b3-list-item__toggle fn__hidden"></span>
              <div class="sr-note-row__body">
                <span class="b3-list-item__text" :class="{ ariaLabel: !!field.hint }" :aria-label="field.hint || undefined">{{ field.label }}</span>
                <SettingRows v-if="field.docs?.length" :rows="docRows(field)" :i18n="i18n" />
                <input v-if="field.type === 'search'" :value="field.input" class="b3-text-field sr-note-control" :placeholder="i18n?.searchDocPlaceholder || '按回车搜索'" @input="field.setInput(($event.target as HTMLInputElement).value); ($event.target as HTMLInputElement).value.trim() && field.search()" @keyup.enter="field.search()">
                <textarea v-else-if="field.type === 'textarea'" :value="field.value" class="b3-text-field sr-note-control" :rows="field.rows || 4" :placeholder="field.placeholder || ''" @input="field.set(($event.target as HTMLTextAreaElement).value)"></textarea>
                <select v-else-if="field.type === 'select'" :value="field.value" class="b3-select sr-note-control" @change="field.set(($event.target as HTMLSelectElement).value)">
                  <option v-if="field.empty" value="">{{ field.empty }}</option>
                  <option v-for="opt in (field.options || [])" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <SettingRows v-if="field.results?.length" :rows="docResultRows(field)" :i18n="i18n" />
              </div>
              <label v-if="field.type === 'checkbox'" class="fn__flex-center"><input :checked="field.value" type="checkbox" class="b3-switch" @change="field.set(($event.target as HTMLInputElement).checked)"></label>
            </li>
        </SettingSection>

        <SettingSection :title="i18n.ttsSettings || '语音朗读'" :icon="settingSectionIcon('root', 'tts')" :open="isOpen('tts')" @toggle="toggleAccordion('tts')">
            <template v-if="settings.tts">
              <SettingItem
                v-for="item in ttsFields"
                :key="item.key"
                :item="item"
                :model-value="settings.tts[item.key]"
                :label="i18n[ttsI18nKey(item.key)] || item.key"
                :hint="item.desc && i18n[item.desc] ? i18n[item.desc] : ''"
                :i18n="i18n"
                @change="value => (settings.tts[item.key] = value, save())"
                @input="value => (settings.tts[item.key] = value, debouncedSave())"
              />
              <template v-for="section in voiceSections" :key="section.key">
                <SectionTitle :title="section.title" :icon="settingSectionIcon('voice', section.key)" :open="isSubOpen(section.key)" :aria-label="section.hint || ''" @toggle="toggleSub(section.key)" />
                <template v-if="isSubOpen(section.key)">
                  <li v-if="section.key === 'ttsVoices' && ttsVoices.length" class="sr-voice-filter">
                    <button
                      v-for="f in ONLINE_VOICE_FILTERS"
                      :key="f.id"
                      type="button"
                      class="sr-voice-chip"
                      :class="{ active: onlineLangFilter === f.id }"
                      @click="onlineLangFilter = f.id"
                    >{{ f.label }}</button>
                  </li>
                  <SettingRows :rows="section.rows" :empty="section.empty" :load-label="section.loadLabel" :loading="loadingTTS" :i18n="i18n" @load="!loadingTTS && loadTTS()" />
                </template>
              </template>
              <SectionTitle title="自定义神经语音（本地 / OpenAI 兼容）" :icon="settingSectionIcon('voice', 'ttsCustom')" :open="isSubOpen('ttsCustom')" aria-label="直连本机 CosyVoice2 / Fish-Speech / Kokoro-FastAPI / IndexTTS2 或云端兼容接口" @toggle="toggleSub('ttsCustom')" />
              <template v-if="isSubOpen('ttsCustom')">
                <li class="b3-list-item sr-setting-row">
                  <span class="b3-list-item__text">接口地址</span>
                  <input class="b3-text-field sr-custom-tts-input" :value="settings.tts.customApi?.baseUrl || ''" placeholder="http://127.0.0.1:8880/v1" @input="updateCustomTTS('baseUrl', ($event.target as HTMLInputElement).value)">
                </li>
                <li class="b3-list-item sr-setting-row">
                  <span class="b3-list-item__text">API 密钥（可选）</span>
                  <input class="b3-text-field sr-custom-tts-input" type="password" :value="settings.tts.customApi?.apiKey || ''" placeholder="本地服务留空" @input="updateCustomTTS('apiKey', ($event.target as HTMLInputElement).value)">
                </li>
                <li class="b3-list-item sr-setting-row">
                  <span class="b3-list-item__text">模型名称</span>
                  <input class="b3-text-field sr-custom-tts-input" :value="settings.tts.customApi?.model || ''" placeholder="kokoro / tts-1" @input="updateCustomTTS('model', ($event.target as HTMLInputElement).value)">
                </li>
                <li class="b3-list-item sr-setting-row">
                  <span class="b3-list-item__text">音色（逗号分隔）</span>
                  <input class="b3-text-field sr-custom-tts-input" :value="settings.tts.customApi?.voice || ''" placeholder="zf_xiaoxiao,zm_yunxi" @input="updateCustomTTS('voice', ($event.target as HTMLInputElement).value)">
                </li>
                <li class="b3-list-item sr-setting-row">
                  <span class="b3-list-item__text">保存后会在“我的语音”中显示</span>
                  <button class="b3-button b3-button--outline" @click="activateCustomTTS">设为当前语音</button>
                </li>
              </template>
              <SectionTitle :title="i18n.ttsOfflinePack || '离线神经模型'" :icon="settingSectionIcon('voice', 'ttsOffline')" :open="isSubOpen('ttsOffline')" aria-label="一键国内加速下载或手动导入离线 TTS 模型" @toggle="toggleSub('ttsOffline')" />
              <template v-if="isSubOpen('ttsOffline')">
                <li class="fn__none"><input id="sr-tts-model-folder" type="file" multiple webkitdirectory directory @change="importOfflineTTS"><input ref="ttsModelArchiveInput" type="file" accept=".tar.bz2,application/x-bzip2" @change="event => importOfflineTTS(event, true)"></li>
                <SettingRows :rows="runtimeRow" :i18n="i18n" />
                <SettingRows :rows="offlineTTSRows" />
              </template>
            </template>
            <SettingRows v-else :rows="[]" :empty="i18n.ttsNotConfigured || '语音未配置'" :i18n="i18n" />
        </SettingSection>

      <div class="sr-settings-actions">
        <template v-if="resetConfirm">
          <button class="b3-button b3-button--cancel" @click="resetConfirm = false">{{ i18n.cancel || '取消' }}</button>
          <button class="b3-button" @click="handleReset">{{ i18n.confirm || '确认' }}</button>
        </template>
        <button v-else class="b3-button" @click="handleReset">{{ i18n.resetDefault || '恢复默认' }}</button>
        <button class="b3-button b3-button--outline" @click="exportDiagnosticLog">{{ i18n.exportDiagnostics || 'Export Diagnostic Logs' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.bs-view{min-height:0;height:100%;padding:0;box-sizing:border-box}
.bs-tree{overflow:hidden;--bs-tree-border:color-mix(in srgb,var(--b3-theme-on-surface-light) 30%,transparent);--b3-list-hover:color-mix(in srgb,var(--b3-theme-primary) 12%,transparent)}
.bs-tree__scroll{display:flex;flex-direction:column;gap:6px;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable;padding:8px 0 8px 8px;box-sizing:border-box}
.bs-tree :deep(ul){padding:0;list-style:none}
.bs-tree :deep(.b3-list){margin:0;background:transparent}
.sr-custom-tts-input{width:170px;max-width:58%;height:26px;font-size:12px}
.sr-voice-filter{display:flex;flex-wrap:wrap;gap:4px;padding:4px 8px 6px}
.sr-voice-chip{border:1px solid var(--b3-border-color);border-radius:10px;padding:2px 8px;font-size:11px;background:transparent;color:var(--b3-theme-on-surface-light);cursor:pointer}
.sr-voice-chip.active{border-color:var(--b3-theme-primary);background:var(--b3-theme-primary);color:var(--b3-theme-on-primary)}
.bs-tree :deep(.b3-list-item){overflow:visible}
.bs-tree :deep(.sr-section-title){margin:0;border-radius:var(--b3-border-radius)}
.bs-tree :deep(.b3-list-item--hide-action + .b3-list-item--hide-action){border-top:1px solid var(--b3-border-color)}
.bs-tree :deep(.b3-list-item--hide-action:last-child){padding-bottom:6px}
.bs-tree :deep(.b3-list-item__text),.bs-tree :deep(.b3-text-field){min-width:0}
.bs-tree :deep(.b3-list-item__meta){min-width:0;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-tree :deep(.sr-resource-grid){display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;padding:8px}
.bs-tree :deep(.sr-resource-tile){position:relative;aspect-ratio:4/3;min-width:0;overflow:hidden;border:1px solid var(--b3-border-color);border-radius:var(--b3-border-radius);background:var(--b3-theme-surface);cursor:pointer}
.bs-tree :deep(.sr-resource-tile--active){border-color:var(--b3-theme-primary);box-shadow:0 0 0 1px var(--b3-theme-primary)}
.bs-tree :deep(.sr-resource-preview){display:block;width:100%;height:100%;object-fit:cover}
.bs-tree :deep(.sr-resource-actions){position:absolute;right:4px;bottom:4px;display:flex;gap:2px;padding:2px;border-radius:4px;background:color-mix(in srgb,var(--b3-theme-background) 80%,transparent)}
.bs-tree :deep(.sr-resource-actions .b3-list-item__action){display:flex;margin:0}
.bs-tree :deep(.b3-text-field){width:100%;max-width:100%;box-sizing:border-box}
.sr-textarea-control{width:100%;margin-top:6px;resize:vertical}
.bs-tree :deep(ul.b3-list.b3-list--background){border:1px solid var(--bs-tree-border);border-radius:var(--b3-border-radius)}
.bs-tree :deep(.sr-section-title > svg.b3-list-item__graphic){width:14px;height:14px;flex:0 0 14px;color:var(--b3-theme-on-surface);opacity:.86;stroke-width:1.8;shape-rendering:geometricPrecision}
.bs-tree :deep(.sr-section-title:hover > svg.b3-list-item__graphic){color:inherit;opacity:1}
.sr-control{width:80px}
/* 笔记插入 / 标注与同步的统一行：标题在上、控件占满一行；开关靠右，说明走 tooltip */
.bs-tree :deep(.sr-note-row){align-items:center}
.bs-tree :deep(.sr-note-row__body){flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.bs-tree :deep(.sr-note-control){width:100%;box-sizing:border-box;resize:vertical}
.bs-tree :deep(.sr-note-row .b3-list){margin:0}
.sr-settings-actions{display:flex;justify-content:center;align-items:center;gap:8px;padding:8px 0 0}
.sr-license-actions{align-self:center;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.sr-license-card{display:flex;flex-direction:column;align-items:stretch;gap:10px}
.sr-license-info{width:100%;align-items:flex-start}
.sr-license-actions .b3-button{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.sr-license-actions svg{width:14px;height:14px}
.sr-license-qr{display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 12px 12px!important}
.sr-license-qr-frame{display:flex;align-items:center;justify-content:center;width:220px;height:220px;overflow:hidden;border-radius:12px;background:var(--b3-theme-surface)}.sr-license-qr-frame img,.sr-license-qr-loading{display:block;width:100%;height:100%;object-fit:contain}.sr-license-qr-loading{display:flex;align-items:center;justify-content:center;color:var(--b3-theme-on-surface-light)}
.bs-tree :deep(input[type="color"].sr-control){height:24px;padding:0;border:none;background:transparent}
.license-highlight{animation:license-pulse 2s ease}
@keyframes license-pulse {
  0%,100%{box-shadow:0 0 0 0 transparent}
  50%{box-shadow:0 0 0 4px var(--b3-theme-primary-light)}
}
</style>
