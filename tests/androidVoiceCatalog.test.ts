import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  ANDROID_VOICE_CATALOG,
  androidProviderOf,
  androidProviderRank,
  androidVoiceEntry,
} from '@/services/androidVoiceCatalog'

/** 这些 id 直接取自手机端桥 `/voices` 的真实返回值 */
describe('androidVoiceCatalog', () => {
  it('把引擎内部 id 还原成 MultiTTS 里显示的人名', () => {
    expect(androidVoiceEntry('bdetts_xupeng').label).toBe('旭鹏')
    expect(androidVoiceEntry('bdotts_along__1').label).toBe('男中年-阿龙')
    expect(androidVoiceEntry('msctts_x4_guanyijie_4').label).toBe('男中年-关山')
    expect(androidVoiceEntry('huoshan_de_female_sophie_1').label).toBe('Sophie')
    expect(androidVoiceEntry('bdetts_4-1689834605490719').label).toBe('蒋敦豪')
  })

  it('带风格说明的音色同时带出风格', () => {
    const voice = androidVoiceEntry('edgetts_zh-CN-XiaoxiaoNeural_1')
    expect(voice.label).toContain('晓晓')
    expect(voice.desc).toBe('新闻、小说、温和')
  })

  it('未收录的 id 退化成可读文本而不是报错', () => {
    const voice = androidVoiceEntry('edgetts_zh-CN-NotARealVoice_1')
    expect(voice.label).toBe('zh-CN-NotARealVoice')
    expect(voice.desc).toBeUndefined()
  })

  it('按引擎分组时用 MultiTTS 自己的服务商名', () => {
    expect(androidProviderOf('bdetts_xupeng')).toBe('BDeTTS')
    expect(androidProviderOf('huoshan_de_female_sophie_1')).toBe('火山翻译')
    expect(androidProviderOf('bdotts_along__1', '百度在线')).toBe('百度在线')
    expect(androidProviderOf('unknown_engine_voice')).toBe('其他引擎')
  })

  it('分组顺序把常用引擎排在前面，未知引擎排最后', () => {
    expect(androidProviderRank('BDeTTS')).toBeLessThan(androidProviderRank('火山翻译'))
    expect(androidProviderRank('BDeTTS')).toBeLessThan(androidProviderRank('其他引擎'))
  })

  it('对照表的键都是桥返回的完整音色 id', () => {
    const sample = Object.keys(ANDROID_VOICE_CATALOG)
    expect(sample.length).toBeGreaterThan(400)
    expect(sample.every(key => /^[a-z]+_/.test(key))).toBe(true)
  })
})

describe('androidVoiceEntry 回退', () => {
  it('系统自带引擎按语言码列音色时用语言名', () => {
    expect(androidVoiceEntry('zh', '中文').label).toBe('中文')
    expect(androidVoiceEntry('zh', '中文').desc).toBeUndefined()
  })

  it('桥只报主机引擎名时仍按 id 前缀分服务商', () => {
    expect(androidProviderOf('bdetts_xupeng', 'MultiTTS')).toBe('BDeTTS')
    expect(androidProviderOf('zh', '系统语音引擎')).toBe('系统语音引擎')
  })
})
