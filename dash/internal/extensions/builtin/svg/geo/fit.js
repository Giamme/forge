// fit.js: smooth curves through points: what a hand drew, or the edge of a shape in a picture. The way of Philip
// Schneider (Graphics Gems, 1990): one cubic for all the points, and where it is too far off, two.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const times = (a, k) => [a[0] * k, a[1] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const long = (a) => Math.hypot(a[0], a[1])
const unit = (a) => {
  const n = long(a)
  return n ? [a[0] / n, a[1] / n] : [0, 0]
}

const at = (c, t) => {
  const s = 1 - t
  const [a, b, d, e] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
  return [a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0], a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1]]
}

// along says how far along its line each point is, 0 to 1.
function along(points, from, to) {
  const u = [0]
  for (let i = from + 1; i <= to; i++) u.push(u.at(-1) + long(sub(points[i], points[i - 1])))
  const all = u.at(-1) || 1
  return u.map((v) => v / all)
}

// best is the cubic nearest to the points, its ends' directions given.
function best(points, from, to, u, t1, t2) {
  const [p0, p3] = [points[from], points[to]]
  let [c00, c01, c11, x0, x1] = [0, 0, 0, 0, 0]
  for (let i = 0; i < u.length; i++) {
    const [t, s] = [u[i], 1 - u[i]]
    const [b0, b1, b2, b3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
    const [a1, a2] = [times(t1, b1), times(t2, b2)]
    c00 += dot(a1, a1)
    c01 += dot(a1, a2)
    c11 += dot(a2, a2)
    const off = sub(points[from + i], add(times(p0, b0 + b1), times(p3, b2 + b3)))
    x0 += dot(a1, off)
    x1 += dot(a2, off)
  }
  const d = c00 * c11 - c01 * c01
  const chord = long(sub(p3, p0))
  let [l, r] = d ? [(x0 * c11 - x1 * c01) / d, (c00 * x1 - c01 * x0) / d] : [0, 0]
  // Handles that go nowhere or the wrong way, or far past the curve: a third of the way, as a hand would.
  const least = 1e-6 * chord
  if (!(l > least) || !(r > least) || l > 4 * chord + 1e-9 || r > 4 * chord + 1e-9) l = r = chord / 3
  return [p0, add(p0, times(t1, l)), add(p3, times(t2, r)), p3]
}

// nearer moves each point's place on the curve to the nearest one (a step of Newton's way).
function nearer(c, points, from, u) {
  const d1 = [0, 1, 2].map((i) => times(sub(c[i + 1], c[i]), 3))
  const d2 = [0, 1].map((i) => times(sub(d1[i + 1], d1[i]), 2))
  return u.map((t, i) => {
    const s = 1 - t
    const p = sub(at(c, t), points[from + i])
    const v = add(add(times(d1[0], s * s), times(d1[1], 2 * s * t)), times(d1[2], t * t))
    const a = add(times(d2[0], s), times(d2[1], t))
    const under = dot(v, v) + dot(p, a)
    return under ? Math.min(1, Math.max(0, t - dot(p, v) / under)) : t
  })
}

function worst(points, from, to, c, u) {
  let [most, where] = [0, Math.floor((from + to) / 2)]
  for (let i = 1; i < u.length - 1; i++) {
    const d = sub(at(c, u[i]), points[from + i])
    const far = d[0] * d[0] + d[1] * d[1]
    if (far >= most) [most, where] = [far, from + i]
  }
  return [most, where]
}

// cubic fits one curve to points whose ends' directions are known: {c, most, all}: its four points, and how far off it is
// at most and altogether (squares, each times its count).
export function cubic(points, t1, t2, count = null, rounds = 6) {
  const to = points.length - 1
  let u = along(points, 0, to)
  let found = null
  for (let i = 0; i <= rounds; i++) {
    const c = best(points, 0, to, u, t1, t2)
    let [most, all] = [0, 0]
    for (let k = 1; k < to; k++) {
      const d = sub(at(c, u[k]), points[k])
      const far = d[0] * d[0] + d[1] * d[1]
      most = Math.max(most, far)
      all += far * (count ? count[k] : 1)
    }
    if (found && all > found.all * 0.995) return all < found.all ? { c, most: Math.sqrt(most), all } : found
    found = { c, most: Math.sqrt(most), all }
    u = nearer(c, points, 0, u)
  }
  return found
}

// way is the direction the points take from an end, over a few of them, so that one that is off does not decide.
function way(points, i, step, most, reach) {
  let sum = [0, 0]
  for (let k = 1; k <= reach && i + k * step >= most[0] && i + k * step <= most[1]; k++) sum = add(sum, times(unit(sub(points[i + k * step], points[i])), 1 / k))
  return unit(sum)
}

// smooth fits curves to points, none further off than error: the curves as [p1, p2, p] after the first point. first
// and last are the directions at the ends, when something decides them.
export function smooth(points, error, { first, last, reach = 3 } = {}) {
  const line = points.filter((p, i) => !i || long(sub(p, points[i - 1])) > 1e-9)
  if (line.length < 2) return []
  const out = []
  const most = error * error
  const fit = (from, to, t1, t2) => {
    if (to - from === 1) {
      const d = long(sub(line[to], line[from])) / 3
      out.push([add(line[from], times(t1, d)), add(line[to], times(t2, d)), line[to]])
      return
    }
    let u = along(line, from, to)
    let c = best(line, from, to, u, t1, t2)
    let [off, where] = worst(line, from, to, c, u)
    for (let i = 0; i < 12 && off > most && off < most * 64; i++) {
      u = nearer(c, line, from, u)
      c = best(line, from, to, u, t1, t2)
      const [now, there] = worst(line, from, to, c, u)
      if (now > off * 0.98) {
        ;[off, where] = now < off ? [now, there] : [off, where]
        break
      }
      ;[off, where] = [now, there]
    }
    if (off <= most) {
      out.push([c[1], c[2], c[3]])
      return
    }
    where = Math.min(to - 1, Math.max(from + 1, where))
    const middle = unit(sub(way(line, where, -1, [from, to], reach), way(line, where, 1, [from, to], reach)))
    const turn = long(middle) ? middle : unit(sub(line[where - 1], line[where + 1]))
    fit(from, where, t1, turn)
    fit(where, to, times(turn, -1), t2)
  }
  const n = line.length - 1
  fit(0, n, first ?? way(line, 0, 1, [0, n], reach), last ?? way(line, n, -1, [0, n], reach))
  return out
}

// thin leaves out the points of a line that say nothing: none that is left out is further from what stays than
// tolerance (Douglas and Peucker).
export function thin(points, tolerance) {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const todo = [[0, points.length - 1]]
  while (todo.length) {
    const [from, to] = todo.pop()
    const [a, b] = [points[from], points[to]]
    const d = sub(b, a)
    const n = long(d)
    let [most, where] = [tolerance, -1]
    for (let i = from + 1; i < to; i++) {
      const p = sub(points[i], a)
      const k = n ? Math.min(1, Math.max(0, dot(p, d) / (n * n))) : 0
      const off = long(sub(p, times(d, k)))
      if (off > most) [most, where] = [off, i]
    }
    if (where >= 0) {
      keep[where] = 1
      todo.push([from, where], [where, to])
    }
  }
  return points.filter((_, i) => keep[i])
}
