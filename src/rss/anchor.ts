import type { RssTextAnchor } from './types'

const CONTEXT_LEN = 32

interface TextSegment {
  node: Text
  start: number
  end: number
}

const collectTextSegments = (container: HTMLElement): { segments: TextSegment[]; fullText: string } => {
  const segments: TextSegment[] = []
  let fullText = ''
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  let cur: Node | null
  while ((cur = walker.nextNode())) {
    const text = cur.nodeValue || ''
    if (!text) continue
    const start = fullText.length
    fullText += text
    segments.push({ node: cur as Text, start, end: fullText.length })
  }
  return { segments, fullText }
}

const rangeOffsetInContainer = (container: HTMLElement, targetNode: Node, targetOffset: number): number => {
  const range = container.ownerDocument.createRange()
  range.selectNodeContents(container)
  try {
    range.setEnd(targetNode, targetOffset)
    return range.toString().length
  } catch {
    return -1
  }
}

/** 从 DOM Range 创建 W3C TextQuote + 字符偏移双锚点 */
export const createAnchorFromRange = (container: HTMLElement, range: Range): RssTextAnchor | null => {
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return null
  const exact = range.toString()
  if (!exact.trim()) return null
  const { fullText } = collectTextSegments(container)
  const startOffset = rangeOffsetInContainer(container, range.startContainer, range.startOffset)
  if (startOffset < 0) return null
  const endOffset = startOffset + exact.length
  return {
    exact,
    prefix: fullText.slice(Math.max(0, startOffset - CONTEXT_LEN), startOffset),
    suffix: fullText.slice(endOffset, Math.min(fullText.length, endOffset + CONTEXT_LEN)),
    startOffset,
    endOffset,
    textLength: fullText.length,
  }
}

const buildRangeFromOffsets = (container: HTMLElement, segments: TextSegment[], startOffset: number, endOffset: number): Range | null => {
  if (startOffset < 0 || endOffset <= startOffset) return null
  const startSeg = segments.find(s => startOffset >= s.start && startOffset < s.end)
  const endSeg = segments.find(s => endOffset > s.start && endOffset <= s.end)
  if (!startSeg || !endSeg) return null
  try {
    const range = container.ownerDocument.createRange()
    range.setStart(startSeg.node, startOffset - startSeg.start)
    range.setEnd(endSeg.node, endOffset - endSeg.start)
    return range
  } catch {
    return null
  }
}

/** 将双锚点精准还原为 DOM Range（偏移优先 → 前后文指纹匹配 → 全文兜底） */
export const resolveAnchorToRange = (container: HTMLElement, anchor: RssTextAnchor): Range | null => {
  if (!anchor?.exact) return null
  const { segments, fullText } = collectTextSegments(container)
  if (!fullText) return null

  // 1. 偏移量快速精确命中
  if (
    anchor.startOffset >= 0
    && anchor.endOffset <= fullText.length
    && fullText.slice(anchor.startOffset, anchor.endOffset) === anchor.exact
  ) {
    return buildRangeFromOffsets(container, segments, anchor.startOffset, anchor.endOffset)
  }

  // 2. 在所有候选出现位置中，用前后文重合度 + 距离偏移量打分选最优
  const candidates: number[] = []
  let idx = fullText.indexOf(anchor.exact)
  while (idx >= 0) {
    candidates.push(idx)
    idx = fullText.indexOf(anchor.exact, idx + 1)
  }
  if (!candidates.length) return null
  if (candidates.length === 1) {
    return buildRangeFromOffsets(container, segments, candidates[0], candidates[0] + anchor.exact.length)
  }

  let bestIdx = candidates[0]
  let bestScore = -1
  for (const pos of candidates) {
    let score = 0
    if (anchor.prefix) {
      const actualPrefix = fullText.slice(Math.max(0, pos - anchor.prefix.length), pos)
      for (let i = 1; i <= Math.min(actualPrefix.length, anchor.prefix.length); i++) {
        if (actualPrefix[actualPrefix.length - i] === anchor.prefix[anchor.prefix.length - i]) score += 2
        else break
      }
    }
    if (anchor.suffix) {
      const actualSuffix = fullText.slice(pos + anchor.exact.length, pos + anchor.exact.length + anchor.suffix.length)
      for (let i = 0; i < Math.min(actualSuffix.length, anchor.suffix.length); i++) {
        if (actualSuffix[i] === anchor.suffix[i]) score += 2
        else break
      }
    }
    const dist = Math.abs(pos - anchor.startOffset)
    score += Math.max(0, 1 - dist / Math.max(1, fullText.length))
    if (score > bestScore) {
      bestScore = score
      bestIdx = pos
    }
  }
  return buildRangeFromOffsets(container, segments, bestIdx, bestIdx + anchor.exact.length)
}

