<template>
  <DockShell
    body-class="sr-body-scroll"
    v-model:search-value="keyword"
    :search-placeholder="i18n.searchPlaceholder || TEXT.searchPlaceholder"
    :search-disabled="searching"
    :toolbar-menu-action="toolbarMenuAction"
    :toolbar-actions="toolbarActions"
    @click="closeOverlays"
    @search-enter="search"
    @toolbar-action="handleToolbarAction"
  >
    <template #toolbar-menu>
      <div v-if="showSourceMenu" class="sr-toolbar-popover" @click.stop>
        <div :class="['sr-toolbar-popover-item', { active: !selectedSource }]" @click="pickSource('')">{{ i18n.allSources || TEXT.allSources }}</div>
        <div v-for="src in visibleEnabledSources" :key="src.id" :class="['sr-toolbar-popover-item', { active: selectedSource === src.id }]" @click="pickSource(src.id)">{{ src.name }}</div>
      </div>
    </template>

      <div v-if="!searching && !results.length && keyword" class="sr-placeholder">{{ i18n.noResults || TEXT.noResults }}</div>
      <div v-else class="b3-list b3-list--background bs-view bs-list">
      <div v-for="book in results" :key="book.bookUrl || book.name" class="b3-list-item b3-list-item--hide-action bs-row" @click="showBook(book)">
        <div class="bs-row__cover">
          <img v-if="shouldShowCover(book)" :src="book.coverUrl" :alt="book.name" loading="lazy" decoding="async" @error="handleCoverError(book)">
          <img v-else :src="placeholderCover(book)" :alt="book.name" loading="lazy" decoding="async">
        </div>

        <div class="b3-list-item__text bs-row__main">
          <div class="bs-row__head">
            <div class="bs-row__title ariaLabel" :aria-label="book.name">{{ book.name }}</div>
            <div v-if="book.fileSize" class="bs-row__progress">{{ book.fileSize }}</div>
          </div>

          <div class="bs-row__author ariaLabel" :aria-label="book.author">{{ book.author || 'Unknown' }}</div>

          <div class="bs-tags" :class="{ 'is-stacked': searchTags(book).length > 1 }">
            <span v-for="tag in searchTags(book)" :key="tag.text" class="bs-tag" :class="tag.class" :style="tag.style">{{ tag.text }}</span>
          </div>

          <div class="bs-row__meta">
            <span v-if="book.publisher" class="ariaLabel" :aria-label="book.publisher">{{ book.publisher }}</span>
            <span v-if="book.publisher && book.pages">·</span>
            <span v-if="book.pages" class="ariaLabel" :aria-label="t('pagesCount', '{count} 页', { count: book.pages }, props.i18n)">{{ t('pagesCount', '{count} 页', { count: book.pages }, props.i18n) }}</span>
            <span v-if="(book.publisher || book.pages) && book.intro">·</span>
            <span v-if="book.intro" class="ariaLabel" :aria-label="book.intro">{{ book.intro }}</span>
          </div>
        </div>

      </div>
        <div v-if="searching" class="sr-status">{{ TEXT.searching }}</div>
      </div>

    <template #overlay>
    <Transition name="fade">
        <div v-if="showManagePanel" class="sr-manage-panel" @click.stop="handleManagePanelClick">
          <header class="sr-modal__head">
            <span>{{ TEXT.manageTitle }}</span>
            <span class="sr-row">
              <span class="block__icon block__icon--show ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="TEXT.addSource" @click="startAddCustom"><svg><use xlink:href="#lucide-book-plus"/></svg></span>
              <span class="block__icon block__icon--show ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n.close || 'Close'" @click="showManagePanel = false"><svg><use xlink:href="#lucide-x"/></svg></span>
            </span>
          </header>

          <div class="sr-modal__body">
          <div class="sr-manage-list">
            <div v-for="src in visibleSources" :key="src.id" class="sr-manage-item">
              <div class="sr-manage-info">
                <div>{{ src.name }}</div>
                <small>{{ sourceDesc(src) }}</small>
              </div>
              <div class="sr-manage-actions">
                <button v-if="isWebSource(src)" class="sr-text-btn" @click="openWebSource(src)">{{ i18n.sourceOpen || 'Open' }}</button>
                <button class="sr-text-btn" @click="startEditSource(src)">{{ TEXT.edit }}</button>
                <button v-if="src.type === 'custom'" class="sr-text-btn danger" @click="removeCustomSource(src.id)">{{ TEXT.remove }}</button>
                <input type="checkbox" class="b3-switch" :checked="src.enabled" @change="toggleSource(src.id)">
              </div>
            </div>
          </div>

          <div v-if="editingSource" class="sr-section-line sr-modal__body">
            <div class="ft__secondary">{{ form.id ? TEXT.editSource : TEXT.addSource }}</div>
            <div v-for="field in baseFields" :key="field.key" class="sr-field">
              <label>{{ field.label }}</label>
              <input v-model.trim="form[field.key]" class="b3-text-field" :placeholder="field.placeholder">
            </div>

            <template v-if="formNeedsDomains">
              <div class="sr-field"><label>{{ TEXT.domains }}</label><textarea v-model.trim="form.domainsText" class="b3-text-field" rows="3" :placeholder="TEXT.domainsPlaceholder"></textarea></div>
              <div class="sr-field"><label>{{ TEXT.currentDomain }}</label><input v-model.trim="form.currentDomain" class="b3-text-field"></div>
              <template v-if="formNeedsAuth">
                <div class="sr-field"><label>{{ TEXT.account }}</label><input v-model.trim="form.authEmail" class="b3-text-field" type="email" :placeholder="TEXT.accountPlaceholder"></div>
                <div class="sr-field"><label>{{ TEXT.password }}</label><input v-model="form.authPassword" class="b3-text-field" type="password" autocomplete="current-password" :placeholder="TEXT.passwordPlaceholder"></div>
              </template>
            </template>
            <template v-else-if="builtinTypeSet.has(form.type)">
              <div class="sr-field"><label>{{ TEXT.siteUrl }}</label><input v-model.trim="form.url" class="b3-text-field"></div>
            </template>
            <template v-else>
              <div v-for="field in customFields" :key="field.key" class="sr-field">
                <label>{{ field.label }}</label>
                <input v-model.trim="form[field.key]" class="b3-text-field" :placeholder="field.placeholder">
              </div>
              <div v-for="[key, , label, placeholder] in selectorFields" :key="key" class="sr-field">
                <label>{{ label }}</label>
                <input v-model.trim="form[key]" class="b3-text-field" :placeholder="placeholder">
              </div>
            </template>

            <div class="sr-row sr-actions-end sr-section-line">
              <button class="b3-button b3-button--cancel" type="button" @click="cancelEditSource">{{ TEXT.cancel }}</button>
              <button class="b3-button b3-button--text" type="button" @click="saveSource">{{ TEXT.save }}</button>
            </div>
          </div>
          </div>
        </div>
    </Transition>

    <Transition name="fade">
        <div v-if="detailBook" class="sr-manage-panel" @click.stop>
          <header class="sr-modal__head">
            <span>{{ TEXT.detail }}</span>
            <span class="block__icon block__icon--show ariaLabel" data-position="north" data-tooltip-encoding="none" :aria-label="i18n.close || 'Close'" @click="detailBook = null">
              <svg><use xlink:href="#lucide-x" /></svg>
            </span>
          </header>
          <div class="sr-modal__body">
            <div class="sr-detail-summary">
              <img class="sr-panel-cover" :src="detailBook.coverUrl || '/icons/book-placeholder.svg'" @error="onDetailCoverError">
              <div class="sr-detail-main">
                <h2>{{ detailBook.name }}</h2>
                <p class="sr-meta">{{ detailBook.author }}</p>
                <div v-if="detailTags.length || detailBook.extension || detailBook.fileSize || detailBook.language || detailBook.year || detailBook.publisher || detailBook.pages || detailBook.identifier" class="sr-chips">
                  <span v-for="tag in detailTags" :key="tag" class="sr-chip">{{ tag }}</span>
                  <span v-if="detailBook.extension" class="sr-chip">{{ detailBook.extension }}</span>
                  <span v-if="detailBook.fileSize" class="sr-chip">{{ detailBook.fileSize }}</span>
                  <span v-if="detailBook.language" class="sr-chip">{{ detailBook.language }}</span>
                  <span v-if="detailBook.year" class="sr-chip">{{ detailBook.year }}</span>
                  <span v-if="detailBook.publisher" class="sr-chip">{{ detailBook.publisher }}</span>
                  <span v-if="detailBook.pages" class="sr-chip">{{ detailBook.pages }}</span>
                  <span v-if="detailBook.identifier" class="sr-chip">{{ detailBook.identifier }}</span>
                </div>
                <div v-if="detailStats.length" class="sr-chips" style="margin-top:4px"><span v-for="tag in detailStats" :key="tag" class="sr-chip">{{ tag }}</span></div>
              </div>
            </div>
            <label v-if="detailBook.intro" class="sr-form-item">
              <span class="ft__secondary">{{ i18n.intro || 'Introduction' }}</span>
              <span class="sr-intro-full">{{ detailBook.intro }}</span>
            </label>
            <div class="sr-actions-full sr-section-line">
              <button v-if="detailBook.readUrl" class="b3-button b3-button--text" type="button" @click="openReadOnline(detailBook)">{{ TEXT.readOnline }}</button>
              <button v-if="detailBook.readUrl" class="b3-button b3-button--outline" type="button" :disabled="isLinkInShelf(detailBook) || !!importingState(detailBook, 'link')" @click="addLinkBook(detailBook)">
                {{ importingState(detailBook, 'link') || (isLinkInShelf(detailBook) ? TEXT.inShelf : (i18n.addToShelf || 'Add to Shelf')) }}
              </button>
              <button v-if="hasDownloadUrl(detailBook)" class="b3-button b3-button--outline" type="button" :disabled="isDownloadInShelf(detailBook) || !!importingState(detailBook, 'download')" @click="addDownloadBook(detailBook)">
                {{ importingState(detailBook, 'download') || (isDownloadInShelf(detailBook) ? TEXT.inShelf : (i18n.downloadAddToShelf || 'Download to Shelf')) }}
              </button>
              <button v-if="!detailBook.readUrl" class="b3-button b3-button--text" type="button" @click="openLink(detailBook.bookUrl)">{{ i18n.openLink || TEXT.openLink }}</button>
            </div>
          </div>
        </div>
    </Transition>
    </template>
  </DockShell>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { showMessage } from 'siyuan'
