// faults.js: what is wrong with a mesh by itself, whatever it is of: holes, faces that lie on one another or look the wrong
// way, bits that came off, a surface that runs through itself. A place is one of the body's own. What was found once is
// kept as long as the mesh is: the check runs after each change, and nearly all bodies are then as they were.
import { areaVector, pointOf } from './body.js'
import { bodyIn } from './build.js'
import { netOf } from './net.js'
import { chainsOf, piecesOf, surfaceOf } from './reach.js'
import { boxOf, boxSize, cross, distance, dot, mul, sub } from './vec.js'

const MOST = 120_000 // faces of a body that are looked at
const CLOSE = 60_000 // triangles of one that is set against itself
const BITS = 0.004 // of the whole surface: a piece with less than that is a bit that came off
const WARPED = 6 // times as wide one way as the other: a picture that is stretched so much looks wrong whatever it shows
const RASTER = 160 // cells a side, for what lies twice on a picture

const kept = new WeakMap()
const once = (made, name, work) => {
  const own = kept.get(made) ?? kept.set(made, {}).get(made)
  if (!(name in own)) own[name] = work()
  return own[name]
}

const middleOf = (points, list) => mul(list.reduce((sum, i) => sum.map((n, k) => n + points[i * 3 + k]), [0, 0, 0]), 1 / (list.length || 1))
const sizeOf = ({ points }) => Math.max(...boxSize(boxOf(points)), 1e-9)

// faultsOf looks a mesh over: null for one that is too large, else
//   rims    [{ at, edges, long }]: its open edges, each way round a hole, the longest first
//   forks   { count, at }: edges with more than two faces
//   turned  { count, at, all }: faces that look the other way than their neighbours; all: every one looks inwards
//   none    { count, at }: faces of no area
//   twice   { count, at }: points on open edges that lie at the same place as others: a seam that was never joined
//   bits    { count, faces, at }: pieces that are tiny beside the rest
//   apart   { count, at }: larger pieces that do not hang together, and where the smallest of them is
//   bent    { count, at, far }: faces of more than four corners that are not flat
export function faultsOf(made) {
  return once(made, 'faults', () => {
    const body = bodyIn(made)
    const { points, faces } = body
    if (!faces.length || faces.length > MOST) return null
    const net = netOf(body)
    const size = sizeOf(body)
    const out = { rims: [], forks: null, turned: null, none: null, twice: null, bits: null, apart: null, bent: null }
    const middle = (list) => middleOf(points, list)

    const open = net.edges.filter((edge) => edge.faces.length === 1)
    out.rims = chainsOf(open).map((chain) => ({ at: middle(chain.points), edges: chain.closed ? chain.points.length : chain.points.length - 1, long: chain.points.reduce((sum, i, k) => sum + (k || chain.closed ? distance(pointOf(points, i), pointOf(points, chain.points.at(k - 1))) : 0), 0) })).sort((a, b) => b.long - a.long)
    const forks = net.edges.filter((edge) => edge.faces.length > 2)
    if (forks.length) out.forks = { count: forks.length, at: middle([forks[0].a, forks[0].b]) }
    if (open.length > 1) out.twice = seamOf(points, open, size)

    // An edge that both its faces go along the same way has one of them the wrong way round.
    const { none, turned, inward } = waysOf(body, net, size)
    if (none.length) out.none = { count: none.length, at: middle(faces[none[0]]) }
    if (turned.length) out.turned = { count: turned.length, at: middle(faces[turned[0]]), all: false }
    else if (inward && !open.length) out.turned = { count: faces.length, at: middle(faces[0]), all: true }

    const pieces = piecesOf(body, faces.map((_, f) => f))
    if (pieces.length > 1) {
      const area = (list) => list.reduce((sum, f) => sum + Math.hypot(...areaVector(points, faces[f])) / 2, 0)
      const sizes = pieces.map(area)
      const most = Math.max(...sizes)
      const large = pieces.map((_, i) => i).filter((i) => sizes[i] >= most * BITS).sort((a, b) => sizes[b] - sizes[a])
      if (large.length > 1) out.apart = { count: large.length, at: middle([...new Set(pieces[large.at(-1)].flatMap((f) => faces[f]))]) }
      const bits = pieces.filter((_, i) => sizes[i] < most * BITS)
      // A few hundred small pieces are gravel or hair, which somebody meant.
      if (bits.length && bits.length <= 40) out.bits = { count: bits.length, faces: bits.reduce((sum, one) => sum + one.length, 0), at: middle([...new Set(bits[0].flatMap((f) => faces[f]))]) }
    }

    const bent = faces.flatMap((face, f) => {
      if (face.length < 5) return []
      const about = net.middles[f]
      const corners = face.map((i) => sub(pointOf(points, i), about))
      const far = Math.max(...corners.map((p) => Math.abs(dot(p, net.looks[f]))))
      const wide = Math.max(...corners.map((p) => Math.hypot(...p)))
      return far > wide * 0.08 && far > size * 0.002 ? [{ f, far }] : []
    })
    if (bent.length) {
      const worst = bent.reduce((a, b) => (b.far > a.far ? b : a))
      out.bent = { count: bent.length, at: net.middles[worst.f], far: worst.far }
    }
    return out
  })
}

