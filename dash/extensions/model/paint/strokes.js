// strokes.js: what somebody painted by hand, as a list of strokes in their order, each over those before it: what a stroke
// says (STROKE), and how much of them is at each spot of a ground (Laid). A list may be long and only its last strokes new:
// those before them are not reckoned again.
import { distance } from '../geo/vec.js'
import { step } from './noise.js'
import { Prints, TIP, isPlain } from './tips.js'

export const MOST = 2000 // strokes in one list
const KEPT = 6 // lists that a ground keeps
const TILE = 16 // spots that a block of them has across

const MIRROR = { kind: 'names', from: ['x', 'y', 'z'], of: null, most: 3, about: 'x, y or z, or a list of them: the same on the other side of the body’s own middle' }

export const STROKE = {
  points: { kind: 'points', of: null, least: 1, needed: true, about: 'places on the body that it goes through: between them it stays on the surface' },
  radius: { kind: 'length', of: 0.03, some: true, about: 'how wide the brush is, from its middle' },
  soft: { kind: 'part', of: 0.4, about: 'how much of that it fades out over' },
  strength: { kind: 'part', of: 1, about: 'how much it covers: several weak ones over one another cover more' },
  erase: { kind: 'flag', of: false, about: 'rubs out what the strokes before it left' },
  mirror: MIRROR,
  tip: { kind: 'fields', fields: TIP, short: 'form', of: null, about: 'what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form' },
}

export const STROKES = { kind: 'list', of: null, item: STROKE, least: 0, most: MOST, needed: true, about: 'the strokes in the order in which they were painted' }

// mirrored are some lines with those on the other side of the planes of some axes.
export const mirrored = (lines, axes) => (axes ?? []).reduce((all, axis) => [...all, ...all.map((line) => line.map((p) => p.map((n, k) => (k === 'xyz'.indexOf(axis) ? -n : n))))], lines)

// partsOf are the pieces of some lines over a ground, each from one place on it to the next: { a, b, la, lb, way, square,
// box }, la and lb being where the body looks there.
export function partsOf(ground, lines, radius) {
  const out = []
  for (const line of lines) {
    const own = ground.along(line, Math.max(radius, ground.long / 60)).map((p) => ({ p, look: ground.lookAt(p) }))
    for (let i = 0; i < Math.max(1, own.length - 1); i++) out.push(partOf(own[i], own[Math.min(i + 1, own.length - 1)], radius))
  }
  return out
}

function partOf({ p: a, look: la }, { p: b, look: lb }, radius) {
  const box = [0, 1, 2].flatMap((k) => [Math.min(a[k], b[k]) - radius, Math.max(a[k], b[k]) + radius])
  return { a, b, la, lb, way: b.map((n, k) => n - a[k]), square: distance(a, b) ** 2, box }
}

// covered tells each spot that some pieces of a stroke reach how much of it is there: each(n, part). A brush does not go
// through a body to its other side.
export function covered(spots, parts, { radius, soft }, each) {
  if (!parts.length) return
  const inner = Math.min(radius * (1 - soft), radius - spots.px)
  spots.tiles.visit(parts, (list, from, to, near) => {
    for (let i = from; i < to; i++) {
      const n = list[i]
      spots.place(n, AT, LOOK)
      const [x, y, z] = AT
      let best = 0
      for (const { a, la, lb, way, square, box } of near) {
        if (x < box[0] || x > box[1] || y < box[2] || y > box[3] || z < box[4] || z > box[5]) continue
        const dx = x - a[0]
        const dy = y - a[1]
        const dz = z - a[2]
        const t = square > 0 ? Math.min(1, Math.max(0, (dx * way[0] + dy * way[1] + dz * way[2]) / square)) : 0
        const d = Math.hypot(dx - way[0] * t, dy - way[1] * t, dz - way[2] * t)
        if (d >= radius) continue
        const away = (la[0] + (lb[0] - la[0]) * t) * LOOK[0] + (la[1] + (lb[1] - la[1]) * t) * LOOK[1] + (la[2] + (lb[2] - la[2]) * t) * LOOK[2]
        const v = (1 - step(inner, radius, d)) * step(-0.25, 0.2, away)
        if (v > best) best = v
      }
      if (best > 0) each(n, best)
    }
  })
}
const [AT, LOOK] = [new Float64Array(3), new Float64Array(3)]

// laid is what some strokes leave: two numbers for each spot, keep and add. What was v there is v · keep + add after them,
// whatever it was. So a mask that is painted over others is reckoned once.
export function laid(spots, strokes, pictures = {}) {
  const known = (spots.painted ??= [])
  const marks = strokes.map((stroke) => markOf(stroke, pictures))
  // The longest list that these begin with.
  let best = null
  for (const one of known) if (one.marks.length <= marks.length && (!best || one.marks.length > best.marks.length) && one.marks.every((mark, i) => mark === marks[i])) best = one
  if (best) known.splice(known.indexOf(best), 1)
  let own = best
  if (!best || best.marks.length < marks.length) {
    own = { marks, keep: best ? best.keep.slice() : new Float32Array(spots.count).fill(1), add: best ? best.add.slice() : new Float32Array(spots.count) }
    if (best) known.push(best)
    for (const stroke of strokes.slice(best?.marks.length ?? 0)) lay(spots, stroke, own, pictures)
  }
  known.push(own)
  while (known.length > KEPT) known.shift()
  return own
}

