// Tab through an extension's frame where it shows, not where it is in the page.
//
// An extension's panel is drawn over its group, from a layer at the end of the page (registry.ts,
// rendererOf), so in the page's own order its frame comes after every panel: Tab from its group's tab
// went on to the next group and reached the frame only at the very end. Here the frame takes its place
// right after its group's tab and buttons: Tab from the last of them goes into the frame, to its first
// control, and Shift+Tab from what follows the group goes into it at its last control. The kit hands a
// Tab at either end of the frame back (ui.key), and leaveFrame puts the focus where the page goes on.

// TABBABLE is what Tab stops on in the app's own page.
const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]'

// FOCUS_ENTER is the event an extension's frame element is sent to pass the focus on to its page:
// detail {from: 'start' | 'end'}. The frame's component forwards it to the page as focus.entered.
export const FOCUS_ENTER = 'forge-focus-enter'
export type FocusFrom = 'start' | 'end'

// PAGE_HERE is the event an extension's frame element is sent once its page is there: only from then on does
// the page keep the keys that it is given.
export const PAGE_HERE = 'forge-page-here'

interface PanelLike {
  id?: string
  api: { renderer: string }
  view: { content: { element: HTMLElement } }
}
interface GroupLike {
  element: HTMLElement
  activePanel?: PanelLike
}
export interface DockLike {
  groups: GroupLike[]
}

// tabbables lists what Tab stops on under root, in the page's order: shown, enabled, not taken out.
export function tabbables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false
    if (el.closest('[inert], [aria-hidden="true"], [hidden]')) return false
    if (el.tagName === 'SUMMARY' && el.parentElement?.tagName !== 'DETAILS') return false
    return el.getClientRects().length > 0
  })
}

// A Seat is a frame in the Tab order: after the last stop of its group (its tab, its buttons).
interface Seat {
  frame: HTMLIFrameElement
  last: HTMLElement
}

function seats(dock: DockLike): Seat[] {
  const out: Seat[] = []
  for (const group of dock.groups) {
    const panel = group.activePanel
    if (!panel || panel.api.renderer !== 'always') continue
    const frame = panel.view.content.element.querySelector<HTMLIFrameElement>('iframe[data-slot="extension-frame"]')
    // A group whose tabs are hidden (the page's tabs group) has its tabs and buttons in the page
    // header's row, which names the panel in front. Where no row does (an extension's page as an app shows
    // no tabs), its frame comes after the page header.
    let stops = tabbables(group.element)
    if (!stops.length && panel.id) {
      const doc = group.element.ownerDocument
      const row = doc.querySelector<HTMLElement>('[data-slot="page-tabs-row"][data-front]')
      const place = !row ? doc.querySelector<HTMLElement>('[data-slot="page-header"]') : row.dataset.front === panel.id ? row : null
      if (place) stops = tabbables(place)
    }
    const last = stops[stops.length - 1]
    if (frame && last && frame.getClientRects().length > 0) out.push({ frame, last })
  }
  return out
}

// after is the stop that follows el in the page, past the stops inside skip; null at the end.
function after(doc: Document, el: HTMLElement, skip?: Element): HTMLElement | null {
  const all = tabbables(doc)
  for (let i = all.indexOf(el) + 1; i > 0 && i < all.length; i++) {
    if (!skip || !skip.contains(all[i])) return all[i]
  }
  return null
}

// enterFrame puts the focus in a frame and asks its page to take it at one end.
export function enterFrame(frame: HTMLIFrameElement, from: FocusFrom) {
  frame.contentWindow?.focus()
  frame.dispatchEvent(new CustomEvent(FOCUS_ENTER, { detail: { from } }))
}

// tabInto answers a Tab in the app's page: the frame it goes into, and at which end, or null when Tab
// goes on as usual.
export function tabInto(dock: DockLike, doc: Document, active: Element | null, backward: boolean): { frame: HTMLIFrameElement; from: FocusFrom } | null {
  if (!(active instanceof HTMLElement)) return null
  for (const seat of seats(dock)) {
    if (!backward && active === seat.last) return { frame: seat.frame, from: 'start' }
    if (backward && after(doc, seat.last, seat.frame) === active) return { frame: seat.frame, from: 'end' }
  }
  return null
}

// leaveFrame answers a Tab that the frame's page handed back at one of its ends: forward to what follows
// the frame's group (from the end of the page to its start, so that no frame keeps the focus for good),
// backward to the group's last stop. False when the frame has no seat.
export function leaveFrame(dock: DockLike, frame: HTMLIFrameElement, backward: boolean): boolean {
  const seat = seats(dock).find((s) => s.frame === frame)
  if (!seat) return false
  const target = backward ? seat.last : (after(frame.ownerDocument, seat.last, frame) ?? tabbables(frame.ownerDocument)[0])
  if (target instanceof HTMLIFrameElement && target.dataset.slot === 'extension-frame') enterFrame(target, 'start')
  else target.focus()
  return true
}

// leaveInline answers the same Tab for a frame that is in the page where it shows (a piece in one of the
// app's own panels): on to the stop after it, or back to the one before.
export function leaveInline(frame: HTMLIFrameElement, backward: boolean): boolean {
  const all = tabbables(frame.ownerDocument)
  const target = all[all.indexOf(frame) + (backward ? -1 : 1)]
  if (!target || !all.includes(frame)) return false
  target.focus()
  return true
}

// listenForTab makes Tab in the app's page go through the frames as they show. It returns the remover.
export function listenForTab(doc: Document, dock: () => DockLike | null): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return
    const d = dock()
    if (!d) return
    const into = tabInto(d, doc, doc.activeElement, event.shiftKey)
    if (!into) return
    event.preventDefault()
    enterFrame(into.frame, into.from)
  }
  doc.addEventListener('keydown', onKey, true)
  return () => doc.removeEventListener('keydown', onKey, true)
}
