import { t } from '@/i18n'

export type OfflineTTSModelKind = 'piper-vits' | 'kokoro' | 'matcha' | 'kitten'

export interface OfflineTTSModelManifest {
  id: string
  name: string
  kind: OfflineTTSModelKind
  model: string
  vocoder?: string
  tokens: string
  config?: string
  lexicon?: string
  voices?: string
  dataDir?: string
  ruleFsts?: string
  sampleRate?: number
  sid?: number
  speakers?: string[]
  installed?: boolean
  files?: string[]
  storagePaths?: Record<string, string>
}

export interface ImportFileMetadata {
  name: string
  relativePath: string
  text?: string
}

const KNOWN_RULE_FSTS = [
  'date-zh.fst', 'number-zh.fst', 'phone-zh.fst',
  'date.fst', 'number.fst', 'phone.fst',
]

export interface OfflineTTSPreset {
  id: string
  name: string
  desc: string
  archiveUrl: string
  archiveName: string
  extraFiles?: { name: string; url: string }[]
}

export interface CustomTTSConfig {
  baseUrl?: string
  apiKey?: string
  model?: string
  voice?: string
}

export const parseCustomTTSVoices = (custom?: CustomTTSConfig) => {
  if (!custom?.baseUrl?.trim()) return []
  const names = (custom.voice || 'alloy').split(/[,，\n]/).map(s => s.trim()).filter(Boolean)
  return [...new Set(names.length ? names : ['alloy'])].map(v => ({
    name: `custom:${v}`,
    displayName: `${t('ttsCustomNeuralVoices', '自定义神经语音')} · ${v}`,
    locale: 'custom',
    gender: 'Female' as const,
    isLocal: false,
    isCustom: true as const,
  }))
}

const SHERPA_RELEASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download'

export const RECOMMENDED_OFFLINE_MODELS: OfflineTTSPreset[] = [
  {
    id: 'matcha-icefall-zh-en',
    name: 'Matcha-Icefall · 中英双语（推荐）',
    desc: '约 132MB · 轻量流匹配架构，推理快、咬字清晰，自动合并声码器',
    archiveUrl: `${SHERPA_RELEASE}/tts-models/matcha-icefall-zh-en.tar.bz2`,
    archiveName: 'matcha-icefall-zh-en.tar.bz2',
    extraFiles: [{ name: 'matcha-icefall-zh-en/vocos-16khz-univ.onnx', url: `${SHERPA_RELEASE}/vocoder-models/vocos-16khz-univ.onnx` }],
  },
  {
    id: 'kokoro-82m-zh-en',
    name: 'Kokoro-82M INT8 · 中英 103 声线',
    desc: '约 147MB · 量化版多声线，中英文自然度高',
    archiveUrl: `${SHERPA_RELEASE}/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2`,
    archiveName: 'kokoro-int8-multi-lang-v1_1.tar.bz2',
  },
  {
    id: 'kitten-nano-en-v0_1-fp16',
    name: 'KittenTTS Nano · 英文超轻版',
    desc: '约 26MB · 极速加载，8 种英文神经声线',
    archiveUrl: `${SHERPA_RELEASE}/tts-models/kitten-nano-en-v0_1-fp16.tar.bz2`,
    archiveName: 'kitten-nano-en-v0_1-fp16.tar.bz2',
  },
]

export const isSafeOfflineModelId = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)

export const toSafeOfflineModelId = (raw: string, fallback = 'imported-model') => {
  const cleaned = raw.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || fallback
  const id = isSafeOfflineModelId(cleaned) ? cleaned : `model-${cleaned}`
  return id.slice(0, 64)
}

export const validateOfflineModelAssetPath = (relativePath: string) => {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) throw new Error('模型文件路径无效')
  const parts = normalized.split('/')
  if (parts.some(part => !part || part === '.' || part === '..')) throw new Error('模型文件路径包含不安全目录')
  return parts.join('/')
}

export const modelAssetStoragePath = (relativePath: string) => {
  const runtimePath = validateOfflineModelAssetPath(relativePath)
  return { runtimePath, path: runtimePath.replace(/(^|\/)!v(?=\/|$)/g, '$1__sireader_v__') }
}

export const safeTarFilePath = (prefix: string, name: string, type: number) => {
  if (![0, 48, 55].includes(type)) return null
  return validateOfflineModelAssetPath(prefix ? `${prefix}/${name}` : name)
}

const findAsset = (paths: string[], target: string) => {
  const lower = target.toLowerCase()
  return paths.find(p => p.toLowerCase() === lower || p.toLowerCase().endsWith(`/${lower}`))
}

