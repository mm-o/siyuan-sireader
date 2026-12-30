import type { OpmlOutline, ParsedFeed, RssEnclosure, RssFeed, RssViewType } from './types'

/** 稳定 64-bit FNV-1a 十六进制摘要（用于 feedId / articleId，不依赖 WebCrypto 异步） */
export const hashString = (input: string): string => {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193)
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export const resolveUrl = (href: string, base: string): string => {
  const raw = (href || '').trim()
  if (!raw) return ''
  if (/^(data:|blob:|mailto:|tel:)/i.test(raw)) return raw
  try {
    return new URL(raw, base || undefined).href
  } catch {
    return raw
  }
}

export const faviconForUrl = (siteUrl: string): string => {
  try {
    const u = new URL(siteUrl)
    return `${u.origin}/favicon.ico`
  } catch {
    return ''
  }
}

const stripHtml = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()

const extractImagesFromHtml = (html: string, baseUrl: string): string[] => {
  if (!html) return []
  const urls: string[] = []
  const seen = new Set<string>()
  const re = /<img[^>]+?(?:data-original|data-src|data-actualsrc|src)\s*=\s*["']([^"']+)["']/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(html))) {
    const abs = resolveUrl(match[1], baseUrl)
    if (abs && !abs.startsWith('data:') && !seen.has(abs)) {
      seen.add(abs)
      urls.push(abs)
      if (urls.length >= 12) break
    }
  }
  return urls
}

