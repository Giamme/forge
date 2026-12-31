// lines.js: the lines that somebody draws for the edges of a light mesh, as places on the dense surface: a path from place to
// place, a ring where a plane cuts through, rings about a place; and how they come into the coarse surface that the mesh is
// worked out on (sample.js), as edges of it.
import { through } from '../path.js'
import { add, cross, distance, dot, length, mix, mul, sub, unit } from '../vec.js'
import { back, faceOf, next } from './triangles.js'

const NEAR = 0.12 // of an edge: a line that comes so near to a point goes through it
const TURNS = 18 // planes that are tried for a ring of which nobody says which way it looks
const STEPS = 200_000
const AWAY = 0.25 // of the size of a body: a place that is further off its surface is not meant

// Ground is a dense surface that lines are drawn on: on are its triangles, and tree finds the place of it that is nearest.
export class Ground {
  // axes are those whose middle, at 0, the surface ends at because it goes on there in a mirror.
  constructor(on, tree, axes = []) {
    this.on = on
    this.tree = tree
    this.axes = axes
  }

  // isRound says whether a line goes all the way round: also one that a mirror closes, from the middle to the middle.
  isRound({ points, closed }) {
    return closed || (points.length > 1 && [points[0], points.at(-1)].every((p) => this.axes.some((k) => p[k] === 0)))
  }

  // meant sees to it that a place which somebody says is one of this surface: one far from it is that of something else.
  meant(p) {
    const { boxes } = this.tree
    this.wide ??= Math.hypot(boxes[9] - boxes[6], boxes[10] - boxes[7], boxes[11] - boxes[8])
    this.tree.nearest(p[0], p[1], p[2])
    const { far, at } = this.tree
    if (far > this.wide * AWAY) throw new Error(`the place ${JSON.stringify(p.map((n) => Number(n.toPrecision(3))))} is ${Number(far.toPrecision(3))} m off the surface, which is nearest at ${JSON.stringify(Array.from(at, (n) => Number(n.toPrecision(3))))}: say places on it, or close to it`)
  }

  // near is the place of the surface nearest to another: { at, face, looks }. most is how far that is at most, as far as one knows.
  near(p, most = Infinity) {
    const { tree } = this
    if (!tree.nearest(p[0], p[1], p[2], most * 1.0001) && !tree.nearest(p[0], p[1], p[2])) return null
    // By the triangles of the tree: those of `on` may have been drawn together since.
    const [a, b, c] = [0, 1, 2].map((k) => tree.index[tree.found * 3 + k] * 3).map((i) => [tree.points[i], tree.points[i + 1], tree.points[i + 2]])
    return { at: Array.from(tree.at), face: tree.found, looks: unit(cross(sub(b, a), sub(c, a))), far: tree.far }
  }

  // path is a line over the surface through some places, in a smooth curve where they are more than two, with a place at
  // least every `step`.
  path(places, { closed = false, step }) {
    const round = closed ? through(places, { closed, parts: 6 }) : places.length > 2 ? through(places, { parts: 6 }) : places
    const line = closed && distance(round[0], round.at(-1)) > 1e-12 ? [...round, round[0]] : round
    const out = []
    // Halfway between two of its places, laid on the surface, and so on: so it goes over what is round and not through it.
    const go = (a, b, deep) => {
      if (distance(a, b) <= step || deep > 12) return
      const middle = this.near(mix(a, b, 0.5)).at
      go(a, middle, deep + 1)
      out.push(middle)
      go(middle, b, deep + 1)
    }
    const laid = line.map((p) => this.near(p).at)
    laid.forEach((p, i) => {
      if (i) go(laid[i - 1], p, 0)
      out.push(p)
    })
    const own = out.filter((p, i) => !i || distance(p, out[i - 1]) > step * 1e-3)
    if (closed && own.length > 2 && distance(own[0], own.at(-1)) <= step * 1e-3) own.pop()
    return { points: own, closed }
  }