import { t } from '@/i18n'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import { addOnlineBookToShelf, importRemoteBook } from '@/bookshelf/useBookImport'
import { useLicense } from '@/core/license'
import { httpSourceManager, type HttpSourceConfig } from './HttpSources'
import { loadWereadHttpBookDetail, toWereadHttpBook } from '@/weread/agent'
import { createWereadContextFromSource } from '@/weread/context'
import { createPrivateSearchAccess } from '@private-sources'
import DockShell from '@/components/ui/DockShell.vue'

const TEXT = { searchPlaceholder: 'Search books', allSources: 'All sources', manageTitle: 'Source Management', manageDesc: 'Manage built-in and custom sources', edit: 'Edit', remove: 'Delete', editSource: 'Edit Source', addSource: 'Add Custom Source', domains: 'Mirror Domains', domainsPlaceholder: 'One domain per line', currentDomain: 'Current Mirror', account: 'Account', accountPlaceholder: 'Email', password: 'Password', passwordPlaceholder: 'Used to sign in and retrieve search results', siteUrl: 'Site URL', searchUrl: 'Search URL', bookUrlPrefix: 'Book URL Prefix', itemSelector: 'Item Selector', titleSelector: 'Title Selector', authorSelector: 'Author Selector', linkSelector: 'Link Selector', coverSelector: 'Cover Selector', introSelector: 'Introduction Selector', requestPrefix: 'Request Prefix / Proxy', requestPrefixPlaceholder: 'Leave empty or enter a proxy prefix', name: 'Name', extensions: 'Extension Filter', extensionsPlaceholder: 'epub,pdf,mobi,azw3', siteUrlPlaceholder: 'https://example.com', searchUrlPlaceholder: 'https://example.com/search?q={query}', bookUrlPrefixPlaceholder: 'Leave empty to infer automatically', cancel: 'Cancel', save: 'Save', noResults: 'No books found', searching: 'Searching...', inShelf: 'In Shelf', openLink: 'Open Link', readOnline: 'Read Online', detail: 'Book Details', saveError: 'Source name cannot be empty', customError: 'A custom source requires search URL, item, title, and link selectors', saveSuccess: 'Source saved', addError: 'Failed to add', sourceDescCustom: 'Custom selector source', sourceDescAnna: 'Mirror / extension / request prefix', sourceDescBuiltin: 'Built-in source' } as const
const FORM_DEFAULTS = { id: '', type: 'custom', name: '', url: '', searchUrl: '', requestPrefix: '', extensions: '', domainsText: '', currentDomain: '', authEmail: '', authPassword: '', bookUrlPrefix: '', itemSelector: '', titleSelector: '', authorSelector: '', linkSelector: '', coverSelector: '', introSelector: '' }
const field = (key: keyof typeof FORM_DEFAULTS, label: string, placeholder = '') => ({ key, label, placeholder })
const baseFields = [field('name', TEXT.name), field('requestPrefix', TEXT.requestPrefix, TEXT.requestPrefixPlaceholder), field('extensions', TEXT.extensions, TEXT.extensionsPlaceholder)] as const
const customFields = [field('url', TEXT.siteUrl, TEXT.siteUrlPlaceholder), field('searchUrl', TEXT.searchUrl, TEXT.searchUrlPlaceholder), field('bookUrlPrefix', TEXT.bookUrlPrefix, TEXT.bookUrlPrefixPlaceholder)] as const
const selectorFields = [['itemSelector', 'item', TEXT.itemSelector, '.book-item'], ['titleSelector', 'title', TEXT.titleSelector, '.title'], ['authorSelector', 'author', TEXT.authorSelector, '.author'], ['linkSelector', 'link', TEXT.linkSelector, 'a'], ['coverSelector', 'cover', TEXT.coverSelector, 'img'], ['introSelector', 'intro', TEXT.introSelector, '.intro']] as const
const builtinTypeSet = new Set(['gutenberg', 'standardebooks'])
const props = defineProps<{ i18n: any }>()
const i18n = computed(() => props.i18n || {})
Object.assign(TEXT, {
  searchPlaceholder: i18n.value.searchPlaceholder || 'Search books', allSources: i18n.value.allSources || 'All Providers', manageTitle: i18n.value.searchSourcesTitle || 'Source Management', manageDesc: i18n.value.searchSourcesDesc || 'Manage built-in and custom sources',
  edit: i18n.value.edit || 'Edit', remove: i18n.value.delete || 'Delete', editSource: i18n.value.sourceEdit || 'Edit Source', addSource: i18n.value.sourceAddCustom || 'Add Custom Source', domains: i18n.value.sourceDomains || 'Mirror Domains', currentDomain: i18n.value.sourceCurrentDomain || 'Current Mirror', account: i18n.value.sourceAccount || 'Account', password: i18n.value.sourcePassword || 'Password', siteUrl: i18n.value.sourceSiteUrl || 'Site URL', searchUrl: i18n.value.sourceSearchUrl || 'Search URL', bookUrlPrefix: i18n.value.sourceBookUrlPrefix || 'Book URL Prefix', requestPrefix: i18n.value.sourceRequestPrefix || 'Request Prefix / Proxy', name: i18n.value.sourceName || 'Name', extensions: i18n.value.sourceExtensions || 'Extension Filter', cancel: i18n.value.cancel || 'Cancel', save: i18n.value.save || 'Save', noResults: i18n.value.noResults || 'No results found', searching: i18n.value.searching || 'Searching...', inShelf: i18n.value.inShelf || 'In Shelf', openLink: i18n.value.openLink || 'Open Link', readOnline: i18n.value.readOnline || 'Read Online', detail: i18n.value.viewDetail || 'Book Details', sourceDescCustom: i18n.value.sourceCustomDesc || 'Custom selector source', sourceDescAnna: i18n.value.sourceAnnaDesc || 'Mirror / extension / request prefix', sourceDescBuiltin: i18n.value.sourceBuiltinDesc || 'Built-in source'
})
const { can, showUpgrade } = useLicense(i18n.value)
const keyword = ref(''), selectedSource = ref(''), showSourceMenu = ref(false), showManagePanel = ref(false), searching = ref(false), results = ref<any[]>([]), allSources = ref<HttpSourceConfig[]>([]), detailBook = ref<any>(null), editingSource = ref<HttpSourceConfig | null>(null), shelfBooks = ref(new Set<string>()), failedCovers = new Set<string>(), importing = ref<Record<string, string>>({}), form = reactive({ ...FORM_DEFAULTS })
const enabledSources = computed(() => allSources.value.filter(source => source.enabled))
const privateSearchAccess = createPrivateSearchAccess({ reload: () => loadHttpSources() })
const visibleSources = computed(() => allSources.value.filter(source => privateSearchAccess.isSourceVisible(source)))
const visibleEnabledSources = computed(() => enabledSources.value.filter(source => privateSearchAccess.isSourceVisible(source)))
const detailTags = computed(() => detailBook.value?.kind?.split(/[，,\/]/).map((item: string) => item.trim()).filter(Boolean) || [])
const formNeedsDomains = computed(() => form.type === 'anna' || !!editingSource.value?.domains?.length)
const formNeedsAuth = computed(() => !!editingSource.value?.requiresAuth || !!editingSource.value?.auth)
const selectedSourceName = computed(() => !selectedSource.value ? i18n.value.allSources || TEXT.allSources : allSources.value.find(source => source.id === selectedSource.value)?.name || '')
const toolbarMenuAction = computed(() => ({ id: 'source', icon: '#lucide-sliders-horizontal', label: selectedSourceName.value }))
const toolbarActions = computed(() => [{ id: 'manage', icon: '#lucide-settings-2', label: TEXT.manageTitle }])
const detailStats = computed(() => {
  const s = detailBook.value?.privateData?.stats, i = i18n.value
  return s ? [s.progress && `${i.sortByProgress || '进度'} ${s.progress}%`, s.chapters && `${i.toc || '目录'} ${s.chapters}`, s.marks && `${i.wereadMyHighlights || '我的划线'} ${s.marks}`, s.bookmarks && `${i.bookmark || '书签'} ${s.bookmarks}`, s.bestMarks && `${i.wereadPopularHighlights || '热门划线'} ${s.bestMarks}`, s.reviews && `${i.wereadTabReviews || '想法'} ${s.reviews}`].filter(Boolean) : []
})

