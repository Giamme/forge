// draft.js: a body that is being made of another, and what every change of a mesh asks of one: which faces, edges and points
// are meant, the way out of a surface, its open rims. A Draft begins with the points of the old body; faces are put in, old
// and new, and done() gives the body that comes of it, with all that its faces and points said.
import { carry, pointOf, some } from './body.js'
import { netOf } from './net.js'
import { AFRESH, FRESH, edgesOf, facesOf, missed, pointsOf } from './select.js'
import { say } from './told.js'
import { add, cross, dot, length, mul, sub, unit } from './vec.js'

// What a face of a Draft is: NEW and AROUND are found by those names afterwards (select.js), and one that is BARE has none of
// the names that the face it came of was given.
export const NEW = 1
export const AROUND = 2
export const BARE = 4

export const fail = (what) => {
  throw new Error(what)
}
export const plain = (n) => String(Number(n.toPrecision(3)))
// below is a number in three figures that is no larger than n: how much of something fits.
export const below = (n) => {
  const step = 10 ** (Math.floor(Math.log10(n)) - 2)
  return plain(Math.floor(n / step) * step)
}

export class Draft {
  constructor(of) {
    this.of = of
    this.points = Array.from(of.points)
    this.before = of.points.length / 3
    this.lies = []
    this.faces = []
    this.uvs = of.uvs ? [] : null
    this.from = []
    this.is = []
    this.held = null // edges that are held besides those that were: [a, b, how strongly, …]
  }

  // point puts a point in, and gives its number. lies says what it is between: [point, part, …].
  point([x, y, z], lies) {
    this.lies.push(lies)
    return this.points.push(x, y, z) / 3 - 1
  }

  at(i) {
    return pointOf(this.points, i)
  }

  put(i, [x, y, z]) {
    this.points[i * 3] = x
    this.points[i * 3 + 1] = y
    this.points[i * 3 + 2] = z
  }

  // keep puts an old face in as it was.
  keep(f, is = 0) {
    this.face(this.of.faces[f], this.of.uvs?.[f], f, is)
  }

  // face puts a face in. from is the old face that it has its material and its names of, or -1.
  face(corners, uv, from, is = 0) {
    this.faces.push(corners)
    this.uvs?.push(uv ?? corners.flatMap(() => [0, 0]))
    this.from.push(from)
    this.is.push(is)
  }

  hold(a, b, much) {
    if (much > 0) (this.held ??= []).push(a, b, much)
  }

  done() {
    const { of, points, faces, uvs, from, is, lies } = this
    if (!faces.length) fail('nothing of it would be left')
    let out = carry(of, { points, faces, uvs }, from, (n) => lies[n])
    if (is.some((one) => one)) {
      out.tags = faces.map((_, f) => {
        const tags = is[f] & BARE ? [] : (out.tags?.[f]?.slice() ?? [])
        if (is[f] & NEW) tags.push(FRESH)
        if (is[f] & AROUND) tags.push(AFRESH)
        return tags.length ? tags : null
      })
    }
    if (this.held) out.held = [...(out.held ?? []), ...this.held]
    if (out.held) out = { ...out, held: stillThere(out) }
    const used = new Uint8Array(points.length / 3)
    for (const face of faces) for (const i of face) used[i] = 1
    return used.every((one) => one) ? out : some(out, () => true)
  }
}

// stillThere are the held edges that are still edges, each once.
export function stillThere({ held, faces, points }) {
  const count = points.length / 3
  const keyOf = (a, b) => Math.min(a, b) * count + Math.max(a, b)
  const wanted = new Map()
  for (let i = 0; i < held.length; i += 3) wanted.set(keyOf(held[i], held[i + 1]), Math.max(held[i + 2], wanted.get(keyOf(held[i], held[i + 1])) ?? 0))
  const there = new Set()
  for (const face of faces) face.forEach((a, i) => {
    const key = keyOf(a, face[(i + 1) % face.length])
    if (wanted.has(key)) there.add(key)
  })
  return [...wanted].filter(([key, much]) => much > 0 && there.has(key)).flatMap(([key, much]) => [Math.floor(key / count), key % count, much])
}

// ---- what is meant -------------------------------------------------------------------------------------------

const LINES = ['rim', 'loop', 'ring', 'sharp', 'outline']
// aboutLines says whether a choice speaks of edges, and not of faces.
export const aboutLines = (choice) => LINES.some((word) => choice?.[word] !== undefined)

export function someFaces(of, choice) {
  const out = facesOf(of, choice)
  if (!out.length) throw missed(of, choice, 'faces')
  say({ faces: out.length, ...idleIn(of, choice, facesOf) })
  return out
}

export function someEdges(of, choice) {
  const out = edgesOf(of, choice)
  if (!out.length) throw missed(of, choice, 'edges')
  say({ edges: out.length, ...idleIn(of, choice, edgesOf) })
  return out
}

// idleIn says which of the choices in any meet nothing, where others of them do: one spike of three that never came.
function idleIn(of, { any }, by) {
  if (!any || any.length < 2) return {}
  const idle = any.flatMap((one, i) => (by(of, one).length ? [] : [i + 1]))
  return idle.length ? { idle, asked: any.length } : {}
}