// lay puts one stroke on what was laid.
export function lay(spots, stroke, { keep, add }, pictures) {
  const one = filledStroke(stroke)
  const { strength, erase } = one
  new Hand(spots, one, pictures).go(one.points, (n, v) => put(keep, add, n, v * strength, erase))
}

// Hand is one stroke on its way over the spots: go(line, each) tells for another piece of it how much of the stroke is at each
// spot that this reaches, which may be less than it was there before.
export class Hand {
  constructor(spots, stroke, pictures = {}) {
    Object.assign(this, { spots, stroke })
    const { ground } = spots
    const sides = mirrored([[[1, 1, 1]]], stroke.mirror).map(([side]) => side)
    if (!isPlain(stroke.tip)) this.prints = sides.map(() => Object.assign(new Prints(ground, stroke, pictures), { fine: spots.px }))
    this.sides = sides
  }

  go(line, each) {
    const { spots, stroke, sides, prints } = this
    sides.forEach((side, i) => {
      const own = line.map((p) => p.map((n, k) => n * side[k]))
      if (prints) prints[i].covered(spots, prints[i].along(own), each)
    })
    if (!prints) covered(spots, partsOf(spots.ground, sides.map((side) => line.map((p) => p.map((n, k) => n * side[k]))), stroke.radius), stroke, each)
  }
}

// put has a spot take a part of a stroke.
export function put(keep, add, n, part, erase) {
  keep[n] *= 1 - part
  add[n] = add[n] * (1 - part) + (erase ? 0 : part)
}

export const filledStroke = (stroke) => ({ ...Object.fromEntries(Object.entries(STROKE).map(([key, { of }]) => [key, of])), ...stroke })

// markOf is a number that tells one stroke from all others, out of what it says, and out of the picture of its tip.
const seen = new WeakMap()
function markOf(stroke, pictures) {
  const picture = pictures[stroke.tip?.file]
  if (picture && !seen.has(picture)) seen.set(picture, picture.data.reduce((sum, n, i) => (i % 7 ? sum : (Math.imul(sum, 31) + n) | 0), picture.width))
  const text = JSON.stringify(stroke) + (seen.get(picture) ?? '')
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return 4294967296 * (2097151 & b) + (a >>> 0)
}

// thinned are the places of a stroke without those that nobody would miss: so far as `off` from the line through the others.
// A hand gives hundreds of places, and the file has room for a megabyte.
export function thinned(points, off) {
  if (points.length < 3) return points
  const stays = new Uint8Array(points.length)
  stays[0] = stays[points.length - 1] = 1
  const open = [[0, points.length - 1]]
  while (open.length) {
    const [from, to] = open.pop()
    const way = points[to].map((n, k) => n - points[from][k])
    const square = way.reduce((sum, n) => sum + n * n, 0)
    let [far, at] = [off, -1]
    for (let i = from + 1; i < to; i++) {
      const d = points[i].map((n, k) => n - points[from][k])
      const t = square > 0 ? Math.min(1, Math.max(0, d.reduce((sum, n, k) => sum + n * way[k], 0) / square)) : 0
      const away = Math.hypot(...d.map((n, k) => n - way[k] * t))
      if (away > far) [far, at] = [away, i]
    }
    if (at < 0) continue
    stays[at] = 1
    open.push([from, at], [at, to])
  }
  return points.filter((_, i) => stays[i])
}

// Tiles are the spots of a square in blocks, each with the box on the body that they lie in, so that those near a place are
// found without asking all.
export class Tiles {
  constructor(spots) {
    const { size, count, cell } = spots
    const wide = Math.ceil(size / TILE)
    const many = wide * wide
    const start = new Uint32Array(many + 1)
    const tileOf = (n) => {
      const c = cell[n]
      const x = c % size
      return Math.floor((c - x) / size / TILE) * wide + Math.floor(x / TILE)
    }
    for (let n = 0; n < count; n++) start[tileOf(n) + 1]++
    for (let t = 0; t < many; t++) start[t + 1] += start[t]
    const next = start.slice(0, many)
    const list = new Uint32Array(count)
    const boxes = new Float32Array(many * 6)
    for (let t = 0; t < many; t++) boxes.set([Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity], t * 6)
    for (let n = 0; n < count; n++) {
      const t = tileOf(n)
      list[next[t]++] = n
      spots.place(n, AT, LOOK)
      for (let k = 0; k < 3; k++) {
        const at = t * 6 + k * 2
        if (AT[k] < boxes[at]) boxes[at] = AT[k]
        if (AT[k] > boxes[at + 1]) boxes[at + 1] = AT[k]
      }
    }
    Object.assign(this, { list, start, boxes, many })
  }

  // visit gives those blocks that some boxes meet: visit(list, from, to, near), near being the parts whose box it is.
  visit(parts, work) {
    const { boxes, start, list, many } = this
    const whole = parts.reduce((all, { box }) => all.map((n, i) => Math[i % 2 ? 'max' : 'min'](n, box[i])), [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity])
    const meets = (t, box) => boxes[t] <= box[1] && boxes[t + 1] >= box[0] && boxes[t + 2] <= box[3] && boxes[t + 3] >= box[2] && boxes[t + 4] <= box[5] && boxes[t + 5] >= box[4]
    for (let t = 0; t < many; t++) {
      if (start[t] === start[t + 1] || !meets(t * 6, whole)) continue
      const near = parts.length === 1 ? parts : parts.filter(({ box }) => meets(t * 6, box))
      if (near.length) work(list, start[t], start[t + 1], near)
    }
  }
}
