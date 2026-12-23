// path.js: outlines and curves: what an SVG path draws as lists of points, which of them are holes, corners made
// round, an outline drawn in, and a smooth line through points. An outline here has y going up.
import { clamp, distance } from './vec.js'

const NUMBERS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }

// commandsOf reads path data: [{ letter, numbers }], one a command, with all of it spelled out.
export function commandsOf(data) {
  const text = String(data)
  const out = []
  const word = /([MLHVCSQTAZ])|([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([\s,]+)|(.)/giy
  let letter = ''
  let numbers = []
  const flags = () => letter.toUpperCase() === 'A' && (numbers.length % 7 === 3 || numbers.length % 7 === 4)
  const close = () => {
    if (!letter) return
    const need = NUMBERS[letter.toUpperCase()]
    if (need === 0 ? numbers.length : !numbers.length || numbers.length % need) {
      throw new Error(`the path's ${letter} has ${numbers.length} numbers, and it takes ${need ? `${need} at a time` : 'none'}`)
    }
    if (need === 0) out.push({ letter, numbers: [] })
    for (let i = 0; i < numbers.length; i += need) {
      // What follows the first point of a move are lines.
      const again = i && letter === 'M' ? 'L' : i && letter === 'm' ? 'l' : letter
      out.push({ letter: again, numbers: numbers.slice(i, i + need) })
    }
  }
  while (word.lastIndex < text.length) {
    // The two switches of an arc may stand with nothing between them and what follows: "a1 1 0 01.5.5".
    if (flags() && /[01]/.test(text[word.lastIndex])) {
      numbers.push(Number(text[word.lastIndex]))
      word.lastIndex++
      continue
    }
    const [, command, number, , other] = word.exec(text)
    if (other) throw new Error(`a path cannot have "${other}" in it`)
    if (command) {
      close()
      letter = command
      numbers = []
    } else if (number) {
      if (!letter) throw new Error('a path begins with M')
      numbers.push(Number(number))
    }
  }
  close()
  if (out.length && out[0].letter.toUpperCase() !== 'M') throw new Error('a path begins with M')
  return out
}

// curvesOf is a path as lines and cubic curves: [{ start, parts: [[c1, c2, end] or [end]], closed }].
function curvesOf(data) {
  const out = []
  let line = null
  let at = [0, 0]
  let start = [0, 0]
  let last = null // the control point of the curve before, for S and T
  const begin = () => (line ??= out[out.push({ start: at, parts: [], closed: false }) - 1])
  const curve = (a, b, end) => {
    begin().parts.push([a, b, end])
    at = end
  }
  for (const { letter, numbers: n } of commandsOf(data)) {
    const own = letter !== letter.toUpperCase()
    const p = (i) => (own ? [at[0] + n[i], at[1] + n[i + 1]] : [n[i], n[i + 1]])
    const kind = letter.toUpperCase()
    const turn = (of) => (last && last.of === of ? [2 * at[0] - last.at[0], 2 * at[1] - last.at[1]] : at)
    let next = null
    if (kind === 'M') {
      at = p(0)
      start = at
      line = null
    } else if (kind === 'L' || kind === 'H' || kind === 'V') {
      const to = kind === 'L' ? p(0) : kind === 'H' ? [own ? at[0] + n[0] : n[0], at[1]] : [at[0], own ? at[1] + n[0] : n[0]]
      begin().parts.push([to])
      at = to
    } else if (kind === 'C') {
      const [a, b, end] = [p(0), p(2), p(4)]
      curve(a, b, end)
      next = { of: 'C', at: b }
    } else if (kind === 'S') {
      const [a, b, end] = [turn('C'), p(0), p(2)]
      curve(a, b, end)
      next = { of: 'C', at: b }
    } else if (kind === 'Q' || kind === 'T') {
      const from = at
      const c = kind === 'Q' ? p(0) : turn('Q')
      const end = kind === 'Q' ? p(2) : p(0)
      const third = (q) => [q[0] + (2 / 3) * (c[0] - q[0]), q[1] + (2 / 3) * (c[1] - q[1])]
      curve(third(from), third(end), end)
      next = { of: 'Q', at: c }
    } else if (kind === 'A') {
      const end = p(5)
      for (const [a, b, to] of arcCurves(at, n, end)) curve(a, b, to)
      at = end
    } else {
      if (line) line.closed = true
      at = start
      line = null
    }
    last = next
  }
  return out.filter((one) => one.parts.length)
}

// arcCurves are the cubic curves of an SVG arc.
function arcCurves(from, [rx0, ry0, lean, large, sweep], to) {
  let rx = Math.abs(rx0)
  let ry = Math.abs(ry0)
  if (distance2(from, to) < 1e-12) return []
  if (!rx || !ry) return [[from, to, to]]
  const angle = (lean * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const half = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2]
  const x = cos * half[0] + sin * half[1]
  const y = -sin * half[0] + cos * half[1]
  const grow = Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry))
  if (grow > 1) [rx, ry] = [rx * grow, ry * grow]
  const under = (rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x) / (rx * rx * y * y + ry * ry * x * x)
  const k = Math.sqrt(Math.max(0, under)) * (Boolean(large) === Boolean(sweep) ? -1 : 1)
  const [cx, cy] = [(k * rx * y) / ry, (-k * ry * x) / rx]
  const middle = [cos * cx - sin * cy + (from[0] + to[0]) / 2, sin * cx + cos * cy + (from[1] + to[1]) / 2]
  const a = Math.atan2((y - cy) / ry, (x - cx) / rx)
  let round = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - a
  if (sweep && round < 0) round += Math.PI * 2
  if (!sweep && round > 0) round -= Math.PI * 2
  const count = Math.max(1, Math.ceil(Math.abs(round) / (Math.PI / 2) - 1e-9))
  const step = round / count
  const reach = (4 / 3) * Math.tan(step / 4)
  const place = (u, v) => [cos * rx * u - sin * ry * v + middle[0], sin * rx * u + cos * ry * v + middle[1]]
  return Array.from({ length: count }, (_, i) => {
    const [t, s] = [a + step * i, a + step * (i + 1)]
    return [
      place(Math.cos(t) - reach * Math.sin(t), Math.sin(t) + reach * Math.cos(t)),
      place(Math.cos(s) + reach * Math.sin(s), Math.sin(s) - reach * Math.cos(s)),
      i === count - 1 ? to : place(Math.cos(s), Math.sin(s)),
    ]
  })
}

