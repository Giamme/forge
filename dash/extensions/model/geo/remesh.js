// remesh.js: another mesh of the same form: an even one, nearly all of quads, out of the volume that a body fills.
import { CREASE, areaVector, cut, finish, pointOf, some } from './body.js'
import { topOf } from './groups.js'
import { LARGEST } from './limits.js'
import { Places } from './links.js'
import { netOf } from './net.js'
import { rounded } from './rounded.js'
import { say } from './told.js'
import { Tree } from './tree.js'
import { boxOf, boxSize, dot, length, unit } from './vec.js'
import { HAIR, Volume, closedUp, facesIn, skinned } from './volume.js'

const CRUMB = 60 // faces that a piece may have to be one that nobody made
const ROUNDS = 4 // times that its points are moved to where they lie evenly
export const FINE = 250_000 // faces from which on a mesh is so fine that the body has to be round itself, and not only drawn so: one of fewer
// comes out as it always did
const OFF = 0.05 // of an edge: how far that may be from round
const SMOOTH = 80 // degrees: what turns by less is smooth on a body that is all of small faces

// solidOf is a body as triangles that all have an area: { points, index, of, normals }. normals are three to a corner, as
// the body is drawn, so that what lies between the corners of a round body is known to be round.
export function solidOf(body) {
  const tri = cut(body)
  const of = some(tri, (f) => length(areaVector(tri.points, tri.faces[f])) > 1e-14)
  if (!of.faces.length) throw new Error('it has no faces')
  const { normals, index } = finish({ points: of.points, faces: of.faces, uvs: null, crease: of.crease })
  const all = new Uint32Array(of.faces.length * 3)
  of.faces.forEach((face, t) => all.set(face, t * 3))
  return { of, points: Float64Array.from(of.points), index: all, looks: normals, corners: index }
}

// roundAt is the place of a triangle's skin as it is drawn, put into three numbers of a list: where the triangle is flat and its
// normals say that it is round, it is where the round skin would be. parts is how much of each corner the place is.
export function roundAt({ points, index, looks, corners }, t, parts, out, o = 0) {
  let [x, y, z] = [0, 0, 0]
  for (let j = 0; j < 3; j++) {
    const p = index[t * 3 + j] * 3
    x += points[p] * parts[j]
    y += points[p + 1] * parts[j]
    z += points[p + 2] * parts[j]
  }
  out[o] = x
  out[o + 1] = y
  out[o + 2] = z
  if (corners.length !== index.length) return
  let [a, b, c] = [x * 0.25, y * 0.25, z * 0.25]
  for (let j = 0; j < 3; j++) {
    const [p, n] = [index[t * 3 + j] * 3, corners[t * 3 + j] * 3]
    const off = (x - points[p]) * looks[n] + (y - points[p + 1]) * looks[n + 1] + (z - points[p + 2]) * looks[n + 2]
    a += (x - off * looks[n]) * parts[j] * 0.75
    b += (y - off * looks[n + 1]) * parts[j] * 0.75
    c += (z - off * looks[n + 2]) * parts[j] * 0.75
  }
  out[o] = a
  out[o + 1] = b
  out[o + 2] = c
}

// remeshed gives a body an even mesh: with edges of about `edge`, or with about as many faces as `faces` says. sharp keeps
// its sharp edges, and with a wall one that is not closed becomes a wall as thick as that, and not one whose holes are shut.
export function remeshed(body, { edge = null, faces = null, sharp = true, wall = 0 }) {
  const edges = sharp ? Math.min(100, Math.max(20, body.crease ?? CREASE)) : 0
  const flat = solidOf(wall > 0 ? walled(body, wall) : body)
  const { of } = flat
  let solid = flat
  let grid = faces > FINE ? null : gridOf(flat, edge, faces)
  const isFine = !grid || grid.many > FINE
  if (isFine) {
    const round = rounded(flat, stepFor(flat, edge, faces).step * OFF)
    if (round) solid = solidOf(round)
    grid = gridOf(solid, edge, faces, HAIR)
  }
  const { points, index } = solid
  const { volume, step, wide } = grid
  let skin = skinned(volume, edges)
  // A shell has no room for a mesh that is as wide as its wall: its two sides run into one another, and its rim comes out torn.
  if (!volume.lids && step > wide / 2 && wide < Math.max(...boxSize(boxOf(points))) / 12) say({ thin: { wide, edge: step } })
  skin = withoutCrumbs(skin, piecesOf(points.length / 3, index, 3).sizes.length)
  if (!skin.corners.length) throw new Error(volume.lids ? 'it is open and has no inside: give it a wall, or a thickness' : `it is thinner than ${Number(step.toPrecision(2))} m: take shorter edges, or more faces`)
  const tree = new Tree(points, index)
  const whole = volume.lids ? { points: volume.points, index: volume.index, corners: [], looks: null } : solid
  const outside = volume.lids ? new Tree(volume.points, volume.index) : tree
  volume.lines = volume.rows = null // of a body of a million faces they take the room that the rest needs
  const made = evened(skin, { step: volume.step, outside, solid, whole, isFine })
  for (const axis of [0, 1, 2]) alike(made, axis, Math.min(...volume.step) * 0.1)
  const quads = []
  for (let c = 0; c < skin.corners.length; c += 4) quads.push([skin.corners[c], skin.corners[c + 1], skin.corners[c + 2], skin.corners[c + 3]])
  return taken({ points: Array.from(made), faces: quads, uvs: null, crease: of.crease === 0 ? 0 : sharp ? (of.crease ?? CREASE) : Math.max(of.crease ?? CREASE, SMOOTH) }, of, solid === flat ? tree : new Tree(flat.points, flat.index))
}

