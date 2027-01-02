# AGENTS.md

## Purpose

This repository is a SiYuan plugin named `siyuan-sireader` (`SiReader`).
It turns SiYuan into an ebook reader with bookshelf management, PDF/EPUB/TXT reading, annotation, TTS, dictionary/translation, online sources, and WeRead integration.

Use this file as the first-stop map before opening large Vue files.

## Tech Stack

- Runtime: SiYuan plugin API
- Language: TypeScript
- UI: Vue 3.5 single-file components + `pulsoicon-vue` on-demand animated icons (`src/components/ui/MotionIcon.vue`)
- Build: Vite library build, output as a CommonJS SiYuan plugin bundle
- Storage: plain JSON through SiYuan file APIs plus managed files under `/public/siyuan-sireader`
- Local data layer: JSON-backed `ReaderDatabase` in [`src/core/database.ts`](../src/core/database.ts)
- Ebook & Web parsing/rendering: `foliate-js`, EmbedPDF, `jszip`, `defuddle` (RSS/Read Later extraction)
- Tests: Vitest

## Primary Entry Points

- Plugin lifecycle: [`src/index.ts`](../src/index.ts)
- App bootstrap and Vue mount: [`src/main.ts`](../src/main.ts)
- Root app shell and tab registration: [`src/App.vue`](../src/App.vue)
- Main reader UI: [`src/components/Reader.vue`](../src/components/Reader.vue)
- Bookshelf UI: [`src/bookshelf/Bookshelf.vue`](../src/bookshelf/Bookshelf.vue)
- Bookshelf split view: [`src/bookshelf/View.vue`](../src/bookshelf/View.vue)
- Shared shell UI: [`src/components/ui/DockShell.vue`](../src/components/ui/DockShell.vue)
- 「思阅」整页书架: [`src/bookshelf/overview/Overview.vue`](../src/bookshelf/overview/Overview.vue)
- Build config: [`vite.config.ts`](../vite.config.ts)
- Plugin manifest: [`plugin.json`](../plugin.json)

## Directory Map (Feature-First Architecture)

Top-level feature domains (each owns its UI, composables, logic, and helpers):

- [`src/pdf`](../src/pdf): PDF reading, native EmbedPDF annotations, and native SDT reflow PDF (`EmbedPdfReader.vue`, `usePdfReflow.ts`, `pdfBuilder.ts`, `reflow.ts`, `actions.ts`, `annotationImport.ts`, pure `sdt/`).
- [`src/epub`](../src/epub): EPUB reading (`reader.ts`, `types.ts`, `helpers.ts` — active state, typography CSS, text extraction, chapter text, search).
- [`src/tts`](../src/tts): TTS engine, player, offline sherpa-onnx worker/models/JS bindings (`TTSMini.vue`, `TTSEngine.ts`, `TTSPlayer.ts`, `OfflineTTS.ts`, `offlineTTS.worker.ts`, `offlineTTSModels.ts`, `sherpa-onnx/`).
- [`src/marks`](../src/marks): annotations, mark cards/panels, export/copy/note insertion, and Quick Notes (`MarkCard.vue`, `MarkPanel.vue`, `ReaderMarks.vue`, `QuickNotes.vue`, `useReaderMarks.ts`, `MarkManager.ts`, `markPreview.ts`, `copy.ts`, `noteInsert.ts`, `quickNotes.ts`, `quickNotesWindow.ts`).
- [`src/bookshelf`](../src/bookshelf): sidebar bookshelf, 「思阅」full-page overview (`overview/`), shared query/summary helpers (`shared.ts`), book import/opening, and bookshelf manager (`Bookshelf.vue`, `View.vue`, `bookshelf.ts`, `useBookImport.ts`, `bookOpen.ts`).
- [`src/online`](../src/online): online book sources, search, and online reader (`BookSearch.vue`, `OnlineReader.vue`, `HttpSources.ts`).
- [`src/weread`](../src/weread): WeRead agent, context bridge, sync, and UI.
- [`src/rss`](../src/rss): RSS subscriptions & Read Later workbench (`RssHub.vue`, `RssReader.vue`, `RssSidebar.vue`, `RssFeedDialog.vue`, `storage.ts`, `fetcher.ts`, `extractor.ts`, `anchor.ts`, `ttsSource.ts`, `presets.ts`, `types.ts`).
- [`src/dict`](../src/dict): dictionary & hover quick lookup controller.
- [`src/flashcard`](../src/flashcard): selection flashcard cloze/QA creation & rendering helpers.

