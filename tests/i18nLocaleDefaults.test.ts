import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('siyuan', () => ({ showMessage: vi.fn(), fetchSyncPost: vi.fn() }))
vi.mock('foliate-js/overlayer.js', () => ({ Overlayer: class {} }))
vi.mock('foliate-js/text-walker.js', () => ({ textWalker: vi.fn() }))

import enUS from '@/i18n/en_US.json'
import zhCN from '@/i18n/zh_CN.json'
import { isZhLocale, setI18n } from '@/i18n'
import { formatBookLink, getDefaultAnnotationTagPresets, getDefaultLinkFormat, getDefaultWereadExportTemplate, getLinkFormatPresets, LINK_FORMAT_PRESETS, localizeTemplates } from '@/composables/useSetting'
import { collectMarkTagGroups } from '@/marks/MarkManager'
import { parseCustomTTSVoices } from '@/tts/offlineTTSModels'
import { readerIconPaths } from '@/utils/icon'

afterEach(() => setI18n({}))

describe('i18n symmetry & locale defaults', () => {
  it('keeps zh_CN and en_US keys symmetric with no CJK in en_US', () => {
    expect(Object.keys(zhCN).sort()).toEqual(Object.keys(enUS).sort())
    expect(Object.entries(enUS).filter(([, v]) => /[\u4e00-\u9fff]/.test(v))).toEqual([])
    expect(readerIconPaths.play.length).toBeGreaterThan(0)
    expect(readerIconPaths.pause.length).toBeGreaterThan(0)
  })

  it('uses English defaults and aliases in en_US, Chinese in zh_CN', () => {
    setI18n(enUS)
    expect(isZhLocale()).toBe(false)
    expect(getDefaultLinkFormat()).not.toMatch(/[\u4e00-\u9fff]/)
    expect(Object.values(getLinkFormatPresets()).join('\n')).not.toMatch(/[\u4e00-\u9fff]/)
    expect(formatBookLink('book://a', 'Dune', 'Frank', 'Ch 1', 'p1', 'Spice', getLinkFormatPresets().simple)).toBe('[Dune](sireader://open?url=book://a&cfi=p1) Spice')
    expect(getDefaultWereadExportTemplate()).not.toMatch(/[\u4e00-\u9fff]/)
    expect(getDefaultAnnotationTagPresets()).toBe('Ungrouped:')
    expect(collectMarkTagGroups([], ['idea'], '未分组: old\nStudy: focus')).toEqual([{ name: 'Study', tags: ['focus'] }, { name: 'Ungrouped', tags: ['old', 'idea'] }])
    expect(parseCustomTTSVoices({ baseUrl: 'http://127.0.0.1:8880', voice: 'alloy' })[0].displayName).toBe('Custom Neural Voices · alloy')

    // Legacy bare Chinese placeholders, presets, custom templates, and multi-line tag groups unify to {{var}}.
    const migrated = localizeTemplates({
      linkFormat: '## 书名\n- [章节](链接) 文本\n- 位置\n- 笔记\n- 图片',
      wereadExportTemplate: '# {{书名}}\n{{划线}}',
      annotationTagPresets: 'Work: a, b\n未分组: c, d',
    } as any)
    expect(migrated.linkFormat).toBe(getLinkFormatPresets().heading)
    expect(migrated.wereadExportTemplate).toBe('# {{title}}\n{{highlights}}')
    expect(migrated.annotationTagPresets).toBe('Work: a, b\nUngrouped: c, d')
    expect(formatBookLink('book://a', 'Dune', 'Frank', 'Ch 1', 'p1', 'Spice', '[{{书名}}]({{链接}}) {{文本}}')).toBe('[Dune](sireader://open?url=book://a&cfi=p1) Spice')
    expect(formatBookLink('book://a', 'Dune', 'Frank', 'Ch 1', 'p1', 'Spice', '[书名](链接) 文本')).toBe('[Dune](sireader://open?url=book://a&cfi=p1) Spice')

    setI18n(zhCN)
    expect(isZhLocale()).toBe(true)
    expect(getDefaultLinkFormat()).toContain('{{书名}}')
    expect(getDefaultAnnotationTagPresets()).toBe('未分组:')
    expect(localizeTemplates({ linkFormat: migrated.linkFormat, wereadExportTemplate: getDefaultWereadExportTemplate(enUS), annotationTagPresets: migrated.annotationTagPresets } as any)).toMatchObject({
      linkFormat: LINK_FORMAT_PRESETS.heading,
      annotationTagPresets: 'Work: a, b\n未分组: c, d',
    })
  })
})
