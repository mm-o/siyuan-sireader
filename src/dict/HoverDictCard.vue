<template>
  <Transition name="sr-glass-pop">
    <div v-if="visible" ref="cardRef" class="sr-hover-dict sr-glass" :class="{ 'is-compact sr-glass-pill': loading || status !== 'ok' }" :style="{ left: `${pos.left}px`, top: `${pos.top}px` }" @mouseenter="emit('enter')" @mouseleave="emit('leave')" @mousedown.stop>
      <header class="sr-glass-head sr-hd-head" @pointerdown="startGlassDrag($event, cardRef || null)">
        <div class="sr-hd-word-wrap">
          <span class="sr-hd-word">{{ cardData?.word || word }}</span>
          <span v-if="phoneticText" class="sr-chip">{{ phoneticText }}</span>
          <button v-if="audioUrl" type="button" class="sr-btn--icon sr-hd-audio-btn" :title="t('dictPronounce', '发音')" @click="play(audioUrl)">
            <svg viewBox="0 0 24 24" width="11" height="11"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /></svg>
          </button>
        </div>
        <div class="sr-hd-actions">
          <span v-if="dictName" class="sr-hd-src">{{ dictName }}</span>
          <button type="button" class="sr-btn sr-btn--sm" :class="{ 'sr-btn--ok': copied }" :title="copied ? t('copied', '已复制') : t('copy', '复制')" @click="copyText">
            <svg v-if="!copied" viewBox="0 0 24 24" width="11" height="11"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
            <svg v-else viewBox="0 0 24 24" width="11" height="11"><polyline points="20 6 9 17 4 12" /></svg>
          </button>
          <button type="button" class="sr-btn sr-btn--sm sr-btn--accent" :title="t('dictExpandTitle', '展开完整词典 (D)')" @click="emit('expand', word)">{{ t('dictExpandShort', '详') }}</button>
        </div>
      </header>
      <div class="sr-hd-body">
        <div v-if="loading" class="sr-hd-state"><span class="sr-hd-spin" /><span>{{ t('dictQuerying', '查询中…') }}</span></div>
        <div v-else-if="status === 'error'" class="sr-hd-state is-err">{{ message || t('dictQueryFailed', '查询失败') }}</div>
        <div v-else-if="status !== 'ok' || !data" class="sr-hd-state">{{ t('dictNotFoundShort', '未找到「{word}」', { word }) }}</div>
        <div v-else-if="'isMdx' in data" :key="`hmdx-${dictId}-${word}`" :ref="el => mountMdx(el as HTMLElement | null, data as MdxEntryData)" class="sr-hd-mdx sr-scroll-clean" />
        <div v-else-if="cardData" @click="onCardClick">
          <div v-if="(cardData.phonetics?.length || 0) > 1" class="sr-hd-ph-row">
            <span v-for="(p, i) in cardData.phonetics" :key="i" class="sr-chip">{{ p.text }}<button v-if="p.audio" type="button" class="sr-hd-audio" :data-audio="p.audio" :title="t('dictPronounce', '发音')"><svg viewBox="0 0 24 24" width="10" height="10"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /></svg></button></span>
          </div>
          <div v-if="cardData.meanings?.length" class="sr-hd-meanings">
            <div v-for="(m, i) in cardData.meanings.slice(0, 4)" :key="i" class="sr-hd-row">
              <span v-if="m.pos" class="sr-hd-pos" :style="posStyle(m.pos)">{{ m.pos }}</span>
              <span class="sr-hd-def">{{ m.text }}</span>
            </div>
          </div>
          <div v-else-if="cardData.defs?.length" class="sr-hd-raw" v-html="cardData.defs.slice(0, 2).join('')" />
          <div v-else class="sr-hd-state">{{ t('dictNoDefLong', '暂无释义') }}</div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { computeAnchorPosition, startGlassDrag, type RectAnchor } from '@/utils/glassPopover'
import { t } from '@/i18n'
import type { DictCardData } from './online'
import { DICT_POS_COLOR, mountMdxEntry, type DictLookupResult, type MdxEntryData } from './service'

export type HoverAnchor = RectAnchor
const props = defineProps<{ visible: boolean; word: string; anchor: HoverAnchor | null; loading: boolean; status: 'ok' | 'empty' | 'gated' | 'error'; dictId: string; dictName: string; data?: DictLookupResult; message?: string }>()
const emit = defineEmits<{ enter: []; leave: []; expand: [word: string] }>()
const cardRef = ref<HTMLElement>(), pos = ref({ left: -9999, top: -9999 }), copied = ref(false), blobUrls: string[] = []
let copyTimer: ReturnType<typeof setTimeout> | undefined