Shared platform & base layers:

- [`src/components`](../src/components): global shell/entry UI (`Reader.vue`, `ReaderToc.vue`, `Settings.vue`, `Stats.vue`, `Translate.vue`, `ui/DockShell.vue`, `ui/MotionIcon.vue`, `ui/ReaderSplash.vue`).
- [`src/composables`](../src/composables): global settings (`useSetting.ts`) and reading stats (`useStats.ts`).
- [`src/core`](../src/core): shared storage, database, migrations, license, diagnostics, and TXT (`database.ts`, `storage.ts`, `dataMigration.ts`, `legacyDbMigration.ts`, `license.ts`, `diagnostics.ts`, `pageScripts.ts`, `txt/`).
- [`src/utils`](../src/utils): global utilities (`dictionary.ts`, `icon.ts`, `keyboard.ts`, `jump.ts`, `mobile.ts`, `pluginBridge.ts`, `runtimeAssets.ts`, `translator.ts`).
- [`src/i18n`](../src/i18n): locale JSON copied into the plugin package.
- [`docs`](.): supplementary documentation.
- [`patches`](../patches): patched dependency files used by pnpm.

## Runtime Flow

1. [`src/index.ts`](../src/index.ts)
   Detects SiYuan frontend/platform flags, stores the plugin singleton, mounts the app, registers hotkeys, listens for sync/reload events, and cleans up on unload.
2. [`src/main.ts`](../src/main.ts)
   Initializes dictionary/mobile/icon hooks, appends the Vue mount node, creates the Vue app, and owns cleanup callbacks.
3. [`src/App.vue`](../src/App.vue)
   Registers custom tabs, exposes `window.sireader`, intercepts ebook links and `sireader://open` links, opens settings/stats/WeRead/mobile reader views.
4. [`src/utils/bookOpen.ts`](../src/utils/bookOpen.ts)
   Centralizes book opening: online URLs, mobile events, native SiYuan PDF tabs, existing reader tab activation, and custom reader tabs.
5. [`src/components/Reader.vue`](../src/components/Reader.vue)
   Hosts format-specific reader setup, toolbar events, position saving, mark managers, TTS, and cleanup.

## Core Data Model

The plugin revolves around two concepts:

- Books: indexed by URL in `bookshelf.json`, hydrated from per-book records.
- Annotations: EPUB highlights, notes, bookmarks, vocab, plus EmbedPDF native annotation state.

Important files:

- Book and annotation schema/types: [`src/core/database.ts`](../src/core/database.ts)
- Bookshelf operations: [`src/core/bookshelf.ts`](../src/core/bookshelf.ts)
- Managed file/storage helpers: [`src/core/storage.ts`](../src/core/storage.ts)
- PDF migration/EmbedPDF annotation normalization: [`src/core/dataMigration.ts`](../src/core/dataMigration.ts)
- Mark manager: [`src/core/MarkManager.ts`](../src/core/MarkManager.ts)

## Storage Model

Structured JSON uses the official SiYuan file endpoints under /data/storage/petal/siyuan-sireader. Files remain compatible with the former plugin data API paths. The adapter rejects transport/API/JSON errors instead of returning stale Plugin.loadData cache values. Keep per-key serialization and optional same-origin Web Locks; these are not cross-device transactions. There is no active WAL or checksum envelope writer.

ReaderDatabase reads current books/settings/daily files rather than retaining database snapshots. Per-book records remain version 1 at records/<legacy-hash>.json. Releases must not change file identity or trigger automatic backup merges. Unknown future schemas must not be overwritten.

The user-authorized 2026-09-29 repair supplements current shelf records once before mounting readers. Current values win ID conflicts; valid empty lists may receive backup annotations for this repair. Snapshot existing records first, preserve sources, and persist migration.backupRecovery only with a successful record write. Never recover merely because a current read failed. Do not bump this marker for ordinary releases.

PDF uses EmbedPDF transfer items, a single manual commit queue (autoCommit:false), and ID-based persistence of committed events. Preserve binary ctx, unknown legacy records, and standard annotation geometry. URL aliases migrate once. Sync/dataChanges handlers must not restore backups or write data.

