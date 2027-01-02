// places.js: where things are on a person: names for places, such as "left brow", and for regions, such as "lips". All are said by where
// they are on the plain body, in tenths of a metre, seen from the front; a person's left is where x is above 0.

const DM = 1e-3
const clamp = (n, low, high) => Math.min(Math.max(n, low), high)
const soft = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) } // prettier-ignore

// Places in the middle, and those that are there on the left and on the right. [x, y] is seen from the front, [x, y, z] the nearest.
export const MIDDLE = {
  'crown': [0, 8.49, 0.6], 'back of the head': [0, 7.6, -0.39], 'hairline': [0, 8.05], 'forehead': [0, 7.72], 'between the brows': [0, 7.45], 'bridge of the nose': [0, 7.28],
  'middle of the nose': [0, 7.1], 'tip of the nose': [0, 6.95], 'under the nose': [0, 6.82], 'upper lip': [0, 6.67], 'middle of the mouth': [0, 6.61], 'lower lip': [0, 6.55], 'under the lip': [0, 6.45],
  'chin': [0, 6.33], 'under the chin': [0, 6.16, 1.2], 'throat': [0, 5.93, 0.71], 'pit of the throat': [0, 5.38, 0.84], 'nape': [0, 5.94, -0.23],
  'breastbone': [0, 4.3], 'navel': [0, 1.85], 'middle of the back': [0, 3.4, -0.6], 'small of the back': [0, 1.6, -0.4],
} // prettier-ignore
export const SIDED = {
  'brow': [0.3, 7.47], 'inner brow': [0.13, 7.45], 'outer brow': [0.5, 7.43], 'temple': [0.72, 7.5, 0.95], 'upper lid': [0.31, 7.345], 'lower lid': [0.31, 7.235],
  'inner corner of the eye': [0.175, 7.265], 'outer corner of the eye': [0.455, 7.285], 'bag under the eye': [0.32, 7.13], 'cheekbone': [0.56, 7.05], 'cheek': [0.45, 6.8], 'hollow of the cheek': [0.6, 6.75],
  'nostril': [0.075, 6.83], 'wing of the nose': [0.17, 6.88], 'corner of the mouth': [0.265, 6.61], 'smile fold': [0.3, 6.77], 'jaw': [0.62, 6.5, 0.7], 'side of the chin': [0.2, 6.33],
  'ear': [0.8, 7.1, 0.5], 'top of the ear': [0.83, 7.36, 0.48], 'rim of the ear': [0.87, 7.22, 0.33], 'hollow of the ear': [0.74, 7.08, 0.58], 'lobe of the ear': [0.74, 6.86, 0.57], 'side of the head': [0.8, 7.75, 0.3],
  'side of the neck': [0.55, 5.95, 0.3], 'collarbone': [0.75, 5.3, 0.85], 'shoulder': [1.75, 5.35, 0.1], 'armpit': [1.55, 4.55, 0.2], 'elbow': [3.25, 3.6, -0.2], 'inside of the elbow': [3.0, 3.3, 0.45],
  'wrist': [4.3, 2.45, 1.95], 'palm': [4.35, 2.0, 2.2], 'back of the hand': [4.65, 2.15, 2.2], 'tip of the thumb': [3.9, 1.95, 2.95], 'tip of the forefinger': [4.53, 1.55, 3.25], 'tip of the middle finger': [4.79, 1.25, 3.07], 'tip of the ring finger': [4.93, 1.18, 2.76], 'tip of the little finger': [4.87, 1.24, 2.38],
  'hip': [1.6, 1.0, 0.1], 'knee': [1.6, -3.6, 0.85], 'back of the knee': [1.6, -3.7, -0.3], 'shin': [1.9, -5.4, 0.5], 'calf': [1.95, -4.9, -0.6], 'ankle': [2.55, -7.4, -0.05], 'heel': [2.2, -7.9, -0.55], 'top of the foot': [2.15, -7.55, 0.8], 'sole': [2.2, -8.17, 0.6], 'big toe': [1.96, -7.95, 2.0], 'little toe': [2.6, -8.0, 1.6],
} // prettier-ignore

