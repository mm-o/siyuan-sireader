import { showMessage } from 'siyuan'
import { copyMark, exportFlashcard } from '@/marks/copy'
import { isMobile } from '@/utils/mobile'
import { MARK_ACTION_KEYS, MARK_STYLE_KEYS } from '@/utils/keyboard'
import { settingsManager, type ReaderSettings } from '@/composables/useSetting'
import { readerIconPaths } from '@/utils/icon'
import { getTTSController } from '@/tts/TTSPlayer'
import { sireaderDocPlugin } from './sdt'
import { createPdfFlashcardMarks } from './pdfFlashcard'
import {
  capturePdfAnnotationImage,
  downloadPdfData,
  embedPdfLocale,
  openPdfTranslation,
  pdfAnnotationToolOptions,
  pdfAnnotationTransfer,
  pdfMarkForSource,
  pdfMarkFromAnnotation,
  sendPdfMarkToDoc,
} from './actions'

export const QUICK_SEND_KINDS = ['selection', 'annotation'] as const
export const quickSendSlot = (kind: typeof QUICK_SEND_KINDS[number], index: number) => `sireader:send-${kind}:slot-${index}`
export const PDF_FEATURES = { snapshots: true, redaction: true, 'forms.building': true, measurement: true }
// 与 EmbedPDF 原生色板顺序完全一致（1-9, 0）
export const PDF_COLORS = ['#000000', '#5f6368', '#e44234', '#ff8b00', '#ffd500', '#00cc66', '#00b8d9', '#4a90e2', '#9b51e0', '#f272c8'] as const

export interface EmbedPdfConfigContext {
  i18n?: any
  bookUrl: () => string
  settings: () => ReaderSettings | undefined
  latestSettings: () => ReaderSettings
  zoom: () => any
  theme: () => any
  appState: () => any
  quickDocs: () => Array<{ id: string; name?: string }>
  pointer: () => PointerEvent | undefined
  viewer: () => any
  element: () => any
  documentId: () => string
  initialDocumentId: () => string
  readOnly: { value: boolean }
  keepTool: { value: boolean }
  toolbarHidden: { value: boolean }
  metadata: Map<string, any>
  scoped: (name: string) => any
  annotationId: (item: any) => string
  recordOf: (item: any) => any
  selected: () => any
  selectedBlockId: () => string | undefined
  noteText: (annotation: any, item: any) => string
  annotationById: (id: string) => any
  selectionMark: () => Promise<any>
  changeMetadata: (item: any, updates: any) => Promise<void>
  ownsActiveDocument: (id?: string) => boolean
  sdtReflow: { toggle: () => any; exportPdf: () => Promise<any>; getPageMap: () => number[] | undefined }
  pickPdfData: (accept: string) => void
  setCopyNextSnapshot: (value: boolean) => void
  applyShortcutMark: (opts?: { colorHex?: string; style?: string; action?: string }) => Promise<boolean>
  onReadOnlyChange: (value: boolean) => void
  onFailure: (error: any) => void
}

