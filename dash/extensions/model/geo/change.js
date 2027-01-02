// change.js: what is done to a body after its shape is made. Each change is { kind, ... } in an object's list of
// modifiers, and they are done one after the other. Those that shape all of a body in one go are here, the others in
// ops/. A change is { label, about, group, fields, make }: make(body, change, context) gives another body, where
// context.others has the bodies that it names. One that takes long says `heavy`, and is done beside the page (make.js);
// one of many small steps may say steps(change), a list of changes that come to the same, so that one more step is not
// all of them again.
import { LARGEST } from './limits.js'
import { CREASE, areaVector, pointOf, refine, slice, subdivide } from './body.js'
import { DEFORM } from './ops/deform.js'
import { EDITS } from './ops/edit.js'
import { FLOW } from './ops/flow.js'
import { LAY } from './ops/lay.js'
import { LIGHTER } from './ops/light.js'
import { LIKE } from './ops/like.js'
import { MARKS } from './ops/marks.js'
import { REMESH } from './ops/remesh.js'
import { SCULPT } from './ops/sculpt.js'
import { UNWRAP } from './ops/unwrap.js'
import { noise } from './pattern.js'
import { AFRESH, AROUND, FRESH, NEW, pointsOf, wayOf } from './select.js'
import { brokenIn, tidied } from './tidy.js'
import { heard } from './told.js'
import { RAD, boxOf, boxSize, distance, unit } from './vec.js'

export { noise }

const AXES = ['x', 'y', 'z']
const along = { kind: 'choice', of: 'y', from: AXES, about: 'the axis of the shape it goes along' }
const range = {
  from: { kind: 'part', of: 0, about: 'where along it that begins: 0 is its lower end; what is before stays as it is' },
  until: { kind: 'part', of: 1, about: 'and where it ends: what comes after goes along as it is' },
}
const select = { kind: 'select', of: null, about: 'only these of its points, and those that soft has go along' }

export const CHANGES = {
  bend: {
    label: 'Bend',
    about: 'bends it like a stem, from its lower end on',
    fields: { angle: { kind: 'angle', of: 45, min: -720, max: 720, about: 'how far its end is turned' }, along, to: { kind: 'choice', of: 'x', from: AXES, about: 'the axis it leans to' }, ...range, select },
    means: (change) => (change.to === change.along ? { ...change, to: AXES[(AXES.indexOf(change.along) + 1) % 3] } : change), // along itself is no lean: the next one is meant
    make: bend,
  },
  twist: {
    label: 'Twist',
    about: 'turns its end against its beginning',
    fields: { angle: { kind: 'angle', of: 90, min: -3600, max: 3600, about: 'how far its end is turned' }, along, ...range, select },
    make: twist,
  },
  taper: {
    label: 'Taper',
    about: 'makes it thinner or wider towards its end',
    fields: { to: { kind: 'factor', of: 0.5, min: 0, max: 100, about: 'how wide its end is against its beginning' }, along, ...range, select },
    make: taper,
  },
  subdivide: {
    label: 'Soften',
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
      select,
    },
    make: roughen,
  },
  ...DEFORM,
  ...EDITS,
  ...LAY,
  ...MARKS,
  ...SCULPT,
  ...REMESH,
  ...FLOW,
  ...LIGHTER,
  ...LIKE,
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

export { LARGEST }

// namedBy are the objects that a change names, each { name, own, key }, key being what context.others has it under. own says
// that it is meant as it is by itself, and not where it stands against the body that is changed.
export const namedBy = (change) =>
  Object.entries(CHANGES[change.kind].fields).flatMap(([field, { kind, refers, own = false }]) => (kind === 'object' || refers === 'object' ? [change[field] ?? []].flat().map((name) => ({ name, own, key: own ? `${name} by itself` : name })) : []))

// changed is a body after a list of changes, each with all its fields.
export const changed = (of, changes, context = {}) => changes.reduce((out, change) => step(out, change, context), of)

// upTo makes changes one after the other until one cannot be made: { body, why }, why saying what was wrong with that one, or null. What
// comes after it is left out as well, as it may be about what that one would have made.
export function upTo(of, changes) {
  let body = of
  for (const change of changes) {
    try {
      body = step(body, change)
    } catch (error) {
      return { body, why: error.message }
    }
  }
  return { body, why: null }
}

// CUTS are those that cut faces where points may lie in one line, which leaves faces without an area now and then.
const CUTS = new Set(['knife', 'triangulate', 'mirror', 'divide', 'connect', 'boolean', 'solidify', 'dissolve', 'merge'])