const distance2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

// linesOf is a path as points, fine enough for its size: [{ points, closed }]. finer draws its curves in more parts.
export function linesOf(data, finer = 1) {
  const curves = curvesOf(data)
  const all = curves.flatMap((one) => [one.start, ...one.parts.flat()])
  const size = Math.max(...[0, 1].map((k) => Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k]))), 0)
  const near = (size * 0.0012) / finer
  return curves.map(({ start, parts, closed }) => {
    const points = [start]
    const flatten = (a, b, c, d, depth) => {
      const off = Math.max(offLine(b, a, d), offLine(c, a, d))
      if (depth > 9 || (off < near && depth > 0)) return points.push(d)
      const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      const [ab, bc, cd] = [m(a, b), m(b, c), m(c, d)]
      const [abc, bcd] = [m(ab, bc), m(bc, cd)]
      const mid = m(abc, bcd)
      flatten(a, ab, abc, mid, depth + 1)
      flatten(mid, bcd, cd, d, depth + 1)
    }
    for (const part of parts) {
      if (part.length === 1) points.push(part[0])
      else flatten(points[points.length - 1], ...part, 0)
    }
    const back = distance2(points[0], points[points.length - 1]) < Math.max(size * 1e-6, 1e-12)
    return { points: tidy(points, size), closed: closed || (back && points.length > 3) }
  })
}

function offLine(p, a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const size = Math.hypot(dx, dy)
  if (size < 1e-15) return distance2(p, a)
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (size * size)
  if (t < 0 || t > 1) return distance2(p, t < 0 ? a : b)
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / size
}

// tidy leaves out points that stand on the one before.
function tidy(points, size) {
  const near = Math.max(size * 1e-6, 1e-12)
  const out = points.filter((p, i) => !i || distance2(p, points[i - 1]) > near)
  if (out.length > 1 && distance2(out[0], out[out.length - 1]) <= near) out.pop()
  return out
}

// ---- outlines ------------------------------------------------------------------------------------------------