const findDataDir = (paths: string[], dirName = 'espeak-ng-data') => {
  const hit = paths.find(p => p.startsWith(`${dirName}/`) || p.includes(`/${dirName}/`))
  if (!hit) return ''
  return hit.startsWith(`${dirName}/`) ? dirName : `${hit.split(`/${dirName}/`)[0]}/${dirName}`
}

const findRuleFsts = (paths: string[]) =>
  KNOWN_RULE_FSTS.map(name => findAsset(paths, name)).filter(Boolean).join(',')

export const validateArchiveFiles = (paths: string[], manifest: OfflineTTSModelManifest) => {
  const required = [manifest.tokens, manifest.voices, manifest.vocoder, ...manifest.lexicon?.split(',') || []].filter(Boolean) as string[]
  const hasModel = manifest.kind === 'kokoro'
    ? Boolean(findAsset(paths, manifest.model) || findAsset(paths, 'model.int8.onnx') || findAsset(paths, 'model.onnx'))
    : Boolean(findAsset(paths, manifest.model))
  const missing = [
    ...(!hasModel ? [manifest.model] : []),
    ...required.filter(name => !findAsset(paths, name)),
  ]
  if (missing.length) throw new Error(`模型压缩包缺少必要文件：${missing.join('、')}`)
  if (manifest.dataDir && !findDataDir(paths, manifest.dataDir)) {
    throw new Error(`模型压缩包缺少 ${manifest.dataDir} 资源目录`)
  }
}

export const normalizeModelRelativePath = (relativePath: string) => {
  const normalized = validateOfflineModelAssetPath(relativePath)
  const parts = normalized.split('/')
  if (parts.length > 1) parts.shift()
  const result = parts.join('/')
  if (!result) throw new Error('模型文件路径为空')
  return result
}

/**
 * 自动识别 Sherpa-ONNX 各类神经 TTS 模型（Matcha-Icefall / Kokoro INT8 / KittenTTS / VITS-Melo / Piper）
 */
export const detectOfflineModelManifest = (paths: string[], archiveOrFolderName = ''): OfflineTTSModelManifest => {
  const unique = [...new Set(paths.map(validateOfflineModelAssetPath))]
  if (!unique.length) throw new Error('模型中没有可用文件')

  const onnxFiles = unique.filter(p => /\.onnx$/i.test(p) && !/\.onnx\.json$/i.test(p))
  if (!onnxFiles.length) throw new Error('未找到 .onnx 模型文件')

  const tokens = findAsset(unique, 'tokens.txt')
  if (!tokens) throw new Error('缺少 tokens.txt')

  const voices = findAsset(unique, 'voices.bin')
  const dataDir = findDataDir(unique, 'espeak-ng-data')
  const ruleFsts = findRuleFsts(unique)
  const lexicons = unique.filter(p => /(^|\/)lexicon[^/]*\.txt$/i.test(p)).sort()
  const rootDir = unique[0].includes('/') ? unique[0].split('/')[0] : ''
  const baseName = (archiveOrFolderName.replace(/\.tar\.bz2$/i, '').replace(/\.zip$/i, '') || rootDir || 'offline-tts').trim()

  // 1. Matcha-Icefall (声学模型 + Vocos / HiFiGAN 声码器)
  const vocoder = onnxFiles.find(p => /(vocos|hifigan|vocoder)/i.test(p))
  if (vocoder) {
    const acoustic = onnxFiles.find(p => p !== vocoder && /model|matcha/i.test(p)) || onnxFiles.find(p => p !== vocoder)
    if (!acoustic) throw new Error('Matcha 模型缺少声学模型文件（model-steps-*.onnx）')
    return {
      id: toSafeOfflineModelId(baseName, 'matcha-tts'),
      name: `${baseName}（Matcha 神经语音）`,
      kind: 'matcha',
      model: acoustic,
      vocoder,
      tokens,
      lexicon: lexicons.join(',') || undefined,
      dataDir,
      ruleFsts,
      sampleRate: /22k/i.test(vocoder) ? 22050 : /24k/i.test(vocoder) ? 24000 : 16000,
      files: unique,
    }
  }

  // 2. KittenTTS (超轻英文神经模型，~24MB)
  const isKitten = /kitten/i.test(baseName) || onnxFiles.some(p => /kitten/i.test(p))
  if (voices && isKitten) {
    const model = onnxFiles.find(p => /\.int8\.onnx$/i.test(p)) || onnxFiles[0]
    return {
      id: toSafeOfflineModelId(baseName, 'kitten-tts'),
      name: `${baseName}（Kitten 轻量神经语音）`,
      kind: 'kitten',
      model,
      voices,
      tokens,
      dataDir,
      sampleRate: 24000,
      speakers: KITTEN_SPEAKERS,
      files: unique,
    }
  }

  // 3. Kokoro-82M (优先使用 model.int8.onnx 量化版，兼顾体积与速度)
  if (voices) {
    const model = findAsset(onnxFiles, 'model.int8.onnx') || findAsset(onnxFiles, 'model.onnx') || onnxFiles[0]
    const isMultiLang = lexicons.some(p => /zh/i.test(p)) || /multi|zh/i.test(baseName)
    return {
      id: isMultiLang ? BUILTIN_KOKORO.id : toSafeOfflineModelId(baseName, 'kokoro-tts'),
      name: isMultiLang
        ? (/int8/i.test(model) || /int8/i.test(baseName) ? 'Kokoro-82M INT8 · 中英（103 声音）' : BUILTIN_KOKORO.name)
        : `${baseName}（Kokoro 神经语音）`,
      kind: 'kokoro',
      model,
      voices,
      tokens,
      lexicon: lexicons.join(',') || undefined,
      dataDir,
      ruleFsts,
      sampleRate: 24000,
      sid: isMultiLang ? 3 : 0,
      files: unique,
    }
  }

  // 4. VITS / MeloTTS / Piper 通用模型
  const model = onnxFiles.find(p => /\.int8\.onnx$/i.test(p)) || onnxFiles[0]
  return {
    id: toSafeOfflineModelId(baseName, 'vits-tts'),
    name: `${baseName}（VITS 离线语音）`,
    kind: 'piper-vits',
    model,
    tokens,
    lexicon: lexicons.join(',') || undefined,
    dataDir,
    ruleFsts,
    files: unique,
  }
}

