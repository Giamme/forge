// lay.js: what lies on the surface of another body: where a place goes there, and the faces that somebody lays on it by hand: a
// quad, a strip along a line, a band round a limb or an eye, a patch between four lines. The change `lay` (ops/lay.js) puts
// them into a mesh. Each of it is asked by itself as well while a hand moves, so nothing here looks at all of a dense body
// but denseIn and groundOf, which keep what they found. All places are those of the body itself, which a light mesh has in
// common with its sculpt, wherever the two stand in the scene.
import { acrossIn, alike, axesOf, flipped, partedAt } from './across.js'
import { areaVector, pointOf, together, unpack } from './body.js'
import { Curves, settle } from './flow/settle.js'
import { Ground, longOf, spread } from './flow/lines.js'
import { Triangles } from './flow/triangles.js'
import { denseFrom, denseOf } from './flow.js'
import { SAME, add, cross, determinant, distance, dot, mix, moved, mul, sub, unit } from './vec.js'

const WALKS = 4 // steps in which a strip goes out from its middle to its side
const PART = 0.25 // of the edge of a face: how near a corner goes to a point that is there when nobody says it

// ---- the surface -----------------------------------------------------------------------------------------------

const known = new Map() // the bodies of an object, by their keys -> { dense }: the last few
const KEPT = 3

// denseIn puts the bodies of an object together, as it is by itself: a dense body as denseOf (flow.js) gives it. parts are
// [{ key, packed, matrix }], as context.others has those of a field that says `own` (build.js). A light mesh and its sculpt
// have their own places in common, so whoever moves one of them away in the scene moves it, and nothing is made anew.
export function denseIn(parts, name = 'it') {
  if (!parts?.some(({ packed }) => packed.starts.length > 1)) throw new Error(`${name} has no body whose surface could be taken`)
  const key = parts.map((one) => `${one.key} ${one.matrix.join()}`).join()
  const before = one(parts.map(({ packed }) => packed), known.get(key))
  if (before) return before
  const dense = parts.length === 1 && isSame(parts[0].matrix) && isPlain(parts[0].packed) ? plainly(parts[0].packed) : denseOf(together(parts.map(standing)))
  known.delete(key)
  known.set(key, { dense, packed: parts.map(({ packed }) => packed) })
  for (const old of known.keys()) if (known.size > KEPT) known.delete(old)
  return dense
}

// one is what is kept of some bodies, when they have as many points and corners as those: a key alone may be used twice.
const one = (now, kept) => (kept && now.every(({ points, corners }, i) => points.length === kept.packed[i].points.length && corners.length === kept.packed[i].corners.length) ? kept.dense : null)
const isSame = (matrix) => SAME.every((n, i) => Math.abs(n - matrix[i]) < 1e-12)

// isPlain says that a body is of triangles only, none of which comes to one point twice: then its numbers are taken as they are.
function isPlain({ starts, corners }) {
  if (corners.length !== (starts.length - 1) * 3) return false
  for (let i = 0; i < corners.length; i += 3) if (corners[i] === corners[i + 1] || corners[i + 1] === corners[i + 2] || corners[i] === corners[i + 2]) return false
  return true
}

function plainly({ points, starts: _, corners, uvs: __, ...of }) {
  return denseFrom({ points: Float64Array.from(points), index: Uint32Array.from(corners), of })
}

// standing is one body in the place of the object that it is a part of.
function standing({ packed, matrix }) {
  const of = { ...unpack(packed), uvs: null }
  if (isSame(matrix)) return of
  const points = new Array(of.points.length)
  for (let i = 0; i < points.length; i += 3) moved(matrix, [of.points[i], of.points[i + 1], of.points[i + 2]]).forEach((n, k) => (points[i + k] = n))
  // One in a mirror has its faces the other way round.
  return { ...of, points, ...(determinant(matrix) < 0 ? { faces: of.faces.map((face) => face.toReversed()) } : {}) }
}

const grounds = new WeakMap()

// groundOf is a dense body as a surface that lines are drawn on (flow/lines.js): near(place), path(places), ring(place), round(place, radius).
export function groundOf(dense) {
  if (!grounds.has(dense)) grounds.set(dense, new Ground(new Triangles(dense.points, dense.index), dense.tree))
  return grounds.get(dense)
}

// onto is where a place goes on a surface. look is the way that the surface looks where it comes from: in a thin wall the
// other side may be nearer, and then it stays, as null says.
export function onto(ground, p, look = null) {
  const { at, looks } = ground.near(p)
  return !look || dot(looks, look) > 0 ? at : null
}

// ---- what is laid ----------------------------------------------------------------------------------------------

