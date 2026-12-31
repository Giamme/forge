// remesh.js: another mesh of the same form: an even one, nearly all of quads, out of the volume that a body fills.
import { CREASE, areaVector, cut, finish, pointOf, some } from './body.js'
import { netOf } from './net.js'
import { say } from './told.js'
import { Tree } from './tree.js'
import { boxOf, boxSize, dot, length, unit } from './vec.js'
import { Volume, closedUp, skinned } from './volume.js'

const CRUMB = 60 // faces that a piece may have to be one that nobody made
const ROUNDS = 4 // times that its points are moved to where they lie evenly
const SMOOTH = 80 // degrees: what turns by less is smooth on a body that is all of small faces

// solidOf is a body as triangles that all have an area: { points, index, of, normals }. normals are three to a corner, as
// the body is drawn, so that what lies between the corners of a round body is known to be round.
export function solidOf(body) {
  const tri = cut(body)
  const of = some(tri, (f) => length(areaVector(tri.points, tri.faces[f])) > 1e-14)
  if (!of.faces.length) throw new Error('it has no faces')
  const { normals, index } = finish({ points: of.points, faces: of.faces, uvs: null, crease: of.crease })
  return { of, points: Float64Array.from(of.points), index: Uint32Array.from(of.faces.flat()), looks: normals, corners: index }
}

// roundAt is the place of a triangle's skin as it is drawn: where the triangle is flat and its normals say that it is
// round, it is where the round skin would be. parts is how much of each corner the place is.
export function roundAt({ points, index, looks, corners }, t, parts) {
  const flat = [0, 0, 0]
  for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) flat[k] += points[index[t * 3 + j] * 3 + k] * parts[j]
  if (corners.length !== index.length) return flat
  const out = flat.map((n) => n * 0.25)
  for (let j = 0; j < 3; j++) {
    const [p, n] = [index[t * 3 + j] * 3, corners[t * 3 + j] * 3]
    const off = (flat[0] - points[p]) * looks[n] + (flat[1] - points[p + 1]) * looks[n + 1] + (flat[2] - points[p + 2]) * looks[n + 2]
    for (let k = 0; k < 3; k++) out[k] += (flat[k] - off * looks[n + k]) * parts[j] * 0.75
  }
  return out
}

// remeshed gives a body an even mesh: with edges of about `edge`, or with about as many faces as `faces` says. sharp keeps
// its sharp edges, and with a wall one that is not closed becomes a wall as thick as that, and not one whose holes are shut.
export function remeshed(body, { edge = null, faces = null, sharp = true, wall = 0 }) {
  const edges = sharp ? Math.min(100, Math.max(20, body.crease ?? CREASE)) : 0
  const solid = solidOf(wall > 0 ? walled(body, wall) : body)
  const { points, index, of } = solid
  // How many lines of a grid go through it, for steps of one metre: each is a face.
  let [through, area, fills] = [0, 0, 0]
  for (let t = 0; t < index.length; t += 3) {
    const v = areaVector(points, index.subarray(t, t + 3))
    through += Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])
    area += length(v)
    fills += dot(v, pointOf(points, index[t]))
  }
  let step = faces ? Math.sqrt(through / 2 / faces) : edge * Math.sqrt(through / area)
  let volume = new Volume(points, index, step)
  let skin = skinned(volume, edges)
  // Sides that lie in others count for nothing: with those the first guess has too few.
  if (faces && skin.faces.length && Math.abs(skin.faces.length / faces - 1) > 0.03) {
    step *= Math.sqrt(skin.faces.length / faces)
    volume = new Volume(points, index, step)
    skin = skinned(volume, edges)
  }
  // A shell has no room for a mesh that is as wide as its wall: its two sides run into one another, and its rim comes out torn.
  const wide = (fills / area) * (2 / 3)
  if (!volume.lids && step > wide / 2 && wide < Math.max(...boxSize(boxOf(points))) / 12) say({ thin: { wide, edge: step } })
  skin = withoutCrumbs(skin, piecesOf(points.length / 3, triplesOf(index)).size)
  if (!skin.faces.length) throw new Error(volume.lids ? 'it is open and has no inside: give it a wall, or a thickness' : `it is thinner than ${Number(step.toPrecision(2))} m: take shorter edges, or more faces`)
  const tree = new Tree(points, index)
  const whole = volume.lids ? { points: volume.points, index: volume.index, corners: [], looks: null } : solid
  const outside = volume.lids ? new Tree(volume.points, volume.index) : tree
  const made = evened(skin, volume, (x, y, z, most) => (outside.nearest(x, y, z, most) ? { t: outside.found, at: roundAt(outside.found < index.length / 3 ? solid : whole, outside.found, outside.parts) } : null), whole)
  for (const axis of [0, 1, 2]) alike(made, axis, Math.min(...volume.step) * 0.1)
  return taken({ points: made, faces: skin.faces, uvs: null, crease: of.crease === 0 ? 0 : sharp ? (of.crease ?? CREASE) : Math.max(of.crease ?? CREASE, SMOOTH) }, of, tree)
}

