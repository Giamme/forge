// cap.js: faces that close holes: over one outline, over several that lie in one another, as a grid of four-cornered faces, and
// between two lines of points.
import earcut from '../vendor/earcut.js'
import { pointOf } from './body.js'
import { lookOf, square } from './draft.js'
import { cross, distance, dot, length, mul, sub, unit } from './vec.js'

// crossesItself says whether an outline, seen from where it looks, has two sides that cross.
export function crossesItself(places, look) {
  const [x, y] = square(look)
  const flat = places.map((p) => [dot(p, x), dot(p, y)])
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const n = flat.length
  if (dot(lookOf(places), look) <= 0) return true
  for (let i = 0; i < n; i++) {
    const [a, b] = [flat[i], flat[(i + 1) % n]]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const [c, d] = [flat[j], flat[(j + 1) % n]]
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return true
    }
  }
  return false
}

// spanOf is where some places of a plane begin, and how wide they go at the most.
export function spanOf(flat) {
  const low = [Infinity, Infinity]
  const high = [-Infinity, -Infinity]
  for (const p of flat) for (const k of [0, 1]) [low[k], high[k]] = [Math.min(low[k], p[k]), Math.max(high[k], p[k])]
  return [low, Math.max(high[0] - low[0], high[1] - low[1], 1e-9)]
}

const areaOf = (flat) => flat.reduce((sum, [x, y], i) => sum + x * flat[(i + 1) % flat.length][1] - flat[(i + 1) % flat.length][0] * y, 0) / 2
const holds = (flat, [x, y]) => {
  let inside = false
  for (let i = 0, j = flat.length - 1; i < flat.length; j = i++) {
    const [[ax, ay], [bx, by]] = [flat[i], flat[j]]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
  }
  return inside
}

// capped closes outlines that lie in one plane and go round as seen from where it looks, holes the other way: the faces, as
// { corners }. One alone is one face. A ring between two that are alike is one of four-cornered faces, and else it is
// triangles, which meet every point of the outlines.
export function capped(points, lines, look) {
  const [x, y] = square(look)
  const all = lines.map((ids) => {
    const flat = ids.map((i) => [dot(pointOf(points, i), x), dot(pointOf(points, i), y)])
    return { ids, flat, area: areaOf(flat) }
  })
  const outer = all.filter(({ area }) => area > 0).sort((a, b) => a.area - b.area)
  const holes = new Map(outer.map((one) => [one, []]))
  for (const one of all) {
    if (one.area > 0) continue
    // A hole is in the smallest outline that lies round it.
    const own = outer.find((line) => line.area > -one.area * (1 + 1e-9) && holds(line.flat, one.flat[0]))
    if (own) holes.get(own).push(one)
    else holes.set({ ...one, ids: one.ids }, [])
  }
  return [...holes].flatMap(([one, inner]) => {
    if (!inner.length) return [{ corners: one.ids }]
    return (inner.length === 1 && ringed(points, one, inner[0], look)) || around(one, inner)
  })
}

// ringed is the ring between two outlines of as many points as four-cornered faces, or null where those would not lie flat.
function ringed(points, one, two, look) {
  const n = one.ids.length
  if (two.ids.length !== n) return null
  const other = two.ids.slice().reverse()
  const at = (i) => pointOf(points, i)
  let [best, least] = [0, Infinity]
  for (let by = 0; by < n; by++) {
    let sum = 0
    for (let i = 0; i < n && sum < least; i++) sum += distance(at(one.ids[i]), at(other[(i + by) % n])) ** 2
    if (sum < least) [best, least] = [by, sum]
  }
  const out = one.ids.map((i, k) => [i, one.ids[(k + 1) % n], other[(k + 1 + best) % n], other[(k + best) % n]])
  const good = out.every((corners) => !crossesItself(corners.map(at), look))
  const area = out.reduce((sum, corners) => sum + dot(lookOf(corners.map(at)), look) / 2, 0)
  return good && Math.abs(area - one.area - two.area) < one.area * 1e-6 ? out.map((corners) => ({ corners })) : null
}

