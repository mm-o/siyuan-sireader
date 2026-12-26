<template>
  <div class="tr-root">
    <div class="tr-body sr-scroll-clean">
      <div class="tr-section">
        <div class="tr-head"><span>{{ props.i18n?.sourceText || 'Source text' }}</span></div>
        <div class="tr-text tr-src sr-field sr-scroll-clean">{{ text }}</div>
      </div>
      <div class="tr-section">
        <div class="tr-head">
          <span>{{ props.i18n?.translatedText || 'Translation' }}</span>
          <select v-model="tgt" class="b3-select tr-select" :aria-label="props.i18n?.targetLanguage || 'Target language'" @change="translate">
            <option v-for="[code, name] in langs" :key="code" :value="code">{{ name }}</option>
          </select>
        </div>
        <div class="tr-text tr-tgt sr-field sr-scroll-clean">{{ loading ? (props.i18n?.translating || 'Translating...') : (result || props.i18n?.translationFailed || 'Translation failed') }}</div>
      </div>
    </div>
    <div class="tr-footer sr-glass-foot">
      <div class="tr-controls">
        <span>{{ props.i18n?.translationEngine || 'Translation engine' }}</span>
        <select v-model="eng" class="b3-select tr-select" :aria-label="props.i18n?.translationEngine || 'Translation engine'" @change="setEngine">
          <option v-for="(engine, key) in engines" :key="key" :value="key">{{ engine.name }}</option>
        </select>
      </div>
      <button v-if="props.onAddToAnnotation" class="sr-btn sr-btn--accent" :disabled="loading || !result || adding || added" @click="addToAnnotation">
        {{ added ? (props.i18n?.annotationAdded || 'Annotation added') : (adding ? (props.i18n?.adding || 'Adding...') : (props.i18n?.addAsAnnotation || 'Add as annotation')) }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { translators } from '@/utils/translator'

const props = defineProps<{ text: string; onAddToAnnotation?: (translation: string) => void | Promise<void>; i18n?: any }>()

const langs = [['zh-CN', '中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'], ['ru', 'Русский']]
const engines = translators
const tgt = ref('zh-CN')
type EngineKey = keyof typeof translators
const getEngine = (): EngineKey => {
  const key = (window as any).__sireader_settings?.translation?.engine as EngineKey
  return key && engines[key] ? key : 'azure'
}
const eng = ref<EngineKey>(getEngine())
const result = ref('')
const loading = ref(false)
const adding = ref(false)
const added = ref(false)

const translate = async () => {
  loading.value = true
  added.value = false
  try { result.value = await engines[eng.value].translate(props.text, tgt.value) }
  catch { result.value = '' }
  finally { loading.value = false }
}
const setEngine = async () => {
  const settings = (window as any).__sireader_settings
  if (settings) {
    settings.translation = { ...(settings.translation || {}), engine: eng.value }
    ;(await import('@/composables/useSetting')).settingsManager.save(settings).catch(() => {})
  }
  translate()
}
const addToAnnotation = async () => {
  if (!props.onAddToAnnotation || !result.value || adding.value) return
  adding.value = true
  try { await props.onAddToAnnotation(result.value); added.value = true } finally { adding.value = false }
}

watch(() => props.text, () => {
  eng.value = getEngine()
  void translate()
}, { immediate: true })
</script>

<style scoped>
.tr-root{display:flex;flex-direction:column;min-height:0;max-height:100%}
.tr-body{display:flex;flex-direction:column;min-height:0;overflow-y:auto}
.tr-section{display:flex;flex-direction:column;gap:4px}
.tr-section+.tr-section{margin-top:8px}
.tr-head{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--b3-theme-on-surface-variant);font-weight:600}
.tr-text{font-size:12.5px;line-height:1.52;overflow-y:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:7px 9px}
.tr-src{max-height:min(24vh,220px)}
.tr-tgt{max-height:min(42vh,380px)}
.tr-footer{margin-top:8px}
.tr-controls{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--b3-theme-on-surface-variant)}
.tr-select{width:118px;height:24px;border-radius:999px;padding:0 9px;font-size:11px}
</style>