// pieceOn is what one piece makes: { points, faces }, on the surface and looking out of it. The piece is { quad: four places },
// { strip: places, closed, width, count }, { ring: place, way or radius, width, count } or { patch: four paths, along, across },
// each with mirror where the same is to lie on the other side of a middle. there are the places of points that a patch may go along, and near how near to its sides they lie.
export function pieceOn(ground, piece, { there = [], near = null } = {}) {
  for (const p of saidIn(piece)) ground.meant(p)
  const one = piece.quad ? quadOn(ground, piece) : piece.strip ? stripOn(ground, piece) : piece.ring ? ringOn(ground, piece) : patchOn(ground, piece, { there, near })
  const made = axesOf(piece.mirror).reduce((all, axis) => bothSidesOf(ground, all, axis), one)
  for (const face of made.faces) {
    const middle = middleOf(face.map((i) => made.points[i]))
    if (dot(areaVector(made.points.flat(), face), ground.near(middle).looks) <= 0) throw new Error(`a face of it folds over at ${placeSay(middle)}: ${piece.quad ? 'its four places make no quad' : piece.patch ? 'its four sides cross, or make no patch' : 'the line turns more tightly there than it is wide; make it narrower'}`)
  }
  return made
}

const saidIn = ({ quad, strip, ring, patch }) => quad ?? strip ?? patch?.flat() ?? [ring]
const middleOf = (list) => list.reduce(add, [0, 0, 0]).map((n) => n / list.length)
export const placeSay = (p) => JSON.stringify(p.map((n) => Number(n.toPrecision(3))))

function quadOn(ground, { quad }) {
  const points = quad.map((p) => ground.near(p).at)
  const look = ground.near(middleOf(points)).looks
  // Its places may be said crosswise: they go round it as they hold most.
  const flat = points.flat()
  const holds = (face) => dot(areaVector(flat, face), look)
  const [best] = [[0, 1, 2, 3], [0, 2, 1, 3], [0, 1, 3, 2]].sort((a, b) => Math.abs(holds(b)) * (1 - 1e-6) - Math.abs(holds(a)))
  return { points, faces: [holds(best) < 0 ? best.slice().reverse() : best] }
}

function ringOn(ground, piece) {
  const { ring, way = null, radius = null, width } = piece
  const line = radius ? ground.round(ring, radius) : ground.ring(ring, way)
  if (!line.closed && !radius) throw new Error(`no ring goes round at ${placeSay(ring)}: the surface ends before it is round. Say another way for it, or lay a strip`)
  for (const axis of radius ? axesOf(piece.mirror) : []) if (Math.abs(ring[axis]) > width * PART && partedAt(line, axis).length > 1) throw new Error(`it would lie on ${OWN_MIRROR}, as it goes over the middle at ${placeSay(line.points.reduce((a, b) => (Math.abs(b[axis]) < Math.abs(a[axis]) ? b : a)))}: take a smaller radius, a place further away, or one in the middle`)
  // An even number of faces, so that what lies within it can be filled with quads.
  return halfOn(ground, line, { ...piece, count: piece.count ?? Math.max(6, 2 * Math.round(longOf(line) / width / 2)) })
}

const stripOn = (ground, piece) => halfOn(ground, ground.path(piece.strip, { closed: piece.closed, step: piece.width / 4 }), piece)

// halfOn is a row of faces along a line. Of one that goes over a middle, on both sides of which it is to be the same, it is the row
// on one side alone, with its ends in the middle.
function halfOn(ground, line, piece) {
  const { width, mirror } = piece
  let [own, { count }] = [line, piece]
  const axes = axesOf(mirror)
  for (const axis of axes) {
    const parts = partedAt(own, axis)
    if (parts.length < 2) continue
    // The side above 0 says how it goes, unless there is much more of it on the other one.
    const much = (part) => longOf(part) * (part.points.reduce((sum, p) => sum + p[axis], 0) > 0 ? 1.2 : 1)
    ;[own] = parts.toSorted((a, b) => much(b) - much(a))
    if (count) count = Math.max(1, Math.round(count / 2))
  }
  if (own.closed || !axes.length) return bandOn(ground, own, { width, count })
  const ends = [own.points[0], own.points.at(-1)].map((p) => axes.filter((axis) => Math.abs(p[axis]) < width * PART))
  const sides = axes.map((axis) => Math.sign(own.points.reduce((sum, p) => sum + p[axis], 0)))
  const points = own.points.map((p, i) => (i === 0 ? inMiddle(ground, p, ends[0]) : i === own.points.length - 1 ? inMiddle(ground, p, ends[1]) : p))
  const made = bandOn(ground, { points, closed: false }, { width, count })
  const { length: many } = made.points
  const ended = new Set() // the axes in whose middle it ends
  ;[[0, 1], [many - 2, many - 1]].forEach((row, n) => {
    const [a, b] = row.map((i) => made.points[i])
    // Where the line runs along the middle its end lies across it.
    const own = ends[n].filter((axis) => Math.abs(a[axis] - b[axis]) < distance(a, b) * 0.75)
    for (const i of row) made.points[i] = inMiddle(ground, made.points[i], own)
    for (const axis of own) ended.add(axis)
  })
  // A wide one that turns near the middle goes no further than that: what lies beyond is the other half.
  return { ...made, points: made.points.map((p) => inMiddle(ground, p, axes.filter((axis, n) => ended.has(axis) && p[axis] * sides[n] < 0))) }
}