// somePoints gives how strongly each point is meant.
export function somePoints(of, choice) {
  const out = pointsOf(of, choice)
  const many = out.reduce((sum, n) => sum + (n > 0 ? 1 : 0), 0)
  if (!many) throw missed(of, choice, 'points')
  say({ points: many })
  return out
}

// partsOf sorts faces into those that hang together by an edge.
export function partsOf(of, faces) {
  const net = netOf(of)
  const left = new Set(faces)
  const out = []
  for (const first of faces) {
    if (!left.delete(first)) continue
    const part = [first]
    for (let i = 0; i < part.length; i++) for (const e of net.sides(part[i])) for (const f of net.edges[e].faces) if (left.delete(f)) part.push(f)
    out.push(part.sort((a, b) => a - b))
  }
  return out
}

// fansOf are the faces round a point, sorted as they hang together there, each in the order in which they go round it as seen
// from outside: { edges, faces, closed }. faces[i] lies between edges[i] and edges[i + 1]; in one that is closed it goes on
// from the last to the first. of an edge with more than two faces it says that nothing can be done there.
export function fansOf(of, i) {
  const net = netOf(of)
  const begins = new Map() // the edge with which a face begins at the point -> { f, to: the edge with which it ends }
  const ends = new Set()
  for (const f of net.around(i)) {
    const face = of.faces[f]
    const at = face.indexOf(i)
    const sides = net.sides(f)
    const [first, last] = [sides[at], sides[(at + face.length - 1) % face.length]]
    if (begins.has(first) || ends.has(last)) fail(`its surface is not whole at [${pointOf(of.points, i).map(plain).join(', ')}]: more than two faces meet in an edge there, or two of them look opposite ways. outward or merge may mend it`)
    begins.set(first, { f, to: last })
    ends.add(last)
  }
  const out = []
  const go = (start) => {
    const fan = { edges: [start], faces: [], closed: false }
    let e = start
    while (begins.has(e)) {
      const { f, to } = begins.get(e)
      begins.delete(e)
      fan.faces.push(f)
      e = to
      if (e === start) {
        fan.closed = true
        break
      }
      fan.edges.push(e)
    }
    out.push(fan)
  }
  for (const e of [...begins.keys()]) if (!ends.has(e)) go(e)
  for (const e of [...begins.keys()]) if (begins.has(e)) go(e)
  return out
}

// ---- the way out ---------------------------------------------------------------------------------------------

// outOf is the way that a corner goes so that each of its faces goes out by one: with some directions it stands as far
// beyond each of them as that is long. The corner of a box goes the root of three.
export const FAR = 12
export function outOf(looks) {
  const own = []
  for (const look of looks) if (length(look) > 0.5 && !own.some((one) => dot(one, look) > 1 - 1e-10)) own.push(look)
  if (!own.length) return [0, 0, 0]
  if (own.length === 1) return own[0]
  let out
  if (own.length === 2) {
    const k = 1 + dot(own[0], own[1])
    out = mul(add(own[0], own[1]), 1 / Math.max(k, 1e-3))
  } else {
    const a = [0, 0, 0, 0, 0, 0] // xx xy xz yy yz zz
    let b = [0, 0, 0]
    for (const [x, y, z] of own) {
      a[0] += x * x
      a[1] += x * y
      a[2] += x * z
      a[3] += y * y
      a[4] += y * z
      a[5] += z * z
      b = add(b, [x, y, z])
    }
    // Where all of them look nearly one way there is no one answer: a grain in it keeps it near their middle, and what is left
    // of the fault is taken out again.
    const grain = own.length === 3 && Math.abs(dot(own[0], cross(own[1], own[2]))) > 1e-2 ? 0 : 1e-6 * own.length
    out = solved(a, b, grain)
    for (let i = 0; grain && i < 4; i++) {
      const [x, y, z] = out
      out = add(out, solved(a, sub(b, [a[0] * x + a[1] * y + a[2] * z, a[1] * x + a[3] * y + a[4] * z, a[2] * x + a[4] * y + a[5] * z]), grain))
    }
  }
  const long = length(out)
  return long > FAR ? mul(out, FAR / long) : out
}

// solved gives x of (a + grain) x = b, where a is the half of a square of three.
function solved([xx, xy, xz, yy, yz, zz], b, grain) {
  const [p, q, r] = [xx + grain, yy + grain, zz + grain]
  const c = [q * r - yz * yz, xz * yz - xy * r, xy * yz - xz * q]
  const d = p * c[0] + xy * c[1] + xz * c[2]
  if (!(Math.abs(d) > 1e-300)) return [0, 0, 0]
  const e = [p * r - xz * xz, xy * xz - p * yz, p * q - xy * xy]
  return [dot(c, b) / d, (c[1] * b[0] + e[0] * b[1] + e[1] * b[2]) / d, (c[2] * b[0] + e[1] * b[1] + e[2] * b[2]) / d]
}

// ---- places of pictures --------------------------------------------------------------------------------------

