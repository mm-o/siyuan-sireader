# SiReader Integration API v2

SiReader exposes its integration surface at `window.sireader.integration`:

```ts
{
  protocol: 'sireader-integration',
  version: 2,
  capabilities: ['lifecycle.events', 'session.query', 'books.read', 'ir.read', 'books.open'],
  getSessionFocus(options?: { localDate?: string }): Promise<{ focusMs: number }>,
  listBooks(): Promise<Array<{
    url: string
    title: string
    author: string
    format: string
    status: string
    progress: number
    read: number
    ir?: {
      enabled: boolean
      priority: number
      intervalDays: number
      nextReviewAt: number
      lastRoamAt: number
      roamCount: number
    }
  }>>,
  openBook(bookUrl: string, location?: string): Promise<boolean>
}
```

Check `protocol`, `version`, and `capabilities` before using the API. `getSessionFocus` reports milliseconds for a local calendar date (`YYYY-MM-DD`); omitting `localDate` queries today. It counts time only while the reader has document focus and the host window is visible. `listBooks` returns read-only bookshelf metadata (including optional Incremental Reading `ir` state) without generating placeholder documents in SiYuan, and `openBook` opens or focuses a book (optionally jumping to `location`). The `integration` property is removed when SiReader unloads.

The following window-level `CustomEvent`s are stable in v1/v2. Their `detail` is `{ at: number }`, where `at` is a Unix timestamp in milliseconds. Book titles and URLs are intentionally excluded.

| Event | Meaning |
| --- | --- |
| `sireader:reader-open` | A reader was opened |
| `sireader:reader-focus` | The reader gained document focus |
| `sireader:reader-blur` | The reader lost document focus, the tab changed, or the host window became hidden |
| `sireader:reader-close` | The reader was closed |

Legacy v1 names (`reader:open`, `reader:focus`, `reader:blur`, `reader:close`) are still dispatched for existing integrations; the v2 events add `bookUrl` to `detail` and are the recommended names.

## Optional recent-reading widget

When `小驴雷切` is installed, SiReader registers a `sireader-recent-books` home module. It shows up to five recently read books with progress. Its links use `sireader://resume?url=<encoded-book-url>` and reopen the saved reading position. Registration retries are bounded; the module is omitted when the host plugin is unavailable and is removed on unload.

---

# SiReader 集成 API v2

思阅通过 `window.sireader.integration` 暴露集成接口：

```ts
{
  protocol: 'sireader-integration',
  version: 2,
  capabilities: ['lifecycle.events', 'session.query', 'books.read', 'ir.read', 'books.open'],
  getSessionFocus(options?: { localDate?: string }): Promise<{ focusMs: number }>,
  listBooks(): Promise<Array<{
    url: string
    title: string
    author: string
    format: string
    status: string
    progress: number
    read: number
    ir?: {
      enabled: boolean
      priority: number
      intervalDays: number
      nextReviewAt: number
      lastRoamAt: number
      roamCount: number
    }
  }>>,
  openBook(bookUrl: string, location?: string): Promise<boolean>
}
```

使用前请检查 `protocol`、`version` 和 `capabilities`。`getSessionFocus` 返回指定本地日历日期（`YYYY-MM-DD`）的专注时长，单位为毫秒；省略 `localDate` 时查询当天，仅统计阅读器持有文档焦点且宿主窗口可见的时间。`listBooks` 只读返回书架书籍元数据（含可选的渐进阅读 `ir` 状态），不会在思源内生成空文档；`openBook` 打开或聚焦指定书籍（可选定位 `location`）。思阅卸载时会移除 `integration` 属性。

以下 window 级 `CustomEvent` 在 v1/v2 中保持稳定。事件 `detail` 为 `{ at: number }`，`at` 是 Unix 毫秒时间戳；事件不会暴露书名或 URL。

| 事件 | 含义 |
| --- | --- |
| `sireader:reader-open` | 阅读器已打开 |
| `sireader:reader-focus` | 阅读器获得文档焦点 |
| `sireader:reader-blur` | 阅读器失去文档焦点、切换页签或宿主窗口隐藏 |
| `sireader:reader-close` | 阅读器已关闭 |

v1 旧名 `reader:open`、`reader:focus`、`reader:blur`、`reader:close` 仍会一并派发，兼容既有接入；v2 事件在 `detail` 里额外带 `bookUrl`，新接入请用 `sireader:reader-*`。

## 可选的最近阅读小组件

安装“小驴雷切”后，思阅会注册 `sireader-recent-books` 主界面模块，展示最多 5 本最近阅读的书籍及进度。条目链接使用 `sireader://resume?url=<编码后的书籍 URL>`，点击后从上次阅读位置继续。注册会有限重试；宿主插件不可用时不影响思阅，思阅卸载时会移除该模块。