export const createPiperImportManifest = (files: ImportFileMetadata[]): OfflineTTSModelManifest => {
  if (!files.length) throw new Error('没有选择模型文件')
  const normalized = files.map(file => ({ ...file, path: normalizeModelRelativePath(file.relativePath) }))
  const paths = normalized.map(file => file.path)
  if (new Set(paths).size !== paths.length) throw new Error('模型目录中存在重复文件名')

  const modelFile = normalized.find(file => /\.onnx$/i.test(file.path) && !/\.onnx\.json$/i.test(file.path))
  if (!modelFile) throw new Error('缺少 Piper ONNX 模型文件')
  const config = normalized.find(file => file.path.toLowerCase() === `${modelFile.path}.json`.toLowerCase())
  if (!config?.text) throw new Error(`缺少模型配置文件：${modelFile.name}.json`)
  const tokens = normalized.find(file => file.path.toLowerCase() === 'tokens.txt')
  if (!tokens) throw new Error('缺少 tokens.txt')

  let metadata: any
  try { metadata = JSON.parse(config.text) } catch { throw new Error('模型 JSON 配置格式无效') }
  const phonemeType = String(metadata.phoneme_type || '').toLowerCase()
  if (!['pinyin', 'espeak'].includes(phonemeType)) throw new Error(`不支持的 Piper phoneme_type（音素类型）：${phonemeType || '未声明'}`)

  const lexicon = normalized.find(file => file.path.toLowerCase() === 'lexicon.txt')
  if (phonemeType === 'pinyin' && !lexicon) throw new Error('Piper pinyin 模型缺少 lexicon.txt')
  const hasEspeakData = normalized.some(file => file.path.startsWith('espeak-ng-data/'))
  if (phonemeType === 'espeak' && !hasEspeakData) throw new Error('Piper espeak 模型缺少 espeak-ng-data 资源目录')
  const ruleFsts = findRuleFsts(paths)
  const firstFolder = files[0].relativePath.replace(/\\/g, '/').split('/')[0]
  const folderName = files[0].relativePath.includes('/') ? firstFolder : modelFile.name.replace(/\.onnx$/i, '')
  const safeId = toSafeOfflineModelId(folderName, 'imported-piper')

  return {
    id: safeId,
    name: folderName,
    kind: 'piper-vits',
    model: modelFile.path,
    tokens: tokens.path,
    config: config.path,
    lexicon: lexicon?.path,
    dataDir: hasEspeakData ? 'espeak-ng-data' : '',
    ruleFsts,
    sampleRate: Number(metadata.audio?.sample_rate) || undefined,
    files: [...new Set(paths)],
  }
}

export const BUILTIN_XIAO_YA: OfflineTTSModelManifest = {
  id: 'zh-CN-xiao-ya',
  name: '中文 · 小雅（Piper / Melo 数据集）',
  kind: 'piper-vits',
  model: 'zh_CN-xiao_ya-medium.onnx',
  tokens: 'tokens.txt',
  config: 'zh_CN-xiao_ya-medium.onnx.json',
  lexicon: 'lexicon.txt',
  dataDir: '',
  ruleFsts: 'phone.fst,date.fst,number.fst',
  sampleRate: 22050,
  installed: false,
}

