# 微信读书 Agent API 使用整理

参考项目已下载到：

- `docs/obsidian-weread-plugin`
- 关键参考文件：`docs/obsidian-weread-plugin/src/api.ts`
- API 文档：`docs/obsidian-weread-plugin/docs/weread-agent-api.md`

## 网关

统一网关：

```text
POST https://i.weread.qq.com/api/agent/gateway
Authorization: Bearer <WEREAD_API_KEY>
Content-Type: application/json
```

请求体规则：

- `api_name` 必填，用来选择实际接口。
- `skill_version` 必填，当前使用 `1.0.6`。
- 业务参数平铺在 JSON 顶层，不包在 `params` 或 `data` 里。
- `errcode` 非 `0` 时按失败处理。

最小请求：

```json
{
  "api_name": "/store/search",
  "skill_version": "1.0.6",
  "keyword": "三体",
  "scope": 10,
  "count": 20
}
```

## 已接入本项目的公开模块

模块位置：

```text
src/weread/agent.ts
src/weread/context.ts
src/weread/sync.ts
src/bookshelf/overview/WereadDetail.vue
```

注册入口：

```text
src/online/HttpSources.ts
src/bookshelf/overview/Overview.vue
```

在「思阅」标签页切换到“微信读书”即可配置 API Key 并直接使用书架、笔记、书城搜索、推荐、统计与思源同步功能，无需独立标签页。

## Agent 可调用接口速查

书籍导入使用同一套 Agent 调用链，详情页和书架批量导入均复用这些接口：

- `/book/info`、`/book/chapterinfo`：书籍信息和目录
- `/book/bookmarklist`、`/book/bookmarklist?type=0`：划线和书签
- `/review/list/mine`、`/review/list`：个人及公开想法

“微信读书”页面的“导入文档”按钮使用当前来源 API Key，并复用思源文档创建逻辑。目标文档优先使用全局 `parentDoc`，没有时使用默认笔记本；每本书以稳定 `bookId` 建立子文档，文档内同步块通过属性标识，重复导入会更新该块，实现增量同步。

导出模板在“设置 → 笔记插入 → 微信读书导出模板”中配置，使用 `{{字段名}}` 占位符。除书籍基础字段外，还支持 `{{封面}}`、`{{目录}}`、`{{划线}}`、`{{书签}}` 和 `{{想法}}` 五个内容块；封面会复用现有图片下载和思源资源上传逻辑。

常用接口：

| 目的 | api_name | 关键参数 |
| --- | --- | --- |
| 搜索书籍 | `/store/search` | `keyword`, `scope`, `count`, `maxIdx` |
| 书架 | `/shelf/sync` | 无 |
| 书籍详情 | `/book/info` | `bookId` |
| 章节目录 | `/book/chapterinfo` | `bookId` |
| 阅读进度 | `/book/getprogress` | `bookId` |
| 笔记本概览 | `/user/notebooks` | 无 |
| 单本划线 | `/book/bookmarklist` | `bookId` |
| 个人想法 | `/review/list/mine` | `bookid`，注意小写 |
| 热门划线 | `/book/bestbookmarks` | `bookId`, `chapterUid` |
| 阅读统计 | `/readdata/detail` | `mode`, `baseTime` |

## 本地验证

无 API Key 时，只验证网关是否可达以及鉴权失败路径：

```powershell
node src/weread/verify-weread-agent.mjs
```

有 API Key 时跑真实搜索：

```powershell
$env:WEREAD_API_KEY='wrk-xxxx'
node src/weread/verify-weread-agent.mjs
```
