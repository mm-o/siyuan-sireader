<div align="center">

# 📖 SiReader

**Professional eBook Reader · Smart Annotation**

Transform SiYuan Notes into a professional eBook reader  
Professional eBook reader for EPUB/PDF/MOBI/TXT/online novels. PDFs support highlights, ink, shapes, forms, stamps, signatures, images, screenshots, search, printing, export, and backlinks, with annotation notes, selection flashcards, incremental reading, dictionary, translation, themes, and bookshelf management.

[![Version](https://img.shields.io/badge/version-3.3.4-blue.svg)](https://github.com/mm-o/siyuan-sireader)
[![License](https://img.shields.io/badge/license-MIT%20%2B%20AGPL-green.svg)](LICENSE)
[![SiYuan](https://img.shields.io/badge/SiYuan-3.0+-orange.svg)](https://github.com/siyuan-note/siyuan)

[🌐 Product Page](https://docs.745201.xyz/products/sireader/) · [📖 Documentation](https://docs.745201.xyz/docs/sireader/overview/) · [📝 Changelog](https://docs.745201.xyz/docs/changelog/sireader/) · [🔌 Integration API](https://docs.745201.xyz/docs/sireader/integration/) · Buy via the WeChat Mini Program “思源插件助手” · [👥 QQ Group](https://qm.qq.com/q/wpHDtsfxCw)

</div>

---

## 📝 Latest Updates

## v3.3.4 (2027-01-02)

### Added

- **Centered Reading Column Width Mode** [#77](https://github.com/mm-o/siyuan-sireader/issues/77): Added a *Reading Column Width* setting under *Settings → Layout* with quick presets (Full / Narrow 640 / Standard 760 / Wide 900) and a custom width slider. Automatically centers text horizontally while preserving paragraph alignment across single-page, two-page, and scrolled modes, and adapts seamlessly on narrow panes.
- **Independent Toggles for WeRead & RSS Subscriptions**: Added separate switches under *Settings → Opening & Interface* to disable WeRead or RSS Subscriptions when not needed. Turning either off hides its top-bar entry, statistics card, export template, and online book source, and stops loading remote/feed data and page scripts to save memory.
- **Redesigned "EPUB Opening" 3D Hardcover Exhibition Page**: Rebuilt the EPUB opening experience into a full-screen 3D hardcover exhibition view with cover-tinted ambient aurora, gentle floating motion, smooth pointer-tracked 3D parallax and specular lighting, and a subtle warm glow peek on hover. Displays book status, metadata, synopsis, and a clickable table-of-contents preview, then opens into the book with a 3D page-turn transition when you click the book, press "Open", or hit `Enter`. Triggers for any unread EPUB (including books marked as unread on the bookshelf) when enabled.

### Improved

- **Complete English Translation & Localization Coverage** [#74](https://github.com/mm-o/siyuan-sireader/issues/74): Translated remaining strings across Custom Neural TTS and offline voice model presets, Quick Notes default group, Annotation Tag Presets ("Ungrouped"), PDF reflow footers, online sources, and WeRead export templates. Switching interface languages now automatically localizes built-in templates, default group labels, and placeholders inside existing custom templates.
- **Streamlined Inline Template Settings & Unified Placeholder Syntax**: Moved Link Format, WeRead Export Template, and Annotation Tag Presets into collapsible inline setting cards matching the rest of Settings, with one-click presets, clickable `{{variable}}` chips that insert at the cursor, and one-click reset to defaults. Unified all template placeholders to `{{variable}}` syntax while keeping full backward compatibility.

### Fixed

- **Fixed missing Play/Pause TTS icon in the PDF reader bottom bar**: Restored the play and pause icons for the PDF read-aloud control.

## v3.3.3 (2026-12-30)

### Added

- **New "Cached" Smart View in RSS Navigation**: Lists all articles with local snapshots and their live count in one place, making it easy to review cached items and bulk-clean them via multi-select.
- **Single & Batch Local Snapshot Deletion**:
  - Added a "Delete Local Snapshots" action in the multi-select bar to clear snapshot files in bulk while keeping article entries, annotations, and bound SiYuan documents intact.
  - The "Local Snapshot" badge in the reader header is now clickable to remove the snapshot and smoothly fall back to the original feed content.

### Improved

- **Refined RSS Feed Cards & Responsive Masonry Layout**:
  - Upgraded the middle article list to crisp elevated cards on a subtle tinted surface with larger cover thumbnails and clearer unread/read visual hierarchy.
  - Unified status indicators: kept source, time, and star pin in the card header, and placed annotation count, local snapshot (local drive icon), and SiYuan document badges in a consistent bottom footer bar.
  - Switched the Media Gallery view to a responsive masonry layout (1/2/3 columns by pane width preserving natural aspect ratios), added width-adaptive layouts for Video and Article views, and refined the multi-select bar into a compact single-row icon toolbar that never wraps in narrow panes.
- **Default to "Unread" View on Open**: Opening the Subscriptions workbench now starts directly in the Unread view.

### Fixed

- **Fixed "Today" badge count not updating after reading**: Changed the Today counter to track today's unread count so it decreases immediately as articles are read or marked all read.
- **Fixed horizontal overflow in Masonry Gallery view**: Separated the scrolling container from the multi-column layout layer so cards always flow vertically without horizontal scrollbars or right-edge clipping.

## v3.3.2 (2026-12-30)

### Added

- **Tiered Local Snapshots for Multi-Device RSS Sync**:
  - **Auto-snapshot on Star / Read Later**: Starring an article or adding it to Read Later now silently fetches and freezes a local snapshot in the background (falling back to feed content if the page is unreachable) for offline reading across synced devices.
  - **Per-Feed Auto-Cache Policy**: Each feed now supports choosing between *Off (starred / Read Later only)*, *Auto-cache latest 10 articles on refresh*, or *Auto-cache all articles on refresh*, balancing sync performance with offline availability for summary-only or proxy-only feeds.
- **Multi-Select Batch Actions in RSS Article List**:
  - Added a multi-select toggle in the article list toolbar (press `Esc` to exit) with card click selection and Select All / Deselect All.
  - Batch **save local snapshots** or **import articles to SiYuan documents** in one click, automatically skipping already cached or bound items while preserving source metadata and SiReader backlinks.

### Improved

- **Cleaned Up Broken Preset Feeds**: Removed 3 unreachable or blocked preset feeds (CoolShell, Zhihu Daily, 36Kr), keeping 15 verified working feeds.
- **Refined Article Toolbar Icons**: Updated the multi-select and mark-all-as-read buttons with clearer animated line icons.

## v3.3.1 (2026-12-30)

### Added

- **Full-Article Translation in the RSS Immersive Reader**:
  - Added a frosted circular translation button above the "Back to Top" button at the bottom-right corner, reusing your configured translation engine and target language with a live progress ring while automatically skipping code blocks and paragraphs already in the target language.
  - Supports one-click cycling across **Bilingual / Translated Only / Original** modes: Bilingual mode displays subtle paired translations beneath paragraphs (and neatly inside table cells without breaking table layout), while Translated Only mode replaces text in place so headings, tables, lists, bold/italic formatting, links, inline code, images, table-of-contents navigation, and highlights all stay intact.

### Improved

- **Better narrow-pane toolbar adaptation in RSS Reader**: Improved automatic icon-only collapsing for the reader top bar in narrow panes or with third-party themes, preventing mode buttons from wrapping into multiple lines.

### Fixed

- **Fixed a startup initialization issue in v3.3.0**: Resolved a plugin load failure that could prevent SiReader from starting properly after updating.

## v3.3.0 (2026-12-30)

### Added

- **Brand-new RSS Subscriptions & Read Later Workbench** [#75](https://github.com/mm-o/siyuan-sireader/issues/75):
  - **All-in-One Blog & Feed Subscriptions**: Added a dedicated "Subscriptions" workbench in the SiReader top bar supporting RSS / Atom / JSON Feed, automatic blog feed discovery, group organization, one-click OPML import/export, and 18 curated categorized preset feeds with one-click subscription, concurrent background syncing, and a unified top progress bar; feeds without icons display crisp initial-letter color avatars.
  - **Dual "Read Later" & "Starred Favorites" Workflow**:
    - **Read Later (Web Clipping Queue)**: Paste any web article URL to extract clean readable content and freeze a local snapshot that remains accessible even if the original page goes offline; toggle any RSS article in or out of Read Later with one click (or hotkey `L`).
    - **Starred Favorites (Permanent Collection)**: Star standout articles (hotkey `S`) to build a lasting archive alongside six smart views — All, Today, Unread, Starred, Annotated, and Read Later.
  - **Adaptive 3-Column Layout & Focus Reading**: Seamlessly switch between **3-column** (full navigation + feed list + reader), **2-column** (compact 52px icon rail + feed list + reader), and **single-column focus mode**, with draggable splitters that snap automatically and reset on double-click; automatically adapts when opening SiYuan sidebars or resizing the window.
  - **Dual Immersive Reader & Original Web Modes**: Preserves images, audio, video, one-click code copy, and lightbox image zoom, with one-click full-text fetching and live web-page snapshot capture; supports four feed views (Articles, Media Gallery, Video Cards, Social Stream) and full keyboard navigation (`J`/`K` switch, `M` read/unread, `S` star, `L` read later, `O` standalone tab).
  - **Circular Progress "Back to Top" & Thoughtful Reading Polish**: When scrolling down long articles, a frosted circular floating button appears at the bottom-right with a live progress ring around an animated up-arrow for smooth one-click return to top; switching articles automatically resets scroll position to the start, and opening articles in Unread mode marks them read immediately without causing list jumps.
  - **Deep Integration with SiReader Notes & Annotations**: Full support for text highlights, notes, tags, hover dictionary & translation, cloze flashcard creation, text-to-speech, one-click saving to SiYuan documents with backlinks, and unified sidebar Table of Contents & Annotations with click-to-toggle and automatic tab lifecycle cleanup.

### Improved

- **Animated Micro-Interaction Icons & Smoother Performance**: Upgraded the core UI framework and rolled out unified animated outline icons with tactile hover/click feedback across major toolbars and panels; merged group collapse arrows and folder icons into a single animated open/closed folder icon.
- **Unified Visual Polish & Ultra-Slim Scrollbars**: Standardized ultra-slim capsule scrollbars with symmetrical gutters across the bookshelf, sidebars, settings, annotations, and subscriptions so content stays centered without shifting; unified native SiYuan tooltips and refined annotation popup & card aesthetics.

### Fixed

- **Removed unnecessary persistent kernel connection on startup**: Switched cross-window note insertion to native browser local channel with automatic cleanup on plugin unload, preventing persistent plugin connections from interfering with workspace write locks and auto-sync in SiYuan v3.9.1.

## v3.2.19 (2026-12-29)

### Improved

- **Complete English and internationalization support**:
  - Completed English translations across the full-page library and sidebar bookshelf, including incremental reading and roaming queues, shelf materials (Minimal / Wood / Glass), WeRead connection and sync, book details and editing, batch operations, and import notices.
  - Completed bilingual UI coverage for membership upgrade prompts, reading statistics, dictionary modal and hover lookup cards, flashcard studio, annotation filters and note insertion, text-to-speech and offline model settings, PDF reflow progress, and online book search, eliminating remaining Chinese fallbacks in English mode.

## v3.2.18 (2026-12-27)

### Added

- **Built-in "More" enhancement menu for WeRead web reader**:
  - Added a three-dot More button on the right side of the floating capsule in WeRead tabs, opening a matching frosted-glass menu with SiYuan theme-color highlights for active options. Clicking items updates settings in place without closing the menu for smooth consecutive adjustments; click the reading page, outside the menu, or press `Esc` to dismiss.
  - **Master enhancement toggle**: placed at the top of the menu to instantly restore the native WeRead interface while preserving all saved preferences, and re-apply everything when toggled back on.
  - **Unified background colors with SiYuan theme sync**: supports "Follow SiYuan" (automatically syncing SiYuan's light/dark mode and background colors in real time), plus curated light and dark eye-care presets. Covers both single-page and dual-page layouts edge to edge and automatically switches WeRead's native light/dark theme so text stays crisp.
  - **Layout & reading controls**: added Wide Screen modes (Default / Wide / Wider / Full Width with the side control bar neatly pinned to the right edge), Footer Button visibility, Immersive Mode (`Alt + Z`, revealing top and side bars on hover), Hide Scrollbar, Space to Turn Page, Auto Next Chapter at bottom, and Keep Screen Awake.
  - **Safe auto-reading & clear boundaries**: supports smooth scrolling and timed page turning (`Alt + R`) with configurable speed, interval, chapter delay, and auto-pause timer. All enhancements are strictly limited to local styling and foreground reading aids—**no network interception, credential/request tampering, or AFK time-farming**—and automatically pause or yield when the tab is hidden, scrolled manually, selecting text, or at the final chapter to avoid triggering WeRead account restrictions.

### Improved

- **Removed redundant WeRead top-bar button**: removed the standalone WeRead top-bar button and its visibility setting; WeRead remains directly accessible from the SiReader overview tab and command palette.
- **Complete localization for Online Reader & WeRead menu**: added full Chinese and English translations across the online reader controls, notifications, and all WeRead More menu items.

### Fixed

- **Fixed WeRead floating toolbar overlapping SiYuan popups**: isolated the floating capsule and menu stacking context inside the reader tab so native SiYuan menus and dialogs are never covered; the capsule also stays opaque while the menu is open and fades back once closed.

## v3.2.17 (2026-12-26)

### Added

- **Universal hover quick lookup (all languages)**:
  - Hold a modifier key (default `Alt`) and hover over any word in EPUB / TXT or PDF readers to view a compact frosted-glass capsule definition popover right beside the word, with offline-dictionary priority, audio pronunciation, one-click copy, and pressing `D` or clicking Expand to open the full dictionary.
  - Both EPUB and PDF reuse native double-click word selection and native highlight styling, switch the cursor to a pointer while holding the trigger key, and include anti-accidental switch delays without interfering with normal selection or annotation shortcuts.
- **Dictionary preference controls**: added Hover Quick Lookup toggle, Hover Trigger Key (`Alt` / `Ctrl` / `Shift` / direct hover), and Default Dictionary selection under Settings → Dictionary & Translation, along with a larger session lookup cache.

### Improved

- **Unified frosted-glass capsule floating windows**:
  - Redesigned the hover lookup capsule, full dictionary, EPUB / PDF translation, flashcard, and annotation menus/cards into a single compact frosted-glass capsule experience with adaptive sizing, hidden scrollbars, smooth drag-to-move, and `Esc` dismissal.
  - Upgraded dictionary and translation into non-blocking draggable floating windows (unifying EPUB and PDF translation), and removed the redundant auto-translate-on-selection option for a cleaner, faster workflow.

## v3.2.16 (2026-12-24)

### Fixed

- **PDF selection translation failed to open**: fixed an issue where selecting text in a PDF and clicking Translate did not open the translation dialog.

## v3.2.15 (2026-12-22)

### Improved

- **Upgraded membership activation & security**: stronger offline license verification tied to your SiYuan account; completing checkout in the Mini Program after scanning now activates automatically without manual recovery, and switching devices or renewing syncs seamlessly in the background with faster, more reliable network sync; upgrade prompts now show the exact tier required and jump straight to the membership card.
- **Cleaner, unified settings sidebar**: redesigned the membership card in a minimal native style and unified section titles, compact spacing, switches, sliders, and inputs across the settings panel for better consistency with native and third-party SiYuan themes.

### Fixed

- **Consistent membership access checks**: aligned access checks across the full-page bookshelf (detailed stats, batch actions, book editing, new groups), PDF translation and quick-send, and read-aloud voices; fixed custom theme changes not reverting when membership is required.

## v3.2.14 (2026-12-22)

### Improved

- **Unified SiYuan-native sidebar experience**: simplified the sidebar layout and removed jarring white backgrounds across the search bar, book/note lists, and text inputs; standardized all sidebar popups, filter panels, dropdown menus, and batch action bars with clear button hierarchy and cohesive styling across light, dark, and third-party themes.
- **Lighter, cleaner styling**: removed legacy and duplicate styles for a faster, more consistent interface.

## v3.2.13 (2026-12-21)

### Improved

- **Faster Marks sidebar loading & current-page-first PDF hydration**: extracted `pdfAnnotationHydrator` to load stored JSON in parallel with engine refresh so large PDFs populate the sidebar in milliseconds while canvas highlights hydrate dynamically from the active page outward, with instant jump/edit/delete for pending marks and per-book library cache invalidation.
- **Stronger EPUB / PDF read-write stability & unified mark mapping**: eliminated EPUB full-book write amplification on single edits, batched PDF legacy-align writes into a single transaction, wired all persistence queues into `trackPending` for safe shutdown, unified EPUB highlight/note/bookmark/image/flashcard creation and auto-sync, and shared `mapEmbedPdfMark` across PDF live & library views.

### Fixed

- **EPUB selection toolbar, quick-mark, and initial highlight rendering**: fixed iframe lookup in `checkSelection` for scrolled/multi-section views, prevented `selectionchange` from clobbering `mouseup`/`touchend` in quick-mark mode, and rendered existing marks onto already-loaded sections during `MarkManager.init()`.

## v3.2.12 (2026-12-21)

### Fixed

- **`RangeError: Invalid time value` when expanding PDF marks in library mode**: introduced a single `toTimestamp` normalizer across library/live PDF & EPUB marks, hover previews, date grouping, and `ReaderMarks` formatting so ISO date strings or malformed timestamps never crash rendering or break time sorting.

## v3.2.11 (2026-12-21)

### Fixed

- **Missing PDF annotations & empty Marks panel after fast-load**: replaced the blanket `hydratingAnnotations` drop with per-ID restore guards (`restoringIds` + `userCreatedIds`), fixed a missing `diagnosticLog` import that could abort annotation restoration, added post-hydration backlink focus retry, and unified URL link normalization with automatic `fileFingerprint` `dataId` upgrade & alias migration so fast PDF loading never drops or disconnects annotations.

## v3.2.10 (2026-12-19)

### Added

- **Fullscreen toggle for WeRead bookshelf & web reader**: added a one-click fullscreen toggle button to the top-right toolbar in both the WeRead overview page and the WeRead web reader floating pill.

### Improved

- **Faster loading & caching for remote books and SiPan files**: leverages the SiYuan kernel network proxy with `Range` forwarding, 6-way parallel chunked downloads, and `CacheStorage` caching (30-entry LRU cap) for dramatically faster opening and near-instant revisits.
- **Instant-display loading & faster PDF first paint**: clicking document ebook links opens the reader immediately with a loading indicator while asynchronously hydrating covers/metadata via `completeBookData`; PDF mode preloads the EmbedPDF runtime and CJK fonts in parallel and defers annotation restoration off the critical first-paint path.

## v3.2.9 (2026-12-19)

### Fixed

- **SiYuan v3.9.0 AI translation compatibility** (#73): `translateAISiyuan` now calls `POST /api/ai/chat` first (falling back to `/api/ai/chatGPT` on `404` or empty responses), validates non-empty responses before `JSON.parse`, and removes the runaway `hideProgress` `requestAnimationFrame` loop.
- **Opening PDFs in Docker / browser deployments**: removed the `browserSource` URL bypass so PDFs and EPUBs both load via `bookshelfManager.loadFile(path)` (`POST /api/file/getFile` first, `fetch` fallback, with magic-byte validation), preventing auth/proxy HTML responses from being treated as corrupted PDFs.
- **EPUB annotation hover tooltip flickering**: skip re-calling `showTooltip()` while hovering the same visible mark, and track/cancel `hideTooltip()` timers via `WeakMap` so rapid re-entry never closes the active tooltip.
- **Browser-served `file://` path handling**: `toWorkspacePath` now normalizes `/data/public/siyuan-sireader/` and `/data/assets/` paths to `/data/…`; external absolute paths stay direct `fs` on desktop and show a clear guidance message in browser mode.

## v3.2.8 (2026-12-15)

### Improved

- **Unified WeRead inside the "SiReader" overview tab**: removed the standalone WeRead tab and separate page styling so WeRead shares the exact same shelf/grid/list/compact views, search bar, group chips, stats panel, and detail modal as the local bookshelf, with persistent sub-view and group selection. Clicking a WeRead book opens it directly with TOC/highlights/progress context; the API Key modal adds show/hide toggle and one-click copy; Agent Skills updated to `1.0.6` with paginated fetching and post-reading progress refresh.
- **Cleaner WeRead web reading view**: removed the non-functional "Web / Convert" buttons and fixed top bar on WeRead pages, replacing them with a minimal hover-reveal floating pill (refresh / open in browser) for a full-bleed native reading viewport.
- **Faster cover loading for large libraries (Local & WeRead)**: added row-level `IntersectionObserver` lazy loading for SVG shelf covers, switched WeRead shelf items to lightweight thumbnails (~80% smaller), and tuned initial grid/list batch rendering to 48 items.

### Fixed

- **EPUB bottom toolbar opacity**: fixed toolbar staying stuck at full opacity when opening or closing the quick-mark/search bar (replacing `:focus-within` with `:has(input:focus)` and scoping `.is-visible` to mobile).
- **Shelf spine view click offset**: unified hover, click, and context-menu hit testing via native SVG target resolution so clicking a pulled-out book always opens that exact book instead of the previous one.
- **WeRead-to-SiYuan sync duplication and mixed reviews**: tagged all synced blocks for idempotent replacement (preserving user-written notes), separated personal thoughts from public reviews (`{{公开想法}}`), added `{{进度}}` and `{{阅读时长}}`, sorted highlights by in-chapter offset, and added batch progress with unchanged-book skipping.

## v3.2.7 (2026-12-15)

### Added

- **Unified keyboard quick-annotation workflow for EPUB & PDF**: after selecting text or an existing annotation, complete marking, recoloring, restyling, and note-taking without touching the mouse:
  - **Colors**: `1`–`7` for EPUB's 7 highlight colors; `1`–`9`, `0` aligned with EmbedPDF's native color palette order (starting from `1` black).
  - **Styles**: `H` highlight, `U` underline, `W` squiggly, `O` outline (EPUB), `S` strikeout (PDF), working for both new selections and restyling selected annotations.
  - **Full selection popup shortcuts**: `N` note/comment, `F` flashcard, `E` send to doc (EPUB), `C` copy, `R` read aloud, `D` dictionary, `T` translate, `M` mask (PDF); active only when text or an annotation is selected so normal reading never misfires.
  - **Smooth editing controls**: use `Alt+number` / `Alt+style` to switch color/style while typing, `Tab` to jump to tags, `Enter` to save (`Shift+Enter` for newline), and `Esc` to cancel; customizable quick-mark commands are also registered in SiYuan's keymap settings.
- **Shortcut key badges**: high-contrast key badges integrated into EPUB's selection menu, quick-mark bar, and annotation card; PDF shortcuts are registered directly via EmbedPDF native `commands` with built-in tooltips and shortcut help.

### Fixed

- **EPUB squiggly style restored**: removed the obsolete `epubOnly` filter so all 4 native EPUB styles (highlight, underline, outline, squiggly) appear in both the edit card and quick-mark bar.
- **PDF outline opening when editing annotation style**: scoped EmbedPDF's sidebar auto-switch observer to left-sidebar panels only so opening style, comments, or search panels no longer pops open the outline.

## v3.2.6 (2026-12-15)

### Fixed

- **Page jump after "split and move"**: removed the `scrollWidth`-based stale-layout heuristic that falsely triggered full book reloads. The reader now tracks loaded section documents and rebuilds the renderer in place at the saved CFI only when SiYuan reparents a tab and reloads its iframes, while ignoring stale `relocate` events during the move so reading progress is never overwritten.
- **Narrow single-page text and zero-margin fallback**: removed the redundant "Fill Width" toggle; single-page and scrolled modes now expand to the reading area controlled directly by left/right margins (without adding column gap), while two-page mode delegates to foliate's native 720px measure (two columns when wide, auto-collapsing to one when narrow). Fixed header/footer margins falling back to defaults when set to `0px`.
- **EPUB footnote popups and backlinks**: aligned with Readest's native `FootnoteHandler` to distinguish in-text footnote references from endnote backlinks (supporting both `id` and `[name]` anchors), fixing backlinks opening in an external browser, non-superscript numeric footnotes failing to pop up, and 0×0 popup layout while hidden, and closing previous popup views before opening a new one.

### Improved

- **Open directly at the saved reading position**: passes the saved CFI/chapter into `view.init({ lastLocation })` so opening an EPUB no longer renders section 0 before jumping.
- **Streamlined EPUB core and event pipeline**: removed the duplicate `ResizeObserver`, manual column-width math, duplicate settings listener, dead touch-paging code, and 500ms keyboard setup timer; unified iframe key handling with `PageUp`/`PageDown` support; downgraded missing EPUB CSS assets to diagnostic warnings.

## v3.2.5 (2026-12-14)

### Fixed

- **Reader no longer fits the pane after "split and move"**: SiYuan's "split right/down" creates a new tab (fine), while "split and move" re-parents the existing tab into the new pane. The iframes inside it are reloaded by the browser and re-laid out at the old column width, and no further size notification arrives — text stayed laid out at the old width, the right side was clipped, and fonts looked unapplied. The reader now watches the container size the same way foliate does, updates its layout config on every size change, and — when the iframes are still stuck at the old column width after a section loads — reopens the book at the current position to rebuild the views (once per size, so it never flickers). (#70)
- **Two-page mode is no longer forced into a single page**: a fixed threshold used to override the "double page" setting just to avoid clipping. Column count now follows both the setting and the actually available width — two columns whenever they fit, single page only when the pane is too narrow — and each column matches the CSS column width, so text is never clipped.
- **Dragging the split divider adapts live**: no more waiting for the mouse release, and iframe layout is never read mid-drag, so there is no stutter or white flash.
- **Read-aloud entry** is back in the status bar (same pattern as the reading-stats icon) so TTS can start from any tab; the in-reader toolbar button stays, and the mini player docks to whichever button triggered it.

### Improved

- Reflow is handed back to foliate's native path: only `max-inline-size` / `max-column-count` and friends are updated, `render()` / `goTo()` are never called manually, matching the native feel.

## v3.2.4 (2026-12-13)

### Fixed

- **Dragging the split divider next to the reader**: the book body lives in an iframe, and mouse events inside it never bubble to the parent document, so the divider missed `mousemove`/`mouseup` while the pointer crossed the page — it felt stuck, and kept resizing after the button was released. The reader now yields pointer events for the duration of a divider drag, so releasing ends it immediately with no extra click. Not being able to shrink past a certain width is SiYuan's own layout minimum, not the plugin. (#70)

## v3.2.3 (2026-12-12)

### Improved

- **Text width follows foliate's native measure again**: the body no longer stretches to the whole reading area by default; it uses foliate's built-in 720px measure, which keeps lines comfortable on large screens. Turn on "Fill Width" under paragraph settings when you do want full-width text.
- **Column count handed back to foliate**: no longer hard-coded per view mode — foliate derives it from the available width, so a narrow window falls back to a single page instead of squeezing two columns. (#69)

### Fixed

- Corrected the v3.2.2 side effect of setting `max-inline-size` to the container width, which made single-page lines too long and pushed two-page spreads past the container. (#69)

## v3.2.2 (2026-12-12)

### Fixed

- **Single / double-page text width**: foliate's `max-inline-size` drives both column width and column count; setting it only for continuous scrolling left paged mode on the 720px default, so the same margins produced a narrow strip of text. Both modes now use "container width minus side margins", and switching views no longer jumps. (#69)
- **Continuous scrolling header/footer overlap**: scrolled mode reserved no room for the header and footer, so the first line sat under the header and the last line under the footer. The viewport now gives up their exact height and the text scrolls between them. (#69)

## v3.2.1 (2026-12-12)

### Improved

- **Long-list rendering and scrolling**: the full-page shelf no longer reads every book record just to count annotations (that capability is gone from the database), cutting kernel file reads during a single refresh from 1057 to 30 and first-screen time from 3918 ms to 153 ms. Grid badges lost their frosted-glass blur and the status stamp its blur filter, removing roughly 4000 composited layers at 1000 books and bringing the grid switch down from seconds of stutter to 26 ms. The grid and list now render 150 items up front (WeRead shelf 80, notebooks 60) and append while you scroll; WeRead covers load on demand and its sync requests wait for the first frame; hidden tabs no longer reload on annotation broadcasts. (#69)
- **Remembered shelf view state**: view mode, shelf material, sort field and direction, source (local / WeRead), current group, status/format/rating filters and roaming mode now share the settings store the sidebar shelf uses, so the full-page shelf comes back the way you left it.

### Fixed

- **EPUB selection toolbar placement**: foliate keeps one iframe per section and paging only moves the outer scroller, so an old section's iframe offset leaking into the current selection could throw the toolbar to the page edge. The anchor is now computed from the visible section only, guarded by a visible-column check, measured on the selection's last line instead of the whole selection's bounding box, and the old modulo fudge is gone. (#67)
- Fixed the toolbar drifting to a random position after search jumps or repeated page turns, which previously needed closing and reopening the tab to recover. (#67)
- Fixed an open selection toolbar surviving keyboard page turns; it now collapses on foliate's `relocate` event.
- The bottom stats popup is trimmed to four counters (total / today / finished / read) and no longer reads every book record for an annotation total.

## v3.2.0 (2026-12-11)

### Added

- **Incremental reading & shelf roaming**: queue books from the shelf context menu, book details, bulk actions, or the new roaming drawer — no placeholder documents are created in SiYuan. Two schedulers (weighted random roam / strict priority) drive a collapsible reader-top roam bar with one-tap feedback (boost priority / normal progress / snooze / drop) and automatic hand-off to the next book; the stats panel adds a roaming KPI and a priority distribution card.
- **Selection flashcards & in-text review (EPUB & PDF)**: select text to open a lightweight card composer with cloze (drag-select or double-click a keyword to blank it out), Q&A, heading (auto-extracted prompt) and excerpt cards; a "SiReader Flashcards" notebook is created and reused automatically, with minimal backlink styles (`🔖` / short title / none) and deck selection. Both readers share consistent per-type styling, and cards support left-click to reveal the answer and right-click to edit in place with SiYuan block sync.
- **Sidebar flashcard review & unified filters**: the sidebar annotation panel gains a Flashcard type rendered per subtype, with answers hidden by default, click-to-flip review, and one-tap jump to the source text or edit; the filter panel is rebuilt around sort order, type, flashcard subtype, color, style, tags and extra conditions, with removable active-filter chips at the top.
- **Integration API v2**: `window.sireader.integration` now exposes `listBooks()` and `openBook()` so external scripts and plugins can read shelf metadata (including incremental-reading state) without creating documents, and open or focus any book directly.

### Improved

- **Unified annotation visuals**: EPUB annotation dialogs, sidebar annotation/note cards and full-text hover previews now share SiYuan-native rounded cards, crisp borders, colored type badges (flashcard / annotation / note / bookmark) and compact card heights, with emoji clutter removed.
- **Performance and module cleanup**: sidebar filter counts are computed in a single pass with faster date formatting for smoother scrolling and filtering over large annotation sets; the PDF reader and flashcard logic were split into focused modules (`src/flashcard/`, `src/pdf/pdfFlashcard.ts`, `src/pdf/pdfCommands.ts`) with dead code removed.

### Fixed

- Fixed PDF reflow pages turning washed-out white in dark mode and third-party themes; reflow now renders through an adaptive theme layer.
- Fixed PDF pages not refreshing live after switching SiYuan dark/light mode or third-party themes until a manual reload.
- Fixed plain highlight annotations being shown as "Note" in the sidebar; annotations and notes are now distinguished by whether a comment exists, and duplicate cloze background highlights are de-duplicated.
- Fixed intermittent `flashcard entity was not found` errors when creating cards on SiYuan v3.9+.
- Fixed a possible white screen after editing EPUB annotations, and incremental-reading state not being saved when queuing books quickly.
- Restored the reading-stats entry button in the status bar (removed together with the stats popup during the v3.0.0 shelf rewrite); click it to check session / today / total reading time and the reading calendar.

## v3.1.6 (2026-12-10)

### Improved

- **Smaller offline bundle**: pruned unused foreign EmbedPDF locale/stamp packs and redundant inline fallback modules (~1.7 MB smaller) while keeping 100% offline PDF reading intact.

### Fixed

- Fixed Edge online TTS `403 Forbidden` handshake errors by upgrading to Sec-MS-GEC v2.
- Fixed bottom toolbar disappearing after search jumps (#60) and system touch-callout popups triggered on the second stroke while drawing in PDF (#64).

## v3.1.5 (2026-12-10)

### Added

- **PDF Read-Aloud (TTS) support**: listen to text-based PDFs directly from the bottom PDF toolbar or floating TTS bar, or read selected text from the PDF selection menu using system, online, offline, or custom AI voices.
- **Synced PDF sentence highlight & auto-scroll**: highlights the exact sentence being spoken and scrolls smoothly to keep it in view, turning pages automatically and clearing highlights on stop without touching annotations.

### Improved

- **Smart PDF sentence splitting & cross-page navigation**: merges hard line breaks and hyphenated English words cleanly, with sentence-by-sentence previous/next navigation across pages.

## v3.1.4 (2026-12-09)

### Added

- **Better offline voices with one-click download**: added built-in one-click downloads for **Matcha (Chinese & English)**, **Kokoro (103 voices)**, and **Kitten (lightweight English)** so you can listen to books completely offline.
- **Custom AI voice services**: connect to local AI voice tools (such as CosyVoice2, Fish-Speech, Kokoro, or ChatTTS) or compatible cloud TTS services for natural, human-like reading.
- **Language filter for online voices**: shows common Chinese and English voices by default with quick filter tabs (`Common` / `Chinese` / `English` / `JP & KR` / `All`).

### Improved

- **Smoother, quieter reading experience**: rebuilt the entire read-aloud engine for system, online, offline, and custom voices; merged all voice & offline model settings into one place; reduced CPU usage and fan noise during offline playback.

### Fixed

- Fixed highlight mismatch when skipping to the previous/next sentence, first-sentence stall on start, ignored online voice pitch, and infinite loop when reading selected text.

## v3.1.3 (2026-12-09)

### Added

- **High-performance MDict (`.mdx` / `.mdd` / `.css`) offline dictionary engine**: supports HTTP Range chunked reads, desktop zero-copy local mounting (no sync bloat), block-level LRU memory caching, prefix suggestions, and Shadow DOM rendering with full dictionary styling and on-demand `.mdd` media.
- **Native SiYuan editor selection lookup**: added a dictionary button to SiYuan's native selection toolbar (`updateProtyleToolbar`) and a global "Open dictionary" command for looking up words anywhere in SiYuan notes.

### Improved

- **Rebuilt dictionary architecture & popup UI**: consolidated into `src/dict/` with a new Vue popup supporting single-tab & multi-dictionary aggregate views, lookup history, English lemmatization, and polished POS/example typography adapted to SiYuan light/dark themes.

### Fixed

- Fixed bottom border-radius clipping on the dictionary dialog and async race conditions when switching dictionary tabs rapidly.

## v3.1.2 (2026-12-09)

### Added

- **One-click TOC export / copy as nested Markdown list**: export or copy the PDF / EPUB table of contents from the TOC toolbar as an indented Markdown list with chapter backlinks to structure your reading notes instantly.
- **No page-turn animation & PDF top toolbar setting**: added a "None" page-turn style option and a setting to hide the PDF top toolbar by default.
- **Master toggles for text & paragraph overrides**: added master switches in Text and Paragraph settings to toggle all override flags at once.

### Fixed

- Fixed PDF zoom level and page layout (spread / flow / orientation) not persisting globally across reopen.
- Fixed the mobile text-selection popup being covered by native HarmonyOS / Android selection menus by placing it below the selection (or at the top safe area when near the bottom).

## v3.1.1 (2026-12-09)

### Added

- **Two new bookshelf materials**: added **Wood** and **Liquid Glass** shelf styles alongside the default Minimalist style in the SiReader overview tab, with one-click switching and automatic adaptation to SiYuan theme colors and dark mode.

### Improved

- **Codebase cleanup & optimization**: streamlined and optimized files, logic, styles, and rendering performance across the codebase.

### Fixed

- Fixed SiYuan Cloud import list rendering, WeRead status filter counts, and drag-and-drop highlight flickering.

## v3.1.0 (2026-12-08)

### Added

- **EmbedPDF-native PDF text reflow engine**: completely removed MuPDF WASM and `scribe-layout`. Text and geometry are extracted directly through a zero-patch EmbedPDF 3.6 document plugin with automatic SiYuan OCR fallback for scanned/image pages, then rendered as a genuine PDF stream directly inside EmbedPDF — keeping 100% of native highlights, underlines, notes, ink, search, and zoom tools working out of the box.
- **On-demand in-place paging for large PDFs**: opens reflow instantly around the current page window and seamlessly appends/prepends new batches in-place via EmbedPDF's native `pageEdit.insertFromBytes` as you scroll, with per-book caching of extracted/OCR'd pages for instant revisits.
- **Export/save complete reflowed PDF**: click "Export reflowed PDF" in EmbedPDF's document menu while in reflow mode to save the full reflowed book (including OCR results and a searchable/selectable invisible text layer) as a standalone PDF file.

### Improved

- **Zotero-inspired paragraph continuation & visual-row glyph merging**: unified visual-row grouping for mixed CJK/Latin font runs and OCR boxes, plus right-margin slack, indent/hanging-indent detection, centered-heading detection, and cross-page unfinished paragraph merging to eliminate mid-sentence breaks.
- **Full bidirectional annotation sync between reflow & original PDF**: sidebar marks always stay bound to the original book during reflow; clicking any sidebar mark stays inside reflow mode and reveals the exact projected highlight; creating, updating, or deleting annotations syncs bidirectionally with exact original PDF coordinates and selected text.
- **Typography density & rendering performance**: refined reflow pages to `595×842pt` proportions with `2.25x` HiDPI rendering, single-canvas reuse, binary `toBlob` encoding, and shared width measurement caching.
- **Feature-first architecture & bundle diet**: reorganized `src/` by domain (`pdf/`, `epub/`, `tts/`, `marks/`, `bookshelf/`, `online/`, `weread/`), removed 14.8 MB of unused `sherpa-onnx.wasm`, and cleaned up obsolete MuPDF runtime settings.

### Fixed

- Fixed `ReferenceError: chunk is not defined` on mousemove over the Overview 3D shelf wall.
- Fixed `ReferenceError: rememberSelection is not defined` on PDF open and a background extraction race condition on early reflow close.
- Fixed reflow-created annotations showing generic "Annotation" text in the sidebar, landing at mismatched coordinates on exit, and not removing from the live reflow view when deleted in the sidebar.

## v3.0.0 (2026-12-07)

### Added

- **"Library" full-page bookshelf**: a new standalone tab that brings the bookshelf, statistics, import, and editing together in one place instead of a narrow side panel.
- **Spine wall view**: books are drawn as real shelf spines — cover, top edge, and spine with proper occlusion. Hovering pulls a book out to the upper left to reveal its full cover, and it slides back when the pointer leaves. The whole row keeps a slight curve so it does not look rigid.
- **Four view modes**: spine / grid / list / compact, switchable with one click. The list view adapts between 1–3 columns based on container width.
- **Statistics panel (10 cards, 7 chart types)**:
  - Monthly reading (area chart, Jan–Dec)
  - Book distribution (dot matrix, one dot per book)
  - Format split (semicircle gauge)
  - Reading calendar (52-week heatmap, Monday-aligned, split into two rows)
  - Rating distribution (five-star bars)
  - Top books by time (top 5)
  - WeRead: cloud overview (radar chart), time split (bars), category preference, longest reads
  - Cards share a unified size, arrange adaptively by threshold, and reflow on narrow screens
- **WeRead integration**: WeRead books appear as a separate source tab next to the local shelf. Statistics now include cloud shelf count, notes, total reading time, reading days, finish rate, category preference, and longest-read books.
- **Complete import panel**: three sources — local files, links, and cloud drive. Metadata (title, author, cover, format, size) is parsed before confirming the import. Supports "copy import" (files stored in SiYuan assets) and "link import" (only the original path is recorded). Group, status, and rating can be set during import.
- **Cloud drive browsing**: browse cloud folders, expand them level by level, search by keyword, multi-select, and select a whole folder to recursively collect the books inside.
- **Book editing panel**: edit title, author, cover, tags, status, rating, and groups directly in the page. The cover accepts an image URL or an assets path with live preview.
- **Context menu**: available in both spine and list views, with the same items as the sidebar shelf (open, details, edit, copy link, show data location, status, rating, groups, remove).
- **Batch operations**: enter selection mode from the toolbar, click books to select them, then batch-update status, rating, groups, or delete.
- **Drag-and-drop import**: drop book files from the system file manager onto the shelf.
- **Group management**: name a group when creating it; rename by double-clicking or via the context menu, or delete a group.

### Improved

- **Full internationalization**: all 198 strings on the page are wired into the i18n system, with complete Chinese and English entries. Switching the language takes effect immediately.
- **Unified styling**: font sizes reduced to 5 tiers (9 / 10.5 / 12.5 / 14 / 18), radii to 3 tiers (4 / 7 / 10). Cards, dialogs, and buttons reuse SiYuan's native palette and controls (`b3-text-field`, `b3-button`, three-level `--b3-theme-surface` backgrounds).
- **Interaction performance**: spine hit-testing is now pure geometry (no DOM queries, no timers), so moving the pointer no longer causes layout thrashing. Spine layout is cached in a computed and only recomputed when data changes.
- **Unified icons**: view switcher, details, and refresh icons were added to the icon library with consistent sizing and stretch protection.

### Fixed

- `y="NaN"` errors in spine text under extreme layouts that could blank the whole shelf.
- Spine text layout for English and punctuation: CJK stays vertical, digits stay upright, Latin letters and symbols rotate 90° clockwise so they read left-to-right from top to bottom.
- Excessive vertical padding and off-center title on spines.
- Cloud folders that would not expand and selections that showed no highlight.
- Book deletion failing because `window.confirm` is blocked in SiYuan.
- New groups being created without a chance to name them.

### Notes

- This release does not change the existing reader, annotations, dictionary, or TTS capabilities. It adds a standalone bookshelf page and keeps it in sync with the sidebar shelf.

## v2.8.9 (2026-12-06)

### Improved

- Upgraded the EmbedPDF runtime 3.2.0 → 3.6.0: the engine worker is roughly half the download, text geometry is read in batches (page text hit-testing and selection are about twice as fast), forms gained field purposes, date/time formats, placeholders, image fields and "repeat a field across pages", signatures take PNG/JPEG marks and a reserved size, and pointer drags no longer leave ghosts.

### Fixed

- The PDF comment reply box is multi-line again (patch re-applied to the 3.6.0 chunks): Enter no longer submits — Ctrl/Cmd+Enter does — so an IME candidate confirmation is not sent as a comment.

### Known issue

- Chinese text in text-box / free-text annotations shows as boxes after closing and reopening the book (clicking it renders correctly). Reported upstream as [issue #1214](https://github.com/embedpdf/embed-pdf-viewer/issues/1214) and will be picked up once fixed.

## v2.8.8 (2026-12-06)

### Fixed

- Chinese text in PDF text boxes / free-text annotations turned into boxes after commit: the committed text is painted by pdfium from an appearance stream, and the default annotation font Helvetica has no CJK glyphs. The plugin now registers a system CJK font (SimHei on Windows, with macOS/Linux candidates) as the engine's glyph fallback, so both rendering and appearance generation get real glyphs; when no system font is found it falls back to the old behaviour. The previous font-variable and input-CSS workarounds were removed — they only reached the DOM, never the appearance stream.

## v2.8.7 (2026-12-06)

### Added

- A read-only bookshelf event bridge for outside plugins such as the SiYe "Bookshelf" card: `sireader:request-books` returns a shelf snapshot (optionally filtered by group, with `books` plus `groups`/`counts`), and `sireader:open-book` opens or activates a book by its URL. Read-only, and it never exposes file paths or annotation text.

### Fixed

- Chinese text in PDF text boxes rendered as boxes again: the upstream font variables reference each other (`--epdf-font` ↔ `--embedpdf-host-font`), so both fall back to a Latin-only stack. Text inputs inside the viewer's shadow now get the CJK stack directly, and the font variables are re-applied whenever the theme stylesheet is replaced.
- Fixed "open the PDF first, then in-text links work": the root cause was absolute `file://` paths in book records, which stop resolving once the workspace is moved or renamed (an already-open tab is only activated and paged, which is why opening first worked). Files inside the workspace are now stored and read through relative `/data/…` paths, so moving the workspace or changing a drive letter needs no record fixes and no longer reads a whole book synchronously on the main thread; older `file://` records are mapped on read.
- "Remove / Delete permanently" now only clears files inside the plugin's managed folder, so original books inside the workspace are never deleted along with them.

## v2.8.6 (2026-11-30)

### Fixed

- Restored the PDF "Default sidebar" setting: pick Thumbnails, Bookmarks or Attachments as the panel shown when you open the sidebar by hand (Bookmarks by default); the sidebar never opens by itself. It was removed in v2.8.1 with the old sidebar API and is now driven by the reader's panel commands.

## v2.8.5 (2026-11-26)

### Fixed

- Text reflow no longer stops after the first screen with `An ArrayBuffer is detached and could not be cloned`. The accumulated reflow PDF was handed to the viewer, which transfers the bytes to its pdfium worker and detaches the caller's buffer, so the next merge had nothing valid to splice. A live copy is now kept for merging and only a copy is handed to the engine.
- Continued windows are no longer blank: documents are spliced with MuPDF's `graftPage` instead of `insertPage` (which expects a PDFObject), so `non-page object in page tree` is gone as well.
- Backward extends no longer overlap the pages already shown, so a page can no longer appear twice.
- Continuing a reflow no longer jumps to the start of the new window: the page index is re-mapped so you stay exactly where you were reading.
- Reflow PDFs are generated in memory only and are never written to `data/public` (every continued window used to leave another copy behind). They are saved to `assets/` only when you click "Export reflow PDF", and that export now includes the annotations drawn in the current window. Leftover reflow temp files can be deleted safely.
- Marks and backlinks copied or sent to notes from a reflow now point at the matching page of the source PDF (reflow pages are mapped back to source pages) instead of a temporary reflow URL that no longer resolves.
- Showing a reflow no longer reports success when it failed, and leaving reflow no longer keeps using the reflow annotation key.

### Improved

- Reflow windows are 6 pages instead of 12, with a 2-page lookahead, so the first paint and every page turn are faster; the source PDF is no longer re-copied or re-parsed per window, windows are grafted incrementally inside the worker, and merged output is saved without recompression.

## v2.8.4 (2026-11-26)

### Added

- PDF theme support: the page, canvas, text, page shadow and control corners follow the reading theme, working with both the built-in presets and custom theme colors, and switching themes applies immediately.
- A new "Runtime assets" settings section gathers the PDF reflow runtime (MuPDF), the speech runtime (sherpa-onnx) and the offline voice models in one place, each row showing whether it is downloaded, where it lives, and a download button.

### Changed

- "Note insertion" is split by purpose into "Note insertion" and "Annotations & Sync"; every row now puts its label on top with the control filling the row, and descriptions moved to hover tooltips.
- PDF "Page sharpness (scans)" moved to "Interface layout" with a one-line description.
- The sync path keeps only four actions: create the block, update it, append a comment, delete it; the ineffective dedupe and all debug logging are gone.
- PDF theming now lives in a single file, dropping the theme-name lists, dark-mode probing and per-node recolouring.

### Fixed

- Annotation sync follows your "Insert target": Open document, Daily Note and Clipboard each do their own thing, and the bound document is only the fallback for "Under notebook / Under document" or when insertion fails.
- The clipboard target really copies now, once per annotation.
- Annotation blocks keep their shape: one annotation maps to one block, edits rewrite that block, and comments are written into the note instead of adding another quote level.
- A failed cursor insert falls back to the bound document with a toast, and "Sync on add" no longer inserts the same annotation twice.
- Deleting an annotation deletes only its own block: no leftovers and no `tree not found` errors.
- Bound-document checks use the filesystem, so a document bound a moment ago is no longer treated as deleted.
- Link templates are exported exactly as configured: empty placeholders no longer leave `****`, a dangling `- ` or extra blank lines.
- Multi-line notes and several comments no longer fall out of the quote block, and `$&` or `$1` in a note is no longer treated as a replacement pattern.
- Binding a document no longer needs membership: without the "Book editing" entitlement the "Bind document" menu entry works directly.
- Reflowing a scanned PDF no longer produces a blank document: an OCR'd PDF with a text layer reflows from that layer, and a reflow that lays out no page fails with the reason instead of returning an empty file.
- Fixed the first-use runtime download for reflow and offline reading: the download source is restored, and the failure message names both the file URL and the target folder.

## v2.8.3 (2026-11-23)

### Fixed

- Faster startup: the dock and top-bar icons no longer appear later than other plugins, because data checks now run in the background instead of holding up the UI. Readers still wait for those checks, so upgraded users never see an empty shelf.
- No more repeated data checks on every startup: already-migrated data is remembered and skipped, and when the shelf has not changed the per-book record check is skipped too, so startup uses less work and finishes sooner.
- PDF annotations no longer insert duplicates into your note: adding a comment, marking done or not done, editing an annotation, or repeatedly editing a comment used to leave extra blocks behind. One annotation now maps to exactly one block, with comments stacked in order after it.
- Deleting a PDF annotation now really removes its block: previously the block was re-inserted right away and a `tree not found` error could pop up.
- Editing an annotation no longer wipes the comments already appended to it: annotation blocks are quotes whose body sits in a child block, and rewriting the whole block used to rebuild that child too.
- Editing a comment no longer adds a second one: each comment remembers its own block, so an edit changes just that line.
- Marking done or not done only changes the status and no longer writes extra text into the note.
- Highlights and underlines drawn from the top "Annotate" toolbar now carry the selected original text into your note, instead of only the backlink and the word "Annotation".
- For screenshot annotations with a text comment, the template's text slot keeps the selected original text and the note goes to the note slot, so the two no longer overwrite each other.

### Changed

- Half the install size: the PDF reflow engine (MuPDF) and the offline speech engine are no longer bundled and are downloaded on first use, taking the install size from about 50 MB down to about 20 MB. Each downloads once when you first use "PDF reflow" or "Offline reading" and is cached locally afterwards, so it still works offline.
- Removed leftover build files (about 3.3 MB) and runtime files that are no longer used, leaving a cleaner plugin folder.
- Chinese text in PDF text boxes no longer renders as empty squares: the font chain inside the viewer now uses a stack with CJK glyphs.
- The reply box in the annotation sidebar is now a multi-line input you can drag taller, so long comments no longer squeeze into a single line. Enter adds a new line and `Ctrl/Cmd + Enter` sends.
- Jumping from the right-side annotation panel no longer plays an extra scroll animation and matches the other jumps in the reader.
- Slimmed down the annotation sync implementation: removed the ineffective content-fingerprint dedupe, a duplicated insert helper, and the whole diagnostic logging chain. The sync path now keeps only four actions: create the block, update it, append a comment, delete it.

## v2.8.2 (2026-11-19)

### Added

- Bookshelf search now covers the whole shelf: searching inside a group no longer stays in that group, and group names, titles, authors, tags, file names and paths, status, format and metadata (publisher / ISBN / description) all match; words are split on spaces and all must hit, matching groups themselves show up as results, and the compact view no longer hides matched books that live inside a group.
- Grid cover status is now an edge-bleeding watermark: reading / finished / unread sits on the bottom-right corner, scales with the cover, and gets a tilted, softly blurred, haloed look with a fuzzy feel instead of a misaligned badge.

## v2.8.1 (2026-11-19)

### Fixed

- Fixed the reader's table-of-contents button doing nothing and page jumps plus settings sync failing at the same time: the reader initialised in the wrong order, so the rest of its setup never ran.

## v2.8.0 (2026-11-17)

### Added

- Full-screen button for EPUB and other non-PDF readers: one button to enter and leave full screen, with the icon following the state (PDF keeps its built-in full screen).
- The translation window is wider (720px, up to 92vw), the source and translation boxes size to their content and can be dragged taller, and the engine picker plus "Add as annotation" stay pinned so the dialog itself never scrolls.
- New "Page sharpness (scans)" setting with five levels, defaulting to the built-in value. High-resolution scans look soft at normal zoom; raising it sharpens them at the cost of memory, and it applies after reopening the PDF.

### Fixed

- Fixed membership features needing a SiYuan restart after "Recover entitlement": the license state is now shared across the app, so it takes effect immediately.
- Fixed bookshelf search inside a group only finding that group: any keyword now searches the whole shelf, and group names, author, status, tags, file names and paths all match (space-separated words, all must match).
- Fixed blurry exported images for shape annotations: exports now render at about 288 dpi, small marks keep enough pixels, and polygon annotations are included too.
- Fixed annotation backlinks opening at the last reading position instead of the target page: the jump target now goes through a single-slot handoff consumed once the reader is ready, with "restore last position" cancelled, covering the not-open, already-open and cross-book cases (the timer-based retry polling is gone).
- Fixed a horizontal scrollbar (the grey bar) appearing under a settings row on hover: the settings list now scrolls vertically only, and the "Note insertion" group uses the same flat row structure as the other groups.

## v2.7.3 (2026-11-17)

### Fixed

- Cloud books from Siyuan Cloud now fall back between routes: when the `/d/` download route fails, SiReader retries through the `/p/` preview route instead of returning an error page, which previously surfaced as `File type not supported` for EPUB.
- If upstream returns a gzip body without a `Content-Encoding` header, SiReader decompresses it from the magic bytes before parsing (`.gz` files themselves are excluded).
- When the fetched content is not a real EPUB/PDF, the error now reports the byte size and the file header (hex when not printable), so you can tell whether the file or the transfer is at fault.
- Fixed books that share a title but differ in format (for example the EPUB and the PDF of the same book) being treated as one tab: the "already open" check now compares the book url and uses the title for display only. Legacy tabs without a recorded url still fall back to the title so the same book never opens twice.
- Fixed one book opening duplicate tabs: the tab lookup now scans every layout (right and bottom docks included) and compares urls through the candidate normalization, so differently encoded addresses of the same file still match.

## v2.7.2 (2026-11-17)

### Added

- PDF annotations can be bound to a SiYuan block and opened from the annotation toolbar: importing, sync-on-add, and sending to a document record the block automatically, and a `siyuan://blocks/<id>` or bare block id link becomes that binding.
- Bookshelf search splits on spaces: `guangdong 2026` requires every word to match, and file names, paths, and links are searched too.

### Fixed

- Fixed PDF annotations not showing their quoted text in the sidebar: the 3.x engine no longer stores the selected text on the annotation, so it is written into `custom.text` when the annotation is created, which the sidebar, backlink copy, and send-to-document paths all read.
- Fixed `Cannot read properties of undefined (reading 'x')` when jumping to an annotation from the sidebar: annotation rectangles now accept both `{origin,size}` and `{x,y,width,height}`, with the same normalization used by annotation image cropping and record writes.
- Fixed shape annotations reading as the generic "Annotation" in the sidebar: they now read "Shape annotation", apart from text annotations.
- Fixed a PDF bookmark jump changing the zoom level: a bookmark only has a placeholder rect, so it now scrolls to the page and keeps the current zoom.
- Fixed an empty tooltip bar appearing when hovering a setting that has no description.
- Fixed "Show data location" reporting unsupported for books on the cloud drive or moved away: it now resolves the local file when possible, otherwise opens the link or explains and copies the path.
- Fixed the bookshelf context menu not reopening after a click elsewhere, and a drag cursor showing up on right-click.
- Fixed annotation backlinks doing nothing while the PDF tab was open but not ready yet: the jump now waits for the document and retries before focusing the annotation.
- Fixed the missing-file error not naming the file: it now includes the missing path so the link works again once the file is back.

## v2.7.1 (2026-11-15)

### Added

- The bookshelf book menu now offers “Show data location”, which jumps straight to the book's data or original file.
- The bookshelf book menu now offers “Copy link”, which copies a Markdown link (`[Book](sireader://resume?url=…)`) using the same “link format” template as annotation export; clicking it resumes at the saved position without an annotation anchor.

### Fixed

- Fixed deleting a PDF annotation not deleting the block already bound in the document: the binding was only written to metadata during a session, while deletion used the snapshot taken at creation time.
- Fixed a PDF backlink only opening the book instead of jumping to the annotation on the first click: the target is now stashed until the reader is ready, then executed.
- Fixed imprecise PDF annotation positioning: the annotation is now selected and its area scrolled slightly above the viewport center, instead of jumping to the top of the page and leaving the content in the lower third.
- Fixed PDF reading progress jumping back to the cover after sleep or lock: a restored page was overwritten by the first layout, so it now re-jumps once and does not write progress while restoring.
- Fixed shape annotations not showing their frame after being inserted into a document (which also hid other annotations inside the frame): added the “Include the annotation in exported images” switch, which exports the frame with the picture.
- Fixed Chinese input in PDF comment and annotation note fields: Enter during IME composition is no longer treated as submit by upstream.
- Fixed shape annotation “sync on add” not working: tool style defaults were passed to the engine worker as a reactive object, triggering DataCloneError so annotation events never flowed back.
- Fixed “Show data location” reporting “no local file” for link-only or externally imported books: it now opens the link or locates the original `file://` file.
- Fixed the PDF toolbar “delete redaction” command using a non-existent icon name and logging console warnings repeatedly.
- Fixed SiYuan refresh/reload hanging after opening a PDF: upstream enables “confirm before leaving” by default, and any document judged to have unsaved changes blocks `beforeunload`; SiReader persists annotations itself, so the engine's document always looks unsaved and every reload was cancelled. The confirmation is now disabled.
- Bounded the save and wait steps of plugin unload, so one stuck write can no longer keep SiYuan's refresh/reload hanging.
- Fixed the PDF annotation “delete” button tooltip mixing in an English shortcut name.
- Fixed exported shape annotation images carrying the annotation stroke; only page content is captured now.
- Fixed the “keep tool after drawing” switch having no effect: turning it off now returns to the default tool after drawing; the switch appears on both the “annotate” and “shapes” toolbars and its state is saved.
- Fixed large scanned pages looking blurry at some zoom levels: the base image budget `render.fullPage.maxWidth` was raised from 640 to 1280.
- Fixed reaching the end of a page scrolling the outer page: upstream's new, default-on `stage.scrollChaining` is disabled.
- Fixed PDFs in the SiYuan cloud drive (siyuan-cloud) failing with `is not an asset path`: plugin virtual paths are no longer handed to SiYuan's built-in PDF tab and always fall back to the plugin reader.
- Clicking a cloud-drive file now prefers siyuan-cloud's new `data-reader-href` (`siyuan://plugins/siyuan-cloud/open?path=…`), matching links inserted or copied in documents.
- Document exclusion path rules now also apply to that `data-reader-href` link shape.

### Known Issues

- Legacy GB-standard PDFs (no embedded CJK font and no character map, typically typeset with Founder or WPS in the 2000s) show Latin text and correct layout but leave every Chinese character blank. Re-checked on EmbedPDF 3.2.0: the official `engine.fallbackFonts` still trips a WASM out-of-bounds during rendering, and PDFium's native system-font interface has no effect in this wasm build, so neither glyph-fallback route is usable — it has to wait for an upstream fix, and this release ships no temporary font or build patch. Until then open these files in another reader, or OCR / re-export the PDF with embedded fonts. Scanned PDFs, forms, signatures and ordinary PDFs are unaffected.

## v2.7.0 (2026-11-12)

### Added

- The PDF reader now uses EmbedPDF's native drag-to-open, multi-document tabs, measurement, thumbnails, outline, screenshots, redaction, form design, and read-only mode.
- Document menu adds annotation JSON import/export and PDF change-layer import/export; importing a change layer opens the source PDF in a separate tab and preserves the changes.
- Restored hover-to-view PDF annotation notes. Selecting text or an annotation offers dictionary lookup, translation, copy-backlink, and send-to-SiYuan actions.
- SiYuan table of contents, quick notes, and toolbar visibility toggles integrate with the native bottom toolbar; mobile keeps the reader close entry.
- PDF native outline and annotation panels use EmbedPDF outline navigation; the thumbnail entry opens the native thumbnail panel.
- Restored copy-screenshot after area selection, with quick-send targets updating live during PDF reading.
- Document-link auto-import exclusion adds "exclude keywords" and "exclude paths": keywords match filenames or links with `*` wildcards, paths exclude whole directories by prefix, covering `assets/` and SiYuan cloud (web drive) files.

### Fixed

- Fixed legacy annotation tool settings causing PDF white screens or SiYuan freezes; legacy settings are converted to the current colors, line widths, dashes, and arrow styles on load.
- Kept legacy annotation data compatibility, converting geometry, colors, arrow endpoints, and stamp resources; new annotations write back to SiReader records through native EmbedPDF events. Fixed empty-color annotations breaking the sidebar list.
- Fixed PDF translation using the old selection API, and broken rectangle and redaction-delete shortcuts; updated the translation, dictionary, copy-backlink, and notebook icons.
- Fixed the reader failing to mount when the PDF tab source is not a valid file object.
- Fixed the settings panel multiline inputs being stretched by a fixed minimum height. Removing `min-height:96px` lets textarea height follow `rows` again: the document-link exclusion keywords, paths, and regex return to 2 rows instead of 4.
- GB PDF Chinese garble remains unresolved. The official 3.1.0 `engine.fallbackFonts` triggers WASM memory out-of-bounds on Adobe-GB1 samples without embedded CJK fonts, so it is disabled; upstream has open CJK missing-glyph and font-config discussions with no matching fix.
- Fixed legacy SQLite data no longer being read after upgrading from v0.9.x–v1.2.x, leaving the bookshelf empty. Startup now auto-detects `reader.db` / `reader.last-good.db` in the plugin directory, as well as the `petal/siyuan-sireader-backup/<timestamp>/` backups left by older migrations, and imports books, annotations, groups, settings, and reading records. Import is idempotent by "source + byte size", so repeated launches or re-copying the same database never duplicate.
- Fixed old `pdf://title_size` backlinks in notes showing "book not found" after the book was re-imported as a `file://` entry. Opening books, resume links, the annotation panel, and link-hover preview now resolve to the existing book by "filename" and "title + size", then jump to the original annotation.

### Improved

- Improved document-link exclusion settings: direct keyword and path input boxes with one-click common-path presets and live link-match testing; regex remains an advanced option.
- Moved the document-link exclusion setting under "Open & Interface → Bookshelf Config" to group bookshelf-related options and avoid hunting through note insertion.
- Reordered the sidebar's top navigation: the notebook button moves after annotations, and the settings button is fixed as the last item; also fixed old configs adding the notebook button after settings when backfilling.
- Migrated from the EmbedPDF 2.x Snippet to the official `@embedpdf/viewer` and `@embedpdf/engine` 3.1.0 API, removing the old Snippet, duplicated document management, scroll/zoom code, and Shadow-DOM-dependent DOM patches.
- Reader commands and shortcuts map to native EmbedPDF `commands`; document lifecycle uses `viewer.documents.open()`, `setActive()`, `download()`, and `close()`. Extra tabs stay isolated from SiReader bookshelf annotation data.
- Page navigation, zoom, scroll, and rotation are handled by the native `stage`; zoom shortcuts use native zoom stepping, reducing custom scroll/zoom logic. Removed the duplicate PDF scroll-direction setting.
- Annotations use native `annotation.create()`, `update()`, `delete()`, and events; view contexts come from `viewer.get()` and `viewer.forDocument(id).get()`. SiReader keeps storing compatible legacy annotation records.
- Cover and offline annotation previews reuse `localEngine().open()`, `page.text.get()`, and `page.render.image()`, removing the hidden Viewer and old engine bridge.
- Reflowed PDFs open in the same Viewer through the native multi-document interface, preserving source-page and annotation mapping plus the save-wait before switching.
- Build uses local Viewer, Engine Worker, and WASM, with adjusted reflow Worker browser builds to remove build warnings.
- Legacy data migration now merges: existing books, annotations (deduplicated by annotation ID), progress, and settings take precedence, only filling gaps; `daily_reading` annotations aggregate into `daily.json`, empty PDF progress and chapter are backfilled, and the original database file is neither deleted nor rewritten.
- Legacy annotation compatibility improved: legacy flat PDF annotations (highlight / note / ink / shape) are converted to EmbedPDF structure using real page heights on open, keeping page numbers, rectangles, ink paths, and note text unchanged, with stable annotation IDs and no duplicates on repeated opens.
- The legacy database engine loads on demand: the WASM-inlined SQLite parser is downloaded only when a legacy database is detected, adding no startup cost or main-bundle size.

[EmbedPDF 3.x official migration guide](https://www.embedpdf.com/docs/viewer/vanilla/migrate)

## v2.6.1 (2026-11-03)

### Fixed

- Fixed malformed paths that clipped the Notes and Hide icons in the PDF bottom toolbar.
- Unified page-turn animation settings for the native PDF outline and comments with the reader's table of contents, using instant jumps or smooth scrolling according to the current setting.

## v2.6.0 (2026-11-02)

### Added

- Added a notebook page and quick-note window, accessible from the sidebar and EPUB/PDF readers. Search for and add SiYuan documents, create groups, open documents for editing, and bind documents to the current book for quick access.
- The quick-note window can be pinned. An empty notebook suggests adding frequently used documents, and the prompt disappears once content is added.

### Improved

- Simplified EPUB/PDF reflow: removed unused legacy iframe styling, empty clock updates, and the old PDF page-cache interface; unified EPUB override styles and shared PDF types; reused committed source-PDF snapshots to reduce repeated exports and page matching.
- Consolidated the reflow main-thread service, shared types, and coordinate mapping, reducing production modules from 9 to 5. Worker messaging is now internal, and related tests are consolidated.
- Preserved the reflow core and service directories in packaged source to prevent files with the same name from overwriting each other.
- PDF reflow now generates a PDF with a real text layer and opens it in the same EmbedPDF reader. Native reading features—including pagination, zoom, selection, annotations, search, drawing, screenshots, and export—use the same reader, replacing the separate text layer and manual selection/annotation bridge.
- Reflow annotations retain their character-position mapping to the source. Edits, deletions, and mappings restored for legacy annotations stay in sync with the source. OCR text and graphic annotations without reliable mappings appear as page comments on the source to prevent misplaced highlights.

### Fixed

- Fixed reader tabs staying on a loading screen when restored in a new window or moved from a tab into a new window.
- Fixed the “New window” setting opening the reader in a new tab in the current window.
- Fixed flickering caused by redundant layout updates when switching from a document tab back to the EPUB reader.
- Fixed borders appearing in images copied or inserted into documents from PDF shapes with no fill or stroke color. To insert a borderless image: select a shape tool → set the line width → set both fill and stroke colors to “None” → draw the shape around the desired area → insert the annotation into a document.
- Kept annotations and backlinks separate between the reflowed PDF and source, mapped reading progress to source pages, waited for pending writes before switching, and restored the previous document if loading failed.
- Fixed notebook search results that could not be opened from the reader, and the `Field [notebook] must not be null` error when hovering over document-tree items.

## v2.5.8 (2026-10-29)

### Improved

- Updated tooltips across the reader, bookshelf, table of contents, annotations, settings, and WeRead UI to follow SiYuan's `ariaLabel` conventions and use consistent text and positions.
- Clarified the Chinese plugin display name as “思阅-思源 EPUB/PDF 阅读器”.

## v2.5.7 (2026-10-22)

### Added

- Expanded offline voice-model management to import Kokoro-82M (103 Chinese and English voices), Piper VITS packs, and Xiaoya voice packs, and to browse, switch, and remove installed models.
- Added SiReader Reading Lifecycle Integration API v1 for version and capability discovery, stable reading events, and effective reading-time queries. Events do not expose book titles or URLs; see the [bilingual API documentation](https://github.com/mm-o/siyuan-sireader/blob/main/docs/integration-api.md) ([Issue #55](https://github.com/mm-o/siyuan-sireader/issues/55)).
- Added a XiaoLu LeiQie panel widget for recently read books and reading progress, with click-to-resume support and cleanup when the plugin is uninstalled ([Issue #57](https://github.com/mm-o/siyuan-sireader/issues/57)).
- Added portrait and landscape scroll-direction settings for PDF reading.

### Improved

- Moved offline voice inference to a dedicated Worker and improved model import, management, preloading, and continuous playback.
- Improved membership binding and entitlement checks: show service errors clearly, preserve still-valid cached entitlements during temporary network failures, and clear stale cache only after the server confirms there is no entitlement.
- Switched cursor insertion to SiYuan's official `insertContent` API, removed the legacy editor-positioning and internal insertion logic, and added bilingual error messages.

## v2.5.6 (2026-10-14)

### Added

- Added local font selection so installed system fonts can replace book fonts.

### Fixed

- Fixed footnote links in some books failing to open the footnote popup.
- Fixed font overriding not applying to some books.

## v2.5.4 (2026-10-12)

### Improved

- WeRead highlight exports now follow the book's chapter order while preserving the original order within each chapter.

### Fixed

- Fixed cloud-drive callback links retaining temporary local addresses by normalizing them to stable SiYuan paths.
- Improved callback-link readability by preserving Chinese filenames and path structure while encoding only required URL characters.
- Fixed [Issue #58](https://github.com/mm-o/siyuan-sireader/issues/58): text inside SiYuan tables could not be copied with Ctrl+C after opening the PDF reader.

## v2.5.3 (2026-10-09)

### Added

- Added a SiYuan kernel-plugin network bridge for WeRead, book-source search and downloads, translation, dictionaries, and other online requests across desktop, server, and Docker deployments.
- Added an EPUB “Override book font” setting that can optionally replace the book’s font family.

### Improved

- Aligned EPUB font handling with Readest: native book fonts and carefully designed font sizes are preserved by default, with font-family overriding applied only when enabled. Removed the legacy Foliate-internal header and footer injection so the outer reader owns their display.
- Aligned EPUB typography with Readest's default rules: Chinese books use 2em first-line indentation by default while preserving the book's native heading hierarchy, fonts, font sizes, bold text, paragraph styles, and inline formatting. Paragraph wrapping, alignment, code fonts, and image-paragraph exceptions now follow the same baseline.
- PDF language switching now uses EmbeddedPDF's native locale configuration.

### Fixed

- Fixed server-mode group covers being rendered with a different path treatment from book covers.
- Fixed [Issue #59](https://github.com/mm-o/siyuan-sireader/issues/59) by completing global Chinese and English i18n, including the bookshelf “Unknown author” label and the reader TOC button when switching SiYuan's language.
- Fixed the PDF interface not following SiYuan's language setting.
- Large scanned PDFs may still trigger `Sibling task failed` when searching again after clearing a search; this has been reported upstream and is tracked in [Issue #853](https://github.com/embedpdf/embed-pdf-viewer/issues/853).

## v2.5.1 (2026-10-04)

### Added

- Added percentage-based quick navigation to the EPUB reader toolbar, allowing direct jumps to an approximate reading position.
- Added batch book-data completion for PDF, EPUB, MOBI, and AZW3, including missing covers and metadata without overwriting existing user content, with progress reporting.
- Group covers can now use a cover from a book in the group or a custom cover; the group editor follows the book editor layout.

### Improved

- EPUB TOC now automatically expands and scrolls to the current chapter when opened, making back-and-forth reference reading faster.
- Unified file reading, cover parsing, cache refresh, and completion flows; the bookshelf now refreshes automatically and synchronizes filesystem timestamps for current and backup records after completion.
- Improved batch-processing speed and bookshelf sorting, including consistent recent-reading sort direction, while reducing duplicate reads, refreshes, and UI updates.
- Consolidated duplicate completion, sorting, file-reading, and editor logic, and expanded diagnostics for cover-loading failures.

### Fixed

- Fixed cloud-drive file reads that prevented PDF cover parsing.
- Fixed missing or broken EPUB/PDF covers and covers that only appeared after a manual bookshelf refresh.
- Fixed cancelling group editing returning to the add-content page.

## v2.5.0 (2026-09-30)

### 新增

- 新增 [Issue #36](https://github.com/mm-o/siyuan-sireader/issues/36) 微信读书导出功能：支持自定义模板，将书籍信息、封面、阅读链接、详情链接、ISBN、出版社、分类、出版时间、字数、阅读人数、评分、简介、目录、划线、书签和想法增量同步到思源子文档，并保留章节跳转及划线与想法的关联关系。

### 优化

- 同步 Foliate 上游分页、脚注与 TTS 能力，保留 WebView 选区兼容和安全销毁处理。
- 优化连续朗读衔接：当前句播放与下一句预加载协同工作，减少句间等待和播放断续。
- 优化朗读高亮：按当前实际播放句更新高亮样式，避免预加载误触发高亮或弹出浏览器选区菜单。
- 重构朗读播放小窗：采用紧凑的原位展开布局，统一播放、暂停、切句、停止和语音设置，与阅读器控制栏保持同一状态。
- 优化 [Issue #48](https://github.com/mm-o/siyuan-sireader/issues/48)：恢复 EmbedPDF 原生页面缓冲策略，预加载相邻页面，减少滚动时页面短暂模糊。

### 修复

- 修复在线语音请求产生无效音频、导致语音无法播放的问题，并完善异常连接的恢复处理。
- 修复文件写入时间戳单位错误，避免新写入的 JSON 文件显示为 1970 年。
- 修复书架“最近阅读”排序误用添加时间的问题；最近阅读现在按最后阅读时间排序。
- 修复鸿蒙端书架触摸点击响应偏慢的问题，优化移动端触摸反馈。
- 修复 [Issue #54](https://github.com/mm-o/siyuan-sireader/issues/54)：深色模式下微信读书内嵌网页滚动条显示为白色的问题，在网页加载完成后注入跟随页面前景色的滚动条样式。
- 修复 [Issue #51](https://github.com/mm-o/siyuan-sireader/issues/51)：EPUB 阅读器内容位于 iframe 时，点击正文无法关闭思源原生页签弹窗的问题；现在会将阅读器内容交互同步给宿主页面。
- 修复 [Issue #53](https://github.com/mm-o/siyuan-sireader/issues/53)：PDF 导入时自动渲染第一页并保存为默认封面。
- 修复 [Issue #47](https://github.com/mm-o/siyuan-sireader/issues/47)：从思源文档打开附件时，书架标题自动去除时间戳和随机后缀。
- 修复 [Issue #49](https://github.com/mm-o/siyuan-sireader/issues/49)：整理 EPUB 阅读器主题样式注入逻辑，修复暗色和自定义主题下背景与文字颜色互相覆盖导致的白底浅字问题。

### v2.3.6 (2026.9.29)

### Fixed

- Fixed `Storage checksum mismatch`, missing book metadata, and invisible PDF annotations after switching plugin versions or syncing devices. Legacy checksums, write-ahead logs, and in-memory caches were removed in favor of direct SiYuan file API reads and writes.
- Added a one-time legacy-data recovery for books currently on the shelf. Missing content is supplemented from legacy record paths and migration backups; current values win ID conflicts, existing records are snapshotted first, and successful recovery is not repeated.
- Fixed startup aborting and hiding the top-bar and dock entries when automatic recovery encountered an unversioned or malformed legacy record. Recognizable unversioned records are normalized, while other failures are isolated per book and logged.
- Fixed `DataCloneError` while creating groups, editing book metadata, or processing annotations imported from external PDF applications.
- Fixed `Managed file size mismatch: got unknown` after importing data or books.
- Fixed PDFs losing their record association when local paths, cloud-drive URLs, or synced device paths changed by supporting stable data IDs together with legacy Book URL aliases.
- Fixed stale full snapshots overwriting newer PDF annotations, deleted annotations reappearing, the final edit being lost on close, and concurrent progress/annotation saves overwriting one another.
- Fixed SiYuan data-change notifications triggering repeated recovery or writes; sync notifications now refresh consumers only.

### Improved

- Upgraded EmbedPDF from `2.14.4` to `2.15.1`, adding programmable text selection and fixing overlapping redactions that missed targeted text or removed adjacent text, including vertical text, transformed nested forms, and stale replacement text.
- Reworked annotation integration around EmbedPDF's standard `importAnnotations()` / `exportAnnotations()` and committed-event APIs. Annotation changes are serialized and persisted by ID without duplicate saves during import.
- Preserved binary contexts for stamps and similar annotations, separated native PDF annotations from plugin-managed annotations, and drained annotation/progress work before closing a reader.
- Improved first-page rendering and progress restoration for large PDFs, reducing blank-screen waits, stalls, and initial page-state overwrites.
- Simplified storage by removing duplicate caches, WAL, checksum wrappers, and obsolete files while retaining ordered per-file writes, cross-window locking, schema validation, and corrupt-data protection.
- Expanded diagnostics across storage, migration, recovery, sync, and PDF annotation flows with timing, source, and recovery-difference statistics.

### v2.3.4 (2026.9.27)

### Fixed

- Fixed checksum mismatches after switching between newer and older plugin versions, and improved legacy-data recovery and migration locking.
- Strengthened storage-version, structure, and corruption checks; storage errors now include the affected key instead of silently overwriting data.
- Unified PDF annotation and storage-boundary data normalization, fixing `DataCloneError` when external PDF annotation objects enter a transaction.

### Improved

- Hardened the storage read/write flow with unified write verification and retries, improving compatibility with short-lived SiYuan file API visibility delays and concurrent writes.
- Improved compatibility for PDFs containing large numbers of annotations from other readers, preventing reactive or engine-owned objects from reaching persistent storage directly.
- Reduced PDF first-screen preloading so large scanned PDFs prioritize the current page, lowering initial wait time and memory use.

### v2.3.3 (2026.9.27)

### Added

- Added downloadable offline TTS voice packs and local voice-pack playback. Browser WASM inference is currently single-threaded, so playback may sound intermittent; queueing and inference performance will be improved in a future release.

### Fixed

- Fixed file-size validation errors during data import.
- Fixed manual bookshelf group creation not responding.
- Fixed mini-program binding QR-code requests not retrying through SiYuan's network proxy when the endpoint returned an error (Issue #56).

### v2.3.2 (2026.9.25)

### Fixed

- Reworked PDF and EPUB annotation persistence to perform creates, updates, and deletions in annotation-ID order, preventing delayed full snapshots from restoring deleted annotations or overwriting newer notes during repeated create, delete, and refresh cycles.
- Fixed automatic SiYuan document synchronization writing block IDs back through a stale PDF annotation object; block IDs are now merged into the latest annotation data without overwriting changes the user just made.
- Fixed PDF annotations temporarily remaining in the left-hand list after deletion; the list now reloads after the reader event has settled.
- Fixed annotations reappearing when an initial save failed, the annotation was immediately deleted, and the failed operation was later replayed; deletion is now reliably executed as an ordered operation on the same record.

### Improved

- Added a unified transactional storage layer with revisions, checksums, per-file ordered queues, cross-window locks, write-after-read verification, cache invalidation, and pending-task draining during shutdown.
- Settings, license state, reading statistics, page-script settings, bookshelf indexes, reading progress, and annotation records now use transactional reads and writes, reducing inconsistencies caused by concurrent overwrites or abnormal exits.
- Failed writes are retried and replayed before later operations on the same record; automatic PDF/EPUB insertion into SiYuan documents runs only after the corresponding annotation has been reliably written and verified.
- Cross-file changes use recoverable write-ahead logs under `transactions/`; unfinished transactions are recovered during startup and their logs are removed after a successful commit.
- Managed books, covers, backgrounds, fonts, and dictionaries now use temporary writes, file-size verification, and atomic publication, preventing interrupted writes from leaving incomplete files.
- When upgrading from legacy JSON storage for the first time, the original data is backed up once to `backups/storage-v1/<timestamp>/` and verified before migration. This directory is a static migration snapshot, is not continuously updated, and is not the active data source.

### v2.3.1 (2026.9.23)

### Fixed

- Fixed QR-code login failures and slow loading with the production mini-program endpoint, which returns an image directly; the image URL is now loaded natively by the browser without an extra request or Base64 conversion.

### v2.3.0 (2026.9.23)

### Added

- Added search when importing books or moving them to a bookshelf group, making large group lists easier to navigate.
- Added reading-status dots to compact bookshelf view to distinguish unread, in-progress, and completed books by color.
- Added Tencent, Youdao, Volcengine, WeChat, and MyMemory translation engines. Volcengine and WeChat use the SiYuan network proxy and work on both desktop and mobile.
- PDF translation results can now be added directly as annotations, preserving the selected source text and writing the translation as a reply.
- Added a PDF annotation lock switch: after an annotation is completed, the toolbar either returns to hand-pan mode or keeps the selected annotation tool active.

### Improved

- Refined compact bookshelf layout with consistent group and book row heights, SiYuan-style hierarchy markers, and clearer status/progress alignment.
- PDF page-turn settings now use EmbedPDF's official `instant` and `smooth` APIs for consistent TOC, annotation, and adjacent-page behavior; redundant interception and custom scrolling logic were removed for more stable navigation.
- Shift-click resource links now use SiYuan's native logic to open in the system default application instead of being intercepted by SiReader.

### Fixed

- Fixed accidental drag-and-drop while swiping the bookshelf on mobile; mobile grouping now uses the book menu while desktop drag-and-drop remains available.
- Fixed blank EPUB readers and missing TOCs in some mobile WebViews by restoring the required Foliate group APIs and initialization/progress-restore order.
- Fixed errors from asynchronous saves running after a mobile plugin reload destroyed the plugin instance.
- Fixed EPUB image annotation field mapping so image descriptions are saved as notes without occupying the text field.
- Fixed cross-section EPUB footnotes that failed to open or displayed an entire chapter; standard `type="noteref"` / `type="rearnote"` structures are supported and popup height adapts to the footnote content.
- Fixed concurrent progress and annotation saves overwriting one another when multiple PDF readers were open in split view by serializing merged writes.
- Fixed PDF views being unloaded after a new tab was dragged into split view, which reset the page and hid annotations; the view is now rebuilt with reading state restored.
- Fixed text selection crossing columns in double-column PDFs.
- Fixed Microsoft translation returning the source text after an API failure and restored keyless translation.
- Fixed WeRead toolbar buttons remaining after they were disabled or being registered repeatedly when re-enabled.
- Fixed EPUB image browser behavior diverging from SiYuan's native interface by reusing its script version, toolbar, title, and preview behavior.

### Authorization and Membership

- Unified the short-path membership API to fix failures with legacy QR-code endpoints.
- Improved QR-code authorization and membership-entitlement synchronization.

### v2.2.8 (2026.9.13)

### Fixed

- Fixed the PDF annotation menu freeze caused by the missing `sireader:copy-annotation-link` command.
- Fixed PDF annotation backlinks failing for filenames containing reserved special characters.
- Fixed EPUB mouse selection not turning pages at the edge in paginated mode; cross-page selection now works without holding Shift.

### Added

- Added native SiYuan shortcuts for all PDF functions, with a `PDF` prefix in command names.

### v2.2.7 (2026.9.9)

### Fixed

- Fixed repeated plugin reloads and UI stalls caused by file-change notifications in newer SiYuan versions.
- Fixed unstable PDF engine loading by bundling the PDF core resources directly in the plugin.
- Fixed the continuous-scroll scrollbar position and restored the native scrollbar at the far right of the reading area.

### Added

- Added unified import, export, and deletion management for background images, fonts, and offline dictionaries.
- Added direct background image display, font style previews, and background image thumbnail previews.

### Improved

- Expanded continuous-scroll content to the available reading width, reducing unnecessary side margins.
- Improved continuous-scroll keyboard navigation with Foliate's native scrolling and page-turn behavior, retaining a small reading overlap.

### Note

- Word-count statistics are not added for now because the EPUB/PDF engines lack a low-cost raw word-count API, and full extraction could affect opening and reading performance.

### v2.2.6 (2026.7.29)

### Improved

- Optimized loading, section indexing, and persistence for EPUB books with large annotation datasets, preventing repeated full scans, redundant writes, and concurrent record overwrites from freezing SiYuan.
- Annotation saves now use dirty checks and single-pass batch merging, skip unchanged data, and serialize writes for the same book.

### Fixed

- Fixed long UI stalls caused by specific EPUB/JSON annotation data repeatedly triggering section calculation and persistence work.

### v2.2.5 (2026.7.28)

### Added

- Aligned EPUB page-turn styles with Readest/Foliate: Push, Slide, and Page Curl are now used directly, while continuous scroll remains Foliate-native.
- Added Feishu documentation sync notes and document index configuration for publishing README and changelog content to Feishu Wiki.
- EPUB highlights now follow the last color and style selected in the note panel instead of always using the default blue highlight.
- Quick highlights and automatic annotation sync now reuse the unified note insertion path and fall back to appending at the bottom when no document is bound.

### Fixed

- Fixed EPUB Auto (SiYuan) theme not following SiYuan dark-mode theme changes correctly and falling back to an overlay-like effect instead [#44](https://github.com/mm-o/siyuan-sireader/issues/44) [#45](https://github.com/mm-o/siyuan-sireader/issues/45).
[View full changelog](https://docs.745201.xyz/docs/changelog/sireader/)

## 📋 Complete Feature List

| Module | Feature | Description |
|--------|---------|-------------|
| **📚 Reading** | Format Support | EPUB/PDF/TXT/Online novels |
| | Themes | 8 preset themes (Default/Almond/Autumn/Green/Blue/Night/Dark/Gold) + Custom |
| | Reading Modes | Single/Double page/Continuous scroll |
| | Page Turn Style | Push/Slide/Page Curl; Continuous Scroll |
| | Open Mode | New tab/Right tab/Bottom tab/New window |
| | Navigation Position | Left/Right/Top/Bottom, Custom modules and sorting |
| | TOC Navigation | TOC/Bookmarks/Marks, Search chapters, Reverse, Jump |
| | Footnote Recognition | Auto-recognize footnotes/endnotes/references/terms, Click to popup |
| | Text Settings | Font/Size/Letter spacing/Line height/Paragraph spacing/Text indent |
| | Layout Settings | Horizontal margin/Vertical margin/Column gap/Header footer height/Max content width |
| | Visual Enhancement | Brightness/Contrast/Sepia/Saturation/Invert |
| | Reading Statistics | Session/Daily/Total time, Reading calendar, Book distribution, Favorite books, Rating distribution, Format distribution |
| | PDF Toolbar | Zoom/Rotate/Search/Print/First page/Last page, Floating/Fixed style, Opacity adjustment |
| | Bottom Toolbar | TOC/Previous/Next/Settings/Search |
| | Full-text Search | Search book content, Highlight results, Jump support |
| **🖊️ Annotation** | Colors | 7 colors (Red🔴Orange🟠Yellow🟡Green🟢Pink🩷Blue🔵Purple🟣) |
| | Styles | Highlight/Underline/Border/Wavy |
| | Quick Annotate | Select color and style in toolbar, Select text to annotate |
| | PDF Advanced | Ink annotation, Shape annotation (Rectangle/Circle/Triangle), Fill function |
| | Note System | Add detailed notes, Real-time editing, Add tags |
| | Bookmarks | Add/Remove bookmarks, Bookmark list management |
| | Line Notes | Add line-level notes to paragraphs |
| | Annotation Management | Filter by color/chapter, Sort by time/date/chapter, Delete annotations |
| | Quick Send | Configure quick document list (max 5), One-click send annotations |
| | Auto Sync | Auto-sync annotations to bound SiYuan documents (Add/Delete/Modify) |
| | Undo Annotation | Ctrl+Z to undo recent annotation |
| | Copy Settings | Custom link format, Variables: Title/Author/Chapter/Position/Link/Text/Note/Image |
| | Precise Location | Use CFI/Page number for precise positioning, Jump to original text |
| **🔊 TTS** | TTS Mode | Edge TTS (Online free), Local browser (Offline) |
| | Offline Voice Packs | Download and reuse local voice packs; browser WASM playback may currently be intermittent |
| | Multi-voice | Hundreds of online and local voices, Favorite commonly used voices |
| | Smart Playback | Loop selected text, Play from selected paragraph, Play from current page, Read selected text |
| | Precise Highlighting | PDF highlights current text precisely, EPUB auto-scrolls to current paragraph |
| | Playback Control | Pause/Resume, Fast forward/backward 10s, Auto page turn, Auto stop |
| | Voice Parameters | Speed/Volume/Pitch adjustment |
| | Playback Options | Auto play, Highlight reading text, Auto page turn |
| **📚 Bookshelf** | Group Management | Folder groups, Smart groups (Auto-filter by tags/format/status/rating) |
| | Sorting | Recent read/Added time/Reading progress/Rating/Duration/Title/Author/Recent update |
| | View Modes | Grid/List/Compact |
| | Multi-filter | Status/Rating/Format/Tags/Update status |
| | Book Management | Edit book info (Title/Author/Cover/Rating/Status/Tags), Remove books |
| | Document Binding | Bind SiYuan documents, Auto-sync annotations |
| | Batch Operations | Batch convert EPUB styles, Batch adjust width |
| | Interface Settings | Cover size adjustment (80-160px), Toolbar opacity adjustment |
| | Update Check | Check online book updates |
| | Add Books | Local files (EPUB/PDF/TXT), HTTP(S) links, Absolute/Relative paths |
| **🔍 Search** | Online Sources | Multi-source concurrent search, Built-in Anna's Archive/Project Gutenberg/Standard Ebooks |
| | Custom Sources | Support JSONPath/CSS/XPath/JavaScript/Regex |
| | Rule Combination | Support `&&`/`||`/`%%` combination, `{$.path}` nesting, `@put/@get` data sharing |
| | Source Management | Import/Export/Enable/Disable/Edit/Delete sources |
| | Format Filter | Filter search results by format |
| | Quick Add | One-click add search results to bookshelf |
| | Chapter Search | Search book chapter content |
| **📖 Dictionary** | Online Dictionaries | 7 sources (Cambridge/Youdao/Haici/Character/Phrase/Zdic/Bing) |
| | Offline Dictionary | Support StarDict and dictd formats |
| | Smart Recognition | Auto-select the most suitable dictionary |
| | Dictionary Management | Add/Delete offline dictionaries |
| **🌐 Translation** | Translation Services | Azure/Google/Yandex/AI Translation(Free)/AI Translation(SiYuan) |
| | Selected Translation | Translate selected text directly |
| | Translation Panel | Independent translation panel to display results |
| **⚙️ Others** | Authorization System | Trial/Monthly/Annual/Lifetime membership |
| | Shortcuts | Custom shortcuts (Previous/Next/Bookmark/PDF operations, etc.) |
| | Data Management | Managed book files, records, and settings storage |
| | Mobile Support | Support PDF reading (EPUB/TXT not supported yet) |

---

## 💎 Membership Features

### Feature Comparison

| Category | Feature | 🆓 Free | ⭐ Trial | 💎 Monthly | 👑 Annual | 🏆 Lifetime |
|----------|---------|---------|---------|-----------|----------|-----------|
| **📚 Reading** | Format Support | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Themes | Default | 8 + Custom | 8 + Custom | 8 + Custom | 8 + Custom |
| | Reading Modes | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Page Animation | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Text Settings | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Layout Settings | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Visual Enhancement | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Statistics | Simple | Full | Full | Full | Full |
| | TOC Navigation | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Footnote Recognition | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Full-text Search | ✓ | ✓ | ✓ | ✓ | ✓ |
| | PDF Toolbar | ✓ | ✓ | ✓ | ✓ | ✓ |
| **🖊️ Annotation** | Colors | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Styles | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Quick Annotate | - | - | - | ✓ | ✓ |
| | PDF Advanced | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Note System | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Bookmarks | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Line Notes | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Management | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Quick Send | - | - | - | ✓ | ✓ |
| | Auto-sync SiYuan | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Undo | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Custom Link Format | ✓ | ✓ | ✓ | ✓ | ✓ |
| **🔊 TTS** | TTS Function | - | ✓ | ✓ | ✓ | ✓ |
| | Online Voices | - | - | ✓ | ✓ | ✓ |
| | Local Voices | - | ✓ | ✓ | ✓ | ✓ |
| | Smart Playback | - | ✓ | ✓ | ✓ | ✓ |
| | Selected Text | - | ✓ | ✓ | ✓ | ✓ |
| | Precise Highlighting | - | ✓ | ✓ | ✓ | ✓ |
| | Playback Control | - | ✓ | ✓ | ✓ | ✓ |
| | Voice Parameters | - | ✓ | ✓ | ✓ | ✓ |
| **📚 Bookshelf** | Basic | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Folder Groups | - | ✓ | ✓ | ✓ | ✓ |
| | Smart Groups | - | - | ✓ | ✓ | ✓ |
| | Assets Sync | - | - | ✓ | ✓ | ✓ |
| | Sorting | ✓ | ✓ | ✓ | ✓ | ✓ |
| | View Modes | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Multi-filter | ✓ | ✓ | ✓ | ✓ | ✓ |
| | View Book Info | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Edit Book Info | - | ✓ | ✓ | ✓ | ✓ |
| | Document Binding | - | ✓ | ✓ | ✓ | ✓ |
| | Batch Operations | - | ✓ | ✓ | ✓ | ✓ |
| | Add Methods | Local files | Local/Link/Path | Local/Link/Path | Local/Link/Path | Local/Link/Path |
| **🔍 Search** | Online Sources | - | - | ✓ | ✓ | ✓ |
| | Custom Sources | - | - | ✓ | ✓ | ✓ |
| | Source Management | - | - | ✓ | ✓ | ✓ |
| | Format Filter | - | - | ✓ | ✓ | ✓ |
| | Chapter Search | - | - | ✓ | ✓ | ✓ |
| **📖 Dictionary** | Online | 2 (Youdao/Bing) | All 7 | All 7 | All 7 | All 7 |
| | Offline | - | ✓ | ✓ | ✓ | ✓ |
| | Smart Recognition | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Management | - | ✓ | ✓ | ✓ | ✓ |
| **🌐 Translation** | Services | - | ✓ | ✓ | ✓ | ✓ |
| | Selected Text | - | ✓ | ✓ | ✓ | ✓ |
| **⚙️ Others** | Custom Shortcuts | - | ✓ | ✓ | ✓ | ✓ |
| | Data Management | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Mobile Support | PDF | PDF | PDF | PDF | PDF |
| | Technical Support | Community | Community | Priority | Priority | Highest |
| | New Features | - | - | - | Priority | Highest Priority |
| | Updates | Free | Free | Free | Free | Lifetime Free |

### Membership Tiers

**🆓 Free** - Basic reading + Full annotation  
**⭐ Trial (7 days)** - Full features (except Quick annotate/Quick send/Online search)  
**💎 Monthly** - Full features (except Quick annotate/Quick send)  
**👑 Annual** - Full features + Quick annotate + Quick send + Priority support  
**🏆 Lifetime** - All features + Lifetime updates + Highest priority

---

## 💡 Tips

### Reading Tips
- **Theme Switch** - Use Default/Almond in daytime, Night/Dark at night
- **Shortcuts** - ← → for page turn, Space for page turn, PageUp/Down for page turn

### Annotation Tips
- **Color Classification** - Red for core concepts, Yellow for general points, Green for positive cases, Blue for supplementary, Purple for questions
- **Quick Annotate** - Select color in toolbar then select text to annotate, Ctrl+Z to undo

### Dictionary Tips
- **Quick Lookup** - Double-click to select and query
- **Offline Dictionary** - Download StarDict format dictionaries, Upload and use without network
- **Dictionary Sorting** - Adjust order in dictionary management, Prioritize frequently used dictionaries

### PDF Tips
- **PDF Shortcuts** - T for text selection, H for hand tool, I for ink annotation, S for shape annotation, Ctrl+wheel to zoom
- **Ink Annotation** - Suitable for handwritten notes and highlighting
- **Shape Annotation** - Rectangle selection, Circle marking, Triangle indication
- **Toolbar Drag** - Long press toolbar button to drag position
- **Multi-line Comments** - The reply box in the annotation sidebar is a multi-line input you can drag taller; Enter adds a line, `Ctrl/Cmd + Enter` sends
- **Selected Text Carried Over** - Highlights and underlines drawn from the top "Annotate" toolbar now sync the selected original text to your note, not just the backlink
- **One Block per Annotation** - Adding comments, marking done, or editing an annotation updates the same block instead of inserting duplicates; comments stack in order after the annotation
- **Deleting Removes the Block** - Removing a PDF annotation also removes its synced block; editing an annotation keeps the comments already appended to it
- **Screenshot Annotations** - For image annotations with a text note, the template's text slot keeps the selected original text and the note goes to the note slot

---

## ❓ FAQ

**Q: Can't open EPUB file?**  
A: Check if the file format is standard EPUB and not corrupted

**Q: A book from Siyuan Cloud fails with `File type not supported`?**  
A: That message comes from the EPUB parser and means the bytes are not a zip. SiReader self-heals in three steps: it prefers the `/d/` download route and falls back to the `/p/` preview route; if the response lacks `Content-Encoding` but starts with `1f 8b`, it decompresses it; and if the content still is not a valid EPUB/PDF, the error reports the byte size and file header so you can tell whether the file or the transfer is at fault. Also upgrade Siyuan Cloud to 0.8.3+, which pins `Accept-Encoding: identity` so upstream never gzips the file in the first place.

**Q: Annotations not saved?**  
A: Check if notebook or parent document is correctly configured in annotation settings

**Q: Dictionary not responding?**  
A: Check network connection, some dictionaries require internet

**Q: AI translation failed?**  
A: SiYuan AI requires OpenAI API configuration in Settings → AI, or use "AI Translation (Free)" option

**Q: Offline dictionary not working?**  
A: Ensure complete dictionary files (.ifo/.idx/.dict.dz or .index/.dict.dz) are uploaded and enabled in dictionary management

**Q: Theme switch not working?**  
A: Refresh reader page or reopen the file

**Q: PDF annotations misaligned?**  
A: Try rescaling or rotating the page, annotations will auto re-render

---

## 🙏 Acknowledgments

- [SiYuan](https://github.com/siyuan-note/siyuan) - Excellent plugin development framework
- [Foliate.js](https://github.com/johnfactotum/foliate-js) - Powerful EPUB rendering engine
- [PDF.js](https://github.com/mozilla/pdf.js) - Mozilla's PDF rendering engine

---

## 📄 License

Original SiReader code is licensed under [MIT](LICENSE). PDF reflow bundles AGPL components; combined distributions must comply with their licenses. See [third-party notices](THIRD_PARTY_NOTICES.md).

---

<div align="center">

**Development Philosophy**: Simple · Efficient · Elegant · Perfect

Made with ❤️ by SiReader Team

</div>