let places = null

// PLACES are all of them: { name: { face, u, v } }.
export function PLACES(of) {
  if (places) return places
  places = {}
  for (const [name, at] of Object.entries(MIDDLE)) places[name] = spotAt(of, at)
  for (const [name, at] of Object.entries(SIDED)) {
    const spot = spotAt(of, at)
    places[`left ${name}`] = spot
    places[`right ${name}`] = mirrored(of, spot)
  }
  return places
}

// mirrored is the same place on the other side.
export function mirrored(of, { face, u, v }) {
  const one = of.faces.length / 4
  // A face of the other side has its corners the other way round: its first is the last of this one.
  return face < one ? { face: face + one, u, v: 1 - v } : { face: face - one, u, v: 1 - v }
}

let centres = null
const corner = (of, f, k) => {
  const own = of.faces[f * 4 + k]
  return [of.points[own * 3] * DM, of.points[own * 3 + 1] * DM, of.points[own * 3 + 2] * DM]
}

// spotAt is the place of the plain body's left side (the middle too) that [x, y] shows from the front, or that is nearest to [x, y, z].
export function spotAt(of, [x, y, z]) {
  const many = of.faces.length / 4
  if (!centres) {
    centres = new Float64Array(many * 4)
    for (let f = 0; f < many; f++) {
      const c = [0, 1, 2, 3].map((k) => corner(of, f, k))
      for (let j = 0; j < 3; j++) centres[f * 4 + j] = (c[0][j] + c[1][j] + c[2][j] + c[3][j]) / 4
      centres[f * 4 + 3] = Math.max(...c.map((p) => Math.hypot(p[0] - centres[f * 4], p[1] - centres[f * 4 + 1], p[2] - centres[f * 4 + 2])))
    }
  }
  const front = z === undefined
  let best = null
  for (let f = 0; f < many; f++) {
    const [cx, cy, cz, reach] = centres.subarray(f * 4, f * 4 + 4)
    const away = front ? Math.hypot(cx - x, cy - y) : Math.hypot(cx - x, cy - y, cz - z)
    if (away > reach + (front ? 0.02 : best ? best.score : Infinity)) continue
    const c = [0, 1, 2, 3].map((k) => corner(of, f, k))
    const on = front ? shownAt(c, x, y) : nearestIn(c, [x, y, z])
    if (on && (!best || on.score < best.score)) best = { face: f, ...on }
  }
  if (!best) throw new Error(`there is nothing of a person at ${[x, y, z].join(' ')}`)
  return { face: best.face, u: best.u, v: best.v }
}

const between = (c, u, v) => [0, 1, 2].map((j) => c[0][j] * (1 - u) * (1 - v) + c[1][j] * u * (1 - v) + c[2][j] * u * v + c[3][j] * (1 - u) * v)

// shownAt is where a face lies over x and y, seen from the front: the smaller its score, the nearer to the one who looks.
function shownAt(c, x, y) {
  if ((c[2][0] - c[0][0]) * (c[3][1] - c[1][1]) - (c[2][1] - c[0][1]) * (c[3][0] - c[1][0]) <= 0) return null
  let [u, v] = [0.5, 0.5]
  for (let n = 0; n < 12; n++) {
    const p = between(c, u, v)
    const du = [0, 1].map((j) => (c[1][j] - c[0][j]) * (1 - v) + (c[2][j] - c[3][j]) * v)
    const dv = [0, 1].map((j) => (c[3][j] - c[0][j]) * (1 - u) + (c[2][j] - c[1][j]) * u)
    const det = du[0] * dv[1] - du[1] * dv[0]
    if (Math.abs(det) < 1e-12) return null
    const [ex, ey] = [x - p[0], y - p[1]]
    u += (ex * dv[1] - ey * dv[0]) / det
    v += (ey * du[0] - ex * du[1]) / det
    if (Math.abs(u) > 4 || Math.abs(v) > 4) return null
  }
  if (u < -0.01 || u > 1.01 || v < -0.01 || v > 1.01) return null
  ;[u, v] = [clamp(u, 0, 1), clamp(v, 0, 1)]
  return { u, v, score: -between(c, u, v)[2] }
}

