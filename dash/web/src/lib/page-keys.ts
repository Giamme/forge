// The keys that read on (Page Down and Page Up, the space bar, Home, End, the arrows) scroll the page that shows, though
// they are on its tab above it, or on its panel. The extensions' pages do so by the same rules, which stand in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { readOn as read } from '../../../internal/extensions/kit/page-keys.js'
import { onlyRead } from './pressed'

type Read = (win: Window, how: { place: (at: Element) => Element; rowsOf: (part: Element) => HTMLElement | null; taken: () => void }) => () => void

const shows = (el: Element | null) => (el?.getClientRects().length ? el : null)

// What has the keys says what they are for: a menu or a dialog that is open, its own panel, or else the one in front.
function placeOf(at: Element): Element {
  const doc = at.ownerDocument
  return at.closest('[data-base-ui-portal]') ?? at.closest('.dv-groupview') ?? shows(doc.querySelector('.dv-groupview.dv-active-group')) ?? doc.querySelector('main') ?? doc.body
}

// A table with rows (components/data-grid) stands alone in the part that scrolls it.
function rowsOf(part: Element): HTMLElement | null {
  const table = part.firstElementChild
  return table?.matches('[role="grid"], [role="treegrid"]') && table.querySelector('[data-row]') ? (table as HTMLElement) : null
}

// readOn does so in a window until what it returns is called.
export const readOn = (win: Window) => (read as Read)(win, { place: placeOf, rowsOf, taken: () => onlyRead(win.document) })
