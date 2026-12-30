// slots.js: the slots of a copy on the canvas (doc/slots.js): what is dragged, drawn or put onto a copy that has some goes into
// one, in its flow, and an empty one shows itself while the copy is picked.
import { html, nothing } from '../~kit/html.js'
import { copyIn } from '../doc/home.js'
import { isLocked } from '../doc/edit.js'
import { elements, value } from '../doc/markup.js'
import { giverOf, isBareSlot, isSlot, slotsOf } from '../doc/slots.js'

const LEAST = 24 // px that an empty slot is high and wide, for something to be put there
const ROOM = { width: 110, height: 18 } // px that the words in one take

const isCopy = (node) => value(node, 'data-component') !== null
// isFilledIn says that an element is a slot of a copy, for what stands on the page to fill in.
export const isFilledIn = (node) => isSlot(node) && copyIn(node) !== null

// holderOf is the copy that something put at an element would be lost in, as a part that its component gives it, null for none.
// One without slots takes what it gets, as any box.
export function holderOf(node) {
  const copy = giverOf(node) ?? (isCopy(node) ? node : null)
  return copy && !isFilledIn(node) && slotsOf(copy).size ? copy : null
}

// boxOf is where a slot is, one with nothing in it as large as it takes to point at it; null for one that is not to be seen.
function boxOf(view, node) {
  const box = view.box(node.key)
  if (!box || view.style(node.key)?.display === 'none') return null
  return isBareSlot(view.page, node) ? { ...box, width: Math.max(box.width, LEAST), height: Math.max(box.height, LEAST) } : box
}

// slotAt is the slot of a copy that is the nearest to a point of its page, {node, box}, or without one the first with nothing in
// it, or else the first; null for a copy without any that shows.
export function slotAt(view, copy, p = null) {
  const all = [...slotsOf(copy).values()].filter((node) => !isLocked(node)).flatMap((node) => (boxOf(view, node) ? [{ node, box: boxOf(view, node) }] : []))
  if (!p) return all.find(({ node }) => isBareSlot(view.page, node)) ?? all[0] ?? null
  const far = ({ x, y, width, height }) => Math.hypot(Math.max(x - p.x, 0, p.x - x - width), Math.max(y - p.y, 0, p.y - y - height))
  return all.reduce((best, one) => (best && far(best.box) <= far(one.box) ? best : one), null)
}
export const slotBox = (view, node) => boxOf(view, node)

// empties are the slots with nothing in them that show now: of the copies picked, and those a copy that is picked stands in; and of a
// component, on its own page.
function empties({ items }) {
  const found = new Map()
  for (const { frame, view, page, node } of items) {
    if (!view?.page) continue
    const copy = giverOf(node) ?? copyIn(node)
    const slots = copy ? slotsOf(copy).values() : elements(page.body).flatMap((one) => [...slotsOf(one).values()])
    for (const slot of slots) if (isBareSlot(page, slot)) found.set(`${frame.id} ${slot.key}`, { frame, node: slot, box: boxOf(view, slot) })
  }
  return [...found.values()].filter(({ box }) => box)
}

// slots draws them, while nothing is dragged or written, each a key that picks it: what is put in next goes there.
export function slots(canvas) {
  const { studio } = canvas
  if (!studio.items.length || studio.tool !== 'move' || studio.gesture || studio.editing || studio.readOnly) return nothing
  return empties(studio).map(({ frame, node, box }) => {
    const spot = canvas.screen({ ...box, x: box.x + frame.x, y: box.y + frame.y })
    const item = { frame: frame.id, key: node.key }
    const pick = (event) => (event.stopPropagation(), studio.pick([item]))
    const has = spot.width >= ROOM.width && spot.height >= ROOM.height && !studio.isPicked(item) // its size stands there then
    return html`<button type="button" class="slot" ?data-on=${studio.isPicked(item)} aria-label=${`Put something here: ${value(node, 'data-slot')}`} data-tip=${has ? nothing : 'Put something here'} style="transform: translate(${spot.x}px, ${spot.y}px); width: ${spot.width}px; height: ${spot.height}px" @pointerdown=${(event) => event.stopPropagation()} @click=${pick}>${has ? 'Put something here' : ''}</button>`
  })
}
