import type { SentenceItem, TTSTextSource } from '@/tts/TTSPlayer'

const SENTENCE_SPLIT_RE = /(?<=[。！？；.!?;])\s+/

/** 为沉浸阅读 HTML 容器创建 TTSTextSource，直接驱动现有 EdgeTTSPlayer 与 TTSMini */
export const createRssTTSSource = (container: HTMLElement): TTSTextSource => {
  const items: SentenceItem[] = []
  let activeEl: HTMLElement | null = null

  const clearHighlight = () => {
    activeEl?.classList.remove('sr-rss-tts-active')
    activeEl = null
  }

  const blocks = Array.from(container.querySelectorAll<HTMLElement>('h1,h2,h3,h4,p,li,blockquote,figcaption'))
  blocks.forEach((el, pIdx) => {
    if (el.closest('pre, code')) return
    const raw = (el.textContent || '').replace(/\s+/g, ' ').trim()
    if (!raw) return
    const parts = raw.split(SENTENCE_SPLIT_RE).map(s => s.trim()).filter(Boolean)
    for (const text of parts) {
      items.push({
        text,
        paragraphId: `rss-p-${pIdx}`,
        highlight: () => {
          clearHighlight()
          activeEl = el
          el.classList.add('sr-rss-tts-active')
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        },
      })
    }
  })

  let cursor = 0
  return {
    async nextSentence() {
      if (cursor >= items.length) return null
      return items[cursor++]
    },
    async prevSentence() {
      if (cursor <= 1) return null
      cursor -= 2
      return items[cursor++]
    },
    clearHighlight,
  }
}
