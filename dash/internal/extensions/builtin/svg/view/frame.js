// frame.js: the box around what is picked, as a hand takes hold of it: upright around several elements, turned with the
// one that is turned.
import { boxOfAll } from '../doc/edit.js'
import { boxIn, insideOf, ownMatrix } from '../doc/measure.js'
import { apply, invert, NONE } from '../geo/matrix.js'

export const SIDES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

// frameOf answers {box, m, turned}: a box in coordinates of its own, and the transform from there to the drawing's.
export function frameOf(drawing, nodes) {
  if (!nodes.length) return null
  if (nodes.length === 1) {
    const [node] = nodes
    const m = insideOf(drawing, node)
    const back = (Math.abs(m[1]) > 1e-9 || Math.abs(m[2]) > 1e-9) && invert(ownMatrix(drawing, node))
    const box = back && boxIn(drawing, node, back)
    if (box) return { box, m, turned: true }
  }
  const box = boxOfAll(drawing, nodes)
  return box && { box, m: NONE, turned: false }
}

// spotOf is the place of a side or a corner of a frame in the drawing.
export function spotOf({ box, m }, side) {
  const x = box.x + box.width * (side.includes('e') ? 1 : side.includes('w') ? 0 : 0.5)
  const y = box.y + box.height * (side.includes('s') ? 1 : side.includes('n') ? 0 : 0.5)
  return apply(m, [x, y])
}

// sized is the box a drag of one of its sides makes: from its middle with alt, in its proportions with even, no smaller
// than least. A side of no length stays so.
export function sized(from, side, by, { even = false, alt = false, least = 0.01 } = {}) {
  const e = side.includes('e') ? 1 : side.includes('w') ? -1 : 0
  const s = side.includes('s') ? 1 : side.includes('n') ? -1 : 0
  const twice = alt ? 2 : 1
  let width = from.width > 0 ? Math.max(least, from.width + by.x * e * twice) : 0
  let height = from.height > 0 ? Math.max(least, from.height + by.y * s * twice) : 0
  if (even && width && height) {
    const ratio = from.width / from.height
    if (!s || (e && width / height > ratio)) height = width / ratio
    else width = height * ratio
  }
  const x = alt || !e ? from.x + (from.width - width) / 2 : e < 0 ? from.x + from.width - width : from.x
  const y = alt || !s ? from.y + (from.height - height) / 2 : s < 0 ? from.y + from.height - height : from.y
  return { x, y, width, height }
}

const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']
const WAYS = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 }
// cursorOf is the arrow that says which way a side of a frame goes.
export function cursorOf({ m }, side) {
  const turn = (Math.atan2(m[1], m[0]) * 180) / Math.PI
  return CURSORS[(((Math.round((WAYS[side] + turn) / 45) % 4) + 4) % 4)]
}
