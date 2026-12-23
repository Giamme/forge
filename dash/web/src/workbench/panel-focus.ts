// Where the keys go when a panel takes the focus by a key (Alt Shift arrows) or opens for typing: its
// tab, unless the panel says otherwise. A terminal tile sends them into its terminal, an extension's panel
// into its page.
type Focus = (then?: () => void) => void // then: what waits until the panel has them

const LATEST = 15_000 // ms after which a panel that comes is no longer the one the user waits for
const handlers = new Map<string, Focus>()
let wanted: { panel: string; until: number } | null = null

// onPanelFocus says how a panel takes the keys; a panel asked for before it could is given them then, unless
// the user pressed something else meanwhile.
export function onPanelFocus(panel: string, focus: Focus): () => void {
  handlers.set(panel, focus)
  if (wanted?.panel === panel) {
    if (performance.now() < wanted.until) queueMicrotask(focus)
    wanted = null
  }
  return () => {
    if (handlers.get(panel) === focus) handlers.delete(panel)
  }
}

// focusPanel gives a panel the keys, now or once it says how; false when it has not said yet. then is done
// once the panel has them, and at once where that is not known.
export function focusPanel(panel: string, then?: () => void): boolean {
  const focus = handlers.get(panel)
  if (focus) {
    focus(then)
    return true
  }
  wanted = { panel, until: performance.now() + LATEST }
  document.addEventListener('pointerdown', () => (wanted = null), { capture: true, once: true })
  then?.()
  return false
}

// fields has, for a group of panels, the field one was writing in when a key left it.
const fields = new WeakMap<HTMLElement, HTMLElement>()

// leaveGroup is told that a key is about to take the focus from a group.
export function leaveGroup(group: HTMLElement) {
  const at = document.activeElement
  if (at instanceof HTMLElement && at.matches('input, textarea, select') && group.contains(at)) fields.set(group, at)
  else fields.delete(group)
}

// focusGroup gives a group the keys: the field they left, else the tab of its panel (pageTab: in the page
// header), else the panel, on a page that shows no tabs (New run has steps); Tab goes on to its controls.
export function focusGroup(group: HTMLElement, pageTab: HTMLElement | null) {
  const places = [fields.get(group), pageTab, group.querySelector<HTMLElement>('.dv-tab.dv-active-tab'), group.querySelector<HTMLElement>('.dv-content-container')]
  fields.delete(group)
  for (const place of places) {
    place?.focus()
    if (place && document.activeElement === place) return // what is gone or hidden takes no focus
  }
}

const sidebar = () => document.querySelector<HTMLElement>('[data-slot="sidebar"]')

export const inSidebar = (): boolean => !!sidebar()?.contains(document.activeElement)

// focusSidebar gives the sidebar the keys, on the row of what the page shows or in its filter; false when
// none shows. The border of the active panel goes out then: the keys are not in it (dock.css).
export function focusSidebar(): boolean {
  const side = sidebar()
  const place = side?.querySelector<HTMLElement>('[data-slot="side-row"][aria-current="page"]') ?? side?.querySelector<HTMLElement>('input')
  if (!place) return false
  place.focus()
  document.documentElement.dataset.keyboard = 'tab'
  return true
}

// keepFocus makes a change of the page's layout that is not the user's, and leaves the keys where they
// were: splitting a tile moves it in the page, and a field that is moved loses the keys and its caret.
export function keepFocus<T>(change: () => T): T {
  const field = document.activeElement
  const text = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null
  const caret = text && ([text.selectionStart, text.selectionEnd, text.selectionDirection ?? undefined] as const)
  try {
    return change()
  } finally {
    if (field instanceof HTMLElement && field.isConnected && document.activeElement !== field) {
      field.focus({ preventScroll: true })
      // A number or a date field has no caret to say (null).
      if (caret && caret[0] !== null) text.setSelectionRange(...caret)
    }
  }
}

// takesFocus says whether a panel takes the keys its own way.
export function takesFocus(panel: string): boolean {
  return handlers.has(panel)
}