When modifying import/storage logic, preserve the current `/public/siyuan-sireader` managed-file model and backward compatibility for old stored paths.

Bookshelf import should stay lightweight. Local batch preview must not read whole native files just to fingerprint or parse basic metadata; use native file path, size, and modified time when available, and only materialize file content when a format-specific parser truly needs it. Keep file import writes conservative for large files so one large book does not freeze the whole batch UI.

Bookshelf remove/delete semantics:

- `移除` removes plugin-managed book files and covers, but keeps per-book reading data and annotations for future re-import matching.
- `彻底删除` removes the book plus reading/annotation data.
- Original external files, remote URLs, `asset://` files, and plugin-private paths should not be deleted by managed-file cleanup.

PDF data also lives in the normal per-book JSON record. Active PDF state should not use `.bin`; old `.bin` files are migration input only and are removed only after all legacy annotations are accounted for.

## Reader Modes

- EPUB/MOBI/AZW3-like flow: [`src/core/epub`](../src/core/epub)
- PDF flow: [`src/pdf`](../src/pdf) (`EmbedPdfReader.vue` + `usePdfReflow.ts` + `pdfBuilder.ts`)

### PDF & SDT Reflow Architecture (EmbedPDF Native)

All PDF code lives inside the single self-contained [`src/pdf/`](../src/pdf) directory, following Zotero's Structured Document Text (SDT) model — **zero `mupdf`, zero `scribe-layout`, zero DOM overlay, zero `@embedpdf/engine` patching**:

1. **Zero-patch Engine Access**: [`src/pdf/sdt/embedPdf.ts`](../src/pdf/sdt/embedPdf.ts) registers `sireaderDocPlugin()` via EmbedPDF's official `plugins` config (`create(ctx)` returning `{ api }`), exposing the live `DocumentHandle` (`pages.list()`, `page(ref).text.get()`, `page(ref).text.layout()`, `page(ref).render.image()`), plus unified visual-row grouping for mixed CJK/Latin font runs and OCR boxes.
2. **Cached Parallel Text + SiYuan OCR Extraction**: [`src/pdf/reflow.ts`](../src/pdf/reflow.ts) (`extractEmbedPdfPageRange`) extracts a small window `[startPage-1..startPage+4]` in parallel with a per-book `BuiltSdtPage` cache (0 ms on revisit). Pages with `< 15` non-whitespace chars automatically render via EmbedPDF and call SiYuan `/api/asset/ocr` (temp PNG deleted immediately in `finally`), converted into PDF page space and merged via Zotero-style right-margin/indent heuristics ([`src/pdf/sdt/build.ts`](../src/pdf/sdt/build.ts)).
3. **Zero-Dep Native Reflow PDF & In-Place Extension**: [`src/pdf/pdfBuilder.ts`](../src/pdf/pdfBuilder.ts) renders each batch's immutable `SDTDocument` into a genuine PDF 1.4 byte stream (reused 2.25x Retina canvas + binary `toBlob` + `Identity-H`/`ToUnicode` invisible text layer), opened directly in EmbedPDF via `documents.open({ kind: 'bytes' })` so 100% of native EmbedPDF tools (annotations, search, zoom, ink, stamps, export) work natively. Scrolling near window edges appends/prepends new batches **in-place** via EmbedPDF's built-in `pageEdit.insertFromBytes`.
4. **Bidirectional Single-Source Annotations**: Sidebar marks always bind to `initialDocumentId` (keeping all original-book annotations visible during reflow). Clicking a sidebar mark calls `jumpToSourcePage` + `revealInReflow` without exiting reflow. [`PDFPositionMapper`](../src/pdf/sdt/positionMapper.ts) + `pdfBuilder.ts` project highlights bidirectionally between reflow pages and original PDF coordinates (with text fallback for scanned/offset highlights).
- TXT flow: [`src/core/txt`](../src/core/txt)
- Online reading: [`src/components/OnlineReader.vue`](../src/components/OnlineReader.vue), [`src/utils/HttpSources.ts`](../src/utils/HttpSources.ts)
- WeRead: [`src/weread`](../src/weread)

Opening behavior is centralized in [`src/utils/bookOpen.ts`](../src/utils/bookOpen.ts). If a change affects opening, check bookshelf open, document asset links, `sireader://` custom links, mobile open, and `window.sireader` calls.

## Settings and Global State

