// pins.js: what a free thing holds on to when the box it stands in gets wider or higher: its left, its right, both, or the
// middle; its top and its bottom alike. Two lists in the right pane say it, and dashed lines show it on the canvas.
import { html, live, nothing } from '../~kit/html.js'
import { middle } from '../~kit/snap.js'
import { pinOf, roomOf, setPin } from '../doc/box.js'
import { isRoot } from '../doc/edit.js'

const PINS = {
  x: {
    label: 'What holds it when its box gets wider',
    options: [
      { value: 'near', title: 'Left', says: 'at the left' },
      { value: 'far', title: 'Right', says: 'at the right' },
      { value: 'both', title: 'Left & right', says: 'at both sides' },
      { value: 'middle', title: 'Centre', says: 'at the centre' },
    ],
  },
  y: {
    label: 'What holds it when its box gets higher',
    options: [
      { value: 'near', title: 'Top', says: 'at the top' },
      { value: 'far', title: 'Bottom', says: 'at the bottom' },
      { value: 'both', title: 'Top & bottom', says: 'at the top and the bottom' },
      { value: 'middle', title: 'Middle', says: 'in the middle' },
    ],
  },
}

// pinLists are the two lists for things that all stand free: held is what studio.hold says of each.
export const pinLists = (studio, held) =>
  Object.entries(PINS).map(([axis, { label, options }]) => {
    const [now, ...rest] = held.map((one) => pinOf(one, axis))
    const pin = ({ detail }) => {
      const { says } = options.find((one) => one.value === detail.value)
      studio.adjust(`Hold it ${says}`, (draft, items) => items.forEach((item) => setPin(draft, item.held, axis, detail.value, studio.entry(item.held.rules))))
    }
    return html`<fd-select label=${label} ?disabled=${studio.readOnly} .options=${options} .value=${live(rest.every((one) => one === now) ? now : '')} @change=${pin}></fd-select>`
  })

// ---- on the canvas

const ALONG = [
  ['x', 'width'],
  ['y', 'height'],
]
const OVER = 12 // pixels of the screen that the line of a middle goes past what stands there

// linesOf are the lines from a box to what holds it along an axis, each {axis, at, from, to}: at one place across, from one
// place to another. A middle is a line through the box.
export function linesOf(pin, axis, box, room, over = OVER) {
  const [[at, size], [cross, deep]] = axis === 'x' ? ALONG : [...ALONG].reverse()
  if (pin === 'middle') return [{ axis: cross, at: room[at] + room[size] / 2, from: box[cross] - over, to: box[cross] + box[deep] + over }]
  const line = (from, to) => ({ axis, at: box[cross] + box[deep] / 2, from, to })
  const near = line(room[at], box[at])
  const far = line(box[at] + box[size], room[at] + room[size])
  return (pin === 'both' ? [near, far] : [pin === 'far' ? far : near]).filter(({ from, to }) => to > from)
}

// cutOf is a box as long along each axis as its middle lines are in it: there a line from outside comes to its edge.
export function cutOf(box) {
  const { x, y } = middle(box)
  const [cos, sin] = [Math.cos, Math.sin].map((of) => Math.abs(of(((box.turn ?? 0) * Math.PI) / 180)))
  const [width, height] = [Math.min(box.width / cos, box.height / sin), Math.min(box.height / cos, box.width / sin)]
  return { x: x - width / 2, y: y - height / 2, width, height }
}

// pins draws them for the one free thing that is picked, once something else than its left and its top holds it.
export function pins(canvas) {
  const { studio } = canvas
  const [item] = studio.picked.length === 1 && !studio.gesture ? studio.ready : []
  if (!item?.held.free || isRoot(item.page, item.node)) return nothing
  const { frame, view, key, held } = item
  const box = held.box && !held.lean?.within ? cutOf(held.box) : null
  const of = ALONG.map(([axis]) => pinOf(held, axis))
  if (!box || of.every((pin) => pin === 'near')) return nothing
  const { zoom } = canvas.stage.at
  const room = roomOf(view, key)
  return ALONG.flatMap(([axis], i) => linesOf(of[i], axis, box, room, OVER / zoom)).map((line) => {
    const isAcross = line.axis === 'x'
    const spot = canvas.stage.view(frame.x + (isAcross ? line.from : line.at), frame.y + (isAcross ? line.at : line.from))
    return html`<div class="tie" data-axis=${line.axis} style="transform: translate(${spot.x}px, ${spot.y}px); ${isAcross ? 'width' : 'height'}: ${(line.to - line.from) * zoom}px"></div>`
  })
}
