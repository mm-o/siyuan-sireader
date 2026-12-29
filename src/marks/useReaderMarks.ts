import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { showMessage } from 'siyuan'
import { t as i18nT } from '@/i18n'
import { COLORS, STYLES, collectMarkTagGroups, formatMarkTags, getColorMap, getMarkTags, listAnnotations, parseMarkTags, toTimestamp, toggleMarkTags } from '@/marks/MarkManager'
import { useReaderState } from '@/epub/helpers'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import { mapEmbedPdfMark } from '@/pdf/pdfAnnotationHydrator'
import { copyMark as copyMarkUtil, hideFloat, openBlock, showFloat } from '@/marks/copy'
import { jump, markTarget, requestLinkJump } from '@/utils/jump'
import type { FlashcardKind } from '@/flashcard'

export type MarkSort = 'time' | 'date' | 'chapter' | 'page' | 'name' | 'custom'
export type MarkType = 'highlight' | 'note' | 'flashcard' | 'bookmark'
export type MarkFilterKey = 'sort' | 'types' | 'flashcardKinds' | 'colors' | 'textStyles' | 'tags' | 'note'
type MarkNoteFilter = 'all' | 'with-note'

interface FilterState {
  types: MarkType[]
  flashcardKinds: FlashcardKind[]
  colors: string[]
  textStyles: string[]
  tags: string[]
  note: MarkNoteFilter
  sort: MarkSort
}

export interface FilterOption {
  value: string
  label: string
  count?: number
  color?: string
}

export interface FilterGroup {
  key: MarkFilterKey
  label: string
  mode: 'single' | 'multi'
  options: FilterOption[]
  extra?: { label: string; active: boolean; toggle: () => void }
}

export const FLASHCARD_KIND_LABELS: Record<FlashcardKind, string> = {
  cloze: '挖空',
  qa: '问答',
  heading: '标题',
  excerpt: '摘录',
}

export const MARK_SORT_OPTIONS = [
  { value: 'time', label: '时间' },
  { value: 'date', label: '日期' },
  { value: 'chapter', label: '章节' },
  { value: 'page', label: '页码' },
  { value: 'name', label: '名称' },
  { value: 'custom', label: '自定义' },
] as const

const TYPE_OPTIONS: ReadonlyArray<{ value: MarkType; label: string; icon: string }> = [
  { value: 'highlight', label: '文本标注', icon: '#lucide-map-pin-check' },
  { value: 'note', label: '笔记', icon: '#lucide-map-pin-pen' },
  { value: 'flashcard', label: '闪卡', icon: '#lucide-sparkles' },
  { value: 'bookmark', label: '书签', icon: '#lucide-bookmark-check' },
]

const TYPE_CYCLE: ReadonlyArray<{ value: MarkType | null; label: string; icon: string }> = [
  { value: null, label: '全部标注', icon: '#lucide-square-pen' },
  ...TYPE_OPTIONS,
]

const COLOR_BUCKETS = [
  { value: 'yellow', label: '黄色', swatch: '#ffcd45', aliases: ['yellow', '#ffeb3b', '#ffcd45'] },
  { value: 'red', label: '红色', swatch: '#ef4444', aliases: ['red', '#ff0000', '#ef4444'] },
  { value: 'green', label: '绿色', swatch: '#63c96b', aliases: ['green', '#00aa00', '#63c96b'] },
  { value: 'blue', label: '蓝色', swatch: '#5b7cdb', aliases: ['blue', '#0066ff', '#00bcd4', '#5b7cdb'] },
  { value: 'purple', label: '紫色', swatch: '#a855f7', aliases: ['purple', '#c23cc9', '#6366f1'] },
  { value: 'orange', label: '橙色', swatch: '#ff8a00', aliases: ['orange', '#ffb000', '#ff8a00'] },
  { value: 'pink', label: '粉色', swatch: '#ec4899', aliases: ['pink', '#ff00ff'] },
] as const

const PDF_COLOR_OPTIONS = ['#ef4444', '#ff8a00', '#ffcd45', '#63c96b', '#35c4c6', '#5b7cdb', '#c23cc9', '#8b2c24', '#000000', '#ffffff', 'transparent']
  .map(color => ({ key: color, value: color, bg: color === 'transparent' ? 'linear-gradient(45deg,transparent 45%,#e44234 46%,#e44234 54%,transparent 55%)' : color }))
const EPUB_COLOR_OPTIONS = COLORS.map(color => ({ key: color.color, value: color.color, bg: color.bg }))
const PDF_STYLES = ['highlight', 'strikeout', 'underline', 'squiggly'] as const
const TEXT_STYLE_OPTIONS = STYLES.map(item => ({ value: item.type, label: item.name }))
const ORDER_MAX = Number.MAX_SAFE_INTEGER

