// reach.js: what a body is at a place of it: where a ray meets it, which of its faces lies nearest, where that looks, how
// thick the body is there and how it bends, and what a choice (select.js) means in numbers. A Reach is all that a scene
// shows, copies too, for rays and places of the scene.
import { CREASE, areaVector, cut, pointOf } from './body.js'
import { bodyIn, boxAround } from './build.js'
import { Skin } from './near.js'
import { farFrom, netOf } from './net.js'
import { edgesOf, facesOf, pointsOf } from './select.js'
import { NOTHING, RAD, SAME, STILL, add, aimed, boxCentre, boxJoin, boxSize, cross, determinant, distance, dot, inverse, isNothing, matrixOf, moved, mul, product, sub, tripleOf, unit } from './vec.js'

const surfaces = new WeakMap() // a body -> its surface: they go together, where the builder lets go of what it made of a large one

// surfaceOf gives { body, faceOf, skin, uvs } of what build.js made, in the body's own place: the body, cut in triangles for
// its skin; faceOf[t] is the face that a triangle is of, corners[t] its three points, and uvs[t] their six numbers.
export function surfaceOf(made) {
  const body = bodyIn(made)
  if (!surfaces.has(body)) surfaces.set(body, surfaceFrom(body))
  return surfaces.get(body)
}

export function surfaceFrom(body) {
  const { points, faces, uvs, crease } = body
  const three = cut({ points, faces, uvs, crease, looks: faces.map((_, f) => f) })
  let skin = null
  return {
    body,
    corners: three.faces,
    faceOf: three.looks,
    uvs: three.uvs,
    // The skin takes a moment for a large body, so it is made when somebody asks for it.
    get skin() {
      return (skin ??= new Skin({ positions: points, index: Uint32Array.from(three.faces.flat()) }, SAME))
    },
  }
}

// ---- rays and places of a scene

// stood is what is placed (build.js) as one asks it: a matrix from the body's own place to the scene.
const stood = (one) => {
  const matrix = product(one.matrix, matrixOf(one.made.shift ?? [0, 0, 0], STILL, [1, 1, 1]))
  const least = Math.min(...[0, 4, 8].map((i) => Math.hypot(matrix[i], matrix[i + 1], matrix[i + 2])))
  return { ...one, name: one.object.name, matrix, back: inverse(matrix), least, size: Math.cbrt(Math.abs(determinant(matrix))), flipped: determinant(matrix) < 0 }
}

export class Reach {
  // parts are as build.js places them. plane is { at, way }: what lies on that side of it was taken away.
  constructor(parts, plane = null) {
    this.parts = parts.filter(({ made }) => made?.mesh.index.length).map(stood).filter(({ back }) => back)
    this.plane = plane
  }

  // meet is what a ray meets first: { part, far, at, looks, body, face, triangle }: at and where that looks in the scene, and
  // body in the body's own place; cut is true where it is the inside of a body that was cut open. It is null where the ray
  // meets nothing.
  meet(from, way) {
    let start = 0
    if (this.plane) {
      const [side, along] = [dot(sub(from, this.plane.at), this.plane.way), dot(way, this.plane.way)]
      if (side > 0) {
        if (along >= 0) return null
        start = -side / along
        const at = add(from, mul(way, start))
        const open = this.parts.find((part) => !part.made.open && surfaceOf(part.made).skin.holds(moved(part.back, at)))
        if (open) return { ...this.placed(open, at), far: start, looks: this.plane.way, cut: true }
      }
    }
    const first = start ? add(from, mul(way, start)) : from
    let best = null
    for (const part of this.parts) {
      const [p, w] = [moved(part.back, first), aimed(part.back, way)]
      surfaceOf(part.made).skin.hits(p, w, (far, t) => {
        if (best && far >= best.far) return best.far
        if (this.plane && start === 0 && dot(sub(add(first, mul(way, far)), this.plane.at), this.plane.way) > 0) return undefined
        best = { part, far, triangle: t }
        return far
      })
    }
    if (!best) return null
    return this.found(best.part, best.triangle, add(first, mul(way, best.far)), best.far + start)
  }

  // nearest is the place of what is there that is nearest to one of the scene, as meet gives it.
  nearest(p) {
    let best = null
    for (const part of this.parts) {
      const found = surfaceOf(part.made).skin.near(moved(part.back, p), best ? (best.far / part.least) * 1.01 : Infinity)
      if (!found) continue
      const at = moved(part.matrix, found.at)
      const far = distance(at, p)
      if (!best || far < best.far) best = { part, triangle: found.triangle, at, far }
    }
    return best && this.found(best.part, best.triangle, best.at, best.far)
  }

