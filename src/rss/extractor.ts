import Defuddle, { createMarkdownContent } from 'defuddle/full'
import { resolveUrl } from './parser'

const buildKernelDownloadUrl = (url: string, headers: Array<{ name: string; value: string }>) =>
  `/plugin/private/siyuan-sireader/api/network/download?url=${encodeURIComponent(url)}&headers=${encodeURIComponent(JSON.stringify(Object.fromEntries(headers.map(h => [h.name, h.value]))))}`

/** 强防盗链域名（仅保留确实强校验 Referer 的图床，避免误走内核代理导致海外站点 502） */
const REFERER_PROXY_RULES: Array<{ test: RegExp; referer: (url: string, pageUrl: string) => string }> = [
  { test: /(^|\.)(mmbiz\.qpic\.cn|qpic\.cn|qlogo\.cn)$/i, referer: () => 'https://mp.weixin.qq.com/' },
  { test: /(^|\.)zhimg\.com$/i, referer: () => 'https://www.zhihu.com/' },
  { test: /(^|\.)(sinaimg\.cn|weibo\.cn)$/i, referer: () => 'https://weibo.com/' },
  { test: /(^|\.)hdslb\.com$/i, referer: () => 'https://www.bilibili.com/' },
  { test: /(^|\.)xhscdn\.com$/i, referer: () => 'https://www.xiaohongshu.com/' },
  { test: /(^|\.)(doubanio\.com|douban\.com)$/i, referer: () => 'https://www.douban.com/' },
  { test: /(^|\.)(csdnimg\.cn|img-blog\.csdn\.net)$/i, referer: () => 'https://blog.csdn.net/' },
]

/** 白名单嵌入播放器域名 */
const IFRAME_ALLOW_HOSTS = [
  /(^|\.)player\.bilibili\.com$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtube-nocookie\.com$/i,
  /(^|\.)player\.vimeo\.com$/i,
  /(^|\.)codepen\.io$/i,
  /(^|\.)codesandbox\.io$/i,
  /(^|\.)open\.spotify\.com$/i,
  /(^|\.)music\.163\.com$/i,
  /(^|\.)v\.qq\.com$/i,
  /(^|\.)stackblitz\.com$/i,
]

