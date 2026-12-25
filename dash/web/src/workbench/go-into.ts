// Who goes to an extension's page has its keys at once, as in an app of its own: from the bar, from Ctrl K, from a
// file's or a run's menu. A frame does not take them by itself, and nothing in it hears a key before. Who goes to a chat,
// or to write a goal, has them in the field.
import { focusPanel, writtenIn } from './panel-focus'
import { isExtensionPanel, isExtensionPanelId, registry } from './registry'
import type { WorkbenchStore } from './store'

// goInto opens a panel and gives it the keys. about is what it is opened with: a tab of the runs' pages shows on the page
// of the run that it names.
export function goInto(store: WorkbenchStore, panel: string, { beside = false, about }: { beside?: boolean; about?: unknown } = {}) {
  const def = registry.get(panel)
  const run = isExtensionPanel(def) && def.scope === 'run' && (about as { run?: unknown } | null | undefined)?.run
  if (beside) store.openPanelBeside(panel)
  else if (typeof run === 'string') store.openOnRun(panel, run)
  else store.openPanel(panel)
  focusPanel(panel)
}

// intoFront gives the keys to what is in front, if it takes them: an extension's page, or a field to write in, that the user
// has just gone to.
export function intoFront(store: WorkbenchStore) {
  const front = store.frontPanel()?.id
  if (front && (isExtensionPanelId(front) || writtenIn(front))) focusPanel(front)
}
