<template>
  <div class="dm-root">
    <!-- 顶部栏：历史导航 + 可编辑搜词 + 联想下拉 + 视图切换 + 复制 -->
    <header class="dm-head">
      <div class="dm-nav">
        <button type="button" class="dm-icon-btn" :disabled="histIdx <= 0" title="后退" @click="goHistory(-1)">
          <svg><use xlink:href="#iconLeft" /></svg>
        </button>
        <button type="button" class="dm-icon-btn" :disabled="histIdx >= history.length - 1" title="前进" @click="goHistory(1)">
          <svg><use xlink:href="#iconRight" /></svg>
        </button>
      </div>

      <div class="dm-search">
        <svg class="dm-search-ic"><use xlink:href="#iconSearch" /></svg>
        <input
          ref="inputRef"
          v-model="draft"
          type="text"
          placeholder="输入单词回车查询…"
          @input="onDraftInput"
          @keydown.enter.prevent="submitWord(draft)"
          @blur="hideSuggestLater"
        />
        <button v-if="draft" type="button" class="dm-clear" @click="draft = ''; suggestions = []">
          <svg><use xlink:href="#iconClose" /></svg>
        </button>
        <div v-if="suggestions.length" class="dm-suggest">
          <button
            v-for="s in suggestions"
            :key="s"
            type="button"
            class="dm-suggest-item"
            @mousedown.prevent="submitWord(s)"
          >{{ s }}</button>
        </div>
      </div>

      <div class="dm-mode" role="group" aria-label="视图模式">
        <button type="button" :class="{ on: viewMode === 'single' }" title="单本切换" @click="setViewMode('single')">单本</button>
        <button type="button" :class="{ on: viewMode === 'all' }" title="多词典聚合" @click="setViewMode('all')">聚合</button>
      </div>

      <button type="button" class="dm-act" :class="{ ok: copied }" @click="copyVisible">
        {{ copied ? '已复制' : '复制' }}
      </button>
    </header>

    <!-- 单本模式：横向胶囊词典切换栏 -->
    <nav v-if="viewMode === 'single'" class="dm-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="dm-tab"
        :class="{ 'is-active': activeId === tab.id }"
        @click="selectTab(tab.id)"
      >
        <svg v-if="tab.icon.startsWith('#')"><use :xlink:href="tab.icon" /></svg>
        <img v-else :src="tab.icon" alt="" />
        <span>{{ tab.name }}</span>
      </button>
    </nav>

    <!-- 内容区 -->
    <main ref="bodyRef" class="dm-body">
      <!-- 模式 1：单本视图 -->
      <template v-if="viewMode === 'single'">
        <div v-if="singleState.loading" class="dm-empty"><span class="dm-spin" /><span>查询中…</span></div>
        <div v-else-if="singleState.status === 'gated'" class="dm-empty">
          <div class="dm-empty-title">📖 需要体验会员</div>
          <div>{{ singleState.message }}</div>
          <button type="button" class="b3-button b3-button--outline" @click="openLicense">去激活</button>
        </div>
        <div v-else-if="singleState.status === 'error'" class="dm-empty">
          <div class="dm-err">查询失败</div>
          <small>{{ singleState.message }}</small>
        </div>
        <div v-else-if="singleState.status !== 'ok' || !singleState.data" class="dm-empty">{{ word ? `未找到「${word}」的释义` : '输入单词回车即可查词' }}</div>
        <iframe
          v-else-if="'isIframe' in singleState.data"
          :src="singleState.data.url"
          class="dm-iframe"
        />
        <div
          v-else-if="'isMdx' in singleState.data"
          :key="`mdx-${activeId}-${word}`"
          :ref="el => mountMdx(el as HTMLElement | null, singleState.data as MdxEntryData)"
          class="dm-mdx-host"
        />
        <div v-else class="dm-card" v-html="renderCardHtml(singleState.data as DictCardData)" @click="onCardClick" />
      </template>

      <!-- 模式 2：多词典聚合瀑布流 -->
      <div v-else class="dm-agg">
        <section
          v-for="item in sortedAggItems"
          :key="item.tab.id"
          class="dm-agg-card"
          :class="{ 'is-muted': !item.loading && item.status !== 'ok' }"
        >
          <header class="dm-agg-head" @click="toggleCollapse(item.tab.id)">
            <svg v-if="item.tab.icon.startsWith('#')" class="dm-agg-ic"><use :xlink:href="item.tab.icon" /></svg>
            <img v-else :src="item.tab.icon" class="dm-agg-ic" alt="" />
            <b>{{ item.tab.name }}</b>
            <span v-if="item.tab.local" class="dm-pill">本地</span>
            <span v-if="item.loading" class="dm-mini-spin" />
            <span v-else-if="item.status === 'empty'" class="dm-agg-st">无释义</span>
            <span v-else-if="item.status === 'gated'" class="dm-agg-st">需会员</span>
            <span v-else-if="item.status === 'error'" class="dm-agg-st is-err">失败</span>
            <svg class="dm-chev" :class="{ open: !collapsed[item.tab.id] }"><use xlink:href="#iconDown" /></svg>
          </header>
          <div v-if="!collapsed[item.tab.id] && item.status === 'ok' && item.data" class="dm-agg-body">
            <div
              v-if="'isMdx' in item.data"
              :key="`agg-${item.tab.id}-${word}`"
              :ref="el => mountMdx(el as HTMLElement | null, item.data as MdxEntryData)"
              class="dm-mdx-host"
            />
            <div v-else-if="!('isIframe' in item.data)" class="dm-card" v-html="renderCardHtml(item.data as DictCardData)" @click="onCardClick" />
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { openMembershipPanel } from '@/core/license'
import type { DictCardData } from './online'
import {
  decodeDictText, getActiveDictTabs, offlineDictManager, queryDictById,
  type DictLookupResult, type DictTabMeta, type MdxEntryData,
} from './service'

