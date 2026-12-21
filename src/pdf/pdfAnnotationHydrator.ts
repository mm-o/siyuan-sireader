import { alignLegacyPdfAnnotations, isUserEmbedPdfAnnotation, needsLegacyPdfTextAlign } from '@/core/dataMigration'
import { diagnosticLog } from '@/core/diagnostics'
import { deleteEmbedPdfAnnotation, readEmbedPdfAnnotations, upsertEmbedPdfAnnotation, upsertEmbedPdfAnnotations } from '@/core/storage'
import { COLORS, toTimestamp } from '@/marks/MarkManager'
import { legacyPdfDraft, openPdf, pdfAnnotationColor, pdfAnnotationResource } from './actions'

export const PDF_MARKUP_TYPES: Record<string, number> = { highlight: 9, underline: 10, squiggly: 11, strikeout: 12 }
const PDF_REDACT_TYPE = 28
const PDF_SHAPE_TYPES = [4, 5, 6, 7, 8]
export const embedPdfColor = (color?: string | null) => (COLORS.find(item => item.color === color)?.bg || color || '').toLowerCase()
export const embedPdfStyle = (type: number, custom?: any) => type === PDF_REDACT_TYPE ? 'redaction' : custom?.style || Object.entries(PDF_MARKUP_TYPES).find(([, value]) => value === type)?.[0] || 'highlight'

export const mapEmbedPdfMark = (
  item: any,
  opts: { i18n?: any; annotations?: any[]; bookUrl?: string; bookTitle?: string } = {},
) => {
  const a = item?.annotation || item?.object || item
  if (!a || !isUserEmbedPdfAnnotation(a) || a?.custom?.flashcardBackdrop) return null
  const i18n = opts.i18n || {}
  const page = (a.pageIndex ?? 0) + 1
  const bookmark = a.custom?.type === 'bookmark'
  const redaction = a.type === PDF_REDACT_TYPE
  const replies = opts.annotations?.filter(x => x?.inReplyToId === a.id && x.contents).map(x => x.contents) || []
  const note = bookmark || redaction ? '' : [a.custom?.note || a.contents, ...replies].filter(Boolean).join('\n\n')
  const text = a.custom?.title || a.custom?.text || a.contents || (redaction ? i18n.redaction || 'Redaction' : PDF_SHAPE_TYPES.includes(a.type) ? i18n.shapeAnnotation || '形状标注' : i18n.annotation || i18n.mark || 'Annotation')
  const color = [a.strokeColor, a.color, a.fontColor, a.backgroundColor].map(embedPdfColor).find(c => c && c !== 'transparent') || '#ffcd45'
  const base = item?.annotation ? item : { annotation: a }
  return Object.assign(base, {
    id: a.id,
    inReplyToId: a.inReplyToId,
    type: bookmark ? 'bookmark' : redaction ? 'redaction' : (a.type === 1 || a.type === 3 || (replies.length > 0 && !a.custom?.text)) ? 'note' : 'highlight',
    format: 'pdf',
    readOnly: a.flags?.includes('readOnly'),
    page,
    cfi: `#page-${page}`,
    title: bookmark ? text : a.custom?.title,
    text: bookmark ? text : a.custom?.text || a.contents || text,
    note,
    tags: a.custom?.tags || [],
    blockId: a.custom?.blockId || a.custom?.blockIds?.[0],
    blockIds: a.custom?.blockIds,
    insertedAt: a.custom?.insertedAt,
    color,
    style: embedPdfStyle(a.type, a.custom),
    timestamp: toTimestamp(a.created || a.modified || a.updated, Date.now()),
    chapter: bookmark ? '' : a.custom?.chapter || `${i18n.page || 'Page '}${page}${i18n.pageSuffix || ''}`,
    customOrder: a.custom?.customOrder,
    quote: a.custom?.text || '',
    flashcard: a.custom?.flashcard,
    ...(opts.bookUrl ? { bookUrl: opts.bookUrl } : {}),
    ...(opts.bookTitle ? { bookTitle: opts.bookTitle } : {}),
  })
}

export interface PdfHydratorDeps {
  annotationId: (item: any) => string
  getAnnotationById: (id: string) => any
  getPages: () => any[]
  downloadBytes: (signal: AbortSignal) => Promise<ArrayBuffer>
  metadata: Map<string, any>
  persist: (work: () => Promise<void>) => Promise<void>
  onNotify: () => void
}

