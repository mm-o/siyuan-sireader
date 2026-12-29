import { computed, ref } from 'vue'
import { showMessage } from 'siyuan'
import { storageEngine, type StorageKey } from './storage'
import { diagnosticLog } from './diagnostics'
import { forwardProxy } from '@/api'
import { t } from '@/i18n'

export type LicensePlan = 'free' | 'trial' | 'monthly' | 'annual' | 'lifetime'
export type LicenseStatus = 'unauthenticated' | 'unbound' | 'free' | 'active' | 'expired'

export interface LicenseInfo {
  userId: string
  userName: string
  type: LicensePlan
  activatedAt: number
  expiresAt: number
  lastVerifiedAt: number
  token: string
}

export interface SiyuanUser {
  userId: string
  userName: string
  avatar: string
}

export const PAID_FEATURES = {
  'reader-theme': { plan: 'trial', label: '阅读主题' },
  'reader-stats': { plan: 'trial', label: '详细阅读统计' },
  'folder-group': { plan: 'trial', label: '分组管理' },
  'book-edit': { plan: 'trial', label: '书籍编辑' },
  'batch-operation': { plan: 'trial', label: '批量操作' },
  'tts': { plan: 'trial', label: '语音朗读' },
  'translate': { plan: 'trial', label: '划词翻译' },
  'dict-offline': { plan: 'trial', label: '离线词典' },
  'dict-advanced': { plan: 'trial', label: '高级在线词典' },
  'smart-group': { plan: 'monthly', label: '智能分组' },
  'book-search': { plan: 'monthly', label: '在线搜书' },
  'tts-online': { plan: 'monthly', label: '在线语音' },
  'quick-mark': { plan: 'annual', label: '快速标注' },
  'quick-send': { plan: 'annual', label: '快捷发送' },
} as const satisfies Record<string, { plan: Exclude<LicensePlan, 'free'>; label: string }>

export type FeatureKey = keyof typeof PAID_FEATURES

const LEVELS: Record<LicensePlan, number> = { free: 0, trial: 1, monthly: 2, annual: 3, lifetime: 4 }
const PLAN_LABELS: Record<LicensePlan, string> = {
  free: '基础版', trial: '体验会员', monthly: '月付会员', annual: '年付会员', lifetime: '永久会员',
}
const getPlanLabel = (plan: LicensePlan) => t(plan === 'free' ? 'basicVersion' : `${plan}Version`, PLAN_LABELS[plan])

// 服务端 ECDSA P-256 公钥，用于离线验签，防止本地篡改或跨账号复制许可文件
export const LICENSE_PUBLIC_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'n-9vpzRoScyxc7xN_WaysHyhua__omFkf7fTnwJXYA8',
  y: 'ijrMPaXS8BIz3T-Pv-G3b7chQjAyoRRBVwITLenIoyc',
}

const DAY = 24 * 60 * 60 * 1000
const PAID_REFRESH_MS = 7 * DAY
const FREE_REFRESH_MS = 6 * 60 * 60 * 1000
const OFFLINE_GRACE_MS = 14 * DAY
const AUTO_SYNC_COOLDOWN_MS = 10 * 60 * 1000
const CLOCK_SKEW_MS = 5 * 60 * 1000
const PAYMENT_WAIT_MS = 5 * 60 * 1000

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