const props = defineProps<{ initialWord: string }>()

const VIEW_MODE_KEY = 'sireader:dict:view-mode'
const tabs = ref<DictTabMeta[]>(getActiveDictTabs())
const activeId = ref(tabs.value[0]?.id || 'youdao')
const viewMode = ref<'single' | 'all'>((() => {
  try { return localStorage.getItem(VIEW_MODE_KEY) === 'all' ? 'all' : 'single' } catch { return 'single' }
})())

const word = ref(props.initialWord.trim())
const draft = ref(word.value)
const history = ref<string[]>(word.value ? [word.value] : [])
const histIdx = ref(history.value.length - 1)
const suggestions = ref<string[]>([])
const copied = ref(false)
const bodyRef = ref<HTMLElement>()
const inputRef = ref<HTMLInputElement>()
const collapsed = reactive<Record<string, boolean>>({})

interface QueryState { loading: boolean; status: 'ok' | 'empty' | 'gated' | 'error'; data?: DictLookupResult; message?: string }
const singleState = reactive<QueryState>({ loading: false, status: 'empty' })
const aggStates = reactive<Record<string, QueryState>>({})

const sortedAggItems = computed(() => {
  const rank = (s?: QueryState) => (!s || s.loading ? 1 : s.status === 'ok' ? 0 : 2)
  return tabs.value
    .filter(t => !t.iframeUrl)
    .map(tab => ({ tab, ...(aggStates[tab.id] || { loading: false, status: 'empty' as const }) }))
    .sort((a, b) => rank(a) - rank(b))
})

// ===== Shadow DOM MDX 渲染与 Blob 生命周期管理 =====
const blobUrls: string[] = []
const clearBlobs = () => { while (blobUrls.length) URL.revokeObjectURL(blobUrls.pop()!) }
const mimeByExt = (n: string) => ({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
} as Record<string, string>)[n.toLowerCase().split('.').pop() || ''] || 'application/octet-stream'

