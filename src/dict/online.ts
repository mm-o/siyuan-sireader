import { forwardProxy } from '@/api'
import { t } from '@/i18n'

export interface OnlineDict { id: string; name: string; icon: string; enabled: boolean; url?: string; desc?: string }
export interface DictCardData {
  word: string
  phonetic?: string
  phonetics?: { text: string; audio?: string }[]
  badges?: { text: string; accent?: boolean }[]
  meanings?: { pos: string; text: string }[]
  defs?: string[]
  examples?: { en: string; zh: string }[]
  extras?: { label: string; text: string }[]
}

export const ONLINE_DICTS: OnlineDict[] = [
  { id: 'youdao', name: '有道', icon: 'https://shared.ydstatic.com/images/favicon.ico', enabled: true, desc: '英汉词典，简洁快速' },
  { id: 'bing', name: '必应', icon: 'https://cn.bing.com/favicon.ico', enabled: true, url: 'https://cn.bing.com/dict/search?q={{word}}', desc: '必应词典网页版' },
  { id: 'cambridge', name: '剑桥', icon: '#iconLanguage', enabled: true, desc: '英汉双解，支持发音' },
  { id: 'haici', name: '海词', icon: 'https://dict.cn/favicon.ico', enabled: true, desc: '英汉词典，例句丰富' },
  { id: 'mxnzp', name: '汉字', icon: '#iconA', enabled: true, desc: '汉字字典，详细解释' },
  { id: 'ciyu', name: '词语', icon: '#iconFont', enabled: true, desc: '汉语词语，成语典故' },
  { id: 'zdic', name: '汉典', icon: 'https://www.zdic.net/favicon.ico', enabled: true, desc: '汉字词语查询' },
]

const CAMBRIDGE_BASE = 'https://dictionary.cambridge.org'
const MXNZP_ID = 'guuhjloujpkfenn1'
const MXNZP_SECRET = 'izYrfPlqfRMxrXHUCf5vEbD4WSxnjSow'

const fetchHTML = async (url: string) =>
  new DOMParser().parseFromString((await forwardProxy(url, 'GET', {}, [], 15000, 'text/html')).body, 'text/html')
const texts = (doc: Document, sel: string) =>
  Array.from(doc.querySelectorAll(sel)).map(el => el.textContent?.trim() || '').filter(Boolean)

const parseLine = (raw: string) => {
  let text = raw
  const extras: { label: string; text: string }[] = []
  for (const re of [/【([^】]+)】/g, /\[([^\]]+)\]/g, /（([^）]+)）/g]) {
    for (const m of raw.matchAll(re)) {
      const c = m[1].trim()
      if (c && c.length <= 20) {
        extras.push({ label: /^(复|单|口|旧|俗|书|文|方|古)$/.test(c) ? t('dictUsage', '用法') : t('dictTag', '标注'), text: c })
        text = text.replace(m[0], '')
      }
    }
  }
  text = text.trim()
  const pos = text.match(/^([a-z]{1,4})\.\s*(.+)/i)
  return pos ? { pos: pos[1], text: pos[2].trim(), extras } : { pos: '', text, extras }
}

const mergeExtras = (lists: { label: string; text: string }[][]) => {
  const m = new Map<string, Set<string>>()
  lists.forEach(a => a.forEach(({ label, text }) => { (m.get(label) || m.set(label, new Set()).get(label)!).add(text) }))
  return Array.from(m, ([label, set]) => ({ label, text: Array.from(set).join('、') }))
}

