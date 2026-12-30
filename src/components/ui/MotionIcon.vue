<template>
  <component
    :is="resolved"
    v-if="resolved"
    class="sr-motion-icon"
    :class="{ 'is-solid': solid }"
    :size="size"
    :stroke-width="strokeWidth"
    :solid="solid"
    :animated="animated"
    :auto-animated="autoAnimated"
    :play="play"
  />
  <svg v-else aria-hidden="true">
    <use :xlink:href="fallbackHref" />
  </svg>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue'
import { AppWindow } from 'pulsoicon-vue/icons/app-window'
import { ArrowLeft } from 'pulsoicon-vue/icons/arrow-left'
import { ArrowUp } from 'pulsoicon-vue/icons/arrow-up'
import { BookOpenText } from 'pulsoicon-vue/icons/book-open-text'
import { BookPlus } from 'pulsoicon-vue/icons/book-plus'
import { BookSearch } from 'pulsoicon-vue/icons/book-search'
import { Bookmark } from 'pulsoicon-vue/icons/bookmark'
import { BookmarkPlus } from 'pulsoicon-vue/icons/bookmark-plus'
import { Check } from 'pulsoicon-vue/icons/check'
import { CheckCheck } from 'pulsoicon-vue/icons/check-check'
import { ChevronDown } from 'pulsoicon-vue/icons/chevron-down'
import { ChevronLeft } from 'pulsoicon-vue/icons/chevron-left'
import { ChevronRight } from 'pulsoicon-vue/icons/chevron-right'
import { ChevronUp } from 'pulsoicon-vue/icons/chevron-up'
import { Clock } from 'pulsoicon-vue/icons/clock'
import { Columns2 } from 'pulsoicon-vue/icons/columns-2'
import { Columns3 } from 'pulsoicon-vue/icons/columns-3'
import { Copy } from 'pulsoicon-vue/icons/copy'
import { Dices } from 'pulsoicon-vue/icons/dices'
import { Download } from 'pulsoicon-vue/icons/download'
import { ExternalLink } from 'pulsoicon-vue/icons/external-link'
import { Eye } from 'pulsoicon-vue/icons/eye'
import { EyeOff } from 'pulsoicon-vue/icons/eye-off'
import { FileCheck } from 'pulsoicon-vue/icons/file-check'
import { FileText } from 'pulsoicon-vue/icons/file-text'
import { Folder } from 'pulsoicon-vue/icons/folder'
import { FolderInput } from 'pulsoicon-vue/icons/folder-input'
import { FolderOpen } from 'pulsoicon-vue/icons/folder-open'
import { Globe } from 'pulsoicon-vue/icons/globe'
import { HardDrive } from 'pulsoicon-vue/icons/hard-drive'
import { Highlighter } from 'pulsoicon-vue/icons/highlighter'
import { Inbox } from 'pulsoicon-vue/icons/inbox'
import { Info } from 'pulsoicon-vue/icons/info'
import { Languages } from 'pulsoicon-vue/icons/languages'
import { LayoutGrid } from 'pulsoicon-vue/icons/layout-grid'
import { Library } from 'pulsoicon-vue/icons/library'
import { LibraryBig } from 'pulsoicon-vue/icons/library-big'
import { Link } from 'pulsoicon-vue/icons/link'
import { List } from 'pulsoicon-vue/icons/list'
import { ListChecks } from 'pulsoicon-vue/icons/list-checks'
import { ListTree } from 'pulsoicon-vue/icons/list-tree'
import { Mail } from 'pulsoicon-vue/icons/mail'
import { MailOpen } from 'pulsoicon-vue/icons/mail-open'
import { Maximize2 } from 'pulsoicon-vue/icons/maximize-2'
import { Minimize2 } from 'pulsoicon-vue/icons/minimize-2'
import { NotebookPen } from 'pulsoicon-vue/icons/notebook-pen'
import { PanelRight } from 'pulsoicon-vue/icons/panel-right'
import { PanelsTopLeft } from 'pulsoicon-vue/icons/panels-top-left'
import { Pause } from 'pulsoicon-vue/icons/pause'
import { Pencil } from 'pulsoicon-vue/icons/pencil'
import { Play } from 'pulsoicon-vue/icons/play'
import { Plus } from 'pulsoicon-vue/icons/plus'
import { RefreshCw } from 'pulsoicon-vue/icons/refresh-cw'
import { Rows3 } from 'pulsoicon-vue/icons/rows-3'
import { Rss } from 'pulsoicon-vue/icons/rss'
import { ScrollText } from 'pulsoicon-vue/icons/scroll-text'
import { Search } from 'pulsoicon-vue/icons/search'
import { Send } from 'pulsoicon-vue/icons/send'
import { Settings } from 'pulsoicon-vue/icons/settings'
import { Settings2 } from 'pulsoicon-vue/icons/settings-2'
import { SlidersHorizontal } from 'pulsoicon-vue/icons/sliders-horizontal'
import { Sparkles } from 'pulsoicon-vue/icons/sparkles'
import { Square } from 'pulsoicon-vue/icons/square'
import { SquareCheck } from 'pulsoicon-vue/icons/square-check'
import { SquarePen } from 'pulsoicon-vue/icons/square-pen'
import { Star } from 'pulsoicon-vue/icons/star'
import { Sun } from 'pulsoicon-vue/icons/sun'
import { Tag } from 'pulsoicon-vue/icons/tag'
import { Target } from 'pulsoicon-vue/icons/target'
import { Trash } from 'pulsoicon-vue/icons/trash'
import { Volume2 } from 'pulsoicon-vue/icons/volume-2'
import { X } from 'pulsoicon-vue/icons/x'
import { Zap } from 'pulsoicon-vue/icons/zap'