export function buildEmbedPdfConfig(ctx: EmbedPdfConfigContext) {
  const i18n = ctx.i18n
  const command = (id: string, label: string, icon: string, run: () => unknown, owned = true) => ({
    id: 'sireader:' + id,
    label,
    icon,
    run: () => Promise.resolve().then(() => {
      if (!owned || ctx.ownsActiveDocument()) return run()
    }).catch(ctx.onFailure),
    visible: ({ documentId }: any) => !owned || ctx.ownsActiveDocument(documentId),
  })

  const dict = async (mark: any) => {
    if (mark?.text) (await import('@/dict')).openDict(mark.text, innerWidth / 2, innerHeight / 2, mark)
  }
  const annotationMark = (current = ctx.selected(), record = current && ctx.recordOf(current)) =>
    record && { ...pdfMarkFromAnnotation(record), note: ctx.noteText(ctx.scoped('annotation'), current) }
  const annotationImageMark = async () => {
    const item = ctx.selected()
    const record = item && ctx.recordOf(item)
    return record ? { ...annotationMark(item, record), image: await capturePdfAnnotationImage(ctx.scoped('render'), record, !!ctx.settings()?.pdfMarkImageWithAnnotations) } : null
  }
  const send = async (mark: any, id: string) => {
    if (!mark) return
    await sendPdfMarkToDoc(pdfMarkForSource(mark, ctx.sdtReflow.getPageMap()), id, {
      bookUrl: ctx.bookUrl(),
      settings: ctx.settings(),
      i18n,
      marks: {
        updateMark: (item: any, updates: any) => {
          const target = ctx.annotationById(item.id)
          if (target) return ctx.changeMetadata(target, updates)
        },
      },
      showMsg: (text: string) => showMessage(text, 1500),
    })
  }
  const quick = (kind: typeof QUICK_SEND_KINDS[number]) => Array.from({ length: 5 }, (_, index) => ({
    ...command('send', '{target}', 'send', async () => {
      const doc = ctx.quickDocs()[index]
      if (doc) await send(await (kind === 'selection' ? ctx.selectionMark() : annotationImageMark()), doc.id)
    }),
    id: quickSendSlot(kind, index),
    visible: ({ appState, documentId }: any) => ctx.ownsActiveDocument(documentId) && !!appState.quickDocs[index],
    labelParams: ({ appState }: any) => ({ target: appState.quickDocs[index]?.name || appState.quickDocs[index]?.id || '' }),
  }))
  const quickMenus = QUICK_SEND_KINDS.map(kind => ({ kind, menu: `sireader-send-${kind}`, items: quick(kind) }))
  const hasSelection = ({ documentId }: any) => ctx.ownsActiveDocument(documentId) && !!ctx.scoped('selection')?.hasSelection?.()
  const hasAnnotation = ({ documentId }: any) => ctx.ownsActiveDocument(documentId) && !!ctx.selected()
  const redactionsSelected = () => {
    const items = ctx.scoped('annotation')?.selection.getSelected()
    return !!items?.length && items.every((item: any) => item.subtype === 'redact')
  }

  const commands = [
    { ...command('pdf-reflow', i18n?.pdfReflow || 'Text reflow', 'text', () => ctx.sdtReflow.toggle()), active: ({ appState }: any) => !!appState.sdtActive },
    {
      ...command('export-reflow', i18n?.exportReflow || '导出重排 PDF', 'download', async () => {
        const result = await ctx.sdtReflow.exportPdf()
        if (result) {
          downloadPdfData(new Blob([result.bytes.slice(0)], { type: 'application/pdf' }), result.name)
          showMessage(i18n?.exportSuccess || '已保存重排 PDF', 2000)
        }
      }),
      visible: ({ appState, documentId }: any) => ctx.ownsActiveDocument(documentId) && !!appState.sdtActive,
    },
    { ...command('dict-selection', i18n?.dict || 'Dictionary', 'book', async () => dict(await ctx.selectionMark())), shortcut: MARK_ACTION_KEYS.dict, visible: hasSelection },
    {
      ...command('flashcard-selection', i18n?.flashcard || '摘录制卡', 'sparkles', async () => {
        const selection = ctx.scoped('selection'), annotations = ctx.scoped('annotation'), id = ctx.documentId()
        const segments = selection.listSelectedPages().map((page: any) => ({
          page,
          quadPoints: selection.listSegments(page).map((segment: any) => segment.quad),
        }))
        const mark = await ctx.selectionMark()
        if (!mark?.text) return
        const ptr = ctx.pointer()
        await exportFlashcard(pdfMarkForSource(mark, ctx.sdtReflow.getPageMap()), {
          bookUrl: ctx.bookUrl(),
          isPdf: true,
          settings: ctx.latestSettings(),
          anchor: ptr ? { x: ptr.clientX, y: ptr.clientY } : undefined,
          showMsg: (text: string, type?: string) => showMessage(text, 2200, type === 'error' ? 'error' : 'info'),
          onCreated: async (res: any) => {
            if (ctx.readOnly.value || !ctx.ownsActiveDocument(id) || !ctx.ownsActiveDocument()) return
            await createPdfFlashcardMarks(res, mark.text, segments, { annotations, metadata: ctx.metadata })
          },
        })
        selection?.clear?.()
      }),
      shortcut: MARK_ACTION_KEYS.flashcard,
      visible: hasSelection,
    },
    {
      ...command('toggle-mask', i18n?.toggleMask || '显示/隐藏遮罩', 'eye', async () => {
        const item = ctx.selected(), annotations = ctx.scoped('annotation')
        if (!item || !annotations) return
        const id = ctx.annotationId(item)
        const nextOpacity = (item.opacity ?? 1) >= 0.8 ? 0.16 : 0.96
        if (!ctx.metadata.get(id)?.masked) await ctx.changeMetadata(item, { masked: true })
        await annotations.update(item.ref, { opacity: nextOpacity })
      }),
      shortcut: MARK_ACTION_KEYS.mask,
      visible: ({ documentId }: any) => {
        if (!ctx.ownsActiveDocument(documentId) || ctx.readOnly.value) return false
        const item = ctx.selected()
        if (!item || item.subtype !== 'highlight') return false
        return (item.opacity ?? 1) >= 0.8 || !!ctx.metadata.get(ctx.annotationId(item))?.masked
      },
    },
    {
      ...command('tts-selection', i18n?.ttsSpeakSelection || '朗读选中', 'volume-2', async () => {
        const mark = await ctx.selectionMark()
        const cfg = ctx.latestSettings().tts
        if (!mark?.text) return
        if (!cfg?.enabled) return showMessage(i18n?.ttsEnableFirst || '请先在设置中开启语音朗读', 2000, 'info')
        void getTTSController().speak(mark.text, cfg, i18n?.selectedText || '选中文本')
        ctx.scoped('selection')?.clear?.()
      }),
      shortcut: MARK_ACTION_KEYS.speak,
      visible: (arg: any) => hasSelection(arg) && !!ctx.latestSettings().tts?.enabled,
    },
    { ...command('dict-annotation', i18n?.dict || 'Dictionary', 'book', () => dict(annotationMark())), shortcut: MARK_ACTION_KEYS.dict, visible: hasAnnotation },
    {
      ...command('translate-selection', i18n?.translate || 'Translate', 'languages', async () => {
        const selection = ctx.scoped('selection'), annotations = ctx.scoped('annotation'), id = ctx.documentId()
        const segments = selection.listSelectedPages().map((page: any) => ({
          page,
          quadPoints: selection.listSegments(page).map((segment: any) => segment.quad),
        }))
        const mark = await ctx.selectionMark()
        if (mark?.text) void openPdfTranslation(mark.text, i18n, async translation => {
          if (ctx.readOnly.value || !ctx.ownsActiveDocument(id) || !ctx.ownsActiveDocument()) return
          for (const { page, quadPoints } of segments) {
            const nm = crypto.randomUUID()
            ctx.metadata.set(nm, { type: 'translation', text: mark.text })
            const { annotation } = await annotations.create(page, { subtype: 'highlight', nm, quadPoints, color: '#ffcd45' })
            await annotations.comments.reply(annotation.ref, translation)
          }
          selection.clear()
        })
      }),
      shortcut: MARK_ACTION_KEYS.translate,
      visible: hasSelection,
    },
    {
      ...command('translate-annotation', i18n?.translate || 'Translate', 'languages', () => {
        const item = ctx.selected(), mark = annotationMark(item), id = ctx.documentId()
        if (mark?.text || mark?.note) void openPdfTranslation(mark.text || mark.note, i18n, async text => {
          if (!ctx.readOnly.value && ctx.ownsActiveDocument(id) && ctx.ownsActiveDocument()) await ctx.scoped('annotation').comments.reply(item.ref, text)
        })
      }),
      shortcut: MARK_ACTION_KEYS.translate,
      visible: hasAnnotation,
    },
    {
      ...command('create-hole', i18n?.pdfCreateHole || 'Mask selection', 'redact', async () => {
        if (ctx.readOnly.value) return
        const selection = ctx.scoped('selection'), annotations = ctx.scoped('annotation')
        for (const page of selection.listSelectedPages()) {
          const quadPoints = selection.listSegments(page).map((segment: any) => segment.quad)
          await annotations.create(page, { subtype: 'highlight', quadPoints, color: '#000000', opacity: 1, blendMode: 'normal' })
        }
        selection.clear()
      }),
      shortcut: MARK_ACTION_KEYS.mask,
      requires: ['doc.annotate.modify'],
      visible: (arg: any) => !ctx.readOnly.value && hasSelection(arg),
    },
    {
      ...command('copy-annotation-link', i18n?.copyBacklink || 'Copy annotation link', 'copy', async () => {
        const mark = await annotationImageMark()
        if (mark) {
          await copyMark(pdfMarkForSource(mark, ctx.sdtReflow.getPageMap()), {
            bookUrl: ctx.bookUrl(),
            isPdf: true,
            settings: { ...ctx.settings(), noteInsertTarget: 'clipboard' },
            showMsg: (text: string) => showMessage(text),
          } as any)
        }
      }),
      shortcut: MARK_ACTION_KEYS.copy,
      visible: hasAnnotation,
    },
    {
      ...command('open-block', i18n?.openBlock || '打开块', 'ref', () => {
        const id = ctx.selectedBlockId()
        if (id) window.open(`siyuan://blocks/${id}`)
      }),
      visible: ({ documentId }: any) => ctx.ownsActiveDocument(documentId) && !!ctx.selectedBlockId(),
    },
    command('notes', i18n?.quickNotes || 'Notebook', 'notebook-pen', () => window.dispatchEvent(new Event('sireader:open-quick-notes'))),
    {
      ...command('tts-play', i18n?.ttsPlay || '开始朗读', 'play', () => window.dispatchEvent(new Event('sireader:togglePdfTts'))),
      visible: ({ appState, documentId }: any) => ctx.ownsActiveDocument(documentId) && !!appState.ttsEnabled && !appState.ttsPlaying,
    },
    {
      ...command('tts-pause', i18n?.ttsPause || '暂停朗读', 'pause', () => window.dispatchEvent(new Event('sireader:togglePdfTts'))),
      active: () => true,
      visible: ({ appState, documentId }: any) => ctx.ownsActiveDocument(documentId) && !!appState.ttsEnabled && !!appState.ttsPlaying,
    },
    command('toc', i18n?.sidebarToc || 'Table of contents', 'listTree', () => window.dispatchEvent(new Event('sireader:togglePdfToc'))),
    {
      ...command('toggle-toolbar', '{action}', 'eye', () => { ctx.toolbarHidden.value = !ctx.toolbarHidden.value }),
      active: () => ctx.toolbarHidden.value,
      labelParams: () => ({ action: ctx.toolbarHidden.value ? i18n?.showTopToolbar || 'Show top toolbar' : i18n?.hideTopToolbar || 'Hide top toolbar' }),
    },
    {
      ...command('delete-redactions', i18n?.delete || 'Delete redactions', 'trash', () => {
        if (redactionsSelected()) return ctx.viewer().commands.execute('annotation:delete')
      }),
      enabled: () => !ctx.readOnly.value && redactionsSelected(),
    },
    { id: 'annotation:delete', shortcut: [] },
    { id: 'selection:copy', shortcut: ['Mod+C', MARK_ACTION_KEYS.copy] },
    { id: 'selection:highlight', shortcut: MARK_STYLE_KEYS.highlight },
    { id: 'selection:underline', shortcut: MARK_STYLE_KEYS.underline },
    { id: 'selection:strikeout', shortcut: MARK_STYLE_KEYS.strikeout },
    { id: 'annotation:comment', shortcut: MARK_ACTION_KEYS.note },
    {
      ...command('selection-squiggly', i18n?.squiggly || '波浪线', 'squiggly', () => ctx.scoped('annotation')?.createFromSelection('squiggly')),
      shortcut: MARK_STYLE_KEYS.squiggly,
      visible: (arg: any) => !ctx.readOnly.value && hasSelection(arg),
    },
    {
      ...command('selection-note', i18n?.note || '笔记', 'comment', () => ctx.applyShortcutMark({ action: 'note' })),
      shortcut: MARK_ACTION_KEYS.note,
      visible: (arg: any) => !ctx.readOnly.value && hasSelection(arg),
    },
    ...PDF_COLORS.map((hex, i) => ({
      ...command(`mark-color-${i + 1}`, hex, 'highlight', () => ctx.applyShortcutMark({ colorHex: hex })),
      shortcut: i === 9 ? '0' : String(i + 1),
      enabled: (arg: any) => !ctx.readOnly.value && (hasAnnotation(arg) || hasSelection(arg)),
    })),
    command('capture-copy', i18n?.copyScreenshot || 'Copy screenshot', 'screenshot', async () => {
      const render = ctx.scoped('render')
      if (render?.getSnapshot()) return ctx.viewer().commands.execute('snapshot:copy')
      if (!render?.canSnapshot()) return
      window.dispatchEvent(new Event('sireader:close-reader-panels'))
      ctx.setCopyNextSnapshot((await ctx.viewer().commands.execute('tool:snapshot')).status === 'executed')
    }),
    {
      ...command('lock-annotation-tool', i18n?.pdfKeepTool || 'Keep the tool active after drawing', 'lock', () => {
        ctx.keepTool.value = !ctx.keepTool.value
        ctx.scoped('annotation')?.updateSettings?.({ afterCreate: { tool: ctx.keepTool.value ? 'stay' : 'default' } })
        void settingsManager.patch({ pdfAnnotationKeepTool: ctx.keepTool.value }).catch(ctx.onFailure)
      }),
      active: ({ appState }: any) => appState.keepTool,
    },
    {
      ...command('read-only', i18n?.pdfReadOnly || 'Read-only mode', 'lock', () => {
        ctx.readOnly.value = !ctx.readOnly.value
        if (ctx.element()) ctx.element().readOnly = ctx.readOnly.value
        ctx.onReadOnlyChange(ctx.readOnly.value || !ctx.ownsActiveDocument())
      }, false),
      active: ({ appState }: any) => appState.readOnly,
    },
    {
      ...command('import-annotations', i18n?.pdfImportAnnotations || 'Import PDF annotations', 'fileImport', () => ctx.pickPdfData('.json'), false),
      enabled: ({ documentId }: any) => !!documentId && !ctx.readOnly.value,
    },
    {
      ...command('export-annotations', i18n?.pdfExportAnnotations || 'Export PDF annotations', 'fileExport', async () => {
        const annotation = ctx.viewer().tryGet('annotation')
        if (!annotation) return
        const transfer = await pdfAnnotationTransfer()
        downloadPdfData(new Blob([transfer.stringify(await annotation.export())], { type: 'application/json' }), 'annotations.json')
      }, false),
      requires: ['doc.annotate.read', 'doc.download'],
    },
    {
      ...command('import-layer', i18n?.pdfImportLayer || 'Open PDF change layer', 'fileImport', () => ctx.pickPdfData('.epdf-layer')),
      enabled: () => !ctx.readOnly.value && ctx.documentId() === ctx.initialDocumentId(),
    },
    {
      ...command('export-layer', i18n?.pdfExportLayer || 'Export PDF change layer', 'fileExport', async () => {
        const bytes = await ctx.viewer().documents.downloadLayer(ctx.documentId())
        downloadPdfData(new Blob([bytes]), 'changes.epdf-layer')
      }),
      enabled: () => ctx.documentId() === ctx.initialDocumentId(),
      requires: ['doc.download'],
    },
    ...(isMobile() ? [command('close', i18n?.close || 'Close', 'x', () => window.dispatchEvent(new Event('reader:mobile-close')), false)] : []),
    ...quickMenus.flatMap(({ kind, menu, items }) => [...items, {
      id: `sireader:send-${kind}-menu`,
      label: i18n?.sendTo || 'Send to',
      icon: 'send',
      menu,
      visible: ({ appState, documentId }: any) => ctx.ownsActiveDocument(documentId) && !!appState.quickDocs.length,
    }]),
  ]

  return {
    locale: embedPdfLocale((window as any).siyuan?.config?.lang || '', i18n?.name),
    theme: ctx.theme(),
    appState: ctx.appState(),
    icons: readerIconPaths,
    identity: { displayName: 'SiReader' },
    readOnly: ctx.readOnly.value,
    features: { ...PDF_FEATURES, 'documents.open': false },
    plugins: {
      stage: { ...ctx.latestSettings().pdfStageLayout, zoom: ctx.zoom(), scrollBehavior: 'instant', scrollChaining: false },
      // 底图预算 640 太小：大尺寸扫描页放大后全靠瓦片补锐，瓦片没覆盖到的地方会一直发虚。
      render: { snapshot: { scale: 2 }, fullPage: { maxWidth: Number(ctx.settings()?.pdfRenderMaxWidth) || 640 } },
      annotation: {
        afterCreate: { tool: ctx.keepTool.value ? 'stay' : 'default' },
        tools: pdfAnnotationToolOptions(ctx.settings()?.pdfAnnotationToolDefaults),
      },
      sireaderDoc: sireaderDocPlugin(),
    },
    commands,
    layout: (layout: any) => {
      let result = layout
        .add('sireader:pdf-reflow', { to: 'main' })
        .add('sireader:export-reflow', { to: 'document' })
        .add({ custom: 'view-only' }, { to: 'main' })
        .place('pager', { float: 'bottom', hideWhenIdle: false })
        .add('sireader:toc', { to: 'pager' })
        .add('sireader:tts-play', { to: 'pager' })
        .add('sireader:tts-pause', { to: 'pager' })
        .add('sireader:notes', { to: 'pager' })
        .add('sireader:toggle-toolbar', { to: 'pager' })
        .add('sireader:capture-copy', { to: 'document' })
        // afterCreate 是整份文档的绘制设置，注释条和形状条都放同一个开关，避免切模式才能改。
        .add('sireader:lock-annotation-tool', { to: 'annotate' })
        .add('sireader:lock-annotation-tool', { to: 'shapes' })
      for (const id of ['read-only', 'import-annotations', 'export-annotations', 'import-layer', 'export-layer']) {
        result = result.add('sireader:' + id, { to: 'document' })
      }
      if (isMobile()) result = result.add('sireader:close', { to: 'pager' })
      for (const id of ['selection-squiggly', 'selection-note', 'dict-selection', 'flashcard-selection', 'tts-selection', 'translate-selection', 'create-hole']) {
        result = result.add('sireader:' + id, { to: 'selection' })
      }
      for (const id of ['toggle-mask', 'open-block', 'copy-annotation-link', 'dict-annotation', 'translate-annotation']) {
        result = result.add('sireader:' + id, { to: 'annotation' })
      }
      return quickMenus.reduce((acc, { kind, menu, items }) => acc
        .addMenu(menu, [items.map(item => item.id)])
        .add(`sireader:send-${kind}-menu`, { to: kind }), result)
    },
  }
}
