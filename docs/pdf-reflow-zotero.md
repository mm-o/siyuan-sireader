# Zotero 重排与标注跨视图：完整链路（2026-12-08 调研）

参考对象：[`zotero/reader`](https://github.com/zotero/reader)（PDF/EPUB/HTML reader，AGPL-3.0）。桌面版与移动端共用，基于 pdf.js + epubjs。

## 一句话结论

Zotero 不生成第二份文档。它生成一份**结构化文档文本（SDT）**，其中每个字符都带着自己在原 PDF 上的矩形坐标；标注只存原 PDF 坐标一份，两个视图（页面 / 重排阅读）通过**位置映射器**互相投影。

## 数据模型

### 结构树

```ts
StructuredDocumentText {
  schemaVersion, metadata, catalog, content
  catalog.pages[i] = { viewRect, rotation, userUnit, contentRange, label }
  content[blockIdx] = ContentBlockNode { content: TextNode[], anchor, flowClass }
  TextNode = { text, anchor: PdfAnchor, style?, target?, refs? }
}
```

- `contentRange: [[blockRef, offset], [blockRef, offset]]` —— 该页覆盖的内容区间
- `flowClass` —— `body` / `header` / `footer` 等，用于区分正文与页眉页脚
- `target` / `refs` —— 外链目标、引文引用点

### 字符级坐标：`PdfAnchor.textMap`

**整套机制的地基**。每个 `TextNode` 的可选锚点带 `textMap`，编码该文本节点**每个非空白字符**对应的 PDF 矩形与页码：

```ts
PdfAnchor {
  textMap?: string      // 压缩编码，经 parseTextMap + buildRunData 解码
  pageRects?: number[][] // 兜底：整节点的页矩形 [pageIndex, x1,y1,x2,y2]
}

RunDatum { rect: number[], pageIndex: number, vertical: boolean }
```

`buildRunData(parseTextMap(textMap))` 得到与「非空白字符序列」一一对应的 `RunDatum[]`。

`worker` 侧代码 `src/common/sdt/pdf-position-mapper.ts` 的 `_getRunData()` 对它做了 LRU 缓存（默认权重 100000 条）。

### 位置类型

```ts
SDTPosition   = { start: number[], end: number[] }   // [pageIndex, ...blockRefs, charOffset]
PDFPosition   = { pageIndex: number, rects: number[][], nextPageRects?: number[][] }
SourcePosition = PDFPosition | WADMSelector          // PDF 或 EPUB
```

`PDFPosition` 最多跨两个相邻页 —— 超出则映射直接返回 `null`，避免「静默截断」把标注画错位置。

## 映射器

`src/common/sdt/position-mapper.ts` 定义接口，`pdf-position-mapper.ts`（11 KB）实现 PDF 版：

```ts
export interface SDTPositionMapper {
  sdtToSourcePosition(pos: SDTPosition): SourcePosition | null
  textNodeSpansToSourcePosition(spans: TextNodeSpan[]): SourcePosition | null
  sourceToSDTPosition(position: SourcePosition): SDTPosition | null
  transformAnnotationPosition(position: SourcePosition, type: AnnotationType): SourcePosition
}
```

另有 `epub-position-mapper.ts`（7.9 KB，EPUB ↔ SDT）、`snapshot-position-mapper.ts`（8.8 KB，图像快照 ↔ SDT），由 `create-position-mapper.ts` 按文档类型分发。

### 方向一：SDT → PDF（在重排视图里做标注）

```ts
sdtToSourcePosition(pos):
  1. getTextNodeSpans(structure, pos)      // 结构位置 → 各文本节点的 [start, end) 字符区间
  2. for each span:
       runData = getRunData(span.node)
       for ci in span.start..span.end:
         if isWhitespace: continue
         run = runData[runIndex++]
         addRect(run.pageIndex, run.rect)
  3. 按页、按块分组（跨块时 groupIndex++，避免整行合并成一个大矩形）
  4. 每行合并：sameLine = 垂直重叠 ≥ 60% → mergeLineRects
  5. 校验页数 ≤ 2 且相邻，否则 null
  6. 返回 PDFPosition
```

产出直接可以在 PDF 上绘制，也可以作为标注的存储坐标。

### 方向二：PDF → SDT（在重排视图显示已有标注）

```ts
sourceToSDTPosition(position):
  1. 对每个目标页取 catalog.pages[i].contentRange
  2. 扩大到整块（页可能从块中间开始）
  3. 遍历该范围内每个文本节点的每个非空白字符
  4. 条件：run.pageIndex === pageIndex && 矩形与标注矩形相交
     → 首个命中记为 start = [...ref, ci]
     → 末个命中记为 end   = [...ref, ci + 1]
  5. 无 textMap 时退化为 pageRects 整节点命中（精度下降，不失败）
  6. 返回 SDTPosition
```

高亮在重排视图里的渲染就是「把这些字符包进 `<mark>`」。

### 方向三：特殊标注类型

```ts
transformAnnotationPosition(position, 'note'):
  // PDF 的便签是固定尺寸小方块，锚在范围右上角
  right = max(rect[2]); top = max(rect[3])
  return { pageIndex, rects: [[right - DIM, top - DIM, right, top]] }
```

只有 PDF 视图需要的约定，在 SDT 视图创建时先转换再存储。

## 加载与校验

`src/common/sdt/document-session.mjs`：

- SDT 以**压缩包（pack）**形式分发，`pako.inflateRaw` 解压
- 校验 `packVersion` 与 `schemaMajorVersion`，不匹配直接拒绝
- `materialize()` 得到 `structure`，随即 `createPositionMapper(structure)`
- 会话持有 AbortController，切换文档时中止未完成的加载
- 只在「拉取失败」时允许重试；拉到但无效的 pack 保持失败状态，不反复请求

`src/pdf/semantic-overlays.mjs` 的 `validatePDFSDTDocument()`：

```
页数必须一致
每页 viewRect 必须一致（容差 1e-6）
rotation / userUnit 必须一致（依 schema 版本决定是否强校验）
```

不一致抛 `SDTValidationError`，PDF 视图**放弃 SDT，回退原生行为**（fail-open）。这是整个设计的保险：SDT 与 PDF 对不上时不至于把标注画歪。

## 在 PDF 视图上的角色

`src/pdf/sdt-integration.mjs` 的 `PDFSDTIntegration` 是 PDF view 的附加层，做三件事：

1. **按页惰性投影**：`LazyPDFSDTDocument.projectPage(pageIndex)`
   - 只为渲染到的页解压对应 chunk（`getBlocks(start, end)`）
   - 产出 `{ overlays, textFlowRects }`
2. **语义覆盖层** `projectPDFSDTPage()`
   - `external-link`：外链
   - `internal-link`：文档内跳转
   - `citation`：引文（带完整 `references`：原文、位置、字符样式）
   - 与 PDF 原生链接合并时，SDT 覆盖层在前、原生在后（fail-open）
3. **搜索增强**：`createSDTSearchData()` 建立 SDT 全文索引，命中后用 mapper 映射回 PDF 位置

`composePage()` 把 `flowClass` 打回 PDF 页的 `chars`，用 `applyTextFlowClasses()` 按矩形相交判断（内部建 kd 树状索引，>8 个矩形时二分）。

## 重排视图（Reading Mode）

`pdf-position-mapper.ts` 的 `getSortIndex()` 注释提到 **standalone Reading Mode** —— 没有 pdf.js 页数据时，用 SDT 自身的 `contentRange` 与非空白字符计数计算排序键：

```ts
getSortIndex(position):
  top = viewRect 高度 - rect 顶部
  offset = 该页在 start 之前出现的非空白字符数
  return formatSortIndex(pageIndex, offset, top)
```

排序键 = `页号 + 页内字符序 + 距顶`，用于在重排视图里定位、排序、恢复滚动位置。

这意味着重排视图是**独立渲染 SDT 的 HTML**，位置换算全靠同一套 mapper —— 与 PDF 视图共享标注坐标。

> 待确认：Reading Mode 的具体 DOM 渲染与选区捕获在 `structured-document-text` 子模块与 Zotero 主仓库中，本次未展开。选区到 `SDTPosition` 的换算应按「DOM 节点 → 结构 ref、Selection offset → charOffset」实现，即 `getTextNodeSpans()` 的逆运算。

## 完整链路（一条标注的一生）

```
① 生成（离线/服务端）
   PDF → 结构化抽取 → SDT pack
   每个字符记录 rect + pageIndex（textMap）

② 打开文档
   SDTDocumentSession 解压 pack → structure + mapper
   validatePDFSDTDocument 校验页几何，不一致则回退原生

③ 在重排视图阅读
   HTML 渲染 structure（块树）
   滚动定位用 getSortIndex（页号 + 字符序 + 距顶）

④ 在重排视图划标注
   DOM Selection → SDTPosition（结构 ref + 字符区间）
   → mapper.sdtToSourcePosition() → PDFPosition{pageIndex, rects}
   → 按行合并 → 存入标注库（只此一份）

⑤ 切回 PDF 页面
   mapper.sourceToSDTPosition(PDFPosition) → SDTPosition
   → 把对应字符包进 <mark> 渲染高亮
   反向：PDF 原生标注由 EmbedPDF/pdf.js 正常绘制

⑥ 在 PDF 页面新划标注
   得到 PDFPosition → 直接存同一份标注库

⑦ 再切回重排视图
   同 ⑤，从同一份坐标投影回来
```

**第 ④ 步与第 ⑥ 步写的是同一个字段**，所以不存在「副本同步」「补映」「删除不同步」这些问题。

## 与本项目（SiReader）的对照

现有链路（见 [`pdf-reflow-research.md`](pdf-reflow-research.md)）：

```
原 PDF → MuPDF StructuredText → OCR（扫描页）→ Scribe.js 版面分析
      → MuPDF HTML Document.layout → DocumentWriter → 新的 PDF 文件
      → 同一 EmbedPDF 实例打开
```

| 维度 | Zotero | SiReader |
|---|---|---|
| 重排产物 | SDT pack（结构化数据） | 新的 PDF 文件 |
| 位置锚点 | 字符级 `textMap` | 原书 rect / 重排 rect 两套 |
| 标注存储 | 一份 `PDFPosition` | 两份 + 映射副本同步 |
| 视图切换 | 换渲染层，同文档 | 切 documentId，重载视口 |
| 生成时机 | 离线整份，按页解压 | 全书生成完成才能读 |
| 版面保留 | 块结构 + 插图快照 | 段落保留，图表/公式丢失 |
| 几何校验 | `validatePDFSDTDocument` fail-open | 无 |
| 搜索 | SDT 索引 → 映射回 PDF | 各自搜索 |

**根本差异：Zotero 造位置映射层，我们造另一份文档。** 一旦生成第二份文档，就必然产生双套坐标与副本同步，这是「差点意思」的根源。

### 我们已经有的基础

生成本身已经保留了「生成字符 → 原书页/框」的来源映射（见 `pdf-reflow-research.md` 的 v2.5.10 记录：规范化文本逐字一致才启用几何映射）。字符级映射是现成的，缺的是：

1. 把它持久化（现在只在生成期内存里，重排稿的 `.map` 没有存盘）
2. 包装成双向映射器
3. 标注改为只存源位置，视图层投影

## 分阶段落地方案

### 阶段一：双击缩放（1 天，零风险）

参考 `src/pdf/double-tap-zoom.mjs`，与重排完全解耦。

在 `EmbedPdfReader.vue` 绑 `dblclick`（触摸端用 `pointerup` 判间隔 < 300ms 且位移 < 10px），在「适应页面 → 适应宽度 → 原始大小」间循环，调用 EmbedPDF 的 Zoom API。

### 阶段二：映射器 + 单份标注（3–5 天）

1. 新增 `src/core/reflowPositionMapper.ts`，接口与 Zotero 一致：

```ts
export interface ReflowPositionMapper {
  reflowToSource(pos: ReflowPosition): SourcePosition | null
  sourceToReflow(pos: SourcePosition): ReflowPosition | null
}
// ReflowPosition = { pageIndex, charStart, charEnd }   重排稿字符区间
// SourcePosition = { pageIndex, rects }                原书坐标
```

2. 生成阶段把「生成字符 → 原书页/框」写成 `reflow/<hash>.map.json`（现在丢了）
3. 标注统一存 `SourcePosition`；重排视图渲染时投影，**删除副本同步逻辑**
4. 保留现有 MuPDF 链路不动，只改标注的存取方式

剩余约束：重排稿是独立 PDF，EmbedPDF 的标注必须存在它自己的坐标里。投影创建 + 反查删除，比副本同步简单，但不是零成本。

### 阶段三：SDT 式重排（2–3 周）

放弃生成 PDF，改为：

1. 生成结构化 JSON：块树 + 文本节点 + 每字符原书矩形（等价 `textMap`）
2. 重排视图用 Vue 渲染块树，CSS 控制字号/行高/段距
3. 插图、表格、公式用原页截图裁切嵌入
4. 标注自绘（`<mark>` + CSS），位置由 mapper 投影
5. 加 `validateReflowDocument()` 做几何一致性校验，不一致 fail-open 回退 PDF

此时才真正实现「一份标注、两个视图」，也是唯一能根治副本同步的方案。

### 短期改善版面（不动架构，2–3 天）

在现有 MuPDF 链路上：

- 插图、表格区域以原页裁切图插入，保留原位置
- 公式区域保留位图，不参与文字重排
- 页眉页脚已由 Scribe 过滤，可再按 `flowClass` 思路给块打标签

成本最低、见效最快，可作为阶段三之前的过渡。

## 能否完整复刻

### 三个仓库，全部开源

| 仓库 | 作用 | 许可 | 体积 |
|---|---|---|---|
| [`zotero/structured-document-text`](https://github.com/zotero/structured-document-text) | SDT 格式定义、pack 读写、位置映射器 | 开源 | 4.7 MB |
| [`zotero/document-worker`](https://github.com/zotero/document-worker) | **SDT 生成器**（PDF → SDT pack） | 版权归 Digital Scholarship，COPYING 为 AGPL 体量 | 53.8 MB |
| [`zotero/reader`](https://github.com/zotero/reader) | 阅读器、PDF 视图集成、映射器实现 | AGPL-3.0 | 12.2 MB |

`document-worker` 的 `package.json` 依赖只有四个：

```
fastest-levenshtein  ^1.0.16   字符串相似度（页眉页脚识别、文本对齐）
fflate               ^0.8.2    压缩
htmlparser2          ^9.1.0    HTML 解析（web snapshot）
pako                 2.1.0     zlib
```

**没有 OCR 库、没有 MuPDF、没有版面分析模型、没有机器学习依赖。** 它靠 pdf.js 的文本层 + 启发式结构分析生成 SDT。

子模块：

```
pdf.js                      → zotero/pdf.js
structured-document-text    → zotero/structured-document-text
```

### 结论：可以复刻，而且比现有方案更轻

现有链路依赖：

```
MuPDF (WASM，约 20 MB)     文本抽取 + HTML 排版 + DocumentWriter 生成 PDF
Scribe.js (AGPL)           版面分析（段落、页眉页脚）
思源 OCR                   扫描页兜底
```

SDT 链路只需要：

```
pdf.js 文本层              抽取字符 + 矩形 + 字体（已有位置信息）
结构分析                   段落、标题、列表、栏检测（纯启发式）
SDT pack 读写              fflate/pako 压缩，按块随机访问
```

**生成 PDF 这一步整个消失**，随之消失的还有：

- 全书生成完才能读的等待
- 重排稿与原书的双套坐标
- 标注副本同步与补映
- `reflow/<hash>.pdf` 的磁盘占用

### 需要脱离 MuPDF 与 Scribe

按职责拆开看：

| 能力 | 现在谁做 | SDT 路线上谁做 |
|---|---|---|
| 文本抽取（字 + 矩形） | MuPDF StructuredText | pdf.js `getTextContent()` |
| 版面分析（段落/页眉页脚） | Scribe.js | 自研启发式（可参考 document-worker） |
| 排版 | MuPDF HTML Document.layout | CSS / Vue 渲染 |
| 输出 | MuPDF DocumentWriter → PDF | SDT pack（结构化数据） |
| 扫描页 | 思源 OCR → 再抽取 | 保留（SDT 依赖文本层，扫描页仍需 OCR） |

**Scribe.js 可以完全去掉**：它做的段落与页眉页脚分析，document-worker 用更简单的启发式 + `fastest-levenshtein` 做了同类的事，我们也可以自己做，而且不需要 AGPL 传染（Scribe 是 AGPL-3.0-only）。

**MuPDF 是否保留取决于一个现实问题**：EmbedPDF 用的是 **PDFium WASM**，不是 pdf.js。要拿 `getTextContent()` 级别的字矩形数据，有两条路：

- **引入 pdf.js**（Apache-2.0）只做抽取，不参与渲染 —— 多约 1 MB，与 EmbedPDF 并存不冲突
- **用 PDFium 的 `FPDFText_GetCharBox`** 等接口直接从 EmbedPDF 里取 —— 不增加依赖，但要写 JS 绑定层，工作量大且受 EmbedPDF API 限制

第一方案更务实。pdf.js 只用于一次性抽取，不进渲染路径。

### 与现有方案的成本对比

| | 现有（生成 PDF） | SDT 路线 |
|---|---|---|
| 首次打开 | 全书生成后才能读，扫描页需全文 OCR | 按页/按块生成，可先读已生成部分 |
| 磁盘 | 每本书一份重排 PDF | 一份 pack，压缩后远小于 PDF |
| 标注 | 双份 + 同步 | 一份 |
| 排版控制 | 生成时固定（宽高字号写死） | CSS 可调，实时响应字号/行高/主题 |
| 版面保真 | 段落保留，图表公式丢失 | 块结构 + 插图快照，策略与现有相同 |
| 依赖 | MuPDF + Scribe + OCR | pdf.js + 自研结构分析 + OCR |
| 许可 | MuPDF AGPL、Scribe AGPL | pdf.js Apache-2.0、SDT 生成器需注意 AGPL |

### 复刻的真实成本

不是「照抄一遍」的工作量，有三块必须自己做：

1. **结构分析质量**：document-worker 未公开其启发式细节（仓库可读但要移植）。段落切分、标题识别、双栏检测、页眉页脚过滤的效果决定重排观感。这块是效果的分水岭，也是现有 Scribe 在做的事 —— 需要实测对比，不能假设简单重写就够。

2. **扫描页**：SDT 依赖文本层。我们的用户里有大量扫描书，现有方案靠思源 OCR 兜底。SDT 路线下 OCR 结果需要先转成「带矩形的字符序列」才能进入 SDT，这条通路要新建。

3. **移植到浏览器/Worker**：document-worker 是 Node 服务端代码（webpack + pdf.js Node 版）。要跑在思源插件里需要改成浏览器版，并控制内存（大文档的块流式加载）。

### 建议

**可以做，且值得做**，但建议分两步，不要一次推翻：

**第一步：先做「映射器 + 单份标注」**（阶段二）。这一层与生成方式无关，无论后续是否切换 SDT 都用得上。做完之后标注体系就不再依赖双份坐标，也验证了「字符级映射」在真实数据上的准确率。

**第二步：用一本真实书做 SDT 生成的原型验证**。挑一本有文字层的 EPUB 式排版书（非扫描），用 pdf.js 抽取 + 简单启发式，生成 SDT，渲染成 HTML，与现有 MuPDF 生成的重排 PDF 并排对比：

- 段落切分是否合理
- 双栏是否处理
- 插图是否落在正确位置
- 标注在两个视图是否一致

只有这一步通过，才值得把 MuPDF + Scribe 整条链路拆掉。**如果原型效果不如现有的，保留现有链路反而是对的** —— 生成 PDF 虽然笨重，但它带来的是 EmbedPDF 的全套能力（原生标注、手绘、表单、签名、打印），这些在 HTML 重排里都要重新实现。

**不建议的路径**：直接删除 MuPDF/Scribe 并重写生成器。风险集中在这条链路上，且会丢掉扫描书支持。



| 项目 | 许可 | 借鉴点 |
|---|---|---|
| `mozilla/pdf.js` | Apache-2.0 | `getTextContent()` 的 `transform` + `str`，字符矩形来源 |
| `koodo-reader` | AGPL-3.0 | PDF reflow 的抽取与分页 |
| `Sioyek` | GPL-3.0 | Smart View：按栏切分逐栏重排，双栏论文效果好，不需全书 OCR |
| `readium` | BSD-3 | EPUB Locator 模型，与 WADM Selector 同思路 |

`Sioyek` 的按栏切分值得单独评估：按视口切栏重排，不用重跑全书，是阶段三之前的低成本过渡。

## 建议顺序

1. **阶段一先做**：纯增益，一天可交付
2. **先定长期路线再写映射器**：若确定走阶段三，阶段二的 mapper 按阶段三设计，避免做两遍
3. **短期版面改善可并行**：插图位图化不依赖架构变更

## 来源

- [`zotero/reader`](https://github.com/zotero/reader)（AGPL-3.0）
- [`src/common/sdt/position-mapper.ts`](https://github.com/zotero/reader/blob/master/src/common/sdt/position-mapper.ts)
- [`src/common/sdt/pdf-position-mapper.ts`](https://github.com/zotero/reader/blob/master/src/common/sdt/pdf-position-mapper.ts)
- [`src/common/sdt/document-session.mjs`](https://github.com/zotero/reader/blob/master/src/common/sdt/document-session.mjs)
- [`src/pdf/semantic-overlays.mjs`](https://github.com/zotero/reader/blob/master/src/pdf/semantic-overlays.mjs)
- [`src/pdf/sdt-integration.mjs`](https://github.com/zotero/reader/blob/master/src/pdf/sdt-integration.mjs)
- [`src/pdf/double-tap-zoom.mjs`](https://github.com/zotero/reader/blob/master/src/pdf/double-tap-zoom.mjs)
- 本仓库现有实现：[`pdf-reflow-research.md`](pdf-reflow-research.md)