// uvAt is the place of a picture that a place beside a corner of a face has, as the face goes on there.
export function uvAt(of, f, corner, p) {
  const uv = of.uvs?.[f]
  if (!uv) return [0, 0]
  const face = of.faces[f]
  const n = face.length
  const here = pointOf(of.points, face[corner])
  const own = [uv[corner * 2], uv[corner * 2 + 1]]
  const by = sub(p, here)
  if (length(by) < 1e-12) return own
  const next = (corner + 1) % n
  const a = sub(pointOf(of.points, face[next]), here)
  for (let k = n - 1; k > 1; k--) {
    const last = (corner + k) % n
    const b = sub(pointOf(of.points, face[last]), here)
    const [aa, ab, bb, ap, bp] = [dot(a, a), dot(a, b), dot(b, b), dot(a, by), dot(b, by)]
    const d = aa * bb - ab * ab
    if (d < 1e-9 * aa * bb || !(d > 0)) continue
    const [s, t] = [(ap * bb - bp * ab) / d, (bp * aa - ap * ab) / d]
    return [0, 1].map((i) => own[i] + s * (uv[next * 2 + i] - own[i]) + t * (uv[last * 2 + i] - own[i]))
  }
  return own
}

// unrolled gives where a picture goes on beyond a side of a face, as if the wall that stands there were laid flat beside it:
// a function of how far it is from the side, for the side's first corner and its second.
export function unrolled(of, f, side) {
  const uv = of.uvs?.[f]
  const face = of.faces[f]
  const next = (side + 1) % face.length
  if (!uv) return () => [0, 0]
  const ends = [[uv[side * 2], uv[side * 2 + 1]], [uv[next * 2], uv[next * 2 + 1]]]
  const long = length(sub(pointOf(of.points, face[next]), pointOf(of.points, face[side]))) || 1
  const way = [(ends[1][0] - ends[0][0]) / long, (ends[1][1] - ends[0][1]) / long]
  let area = 0
  for (let i = 0; i < face.length; i++) {
    const j = (i + 1) % face.length
    area += uv[i * 2] * uv[j * 2 + 1] - uv[j * 2] * uv[i * 2 + 1]
  }
  const turn = area < 0 ? -1 : 1
  return (end, far) => [ends[end][0] + way[1] * far * turn, ends[end][1] - way[0] * far * turn]
}

// ---- rims ----------------------------------------------------------------------------------------------------

// rimsOf are the open rims of a body, or those among some edges, each as { points, closed }: in the order in which a face that
// closes it goes round.
export function rimsOf(of, among = null) {
  const net = netOf(of)
  const next = new Map() // point -> points that come after it
  const own = among && new Set(among)
  const before = new Map()
  net.edges.forEach(({ faces, a, b }, e) => {
    if (faces.length !== 1 || (own && !own.has(e))) return
    const face = of.faces[faces[0]]
    const at = face.indexOf(a)
    const [from, to] = face[(at + 1) % face.length] === b ? [b, a] : [a, b]
    if (!next.has(from)) next.set(from, [])
    next.get(from).push(to)
    before.set(to, (before.get(to) ?? 0) + 1)
  })
  const out = []
  const walk = (start) => {
    let line = [start]
    const at = new Map([[start, 0]])
    let here = start
    for (;;) {
      const to = next.get(here)?.pop()
      if (to === undefined) break
      if (at.has(to)) {
        // It is back at a place where it was: what lies between is a rim of its own.
        const loop = line.slice(at.get(to))
        out.push({ points: loop, closed: true })
        for (const i of loop.slice(1)) at.delete(i)
        line = line.slice(0, at.get(to) + 1)
      } else {
        at.set(to, line.length)
        line.push(to)
      }
      here = to
    }
    if (line.length > 1) out.push({ points: line, closed: false })
  }
  const starts = [...next.keys()]
  for (const i of starts) while (next.get(i).length > (before.get(i) ?? 0)) walk(i)
  for (const i of starts) while (next.get(i).length) walk(i)
  return out
}

// wholeRims are the rims that some edges lie on, all round.
export function wholeRims(of, edges) {
  const net = netOf(of)
  const own = new Set(edges)
  return rimsOf(of).filter(({ points, closed }) => closed && points.some((i, k) => own.has(net.edge(i, points[(k + 1) % points.length]))))
}

// ---- small things --------------------------------------------------------------------------------------------

export const middleOf = (points, list) => {
  const out = [0, 0, 0]
  for (const i of list) for (let k = 0; k < 3; k++) out[k] += points[i * 3 + k] / list.length
  return out
}

// lookOf is where an outline looks: as long as twice its area.
export function lookOf(places) {
  let out = [0, 0, 0]
  for (let i = 1; i < places.length - 1; i++) out = add(out, cross(sub(places[i], places[0]), sub(places[i + 1], places[0])))
  return out
}

// square gives two directions that stand square to one another and to a third, so that x, y and it go as they do in space.
export function square(to) {
  const x = unit(cross(Math.abs(to[1]) < 0.9 ? [0, 1, 0] : [0, 0, to[1] < 0 ? 1 : -1], to))
  return [x, cross(to, x)]
}
