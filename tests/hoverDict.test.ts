import { describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/mobile', () => ({ isMobile: () => false }))
vi.mock('@/dict/service', () => ({ lookupHoverDict: async () => ({ dictId: 'youdao', dictName: '有道', status: 'empty' }) }))

import { isHoverModifierActive, normalizeHoverWord } from '@/dict/hover'

describe('hoverDict word normalization and triggers', () => {
  it('normalizes multilingual words and filters punctuation or single Latin letters', () => {
    expect(normalizeHoverWord('  "well-known," ')).toBe('well-known')
    expect(normalizeHoverWord("don’t.")).toBe("don't")
    expect(normalizeHoverWord('a')).toBeNull()
    expect(normalizeHoverWord('阅读')).toBe('阅读')
    expect(normalizeHoverWord('书')).toBe('书')
    expect(normalizeHoverWord('«Привет!»')).toBe('Привет')
    expect(normalizeHoverWord('...')).toBeNull()
  })

  it('matches configured hover modifier keys without false positives', () => {
    expect(isHoverModifierActive({ alt: true, ctrl: false, shift: false, meta: false }, 'alt')).toBe(true)
    expect(isHoverModifierActive({ alt: true, ctrl: true, shift: false, meta: false }, 'alt')).toBe(false)
    expect(isHoverModifierActive({ alt: false, ctrl: true, shift: false, meta: false }, 'ctrl')).toBe(true)
    expect(isHoverModifierActive({ alt: false, ctrl: false, shift: false, meta: true }, 'ctrl')).toBe(true)
    expect(isHoverModifierActive({ alt: false, ctrl: false, shift: true, meta: false }, 'shift')).toBe(true)
    expect(isHoverModifierActive({ alt: false, ctrl: false, shift: false, meta: false }, 'none')).toBe(true)
    expect(isHoverModifierActive({ alt: true, ctrl: false, shift: false, meta: false }, 'none')).toBe(false)
  })
})