// piecesOf sorts faces into those that hang together by a point: a point of each piece -> its faces.
function piecesOf(count, faces) {
  const root = Int32Array.from({ length: count }, (_, i) => i)
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]]
    return i
  }
  for (const face of faces) for (let k = 1; k < face.length; k++) root[find(face[k])] = find(face[0])
  const out = new Map()
  faces.forEach((face, f) => {
    const own = find(face[0])
    out.has(own) ? out.get(own).push(f) : out.set(own, [f])
  })
  return out
}

const triplesOf = (index) => Array.from({ length: index.length / 3 }, (_, t) => index.subarray(t * 3, t * 3 + 3))

// withoutCrumbs takes tiny pieces out of a skin that is of more pieces than the body was: the tip of a horn that is thinner
// than the mesh is wide comes out as a crumb or two that float before it.
function withoutCrumbs(skin, most) {
  const pieces = piecesOf(skin.points.length / 3, skin.faces)
  if (pieces.size <= most) return skin
  const crumbs = [...pieces.values()].sort((a, b) => a.length - b.length).slice(0, pieces.size - most).filter((faces) => faces.length <= CRUMB)
  if (!crumbs.length) return skin
  const gone = new Set(crumbs.flat())
  const faces = skin.faces.filter((_, f) => !gone.has(f))
  const to = new Int32Array(skin.points.length / 3).fill(-1)
  let many = 0
  for (const face of faces) for (const i of face) if (to[i] < 0) to[i] = -2
  for (let i = 0; i < to.length; i++) if (to[i] === -2) to[i] = many++
  const pick = (list, wide) => {
    const out = new list.constructor(many * wide)
    to.forEach((j, i) => {
      if (j >= 0) for (let k = 0; k < wide; k++) out[j * wide + k] = list[i * wide + k]
    })
    return out
  }
  return { points: pick(skin.points, 3), faces: faces.map((face) => face.map((i) => to[i])), sharp: pick(skin.sharp, 1) }
}

// alike has the points of a body that is the same on both sides of an axis, but for a hair, be so to the last bit, so
// that a brush with a mirror finds on one side what it has on the other.
function alike(points, axis, near) {
  const cells = new Map()
  const key = (x, y, z) => `${x} ${y} ${z}`
  const cell = (n) => Math.floor(n / (near * 4))
  const count = points.length / 3
  for (let i = 0; i < count; i++) {
    const at = key(cell(points[i * 3]), cell(points[i * 3 + 1]), cell(points[i * 3 + 2]))
    cells.has(at) ? cells.get(at).push(i) : cells.set(at, [i])
  }
  const twin = new Int32Array(count)
  for (let i = 0; i < count; i++) {
    const to = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
    to[axis] = -to[axis]
    let [best, least] = [-1, near]
    const [low, high] = [to.map((n) => cell(n - near)), to.map((n) => cell(n + near))]
    for (let x = low[0]; x <= high[0]; x++) for (let y = low[1]; y <= high[1]; y++) for (let z = low[2]; z <= high[2]; z++) for (const j of cells.get(key(x, y, z)) ?? []) {
      const far = Math.hypot(points[j * 3] - to[0], points[j * 3 + 1] - to[1], points[j * 3 + 2] - to[2])
      if (far < least) [best, least] = [j, far]
    }
    if (best < 0) return
    twin[i] = best
  }
  if (twin.some((j, i) => twin[j] !== i)) return
  twin.forEach((j, i) => {
    if (j < i) return
    for (let k = 0; k < 3; k++) {
      const sign = k === axis ? -1 : 1
      points[i * 3 + k] = (points[i * 3 + k] + points[j * 3 + k] * sign) / 2 || 0
      points[j * 3 + k] = points[i * 3 + k] * sign || 0
    }
  })
}

