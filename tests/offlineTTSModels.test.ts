import { describe, expect, it } from 'vitest'
import { BUILTIN_KOKORO, createPiperImportManifest, detectOfflineModelManifest, isSafeOfflineModelId, modelAssetStoragePath, normalizeModelRelativePath, offlineVoiceModel, OFFLINE_MODEL_VOICES, safeTarFilePath, validateArchiveFiles, validateOfflineModelAssetPath } from '@/tts/offlineTTSModels'
import { hashSecMsGecV2, parseCustomTTSVoices, resolveCustomSpeechUrl } from '@/tts/TTSEngine'
import { createHash } from 'node:crypto'

describe('offline TTS model metadata', () => {
  it('normalizes selected folder paths and rejects traversal', () => {
    expect(normalizeModelRelativePath('zh-CN-xiao-ya/tokens.txt')).toBe('tokens.txt')
    expect(validateOfflineModelAssetPath('espeak-ng-data/en-us')).toBe('espeak-ng-data/en-us')
    expect(() => normalizeModelRelativePath('voice/../../outside.txt')).toThrow()
    expect(isSafeOfflineModelId('../voice')).toBe(false)
  })

  it('skips TAR directory entries and keeps nested regular-file paths', () => {
    expect(safeTarFilePath('kokoro', 'espeak-ng-data/', 53)).toBeNull()
    expect(safeTarFilePath('kokoro/espeak-ng-data', 'en-us', 48)).toBe('kokoro/espeak-ng-data/en-us')
    expect(() => safeTarFilePath('kokoro', '../outside', 48)).toThrow(/不安全/)
  })

  it('stores SiYuan-rejected !v assets under a safe path while preserving runtime paths', () => {
    expect(modelAssetStoragePath('kokoro/espeak-ng-data/voices/!v/m8')).toEqual({
      path: 'kokoro/espeak-ng-data/voices/__sireader_v__/m8',
      runtimePath: 'kokoro/espeak-ng-data/voices/!v/m8',
    })
    expect(modelAssetStoragePath('kokoro/espeak-ng-data/en-us')).toEqual({
      path: 'kokoro/espeak-ng-data/en-us',
      runtimePath: 'kokoro/espeak-ng-data/en-us',
    })
  })

  it('requires the Kokoro model assets before importing a downloaded archive', () => {
    expect(() => validateArchiveFiles(['kokoro/model.onnx', 'kokoro/tokens.txt'], BUILTIN_KOKORO)).toThrow(/voices.bin/)
    expect(() => validateArchiveFiles([
      'kokoro/model.onnx', 'kokoro/voices.bin', 'kokoro/tokens.txt',
      'kokoro/lexicon-us-en.txt', 'kokoro/lexicon-zh.txt', 'kokoro/espeak-ng-data/en-us',
    ], BUILTIN_KOKORO)).not.toThrow()
  })

  it('accepts a complete Piper VITS folder and creates a stable import manifest', () => {
    const manifest = createPiperImportManifest([
      { name: 'voice.onnx', relativePath: 'zh-CN-xiao-ya/voice.onnx' },
      { name: 'voice.onnx.json', relativePath: 'zh-CN-xiao-ya/voice.onnx.json', text: JSON.stringify({ audio: { sample_rate: 22050 }, phoneme_type: 'pinyin' }) },
      { name: 'tokens.txt', relativePath: 'zh-CN-xiao-ya/tokens.txt' },
      { name: 'lexicon.txt', relativePath: 'zh-CN-xiao-ya/lexicon.txt' },
    ])

    expect(manifest).toMatchObject({ id: 'zh-CN-xiao-ya', kind: 'piper-vits', model: 'voice.onnx', tokens: 'tokens.txt', lexicon: 'lexicon.txt', sampleRate: 22050 })
  })

  it('reports missing required Piper files and rejects unsupported phonemizers', () => {
    expect(() => createPiperImportManifest([{ name: 'voice.onnx', relativePath: 'voice.onnx' }])).toThrow(/tokens|json/i)
    expect(() => createPiperImportManifest([
      { name: 'voice.onnx', relativePath: 'voice.onnx' },
      { name: 'voice.onnx.json', relativePath: 'voice.onnx.json', text: JSON.stringify({ phoneme_type: 'pinyin' }) },
      { name: 'tokens.txt', relativePath: 'tokens.txt' },
    ])).toThrow(/lexicon/i)
    expect(() => createPiperImportManifest([
      { name: 'voice.onnx', relativePath: 'voice.onnx' },
      { name: 'voice.onnx.json', relativePath: 'voice.onnx.json', text: JSON.stringify({ phoneme_type: 'unknown' }) },
      { name: 'tokens.txt', relativePath: 'tokens.txt' },
    ])).toThrow(/phoneme/i)
  })

  it('maps all Kokoro speaker IDs to the bundled multilingual preset', () => {
    const voices = OFFLINE_MODEL_VOICES(BUILTIN_KOKORO)
    expect(voices).toHaveLength(103)
    expect(voices[3]).toMatchObject({ name: 'offline:kokoro-82m-zh-en:3', displayName: expect.stringContaining('zf_001'), locale: 'zh-CN' })
    expect(offlineVoiceModel('offline:kokoro-82m-zh-en:102')).toEqual({ modelId: 'kokoro-82m-zh-en', sid: 102 })
  })

  it('auto-detects Matcha-Icefall, Kokoro INT8, and KittenTTS archives', () => {
    const matcha = detectOfflineModelManifest([
      'matcha-icefall-zh-en/model-steps-3.onnx',
      'matcha-icefall-zh-en/vocos-16khz-univ.onnx',
      'matcha-icefall-zh-en/tokens.txt',
      'matcha-icefall-zh-en/lexicon.txt',
      'matcha-icefall-zh-en/espeak-ng-data/en-us',
      'matcha-icefall-zh-en/date.fst',
      'matcha-icefall-zh-en/number.fst',
    ], 'matcha-icefall-zh-en.tar.bz2')
    expect(matcha).toMatchObject({
      kind: 'matcha',
      model: 'matcha-icefall-zh-en/model-steps-3.onnx',
      vocoder: 'matcha-icefall-zh-en/vocos-16khz-univ.onnx',
      sampleRate: 16000,
    })

    const kokoroInt8 = detectOfflineModelManifest([
      'kokoro-int8-multi-lang-v1_1/model.int8.onnx',
      'kokoro-int8-multi-lang-v1_1/voices.bin',
      'kokoro-int8-multi-lang-v1_1/tokens.txt',
      'kokoro-int8-multi-lang-v1_1/lexicon-us-en.txt',
      'kokoro-int8-multi-lang-v1_1/lexicon-zh.txt',
      'kokoro-int8-multi-lang-v1_1/espeak-ng-data/en-us',
      'kokoro-int8-multi-lang-v1_1/date-zh.fst',
      'kokoro-int8-multi-lang-v1_1/number-zh.fst',
    ], 'kokoro-int8-multi-lang-v1_1.tar.bz2')
    expect(kokoroInt8).toMatchObject({
      id: 'kokoro-82m-zh-en',
      kind: 'kokoro',
      model: 'kokoro-int8-multi-lang-v1_1/model.int8.onnx',
    })
    expect(kokoroInt8.ruleFsts).toContain('date-zh.fst')

    const kitten = detectOfflineModelManifest([
      'kitten-nano-en-v0_1-fp16/model.fp16.onnx',
      'kitten-nano-en-v0_1-fp16/voices.bin',
      'kitten-nano-en-v0_1-fp16/tokens.txt',
      'kitten-nano-en-v0_1-fp16/espeak-ng-data/en-us',
    ], 'kitten-nano-en-v0_1-fp16.tar.bz2')
    expect(kitten.kind).toBe('kitten')
    expect(OFFLINE_MODEL_VOICES(kitten)).toHaveLength(8)
  })

  it('normalizes custom OpenAI-compatible TTS endpoints and parses multi-voice configs', () => {
    expect(resolveCustomSpeechUrl('http://127.0.0.1:8880')).toBe('http://127.0.0.1:8880/v1/audio/speech')
    expect(resolveCustomSpeechUrl('http://127.0.0.1:8880/v1/')).toBe('http://127.0.0.1:8880/v1/audio/speech')
    expect(resolveCustomSpeechUrl('https://api.example.com/v1/audio/speech')).toBe('https://api.example.com/v1/audio/speech')
    expect(parseCustomTTSVoices({ baseUrl: 'http://127.0.0.1:8880', voice: 'zf_xiaoxiao, zm_yunxi' })).toMatchObject([
      { name: 'custom:zf_xiaoxiao', isCustom: true },
      { name: 'custom:zm_yunxi', isCustom: true },
    ])
  })

  it('computes deterministic Sec-MS-GEC v2 checksum-digest tokens', () => {
    const token = hashSecMsGecV2('1337000000000000006A5AA1D4EAFF4E9FB37E23D68491D6F4', msg => createHash('sha256').update(msg).digest())
    expect(token).toMatch(/^[0-9A-F]{16}-[0-9A-F]{64}$/)
  })
})