// around cuts an outline with holes in triangles. Points on a straight line are left out of that, and put back into the sides
// of the triangles that they lie on.
function around(one, inner) {
  const alone = [one, ...inner].map(({ ids }) => ({ corners: ids }))
  const lines = [one, ...inner].map(({ ids, flat }) => {
    const n = ids.length
    const keep = ids.map((_, i) => {
      const [a, b, c] = [flat[(i + n - 1) % n], flat[i], flat[(i + 1) % n]]
      const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      return Math.abs(turn) > 1e-9 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1])
    })
    const first = keep.indexOf(true)
    if (first < 0) return null
    const out = []
    for (let k = 0; k < n; k++) {
      const i = (first + k) % n
      if (keep[i]) out.push({ id: ids[i], flat: flat[i], more: [] })
      else out.at(-1).more.push(ids[i])
    }
    return out
  })
  if (!lines.every(Boolean)) return alone
  const corners = lines.flat()
  const starts = []
  let sum = 0
  for (const line of lines) (sum && starts.push(sum), (sum += line.length))
  const after = new Map(lines.flatMap((line) => line.map(({ id, more }, i) => [`${id} ${line[(i + 1) % line.length].id}`, more])))
  const three = earcut(corners.flatMap(({ flat }) => flat), starts)
  const out = []
  for (let i = 0; i < three.length; i += 3) {
    const [a, b, c] = [three[i], three[i + 1], three[i + 2]].map((n) => corners[n])
    out.push((b.flat[0] - a.flat[0]) * (c.flat[1] - a.flat[1]) - (b.flat[1] - a.flat[1]) * (c.flat[0] - a.flat[0]) < 0 ? [a, c, b] : [a, b, c])
  }
  // Where corners of two holes lie on one line, a side of a triangle may run past one of them: it gets that corner too.
  const known = new Set(out.flatMap(([a, b, c]) => [`${a.id} ${b.id}`, `${b.id} ${c.id}`, `${c.id} ${a.id}`]))
  const past = (p, q) => {
    if (known.has(`${q.id} ${p.id}`)) return []
    const way = [q.flat[0] - p.flat[0], q.flat[1] - p.flat[1]]
    const long = way[0] ** 2 + way[1] ** 2
    return corners
      .filter((one) => one !== p && one !== q && Math.abs((one.flat[0] - p.flat[0]) * way[1] - (one.flat[1] - p.flat[1]) * way[0]) < long * 1e-9)
      .map((one) => ({ id: one.id, t: ((one.flat[0] - p.flat[0]) * way[0] + (one.flat[1] - p.flat[1]) * way[1]) / long }))
      .filter(({ t }) => t > 1e-9 && t < 1 - 1e-9)
      .sort((one, two) => one.t - two.t)
      .map(({ id }) => id)
  }
  const faces = out.map(([a, b, c]) => ({ corners: [[a, b], [b, c], [c, a]].flatMap(([p, q]) => [p.id, ...(after.get(`${p.id} ${q.id}`) ?? past(p, q))]) }))
  return meetsAll(faces, [one, ...inner]) ? faces : alone
}

// meetsAll says whether some faces have every side of some outlines once, and every other side with a face on both sides. They do
// not where the outlines run through one another: each is closed by itself then.
function meetsAll(faces, lines) {
  const sides = new Set()
  for (const { corners } of faces) {
    for (let i = 0; i < corners.length; i++) {
      const side = `${corners[i]} ${corners[(i + 1) % corners.length]}`
      if (sides.has(side)) return false
      sides.add(side)
    }
  }
  for (const { ids } of lines) for (let i = 0; i < ids.length; i++) if (!sides.delete(`${ids[i]} ${ids[(i + 1) % ids.length]}`)) return false
  for (const side of sides) if (!sides.has(side.split(' ').reverse().join(' '))) return false
  return true
}

// gridded closes an outline of an even number of points with rows of four-cornered faces: their corners, with new points put in
// a draft. Its own corners become those of the grid, and one without corners is parted evenly. out has its middle stand out.
export function gridded(draft, line, look, out = 0) {
  const n = line.length
  const half = n / 2
  const at = line.map((i) => draft.at(i))
  const turns = at.map((p, i) => {
    const [a, b] = [unit(sub(p, at[(i + n - 1) % n]), [0, 0, 0]), unit(sub(at[(i + 1) % n], p), [0, 0, 0])]
    return Math.atan2(dot(cross(a, b), look), dot(a, b))
  })
  let [first, wide, best] = [0, 1, -Infinity]
  for (let a = 1; a < half; a++) {
    const odd = Math.abs(a - n / 4) / n
    for (let i = 0; i < half; i++) {
      const worth = turns[i] + turns[(i + a) % n] + turns[(i + half) % n] + turns[(i + half + a) % n] - odd * 0.5
      if (worth > best + 1e-6) [first, wide, best] = [i, a, worth]
    }
  }
  const high = half - wide
  const on = (k) => line[(first + k) % n]
  const [low, right, top, left] = [(i) => on(i), (j) => on(wide + j), (i) => on(half + wide - i), (j) => on(n - j)]
  const place = (i, j) => {
    const [u, v] = [i / wide, j / high]
    const parts = [[low(i), 1 - v], [top(i), v], [left(j), 1 - u], [right(j), u], [low(0), -(1 - u) * (1 - v)], [low(wide), -u * (1 - v)], [top(0), -(1 - u) * v], [top(wide), -u * v]]
    const p = [0, 0, 0]
    for (const [id, much] of parts) draft.at(id).forEach((c, k) => (p[k] += c * much))
    const up = out * 16 * u * (1 - u) * v * (1 - v)
    return draft.point(p.map((c, k) => c + look[k] * up), parts.flat())
  }
  const grid = Array.from({ length: wide + 1 }, (_, i) => Array.from({ length: high + 1 }, (_, j) => (j === 0 ? low(i) : j === high ? top(i) : i === 0 ? left(j) : i === wide ? right(j) : place(i, j))))
  return Array.from({ length: wide * high }, (_, k) => {
    const [i, j] = [k % wide, Math.floor(k / wide)]
    return [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
  })
}