const DANGEROUS_TAGS = new Set(['script', 'style', 'noscript', 'object', 'embed', 'applet', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link', 'base'])
const ALLOWED_PROTOCOLS = /^(https?:|mailto:|tel:|#|\/plugin\/private\/siyuan-sireader\/|data:image\/(png|jpeg|jpg|gif|webp|avif);base64,)/i

export const shouldProxyImage = (url: string): string | null => {
  try {
    const parsed = new URL(url)
    for (const rule of REFERER_PROXY_RULES) {
      if (rule.test.test(parsed.hostname)) return rule.referer(url, '')
    }
  } catch {}
  return null
}

export const buildProxyImageUrl = (originalUrl: string, pageUrl = ''): string => {
  if (!originalUrl || !/^https?:\/\//i.test(originalUrl)) return originalUrl
  const referer = shouldProxyImage(originalUrl) || pageUrl || originalUrl
  return buildKernelDownloadUrl(originalUrl, [
    { name: 'Referer', value: referer },
    { name: 'User-Agent', value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
  ])
}

export const rewriteImageUrl = (rawUrl: string, pageUrl: string, useProxy = true): { src: string; original: string } => {
  const original = resolveUrl(rawUrl, pageUrl)
  if (!original || !ALLOWED_PROTOCOLS.test(original)) return { src: '', original: '' }
  if (!useProxy) return { src: original, original }
  const isInsecureHttp = /^http:\/\//i.test(original) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(original)
  if (isInsecureHttp || shouldProxyImage(original)) {
    return { src: buildProxyImageUrl(original, pageUrl), original }
  }
  return { src: original, original }
}

const isAllowedIframe = (src: string): boolean => {
  try {
    const u = new URL(src)
    return (u.protocol === 'https:' || u.protocol === 'http:') && IFRAME_ALLOW_HOSTS.some(re => re.test(u.hostname))
  } catch {
    return false
  }
}

const pickLazyImgSrc = (img: Element): string => {
  for (const attr of ['data-original', 'data-actualsrc', 'data-src', 'data-lazy-src', 'data-echo', 'src']) {
    const val = (img.getAttribute(attr) || '').trim()
    if (val && !val.startsWith('data:image/svg') && !val.startsWith('data:image/gif;base64,R0lGOD')) return val
  }
  const srcset = (img.getAttribute('data-srcset') || img.getAttribute('srcset') || '').trim()
  return srcset ? (srcset.split(',').pop()?.trim().split(/\s+/)[0] || '') : (img.getAttribute('src') || '').trim()
}

export interface TocHeading { id: string; level: number; text: string }

/** 严格 DOM 白名单清洗 + 懒加载还原 + 防盗链图片代理 + 白名单视频/音频保留 */
export const sanitizeArticleHtml = (rawHtml: string, baseUrl: string, options: { useImageProxy?: boolean } = {}): { html: string; headings: TocHeading[]; images: string[] } => {
  const useProxy = options.useImageProxy !== false
  const doc = new DOMParser().parseFromString(`<div id="__rss_root">${rawHtml || ''}</div>`, 'text/html')
  const root = doc.getElementById('__rss_root')!
  const headings: TocHeading[] = []
  const images: string[] = []
  const seenImages = new Set<string>()

  const cleanNode = (el: Element) => {
    const tag = el.tagName.toLowerCase()
    if (DANGEROUS_TAGS.has(tag)) return el.remove()

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const val = attr.value.trim()
      if (name.startsWith('on') || name === 'srcdoc'
        || ((name === 'href' || name === 'src' || name === 'poster') && /^javascript:/i.test(val))
        || (name === 'style' && /(expression\s*\(|javascript:|url\s*\(\s*["']?\s*javascript:)/i.test(val))) {
        el.removeAttribute(attr.name)
      }
    }

    if (tag === 'a') {
      const href = el.getAttribute('href')
      if (href) {
        const abs = resolveUrl(href, baseUrl)
        if (ALLOWED_PROTOCOLS.test(abs)) {
          el.setAttribute('href', abs)
          el.setAttribute('target', '_blank')
          el.setAttribute('rel', 'noopener noreferrer')
        } else el.removeAttribute('href')
      }
    } else if (tag === 'img') {
      const { src, original } = rewriteImageUrl(pickLazyImgSrc(el), baseUrl, useProxy)
      if (!src) return el.remove()
      el.setAttribute('src', src)
      el.setAttribute('data-original-src', original)
      el.setAttribute('loading', 'lazy')
      el.setAttribute('decoding', 'async')
      el.setAttribute('referrerpolicy', 'no-referrer')
      el.removeAttribute('srcset')
      el.removeAttribute('data-srcset')
      el.removeAttribute('width')
      el.removeAttribute('height')
      if (original && !original.startsWith('data:') && !seenImages.has(original)) {
        seenImages.add(original)
        images.push(original)
      }
    } else if (tag === 'video' || tag === 'audio') {
      const src = el.getAttribute('src')
      if (src) el.setAttribute('src', resolveUrl(src, baseUrl))
      const poster = el.getAttribute('poster')
      if (poster) el.setAttribute('poster', rewriteImageUrl(poster, baseUrl, useProxy).src)
      el.setAttribute('controls', '')
      el.setAttribute('playsinline', '')
      el.removeAttribute('autoplay')
    } else if (tag === 'source') {
      const src = el.getAttribute('src')
      if (src) el.setAttribute('src', resolveUrl(src, baseUrl))
    } else if (tag === 'iframe') {
      const rawSrc = el.getAttribute('src') || el.getAttribute('data-src') || ''
      const abs = resolveUrl(rawSrc.startsWith('//') ? `https:${rawSrc}` : rawSrc, baseUrl)
      if (!isAllowedIframe(abs)) return el.remove()
      el.setAttribute('src', abs)
      el.setAttribute('loading', 'lazy')
      el.setAttribute('allowfullscreen', 'true')
      el.setAttribute('referrerpolicy', 'no-referrer')
      el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups')
      if (!el.parentElement?.classList.contains('sr-rss-embed')) {
        const wrap = doc.createElement('div')
        wrap.className = 'sr-rss-embed'
        el.parentNode?.insertBefore(wrap, el)
        wrap.appendChild(el)
      }
    } else if (tag === 'table') {
      if (!el.parentElement?.classList.contains('sr-rss-table-wrap')) {
        const wrap = doc.createElement('div')
        wrap.className = 'sr-rss-table-wrap'
        el.parentNode?.insertBefore(wrap, el)
        wrap.appendChild(el)
      }
    } else if (/^h[1-4]$/.test(tag)) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (text) {
        const id = `rss-h-${headings.length}`
        el.setAttribute('id', id)
        headings.push({ id, level: Number(tag[1]), text })
      }
    }

    for (const child of Array.from(el.children)) cleanNode(child)
  }

  for (const child of Array.from(root.children)) cleanNode(child)
  return { html: root.innerHTML, headings, images }
}

export interface ExtractedArticle {
  title: string
  author: string
  description: string
  siteName: string
  cover: string
  published: string
  html: string
  headings: TocHeading[]
  images: string[]
}

/** 使用 Obsidian 官方 defuddle/full 抽取现代网页正文（含 GitHub/Twitter/YouTube/Medium 等专有抽取器） */
export const extractArticleFromHtml = (
  pageHtml: string,
  pageUrl: string,
  options: { contentSelector?: string; useImageProxy?: boolean } = {},
): ExtractedArticle => {
  const doc = new DOMParser().parseFromString(pageHtml, 'text/html')

  let rawContent = ''
  let title = doc.querySelector('meta[property="og:title"]')?.getAttribute('content') || doc.title || ''
  let author = doc.querySelector('meta[name="author"]')?.getAttribute('content') || ''
  let description = doc.querySelector('meta[property="og:description"], meta[name="description"]')?.getAttribute('content') || ''
  let siteName = doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || ''
  let cover = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.getAttribute('content') || ''
  let published = doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content') || ''

  if (options.contentSelector?.trim()) {
    rawContent = doc.querySelector(options.contentSelector.trim())?.innerHTML || ''
  }

  if (!rawContent) {
    try {
      const result = new Defuddle(doc, { url: pageUrl }).parse()
      rawContent = result.content || ''
      title = result.title || title
      author = result.author || author
      description = result.description || description
      siteName = result.site || siteName
      cover = result.image || cover
      published = result.published || published
    } catch {
      rawContent = (doc.querySelector('article, main, [role="main"]') || doc.body)?.innerHTML || ''
    }
  }

  const sanitized = sanitizeArticleHtml(rawContent, pageUrl, { useImageProxy: options.useImageProxy })
  return {
    title: title.trim(),
    author: author.trim(),
    description: description.trim(),
    siteName: siteName.trim(),
    cover: cover ? resolveUrl(cover, pageUrl) : (sanitized.images[0] || ''),
    published: published.trim(),
    html: sanitized.html,
    headings: sanitized.headings,
    images: sanitized.images,
  }
}

export const extractHeadingsFromElement = (root: HTMLElement): TocHeading[] => {
  const list: TocHeading[] = []
  root.querySelectorAll('h1, h2, h3, h4').forEach((el, idx) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
    if (!text) return
    if (!el.id) el.id = `rss-h-${idx}`
    list.push({ id: el.id, level: Number(el.tagName[1]), text })
  })
  return list
}

/** 复用 Obsidian Defuddle 官方 createMarkdownContent（先还原代理图片为原始 URL） */
export const htmlToMarkdown = (html: string, baseUrl = ''): string => {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html')
  doc.querySelectorAll('img[data-original-src]').forEach(img => {
    const orig = img.getAttribute('data-original-src')
    if (orig) img.setAttribute('src', orig)
  })
  doc.querySelectorAll('.rr-code-copy').forEach(btn => btn.remove())
  return createMarkdownContent(doc.body.firstElementChild?.innerHTML || '', baseUrl).trim()
}