const fromBase64Url = (value: string): Uint8Array => {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const bin = atob(padded)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

const keyCache = new WeakMap<JsonWebKey, Promise<CryptoKey>>()
const getVerifyKey = (jwk: JsonWebKey) => {
  let cached = keyCache.get(jwk)
  if (!cached) {
    cached = crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    keyCache.set(jwk, cached)
  }
  return cached
}

export async function verifyLicenseToken(
  token: unknown,
  expectedUserId?: string,
  jwk: JsonWebKey = LICENSE_PUBLIC_JWK,
  now = Date.now(),
): Promise<LicenseInfo | null> {
  if (typeof token !== 'string' || !globalThis.crypto?.subtle) return null
  const [dataB64, sigB64, extra] = token.split('.')
  if (!dataB64 || !sigB64 || extra !== undefined) return null
  try {
    const sig = fromBase64Url(sigB64)
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      await getVerifyKey(jwk),
      sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength) as ArrayBuffer,
      new TextEncoder().encode(dataB64),
    )
    if (!ok) return null
    const p = JSON.parse(new TextDecoder().decode(fromBase64Url(dataB64)))
    const userId = String(p?.sub || '').trim()
    const type = String(p?.plan || '') as LicensePlan
    const iat = Number(p?.iat)
    const exp = Number(p?.exp || 0)
    const act = Number(p?.act || 0)
    if (p?.prod !== 'sireader' || !userId || (expectedUserId && userId !== expectedUserId)) return null
    if (!(type in LEVELS) || !Number.isFinite(iat) || iat <= 0 || iat > now + CLOCK_SKEW_MS) return null
    if (!Number.isFinite(exp) || exp < 0) return null
    return {
      userId,
      userName: String(p.name || userId),
      type,
      activatedAt: Number.isFinite(act) && act > 0 ? act : 0,
      expiresAt: exp,
      lastVerifiedAt: iat,
      token,
    }
  } catch {
    return null
  }
}

interface StoredLicense {
  token: string
  reportedDay?: string
}

const usageTasks = new Map<string, Promise<void>>()
const usageRetryAt = new Map<string, number>()

export class LicenseManager {
  static readonly API = import.meta.env.VITE_MEMBERSHIP_API_BASE || 'https://vip.745201.xyz'
  static readonly KEY = 'sireader_license'
  static readonly REFRESH_INTERVAL = PAID_REFRESH_MS
  static readonly FREE_REFRESH_INTERVAL = FREE_REFRESH_MS
  static readonly OFFLINE_GRACE = OFFLINE_GRACE_MS

  private static readonly licenseKey: StorageKey<StoredLicense | null> = {
    name: LicenseManager.KEY,
    defaultValue: () => null,
  }
  private static licenseTask: Promise<LicenseInfo | null> | null = null
  private static lastAutoSyncAt = 0
  private static lastReportedDay = ''

  static resetInternalState() {
    this.licenseTask = null
    this.lastAutoSyncAt = 0
    this.lastReportedDay = ''
  }