  found(part, triangle, at, far) {
    const { faceOf, skin } = surfaceOf(part.made)
    const own = skin.order[triangle]
    const face = faceOf[own]
    return { part, far, at, looks: wayIn(part, netOf(surfaceOf(part.made).body).looks[face]), body: moved(part.back, at), triangle: own, face }
  }

  // placed is a place in a body as the place on its skin that is nearest.
  placed(part, at) {
    const found = surfaceOf(part.made).skin.near(moved(part.back, at))
    return this.found(part, found.triangle, at, 0)
  }
}

// wayIn is a way of a body's surface, such as where a face looks, as it is in the scene after the body's matrix.
export function wayIn({ back }, way) {
  const [x, y, z] = way
  return unit([back[0] * x + back[1] * y + back[2] * z, back[4] * x + back[5] * y + back[6] * z, back[8] * x + back[9] * y + back[10] * z])
}

// ---- one place of a body

// placeAt tells of a place of a body: { looks, uv, edge, thick, bend }, all in the body's own measure:
//   looks  where its face looks
//   uv     the place in a picture, or null
//   edge   the nearest edge of that face: { a, b, far, turn }, turn being how much its two faces turn, null on a rim
//   thick  how far it is straight through to the other side, or null
//   bend   see bendAt
export function placeAt(surface, { triangle, face, body: at }) {
  const { body, corners, uvs, skin } = surface
  const net = netOf(body)
  const looks = net.looks[face]
  const sides = net.sides(face).map((e) => ({ ...net.edges[e], far: farFrom(body.points, net.edges[e], at) }))
  const edge = sides.reduce((a, b) => (b.far < a.far ? b : a))
  const turn = edge.faces.length === 2 ? Math.acos(Math.min(1, Math.max(-1, dot(net.looks[edge.faces[0]], net.looks[edge.faces[1]])))) / RAD : null
  return { looks, uv: uvs && uvIn(body.points, corners[triangle], uvs[triangle], at), edge: { a: edge.a, b: edge.b, far: edge.far, turn, faces: edge.faces.length }, thick: thickAt(skin, at, looks), bend: bendAt(body, face, at) }
}

// sharesOf says how much of each corner of a triangle a place on it is.
export function sharesOf(points, corners, at) {
  const [a, b, c] = corners.map((i) => pointOf(points, i))
  const n = cross(sub(b, a), sub(c, a))
  const all = dot(n, n)
  if (!(all > 0)) return [1, 0, 0]
  const [v, w] = [dot(cross(sub(at, a), sub(c, a)), n) / all, dot(cross(sub(b, a), sub(at, a)), n) / all]
  return [1 - v - w, v, w]
}

function uvIn(points, corners, uv, at) {
  const [u, v, w] = sharesOf(points, corners, at)
  return [0, 1].map((k) => uv[k] * u + uv[2 + k] * v + uv[4 + k] * w)
}

// thickAt is how far it is from a place of a closed skin straight through to where it comes out again, or null. against is
// how much the other side has to look the other way, from 0 to 1: beside an edge that is no wall but a wedge.
export function thickAt(skin, at, looks, against = 0) {
  const size = skin.top ? Math.max(...sub(skin.top.max, skin.top.min)) : 1
  const little = size * 1e-6
  const way = mul(looks, -1)
  let [far, back] = [Infinity, 0]
  skin.hits(add(at, mul(way, little)), way, (found, t) => {
    const facing = looks[0] * skin.planes[t * 4] + looks[1] * skin.planes[t * 4 + 1] + looks[2] * skin.planes[t * 4 + 2]
    // Where the ray goes in again it is another part of the body that lies in this one.
    if (found < far && facing < 0) [far, back] = [found, -facing]
    return far
  })
  return far === Infinity || back < against ? null : far + little
}

