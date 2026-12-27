import { registerPageScript, unregisterPageScript, type PageScript, type PageScriptMenuItem } from '@/core/pageScripts'

export const WEREAD_PAGE_SCRIPT_ID = 'weread-reader-enhance'

type I18nMap = Record<string, string> | undefined
type BgPreset = { id: string; label: string; theme: '' | 'light' | 'dark'; color: string; surface: string; border: string }

const tr = (i18n: I18nMap, key: string, fallback: string) => i18n?.[key] || fallback

const createBgPresets = (i18n?: I18nMap): BgPreset[] => [
  { id: 'default', label: tr(i18n, 'wereadMenu_bgDefault', '默认'), theme: '', color: '#ffffff', surface: '#f7f8fa', border: '#e6e8eb' },
  { id: 'follow-siyuan', label: tr(i18n, 'wereadMenu_bgFollowSiyuan', '跟随思源'), theme: '', color: '', surface: '', border: '' },
  { id: 'almond', label: tr(i18n, 'wereadMenu_bgAlmond', '杏仁黄'), theme: 'light', color: '#faf3e0', surface: '#f3e9cf', border: '#e5d8b8' },
  { id: 'green', label: tr(i18n, 'wereadMenu_bgGreen', '豆沙绿'), theme: 'light', color: '#e8f5e9', surface: '#dcecd9', border: '#c7dec4' },
  { id: 'parchment', label: tr(i18n, 'wereadMenu_bgParchment', '羊皮纸'), theme: 'light', color: '#f4ecd8', surface: '#ebe0c5', border: '#dccdad' },
  { id: 'gray', label: tr(i18n, 'wereadMenu_bgGray', '极光灰'), theme: 'light', color: '#f2f3f5', surface: '#e8eaee', border: '#d8dce2' },
  { id: 'ice', label: tr(i18n, 'wereadMenu_bgIce', '冰川蓝'), theme: 'light', color: '#edf3f8', surface: '#e1ebf3', border: '#cddce8' },
  { id: 'dark-charcoal', label: tr(i18n, 'wereadMenu_bgDarkCharcoal', '炭黑深色'), theme: 'dark', color: '#1c1c1e', surface: '#262629', border: '#38383c' },
  { id: 'dark-midnight', label: tr(i18n, 'wereadMenu_bgDarkMidnight', '午夜深蓝'), theme: 'dark', color: '#141b26', surface: '#1c2635', border: '#2b394d' },
  { id: 'dark-forest', label: tr(i18n, 'wereadMenu_bgDarkForest', '墨绿护眼'), theme: 'dark', color: '#141e19', surface: '#1c2a23', border: '#2a3e34' },
  { id: 'dark-sepia', label: tr(i18n, 'wereadMenu_bgDarkSepia', '暖褐夜读'), theme: 'dark', color: '#1f1b18', surface: '#2a2420', border: '#3d342e' },
]

const createWideModes = (i18n?: I18nMap) => [
  { id: 'default', label: tr(i18n, 'wereadMenu_wideDefault', '默认'), width: '' },
  { id: 'wide', label: tr(i18n, 'wereadMenu_wideWide', '较宽'), width: '1120px' },
  { id: 'wider', label: tr(i18n, 'wereadMenu_wideWider', '宽屏'), width: '1320px' },
  { id: 'full', label: tr(i18n, 'wereadMenu_wideFull', '全宽'), width: '96vw' },
]

const DEFAULTS = {
  enabled: true,
  autoReadMode: 'smooth',
  scrollSpeed: 1,
  pageInterval: 20000,
  chapterDelay: 0,
  timerMinutes: 30,
  bgColor: 'default',
  wideMode: 'default',
  showFooterButton: true,
  immersive: false,
  hideScrollbar: true,
  spaceTurnPage: true,
  autoNextChapter: false,
  keepAwake: false,
}

const cmd = (name: string) => `${WEREAD_PAGE_SCRIPT_ID}:${name}`
const optionChildren = (key: string, items: Array<{ value: unknown; title: string }>): PageScriptMenuItem[] =>
  items.map(({ value, title }) => ({
    id: `${key}-${value}`,
    title,
    valueKey: key,
    activeValue: value,
    command: cmd('setOption'),
    payload: { key, value },
  }))