function nearestIn(c, p) {
  let best = { score: Infinity }
  let [low, step] = [[0, 0], 0.25]
  for (let round = 0; round < 4; round++) {
    const [from, to] = [low, 4]
    for (let i = 0; i <= to; i++) for (let j = 0; j <= to; j++) {
      const [u, v] = [clamp(from[0] + i * step, 0, 1), clamp(from[1] + j * step, 0, 1)]
      const q = between(c, u, v)
      const score = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
      if (score < best.score) best = { u, v, score }
    }
    low = [best.u - step, best.v - step]
    step /= 2
  }
  return best
}

// REGIONS are marks on a person: how much of each a point is, from 0 to 1. A ball is [x, y, z, where it is whole, where it ends], and hollow
// is a place on the wall of a hollow, which is all that is joined with it behind the lips.
export const REGIONS = {
  nose: { balls: [[0, 6.95, 1.62, 0.1, 0.24], [0.14, 6.87, 1.5, 0.05, 0.13], [0, 7.1, 1.56, 0.02, 0.16]], about: 'the nose, most of all its tip and wings' },
  ears: { of: 'ears large', balls: [[0.85, 7.1, 0.38, 0.16, 0.42]], about: 'the ears, most of all their rims' },
  lips: { about: 'the red of the lips' },
  mouth: { hollow: [0.12, 6.83, 0.67], about: 'the inside of the mouth, behind the lips' },
  lids: { balls: [[0.308, 7.284, 1.245, 0.175, 0.24]], about: 'the lids, round the eyes' },
  'lid rims': { eye: true, about: 'the wet rims of the lids, where they touch the eye' },
  cheeks: { balls: [[0.47, 6.95, 1.28, 0.06, 0.34]], about: 'the cheeks' },
  chin: { balls: [[0, 6.34, 1.46, 0.05, 0.28]], about: 'the chin' },
  brow: { balls: [[0.3, 7.48, 1.42, 0.06, 0.2], [0.12, 7.45, 1.48, 0.06, 0.16]], about: 'the ridge over the eyes' },
  forehead: { balls: [[0, 7.85, 1.42, 0.25, 0.55], [0.4, 7.8, 1.25, 0.15, 0.4]], about: 'the forehead' },
  scalp: { balls: [[0, 7.9, 0.1, 0.9, 1.15]], about: 'where hair grows on others' },
  throat: { balls: [[0, 5.75, 0.6, 0.3, 0.75]], about: 'the front of the neck' },
  palms: { balls: [[4.38, 2.0, 2.25, 0.3, 0.6]], about: 'the inside of the hands' },
  folds: { about: 'the grooves of its folds' },
  moles: { about: 'its moles' },
  knuckles: { balls: [[4.6, 1.95, 2.45, 0.1, 0.25]], about: 'the knuckles' },
  soles: { balls: [[2.2, -8.35, 0.7, 0.3, 0.9]], about: 'the soles of the feet' },
} // prettier-ignore

// What the lips are bounded by, on the plain body: [x, y] from the middle to the corner, above and below.
const LIPS = [[[0, 6.7], [0.05, 6.712], [0.1, 6.718], [0.14, 6.71], [0.18, 6.69], [0.215, 6.67], [0.27, 6.615]], [[0, 6.49], [0.06, 6.495], [0.13, 6.51], [0.19, 6.54], [0.23, 6.562], [0.27, 6.605]]] // prettier-ignore
const along = (line, x) => {
  for (let i = 1; i < line.length; i++) if (x <= line[i][0]) return line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * (x - line[i - 1][0])) / (line[i][0] - line[i - 1][0])
  return line.at(-1)[1]
}