  // ring is where a plane cuts through the surface at a place, as far as that hangs together. Which way the plane looks is
  // found where nobody says it: so that the ring is as short as can be, as round a neck or an arm.
  ring(place, way = null) {
    const { at, face, looks } = this.near(place)
    if (way) {
      const look = unit(way)
      if (Math.abs(dot(look, looks)) > 0.995) throw new Error('a ring goes round something at its place, and the surface there looks the very way of the ring: say another place or another way')
      return this.along(face, (p) => dot(sub(p, at), look))
    }
    const x = unit(cross(looks, Math.abs(looks[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]))
    const y = cross(looks, x)
    const cutAt = (angle) => {
      const look = add(mul(x, Math.cos(angle)), mul(y, Math.sin(angle)))
      const line = this.along(face, (p) => dot(sub(p, at), look))
      return { line, angle, long: this.isRound(line) ? longOf(line) : Infinity }
    }
    let best = null
    let wide = Math.PI / TURNS
    for (let k = 0; k < TURNS; k++) {
      const one = cutAt(k * wide)
      if (!best || one.long < best.long * (1 - 1e-9)) best = one
    }
    if (best.long === Infinity) return best.line
    for (let round = 0; round < 4; round++) {
      wide /= 2
      for (const one of [cutAt(best.angle - wide), cutAt(best.angle + wide)]) if (one.long < best.long * (1 - 1e-9)) best = one
    }
    return best.line
  }

  // round is a ring about a place that lies everywhere as far from it as `radius`, in a straight line.
  round(place, radius) {
    const { on } = this
    const { at, face, looks } = this.near(place)
    const x = unit(cross(looks, Math.abs(looks[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]))
    const y = cross(looks, x)
    const p = on.points
    const far = (q) => distance(q, at) - radius
    let open = null
    for (let k = 0; k < 8; k++) {
      // Out from the place, along a plane, up to where it is that far: there the ring begins.
      const side = add(mul(x, Math.cos((k * Math.PI) / 4)), mul(y, Math.sin((k * Math.PI) / 4)))
      const out = cross(side, looks)
      let start = -1
      this.walk(face, (q) => dot(sub(q, at), side), (e, q) => {
        if (dot(sub(q, at), out) < -radius * 0.2) return false
        if (far(q) < 0) return true
        start = faceOf(e)
        return false
      }) // prettier-ignore
      if (start < 0) continue
      const three = [0, 1, 2].map((c) => far([0, 1, 2].map((d) => p[on.corners[start * 3 + c] * 3 + d])))
      if (three.every((n) => n < 0) || three.every((n) => n >= 0)) continue
      const line = this.along(start, far)
      // One that goes round something beside the place, and not round it, is not the one.
      const turns = line.points.reduce((sum, q, i) => {
        if (!i && !line.closed) return sum
        const before = line.points[(i + line.points.length - 1) % line.points.length]
        const [a, b] = [before, q].map((one) => [dot(sub(one, at), x), dot(sub(one, at), y)])
        return sum + Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])
      }, 0)
      if (line.closed && Math.abs(Math.abs(turns) - Math.PI * 2) < 0.5) return line
      if (!line.closed && (!open || longOf(line) > longOf(open))) open = line
    }
    if (open) return open
    throw new Error(`no ring of ${Number(radius.toPrecision(3))} m lies about ${JSON.stringify(place.map((n) => Number(n.toPrecision(3))))}: the surface ends before, or folds there; take a smaller radius, or draw the ring as a closed path`)
  }

  // along is the line on which side(p) is nothing, from a triangle on both ways, as far as it goes: { points, closed }.
  along(face, side) {
    const points = []
    const closed = this.walk(face, side, (_, p) => points.push(p) > 0)
    if (!closed) {
      const other = []
      this.walk(face, (p) => -side(p), (_, p) => other.push(p) > 0)
      points.unshift(...other.reverse())
    }
    const all = points.filter((p, i) => !i || distance(p, points[i - 1]) > 1e-12)
    return { points: all, closed }
  }

  // walk goes over the triangles through which such a line goes, with what is above nothing on its left, and calls found(edge, place)
  // for each edge that it leaves one over, until that answers false. It says whether it came back to where it began.
  walk(face, side, found) {
    const { on } = this
    const { points: p, corners, across } = on
    const known = new Map()
    const sideOf = (i) => {
      if (!known.has(i)) known.set(i, side([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]))
      return known.get(i)
    }
    let f = face
    for (let step = 0; step < STEPS; step++) {
      let out = -1
      for (let e = f * 3; e < f * 3 + 3; e++) if (sideOf(corners[e]) < 0 && sideOf(corners[next(e)]) >= 0) out = e
      if (out < 0) return false
      const [a, b] = [corners[out], corners[next(out)]]
      const t = sideOf(a) / (sideOf(a) - sideOf(b))
      if (!found(out, [0, 1, 2].map((k) => p[a * 3 + k] + (p[b * 3 + k] - p[a * 3 + k]) * t))) return false
      if (across[out] < 0) return false
      f = faceOf(across[out])
      if (f === face) return true
    }
    return false
  }
}

export const longOf = ({ points, closed }) => points.reduce((sum, p, i) => sum + (i ? distance(p, points[i - 1]) : closed ? distance(p, points.at(-1)) : 0), 0)

