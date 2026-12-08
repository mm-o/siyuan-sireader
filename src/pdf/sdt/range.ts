import { isTextNode, type ContentBlockNode, type TextNode } from './schema'

/**
 * Structural reference: a path of child indexes into `content`.
 * `[2, 1, 0]` = third top-level block → its second child → its first child.
 */
export type RefPath = number[]

/** Lexicographic comparison of two refs. */
export function compareRefs(a: RefPath, b: RefPath): number {
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  }
  if (a.length === b.length) return 0
  return a.length < b.length ? -1 : 1
}

export function refKey(ref: RefPath): string {
  return ref.join('.')
}

export function isSameRef(a: RefPath, b: RefPath): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

/**
 * A content range: two flat points `[ref..., offset]`.
 * The last number is a character offset when the ref points at a text node.
 */
export type PageContentRange = [number[], number[]]

/** Split a flat point into its structural ref and trailing character offset. */
export function splitPoint(point: number[]): { ref: RefPath; offset: number } {
  if (!point.length) return { ref: [], offset: 0 }
  return { ref: point.slice(0, -1), offset: point[point.length - 1] ?? 0 }
}

export interface LeafBlockHit {
  block: ContentBlockNode
  ref: RefPath
  /** Character offset inside the leaf's text, clipped to the range. */
  startPoint: { ref: RefPath | null; offset?: number }
  endPoint: { ref: RefPath | null; offset?: number }
}

/**
 * Walk every leaf block intersecting `range`, in document order.
 *
 * A leaf block is a block whose `content` holds only text nodes. The callback
 * receives the block, its ref, and the clipped start / end points so callers
 * can compute per-character spans.
 */
export function walkContentRangeLeafBlocks(
  content: ContentBlockNode[],
  range: PageContentRange,
  visit: (hit: LeafBlockHit) => void,
): void {
  const start = splitPoint(range[0])
  const end = splitPoint(range[1])
  const startRef = start.ref
  const startOffset = start.offset
  const endRef = end.ref
  const endOffset = end.offset

  const stack: Array<{ node: ContentBlockNode; ref: RefPath }> = []
  for (let i = content.length - 1; i >= 0; i--) {
    stack.push({ node: content[i], ref: [i] })
  }

  while (stack.length) {
    const { node, ref } = stack.pop()!
    if (!node || typeof node !== 'object') continue

    // Subtree bounds: [ref.., ref..+1)
    const subtreeEnd = [...ref]
    subtreeEnd[subtreeEnd.length - 1]++
    if (compareRefs(subtreeEnd, startRef) <= 0) continue
    if (compareRefs(ref, endRef) >= 0) continue

    const children = Array.isArray(node.content) ? node.content : []
    const leaf = children.length > 0 && children.every(child => isTextNode(child))

    if (!leaf) {
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i] as ContentBlockNode
        if (child && typeof child === 'object') {
          stack.push({ node: child, ref: [...ref, i] })
        }
      }
      continue
    }

    // Which text nodes of this leaf are covered, and with which offsets.
    let startPoint: { ref: RefPath | null; offset?: number } = { ref: null }
    let endPoint: { ref: RefPath | null; offset?: number } = { ref: null }

    for (let i = 0; i < children.length; i++) {
      const textNode = children[i] as TextNode
      if (!isTextNode(textNode)) continue
      const nodeRef = [...ref, i]
      const cmpStart = compareRefs(nodeRef, startRef)
      if (cmpStart < 0) continue
      if (cmpStart === 0) {
        startPoint = { ref: nodeRef, offset: startOffset }
      }
      else if (!startPoint.ref) {
        startPoint = { ref: nodeRef, offset: 0 }
      }
      const cmpEnd = compareRefs(nodeRef, endRef)
      if (cmpEnd > 0) continue
      if (cmpEnd === 0) {
        endPoint = { ref: nodeRef, offset: endOffset }
      }
      else {
        endPoint = { ref: nodeRef, offset: textNode.text.length }
      }
    }

    if (!startPoint.ref) {
      // Range starts inside this leaf's text (ref deeper than block ref).
      if (ref.length < startRef.length && startRef.slice(0, ref.length).every((v, i) => v === ref[i])) {
        startPoint = { ref: [...startRef], offset: startOffset }
      }
      else {
        startPoint = { ref: [ref[ref.length - 1]], offset: 0 }
      }
    }
    if (!endPoint.ref) {
      const last = children.length - 1
      const lastText = children[last] as TextNode
      endPoint = { ref: [...ref, last], offset: isTextNode(lastText) ? lastText.text.length : 0 }
    }

    visit({ block: node, ref, startPoint, endPoint })
  }
}

/** Total character count of a leaf block's text nodes. */
export function leafTextLength(block: ContentBlockNode): number {
  const children = block.content || []
  let total = 0
  for (const child of children) {
    if (isTextNode(child)) total += child.text.length
  }
  return total
}
