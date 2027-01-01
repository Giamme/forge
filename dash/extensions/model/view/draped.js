// draped.js: a picture that is about to be stamped, as it will lie on a body: laid over it like a cloth, round what is round and over
// its edges, and not held before it like a card. It is walked over the surface from its middle, a step at a time (geo/unroll.js finds
// the same for the print itself, of all the points beneath; this has to be there for each move of a hand).
//
//   const cloth = drapedOver(near, { at, looks, right, up, half })
//     near(place, most)   the place of the surface that is nearest to another, as Touch gives it, or null
//     at, looks           its middle, and where the surface looks there as a whole; right and up are ways along that
//   calmed(near, at, looks, r)                  that look, of what the surface does within r about the place: not one wall of what
//                                               stands on it, nor one pore
//     half                how far it goes to the right and up, in metres
//   gives { at, looks }: three numbers for each of ACROSS times ACROSS places, row by row from its lower left
//   RIM, TOP                                    the numbers of the places of its rim, once round, and of the middle of its upper side
//   dyed(sheets, { width, height })             pictures on such cloths as dots of the view: { x, y, width, height, data } or null where none is in it.
//                                               Each of sheets is { spots, face }: where in the view each place is, null behind the eye or
//                                               where it looks away, and what is on it, as `faceOf` gives that; with { behind, faint } too
//                                               whether something lies in front of each place, and what is shown there instead
import { pointOf } from '../geo/body.js'
import { cross, dot, length, tangent, unit } from '../geo/vec.js'

const STEPS = 8 // from its middle to its rim
export const ACROSS = STEPS * 2 + 1
const CALM = 0.5 // how much it goes on as it went before, whatever the surface does at one place
const ABOUT = 12 // places about its middle that say where the surface looks as a whole there,
const TIMES = 3 // asked so many times, each time on the plane that they gave before
const EVEN = 5 // times that it is evened out: what is small on the body does not make it flutter

export function drapedOver(near, { at, looks, right, up, half }) {
  const count = ACROSS * ACROSS
  const out = { at: new Float64Array(count * 3), looks: new Float64Array(count * 3) }
  const rights = new Float64Array(count * 3)
  const step = [half[0] / STEPS, half[1] / STEPS]
  // Seen from the front, right, up and out are as the fingers of the right hand, or of the left one on a side in the mirror.
  const hand = Math.sign(dot(cross(right, up), looks)) || 1
  const numberOf = (i, j) => (j + STEPS) * ACROSS + i + STEPS
  const put = (n, place, look, way) => {
    out.at.set(place, n * 3)
    out.looks.set(look, n * 3)
    rights.set(tangent(way, look), n * 3)
  }
  put(numberOf(0, 0), at, looks, right)
  // Ring by ring: each place from those beside it that are nearer to the middle.
  const order = []
  for (let j = -STEPS; j <= STEPS; j++) for (let i = -STEPS; i <= STEPS; i++) if (i || j) order.push([i, j])
  order.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]))
  for (const [i, j] of order) {
    const found = []
    if (i) found.push([numberOf(i - Math.sign(i), j), Math.sign(i) * step[0], 0])
    if (j) found.push([numberOf(i, j - Math.sign(j)), 0, Math.sign(j) * step[1]])
    const sum = { at: [0, 0, 0], looks: [0, 0, 0], right: [0, 0, 0] }
    for (const [n, x, y] of found) {
      const [look, east] = [pointOf(out.looks, n), pointOf(rights, n)]
      const north = cross(look, east).map((one) => one * hand)
      const one = gone(near, pointOf(out.at, n), look, east, east.map((e, k) => e * x + north[k] * y))
      for (const key of ['at', 'looks', 'right']) for (let k = 0; k < 3; k++) sum[key][k] += one[key][k] / found.length
    }
    const hit = found.length > 1 ? near(sum.at, length(step) * 2) : null
    put(numberOf(i, j), hit?.at ?? sum.at, unit(sum.looks), sum.right)
  }
  for (let n = 0; n < EVEN; n++) even(out.at)
  return out
}

export function calmed(near, at, looks, r) {
  let look = looks
  for (let n = 0; n < TIMES; n++) {
    const east = tangent([0, 1, 0], look)
    const north = cross(east, look)
    const sum = [0, 0, 0]
    for (let i = 0; i < ABOUT; i++) {
      const [a, far] = [(i / ABOUT) * 2 * Math.PI, r * (i % 2 ? 0.25 : 0.5)]
      const hit = near(at.map((one, k) => one + (east[k] * Math.cos(a) + north[k] * Math.sin(a)) * far), r)
      if (hit) for (let k = 0; k < 3; k++) sum[k] += hit.looks[k]
    }
    look = unit(sum, look)
  }
  return look
}

