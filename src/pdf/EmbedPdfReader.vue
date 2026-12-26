<template>
  <div class="embed-pdf-reader">
    <div ref="host" class="embed-pdf-reader__host" :class="{ 'hide-pdf-toolbar': toolbarHidden, 'tts-reading': ttsPlaying, 'hover-dict-selecting': hoverDictSelecting }"
      @pointermove.capture="rememberPointer" @pointerleave="clearHover" @pointerdown="clearHover"></div>
    <div v-if="status" class="embed-pdf-reader__status">{{ status }}</div>
    <input ref="pdfImport" type="file" hidden @change="importPdfData">
    <Teleport to="body">
      <div ref="noteTooltip" class="embed-pdf-reader__note" role="tooltip"></div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { showMessage } from 'siyuan'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import { diagnosticLog } from '@/core/diagnostics'
import { createLatestSaver, deleteEmbedPdfAnnotation, readEmbedPdfProgress, trackPending, upsertEmbedPdfAnnotation } from '@/core/storage'
import { showTooltip } from '@/marks/MarkManager'
import { hoverDictController, normalizeHoverWord } from '@/dict/hover'
import { buildEmbedPdfLook, initEmbedPdfViewer, installPdfInstantScrollHook, legacyPdfDraft, makePdfSelectionMark, pdfAnnotationColor, pdfAnnotationRecord, pdfAnnotationSubtype, pdfAnnotationTransfer, pdfBox, watchHostTheme } from './actions'
import { createPdfAnnotationHydrator } from './pdfAnnotationHydrator'
import { PRESET_THEMES, settingsManager, type ReaderSettings, type ReadTheme } from '@/composables/useSetting'
import { usePdfReflow } from './usePdfReflow'
import { createPdfTTSSource, getTTSController } from '@/tts/TTSPlayer'
import { pdfQuickSendCommandId, pdfViewerCommand } from '@/utils/keyboard'
import { handlePdfFlashcardSelect, openPdfFlashcardEditor } from './pdfFlashcard'
import { PDF_FEATURES, QUICK_SEND_KINDS, buildEmbedPdfConfig, quickSendSlot } from './pdfCommands'

installPdfInstantScrollHook()

