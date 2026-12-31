// tracing.js: what a hand drew over the surface of a sculpt, as few places as say it (flowing.js, laying.js): evened out, ended at
// the middle or where it began when it comes near to that, and the same on the other side of a middle.
import { through } from '../geo/path.js'
import { cross, distance, dot, mix, sub, unit } from '../geo/vec.js'
import { digitsFor, shortly } from './sculpting.js'

const TINY = 1e-9 // metres from the middle that are none
const MANY = 40 // places that a line has at the most
const AXES = ['x', 'y', 'z']

// asPlace is a place written down as shortly as something of this size needs it.
export const asPlace = (p, size) => shortly(p, digitsFor(size))

// besideLine is how far a place is from a line of places, and where on it that is: { far, at, i }, i being the piece.
export function besideLine(p, points, closed = false) {
  let best = { far: Infinity, at: null, i: -1 }
  for (let i = closed ? 0 : 1; i < points.length; i++) {
    const [a, b] = [points[i ? i - 1 : points.length - 1], points[i]]
    const way = sub(b, a)
    const long = dot(way, way)
    const at = mix(a, b, long > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), way) / long)) : 0)
    const far = distance(p, at)
    if (far < best.far) best = { far, at, i }
  }
  if (points.length === 1) return { far: distance(p, points[0]), at: points[0], i: 0 }
  return best
}

// evened takes the shaking of a hand out of a line: each place goes toward the middle of those beside it, the ends stay.
export function evened(points, closed, times = 2) {
  let out = points
  for (let k = 0; k < times; k++) out = out.map((p, i) => {
    const [before, after] = [out[i - 1] ?? (closed ? out.at(-1) : null), out[i + 1] ?? (closed ? out[0] : null)]
    return before && after ? mix(p, mix(before, after, 0.5), 0.5) : p
  })
  return out
}

// fewOf are the places of a drawn line that a smooth curve through them follows as nearly as `near`: its ends first, then
// each time the one that the curve misses by most.
export function fewOf(points, { closed = false, near }) {
  const last = points.length - 1
  const own = closed ? [0, Math.floor(points.length / 3), Math.floor((points.length * 2) / 3)] : [0, last]
  const kept = new Set(own.filter((i) => i >= 0))
  for (;;) {
    const ids = [...kept].sort((a, b) => a - b)
    const curve = through(ids.map((i) => points[i]), { closed, parts: 6 })
    let [most, at] = [near, -1]
    points.forEach((p, i) => {
      if (kept.has(i)) return
      const { far } = besideLine(p, curve, closed)
      if (far > most) [most, at] = [far, i]
    })
    if (at < 0 || kept.size >= MANY) return ids.map((i) => points[i])
    kept.add(at)
  }
}

// ---- on both sides

export const axesOf = (mirror) => [mirror ?? []].flat().map((axis) => AXES.indexOf(axis))

// sidesOf are the ways a place goes to the sides that a mirror makes, but its own: a sign for each axis.
export const sidesOf = (axes) => axes.reduce((all, k) => [...all, ...all.map((one) => one.with(k, -one[k]))], [[1, 1, 1]]).slice(1)
export const onSide = (p, signs) => p.map((n, k) => n * signs[k] || 0)

const longOf = (points) => points.reduce((sum, p, i) => sum + (i ? distance(p, points[i - 1]) : 0), 0)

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

// halved is a drawn line of which both sides of a middle are meant to be the same. One that crosses it there and back, as round a
// mouth, is one half of it then, from the middle to the middle: what is drawn is never quite the same on both sides.
export function halved(points, closed, axis, near) {
  const pieces = partedAt({ points, closed }, axis).map((piece) => piece.points)
  if (pieces.length < 2) return { points, closed }
  const [first] = pieces.toSorted((a, b) => longOf(b) - longOf(a))
  const other = pieces.filter((piece) => piece !== first && longOf(piece) > near).flat()
  const isBoth = other.every((p) => besideLine(p.with(axis, -p[axis]), first).far < near * 3)
  return isBoth ? { points: first, closed: false } : { points, closed }
}

// asMade are the pieces of a line on the side that a mirror makes itself, as the change `flow` has them: a path that lies on the
// other side is one of this side too, while of a ring only that part counts which lies here.
export const asMade = (lines, axes, isPath) => axes.reduce((all, axis) => all.flatMap((line) => partedAt(line, axis)).flatMap((line) => {
  const isHere = line.points.reduce((sum, p) => sum + p[axis], 0) >= 0
  if (!isHere && !isPath) return []
  return isHere ? [line] : [{ ...line, points: line.points.map((p) => p.with(axis, -p[axis])) }]
}), lines) // prettier-ignore

// isItself says whether a line is its own on the other side of a middle, as a ring round a neck.
export const isItself = (points, closed, signs, near) => points.every((p) => besideLine(onSide(p, signs), points, closed).far < near)

// planeOf is which way a ring looks that lies in a plane.
export function planeOf({ points }) {
  const sum = [0, 0, 0]
  points.forEach((p, i) => cross(p, points[(i + 1) % points.length]).forEach((n, k) => (sum[k] += n)))
  return unit(sum).map((n) => Math.round(n * 1000) / 1000 || 0)
}
