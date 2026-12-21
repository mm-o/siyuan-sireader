import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  bookshelfManager,
  dataIdFromFingerprint,
  fileFingerprint,
  normalizeBookLinkUrl,
  urlFingerprint,
} from '@/bookshelf/bookshelf'
import * as storage from '@/core/storage'
import { toTimestamp } from '@/marks/MarkManager'
import { createPdfAnnotationHydrator, mapEmbedPdfMark } from '@/pdf/pdfAnnotationHydrator'

vi.mock('@/main', () => ({ usePlugin: vi.fn() }))
vi.mock('@/api', () => ({
  readDir: vi.fn(async () => []),
  putFile: vi.fn(),
  removeFile: vi.fn(),
  kernelDownloadUrl: vi.fn((u: string) => u),
}))
vi.mock('siyuan', () => ({
  showMessage: vi.fn(),
  fetchSyncPost: vi.fn(async () => ({
    code: 0,
    data: {},
  })),
}))

describe('PDF link normalization & fingerprint upgrade', () => {
  it('normalizes siyuan-cloud and local file paths consistently', () => {
    expect(normalizeBookLinkUrl('siyuan://plugins/siyuan-cloud/open?path=%2Fbooks%2Fdemo.pdf'))
      .toBe('/plugin/private/siyuan-cloud/p/books/demo.pdf')
    expect(normalizeBookLinkUrl('https://example.com/demo.pdf'))
      .toBe('https://example.com/demo.pdf')
    expect(normalizeBookLinkUrl('C:\\books\\demo.pdf'))
      .toBe('file:///C:/books/demo.pdf')
  })

  it('upgrades url-fingerprinted books to fileFingerprint dataId and returns previousDataId for migration', async () => {
    const bookUrl = 'https://example.com/report.pdf'
    const oldFp = urlFingerprint(bookUrl)
    const oldDataId = await dataIdFromFingerprint(oldFp)
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x37])], 'report.pdf', { type: 'application/pdf' })
    const expectedFp = await fileFingerprint(file)
    const expectedDataId = await dataIdFromFingerprint(expectedFp)

    const patchBook = vi.fn(async () => true)
    const getBookSpy = vi.spyOn(bookshelfManager, 'getBook').mockResolvedValue({
      url: bookUrl,
      title: 'report',
      format: 'pdf',
      size: 0,
      fingerprint: oldFp,
      dataId: oldDataId,
    } as any)
    const useDbSpy = vi.spyOn(bookshelfManager as any, 'useDb').mockImplementation(async (fn: any) => fn({ patchBook }))

    try {
      const resolved = await bookshelfManager.resolveBookFingerprint(bookUrl, file)
      expect(resolved).toEqual({ dataId: expectedDataId, previousDataId: oldDataId })
      expect(patchBook).toHaveBeenCalledWith(bookUrl, {
        fingerprint: expectedFp,
        dataId: expectedDataId,
        size: file.size,
      })
    } finally {
      getBookSpy.mockRestore()
      useDbSpy.mockRestore()
    }
  })

  it('does not rewrite asset:// books', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.pdf', { type: 'application/pdf' })
    const getBookSpy = vi.spyOn(bookshelfManager, 'getBook')
    try {
      expect(await bookshelfManager.resolveBookFingerprint('asset://assets/a.pdf', file)).toBeNull()
      expect(getBookSpy).not.toHaveBeenCalled()
    } finally {
      getBookSpy.mockRestore()
    }
  })
})

describe('EmbedPdfReader hydration guards', () => {
  const source = readFileSync(resolve(__dirname, '../src/pdf/EmbedPdfReader.vue'), 'utf8')

  it('imports diagnosticLog so restore errors never throw ReferenceError', () => {
    expect(source).toMatch(/import\s*\{[^}]*\bdiagnosticLog\b[^}]*\}\s*from\s*['"]@\/core\/diagnostics['"]/)
  })

  it('delegates hydration to pdfAnnotationHydrator without a blanket hydratingAnnotations drop', () => {
    expect(source).not.toContain('hydratingAnnotations')
    expect(source).toContain('createPdfAnnotationHydrator')
    expect(source).toContain("emit('annotations-ready')")
  })
})