// drawn lays a line into a coarse surface: its triangles are cut where it goes, and the edges that it goes along then are said
// to be on the line `which`. onto(p) is the place of the line that is nearest to another.
export function drawn(on, { points, closed }, which, step, onto) {
  // As many places as the surface can tell apart.
  const long = longOf({ points, closed })
  const places = spread(points, closed, Math.max(closed ? 6 : 1, Math.round(long / step)), long)
  const known = places.map((p) => pointFor(on, p))
  const all = closed ? [...known, known[0]] : known
  for (let k = 1; k < all.length; k++) if (all[k] !== all[k - 1]) joined(on, all[k - 1], all[k], which)
  // It may have gone there and back again on its way: only the shortest way from stop to stop stays. Some stops on the way have it
  // go round where its ends are close together.
  const stops = [0, 1 / 4, 1 / 2, 3 / 4, 1].map((t) => all[Math.round(t * (all.length - 1))])
  const kept = new Set()
  for (let k = 1; k < stops.length; k++) for (const e of shortest(on, stops[k - 1], stops[k], which)) kept.add(e)
  for (let e = 0; e < on.faces * 3; e++) if (on.line[e] === which && !kept.has(e) && !kept.has(on.across[e])) on.line[e] = 0
  for (const e of kept) for (const i of [on.corners[e], on.corners[next(e)]]) {
    if (linesAt(on, i) !== 2) continue
    const at = onto([on.points[i * 3], on.points[i * 3 + 1], on.points[i * 3 + 2]])
    if (distance(at, [on.points[i * 3], on.points[i * 3 + 1], on.points[i * 3 + 2]]) < step * 0.5) for (let k = 0; k < 3; k++) on.points[i * 3 + k] = at[k]
  }
}

const linesAt = (on, i) => {
  const many = on.spokes(i)
  let sum = 0
  for (let k = 0; k < many; k++) if (on.line[on.round[k]]) sum++
  return on.isRim(i) && on.line[back(on.round[many - 1])] ? sum + 1 : sum
}

// shortest is the shortest way from one point to another along edges of a line, as those edges. Where it runs along another one
// that was there before, it may go over that.
function shortest(on, from, to, which) {
  const far = new Map([[from, 0]])
  const came = new Map()
  const left = new Set([from])
  while (left.size) {
    let i = -1
    for (const j of left) if (i < 0 || far.get(j) < far.get(i)) i = j
    left.delete(i)
    if (i === to) break
    const many = on.spokes(i)
    const edges = Array.from(on.round.subarray(0, many), (e) => [e, on.corners[next(e)]])
    if (on.isRim(i)) edges.push([back(edges.at(-1)[0]), on.corners[back(edges.at(-1)[0])]])
    for (const [e, j] of edges) {
      if (!on.line[e]) continue
      const way = far.get(i) + on.far(i, j) * (on.line[e] === which ? 1 : 4)
      if (way >= (far.get(j) ?? Infinity)) continue
      far.set(j, way)
      came.set(j, [e, i])
      left.add(j)
    }
  }
  const out = []
  for (let i = to; came.has(i) && i !== from; i = came.get(i)[1]) out.push(came.get(i)[0])
  return out
}

// spread takes places evenly along a line.
export function spread(points, closed, many, long = longOf({ points, closed })) {
  const line = closed ? [...points, points[0]] : points
  const out = []
  let [i, gone] = [1, 0]
  for (let k = 0; k <= many - (closed ? 1 : 0); k++) {
    const want = (long * k) / many
    while (i < line.length - 1 && gone + distance(line[i - 1], line[i]) < want) gone += distance(line[i - 1], line[i++])
    const far = distance(line[i - 1], line[i])
    out.push(mix(line[i - 1], line[i], far ? Math.min(1, Math.max(0, (want - gone) / far)) : 0))
  }
  return out
}

// pointFor gives a point of the surface at a place: one that is there, or a new one on an edge or within a triangle.
function pointFor(on, p) {
  const { points, corners } = on
  let [best, least, parts] = [-1, Infinity, null]
  for (let f = 0; f < on.faces; f++) {
    if (corners[f * 3] < 0) continue
    const [a, b, c] = [corners[f * 3] * 3, corners[f * 3 + 1] * 3, corners[f * 3 + 2] * 3]
    // Only those that can be nearer than the best so far.
    const rough = Math.hypot((points[a] + points[b] + points[c]) / 3 - p[0], (points[a + 1] + points[b + 1] + points[c + 1]) / 3 - p[1], (points[a + 2] + points[b + 2] + points[c + 2]) / 3 - p[2])
    if (rough - Math.max(on.long(f * 3), on.long(f * 3 + 1), on.long(f * 3 + 2)) > least) continue
    const found = within(points, a, b, c, p)
    if (found.far < least) [best, least, parts] = [f, found.far, found.parts]
  }
  const near = parts.findIndex((n) => n > 1 - NEAR)
  if (near >= 0) {
    // One that no line goes through yet comes to the place.
    const i = corners[best * 3 + near]
    if (!isLined(on, i)) for (let k = 0; k < 3; k++) points[i * 3 + k] = p[k]
    return i
  }
  const side = parts.findIndex((n) => n < NEAR)
  // The edge across from the corner that has no part in it.
  if (side >= 0) return on.split(best * 3 + ((side + 1) % 3), parts[(side + 2) % 3] / (parts[(side + 1) % 3] + parts[(side + 2) % 3]))
  // Within it: an edge is cut, and then the one from there to the corner across, which goes over the place.
  const m = on.split(best * 3, parts[1] / (parts[0] + parts[1]))
  const across = on.corners[best * 3 + 2]
  for (let k = 0, all = on.spokes(m); k < all; k++) if (on.corners[next(on.round[k])] === across) return on.split(on.round[k], parts[2])
  return m
}