const NUDGES = [1, -1, 3] // hundred thousandths of the size of a body, by which a plane is moved that would leave it broken

// cutAs makes a change that cuts, and sees to it that a body which was sound is so afterwards. A plane that goes right through
// a place where the surface lies on itself is moved by a hair; where nothing helps it is not done.
function cutAs(of, change, context) {
  const { make } = CHANGES[change.kind]
  const work = (one) => tidied(make(of, one, context), { three: change.kind === 'triangulate' })
  const out = work(change)
  const wrong = brokenIn(out, { rims: true })
  if (!wrong || brokenIn(of)) return out
  const whole = change.close !== false && !brokenIn(of, { rims: true })
  if (!whole && !brokenIn(out)) return out
  if (change.kind === 'knife' || change.kind === 'mirror') {
    const way = wayOf(change.way ?? change.from)
    const far = Math.max(...boxSize(boxOf(of.points))) * 1e-5
    for (const by of NUDGES) {
      const next = work({ ...change, at: (change.at ?? [0, 0, 0]).map((n, k) => n + way[k] * far * by) })
      if (!brokenIn(next, { rims: whole })) return next
    }
  }
  throw new Error(`it would leave ${wrong} there, where the surface lies on itself or is all but flat: move the place a little, or let relax or remesh make the surface plain first`)
}

// step does one change.
export function step(of, change, context = {}) {
  let out
  try {
    const { out: made, told } = heard(() => (CUTS.has(change.kind) ? cutAs(of, change, context) : CHANGES[change.kind].make(of, change, context)))
    out = { ...made, told: [...(of.told ?? []), { kind: change.kind, ...told }] }
  } catch (error) {
    throw new Error(`${change.kind}: ${error.message}`, { cause: error })
  }
  if (out.faces.length > LARGEST) throw new Error(`${change.kind} makes ${out.faces.length} faces of it, more than the ${LARGEST} it may have`)
  const renewed = asNew(out)
  if (renewed !== out) out.told.at(-1).fresh = true
  return renewed
}

// asNew has the faces that a change made and tagged as FRESH be the "new" ones from then on, and those beside them that are AFRESH
// the ones "around" them, until another makes some.
export function asNew(out) {
  if (!out.tags?.some((tags) => tags?.includes(FRESH) || tags?.includes(AFRESH))) return out
  const known = new Map() // many faces share a list, and still do afterwards
  const now = (tags) => {
    if (!tags) return tags
    if (!known.has(tags)) known.set(tags, after(tags))
    return known.get(tags)
  }
  const after = (tags) => {
    const rest = tags.filter((one) => ![NEW, FRESH, AROUND, AFRESH].includes(one))
    if (tags.includes(FRESH)) rest.push(NEW)
    if (tags.includes(AFRESH)) rest.push(AROUND)
    return rest.length ? rest : null
  }
  return { ...out, tags: out.tags.map(now) }
}

const steps = (low, high, count) => Array.from({ length: count - 1 }, (_, i) => low + ((high - low) * (i + 1)) / count)

// each moves every point of a body, or some of them as strongly as they are chosen: move(point) gives where it goes.
function each(of, move, chosen = null) {
  const much = chosen && pointsOf(of, chosen)
  if (much && !much.some((n) => n > 0)) throw new Error(`select finds none of its ${much.length} points`)
  const points = of.points.slice()
  for (let i = 0; i < points.length; i += 3) {
    const p = [points[i], points[i + 1], points[i + 2]]
    const to = move(p)
    for (let k = 0; k < 3; k++) points[i + k] = much ? p[k] + (to[k] - p[k]) * much[i / 3] : to[k]
  }
  return { ...of, points }
}

// spanOf is where a body begins and ends along an axis, or a part of it: { low, high }.
function spanOf(of, axis, { from, until }) {
  const box = boxOf(of.points)
  const [low, high] = [box.min[axis], box.max[axis]]
  if (from === 0 && until === 1) return { low, high }
  if (until <= from) throw new Error('until: a part of its length above from')
  return { low: low + (high - low) * from, high: low + (high - low) * until }
}

// sliced cuts a body where it has to bend, and at both ends of that. A form only moves points: it bends where it can, and so
// does a body that has as many faces as it may, when those are small enough to bend.
function sliced(of, axis, { low, high }, { from, until }, count, form) {
  if (form) return of
  const out = slice(of, axis, [...(from > 0 ? [low] : []), ...steps(low, high, count), ...(until < 1 ? [high] : [])])
  return out.faces.length > LARGEST && isFine(of, (high - low) / count) ? of : out
}