  private static async requestJson(url: string, init: RequestInit = {}) {
    const method = init.method || 'GET'
    const bodyText = typeof init.body === 'string' ? init.body : undefined

    // 浏览器/Electron 优先走原生 fetch（支持系统代理、HTTP/3 与 Happy Eyeballs，避开内核 Go net/http 超时）
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 6000)
      try {
        const res = await fetch(url, {
          method,
          headers: bodyText ? { 'Content-Type': 'application/json' } : undefined,
          body: bodyText,
          signal: ctrl.signal,
          cache: 'no-store',
        })
        return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }
      } catch (error) {
        diagnosticLog('warn', 'license.fetch.fallback', { url: url.replace(/\?.*$/, ''), error: String(error).slice(0, 200) })
      } finally {
        clearTimeout(timer)
      }
    }

    const send = () => forwardProxy(url, method, bodyText ?? {}, [], 8000, 'application/json')
    const startedAt = Date.now()
    let result: any
    try {
      result = await send()
    } catch (error) {
      diagnosticLog('warn', 'license.request.retry', { url: url.replace(/\?.*$/, ''), error: String(error).slice(0, 200) })
      if (Date.now() - startedAt > 3000) throw error
      result = await send()
    }
    let data: any = {}
    try { data = typeof result?.body === 'string' ? JSON.parse(result.body || '{}') : result?.body || {} } catch {}
    const status = Number(result?.status || 0)
    return { ok: status >= 200 && status < 300, status, data }
  }

  static isUsable(license: LicenseInfo, now = Date.now()): boolean {
    return now - license.lastVerifiedAt <= this.OFFLINE_GRACE && (license.expiresAt === 0 || license.expiresAt > now)
  }

  static can(feature: string, license: LicenseInfo | null, now = Date.now()): boolean {
    const rule = (PAID_FEATURES as Record<string, { plan: LicensePlan; label: string }>)[feature]
    if (!rule) return true
    return !!license && this.isUsable(license, now) && LEVELS[license.type] >= LEVELS[rule.plan]
  }

  static getLicense(force = false): Promise<LicenseInfo | null> {
    if (force) return this.readLicense(true)
    return this.licenseTask ||= this.readLicense(false).finally(() => { this.licenseTask = null })
  }

  private static async loadStored(expectedUserId: string): Promise<{ license: LicenseInfo | null; invalid: boolean }> {
    const state = await storageEngine.readState(this.licenseKey)
    const stored = state.found ? state.value : null
    if (!stored) return { license: null, invalid: false }
    const license = await verifyLicenseToken((stored as any)?.token, expectedUserId)
    if (!license) return { license: null, invalid: true }
    this.lastReportedDay = String((stored as any)?.reportedDay || '')
    return { license, invalid: false }
  }

  static async clearStored() {
    this.lastReportedDay = ''
    try {
      await storageEngine.transact(this.licenseKey, [{ id: `license-clear:${Date.now().toString(36)}`, type: 'set', path: [], value: null }])
    } catch {}
  }

  static async save(license: LicenseInfo, reportedDay = this.lastReportedDay) {
    this.lastReportedDay = reportedDay
    const value: StoredLicense = { token: license.token, ...(reportedDay ? { reportedDay } : {}) }
    await storageEngine.transact(this.licenseKey, [{ id: `license:${Date.now().toString(36)}`, type: 'set', path: [], value }])
  }

  private static async readLicense(force: boolean, knownUser?: SiyuanUser | null, onLocal?: (v: LicenseInfo | null) => void): Promise<LicenseInfo | null> {
    const user = knownUser !== undefined ? knownUser : await this.getUser()
    if (!user) return null

    let cached: LicenseInfo | null = null
    let invalidStored = false
    try {
      const loaded = await this.loadStored(user.userId)
      cached = loaded.license
      invalidStored = loaded.invalid
    } catch {
      return null
    }

    const now = Date.now()
    const usable = !!cached && this.isUsable(cached, now)
    if (usable) onLocal?.(cached)

    if (!force && usable && cached) {
      const ttl = cached.type === 'free' ? this.FREE_REFRESH_INTERVAL : this.REFRESH_INTERVAL
      if (now - cached.lastVerifiedAt < ttl) {
        if (cached.type !== 'free') void this.reportUsage(cached)
        return cached
      }
    }

    if (!force && !usable && now - this.lastAutoSyncAt < AUTO_SYNC_COOLDOWN_MS) {
      if (invalidStored) void this.clearStored()
      return null
    }
    this.lastAutoSyncAt = now

    try {
      const fresh = await this.verifyFromServer(user)
      if (!fresh) {
        await this.clearStored()
        return null
      }
      await this.save(fresh).catch(() => undefined)
      if (fresh.type !== 'free' && this.isUsable(fresh)) void this.reportUsage(fresh)
      return fresh
    } catch {
      if (invalidStored) void this.clearStored()
      return usable ? cached : null
    }
  }

  static async verifyFromServer(user?: { userId: string; userName: string }): Promise<LicenseInfo | null> {
    const account = user || await this.getUser()
    if (!account) return null
    const res = await this.requestJson(`${this.API}/state?account=${encodeURIComponent(account.userId)}`)
    if (!res.ok) {
      if (res.status === 404) return null
      throw new Error(res.data?.message || res.data?.error || t('licenseReadFailed', '会员信息读取失败（{status}）', { status: res.status }))
    }
    if (!res.data?.binding?.accountId) return null
    if (!globalThis.crypto?.subtle) throw new Error(t('licenseInsecureHttp', '当前处于非安全 HTTP 环境，请通过 localhost 或 HTTPS 访问以校验会员凭证'))
    const verified = await verifyLicenseToken(res.data?.tokens?.sireader, account.userId)
    if (!verified) throw new Error(t('licenseVerifyFailed', '会员凭证校验失败，请稍后重试'))
    return verified
  }

  static reportUsage(license: LicenseInfo): Promise<void> {
    const accountId = license.userId.trim()
    if (!accountId || license.type === 'free') return Promise.resolve()
    const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
    if (this.lastReportedDay === day) return Promise.resolve()
    const existing = usageTasks.get(accountId)
    if (existing) return existing
    if ((usageRetryAt.get(accountId) || 0) > Date.now()) return Promise.resolve()
    usageRetryAt.delete(accountId)

    const task = (async () => {
      const res = await this.requestJson(`${this.API}/report`, {
        method: 'POST',
        body: JSON.stringify({ userId: accountId, product: 'sireader' }),
      })
      if (!res.ok || res.data?.success !== true) throw new Error('report failed')
      await this.save(license, day).catch(() => undefined)
    })().catch(() => {
      usageRetryAt.set(accountId, Date.now() + 60_000)
    }).finally(() => usageTasks.delete(accountId))
    usageTasks.set(accountId, task)
    return task
  }

  static async verifyBindingSession(token: string, expectedUserId?: string): Promise<LicenseInfo | null> {
    const res = await this.requestJson(`${this.API}/bind/${encodeURIComponent(token)}`)
    const payload = res.data
    if (!res.ok) {
      if (res.status === 404 || res.status === 410) return null
      throw new Error(payload?.message || t('licenseBindStatusFailed', '绑定状态读取失败（{status}）', { status: res.status }))
    }
    const status = String(payload?.status || '').toLowerCase()
    if (status === 'error') throw new Error(payload?.message || t('licenseBindStatusError', '绑定状态读取失败'))
    if (status !== 'bound') return null

    const boundId = String(payload?.binding?.accountId || '')
    if (!boundId) throw new Error(t('licenseBindMissingAccount', '绑定状态响应缺少账号信息'))
    if (!globalThis.crypto?.subtle) throw new Error(t('licenseInsecureHttp', '当前处于非安全 HTTP 环境，请通过 localhost 或 HTTPS 访问以校验会员凭证'))
    const verified = await verifyLicenseToken(payload?.tokens?.sireader, expectedUserId || boundId)
    if (!verified) throw new Error(t('licenseBindVerifyFailed', '绑定凭证校验失败，请重试'))
    return verified
  }

  static async bind(signal?: AbortSignal, onQr?: (qr: { data: string; expiresAt: string }) => void): Promise<LicenseInfo | null> {
    const user = await this.getUser()
    if (!user?.userId) throw new Error(t('licenseNoSiyuanAccount', '未检测到当前思源账号，请先在思源设置中登录账号'))
    const res = await this.requestJson(`${this.API}/bind`, {
      method: 'POST',
      body: JSON.stringify({ accountId: user.userId, accountName: user.userName, source: '思阅插件' }),
    })
    if (!res.ok || !res.data?.token) throw new Error(res.data?.message || t('licenseQrCreateFailed', '绑定二维码生成失败（{status}）', { status: res.status }))
    if (signal?.aborted) return null

    const token = String(res.data.token)
    const expiresAt = String(res.data.expiresAt || '')
    onQr?.({ data: `${this.API}/bind/${encodeURIComponent(token)}/code`, expiresAt })

    const deadline = Date.parse(expiresAt) || Date.now() + 5 * 60 * 1000
    let delay = 1500
    while (Date.now() < deadline && !signal?.aborted) {
      const license = await this.verifyBindingSession(token, user.userId)
      if (license) return license
      await sleep(delay)
      delay = Math.min(4000, delay + 500)
    }
    return null
  }

  static async getUser(): Promise<SiyuanUser | null> {
    const pick = (u: any): SiyuanUser | null => u?.userId
      ? { userId: String(u.userId), userName: String(u.userName || u.userNickname || u.name || u.userId), avatar: String(u.userAvatarURL || '') }
      : null
    const cached = pick((globalThis as any)?.window?.siyuan?.user)
    if (cached) return cached
    try {
      const res = await fetch('/api/system/getConf')
      const p = await res.json().catch(() => ({})) as any
      const user = pick(p.data?.user || p.data?.account || p.data?.conf?.user || p.user)
      if (res.ok && user) return user
    } catch {}
    try {
      const res = await fetch('/api/setting/getCloudUser', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const p = await res.json().catch(() => ({})) as any
      if (res.ok && p.code === 0) return pick(p.data)
    } catch {}
    return null
  }

  static syncForStore(force: boolean, user: SiyuanUser, onLocal: (v: LicenseInfo | null) => void) {
    return this.readLicense(force, user, onLocal)
  }
}