export interface RssHighlightMark {
  id: string
  anchor: RssTextAnchor
  color?: string
  style?: string
  note?: string
  flashcardKind?: string
  clozeWords?: string[]
  revealed?: boolean
}

/** 清除容器内所有高亮包裹并合并相邻文本节点 */
export const clearHighlights = (container: HTMLElement) => {
  for (const cloze of Array.from(container.querySelectorAll('span.sr-rss-cloze'))) {
    const parent = cloze.parentNode
    if (!parent) continue
    while (cloze.firstChild) parent.insertBefore(cloze.firstChild, cloze)
    parent.removeChild(cloze)
  }
  const marks = Array.from(container.querySelectorAll('mark.sr-rss-hl'))
  for (const mark of marks) {
    const parent = mark.parentNode
    if (!parent) continue
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark)
    parent.removeChild(mark)
  }
  container.normalize()
}

/** 挖空卡仅对关键词包一层遮罩 span，避免整句被遮挡 */
const wrapClozeKeywords = (markEl: HTMLElement, words: string[], revealed: boolean) => {
  const doc = markEl.ownerDocument
  const cleanWords = words.filter(Boolean)
  if (!cleanWords.length) return
  const walker = doc.createTreeWalker(markEl, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let n: Node | null
  while ((n = walker.nextNode())) nodes.push(n as Text)

  for (const textNode of nodes) {
    let cur: Text | null = textNode
    while (cur && cur.data) {
      let hitPos = -1
      let hitLen = 0
      for (const w of cleanWords) {
        const idx = cur.data.indexOf(w)
        if (idx >= 0 && (hitPos < 0 || idx < hitPos)) {
          hitPos = idx
          hitLen = w.length
        }
      }
      if (hitPos < 0) break
      const matched = hitPos > 0 ? cur.splitText(hitPos) : cur
      const after = hitLen < matched.length ? matched.splitText(hitLen) : null
      const span = doc.createElement('span')
      span.className = revealed ? 'sr-rss-cloze is-revealed' : 'sr-rss-cloze'
      matched.parentNode?.insertBefore(span, matched)
      span.appendChild(matched)
      cur = after
    }
  }
}

/** 在容器内渲染所有双锚点高亮（支持跨多节点选区与闪卡局部挖空，不破坏原有 DOM 结构） */
export const applyHighlights = (container: HTMLElement, marks: RssHighlightMark[]) => {
  clearHighlights(container)
  const doc = container.ownerDocument
  for (const item of marks) {
    const range = resolveAnchorToRange(container, item.anchor)
    if (!range) continue

    const textNodes: Array<{ node: Text; start: number; end: number }> = []
    if (range.startContainer.nodeType === Node.TEXT_NODE && range.startContainer === range.endContainer) {
      textNodes.push({ node: range.startContainer as Text, start: range.startOffset, end: range.endOffset })
    } else {
      const walker = doc.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
      let cur: Node | null
      while ((cur = walker.nextNode())) {
        if (!range.intersectsNode(cur)) continue
        const tNode = cur as Text
        const start = tNode === range.startContainer ? range.startOffset : 0
        const end = tNode === range.endContainer ? range.endOffset : tNode.length
        if (end > start) textNodes.push({ node: tNode, start, end })
      }
    }

    for (const seg of textNodes) {
      const target = seg.start > 0 ? seg.node.splitText(seg.start) : seg.node
      if (seg.end - seg.start < target.length) target.splitText(seg.end - seg.start)
      const wrap = doc.createElement('mark')
      wrap.className = 'sr-rss-hl'
      wrap.dataset.markId = item.id
      wrap.dataset.color = item.color || 'yellow'
      wrap.dataset.style = item.style || 'highlight'
      if (item.flashcardKind) wrap.dataset.fcKind = item.flashcardKind
      if (item.revealed) wrap.dataset.revealed = '1'
      if (item.note) wrap.dataset.hasNote = '1'
      target.parentNode?.insertBefore(wrap, target)
      wrap.appendChild(target)
      if (item.flashcardKind === 'cloze' && item.clozeWords?.length) {
        wrapClozeKeywords(wrap, item.clozeWords, !!item.revealed)
      }
    }
  }
}

/** 序列化与反序列化锚点字符串（存储在 Annotation.loc / Mark.cfi 中，格式为 rss-anchor:<json>） */
export const serializeAnchor = (anchor: RssTextAnchor): string => `rss-anchor:${JSON.stringify(anchor)}`
export const parseAnchor = (loc = ''): RssTextAnchor | null => {
  if (!loc.startsWith('rss-anchor:')) return null
  try {
    const parsed = JSON.parse(loc.slice('rss-anchor:'.length))
    return parsed?.exact ? (parsed as RssTextAnchor) : null
  } catch {
    return null
  }
}