describe('createPdfAnnotationHydrator', () => {
  it('exposes stored marks immediately, prioritizes current/jumped pages, preserves parent-before-reply, and protects user-created ids', async () => {
    const storedItems = [
      { annotation: { id: 'p0', type: 9, pageIndex: 0, custom: { text: 'page 0' } }, ctx: { native: { subtype: 'highlight' } } },
      { annotation: { id: 'p10-reply', type: 1, pageIndex: 10, inReplyToId: 'p10', custom: { text: 'reply' } }, ctx: { native: { subtype: 'text' } } },
      { annotation: { id: 'p10', type: 9, pageIndex: 10, custom: { text: 'page 10' } }, ctx: { native: { subtype: 'highlight' } } },
      { annotation: { id: 'p50', type: 9, pageIndex: 50, custom: { text: 'page 50' } }, ctx: { native: { subtype: 'highlight' } } },
    ]
    const readSpy = vi.spyOn(storage, 'readEmbedPdfAnnotations').mockResolvedValue(storedItems as any)
    const upsertSpy = vi.spyOn(storage, 'upsertEmbedPdfAnnotation').mockResolvedValue({} as any)
    const deleteSpy = vi.spyOn(storage, 'deleteEmbedPdfAnnotation').mockResolvedValue({} as any)

    const createdOrder: string[] = []
    const liveEngine: any[] = [{ nm: 'native-1', ref: { id: 'native-1' } }]
    const metadata = new Map<string, any>()
    let notifyCount = 0
    let pendingListOnFirstNotify: string[] = []

    const hydrator = createPdfAnnotationHydrator({
      annotationId: item => item.nm,
      getAnnotationById: id => liveEngine.find(item => item.nm === id),
      getPages: () => Array.from({ length: 60 }, () => ({ size: { height: 800 } })),
      downloadBytes: async () => new ArrayBuffer(0),
      metadata,
      persist: async work => { await work() },
      onNotify: () => {
        notifyCount++
        if (notifyCount === 1) pendingListOnFirstNotify = hydrator.mergeList([]).map(m => m.id)
      },
    })

    const annotation = {
      canRead: () => true,
      refresh: async () => {
        // Simulate a user creating an annotation before refresh resolves
        hydrator.markUserCreated('user-new')
        liveEngine.push({ nm: 'user-new', ref: { id: 'user-new' } })
      },
      list: () => liveEngine,
      delete: vi.fn(async () => {}),
      create: async (pageIndex: number, fields: any) => {
        expect(hydrator.isRestoring(fields.nm)).toBe(true)
        createdOrder.push(`${fields.nm}@${pageIndex}`)
        liveEngine.push({ nm: fields.nm, ref: { id: fields.nm } })
        // After injecting p10, user jumps to page 50 and deletes p0 before it is injected
        if (fields.nm === 'p10') {
          hydrator.prioritize(50)
          await hydrator.deletePending('p0', 'book-key')
        }
      },
    }

    try {
      const nativeIds = await hydrator.restore({
        annotation,
        key: 'book-key',
        aliases: [],
        signal: new AbortController().signal,
        initialPage: 10,
      })

      // Sidebar received all 4 stored marks immediately on first notify (before engine injection finished)
      expect(pendingListOnFirstNotify).toEqual(['p0', 'p10-reply', 'p10', 'p50'])
      // Page 10 parent first, then jumped to page 50, then p10-reply; deleted p0 skipped
      expect(createdOrder).toEqual(['p10@10', 'p50@50', 'p10-reply@10'])
      expect(deleteSpy).toHaveBeenCalledWith('book-key', 'p0')
      // User-created annotation must NOT be classified as native read-only embedded annotation
      expect(nativeIds.has('native-1')).toBe(true)
      expect(nativeIds.has('user-new')).toBe(false)
    } finally {
      readSpy.mockRestore()
      upsertSpy.mockRestore()
      deleteSpy.mockRestore()
    }
  })
})

describe('toTimestamp', () => {
  it('normalizes ISO strings, numeric strings, Dates, numbers, and invalid values to finite ms', () => {
    expect(toTimestamp('2026-12-19T12:00:00.000Z')).toBe(Date.parse('2026-12-19T12:00:00.000Z'))
    expect(toTimestamp('1700000000000')).toBe(1700000000000)
    expect(toTimestamp(new Date('2026-12-19T00:00:00.000Z'))).toBe(Date.parse('2026-12-19T00:00:00.000Z'))
    expect(toTimestamp(1700000000000)).toBe(1700000000000)
    expect(toTimestamp('not-a-date', 42)).toBe(42)
    expect(toTimestamp(Number.NaN, 42)).toBe(42)
    expect(toTimestamp(undefined, 42)).toBe(42)
  })
})

describe('mapEmbedPdfMark', () => {
  it('maps style string, strokeColor, tags, blockIds, replies, and filters non-user annotations', () => {
    const parent = {
      id: 'm1',
      type: 10,
      pageIndex: 2,
      strokeColor: '#42A5F5',
      created: '2026-12-20T08:00:00.000Z',
      custom: { text: 'quote', tags: ['t1'], blockIds: ['20260101000000-abcdefg'] },
    }
    const reply = { id: 'r1', type: 1, pageIndex: 2, inReplyToId: 'm1', contents: 'a reply' }
    const mark = mapEmbedPdfMark({ annotation: parent }, { annotations: [parent, reply], bookUrl: 'b.pdf', bookTitle: 'B' })
    expect(mark?.style).toBe('underline')
    expect(mark?.color).toBe('#42a5f5')
    expect(mark?.tags).toEqual(['t1'])
    expect(mark?.blockId).toBe('20260101000000-abcdefg')
    expect(mark?.note).toBe('a reply')
    expect(mark?.timestamp).toBe(Date.parse('2026-12-20T08:00:00.000Z'))
    // Link annotation (type 2) is filtered out
    expect(mapEmbedPdfMark({ annotation: { id: 'l1', type: 2, pageIndex: 0 } })).toBeNull()
  })
})
