import type { Plugin } from 'siyuan'
import { getFile } from '@/api'
import { t } from '@/i18n'
import { removeManagedFileTransactionally, writeManagedFile } from '@/core/storage'
import { createRangeReader, isLocalDiskPath, pickLocalDictFiles, readLocalFileBytes } from './io'
import { ONLINE_DICTS, ONLINE_QUERIES, type DictCardData, type OnlineDict } from './online'

const DICT_PUBLIC_ROOT = '/public/siyuan-sireader/dictionaries'
const CONFIG_PATH = `${DICT_PUBLIC_ROOT}/config.json`

export type OfflineDictFileKey = 'ifo' | 'dz' | 'dict' | 'idx' | 'syn' | 'index' | 'mdx' | 'mdd' | 'css'
export interface OfflineDict {
  id: string
  name: string
  type: 'stardict' | 'dictd' | 'mdx'
  source?: 'public' | 'local'
  enabled: boolean
  files: Partial<Record<OfflineDictFileKey, string>>
}
export interface MdxEntryData { isMdx: true; word: string; html: string; css?: string; mdd?: any }
export type DictLookupResult = DictCardData | MdxEntryData | { isIframe: true; url: string }
interface DictConfig { dicts: OfflineDict[]; online?: { id: string; enabled: boolean }[] }

let plugin: Plugin | null = null
let onlineDicts: OnlineDict[] = [...ONLINE_DICTS]
const resultCache = new Map<string, DictLookupResult>()