// 零权重 :where(...) 通用专业词典骨架：完整保留词典自带 CSS（外部 / .mdd / 内联），无自定义样式时自动呈现出版级词典排版
const MDX_BASE_CSS = `:host{display:block;color:var(--b3-theme-on-background,#24292f);font-family:var(--b3-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);font-size:14.5px;line-height:1.78;word-break:break-word}
:where(.mdx-entry > b:first-child,.mdx-entry h1,.mdx-entry h2,.mdx-entry .headword,.mdx-entry .hw,.mdx-entry .word,.mdx-entry .entry-title){display:inline-block;font-size:1.45em;font-weight:700;line-height:1.3;letter-spacing:-.2px;color:var(--b3-theme-on-background);margin:0 0 6px}
:where(.mdx-entry h3,.mdx-entry h4){margin:.55em 0 .3em;font-size:1.05em;font-weight:700;color:var(--b3-theme-on-background)}
:where(.mdx-entry .phon,.mdx-entry .phonetic,.mdx-entry .pron,.mdx-entry .ipa){display:inline-flex;align-items:center;gap:4px;padding:1px 8px;margin:0 6px 4px 0;border-radius:6px;background:var(--b3-theme-surface,rgba(127,127,127,.08));border:1px solid var(--b3-border-color,rgba(127,127,127,.18));font-size:12.5px;color:var(--b3-theme-on-surface-variant,#64748b);font-family:ui-sans-serif,system-ui,sans-serif}
:where(.mdx-entry .pos,.mdx-entry .part,.mdx-entry .posgram,.mdx-entry .gram,.mdx-entry .wordclass){display:inline-block;padding:1px 7px;margin:2px 6px 2px 0;border-radius:5px;background:var(--b3-theme-primary-lightest,rgba(66,133,244,.14));color:var(--b3-theme-primary,#2563eb);font-size:12px;font-weight:700;font-style:normal;line-height:1.45}
:where(.mdx-entry .def,.mdx-entry .meaning,.mdx-entry .sense,.mdx-entry .explain){margin:5px 0;line-height:1.75}
:where(.mdx-entry .ex,.mdx-entry .example,.mdx-entry .eg,.mdx-entry .sent,.mdx-entry .examp){display:block;margin:6px 0;padding:7px 11px;border-radius:7px;background:var(--b3-theme-surface,rgba(127,127,127,.06));border-left:3px solid var(--b3-theme-primary,#4285f4);font-size:13.5px;line-height:1.65;color:var(--b3-theme-on-background)}
:where(.mdx-entry p){margin:.4em 0}
:where(.mdx-entry ul,.mdx-entry ol){margin:.4em 0;padding-left:1.4em}
:where(.mdx-entry li){margin:.28em 0}
:where(.mdx-entry dl){margin:.4em 0}
:where(.mdx-entry dt){font-weight:700;margin-top:.5em;color:var(--b3-theme-on-background)}
:where(.mdx-entry dd){margin:.2em 0 .2em 1.2em}
:where(.mdx-entry hr){border:0;border-top:1px solid var(--b3-border-color,rgba(127,127,127,.22));margin:12px 0}
:where(.mdx-entry table){border-collapse:collapse;width:100%;margin:8px 0;font-size:13px}
:where(.mdx-entry th,.mdx-entry td){border:1px solid var(--b3-border-color,rgba(127,127,127,.22));padding:5px 9px;text-align:left}
:where(.mdx-entry th){background:var(--b3-theme-surface,rgba(127,127,127,.08));font-weight:600}
:where(.mdx-entry blockquote){margin:6px 0;padding:6px 12px;border-left:3px solid var(--b3-theme-primary,#4285f4);background:var(--b3-theme-surface,rgba(127,127,127,.06));border-radius:0 7px 7px 0}
:where(.mdx-entry img){max-width:100%;height:auto;border-radius:4px;vertical-align:middle}
:where(.mdx-entry a){color:var(--b3-theme-primary,#4285f4);text-decoration:none;cursor:pointer}
:where(.mdx-entry a:hover){text-decoration:underline}
:where(.mdx-entry a[href^="sound://"]){display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:999px;background:var(--b3-theme-primary-lightest,rgba(66,133,244,.14));color:var(--b3-theme-primary,#2563eb);font-size:12px;font-weight:600}
:where(.mdx-entry font[color="gray"],.mdx-entry font[color="grey"]){color:var(--b3-theme-on-surface-variant,#6b7280);font-size:12.5px}
:where(.mdx-entry font[color="dodgerblue"]){color:var(--b3-theme-primary,#2563eb);font-weight:500}`

