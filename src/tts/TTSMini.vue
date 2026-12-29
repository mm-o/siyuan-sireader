<template>
  <Transition name="tts-fade">
    <section
      v-if="visible"
      ref="popupRef"
      class="tts-mini"
      :class="{ expanded }"
      role="status"
      :aria-label="tts.title.value || props.i18n?.ttsControl || 'Reading controls'"
      @click.stop
    >
      <div class="tts-mini-bar">
        <button
          class="tts-mini-main"
          :aria-expanded="expanded"
          :aria-label="props.i18n?.expandTts || 'Expand reading controls'"
          @click="expanded = !expanded"
        >
          <span class="tts-mini-cover">
            <img
              v-if="coverUrl"
              :src="coverUrl"
              :alt="tts.title.value || props.i18n?.cover || 'Cover'"
              loading="lazy"
              decoding="async"
              @error="coverUrl = ''"
            >
            <svg v-else aria-hidden="true"><use xlink:href="#lucide-volume-2" /></svg>
          </span>
          <span class="tts-mini-info">
            <strong>{{ tts.title.value || props.i18n?.ttsReadingTitle || 'Reading aloud' }}</strong>
            <span>{{ tts.currentText.value || statusText }}</span>
          </span>
          <svg class="tts-mini-chevron" :class="{ rotated: expanded }" aria-hidden="true">
            <use xlink:href="#iconDown" />
          </svg>
        </button>

        <div class="tts-mini-tools">
          <button :aria-label="props.i18n?.previousSentence || 'Previous sentence'" @click="tts.jump(-1)">
            <svg><use xlink:href="#iconLeft" /></svg>
          </button>
          <button
            class="primary"
            :aria-label="tts.isActive.value && !tts.paused.value ? (props.i18n?.pause || 'Pause') : (props.i18n?.play || 'Play')"
            @click="playOrPause"
          >
            <svg><use :xlink:href="tts.isActive.value && !tts.paused.value ? '#iconPause' : '#iconPlay'" /></svg>
          </button>
          <button :aria-label="props.i18n?.nextSentence || 'Next sentence'" @click="tts.jump(1)">
            <svg><use xlink:href="#iconRight" /></svg>
          </button>
          <button :aria-label="props.i18n?.ttsStop || 'Stop reading'" @click="stop">
            <svg><use xlink:href="#iconClose" /></svg>
          </button>
        </div>
      </div>

      <div v-if="expanded" class="tts-mini-panel">
        <div class="tts-mini-current">{{ tts.currentText.value || props.i18n?.readyToRead || 'Ready to read' }}</div>
        <details v-if="ttsSettings" class="tts-mini-settings">
          <summary>{{ props.i18n?.ttsSettings || 'Reading settings' }}</summary>
          <div class="tts-mini-fields">
            <label class="wide">
              <span>{{ props.i18n?.voice || 'Voice' }}</span>
              <select
                class="b3-select"
                :value="ttsSettings.voice"
                @focus="loadVoices"
                @change="update('voice', ($event.target as HTMLSelectElement).value)"
              >
                <option v-if="loadingVoices" disabled>{{ props.i18n?.loading || 'Loading...' }}</option>
                <option v-if="currentFallbackVoice" :value="currentFallbackVoice.name">
                  {{ currentFallbackVoice.displayName }}
                </option>
                <optgroup v-if="customVoices.length" :label="props.i18n?.ttsCustomNeuralVoices || '自定义神经语音'">
                  <option v-for="v in customVoices" :key="v.name" :value="v.name">
                    {{ v.displayName || v.name }}
                  </option>
                </optgroup>
                <optgroup v-if="localVoices.length" :label="props.i18n?.ttsLocalVoices || '系统本机语音'">
                  <option v-for="v in localVoices" :key="v.name" :value="v.name">
                    {{ v.displayName || v.name }}
                  </option>
                </optgroup>
                <optgroup v-if="offlineVoices.length" :label="props.i18n?.ttsOfflineModels || '离线神经模型'">
                  <option v-for="v in offlineVoices" :key="v.name" :value="v.name">
                    {{ v.displayName || v.name }}
                  </option>
                </optgroup>
                <optgroup v-if="favoriteOnlineVoices.length" :label="props.i18n?.ttsFavoriteOnlineVoices || '在线收藏语音'">
                  <option v-for="v in favoriteOnlineVoices" :key="v.name" :value="v.name">
                    {{ v.displayName || v.name }}
                  </option>
                </optgroup>
              </select>
            </label>

            <label>
              <span>{{ props.i18n?.ttsRate || 'Speech rate' }} <b>{{ Number(ttsSettings.rate || 1).toFixed(1) }}x</b></span>
              <input
                class="b3-slider"
                type="range"
                min="0.5"
                max="2"
                step="0.1"
                :value="ttsSettings.rate || 1"
                @input="update('rate', Number(($event.target as HTMLInputElement).value))"
              >
            </label>

            <label>
              <span>{{ props.i18n?.ttsPitch || 'Pitch' }} <b>{{ Number(ttsSettings.pitch || 1).toFixed(1) }}</b></span>
              <input
                class="b3-slider"
                type="range"
                min="0.5"
                max="1.5"
                step="0.1"
                :value="ttsSettings.pitch || 1"
                @input="update('pitch', Number(($event.target as HTMLInputElement).value))"
              >
            </label>

            <label>
              <span>{{ props.i18n?.ttsSentenceGap || 'Sentence gap' }} <b>{{ Number(ttsSettings.sentenceGap || 0).toFixed(1) }}s</b></span>
              <input
                class="b3-slider"
                type="range"
                min="0"
                max="3"
                step="0.1"
                :value="ttsSettings.sentenceGap || 0"
                @input="update('sentenceGap', Number(($event.target as HTMLInputElement).value))"
              >
            </label>

            <label>
              <span>{{ props.i18n?.ttsParagraphGap || 'Paragraph gap' }} <b>{{ Number(ttsSettings.paragraphGap ?? 0.3).toFixed(1) }}s</b></span>
              <input
                class="b3-slider"
                type="range"
                min="0"
                max="5"
                step="0.1"
                :value="ttsSettings.paragraphGap ?? 0.3"
                @input="update('paragraphGap', Number(($event.target as HTMLInputElement).value))"
              >
            </label>
          </div>
        </details>
      </div>
    </section>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { settingsManager, type ReaderSettings } from '@/composables/useSetting'