const createWereadMenu = (i18n?: I18nMap): PageScriptMenuItem[] => {
  const unitMinutes = tr(i18n, 'wereadMenu_unitMinutes', '分钟')
  const bgPresets = createBgPresets(i18n)
  const lightItems = bgPresets.filter(p => p.theme !== 'dark')
  const darkItems = bgPresets.filter(p => p.theme === 'dark')
  return [
    { id: 'master-enabled', title: tr(i18n, 'wereadMenu_enabled', '阅读增强'), type: 'checkbox', activeKey: 'enabled', command: cmd('toggleSetting'), payload: { key: 'enabled' } },
    { id: 'sep-0', title: '', type: 'separator' },
    { id: 'start-auto-read', title: tr(i18n, 'wereadMenu_startAutoRead', '开始自动阅读'), type: 'checkbox', activeKey: 'autoReadRunning', command: cmd('toggleAutoRead') },
    { id: 'pause-auto-read', title: tr(i18n, 'wereadMenu_pauseAutoRead', '暂停自动阅读'), description: tr(i18n, 'wereadMenu_pauseAutoReadDesc', 'Alt+R 快捷切换'), command: cmd('stopAutoRead') },
    {
      id: 'auto-read-mode',
      title: tr(i18n, 'wereadMenu_autoReadMode', '自动阅读模式'),
      valueKey: 'autoReadMode',
      children: optionChildren('autoReadMode', [
        { value: 'smooth', title: tr(i18n, 'wereadMenu_modeSmooth', 'smooth（平滑滚动）') },
        { value: 'page', title: tr(i18n, 'wereadMenu_modePage', 'page（定时翻页）') },
      ]),
    },
    { id: 'scroll-speed', title: tr(i18n, 'wereadMenu_scrollSpeed', '滚动速度'), valueKey: 'scrollSpeed', unit: 'px', children: optionChildren('scrollSpeed', [0.5, 1, 2, 3, 5, 8].map(value => ({ value, title: `${value}px` }))) },
    { id: 'page-interval', title: tr(i18n, 'wereadMenu_pageInterval', '翻页间隔'), valueKey: 'pageInterval', unit: 'ms', children: optionChildren('pageInterval', [10000, 15000, 20000, 30000, 45000, 60000].map(value => ({ value, title: `${value}ms` }))) },
    { id: 'chapter-delay', title: tr(i18n, 'wereadMenu_chapterDelay', '章首停留'), valueKey: 'chapterDelay', unit: 'ms', children: optionChildren('chapterDelay', [0, 1000, 2000, 3000, 5000, 10000].map(value => ({ value, title: `${value}ms` }))) },
    { id: 'timer-pause', title: tr(i18n, 'wereadMenu_timerPause', '定时暂停'), valueKey: 'timerMinutes', unit: unitMinutes, children: optionChildren('timerMinutes', [15, 30, 45, 60, 90, 120].map(value => ({ value, title: `${value}${unitMinutes}` }))) },
    { id: 'sep-1', title: '', type: 'separator' },
    {
      id: 'bg-color',
      title: tr(i18n, 'wereadMenu_bgColor', '背景颜色'),
      valueKey: 'bgColorLabel',
      children: [
        ...optionChildren('bgColor', lightItems.map(p => ({ value: p.id, title: p.label }))),
        { id: 'bg-sep', title: '', type: 'separator' },
        ...optionChildren('bgColor', darkItems.map(p => ({ value: p.id, title: p.label }))),
      ],
    },
    { id: 'wide-mode', title: tr(i18n, 'wereadMenu_wideMode', '宽屏显示'), valueKey: 'wideModeLabel', children: optionChildren('wideMode', createWideModes(i18n).map(m => ({ value: m.id, title: m.label }))) },
    { id: 'footer-button', title: tr(i18n, 'wereadMenu_footerButton', '页脚按钮'), valueKey: 'footerButtonLabel', command: cmd('toggleSetting'), payload: { key: 'showFooterButton' } },
    { id: 'immersive', title: tr(i18n, 'wereadMenu_immersive', '沉浸式阅读'), type: 'checkbox', activeKey: 'immersive', command: cmd('toggleSetting'), payload: { key: 'immersive' } },
    { id: 'hide-scrollbar', title: tr(i18n, 'wereadMenu_hideScrollbar', '隐藏滚动条'), type: 'checkbox', activeKey: 'hideScrollbar', command: cmd('toggleSetting'), payload: { key: 'hideScrollbar' } },
    { id: 'space-turn-page', title: tr(i18n, 'wereadMenu_spaceTurnPage', '空格翻页'), type: 'checkbox', activeKey: 'spaceTurnPage', command: cmd('toggleSetting'), payload: { key: 'spaceTurnPage' } },
    { id: 'auto-next-chapter', title: tr(i18n, 'wereadMenu_autoNextChapter', '自动翻页'), type: 'checkbox', activeKey: 'autoNextChapter', command: cmd('toggleSetting'), payload: { key: 'autoNextChapter' } },
    { id: 'keep-awake', title: tr(i18n, 'wereadMenu_keepAwake', '屏幕常亮'), type: 'checkbox', activeKey: 'keepAwake', command: cmd('toggleSetting'), payload: { key: 'keepAwake' } },
  ]
}