const normalizeExtensions = (value: string) => Array.from(new Set(value.split(/[,，\s]+/).map(item => item.trim().toLowerCase()).filter(Boolean)))
const sourceDesc = (source: HttpSourceConfig) => isWebSource(source) ? (i18n.value.webSource || '网页书源') : source.type === 'custom' ? TEXT.sourceDescCustom : source.domains?.length ? TEXT.sourceDescAnna : TEXT.sourceDescBuiltin
const shouldShowCover = (book: any) => book.coverUrl && !failedCovers.has(book.coverUrl)
const handleCoverError = (book: any) => failedCovers.add(book.coverUrl)
const onDetailCoverError = (event: Event) => ((event.target as HTMLImageElement).src = '/icons/book-placeholder.svg')
const linkShelfKeys = (book: any) => Array.from(new Set([book.readUrl, book.bookUrl].filter(Boolean)))
const linkShelfKey = (book: any) => linkShelfKeys(book)[0] || ''
const downloadShelfKeys = (book: any) => Array.from(new Set([book.downloadUrl, book.bookUrl].filter(Boolean)))
const isLinkInShelf = (book: any) => linkShelfKeys(book).some(key => shelfBooks.value.has(key))
const isDownloadInShelf = (book: any) => downloadShelfKeys(book).some(key => shelfBooks.value.has(key))
const importingState = (book: any, mode: string) => importing.value[`${mode}:${book.bookUrl || book.name}`] || ''
const setImportingState = (book: any, mode: string, value = '') => {
  const key = `${mode}:${book.bookUrl || book.name}`
  importing.value = value ? { ...importing.value, [key]: value } : Object.fromEntries(Object.entries(importing.value).filter(([item]) => item !== key))
}
const hasDownloadUrl = (book: any) => book.canDownload || (book.downloadUrl || book.bookUrl)?.match(/^https?:\/\/.+\.(epub|pdf|mobi|azw3)(\?|$)/i)
const tagStyle = (tag: string) => {
  let hash = 0
  for (let i = 0; i < tag.length; i++) hash = tag.charCodeAt(i) + ((hash << 5) - hash)
  const hue = Math.abs(hash) % 360
  return {
    '--bs-tag-bg': `hsla(${hue}, 72%, 93%, .95)`,
    '--bs-tag-color': `hsl(${hue}, 38%, 32%)`,
    '--bs-tag-border': `hsla(${hue}, 32%, 55%, .24)`,
  }
}
const searchTags = (book: any) => [
  book.extension ? { text: book.extension, class: 'bs-tag--type' } : null,
  book.sourceName ? { text: book.sourceName, class: 'bs-tag--state bs-tag--reading' } : null,
  book.language ? { text: book.language, style: tagStyle(book.language) } : null,
  book.year ? { text: book.year, style: tagStyle(book.year) } : null,
].filter(Boolean) as Array<{ text: string; class?: string; style?: Record<string, string> }>
const placeholderCover = (book: any) => {
  const kind = String(book.extension || 'book').toLowerCase()
  const themes: Record<string, string[]> = {
    pdf: ['#ffd6d6', '#f19999', '#bf4747'],
    epub: ['#d8ebff', '#8ec0f2', '#3d79b7'],
    mobi: ['#ffe0bc', '#efb26d', '#b97629'],
    azw3: ['#e1d7ff', '#ab97eb', '#6550b9'],
    txt: ['#dcefdc', '#91c391', '#4b8556'],
    book: ['#dfe6f0', '#9eb0c8', '#5e7088'],
  }
  const [bg, accent, ink] = themes[kind] || themes.book
  const art = kind === 'pdf'
    ? `<rect x="30" y="42" width="40" height="10" rx="5" fill="${ink}" fill-opacity=".16"/><rect x="30" y="58" width="50" height="10" rx="5" fill="${ink}" fill-opacity=".1"/><rect x="30" y="80" width="34" height="34" rx="8" fill="${ink}" fill-opacity=".08"/><text x="47" y="101" text-anchor="middle" font-size="12" font-family="Arial, sans-serif" font-weight="700" fill="${ink}" fill-opacity=".7">PDF</text>`
    : `<rect x="30" y="42" width="46" height="10" rx="5" fill="${accent}" fill-opacity=".28"/><rect x="30" y="58" width="54" height="10" rx="5" fill="${accent}" fill-opacity=".18"/><rect x="30" y="80" width="40" height="40" rx="${kind === 'txt' ? 6 : 20}" fill="${accent}" fill-opacity=".12"/><rect x="42" y="92" width="16" height="16" rx="${kind === 'txt' ? 2 : 8}" fill="${accent}" fill-opacity=".22"/>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 180"><rect width="120" height="180" fill="${bg}"/><circle cx="94" cy="24" r="22" fill="${accent}" fill-opacity=".12"/><rect x="22" y="28" width="74" height="92" rx="16" fill="#fff" fill-opacity=".68"/>${art}<rect x="22" y="138" width="68" height="6" rx="3" fill="${ink}" fill-opacity=".34"/><rect x="22" y="150" width="52" height="6" rx="3" fill="${ink}" fill-opacity=".24"/><rect x="22" y="162" width="60" height="6" rx="3" fill="${ink}" fill-opacity=".18"/></svg>`)}` 
}
const resetForm = () => Object.assign(form, FORM_DEFAULTS)
const closeOverlays = () => (showSourceMenu.value = false, showManagePanel.value = false)
const toggleSourceMenu = () => (showManagePanel.value = false, showSourceMenu.value = !showSourceMenu.value)
const toggleManagePanel = () => (showSourceMenu.value = false, showManagePanel.value = !showManagePanel.value)
const handleToolbarAction = (id: string) => { if (id === 'source') toggleSourceMenu(); else if (id === 'manage') toggleManagePanel() }
const pickSource = (id: string) => (selectedSource.value = id, showSourceMenu.value = false)
const isWebSource = (source: HttpSourceConfig) => source.type === 'qingtian'
const openWebSource = (source: HttpSourceConfig) => {
  const base = (source.currentDomain || source.url || '').replace(/\/+$/g, '')
  if (!base) return
  window.dispatchEvent(new CustomEvent('sireader:open-online-reader', { detail: { title: source.name || TEXT.readOnline, url: `${base}/online_search` } }))
  closeOverlays()
}
const handleManagePanelClick = (event: MouseEvent) => privateSearchAccess.handleManagePanelClick(event)
const checkInShelf = async (book: any) => {
  await Promise.all([
    ...linkShelfKeys(book).map(key => bookshelfManager.hasBook(key).then(has => has && shelfBooks.value.add(key))),
    ...downloadShelfKeys(book).map(key => bookshelfManager.hasBook(key).then(has => has && shelfBooks.value.add(key))),
  ])
}
const normalizeDetailBook = (book: any) => book?.sourceId === 'weread-agent' ? toWereadHttpBook(book.privateData?.raw || book, { id: book.sourceId, name: book.sourceName, url: book.sourceUrl }) || book : book
const showBook = async (book: any) => {
  detailBook.value = normalizeDetailBook(book)
  if (book?.sourceId === 'weread-agent') detailBook.value = await loadWereadHttpBookDetail(detailBook.value, httpSourceManager.getSource('weread-agent'))
}

const openLink = (url: string) => window.open(props.i18n.name === '思源阅读' ? url.replace('annas-archive.org', 'zh.annas-archive.org') : url, '_blank')
const openReadOnline = (book: any) => {
  if (!book?.readUrl) return
  const context = book.sourceId === 'weread-agent' ? createWereadContextFromSource(book, httpSourceManager.getSource('weread-agent')) : undefined
  window.dispatchEvent(new CustomEvent('sireader:open-online-reader', { detail: { title: book.name || TEXT.readOnline, url: book.readUrl, context } }))
}
const loadHttpSources = async () => {
  await httpSourceManager.init()
  allSources.value = httpSourceManager.getSources()
  if (selectedSource.value && !visibleSources.value.some(source => source.id === selectedSource.value)) selectedSource.value = ''
}
const toggleSource = async (id: string) => (await httpSourceManager.toggleSource(id), loadHttpSources())
const assignFormFromSource = (source: HttpSourceConfig) => Object.assign(form, { ...FORM_DEFAULTS, id: source.id, type: source.type, name: source.name || '', url: source.url || '', searchUrl: source.searchUrl || '', requestPrefix: source.requestPrefix || '', extensions: (source.filters?.extensions || []).join(','), domainsText: (source.domains || []).join('\n'), currentDomain: source.currentDomain || '', authEmail: source.auth?.email || '', authPassword: source.auth?.password || '', bookUrlPrefix: source.bookUrlPrefix || '', ...Object.fromEntries(selectorFields.map(([key, sourceKey]) => [key, source.selectors?.[sourceKey] || ''])) })
const startEditSource = (source: HttpSourceConfig) => (editingSource.value = source, assignFormFromSource(source))
const startAddCustom = () => (editingSource.value = { id: '', type: 'custom', name: '', enabled: true }, resetForm())
const cancelEditSource = () => (editingSource.value = null, resetForm())

const saveSource = async () => {
  if (!form.name.trim()) return showMessage(TEXT.saveError, 2000, 'error')
  const filters = { extensions: normalizeExtensions(form.extensions) }
  if (form.type === 'custom') {
    if (!form.searchUrl.trim() || !form.itemSelector.trim() || !form.titleSelector.trim() || !form.linkSelector.trim()) return showMessage(TEXT.customError, 3000, 'error')
    const payload = { name: form.name.trim(), enabled: true, url: form.url.trim(), searchUrl: form.searchUrl.trim(), requestPrefix: form.requestPrefix.trim(), filters, bookUrlPrefix: form.bookUrlPrefix.trim(), selectors: Object.fromEntries(selectorFields.map(([key, sourceKey]) => [sourceKey, form[key].trim()])) }
    if (form.id) await httpSourceManager.updateSource(form.id, payload)
    else await httpSourceManager.addCustomSource(payload)
  } else {
    await httpSourceManager.updateSource(form.id, { name: form.name.trim(), url: form.url.trim(), requestPrefix: form.requestPrefix.trim(), filters, domains: formNeedsDomains.value ? form.domainsText.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : undefined, currentDomain: formNeedsDomains.value ? form.currentDomain.trim() : undefined, auth: formNeedsAuth.value ? { email: form.authEmail.trim(), password: form.authPassword, cookies: '', userId: '', userKey: '' } : undefined })
  }
  await loadHttpSources()
  showMessage(TEXT.saveSuccess, 1500, 'info')
  cancelEditSource()
}

const removeCustomSource = async (id: string) => {
  await httpSourceManager.removeSource(id)
  await loadHttpSources()
  if (form.id === id) cancelEditSource()
}
const search = async () => {
  if (!keyword.value.trim()) return
  if (!can.value('book-search')) return showUpgrade('book-search')
  searching.value = true
  results.value = []
  try {
    await httpSourceManager.init()
    results.value = selectedSource.value
      ? await httpSourceManager.search(keyword.value, selectedSource.value)
      : (await Promise.all(visibleEnabledSources.value.map(source => httpSourceManager.search(keyword.value, source.id)))).flat()
    await Promise.all(results.value.map(checkInShelf))
  } catch (error: any) {
    showMessage(`${props.i18n?.searchFailed || '搜索失败'}: ${error.message}`, 3000, 'error')
  } finally {
    searching.value = false
  }
}
const addLinkBook = async (book: any) => {
  try {
    setImportingState(book, 'link', props.i18n?.adding || '添加中...')
    await httpSourceManager.init()
    await addOnlineBookToShelf(httpSourceManager.getOnlineBookInfo(book))
    shelfBooks.value.add(linkShelfKey(book))
    showMessage(t('bookLinkAddedToShelf', '《{title}》链接已添加到书架', { title: book.name }, props.i18n), 2000, 'info')
  } catch (error: any) {
    showMessage(error.message || TEXT.addError, 3000, 'error')
  } finally {
    setImportingState(book, 'link')
  }
}
const addDownloadBook = async (book: any) => {
  try {
    setImportingState(book, 'download', props.i18n?.downloadingEllipsis || '下载中...')
    await httpSourceManager.init()
    const plan = await httpSourceManager.getDownloadPlan(book, message => setImportingState(book, 'download', message))
    await importRemoteBook({ ...plan, onProgress: message => setImportingState(book, 'download', message) })
    downloadShelfKeys(book).forEach(key => shelfBooks.value.add(key))
    shelfBooks.value.add(plan.url)
    showMessage(t('bookAddedToShelf', '《{title}》已添加到书架', { title: book.name }, props.i18n), 2000, 'info')
  } catch (error: any) {
    showMessage(error.message || TEXT.addError, 3000, 'error')
  } finally {
    setImportingState(book, 'download')
  }
}

onMounted(() => {
  loadHttpSources()
  window.addEventListener('http-sources-updated', loadHttpSources)
})
onUnmounted(() => {
  window.removeEventListener('http-sources-updated', loadHttpSources)
})
</script>

<style scoped lang="scss">
.sr-manage-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0}
.sr-manage-info{min-width:0;div{font-size:12px;font-weight:500}small{display:block;font-size:11px;opacity:.6;margin-top:2px}}
.sr-manage-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}
.sr-field{display:flex;flex-direction:column;gap:4px;min-width:0;label{font-size:12px;color:var(--b3-theme-on-surface-variant)}input,textarea,select{width:100%;min-width:0;box-sizing:border-box}}
.sr-text-btn{padding:3px 6px;border:none;background:transparent;border-radius:var(--b3-border-radius,4px);font-size:12px;color:var(--b3-theme-on-surface);cursor:pointer;&:hover{background:var(--b3-list-hover)}&.danger{color:var(--b3-theme-error)}}
.bs-row__cover{box-shadow:inset 0 0 0 1px var(--b3-border-color)}
.sr-status,.sr-placeholder{padding:24px;text-align:center;font-size:12px;color:var(--b3-theme-on-surface-variant);opacity:.65}
.sr-detail-summary{display:flex;align-items:flex-start;gap:12px;min-width:0}
.sr-panel-cover{flex:0 0 112px;object-fit:cover}
.sr-detail-main{flex:1;min-width:0;h2{font-size:15px;font-weight:600;line-height:1.3;margin:0 0 4px;overflow-wrap:anywhere}.sr-meta{font-size:12px;color:var(--b3-theme-on-surface-variant);margin:0 0 8px;overflow-wrap:anywhere}}
.sr-intro-full{line-height:1.5;color:var(--b3-theme-on-surface-variant);font-size:12px;overflow-wrap:anywhere}
.sr-actions-full{display:flex;flex-direction:column;gap:6px;min-width:0;button{width:100%;min-width:0}}
@media (max-width:420px){.sr-detail-summary{flex-direction:column}.sr-panel-cover{margin:0 auto}}
</style>
