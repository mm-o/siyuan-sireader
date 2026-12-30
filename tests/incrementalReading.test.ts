import { describe, expect, test, vi } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  applyIRFeedback,
  countIRDue,
  createDefaultIRState,
  getIRQueue,
  irSession,
  irWeight,
  normalizeIRState,
  pickNextIRBook,
  startIRSession,
  stopIRSession,
} from '@/core/incrementalReading'

vi.mock('siyuan', () => ({
  Menu: vi.fn(),
  showMessage: vi.fn(),
  Dialog: vi.fn(),
  fetchSyncPost: vi.fn(),
  fetchPost: vi.fn(),
  getFrontend: () => 'desktop',
  openTab: vi.fn(),
  openWindow: vi.fn(),
}))

const DAY = 24 * 60 * 60 * 1000

describe('incremental reading core', () => {
  test('creates and normalizes IR state with clamped priority and interval', () => {
    const now = 1_700_000_000_000
    const created = createDefaultIRState(150, now)
    expect(created).toEqual({
      enabled: true,
      priority: 100,
      intervalDays: 1,
      nextReviewAt: now,
      lastRoamAt: 0,
      roamCount: 0,
    })
    expect(normalizeIRState({ enabled: false, priority: 50 })).toBeNull()
    expect(normalizeIRState({ enabled: true, priority: -5, intervalDays: 0 })).toMatchObject({
      enabled: true,
      priority: 1,
      intervalDays: 1,
    })
  })

  test('applies boost, normal, defer, and done feedback accurately', () => {
    const now = 1_700_000_000_000
    const base = { enabled: true, priority: 50, intervalDays: 5, nextReviewAt: now, lastRoamAt: 0, roamCount: 2 }

    const boosted = applyIRFeedback(base, 'boost', now)
    expect(boosted.priority).toBe(60)
    expect(boosted.intervalDays).toBe(3)
    expect(boosted.nextReviewAt).toBe(now + 3 * DAY)
    expect(boosted.roamCount).toBe(3)

    const normal = applyIRFeedback(base, 'normal', now)
    expect(normal.priority).toBe(50)
    expect(normal.intervalDays).toBe(8)
    expect(normal.nextReviewAt).toBe(now + 8 * DAY)

    const deferred = applyIRFeedback(base, 'defer', now)
    expect(deferred.priority).toBe(38)
    expect(deferred.intervalDays).toBe(13)
    expect(deferred.nextReviewAt).toBe(now + 13 * DAY)

    const done = applyIRFeedback(base, 'done', now)
    expect(done.enabled).toBe(false)
    expect(done.roamCount).toBe(3)
  })

  test('filters queue and counts due books while excluding finished books', () => {
    const now = 1_700_000_000_000
    const books = [
      { url: 'book://a', status: 'reading' as const, ir: createDefaultIRState(80, now - DAY) },
      { url: 'book://b', status: 'unread' as const, ir: { ...createDefaultIRState(60, now), nextReviewAt: now + 2 * DAY } },
      { url: 'book://c', status: 'finished' as const, ir: createDefaultIRState(90, now - DAY) },
      { url: 'book://d', status: 'reading' as const },
    ]
    expect(getIRQueue(books).map(b => b.url)).toEqual(['book://a', 'book://b'])
    expect(countIRDue(books, now)).toBe(1)
  })

  test('picks books deterministically in priority mode and weighted in roam mode', () => {
    const now = 1_700_000_000_000
    const books = [
      { url: 'book://low', status: 'reading' as const, ir: { enabled: true, priority: 20, intervalDays: 1, nextReviewAt: now - DAY, lastRoamAt: now - 2 * DAY, roamCount: 1 } },
      { url: 'book://high', status: 'reading' as const, ir: { enabled: true, priority: 90, intervalDays: 1, nextReviewAt: now - DAY, lastRoamAt: now - 2 * DAY, roamCount: 1 } },
      { url: 'book://future', status: 'reading' as const, ir: { enabled: true, priority: 100, intervalDays: 5, nextReviewAt: now + 5 * DAY, lastRoamAt: now - DAY, roamCount: 1 } },
    ]

    expect(pickNextIRBook(books, { mode: 'priority', now })?.url).toBe('book://high')
    expect(pickNextIRBook(books, { mode: 'priority', excludeUrl: 'book://high', now })?.url).toBe('book://low')

    expect(irWeight(books[1].ir, now)).toBeGreaterThan(irWeight(books[0].ir, now))
    expect(pickNextIRBook(books, { mode: 'roam', now, random: () => 0.01 })?.url).toBe('book://low')
    expect(pickNextIRBook(books, { mode: 'roam', now, random: () => 0.5 })?.url).toBe('book://high')
  })

  test('tracks active IR session state', () => {
    startIRSession('book://a', 'priority')
    expect(irSession.value).toEqual({ active: true, bookUrl: 'book://a', mode: 'priority' })
    stopIRSession()
    expect(irSession.value.active).toBe(false)
    expect(irSession.value.bookUrl).toBe('')
  })

  test('renders Reader.vue with active IR bar without setup TDZ or missing imports', async () => {
    const { JSDOM } = await import('jsdom')
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
    vi.stubGlobal('window', dom.window)
    vi.stubGlobal('document', dom.window.document)
    vi.stubGlobal('location', dom.window.location)
    vi.stubGlobal('WebSocket', class { close() {} })
    vi.stubGlobal('NodeFilter', dom.window.NodeFilter)
    vi.stubGlobal('localStorage', dom.window.localStorage)
    vi.stubGlobal('sessionStorage', dom.window.sessionStorage)
    startIRSession('book://demo', 'roam')
    const { default: Reader } = await import('@/components/Reader.vue')
    const html = await renderToString(h(Reader, {
      plugin: { name: 'siyuan-sireader', app: {}, i18n: {} } as any,
      bookInfo: { url: 'book://demo', title: 'Demo Book', format: 'epub' },
      i18n: {},
    }))
    expect(html).toContain('reader-container')
    stopIRSession()
    vi.unstubAllGlobals()
  }, 15000)

  test('ReaderDatabase preserves ir metadata in bookshelf index', async () => {
    const { ReaderDatabase } = await import('@/core/database')
    const db = new ReaderDatabase()
    const now = 1_700_000_000_000
    const ir = createDefaultIRState(75, now)
    const stripped = (db as any).stripBookForIndex({
      url: 'book://ir-test',
      title: 'IR Book',
      format: 'epub',
      status: 'reading',
      ir,
    })
    expect(stripped.ir).toEqual(ir)
  })

  test('renders Overview.vue with IR roam entry without setup errors', async () => {
    const { JSDOM } = await import('jsdom')
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
    vi.stubGlobal('window', dom.window)
    vi.stubGlobal('document', dom.window.document)
    vi.stubGlobal('localStorage', dom.window.localStorage)
    const { default: Overview } = await import('@/bookshelf/overview/Overview.vue')
    const html = await renderToString(h(Overview, { i18n: {} }))
    expect(html).toContain('pulsoicon-dices')
    vi.unstubAllGlobals()
  })
})
