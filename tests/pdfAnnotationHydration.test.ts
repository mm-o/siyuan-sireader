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
import { toTimestamp } from '@/marks/MarkManager'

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

  it('uses per-id restore guards instead of a blanket hydratingAnnotations drop', () => {
    expect(source).not.toContain('hydratingAnnotations')
    expect(source).toContain('restoringIds')
    expect(source).toContain('userCreatedIds')
    expect(source).toContain("emit('annotations-ready')")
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