// signed is the area of an outline, less than nothing for one that goes clockwise (with y up).
export function signed(loop) {
  let sum = 0
  for (let i = 0; i < loop.length; i++) {
    const [a, b] = [loop[i], loop[(i + 1) % loop.length]]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return sum / 2
}

export function within([x, y], loop) {
  let inside = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [a, b] = [loop[i], loop[j]]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

// nest sorts outlines into shapes with their holes: [[outer, ...holes]]. An outline within another is its hole, one
// within that is a shape again. The outer ones go counter-clockwise and the holes clockwise, so what is solid is
// always to the left.
export function nest(loops) {
  const real = loops.filter((loop) => loop.length > 2 && Math.abs(signed(loop)) > 1e-14)
  const depth = real.map((loop, i) => real.filter((other, j) => j !== i && within(inner(loop), other)))
  const shapes = new Map()
  real.forEach((loop, i) => {
    if (depth[i].length % 2 === 0) shapes.set(loop, [signed(loop) > 0 ? loop : loop.slice().reverse()])
  })
  real.forEach((loop, i) => {
    if (depth[i].length % 2 === 0) return
    const owner = depth[i].filter((other) => shapes.has(other)).sort((a, b) => Math.abs(signed(a)) - Math.abs(signed(b)))[0]
    shapes.get(owner)?.push(signed(loop) < 0 ? loop : loop.slice().reverse())
  })
  return [...shapes.values()]
}

// inner is a point just inside an outline, so that two that share a corner are told apart.
function inner(loop) {
  const left = signed(loop) > 0 ? 1 : -1
  let long = 0
  for (let i = 1; i < loop.length; i++) if (distance2(loop[i], loop[(i + 1) % loop.length]) > distance2(loop[long], loop[(long + 1) % loop.length])) long = i
  const [a, b] = [loop[long], loop[(long + 1) % loop.length]]
  const reach = 1e-4 * left
  return [(a[0] + b[0]) / 2 - (b[1] - a[1]) * reach, (a[1] + b[1]) / 2 + (b[0] - a[0]) * reach]
}

// drawIn is how each point of a shape's outlines moves when its rim is drawn in by `depth`: a list of moves for each
// outline. No rim crosses another: where a part is too thin the move is shorter.
export function drawIn(loops, depth) {
  let into = depth
  for (let i = 0; i < 6; i++) {
    const moves = movesOf(loops, into)
    if (!crossing(loops.map((loop, l) => loop.map((p, k) => [p[0] + moves[l][k][0], p[1] + moves[l][k][1]])))) return moves
    into *= 0.6
  }
  return movesOf(loops, into)
}

// crossing says whether two sides of these outlines cross. With touch it is enough that two outlines meet somewhere.
export function crossing(loops, touch = false) {
  const lines = loops.flatMap((loop, l) =>
    loop.map((a, i) => {
      const b = loop[(i + 1) % loop.length]
      return { a, b, l, i, n: loop.length, low: Math.min(a[0], b[0]), high: Math.max(a[0], b[0]) }
    }),
  )
  lines.sort((p, q) => p.low - q.low)
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  for (let i = 0; i < lines.length; i++) {
    const p = lines[i]
    for (let j = i + 1; j < lines.length && lines[j].low <= p.high; j++) {
      const q = lines[j]
      if (p.l === q.l && (p.i === q.i || (p.i + 1) % p.n === q.i || (q.i + 1) % q.n === p.i)) continue
      if (Math.max(p.a[1], p.b[1]) < Math.min(q.a[1], q.b[1]) || Math.max(q.a[1], q.b[1]) < Math.min(p.a[1], p.b[1])) continue
      const least = touch && p.l !== q.l ? Number.MIN_VALUE : 0
      if (side(p.a, p.b, q.a) * side(p.a, p.b, q.b) < least && side(q.a, q.b, p.a) * side(q.a, q.b, p.b) < least) return true
    }
  }
  return false
}

function movesOf(loops, depth) {
  const lines = loops.flatMap((loop) => loop.map((a, i) => [a, loop[(i + 1) % loop.length]]))
  return loops.map((loop) => {
    const n = loop.length
    const along = loop.map((a, i) => {
      const b = loop[(i + 1) % n]
      const size = distance2(a, b) || 1
      return [(b[0] - a[0]) / size, (b[1] - a[1]) / size]
    })
    // Each corner goes along the middle of its two sides, far enough that both move by one.
    const way = loop.map((_, i) => {
      const [u, v] = [along[(i + n - 1) % n], along[i]]
      const wide = Math.max(1 + u[0] * v[0] + u[1] * v[1], 0.12)
      return [(-u[1] - v[1]) / wide, (u[0] + v[0]) / wide]
    })
    const most = loop.map(() => depth)
    loop.forEach((a, i) => {
      const next = (i + 1) % n
      const shrink = (way[i][0] - way[next][0]) * along[i][0] + (way[i][1] - way[next][1]) * along[i][1]
      if (shrink <= 1e-9) return
      const till = (distance2(a, loop[next]) / shrink) * 0.98
      most[i] = Math.min(most[i], till)
      most[next] = Math.min(most[next], till)
    })
    loop.forEach((p, i) => {
      const hit = nearest(p, way[i], lines)
      most[i] = Math.min(most[i], hit * 0.48)
    })
    return way.map((w, i) => [w[0] * most[i], w[1] * most[i]])
  })
}

// nearest is how far a line from p goes before it meets a side, in lengths of `way`.
function nearest(p, way, lines) {
  let near = Infinity
  for (const [a, b] of lines) {
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
    const cross = way[0] * ey - way[1] * ex
    if (Math.abs(cross) < 1e-15) continue
    const [ax, ay] = [a[0] - p[0], a[1] - p[1]]
    const t = (ax * ey - ay * ex) / cross
    const s = (ax * way[1] - ay * way[0]) / cross
    if (s >= -1e-9 && s <= 1 + 1e-9 && t > 1e-7 && t < near) near = t
  }
  return near
}

// roundOff makes the corners of a line of points round: radius for each, or as much as its sides leave room for.
// keep says which corners stay as they are.
export function roundOff(points, radius, steps = 5, closed = true, keep = () => false) {
  if (!(radius > 0)) return points
  const n = points.length
  return points.flatMap((p, i) => {
    if ((!closed && (i === 0 || i === n - 1)) || keep(p, i)) return [p]
    const [a, b] = [points[(i + n - 1) % n], points[(i + 1) % n]]
    const [ua, ub] = [away(p, a), away(p, b)]
    const [da, db] = [distance2(p, a), distance2(p, b)]
    const angle = Math.acos(clamp(ua[0] * ub[0] + ua[1] * ub[1], -1, 1))
    if (angle > Math.PI - 0.02 || angle < 1e-3 || !da || !db) return [p]
    // A side between two round corners is shared by them.
    const room = (d, j) => ((!closed && (j === 0 || j === n - 1)) || keep(points[j], j) ? d : d / 2)
    const back = Math.min(radius / Math.tan(angle / 2), room(da, (i + n - 1) % n) * 0.999, room(db, (i + 1) % n) * 0.999)
    const r = back * Math.tan(angle / 2)
    const to = Math.hypot(back, r)
    const mid = away([0, 0], [ua[0] + ub[0], ua[1] + ub[1]])
    const centre = [p[0] + mid[0] * to, p[1] + mid[1] * to]
    const first = Math.atan2(p[1] + ua[1] * back - centre[1], p[0] + ua[0] * back - centre[0])
    let round = Math.atan2(p[1] + ub[1] * back - centre[1], p[0] + ub[0] * back - centre[0]) - first
    if (round > Math.PI) round -= Math.PI * 2
    if (round < -Math.PI) round += Math.PI * 2
    return Array.from({ length: steps + 1 }, (_, k) => [centre[0] + Math.cos(first + (round * k) / steps) * r, centre[1] + Math.sin(first + (round * k) / steps) * r])
  })
}

function away(from, to) {
  const size = distance2(from, to) || 1
  return [(to[0] - from[0]) / size, (to[1] - from[1]) / size]
}

// ---- curves --------------------------------------------------------------------------------------------------

// through is a smooth line through points of two or three numbers: `parts` points for each piece between two. What
// else a point carries after its place, such as a radius, goes along.
export function through(points, { closed = false, parts = 8, places = points[0]?.length ?? 3 } = {}) {
  const n = points.length
  if (n < 3 && !closed) return points.map((p) => p.slice())
  const at = (i) => (closed ? points[((i % n) + n) % n] : i < 0 ? ghost(points[0], points[1]) : i >= n ? ghost(points[n - 1], points[n - 2]) : points[i])
  const ghost = (a, b) => a.map((v, k) => 2 * v - b[k])
  const far = (a, b) => Math.sqrt(Math.max(Math.hypot(...a.slice(0, places).map((v, k) => v - b[k])), 1e-9))
  const out = []
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const t1 = far(a, b)
    const t2 = t1 + far(b, c)
    const t3 = t2 + far(c, d)
    for (let step = 0; step < parts; step++) {
      const t = t1 + ((t2 - t1) * step) / parts
      out.push(
        b.map((_, k) => {
          const a1 = (a[k] * (t1 - t) + b[k] * t) / t1
          const a2 = (b[k] * (t2 - t) + c[k] * (t - t1)) / (t2 - t1)
          const a3 = (c[k] * (t3 - t) + d[k] * (t - t2)) / (t3 - t2)
          const b1 = (a1 * (t2 - t) + a2 * t) / t2
          const b2 = (a2 * (t3 - t) + a3 * (t - t1)) / (t3 - t1)
          return (b1 * (t2 - t) + b2 * (t - t1)) / (t2 - t1)
        }),
      )
    }
  }
  if (!closed) out.push(points[n - 1].slice())
  return out
}

export const reach = (points, closed) => points.reduce((sum, p, i) => sum + (i || closed ? distance(p, points[(i + points.length - 1) % points.length]) : 0), 0)