const createFilter = (): FilterState => ({ types: [], flashcardKinds: [], colors: [], textStyles: [], tags: [], note: 'all', sort: 'time' })
export const getMarkType = (item: any): MarkType => {
  if (item?.flashcard) return 'flashcard'
  if (item?.type === 'bookmark') return 'bookmark'
  if (item?.note?.trim() || item?.image) return 'note'
  return item?.type === 'note' && !item?.text?.trim() ? 'note' : 'highlight'
}
const isTextMark = (item: any) => {
  const t = getMarkType(item)
  return t === 'highlight' || t === 'note'
}
const getKey = (item: any) => item?.id || item?.groupId || item?.cfi || `${item?.type}-${item?.page || item?.section || 0}`
const rawColor = (item: any) => String(item?.color || item?.paths?.find((p: any) => p?.color)?.color || '').toLowerCase()
const colorBucket = (item: any) => COLOR_BUCKETS.find(b => (b.aliases as readonly string[]).includes(rawColor(item)))?.value || ''
const toggleArray = (list: string[], value: string) => {
  const idx = list.indexOf(value)
  if (idx >= 0) list.splice(idx, 1)
  else list.push(value)
}

export const useReaderMarks = (i18n?: any, context?: any) => {
  const tx = (key: string, fallback: string, params?: Record<string, string | number>) => i18nT(key, fallback, params, i18n)
  const globalReaderState = useReaderState()
  const getContext = () => typeof context === 'function' ? context() : context
  const activeReader = computed(() => getContext()?.activeReader || globalReaderState.activeReader.value)
  const activeView = computed(() => getContext()?.activeView || globalReaderState.activeView.value)

  const keyword = ref('')
  const showOrganize = ref(false)
  const markReverse = ref(false)
  const markFilter = ref<FilterState>(createFilter())
  const collapsed = ref<Record<string, true>>({})
  const dragState = ref({ from: '', over: '' })
  const refreshKey = ref(0)
  const editingId = ref('')
  const syncingAll = ref(false)
  const editText = ref('')
  const editNote = ref('')
  const editTags = ref('')
  const editColor = ref('yellow')
  const editStyle = ref('highlight')
  const colors = getColorMap()
  const libraryBooks = ref<any[]>([])
  const libraryMarks = ref<Record<string, any[]>>({})
  const loadingBooks = ref<Record<string, true>>({})
  let librarySearchTask: Promise<void> | null = null
  let hydrating = false

  const marks = computed(() => activeReader.value?.marks || (activeView.value as any)?.marks)
  const isLibraryMode = computed(() => !marks.value)
  const isPdfMode = computed(() => !!(activeView.value as any)?.isPdf)
  const readOnly = computed(() => !!(getContext()?.readOnlyMarks || activeView.value?.readOnlyMarks) || isLibraryMode.value)
  const markSort = computed(() => markFilter.value.sort)
  const searchPlaceholder = tx('marksSearchPlaceholder', '搜索标注、笔记、闪卡、书签...')

  const getEditColorOptions = () => isPdfMode.value && marks.value?.updateMark ? PDF_COLOR_OPTIONS : EPUB_COLOR_OPTIONS
  const getEditStyleOptions = () => isPdfMode.value && marks.value?.updateMark
    ? PDF_STYLES.map(value => ({ value, label: i18n?.[value] || value }))
    : TEXT_STYLE_OPTIONS

  const allEntries = computed(() => {
    refreshKey.value
    const source = marks.value
    if (!source) return Object.values(libraryMarks.value).flat()
    return [...(source.getBookmarks?.() || []), ...(source.getAnnotations?.() || [])]
  })

  const mapStoredMark = (book: any, item: any, rawAnnotations?: any[]) => {
    if (book.format === 'pdf') {
      const a = item?.annotation || item?.object || item
      if (a?.inReplyToId) return null
      return mapEmbedPdfMark(item, { i18n, annotations: rawAnnotations, bookUrl: book.url, bookTitle: book.title })
    }
    const data = item?.data || {}
    return {
      id: item.id, type: item.type, format: data.format || book.format,
      cfi: data.cfi || item.loc, section: data.section, page: data.page,
      text: item.text, note: item.note, tags: item.tags || [], color: item.color,
      style: data.style, timestamp: toTimestamp(item.created), blockId: item.block,
      chapter: item.chapter, title: data.title, image: data.image,
      progress: data.progress, customOrder: data.customOrder,
      flashcard: data.flashcard, bookUrl: book.url, bookTitle: book.title,
    }
  }

  const loadLibraryBooks = async () => {
    const books = await bookshelfManager.getBooks()
    libraryBooks.value = books
    collapsed.value = { ...collapsed.value, ...Object.fromEntries(books.map((book: any) => [book.url, true])) }
    if (hasLibraryScan.value) void loadAllBookMarks()
  }
  const loadBookMarks = async (book: any) => {
    if (!book?.url || libraryMarks.value[book.url] || loadingBooks.value[book.url]) return
    loadingBooks.value = { ...loadingBooks.value, [book.url]: true }
    try {
      const items = await listAnnotations(book.url)
      const rawAnnotations = book.format === 'pdf' ? items.map((x: any) => x?.annotation || x?.object || x) : undefined
      libraryMarks.value = { ...libraryMarks.value, [book.url]: items.map(item => mapStoredMark(book, item, rawAnnotations)).filter(Boolean) }
    } finally {
      const { [book.url]: _, ...rest } = loadingBooks.value
      loadingBooks.value = rest
    }
  }
  const loadAllBookMarks = () => librarySearchTask ||= (async () => {
    if (!hasLibraryScan.value) return
    for (const book of libraryBooks.value) await loadBookMarks(book)
  })().finally(() => { librarySearchTask = null })
  const scanLibrary = () => { if (isLibraryMode.value && hasLibraryScan.value) void loadAllBookMarks() }

  const searchText = (item: any) => {
    const fc = item?.flashcard
    return [
      item?.title, item?.text, item?.note,
      fc?.front, fc?.back, fc?.clozeText, fc?.note,
      fc?.kind && FLASHCARD_KIND_LABELS[fc.kind as FlashcardKind],
      ...getMarkTags(item), item?.chapter, item?.key,
      item?.page && `page ${item.page}`,
    ].filter(Boolean).join(' ').toLowerCase()
  }

  const hasContentFilters = computed(() => {
    const f = markFilter.value
    return !!(f.types.length || f.flashcardKinds.length || f.colors.length || f.textStyles.length || f.tags.length || f.note !== 'all')
  })
  const hasActiveFilters = computed(() => hasContentFilters.value || markFilter.value.sort !== 'time' || markReverse.value)
  const hasLibraryContentFilter = computed(() => !!keyword.value.trim() || hasContentFilters.value)
  const hasLibraryScan = computed(() => hasLibraryContentFilter.value || hasActiveFilters.value)

  const typeMode = computed(() => {
    const single = markFilter.value.types.length === 1 ? markFilter.value.types[0] : null
    const matched = TYPE_CYCLE.find(item => item.value === single) || TYPE_CYCLE[0]
    return { ...matched, label: matched.value === null ? tx('allAnnotations', '全部标注') : tx(matched.value, matched.label) }
  })
  const toolbarMenuAction = computed(() => ({ id: 'type', icon: typeMode.value.icon, label: typeMode.value.label, tooltipDir: 'south', active: !!typeMode.value.value }))
  const markGroupKeys = computed(() => list.value.filter((item: any) => item?.isGroup).map((item: any) => item.key))
  const markAllExpanded = computed(() => !!markGroupKeys.value.length && !markGroupKeys.value.some(key => !!collapsed.value[key]))
  const toolbarActions = computed(() => [
    { id: 'syncAll', icon: '#iconDownload', label: tx('syncAll', '同步全部'), active: syncingAll.value, show: !readOnly.value && pendingImportCount.value > 0 },
    { id: 'organize', icon: '#lucide-sliders-horizontal', label: hasActiveFilters.value ? tx('filtering', '筛选中') : tx('filter', '筛选'), active: showOrganize.value || hasActiveFilters.value },
    { id: 'expand', icon: markAllExpanded.value ? '#lucide-panel-top-close' : '#lucide-panel-top-open', label: markAllExpanded.value ? tx('collapse', '折叠') : tx('expand', '展开'), show: isGroupedMode.value },
    { id: 'reverse', icon: markReverse.value ? '#lucide-arrow-up-1-0' : '#lucide-arrow-down-0-1', label: markReverse.value ? tx('descending', '倒序') : tx('ascending', '正序'), active: markReverse.value },
  ])

  const matchFilter = (item: any) => {
    const f = markFilter.value
    if (f.types.length && !f.types.includes(getMarkType(item))) return false
    if (f.flashcardKinds.length && (!item?.flashcard || !f.flashcardKinds.includes(item.flashcard.kind))) return false
    if (f.colors.length && !f.colors.includes(colorBucket(item))) return false
    if (f.textStyles.length && (!isTextMark(item) || !f.textStyles.includes(item.style || 'highlight'))) return false
    if (f.tags.length && !f.tags.some(tag => getMarkTags(item).includes(tag))) return false
    if (f.note === 'with-note' && !item.note?.trim() && !item?.flashcard?.note?.trim()) return false
    return true
  }

  const isCustomSort = computed(() => markSort.value === 'custom')
  const canDragMarks = computed(() => !readOnly.value && !isPdfMode.value && isCustomSort.value && !keyword.value)
  const isGroupedMode = computed(() => !['time', 'name', 'custom'].includes(markSort.value))
  const reverseList = <T,>(items: T[]) => markReverse.value ? [...items].reverse() : items
  const isPageSort = (sort: MarkSort) => sort === 'page' || (sort === 'chapter' && isPdfMode.value)
  const groupKey = (item: any, sort: MarkSort) => {
    if (sort === 'page' || (sort === 'chapter' && isPdfMode.value)) return item.page ? tx('pageNumberLabel', '第{page}页', { page: item.page }) : tx('unpaged', '未分页')
    if (sort === 'chapter') return item.chapter || tx('uncategorized', '未分类')
    return new Date(toTimestamp(item.timestamp)).toISOString().slice(0, 10)
  }
  const mainText = (item: any) => item?.flashcard?.front || item?.text || item?.title || tx('noContent', '无内容')
  const isItemPageSort = (sort: MarkSort, item: any) => sort === 'page' || (sort === 'chapter' && (isPdfMode.value || item.format === 'pdf'))
  const compareMarks = (a: any, b: any) => {
    if (isCustomSort.value) return (a.customOrder ?? ORDER_MAX) - (b.customOrder ?? ORDER_MAX) || (b.timestamp || 0) - (a.timestamp || 0)
    if (markSort.value === 'name') return mainText(a).localeCompare(mainText(b)) || (b.timestamp || 0) - (a.timestamp || 0)
    if (isItemPageSort(markSort.value, a) || isItemPageSort(markSort.value, b)) return (a.page || 0) - (b.page || 0) || (b.timestamp || 0) - (a.timestamp || 0)
    if (markSort.value === 'chapter') return (a.chapter || '').localeCompare(b.chapter || '') || (b.timestamp || 0) - (a.timestamp || 0)
    if (markSort.value === 'date') return groupKey(a, 'date').localeCompare(groupKey(b, 'date')) || (b.timestamp || 0) - (a.timestamp || 0)
    return (b.timestamp || 0) - (a.timestamp || 0) || (a.page || 0) - (b.page || 0)
  }
  const sortMarks = (items: any[]) => [...items].sort((a, b) => compareMarks(a, b) * (markReverse.value ? -1 : 1))

  const list = computed(() => {
    const q = keyword.value.trim().toLowerCase()
    if (isLibraryMode.value) {
      const dir = markReverse.value ? -1 : 1
      const match = (item: any, book: any) => matchFilter(item) && (!q || searchText(item).includes(q) || `${book.title} ${book.author}`.toLowerCase().includes(q))
      return libraryBooks.value.map((book, index) => {
        const loaded = libraryMarks.value[book.url]
        const matched = (loaded || []).filter(item => match(item, book))
        const first = matched.reduce((best, item) => !best || compareMarks(item, best) * dir < 0 ? item : best, null)
        const items = (!isCollapsed(book.url) || q) ? sortMarks(matched) : []
        return { key: book.url, title: book.title || book.url, count: loadingBooks.value[book.url] ? '...' : loaded ? matched.length : '', items, first, isGroup: true, isBookGroup: true, book, loading: !!loadingBooks.value[book.url], index }
      }).filter(group => !hasLibraryContentFilter.value || group.loading || group.first || `${group.book.title} ${group.book.author}`.toLowerCase().includes(q))
        .sort((a, b) => markSort.value === 'name'
          ? `${a.book.title}`.localeCompare(`${b.book.title}`) * dir
          : a.first && b.first ? compareMarks(a.first, b.first) * dir : a.first ? -1 : b.first ? 1 : a.index - b.index)
    }

    const items = allEntries.value.filter(item => matchFilter(item) && (!q || searchText(item).includes(q)))
    if (markSort.value === 'time' || isCustomSort.value || markSort.value === 'name') {
      return markSort.value === 'name' ? sortMarks(items) : reverseList([...items].sort(compareMarks))
    }
    const sorted = [...items].sort((a, b) => {
      if (isPageSort(markSort.value)) return (a.page || 0) - (b.page || 0) || (b.timestamp || 0) - (a.timestamp || 0)
      const ak = groupKey(a, markSort.value), bk = groupKey(b, markSort.value)
      return ak === bk ? (b.timestamp || 0) - (a.timestamp || 0) : ak.localeCompare(bk)
    })
    const groups = new Map<string, any>()
    for (const item of sorted) {
      const key = groupKey(item, markSort.value)
      let group = groups.get(key)
      if (!group) groups.set(key, group = { key, items: [], isGroup: true })
      group.items.push(item)
    }
    return reverseList([...groups.values()].map(group => ({ ...group, items: reverseList(group.items) })))
  })

  // 单趟 O(N) 统计所有筛选维度的计数，零重复遍历
  const filterGroups = computed<FilterGroup[]>(() => {
    const source = allEntries.value
    const typeCounts: Record<MarkType, number> = { highlight: 0, note: 0, flashcard: 0, bookmark: 0 }
    const fcKindCounts: Record<FlashcardKind, number> = { cloze: 0, qa: 0, heading: 0, excerpt: 0 }
    const colorCounts = new Map<string, number>()
    const styleCounts = new Map<string, number>()
    const tagCounts = new Map<string, number>()
    let withNoteCount = 0

    for (const item of source) {
      typeCounts[getMarkType(item)]++
      const fcKind = item?.flashcard?.kind as FlashcardKind | undefined
      if (fcKind && fcKind in fcKindCounts) fcKindCounts[fcKind]++
      const bucket = colorBucket(item)
      if (bucket) colorCounts.set(bucket, (colorCounts.get(bucket) || 0) + 1)
      if (isTextMark(item)) {
        const st = item.style || 'highlight'
        styleCounts.set(st, (styleCounts.get(st) || 0) + 1)
      }
      for (const tag of getMarkTags(item)) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
      if (item.note?.trim() || item?.flashcard?.note?.trim()) withNoteCount++
    }

    const groups: FilterGroup[] = [
      {
        key: 'sort',
        label: tx('sort', '排序'),
        mode: 'single',
        options: MARK_SORT_OPTIONS.map(o => ({ value: o.value, label: tx(`sort${o.value[0].toUpperCase()}${o.value.slice(1)}`, o.label) })),
        extra: { label: tx('reverseSort', '倒序'), active: markReverse.value, toggle: () => { markReverse.value = !markReverse.value } },
      },
      {
        key: 'types',
        label: tx('type', '类型'),
        mode: 'multi',
        options: TYPE_OPTIONS.map(o => ({ value: o.value, label: tx(o.value, o.label), count: typeCounts[o.value] })),
      },
    ]

    const fcKindKey = (v: FlashcardKind) => `fcKind${v[0].toUpperCase()}${v.slice(1)}`
    const fcOptions = (Object.keys(FLASHCARD_KIND_LABELS) as FlashcardKind[])
      .map(value => ({ value, label: tx(fcKindKey(value), FLASHCARD_KIND_LABELS[value]), count: fcKindCounts[value] }))
      .filter(o => o.count > 0)
    if (fcOptions.length) groups.push({ key: 'flashcardKinds', label: tx('flashcardKind', '闪卡类型'), mode: 'multi', options: fcOptions })

    const colorOptions = COLOR_BUCKETS
      .map(b => ({ value: b.value, label: tx(`color${b.value[0].toUpperCase()}${b.value.slice(1)}`, b.label), count: colorCounts.get(b.value) || 0, color: b.swatch }))
      .filter(o => o.count > 0)
    if (colorOptions.length) groups.push({ key: 'colors', label: tx('color', '颜色'), mode: 'multi', options: colorOptions })

    const styleOptions = TEXT_STYLE_OPTIONS
      .map(o => ({ ...o, label: tx(o.value, o.label), count: styleCounts.get(o.value) || 0 }))
      .filter(o => o.count > 0)
    if (styleOptions.length) groups.push({ key: 'textStyles', label: tx('textStyle', '样式'), mode: 'multi', options: styleOptions })

    const tagOptions = [...tagCounts.entries()]
      .map(([value, count]) => ({ value, label: `#${value}`, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
      .slice(0, 24)
    if (tagOptions.length) groups.push({ key: 'tags', label: tx('tags', '标签'), mode: 'multi', options: tagOptions })

    if (withNoteCount > 0) {
      groups.push({
        key: 'note',
        label: tx('additionalCondition', '附加条件'),
        mode: 'single',
        options: [
          { value: 'all', label: tx('all', '全部'), count: source.length },
          { value: 'with-note', label: tx('withNote', '仅带笔记'), count: withNoteCount },
        ],
      })
    }

    return groups
  })

  // 已激活的筛选标签条，支持一键取消单项筛选
  const activeFilterChips = computed(() => {
    const chips: Array<{ key: MarkFilterKey; value: string; label: string }> = []
    const f = markFilter.value
    for (const v of f.types) chips.push({ key: 'types', value: v, label: tx(v, TYPE_OPTIONS.find(o => o.value === v)?.label || v) })
    for (const v of f.flashcardKinds) chips.push({ key: 'flashcardKinds', value: v, label: `${tx('flashcardShort', '闪卡')}·${tx(`fcKind${v[0].toUpperCase()}${v.slice(1)}`, FLASHCARD_KIND_LABELS[v] || v)}` })
    for (const v of f.colors) chips.push({ key: 'colors', value: v, label: tx(`color${v[0].toUpperCase()}${v.slice(1)}`, COLOR_BUCKETS.find(b => b.value === v)?.label || v) })
    for (const v of f.textStyles) chips.push({ key: 'textStyles', value: v, label: tx(v, TEXT_STYLE_OPTIONS.find(o => o.value === v)?.label || v) })
    for (const v of f.tags) chips.push({ key: 'tags', value: v, label: `#${v}` })
    if (f.note === 'with-note') chips.push({ key: 'note', value: 'all', label: tx('withNote', '仅带笔记') })
    return chips
  })

  const isFilterActive = (key: MarkFilterKey, value: string) => {
    if (key === 'sort') return markFilter.value.sort === value
    if (key === 'note') return markFilter.value.note === value
    return (markFilter.value[key] as string[]).includes(value)
  }
  const toggleFilter = (key: MarkFilterKey, value: string) => {
    if (key === 'sort') markFilter.value.sort = value as MarkSort
    else if (key === 'note') markFilter.value.note = value as MarkNoteFilter
    else toggleArray(markFilter.value[key] as string[], value)
  }
  const resetFilter = () => { markFilter.value = createFilter(); markReverse.value = false }
  const cycleTypeFilter = () => {
    const single = markFilter.value.types.length === 1 ? markFilter.value.types[0] : null
    const next = TYPE_CYCLE[(TYPE_CYCLE.findIndex(item => item.value === single) + 1) % TYPE_CYCLE.length]
    markFilter.value.types = next.value ? [next.value] : []
  }

  const markTagGroups = computed(() => collectMarkTagGroups(allEntries.value, editTagList.value))
  const emptyText = computed(() => isLibraryMode.value && !libraryBooks.value.length ? tx('noBooks', '暂无书籍') : keyword.value ? tx('notFound', '未找到匹配标注') : tx('empty', '暂无标注'))
  const isCollapsed = (key: string) => !!collapsed.value[key]
  const getMarkItems = (item: any) => item?.isGroup ? (isCollapsed(item.key) && !keyword.value.trim() ? [] : item.items) : [item]
  const toggleGroup = (key: string) => {
    const item = list.value.find((row: any) => row.key === key)
    if (item?.isBookGroup) void loadBookMarks(item.book)
    if (isCollapsed(key)) { const { [key]: _, ...rest } = collapsed.value; collapsed.value = rest }
    else collapsed.value = { ...collapsed.value, [key]: true }
  }
  const toggleGroups = () => {
    collapsed.value = markAllExpanded.value ? Object.fromEntries(markGroupKeys.value.map(key => [key, true])) : {}
  }

  const getDragKey = (item: any) => item.groupId || item.id || `${item.type}-${item.page || item.section || 0}`
  const startMarkDrag = (event: DragEvent, item: any) => {
    dragState.value.from = getDragKey(item)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', dragState.value.from)
    }
  }
  const endMarkDrag = () => { dragState.value = { from: '', over: '' } }
  const dropMark = async (target: any) => {
    const sourceId = dragState.value.from, targetId = getDragKey(target)
    const items = [...list.value]
    const from = items.findIndex((item: any) => getDragKey(item) === sourceId)
    const to = items.findIndex((item: any) => getDragKey(item) === targetId)
    if (!canDragMarks.value || !sourceId || sourceId === targetId || from < 0 || to < 0) return endMarkDrag()
    const [moved] = items.splice(from, 1)
    items.splice(to, 0, moved)
    await Promise.all(items.map((item: any, idx: number) => marks.value?.updateMark?.(item, { customOrder: idx * 1000 })))
    refreshKey.value++
    endMarkDrag()
  }

  const isEditing = (item: any) => editingId.value === getKey(item)
  const showEditOptions = (item: any) => !item?.flashcard && (!isPdfMode.value || !!marks.value?.updateMark) && (item?.type === 'highlight' || item?.type === 'note' || !item?.type)
  const getBarColor = (item: any) => isEditing(item) ? (colors[editColor.value] || editColor.value) : (item?.flashcard ? 'var(--b3-theme-primary)' : (colors[item.color] || rawColor(item) || 'var(--b3-theme-primary)'))
  const canEdit = (item: any) => !readOnly.value && !item?.readOnly && !!marks.value?.updateMark
  const canDelete = (item: any) => !readOnly.value && !item?.readOnly && !!marks.value?.deleteMark
  const canImport = (_item: any) => !readOnly.value && !!marks.value?.updateMark
  const pendingImportMarks = computed(() => allEntries.value.filter(item => canImport(item) && !item.blockId))
  const pendingImportCount = computed(() => pendingImportMarks.value.length)
  const showMsg = (msg: string, type: 'info' | 'error' = 'info') => showMessage(msg, type === 'error' ? 3000 : 1500, type)
  const getUrl = () => getContext()?.bookUrl || (window as any).__currentBookUrl || ''

  const startEdit = (item: any) => {
    if (readOnly.value) return
    if (item?.flashcard) {
      void import('@/flashcard').then(({ openFlashcardStudio }) => {
        openFlashcardStudio({
          text: item.text || '',
          bookUrl: item.bookUrl || getUrl(),
          bookTitle: item.bookTitle || '',
          chapter: item.chapter || '',
          isPdf: item.format === 'pdf' || isPdfMode.value,
          editing: item.flashcard,
          onDelete: () => { void deleteMark(item) },
          onCreated: async (res) => {
            const updates: any = { note: res.note || undefined, flashcard: { ...item.flashcard, ...res } }
            await marks.value?.updateMark?.(item, updates)
            Object.assign(item, updates)
            refreshKey.value++
          },
        })
      })
      return
    }
    editingId.value = getKey(item)
    editText.value = item.text || item.title || ''
    editNote.value = item.note || ''
    editTags.value = formatMarkTags(item.tags)
    editColor.value = rawColor(item) || item.color || 'yellow'
    editStyle.value = item.style || 'highlight'
  }
  const cancelEdit = () => { editingId.value = '' }
  const editTagList = computed(() => parseMarkTags(editTags.value))
  const toggleEditTags = (tags: string[]) => { editTags.value = formatMarkTags(toggleMarkTags(editTagList.value, tags)) }

  const saveEdit = async (item: any) => {
    if (readOnly.value) return
    try {
      const updates: any = {
        color: editColor.value,
        note: editNote.value.trim() || undefined,
        tags: parseMarkTags(editTags.value),
        text: editText.value.trim(),
        style: editStyle.value,
        ...(item.title != null ? { title: editText.value.trim() } : {}),
      }
      const { saveMarkEdit } = await import('@/marks/copy')
      await saveMarkEdit(item, updates, { marks: marks.value, bookUrl: getUrl(), isPdf: isPdfMode.value, reader: activeReader.value })
      Object.assign(item, updates)
      editingId.value = ''
      refreshKey.value++
      showMsg(tx('updated', '已更新'))
    } catch (error: any) {
      showMsg(error?.message || tx('saveError', '保存失败'), 'error')
    }
  }

  const getCopySettings = () => activeView.value?.isOnlineContext
    ? { ...(activeView.value?.settings || {}), noteInsertTarget: 'clipboard' }
    : activeView.value?.settings
  const copyMark = (item: any) => copyMarkUtil(item, { bookUrl: item.bookUrl || getUrl(), isPdf: item.format === 'pdf' || isPdfMode.value, reader: activeReader.value, settings: getCopySettings(), showMsg })
  const importMark = async (item: any) => {
    if (readOnly.value) return
    const { importMark: doImport } = await import('@/marks/copy')
    const url = getUrl()
    await doImport(item, { bookUrl: url, bookInfo: url ? await bookshelfManager.getBook(url) : null, isPdf: isPdfMode.value, reader: activeReader.value, showMsg, i18n, marks: marks.value })
    refreshKey.value++
  }
  const syncAllMarks = async () => {
    if (readOnly.value || syncingAll.value) return
    const url = getUrl()
    const items = pendingImportMarks.value.slice()
    if (!url || !items.length) return
    const book = await bookshelfManager.getBook(url)
    syncingAll.value = true
    try {
      const { importMark: doImport } = await import('@/marks/copy')
      let count = 0
      for (const item of items) {
        if (await doImport(item, { bookUrl: url, bookInfo: book, isPdf: isPdfMode.value, reader: activeReader.value, showMsg: () => {}, i18n, marks: marks.value })) count++
      }
      refreshKey.value++
      showMsg(count ? `${tx('syncAll', '同步全部')} ${count}/${items.length}` : tx('importFailed', '导入失败'), count ? 'info' : 'error')
    } finally {
      syncingAll.value = false
    }
  }
  const deleteMark = async (item: any) => {
    if (readOnly.value) return
    if (!marks.value) return showMsg(tx('marksUnavailable', '标注系统未初始化'), 'error')
    try {
      await marks.value.deleteMark(item)
      refreshKey.value++
      showMsg(tx('deleted', '已删除'))
    } catch {
      showMsg(tx('deleteFailed', '删除失败'), 'error')
    }
  }

  const showMark = async (item: any) => {
    if (!isLibraryMode.value || !item.bookUrl) return jump(item, activeView.value, activeReader.value, marks.value)
    const book = await bookshelfManager.getBook(item.bookUrl)
    if (!book) return showMsg(tx('bookNotFound', '未找到书籍'), 'error')
    const [{ openOrActivateBook }, { settingsManager }, { usePlugin }] = await Promise.all([import('@/bookshelf/bookOpen'), import('@/composables/useSetting'), import('@/main')])
    requestLinkJump({ cfi: markTarget(item), id: item.id, bookUrl: item.bookUrl })
    await openOrActivateBook(usePlugin(), book, await settingsManager.get())
  }
  const onBlockEnter = (event: MouseEvent, id: string) => showFloat(id, event.target as HTMLElement)

  const refreshLibrary = (event?: Event) => {
    if (!isLibraryMode.value) return void refreshKey.value++
    const targetUrl = (event as CustomEvent)?.detail?.bookUrl
    if (targetUrl) {
      if (!(targetUrl in libraryMarks.value)) return
      const { [targetUrl]: _, ...rest } = libraryMarks.value
      libraryMarks.value = rest
      const book = libraryBooks.value.find(b => b.url === targetUrl)
      if (book && (!collapsed.value[targetUrl] || hasLibraryScan.value)) void loadBookMarks(book)
      return
    }
    const loadedUrls = Object.keys(libraryMarks.value)
    libraryMarks.value = {}
    void loadLibraryBooks().then(() => {
      if (!hasLibraryScan.value) {
        for (const url of loadedUrls) {
          if (!collapsed.value[url]) {
            const book = libraryBooks.value.find(b => b.url === url)
            if (book) void loadBookMarks(book)
          }
        }
      }
    })
  }

  const handleToolbarAction = (id: string) => {
    if (id === 'syncAll') void syncAllMarks()
    else if (id === 'organize') showOrganize.value = !showOrganize.value
    else if (id === 'type') cycleTypeFilter()
    else if (id === 'expand') toggleGroups()
    else if (id === 'reverse') markReverse.value = !markReverse.value
  }

  const loadState = async () => {
    if (isLibraryMode.value) return
    const url = getUrl()
    if (!url) return
    const book = await bookshelfManager.getBook(url).catch(() => null)
    if (!book) return
    const state = (book as any)?.markPanelState
    hydrating = true
    markFilter.value = { ...createFilter(), ...(state?.filter || { sort: (book as any)?.filterSort || 'time' }) }
    markReverse.value = !!state?.reverse
    hydrating = false
  }
  const saveState = async () => {
    if (hydrating || isLibraryMode.value) return
    const url = getUrl()
    if (!url) return
    await bookshelfManager.updateBook(url, { markPanelState: { filter: markFilter.value, reverse: markReverse.value } })
  }

  watch([markReverse, markFilter], () => { void saveState(); scanLibrary() }, { deep: true })
  watch(keyword, scanLibrary)
  watch(isLibraryMode, value => value ? void loadLibraryBooks() : void loadState(), { immediate: true })
  onMounted(() => {
    window.addEventListener('sireader:marks-updated', refreshLibrary)
    window.addEventListener('sireader:bookshelf-updated', refreshLibrary)
  })
  onUnmounted(() => {
    window.removeEventListener('sireader:marks-updated', refreshLibrary)
    window.removeEventListener('sireader:bookshelf-updated', refreshLibrary)
  })

  return {
    keyword, searchPlaceholder, toolbarMenuAction, toolbarActions, handleToolbarAction,
    showOrganize, list, emptyText, toggleGroup, isCollapsed, getMarkItems,
    canDragMarks, dragState, getDragKey, startMarkDrag, dropMark, endMarkDrag,
    getBarColor, isEditing, editText, editNote, editTags, editTagList,
    startEdit, cancelEdit, showEditOptions, getEditColorOptions, getEditStyleOptions,
    editColor, editStyle, markTagGroups, toggleEditTags, saveEdit,
    mainText, copyMark, canEdit, canDelete, openBlock, onBlockEnter, hideFloat,
    canImport, importMark, deleteMark, getMarkTags, showMark,
    filterGroups, activeFilterChips, isFilterActive, toggleFilter, resetFilter,
  }
}