const isLined = (on, i) => {
  const many = on.spokes(i)
  for (let k = 0; k < many; k++) if (on.line[on.round[k]] || on.line[back(on.round[k])]) return true
  return false
}

// within is the place of a triangle that is nearest to another, by how much of each corner it is.
function within(q, a, b, c, p) {
  const [u, v, w] = [0, 1, 2].map((k) => [q[b + k] - q[a + k], q[c + k] - q[a + k], p[k] - q[a + k]]).reduce((out, [x, y, z]) => (out[0].push(x), out[1].push(y), out[2].push(z), out), [[], [], []])
  const [uu, uv, vv, wu, wv] = [dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v)]
  const all = uu * vv - uv * uv || 1e-30
  let [s, t] = [(vv * wu - uv * wv) / all, (uu * wv - uv * wu) / all]
  if (s < 0 || t < 0 || s + t > 1) {
    const part = (n) => Math.min(1, Math.max(0, n))
    const edges = [[part(wu / (uu || 1e-30)), 0], [0, part(wv / (vv || 1e-30))]]
    const k = part((vv - uv + wu - wv) / (uu + vv - 2 * uv || 1e-30))
    edges.push([k, 1 - k])
    let least = Infinity
    for (const [x, y] of edges) {
      const far = length(sub(w, add(mul(u, x), mul(v, y))))
      if (far < least) [least, s, t] = [far, x, y]
    }
  }
  return { far: length(sub(w, add(mul(u, s), mul(v, t)))), parts: [1 - s - t, s, t] }
}

// joined goes from one point to another over the surface, in the plane that stands on it there, and has each step be an edge
// of the line `which`. A triangle on the way is cut where the line leaves it.
function joined(on, from, to, which) {
  const placeOf = (i) => [on.points[i * 3], on.points[i * 3 + 1], on.points[i * 3 + 2]]
  const looksAt = (i) => {
    const [sum, n] = [[0, 0, 0], [0, 0, 0]]
    for (let k = 0, many = on.spokes(i); k < many; k++) {
      on.area(faceOf(on.round[k]), n)
      for (let d = 0; d < 3; d++) sum[d] += n[d]
    }
    return unit(sum)
  }
  const mark = (e) => {
    on.line[e] ||= which
    if (on.across[e] >= 0) on.line[on.across[e]] = on.line[e]
  }
  const edgeTo = (i, j) => {
    const many = on.spokes(i)
    for (let k = 0; k < many; k++) if (on.corners[next(on.round[k])] === j) return on.round[k]
    const last = back(on.round[many - 1])
    return on.isRim(i) && on.corners[last] === j ? last : -1
  }
  const end = placeOf(to)
  const looks = unit(add(looksAt(from), looksAt(to)))
  const seen = new Set([from])
  let now = from
  for (let step = 0; step < 400; step++) {
    const direct = edgeTo(now, to)
    if (direct >= 0) return mark(direct)
    const here = placeOf(now)
    const way = sub(end, here)
    const side = unit(cross(looks, way), [0, 0, 0])
    // The triangle at this point through which the way goes: its two other corners lie on either side of the plane, ahead.
    let best = null
    for (let k = 0, many = on.spokes(now); k < many; k++) {
      const e = next(on.round[k])
      const [a, b] = [on.corners[e], on.corners[next(e)]]
      const [u, v] = [dot(sub(placeOf(a), here), side), dot(sub(placeOf(b), here), side)]
      if (u > 0 || v < 0 || v - u < 1e-15) continue
      const t = -u / (v - u)
      const ahead = dot(sub(mix(placeOf(a), placeOf(b), t), here), way)
      if (!best || ahead > best.ahead) best = { e, a, b, t, ahead }
    }
    if (!best) return
    let goes = best.t < NEAR ? best.a : best.t > 1 - NEAR ? best.b : -1
    if (goes >= 0 && seen.has(goes)) goes = -1
    if (goes < 0) goes = on.split(best.e, Math.min(1 - NEAR / 2, Math.max(NEAR / 2, best.t)))
    mark(edgeTo(now, goes))
    seen.add(goes)
    now = goes
  }
}