const props = defineProps<{ source: File | string | null; settings?: ReaderSettings; theme?: string; customTheme?: ReadTheme; bookUrl?: string; storageKey?: string; storageAliases?: string[]; i18n?: any; onAnnotationPersisted?: (event: any) => void }>()
const emit = defineEmits<{ ready: [viewer: any, context: { documentId: string; bookUrl: string; storageKey: string }]; 'annotations-ready': []; error: [message: string]; 'read-only': [value: boolean]; detached: [] }>()
const host = ref<HTMLElement>()
const status = ref('')
const failLoad = (e: any) => emit('error', status.value = e?.message || 'PDF load failed')
const toolbarHidden = ref(!!props.settings?.pdfHideToolbar)
watch(() => props.settings?.pdfHideToolbar, v => { toolbarHidden.value = !!v })
const readOnly = ref(false)
// 上游 afterCreate 是整份文档的设置；这里以本地状态为准，避免依赖它自己的激活链路。
const keepTool = ref(!!props.settings?.pdfAnnotationKeepTool)
const pdfImport = ref<HTMLInputElement>()
const ttsController = getTTSController()
const ttsPlaying = computed(() => ttsController.isActive.value && !ttsController.paused.value)
const hoverDictSelecting = ref(false)
const ttsEnabled = computed(() => !!props.settings?.tts?.enabled)
const quickDocs = computed(() => (props.settings?.quickSendDocs || []).filter(doc => doc.id).slice(0, 5))
const appState = () => ({ toolbarHidden: toolbarHidden.value, quickDocs: quickDocs.value, readOnly: readOnly.value, keepTool: keepTool.value, sdtActive: sdtReflow.active.value, ttsEnabled: ttsEnabled.value, ttsPlaying: ttsPlaying.value })
const noteTooltip = ref<HTMLElement>()
let pointer: PointerEvent | undefined
const rememberPointer = (event: PointerEvent) => { pointer = event.pointerType === 'mouse' ? event : undefined }
const clearHover = () => { if (noteTooltip.value) noteTooltip.value.style.display = 'none'; hoverDictController.scheduleHide(120) }
const sourceKey = () => props.storageKey || props.bookUrl || ''
const latestSettings = () => ({ ...props.settings, ...(window as any).__sireader_settings }) as ReaderSettings
const zoom = () => {
  const value = latestSettings().pdfZoomLevel
  return typeof value === 'number' && value > 0 ? { level: value } : { mode: typeof value === 'string' ? value : 'fit-width' }
}
const look = () => buildEmbedPdfLook((props.theme === 'custom' ? props.customTheme : PRESET_THEMES[props.theme || '']) || {})
// 页面纸和图案是位图，EmbedPDF 只换自己的界面：往阅读器的 shadow 里挂一张样式表，
// 用上游同一个 var() 钩子 + !important 压过它渲染时写的内联背景，换页/缩放自动生效。
const pageSheet = typeof CSSStyleSheet === 'undefined' ? null : new CSSStyleSheet()
const paintPages = (retry = 3) => {
  const root = (element as any)?.shadowRoot as ShadowRoot | undefined
  // 自定义元素挂载后 shadow 树可能还没建好，稍等重试几次。
  if (!root) { if (retry > 0) setTimeout(() => paintPages(retry - 1), 80); return }
  if (!pageSheet) return
  pageSheet.replaceSync(`${look().pageCss}\ncanvas,svg{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}`)
  if (!root.adoptedStyleSheets.includes(pageSheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, pageSheet]
}

let element: any
let viewer: any
let documentId = ''
let initialDocumentId = ''
let session: AbortController | undefined
let detachDocument = () => {}
let persistence = Promise.resolve()
let zoomTimer: ReturnType<typeof setTimeout> | undefined
let pendingStagePatch: Partial<ReaderSettings> | null = null
const flushStagePatch = () => {
  clearTimeout(zoomTimer)
  if (!pendingStagePatch) return
  const patch = pendingStagePatch
  pendingStagePatch = null
  if ((window as any).__sireader_settings) Object.assign((window as any).__sireader_settings, patch)
  void settingsManager.patch(patch)
}
const scheduleStagePatch = (patch: Partial<ReaderSettings>) => {
  pendingStagePatch = { ...pendingStagePatch, ...patch }
  clearTimeout(zoomTimer)
  zoomTimer = setTimeout(flushStagePatch, 300)
}
let switching = false
let restoring: number | null = null
let restoreCancelled = false
const restoreTimers = new Set<number>()
// 外部链接（回链/标注跳转）优先于“恢复上次位置”，调用后本次打开不再回拉。
const stopRestore = () => {
  restoreCancelled = true
  restoring = null
  for (const timer of restoreTimers) clearTimeout(timer)
  restoreTimers.clear()
}
// 按需重排：一次只排 3 页（当前页 ±1），滑到窗口边缘再续排并拼进同一个 PDF。

const scoped = (name: string) => viewer?.forDocument(documentId).tryGet(name)
const annotationId = (annotation: any) => annotation.nm || JSON.stringify(annotation.ref)
const metadata = new Map<string, any>()
let embeddedIds = new Set<string>()
const recordOf = (annotation: any, targetDocId = documentId) => {
  const id = annotationId(annotation)
  const record = pdfAnnotationRecord(annotation, viewer.documents.getPageIndex(annotation.ref.page, targetDocId), metadata.get(id))
  if (!record) return null
  const parent = annotation.reply?.to && viewer?.forDocument(targetDocId).tryGet('annotation')?.get(annotation.reply.to)
  if (parent) Object.assign(record, { inReplyToId: annotationId(parent) })
  if (embeddedIds.has(id)) record.flags.push('readOnly')
  return record
}
const selected = () => scoped('annotation')?.selection.getSelected()[0]
const selectedBlockId = () => {
  const item = selected()
  return item ? metadata.get(annotationId(item))?.blockId || '' : ''
}
const noteText = (annotation: any, item: any) => {
  const thread = annotation.comments.getThread(item.ref)
  const root = thread?.root ?? item
  return [metadata.get(annotationId(root))?.note || root.contents, ...(thread?.replies.map((reply: any) => reply.contents) ?? [])]
    .filter(Boolean).join('\n\n').trim()
}
const onFailure = (error: any) => showMessage(error?.message || props.i18n?.pdfOperationFailed || 'PDF operation failed', 3000, 'error')
const flushAnnotations = () => persistence
const executeCommand = (id: string) => {
  const kind = QUICK_SEND_KINDS.find(k => id.startsWith(`sireader:send-${k}:`))
  if (!kind) return viewer?.commands.execute(pdfViewerCommand(id))
  const slot = quickDocs.value.findIndex(doc => pdfQuickSendCommandId(kind, doc.id) === id)
  return viewer?.commands.execute(slot < 0 ? id : quickSendSlot(kind, slot))
}
let copyNextSnapshot = false
const ownsActiveDocument = (id = viewer?.documents.getActiveId()) => !!documentId && id === documentId

const pickPdfData = (accept: string) => {
  if (!pdfImport.value) return
  pdfImport.value.accept = accept
  pdfImport.value.click()
}

async function importPdfData(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0], isLayer = input.accept === '.epdf-layer'
  input.value = ''
  const activeViewer = viewer
  const id = activeViewer?.documents.getActiveId()
  if (!file || !id || readOnly.value) return
  try {
    if (isLayer) {
      const source = props.source
      if (!source || id !== initialDocumentId) return
      const response = typeof source === 'string' ? await fetch(source) : source
      if (response instanceof Response && !response.ok) throw new Error(`HTTP ${response.status}`)
      const baseBytes = await response.arrayBuffer()
      const bytes = await file.arrayBuffer()
      if (viewer === activeViewer && !readOnly.value) await activeViewer.documents.open({ kind: 'layerBytes', baseBytes, layer: { kind: 'artifact', bytes } }, { name: file.name.replace(/\.epdf-layer$/i, '.pdf') })
    } else {
      const transfer = await pdfAnnotationTransfer()
      const bundle = await transfer.parse(await file.text())
      if (viewer === activeViewer && !readOnly.value) {
        const { dropped } = await activeViewer.forDocument(id).get('annotation').import(bundle)
        if (dropped.length) showMessage((props.i18n?.pdfAnnotationImportSkipped || 'Skipped annotation fields or entries: {count}').replace('{count}', String(dropped.length)))
      }
    }
  } catch (error) { onFailure(error) }
}