export const BUILTIN_KOKORO: OfflineTTSModelManifest = {
  id: 'kokoro-82m-zh-en',
  name: 'Kokoro-82M · 中英（103 声音）',
  kind: 'kokoro',
  model: 'model.onnx',
  voices: 'voices.bin',
  tokens: 'tokens.txt',
  dataDir: 'espeak-ng-data',
  lexicon: 'lexicon-us-en.txt,lexicon-zh.txt',
  ruleFsts: 'date-zh.fst,number-zh.fst,phone-zh.fst',
  sampleRate: 24000,
  sid: 3,
  installed: false,
}

const KOKORO_SPEAKERS = ['af_maple', 'af_sol', 'bf_vale', 'zf_001', 'zf_002', 'zf_003', 'zf_004', 'zf_005', 'zf_006', 'zf_007', 'zf_008', 'zf_017', 'zf_018', 'zf_019', 'zf_021', 'zf_022', 'zf_023', 'zf_024', 'zf_026', 'zf_027', 'zf_028', 'zf_032', 'zf_036', 'zf_038', 'zf_039', 'zf_040', 'zf_042', 'zf_043', 'zf_044', 'zf_046', 'zf_047', 'zf_048', 'zf_049', 'zf_051', 'zf_059', 'zf_060', 'zf_067', 'zf_070', 'zf_071', 'zf_072', 'zf_073', 'zf_074', 'zf_075', 'zf_076', 'zf_077', 'zf_078', 'zf_079', 'zf_083', 'zf_084', 'zf_085', 'zf_086', 'zf_087', 'zf_088', 'zf_090', 'zf_092', 'zf_093', 'zf_094', 'zf_099', 'zm_009', 'zm_010', 'zm_011', 'zm_012', 'zm_013', 'zm_014', 'zm_015', 'zm_016', 'zm_020', 'zm_025', 'zm_029', 'zm_030', 'zm_031', 'zm_033', 'zm_034', 'zm_035', 'zm_037', 'zm_041', 'zm_045', 'zm_050', 'zm_052', 'zm_053', 'zm_054', 'zm_055', 'zm_056', 'zm_057', 'zm_058', 'zm_061', 'zm_062', 'zm_063', 'zm_064', 'zm_065', 'zm_066', 'zm_068', 'zm_069', 'zm_080', 'zm_081', 'zm_082', 'zm_089', 'zm_091', 'zm_095', 'zm_096', 'zm_097', 'zm_098', 'zm_100']

const KITTEN_SPEAKERS = ['expr-voice-2-m', 'expr-voice-2-f', 'expr-voice-3-m', 'expr-voice-3-f', 'expr-voice-4-m', 'expr-voice-4-f', 'expr-voice-5-m', 'expr-voice-5-f']

export const OFFLINE_MODEL_VOICES = (manifest: OfflineTTSModelManifest) => {
  if (manifest.kind === 'kokoro') {
    const speakers = manifest.speakers?.length ? manifest.speakers : KOKORO_SPEAKERS
    return speakers.map((speaker, sid) => ({
      name: `offline:${manifest.id}:${sid}`,
      displayName: `Kokoro · ${speaker}${sid < 2 ? ' · 美式英语女声' : sid === 2 ? ' · 英式英语女声' : sid < 58 ? ' · 中文女声' : ' · 中文男声'}`,
      locale: sid < 2 ? 'en-US' : sid === 2 ? 'en-GB' : 'zh-CN',
      isOffline: true,
    }))
  }
  if (manifest.kind === 'kitten') {
    const speakers = manifest.speakers?.length ? manifest.speakers : KITTEN_SPEAKERS
    return speakers.map((speaker, sid) => ({
      name: `offline:${manifest.id}:${sid}`,
      displayName: `Kitten · ${speaker}（${speaker.endsWith('-f') ? '女声' : '男声'}）`,
      locale: 'en-US',
      isOffline: true,
    }))
  }
  return [{
    name: `offline:${manifest.id}`,
    displayName: manifest.name,
    locale: manifest.kind === 'matcha' && /en/i.test(manifest.id) && !/zh/i.test(manifest.id) ? 'en-US' : 'zh-CN',
    isOffline: true,
  }]
}

export const offlineVoiceModel = (voice: string) => {
  const match = /^offline:([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})(?::(\d+))?$/.exec(voice)
  return match ? { modelId: match[1], sid: Number(match[2] ?? 0) } : null
}
