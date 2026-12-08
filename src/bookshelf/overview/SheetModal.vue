<template>
  <div class="ov-mask" @click.self="emit('close')">
    <div class="ov-sheet" :class="`is-${size}`" role="dialog" aria-modal="true">
      <header class="ov-sheet-head">
        <b>{{ title }}</b>
        <span v-if="subtitle" class="ov-sub">{{ subtitle }}</span>
        <button class="ov-x ariaLabel" type="button" data-position="west" data-tooltip-encoding="none" :aria-label="ariaLabel" @click="emit('close')">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div class="ov-sheet-body">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="ov-sheet-foot">
        <slot name="footer" />
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  subtitle?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  i18n?: any
}>(), { subtitle: '', size: 'md' })

const emit = defineEmits<{ close: [] }>()

const tx = (key: string, fallback: string) => props.i18n?.['overview_' + key] || props.i18n?.[key] || fallback
const ariaLabel = computed(() => tx('close', '关闭'))

const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('close') }
onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<style scoped>
.ov-mask {
  position: absolute; inset: 0; z-index: 30;
  display: flex; justify-content: center; align-items: flex-start;
  padding: 40px 20px 20px;
  background: rgba(16, 24, 40, .22);
  backdrop-filter: blur(2px);
}

.ov-sheet {
  width: 560px; max-width: 100%;
  max-height: 100%;
  display: flex; flex-direction: column;
  background: var(--b3-theme-surface);
  border: 1px solid var(--b3-border-color);
  border-radius: 10px;
  box-shadow: 0 28px 70px -30px rgba(16, 24, 40, .55);
  overflow: hidden;
  animation: ov-sheet-in 170ms cubic-bezier(.2, .8, .2, 1);
}
.ov-sheet.is-sm { width: 400px; }
.ov-sheet.is-md { width: 560px; }
.ov-sheet.is-lg { width: 720px; }
.ov-sheet.is-xl { width: 880px; }

@keyframes ov-sheet-in {
  from { opacity: .5; transform: translateY(-6px) scale(.99); }
  to { opacity: 1; transform: none; }
}

.ov-sheet-head {
  height: 46px; flex: 0 0 auto;
  display: flex; align-items: center; gap: 9px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--b3-border-color);
  background: var(--b3-theme-background);
}
.ov-sheet-head b { font-size: 12.5px; font-weight: 700; letter-spacing: .2px; color: var(--b3-theme-on-background); }
.ov-sub { font-size: 10.5px; color: var(--b3-theme-on-surface-variant); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ov-x {
  margin-left: auto; width: 26px; height: 26px; border: 0; border-radius: 7px;
  display: grid; place-items: center; background: transparent;
  color: var(--b3-theme-on-surface-variant); cursor: pointer; flex: 0 0 auto;
}
.ov-x:hover { background: var(--b3-theme-background); color: var(--b3-theme-on-background); }

.ov-sheet-body { padding: 14px 16px 16px; overflow-y: auto; min-height: 0; flex: 1; background: var(--b3-theme-surface); }
.ov-sheet-body::-webkit-scrollbar { width: 6px; }
.ov-sheet-body::-webkit-scrollbar-thumb { background: var(--b3-border-color); border-radius: 4px; }

.ov-sheet-foot {
  height: 54px; flex: 0 0 auto;
  display: flex; align-items: center; gap: 8px;
  padding: 0 16px; border-top: 1px solid var(--b3-border-color);
  background: var(--b3-theme-background);
}
</style>