function queueSave(work: () => Promise<void>) {
  persistence = persistence.catch(() => {}).then(work)
  void trackPending(persistence).catch(onFailure)
}

async function selectionMark() {
  const selection = scoped('selection')
  const text = await selection?.readText()
  if (!text) return null
  const pages = selection.listSelectedPages()
  return makePdfSelectionMark(text, pages.map((page: any) => ({
    pageIndex: viewer.documents.getPageIndex(page, documentId),
    segmentRects: selection.listRects(page).map(({ x, y, width, height }: any) => ({ origin: { x, y }, size: { width, height } })),
  })))
}

const notifyMarks = () => window.dispatchEvent(new CustomEvent('sireader:marks-updated', { detail: { bookUrl: props.bookUrl || '' } }))
async function changeMetadata(annotation: any, updates: any) {
  const record = recordOf(annotation)
  if (!record) return
  record.custom = { ...record.custom, ...updates }
  metadata.set(record.id, record.custom)
  const key = sourceKey()
  if (key) {
    queueSave(async () => {
      await upsertEmbedPdfAnnotation(key, { annotation: record })
    })
    await persistence
  }
  notifyMarks()
}

// 标注上挂的链接如果指向思源块（siyuan://blocks/<id> 或裸块 id），就当成本地绑定，卡片可打开块、悬停预览。
const blockIdOf = (target: any) => /^(?:siyuan:\/\/blocks\/)?(\d{14}-[0-9a-z]{7})$/i.exec(String(target?.uri || '').trim())?.[1]
// 重排模式下侧边栏标注始终读取原书（initialDocumentId），确保原书全部标注（含扫描版框选/全书批注）持续可见。
const marksDocId = () => (sdtReflow.isReflowDoc() && initialDocumentId) ? initialDocumentId : documentId
const marksAnnotation = () => viewer?.forDocument(marksDocId()).tryGet('annotation')
const nativeMarks = () => {
  if (!ownsActiveDocument()) return []
  const targetDocId = marksDocId()
  return hydrator.mergeList((marksAnnotation()?.list() || []).map((item: any) => recordOf(item, targetDocId)).filter(Boolean))
}
const annotationById = (id: string) => marksAnnotation()?.list().find((item: any) => annotationId(item) === id)
const hydrator = createPdfAnnotationHydrator({
  annotationId,
  getAnnotationById: annotationById,
  getPages: () => viewer.documents.listPages(documentId),
  downloadBytes: signal => viewer.documents.download(documentId, { signal }),
  metadata,
  persist: async work => { queueSave(work); await persistence },
  onNotify: () => { notifyMarks(); emit('annotations-ready') },
})
const revealTarget = (pageIndex: number, rawRect?: any) => {
  const rect = rawRect && pdfBox(rawRect)
  // 书签只有 1×1 占位矩形，reveal 会顺手改缩放；那种情况只滚到页，保持当前比例。
  if (rect && rect.width > 2 && rect.height > 2) scoped('stage')?.reveal(pageIndex, { rect, align: { x: 'center', y: 0.3 } })
  else scoped('stage')?.goToPage(pageIndex, { behavior: 'instant' })
}
const annotationActions = {
  list: nativeMarks,
  get: (id: string) => {
    const item = annotationById(id)
    return item ? recordOf(item, marksDocId()) : hydrator.getPending(id)
  },
  select: (id: string) => {
    if (sdtReflow.isReflowDoc()) return
    const annotation = annotationById(id)
    if (annotation) scoped('annotation').selection.select([annotation.ref])
  },
  // 回链定位：选中标注并把它的矩形滚到视口偏上位置，避免只翻到页首、内容落在下三分之一。
  focus: (id: string): boolean => {
    const annotation = annotationById(id)
    if (annotation) {
      const pageIndex = viewer.documents.getPageIndex(annotation.ref.page, marksDocId())
      if (sdtReflow.isReflowDoc()) { void sdtReflow.jumpToSourcePage(pageIndex, id); return true }
      scoped('annotation')?.selection.select([annotation.ref])
      revealTarget(pageIndex, annotation.rect)
      return true
    }
    const pending = hydrator.getPending(id)
    if (!pending) return false
    const pageIndex = Number(pending.pageIndex) || 0
    hydrator.prioritize(pageIndex)
    if (sdtReflow.isReflowDoc()) { void sdtReflow.jumpToSourcePage(pageIndex, id); return true }
    revealTarget(pageIndex, pending.rect)
    return true
  },
  async update(id: string, updates: any) {
    if (readOnly.value) return
    const annotation = annotationById(id)
    if (!annotation) return void await hydrator.updatePending(id, updates, sourceKey())
    const previous = metadata.get(id)
    if (updates.custom) metadata.set(id, { ...previous, ...updates.custom })
    const subtype = pdfAnnotationSubtype(updates.type)
    const color = pdfAnnotationColor(updates.color)
    const patch = Object.fromEntries(Object.entries({
      contents: updates.contents, color,
      opacity: updates.color === 'transparent' ? 0 : color && annotation.opacity === 0 ? 1 : undefined,
      subtype: subtype !== annotation.subtype ? subtype : undefined,
    }).filter(([, value]) => value !== undefined))
    if (!Object.keys(patch).length) {
      if (updates.custom) await changeMetadata(annotation, updates.custom)
      return
    }
    try {
      await marksAnnotation().update(annotation.ref, patch)
      if (sdtReflow.isReflowDoc()) {
        await sdtReflow.mirrorFromSource('update', id, patch)
        const key = sourceKey()
        const updated = annotationById(id)
        const updatedRecord = updated && recordOf(updated, marksDocId())
        if (key && updatedRecord) await upsertEmbedPdfAnnotation(key, { annotation: updatedRecord })
        notifyMarks()
      }
    }
    catch (error) { metadata.set(id, previous); throw error }
  },
  async delete(id: string) {
    if (readOnly.value) return
    const annotation = annotationById(id)
    if (!annotation) return void await hydrator.deletePending(id, sourceKey())
    await marksAnnotation().delete(annotation.ref)
    if (sdtReflow.isReflowDoc()) {
      await sdtReflow.mirrorFromSource('delete', id)
      const key = sourceKey()
      if (key) await deleteEmbedPdfAnnotation(key, id)
      notifyMarks()
    }
  },
  async create(record: any) {
    if (readOnly.value) return
    if (record.custom) metadata.set(record.id, record.custom)
    await marksAnnotation().create(record.pageIndex, legacyPdfDraft(record))
  },
}