// inMiddle is a place of the surface in the middle of some axes, near to another.
const inMiddle = (ground, p, axes) => axes.reduce((out, axis) => ground.near(out.with(axis, 0)).at.with(axis, 0), p)

const OWN_MIRROR = 'what the mirror lays on the other side'

// bothSidesOf is what is laid with the same on the other side of a middle, to the last bit. What comes near to the middle lies in it,
// and what lies on both sides already is made the same there.
function bothSidesOf(ground, { points, faces }, axis) {
  const near = weldOf({ points, faces })
  const own = points.map((p) => (Math.abs(p[axis]) <= near ? inMiddle(ground, p, [axis]) : p))
  const sideOf = (p) => Math.sign(p[axis])
  if (own.some((p) => sideOf(p) > 0) && own.some((p) => sideOf(p) < 0)) {
    const across = acrossIn(own, axis, near * 2)
    const lone = across.indexOf(-1)
    if (lone >= 0) throw new Error(`it lies on both sides of the middle where ${'xyz'[axis]} is 0, and is not the same on both, at ${placeSay(own[lone])}: say it on one side, or leave out its mirror`)
    alike(across, axis, (i) => own[i], (i, p) => (own[i] = p))
    return { points: own, faces }
  }
  const all = own.slice()
  const other = own.map((p, i) => (sideOf(p) ? all.push(flipped(p, axis)) - 1 : i))
  return { points: all, faces: [...faces, ...faces.map((face) => face.map((i) => other[i]).reverse())] }
}

// bandOn is a row of faces along a line that lies on the surface.
function bandOn(ground, line, { width, count }) {
  const { points: places, closed } = line
  const long = longOf(line)
  if (!(long > 0)) throw new Error('its line has no length')
  const many = count ?? Math.max(closed ? 3 : 1, Math.round(long / width))
  if (closed && many < 3) throw new Error('one that goes all the way round has three faces at least')
  const along = spread(places, closed, many, long)
  const points = along.flatMap((p, i) => {
    const [before, after] = closed ? [along[(i + along.length - 1) % along.length], along[(i + 1) % along.length]] : [along[Math.max(0, i - 1)], along[Math.min(along.length - 1, i + 1)]]
    const { looks } = ground.near(p)
    const side = unit(cross(looks, sub(after, before)))
    return [-1, 1].map((sign) => outFrom(ground, p, mul(side, sign), width / 2))
  })
  const rows = closed ? along.length : along.length - 1
  const faces = Array.from({ length: rows }, (_, i) => {
    const j = (i + 1) % along.length
    return [i * 2, j * 2, j * 2 + 1, i * 2 + 1]
  })
  return { points, faces }
}

// outFrom goes so far over the surface from a place, in a few steps that each go on the way of the one before.
export function outFrom(ground, from, way, far) {
  let [p, side] = [from, way]
  for (let k = 0; k < WALKS; k++) {
    const { looks } = ground.near(p)
    side = unit(sub(side, mul(looks, dot(side, looks))), side)
    p = onto(ground, add(p, mul(side, far / WALKS)), looks) ?? p
  }
  return p
}

