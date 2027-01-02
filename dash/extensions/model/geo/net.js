// net.js: how a body hangs together: its edges, and what lies round each of its points and faces. It is made once for a
// body and kept as long as that is, as a body never changes.
import { areaVector, pointOf } from './body.js'
import { Links } from './links.js'
import { unit } from './vec.js'

let nets = new WeakMap()

// letGo forgets all nets: that of a large body takes more room than the body, and is soon made again.
export const letGo = () => void (nets = new WeakMap())

// netOf gives { edges, edge, at, faces, near, looks, middles }:
//   edges      [{ a, b, faces: [f, …] }]: a is the lower number of the two points; many says how many there are
//   edge(a, b) the number of the edge between two points, or undefined
//   at(i)      the numbers of the edges at a point
//   around(i)  the faces at a point
//   sides(f)   the numbers of a face's edges, the first from its first corner to its second
//   odd()      the edges that have one face, or more than two
//   rows       all of that as rows of numbers, for what looks at every face of a large body: the edges of face f are own[c]
//              from first[f] up to first[f + 1], the faces of edge e all[n] from start[e] up to start[e + 1], and ends has two
//              points for each edge
//   looks[f]   where a face looks: a unit vector; middles[f] the middle of its corners
export function netOf(of) {
  if (!nets.has(of)) nets.set(of, made(of))
  return nets.get(of)
}

function made({ points, faces }) {
  const count = points.length / 3
  // All of it stands in rows of numbers, of which those that somebody asks for are made lists: a body of a million faces has
  // two million edges.
  const first = new Uint32Array(faces.length + 1)
  for (let f = 0; f < faces.length; f++) first[f + 1] = first[f] + faces[f].length
  const links = new Links(count, first[faces.length] / 2 + 8)
  const own = new Uint32Array(first[faces.length]) // the edge from each corner to the next
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f]
    for (let i = 0, c = first[f]; i < face.length; i++, c++) own[c] = links.of(face[i], face[i + 1 === face.length ? 0 : i + 1])
  }
  const { ends, many } = links
  const { start, all, of: beside } = rowsOf(many, (add) => {
    for (let f = 0; f < faces.length; f++) for (let c = first[f]; c < first[f + 1]; c++) add(own[c], f)
  })
  const edge = (e) => ({ a: ends[e * 2], b: ends[e * 2 + 1], faces: beside(e) })
  const [lines, round] = [
    later(() => rowsOf(count, (add) => {
      for (let e = 0; e < many * 2; e++) add(ends[e], e >> 1)
    })),
    later(() => rowsOf(count, (add) => {
      for (let f = 0; f < faces.length; f++) for (const i of faces[f]) add(i, f)
    })),
  ] // prettier-ignore
  const edges = later(() => Array.from({ length: many }, (_, e) => edge(e)))
  const looks = later(() => faces.map((face) => unit(areaVector(points, face), [0, 0, 0])))
  const middles = later(() => faces.map((face) => {
    const sum = [0, 0, 0]
    for (const i of face) for (let k = 0; k < 3; k++) sum[k] += points[i * 3 + k] / face.length
    return sum
  })) // prettier-ignore
  return {
    many,
    rows: { ends, first, own, start, all },
    // odd are the edges with one face, or with more than two.
    odd: () => {
      const out = []
      for (let e = 0; e < many; e++) if (start[e + 1] - start[e] !== 2) out.push(edge(e))
      return out
    },
    get edges() {
      return edges()
    },
    edge: (a, b) => {
      const e = a >= 0 && a < count && b >= 0 && b < count ? links.find(a, b) : -1
      return e < 0 ? undefined : e
    },
    at: (i) => lines().of(i),
    around: (i) => round().of(i),
    sides: (f) => Array.from(own.subarray(first[f], first[f + 1])),
    get looks() {
      return looks()
    },
    get middles() {
      return middles()
    },
  }
}

// later is something that is made when somebody asks for it first, and kept.
function later(work) {
  let made
  return () => (made ??= work())
}

// rowsOf puts numbers in so many lists: each calls add(list, number) for all of them, and does so twice. The answer has
// them in one row, all, with where each list begins in it, and of(i) is one of them by itself.
function rowsOf(count, each) {
  const start = new Uint32Array(count + 1)
  each((i) => start[i + 1]++)
  for (let i = 0; i < count; i++) start[i + 1] += start[i]
  const all = new Uint32Array(start[count])
  const next = start.slice()
  each((i, n) => (all[next[i]++] = n))
  const of = (i) => {
    const out = []
    for (let n = start[i]; n < start[i + 1]; n++) out.push(all[n])
    return out
  }
  return { start, all, of }
}

// other is the end of an edge that is not i.
export const other = (edge, i) => (edge.a === i ? edge.b : edge.a)

// loopOf goes from an edge straight on through every point where four edges meet, both ways, as far as that goes: the
// numbers of the edges, in their order. On an open rim it goes along the rim.
export function loopOf(of, start) {
  const net = netOf(of)
  const isRim = (e) => net.edges[e].faces.length === 1
  const next = (e, i) => {
    if (isRim(e)) return net.at(i).find((one) => one !== e && isRim(one))
    if (net.at(i).length !== 4) return undefined
    const own = new Set(net.edges[e].faces)
    return net.at(i).find((one) => one !== e && !net.edges[one].faces.some((f) => own.has(f)))
  }
  const out = [start]
  const seen = new Set(out)
  for (const [from, add] of [[net.edges[start].b, (e) => out.push(e)], [net.edges[start].a, (e) => out.unshift(e)]]) {
    let [e, i] = [start, from]
    for (;;) {
      const to = next(e, i)
      if (to === undefined || seen.has(to)) break
      seen.add(to)
      add(to)
      i = other(net.edges[to], i)
      e = to
    }
  }
  return out
}

// ringOf goes from an edge across faces of four corners to the edge on their other side, both ways: { edges, faces }.
export function ringOf(of, start) {
  const net = netOf(of)
  const edges = [start]
  const faces = []
  const seen = new Set(edges)
  const crossed = new Set()
  const [one, two] = net.edges[start].faces
  for (const [first, front] of [[one, false], [two, true]]) {
    let [e, f] = [start, first]
    while (f !== undefined && !crossed.has(f) && of.faces[f].length === 4) {
      crossed.add(f)
      front ? faces.unshift(f) : faces.push(f)
      const sides = net.sides(f)
      e = sides[(sides.indexOf(e) + 2) % 4]
      if (seen.has(e)) break
      seen.add(e)
      front ? edges.unshift(e) : edges.push(e)
      f = net.edges[e].faces.find((n) => n !== f)
    }
  }
  return { edges, faces }
}

// far is how far a point is from the nearest place of an edge.
export function farFrom(points, { a, b }, p) {
  const [from, to] = [pointOf(points, a), pointOf(points, b)]
  const way = to.map((n, k) => n - from[k])
  const long = way.reduce((sum, n) => sum + n * n, 0)
  const t = long ? Math.min(1, Math.max(0, way.reduce((sum, n, k) => sum + n * (p[k] - from[k]), 0) / long)) : 0
  return Math.hypot(...from.map((n, k) => n + way[k] * t - p[k]))
}