// bendAt says how a surface bends at a place: { kind, radius, other, along }: flat; ball or bowl, about as much each way;
// ridge or groove, straight along one way; saddle, out one way and in the other. radius is that of the stronger bend,
// other that of the weaker one, both above 0. Only what goes on smoothly from the face is looked at.
export function bendAt(body, face, at) {
  const net = netOf(body)
  const smooth = Math.cos(Math.max(1, Math.min(body.crease ?? CREASE, 60)) * RAD)
  const up = net.looks[face]
  let front = [face]
  const seen = new Set(front)
  for (let ring = 0; ring < 2; ring++) {
    const next = []
    for (const f of front) for (const e of net.sides(f)) for (const g of net.edges[e].faces) if (!seen.has(g) && dot(net.looks[f], net.looks[g]) >= smooth && dot(up, net.looks[g]) > 0.2) (seen.add(g), next.push(g))
    front = next
  }
  const near = [...new Set([...seen].flatMap((f) => body.faces[f]))].map((i) => sub(pointOf(body.points, i), at))
  const wide = Math.max(...near.map((p) => Math.hypot(...p)))
  const flat = { kind: 'flat', radius: Infinity, other: Infinity, along: null }
  if (near.length < 5 || !(wide > 0) || levelAt(body, net, face, at) > wide * 0.25) return flat
  const x = unit(cross(Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], up))
  const y = cross(up, x)
  // z = a x² + b x y + c y² + d x + e y + f, as near to the points as it goes.
  const rows = near.map((p) => mul(p, 1 / wide)).map((p) => [dot(p, x), dot(p, y), dot(p, up)])
  const terms = ([u, v]) => (near.length >= 6 ? [u * u, u * v, v * v, u, v, 1] : [u * u + v * v, u, v, 1])
  const found = solvedFor(rows.map(terms), rows.map((p) => p[2]))
  if (!found) return flat
  const [a, b, c, d, e] = near.length >= 6 ? found : [found[0], 0, found[0], found[1], found[2]]
  const steep = 1 + d * d + e * e
  const middle = (a + c) / steep ** 1.5
  const half = Math.hypot(a - c, b) / steep ** 1.5
  const strong = middle > 0 ? middle + half : middle - half
  const weak = middle > 0 ? middle - half : middle + half
  if (Math.abs(strong) < 0.02) return flat
  const [radius, other] = [wide / Math.abs(strong), wide / Math.max(Math.abs(weak), 1e-9)]
  const turn = Math.atan2(b, a - c) / 2 + (strong === middle - half ? 0 : Math.PI / 2) // where it bends the least
  const along = add(mul(x, Math.cos(turn)), mul(y, Math.sin(turn)))
  if (Math.abs(weak) < Math.abs(strong) * 0.2) return { kind: strong < 0 ? 'ridge' : 'groove', radius, other, along }
  if (weak * strong < 0) return { kind: 'saddle', radius, other, along, out: strong < 0 }
  return { kind: strong < 0 ? 'ball' : 'bowl', radius, other, along }
}

// levelAt is how far it is from a place of a flat face to where the surface begins to turn: a large flat side that goes over
// into a round edge is flat in its middle.
function levelAt({ points }, net, face, at) {
  const level = [face]
  const seen = new Set(level)
  let far = Infinity
  for (const f of level) {
    for (const e of net.sides(f)) {
      const next = net.edges[e].faces.filter((g) => !seen.has(g))
      if (net.edges[e].faces.length === 2 && next.length && dot(net.looks[face], net.looks[next[0]]) > 0.9999) {
        seen.add(next[0])
        level.push(next[0])
      } else if (next.length || net.edges[e].faces.length !== 2) far = Math.min(far, farFrom(points, net.edges[e], at))
    }
    if (level.length > 200) break
  }
  return far
}

