// 统一字节范围读取层：思源 HTTP Range（全平台）+ 桌面端 Electron 本地磁盘直连（零复制不占同步）

export type RangeReader = (start: number, length: number) => Promise<Uint8Array>

const getNodeRequire = (): ((id: string) => any) | null => {
  try {
    const req = (window as any).require || (globalThis as any).require
    return typeof req === 'function' ? req : null
  } catch { return null }
}

/** 是否支持桌面端本地磁盘直连（Electron 环境） */
export const isDesktopFsAvailable = (): boolean => {
  const req = getNodeRequire()
  if (!req) return false
  try { return !!req('fs')?.promises?.open } catch { return false }
}

/** 桌面端原生文件选择对话框（仅返回本地磁盘路径，不复制文件） */
export async function pickLocalDictFiles(): Promise<string[]> {
  const req = getNodeRequire()
  if (!req) return []
  try {
    const electron = req('electron')
    const dialog = electron?.remote?.dialog || req('@electron/remote')?.dialog
    if (!dialog?.showOpenDialog) return []
    const res = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Dictionary', extensions: ['mdx', 'mdd', 'css', 'ifo', 'idx', 'dz', 'dict', 'syn', 'index'] }],
    })
    return res?.canceled ? [] : (res?.filePaths || [])
  } catch { return [] }
}

/** 桌面端本地文件按偏移随机读取（零复制、不占思源 data 目录） */
export function createLocalFsReader(filePath: string): RangeReader {
  let fhPromise: Promise<any> | null = null
  const getHandle = () => {
    if (!fhPromise) {
      const fs = getNodeRequire()?.('fs')?.promises
      if (!fs) return Promise.reject(new Error('Desktop fs unavailable'))
      fhPromise = fs.open(filePath, 'r').catch((e: any) => { fhPromise = null; throw e })
    }
    return fhPromise
  }
  return async (start: number, length: number) => {
    if (length <= 0) return new Uint8Array(0)
    const fh = await getHandle()
    const buf = new Uint8Array(length)
    const { bytesRead } = await fh.read(buf, 0, length, start)
    return bytesRead < length ? buf.subarray(0, bytesRead) : buf
  }
}

/** 读取桌面端本地小文件（如 .css / .ifo / .idx） */
export async function readLocalFileBytes(filePath: string): Promise<Uint8Array> {
  const fs = getNodeRequire()?.('fs')?.promises
  if (!fs) throw new Error('Desktop fs unavailable')
  const buf = await fs.readFile(filePath)
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

/** 基于 HTTP Range 的按块读取器；若服务端返回 200 全量则自动降级缓存切片 */
export function createHttpRangeReader(url: string): RangeReader {
  let fullCache: Promise<Uint8Array> | null = null
  return async (start: number, length: number) => {
    if (length <= 0) return new Uint8Array(0)
    if (fullCache) return (await fullCache).subarray(start, start + length)
    const res = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` } })
    if (!res.ok) throw new Error(`HTTP ${res.status} reading ${url}`)
    if (res.status === 206) return new Uint8Array(await res.arrayBuffer())
    fullCache = res.arrayBuffer().then(b => new Uint8Array(b))
    return (await fullCache).subarray(start, start + length)
  }
}

export const isLocalDiskPath = (p: string) => /^[a-zA-Z]:[\\/]|^\/(?!public\/|data\/)/.test(p)
export const createRangeReader = (path: string): RangeReader =>
  isLocalDiskPath(path) && isDesktopFsAvailable() ? createLocalFsReader(path) : createHttpRangeReader(path)
