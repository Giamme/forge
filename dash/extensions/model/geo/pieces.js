// pieces.js: the pieces of a body, each of them faces that share points: how large each is, and which faces of them nobody
// can see, as they lie inside another one.
import { closed, cut, some } from './body.js'
import { joinLow, topOf } from './groups.js'
import { Skin } from './near.js'
import { netOf } from './net.js'
import { SAME, distance } from './vec.js'

const ROUND = 8 // times what a piece holds against its surface: about how thick it is, whatever its form
const OUT = 1e-4 // of how long the body is: how far before a face it is asked what is there
const SPLINTER = 0.01 // of the longest piece: less of one that is hidden else is not worth a face
const STEP = 0.014 // of how long the body is: a face is looked at in parts no longer than this
const LOOKS = [[1 / 3, 1 / 3, 1 / 3], [0.9, 0.05, 0.05], [0.05, 0.9, 0.05], [0.05, 0.05, 0.9], [0.48, 0.48, 0.04], [0.04, 0.48, 0.48], [0.48, 0.04, 0.48]] // of a triangle

// piecesOf are the pieces of a body in the order of their first faces: each { faces, box, long, thick, area, isHollow }: the numbers of its
// faces, the box around it, how long that is from corner to corner, how thick the piece is, how much skin it has, and whether it is turned
// inwards, as the walls around the air in a box are.
export function piecesOf({ points, faces }) {
  const up = Int32Array.from({ length: points.length / 3 }, (_, i) => i)
  for (const face of faces) for (let k = 1; k < face.length; k++) joinLow(up, face[0], face[k])
  const out = new Map() // the first point of a piece -> the piece
  faces.forEach((face, f) => {
    const top = topOf(up, face[0])
    if (!out.has(top)) out.set(top, { faces: [], box: { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, area: 0, holds: 0 })
    const piece = out.get(top)
    piece.faces.push(f)
    const { min, max } = piece.box
    for (const i of face) for (let k = 0; k < 3; k++) {
      if (points[i * 3 + k] < min[k]) min[k] = points[i * 3 + k]
      if (points[i * 3 + k] > max[k]) max[k] = points[i * 3 + k]
    }
    // Both are told from a point of the piece itself, so that where it stands makes no difference.
    const o = top * 3
    const at = (i, k) => points[i * 3 + k] - points[o + k]
    for (let n = 2; n < face.length; n++) {
      const [a, b, c] = [face[0], face[n - 1], face[n]]
      const [ux, uy, uz] = [at(b, 0) - at(a, 0), at(b, 1) - at(a, 1), at(b, 2) - at(a, 2)]
      const [vx, vy, vz] = [at(c, 0) - at(a, 0), at(c, 1) - at(a, 1), at(c, 2) - at(a, 2)]
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
      piece.area += Math.hypot(x, y, z) / 2
      piece.holds += (x * at(a, 0) + y * at(a, 1) + z * at(a, 2)) / 6
    }
  })
  return [...out.values()].map(({ faces: own, box, area, holds }) => {
    const long = Math.hypot(...box.max.map((n, k) => n - box.min[k]))
    // What is open, or flat, holds nothing: then it is as thick as it is long.
    const thick = (Math.abs(holds) / (area || 1)) * ROUND
    return { faces: own, box, long, thick: thick > long * 1e-3 ? Math.min(thick, long) : long, area, isHollow: holds < 0 }
  })
}

// mostOf is the largest of what `of` says of some pieces. There may be a hundred thousand of them, as many as no call takes as arguments.
export const mostOf = (pieces, of) => pieces.reduce((most, one) => Math.max(most, of(one)), 0)

// without is a body without some of its pieces.
export function without(body, pieces) {
  if (!pieces.length) return body
  const gone = new Uint8Array(body.faces.length)
  for (const { faces } of pieces) for (const f of faces) gone[f] = 1
  return some(body, (f) => !gone[f])
}

// seenOf is a body without the faces that nobody can see: those that lie wholly inside another piece of it, or against one.
// A piece that is not closed hides nothing, and neither does one what stands in the air that is within it.
export function seenOf(body) {
  const pieces = piecesOf(body)
  if (pieces.length < 2) return body
  const { points, faces } = body
  const all = pieces.reduce(({ min, max }, { box }) => ({ min: min.map((n, k) => Math.min(n, box.min[k])), max: max.map((n, k) => Math.max(n, box.max[k])) }), pieces[0].box)
  const whole = Math.hypot(...all.max.map((n, k) => n - all.min[k]))
  const out = whole * OUT
  // Only what is closed hides something, which takes four faces: each is asked for that once another piece lies in its box.
  const skins = new Map()
  const hides = (m) => {
    if (!skins.has(m)) skins.set(m, skinOf(body, pieces[m]))
    return skins.get(m)
  }
  const large = pieces.flatMap((piece, m) => (piece.faces.length > 3 ? [m] : []))
  const hidden = new Uint8Array(faces.length)
  pieces.forEach((piece, n) => {
    const { min, max } = piece.box
    const around = large.filter((m) => m !== n && [0, 1, 2].every((k) => pieces[m].box.min[k] <= max[k] && pieces[m].box.max[k] >= min[k]) && hides(m))
    if (!around.length) return
    // The air within a piece is told by its walls, its own ones also for themselves.
    const skins = around.filter((m) => !pieces[m].isHollow).map(hides)
    const hollows = [...around.filter((m) => pieces[m].isHollow), ...(piece.isHollow && hides(n) ? [n] : [])].map(hides)
    if (skins.length) for (const f of piece.faces) hidden[f] = isHidden(points, faces[f], { out, step: whole * STEP }, skins, hollows) ? 1 : 0
  })
  if (!hidden.includes(1)) return body
  // Of a piece that lies in another nearly wholly a splinter may be left, which is nothing either.
  const left = some(body, (f) => !hidden[f])
  const least = mostOf(pieces, ({ long }) => long) * SPLINTER
  return without(left, piecesOf(left).filter((one) => one.long < least && !pieces.some(({ box }) => box.min.every((n, k) => n === one.box.min[k]) && box.max.every((n, k) => n === one.box.max[k]))))
}

const RAYS = 48 // ways that are looked along from a place, over all sides
const PARTS = 0.06 // of how long the body is: a face is looked from in parts about as long
const ways = Array.from({ length: RAYS }, (_, i) => {
  const y = 1 - (2 * i + 1) / RAYS
  const turn = i * Math.PI * (3 - Math.sqrt(5)) + 0.37
  return [Math.cos(turn) * Math.sqrt(1 - y * y), y, Math.sin(turn) * Math.sqrt(1 - y * y)]
})

// inSight is a body without the faces that nobody sees from outside of it: the walls within a box whose lid is shut.
export function inSight(body) {
  const { points, faces } = body
  // A face with four corners that is not flat is looked from where its triangles are, or it would lie beneath them.
  const three = cut({ points: Array.from(points), faces, uvs: null, looks: faces.map((_, f) => f) })
  const parts = faces.map(() => [])
  three.faces.forEach((part, t) => parts[three.looks[t]].push(part))
  const skin = new Skin({ positions: three.points, index: Uint32Array.from(three.faces.flat()) }, SAME)
  if (!skin.top) return body
  const whole = Math.hypot(...skin.top.max.map((n, k) => n - skin.top.min[k]))
  const [out, step] = [whole * OUT, whole * PARTS]
  const isFree = (from, look) =>
    ways.some((way) => {
      if (way[0] * look[0] + way[1] * look[1] + way[2] * look[2] < 0.04) return false
      let met = false
      skin.hits(from, way, () => ((met = true), 0))
      return !met
    })
  const isSeen = (f) => {
    for (const face of parts[f]) {
      const all = face.map((i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])
      const [a, b, c] = all
      const [u, v] = [b.map((one, k) => one - a[k]), c.map((one, k) => one - a[k])]
      const look = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const long = Math.hypot(...look)
      if (!(long > 0)) continue
      const way = look.map((one) => one / long)
      const from = (part) => mixed(all, part).map((one, k) => one + way[k] * out)
      const many = Math.min(8, Math.ceil(Math.max(distance(a, b), distance(b, c), distance(c, a)) / step))
      if (LOOKS.slice(0, 4).some((part) => isFree(from(part), way))) return true
      for (let i = 0; i < many; i++) for (let j = 0; i + j < many; j++) if (many > 1 && isFree(from([(i + 1 / 3) / many, (j + 1 / 3) / many, 1 - (i + j + 2 / 3) / many]), way)) return true
    }
    return false
  }
  const seen = faces.map((_, f) => isSeen(f))
  if (!seen.includes(false)) return body
  const left = goneOn(body, seen)
  return left.includes(false) ? some(body, (f) => left[f]) : body
}

const SOFT = Math.cos((40 * Math.PI) / 180) // so far two faces may turn for one to go on in the other
const WORTH = 3 // faces that have to go for each edge of the hole that this makes

// goneOn is which faces of a body stay, by those that are seen: where a soft form goes on out of sight, as into an ear or a fold, the next
// faces stay too, and so does a small patch of it. A hole there would show from a side that nobody looked from, and cuts the picture up.
function goneOn(body, seen) {
  const net = netOf(body)
  const { looks } = net
  const nexts = (f) => net.sides(f).flatMap((e) => net.edges[e].faces.filter((g) => g !== f && looks[f][0] * looks[g][0] + looks[f][1] * looks[g][1] + looks[f][2] * looks[g][2] > SOFT))
  const stays = seen.slice()
  for (let f = 0; f < seen.length; f++) if (!seen[f] && nexts(f).some((g) => seen[g])) stays[f] = true
  const met = stays.slice()
  for (let f = 0; f < met.length; f++) {
    if (met[f]) continue
    met[f] = true
    const patch = [f]
    let rim = 0
    for (let i = 0; i < patch.length; i++) {
      for (const g of nexts(patch[i])) {
        if (stays[g]) rim++
        else if (!met[g]) {
          met[g] = true
          patch.push(g)
        }
      }
    }
    if (patch.length < rim * WORTH) for (const g of patch) stays[g] = true
  }
  return stays
}

// skinOf is one piece as what lies within it is told by, or null where it is open.
function skinOf({ points, faces }, piece) {
  const to = new Map()
  const places = []
  const toOwn = (i) => {
    if (!to.has(i)) to.set(i, places.push(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]) / 3 - 1)
    return to.get(i)
  }
  const own = cut({ points: places, faces: piece.faces.map((f) => faces[f].map(toOwn)), uvs: null })
  return closed(own) ? new Skin({ positions: own.points, index: Uint32Array.from(own.faces.flat()) }, SAME) : null
}

