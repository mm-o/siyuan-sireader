import { readFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vitest'
import ts from 'typescript'

afterEach(() => vi.unstubAllGlobals())

test('fixed EPUBs bypass flow configuration and injected typography', () => {
  const source = readFileSync('src/epub/reader.ts', 'utf8')
  const ast = ts.createSourceFile('reader.ts', source, ts.ScriptTarget.Latest, true)
  for (const name of ['configureView', 'applyCustomCSS']) {
    const node = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name)!
    const script = ts.transpileModule(node.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
    const applyVisualFilter = vi.fn()
    const fn = new Function('applyVisualFilter', `${script};return ${name}`)(applyVisualFilter)
    const setStyles = vi.fn()
    const setAttribute = vi.fn()
    fn({ isFixedLayout: true, renderer: { setStyles, setAttribute } }, { visualSettings: {} })
    expect(setStyles).not.toHaveBeenCalled()
    expect(setAttribute).not.toHaveBeenCalled()
  }
})

test('resize delivery is deferred, coalesced, size-aware, and cancelled on disconnect', async () => {
  let deliver!: (entries: any[]) => void
  const frames = new Map<number, Function>()
  let id = 0
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class { constructor(callback: any) { deliver = callback } disconnect = disconnect })
  vi.stubGlobal('requestAnimationFrame', (callback: Function) => { frames.set(++id, callback); return id })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  const { observeResize } = await import('../node_modules/foliate-js/resize-observer.js')
  const update = vi.fn()
  const observer = observeResize(update)
  const target = { isConnected: true }
  const entry = (width: number) => [{ target, contentRect: { width, height: 100 } }]
  deliver(entry(100)); deliver(entry(200))
  expect(update).not.toHaveBeenCalled()
  expect(frames.size).toBe(1)
  const run = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()) }
  run()
  expect(update).toHaveBeenCalledTimes(1)
  deliver(entry(200)); run()
  expect(update).toHaveBeenCalledTimes(1)
  deliver(entry(0)); run()
  deliver(entry(200)); run()
  expect(update).toHaveBeenCalledTimes(1)
  deliver(entry(300)); run()
  expect(update).toHaveBeenCalledTimes(2)
  deliver(entry(400)); observer.disconnect(); run()
  expect(disconnect).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledTimes(2)
  deliver(entry(500)); run()
  expect(update).toHaveBeenCalledTimes(2)
})
test('paginator disconnects every observed target when destroyed', () => {
  const source = readFileSync('node_modules/foliate-js/paginator.js', 'utf8')
  expect(source).not.toContain('this.#observer.unobserve(this)')
  expect(source).toContain('this.#observer.disconnect()')
})

