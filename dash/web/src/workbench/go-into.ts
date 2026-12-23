// Who goes to an extension's page has its keys at once, as in an app of its own: from the bar, from Ctrl K, from a
// file's or a run's menu. A frame does not take them by itself, and nothing in it hears a key before.
import { focusPanel } from './panel-focus'
import { isExtensionPanelId } from './registry'
import type { WorkbenchStore } from './store'

// goInto opens a panel and gives it the keys. tell is what its page hears then, once it has them: it may put the focus
// on a field of its own.
export function goInto(store: WorkbenchStore, panel: string, tell?: () => void, beside = false) {
  if (beside) store.openPanelBeside(panel)
  else store.openPanel(panel)
  focusPanel(panel, tell)
}

// intoFront gives the keys to the extension's page that the user has just gone to, if one is in front.
export function intoFront(store: WorkbenchStore) {
  const front = store.frontPanel()?.id
  if (front && isExtensionPanelId(front)) focusPanel(front)
}