// ===== 全局单例响应式 Store =====
const licenseRef = ref<LicenseInfo | null>(null)
const accountRef = ref<SiyuanUser | null>(null)
const userAvatarRef = computed(() => accountRef.value?.avatar || null)
const qrRef = ref<{ data: string; expiresAt: string } | null>(null)
const processingRef = ref(false)
const waitingPaymentRef = ref(false)

let initialized = false
let bindingAbort: AbortController | null = null
let paymentAbort: AbortController | null = null
let lastVisibilitySyncAt = 0

export const licenseStatus = computed<LicenseStatus>(() => {
  if (!accountRef.value) return 'unauthenticated'
  if (!licenseRef.value) return 'unbound'
  if (licenseRef.value.type === 'free') return 'free'
  return LicenseManager.isUsable(licenseRef.value) ? 'active' : 'expired'
})

const canRef = computed(() => (feature: string) => LicenseManager.can(feature, licenseRef.value))

function stopWaitingPayment() {
  paymentAbort?.abort()
  paymentAbort = null
  waitingPaymentRef.value = false
}

async function waitForPayment(account: { userId: string; userName: string }) {
  stopWaitingPayment()
  const ctrl = new AbortController()
  paymentAbort = ctrl
  waitingPaymentRef.value = true
  const deadline = Date.now() + PAYMENT_WAIT_MS
  try {
    while (Date.now() < deadline && !ctrl.signal.aborted) {
      await sleep(3500)
      if (ctrl.signal.aborted) return
      const fresh = await LicenseManager.verifyFromServer(account).catch(() => null)
      if (fresh && fresh.type !== 'free' && LicenseManager.isUsable(fresh)) {
        await LicenseManager.save(fresh).catch(() => undefined)
        licenseRef.value = fresh
        showMessage(t('licenseActivatedMsg', '已开通{plan}，权益已生效', { plan: getPlanLabel(fresh.type) }), 3000, 'info')
        return
      }
    }
  } finally {
    if (paymentAbort === ctrl) {
      paymentAbort = null
      waitingPaymentRef.value = false
    }
  }
}

