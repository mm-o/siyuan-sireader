import { openGlassWindow } from '@/utils/glassPopover'
import { t } from '@/i18n'
import DictModal from './DictModal.vue'

export { isDesktopFsAvailable } from './io'
export { ONLINE_DICTS, type DictCardData, type OnlineDict } from './online'
export {
  expandLookupCandidates, initDictModule, lookupHoverDict, offlineDictManager, onlineDictManager,
  type HoverLookupResult, type OfflineDict, type OfflineDictFileKey,
} from './service'
export {
  attachEpubHoverDict, hoverDictController, normalizeHoverWord,
  type HoverDictKey,
} from './hover'

export async function openDict(word: string, x?: number, y?: number, _selection?: any) {
  openGlassWindow({
    key: 'dict',
    title: `📖 ${t('dict', '词典')}`,
    anchor: typeof x === 'number' && typeof y === 'number' ? { x, y } : null,
    width: 460,
    height: 520,
    component: DictModal,
    props: { initialWord: word || '' },
  })
}
