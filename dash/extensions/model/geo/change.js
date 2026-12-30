// change.js: what is done to a body after its shape is made. Each change is { kind, ... } in an object's list of
// modifiers, and they are done one after the other. Those that shape all of a body in one go are here, the others in
// ops/. A change is { label, about, group, fields, make }: make(body, change, context) gives another body, where
// context.others has the bodies that it names. One that takes long says `heavy`, and is done beside the page (make.js);
// one of many small steps may say steps(change), a list of changes that come to the same, so that one more step is not
// all of them again.
import { CREASE, areaVector, pointOf, refine, slice, subdivide } from './body.js'
import { DEFORM } from './ops/deform.js'
import { EDITS } from './ops/edit.js'
import { MARKS } from './ops/marks.js'
import { REMESH } from './ops/remesh.js'
import { SCULPT } from './ops/sculpt.js'
import { UNWRAP } from './ops/unwrap.js'
import { AFRESH, AROUND, FRESH, NEW } from './select.js'
import { heard } from './told.js'
import { RAD, boxOf, unit } from './vec.js'

const AXES = ['x', 'y', 'z']
const along = { kind: 'choice', of: 'y', from: AXES, about: 'the axis of the shape it goes along' }

export const CHANGES = {
  bend: {
    label: 'Bend',
    about: 'bends it like a stem, from its lower end on',
    fields: { angle: { kind: 'angle', of: 45, min: -720, max: 720, about: 'how far its end is turned' }, along, to: { kind: 'choice', of: 'x', from: AXES, about: 'the axis it leans to' } },
    make: bend,
  },
  twist: {
    label: 'Twist',
    about: 'turns its end against its beginning',
    fields: { angle: { kind: 'angle', of: 90, min: -3600, max: 3600, about: 'how far its end is turned' }, along },
    make: twist,
  },
  taper: {
    label: 'Taper',
    about: 'makes it thinner or wider towards its end',
    fields: { to: { kind: 'factor', of: 0.5, min: 0, max: 100, about: 'how wide its end is against its beginning' }, along },
    make: taper,
  },
  subdivide: {
    label: 'Smooth',
    about: 'cuts each face in smaller ones and rounds it off: a rough cage becomes a soft form',
    fields: { times: { kind: 'count', of: 2, min: 1, max: 4, about: 'how often' } },
    make: soften,
  },
  noise: {
    label: 'Roughen',
    about: 'pushes its surface in and out by chance: rock, ground, bark, clouds',
    fields: {
      amount: { kind: 'length', of: 0.05, about: 'how far at most, in metres' },
      size: { kind: 'length', of: 0.3, some: true, about: 'how wide a bump is, in metres' },
      seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number gives other bumps' },
    },
    make: roughen,
  },
  ...DEFORM,
  ...EDITS,
  ...MARKS,
  ...SCULPT,
  ...REMESH,
  ...UNWRAP,
}
for (const [kind, change] of Object.entries(CHANGES)) Object.assign(change, { kind, group: change.group ?? 'whole' })

// GROUPS are the kinds of changes, as the guide and the page tell them.
export const GROUPS = {
  whole: 'What shapes all of a body',
  mesh: 'What works on its faces, edges and points',
  sculpt: 'Brushes',
  remesh: 'Another mesh of the same form',
  unwrap: 'A place for pictures and paint',
}

export const LARGEST = 250_000 // faces

// changed is a body after a list of changes, each with all its fields.
export const changed = (of, changes, context = {}) => changes.reduce((out, change) => step(out, change, context), of)

// step does one change. Faces that it made and tagged as FRESH are the "new" ones from then on, and those beside them that are
// AFRESH the ones "around" them, until another makes some.
export function step(of, change, context = {}) {
  let out
  try {
    const { out: made, told } = heard(() => CHANGES[change.kind].make(of, change, context))
    out = { ...made, told: [...(of.told ?? []), { kind: change.kind, ...told }] }
  } catch (error) {
    throw new Error(`${change.kind}: ${error.message}`, { cause: error })
  }
  if (out.faces.length > LARGEST) throw new Error(`${change.kind} makes ${out.faces.length} faces of it, more than the ${LARGEST} it may have`)
  if (!out.tags?.some((tags) => tags?.includes(FRESH) || tags?.includes(AFRESH))) return out
  const now = (tags) => {
    if (!tags) return tags
    const rest = tags.filter((one) => ![NEW, FRESH, AROUND, AFRESH].includes(one))
    if (tags.includes(FRESH)) rest.push(NEW)
    if (tags.includes(AFRESH)) rest.push(AROUND)
    return rest.length ? rest : null
  }
  out.told.at(-1).fresh = true
  return { ...out, tags: out.tags.map(now) }
}

const steps = (low, high, count) => Array.from({ length: count - 1 }, (_, i) => low + ((high - low) * (i + 1)) / count)