async function attachDocument(id: string, signal: AbortSignal, targetPage?: number) {
  detachDocument()
  documentId = id
  const docController = new AbortController()
  const onParentAbort = () => docController.abort()
  if (signal.aborted) docController.abort()
  else signal.addEventListener('abort', onParentAbort, { once: true })
  const docSignal = docController.signal
  const isReflow = sdtReflow.isReflowDoc(id)
  if (!isReflow) {
    metadata.clear()
    hydrator.reset()
    embeddedIds = new Set()
  }
  const stage = scoped('stage')
  const annotation = scoped('annotation')
  const render = scoped('render')
  const bookUrl = props.bookUrl || ''
  const key = sourceKey()
  const storageAliases = [...new Set([...(props.storageAliases || []), bookUrl])].filter(a => a && a !== key)
  let nativeIds = new Set<string>()
  const saved = !isReflow && targetPage === undefined && key ? await readEmbedPdfProgress(key, storageAliases) : null
  docSignal.throwIfAborted()
  const pageIndex = targetPage ?? (saved?.pageNumber ? saved.pageNumber - 1 : 0)
  const page = viewer.documents.getPage(pageIndex, id)
  if (page && saved?.pageCoordinates) {
    stage.goToDestination({ kind: 'xyz', page: page.ref, ...saved.pageCoordinates, zoom: null }, { behavior: 'instant' })
  } else stage.goToPage(pageIndex, { behavior: 'instant' })
  // 刚打开时 stage 还没完成布局，上面的跳页可能被首次布局覆盖，恢复的书页要再补一次。
  restoring = targetPage === undefined && !restoreCancelled && pageIndex > 0 ? pageIndex : null
  const applyRestore = (final = false) => {
    if (restoring === null) return
    stage.goToPage(restoring, { behavior: 'instant' })
    if (final || stage.getCurrentPageIndex() === restoring) restoring = null
  }
  if (restoring !== null) {
    for (const delay of [150, 700]) restoreTimers.add(window.setTimeout(() => applyRestore(delay === 700), delay))
  }
  const save = createLatestSaver(async (index: number) => {
    const page = isReflow ? sdtReflow.sourcePageOf(index) + 1 : index + 1
    const count = isReflow ? sdtReflow.totalSourcePages() : stage.getPageCount()
    if (bookUrl && count) {
      await bookshelfManager.updateProgress(bookUrl, Math.round(page / count * 100), page, '#page-' + page, { key, totalPages: count })
    }
  }, 500)
  // 3.x 的注解不再带选区文字（2.x 有 annotation.text）；侧栏和复制模板读 custom.text，创建时补一次刚才的选区。
  const quoteSubtypes = ['highlight', 'underline', 'squiggly', 'strikeout', 'text']
  let quoted = { text: '', at: 0 }
  const captureQuote = () => {
    void Promise.resolve(scoped('selection')?.readText?.()).then((text: any) => {
      const value = String(text || '').trim()
      if (value && value !== quoted.text) quoted = { text: value, at: Date.now() }
    }, () => { })
  }
  // 选区一变就先记下来：顶部「注释」直接画标注时不会再发 onCommitted，只有 onChanged 靠得住。
  const rememberSelection = () => setTimeout(captureQuote, 60)
  const quoteAlive = () => !!quoted.text && Date.now() - quoted.at < 60000
  const recordsByRef = new Map(annotation.list().map((item: any) => [JSON.stringify(item.ref), recordOf(item)]))
  const changed = (type: 'create' | 'update', native: any) => {
    const record = recordOf(native)
    if (record && type === 'create' && !record.custom?.text && quoteAlive() && quoteSubtypes.includes(native.subtype)) {
      metadata.set(record.id, record.custom = { ...record.custom, text: quoted.text })
      quoted = { text: '', at: 0 }
    }
    recordsByRef.set(JSON.stringify(native.ref), record)
    if (!key || !record || nativeIds.has(record.id)) return
    // bookUrl 是这份文档的存储 key（重排时是内存里的 reflow:xxx，不落盘）；
    // 写进笔记的链接要用源书地址 + 源页，所以单独带 linkBookUrl。
    const event = { type, annotation: record, bookUrl, storageKey: key, linkBookUrl: props.bookUrl || bookUrl }
    const role = native.subtype === 'stamp' ? 'appearance' : native.subtype === 'file-attachment' ? 'file' : null
    const resource = role ? annotation.downloadResource(native.ref, role) : Promise.resolve(undefined)
    void resource.catch(onFailure)
    queueSave(async () => {
      if (isReflow) {
        await sdtReflow.syncAnnotationToSource(type, record, native, key, props.onAnnotationPersisted)
      } else {
        const data = await resource
        const ctx = { native, ...(data ? { data } : {}) }
        await upsertEmbedPdfAnnotation(key, { annotation: record, ctx }, () => props.onAnnotationPersisted?.(event))
      }
      notifyMarks()
    })
  }
  let hoveredAnnotationRef: any = null
  const flashcardCtx = { bookUrl: props.bookUrl || '', annotations: annotation, metadata, annotationId, changeMetadata }
  const onPdfContextMenu = (e: MouseEvent) => {
    if (readOnly.value || !hoveredAnnotationRef) return
    const item = annotation.get(hoveredAnnotationRef)
    if (!item || !metadata.get(annotationId(item))?.flashcard) return
    e.preventDefault()
    e.stopPropagation()
    clearHover()
    openPdfFlashcardEditor(item, flashcardCtx, { x: e.clientX, y: e.clientY })
  }
  host.value?.addEventListener('contextmenu', onPdfContextMenu, true)
  const clearHoverSelection = () => {
    if (!hoverDictSelecting.value) return
    hoverDictSelecting.value = false
    scoped('selection')?.clear?.()
  }
  const interactionApi = scoped('interaction')
  const offHoverCursor = hoverDictController.onCursorChange(active => {
    interactionApi?.claimCursor?.('sireader-hover-dict', active ? 'pointer' : null, 999)
  })
  const unregisterHoverDict = interactionApi?.registerHandler?.({
    id: 'sireader-hover-dict',
    priority: 0,
    enabledFor: () => true,
    onPointerDown: () => false,
    onHover: (sample: any) => {
      if (!sample?.page || (sample.pointerType && sample.pointerType !== 'mouse')) {
        hoverDictController.setLastContext(null)
        hoverDictController.scheduleHide(160)
        return
      }
      const pageRef = sample.page.ref
      const point = sample.page.point
      const cx = pointer?.clientX ?? sample.viewport?.x ?? 0
      const cy = pointer?.clientY ?? sample.viewport?.y ?? 0
      const selectionApi = scoped('selection')
      const hasUserSelection = !!selectionApi?.hasSelection?.() && !hoverDictSelecting.value
      hoverDictController.handlePointerMove(
        sample.modifiers || { alt: false, ctrl: false, shift: false, meta: false },
        {
          resolve: async () => {
            if (!selectionApi?.selectWordAt) return null
            if (selectionApi.isLoaded && !selectionApi.isLoaded(pageRef)) {
              await selectionApi.ensureLoaded?.(pageRef).catch(() => {})
            }
            if (selectionApi.isOverText && !selectionApi.isOverText(pageRef, point)) return null
            hoverDictSelecting.value = true
            const ok = selectionApi.selectWordAt(pageRef, point)
            if (!ok) {
              hoverDictSelecting.value = false
              return null
            }
            const word = normalizeHoverWord(String(await selectionApi.readText?.().catch(() => '') || ''))
            if (!word) {
              clearHoverSelection()
              return null
            }
            return { word, anchor: { left: cx - 12, top: cy - 10, right: cx + 12, bottom: cy + 12 } }
          },
          onClear: clearHoverSelection,
        },
        hasUserSelection,
      )
    },
  }, stage?.getLensId ? { source: stage.getLensId() } : undefined)
  const subscriptions = [
    () => host.value?.removeEventListener('contextmenu', onPdfContextMenu, true),
    () => { offHoverCursor(); unregisterHoverDict?.(); clearHoverSelection(); hoverDictController.setLastContext(null); hoverDictController.hide() },
    render.onSnapshotChanged(({ snapshot }: any) => {
      if (!snapshot || !copyNextSnapshot) return
      copyNextSnapshot = false
      void viewer.commands.execute('snapshot:copy').catch(onFailure)
    }),
    scoped('interaction').onToolChanged(({ toolId }: any) => {
      if (toolId !== 'snapshot') copyNextSnapshot = false
    }),
    annotation.onHoverChanged(({ ref }: any) => {
      hoveredAnnotationRef = ref || null
      clearHover()
      if (!ref || !pointer || !noteTooltip.value) return
      const item = annotation.get(ref)
      const text = item && noteText(annotation, item)
      if (!text) return
      noteTooltip.value.textContent = text
      showTooltip(noteTooltip.value, pointer.clientX + 12, pointer.clientY + 12)
    }),
    annotation.onSelectionChanged(({ refs }: any) => {
      if (readOnly.value || !Array.isArray(refs) || refs.length !== 1) return
      handlePdfFlashcardSelect(annotation.get(refs[0]), flashcardCtx, pointer ? { x: pointer.clientX, y: pointer.clientY } : undefined)
    }),
    stage.onPageChanged(() => {
      const currentIdx = stage.getCurrentPageIndex()
      hydrator.prioritize(currentIdx)
      if (restoring === null) save.schedule(currentIdx)
      if (isReflow) void sdtReflow.maybeExtend(currentIdx)
    }),
    stage.onZoomChanged(({ mode, level }: any) => {
      if (isReflow) return
      const value = mode === 'custom' ? level : mode
      if (typeof value !== 'number' && !['automatic', 'fit-page', 'fit-width', 'fit-all'].includes(value)) return
      if (value !== latestSettings().pdfZoomLevel) scheduleStagePatch({ pdfZoomLevel: value })
    }),
    stage.onSettingsChanged?.(({ settings: s, changedKeys }: any) => {
      if (isReflow || !changedKeys?.some((k: string) => k === 'flow' || k === 'layout' || k === 'spread')) return
      scheduleStagePatch({ pdfStageLayout: { flow: s.flow, layout: s.layout, spread: s.spread } })
    }),
    annotation.onCreated(({ annotation: item }: any) => {
      const itemId = annotationId(item)
      if (hydrator.isRestoring(itemId)) { recordsByRef.set(JSON.stringify(item.ref), recordOf(item)); return }
      hydrator.markUserCreated(itemId)
      changed('create', item)
      // 上游 afterCreate.tool='default' 没有把工具切回去，这里按同一策略补上（文本框创建后要保留输入，不切）。
      if (!keepTool.value && item?.subtype !== 'free-text') scoped('interaction')?.activateDefaultTool?.()
    }),
    annotation.onUpdated(({ annotation: item }: any) => changed('update', item)),
    annotation.onDeleted(({ refs }: any) => {
      for (const ref of refs) {
        const refKey = JSON.stringify(ref)
        const stored: any = recordsByRef.get(refKey)
        recordsByRef.delete(refKey)
        // 绑定块等自定义字段只写在我们的元数据里，删除时取最新的一份，不能用创建时的快照。
        const record: any = stored && { ...stored, custom: metadata.get(stored.id) ?? stored.custom }
        if (!key || !record || nativeIds.has(record.id) || record.id.startsWith('sireader-reflow:')) continue
        const event = { type: 'delete', annotation: record, bookUrl, storageKey: key }
        queueSave(async () => {
          if (isReflow) {
            await sdtReflow.syncAnnotationToSource('delete', record, null, key, props.onAnnotationPersisted)
          } else {
            await deleteEmbedPdfAnnotation(key, record.id, () => props.onAnnotationPersisted?.(event))
          }
          notifyMarks()
        })
      }
    }),
    annotation.onWriteFailed(({ error }: any) => onFailure(error)),
    annotation.tools.onDefaultsChanged(({ toolId, defaults }: any) => {
      void settingsManager.patch({ pdfAnnotationToolDefaults: { ...props.settings?.pdfAnnotationToolDefaults, [toolId]: defaults } }).catch(onFailure)
    }),
    // onChanged 在拖选过程中就会触发，是顶部工具画标注时唯一能拿到原文的时机。
    scoped('selection')?.onChanged?.(rememberSelection),
    scoped('selection')?.onCommitted?.(() => { hoverDictSelecting.value = false; rememberSelection() }),
    // 上游只放行 http/https/mailto/tel；思源块链接（siyuan://blocks/… 或裸块 id）由这里接管，打开并定位到块。
    scoped('link')?.registerUriOpener?.((uri: string) => {
      const blockId = blockIdOf(uri)
      if (blockId) { window.open(`siyuan://blocks/${blockId}`); return true }
      if (!/^(https?|mailto|tel):/i.test(uri)) return false
      window.open(uri, '_blank', 'noopener,noreferrer')
      return true
    }),
  ].filter(Boolean)
  // 键盘选择（shift+方向键）不触发选区事件，靠这两个原生监听兜底。
  document.addEventListener('pointerup', rememberSelection, true)
  document.addEventListener('keyup', rememberSelection, true)
  subscriptions.push(
    () => document.removeEventListener('pointerup', rememberSelection, true),
    () => document.removeEventListener('keyup', rememberSelection, true),
  )
  detachDocument = () => {
    docController.abort()
    signal.removeEventListener('abort', onParentAbort)
    copyNextSnapshot = false
    clearHover()
    subscriptions.forEach(off => off())
    void trackPending(save.flush()).catch(onFailure)
  }
  // 手动填进「链接」的块 id 会被上游当成可点链接，抢掉“点标注打开浮条”的点击：
  // 这里把它转成绑定（写 custom.blockId），再移除这条链接子项，标注就恢复可点。
  const adoptBlockLinks = async () => {
    const link = scoped('link')
    if (!link?.listLinks) return
    const pages = new Map<number, any>()
    for (const item of annotation.list()) pages.set(item.ref.page.objectNumber, item.ref.page)
    for (const page of pages.values()) {
      await link.ensureLoaded?.(page)?.catch(() => {})
      for (const item of link.listLinks(page)) {
        const blockId = item.attached && item.ref ? blockIdOf(item.target) : ''
        if (!blockId) continue
        const parent = annotationById(String(item.id).split('#')[0])
        if (parent) {
          const custom = metadata.get(annotationId(parent)) || {}
          await changeMetadata(parent, { blockId, blockIds: [...new Set([...(custom.blockIds || []), blockId])] }).catch(() => {})
        }
        await annotation.delete(item.ref).catch(() => {})
      }
    }
    notifyMarks()
  }
  const offLinkLoaded = scoped('link')?.onLoaded?.(() => { void adoptBlockLinks() })
  if (offLinkLoaded) subscriptions.push(offLinkLoaded)
  emit('read-only', readOnly.value || !ownsActiveDocument())
  emit('ready', viewer, { documentId: id, bookUrl, storageKey: key, linkBookUrl: props.bookUrl || bookUrl, pageMap: sdtReflow.getPageMap() || [] })
  const finishHydrate = () => {
    if (docSignal.aborted) return
    void adoptBlockLinks().catch(() => {})
    notifyMarks()
    emit('annotations-ready')
  }
  if (isReflow) finishHydrate()
  else void hydrator.restore({ annotation, key, aliases: storageAliases, signal: docSignal, initialPage: pageIndex })
    .then(ids => {
      if (docSignal.aborted) return
      embeddedIds = nativeIds = ids
      recordsByRef.clear()
      for (const item of annotation.list()) recordsByRef.set(JSON.stringify(item.ref), recordOf(item))
    })
    .catch(e => {
      if (!docSignal.aborted) diagnosticLog('error', 'pdf.annotation.hydrate.failed', { key, error: e })
    })
    .finally(finishHydrate)
}

