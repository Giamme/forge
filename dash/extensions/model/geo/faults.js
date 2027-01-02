// faults.js: what is wrong with a mesh by itself, whatever it is of: holes, faces that lie on one another or look the wrong
// way, bits that came off, a surface that runs through itself. A place is one of the body's own. What was found once is
// kept as long as the mesh is: the check runs after each change, and nearly all bodies are then as they were.
import { areaVector, pointOf } from './body.js'
import { bodyIn } from './build.js'
import { topOf } from './groups.js'
import { LARGEST } from './limits.js'
import { netOf } from './net.js'
import { chainsOf, surfaceOf } from './reach.js'
import { boxOf, boxSize, cross, distance, dot, mul, sub } from './vec.js'
import { HAIR, Volume } from './volume.js'

const MOST = LARGEST * 2 // faces of a body that are looked at: one of a file may be all of triangles
const CLOSE = 60_000 // triangles of one that is set against itself, each against each. A larger one is asked along some lines:
const LINES = 120 // about so many go through it side by side
const APART = 0.06 // of a body's size: what is nearer to one another than that is one place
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

    const odd = net.odd()
    const open = odd.filter((edge) => edge.faces.length === 1)
    out.rims = chainsOf(open).map((chain) => ({ at: middle(chain.points), edges: chain.closed ? chain.points.length : chain.points.length - 1, long: chain.points.reduce((sum, i, k) => sum + (k || chain.closed ? distance(pointOf(points, i), pointOf(points, chain.points.at(k - 1))) : 0), 0) })).sort((a, b) => b.long - a.long)
    const forks = odd.filter((edge) => edge.faces.length > 2)
    if (forks.length) out.forks = { count: forks.length, at: middle([forks[0].a, forks[0].b]) }
    if (open.length > 1) out.twice = seamOf(points, open, size)

    // An edge that both its faces go along the same way has one of them the wrong way round.
    const areas = areasOf(body)
    const { none, turned, inward } = waysOf(body, net, areas, size)
    if (none.length) out.none = { count: none.length, at: middle(faces[none[0]]) }
    if (turned.length) out.turned = { count: turned.length, at: middle(faces[turned[0]]), all: false }
    else if (inward && !open.length) out.turned = { count: faces.length, at: middle(faces[0]), all: true }

    const { own, sizes, first } = piecesIn(net, areas)
    if (sizes.length > 1) {
      const facesIn = (i) => faces.filter((_, f) => own[f] === i)
      const most = sizes.reduce((all, one) => Math.max(all, one.area), 0)
      const large = sizes.map((_, i) => i).filter((i) => sizes[i].area >= most * BITS)
      if (large.length > 1) {
        const least = large.reduce((best, i) => (sizes[i].area < sizes[best].area || (sizes[i].area === sizes[best].area && isBehind(sizes, first, i, best)) ? i : best))
        out.apart = { count: large.length, at: middle([...new Set(facesIn(least).flat())]) }
      }
      const bits = sizes.map((_, i) => i).filter((i) => sizes[i].area < most * BITS)
      // A few hundred small pieces are gravel or hair, which somebody meant.
      if (bits.length && bits.length <= 40) {
        const told = bits.reduce((best, i) => (isBehind(sizes, first, best, i) ? i : best))
        out.bits = { count: bits.length, faces: bits.reduce((sum, i) => sum + sizes[i].many, 0), at: middle([...new Set(facesIn(told).flat())]) }
      }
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

// areasOf is how large each face of a body is.
function areasOf({ points, faces }) {
  const out = new Float64Array(faces.length)
  for (let f = 0; f < faces.length; f++) out[f] = Math.hypot(...areaVector(points, faces[f])) / 2
  return out
}

// piecesIn are the parts of a body that hang together by their edges: own[f] is that of a face, first[i] the first face of
// one, and sizes[i] { many, area }.
function piecesIn(net, areas) {
  const { start, all } = net.rows
  const up = new Int32Array(areas.length)
  for (let f = 0; f < up.length; f++) up[f] = f
  for (let e = 0; e + 1 < start.length; e++) for (let n = start[e] + 1; n < start[e + 1]; n++) up[topOf(up, all[n])] = topOf(up, all[start[e]])
  const number = new Int32Array(up.length).fill(-1)
  const own = new Int32Array(up.length)
  const [sizes, first] = [[], []]
  for (let f = 0; f < up.length; f++) {
    const top = topOf(up, f)
    if (number[top] < 0) {
      number[top] = sizes.push({ many: 0, area: 0 }) - 1
      first.push(f)
    }
    own[f] = number[top]
    sizes[own[f]].many++
    sizes[own[f]].area += areas[f]
  }
  return { own, sizes, first }
}

// isBehind says whether a piece comes after another, as the one of more faces comes first.
const isBehind = (sizes, first, a, b) => sizes[a].many < sizes[b].many || (sizes[a].many === sizes[b].many && first[a] > first[b])

// waysOf goes over each piece from face to face: turned are those that look the other way than most of their piece, and
// inward says whether the whole of it looks into itself.
function waysOf({ points, faces }, net, areas, size) {
  const { ends, first, own, start, all } = net.rows
  const way = new Int8Array(faces.length)
  const turned = []
  // along says whether a face goes along an edge from its lower point to its higher one.
  const along = (f, e) => {
    const face = faces[f]
    for (let i = 0; i < face.length; i++) if (own[first[f] + i] === e && face[i] === ends[e * 2]) return true
    return false
  }
  const piece = new Uint32Array(faces.length)
  for (let f = 0; f < faces.length; f++) {
    if (way[f]) continue
    way[f] = 1
    piece[0] = f
    let [many, others] = [1, 0]
    for (let i = 0; i < many; i++) {
      const one = piece[i]
      for (let c = first[one]; c < first[one + 1]; c++) {
        const e = own[c]
        if (start[e + 1] - start[e] !== 2) continue
        const g = all[start[e]] === one ? all[start[e] + 1] : all[start[e]]
        if (g === one || way[g]) continue
        way[g] = along(one, e) === along(g, e) ? -way[one] : way[one]
        if (way[g] < 0) others++
        piece[many++] = g
      }
    }
    if (!others) continue
    const wrong = others > many / 2 ? 1 : -1
    for (let i = 0; i < many; i++) if (way[piece[i]] === wrong) turned.push(piece[i])
  }
  // Far below what a hand or a rounded number makes: such a face is a line, or a point.
  const none = []
  areas.forEach((n, f) => n * 2 < size * size * 1e-11 && none.push(f))
  const volume = faces.reduce((sum, face) => sum + dot(pointOf(points, face[0]), areaVector(points, face)) / 6, 0)
  return { none, turned, inward: volume < 0 }
}

// crossingOf is where the surface of a body runs through itself, { at, count, places }, or null: one piece of it, as two
// that stand in one another are how many a thing is built. count is of pairs of triangles, 200 at the most; of a large body
// it is of lines that tell of it. places are apart from one another, the one where there is most of it first, which is at.
export function crossingOf(made) {
  return once(made, 'crossing', () => {
    const surface = surfaceOf(made)
    const { corners, faceOf, body } = surface
    const piece = piecesIn(netOf(body), areasOf(body)).own
    if (corners.length > CLOSE) {
      const { turned } = faultsOf(made) ?? {}
      return made.open || (turned && !turned.all) ? null : doubledIn(body, surface, piece, turned ? -1 : 1)
    }
    const { skin } = surface
    const found = []
    skin.crossings(Array.from(skin.order, (t) => corners[t]), sizeOf(body) * 1e-4, (i, j, place) => {
      const [f, g] = [faceOf[skin.order[i]], faceOf[skin.order[j]]]
      if (piece[f] !== piece[g] || f === g) return true
      found.push(place)
      return found.length < 200
    })
    return found.length > 1 ? { count: found.length, ...placesOf(found, sizeOf(body)) } : null
  })
}

// placesOf puts together what was found near one another: { at, places }, six at the most.
function placesOf(found, size) {
  const groups = []
  for (const at of found) {
    const near = groups.find((one) => Math.hypot(...at.map((n, k) => n - one.at[k])) < size * APART)
    if (near) near.many++
    else if (groups.length < 200) groups.push({ at, many: 1 })
  }
  const places = groups.sort((a, b) => b.many - a.many).slice(0, 6).map((one) => one.at)
  return { at: places[0], places }
}

// doubledIn finds where a closed body runs through itself by lines that go through all of it: past its surface each of its
// pieces is there once and then not any more. Where one is there twice, or less than not at all, two parts of its surface have
// gone through one another. What is smaller than the lines are apart it does not see. inside is 1, or -1 for a body that is
// inside out.
function doubledIn({ points }, { corners, faceOf }, piece, inside) {
  const index = new Uint32Array(corners.length * 3)
  for (let t = 0; t < corners.length; t++) for (let j = 0; j < 3; j++) index[t * 3 + j] = corners[t][j]
  const volume = new Volume(points, index, sizeOf({ points }) / LINES, 1, HAIR)
  const found = []
  volume.lines.forEach(({ start, places, triangles, ways }, axis) => {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const deep = new Map()
    for (let line = 0; line + 1 < start.length; line++) {
      deep.clear()
      for (let n = start[line]; n < start[line + 1]; n++) {
        const own = piece[faceOf[triangles[n]]]
        const now = (deep.get(own) ?? 0) + ways[n]
        deep.set(own, now)
        // Where it goes in and out in one place it only touches itself, or the line runs along it.
        if (now === 0 || now === inside || n + 1 === start[line + 1] || places[n + 1] - places[n] < volume.step[axis] * 0.05) continue
        const at = [0, 0, 0]
        at[axis] = places[n]
        at[u] = volume.at(u, line % volume.across[u])
        at[v] = volume.at(v, Math.floor(line / volume.across[u]))
        found.push(at)
      }
    }
  })
  return found.length > 1 ? { count: found.length, ...placesOf(found, sizeOf({ points })) } : null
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