// evened moves the points of a skin to where they lie evenly, each on the body still. on(x, y, z, most) is the place of the
// body nearest to another, and its triangle.
function evened({ points, faces, sharp }, { step }, on, whole) {
  const count = points.length / 3
  const most = Math.max(...step)
  let now = Float64Array.from(points)
  const start = new Int32Array(count + 1)
  for (const face of faces) for (const i of face) start[i + 1]++
  for (let i = 0; i < count; i++) start[i + 1] += start[i]
  const beside = new Int32Array(start[count])
  const next = start.slice()
  for (const face of faces) face.forEach((i, k) => (beside[next[i]++] = face[(k + 1) % 4]))
  // Over an edge of the body the skin goes from the one side to the other: a point there belongs to neither, and stays.
  const looks = new Float64Array(count * 3)
  for (const face of faces) {
    const v = areaVector(points, face)
    for (const i of face) for (let k = 0; k < 3; k++) looks[i * 3 + k] += v[k]
  }
  const between = (i, t) => {
    const [v, n] = [areaVector(whole.points, whole.index.subarray(t * 3, t * 3 + 3)), looks.subarray(i * 3, i * 3 + 3)]
    return v[0] * n[0] + v[1] * n[1] + v[2] * n[2] < length(v) * length(n) * 0.9
  }
  for (let round = 0; round <= ROUNDS; round++) {
    const to = now.slice()
    for (let i = 0; i < count; i++) {
      if (sharp[i]) continue
      let [x, y, z] = [now[i * 3], now[i * 3 + 1], now[i * 3 + 2]]
      if (round) {
        const many = start[i + 1] - start[i]
        let [sx, sy, sz] = [0, 0, 0]
        for (let n = start[i]; n < start[i + 1]; n++) {
          sx += now[beside[n] * 3]
          sy += now[beside[n] * 3 + 1]
          sz += now[beside[n] * 3 + 2]
        }
        x += (sx / many - x) * 0.6
        y += (sy / many - y) * 0.6
        z += (sz / many - z) * 0.6
      }
      const at = on(x, y, z, most)
      if (at && !between(i, at.t)) to.set(at.at, i * 3)
    }
    now = to
  }
  return Array.from(now)
}

// taken gives a new body what the faces and points of the old one said, by the place of the old one that is nearest.
export function taken(made, of, tree) {
  const out = { ...of, ...made }
  delete out.held // edges of the old one, by the numbers of its points
  const count = made.points.length / 3
  if (of.colours || of.marks) {
    const at = new Float64Array(count * 3)
    const from = new Int32Array(count)
    for (let i = 0; i < count; i++) {
      tree.nearest(made.points[i * 3], made.points[i * 3 + 1], made.points[i * 3 + 2])
      from[i] = tree.found
      at.set(tree.parts, i * 3)
    }
    const mixed = (list, wide) => Array.from({ length: count * wide }, (_, n) => {
      const [i, k] = [Math.floor(n / wide), n % wide]
      return [0, 1, 2].reduce((sum, j) => sum + list[of.faces[from[i]][j] * wide + k] * at[i * 3 + j], 0)
    })
    if (of.colours) out.colours = mixed(of.colours, 3)
    if (of.marks) out.marks = Object.fromEntries(Object.entries(of.marks).map(([name, list]) => [name, mixed(list, 1)]))
  }
  if (of.looks || of.tags) {
    const faceOf = made.faces.map((face) => {
      const [x, y, z] = [0, 1, 2].map((k) => face.reduce((sum, i) => sum + made.points[i * 3 + k], 0) / face.length)
      tree.nearest(x, y, z)
      return tree.found
    })
    for (const key of ['looks', 'tags']) if (of[key]) out[key] = faceOf.map((f) => of[key][f])
  }
  return out
}

// walled gives a body that is not closed a thickness, half of it to each side.
export function walled(of, wall) {
  const count = of.points.length / 3
  const net = netOf(of)
  const looks = Array.from({ length: count }, (_, i) => unit(net.around(i).reduce((sum, f) => areaVector(of.points, of.faces[f]).map((n, k) => n + sum[k]), [0, 0, 0]), [0, 0, 0]))
  const off = (side) => of.points.map((n, i) => n + (looks[Math.floor(i / 3)][i % 3] * wall * side) / 2)
  const rims = net.edges.flatMap(({ a, b, faces }) => {
    if (faces.length !== 1) return []
    const face = of.faces[faces[0]]
    const [p, q] = face[(face.indexOf(a) + 1) % face.length] === b ? [a, b] : [b, a]
    return [{ face: [q, p, p + count, q + count], of: faces[0] }]
  })
  const from = [...of.faces.map((_, f) => f), ...of.faces.map((_, f) => f), ...rims.map((one) => one.of)]
  const twice = (list) => list && [...list, ...list]
  return {
    ...of,
    points: [...off(1), ...off(-1)],
    faces: [...of.faces, ...of.faces.map((face) => face.map((i) => i + count).reverse()), ...rims.map(({ face }) => face)],
    uvs: null,
    ...(of.looks ? { looks: from.map((f) => of.looks[f]) } : {}),
    ...(of.tags ? { tags: from.map((f) => of.tags[f]) } : {}),
    ...(of.colours ? { colours: twice(Array.from(of.colours)) } : {}),
    ...(of.marks ? { marks: Object.fromEntries(Object.entries(of.marks).map(([name, list]) => [name, twice(Array.from(list))])) } : {}),
  }
}

export const hasHoles = (of) => closedUp(of.points, cut(of).faces.flat()).lids > 0