const apiPath = (p = '') => (p.startsWith('/public/') ? p.replace('/public/', '/data/public/') : p)
const safePart = (s = 'dict') => s.replace(/[\\/:*?"<>|#%{}^~[\]`\s]+/g, '_').replace(/^_+|_+$/g, '') || 'dict'
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const readConfig = async (): Promise<DictConfig> => (await getFile(apiPath(CONFIG_PATH)).catch(() => null)) || { dicts: [] }
const writeConfig = (c: DictConfig) => writeManagedFile(new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' }), apiPath(CONFIG_PATH), 'config.json')

export const decodeDictText = (data: ArrayBuffer | Uint8Array) => {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  for (const [enc, fatal] of [['utf-8', true], ['gb18030', false], ['utf-8', false]] as const) {
    try { return new TextDecoder(enc, { fatal }).decode(bytes) } catch {}
  }
  return ''
}

const fileKeyOf = (name: string): OfflineDictFileKey | null => {
  const l = name.toLowerCase()
  if (l.endsWith('.dict.dz') || l.endsWith('.dz')) return 'dz'
  if (l.endsWith('.idx.gz')) return 'idx'
  if (l.endsWith('.syn.gz')) return 'syn'
  if (l.endsWith('.dict')) return 'dict'
  const ext = l.split('.').pop()
  return (['ifo', 'idx', 'syn', 'index', 'mdx', 'mdd', 'css'] as const).includes(ext as any) ? (ext as OfflineDictFileKey) : null
}
const stripExt = (n: string) => n.replace(/\.(ifo|idx\.gz|idx|syn\.gz|syn|index|dict|dict\.dz|dz|mdx|mdd|css)$/i, '')
const dictTypeOf = (files: Partial<Record<OfflineDictFileKey, any>>): OfflineDict['type'] =>
  files.mdx ? 'mdx' : files.index && !files.ifo && !files.idx ? 'dictd' : 'stardict'
const isValidGroup = (files: Partial<Record<OfflineDictFileKey, any>>) => {
  const t = dictTypeOf(files)
  return t === 'mdx' ? !!files.mdx : t === 'dictd' ? !!(files.index && files.dz) : !!(files.idx && files.dz)
}
const ifoBookName = (txt: string) => txt.match(/^bookname=(.+)$/m)?.[1]?.trim() || ''

const inflateChunk = async (data: Uint8Array): Promise<Uint8Array> => {
  const DS = (globalThis as any).DecompressionStream
  if (DS) {
    for (const fmt of ['deflate-raw', 'deflate']) {
      try {
        const s = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as BlobPart]).stream().pipeThrough(new DS(fmt))
        return new Uint8Array(await new Response(s).arrayBuffer())
      } catch {}
    }
  }
  const { Inflate } = await import('fflate')
  return new Promise((res, rej) => { const inf = new Inflate(c => res(c)); try { inf.push(data) } catch (e) { rej(e) } })
}

const gunzipFile = async (file: File) => {
  const DS = (globalThis as any).DecompressionStream
  if (!DS) return file
  const s = file.stream().pipeThrough(new DS('gzip'))
  return new File([await new Response(s).blob()], file.name.replace(/\.gz$/i, ''), { type: 'application/octet-stream' })
}

// ===== 轻量英文词形还原 + 简繁互转（显著提高离线词典命中率） =====
const IRREGULAR: Record<string, string> = {
  went: 'go', gone: 'go', did: 'do', done: 'do', was: 'be', were: 'be', been: 'be',
  had: 'have', has: 'have', said: 'say', made: 'make', took: 'take', taken: 'take',
  came: 'come', saw: 'see', seen: 'see', knew: 'know', known: 'know', got: 'get', gotten: 'get',
  gave: 'give', given: 'give', found: 'find', thought: 'think', told: 'tell', became: 'become',
  left: 'leave', felt: 'feel', brought: 'bring', began: 'begin', begun: 'begin', kept: 'keep',
  held: 'hold', wrote: 'write', written: 'write', stood: 'stand', heard: 'hear', meant: 'mean',
  met: 'meet', ran: 'run', paid: 'pay', sat: 'sit', spoke: 'speak', spoken: 'speak',
  led: 'lead', grew: 'grow', grown: 'grow', lost: 'lose', fell: 'fall', fallen: 'fall',
  sent: 'send', built: 'build', understood: 'understand', drew: 'draw', drawn: 'draw',
  broke: 'break', broken: 'break', spent: 'spend', drove: 'drive', driven: 'drive',
  bought: 'buy', wore: 'wear', worn: 'wear', chose: 'choose', chosen: 'choose',
  taught: 'teach', caught: 'catch', fought: 'fight', sought: 'seek', sold: 'sell',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', children: 'child',
  men: 'man', women: 'woman', people: 'person', mice: 'mouse', teeth: 'tooth', feet: 'foot',
}
const ZH_PAIRS = '学學 汉漢 语語 词詞 书書 读讀 说說 话話 国國 号號 见見 听聽 写寫 体體 后後 发發 复復 台臺 万萬 与與 专專 业業 东東 严嚴 个個 为為 举舉 义義 乐樂 习習 乡鄉 买買 乱亂 争爭 云雲 亚亞 产產 亲親 亿億 仅僅 从從 仓倉 仪儀 们們 众眾 优優 会會 传傳 伤傷 伦倫 侧側 侨僑 俭儉 债債 倾傾 偿償 储儲 儿兒 党黨 兰蘭 关關 兴興 养養 内內 军軍 农農 冲沖 决決 况況 冻凍 净淨 准準 几幾 凤鳳 凭憑 凯凱 击擊 划劃 刘劉 则則 刚剛 创創 删刪 别別 剂劑 剑劍 剧劇 劝勸 办辦 务務 动動 励勵 劳勞 势勢 区區 医醫 华華 协協 单單 卖賣 卫衛 厂廠 厅廳 历歷 压壓 厌厭 县縣 参參 双雙 变變 叶葉 吗嗎 启啟 吴吳 员員 咏詠 响響 哑啞 哗嘩 唤喚 啸嘯 喷噴 噜嚕 团團 园園 围圍 图圖 圆圓 圣聖 场場 坏壞 块塊 坚堅 坛壇 坝壩 坟墳 坠墜 垄壟 垒壘 垦墾 垫墊 墙牆 壮壯 声聲 壳殼 备備 头頭 夹夾 夺奪 奋奮 奖獎 奥奧 妆妝 妇婦 妈媽 娇嬌 娱娛 婴嬰 婵嬋 孙孫 宁寧 宝寶 实實 宠寵 审審 宪憲 宫宮 宽寬 宾賓 寝寢 对對 寻尋 导導 寿壽 将將 尔爾 尘塵 尝嘗 尽盡 层層 属屬 岁歲 岛島 岭嶺 巩鞏 币幣 帅帥 师師 帐帳 帘簾 带帶 帮幫 干幹 并並 广廣 庄莊 庆慶 庐廬 库庫 应應 庙廟 庞龐 废廢 开開 异異 弃棄 张張 弥彌 弯彎 弹彈 强強 归歸 当當 录錄 径徑 忆憶 忧憂 怀懷 态態 怜憐 总總 恋戀 恳懇 恶惡 恼惱 惊驚 惧懼 惨慘 惩懲 惯慣 愤憤 愿願 懒懶 戏戲 战戰 户戶 扑撲 执執 扩擴 扫掃 扬揚 扰擾 抚撫 抛拋 抢搶 护護 报報 担擔 拟擬 拢攏 拣揀 拥擁 拦攔 拧擰 拨撥 择擇 挂掛 挚摯 挠撓 挡擋 挣掙 挤擠 挥揮 捞撈 损損 捡撿 换換 捣搗 据據 掳擄 掷擲 掺摻 揽攬 搀攙 搁擱 搂摟 搅攪 携攜 摄攝 摆擺 摇搖 摊攤 撑撐 攒攢 敌敵 敛斂 数數 断斷 无無 旧舊 时時 旷曠 昼晝 显顯 晒曬 晓曉 晕暈 暂暫 术術 机機 杀殺 杂雜 权權 条條 来來 杨楊 杰傑 极極 构構 枢樞 枣棗 枪槍 枫楓 柜櫃 树樹 样樣 桥橋 桦樺 档檔 梦夢 检檢 楼樓 榄欖 横橫 樱櫻 欢歡 欧歐 残殘 殡殯 毁毀 毕畢 毙斃 气氣 汇匯 汤湯 沟溝 没沒 沪滬 泪淚 泷瀧 泸瀘 泻瀉 泼潑 泽澤 洁潔 洒灑 浅淺 浆漿 浇澆 浊濁 测測 济濟 浑渾 浓濃 涛濤 涝澇 涟漣 涡渦 涣渙 涤滌 润潤 涧澗 涨漲 涩澀 渊淵 渔漁 渗滲 温溫 湾灣 湿濕 溃潰 溅濺 滚滾 滞滯 满滿 滤濾 滥濫 滦灤 滨濱 滩灘 潇瀟 潜潛 澜瀾 灭滅 灯燈 灵靈 灾災 灿燦 炉爐 炖燉 点點 炼煉 烁爍 烂爛 烛燭 烟煙 烦煩 烧燒 烫燙 热熱 爱愛 爷爺 牵牽 状狀 犹猶 独獨 狭狹 狮獅 猎獵 猪豬 猫貓 献獻 现現 环環 画畫 疗療 疮瘡 疯瘋 痈癰 瘫癱 癣癬 皱皺 盏盞 盐鹽 监監 盖蓋 盘盤 着著 睁睜 矿礦 码碼 砖磚 确確 礼禮 祸禍 禄祿 禅禪 离離 种種 积積 称稱 稳穩 穷窮 窃竊 窍竅 窑窯 窜竄 窝窩 窥窺 笔筆 笺箋 笼籠 筹籌 签簽 简簡 篮籃 篱籬 类類 粮糧 紧緊 红紅 约約 级級 纪紀 纯純 纱紗 纲綱 纳納 纵縱 纷紛 纸紙 纹紋 线線 练練 组組 细細 织織 终終 经經 绑綁 结結 绕繞 绘繪 给給 络絡 绝絕 统統 继繼 绩績 绪緒 续續 绳繩 维維 绵綿 综綜 绿綠 缀綴 缅緬 缆纜 缉緝 缓緩 缔締 缕縷 编編 缘緣 缚縛 缝縫 缠纏 缩縮 缴繳 网網 罗羅 罚罰 罢罷 耻恥 聂聶 聋聾 职職 联聯 聪聰 肃肅 肠腸 肤膚 肾腎 肿腫 胀脹 胁脅 胆膽 胜勝 胶膠 脉脈 脏髒 脑腦 脚腳 脱脫 脸臉 腊臘 腾騰 舆輿 舰艦 舱艙 艰艱 艳艷 艺藝 节節 芜蕪 芦蘆 苏蘇 苹蘋 范範 荐薦 荡蕩 荣榮 药藥 莲蓮 获獲 营營 萧蕭 萨薩 葱蔥 蒋蔣 蓝藍 蕴蘊 虏虜 虑慮 虚虛 虫蟲 虽雖 虾蝦 蚁蟻 蚂螞 蚕蠶 蛮蠻 蝉蟬 补補 表錶 衬襯 袜襪 袭襲 装裝 裤褲 观觀 规規 视視 览覽 觉覺 誉譽 认認 计計 订訂 讥譏 讨討 让讓 训訓 议議 讯訊 记記 讲講 讳諱 讶訝 许許 论論 讼訟 设設 访訪 证證 识識 诈詐 诉訴 诊診 诏詔 译譯 试試 诗詩 诚誠 诛誅 诞誕 诡詭 询詢 该該 详詳 诬誣 误誤 诱誘 诲誨 请請 诸諸 诺諾 课課 谁誰 调調 谈談 谊誼 谋謀 谎謊 谐諧 谓謂 谕諭 谗讒 谚諺 谜謎 谢謝 谣謠 谦謙 谨謹 谱譜 谴譴 谷穀 贝貝 负負 财財 责責 贤賢 败敗 账賬 货貨 质質 贩販 贪貪 贫貧 购購 贮貯 贯貫 贱賤 贴貼 贵貴 贷貸 贸貿 费費 贺賀 贼賊 贾賈 贿賄 资資 赋賦 赌賭 赏賞 赐賜 赔賠 赖賴 赚賺 赛賽 赞贊 赠贈 赢贏 赵趙 赶趕 趋趨 跃躍 践踐 踪蹤 车車 轨軌 轩軒 转轉 轮輪 软軟 轰轟 轴軸 轻輕 载載 轿轎 较較 辅輔 辆輛 辈輩 辉輝 辑輯 输輸 辞辭 边邊 辽遼 达達 迁遷 过過 迈邁 运運 还還 这這 进進 远遠 违違 连連 迟遲 适適 选選 递遞 遗遺 遥遙 邻鄰 郁鬱 郑鄭 酝醞 酱醬 释釋 里裏 针針 钉釘 钓釣 钙鈣 钝鈍 钞鈔 钟鐘 钢鋼 钥鑰 钦欽 钧鈞 钩鉤 钮鈕 钱錢 钻鑽 铁鐵 铃鈴 铅鉛 铆鉚 铜銅 铝鋁 铠鎧 铲鏟 银銀 铸鑄 铺鋪 链鏈 销銷 锁鎖 锅鍋 锋鋒 锐銳 错錯 锚錨 锡錫 锣鑼 锤錘 锦錦 键鍵 锯鋸 锻鍛 镜鏡 长長 门門 闪閃 闭閉 问問 闯闖 闲閒 间間 闷悶 闸閘 闹鬧 闻聞 阅閱 阔闊 队隊 阳陽 阴陰 阵陣 阶階 际際 陆陸 陈陳 陕陝 险險 随隨 隐隱 难難 雾霧 静靜 面麵 顶頂 项項 顺順 须須 顾顧 顿頓 预預 领領 颇頗 颗顆 题題 颜顏 额額 颠顛 风風 飘飄 飞飛 饭飯 饮飲 饰飾 饱飽 饲飼 馆館 马馬 驱驅 驳駁 驴驢 驶駛 驻駐 驼駝 驾駕 骂罵 骄驕 验驗 骑騎 骗騙 骚騷 鱼魚 鲁魯 鲜鮮 鸟鳥 鸡雞 鸣鳴 鸭鴨 鹅鵝 鹏鵬 麦麥 黄黃 齐齊 齿齒 龙龍 龟龜'.split(' ')
const S2T = new Map(ZH_PAIRS.map(p => [p[0], p[1]]))
const T2S = new Map(ZH_PAIRS.map(p => [p[1], p[0]]))
const mapZh = (w: string, m: Map<string, string>) => Array.from(w).map(c => m.get(c) || c).join('')

export function expandLookupCandidates(word: string): string[] {
  const clean = word.trim()
  if (!clean) return []
  const out = new Set<string>([clean])
  const low = clean.toLowerCase()
  if (low !== clean) out.add(low)
  if (/^[a-z]+$/.test(low)) {
    if (IRREGULAR[low]) out.add(IRREGULAR[low])
    if (low.endsWith('ies') && low.length > 4) out.add(low.slice(0, -3) + 'y')
    if (low.endsWith('es') && low.length > 3) out.add(low.slice(0, -2))
    if (low.endsWith('s') && low.length > 2) out.add(low.slice(0, -1))
    if (low.endsWith('ied') && low.length > 4) out.add(low.slice(0, -3) + 'y')
    if (low.endsWith('ed') && low.length > 3) {
      const stem = low.slice(0, -2)
      out.add(stem); out.add(stem + 'e')
      if (stem.length > 2 && stem.at(-1) === stem.at(-2)) out.add(stem.slice(0, -1))
    }
    if (low.endsWith('ing') && low.length > 4) {
      const stem = low.slice(0, -3)
      out.add(stem); out.add(stem + 'e')
      if (stem.length > 2 && stem.at(-1) === stem.at(-2)) out.add(stem.slice(0, -1))
    }
    if (low.endsWith('er') && low.length > 3) out.add(low.slice(0, -2))
    if (low.endsWith('est') && low.length > 4) out.add(low.slice(0, -3))
  } else {
    out.add(mapZh(clean, S2T))
    out.add(mapZh(clean, T2S))
  }
  return Array.from(out).filter(Boolean)
}

function parseOfflineEntry(r: any): DictCardData {
  const data = Array.isArray(r.data) ? r.data : [[r.data[0], r.data[1]]]
  let phonetic = '', rank = '', freq = ''
  const meanings: { pos: string; text: string }[] = [], extras: { label: string; text: string }[] = [], defs: string[] = []
  for (const [type, d] of data) {
    const text = decodeDictText(d).trim()
    if (!text) continue
    if (type === 'm') {
      let structured = false
      for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
        if (line.startsWith('*[')) { phonetic = line.match(/^\*\[([^\]]+)\]/)?.[1] || phonetic; structured = true }
        else if (/^\([\d-]+\/\d+\)$/.test(line)) { const m = line.match(/\((\d+)\/(\d+)\)/); if (m) { rank = m[1]; freq = m[2]; structured = true } }
        else if (/^[a-z]{1,4}\.\s/.test(line)) { const m = line.match(/^([a-z]{1,4})\.\s+(.+)/); if (m) { meanings.push({ pos: m[1], text: m[2] }); structured = true } }
        else if (line.startsWith('[') && line.includes(']')) { const m = line.match(/^\[([^\]]+)\]\s*(.+)/); if (m) { extras.push({ label: m[1], text: m[2] }); structured = true } }
      }
      if (!structured) defs.push(`<pre class="sr-dict-raw">${esc(text)}</pre>`)
    } else {
      defs.push(`<div class="sr-dict-${type === 'h' || type === 'x' ? 'html' : 'plain'}">${type === 'h' || type === 'x' ? text : esc(text)}</div>`)
    }
  }
  return {
    word: r.word, phonetic,
    badges: [rank && rank !== '-' ? { text: `rank ${rank}`, accent: true } : null, freq ? { text: `freq ${freq}` } : null].filter(Boolean) as any,
    meanings, extras, defs,
  }
}

