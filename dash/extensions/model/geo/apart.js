// apart.js: outlines that cross or touch one another, or themselves, made into outlines that do not: the edge of all that
// they fill together, with what is filled at the left of each.
import { signed, within } from './path.js'

const FINE = 1e-7 // of the size of all of it: points nearer than that are one
const BANDS = 64 // strips that the sides are sorted into, so that a line of sight meets only those in its own

export const RULES = {
  nonzero: (turns) => turns !== 0,
  evenodd: (turns) => turns % 2 !== 0,
}

// apart answers the outlines of what loops fill: by the rule of an SVG, which counts how often they go round a place.
export function apart(loops, rule = 'nonzero') {
  const low = [Infinity, Infinity]
  const high = [-Infinity, -Infinity]
  for (const loop of loops) for (const p of loop) for (const k of [0, 1]) [low[k], high[k]] = [Math.min(low[k], p[k]), Math.max(high[k], p[k])]
  const size = Math.max(high[0] - low[0], high[1] - low[1])
  if (!(size > 0)) return []
  const points = []
  const known = new Map()
  // at is the number of the point at a place.
  const at = (p) => {
    const key = Math.round((p[0] - low[0]) / (size * FINE)) * 2 ** 26 + Math.round((p[1] - low[1]) / (size * FINE))
    if (!known.has(key)) known.set(key, points.push(p) - 1)
    return known.get(key)
  }
  let sides = loops.flatMap((loop) => loop.map((p, i) => [at(p), at(loop[(i + 1) % loop.length])])).filter(([a, b]) => a !== b)
  // A cut may move a side by a hair, across another one: it is looked over again.
  for (let i = 0; i < 6; i++) {
    const cut = split(sides, points, at, size * FINE * 2)
    if (!cut) break
    sides = cut
  }
  return joined(edges(sides, points, RULES[rule]), points, size * FINE * 4)
}

// united is one set of outlines of several shapes, as a person means them who wrote them one after another: an outline
// that lies in another one is its hole, and those that cross are one body.
export function united(loops) {
  const real = loops.filter((loop) => loop.length > 2)
  const turned = real.map((loop) => {
    const around = real.filter((other) => other !== loop && loop.every((p) => within(p, other)))
    return around.length % 2 === (signed(loop) > 0 ? 0 : 1) ? loop : loop.slice().reverse()
  })
  return apart(turned)
}

// split cuts sides where they meet, and answers null when none do.
function split(sides, points, at, near) {
  const lines = sides.map(([a, b], i) => {
    const [p, q] = [points[a], points[b]]
    return { a, b, p, q, i, low: Math.min(p[0], q[0]) - near, high: Math.max(p[0], q[0]) + near, foot: Math.min(p[1], q[1]) - near, top: Math.max(p[1], q[1]) + near, long: Math.hypot(q[0] - p[0], q[1] - p[1]) }
  })
  const cuts = new Map()
  const cut = (line, point) => {
    if (point === line.a || point === line.b) return
    if (!cuts.has(line.i)) cuts.set(line.i, new Set())
    cuts.get(line.i).add(point)
  }
  // off is how far a point is from a side's line, on its left more than nothing; along is where on the side it is.
  const off = ({ p, q, long }, [x, y]) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / long
  const along = ({ p, q, long }, [x, y]) => ((q[0] - p[0]) * (x - p[0]) + (q[1] - p[1]) * (y - p[1])) / long ** 2
  const lies = (line, point) => {
    if (point === line.a || point === line.b || Math.abs(off(line, points[point])) > near) return false
    const t = along(line, points[point])
    return t > 0 && t < 1
  }
  lines.sort((one, other) => one.low - other.low)
  lines.forEach((one, i) => {
    for (let j = i + 1; j < lines.length && lines[j].low <= one.high; j++) {
      const other = lines[j]
      if (one.foot > other.top || other.foot > one.top) continue
      let touch = false
      for (const [line, point] of [[one, other.a], [one, other.b], [other, one.a], [other, one.b]]) {
        if (!lies(line, point)) continue
        cut(line, point)
        touch = true
      }
      if (touch || one.a === other.a || one.a === other.b || one.b === other.a || one.b === other.b) continue
      const [a, b, c, d] = [off(one, other.p), off(one, other.q), off(other, one.p), off(other, one.q)]
      if (a * b >= 0 || c * d >= 0) continue
      const t = c / (c - d)
      const point = at([one.p[0] + (one.q[0] - one.p[0]) * t, one.p[1] + (one.q[1] - one.p[1]) * t])
      cut(one, point)
      cut(other, point)
    }
  })
  if (!cuts.size) return null
  const line = new Map(lines.map((one) => [one.i, one]))
  return sides.flatMap(([a, b], i) => {
    if (!cuts.has(i)) return [[a, b]]
    const own = line.get(i)
    const stops = [a, ...[...cuts.get(i)].sort((m, n) => along(own, points[m]) - along(own, points[n])), b]
    return stops.slice(1).map((to, k) => [stops[k], to])
  })
}