export async function loadLicenseState(force = false) {
  const user = await LicenseManager.getUser()
  accountRef.value = user
  if (!user) {
    licenseRef.value = null
    return null
  }
  processingRef.value = true
  try {
    const current = await LicenseManager.syncForStore(force, user, local => { licenseRef.value = local })
    licenseRef.value = current
    return current
  } finally {
    processingRef.value = false
  }
}

const cancelBind = () => {
  bindingAbort?.abort()
  bindingAbort = null
  qrRef.value = null
  processingRef.value = false
  stopWaitingPayment()
}

const bind = async () => {
  cancelBind()
  const ctrl = new AbortController()
  bindingAbort = ctrl
  processingRef.value = true
  qrRef.value = { data: '', expiresAt: '' }
  try {
    const synced = await LicenseManager.bind(ctrl.signal, value => { qrRef.value = value })
    if (ctrl.signal.aborted) return
    qrRef.value = null
    if (!synced) return showMessage(t('licenseQrExpired', '绑定二维码已失效，请重新生成'), 3000, 'error')
    await LicenseManager.save(synced)
    accountRef.value = { userId: synced.userId, userName: synced.userName, avatar: accountRef.value?.avatar || '' }
    licenseRef.value = synced
    if (synced.type !== 'free') {
      showMessage(t('licenseBindSynced', '绑定成功，已同步{plan}', { plan: getPlanLabel(synced.type) }), 2500, 'info')
    } else {
      showMessage(t('licenseBindWaiting', '账号已绑定，在小程序开通会员后将自动生效'), 3500, 'info')
      void waitForPayment({ userId: synced.userId, userName: synced.userName })
    }
  } catch (error) {
    if (!ctrl.signal.aborted) {
      qrRef.value = null
      showMessage(error instanceof TypeError ? t('licenseNetworkError', '会员服务连接失败，请检查网络后重试') : (error instanceof Error ? error.message : t('licenseBindFailed', '扫码绑定失败')), 3000, 'error')
    }
  } finally {
    if (bindingAbort === ctrl) {
      bindingAbort = null
      processingRef.value = false
    }
  }
}