// ===== 通用分组器（支持上传 FileList 与桌面端本地路径 string[]） =====
function groupDictEntries<T>(items: T[], pathOf: (x: T) => string) {
  const groups = new Map<string, Partial<Record<OfflineDictFileKey, T>>>()
  const dirMdx = new Map<string, string>()
  const splitDir = (p: string) => {
    const norm = p.replace(/\\/g, '/')
    const i = norm.lastIndexOf('/')
    return { dir: i >= 0 ? norm.slice(0, i) : '', name: i >= 0 ? norm.slice(i + 1) : norm }
  }
  items.forEach(item => {
    const { dir, name } = splitDir(pathOf(item))
    if (fileKeyOf(name) !== 'mdx') return
    const gk = dir ? `${dir}/${stripExt(name)}` : stripExt(name)
    dirMdx.set(dir, dirMdx.has(dir) ? '' : gk)
  })
  items.forEach(item => {
    const { dir, name } = splitDir(pathOf(item))
    const k = fileKeyOf(name)
    if (!k) return
    const gk = (k === 'css' || k === 'mdd') && dirMdx.get(dir) ? dirMdx.get(dir)! : (dir ? `${dir}/${stripExt(name)}` : stripExt(name))
    if (!groups.has(gk)) groups.set(gk, {})
    groups.get(gk)![k] = item
  })
  return groups
}

