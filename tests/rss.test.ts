// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { discoverFeedsFromHtml, exportOpml, inferFeedViewType, parseFeed, parseOpml } from '@/rss/parser'
import { extractArticleFromHtml, htmlToMarkdown, rewriteImageUrl, sanitizeArticleHtml } from '@/rss/extractor'
import { applyHighlights, createAnchorFromRange, parseAnchor, resolveAnchorToRange, serializeAnchor } from '@/rss/anchor'
import { isArticleProtected, pruneFeedItems, type RssArticle, type RssFeed } from '@/rss/types'

describe('RSS parser & OPML', () => {
  it('parses RSS 2.0 with content:encoded and media enclosures', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
      <channel>
        <title>Tech Blog</title>
        <link>https://example.com</link>
        <description>Deep dives</description>
        <item>
          <guid>post-1</guid>
          <title>Hello RSS</title>
          <link>/posts/hello</link>
          <pubDate>Mon, 01 Dec 2025 10:00:00 GMT</pubDate>
          <enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg" length="12345" />
          <content:encoded><![CDATA[<p>Body text</p><img data-src="/img/cover.png" />]]></content:encoded>
        </item>
      </channel>
    </rss>`
    const parsed = parseFeed(xml, 'https://example.com/rss.xml')
    expect(parsed.title).toBe('Tech Blog')
    expect(parsed.items).toHaveLength(1)
    expect(parsed.items[0].url).toBe('https://example.com/posts/hello')
    expect(parsed.items[0].cover).toBe('https://example.com/img/cover.png')
    expect(parsed.items[0].enclosures[0].type).toBe('audio/mpeg')
  })

  it('parses Atom 1.0 and JSON Feed', () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <title>Atom Feed</title>
      <link href="https://atom.example.com" rel="alternate"/>
      <entry>
        <id>urn:uuid:1</id>
        <title>Atom Entry</title>
        <link href="/a1"/>
        <updated>2025-12-01T00:00:00Z</updated>
        <content type="html">&lt;p&gt;Atom content&lt;/p&gt;</content>
      </entry>
    </feed>`
    const parsedAtom = parseFeed(atom, 'https://atom.example.com/feed.xml')
    expect(parsedAtom.title).toBe('Atom Feed')
    expect(parsedAtom.items[0].url).toBe('https://atom.example.com/a1')

    const jsonFeed = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'JSON Blog',
      home_page_url: 'https://json.example.com',
      items: [{ id: 'j1', url: 'https://json.example.com/1', title: 'JSON Post', content_html: '<p>Hi</p>' }],
    })
    const parsedJson = parseFeed(jsonFeed, 'https://json.example.com/feed.json')
    expect(parsedJson.title).toBe('JSON Blog')
    expect(parsedJson.items[0].title).toBe('JSON Post')
  })

  it('discovers feed links from HTML and round-trips OPML', () => {
    const html = `<html><head><link rel="alternate" type="application/rss+xml" title="Blog RSS" href="/feed.xml"></head></html>`
    const discovered = discoverFeedsFromHtml(html, 'https://blog.example.com/post')
    expect(discovered).toHaveLength(1)
    expect(discovered[0].url).toBe('https://blog.example.com/feed.xml')

    const feeds: RssFeed[] = [
      { id: 'f1', title: 'Feed A', url: 'https://a.com/rss', siteUrl: 'https://a.com', group: 'Tech', viewType: 'article', fetchMode: 'auto', createdAt: 1 },
      { id: 'f2', title: 'Feed B', url: 'https://b.com/atom', viewType: 'video', fetchMode: 'auto', createdAt: 2 },
    ]
    const opml = exportOpml(feeds)
    const parsed = parseOpml(opml)
    expect(parsed).toHaveLength(2)
    expect(parsed.find(o => o.xmlUrl === 'https://a.com/rss')?.group).toBe('Tech')
    expect(inferFeedViewType('https://www.bilibili.com/video/BV1', [])).toBe('video')
  })
})