- Settings composable: [`src/composables/useSetting.ts`](../src/composables/useSetting.ts)
- Stats composable: [`src/composables/useStats.ts`](../src/composables/useStats.ts)
- License composable: [`src/composables/useLicense.ts`](../src/composables/useLicense.ts)

Settings are persisted under `reader_settings`, mirrored to `window.__sireader_settings`, and broadcast with `sireaderSettingsUpdated`.

If you add a setting, verify default value, save/load merge behavior, UI binding, runtime update behavior, and compatibility with old config shapes.

- Feature module switches (`enableWeread`, `enableRss`) default to `true`; disabling them hides UI entries/templates/sources, unregisters page scripts, clears in-memory state, and skips lazy-loaded modules/fetches.
- EPUB layout width (`layoutSettings.maxInlineSize`, default `0` = full width) passes through directly to `readest/foliate-js` native `max-inline-size` (min guard `320px`).
- Link/WeRead templates standardize on `{{var}}` placeholders (`LINK_KEY_ALIASES` / `WEREAD_KEY_ALIASES`) and auto-localize via `localizeTemplates()` on load while staying backward compatible with legacy bare tokens.
- `ReaderSplash.vue` is lazily loaded when `epubOpeningSplash` is enabled and shown for unread EPUB books as a click-to-enter 3D exhibition page.

## Online Sources and WeRead

- HTTP source manager: [`src/utils/HttpSources.ts`](../src/utils/HttpSources.ts)
- Search/import UI: [`src/components/BookSearch.vue`](../src/components/BookSearch.vue)
- Online reader shell: [`src/components/OnlineReader.vue`](../src/components/OnlineReader.vue)
- WeRead agent/context/UI: [`src/weread`](../src/weread)

Online books can be stored as link-only shelf entries. Do not assume every shelf item has a managed local file.

## Build and Dev Commands

From repository root:

```powershell
pnpm install
pnpm build
pnpm dev
pnpm test
pnpm test:run
pnpm test:coverage
```

Notes:

- `pnpm dev` runs `vite build --watch`.
- In watch mode, output targets `./dev` unless `VITE_SIYUAN_WORKSPACE_PATH` is set in `.env`, then it writes to `<workspace>/data/plugins/siyuan-sireader`.
- Production build outputs to `dist/` and packs `package.zip`.
- This repo uses pnpm patched dependencies. The active foliate patch is configured in [`pnpm-workspace.yaml`](../pnpm-workspace.yaml), not `package.json`; keep [`patches/foliate-js@0.0.0.patch`](../patches/foliate-js@0.0.0.patch) when updating EPUB dependencies.

## User Documentation

- The user-documentation source of truth is [`docs/site`](site). The public site (`docs.745201.xyz`) aggregates it at build time; do not edit documentation in another repository.
- Four pages are generated by [`scripts/docs-gen.mjs`](../scripts/docs-gen.mjs) and must not be hand-edited: `sireader/settings-reference.mdx`, `sireader/membership-matrix.mdx`, `sireader/shortcuts.mdx`, `changelog/sireader.mdx`.
- Commands: `pnpm docs:gen`, `pnpm docs:check`, `pnpm docs:check:strict` (release gate).
- Writing rules (page size, slugs, links, screenshots) are in [`docs/site/README.md`](site/README.md).

## Release Process

发布一个版本按以下顺序执行，**不能跳步**：

```powershell
# 1. 改版本号（两处必须一致）
#    package.json  -> "version": "X.Y.Z"
#    plugin.json   -> "version": "X.Y.Z"

# 2. 写更新日志（三处，面向最终用户：用清晰自然的产品语言描述变化与影响，严禁出现函数名、变量名、文件路径、报错堆栈等代码细节）
#    CHANGELOG.md        追加 "## vX.Y.Z (YYYY-MM-DD)" 段落
#    README_zh_CN.md     在 "## 最新更新" 后插入同一段落
#    README.md           英文版同一段落

# 3. 构建（必须正式构建，产出 package.zip）
pnpm build

# 4. 重新生成文档页（关键步骤，漏了会导致发版失败）
pnpm docs:gen

# 5. 本地先过文档门禁（release gate）
pnpm docs:check:strict

# 6. 提交并推送
git add -A
git commit -m "Release: vX.Y.Z"
git push origin main
```

推送后 GitHub Actions（`.github/workflows/release.yml`）自动执行：

