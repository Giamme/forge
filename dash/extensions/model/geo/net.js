// net.js: how a body hangs together: its edges, and what lies round each of its points and faces. It is made once for a
// body and kept as long as that is, as a body never changes.
import { areaVector, pointOf } from './body.js'
import { unit } from './vec.js'

const nets = new WeakMap()

// netOf gives { edges, edge, at, faces, near, looks, middles }:
//   edges      [{ a, b, faces: [f, …] }]: a is the lower number of the two points
//   edge(a, b) the number of the edge between two points, or undefined
//   at(i)      the numbers of the edges at a point
//   around(i)  the faces at a point
//   sides(f)   the numbers of a face's edges, the first from its first corner to its second
//   looks[f]   where a face looks: a unit vector; middles[f] the middle of its corners
export function netOf(of) {
  if (!nets.has(of)) nets.set(of, made(of))
  return nets.get(of)
}

function made({ points, faces }) {
  const count = points.length / 3
  const edges = []
  const known = new Map()
  const lines = Array.from({ length: count }, () => [])
  const round = Array.from({ length: count }, () => [])
  const keyOf = (a, b) => (a < b ? a * count + b : b * count + a)
  const sides = faces.map((face, f) =>
    face.map((a, i) => {
      round[a].push(f)
      const b = face[(i + 1) % face.length]
      const key = keyOf(a, b)
      let e = known.get(key)
      if (e === undefined) {
        e = edges.push({ a: Math.min(a, b), b: Math.max(a, b), faces: [] }) - 1
        known.set(key, e)
        lines[a].push(e)
        lines[b].push(e)
      }
      edges[e].faces.push(f)
      return e
    }),
  )
  let looks = null
  let middles = null
  return {
    edges,
    edge: (a, b) => known.get(keyOf(a, b)),
    at: (i) => lines[i],
    around: (i) => round[i],
    sides: (f) => sides[f],
    get looks() {
      return (looks ??= faces.map((face) => unit(areaVector(points, face), [0, 0, 0])))
    },
    get middles() {
      return (middles ??= faces.map((face) => {
        const sum = [0, 0, 0]
        for (const i of face) for (let k = 0; k < 3; k++) sum[k] += points[i * 3 + k] / face.length
        return sum
      }))
    },
  }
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
