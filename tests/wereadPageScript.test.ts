// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/core/storage', () => ({ storageEngine: { read: vi.fn(async () => ({})), transact: vi.fn(async () => ({})) } }))

import { createPageBridgeScript, scriptMatchesUrl, wrapPageScript } from '@/core/pageScripts'
import { createWereadPageScript, WEREAD_PAGE_SCRIPT_ID } from '@/weread/pageScript'

const execInWindow = (code: string) => {
  // eslint-disable-next-line no-new-func
  return new Function(code)()
}

describe('weread reader built-in page script', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    window.scrollBy = vi.fn()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    delete (window as any).__sireaderPageBridge
    delete (window as any).sireaderPage
    delete (window as any).__sireaderWereadEnhance
  })

  afterEach(async () => {
    const bridge = (window as any).__sireaderPageBridge
    if (bridge?.runCommand) {
      await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:stopAutoRead`, {})
    }
    vi.useRealTimers()
  })

  it('matches only WeRead web reader URLs', () => {
    const script = createWereadPageScript()
    expect(scriptMatchesUrl(script, 'https://weread.qq.com/web/reader/abc123')).toBe(true)
    expect(scriptMatchesUrl(script, 'https://weread.qq.com/web/reader/abc123kdef456')).toBe(true)
    expect(scriptMatchesUrl(script, 'https://weread.qq.com/web/bookDetail/abc123')).toBe(false)
    expect(scriptMatchesUrl(script, 'https://example.com/book/1')).toBe(false)
  })

  it('registers the More toolbar menu with safe defaults and no hangup/spoofing logic', () => {
    const script = createWereadPageScript()
    expect(script.code).not.toContain('mousemove')
    expect(script.code).not.toContain('hangup')

    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))

    const snapshot = (window as any).__sireaderPageBridge.dump()
    expect(snapshot.toolbarItems).toHaveLength(1)
    const more = snapshot.toolbarItems[0]
    expect(more.id).toBe(`${WEREAD_PAGE_SCRIPT_ID}:more`)
    expect(more.icon).toBe('#iconMore')
    expect(more.text).toBeUndefined()

    const titles = more.menu.filter((item: any) => item.type !== 'separator').map((item: any) => item.title)
    expect(titles).toEqual([
      '阅读增强',
      '开始自动阅读',
      '暂停自动阅读',
      '自动阅读模式',
      '滚动速度',
      '翻页间隔',
      '章首停留',
      '定时暂停',
      '背景颜色',
      '宽屏显示',
      '页脚按钮',
      '沉浸式阅读',
      '隐藏滚动条',
      '空格翻页',
      '自动翻页',
      '屏幕常亮',
    ])

    expect(snapshot.state).toMatchObject({
      autoReadRunning: false,
      autoReadMode: 'smooth',
      scrollSpeed: 1,
      pageInterval: 20000,
      chapterDelay: 0,
      timerMinutes: 30,
      bgColorLabel: '默认',
      wideModeLabel: '默认',
      footerButtonLabel: '显示',
      immersive: false,
      hideScrollbar: true,
      spaceTurnPage: true,
      autoNextChapter: false,
      keepAwake: false,
    })
  })

  it('updates styles (including right-pinned readerControls in wide mode), persisted settings, and auto-read timer', async () => {
    const script = createWereadPageScript()
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))
    const bridge = (window as any).__sireaderPageBridge

    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'bgColor', value: 'almond' })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'wideMode', value: 'wider' })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleSetting`, { key: 'showFooterButton' })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleSetting`, { key: 'immersive' })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'scrollSpeed', value: 3 })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'timerMinutes', value: 15 })
    const started = await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleAutoRead`, {})

    expect(started.state).toMatchObject({
      bgColor: 'almond',
      bgColorLabel: '杏仁黄',
      wideMode: 'wider',
      wideModeLabel: '宽屏',
      showFooterButton: false,
      footerButtonLabel: '隐藏',
      immersive: true,
      scrollSpeed: 3,
      timerMinutes: 15,
      autoReadRunning: true,
    })
    expect(started.settings[WEREAD_PAGE_SCRIPT_ID]).toMatchObject({
      bgColor: 'almond',
      wideMode: 'wider',
      showFooterButton: false,
      immersive: true,
      scrollSpeed: 3,
      timerMinutes: 15,
    })

    const styleNode = document.getElementById(`sireader-page-style-${WEREAD_PAGE_SCRIPT_ID}-weread-enhance`)
    expect(styleNode?.textContent).toContain('#faf3e0')
    expect(styleNode?.textContent).toContain('1320px')
    expect(styleNode?.textContent).toContain('.readerControls { left: auto !important; right: 20px !important;')
    expect(styleNode?.textContent).toContain('.readerFooter')
    expect(styleNode?.textContent).toContain('opacity: 0 !important')
    expect(styleNode?.textContent).toContain('scrollbar-width: none !important')

    // Timer pause automatically stops auto-reading after 15 minutes
    vi.advanceTimersByTime(15 * 60 * 1000)
    expect(bridge.dump().state.autoReadRunning).toBe(false)
  })

  it('automatically stops auto-reading when the page becomes hidden to prevent background automation', async () => {
    const script = createWereadPageScript()
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))
    const bridge = (window as any).__sireaderPageBridge

    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleAutoRead`, {})
    expect(bridge.dump().state.autoReadRunning).toBe(true)

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))

    expect(bridge.dump().state.autoReadRunning).toBe(false)
  })

  it('switches WeRead theme both ways when choosing light or dark background presets', async () => {
    const toggleBtn = document.createElement('button')
    toggleBtn.className = 'readerControls_item white'
    const onClick = vi.fn(() => {
      const nextLight = !document.body.classList.contains('wr_whiteTheme')
      document.body.classList.toggle('wr_whiteTheme', nextLight)
      toggleBtn.className = nextLight ? 'readerControls_item dark' : 'readerControls_item white'
    })
    toggleBtn.addEventListener('click', onClick)
    document.body.appendChild(toggleBtn)

    const script = createWereadPageScript()
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))
    const bridge = (window as any).__sireaderPageBridge

    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'bgColor', value: 'green' })
    vi.advanceTimersByTime(100)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(document.body.classList.contains('wr_whiteTheme')).toBe(true)
    const styleNode = document.getElementById(`sireader-page-style-${WEREAD_PAGE_SCRIPT_ID}-weread-enhance`)
    expect(styleNode?.textContent).toContain('#e8f5e9')
    expect(styleNode?.textContent).toContain('.wr_horizontalReader')

    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'bgColor', value: 'dark-midnight' })
    vi.advanceTimersByTime(100)
    expect(onClick).toHaveBeenCalledTimes(2)
    expect(document.body.classList.contains('wr_whiteTheme')).toBe(false)
    expect(styleNode?.textContent).toContain('body:not(.wr_whiteTheme)')
    expect(styleNode?.textContent).toContain('#141b26')
  })

  it('stays idempotent across repeated injections on in-page navigation', async () => {
    const script = createWereadPageScript()
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))
    const bridge = (window as any).__sireaderPageBridge
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleAutoRead`, {})

    execInWindow(createPageBridgeScript(bridge.dump().settings))
    execInWindow(wrapPageScript(script))

    const after = (window as any).__sireaderPageBridge.dump()
    expect(after.toolbarItems).toHaveLength(1)
    expect(after.state.autoReadRunning).toBe(true)
  })

  it('localizes menu titles, labels and units using i18n', () => {
    const en = {
      wereadMenu_more: 'More',
      wereadMenu_startAutoRead: 'Auto Read',
      wereadMenu_timerPause: 'Auto Pause Timer',
      wereadMenu_unitMinutes: ' min',
      wereadMenu_bgDefault: 'Default',
      wereadMenu_wideDefault: 'Default',
      wereadMenu_show: 'Show',
    }
    const script = createWereadPageScript(en)
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))

    const snapshot = (window as any).__sireaderPageBridge.dump()
    expect(snapshot.toolbarItems[0].title).toBe('More')
    expect(snapshot.toolbarItems[0].menu[2].title).toBe('Auto Read')
    expect(snapshot.toolbarItems[0].menu.find((m: any) => m.id === 'timer-pause')?.unit).toBe(' min')
    expect(snapshot.state).toMatchObject({
      bgColorLabel: 'Default',
      wideModeLabel: 'Default',
      footerButtonLabel: 'Show',
    })
  })

  it('disables all styles and auto-read via master toggle and restores previous settings when re-enabled', async () => {
    const script = createWereadPageScript()
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))
    const bridge = (window as any).__sireaderPageBridge

    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'bgColor', value: 'almond' })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'wideMode', value: 'wider' })
    await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleAutoRead`, {})

    const styleNode = document.getElementById(`sireader-page-style-${WEREAD_PAGE_SCRIPT_ID}-weread-enhance`)
    expect(styleNode?.textContent).toContain('#faf3e0')
    expect(bridge.dump().state.autoReadRunning).toBe(true)

    // Turn off master switch -> clears injected styles & stops auto-read, preserves saved settings
    const disabled = await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleSetting`, { key: 'enabled' })
    expect(disabled.state.enabled).toBe(false)
    expect(disabled.state.autoReadRunning).toBe(false)
    expect(styleNode?.textContent).toBe('')
    expect(disabled.settings[WEREAD_PAGE_SCRIPT_ID]).toMatchObject({ bgColor: 'almond', wideMode: 'wider', enabled: false })

    // Turn back on -> restores previous styles automatically
    const restored = await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:toggleSetting`, { key: 'enabled' })
    expect(restored.state.enabled).toBe(true)
    expect(styleNode?.textContent).toContain('#faf3e0')
    expect(styleNode?.textContent).toContain('1320px')
  })

  it('follows SiYuan theme & background mutually exclusively with fixed background presets', async () => {
    const toggleBtn = document.createElement('button')
    toggleBtn.className = 'readerControls_item dark'
    document.body.classList.add('wr_whiteTheme')
    const onClick = vi.fn(() => {
      const nextLight = !document.body.classList.contains('wr_whiteTheme')
      document.body.classList.toggle('wr_whiteTheme', nextLight)
      toggleBtn.className = nextLight ? 'readerControls_item dark' : 'readerControls_item white'
    })
    toggleBtn.addEventListener('click', onClick)
    document.body.appendChild(toggleBtn)

    const script = createWereadPageScript()
    execInWindow(createPageBridgeScript())
    execInWindow(wrapPageScript(script))
    const bridge = (window as any).__sireaderPageBridge
    const enhance = (window as any).__sireaderWereadEnhance

    enhance.setHostTheme({ theme: 'dark', color: '#21222c', surface: '#282a36', border: '#44475a' })
    const res = await bridge.runCommand(`${WEREAD_PAGE_SCRIPT_ID}:setOption`, { key: 'bgColor', value: 'follow-siyuan' })
    vi.advanceTimersByTime(100)

    expect(res.state.bgColorLabel).toBe('跟随思源')
    expect(onClick).toHaveBeenCalledTimes(1)
    const styleNode = document.getElementById(`sireader-page-style-${WEREAD_PAGE_SCRIPT_ID}-weread-enhance`)
    expect(styleNode?.textContent).toContain('#21222c')
    expect(styleNode?.textContent).toContain('body:not(.wr_whiteTheme)')

    // Live SiYuan theme switch updates WeRead immediately
    enhance.setHostTheme({ theme: 'light', color: '#f8f9fa', surface: '#eef0f2', border: '#dcdfe4' })
    expect(onClick).toHaveBeenCalledTimes(2)
    expect(styleNode?.textContent).toContain('#f8f9fa')
    expect(styleNode?.textContent).toContain('body.wr_whiteTheme')
  })
})