const mountedHosts = new WeakMap<HTMLElement, string>()
function mountMdx(el: HTMLElement | null, entry: MdxEntryData) {
  if (!el) return
  const sig = `${entry.word}::${entry.html.length}`
  if (mountedHosts.get(el) === sig) return
  mountedHosts.set(el, sig)
  const shadow = el.shadowRoot || el.attachShadow({ mode: 'open' })
  shadow.innerHTML = `<style>${MDX_BASE_CSS}</style>${entry.css ? `<style>${entry.css}</style>` : ''}<div class="mdx-entry">${entry.html}</div>`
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
  if (entry.mdd) {
    shadow.querySelectorAll('img[src]').forEach(img => {
      const src = img.getAttribute('src') || ''
      if (!src || /^(https?:|data:|blob:)/i.test(src)) return
      void entry.mdd.lookupResource(src).then((b: Uint8Array | null) => {
        if (!b) return
        const u = URL.createObjectURL(new Blob([b.slice(0)], { type: mimeByExt(src) }))
        blobUrls.push(u)
        img.setAttribute('src', u)
      }).catch(() => {})
    })
  }
  if (!(shadow as any).__bound) {
    ;(shadow as any).__bound = true
    shadow.addEventListener('click', async e => {
      const a = (e.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a) return
      const href = a.getAttribute('href') || ''
      if (href.startsWith('entry://')) {
        e.preventDefault()
        const target = decodeURIComponent(href.slice(8).split('#')[0]).trim()
        if (target) submitWord(target)
      } else if (href.startsWith('sound://') && entry.mdd) {
        e.preventDefault()
        const key = decodeURIComponent(href.slice(8))
        const b = await entry.mdd.lookupResource(key).catch(() => null)
        if (b) {
          const u = URL.createObjectURL(new Blob([b.slice(0)], { type: mimeByExt(key) }))
          blobUrls.push(u)
          void new Audio(u).play().catch(() => {})
        }
      }
    })
  }
}