// seamOf finds points of open edges that lie at the same place.
function seamOf(points, open, size) {
  const step = size * 1e-5
  const at = new Map()
  let [count, first] = [0, null]
  for (const i of new Set(open.flatMap(({ a, b }) => [a, b]))) {
    const key = pointOf(points, i).map((n) => Math.round(n / step)).join()
    if (at.has(key)) {
      count++
      first ??= pointOf(points, i)
    }
    at.set(key, i)
  }
  return count > 1 ? { count, at: first } : null
}

// waysOf goes over each piece from face to face: turned are those that look the other way than most of their piece, and
// inward says whether the whole of it looks into itself.
function waysOf({ points, faces }, net, size) {
  const none = []
  const way = new Int8Array(faces.length)
  const turned = []
  let volume = 0
  const along = (f, { a, b }) => {
    const face = faces[f]
    return face.some((i, k) => i === a && face[(k + 1) % face.length] === b)
  }
  faces.forEach((face, f) => {
    const looks = areaVector(points, face)
    // Far below what a hand or a rounded number makes: such a face is a line, or a point.
    if (Math.hypot(...looks) < size * size * 1e-11) none.push(f)
    volume += dot(pointOf(points, face[0]), looks) / 6
    if (way[f]) return
    way[f] = 1
    const piece = [f]
    for (let i = 0; i < piece.length; i++) {
      for (const e of net.sides(piece[i])) {
        const edge = net.edges[e]
        if (edge.faces.length !== 2) continue
        const [g] = edge.faces.filter((one) => one !== piece[i])
        if (g === undefined || way[g]) continue
        way[g] = along(piece[i], edge) === along(g, edge) ? -way[piece[i]] : way[piece[i]]
        piece.push(g)
      }
    }
    const other = piece.filter((g) => way[g] < 0)
    if (other.length) turned.push(...(other.length > piece.length / 2 ? piece.filter((g) => way[g] > 0) : other))
  })
  return { none, turned, inward: volume < 0 }
}

// crossingOf is a place where the surface of a body runs through itself, { at, count }, or null: one piece of it, as two
// that stand in one another are how many a thing is built. count is of pairs of triangles, 200 at the most.
export function crossingOf(made) {
  if (made.mesh.index.length / 3 > CLOSE) return null
  return once(made, 'crossing', () => {
    const { corners, faceOf, body, skin } = surfaceOf(made)
    const pieces = piecesOf(body, body.faces.map((_, f) => f))
    const piece = new Int32Array(body.faces.length)
    pieces.forEach((list, i) => list.forEach((f) => (piece[f] = i)))
    let [count, at] = [0, null]
    skin.crossings(Array.from(skin.order, (t) => corners[t]), sizeOf(body) * 1e-4, (i, j, place) => {
      const [f, g] = [faceOf[skin.order[i]], faceOf[skin.order[j]]]
      if (piece[f] !== piece[g] || f === g) return true
      count++
      at ??= place
      return count < 200
    })
    return count > 1 ? { count, at } : null
  })
}

// stretchedOf are the long thin triangles of a body: { share, at }: how much of its surface they are, and where the longest
// is; null when that is little.
export function stretchedOf(made) {
  return once(made, 'stretched', () => {
    const { body: { points }, corners } = surfaceOf(made) // prettier-ignore
    let [all, long, most, at] = [0, 0, 0, null]
    for (const face of corners) {
      const area = Math.hypot(...areaVector(points, face)) / 2
      const side = Math.max(...face.map((i, k) => distance(pointOf(points, i), pointOf(points, face[(k + 1) % 3]))))
      all += area
      if (side * side <= area * 24) continue // about ten times as long as wide
      long += area
      if (side > most) [most, at] = [side, middleOf(points, face)]
    }
    return long > all * 0.08 ? { share: long / all, at } : null
  })
}