const sdtReflow = usePdfReflow({
  getViewer: () => viewer,
  getDocumentId: () => documentId,
  getInitialDocumentId: () => initialDocumentId,
  getSignal: () => session?.signal || null,
  attach: attachDocument,
  flush: flushAnnotations,
  setStatus: (text) => { status.value = text },
  getTitle: () => props.bookUrl,
  getLoadingLabel: () => props.i18n?.pdfReflow || '文字重排',
  getFontSize: () => Number(props.settings?.textSettings?.fontSize) || 17,
  annotationId,
  getAnnotationText: (id: string) => String(metadata.get(id)?.text || ''),
  setAnnotationMeta: (id: string, meta: any) => { metadata.set(id, meta) },
  onFailure,
})

const configuration = () => buildEmbedPdfConfig({
  i18n: props.i18n,
  bookUrl: () => props.bookUrl || '',
  settings: () => props.settings,
  latestSettings,
  zoom,
  theme: () => look().theme,
  appState,
  quickDocs: () => quickDocs.value,
  pointer: () => pointer,
  viewer: () => viewer,
  element: () => element,
  documentId: () => documentId,
  initialDocumentId: () => initialDocumentId,
  readOnly,
  keepTool,
  toolbarHidden,
  metadata,
  scoped,
  annotationId,
  recordOf,
  selected,
  selectedBlockId,
  noteText,
  annotationById,
  selectionMark,
  changeMetadata,
  ownsActiveDocument,
  sdtReflow,
  pickPdfData,
  setCopyNextSnapshot: v => { copyNextSnapshot = v },
  applyShortcutMark: opts => applyShortcutMark(opts),
  onReadOnlyChange: v => emit('read-only', v),
  onFailure,
})

