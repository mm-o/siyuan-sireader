import { isAndroidVoice } from '@/services/AndroidTTS'

/**
 * 手机系统语音的选择只存本机：`settings.json` 会随思源同步到其他设备，
 * 一旦把本机朗读桥的音色写进去，别的设备每句都会去连不存在的 127.0.0.1 端口。
 */
const STORAGE_KEY = 'sireader:androidVoice'

export const getAndroidVoicePref = (): string => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) || ''
    return isAndroidVoice(saved) ? saved : ''
  } catch {
    return ''
  }
}

export const setAndroidVoicePref = (name?: string) => {
  try {
    if (isAndroidVoice(name)) localStorage.setItem(STORAGE_KEY, name as string)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* 隐私模式下 localStorage 可能不可写，忽略即可 */
  }
}

/** 旧版本把音色写进了同步配置；首次在本机连上朗读桥时迁移到本机并清掉同步字段 */
export const migrateAndroidVoicePref = (syncedVoice?: string): boolean => {
  if (getAndroidVoicePref()) return false
  if (!isAndroidVoice(syncedVoice)) return false
  setAndroidVoicePref(syncedVoice)
  return true
}