export function createPdfAnnotationHydrator(deps: PdfHydratorDeps) {
  const pending = new Map<string, any>()
  const restoringIds = new Set<string>()
  const userCreatedIds = new Set<string>()
  let focusPage = 0

  const reset = () => {
    pending.clear()
    restoringIds.clear()
    userCreatedIds.clear()
  }

  const mergeList = (live: any[]) => {
    if (!pending.size) return live
    const seen = new Set(live.map(item => item.id))
    return [...live, ...[...pending.values()].map(item => item.annotation).filter(r => r && !seen.has(r.id))]
  }

  const updatePending = async (id: string, updates: any, key: string) => {
    const entry = pending.get(id)
    if (!entry) return false
    const record = { ...entry.annotation, ...updates, custom: { ...entry.annotation.custom, ...updates.custom } }
    deps.metadata.set(id, record.custom)
    const color = pdfAnnotationColor(updates.color)
    const next = {
      ...entry,
      annotation: record,
      ctx: entry.ctx?.native
        ? { ...entry.ctx, native: { ...entry.ctx.native, ...(updates.contents !== undefined ? { contents: updates.contents } : {}), ...(color ? { color } : {}) } }
        : entry.ctx,
    }
    pending.set(id, next)
    if (key) await deps.persist(() => upsertEmbedPdfAnnotation(key, next))
    deps.onNotify()
    return true
  }

  const deletePending = async (id: string, key: string) => {
    if (!pending.delete(id)) return false
    if (key) await deps.persist(() => deleteEmbedPdfAnnotation(key, id))
    deps.onNotify()
    return true
  }

  const restore = async (opts: { annotation: any; key: string; aliases: string[]; signal: AbortSignal; initialPage: number }) => {
    const { annotation, key, aliases, signal } = opts
    focusPage = opts.initialPage
    userCreatedIds.clear()
    if (!annotation.canRead()) return new Set<string>()
    const pages = deps.getPages()
    try {
      // 存储 JSON 读取与引擎 refresh 并行：读完存储立刻填充 pending 并通知侧边栏，毫秒级瞬开。
      const storedPromise = key
        ? readEmbedPdfAnnotations(key, pages.map(p => p.size.height), aliases).then(list => {
            const items = list || []
            if (!signal.aborted && items.length) {
              for (const item of items) {
                const record = item.annotation
                if (!record?.id || !pages[record.pageIndex]) continue
                deps.metadata.set(record.id, record.custom)
                pending.set(record.id, item)
              }
              deps.onNotify()
            }
            return items
          })
        : Promise.resolve([])
      const [storedInitial] = await Promise.all([storedPromise, annotation.refresh({ signal })])
      signal.throwIfAborted()
      const nativeIds = new Set<string>(annotation.list().map(deps.annotationId))
      if (!key) {
        for (const id of userCreatedIds) nativeIds.delete(id)
        return nativeIds
      }
      let stored = storedInitial
      if (needsLegacyPdfTextAlign(stored)) {
        try {
          const source = await openPdf(await deps.downloadBytes(signal))
          try {
            const aligned = await alignLegacyPdfAnnotations(stored, source)
            const changed = aligned.filter(item => !stored.includes(item))
            if (changed.length) await upsertEmbedPdfAnnotations(key, changed)
            stored = aligned
            for (const item of stored) if (pending.has(item.annotation?.id)) pending.set(item.annotation.id, item)
            deps.onNotify()
          } finally { await source.close() }
        } catch (error) {
          if (signal.aborted) throw error
          diagnosticLog('error', 'pdf.annotation.align.failed', { key, error })
        }
      }
      for (const item of annotation.list()) {
        const id = deps.annotationId(item)
        if (id.startsWith('sireader-reflow:')) {
          await annotation.delete(item.ref, { signal })
          nativeIds.delete(id)
        }
      }
      const queue: string[] = []
      for (const item of stored) {
        const record = item.annotation
        if (!record?.id || !pages[record.pageIndex]) continue
        deps.metadata.set(record.id, record.custom)
        if (nativeIds.delete(record.id)) { pending.delete(record.id); continue }
        if (pending.has(record.id)) queue.push(record.id)
      }
      // 按距离当前可视页由近到远动态挑选下一条注入引擎（父标注先于回复），翻页或点击标注时自动插队。
      while (queue.length) {
        signal.throwIfAborted()
        let best = -1, bestDist = Infinity
        for (let i = 0; i < queue.length; i++) {
          const entry = pending.get(queue[i])
          if (!entry) { queue.splice(i--, 1); continue }
          const r = entry.annotation
          if (r.inReplyToId && pending.has(r.inReplyToId)) continue
          const dist = Math.abs((r.pageIndex ?? 0) - focusPage)
          if (dist < bestDist) { best = i; bestDist = dist; if (dist === 0) break }
        }
        if (best < 0) break
        const id = queue.splice(best, 1)[0]
        const item = pending.get(id)
        if (!item) continue
        const record = item.annotation
        const draft = item.ctx?.native ? { ...item.ctx.native, nm: record.id, reply: undefined } : legacyPdfDraft(record)
        if (!draft) { pending.delete(id); continue }
        if (record.inReplyToId) {
          const parent = deps.getAnnotationById(record.inReplyToId)
          if (!parent) { pending.delete(id); continue }
          Object.assign(draft, { reply: { type: 'reply', to: parent.ref } })
        }
        restoringIds.add(record.id)
        try {
          const data = await pdfAnnotationResource(item.ctx)
          const resources = data ? { [draft.subtype === 'file-attachment' ? 'file' : 'appearance']: data } : undefined
          const fields = Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined))
          await annotation.create(record.pageIndex, fields, resources, { signal })
        } catch (error) {
          if (signal.aborted) throw error
          diagnosticLog('error', 'pdf.annotation.restore.failed', { key, id: record.id, error })
        } finally {
          pending.delete(id)
        }
      }
      for (const id of userCreatedIds) nativeIds.delete(id)
      return nativeIds
    } finally {
      pending.clear()
      restoringIds.clear()
    }
  }

  return {
    mergeList,
    getPending: (id: string) => pending.get(id)?.annotation,
    isRestoring: (id: string) => restoringIds.has(id),
    markUserCreated: (id: string) => { userCreatedIds.add(id) },
    prioritize: (pageIndex: number) => { focusPage = pageIndex },
    updatePending,
    deletePending,
    restore,
    reset,
  }
}