1. `docs` job 运行 `node scripts/docs-check.mjs --strict`
2. 通过后 `release` job 打 tag `vX.Y.Z`、创建 GitHub Release、上传 `package.zip`

### 常见失败

| 症状 | 原因 | 处理 |
|---|---|---|
| Actions 在 `Docs gate` 失败，`release` job 被 skip | 改了 `CHANGELOG.md` / `package.json` 但没跑 `pnpm docs:gen`，4 个生成页仍是旧版本 | 本地执行 `pnpm docs:gen` → `pnpm docs:check:strict` → 提交推送 |
| 门禁报「更新日志最新版本 X 与 package.json Y 不一致」 | 同上 | 同上 |
| Release 里没有 `package.zip` | 用了 `build:fast` 或设置了 `SIREREADER_NO_ZIP=1` | 用 `pnpm build` |

### 集市发布

思源插件市场（集市）**没有人工审核环节**，由 [`siyuan-note/bazaar`](https://github.com/siyuan-note/bazaar) 的定时任务（约每小时一次）自动扫描 GitHub 仓库索引：

- 收录依据：仓库根目录的 `package.json` / `plugin.json` / `package.zip`
- 版本同步：索引到最新 Release 之后才会更新版本号，因此 **推送代码后到集市显示新版本通常有数小时延迟**
- 检查是否已收录：

```powershell
$j = (Invoke-WebRequest 'https://raw.githubusercontent.com/siyuan-note/bazaar/main/stage/plugins.json' -UseBasicParsing).Content | ConvertFrom-Json
$j.repos | Where-Object { $_.package.name -match 'sireader' } | Select-Object @{n='version';e={$_.package.version}}
```

如果长时间未更新，检查：`plugin.json` 版本是否已推送到默认分支、Release 是否创建成功、仓库是否有 `siyuan-plugin` topic。

### 本地部署（开发验证）

```powershell
$env:SIREREADER_NO_ZIP="1"; pnpm run build:fast
robocopy dist E:\Siyuan\data\plugins\siyuan-sireader /E
# 通过内核 API 重载插件（端口以实际为准）
```

内核端口会随思源重启变化，用以下命令获取：

```powershell
(Get-CimInstance Win32_Process -Filter "Name='SiYuan-Kernel.exe'").CommandLine
```

重载接口：`POST /api/petal/setPetalEnabled`（先 `enabled:false` 再 `enabled:true`），随后 `POST /api/ui/reloadUI`。请求头需要 `Authorization: Token <token>`。

## Files Usually Safe to Ignore

- `dist/`: generated build output, if present.
- `dev/`: watch-mode build output, if present.
- `node_modules/`: dependencies, if present.
- `package.zip`: generated package artifact.

## Quick Reference

### 任务 → 文件

| 要改什么 | 改这里 |
|---|---|
| 阅读器主壳 / 工具栏 | `src/components/Reader.vue` |
| PDF 阅读 / 批注 / SDT 重排 | `src/pdf/`（全部 PDF 代码集中于此）+ `src/core/storage.ts` |
| EPUB 阅读 / 排版 / 搜索 | `src/epub/` |
| TTS 朗读（在线 / 离线） | `src/tts/` |
| 批注 / 摘录 / 快捷笔记 | `src/marks/` |
| 书架 / 「思阅」整页 / 导入 / 打开 | `src/bookshelf/`（含 `overview/`） |
| 书库底层存储与迁移 | `src/core/database.ts` + `src/core/storage.ts` |
| 设置项 | `src/composables/useSetting.ts` + `src/components/Settings.vue` |
| 微信读书 | `src/weread/` |
| RSS 订阅 / 稍后读 / 全文翻译 | `src/rss/`（`RssHub.vue` / `RssReader.vue` / `storage.ts` / `fetcher.ts` / `extractor.ts`） |
| 在线书源与搜索 | `src/online/` |
| 动态图标统一封装 | `src/components/ui/MotionIcon.vue`（按需注册 `pulsoicon-vue/icons/*`） |
| 词典 / 翻译 / 外部插件桥 | `src/dict/` / `src/utils/dictionary.ts` / `src/utils/translator.ts` / `src/utils/pluginBridge.ts` |
| 国际化（中英文严格对称） | `src/i18n/index.ts` + `src/i18n/{zh_CN,en_US}.json` |

### 核心 API 速查（`bookshelfManager`）

```ts
// 读
await bookshelfManager.getBooks()            // Book[]
await bookshelfManager.getBook(url)          // Book | undefined
await bookshelfManager.getStats(books)       // { total, byStatus, byFormat, byRating }
await bookshelfManager.getTodayReading()     // 秒
await bookshelfManager.getDailyReading(年)    // { 'YYYY-MM-DD': { total, books[] } }
await bookshelfManager.getSetting(key, def)  // 任意设置
await bookshelfManager.getGroupDisplayState()// { groups, counts }
await bookshelfManager.getCoverUrl(book)     // 封面 URL

// 写
await bookshelfManager.applyBookPatch(url, patch, notify)  // 批量字段补丁
await bookshelfManager.updateBookInfo(url, { title, author, tags, rating, status, cover, groups })
await bookshelfManager.updateStatus(url, 'reading'|'unread'|'finished')
await bookshelfManager.updateRating(url, 1..5)
await bookshelfManager.addLocalBook(file)    // 复制进 assets
await bookshelfManager.addUrlBook(url)       // 仅记录链接
await bookshelfManager.removeBook(url)       // 移除（保留阅读数据）
await bookshelfManager.removeBooks(urls)
await bookshelfManager.createGroup(name) / upsertGroup(g) / deleteGroup(id)
await bookshelfManager.saveSetting(key, value)
```

`patch` 支持 `{ tags: {add|remove|set}, groups: {...}, status, rating, progress }`；`title/author/cover` 只能走 `updateBookInfo`。

### 运行时事件

| 事件 | 方向 | 说明 |
|---|---|---|
| `sireader:bookshelf-updated` | 广播 | 书库变化，页面监听后重新加载 |
| `sireader:storage-changed` | 广播 | 存储变更 |
| `sireader:marks-updated` | 广播 | 批注变化 |
| `sireader:open-weread` | 广播 | 打开微信读书页 |
| `sireader:open-book-menu` | overview → Bookshelf | 请求弹出原生右键菜单（`cancelable`，`preventDefault` 表示已接管） |
| `sireader:open-book-panel` | overview → Bookshelf | 请求打开编辑/详情面板 |
| `sireader:switch-dock-tab` | 任意 → dock | 切换侧栏标签（`detail.tab`） |
| `sireader:rss-updated` | 广播 | RSS 订阅源/文章/稍后读状态变化 |
| `sireader:tab-switched` | 广播 | 活动阅读器/RSS 阅读器标签切换（同步侧栏目录与标注） |
| `sireaderSettingsUpdated` | 广播 | 设置变化 |

### 用户数据位置

```
<workspace>/data/storage/petal/siyuan-sireader/
  books.json        书库索引
  settings.json     阅读器设置
  daily.json        每日阅读时长
  groups.json       分组
  records/          每本书的阅读进度与批注
  rss/              RSS 订阅源、文章索引与正文快照
<workspace>/data/public/siyuan-sireader/   书籍文件与封面
```

### i18n 与 UI 统一约定

- 全局统一 `import { t } from '@/i18n'`，中英文 `src/i18n/{zh_CN,en_US}.json` 键集合必须 **100% 对称（0 差异）**。
- 图标统一使用 `<MotionIcon icon="..." />`（`pulsoicon-vue` 按需注册，仅 `:solid="true"` 保留实心，其余自动防思源全局 `svg { fill: currentColor }` 污染）。
- 悬浮提示统一使用思源原生 `class="ariaLabel" data-position="..." data-tooltip-encoding="none" :aria-label="..."`，禁止使用浏览器原生 `title`。
- 滚动条沿用全站极细对称胶囊滚动条规范，确保内容始终居中不偏移。

### 本地调试

```powershell
# 内核端口（每次重启会变）
(Get-CimInstance Win32_Process -Filter "Name='SiYuan-Kernel.exe'").CommandLine

# 重载插件（先 false 再 true），随后 reloadUI
POST http://127.0.0.1:<port>/api/petal/setPetalEnabled   {"packageName":"siyuan-sireader","enabled":false}
POST http://127.0.0.1:<port>/api/petal/setPetalEnabled   {"packageName":"siyuan-sireader","enabled":true}
POST http://127.0.0.1:<port>/api/ui/reloadUI             {}
# Header: Authorization: Token <token>
```

### 已知坑

| 坑 | 说明 |
|---|---|
| PowerShell 写文件损坏中文 | 用 `Get-Content -Raw` 读 UTF-8 文件会按 ANSI 解码。**改含中文的文件一律用编辑工具，不要用 shell 重写** |
| 内核端口变化 | 思源重启后端口改变，写死会连不上 |
| 集市延迟 | 集市读 GitHub Release，新版本要等下一轮索引（约 1 小时） |
| `docs:gen` 漏跑 | 改 `CHANGELOG.md` 或版本号后必须跑，否则 CI 在 Docs gate 失败 |
| SVG 属性 NaN | `Math.max(0, NaN)` 仍是 NaN，模板里直接算坐标要逐项兜底 |
| `window.prompt` / `confirm` | 思源 webview 不支持，改用页面内弹窗 |
| 打包后启动 TDZ (`Cannot access 'X' before initialization`) | 工具模块禁止在顶层 `import { registerCleanup } from '@/main'` 并执行副作用；统一导出 `initXxx()` 在 `App.vue` 注册清理。正式打包后建议在 JSDOM 中 `require('./dist/index.js')` 做启动冒烟校验 |
| 思源 v3.9.1+ 同步写锁冲突 | 禁止在插件启动期建立无条件常驻内核 WebSocket（如 `/ws/broadcast`），跨窗口通信统一使用浏览器原生 `BroadcastChannel` 并在卸载时释放 |
| 翻译引擎设置读取 | 配置位于 `settings.translation.engine`（默认 `azure`）与 `settings.translation.targetLang`（默认 `zh-CN`），与 `Translate.vue` 同源 |

## Change Strategy

For most tasks, read in this order:

1. `docs/AGENTS.md`
2. nearest entry point
3. directly referenced composable/core module
4. only then large UI/component files

Examples:

- Reader bug: `Reader.vue` -> relevant EmbedPDF wrapper, `src/core/epub`, or `src/core/txt` module -> `jump.ts` / `keyboard.ts`.
- PDF/EmbedPDF bug: read `docs/embedpdf.md` first, then `src/pdf/` (`EmbedPdfReader.vue`, `usePdfReflow.ts`, `sdt/`), `Reader.vue`, `storage.ts`, and `dataMigration.ts`.
- Import/open bug: `bookOpen.ts` -> `bookshelf.ts` -> `storage.ts`.
- Settings bug: `useSetting.ts` -> impacted component.
- Annotation bug: `MarkManager.ts` -> `MarkPanel.vue` / `useReaderMarks.ts` -> format-specific code.
- RSS / Read Later bug: `src/rss/RssHub.vue` / `RssReader.vue` -> `storage.ts` / `fetcher.ts` / `extractor.ts` / `anchor.ts`.
- Online/WeRead bug: `src/online/BookSearch.vue` / `OnlineReader.vue` -> `HttpSources.ts` or `src/weread`.

## Risk Areas

- Storage code can break existing user libraries.
- Reader open-position logic affects bookshelf, links, tabs, native PDF open, and resume behavior.
- PDF annotation state belongs to EmbedPDF; avoid rebuilding PDF tools in SiReader.
- PDF bookmarks should follow the same EmbedPDF annotation read/write/edit/delete path as normal PDF annotations.
- PDF migration must be idempotent; current records use `migration.pdfAnnotations` to avoid rerunning on every open.
- Settings persistence assumes immediate runtime sync through global events.
- License gating intentionally controls some features.
- Mobile behavior has a separate event path from desktop tabs.
- Online reader scripts execute in webview/browser contexts; treat injected scripts and remote pages as trust boundaries.

## Conventions Observed

- Alias `@` points to `src/`.
- Many modules are lazily imported to reduce startup cost.
- Plugin-global access is provided through `usePlugin()`.
- Cleanup hooks are registered through `registerCleanup()`.
- Runtime events use names like `sireader:*`, `reader:*`, `tts:*`, and `stats:*`.
- Prefer existing helpers in `storage.ts`, `bookshelf.ts`, `useSetting.ts`, and `bookOpen.ts` before adding new storage/opening utilities.

## Current Audit Notes

- Flashcard/deck code has been split out to the separate Sideck plugin; do not look for `src/components/deck` in this repo.
- The manifest and package metadata contain mojibake in some Chinese fields when viewed through the current PowerShell output; verify file encoding before editing those strings.
- `pnpm-lock.yaml` is present. Do not change package managers.