import { bookshelfManager } from '@/bookshelf/bookshelf'
import { getTTSController } from './TTSPlayer'
import { OfflineTTSManager } from './OfflineTTS'
import { parseCustomTTSVoices } from './offlineTTSModels'
import type { TTSVoice } from './TTSEngine'

type VoiceOption = Omit<TTSVoice, 'gender'> & { isOffline?: boolean; gender?: 'Male' | 'Female' }

const props = defineProps<{ i18n?: any }>()
const tts = getTTSController()
const offlineManager = new OfflineTTSManager()

const visible = ref(false)
const expanded = ref(false)
const popupRef = ref<HTMLElement>()
const settings = ref<ReaderSettings | null>((window as any).__sireader_settings || null)
const coverUrl = ref('')
const localVoices = ref<VoiceOption[]>([])
const offlineVoices = ref<VoiceOption[]>([])
const loadingVoices = ref(false)
let loadedVoicesOnce = false
let saveTimer: number | undefined

const ttsSettings = computed(() => settings.value?.tts || null)

const statusText = computed(() => {
  if (tts.paused.value) return props.i18n?.ttsPaused || 'Paused'
  if (tts.status.value === 'loading-model') return props.i18n?.ttsLoadingModel || '正在加载离线模型…'
  if (tts.status.value === 'synthesizing') return props.i18n?.ttsSynthesizing || '正在合成语音…'
  return props.i18n?.ttsReading || 'Reading aloud'
})

const customVoices = computed<VoiceOption[]>(() => parseCustomTTSVoices(ttsSettings.value?.customApi))

const favoriteOnlineVoices = computed<VoiceOption[]>(() => {
  const favorites = settings.value?.tts?.favoriteVoices || []
  const known = new Set([...customVoices.value, ...localVoices.value, ...offlineVoices.value].map(v => v.name))
  return favorites.filter(v => !known.has(v.name))
})

const currentFallbackVoice = computed(() => {
  const current = ttsSettings.value?.voice
  if (!current) return null
  const all = [...customVoices.value, ...localVoices.value, ...offlineVoices.value, ...favoriteOnlineVoices.value]
  return all.some(v => v.name === current) ? null : { name: current, displayName: current }
})