// gone goes a step along a surface from a place, by a way that lies in it: { at, looks, right }.
function gone(near, at, looks, right, way) {
  const to = at.map((one, k) => one + way[k])
  const hit = near(to, length(way) * 2)
  if (!hit) return { at: to, looks, right }
  // One pore looks this way and the next that, and a wall quite another: they turn it only as far as all of them do.
  const own = unit(looks.map((one, k) => one * CALM + hit.looks[k] * (1 - CALM)))
  return { at: hit.at, looks: own, right: turnedWith(right, looks, own) }
}

// turnedWith turns a way as the surface turns from where it looked to where it looks.
function turnedWith(way, from, to) {
  const axis = cross(from, to)
  const c = dot(from, to)
  if (c < -0.999) return way
  const over = cross(axis, way)
  const twice = cross(axis, over)
  return way.map((n, k) => n + over[k] + twice[k] / (1 + c))
}

// even has each place go half way to the middle of those beside it: at the rim of those along it.
function even(at) {
  const was = at.slice()
  for (let j = 0; j < ACROSS; j++) {
    for (let i = 0; i < ACROSS; i++) {
      const [x, y] = [i > 0 && i < ACROSS - 1, j > 0 && j < ACROSS - 1]
      if (!x && !y) continue
      const beside = [...(x ? [-1, 1] : []), ...(y ? [-ACROSS, ACROSS] : [])]
      const n = j * ACROSS + i
      for (let k = 0; k < 3; k++) at[n * 3 + k] = was[n * 3 + k] / 2 + beside.reduce((sum, by) => sum + was[(n + by) * 3 + k], 0) / beside.length / 2
    }
  }
}

export const RIM = (() => {
  const last = ACROSS - 1
  const along = Array.from({ length: last }, (_, i) => i)
  return [...along, ...along.map((i) => i * ACROSS + last), ...along.map((i) => last * ACROSS + last - i), ...along.map((i) => (last - i) * ACROSS)]
})()
export const TOP = ACROSS * ACROSS - 1 - STEPS

// ---- on the screen

export const FACE = 96 // dots across what is on a cloth

// dyed puts what is on some cloths into one picture of the view, dot by dot: where two lie over one another the stronger one shows.
export function dyed(sheets, { width, height }) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { spots } of sheets) {
    for (const spot of spots) {
      if (!spot) continue
      x0 = Math.min(x0, spot[0])
      y0 = Math.min(y0, spot[1])
      x1 = Math.max(x1, spot[0])
      y1 = Math.max(y1, spot[1])
    }
  }
  x0 = Math.max(0, Math.floor(x0))
  y0 = Math.max(0, Math.floor(y0))
  const [w, h] = [Math.min(width, Math.ceil(x1)) - x0, Math.min(height, Math.ceil(y1)) - y0]
  if (!(w > 0 && h > 0)) return null
  const data = new Uint8ClampedArray(w * h * 4)
  for (const { spots, face, behind, faint } of sheets) {
    for (let j = 0; j < ACROSS - 1; j++) {
      for (let i = 0; i < ACROSS - 1; i++) {
        const [a, b, c, d] = [j * ACROSS + i, j * ACROSS + i + 1, (j + 1) * ACROSS + i + 1, (j + 1) * ACROSS + i]
        for (const three of [[a, b, c], [a, c, d]]) if (three.every((n) => spots[n])) filled(data, w, h, x0, y0, three.map((n) => [spots[n][0], spots[n][1], (n % ACROSS) / (ACROSS - 1), Math.floor(n / ACROSS) / (ACROSS - 1)]), three.some((n) => behind?.[n]) ? faint : face)
      }
    }
  }
  return { x: x0, y: y0, width: w, height: h, data }
}

// filled has the dots of one triangle show what lies there: its corners are [x, y, u, v], v going up.
function filled(data, w, h, x0, y0, [a, b, c], face) {
  const all = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
  if (Math.abs(all) < 1e-9) return
  const low = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - y0))
  const high = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1]) - y0))
  const left = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - x0))
  const right = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]) - x0))
  for (let y = low; y <= high; y++) {
    for (let x = left; x <= right; x++) {
      const [px, py] = [x + x0 + 0.5, y + y0 + 0.5]
      const s = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / all
      const t = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / all
      if (s < 0 || t < 0 || s + t > 1) continue
      const u = a[2] + (b[2] - a[2]) * s + (c[2] - a[2]) * t
      const v = a[3] + (b[3] - a[3]) * s + (c[3] - a[3]) * t
      const from = (Math.min(FACE - 1, Math.floor((1 - v) * FACE)) * FACE + Math.min(FACE - 1, Math.floor(u * FACE))) * 4
      const to = (y * w + x) * 4
      if (face[from + 3] <= data[to + 3]) continue
      for (let k = 0; k < 4; k++) data[to + k] = face[from + k]
    }
  }
}