export const ONLINE_QUERIES: Record<string, (w: string) => Promise<DictCardData | null>> = {
  async youdao(word) {
    try {
      const { data } = JSON.parse((await forwardProxy(`https://dict.youdao.com/suggest?q=${encodeURIComponent(word)}&le=en&num=5&doctype=json`)).body)
      const entries = data?.entries || []
      if (!entries.length) return null
      const ex: { label: string; text: string }[][] = []
      const meanings = entries.slice(0, 5).flatMap((e: any) => e.explain.split(/;\s*/).map((p: string) => {
        const parsed = parseLine(p); ex.push(parsed.extras)
        return { pos: parsed.pos, text: e.entry === word ? parsed.text : `${e.entry} — ${parsed.text}` }
      }))
      return { word: entries[0].entry, meanings, extras: [...mergeExtras(ex), { label: t('source', '来源'), text: t('dictYoudao', '有道词典') }] }
    } catch { return null }
  },
  async haici(word) {
    try {
      const doc = await fetchHTML(`https://dict.cn/${encodeURIComponent(word)}`)
      const entry = doc.querySelector('.keyword')?.textContent?.trim()
      const raw = texts(doc, '.layout.basic li, .layout li, .dict-basic-ul li').filter(d => d.length < 200).slice(0, 10)
      if (!entry || !raw.length) return null
      const phonetic = doc.querySelector('.phonetic')?.textContent?.trim()?.replace(/\s+/g, ' ') || ''
      const audio = doc.querySelector('.audio-btn')?.getAttribute('data-src') || ''
      const parsed = raw.map(parseLine)
      return {
        word: entry, phonetic, phonetics: audio && phonetic ? [{ text: phonetic, audio }] : undefined,
        meanings: parsed.map(({ pos, text }) => ({ pos, text })),
        extras: [...mergeExtras(parsed.map(p => p.extras)), { label: t('source', '来源'), text: t('dictHaici', '海词词典') }],
      }
    } catch { return null }
  },
  async cambridge(word) {
    const fetchPath = async (p: string): Promise<DictCardData | null> => {
      try {
        const res = await forwardProxy(`${CAMBRIDGE_BASE}/${p}/${word.trim().replace(/\s+/g, '-')}`)
        if (res.status < 200 || res.status >= 300) return null
        const doc = new DOMParser().parseFromString(res.body, 'text/html')
        const head = doc.querySelector('.headword')?.textContent?.trim()
        if (!head) return null
        const phonetics = (['us', 'uk'] as const).map(r => {
          const b = doc.querySelector(`.${r}`), ipa = b?.querySelector('.pron .ipa')?.textContent?.trim() || ''
          const src = b?.querySelector('[type="audio/mpeg"]')?.getAttribute('src') || ''
          return ipa ? { text: `${r === 'us' ? t('dictUS', '美') : t('dictUK', '英')} /${ipa}/`, audio: src ? CAMBRIDGE_BASE + src : '' } : null
        }).filter(Boolean) as { text: string; audio?: string }[]
        const meanings: { pos: string; text: string }[] = [], examples: { en: string; zh: string }[] = []
        doc.querySelectorAll('.entry-body__el').forEach(el => {
          const pos = el.querySelector('.posgram')?.textContent?.trim() || ''
          el.querySelectorAll('.def-block').forEach(db => {
            const cn = db.querySelector('.ddef_b')?.firstElementChild?.textContent?.trim()
            if (cn) meanings.push({ pos, text: cn })
            if (examples.length < 3) {
              const en = db.querySelector('.examp .eg')?.textContent?.trim() || ''
              const zh = db.querySelector('.examp .eg')?.nextElementSibling?.textContent?.trim() || ''
              if (en) examples.push({ en, zh })
            }
          })
        })
        return { word: head, phonetics, meanings, examples, extras: [{ label: t('source', '来源'), text: t('dictCambridge', '剑桥词典') }] }
      } catch { return null }
    }
    return (await fetchPath('dictionary/english-chinese-simplified')) || (await fetchPath('dictionary/english'))
  },
  async mxnzp(word) {
    try {
      const json = JSON.parse((await forwardProxy(`https://www.mxnzp.com/api/convert/dictionary?content=${encodeURIComponent(word)}&app_id=${MXNZP_ID}&app_secret=${MXNZP_SECRET}`)).body)
      const d = json.code === 1 ? json.data?.[0] : null
      if (!d) return null
      const meanings = String(d.explanation || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 10).map(text => ({ pos: '', text }))
      return {
        word: d.word + (d.traditional && d.traditional !== d.word ? `（繁：${d.traditional}）` : ''),
        phonetic: d.pinyin || '',
        badges: [d.radicals ? { text: `部首 ${d.radicals}` } : null, d.strokes ? { text: `${d.strokes} 画` } : null].filter(Boolean) as any,
        meanings, extras: [{ label: t('source', '来源'), text: t('dictMxnzp', '汉字词典') }],
      }
    } catch { return null }
  },
  async ciyu(word) {
    try {
      const doc = await fetchHTML(`https://hanyu.dict.cn/${encodeURIComponent(word)}`)
      const entry = doc.querySelector('.keyword')?.textContent?.trim() || word
      const phonetic = doc.querySelector('.phonetic')?.textContent?.trim()?.replace(/\s+/g, ' ') || ''
      const defs = [...texts(doc, '.basic-info .info-list li').filter(t => !t.startsWith('【')).slice(0, 8), ...texts(doc, '.detail-info .info-mod p, .content-info p').slice(0, 6)]
      if (!defs.length) return null
      const syn = texts(doc, '.synonym-list a, .near-word a').slice(0, 8), ant = texts(doc, '.antonym-list a, .anti-word a').slice(0, 8)
      const origin = doc.querySelector('.origin-info, .source-info')?.textContent?.trim()
      return {
        word: entry, phonetic, meanings: defs.map(text => ({ pos: '', text })),
        examples: texts(doc, '.example-list li, .sent-item').slice(0, 4).map(en => ({ en, zh: '' })),
        extras: [{ label: t('source', '来源'), text: t('dictCiyu', '词语词典') }, ...(origin ? [{ label: t('dictOrigin', '出处'), text: origin }] : []), ...(syn.length ? [{ label: t('dictSynonym', '近义'), text: syn.join('、') }] : []), ...(ant.length ? [{ label: t('dictAntonym', '反义'), text: ant.join('、') }] : [])],
      }
    } catch { return null }
  },
  async zdic(word) {
    try {
      const doc = await fetchHTML(`https://www.zdic.net/hans/${encodeURIComponent(word)}`)
      const entry = doc.querySelector('.z_title h1')?.textContent?.trim() || word, defs = texts(doc, '.jnr p').slice(0, 8)
      if (!defs.length) return null
      const phonetic = doc.querySelector('.z_title .z_pyth')?.textContent?.trim()?.replace(/\s+/g, ' ') || ''
      const b1 = doc.querySelector('.z_info span:nth-child(2)')?.textContent?.trim(), b2 = doc.querySelector('.z_info span:nth-child(4)')?.textContent?.trim()
      return { word: entry, phonetic, badges: [b1 ? { text: b1 } : null, b2 ? { text: b2 } : null].filter(Boolean) as any, meanings: defs.map(text => ({ pos: '', text })), extras: [{ label: t('source', '来源'), text: t('dictZdic', '汉典') }] }
    } catch { return null }
  },
}