// inside is how far out the back of the lips goes, by how far something is from the middle: what lies before that is their front.
const inside = (x) => (x < 0.25 ? Math.max(1.4, 1.533 - 1.9 * x * x) : 1.4)

// hollowOf gives the points of a hollow's walls: all that can be reached from a place on them without coming out at the lips.
const hollows = new WeakMap()
function hollowOf(of, from) {
  if (hollows.has(of)) return hollows.get(of)
  const beside = new Map()
  for (let i = 0; i < of.faces.length; i++) {
    const [a, b] = [of.faces[i], of.faces[i % 4 === 3 ? i - 3 : i + 1]]
    if (a >= of.half || b >= of.half) continue
    for (const [one, other] of [[a, b], [b, a]]) beside.has(one) ? beside.get(one).push(other) : beside.set(one, [other]) // prettier-ignore
  }
  const away = (i) => Math.hypot(...[0, 1, 2].map((j) => of.points[i * 3 + j] * DM - from[j]))
  let first = null
  for (const i of beside.keys()) if (first === null || away(i) < away(first)) first = i
  const walls = new Set([first])
  // A set goes on with what is added to it while it is gone through.
  for (const i of walls) for (const other of beside.get(i)) if (of.points[other * 3 + 2] * DM < inside(Math.abs(of.points[other * 3]) * DM)) walls.add(other)
  hollows.set(of, walls)
  return walls
}

// regionsOf gives the points of a cut body their marks, and its faces their tags.
export function regionsOf(of, cut) {
  const many = cut.points.length / 3
  const own = new Array(many).fill(null)
  for (const [i, at] of cut.index) {
    const k = i < of.half ? i : i - of.over
    own[at] = [Math.abs(of.points[k * 3]) * DM, of.points[k * 3 + 1] * DM, of.points[k * 3 + 2] * DM, k]
  }
  const marks = {}
  for (const [name, { balls, of: form, eye, hollow }] of Object.entries(REGIONS)) {
    const list = new Float64Array(many)
    const walls = hollow && hollowOf(of, hollow)
    const only = form && new Set(of.forms[form].flatMap((one) => [...(one?.which ?? [])]))
    let some = false
    own.forEach((p, i) => {
      if (!p) return
      let n = 0
      if (name === 'lips') {
        // Their red goes round to their back, and a little way into the mouth.
        const back = hollowOf(of, REGIONS.mouth.hollow).has(p[3]) ? soft((p[2] - inside(p[0]) + 0.03) / 0.03) : 1
        if (p[0] < 0.3 && p[2] > 1.3 && p[1] > 6.44 && p[1] < 6.76) n = clamp(Math.min(along(LIPS[0], p[0]) - p[1], p[1] - along(LIPS[1], p[0])) / 0.012 + 1, 0, 1) * back
      } else if (walls) n = walls.has(p[3]) ? 1 - soft((p[2] - inside(p[0]) + 0.02) / 0.02) : 0
      else if (eye) n = p[2] > 1.3 ? 1 - soft((Math.hypot(p[0] - 0.3077, p[1] - 7.2841, p[2] - 1.2453) - 0.158) / 0.012) : 0
      else for (const [x, y, z, whole, ends] of balls ?? []) n = Math.max(n, 1 - soft((Math.hypot(p[0] - x, p[1] - y, p[2] - z) - whole) / (ends - whole)))
      if (only && !only.has(p[3])) n = 0
      if (n > 0.004) some = true
      list[i] = n
    })
    if (some) marks[name] = list
  }
  // A face is of a region where its corners are more of it than not.
  const tags = Array.from(cut.from, (base, f) => {
    if (base < 0) return ['cut']
    const out = []
    for (const [name, list] of Object.entries(marks)) {
      let sum = 0
      for (let i = cut.starts[f]; i < cut.starts[f + 1]; i++) sum += list[cut.corners[i]]
      if (sum / (cut.starts[f + 1] - cut.starts[f]) > 0.5) out.push(name)
    }
    return out.length ? out : null
  })
  return { marks, tags }
}