// solvedFor is what times each row comes nearest to what is wanted: the least squares, or null where the rows say too little.
function solvedFor(rows, wanted) {
  const n = rows[0].length
  const m = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => rows.reduce((sum, row) => sum + row[i] * row[j], 0) + (i === j ? 1e-9 : 0)), rows.reduce((sum, row, k) => sum + row[i] * wanted[k], 0)])
  for (let i = 0; i < n; i++) {
    let best = i
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[best][i])) best = r
    if (Math.abs(m[best][i]) < 1e-12) return null
    ;[m[i], m[best]] = [m[best], m[i]]
    for (let r = 0; r < n; r++) {
      if (r === i) continue
      const k = m[r][i] / m[i][i]
      for (let c = i; c <= n; c++) m[r][c] -= m[i][c] * k
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

// ---- what a choice means

const OF_EDGES = ['loop', 'ring', 'sharp', 'rim']

// readingOf is what a choice is mostly about: faces, edges or points.
export const readingOf = (choice, { faces, edges }) => (choice.soft || choice.mark ? 'points' : OF_EDGES.some((key) => choice[key] !== undefined) && edges.length ? 'edges' : faces.length ? 'faces' : edges.length ? 'edges' : 'points')

// meant is what a choice means of a body: { faces, edges, points, as }: the numbers of the faces and of the edges, how
// strongly each point, and which of the three it is mostly about.
export function meant(body, choice, as = null) {
  const own = { faces: facesOf(body, choice), edges: edgesOf(body, choice), points: pointsOf(body, choice) }
  return { ...own, as: as ?? readingOf(choice, own) }
}

// chainsOf hangs edges together: [{ points, closed }], each a way from point to point. At a point where more than two
// meet a way ends.
export function chainsOf(edges) {
  const at = new Map()
  edges.forEach(({ a, b }, e) => {
    for (const i of [a, b]) at.set(i, [...(at.get(i) ?? []), e])
  })
  const used = new Set()
  const out = []
  const go = (start, from) => {
    const points = [from]
    let [e, i] = [start, from]
    for (;;) {
      used.add(e)
      i = edges[e].a === i ? edges[e].b : edges[e].a
      if (i === from) return { points, closed: true }
      points.push(i)
      const next = at.get(i).length === 2 ? at.get(i).find((one) => !used.has(one)) : undefined
      if (next === undefined) return { points, closed: false }
      e = next
    }
  }
  for (const [i, list] of at) if (list.length !== 2) for (const e of list) if (!used.has(e)) out.push(go(e, i))
  edges.forEach(({ a }, e) => {
    if (!used.has(e)) out.push(go(e, a))
  })
  return out
}

// aboutMeant tells of what a choice means, as it lies after a matrix: { box, centre, looks, area, pieces, loops, rim }. looks
// is where its faces, or those beside its edges and points, look on the whole, null where that is nowhere; loops are the lines round its faces, or along its
// edges; rim says whether it touches an open edge.
export function aboutMeant(body, { faces, edges, points, as }, matrix = SAME) {
  const net = netOf(body)
  const own = as === 'faces' ? faces.flatMap((f) => body.faces[f]) : as === 'edges' ? edges.flatMap((e) => [net.edges[e].a, net.edges[e].b]) : Array.from(points, (n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0)
  const where = [...new Set(own)].map((i) => moved(matrix, pointOf(body.points, i)))
  const box = where.reduce((all, p) => boxJoin(all, { min: p, max: p }), NOTHING)
  const flip = determinant(matrix) < 0 ? -1 : 1
  let looks = [0, 0, 0]
  let area = 0
  let centre = [0, 0, 0]
  // Of edges and points it is the faces beside them that look somewhere, each as strongly as its points are meant.
  const beside = as === 'faces' ? faces : [...new Set(own.flatMap((i) => net.around(i)))]
  let all = 0
  for (const f of beside) {
    const corners = body.faces[f].map((i) => moved(matrix, pointOf(body.points, i)))
    const part = as === 'faces' ? 1 : as === 'points' ? body.faces[f].reduce((sum, i) => sum + points[i], 0) / corners.length : 1
    const way = mul(areaVector(corners.flat(), corners.map((_, i) => i)), (flip / 2) * part)
    const size = Math.hypot(...way)
    looks = add(looks, way)
    all += size
    if (as !== 'faces') continue
    area += size
    centre = add(centre, mul(corners.reduce(add, [0, 0, 0]), size / corners.length))
  }
  const chosen = new Set(faces)
  const lines = as === 'faces' ? net.edges.filter((edge) => edge.faces.filter((f) => chosen.has(f)).length === 1) : as === 'edges' ? edges.map((e) => net.edges[e]) : []
  const rim = as === 'faces' ? faces.some((f) => net.sides(f).some((e) => net.edges[e].faces.length === 1)) : as === 'edges' ? edges.some((e) => net.edges[e].faces.length === 1) : own.some((i) => net.at(i).some((e) => net.edges[e].faces.length === 1))
  return {
    box,
    centre: area > 0 ? mul(centre, 1 / area) : isNothing(box) ? null : boxCentre(box),
    looks: Math.hypot(...looks) > all * 0.05 && all > 0 ? unit(looks) : null,
    area,
    pieces: as === 'faces' ? piecesOf(body, faces).length : null,
    loops: chainsOf(lines),
    rim,
  }
}

// piecesOf are the parts of some faces that hang together by their edges, the largest first.
export function piecesOf(body, faces) {
  const net = netOf(body)
  const left = new Set(faces)
  const out = []
  for (const first of faces) {
    if (!left.delete(first)) continue
    const piece = [first]
    for (let i = 0; i < piece.length; i++) for (const e of net.sides(piece[i])) for (const f of net.edges[e].faces) if (left.delete(f)) piece.push(f)
    out.push(piece)
  }
  return out.sort((a, b) => b.length - a.length)
}

// ---- how heavy it is, and how thick its walls are

// massOf is what a mesh holds after a matrix: { volume, middle, area }. middle is that of its mass, or of its surface where
// it holds nothing.
export function massOf({ positions, index }, matrix = SAME) {
  const flip = determinant(matrix) < 0 ? -1 : 1
  const corner = (i) => moved(matrix, [positions[index[i] * 3], positions[index[i] * 3 + 1], positions[index[i] * 3 + 2]])
  const from = index.length ? corner(0) : [0, 0, 0] // sums about a place of it lose nothing to a far away 0
  let [volume, area, middle, skin] = [0, 0, [0, 0, 0], [0, 0, 0]]
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [sub(corner(i), from), sub(corner(i + 1), from), sub(corner(i + 2), from)]
    const part = (tripleOf(a, b, c) / 6) * flip
    const size = Math.hypot(...cross(sub(b, a), sub(c, a))) / 2
    const sum = add(add(a, b), c)
    volume += part
    area += size
    middle = add(middle, mul(sum, part / 4))
    skin = add(skin, mul(sum, size / 3))
  }
  return { volume, area, middle: add(from, Math.abs(volume) > 1e-18 ? mul(middle, 1 / volume) : area > 0 ? mul(skin, 1 / area) : [0, 0, 0]) }
}

const TRIED = 1500 // places of a body whose thickness is taken

// wallsOf is how thick a closed body is: { least, at, usual }: the thinnest place with where that is, and what half of its
// surface is thinner than, in its own measure; null where it is open.
export function wallsOf(made) {
  if (made.open) return null
  const { body, corners, skin } = surfaceOf(made)
  const area = corners.map((face) => Math.hypot(...areaVector(body.points, face)) / 2)
  const all = area.reduce((sum, n) => sum + n, 0)
  if (!(all > 0)) return null
  const step = all / Math.min(TRIED, Math.max(corners.length * 2, 200))
  const found = []
  let next = step / 2
  let gone = 0
  let n = 0
  corners.forEach((face, t) => {
    const [a, b, c] = face.map((i) => pointOf(body.points, i))
    const looks = unit(cross(sub(b, a), sub(c, a)), [0, 0, 0])
    while (next < gone + area[t]) {
      // Places spread evenly over each face, the same ones each time.
      n++
      const [u, v] = [(n * 0.7548776662) % 1, (n * 0.5698402910) % 1]
      const [s, w] = u + v > 1 ? [1 - u, 1 - v] : [u, v]
      const at = add(a, add(mul(sub(b, a), s), mul(sub(c, a), w)))
      const far = thickAt(skin, at, looks, 0.9)
      if (far !== null) found.push([far, at])
      next += step
    }
    gone += area[t]
  })
  if (!found.length) return null
  found.sort((a, b) => a[0] - b[0])
  return { least: found[0][0], at: found[0][1], usual: found[found.length >> 1][0] }
}

// standing says how bodies stand by themselves on what they touch the ground with: { within, to }: how far their middle of
// mass is within their foot, or past it when it is below 0, and which way that is. parts are as build.js places them.
export function standing(parts, middle) {
  const box = boxAround(parts)
  if (isNothing(box)) return null
  const little = Math.max(...boxSize(box)) * 0.002
  const foot = []
  for (const { made, matrix } of parts) {
    const { positions } = made.mesh
    for (let i = 0; i < positions.length; i += 3) {
      const p = moved(matrix, [positions[i], positions[i + 1], positions[i + 2]])
      if (p[1] <= box.min[1] + little) foot.push([p[0], p[2]])
    }
  }
  const hull = hullOf(foot)
  const at = [middle[0], middle[2]]
  if (hull.length < 3) return { within: -Math.min(...hull.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]))), to: null }
  let within = Infinity
  let to = null
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length]
    const out = [b[1] - a[1], a[0] - b[0]]
    const long = Math.hypot(...out) || 1
    const far = ((a[0] - at[0]) * out[0] + (a[1] - at[1]) * out[1]) / long
    if (far < within) [within, to] = [far, [out[0] / long, 0, out[1] / long]]
  })
  return { within, to }
}

// hullOf goes round some places of a plane, counter-clockwise.
function hullOf(places) {
  const list = [...new Map(places.map((p) => [p.map((n) => n.toFixed(7)).join(), p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (list.length < 3) return list
  const half = (from) => {
    const out = []
    for (const p of from) {
      while (out.length > 1 && (out.at(-1)[0] - out.at(-2)[0]) * (p[1] - out.at(-2)[1]) - (out.at(-1)[1] - out.at(-2)[1]) * (p[0] - out.at(-2)[0]) <= 1e-14) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(list), ...half(list.toReversed())]
}