// stepFor is how long the steps of a grid have to be for a mesh with edges as long as `edge`, or with about as many faces as `faces`
// says; wide is how wide the body is, as a wall is that has two sides.
function stepFor({ points, index }, edge, faces) {
  // How many lines of a grid go through it, for steps of one metre: each is a face.
  let [through, area, fills] = [0, 0, 0]
  for (let t = 0; t < index.length; t += 3) {
    const v = areaVector(points, [index[t], index[t + 1], index[t + 2]])
    through += Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])
    area += length(v)
    fills += dot(v, pointOf(points, index[t]))
  }
  return { step: faces ? Math.sqrt(through / 2 / faces) : edge * Math.sqrt(through / area), wide: (fills / area) * (2 / 3) }
}

// gridOf lays that grid through the body: { volume, step, many, wide }, many being how many faces its skin has.
function gridOf(solid, edge, faces, hair = 0) {
  const { points, index } = solid
  const first = stepFor(solid, edge, faces)
  let { step } = first
  let volume = new Volume(points, index, step, 1, hair)
  // Sides that lie in others count for nothing: with those the first guess has too few.
  let many = facesIn(volume)
  if (faces && many && Math.abs(many / faces - 1) > 0.03) {
    step *= Math.sqrt(many / faces)
    volume = new Volume(points, index, step, 1, hair)
    many = facesIn(volume)
  }
  // As many as a body may have is what somebody asks for who wants the most: then a few too many would be none at all.
  for (let tries = 0; faces && faces <= LARGEST && many > LARGEST && tries < 4; tries++) {
    step *= Math.sqrt(many / (LARGEST * 0.995))
    volume = new Volume(points, index, step, 1, hair)
    many = facesIn(volume)
  }
  return { volume, step, many, wide: first.wide }
}

// piecesOf sorts faces of so many corners each into those that hang together by a point: { own, sizes }, the piece of each
// face, and how many faces each has.
function piecesOf(count, corners, sides) {
  const up = new Int32Array(count)
  for (let i = 0; i < count; i++) up[i] = i
  for (let c = 0; c < corners.length; c += sides) for (let k = 1; k < sides; k++) up[topOf(up, corners[c + k])] = topOf(up, corners[c])
  const number = new Int32Array(count).fill(-1)
  const own = new Int32Array(corners.length / sides)
  const sizes = []
  for (let f = 0; f < own.length; f++) {
    const top = topOf(up, corners[f * sides])
    if (number[top] < 0) number[top] = sizes.push(0) - 1
    own[f] = number[top]
    sizes[own[f]]++
  }
  return { own, sizes }
}

// withoutCrumbs takes tiny pieces out of a skin that is of more pieces than the body was: the tip of a horn that is thinner
// than the mesh is wide comes out as a crumb or two that float before it.
function withoutCrumbs({ points, corners, sharp }, most) {
  const { own, sizes } = piecesOf(points.length / 3, corners, 4)
  if (sizes.length <= most) return { points, corners, sharp }
  const crumbs = new Set(sizes.map((_, i) => i).sort((a, b) => sizes[a] - sizes[b]).slice(0, sizes.length - most).filter((i) => sizes[i] <= CRUMB))
  if (!crumbs.size) return { points, corners, sharp }
  const left = corners.filter((_, c) => !crumbs.has(own[c >> 2]))
  const to = new Int32Array(points.length / 3).fill(-1)
  for (const i of left) to[i] = 0
  let many = 0
  for (let i = 0; i < to.length; i++) if (to[i] === 0) to[i] = many++
  const pick = (list, wide) => {
    const out = new list.constructor(many * wide)
    for (let i = 0; i < to.length; i++) if (to[i] >= 0) for (let k = 0; k < wide; k++) out[to[i] * wide + k] = list[i * wide + k]
    return out
  }
  return { points: pick(points, 3), corners: left.map((i) => to[i]), sharp: pick(sharp, 1) }
}