const part = (n) => Math.min(1, Math.max(0, n))

function bend(of, change, { form = false } = {}) {
  const { angle, along, to } = CHANGES.bend.means(change)
  const [a, t] = [AXES.indexOf(along), AXES.indexOf(to)]
  const span = spanOf(of, a, change)
  const { low, high } = span
  const long = high - low
  if (long < 1e-9 || Math.abs(angle) < 1e-6) return of
  const cut = sliced(of, a, span, change, Math.min(64, Math.max(4, Math.ceil(Math.abs(angle) / 6))), form)
  const radius = long / (angle * RAD)
  const whole = change.from === 0 && change.until === 1
  return each(cut, (p) => {
    const at = whole ? (p[a] - low) / long : part((p[a] - low) / long)
    const turn = at * angle * RAD
    // Before it begins and after it ends it is straight.
    const on = whole ? 0 : p[a] - low - at * long
    const out = p.slice()
    out[t] = radius - (radius - p[t]) * Math.cos(turn) + on * Math.sin(turn)
    out[a] = low + (radius - p[t]) * Math.sin(turn) + on * Math.cos(turn)
    return out
  }, change.select)
}

function twist(of, change, { form = false } = {}) {
  const { angle, along } = change
  const a = AXES.indexOf(along)
  const [u, v] = [(a + 1) % 3, (a + 2) % 3]
  const span = spanOf(of, a, change)
  const { low, high } = span
  if (high - low < 1e-9) return of
  const cut = sliced(of, a, span, change, Math.min(96, Math.max(4, Math.ceil(Math.abs(angle) / 6))), form)
  return each(cut, (p) => {
    const turn = part((p[a] - low) / (high - low)) * angle * RAD
    const out = p.slice()
    out[u] = p[u] * Math.cos(turn) - p[v] * Math.sin(turn)
    out[v] = p[u] * Math.sin(turn) + p[v] * Math.cos(turn)
    return out
  }, change.select)
}

function taper(of, change, { form = false } = {}) {
  const { to, along, from, until } = change
  const a = AXES.indexOf(along)
  const { low, high } = spanOf(of, a, change)
  if (high - low < 1e-9) return of
  // An end of no width would have its faces fall on one another: it keeps a hair of it.
  const end = Math.max(to, 1e-4)
  const body = form || (from === 0 && until === 1) ? of : slice(of, a, [...(from > 0 ? [low] : []), ...(until < 1 ? [high] : [])])
  return each(body, (p) => p.map((n, k) => (k === a ? n : n * (1 + ((end - 1) * Math.min(high - low, Math.max(0, p[a] - low))) / (high - low)))), change.select)
}

function soften(of, { times }) {
  let out = of
  for (let i = 0; i < times; i++) {
    if (out.faces.reduce((sum, face) => sum + face.length, 0) > LARGEST) throw new Error(`it has too many faces to be made finer ${times} times`)
    out = subdivide(out)
  }
  return { ...out, crease: of.crease === 0 ? 0 : 180 }
}

// isFine says whether no edge of a body is longer than that.
const isFine = ({ points, faces }, most) => faces.every((face) => face.every((a, i) => distance(pointOf(points, a), pointOf(points, face[(i + 1) % face.length])) <= most))

// refined is a body with no edge longer than that, of triangles: only one of so many faces that it cannot be of triangles
// stays as it is, where it is fine enough.
function refined(of, most) {
  const many = of.faces.reduce((sum, face) => sum + face.length - 2, 0)
  return many > LARGEST && isFine(of, most) ? of : refine(of, most)
}

function roughen(of, { amount, size, seed, select: chosen }, { form = false } = {}) {
  const box = boxOf(of.points)
  const large = Math.max(...box.max.map((n, k) => n - box.min[k]))
  const fine = form ? of : refined(of, Math.max(size / 4, large / 60))
  const much = chosen && pointsOf(fine, chosen)
  if (much && !much.some((n) => n > 0)) throw new Error(`select finds none of its ${much.length} points`)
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
    const push = (noise(at, seed) + noise(at.map((n) => n * 2.03 + 11.7), seed) * 0.5) * amount * 1.2 * (much ? much[i] : 1)
    for (let k = 0; k < 3; k++) points[i * 3 + k] = p[k] + way[k] * push
  }
  return { ...fine, points, crease: fine.crease === 0 ? 0 : Math.max(fine.crease ?? CREASE, 60) }
}