// edges are the sides that have what is filled at one of their hands only, turned so that it is the left one.
function edges(sides, points, fills) {
  const turns = new Map() // how often a side is there, each way taken off the other
  for (const [a, b] of sides) {
    const key = a < b ? `${a} ${b}` : `${b} ${a}`
    turns.set(key, (turns.get(key) ?? 0) + (a < b ? 1 : -1))
  }
  const all = [...turns].filter(([, times]) => times).map(([key, times]) => ({ ends: key.split(' ').map(Number), times }))
  // One table for a line of sight along x, to the right, and one for one along y, upwards.
  const tables = [0, 1].map((k) => {
    const o = 1 - k
    const spread = all.map(({ ends: [a, b], times }) => ({ from: points[a], to: points[b], times }))
    const low = spread.reduce((least, { from, to }) => Math.min(least, from[o], to[o]), Infinity)
    const high = spread.reduce((most, { from, to }) => Math.max(most, from[o], to[o]), -Infinity)
    const band = (n) => Math.min(BANDS - 1, Math.max(0, Math.floor(((n - low) / (high - low || 1)) * BANDS)))
    const bands = Array.from({ length: BANDS }, () => [])
    for (const one of spread) for (let i = band(Math.min(one.from[o], one.to[o])); i <= band(Math.max(one.from[o], one.to[o])); i++) bands[i].push(one)
    return { bands, band }
  })
  const out = []
  all.forEach(({ ends: [a, b], times }) => {
    const [p, q] = [points[a], points[b]]
    const k = Math.abs(q[1] - p[1]) >= Math.abs(q[0] - p[0]) ? 0 : 1 // the way to look: across the side
    const o = 1 - k
    const eye = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    let beyond = 0
    for (const { from, to, times: count } of tables[k].bands[tables[k].band(eye[o])]) {
      if (from === p && to === q) continue
      if (from[o] > eye[o] === to[o] > eye[o]) continue
      if (from[k] + ((to[k] - from[k]) * (eye[o] - from[o])) / (to[o] - from[o]) <= eye[k]) continue
      beyond += to[o] > from[o] === (k === 0) ? count : -count
    }
    const own = q[o] > p[o] === (k === 0) ? times : -times
    // Beyond the side lies what the rest goes round; on this hand of it, the side itself comes to that.
    const [far, here] = [fills(beyond), fills(beyond + own)]
    if (far === here) return
    const leftIsHere = q[o] > p[o] === (k === 0)
    out.push((leftIsHere ? here : far) ? [a, b] : [b, a])
  })
  return out
}

// joined makes loops of edges. Where several meet in a point each goes on along what it has filled at its left, so that
// two that only touch there stay two.
function joined(list, points, near) {
  const from = new Map()
  for (const edge of list) from.set(edge[0], [...(from.get(edge[0]) ?? []), edge])
  const angle = (a, b) => Math.atan2(points[b][1] - points[a][1], points[b][0] - points[a][0])
  const used = new Set()
  const loops = []
  for (const first of list) {
    if (used.has(first)) continue
    const loop = []
    let edge = first
    do {
      used.add(edge)
      loop.push(edge[0])
      const back = angle(edge[1], edge[0])
      const turn = (next) => (back - angle(next[0], next[1]) + 4 * Math.PI) % (2 * Math.PI) || 2 * Math.PI
      edge = from.get(edge[1])?.reduce((best, next) => (turn(next) < turn(best) ? next : best))
    } while (edge && !used.has(edge))
    // Where loops touch, the point stays: without it their sides could cross by a hair.
    const plain = straight(loop, points, near, (point) => from.get(point).length > 1).map((point) => points[point])
    if (plain.length > 2 && Math.abs(signed(plain)) > near * near) loops.push(plain)
  }
  return loops
}

// straight leaves out the points of a loop that lie on the line between their neighbours.
function straight(loop, points, near, stays) {
  const out = []
  loop.forEach((point, i) => {
    const [a, p, b] = [points[out.at(-1) ?? loop.at(-1)], points[point], points[loop[(i + 1) % loop.length]]]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    const off = long && Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / long
    if (stays(point) || !long || off > near || (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]) < 0) out.push(point)
  })
  return out
}