function patchOn(ground, { patch, along = null, across = null }, { there, near }) {
  const rough = Math.min(...patch.map((path) => longOf({ points: path, closed: false }))) / 12
  if (!(rough > 0)) throw new Error('each of the four sides of a patch has a length')
  const lines = roundOf(patch.map((path) => ground.path(path, { step: rough }).points))
  const corners = lines.map((line, i) => ground.near(mix(line[0], lines[(i + 3) % 4].at(-1), 0.5)).at)
  const wide = lines.map((points) => longOf({ points, closed: false }))
  // Where points are there already along a side, it goes from one to the next of them.
  const own = lines.map((line) => pointsAlong(line, there, near ?? rough))
  const manyOf = (said, i) => {
    if (said) return said
    const [a, b] = [own[i].length - 1, own[i + 2].length - 1]
    if (a > 0 && b > 0 && a !== b) throw new Error(`${a} edges are there along its ${i + 1}. side and ${b} along its ${i + 3}.: a patch needs as many on both. Say ${i ? 'across' : 'along'}, or have a strip take up the rest`)
    return a > 0 ? a : b > 0 ? b : null
  }
  let [n, m] = [manyOf(along, 0), manyOf(across, 1)]
  const edge = n ? (wide[0] + wide[2]) / 2 / n : m ? (wide[1] + wide[3]) / 2 / m : wide.reduce((sum, one) => sum + one, 0) / 16
  n ??= Math.max(1, Math.round((wide[0] + wide[2]) / 2 / edge))
  m ??= Math.max(1, Math.round((wide[1] + wide[3]) / 2 / edge))
  const sides = lines.map((line, i) => {
    const many = i % 2 ? m : n
    const places = own[i].length === many + 1 ? own[i] : spread(line, false, many, wide[i])
    return [corners[i], ...places.slice(1, -1), corners[(i + 1) % 4]]
  })
  const [low, right, high, left] = [sides[0], sides[1], sides[2].slice().reverse(), sides[3].slice().reverse()]
  const points = []
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const [s, t] = [i / n, j / m]
    const isRim = i === 0 || j === 0 || i === n || j === m
    const between = sub(add(mix(low[i], high[i], t), mix(left[j], right[j], s)), mix(mix(corners[0], corners[1], s), mix(corners[3], corners[2], s), t))
    points.push(isRim ? (j === 0 ? low[i] : j === m ? high[i] : i === 0 ? left[j] : right[j]) : ground.near(between).at)
  }
  const at = (i, j) => j * (n + 1) + i
  let faces = Array.from({ length: n * m }, (_, k) => [k % n, Math.floor(k / n)]).map(([i, j]) => [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)])
  const flat = settle({ points: points.flat(), faces, lines: [] }, { ground, curves: new Curves() })
  const out = points.map((_, i) => pointOf(flat, i))
  const sum = faces.reduce((all, face) => all + dot(areaVector(flat, face), ground.near(middleOf(face.map((i) => out[i]))).looks), 0)
  if (sum < 0) faces = faces.map((face) => face.slice().reverse())
  return { points: out, faces }
}

// roundOf turns four lines so that each begins where the one before it ends, as nearly as that goes.
function roundOf(lines) {
  let [best, least] = [null, Infinity]
  for (let bits = 0; bits < 16; bits++) {
    const own = lines.map((line, i) => ((bits >> i) & 1 ? line.slice().reverse() : line))
    const gap = own.reduce((sum, line, i) => sum + distance(line.at(-1), own[(i + 1) % 4][0]), 0)
    if (gap < least - 1e-12) [best, least] = [own, gap]
  }
  return best
}

// pointsAlong are the places among some that lie on a line, one after the other, when they go from its one end to the other.
function pointsAlong(line, there, near) {
  const out = []
  for (const p of there) {
    let [least, far, at] = [near, 0, -1]
    for (let i = 1; i < line.length; i++) {
      const way = sub(line[i], line[i - 1])
      const long = dot(way, way)
      const t = long > 0 ? Math.min(1, Math.max(0, dot(sub(p, line[i - 1]), way) / long)) : 0
      const off = distance(p, mix(line[i - 1], line[i], t))
      if (off < least) [least, at] = [off, far + Math.sqrt(long) * t]
      far += Math.sqrt(long)
    }
    if (at >= 0) out.push([at, p])
  }
  out.sort((a, b) => a[0] - b[0])
  const isWhole = out.length > 1 && distance(out[0][1], line[0]) < near && distance(out.at(-1)[1], line.at(-1)) < near
  return isWhole ? out.map(([, p]) => p) : []
}

// weldOf is how near a corner of a piece goes to a point that is there, when nobody says it.
export function weldOf({ points, faces }) {
  let [sum, many] = [0, 0]
  for (const face of faces) face.forEach((a, i) => {
    sum += distance(points[a], points[face[(i + 1) % face.length]])
    many++
  })
  return (sum / many) * PART
}

// joinedTo gives for each point of a piece the number of the one among others that it becomes, or -1: the nearest pairs first, and
// none twice. at(i) is the place of the i-th of the others, and ids those that are asked.
export function joinedTo({ points }, ids, at, near) {
  const pairs = []
  points.forEach((p, n) => {
    for (const i of ids) {
      const far = distance(p, at(i))
      if (far <= near) pairs.push([far, n, i])
    }
  })
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
  const out = new Array(points.length).fill(-1)
  const taken = new Set()
  for (const [, n, i] of pairs) {
    if (out[n] >= 0 || taken.has(i)) continue
    out[n] = i
    taken.add(i)
  }
  return out
}