watch([host, () => props.source], async ([target, source], _, onCleanup) => {
  if (!target || !source) return
  restoreCancelled = false
  const controller = new AbortController()
  session = controller
  const { signal } = controller
  onCleanup(() => {
    controller.abort()
    detachDocument()
    detachDocument = () => {}
    flushStagePatch()
    for (const timer of restoreTimers) clearTimeout(timer)
    restoreTimers.clear()
    element?.remove()
    element = viewer = undefined
    hydrator.reset()
    documentId = ''
    initialDocumentId = ''
    sdtReflow.reset()
  })
  status.value = ''
  try {
    const next = await initEmbedPdfViewer(target, {
      ...configuration(),
      // 标注由思阅自己持久化，引擎里的文档始终“有未保存改动”；留着上游的离开确认会让思源刷新被拦。
      warnBeforeLeaving: false,
      src: source,
      onReady: (ready: any) => {
        if (signal.aborted) return
        viewer = ready
        const onActive = viewer.documents.onActiveChanged(() => {
          emit('read-only', readOnly.value || !ownsActiveDocument())
          clearHover()
          notifyMarks()
        })
        const onClosed = viewer.documents.onClosed(({ documentId: id }: any) => {
          if (id !== documentId) return
          detachDocument()
          detachDocument = () => {}
          documentId = ''
          emit('detached')
        })
        signal.addEventListener('abort', () => { onActive(); onClosed() }, { once: true })
        const off = viewer.documents.onOpened(async ({ documentId: id }: any) => {
          signal.removeEventListener('abort', off)
          off()
          status.value = props.i18n?.loading || 'Loading…'
          initialDocumentId = id
          try {
            await attachDocument(id, signal)
            if (!signal.aborted) {
              status.value = ''
              if (element) element.features = PDF_FEATURES
            }
          } catch (error: any) {
            if (!signal.aborted) failLoad(error)
          }
        })
        signal.addEventListener('abort', off, { once: true })
      },
    })
    if (signal.aborted) next.remove()
    else {
      element = next
      paintPages()
      if (documentId) element.features = PDF_FEATURES
      // 上游评论/笔记输入框不判断输入法组合态，回车确认候选词会被当成提交；组合期间拦在本层，不进上游。
      const guardIme = (event: KeyboardEvent) => {
        if (event.isComposing || event.keyCode === 229) event.stopPropagation()
      }
      const shadow = next.shadowRoot ?? next
      shadow.addEventListener('keydown', guardIme, true)
      // embedpdf 自带左侧栏：按钮固定开缩略图，仅在左侧栏从「关」变为缩略图时按设置切换，避免点开样式/批注/搜索等面板时误弹目录。
      const leftPanels = new Set(['thumbnails', 'outline', 'bookmarks', 'attachments'])
      let sidebarOpen = false, sidebarScan = 0
      const syncSidebar = () => {
        if (sidebarScan) return
        sidebarScan = requestAnimationFrame(() => {
          sidebarScan = 0
          const want = props.settings?.pdfSidebarPanel || 'outline'
          const open = [...shadow.querySelectorAll('[data-epdf-panel]')].map(node => node.getAttribute('data-epdf-panel') || '').filter(name => leftPanels.has(name))
          if (!sidebarOpen && open.includes('thumbnails') && want !== 'thumbnails') void viewer?.commands?.execute('panel:' + want)
          sidebarOpen = open.length > 0
        })
      }
      const sidebarWatcher = new MutationObserver(syncSidebar)
      sidebarWatcher.observe(shadow, { childList: true, subtree: true })
      onCleanup(() => {
        sidebarWatcher.disconnect()
        cancelAnimationFrame(sidebarScan)
        shadow.removeEventListener('keydown', guardIme, true)
      })
    }
  } catch (error: any) {
    if (!signal.aborted) failLoad(error)
  }
}, { flush: 'post' })

