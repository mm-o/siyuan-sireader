import { createApp, type App } from 'vue'
import { Dialog } from 'siyuan'
import DictModal from './DictModal.vue'

export { isDesktopFsAvailable } from './io'
export { ONLINE_DICTS, type DictCardData, type OnlineDict } from './online'
export {
  expandLookupCandidates, initDictModule, offlineDictManager, onlineDictManager,
  type OfflineDict, type OfflineDictFileKey,
} from './service'

let activeDialog: Dialog | null = null
let activeApp: App | null = null

export async function openDict(word: string, _x?: number, _y?: number, _selection?: any) {
  activeApp?.unmount()
  activeApp = null
  activeDialog?.destroy()
  activeDialog = null

  const dialog = new Dialog({
    title: '📖 词典',
    content: '<div class="sr-dict-mount" style="height:100%;overflow:hidden;border-radius:0 0 var(--b3-border-radius-b,12px) var(--b3-border-radius-b,12px)"></div>',
    width: '580px',
    height: '640px',
    destroyCallback: () => {
      activeApp?.unmount()
      activeApp = null
      if (activeDialog === dialog) activeDialog = null
    },
  })
  const container = dialog.element.querySelector('.b3-dialog__container') as HTMLElement | null
  if (container) container.style.overflow = 'hidden'
  const body = dialog.element.querySelector('.b3-dialog__body') as HTMLElement | null
  if (body) body.style.overflow = 'hidden'
  activeDialog = dialog
  const mountEl = dialog.element.querySelector('.sr-dict-mount') as HTMLElement | null
  if (mountEl) {
    activeApp = createApp(DictModal, { initialWord: word || '' })
    activeApp.mount(mountEl)
  }
}