describe('RSS extractor, sanitizer & anti-hotlink', () => {
  it('strips XSS, restores lazy images, proxies hotlink-protected domains, and allows whitelisted video iframes', () => {
    const dirty = `
      <script>alert(1)</script>
      <p onclick="evil()">Hello <a href="javascript:alert(2)">bad</a> <a href="/ok">good</a></p>
      <img data-src="https://mmbiz.qpic.cn/mmbiz_png/abc/0" />
      <iframe src="https://evil.example.com/ad"></iframe>
      <iframe src="https://player.bilibili.com/player.html?bvid=BV1xx411c7mD"></iframe>
      <video src="/media/demo.mp4"></video>
    `
    const { html, images } = sanitizeArticleHtml(dirty, 'https://site.example.com/post/1')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('evil.example.com')
    expect(html).toContain('player.bilibili.com')
    expect(html).toContain('sr-rss-embed')
    expect(html).toContain('/plugin/private/siyuan-sireader/api/network/download')
    expect(html).toContain('data-original-src="https://mmbiz.qpic.cn/mmbiz_png/abc/0"')
    expect(html).toContain('https://site.example.com/media/demo.mp4')
    expect(images).toContain('https://mmbiz.qpic.cn/mmbiz_png/abc/0')
  })

  it('extracts article with Defuddle and converts to clean Markdown preserving original image URL', () => {
    const pageHtml = `<!doctype html><html><head><title>Deep Dive</title></head><body>
      <nav>Menu</nav>
      <article>
        <h1>Deep Dive</h1>
        <p>First paragraph with <strong>bold</strong> and <code>inline()</code>.</p>
        <pre><code class="language-ts">const x = 1</code></pre>
        <img src="https://mmbiz.qpic.cn/mmbiz_png/test/0" alt="diagram" />
      </article>
    </body></html>`
    const extracted = extractArticleFromHtml(pageHtml, 'https://example.com/deep')
    expect(extracted.title).toBe('Deep Dive')
    expect(extracted.html).toContain('const x = 1')

    const md = htmlToMarkdown(extracted.html, 'https://example.com/deep')
    expect(md).toContain('```ts')
    expect(md).toContain('const x = 1')
    expect(md).toContain('![diagram](https://mmbiz.qpic.cn/mmbiz_png/test/0)')
    expect(rewriteImageUrl('https://pic1.zhimg.com/v2-abc.jpg', 'https://zhuanlan.zhihu.com').src).toContain('/api/network/download')
    // http:// 图片也走本地代理，彻底消除 HTTPS 下的 Mixed Content 警告
    expect(rewriteImageUrl('http://old-blog.example.com/pic.jpg', 'https://old-blog.example.com').src).toContain('/api/network/download')
  })
})

describe('W3C dual anchor & highlight rendering', () => {
  it('resolves exact anchor even when surrounding DOM shifts and renders highlight marks', () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Alpha beta gamma delta.</p><p>Second beta gamma epsilon.</p>'
    document.body.appendChild(container)

    const secondP = container.querySelectorAll('p')[1].firstChild as Text
    const range = document.createRange()
    range.setStart(secondP, 7)
    range.setEnd(secondP, 17) // "beta gamma"

    const anchor = createAnchorFromRange(container, range)!
    expect(anchor.exact).toBe('beta gamma')
    const parsed = parseAnchor(serializeAnchor(anchor))!
    expect(parsed.exact).toBe('beta gamma')

    // 模拟文章顶部插入新段落导致偏移量变化，验证前后文指纹仍精准定位第二处
    const prepended = document.createElement('p')
    prepended.textContent = 'Inserted header paragraph. '
    container.prepend(prepended)

    const resolved = resolveAnchorToRange(container, parsed)!
    expect(resolved.toString()).toBe('beta gamma')
    expect(resolved.startContainer.textContent).toContain('epsilon')

    applyHighlights(container, [{ id: 'm1', anchor: parsed, color: 'blue', style: 'underline' }])
    const mark = container.querySelector('mark.sr-rss-hl[data-mark-id="m1"]') as HTMLElement
    expect(mark).toBeTruthy()
    expect(mark.textContent).toBe('beta gamma')
    expect(mark.dataset.color).toBe('blue')

    // 挖空闪卡仅局部包裹关键词，绝不遮罩整句
    applyHighlights(container, [{ id: 'm2', anchor: parsed, color: 'yellow', style: 'mask', flashcardKind: 'cloze', clozeWords: ['gamma'], revealed: false }])
    const clozeSpan = container.querySelector('mark.sr-rss-hl[data-mark-id="m2"] span.sr-rss-cloze') as HTMLElement
    expect(clozeSpan?.textContent).toBe('gamma')
    container.remove()
  })
})

describe('Storage pruning protection', () => {
  it('protects starred, readLater, boundDoc and annotated items when pruning old items', () => {
    const make = (id: string, ts: number, extra: Partial<RssArticle> = {}): RssArticle => ({
      id,
      feedId: 'f1',
      guid: id,
      url: `https://example.com/${id}`,
      title: id,
      publishedAt: ts,
      fetchedAt: ts,
      read: true,
      starred: false,
      ...extra,
    })
    const items = [
      make('old-starred', 100, { starred: true }),
      make('old-annotated', 200, { annotationCount: 2 }),
      make('old-bound', 300, { bindDocId: 'doc-1' }),
      make('old-normal', 400),
      make('mid-normal', 500),
      make('new-normal', 600),
    ]
    expect(isArticleProtected(items[0])).toBe(true)
    expect(isArticleProtected(items[3])).toBe(false)

    const { kept, removedIds } = pruneFeedItems(items, 2)
    expect(removedIds).toEqual(['old-normal'])
    expect(kept.map(i => i.id)).toEqual(expect.arrayContaining(['old-starred', 'old-annotated', 'old-bound', 'mid-normal', 'new-normal']))
  })
})
