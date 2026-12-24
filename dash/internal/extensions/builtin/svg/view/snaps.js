// snaps.js: where something that a hand moves on the canvas lines up: with the drawing's edges and its middle, with the
// other elements, with the keylines when they show, and with whole units.
import { snap, spread } from '../~kit/snap.js'
import { boxOf, drawnKids, isGroup, viewOf } from '../doc/measure.js'

const REACH = 6 // px from which a thing is drawn to where it lines up
const MANY = 240 // other elements that are looked at

// stepOf is how fine a place is said while a hand moves something: the roundest number that is under a pixel of the screen.
export function stepOf(zoom) {
  const ten = 10 ** Math.floor(Math.log10(1 / zoom) + 1e-9)
  return [5, 2, 1].map((n) => n * ten).find((n) => n * zoom <= 1.0001) ?? ten
}

// gridOf is the grid of whole units, or of halves from near; null where it is too fine to see.
export const gridOf = (zoom) => (zoom >= 28 ? 0.5 : zoom >= 8 ? 1 : null)

// keylinesOf are the shapes that icons of one weight fill, for a drawing that is square: a circle, a square and two
// rectangles, as Material's are, in the same share of any size.
export function keylinesOf({ x, y, width, height }) {
  if (Math.abs(width - height) > width / 100) return null
  const part = (w, h) => ({ x: x + (width * (24 - w)) / 48, y: y + (height * (24 - h)) / 48, width: (width * w) / 24, height: (height * h) / 24 })
  return { circle: part(20, 20), boxes: [part(18, 18), part(16, 20), part(20, 16)] }
}

// placesOf are the boxes that something lines up with: the drawing's own, and those of all the elements but the ones
// that move. A group's parts count for themselves.
export function placesOf(canvas, moving = []) {
  const { studio } = canvas
  const { drawing } = studio.doc
  const view = viewOf(drawing)
  const places = [{ x: view.x, y: view.y, width: view.width, height: view.height }]
  const lines = studio.keylines && keylinesOf(view)
  if (lines) places.push(lines.circle, ...lines.boxes)
  const go = (node) => {
    for (const kid of drawnKids(node)) {
      if (places.length > MANY) return
      if (moving.includes(kid.key)) continue
      if (isGroup(kid)) go(kid)
      else {
        const box = boxOf(drawing, kid)
        if (box) places.push(box)
      }
    }
  }
  go(drawing.root)
  return places
}

const LONG = { x: 'width', y: 'height' }

// lined says how far to move a box for it to line up: {x, y, lines, gaps}, the lines and the even gaps to show. parts are
// the parts of it that move, when not all of it does (snap.js of the kit); free has it line up with nothing. What lines up
// with nothing goes by whole units, where the screen shows one as a few pixels: from where it was (from), for the numbers
// in it to stay as round as they are.
export function lined(canvas, box, places, { free = false, parts = null, from = null } = {}) {
  const { zoom } = canvas.stage.at
  const reach = REACH / zoom
  const loose = free || !canvas.studio.snaps
  const grid = loose ? null : gridOf(zoom)
  const step = loose || grid ? stepOf(zoom) : Math.max(1, stepOf(zoom))
  const got = loose ? { x: 0, y: 0, lines: [] } : snap(box, places, reach, parts ?? undefined)
  // The third of a row stands as far from the second as that from the first, also where the edge of something else is
  // near: the way that is shorter counts.
  const nearer = (axis) => {
    const cross = axis === 'x' ? 'y' : 'x'
    const at = spread({ ...box, [cross]: box[cross] + got[cross] }, places, reach)
    return at.gaps.some((gap) => gap.axis === axis) && Math.abs(at[axis]) < Math.abs(got[axis]) - reach / 60
  }
  if (!loose && !parts) {
    for (const axis of ['x', 'y']) {
      if (!got.lines.some((line) => line.axis === axis) || !nearer(axis)) continue
      got[axis] = 0
      got.lines = got.lines.filter((line) => line.axis !== axis)
    }
  }
  const even = loose || parts ? { gaps: [] } : spread({ ...box, x: box.x + got.x, y: box.y + got.y }, places, reach)
  const out = { x: 0, y: 0, lines: got.lines, gaps: [] }
  for (const axis of ['x', 'y']) {
    if (parts && !parts[axis].length) continue
    const gaps = even.gaps.filter((gap) => gap.axis === axis)
    if (got.lines.some((line) => line.axis === axis)) out[axis] = got[axis]
    else if (gaps.length) {
      out[axis] = got[axis] + even[axis]
      out.gaps.push(...gaps)
    } else {
      const at = box[axis] + box[LONG[axis]] * (parts?.[axis][0] ?? 0)
      const near = grid && Math.round(at / grid) * grid
      const was = from?.[axis] ?? 0
      out[axis] = (grid && Math.abs(near - at) <= reach ? near : was + Math.round((at - was) / step) * step) - at
    }
  }
  return out
}

// spotAt is a place under the pointer, lined up as a box of no size is: {x, y, lines}.
export function spotAt(canvas, { x, y }, places, { free = false } = {}) {
  const got = lined(canvas, { x, y, width: 0, height: 0 }, places, { free, parts: { x: [0], y: [0] } })
  return { x: x + got.x, y: y + got.y, lines: got.lines }
}

// straight keeps a place on the nearest of the eight ways from another.
export function straight(from, to) {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const way = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4
  const long = dx * Math.cos(way) + dy * Math.sin(way)
  return { x: from.x + long * Math.cos(way), y: from.y + long * Math.sin(way) }
}

// along is that place, lined up as far as the way it is on lets it: {x, y, lines}.
export function along(canvas, from, to, places, how) {
  const end = straight(from, to)
  const [dx, dy] = [end.x - from.x, end.y - from.y]
  const spot = spotAt(canvas, end, places, how)
  const flat = Math.abs(dy) < Math.abs(dx) / 1e6
  const upright = Math.abs(dx) < Math.abs(dy) / 1e6
  if (flat) return { x: spot.x, y: from.y, lines: spot.lines.filter((line) => line.axis === 'x') }
  if (upright) return { x: from.x, y: spot.y, lines: spot.lines.filter((line) => line.axis === 'y') }
  const long = Math.abs(spot.x - from.x)
  return { x: spot.x, y: from.y + long * Math.sign(dy), lines: spot.lines.filter((line) => line.axis === 'x') }
}