test('reader stops layout and settings listeners before awaiting persistence', async () => {
  const source = readFileSync('src/epub/reader.ts', 'utf8')
  const ast = ts.createSourceFile('reader.ts', source, ts.ScriptTarget.Latest, true)
  const reader = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'FoliateReader') as ts.ClassDeclaration
  const method = reader.members.find(node => node.name?.getText(ast) === 'destroy')!.getText(ast)
  const script = ts.transpileModule(`const lifecycle = { ${method} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const destroy = new Function('diagnosticLog', 'readText', `${script}; return lifecycle.destroy`)(vi.fn(), (value: any) => value)
  const removeEventListener = vi.fn()
  vi.stubGlobal('window', { removeEventListener })
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const context = { destroyed: false, onSettingsChanged: vi.fn(), themeObserver: { disconnect: vi.fn() }, eventListeners: new Map(),
    marks: { destroy: () => pending }, view: { close: vi.fn(), remove: vi.fn(), book: { destroy: vi.fn() } } }
  const closing = destroy.call(context)
  expect(context.view.close).toHaveBeenCalledTimes(1)
  expect(removeEventListener).toHaveBeenCalledWith('sireaderSettingsUpdated', context.onSettingsChanged)
  release()
  await closing
  await destroy.call(context)
  expect(context.view.close).toHaveBeenCalledTimes(1)
  expect(context.view.remove).toHaveBeenCalledTimes(1)
})

test('mark deletion cleans the reader before waiting for block synchronization', () => {
  const source = readFileSync('src/marks/MarkManager.ts', 'utf8')
  const method = source.match(/async deleteMark\(idOrKey:string\|any\):Promise<boolean>\{([\s\S]*?)\n  \}\r?\n\s*async addBookmark/)?.[1]
  expect(method).toBeTruthy()
  expect(method).toContain('void this.queueAutoSyncDelete(m)')
  expect(method).not.toContain('await this.queueAutoSyncDelete(m)')
  expect(method!.indexOf('cleanTooltips(m.id)')).toBeLessThan(method!.indexOf('void this.queueAutoSyncDelete(m)'))
})

test('epub toc reopens the current chapter ancestors', () => {
  const source = readFileSync('src/components/ReaderToc.vue', 'utf8')
  expect(source).toContain('hasCurrentDescendant(item.subitems, href) && next[key] !== true')
})

test('epub reader exposes a bottom percentage jump control', () => {
  const source = readFileSync('src/components/Reader.vue', 'utf8')
  expect(source).toContain('reader-progress-jump')
  expect(source).toContain('submitProgressJump')
})

test('EPUB font settings match Readest without flattening book typography', () => {
  const reader = readFileSync('src/epub/reader.ts', 'utf8')
  const typography = readFileSync('src/epub/helpers.ts', 'utf8')
  const settings = readFileSync('src/composables/useSetting.ts', 'utf8')
  const ui = readFileSync('src/components/Settings.vue', 'utf8')
  expect(settings).toContain('overrideFont?: boolean')
  expect(ui).toContain("key:'overrideFont'")
  expect(reader).toContain('font-family:${font}!important')
  expect(reader).not.toContain('font-family:revert!important')
  expect(typography).toContain('[style*="font-size: 16px"],[style*="font-size:16px"]{font-size:1rem!important}')
  expect(reader).not.toContain('font-size:inherit!important')
})
test('EPUB footer metrics are individually controlled by layout settings', () => {
  const settings = readFileSync('src/composables/useSetting.ts', 'utf8')
  const reader = readFileSync('src/components/Reader.vue', 'utf8')
  const zh = JSON.parse(readFileSync('src/i18n/zh_CN.json', 'utf8'))
  const en = JSON.parse(readFileSync('src/i18n/en_US.json', 'utf8'))
  for (const key of ['showRemainingTime', 'showCurrentBatteryStatus']) {
    expect(settings).toMatch(new RegExp(`c\\('${key}'\\)`))
    expect(settings).toMatch(new RegExp(`${key}:\\s*boolean`))
    expect(reader).toContain(`layout?.${key}`)
    expect(settings).toMatch(new RegExp(`${key}:\\s*false`))
    expect(typeof zh[key]).toBe('string')
    expect(typeof en[key]).toBe('string')
  }
})

test('configureView lets single/scroll fill available width and leaves double-page auto-column to foliate', () => {
  const source = readFileSync('src/epub/reader.ts', 'utf8')
  const ast = ts.createSourceFile('reader.ts', source, ts.ScriptTarget.Latest, true)
  const extract = (name: string) => {
    const node = ast.statements.find(n => (ts.isFunctionDeclaration(n) && n.name?.text === name)
      || (ts.isVariableStatement(n) && n.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === name)))!
    return ts.transpileModule(node.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  }
  const configureView = new Function(
    'isMobile', 'applyVisualFilter', 'applyViewTheme', 'getTheme',
    `${extract('setAttr')};${extract('getLayoutMetrics')};${extract('configureView')};return configureView`,
  )(() => false, vi.fn(), vi.fn(), () => ({}))

  const makeEl = () => {
    const attrs = new Map<string, string>()
    return {
      attrs,
      hasAttribute: (k: string) => attrs.has(k),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
    }
  }
  const run = (viewMode: string) => {
    const renderer = makeEl()
    const view = { ...makeEl(), isFixedLayout: false, renderer }
    configureView(view, { viewMode, pageAnimation: 'none', layoutSettings: { marginTopPx: 44, marginBottomPx: 44, marginLeftPx: 16, marginRightPx: 16, gapPercent: 5 }, visualSettings: {} })
    return renderer.attrs
  }

  // 单页/滚动放开 max-inline-size 且不叠加分栏 gap，由左右边距精确控制宽度
  expect(run('single').get('max-inline-size')).toBe('10000px')
  expect(run('single').get('max-column-count')).toBe('1')
  expect(run('single').get('gap')).toBe('0%')
  expect(run('scroll').get('max-inline-size')).toBe('10000px')
  expect(run('scroll').get('gap')).toBe('0%')
  // 双页不覆盖 max-inline-size（交给 foliate 原生 720px 自适应双栏/窄屏退单栏），且应用分栏间距
  expect(run('double').get('max-column-count')).toBe('2')
  expect(run('double').has('max-inline-size')).toBe(false)
  expect(run('double').get('gap')).toBe('5%')
})

test('reloaded iframe after tab reparenting recovers directly at saved CFI without jumping', async () => {
  const source = readFileSync('src/epub/reader.ts', 'utf8')
  const ast = ts.createSourceFile('reader.ts', source, ts.ScriptTarget.Latest, true)
  const reader = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'FoliateReader') as ts.ClassDeclaration
  const member = (name: string) => reader.members.find(m => m.name?.getText(ast) === name)!.getText(ast)
  const script = ts.transpileModule(
    `class Harness { ${member('hasReloadedIframe')}; ${member('reloadRenderer')}; }`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText
  const Harness = new Function(`${script}; return Harness`)()

  const loadedDoc = {} as Document
  const reloadedDoc = {} as Document
  const frames = [{ style: { visibility: 'visible' }, contentDocument: loadedDoc }]
  const book = { sections: [] }
  const view = {
    book,
    lastLocation: { cfi: 'epubcfi(/6/8!/4/2/1:0)' },
    renderer: { shadowRoot: { querySelectorAll: () => frames } },
    close: vi.fn(),
    open: vi.fn(async () => {}),
    init: vi.fn(async () => {}),
  }
  const inst = Object.assign(new Harness(), {
    destroyed: false,
    reloading: false,
    lastCfi: 'epubcfi(/6/8!/4/2/1:0)',
    loadedDocs: new WeakSet([loadedDoc]),
    view,
    applySettings: vi.fn(),
  })

  // 正常分页场景（文档仍在 loadedDocs 中）不触发重建
  expect(inst.hasReloadedIframe()).toBe(false)
  // 隐藏的预加载 iframe 不误判
  frames[0] = { style: { visibility: 'hidden' }, contentDocument: reloadedDoc }
  expect(inst.hasReloadedIframe()).toBe(false)
  // DOM 移动导致可见 iframe 文档被浏览器重载时精准命中，并直接用 lastLocation 原地恢复
  frames[0] = { style: { visibility: 'visible' }, contentDocument: reloadedDoc }
  expect(inst.hasReloadedIframe()).toBe(true)
  await inst.reloadRenderer()
  expect(view.close).toHaveBeenCalledTimes(1)
  expect(view.open).toHaveBeenCalledWith(book)
  expect(inst.applySettings).toHaveBeenCalledTimes(1)
  expect(view.init).toHaveBeenCalledWith({ lastLocation: 'epubcfi(/6/8!/4/2/1:0)' })
})

test('parseMarkShortcut maps colors, styles, note and editable Alt shortcuts', async () => {
  const { parseMarkShortcut } = await import('../src/utils/keyboard')
  const key = (k: string, extra: Partial<KeyboardEvent> = {}) => ({
    key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false,
    target: { tagName: 'DIV', isContentEditable: false },
    composedPath: () => [{ tagName: 'DIV', isContentEditable: false }],
    ...extra,
  } as unknown as KeyboardEvent)
  const inInput = { composedPath: () => [{ tagName: 'TEXTAREA', isContentEditable: false }] as any }

  expect(parseMarkShortcut(key('1'))).toEqual({ colorIndex: 0 })
  expect(parseMarkShortcut(key('0'))).toEqual({ colorIndex: 9 })
  expect(parseMarkShortcut(key('h'))).toEqual({ style: 'highlight' })
  expect(parseMarkShortcut(key('U'))).toEqual({ style: 'underline' })
  expect(parseMarkShortcut(key('o'))).toEqual({ style: 'outline' })
  expect(parseMarkShortcut(key('w'))).toEqual({ style: 'squiggly' })
  expect(parseMarkShortcut(key('s'))).toEqual({ style: 'strikeout' })
  expect(parseMarkShortcut(key('n'))).toEqual({ action: 'note' })
  expect(parseMarkShortcut(key('f'))).toEqual({ action: 'flashcard' })
  expect(parseMarkShortcut(key('t'))).toEqual({ action: 'translate' })
  expect(parseMarkShortcut(key('d'))).toEqual({ action: 'dict' })
  expect(parseMarkShortcut(key('d', { altKey: true }))).toEqual({})
  expect(parseMarkShortcut(key('1', { ctrlKey: true }))).toBeNull()
  // 编辑态屏蔽单键（不干扰打字），允许 Alt+1~7 / Alt+H/U/O/W 切色切样式
  expect(parseMarkShortcut(key('1', inInput))).toBeNull()
  expect(parseMarkShortcut(key('n', inInput))).toBeNull()
  expect(parseMarkShortcut(key('3', { altKey: true, ...inInput }))).toEqual({ colorIndex: 2 })
  expect(parseMarkShortcut(key('w', { altKey: true, ...inInput }))).toEqual({ style: 'squiggly' })
})
