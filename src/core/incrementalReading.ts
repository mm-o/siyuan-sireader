import { ref } from 'vue'
import type { Book } from './database'
import { t } from '@/i18n'

export type IRMode = 'roam' | 'priority'
export type IRFeedback = 'boost' | 'normal' | 'defer' | 'done'

export interface IRState {
  enabled: boolean
  priority: number      // 1..100
  intervalDays: number  // 建议间隔天数
  nextReviewAt: number  // 下次推荐漫游时间戳
  lastRoamAt: number    // 上次漫游时间戳
  roamCount: number     // 累计漫游次数
}

const DAY_MS = 24 * 60 * 60 * 1000
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v)))

export const createDefaultIRState = (priority = 50, now = Date.now()): IRState => ({
  enabled: true,
  priority: clamp(priority, 1, 100),
  intervalDays: 1,
  nextReviewAt: now,
  lastRoamAt: 0,
  roamCount: 0,
})

export const normalizeIRState = (raw?: Partial<IRState> | null): IRState | null => {
  if (!raw?.enabled) return null
  return {
    enabled: true,
    priority: clamp(Number(raw.priority) || 50, 1, 100),
    intervalDays: Math.max(1, Number(raw.intervalDays) || 1),
    nextReviewAt: Number(raw.nextReviewAt) || 0,
    lastRoamAt: Number(raw.lastRoamAt) || 0,
    roamCount: Math.max(0, Number(raw.roamCount) || 0),
  }
}

export const applyIRFeedback = (current: Partial<IRState> | null | undefined, feedback: IRFeedback, now = Date.now()): IRState => {
  const base = normalizeIRState(current) || createDefaultIRState(50, now)
  if (feedback === 'done') {
    return { ...base, enabled: false, lastRoamAt: now, roamCount: base.roamCount + 1 }
  }
  const priority = feedback === 'boost'
    ? clamp(base.priority + 10, 1, 100)
    : feedback === 'defer'
      ? clamp(base.priority - 12, 1, 100)
      : base.priority
  const intervalDays = feedback === 'boost'
    ? Math.max(1, Math.round(base.intervalDays * 0.6))
    : feedback === 'defer'
      ? Math.min(90, Math.max(3, Math.round(base.intervalDays * 2.5)))
      : Math.min(60, Math.max(1, Math.round(base.intervalDays * 1.6)))
  return {
    enabled: true,
    priority,
    intervalDays,
    lastRoamAt: now,
    nextReviewAt: now + intervalDays * DAY_MS,
    roamCount: base.roamCount + 1,
  }
}

export const getIRQueue = <T extends Pick<Book, 'url' | 'status' | 'ir'>>(books: T[]): T[] =>
  books.filter(book => book.ir?.enabled && book.status !== 'finished')

export const countIRDue = <T extends Pick<Book, 'url' | 'status' | 'ir'>>(books: T[], now = Date.now()): number =>
  getIRQueue(books).filter(book => (book.ir?.nextReviewAt || 0) <= now).length

export const countIRToday = <T extends Pick<Book, 'url' | 'status' | 'ir'>>(books: T[], now = Date.now()): number => {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const dayStart = start.getTime()
  return books.filter(book => (book.ir?.lastRoamAt || 0) >= dayStart).length
}

export const describeIRFeedback = (title: string, nextState: IRState, feedback: IRFeedback, nextTitle?: string): string => {
  const name = title ? t('irBookQuote', '《{title}》', { title }) : t('irThisBook', '本书')
  const summary = feedback === 'done'
    ? t('irFeedbackDone', '{name}已移出渐进队列', { name })
    : feedback === 'boost'
      ? t('irFeedbackBoost', '{name}权重升至 {priority}，{days} 天后再见', { name, priority: nextState.priority, days: nextState.intervalDays })
      : feedback === 'defer'
        ? t('irFeedbackDefer', '{name}已搁置（权重 {priority}，{days} 天后再见）', { name, priority: nextState.priority, days: nextState.intervalDays })
        : t('irFeedbackNormal', '{name}已推进（{days} 天后再见）', { name, days: nextState.intervalDays })
  return nextTitle ? `${summary} → ${t('irSwitchTo', '切换《{title}》', { title: nextTitle })}` : summary
}

export const irWeight = (state: IRState, now = Date.now()): number => {
  const daysSince = state.lastRoamAt ? Math.max(0, (now - state.lastRoamAt) / DAY_MS) : 7
  const freshness = 1 + Math.min(30, daysSince) * 0.35
  const dueBoost = state.nextReviewAt <= now ? 1.8 : 0.6
  return Math.max(1, state.priority) * freshness * dueBoost
}

export const pickNextIRBook = <T extends Pick<Book, 'url' | 'status' | 'ir'>>(
  books: T[],
  options: { mode?: IRMode; excludeUrl?: string; now?: number; random?: () => number } = {},
): T | null => {
  const { mode = 'roam', excludeUrl = '', now = Date.now(), random = Math.random } = options
  const all = getIRQueue(books)
  if (!all.length) return null
  const pool = all.length > 1 && excludeUrl ? all.filter(b => b.url !== excludeUrl) : all
  if (mode === 'priority') {
    return [...pool].sort((a, b) => {
      const aDue = (a.ir!.nextReviewAt || 0) <= now ? 0 : 1
      const bDue = (b.ir!.nextReviewAt || 0) <= now ? 0 : 1
      if (aDue !== bDue) return aDue - bDue
      if (b.ir!.priority !== a.ir!.priority) return b.ir!.priority - a.ir!.priority
      return (a.ir!.lastRoamAt || 0) - (b.ir!.lastRoamAt || 0)
    })[0]
  }
  const weights = pool.map(b => irWeight(normalizeIRState(b.ir)!, now))
  const total = weights.reduce((sum, w) => sum + w, 0)
  let r = random() * total
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]
    if (r <= 0) return pool[i]
  }
  return pool[pool.length - 1]
}

export const irSession = ref<{ active: boolean; bookUrl: string; mode: IRMode }>({
  active: false,
  bookUrl: '',
  mode: 'roam',
})

export const startIRSession = (bookUrl: string, mode: IRMode = irSession.value.mode) => {
  irSession.value = { active: true, bookUrl, mode }
}

export const stopIRSession = () => {
  irSession.value = { ...irSession.value, active: false, bookUrl: '' }
}