const position = () => nextTick(() => {
  const btn = document.querySelector('[data-tts-btn], #tts-btn') as HTMLElement | null
  if (!btn || !popupRef.value) return
  const rect = btn.getBoundingClientRect()
  popupRef.value.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`
  popupRef.value.style.bottom = `${Math.max(8, window.innerHeight - rect.top + 8)}px`
})

const syncSettings = (e?: Event) => {
  settings.value = (e as CustomEvent)?.detail || (window as any).__sireader_settings || settings.value
}

const loadCover = async () => {
  const info = (window as any).__sireader_bookInfo
  if (info?.cover) {
    coverUrl.value = bookshelfManager.getCoverUrl(info)
    return
  }
  const url = (window as any).__currentBookUrl
  if (!url) return
  try {
    const book = await bookshelfManager.getBook(url)
    if (book) coverUrl.value = bookshelfManager.getCoverUrl(book)
  } catch {}
}

const toggle = (event?: Event) => {
  const open = (event as CustomEvent)?.detail?.open
  visible.value = open === true ? true : !visible.value
  if (visible.value) {
    syncSettings()
    loadCover()
    position()
  }
}

const clickOut = (e: MouseEvent) => {
  const target = e.target as HTMLElement | null
  if (!target?.closest('[data-tts-btn], #tts-btn, .tts-mini')) {
    visible.value = false
    expanded.value = false
  }
}

const stop = () => {
  tts.destroy()
  visible.value = false
  expanded.value = false
}

const playOrPause = () => {
  if (tts.isActive.value) tts.togglePause()
  else window.dispatchEvent(new CustomEvent('tts:start-reader'))
}

const loadVoices = async () => {
  if (loadingVoices.value || loadedVoicesOnce) return
  loadingVoices.value = true
  try {
    const [{ loadLocalVoices }, models] = await Promise.all([
      import('./TTSEngine'),
      offlineManager.list(),
    ])
    localVoices.value = await loadLocalVoices()
    offlineVoices.value = models.filter(m => m.installed).flatMap(m => offlineManager.voices(m))
    loadedVoicesOnce = true
  } finally {
    loadingVoices.value = false
  }
}

const saveSettings = () => {
  if (!settings.value) return
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    if (settings.value) settingsManager.save(settings.value).catch(() => {})
  }, 200)
}

const update = (key: string, value: unknown) => {
  if (!settings.value?.tts) return
  ;(settings.value.tts as any)[key] = value
  tts.updateConfig(settings.value.tts)
  saveSettings()
}

watch(tts.isActive, active => {
  if (!active) {
    visible.value = false
    expanded.value = false
  }
})

onMounted(() => {
  if (!settings.value) settingsManager.get().then(v => { settings.value = v }).catch(() => {})
  window.addEventListener('tts:toggle-mini', toggle)
  window.addEventListener('sireaderSettingsUpdated', syncSettings)
  window.addEventListener('resize', position)
  document.addEventListener('click', clickOut)
})

onUnmounted(() => {
  clearTimeout(saveTimer)
  window.removeEventListener('tts:toggle-mini', toggle)
  window.removeEventListener('sireaderSettingsUpdated', syncSettings)
  window.removeEventListener('resize', position)
  document.removeEventListener('click', clickOut)
})
</script>

<style scoped>
.tts-mini {
  position: fixed;
  z-index: 99999;
  width: min(340px, calc(100vw - 16px));
  overflow: hidden;
  border: 1px solid var(--b3-border-color);
  border-radius: 12px;
  background: var(--b3-theme-surface);
  color: var(--b3-theme-on-surface);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
}

.tts-mini-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 6px;
}

.tts-mini-main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 8px;
  border: 0;
  padding: 2px 4px;
  border-radius: 8px;
  background: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.tts-mini-main:hover {
  background: var(--b3-theme-background-light);
}

.tts-mini-cover {
  display: flex;
  width: 30px;
  height: 30px;
  flex: none;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 7px;
  background: var(--b3-theme-background-light);
  color: var(--b3-theme-primary);
}

.tts-mini-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.tts-mini-cover svg {
  width: 16px;
  height: 16px;
}

.tts-mini-info {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.tts-mini-info strong,
.tts-mini-info span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tts-mini-info strong {
  font-size: 12px;
  font-weight: 600;
}

.tts-mini-info span {
  font-size: 11px;
  color: var(--b3-theme-on-surface-variant);
}

.tts-mini-chevron {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--b3-theme-on-surface-variant);
  transition: transform 0.18s ease;
}

.tts-mini-chevron.rotated {
  transform: rotate(180deg);
}

.tts-mini-tools {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
}

.tts-mini-tools button {
  display: flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--b3-theme-on-surface-variant);
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.tts-mini-tools button:hover {
  background: var(--b3-theme-background-light);
  color: var(--b3-theme-primary);
}

.tts-mini-tools button.primary {
  background: var(--b3-theme-primary);
  color: var(--b3-theme-on-primary);
}

.tts-mini-tools button.primary:hover {
  filter: brightness(1.06);
}

.tts-mini-tools svg {
  width: 15px;
  height: 15px;
}

.tts-mini-panel {
  border-top: 1px solid var(--b3-border-color);
  padding: 9px 11px 10px;
}

.tts-mini-current {
  max-height: 52px;
  overflow: auto;
  font-size: 12px;
  line-height: 1.55;
  color: var(--b3-theme-on-surface-variant);
}

.tts-mini-settings {
  margin-top: 8px;
  border-top: 1px solid var(--b3-border-color);
}

.tts-mini-settings summary {
  padding: 7px 0 4px;
  cursor: pointer;
  font-size: 11px;
  color: var(--b3-theme-on-surface-variant);
  user-select: none;
}

.tts-mini-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding-top: 4px;
}

.tts-mini-fields label {
  display: grid;
  gap: 4px;
  font-size: 11px;
  color: var(--b3-theme-on-surface-variant);
}

.tts-mini-fields label.wide {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
}

.tts-mini-fields .wide select {
  min-width: 0;
  flex: 1;
  height: 28px;
}

.tts-mini-fields label span {
  display: flex;
  justify-content: space-between;
}

.tts-mini-fields b {
  font-weight: 500;
  color: var(--b3-theme-on-surface);
}

.tts-fade-enter-active,
.tts-fade-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.tts-fade-enter-from,
.tts-fade-leave-to {
  opacity: 0;
  transform: translateY(5px);
}

@media (max-width: 380px) {
  .tts-mini-fields {
    grid-template-columns: 1fr;
  }

  .tts-mini-fields label.wide {
    grid-column: auto;
  }
}
</style>