// alike has the points of a body that is the same on both sides of an axis, but for a hair, be so to the last bit, so
// that a brush with a mirror finds on one side what it has on the other.
function alike(points, axis, near) {
  const count = points.length / 3
  const cell = (n) => Math.floor(n / (near * 4))
  // The points in each cell, one after the other.
  const cells = new Places(count)
  const own = new Int32Array(count)
  for (let i = 0; i < count; i++) own[i] = cells.of(cell(points[i * 3]), cell(points[i * 3 + 1]), cell(points[i * 3 + 2]))
  const first = new Int32Array(cells.many).fill(-1)
  const next = new Int32Array(count)
  for (let i = count - 1; i >= 0; i--) {
    next[i] = first[own[i]]
    first[own[i]] = i
  }
  const twin = new Int32Array(count)
  for (let i = 0; i < count; i++) {
    const a = axis === 0 ? -points[i * 3] : points[i * 3]
    const b = axis === 1 ? -points[i * 3 + 1] : points[i * 3 + 1]
    const c = axis === 2 ? -points[i * 3 + 2] : points[i * 3 + 2]
    let [best, least] = [-1, near]
    for (let x = cell(a - near); x <= cell(a + near); x++) for (let y = cell(b - near); y <= cell(b + near); y++) for (let z = cell(c - near); z <= cell(c + near); z++) {
      const at = cells.find(x, y, z)
      for (let j = at < 0 ? -1 : first[at]; j >= 0; j = next[j]) {
        const far = Math.hypot(points[j * 3] - a, points[j * 3 + 1] - b, points[j * 3 + 2] - c)
        if (far < least) [best, least] = [j, far]
      }
    }
    if (best < 0) return
    twin[i] = best
  }
  for (let i = 0; i < count; i++) if (twin[twin[i]] !== i) return
  for (let i = 0; i < count; i++) {
    const j = twin[i]
    if (j < i) continue
    for (let k = 0; k < 3; k++) {
      const sign = k === axis ? -1 : 1
      points[i * 3 + k] = (points[i * 3 + k] + points[j * 3 + k] * sign) / 2 || 0
      points[j * 3 + k] = points[i * 3 + k] * sign || 0
    }
  }
}

// besideIn are the points to which each has an edge, one after the other: those of i are beside[start[i]] up to start[i + 1].
function besideIn(corners, count) {
  const start = new Int32Array(count + 1)
  for (let c = 0; c < corners.length; c++) start[corners[c] + 1]++
  for (let i = 0; i < count; i++) start[i + 1] += start[i]
  const beside = new Int32Array(corners.length)
  const next = start.slice()
  for (let c = 0; c < corners.length; c++) beside[next[corners[c]]++] = corners[c % 4 === 3 ? c - 3 : c + 1]
  return { start, beside }
}

// evened moves the points of a skin to where they lie evenly, each on the body still. outside is the tree of the body as it is
// closed (whole); solid is the body itself, whose triangles come first in it. isFine says that where the body looks is told by its
// normals, and not by the triangle: where those are one over an edge there is none.
function evened({ points, corners, sharp }, { step, outside, solid, whole, isFine }) {
  const count = points.length / 3
  const most = Math.max(...step)
  let now = Float64Array.from(points)
  const { start, beside } = besideIn(corners, count)
  // Over an edge of the body the skin goes from the one side to the other: a point there belongs to neither, and stays.
  const looks = new Float64Array(count * 3)
  for (let c = 0; c < corners.length; c += 4) {
    const v = areaVector(points, [corners[c], corners[c + 1], corners[c + 2], corners[c + 3]])
    for (let n = c; n < c + 4; n++) for (let k = 0; k < 3; k++) looks[corners[n] * 3 + k] += v[k]
  }
  const { points: old, index } = whole
  const own = index.length === solid.index.length ? Infinity : solid.index.length / 3
  const drawn = (t) => [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, j) => sum + solid.looks[solid.corners[t * 3 + j] * 3 + k] * outside.parts[j], 0))
  const isBetween = (i, t) => {
    const v = isFine && t < own ? drawn(t) : areaVector(old, [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]])
    const [x, y, z] = [looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2]]
    return v[0] * x + v[1] * y + v[2] * z < length(v) * Math.hypot(x, y, z) * 0.9
  }
  let to = now.slice()
  const last = new Int32Array(count).fill(-1) // the triangle that each lay on in the round before: it is not far from there
  for (let round = 0; round <= ROUNDS; round++) {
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
      const isThere = outside.nearest(x, y, z, most, last[i])
      last[i] = outside.found
      if (isThere && !isBetween(i, last[i])) roundAt(last[i] < own ? solid : whole, last[i], outside.parts, to, i * 3)
      else for (let k = i * 3; k < i * 3 + 3; k++) to[k] = now[k]
    }
    ;[now, to] = [to, now]
  }
  return now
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
      return [0, 1, 2].reduce((sum, j) => sum + list[tree.index[from[i] * 3 + j] * wide + k] * at[i * 3 + j], 0)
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
