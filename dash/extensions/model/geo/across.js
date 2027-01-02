// across.js: a mesh that is the same on both sides of a middle: which point is the other one of each, and how what is done on one
// side is done on the other one too, to the last bit. A line that goes through the middle is cut there.
import { pointOf } from './body.js'
import { netOf } from './net.js'
import { distance, mix } from './vec.js'

const NEAR = 0.12 // of an edge: how near a point has to be to where the mirror has another to be that one
const TINY = 1e-9 // metres from the middle that are none

export const axesOf = (mirror) => [mirror ?? []].flat().map((axis) => ['x', 'y', 'z'].indexOf(axis))
export const flipped = (p, axis) => p.with(axis, -p[axis] || 0)

// MIRROR is the field of a change that does the same on the other side.
export const MIRROR = { kind: 'names', from: ['x', 'y', 'z'], of: null, about: 'does the same on the other side of the middle, where x (or y, z) is 0: what is alike on both sides stays so to the last bit, and what lies in the middle stays there. For what was made with mirror' }

// acrossIn gives for each of some places the one that it is on the other side of a middle: itself in the middle, -1 for none. Two
// are one another's, or neither is. near is how far off they may be.
export function acrossIn(places, axis, near) {
  const cells = new Map()
  const cellOf = (p) => p.map((n) => Math.floor(n / near))
  places.forEach((p, i) => {
    const key = cellOf(p).join()
    if (cells.has(key)) cells.get(key).push(i)
    else cells.set(key, [i])
  })
  const out = places.map((p, i) => {
    const to = flipped(p, axis)
    const [x, y, z] = cellOf(to)
    let [least, best] = [near, -1]
    for (let k = 0; k < 27; k++) for (const j of cells.get([x + (k % 3) - 1, y + (Math.floor(k / 3) % 3) - 1, z + Math.floor(k / 9) - 1].join()) ?? []) {
      const far = distance(places[j], to)
      // In the middle a point is itself, also where another one is as near.
      if (far < least || (far === least && j === i)) [least, best] = [far, j]
    }
    return best
  })
  return Int32Array.from(out, (j, i) => (j >= 0 && out[j] === i ? j : -1))
}

const known = new WeakMap() // a body -> { axis: the point that each one is on the other side, or -1 }

// acrossOf is that of the points of a body.
export function acrossOf(of, axis) {
  if (!known.has(of)) known.set(of, {})
  const own = known.get(of)
  if (own[axis]) return own[axis]
  const some = netOf(of).edges.slice(0, 400)
  const long = some.reduce((sum, { a, b }) => sum + distance(pointOf(of.points, a), pointOf(of.points, b)) / some.length, 0) || 1
  return (own[axis] = acrossIn(Array.from({ length: of.points.length / 3 }, (_, i) => pointOf(of.points, i)), axis, long * NEAR))
}

// alike has places be the same on both sides: of two the one where axis is above 0 says where the other is, and one that is
// itself goes to the middle. across is what acrossIn says of them, and at(i), put(i, p) read and write them.
export function alike(across, axis, at, put) {
  across.forEach((j, i) => {
    if (j === i) put(i, at(i).with(axis, 0))
    else if (j >= 0 && (at(i)[axis] > at(j)[axis] || (at(i)[axis] === at(j)[axis] && i < j))) put(j, flipped(at(i), axis))
  })
}

// partedAt cuts a line where it goes through a middle: [{ points, closed }], the line itself where it does not. It may go through
// at one of its places, and touch the middle without going through.
export function partedAt({ points, closed = false }, axis) {
  const sideOf = (p) => (Math.abs(p[axis]) < TINY ? 0 : Math.sign(p[axis]))
  const first = closed ? Math.max(0, points.findIndex(sideOf)) : 0
  const list = closed ? [...points.slice(first), ...points.slice(0, first), points[first]] : points
  const pieces = [[]]
  let side = 0
  list.forEach((p, i) => {
    const own = sideOf(p)
    if (own && side && own !== side) {
      const before = list[i - 1]
      const isAt = !sideOf(before)
      const middle = (isAt ? before : mix(before, p, before[axis] / (before[axis] - p[axis]))).with(axis, 0)
      if (isAt) pieces.at(-1).pop()
      pieces.at(-1).push(middle)
      pieces.push([middle])
    }
    side = own || side
    pieces.at(-1).push(p)
  })
  if (pieces.length < 2) return [{ points, closed }]
  // One that is closed begins within a piece, which its end goes on with.
  if (closed) pieces[0].unshift(...pieces.pop().slice(0, -1))
  return pieces.map((piece) => ({ points: piece, closed: false }))
}
