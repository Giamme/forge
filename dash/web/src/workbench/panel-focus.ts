// Where the keys go when a panel takes the focus by a key (Alt Shift arrows) or opens for typing: its
// tab, unless the panel says otherwise. A terminal tile sends them into its terminal, an extension's panel into
// its page.
// It answers false while it cannot: a panel whose tab was behind is drawn a frame after it comes to the front.
import { inPopup } from '@/lib/keys-home'

type TakeKeys = () => boolean | void
const handlers = new Map<string, TakeKeys>()
let wanted: { panel: string; free: () => boolean } | null = null

// keysFree, called as a wait begins (a terminal starts, a panel is drawn), says at its end whether what came may take
// the keys: not from a field that the person went to write in since, nor from a dialog or a menu that has opened.
export function keysFree(at = document.activeElement): () => boolean {
  return () => {
    const now = document.activeElement
    if (now === at || !(now instanceof HTMLElement)) return true
    return !now.isContentEditable && !now.matches('input, textarea, select, iframe') && !inPopup(now)
  }
}

// onPanelFocus says how a panel takes the keys; a panel asked for before it could is given them then, unless the
// person went to write somewhere else since.
export function onPanelFocus(panel: string, focus: TakeKeys): () => void {
  handlers.set(panel, focus)
  if (wanted?.panel === panel) {
    const { free } = wanted
    wanted = null
    if (free()) queueMicrotask(() => give(focus))
  }
  return () => {
    if (handlers.get(panel) === focus) handlers.delete(panel)
  }
}

let turn = 0 // of the panel given the keys last

// give has a panel take the keys, in one of the next frames if it cannot now.
function give(focus: TakeKeys, free = keysFree(), mine = ++turn, tries = 10) {
  if (focus() !== false || !tries) return
  requestAnimationFrame(() => {
    if (mine === turn && free()) give(focus, free, mine, tries - 1)
  })
}

// focusPanel gives a panel the keys, now or once it says how; false when it has not said yet.
export function focusPanel(panel: string): boolean {
  const focus = handlers.get(panel)
  if (focus) {
    give(focus)
    return true
  }
  wanted = { panel, free: keysFree() }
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

// focusEmptyView gives the keys to the main key of a page that has no panel (data-main), or on the page of all
// workspaces to the first of them.
export function focusEmptyView() {
  const main = document.querySelector<HTMLElement>('[data-main]') ?? document.querySelector<HTMLElement>('[data-slot="workspaces-home"] [data-opens]')
  main?.focus({ preventScroll: true })
}

// focusEmptyGroup gives the keys to the first key of a group that holds no panel, once it is drawn.
export function focusEmptyGroup(group: HTMLElement) {
  give(() => {
    const key = group.querySelector<HTMLElement>('[data-slot="empty"] button')
    key?.focus({ preventScroll: true })
    return !!key && document.activeElement === key
  })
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

// The app's panels that one goes to in order to write there. They say how they take the keys once they have read what they show.
const WRITTEN_IN = ['terminals', 'chat', 'start-run']

export const writtenIn = (panel: string): boolean => WRITTEN_IN.includes(panel)