// ===== 结构化词典卡片渲染 =====
const POS_COLOR: Record<string, string> = {
  n: '#2563eb', noun: '#2563eb', v: '#059669', verb: '#059669', vt: '#047857', vi: '#0d9488',
  a: '#d97706', adj: '#d97706', ad: '#ea580c', adv: '#ea580c', prep: '#7c3aed', conj: '#9333ea',
  pron: '#db2777', int: '#dc2626', art: '#4f46e5',
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function renderCardHtml(d: DictCardData) {
  const ph = d.phonetics?.length
    ? d.phonetics.map(p => `<span class="dm-ph">${esc(p.text)}${p.audio ? `<button type="button" class="dm-audio" data-audio="${esc(p.audio)}" title="发音">🔊</button>` : ''}</span>`).join('')
    : d.phonetic ? `<span class="dm-ph">${esc(d.phonetic)}</span>` : ''
  const badges = (d.badges || []).map(b => `<span class="dm-badge${b.accent ? ' is-accent' : ''}">${esc(b.text)}</span>`).join('')

  // 按词性分组渲染，带彩色词性徽章与释义序号，呈现专业词典层次感
  const groups: Array<{ pos: string; items: string[] }> = []
  for (const m of d.meanings || []) {
    const last = groups[groups.length - 1]
    if (last && last.pos === m.pos) last.items.push(m.text)
    else groups.push({ pos: m.pos, items: [m.text] })
  }
  const meanings = groups.map(g => {
    const c = POS_COLOR[g.pos.toLowerCase()] || 'var(--b3-theme-primary)'
    const rows = g.items.map((txt, i) => `<div class="dm-def-row">${g.items.length > 1 ? `<span class="dm-def-num">${i + 1}.</span>` : ''}<span>${esc(txt)}</span></div>`).join('')
    return `<div class="dm-pos-group">${g.pos ? `<div class="dm-pos-bar"><span class="dm-pos" style="background:${c}">${esc(g.pos)}</span></div>` : ''}<div class="dm-def-list">${rows}</div></div>`
  }).join('')

  const examples = d.examples?.length
    ? `<div class="dm-block-title">例句</div><div class="dm-sec">${d.examples.map(e => `<div class="dm-ex"><div class="dm-ex-en">${esc(e.en)}</div>${e.zh ? `<div class="dm-ex-zh">${esc(e.zh)}</div>` : ''}</div>`).join('')}</div>`
    : ''
  const extras = d.extras?.length
    ? `<div class="dm-extras">${d.extras.map(e => `<div class="dm-extra-row"><span class="dm-extra-k">${esc(e.label)}</span><span class="dm-extra-v">${esc(e.text)}</span></div>`).join('')}</div>`
    : ''
  return `<div class="dm-head-card"><div class="dm-word">${esc(d.word)}</div>${ph || badges ? `<div class="dm-meta">${ph}${badges}</div>` : ''}</div>${meanings ? `<div class="dm-sec">${meanings}</div>` : ''}${examples}${(d.defs || []).join('')}${extras}`
}

const onCardClick = (e: MouseEvent) => {
  const btn = (e.target as HTMLElement)?.closest?.('[data-audio]') as HTMLElement | null
  if (btn?.dataset.audio) void new Audio(btn.dataset.audio).play().catch(() => {})
}

// ===== 查询与交互调度（防竞态） =====
let seq = 0
async function runQuery() {
  const mySeq = ++seq
  clearBlobs()
  if (!word.value) return
  if (viewMode.value === 'single') {
    Object.assign(singleState, { loading: true, status: 'empty', data: undefined, message: '' })
    const res = await queryDictById(activeId.value, word.value)
    if (mySeq !== seq) return
    Object.assign(singleState, { loading: false, ...res })
    if (activeId.value === 'cambridge' && res.status === 'ok') {
      requestAnimationFrame(() => (bodyRef.value?.querySelector('[data-audio]') as HTMLElement | null)?.click())
    }
    return
  }
  const list = tabs.value.filter(t => !t.iframeUrl)
  list.forEach(t => { aggStates[t.id] = { loading: true, status: 'empty' } })
  await Promise.all(list.map(async t => {
    const res = await queryDictById(t.id, word.value)
    if (mySeq !== seq) return
    aggStates[t.id] = { loading: false, ...res }
  }))
}

const selectTab = (id: string) => { activeId.value = id; void runQuery() }
const setViewMode = (m: 'single' | 'all') => {
  if (viewMode.value === m) return
  viewMode.value = m
  try { localStorage.setItem(VIEW_MODE_KEY, m) } catch {}
  void runQuery()
}
const toggleCollapse = (id: string) => { collapsed[id] = !collapsed[id] }

function submitWord(next: string) {
  const clean = next.trim()
  suggestions.value = []
  if (!clean) return
  draft.value = clean
  if (clean !== word.value) {
    history.value = [...history.value.slice(0, histIdx.value + 1), clean]
    histIdx.value = history.value.length - 1
    word.value = clean
  }
  void runQuery()
}

function goHistory(delta: number) {
  const nextIdx = histIdx.value + delta
  if (nextIdx < 0 || nextIdx >= history.value.length) return
  histIdx.value = nextIdx
  word.value = history.value[nextIdx]
  draft.value = word.value
  suggestions.value = []
  void runQuery()
}

let suggestTimer = 0
const onDraftInput = () => {
  window.clearTimeout(suggestTimer)
  const q = draft.value.trim()
  if (q.length < 2) { suggestions.value = []; return }
  suggestTimer = window.setTimeout(async () => {
    const res = await offlineDictManager.suggest(q, 8)
    if (draft.value.trim() === q) suggestions.value = res.filter(x => x.toLowerCase() !== q.toLowerCase())
  }, 120)
}
const hideSuggestLater = () => window.setTimeout(() => { suggestions.value = [] }, 150)

async function copyVisible() {
  const root = bodyRef.value
  if (!root) return
  const parts: string[] = []
  root.querySelectorAll('.dm-mdx-host').forEach(h => {
    const t = h.shadowRoot?.textContent?.trim()
    if (t) parts.push(t)
  })
  const text = parts.length ? parts.join('\n\n') : root.textContent?.trim() || ''
  if (!text) return
  await navigator.clipboard.writeText(text).catch(() => {})
  copied.value = true
  window.setTimeout(() => { copied.value = false }, 1200)
}

const openLicense = () => openMembershipPanel()

onMounted(() => {
  if (word.value) void runQuery()
  else requestAnimationFrame(() => inputRef.value?.focus())
})
onBeforeUnmount(() => { window.clearTimeout(suggestTimer); clearBlobs() })
</script>

<style scoped>
.dm-root { display: flex; flex-direction: column; height: 100%; border-radius: inherit; overflow: hidden; background: var(--b3-theme-background); color: var(--b3-theme-on-background); font-family: var(--b3-font-family); }
.dm-head { display: flex; align-items: center; gap: 6px; padding: 10px 14px 8px; border-bottom: 1px solid var(--b3-border-color); flex: 0 0 auto; }
.dm-nav { display: flex; gap: 2px; }
.dm-icon-btn { width: 28px; height: 28px; border: 1px solid var(--b3-border-color); border-radius: 7px; background: var(--b3-theme-surface); color: var(--b3-theme-on-surface-variant); display: grid; place-items: center; cursor: pointer; transition: all .15s; }
.dm-icon-btn svg { width: 13px; height: 13px; }
.dm-icon-btn:hover:not(:disabled) { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.dm-icon-btn:disabled { opacity: .35; cursor: default; }

.dm-search { position: relative; flex: 1; min-width: 0; height: 30px; display: flex; align-items: center; gap: 6px; padding: 0 9px; border-radius: 8px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); transition: border-color .15s; }
.dm-search:focus-within { border-color: var(--b3-theme-primary); }
.dm-search-ic { width: 13px; height: 13px; opacity: .55; flex: 0 0 auto; }
.dm-search input { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; color: var(--b3-theme-on-background); font: inherit; font-size: 13.5px; font-weight: 600; }
.dm-clear { border: 0; background: transparent; padding: 0; color: var(--b3-theme-on-surface-variant); cursor: pointer; display: grid; place-items: center; }
.dm-clear svg { width: 11px; height: 11px; }
.dm-suggest { position: absolute; left: 0; right: 0; top: 34px; z-index: 20; background: var(--b3-theme-background); border: 1px solid var(--b3-border-color); border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, .18); padding: 4px; display: flex; flex-direction: column; gap: 2px; }
.dm-suggest-item { border: 0; background: transparent; text-align: left; padding: 5px 9px; border-radius: 5px; font: inherit; font-size: 13px; color: var(--b3-theme-on-background); cursor: pointer; }
.dm-suggest-item:hover { background: var(--b3-list-hover); color: var(--b3-theme-primary); }