// each moves every point of a body: move(point) gives where it goes.
function each(of, move) {
  const points = of.points.slice()
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = move([points[i], points[i + 1], points[i + 2]])
    points[i] = x
    points[i + 1] = y
    points[i + 2] = z
  }
  return { ...of, points }
}

// spanOf is where a body begins and ends along an axis.
function spanOf(of, axis) {
  const box = boxOf(of.points)
  return [box.min[axis], box.max[axis]]
}

function bend(of, { angle, along, to }) {
  const a = AXES.indexOf(along)
  // Leaning along itself is no lean: the next axis is meant.
  const t = to === along ? (a + 1) % 3 : AXES.indexOf(to)
  const [low, high] = spanOf(of, a)
  const long = high - low
  if (long < 1e-9 || Math.abs(angle) < 1e-6) return of
  const cut = slice(of, a, steps(low, high, Math.min(64, Math.max(4, Math.ceil(Math.abs(angle) / 6)))))
  const radius = long / (angle * RAD)
  return each(cut, (p) => {
    const turn = ((p[a] - low) / long) * angle * RAD
    const out = p.slice()
    out[t] = radius - (radius - p[t]) * Math.cos(turn)
    out[a] = low + (radius - p[t]) * Math.sin(turn)
    return out
  })
}

function twist(of, { angle, along }) {
  const a = AXES.indexOf(along)
  const [u, v] = [(a + 1) % 3, (a + 2) % 3]
  const [low, high] = spanOf(of, a)
  if (high - low < 1e-9) return of
  const cut = slice(of, a, steps(low, high, Math.min(96, Math.max(4, Math.ceil(Math.abs(angle) / 6)))))
  return each(cut, (p) => {
    const turn = ((p[a] - low) / (high - low)) * angle * RAD
    const out = p.slice()
    out[u] = p[u] * Math.cos(turn) - p[v] * Math.sin(turn)
    out[v] = p[u] * Math.sin(turn) + p[v] * Math.cos(turn)
    return out
  })
}

function taper(of, { to, along }) {
  const a = AXES.indexOf(along)
  const [low, high] = spanOf(of, a)
  if (high - low < 1e-9) return of
  // An end of no width would have its faces fall on one another: it keeps a hair of it.
  const end = Math.max(to, 1e-4)
  return each(of, (p) => p.map((n, k) => (k === a ? n : n * (1 + ((end - 1) * (p[a] - low)) / (high - low)))))
}

function soften(of, { times }) {
  let out = of
  for (let i = 0; i < times; i++) {
    if (out.faces.reduce((sum, face) => sum + face.length, 0) > LARGEST) throw new Error(`it has too many faces to be made finer ${times} times`)
    out = subdivide(out)
  }
  return { ...out, crease: of.crease === 0 ? 0 : 180 }
}

function roughen(of, { amount, size, seed }) {
  const box = boxOf(of.points)
  const large = Math.max(...box.max.map((n, k) => n - box.min[k]))
  const fine = refine(of, Math.max(size / 4, large / 60))
  const count = fine.points.length / 3
  const looks = new Float64Array(count * 3)
  for (const face of fine.faces) {
    const v = areaVector(fine.points, face)
    for (const i of face) for (let k = 0; k < 3; k++) looks[i * 3 + k] += v[k]
  }
  const points = fine.points.slice()
  for (let i = 0; i < count; i++) {
    const p = pointOf(points, i)
    const way = unit([looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2]], [0, 0, 0])
    const at = p.map((n) => n / size)
    const push = (noise(at, seed) + noise(at.map((n) => n * 2.03 + 11.7), seed) * 0.5) * amount * 1.2
    for (let k = 0; k < 3; k++) points[i * 3 + k] = p[k] + way[k] * push
  }
  return { ...fine, points, crease: fine.crease === 0 ? 0 : Math.max(fine.crease ?? CREASE, 60) }
}

// noise is a smooth number between about -1 and 1 for every place, the same each time for one seed.
export function noise([x, y, z], seed = 1) {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const [xf, yf, zf] = [x - xi, y - yi, z - zi]
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10)
  const [u, v, w] = [ease(xf), ease(yf), ease(zf)]
  const corner = (dx, dy, dz) => {
    let h = Math.imul(xi + dx, 374761393) ^ Math.imul(yi + dy, 668265263) ^ Math.imul(zi + dz, 2147483647 - 1274126177) ^ Math.imul(seed + 1, 1103515245)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    h ^= h >>> 16
    const [gx, gy, gz] = WAYS[(h >>> 0) % 12]
    return gx * (xf - dx) + gy * (yf - dy) + gz * (zf - dz)
  }
  const mix = (a, b, t) => a + (b - a) * t
  return mix(
    mix(mix(corner(0, 0, 0), corner(1, 0, 0), u), mix(corner(0, 1, 0), corner(1, 1, 0), u), v),
    mix(mix(corner(0, 0, 1), corner(1, 0, 1), u), mix(corner(0, 1, 1), corner(1, 1, 1), u), v),
    w,
  )
}

const WAYS = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]] // prettier-ignore
