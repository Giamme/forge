// lay.js: what lies on the surface of another body: where a place goes there, and the faces that somebody lays on it by hand: a
// quad, a strip along a line, a band round a limb or an eye, a patch between four lines. The change `lay` (ops/lay.js) puts
// them into a mesh. Each of it is asked by itself as well while a hand moves, so nothing here looks at all of a dense body
// but denseIn and groundOf, which keep what they found.
import { areaVector, pointOf } from './body.js'
import { Curves, settle } from './flow/settle.js'
import { Ground, longOf, spread } from './flow/lines.js'
import { Triangles } from './flow/triangles.js'
import { denseFrom } from './flow.js'
import { add, cross, determinant, distance, dot, mix, moved, mul, sub, unit } from './vec.js'

const WALKS = 4 // steps in which a strip goes out from its middle to its side
const PART = 0.25 // of the edge of a face: how near a corner goes to a point that is there when nobody says it

// ---- the surface -----------------------------------------------------------------------------------------------

const known = new WeakMap() // the first mesh of an object -> { key, dense }

// denseIn puts the bodies of an object together, in the place of the one that is made of them: a dense body as denseOf (flow.js)
// gives it. parts are [{ mesh, matrix }], as context.others has them.
export function denseIn(parts, name) {
  if (!parts?.some(({ mesh }) => mesh.index.length)) throw new Error(`over: ${name} has no body`)
  const key = parts.map(({ key: own = '', matrix }) => `${own} ${matrix.join()}`).join()
  const before = known.get(parts[0].mesh)
  if (before?.key === key) return before.dense
  let [corners, count, far] = [0, 0, 0]
  for (const { mesh } of parts) {
    corners += mesh.positions.length / 3
    count += mesh.index.length
    for (const n of mesh.positions) far = Math.max(far, Math.abs(n))
  }
  const points = new Float64Array(corners * 3)
  const colours = parts.some(({ mesh }) => mesh.colours) ? new Float32Array(corners * 3).fill(1) : null
  const index = new Uint32Array(count)
  const looks = parts.some(({ mesh }) => mesh.runs?.some((run) => run.material)) ? [] : null
  let [many, end] = [0, 0]
  for (const { mesh, matrix } of parts) {
    const first = many
    const own = togetherAt(mesh.positions, Math.max(far, 1e-6) * 2e-7)
    for (let i = 0; i < own.first.length; i++, many++) {
      const at = own.first[i] * 3
      points.set(moved(matrix, [mesh.positions[at], mesh.positions[at + 1], mesh.positions[at + 2]]), many * 3)
      if (mesh.colours) for (let k = 0; k < 3; k++) colours[many * 3 + k] = mesh.colours[at + k]
    }
    // One in a mirror has its faces the other way round.
    const flip = determinant(matrix) < 0
    for (const run of mesh.runs?.length ? mesh.runs : [{ start: 0, count: mesh.index.length }]) {
      for (let i = run.start; i < run.start + run.count; i += 3) {
        const [a, b, c] = [own.to[mesh.index[i]], own.to[mesh.index[i + (flip ? 2 : 1)]], own.to[mesh.index[i + (flip ? 1 : 2)]]]
        if (a === b || b === c || a === c) continue
        index[end++] = first + a
        index[end++] = first + b
        index[end++] = first + c
        looks?.push(run.material ?? null)
      }
    }
  }
  const dense = denseFrom({ points: points.slice(0, many * 3), index: index.slice(0, end), of: { crease: parts[0].mesh.crease, ...(looks ? { looks } : {}), ...(colours ? { colours: colours.subarray(0, many * 3) } : {}) } })
  known.set(parts[0].mesh, { key, dense })
  return dense
}

// togetherAt finds the corners that lie in one place, as those of a mesh do at its seams: { to, first }. to[i] is the number of the
// point that the i-th is, and first[n] the first corner that is the n-th.
function togetherAt(p, step) {
  const count = p.length / 3
  const to = new Uint32Array(count)
  const first = []
  const size = 2 ** Math.ceil(Math.log2(Math.max(count, 1) * 2))
  const table = new Int32Array(size).fill(-1)
  const at = (i, k) => Math.round(p[i * 3 + k] / step)
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [at(i, 0), at(i, 1), at(i, 2)]
    let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0
    for (slot = Math.imul(slot ^ (slot >>> 15), 0x2c1b3c6d) >>> 0; ; slot++) {
      const n = table[slot & (size - 1)]
      if (n >= 0 && (at(first[n], 0) !== x || at(first[n], 1) !== y || at(first[n], 2) !== z)) continue
      if (n < 0) table[slot & (size - 1)] = first.push(i) - 1
      to[i] = table[slot & (size - 1)]
      break
    }
  }
  return { to, first }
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
// { strip: places, closed, width, count }, { ring: place, way or radius, width, count } or { patch: four paths, along, across }.
// there are the places of points that a patch may go along, and near how near to its sides they lie.
export function pieceOn(ground, piece, { there = [], near = null } = {}) {
  const made = piece.quad ? quadOn(ground, piece) : piece.strip ? bandOn(ground, ground.path(piece.strip, { closed: piece.closed, step: piece.width / 4 }), piece) : piece.ring ? ringOn(ground, piece) : patchOn(ground, piece, { there, near })
  for (const face of made.faces) {
    const middle = middleOf(face.map((i) => made.points[i]))
    if (dot(areaVector(made.points.flat(), face), ground.near(middle).looks) <= 0) throw new Error(`a face of it folds over at ${placeSay(middle)}: ${piece.quad ? 'its four places make no quad' : piece.patch ? 'its four sides cross, or make no patch' : 'the line turns more tightly there than it is wide; make it narrower'}`)
  }
  return made
}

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
  // An even number of faces, so that what lies within it can be filled with quads.
  return bandOn(ground, line, { ...piece, count: piece.count ?? Math.max(6, 2 * Math.round(longOf(line) / width / 2)) })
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
function outFrom(ground, from, way, far) {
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