// isHidden says whether all of a face lies inside some skins, looked at a little before it, and not in the air that some hollows are. What covers a large face here and there, as
// guards do at the corners of a lid, leaves most of it in sight: so it is looked at in parts as small as step, or in one where the
// nearest skin is further away than that part reaches. Two that lie on one another are asked only whether they do.
function isHidden(points, face, { out, step }, skins, hollows) {
  const countIn = (all, p) => all.reduce((sum, skin) => sum + skin.holds(p), 0)
  const isIn = (p) => (hollows.length ? countIn(skins, p) > countIn(hollows, p) : skins.some((skin) => skin.holds(p)))
  for (let n = 2; n < face.length; n++) {
    const [a, b, c] = [face[0], face[n - 1], face[n]].map((i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])
    const [u, v] = [b.map((one, k) => one - a[k]), c.map((one, k) => one - a[k])]
    const look = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const long = Math.hypot(...look)
    if (!(long > 0)) continue
    const before = look.map((one) => (one / long) * out)
    const all = [a, b, c].map((p) => p.map((one, k) => one + before[k]))
    if (!LOOKS.every((part) => isIn(mixed(all, part)))) return false
    const left = [all]
    while (left.length) {
      const [p, q, r] = left.pop()
      const sides = [distance(p, q), distance(q, r), distance(r, p)]
      const most = Math.max(...sides)
      const middle = mixed([p, q, r], LOOKS[0])
      const skin = !hollows.length && skins.find((one) => one.holds(middle, true))
      if (!skin && !isIn(middle)) return false
      if (most <= step || (skin && skin.near(middle, most) === null)) continue
      // Cut across its longest side.
      const [x, y, z] = [[p, q, r], [q, r, p], [r, p, q]][sides.indexOf(most)]
      const half = x.map((one, k) => (one + y[k]) / 2)
      left.push([x, half, z], [half, y, z])
    }
  }
  return true
}

const mixed = ([a, b, c], [p, q, r]) => a.map((one, k) => one * p + b[k] * q + c[k] * r)