// fineOf is how long the edges of a body are, on the whole.
export function fineOf(made) {
  return once(made, 'fine', () => {
    const { positions, index } = made.mesh
    let sum = 0
    for (let i = 0; i < index.length; i += 3) sum += Math.hypot(...[0, 1, 2].map((k) => positions[index[i] * 3 + k] - positions[index[i + 1] * 3 + k]))
    return sum / (index.length / 3 || 1)
  })
}

// layOf is how a picture lies on some faces of a body: { none } when they have no places in it at all; else { stretched,
// at }: how much of their surface has it WARPED; and { over }: how much of the picture is used twice. repeatOf is how often
// the picture of a face's material goes on it, across and up: a plank that has it more often along its length is not stretched.
export function layOf(made, isIt = () => true, repeatOf = () => [1, 1]) {
  const { body: { points, looks }, corners, uvs, faceOf } = surfaceOf(made) // prettier-ignore
  const own = corners.map((_, t) => t).filter((t) => isIt(looks?.[faceOf[t]] ?? null))
  if (!uvs) return { none: true }
  const cells = new Uint8Array(RASTER * RASTER)
  let [all, long, flat, worst, at] = [0, 0, 0, 0, null]
  let [once_, twice] = [0, 0]
  for (const t of own) {
    const [a, b, c] = corners[t].map((i) => pointOf(points, i))
    const uv = uvs[t]
    const [ab, ac] = [sub(b, a), sub(c, a)]
    const area = Math.hypot(...cross(ab, ac)) / 2
    if (!(area > 0)) continue
    all += area
    const [across, up] = repeatOf(looks?.[faceOf[t]] ?? null)
    const [u1, v1, u2, v2] = [(uv[2] - uv[0]) * across, (uv[3] - uv[1]) * up, (uv[4] - uv[0]) * across, (uv[5] - uv[1]) * up]
    const det = u1 * v2 - u2 * v1
    if (Math.abs(det) < 1e-12) {
      flat += area
      continue
    }
    // How far one goes on the body for a step along the picture, each way.
    const [du, dv] = [mul(sub(mul(ab, v2), mul(ac, v1)), 1 / det), mul(sub(mul(ac, u1), mul(ab, u2)), 1 / det)]
    const [e, f, g] = [dot(du, du), dot(du, dv), dot(dv, dv)]
    const half = Math.hypot((e - g) / 2, f)
    const ratio = Math.sqrt(((e + g) / 2 + half) / Math.max((e + g) / 2 - half, 1e-18))
    if (ratio > WARPED) long += area
    if (ratio > WARPED && ratio * area > worst) [worst, at] = [ratio * area, mul([0, 1, 2].map((k) => a[k] + b[k] + c[k]), 1 / 3)]
    covered(uv, (cell) => {
      if (cells[cell] === 1) twice++
      if (cells[cell] === 0) once_++
      if (cells[cell] < 2) cells[cell]++
    })
  }
  if (!all) return null
  return { none: flat > all * 0.95, stretched: long / all, at, over: twice / (once_ || 1) }
}

// covered calls has for each cell of the picture whose middle lies in a triangle of it.
function covered(uv, has) {
  const [ax, ay, bx, by, cx, cy] = uv.map((n) => n * RASTER)
  const size = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const [low, high] = [Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), Math.min(RASTER - 1, Math.floor(Math.max(ay, by, cy) - 0.5))]
  const [first, last] = [Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), Math.min(RASTER - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))]
  for (let j = low; j <= high; j++) {
    for (let i = first; i <= last; i++) {
      const [x, y] = [i + 0.5, j + 0.5]
      const side = (px, py, qx, qy) => ((qx - px) * (y - py) - (qy - py) * (x - px)) * Math.sign(size)
      if (side(ax, ay, bx, by) > 0 && side(bx, by, cx, cy) > 0 && side(cx, cy, ax, ay) > 0) has(j * RASTER + i)
    }
  }
}

// looseOf are the corners of a mesh that hold on to no bone: { count, at }, or null.
export function looseOf(made) {
  const { skin, mesh } = made
  if (!skin?.weights) return null
  return once(made, 'loose', () => {
    let [count, first] = [0, -1]
    for (let i = 0; i < skin.weights.length; i += 4) {
      if (skin.weights[i] + skin.weights[i + 1] + skin.weights[i + 2] + skin.weights[i + 3] > 1e-3) continue
      count++
      if (first < 0) first = i / 4
    }
    return count ? { count, at: sub(pointOf(mesh.positions, first), made.shift ?? [0, 0, 0]) } : null
  })
}