.dm-mode { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); gap: 2px; flex: 0 0 auto; }
.dm-mode button { height: 24px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--b3-theme-on-surface-variant); font: inherit; font-size: 11.5px; cursor: pointer; transition: all .15s; }
.dm-mode button.on { background: var(--b3-theme-background); color: var(--b3-theme-primary); font-weight: 600; box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }

.dm-act { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); color: var(--b3-theme-on-surface-variant); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; transition: all .15s; }
.dm-act:hover, .dm-act.ok { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }

.dm-tabs { display: flex; align-items: center; gap: 5px; padding: 7px 14px; overflow-x: auto; border-bottom: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); flex: 0 0 auto; scrollbar-width: none; }
.dm-tabs::-webkit-scrollbar { display: none; }
.dm-tab { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 999px; border: 0; background: transparent; color: var(--b3-theme-on-surface-variant); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; flex: 0 0 auto; transition: all .15s; }
.dm-tab:hover { background: var(--b3-list-hover); color: var(--b3-theme-on-background); }
.dm-tab.is-active { background: var(--b3-theme-primary); color: var(--b3-theme-on-primary, #fff); font-weight: 600; box-shadow: 0 2px 6px color-mix(in srgb, var(--b3-theme-primary) 28%, transparent); }
.dm-tab svg, .dm-tab img { width: 13px; height: 13px; border-radius: 2px; flex: 0 0 auto; }

.dm-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px; }
.dm-iframe { width: 100%; height: 100%; min-height: 460px; border: 0; border-radius: 8px; }
.dm-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 220px; color: var(--b3-theme-on-surface-variant); font-size: 13px; text-align: center; }
.dm-empty-title { font-size: 15px; font-weight: 600; color: var(--b3-theme-on-background); }
.dm-err { color: var(--b3-theme-error); font-weight: 600; }
.dm-spin, .dm-mini-spin { border-radius: 50%; border: 2px solid var(--b3-border-color); border-top-color: var(--b3-theme-primary); animation: dm-rot .7s linear infinite; }
.dm-spin { width: 18px; height: 18px; }
.dm-mini-spin { width: 12px; height: 12px; }
@keyframes dm-rot { to { transform: rotate(360deg); } }

/* 聚合瀑布流卡片 */
.dm-agg { display: flex; flex-direction: column; gap: 10px; }
.dm-agg-card { border: 1px solid var(--b3-border-color); border-radius: 10px; background: var(--b3-theme-surface); overflow: hidden; transition: opacity .15s; }
.dm-agg-card.is-muted { opacity: .62; }
.dm-agg-head { display: flex; align-items: center; gap: 7px; padding: 8px 12px; cursor: pointer; user-select: none; font-size: 12.5px; color: var(--b3-theme-on-background); }
.dm-agg-head:hover { background: var(--b3-list-hover); }
.dm-agg-ic { width: 14px; height: 14px; border-radius: 2px; flex: 0 0 auto; }
.dm-pill { padding: 1px 6px; border-radius: 999px; font-size: 10px; background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 600; }
.dm-agg-st { margin-left: auto; font-size: 11px; color: var(--b3-theme-on-surface-variant); }
.dm-agg-st.is-err { color: var(--b3-theme-error); }
.dm-chev { width: 12px; height: 12px; margin-left: auto; color: var(--b3-theme-on-surface-variant); transition: transform .15s; }
.dm-agg-st + .dm-chev, .dm-mini-spin + .dm-chev { margin-left: 4px; }
.dm-chev.open { transform: rotate(180deg); }
.dm-agg-body { padding: 12px 14px; background: var(--b3-theme-background); border-top: 1px solid var(--b3-border-color); }