const recover = async () => {
  stopWaitingPayment()
  processingRef.value = true
  try {
    const user = await LicenseManager.getUser()
    accountRef.value = user
    if (!user) return showMessage(t('licenseNoSiyuanAccount', '未检测到当前思源账号，请先在思源设置中登录账号'), 3000, 'error')
    const synced = await LicenseManager.verifyFromServer(user)
    if (!synced) {
      await LicenseManager.clearStored()
      licenseRef.value = null
      return showMessage(t('licenseNotBound', '当前账号尚未绑定小程序，请先扫码绑定'), 3000, 'error')
    }
    await LicenseManager.save(synced)
    licenseRef.value = synced
    if (synced.type === 'free') return showMessage(t('licenseBoundFree', '账号已绑定，当前为基础版'), 2500, 'info')
    void LicenseManager.reportUsage(synced)
    showMessage(t('licenseSynced', '会员权益已同步'), 2500, 'info')
  } catch (error) {
    showMessage(error instanceof Error ? error.message : t('licenseSyncFailed', '同步权益失败'), 3000, 'error')
  } finally {
    processingRef.value = false
  }
}

export function openMembershipPanel() {
  const win = window as any
  if (typeof win._sy_plugin_sample?.openSetting === 'function') win._sy_plugin_sample.openSetting(true)
  else win._openLicense?.()
}

export function showUpgradePrompt(featureOrLabel: string, customLabel?: string) {
  const rule = (PAID_FEATURES as Record<string, { plan: LicensePlan; label: string }>)[featureOrLabel]
  const name = customLabel || (rule ? t(`licenseFeature_${featureOrLabel.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`, rule.label) : featureOrLabel)
  const msg = rule
    ? t('licenseFeatureRequiresPlan', '「{name}」需要{plan}及以上权限', { name, plan: getPlanLabel(rule.plan) })
    : t('licenseFeatureRequiresMember', '「{name}」需要相应会员权限', { name })
  const viewBtn = t('licenseViewMembership', '查看会员')
  showMessage(
    `${msg}<div style="margin-top:12px;text-align:right"><button class="b3-button b3-button--text" onclick="(window._sy_plugin_sample?.openSetting?.(true) ?? window._openLicense?.())">${viewBtn}</button></div>`,
    0,
    'info',
  )
}

export const canUseFeature = (feature: string) => LicenseManager.can(feature, licenseRef.value)

export function guardFeature(feature: FeatureKey | string, customLabel?: string): boolean {
  if (canUseFeature(feature)) return true
  showUpgradePrompt(feature, customLabel)
  return false
}

const sharedStore = {
  license: licenseRef,
  account: accountRef,
  status: licenseStatus,
  userAvatar: userAvatarRef,
  qr: qrRef,
  processing: processingRef,
  waitingPayment: waitingPaymentRef,
  bind,
  cancelBind,
  recover,
  can: canRef,
  guard: guardFeature,
  showUpgrade: showUpgradePrompt,
}

export function useLicense(_i18n?: any) {
  if (!initialized) {
    initialized = true
    void loadLicenseState(false)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || licenseStatus.value === 'active') return
        if (Date.now() - lastVisibilitySyncAt < 15_000) return
        lastVisibilitySyncAt = Date.now()
        void loadLicenseState(true)
      })
    }
  }
  return sharedStore
}