const posStyle = (p: string) => { const c = DICT_POS_COLOR[p.toLowerCase()] || 'var(--b3-theme-primary,#4285f4)'; return { color: c, background: `color-mix(in srgb,${c} 13%,transparent)`, borderColor: `color-mix(in srgb,${c} 24%,transparent)` } }
const cardData = computed<DictCardData | null>(() => props.data && !('isMdx' in props.data) && !('isIframe' in props.data) ? props.data : null)
const phoneticText = computed(() => cardData.value?.phonetics?.length === 1 ? cardData.value.phonetics[0].text : !cardData.value?.phonetics?.length && cardData.value?.phonetic ? `/${cardData.value.phonetic.replace(/^\/|\/$/g, '')}/` : '')
const audioUrl = computed(() => cardData.value?.phonetics?.find(p => p.audio)?.audio || '')
const updatePosition = () => { if (props.visible && props.anchor) pos.value = computeAnchorPosition(props.anchor, cardRef.value?.offsetWidth || 228, cardRef.value?.offsetHeight || 88) }
watch(() => [props.visible, props.anchor?.left, props.anchor?.top, props.anchor?.bottom, props.loading, props.word, props.data], () => { if (props.visible) { copied.value = false; void nextTick(updatePosition) } }, { immediate: true })

const play = (u?: string) => { if (u) void new Audio(u).play().catch(() => {}) }
const onCardClick = (e: MouseEvent) => play(((e.target as HTMLElement)?.closest?.('[data-audio]') as HTMLElement | null)?.dataset.audio)
const copyText = async () => {
  const text = cardData.value ? [cardData.value.word, phoneticText.value, ...(cardData.value.meanings || []).map(m => (m.pos ? `${m.pos}. ${m.text}` : m.text))].filter(Boolean).join('\n') : `${props.word}\n${cardRef.value?.querySelector('.sr-hd-body')?.textContent?.trim() || ''}`.trim()
  try { await navigator.clipboard.writeText(text); copied.value = true; clearTimeout(copyTimer); copyTimer = setTimeout(() => { copied.value = false }, 1200) } catch {}
}
const MDX_CSS = `:host{display:block;color:var(--b3-theme-on-background,#24292f);font-family:var(--b3-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);font-size:12px;line-height:1.5;word-break:break-word}:where(.mdx-entry p){margin:.2em 0}:where(.mdx-entry ul,.mdx-entry ol){margin:.2em 0;padding-left:1.15em}:where(.mdx-entry img){max-width:100%;height:auto}:where(.mdx-entry a){color:var(--b3-theme-primary,#4285f4);text-decoration:none}`
const mountMdx = (el: HTMLElement | null, entry: MdxEntryData) => { mountMdxEntry(el, entry, { baseCss: MDX_CSS, blobUrls, onEntry: w => emit('expand', w) }); void nextTick(updatePosition) }
onBeforeUnmount(() => { clearTimeout(copyTimer); while (blobUrls.length) URL.revokeObjectURL(blobUrls.pop()!) })
</script>

<style scoped>
.sr-hover-dict{position:fixed;z-index:99999;width:fit-content;min-width:164px;max-width:min(276px,calc(100vw - 20px));max-height:calc(100vh - 24px);display:flex;flex-direction:column;font-family:var(--b3-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);font-size:12px;line-height:1.45;user-select:text}
.sr-hover-dict svg{fill:none!important;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
.sr-hd-head{padding:5px 10px 4px}
.sr-hover-dict.is-compact .sr-hd-head{border-bottom:0;padding-bottom:1px}
.sr-hd-word-wrap{display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0}
.sr-hd-word{font-size:12.5px;font-weight:700;letter-spacing:-.01em;color:var(--b3-theme-on-background);overflow-wrap:anywhere}
.sr-hd-audio-btn{width:18px;height:18px;background:color-mix(in srgb,var(--b3-theme-primary,#4285f4) 12%,transparent);color:var(--b3-theme-primary,#4285f4)}
.sr-hd-actions{display:flex;align-items:center;gap:4px;flex:0 0 auto}
.sr-hd-src{font-size:10px;color:var(--b3-theme-on-surface-variant,#64748b);opacity:.8;max-width:52px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-hd-body{padding:6px 10px 8px}
.sr-hover-dict.is-compact .sr-hd-body{padding-top:2px;padding-bottom:6px}
.sr-hd-state{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--b3-theme-on-surface-variant,#64748b);padding:1px 0}
.sr-hd-state.is-err{color:var(--b3-theme-error,#dc2626)}
.sr-hd-spin{width:10px;height:10px;border:1.5px solid color-mix(in srgb,var(--b3-theme-primary,#4285f4) 25%,transparent);border-top-color:var(--b3-theme-primary,#4285f4);border-radius:50%;animation:sr-hd-spin .65s linear infinite}
@keyframes sr-hd-spin{to{transform:rotate(360deg)}}
.sr-hd-ph-row{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px}
.sr-hd-audio{display:inline-flex;align-items:center;border:0;background:transparent;cursor:pointer;padding:0;color:var(--b3-theme-primary,#4285f4)}
.sr-hd-meanings{display:flex;flex-direction:column;gap:4px}
.sr-hd-row{display:flex;align-items:baseline;gap:5px}
.sr-hd-pos{flex:0 0 auto;padding:0 5px;border-radius:999px;border:1px solid transparent;font-size:10px;font-weight:700;line-height:1.45}
.sr-hd-def,.sr-hd-raw{overflow-wrap:anywhere}
.sr-hd-def{flex:1 1 auto;min-width:0}
.sr-hd-raw{font-size:11.5px}
.sr-hd-mdx{display:block;max-height:46vh;overflow-y:auto}
</style>