/* 结构化专业词典卡片（适配日间 / 夜间思源主题色） */
.dm-card :deep(.dm-head-card) { padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid var(--b3-border-color); }
.dm-card :deep(.dm-word) { font-size: 24px; font-weight: 700; line-height: 1.25; letter-spacing: -.3px; margin-bottom: 8px; color: var(--b3-theme-on-background); }
.dm-card :deep(.dm-meta) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.dm-card :deep(.dm-ph) { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); color: var(--b3-theme-on-surface-variant); font-size: 12.5px; font-family: ui-sans-serif, system-ui, sans-serif; }
.dm-card :deep(.dm-audio) { border: 0; background: transparent; color: var(--b3-theme-primary); cursor: pointer; padding: 0 2px; font-size: 13px; line-height: 1; transition: transform .12s; }
.dm-card :deep(.dm-audio:hover) { transform: scale(1.15); }
.dm-card :deep(.dm-badge) { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 6px; font-size: 11.5px; background: var(--b3-theme-surface); color: var(--b3-theme-on-surface-variant); border: 1px solid var(--b3-border-color); }
.dm-card :deep(.dm-badge.is-accent) { background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); border-color: transparent; font-weight: 600; }
.dm-card :deep(.dm-sec) { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
.dm-card :deep(.dm-pos-group) { display: flex; flex-direction: column; gap: 5px; }
.dm-card :deep(.dm-pos-bar) { display: flex; align-items: center; }
.dm-card :deep(.dm-pos) { display: inline-block; padding: 1px 8px; border-radius: 5px; color: #fff; font-size: 11.5px; font-weight: 700; line-height: 1.5; letter-spacing: .2px; }
.dm-card :deep(.dm-def-list) { display: flex; flex-direction: column; gap: 5px; padding-left: 2px; }
.dm-card :deep(.dm-def-row) { display: flex; align-items: baseline; gap: 6px; line-height: 1.72; font-size: 14.5px; color: var(--b3-theme-on-background); }
.dm-card :deep(.dm-def-num) { flex: 0 0 auto; font-size: 12px; font-weight: 700; color: var(--b3-theme-primary); min-width: 16px; }
.dm-card :deep(.dm-block-title) { font-size: 11.5px; font-weight: 700; letter-spacing: .5px; color: var(--b3-theme-on-surface-variant); margin: 4px 0 8px; display: flex; align-items: center; gap: 6px; }
.dm-card :deep(.dm-block-title::before) { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--b3-theme-primary); }
.dm-card :deep(.dm-ex) { padding: 9px 12px; border-radius: 8px; background: var(--b3-theme-surface); border-left: 3px solid var(--b3-theme-primary); line-height: 1.65; }
.dm-card :deep(.dm-ex-en) { font-size: 13.5px; color: var(--b3-theme-on-background); }
.dm-card :deep(.dm-ex-zh) { margin-top: 3px; color: var(--b3-theme-on-surface-variant); font-size: 12.5px; }
.dm-card :deep(.dm-extras) { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; border-top: 1px dashed var(--b3-border-color); font-size: 12.5px; }
.dm-card :deep(.dm-extra-row) { display: flex; align-items: baseline; gap: 8px; line-height: 1.55; }
.dm-card :deep(.dm-extra-k) { flex: 0 0 auto; padding: 1px 6px; border-radius: 4px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); font-size: 11px; font-weight: 600; color: var(--b3-theme-on-surface-variant); }
.dm-card :deep(.dm-extra-v) { color: var(--b3-theme-on-surface-variant); }
.dm-card :deep(.sr-dict-raw), .dm-card :deep(.sr-dict-plain) { white-space: pre-wrap; font: inherit; font-size: 13.5px; line-height: 1.75; margin: 6px 0; color: var(--b3-theme-on-background); }
</style>