const ICON_MAP: Record<string, Component> = {
  'app-window': AppWindow,
  'arrow-left': ArrowLeft,
  'arrow-up': ArrowUp,
  'book-open-text': BookOpenText,
  'book-plus': BookPlus,
  'book-search': BookSearch,
  'bookmark': Bookmark,
  'bookmark-plus': BookmarkPlus,
  'check': Check,
  'check-check': CheckCheck,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'clock': Clock,
  'columns-2': Columns2,
  'columns-3': Columns3,
  'copy': Copy,
  'dices': Dices,
  'download': Download,
  'external-link': ExternalLink,
  'eye': Eye,
  'eye-off': EyeOff,
  'file-check': FileCheck,
  'file-text': FileText,
  'folder': Folder,
  'folder-input': FolderInput,
  'folder-open': FolderOpen,
  'globe': Globe,
  'hard-drive': HardDrive,
  'highlighter': Highlighter,
  'inbox': Inbox,
  'info': Info,
  'languages': Languages,
  'layout-grid': LayoutGrid,
  'library': Library,
  'library-big': LibraryBig,
  'link': Link,
  'list': List,
  'list-checks': ListChecks,
  'list-tree': ListTree,
  'mail': Mail,
  'mail-open': MailOpen,
  'maximize-2': Maximize2,
  'minimize-2': Minimize2,
  'notebook-pen': NotebookPen,
  'panel-right': PanelRight,
  'panels-top-left': PanelsTopLeft,
  'pause': Pause,
  'pencil': Pencil,
  'play': Play,
  'plus': Plus,
  'refresh-cw': RefreshCw,
  'rows-3': Rows3,
  'rss': Rss,
  'scroll-text': ScrollText,
  'search': Search,
  'send': Send,
  'settings': Settings,
  'settings-2': Settings2,
  'sliders-horizontal': SlidersHorizontal,
  'sparkles': Sparkles,
  'square': Square,
  'square-check': SquareCheck,
  'square-pen': SquarePen,
  'star': Star,
  'sun': Sun,
  'tag': Tag,
  'target': Target,
  'trash': Trash,
  'volume-2': Volume2,
  'x': X,
  'zap': Zap,
}

const props = withDefaults(defineProps<{
  icon: string
  size?: number | string
  strokeWidth?: number | string
  solid?: boolean
  animated?: boolean
  autoAnimated?: boolean
  play?: boolean
}>(), {
  size: 16,
  strokeWidth: 2,
  solid: false,
  animated: true,
  autoAnimated: true,
  play: undefined,
})

const normalizedKey = computed(() => {
  const raw = (props.icon || '').replace(/^#/, '')
  return raw.startsWith('lucide-') ? raw.slice(7) : raw
})

const resolved = computed(() => ICON_MAP[normalizedKey.value] || null)
const fallbackHref = computed(() => props.icon.startsWith('#') ? props.icon : `#${props.icon}`)
</script>

<style>
svg.sr-motion-icon:not(.is-solid),
svg.sr-motion-icon:not(.is-solid) path,
svg.sr-motion-icon:not(.is-solid) rect,
svg.sr-motion-icon:not(.is-solid) circle,
svg.sr-motion-icon:not(.is-solid) line,
svg.sr-motion-icon:not(.is-solid) polyline,
svg.sr-motion-icon:not(.is-solid) polygon {
  fill: none !important;
}
</style>