const createTTSSource = () => createPdfTTSSource(scoped('sireaderDoc'), scoped('stage'), scoped('selection'))

const applyLook = () => { if (!element) return; element.theme = look().theme; paintPages() }
const stopHostTheme = watchHostTheme(applyLook)

watch(() => [props.theme, props.customTheme], applyLook, { deep: true })
watch(appState, value => { if (element) element.appState = value }, { deep: true })
onBeforeUnmount(() => {
  session?.abort()
  stopHostTheme()
})
const PDF_STYLES = new Set(['highlight', 'underline', 'squiggly', 'strikeout'])
const applyShortcutMark = async (opts: { colorHex?: string; style?: string; action?: string } = {}) => {
  if (readOnly.value || !documentId) return false
  const annotation = scoped('annotation')
  if (!annotation) return false
  if (selected()) {
    if (opts.action === 'note') { void executeCommand('annotation:comment'); return true }
    const patch = { ...(opts.colorHex && { color: opts.colorHex }), ...(opts.style && PDF_STYLES.has(opts.style) && { subtype: opts.style }) }
    if (!Object.keys(patch).length) return false
    await annotation.selection.update(patch)
    await flushAnnotations()
    return true
  }
  if (!scoped('selection')?.hasSelection?.()) return false
  if (opts.action && opts.action !== 'note') return false
  const subtype = opts.style && PDF_STYLES.has(opts.style) ? opts.style : 'highlight'
  const { annotations = [] } = await annotation.createFromSelection(subtype)
  if (!annotations.length) return false
  if (opts.colorHex) for (const item of annotations) await annotation.update(item.ref, { color: opts.colorHex })
  await flushAnnotations()
  if (opts.action === 'note') { annotation.selection.select([annotations[annotations.length - 1].ref]); void executeCommand('annotation:comment') }
  return true
}