const buildWereadScriptCode = (i18n?: I18nMap) => {
  const bgPresets = createBgPresets(i18n)
  const wideModes = createWideModes(i18n)
  const labels = {
    more: tr(i18n, 'wereadMenu_more', '更多'),
    show: tr(i18n, 'wereadMenu_show', '显示'),
    hide: tr(i18n, 'wereadMenu_hide', '隐藏'),
    defaultBg: bgPresets[0].label,
    defaultWide: wideModes[0].label,
  }
  return `(() => {
  const api = window.sireaderPage
  if (!api) return

  const DEFAULTS = ${JSON.stringify(DEFAULTS)}
  const BG_PRESETS = ${JSON.stringify(bgPresets)}
  const WIDE_MODES = ${JSON.stringify(wideModes)}
  const LABELS = ${JSON.stringify(labels)}
  const MENU = ${JSON.stringify(createWereadMenu(i18n))}
  const BG_TARGETS = ['#app', '#routerView', '.wr_horizontalReader', '.wr_horizontalReader_app_content', '.readerContent', '.app_content', '.readerChapterContent', '.readerChapterContent_container', '.renderTargetContainer', '.renderTargetContent', '.readerFooter']
  const SURFACE_TARGETS = ['.readerTopBar', '.readerControls_item', '.readerFooter_button']

  const ctrl = window.__sireaderWereadEnhance || (window.__sireaderWereadEnhance = {
    autoReadRunning: false,
    loopTimer: 0,
    pauseTimer: 0,
    resumeAt: 0,
    lastAutoTurnAt: 0,
    lastUrl: location.href,
    scrollRemainder: 0,
    wakeLock: null,
    hostTheme: null,
    listenersBound: false,
    api: null,
  })
  ctrl.api = api

  const readConfig = () => {
    const saved = api.getSettings?.() || {}
    const cfg = { ...DEFAULTS, ...saved }
    if (!saved.bgColor && saved.lightBg) cfg.bgColor = saved.lightBg
    cfg.scrollSpeed = Math.min(8, Math.max(0.5, Number(cfg.scrollSpeed) || DEFAULTS.scrollSpeed))
    cfg.pageInterval = Math.max(10000, Number(cfg.pageInterval) || DEFAULTS.pageInterval)
    cfg.chapterDelay = Math.max(0, Number(cfg.chapterDelay ?? DEFAULTS.chapterDelay) || 0)
    const mins = Number(cfg.timerMinutes)
    cfg.timerMinutes = mins >= 15 && mins <= 120 ? mins : DEFAULTS.timerMinutes
    return cfg
  }

  const labelOf = (list, id, fallback) => list.find(item => item.id === id)?.label || fallback
  const isEditable = t => t instanceof Element && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable || !!t.closest('[contenteditable="true"], .readerNotePanel, .writeReview_textarea, .reader_dialog'))
  const isVisible = el => {
    if (!(el instanceof Element)) return false
    const s = getComputedStyle(el)
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const hasSelection = () => { try { return Boolean(window.getSelection?.()?.toString?.().trim()) } catch { return false } }
  const isAtBottom = () => {
    const el = document.scrollingElement || document.documentElement
    return !!el && el.scrollTop + window.innerHeight >= el.scrollHeight - 12
  }
  const findPager = dir => {
    const btn = document.querySelector(dir === 'next' ? '.renderTarget_pager_button_right' : '.renderTarget_pager_button:not(.renderTarget_pager_button_right)')
    return btn && isVisible(btn) ? btn : null
  }
  const findNextChapter = () => {
    for (const sel of ['.readerFooter_button', '.renderTarget_pager_button_right', '.readerFooter .next', 'button[title*="下一章"]', 'button[aria-label*="下一章"]']) {
      const nodes = Array.from(document.querySelectorAll(sel)).filter(isVisible)
      const hit = nodes.find(el => /下一章|下一页|next/i.test((el.textContent || el.getAttribute('title') || el.getAttribute('aria-label') || '').trim()))
      if (hit) return hit
      if (sel === '.renderTarget_pager_button_right' && nodes[0]) return nodes[0]
    }
    return null
  }
  const turnPage = (dir = 'next') => {
    const pager = findPager(dir)
    if (pager) { pager.click(); return true }
    if (dir === 'next' && isAtBottom()) {
      const next = findNextChapter()
      if (!next) return false
      next.click()
      return true
    }
    window.scrollBy({ top: Math.round(window.innerHeight * 0.85) * (dir === 'next' ? 1 : -1), behavior: 'smooth' })
    return true
  }

  const isLightTheme = () => !!(document.body?.classList?.contains('wr_whiteTheme') || document.documentElement?.classList?.contains('wr_whiteTheme'))
  const switchTheme = target => {
    if (!target || (target === 'light') === isLightTheme()) return
    const items = Array.from(document.querySelectorAll('.readerControls_item'))
    const textOf = el => [el.className, el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent].filter(Boolean).join(' ')
    const btn = document.querySelector(target === 'light' ? '.readerControls_item.white, .readerControls_item.isWhite' : '.readerControls_item.dark, .readerControls_item.isDark')
      || items.find(el => (target === 'light' ? /\\bwhite\\b|浅色|白色|日间|白天|light/i : /\\bdark\\b|深色|夜间|暗黑|黑夜|dark/i).test(textOf(el)))
      || items.find(el => /\\b(white|dark)\\b|浅色|深色|夜间|日间|主题|theme/i.test(textOf(el)))
    btn?.click?.()
    // 兜底：若原生按钮未命中或未切换主题，则写入微信读书官方 wr_theme Cookie 并刷新以重绘 Canvas 文字颜色
    setTimeout(() => {
      if ((target === 'light') === isLightTheme()) return
      const themeVal = target === 'dark' ? 'dark' : 'white'
      try {
        document.cookie = 'wr_theme=' + themeVal + '; path=/; domain=.weread.qq.com; max-age=31536000'
        document.cookie = 'wr_theme=' + themeVal + '; path=/; max-age=31536000'
      } catch {}
      try { location.reload() } catch {}
    }, 260)
  }

  const resolveBg = cfg => cfg.bgColor === 'follow-siyuan' ? ctrl.hostTheme : BG_PRESETS.find(item => item.id === cfg.bgColor)

  const applyStyles = cfg => {
    if (!cfg.enabled) return ctrl.api.addStyle('', 'weread-enhance')
    const css = []
    const bg = resolveBg(cfg)
    if (bg && bg.theme && bg.color) {
      const isLight = bg.theme === 'light'
      const htmlSel = isLight ? 'html.wr_whiteTheme' : 'html:not(.wr_whiteTheme)'
      const bodySel = isLight ? 'body.wr_whiteTheme' : 'body:not(.wr_whiteTheme)'
      css.push(
        [htmlSel, bodySel, ...BG_TARGETS.map(s => bodySel + ' ' + s)].join(', ') + ' { background-color: ' + bg.color + ' !important; }',
        SURFACE_TARGETS.map(s => bodySel + ' ' + s).join(', ') + ' { background-color: ' + (bg.surface || bg.color) + ' !important; border-color: ' + (bg.border || 'transparent') + ' !important; }'
      )
    }
    const wide = WIDE_MODES.find(item => item.id === cfg.wideMode)
    if (wide && wide.width) {
      css.push(
        '.readerContent .app_content, .app_content, .readerTopBar, .readerChapterContent { max-width: ' + wide.width + ' !important; width: min(' + wide.width + ', 96vw) !important; margin-left: auto !important; margin-right: auto !important; }',
        '.renderTargetContainer, .renderTargetContent { max-width: 100% !important; }',
        '.readerControls { left: auto !important; right: 20px !important; margin-left: 0 !important; }'
      )
    }
    if (!cfg.showFooterButton) css.push('.readerFooter, .readerFooter_button, .readerFooter_ending { display: none !important; }')
    if (cfg.immersive) {
      css.push(
        '.readerTopBar, .readerControls, .readerFooter { opacity: 0 !important; transition: opacity 0.22s ease !important; }',
        '.readerTopBar:hover, .readerControls:hover, .readerFooter:hover, .readerTopBar:focus-within, .readerControls:focus-within { opacity: 1 !important; }'
      )
    }
    if (cfg.hideScrollbar) css.push('*, html, body { scrollbar-width: none !important; } *::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }')
    ctrl.api.addStyle(css.join('\\n'), 'weread-enhance')
  }

  const syncState = () => {
    const cfg = readConfig()
    return ctrl.api.setState({
      ...cfg,
      autoReadRunning: ctrl.autoReadRunning,
      bgColorLabel: labelOf(BG_PRESETS, cfg.bgColor, LABELS.defaultBg),
      wideModeLabel: labelOf(WIDE_MODES, cfg.wideMode, LABELS.defaultWide),
      footerButtonLabel: cfg.showFooterButton ? LABELS.show : LABELS.hide,
    })
  }

  const releaseWakeLock = async () => {
    const lock = ctrl.wakeLock
    ctrl.wakeLock = null
    try { await lock?.release?.() } catch {}
  }
  const syncWakeLock = async cfg => {
    if (!cfg.enabled || !cfg.keepAwake) return releaseWakeLock()
    if (document.visibilityState === 'hidden' || ctrl.wakeLock) return
    try {
      ctrl.wakeLock = await navigator.wakeLock?.request?.('screen') || null
      ctrl.wakeLock?.addEventListener?.('release', () => { ctrl.wakeLock = null })
    } catch {}
  }

  const clearTimers = () => {
    if (ctrl.loopTimer) { clearTimeout(ctrl.loopTimer); clearInterval(ctrl.loopTimer); ctrl.loopTimer = 0 }
    if (ctrl.pauseTimer) { clearTimeout(ctrl.pauseTimer); ctrl.pauseTimer = 0 }
  }

  const setAutoRead = running => {
    clearTimers()
    ctrl.scrollRemainder = 0
    const cfg = readConfig()
    if (!running || !cfg.enabled || document.visibilityState === 'hidden') {
      ctrl.autoReadRunning = false
      ctrl.resumeAt = 0
      return syncState()
    }
    ctrl.autoReadRunning = true
    ctrl.pauseTimer = setTimeout(() => { setAutoRead(false) }, cfg.timerMinutes * 60 * 1000)

    const schedulePageTurn = () => {
      if (!ctrl.autoReadRunning) return
      const base = readConfig().pageInterval
      const delay = Math.max(8000, base + Math.round(base * (Math.random() * 0.16 - 0.08)))
      ctrl.loopTimer = setTimeout(() => {
        if (!ctrl.autoReadRunning) return
        if (document.visibilityState === 'hidden') return void setAutoRead(false)
        if (Date.now() < ctrl.resumeAt || hasSelection()) return void schedulePageTurn()
        if (!turnPage('next')) return void setAutoRead(false)
        schedulePageTurn()
      }, delay)
    }

    if (cfg.autoReadMode === 'page' || findPager('next')) {
      schedulePageTurn()
    } else {
      ctrl.loopTimer = setInterval(() => {
        if (!ctrl.autoReadRunning) return
        if (document.visibilityState === 'hidden') return void setAutoRead(false)
        if (Date.now() < ctrl.resumeAt || hasSelection()) return
        const latest = readConfig()
        ctrl.scrollRemainder += latest.scrollSpeed
        const step = Math.floor(ctrl.scrollRemainder)
        if (step >= 1) {
          ctrl.scrollRemainder -= step
          window.scrollBy(0, step)
        }
        if (isAtBottom() && Date.now() - ctrl.lastAutoTurnAt >= 2500) {
          ctrl.lastAutoTurnAt = Date.now()
          const next = findNextChapter()
          if (!next) return void setAutoRead(false)
          next.click()
          if (latest.chapterDelay > 0) ctrl.resumeAt = Date.now() + latest.chapterDelay
        }
      }, 32)
    }
    return syncState()
  }

  if (ctrl.lastUrl !== location.href) {
    ctrl.lastUrl = location.href
    const delay = readConfig().chapterDelay
    if (ctrl.autoReadRunning && delay > 0) ctrl.resumeAt = Date.now() + delay
  }

  if (!ctrl.listenersBound) {
    ctrl.listenersBound = true
    document.addEventListener('keydown', e => {
      if (isEditable(e.target)) return
      const cfg = readConfig()
      if (!cfg.enabled) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault()
        setAutoRead(!ctrl.autoReadRunning)
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault()
        ctrl.api.setSetting('immersive', !cfg.immersive)
        applyStyles(readConfig())
        syncState()
      } else if (cfg.spaceTurnPage && (e.code === 'Space' || e.key === ' ') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        turnPage(e.shiftKey ? 'prev' : 'next')
      }
    }, true)

    window.addEventListener('wheel', () => {
      if (ctrl.autoReadRunning) ctrl.resumeAt = Math.max(ctrl.resumeAt, Date.now() + 2000)
    }, { passive: true })

    window.addEventListener('scroll', () => {
      const cfg = readConfig()
      if (!cfg.enabled || !cfg.autoNextChapter || ctrl.autoReadRunning || !isAtBottom() || Date.now() - ctrl.lastAutoTurnAt < 2500) return
      const next = findNextChapter()
      if (!next) return
      ctrl.lastAutoTurnAt = Date.now()
      next.click()
    }, { passive: true })

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (ctrl.autoReadRunning) setAutoRead(false)
        void releaseWakeLock()
      } else if (readConfig().keepAwake) {
        void syncWakeLock(readConfig())
      }
    })

    window.addEventListener('pagehide', () => { clearTimers(); void releaseWakeLock() })
  }

  const updateSetting = async (key, value) => {
    if (!key || !(key in DEFAULTS)) return syncState()
    api.setSetting(key, value)
    const cfg = readConfig()
    if (key === 'enabled' && !cfg.enabled) setAutoRead(false)
    applyStyles(cfg)
    if ((key === 'bgColor' || key === 'enabled') && cfg.enabled) {
      const targetTheme = resolveBg(cfg)?.theme
      // 延迟 80ms 切换原生主题，确保当前命令先返回并持久化新配置到 page-scripts.json
      if (targetTheme && (targetTheme === 'light') !== isLightTheme()) setTimeout(() => switchTheme(targetTheme), 80)
    }
    if (key === 'wideMode' || key === 'enabled') { try { window.dispatchEvent(new Event('resize')) } catch {} }
    if (key === 'keepAwake' || key === 'enabled') await syncWakeLock(cfg)
    if (ctrl.autoReadRunning) return setAutoRead(true)
    return syncState()
  }

  ctrl.setHostTheme = next => {
    if (!next || typeof next !== 'object') return
    ctrl.hostTheme = next
    const cfg = readConfig()
    if (!cfg.enabled || cfg.bgColor !== 'follow-siyuan') return
    applyStyles(cfg)
    if (next.theme && (next.theme === 'light') !== isLightTheme()) switchTheme(next.theme)
  }

  api.registerCommand({ id: 'toggleAutoRead', run: () => setAutoRead(!ctrl.autoReadRunning) })
  api.registerCommand({ id: 'stopAutoRead', run: () => setAutoRead(false) })
  api.registerCommand({ id: 'setOption', run: p => updateSetting(p?.key, p?.value) })
  api.registerCommand({ id: 'toggleSetting', run: p => updateSetting(p?.key, !readConfig()[p?.key]) })

  api.registerToolbarItem({ id: 'more', title: LABELS.more, icon: '#iconMore', order: 10, activeKey: 'autoReadRunning', menu: MENU })

  const cfg = readConfig()
  applyStyles(cfg)
  if (cfg.keepAwake) void syncWakeLock(cfg)
  if (ctrl.autoReadRunning) setAutoRead(true)
  else syncState()
})()`
}

export const createWereadPageScript = (i18n?: I18nMap): PageScript => ({
  id: WEREAD_PAGE_SCRIPT_ID,
  name: tr(i18n, 'wereadMenu_scriptName', '微信读书阅读增强'),
  enabled: true,
  builtIn: true,
  matches: ['https://weread.qq.com/web/reader/*'],
  code: buildWereadScriptCode(i18n),
})

export const registerWereadPageScript = (i18n?: I18nMap) => registerPageScript(createWereadPageScript(i18n))
export const unregisterWereadPageScript = () => unregisterPageScript(WEREAD_PAGE_SCRIPT_ID)