// ===== 离线词典管理器 =====
class OfflineDictManager {
  private dicts: OfflineDict[] = []
  private loaded = new Map<string, any>()
  private loading = new Map<string, Promise<void>>()
  private initialized = false

  async init(p: Plugin, prefetched?: DictConfig) {
    if (this.initialized) return
    plugin = p
    this.initialized = true
    const cfg = prefetched || (await readConfig().catch(() => ({ dicts: [] })))
    if (cfg.dicts?.length) {
      this.dicts = cfg.dicts.map(d => ({ id: d.id, name: d.name, type: d.type as any, source: d.source, enabled: d.enabled, files: d.files || {} }))
    }
  }

  private async fetchFile(path: string): Promise<File> {
    if (isLocalDiskPath(path)) {
      const bytes = await readLocalFileBytes(path)
      const file = new File([bytes.slice(0)], path.split(/[\\/]/).pop() || 'file')
      return /\.(idx|syn)\.gz$/i.test(path) ? await gunzipFile(file) : file
    }
    const res = path.startsWith('/public/')
      ? await fetch(path)
      : await fetch('/api/file/getFile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) })
    if (!res.ok) throw new Error('File not found')
    const file = new File([await res.blob()], path.split('/').pop() || 'file')
    return /\.(idx|syn)\.gz$/i.test(path) ? await gunzipFile(file) : file
  }

  private async readTextFile(path: string): Promise<string> {
    try {
      if (isLocalDiskPath(path)) return decodeDictText(await readLocalFileBytes(path))
      const res = await fetch(path)
      return res.ok ? await res.text() : ''
    } catch { return '' }
  }

  private loadDict(cfg: OfflineDict): Promise<void> {
    if (this.loaded.has(cfg.id)) return Promise.resolve()
    const inflight = this.loading.get(cfg.id)
    if (inflight) return inflight
    const task = (async () => {
      if (cfg.type === 'mdx' && cfg.files.mdx) {
        const { MdictReader } = await import('./mdx')
        const mdx = new MdictReader(createRangeReader(cfg.files.mdx), false)
        await mdx.init()
        const mdd = cfg.files.mdd ? new MdictReader(createRangeReader(cfg.files.mdd), true) : null
        const css = cfg.files.css ? await this.readTextFile(cfg.files.css) : ''
        this.loaded.set(cfg.id, { isMdx: true, mdx, mdd, css })
        if (mdx.title && mdx.title !== cfg.name) { cfg.name = mdx.title; void this.saveConfig() }
        return
      }
      const mod = await import('foliate-js/dict.js')
      const inst = cfg.type === 'stardict' ? new mod.StarDict() : new mod.DictdDict()
      await Promise.all(([['ifo', 'loadIfo'], ['idx', 'loadIdx'], ['syn', 'loadSyn'], ['index', 'loadIndex']] as const)
        .map(async ([k, m]) => cfg.files[k] && inst[m](await this.fetchFile(cfg.files[k]!))))
      if (cfg.files.dz) await inst.loadDict(await this.fetchFile(cfg.files.dz), inflateChunk)
      this.loaded.set(cfg.id, inst)
    })().finally(() => this.loading.delete(cfg.id))
    this.loading.set(cfg.id, task)
    return task
  }

  private async lookupOne(dict: OfflineDict, word: string): Promise<DictCardData | MdxEntryData | null> {
    await this.loadDict(dict)
    const inst = this.loaded.get(dict.id)
    if (!inst) return null
    const cands = expandLookupCandidates(word)
    if (inst.isMdx) {
      for (const cand of cands) {
        const html = await inst.mdx.lookup(cand)
        if (html) return { isMdx: true, word: cand, html, css: inst.css, mdd: inst.mdd }
      }
      return null
    }
    for (const cand of cands) {
      const found = await inst.lookup(cand)
      if (!found?.length) continue
      for (const r of found) if (Array.isArray(r.data)) for (const item of r.data) if (item[1] instanceof Promise) item[1] = await item[1]
      return parseOfflineEntry(found[0])
    }
    return null
  }

  async lookup(word: string) {
    for (const d of this.dicts.filter(x => x.enabled)) {
      try { const r = await this.lookupOne(d, word); if (r) return r } catch {}
    }
    return null
  }
  lookupById = async (id: string, word: string) => {
    const d = this.dicts.find(x => x.id === id && x.enabled)
    return d ? await this.lookupOne(d, word) : null
  }

  /** 前缀词头联想（来自已启用的 MDX 离线词典） */
  async suggest(prefix: string, limit = 8): Promise<string[]> {
    const out = new Set<string>()
    for (const d of this.dicts.filter(x => x.enabled && x.type === 'mdx')) {
      try {
        await this.loadDict(d)
        const inst = this.loaded.get(d.id)
        if (!inst?.isMdx) continue
        for (const w of await inst.mdx.suggest(prefix, limit)) {
          out.add(w)
          if (out.size >= limit) return Array.from(out)
        }
      } catch {}
    }
    return Array.from(out)
  }

  getDicts = () => this.dicts
  async sortDicts(order: string[]) {
    const map = new Map(this.dicts.map(d => [d.id, d]))
    this.dicts = order.map(id => map.get(id)).filter(Boolean) as OfflineDict[]
    await this.saveConfig()
  }
  async toggleDict(id: string) {
    const d = this.dicts.find(x => x.id === id)
    if (d) { d.enabled = !d.enabled; await this.saveConfig() }
  }
  async removeDict(id: string) {
    const idx = this.dicts.findIndex(d => d.id === id)
    if (idx < 0) return
    const removed = this.dicts[idx]
    this.dicts.splice(idx, 1)
    this.loaded.delete(id)
    resultCache.clear()
    await this.saveConfig()
    if (removed.source !== 'local') await removeManagedFileTransactionally(apiPath(`${DICT_PUBLIC_ROOT}/${id}`)).catch(() => {})
  }

  /** 上传导入（全平台通用：文件存入思源 /public/） */
  async addDict(files: FileList) {
    if (!plugin || !files.length) return
    const groups = groupDictEntries(Array.from(files), f => ((f as any).webkitRelativePath || f.name))
    let added = 0
    for (const [gk, group] of groups) {
      if (!isValidGroup(group)) continue
      const id = `dict_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`, baseDir = `${DICT_PUBLIC_ROOT}/${id}`, saved: OfflineDict['files'] = {}
      for (const [k, f] of Object.entries(group)) {
        if (!f) continue
        const p = `${baseDir}/${safePart(f.name)}`
        await writeManagedFile(f, apiPath(p), f.name)
        saved[k as OfflineDictFileKey] = p
      }
      const ifoName = group.ifo ? ifoBookName(decodeDictText(await group.ifo.arrayBuffer().catch(() => new ArrayBuffer(0)))) : ''
      const name = ifoName || gk.split('/').filter(Boolean).pop() || stripExt(Object.values(group)[0]?.name || 'dict')
      this.dicts.push({ id, name, type: dictTypeOf(group), source: 'public', enabled: true, files: saved })
      added++
    }
    if (!added) throw new Error('No complete dictionary group found')
    resultCache.clear()
    await this.saveConfig()
  }

  /** 桌面端本地路径直连挂载（零复制、零上传、不占思源同步目录） */
  async addLocalDict(paths?: string[]): Promise<number> {
    if (!plugin) return 0
    const list = paths?.length ? paths : await pickLocalDictFiles()
    if (!list.length) return 0
    const groups = groupDictEntries(list, p => p)
    let added = 0
    for (const [gk, group] of groups) {
      if (!isValidGroup(group)) continue
      const id = `dict_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
      const ifoName = group.ifo ? ifoBookName(await this.readTextFile(group.ifo)) : ''
      const name = ifoName || gk.split('/').filter(Boolean).pop() || stripExt(Object.values(group)[0]?.split(/[\\/]/).pop() || 'dict')
      this.dicts.push({ id, name, type: dictTypeOf(group), source: 'local', enabled: true, files: { ...group } })
      added++
    }
    if (!added) throw new Error('No complete dictionary group found')
    resultCache.clear()
    await this.saveConfig()
    return added
  }

  private async saveConfig() {
    if (!plugin) return
    const c = await readConfig()
    c.dicts = this.dicts.map(({ id, name, type, source, enabled, files }) => ({ id, name, type, source, enabled, files }))
    await writeConfig(c)
  }
}

export const offlineDictManager = new OfflineDictManager()

// ===== 在线词典管理器 =====
class OnlineDictManager {
  async init(p: Plugin, prefetched?: DictConfig) {
    plugin = p
    const cfg = prefetched || (await readConfig().catch(() => ({ dicts: [] })))
    cfg.online?.forEach(o => { const d = onlineDicts.find(x => x.id === o.id); if (d) d.enabled = o.enabled })
  }
  getDicts = () => onlineDicts
  async sortDicts(order: string[]) {
    const map = new Map(onlineDicts.map(d => [d.id, d]))
    onlineDicts = order.map(id => map.get(id)).filter(Boolean) as OnlineDict[]
    await this.saveConfig()
  }
  async toggleDict(id: string) {
    const d = onlineDicts.find(x => x.id === id)
    if (d) { d.enabled = !d.enabled; await this.saveConfig() }
  }
  private async saveConfig() {
    if (!plugin) return
    const c = await readConfig()
    c.online = onlineDicts.map(({ id, enabled }) => ({ id, enabled }))
    await writeConfig(c).catch(() => {})
  }
}

export const onlineDictManager = new OnlineDictManager()

export function initDictModule(p: Plugin) {
  plugin = p
  void readConfig().catch(() => ({ dicts: [] as OfflineDict[] })).then(cfg => Promise.all([offlineDictManager.init(p, cfg), onlineDictManager.init(p, cfg)]))
}

export interface DictTabMeta { id: string; name: string; icon: string; offline: boolean; local?: boolean; iframeUrl?: string }

export function getActiveDictTabs(): DictTabMeta[] {
  const off = offlineDictManager.getDicts().filter(d => d.enabled).map(d => ({
    id: `offline:${d.id}`, name: d.name, icon: d.source === 'local' ? '#lucide-hard-drive' : '#iconDatabase', offline: true, local: d.source === 'local',
  }))
  const on = onlineDicts.filter(d => d.enabled).map(d => ({
    id: d.id, name: d.name, icon: d.icon, offline: false, iframeUrl: d.url,
  }))
  return [...off, ...on]
}

/** 统一查词调度（带 60 条会话 LRU 缓存与会员权限校验） */
export async function queryDictById(dictId: string, word: string): Promise<{ status: 'ok' | 'empty' | 'gated' | 'error'; data?: DictLookupResult; message?: string }> {
  const clean = word.trim()
  if (!clean) return { status: 'empty' }
  const { LicenseManager } = await import('@/core/license')
  const license = await LicenseManager.getLicense()
  const offlineId = dictId.startsWith('offline:') ? dictId.slice(8) : ''
  if (offlineId && !LicenseManager.can('dict-offline', license)) return { status: 'gated', message: t('dictOfflineGated', '离线词典需要体验会员') }
  if (!offlineId && !['youdao', 'bing'].includes(dictId) && !LicenseManager.can('dict-advanced', license)) {
    return { status: 'gated', message: t('dictAdvancedGated', '高级词典需要体验会员 · 免费版可用：有道、必应') }
  }
  const online = onlineDicts.find(d => d.id === dictId)
  if (online?.url) return { status: 'ok', data: { isIframe: true, url: online.url.replace('{{word}}', encodeURIComponent(clean)) } }

  const key = `${dictId}::${clean.toLowerCase()}`
  const cached = resultCache.get(key)
  if (cached) return { status: 'ok', data: cached }
  try {
    const data = offlineId
      ? await offlineDictManager.lookupById(offlineId, clean)
      : await ONLINE_QUERIES[dictId]?.(clean) ?? null
    if (data) {
      if (resultCache.size >= 300) resultCache.delete(resultCache.keys().next().value!)
      resultCache.set(key, data)
      return { status: 'ok', data }
    }
    return { status: 'empty' }
  } catch (e) {
    return { status: 'error', message: (e as Error)?.message || String(e) }
  }
}

export interface HoverLookupResult {
  dictId: string
  dictName: string
  status: 'ok' | 'empty' | 'gated' | 'error'
  data?: DictLookupResult
  message?: string
}

/** 轻量悬停取词调度：优先用户设置的默认词典，其次本地离线词典与首个结构化在线词典（跳过 iframe 网页词典） */
export async function lookupHoverDict(word: string): Promise<HoverLookupResult> {
  const clean = word.trim()
  if (!clean) return { dictId: '', dictName: '', status: 'empty' }
  const tabs = getActiveDictTabs().filter(t => !t.iframeUrl)
  if (!tabs.length) {
    const res = await queryDictById('youdao', clean)
    return { dictId: 'youdao', dictName: t('dictYoudao', '有道'), ...res }
  }
  const preferred = (window as any).__sireader_settings?.translation?.defaultDict
  const ordered = preferred && preferred !== 'auto'
    ? [...tabs.filter(t => t.id === preferred), ...tabs.filter(t => t.id !== preferred)]
    : tabs
  let fallback: HoverLookupResult | null = null
  for (const tab of ordered) {
    const res = await queryDictById(tab.id, clean)
    if (res.status === 'ok' && res.data) {
      return { dictId: tab.id, dictName: tab.name, ...res }
    }
    if (!fallback && res.status !== 'gated') {
      fallback = { dictId: tab.id, dictName: tab.name, ...res }
    }
  }
  return fallback || { dictId: ordered[0].id, dictName: ordered[0].name, status: 'empty' }
}

export const DICT_POS_COLOR: Record<string, string> = {
  n: '#2563eb', noun: '#2563eb', v: '#059669', verb: '#059669', vt: '#047857', vi: '#0d9488',
  a: '#d97706', adj: '#d97706', ad: '#ea580c', adv: '#ea580c', prep: '#7c3aed', conj: '#9333ea',
  pron: '#db2777', int: '#dc2626', art: '#4f46e5',
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
}
const mdxHosts = new WeakMap<HTMLElement, string>()

/** 共享 MDX Shadow DOM 挂载器（DictModal 与 HoverDictCard 共用） */
export function mountMdxEntry(
  el: HTMLElement | null,
  entry: MdxEntryData,
  opts: { baseCss: string; blobUrls: string[]; onEntry?: (word: string) => void; loadImages?: boolean },
) {
  if (!el) return
  const sig = `${entry.word}::${entry.html.length}`
  if (mdxHosts.get(el) === sig) return
  mdxHosts.set(el, sig)
  const shadow = el.shadowRoot || el.attachShadow({ mode: 'open' })
  shadow.innerHTML = `<style>${opts.baseCss}</style>${entry.css ? `<style>${entry.css}</style>` : ''}<div class="mdx-entry">${entry.html}</div>`
  shadow.querySelectorAll('link[rel="stylesheet"][href]').forEach(link => {
    const href = link.getAttribute('href') || ''
    link.remove()
    if (!href || /^(https?:|data:|blob:)/i.test(href) || !entry.mdd) return
    void entry.mdd.lookupResource(href).then((b: Uint8Array | null) => {
      if (!b) return
      const s = document.createElement('style')
      s.textContent = decodeDictText(b)
      shadow.insertBefore(s, shadow.lastElementChild)
    }).catch(() => {})
  })
  if (opts.loadImages && entry.mdd) {
    shadow.querySelectorAll('img[src]').forEach(img => {
      const src = img.getAttribute('src') || ''
      if (!src || /^(https?:|data:|blob:)/i.test(src)) return
      void entry.mdd.lookupResource(src).then((b: Uint8Array | null) => {
        if (!b) return
        const u = URL.createObjectURL(new Blob([b.slice(0)], { type: MIME_BY_EXT[src.toLowerCase().split('.').pop() || ''] || 'application/octet-stream' }))
        opts.blobUrls.push(u)
        img.setAttribute('src', u)
      }).catch(() => {})
    })
  }
  if (!(shadow as any).__bound) {
    ;(shadow as any).__bound = true
    shadow.addEventListener('click', async e => {
      const href = ((e.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null)?.getAttribute('href') || ''
      if (href.startsWith('entry://')) {
        e.preventDefault()
        const target = decodeURIComponent(href.slice(8).split('#')[0]).trim()
        if (target) opts.onEntry?.(target)
      } else if (href.startsWith('sound://') && entry.mdd) {
        e.preventDefault()
        const key = decodeURIComponent(href.slice(8))
        const b = await entry.mdd.lookupResource(key).catch(() => null)
        if (b) {
          const u = URL.createObjectURL(new Blob([b.slice(0)], { type: MIME_BY_EXT[key.toLowerCase().split('.').pop() || ''] || 'audio/mpeg' }))
          opts.blobUrls.push(u)
          void new Audio(u).play().catch(() => {})
        }
      }
    })
  }
}