defineExpose({ flushAnnotations, annotationActions, executeCommand, stopRestore, createTTSSource, applyShortcutMark })
</script>

<style scoped>
.embed-pdf-reader,.embed-pdf-reader__host{position:relative;width:100%;height:100%;-webkit-touch-callout:none}
.embed-pdf-reader__status{position:absolute;left:50%;top:18px;transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;border:1px solid var(--b3-border-color);background:color-mix(in srgb,var(--b3-theme-surface) 94%,transparent);box-shadow:0 6px 18px #0000002e;color:var(--b3-theme-on-surface);font-size:13px;line-height:1.2;pointer-events:none;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.embed-pdf-reader__status::before{content:'';width:14px;height:14px;flex:0 0 14px;border-radius:50%;border:2px solid color-mix(in srgb,var(--b3-theme-primary) 30%,transparent);border-top-color:var(--b3-theme-primary);animation:sireader-spin .8s linear infinite}
@keyframes sireader-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.embed-pdf-reader__status::before{animation:none}}
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-main)),
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-annotate)),
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-shapes)),
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-insert)),
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-form)),
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-redact)),
.hide-pdf-toolbar :deep(embedpdf-viewer::part(toolbar-measure)){display:none}
.tts-reading :deep(embedpdf-viewer::part(toolbar-selection)),.hover-dict-selecting :deep(embedpdf-viewer::part(toolbar-selection)){display:none}
.embed-pdf-reader__note{display:none;position:fixed;z-index:99999;box-sizing:border-box;max-width:min(312px,calc(100vw - 20px));max-height:160px;overflow:hidden;padding:7px 10px;border:1px solid color-mix(in srgb,var(--b3-border-color) 92%,transparent);border-radius:8px;background:linear-gradient(180deg,color-mix(in srgb,var(--b3-theme-background) 96%,white),var(--b3-theme-background));color:var(--b3-theme-on-surface);font-size:12.5px;line-height:1.55;box-shadow:0 10px 28px #0002,0 2px 8px #0001;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