const detectVideoUrl = (itemUrl: string, html: string, enclosures: RssEnclosure[]): string => {
  const encVideo = enclosures.find(e => e.type.startsWith('video/'))
  if (encVideo) return encVideo.url
  if (/(youtube\.com\/watch|youtu\.be\/|bilibili\.com\/video\/|vimeo\.com\/\d+)/i.test(itemUrl)) return itemUrl
  const iframeMatch = html.match(/<iframe[^>]+src\s*=\s*["']([^"']*(?:youtube\.com|player\.bilibili\.com|vimeo\.com)[^"']*)["']/i)
  if (iframeMatch?.[1]) return iframeMatch[1]
  const videoMatch = html.match(/<(?:video|source)[^>]+src\s*=\s*["']([^"']+)["']/i)
  return videoMatch?.[1] || ''
}

const parseDate = (raw?: string | null): number => {
  if (!raw) return Date.now()
  const ms = Date.parse(raw.trim())
  return Number.isFinite(ms) ? ms : Date.now()
}

/** 根据字节与 Content-Type / XML 声明解码文本（支持 UTF-8 / GBK / GB18030） */
export const decodeFeedBytes = (buffer: ArrayBuffer, contentType = ''): string => {
  const bytes = new Uint8Array(buffer)
  let charset = contentType.match(/charset=([^;\s"']+)/i)?.[1] || ''
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 512))
    charset = head.match(/<\?xml[^>]+encoding=["']([^"']+)["']/i)?.[1]
      || head.match(/<meta[^>]+charset=["']?([^"'\s/>]+)/i)?.[1]
      || 'utf-8'
  }
  try {
    return new TextDecoder(charset.trim().toLowerCase()).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

const parseJsonFeed = (raw: string, feedUrl: string): ParsedFeed | null => {
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return null
    const siteUrl = resolveUrl(data.home_page_url || '', feedUrl) || feedUrl
    return {
      title: String(data.title || '').trim() || new URL(feedUrl).hostname,
      siteUrl,
      description: String(data.description || '').trim(),
      icon: resolveUrl(data.icon || data.favicon || '', siteUrl) || faviconForUrl(siteUrl),
      items: data.items.map((item: any) => {
        const url = resolveUrl(item.url || item.external_url || '', siteUrl)
        const content = String(item.content_html || item.content_text || '')
        const enclosures: RssEnclosure[] = Array.isArray(item.attachments)
          ? item.attachments
            .filter((a: any) => a?.url)
            .map((a: any) => ({ url: resolveUrl(a.url, siteUrl), type: String(a.mime_type || ''), length: Number(a.size_in_bytes || 0) || undefined }))
          : []
        const images = extractImagesFromHtml(content, url || siteUrl)
        const cover = resolveUrl(item.image || item.banner_image || '', url || siteUrl) || images[0] || ''
        const author = item.authors?.[0]?.name || item.author?.name || ''
        return {
          guid: String(item.id || url || item.title || Math.random()),
          url,
          title: String(item.title || '').trim() || stripHtml(content).slice(0, 60) || url,
          author: String(author || '').trim(),
          summary: String(item.summary || '').trim() || stripHtml(content).slice(0, 240),
          content,
          cover,
          publishedAt: parseDate(item.date_published || item.date_modified),
          enclosures,
          images,
          videoUrl: detectVideoUrl(url, content, enclosures),
        }
      }),
    }
  } catch {
    return null
  }
}

const getFirstText = (parent: Element, selectors: string[]): string => {
  for (const sel of selectors) {
    const el = parent.querySelector(sel)
    if (el?.textContent?.trim()) return el.textContent.trim()
  }
  return ''
}

const getByLocalName = (parent: Element, localNames: string[]): Element[] => {
  const wanted = new Set(localNames.map(n => n.toLowerCase()))
  const out: Element[] = []
  for (const el of Array.from(parent.children)) {
    const name = (el.localName || el.tagName.split(':').pop() || '').toLowerCase()
    if (wanted.has(name)) out.push(el)
  }
  return out
}

const firstLocalText = (parent: Element, localNames: string[]): string => {
  const el = getByLocalName(parent, localNames)[0]
  return el?.textContent?.trim() || ''
}

const parseXmlDocument = (raw: string): Document | null => {
  const cleaned = raw.replace(/^\uFEFF/, '').trim()
  if (!cleaned.startsWith('<')) return null
  const parser = new DOMParser()
  const doc = parser.parseFromString(cleaned, 'application/xml')
  if (doc.querySelector('parsererror')) {
    const htmlDoc = parser.parseFromString(cleaned, 'text/html')
    return htmlDoc.querySelector('rss, feed, channel') ? htmlDoc : null
  }
  return doc
}

/** 解析 RSS 2.0 / Atom 1.0 / RDF 1.0 / JSON Feed */
export const parseFeed = (raw: string, feedUrl: string): ParsedFeed => {
  const trimmed = raw.trim()
  if (trimmed.startsWith('{')) {
    const json = parseJsonFeed(trimmed, feedUrl)
    if (json) return json
  }

  const doc = parseXmlDocument(trimmed)
  if (!doc) throw new Error('Invalid feed format')

  const root = doc.documentElement
  const rootName = (root.localName || root.tagName).toLowerCase()

  // Atom 1.0
  if (rootName === 'feed' || doc.querySelector('feed > entry')) {
    const feedEl = rootName === 'feed' ? root : doc.querySelector('feed')!
    const links = getByLocalName(feedEl, ['link'])
    const altLink = links.find(l => (l.getAttribute('rel') || 'alternate') === 'alternate')?.getAttribute('href')
      || links[0]?.getAttribute('href') || ''
    const siteUrl = resolveUrl(altLink, feedUrl) || feedUrl
    const title = firstLocalText(feedEl, ['title']) || siteUrl
    const description = firstLocalText(feedEl, ['subtitle', 'tagline'])
    const icon = resolveUrl(firstLocalText(feedEl, ['icon', 'logo']), siteUrl) || faviconForUrl(siteUrl)

    const entries = getByLocalName(feedEl, ['entry'])
    const items = entries.map(entry => {
      const entryLinks = getByLocalName(entry, ['link'])
      const href = entryLinks.find(l => (l.getAttribute('rel') || 'alternate') === 'alternate')?.getAttribute('href')
        || entryLinks[0]?.getAttribute('href') || ''
      const url = resolveUrl(href, siteUrl)
      const enclosures: RssEnclosure[] = entryLinks
        .filter(l => l.getAttribute('rel') === 'enclosure' && l.getAttribute('href'))
        .map(l => ({
          url: resolveUrl(l.getAttribute('href')!, siteUrl),
          type: l.getAttribute('type') || '',
          length: Number(l.getAttribute('length') || 0) || undefined,
        }))
      const contentEl = getByLocalName(entry, ['content'])[0]
      const summaryEl = getByLocalName(entry, ['summary'])[0]
      const content = contentEl?.textContent?.trim() || summaryEl?.textContent?.trim() || ''
      const summaryText = summaryEl?.textContent?.trim() || content
      const authorEl = getByLocalName(entry, ['author'])[0]
      const author = (authorEl && firstLocalText(authorEl, ['name'])) || authorEl?.textContent?.trim() || ''
      const mediaThumb = entry.querySelector('thumbnail, content[medium="image"]')?.getAttribute('url') || ''
      const images = extractImagesFromHtml(content, url || siteUrl)
      const cover = resolveUrl(mediaThumb, url || siteUrl)
        || enclosures.find(e => e.type.startsWith('image/'))?.url
        || images[0] || ''
      const titleText = firstLocalText(entry, ['title']) || stripHtml(content).slice(0, 60) || url
      return {
        guid: firstLocalText(entry, ['id']) || url || titleText,
        url,
        title: titleText,
        author,
        summary: stripHtml(summaryText).slice(0, 240),
        content,
        cover,
        publishedAt: parseDate(firstLocalText(entry, ['published', 'updated'])),
        enclosures,
        images,
        videoUrl: detectVideoUrl(url, content, enclosures),
      }
    })
    return { title, siteUrl, description, icon, items }
  }

  // RSS 2.0 / RDF 1.0
  const channel = doc.querySelector('channel') || root
  const siteUrl = resolveUrl(firstLocalText(channel, ['link']), feedUrl) || feedUrl
  const title = firstLocalText(channel, ['title']) || siteUrl
  const description = firstLocalText(channel, ['description'])
  const imgUrl = channel.querySelector('image > url')?.textContent?.trim() || ''
  const icon = resolveUrl(imgUrl, siteUrl) || faviconForUrl(siteUrl)

  const itemEls = Array.from(doc.querySelectorAll('item'))
  const items = itemEls.map(item => {
    const url = resolveUrl(firstLocalText(item, ['link']) || getFirstText(item, ['guid[isPermaLink="true"]']), siteUrl)
    const encoded = getByLocalName(item, ['encoded'])[0]?.textContent?.trim() || ''
    const desc = firstLocalText(item, ['description', 'summary'])
    const content = encoded || desc
    const author = firstLocalText(item, ['creator', 'author'])
    const enclosures: RssEnclosure[] = getByLocalName(item, ['enclosure'])
      .filter(e => e.getAttribute('url'))
      .map(e => ({
        url: resolveUrl(e.getAttribute('url')!, siteUrl),
        type: e.getAttribute('type') || '',
        length: Number(e.getAttribute('length') || 0) || undefined,
      }))
    for (const mc of getByLocalName(item, ['content'])) {
      const mUrl = mc.getAttribute('url')
      const mType = mc.getAttribute('type') || (mc.getAttribute('medium') ? `${mc.getAttribute('medium')}/` : '')
      if (mUrl && !enclosures.some(e => e.url === mUrl)) {
        enclosures.push({ url: resolveUrl(mUrl, siteUrl), type: mType })
      }
    }
    const mediaThumb = getByLocalName(item, ['thumbnail'])[0]?.getAttribute('url') || ''
    const images = extractImagesFromHtml(content, url || siteUrl)
    const cover = resolveUrl(mediaThumb, url || siteUrl)
      || enclosures.find(e => e.type.startsWith('image/'))?.url
      || images[0] || ''
    const titleText = firstLocalText(item, ['title']) || stripHtml(content).slice(0, 60) || url
    return {
      guid: firstLocalText(item, ['guid']) || url || titleText,
      url,
      title: titleText,
      author,
      summary: stripHtml(desc || content).slice(0, 240),
      content,
      cover,
      publishedAt: parseDate(firstLocalText(item, ['pubDate', 'date', 'published', 'updated'])),
      enclosures,
      images,
      videoUrl: detectVideoUrl(url, content, enclosures),
    }
  })

  return { title, siteUrl, description, icon, items }
}

/** 从普通 HTML 页面自动发现 RSS / Atom / JSON Feed 链接 */
export const discoverFeedsFromHtml = (html: string, pageUrl: string): Array<{ url: string; title: string; type: string }> => {
  if (!html) return []
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const links = Array.from(doc.querySelectorAll('link[rel~="alternate"][href]'))
  const feedTypes = /application\/(rss\+xml|atom\+xml|feed\+json|json)|text\/xml/i
  const found: Array<{ url: string; title: string; type: string }> = []
  const seen = new Set<string>()
  for (const link of links) {
    const type = link.getAttribute('type') || ''
    const href = link.getAttribute('href') || ''
    if (!feedTypes.test(type) && !/(rss|atom|feed)(\.xml|\.json)?$/i.test(href)) continue
    const abs = resolveUrl(href, pageUrl)
    if (abs && !seen.has(abs)) {
      seen.add(abs)
      found.push({ url: abs, title: link.getAttribute('title') || '', type })
    }
  }
  return found
}

/** 自动推断订阅源最适合的视图类型 */
export const inferFeedViewType = (feedUrl: string, items: ParsedFeed['items']): RssViewType => {
  if (/(youtube\.com|bilibili\.com|vimeo\.com|\/video)/i.test(feedUrl)) return 'video'
  if (!items.length) return 'article'
  const videoRatio = items.filter(i => i.videoUrl).length / items.length
  if (videoRatio >= 0.5) return 'video'
  const mediaRatio = items.filter(i => i.images.length >= 2 && i.summary.length < 160).length / items.length
  if (mediaRatio >= 0.5) return 'media'
  const shortRatio = items.filter(i => i.summary.length > 0 && i.summary.length < 180 && i.content.length < 400).length / items.length
  if (shortRatio >= 0.7 && /(twitter|x\.com|weibo|mastodon|bsky|telegram|jike)/i.test(feedUrl)) return 'social'
  return 'article'
}

/** 解析 OPML 订阅清单 */
export const parseOpml = (xml: string): OpmlOutline[] => {
  const doc = parseXmlDocument(xml)
  if (!doc) throw new Error('Invalid OPML format')
  const outlines: OpmlOutline[] = []
  const seen = new Set<string>()
  const walk = (parent: Element, group = '') => {
    for (const el of getByLocalName(parent, ['outline'])) {
      const xmlUrl = (el.getAttribute('xmlUrl') || el.getAttribute('xmlurl') || '').trim()
      const text = (el.getAttribute('title') || el.getAttribute('text') || '').trim()
      if (xmlUrl) {
        if (!seen.has(xmlUrl)) {
          seen.add(xmlUrl)
          outlines.push({
            title: text || xmlUrl,
            xmlUrl,
            htmlUrl: (el.getAttribute('htmlUrl') || el.getAttribute('htmlurl') || '').trim() || undefined,
            group: group || undefined,
          })
        }
      } else {
        walk(el, text || group)
      }
    }
  }
  const body = doc.querySelector('body') || doc.documentElement
  walk(body)
  return outlines
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 导出标准 OPML 2.0 XML */
export const exportOpml = (feeds: RssFeed[], title = 'SiReader Subscriptions'): string => {
  const grouped = new Map<string, RssFeed[]>()
  for (const feed of feeds) {
    const key = feed.group?.trim() || ''
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(feed)
  }
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    `  <head><title>${escapeXml(title)}</title></head>`,
    '  <body>',
  ]
  const renderFeed = (feed: RssFeed, indent: string) => {
    const htmlAttr = feed.siteUrl ? ` htmlUrl="${escapeXml(feed.siteUrl)}"` : ''
    lines.push(`${indent}<outline type="rss" text="${escapeXml(feed.title)}" title="${escapeXml(feed.title)}" xmlUrl="${escapeXml(feed.url)}"${htmlAttr}/>`)
  }
  for (const [group, list] of grouped.entries()) {
    if (!group) {
      for (const feed of list) renderFeed(feed, '    ')
    } else {
      lines.push(`    <outline text="${escapeXml(group)}" title="${escapeXml(group)}">`)
      for (const feed of list) renderFeed(feed, '      ')
      lines.push('    </outline>')
    }
  }
  lines.push('  </body>', '</opml>')
  return lines.join('\n')
}
