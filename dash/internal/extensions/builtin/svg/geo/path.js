// path.js: the d of a path. read takes it apart to commands in absolute coordinates: ['M', x, y], ['L', x, y],
// ['C', x1, y1, x2, y2, x, y], ['Q', x1, y1, x, y], ['A', rx, ry, turn, large, sweep, x, y] and ['Z']; H, V, S and T are
// made plain. write puts them together again, as short as it can. runs and join are the same path as points with
// their handles, for a hand that moves them.
import { apply, isEven, evenScale, determinant } from './matrix.js'
import { number } from './number.js'

const COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
const PART = /([MLHVCSQTAZmlhvcsqtaz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/gy

// read takes a d apart. What cannot be read ends the path there, as a browser draws it; whole says that all was, and to
// where the last command ends that was.
export function read(d) {
  const text = String(d ?? '')
  const out = []
  let [at, to, whole] = [0, 0, true]
  let [letter, x, y, sx, sy] = ['', 0, 0, 0, 0]
  let last = null // the last curve's second handle, for S and T
  const blank = () => {
    while (at < text.length && /[\s,]/.test(text[at])) at++
  }
  const next = (flag) => {
    blank()
    if (flag) {
      const c = text[at]
      if (c !== '0' && c !== '1') return NaN
      at++
      return Number(c)
    }
    PART.lastIndex = at
    const found = PART.exec(text)
    if (!found || found[2] === undefined) return NaN
    at = PART.lastIndex
    return Number(found[2])
  }
  for (;;) {
    blank()
    if (at >= text.length) break
    const c = text[at]
    if (/[a-zA-Z]/.test(c)) {
      if (!(c.toUpperCase() in COUNT) || (!out.length && c.toUpperCase() !== 'M')) {
        whole = false
        break
      }
      letter = c
      at++
    } else if (!letter || letter === 'Z' || letter === 'z') {
      whole = false
      break
    }
    const kind = letter.toUpperCase()
    const own = letter !== kind
    const v = []
    for (let i = 0; i < COUNT[kind]; i++) v.push(next(kind === 'A' && (i === 3 || i === 4)))
    if (v.some(Number.isNaN)) {
      whole = false
      break
    }
    const [ox, oy] = own ? [x, y] : [0, 0]
    let curve = null
    if (kind === 'M') {
      ;[x, y] = [v[0] + ox, v[1] + oy]
      ;[sx, sy] = [x, y]
      out.push(['M', x, y])
      letter = own ? 'l' : 'L'
    } else if (kind === 'Z') {
      out.push(['Z'])
      ;[x, y] = [sx, sy]
    } else if (kind === 'H' || kind === 'V' || kind === 'L') {
      if (kind !== 'V') x = v[0] + ox
      if (kind !== 'H') y = v[kind === 'V' ? 0 : 1] + oy
      out.push(['L', x, y])
    } else if (kind === 'A') {
      const to = [v[5] + ox, v[6] + oy]
      const [rx, ry] = [Math.abs(v[0]), Math.abs(v[1])]
      if (to[0] !== x || to[1] !== y) out.push(rx && ry ? ['A', rx, ry, v[2], v[3], v[4], ...to] : ['L', ...to])
      ;[x, y] = to
    } else {
      const p = v.map((n, i) => n + (i % 2 ? oy : ox))
      const mirrored = (of) => (last?.kind === of ? [2 * x - last.x, 2 * y - last.y] : [x, y])
      if (kind === 'S') p.unshift(...mirrored('C'))
      if (kind === 'T') p.unshift(...mirrored('Q'))
      const cubic = kind === 'C' || kind === 'S'
      out.push([cubic ? 'C' : 'Q', ...p])
      curve = cubic ? { kind: 'C', x: p[2], y: p[3] } : { kind: 'Q', x: p[0], y: p[1] }
      ;[x, y] = p.slice(-2)
    }
    last = curve
    to = at
  }
  return Object.assign(out, { whole, to })
}

// each walks a path with the point every command starts from: fn(command, from, start of its part, index).
export function each(commands, fn) {
  let [at, start] = [
    [0, 0],
    [0, 0],
  ]
  commands.forEach((c, i) => {
    fn(c, at, start, i)
    if (c[0] === 'Z') at = start
    else at = c.slice(-2)
    if (c[0] === 'M') start = at
  })
}

// ---- writing

// write puts commands together as short as it can: relative or absolute, H, V, S and T where they do, and no
// separator that is not needed. Each point is rounded where it is, so errors do not add up.
export function write(commands, digits = 3) {
  const step = 10 ** digits
  const round = (v) => Math.round(v * step) / step
  const text = []
  let point = false // whether the last number has one: another that begins with a point needs nothing before it
  let [letter, x, y, sx, sy] = ['', 0, 0, 0, 0]
  let last = null
  let [exact, start] = [[0, 0], [0, 0]] // where the pen is and where it began, before rounding
  const put = (c, values, flags) => {
    // After an M, more points are lines.
    const same = c === letter && c !== 'M' && c !== 'm' ? true : (letter === 'M' && c === 'L') || (letter === 'm' && c === 'l')
    let one = same ? '' : c
    let before = same
    let dotted = same && point
    values.forEach((v, i) => {
      const n = flags && (i % 7 === 3 || i % 7 === 4) ? String(v) : number(v, flags && i % 7 < 2 ? digits + 3 : digits)
      const flag = flags && (i % 7 === 4 || i % 7 === 5) // nothing needs to stand after a flag
      if (before && !flag && n[0] !== '-' && !(n[0] === '.' && dotted)) one += ' '
      one += n
      before = true
      dotted = n.includes('.')
    })
    return { one, dotted }
  }
  const choose = (kind, absolute, flags) => {
    const down = (i) => kind === 'V' || (kind !== 'H' && (kind === 'A' ? i === 6 : i % 2 === 1))
    const relative = absolute.map((v, i) => (kind === 'A' && i < 5 ? v : round(v - (down(i) ? y : x))))
    const [a, r] = [put(kind, absolute, flags), put(kind.toLowerCase(), relative, flags)]
    // Of two as long the relative one: when the path is moved, it stays as it is.
    const own = r.one.length <= a.one.length && letter !== ''
    const { one, dotted } = own ? r : a
    text.push(one)
    point = dotted
    letter = own ? kind.toLowerCase() : kind
  }
  for (const c of commands) {
    if (c[0] === 'Z') {
      if (letter.toUpperCase() !== 'Z') text.push('z')
      letter = 'z'
      ;[x, y] = [sx, sy]
      exact = start
      last = null
      continue
    }
    if (c[0] === 'A') {
      for (const v of arcsIn(exact, c, [x, y], digits)) {
        choose('A', v, true)
        ;[x, y] = v.slice(-2)
      }
      ;[last, exact] = [null, c.slice(-2)]
      continue
    }
    const v = c.slice(1).map(round)
    const [tx, ty] = v.slice(-2)
    let curve = null
    if (c[0] === 'M') {
      choose('M', v)
      ;[sx, sy, start] = [tx, ty, c.slice(1)]
    } else if (c[0] === 'L') {
      if (ty === y && tx !== x) choose('H', [tx])
      else if (tx === x) choose('V', [ty])
      else choose('L', v)
    } else if (c[0] === 'C') {
      const [mx, my] = last?.kind === 'C' ? [round(2 * x - last.x), round(2 * y - last.y)] : [x, y]
      if (v[0] === mx && v[1] === my) choose('S', v.slice(2))
      else choose('C', v)
      curve = { kind: 'C', x: v[2], y: v[3] }
    } else {
      const [mx, my] = last?.kind === 'Q' ? [round(2 * x - last.x), round(2 * y - last.y)] : [x, y]
      if (v[0] === mx && v[1] === my && last?.kind === 'Q') choose('T', v.slice(2))
      else choose('Q', v)
      curve = { kind: 'Q', x: v[0], y: v[1] }
    }
    ;[x, y, last, exact] = [tx, ty, curve, c.slice(-2)]
  }
  return text.join('')
}

// arcsIn are the numbers of an arc, rounded. A little on the radius of nearly half a circle moves the whole of it, so it
// takes the radius that leaves it where it was, with a few more decimals where it needs them; and nearly a whole circle,
// which hangs on the last decimal of where it ends, is written as two halves.
function arcsIn(exact, c, from, digits) {
  const step = 10 ** digits
  const round = (v, k = step) => Math.round(v * k) / k
  const end = c.slice(6).map((v) => round(v))
  const [turn, large, sweep] = [round(c[3]), c[4], c[5]]
  if (!(c[1] > 0 && c[2] > 0)) return [[round(c[1]), round(c[2]), turn, large, sweep, ...end]]
  const top = halfway(exact, c)
  if (large && Math.hypot(c[6] - exact[0], c[7] - exact[1]) * 8 < Math.min(c[1], c[2])) {
    const half = [c[1], c[2], c[3], 0, sweep]
    const first = arcsIn(exact, ['A', ...half, ...top], from, digits)
    return [...first, ...arcsIn(top, ['A', ...half, ...c.slice(6)], first.at(-1).slice(-2), digits)]
  }
  const off = (arc) => {
    const [x, y] = halfway(from, ['A', ...arc])
    return Math.hypot(x - top[0], y - top[1])
  }
  const same = through(from, ['A', ...c.slice(1, 6), ...end], top)
  let [best, least] = [null, Infinity]
  for (const [one, k] of [[c, step], [same, step], [same, step * 10], [same, step * 100], [same, step * 1000]]) {
    const arc = [round(one[1], k), round(one[2], k), turn, one[4], sweep, ...end]
    const by = arc[0] > 0 && arc[1] > 0 ? off(arc) : Infinity
    if (!best || by < least) [best, least] = [arc, by]
    if (least <= 1.2 / step) break
  }
  return [best]
}

// through is an arc between other ends, near those it had, so big that it goes through the same middle.
export function through(from, arc, middle = halfway(from, arc)) {
  const [, rx, ry, turn, , sweep, ...end] = arc
  // Turned upright and drawn round, its middle is a circle's.
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
  const plain = ([x, y]) => [cos * x + sin * y, ((cos * y - sin * x) * rx) / ry]
  const [a, b, m] = [from, end, middle].map(plain)
  const [half, high] = [Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2)]
  if (!high) return arc
  const radius = (high * high + half * half) / (2 * high)
  return ['A', radius, (radius * ry) / rx, turn, high > half ? 1 : 0, sweep, ...end]
}

// shift moves a path as it is written: only the numbers that say where it is change, the rest stays to the letter.
export function shift(d, dx, dy, digits = 3) {
  const token = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
  const flag = /[01]/g
  let [out, at, letter, n, first] = ['', 0, '', 0, true]
  let before = '' // the number that stands right before, as it is now
  for (;;) {
    const kind = letter.toUpperCase()
    const flags = kind === 'A' && (n % 7 === 3 || n % 7 === 4)
    const next = flags ? flag : token
    next.lastIndex = at
    const found = next.exec(d)
    if (!found) return out + d.slice(at)
    const gap = d.slice(at, found.index)
    at = next.lastIndex
    if (/^[a-z]$/i.test(found[0]) && !flags) {
      ;[letter, n, before] = [found[0], 0, '']
      out += gap + letter
      continue
    }
    // Which of its numbers are across and which down; what a small letter says is counted from where the path is.
    const start = first && kind === 'M' && n < 2
    const i = kind === 'A' ? (n % 7) - 5 : n
    const by = (letter !== kind && !start) || i < 0 || kind === 'Z' ? 0 : kind === 'V' || (kind !== 'H' && i % 2) ? dy : dx
    const text = by ? number(Number(found[0]) + by, digits) : found[0]
    const joined = before && !gap && /^[\d.]/.test(text) && !(text[0] === '.' && before.includes('.'))
    out += gap + (joined && !flags && before.length ? ' ' : '') + text
    before = kind === 'A' && (n % 7 === 3 || n % 7 === 4) ? '' : text
    n++
    if (n === 2 && kind === 'M') first = false
  }
}

// ---- curves

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const TAU = Math.PI * 2

// arcOf is an arc as an ellipse and the way round on it: place(cos, sin) is a point on it, from the angle it starts at
// and round how far it goes.
function arcOf([x1, y1], [, rx, ry, turn, large, sweep, x2, y2]) {
  const phi = (turn * Math.PI) / 180
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)]
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2]
  const [px, py] = [cos * dx + sin * dy, cos * dy - sin * dx]
  const over = (px / rx) ** 2 + (py / ry) ** 2
  if (over > 1) [rx, ry] = [rx * Math.sqrt(over), ry * Math.sqrt(over)]
  const under = Math.max(0, (rx * ry) ** 2 - (rx * py) ** 2 - (ry * px) ** 2) / ((rx * py) ** 2 + (ry * px) ** 2 || 1)
  const k = (large === sweep ? -1 : 1) * Math.sqrt(under)
  const [cx, cy] = [(k * rx * py) / ry, (-k * ry * px) / rx]
  const from = Math.atan2((py - cy) / ry, (px - cx) / rx)
  let round = Math.atan2((-py - cy) / ry, (-px - cx) / rx) - from
  if (sweep && round < 0) round += TAU
  if (!sweep && round > 0) round -= TAU
  const [mx, my] = [cos * cx - sin * cy + (x1 + x2) / 2, sin * cx + cos * cy + (y1 + y2) / 2]
  return { from, round, place: (u, v) => [cos * rx * u - sin * ry * v + mx, sin * rx * u + cos * ry * v + my] }
}

// halfway is the point in the middle of an arc.
export function halfway(at, arc) {
  if (!(arc[1] > 0 && arc[2] > 0)) return lerp(at, arc.slice(6), 0.5)
  const { from, round, place } = arcOf(at, arc)
  return place(Math.cos(from + round / 2), Math.sin(from + round / 2))
}

// arcParts are the cubic curves of an arc, each [x1, y1, x2, y2, x, y]: at most a quarter turn each.
export function arcParts(at, arc) {
  const { from, round, place } = arcOf(at, arc)
  const many = Math.max(1, Math.ceil(Math.abs(round) / (Math.PI / 2) - 1e-9))
  const one = round / many
  const h = (4 / 3) * Math.tan(one / 4)
  return Array.from({ length: many }, (_, i) => {
    const [a, b] = [from + one * i, from + one * (i + 1)]
    const end = i === many - 1 ? arc.slice(6) : place(Math.cos(b), Math.sin(b))
    return [...place(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), ...place(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)), ...end]
  })
}

// curvesOf are the cubic curves of an arc or of a quadratic one, each [x1, y1, x2, y2, x, y].
const curvesOf = (from, c) => (c[0] === 'A' ? arcParts(from, c) : [[...lerp(from, c.slice(1, 3), 2 / 3), ...lerp(c.slice(3), c.slice(1, 3), 2 / 3), ...c.slice(3)]])

// curves is a path of lines and cubic curves only.
export function curves(commands) {
  const out = []
  each(commands, (c, from) => {
    if (/[AQ]/.test(c[0])) for (const part of curvesOf(from, c)) out.push(['C', ...part])
    else out.push(c)
  })
  return out
}

// transform moves a path by a matrix. An arc stays one where nothing is stretched.
export function transform(commands, m) {
  const even = isEven(m)
  const flips = determinant(m) < 0
  const turn = (Math.atan2(m[1], m[0]) * 180) / Math.PI
  return (even ? commands : curves(commands)).map((c) => {
    if (c[0] === 'Z') return c
    if (c[0] === 'A') {
      const k = evenScale(m)
      const angle = flips ? turn - c[3] : c[3] + turn
      return ['A', c[1] * k, c[2] * k, c[1] === c[2] ? 0 : ((angle % 180) + 180) % 180, c[4], flips ? 1 - c[5] : c[5], ...apply(m, c.slice(6))]
    }
    const out = [c[0]]
    for (let i = 1; i < c.length; i += 2) out.push(...apply(m, [c[i], c[i + 1]]))
    return out
  })
}

// ---- measures

const cubicAt = (a, b, c, d, t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d

function turnsOf(a, b, c, d) {
  const [i, j, k] = [-a + 3 * b - 3 * c + d, 2 * (a - 2 * b + c), b - a]
  if (Math.abs(i) < 1e-12) return Math.abs(j) < 1e-12 ? [] : [-k / j]
  const under = j * j - 4 * i * k
  if (under < 0) return []
  const r = Math.sqrt(under)
  return [(-j + r) / (2 * i), (-j - r) / (2 * i)]
}

// box is the smallest upright box around a path: {x, y, width, height}; null for a path with no point. The point an
// M leaves alone counts for nothing, as in a drawing.
export function box(commands) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  const add = ([x, y]) => {
    ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)]
  }
  each(curves(commands), (c, from) => {
    if (c[0] === 'M' || c[0] === 'Z') return
    add(from)
    add(c.slice(-2))
    if (c[0] !== 'C') return
    for (const axis of [0, 1]) {
      const v = [from[axis], c[1 + axis], c[3 + axis], c[5 + axis]]
      for (const t of turnsOf(...v)) {
        if (t <= 0 || t >= 1) continue
        add([0, 1].map((k) => cubicAt(from[k], c[1 + k], c[3 + k], c[5 + k], t)))
      }
    }
  })
  return left <= right ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

// split cuts a cubic curve in two at t: [first, second], each [p1, p2, p] after its start.
export function split(p0, p1, p2, p3, t) {
  const [a, b, c] = [lerp(p0, p1, t), lerp(p1, p2, t), lerp(p2, p3, t)]
  const [d, e] = [lerp(a, b, t), lerp(b, c, t)]
  const f = lerp(d, e, t)
  return [
    [a, d, f],
    [e, c, p3],
  ]
}

// hasInside says that a path encloses something: not when each of its parts is one straight line.
export function hasInside(commands) {
  let lines = 0
  return commands.some(([c]) => {
    if (c === 'M') lines = 0
    return c === 'L' ? ++lines > 1 : c !== 'M' && c !== 'Z'
  })
}

// flat is a path as lines of points, one list for each of its parts, each no further from the curve than tolerance.
// A closed one ends where it began.
export function flat(commands, tolerance = 0.1) {
  const parts = []
  let one = null
  each(curves(commands), (c, from, start) => {
    if (c[0] === 'M') parts.push((one = [c.slice(1)]))
    else if (!one) return
    else if (c[0] === 'Z') {
      if (from[0] !== start[0] || from[1] !== start[1]) one.push([...start])
      one.closed = true
    } else if (c[0] === 'L') one.push(c.slice(1))
    else {
      const [b, d, e] = [c.slice(1, 3), c.slice(3, 5), c.slice(5)]
      // How far the curve can be from its chord says how many steps it needs.
      const bend = Math.max(Math.hypot(from[0] - 2 * b[0] + d[0], from[1] - 2 * b[1] + d[1]), Math.hypot(b[0] - 2 * d[0] + e[0], b[1] - 2 * d[1] + e[1]))
      const steps = Math.min(200, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance))))
      for (let i = 1; i < steps; i++) one.push([0, 1].map((k) => cubicAt(from[k], b[k], d[k], e[k], i / steps)))
      one.push(e)
    }
  })
  return parts
}

// measure is how long a path is.
export const measure = (commands, tolerance = 0.01) => flat(commands, tolerance).reduce((sum, part) => sum + part.reduce((all, p, i) => all + (i ? Math.hypot(p[0] - part[i - 1][0], p[1] - part[i - 1][1]) : 0), 0), 0)

// near finds the place on a path nearest to a point: {part, at, t, point, away}, at the index of the command in its list.
export function near(commands, [x, y]) {
  let best = null
  const look = (at, t, point) => {
    const away = Math.hypot(point[0] - x, point[1] - y)
    if (!best || away < best.away) best = { at, t, point, away }
  }
  each(commands, (c, from, start, at) => {
    if (c[0] === 'M') return
    const to = c[0] === 'Z' ? start : c.slice(-2)
    if (c[0] === 'C') {
      const point = (t) => [0, 1].map((k) => cubicAt(from[k], c[1 + k], c[3 + k], c[5 + k], t))
      let [t, step] = [0, 1 / 24]
      let away = Infinity
      for (let i = 0; i <= 24; i++) {
        const p = point(i / 24)
        const d = Math.hypot(p[0] - x, p[1] - y)
        if (d < away) [t, away] = [i / 24, d]
      }
      for (; step > 1e-4; step /= 2) {
        for (const other of [t - step, t + step]) {
          if (other < 0 || other > 1) continue
          const p = point(other)
          const d = Math.hypot(p[0] - x, p[1] - y)
          if (d < away) [t, away] = [other, d]
        }
      }
      look(at, t, point(t))
    } else {
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
      const long = dx * dx + dy * dy
      const t = long ? Math.min(1, Math.max(0, ((x - from[0]) * dx + (y - from[1]) * dy) / long)) : 0
      look(at, t, [from[0] + dx * t, from[1] + dy * t])
    }
  })
  return best
}

// area is what the parts of a path enclose, each with its sign: positive for one that goes clockwise on the screen.
export const areas = (commands, tolerance = 0.05) => flat(commands, tolerance).map((part) => part.reduce((sum, [x, y], i) => sum + (x * part[(i + 1) % part.length][1] - part[(i + 1) % part.length][0] * y), 0) / 2)

// within says that a point lies inside a closed line of points.
export function within(points, [x, y]) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [[ax, ay], [bx, by]] = [points[i], points[j]]
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
  }
  return inside
}

// ---- points with handles

// runs is a path as a hand edits it: [{closed, points: [{x, y, in, out}]}], in and out the handles, [x, y] or null
// for a straight side. The points that an arc goes through know it (was), so that join writes it as an arc again when
// nobody bent it.
export function runs(commands) {
  const all = []
  let run = null
  const same = (a, b) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6
  each(commands, (c, from) => {
    if (c[0] === 'M') all.push((run = { closed: false, points: [{ x: c[1], y: c[2], in: null, out: null }] }))
    else if (c[0] === 'Z') {
      if (!run) return
      run.closed = true
      // A path often comes back to its start before it closes: that is one point.
      const [first, last] = [run.points[0], run.points.at(-1)]
      if (run.points.length > 2 && same(first, last)) {
        first.in = last.in
        if (last.was) first.was = last.was
        run.points.pop()
      }
      run = null
    } else {
      if (!run) all.push((run = { closed: false, points: [{ x: from[0], y: from[1], in: null, out: null }] }))
      const sides = c[0] === 'L' ? [c.slice(1)] : c[0] === 'C' ? [c.slice(1)] : curvesOf(from, c)
      for (const [i, side] of sides.entries()) {
        const [x, y] = side.slice(-2)
        const point = { x, y, in: null, out: null }
        if (side.length > 2) {
          const before = run.points.at(-1)
          if (Math.hypot(side[0] - before.x, side[1] - before.y) > 1e-9) before.out = [side[0], side[1]]
          if (Math.hypot(side[2] - x, side[3] - y) > 1e-9) point.in = [side[2], side[3]]
        }
        if (/[AQ]/.test(c[0])) point.was = { c, from, sides, i }
        run.points.push(point)
      }
    }
  })
  return all.filter((one) => one.points.length > 1 || one.closed)
}

// join writes runs back as commands; plain, with a command for each side, also where an arc has several.
export function join(all, { plain = false } = {}) {
  const out = []
  for (const { closed, points } of all) {
    const n = points.length
    if (!n) continue
    out.push(['M', points[0].x, points[0].y])
    const sides = closed && n > 1 ? n : n - 1
    for (let i = 0; i < sides; i++) {
      const same = plain ? null : asItWas(points, i, sides)
      if (same) {
        out.push(same)
        i += points[(i + 1) % n].was.sides.length - 1
        continue
      }
      const [a, b] = [points[i], points[(i + 1) % n]]
      if (a.out || b.in) out.push(['C', ...(a.out ?? [a.x, a.y]), ...(b.in ?? [b.x, b.y]), b.x, b.y])
      else if (i < n - 1) out.push(['L', b.x, b.y])
    }
    if (closed) out.push(['Z'])
  }
  return out
}

// asItWas is the arc or the quadratic curve that starts at a point, when all of its points are where it had them, or
// were moved as one.
function asItWas(points, i, sides) {
  const n = points.length
  const { was } = points[(i + 1) % n]
  if (!was || was.i || i + was.sides.length > sides) return null
  const [dx, dy] = [points[i].x - was.from[0], points[i].y - was.from[1]]
  const at = (p, x, y) => Math.abs(p[0] - x - dx) < 1e-7 && Math.abs(p[1] - y - dy) < 1e-7
  const whole = was.sides.every((side, k) => {
    const [a, b] = [points[(i + k) % n], points[(i + k + 1) % n]]
    return b.was?.c === was.c && b.was.i === k && at(a.out ?? [a.x, a.y], side[0], side[1]) && at(b.in ?? [b.x, b.y], side[2], side[3]) && at([b.x, b.y], side[4], side[5])
  })
  if (!whole) return null
  const { c } = was
  return c[0] === 'A' ? [...c.slice(0, 6), c[6] + dx, c[7] + dy] : c.map((v, k) => (k ? v + (k % 2 ? dx : dy) : v))
}

// partsOf cuts commands into the paths they hold, one for each M.
export function partsOf(commands) {
  const parts = []
  each(commands, (c, from) => {
    if (c[0] === 'M') parts.push([c])
    else if (!parts.length || parts.at(-1).at(-1)[0] === 'Z') parts.push([['M', ...from], c])
    else parts.at(-1).push(c)
  })
  return parts.filter((part) => part.length > 1)
}

// backwards turns the way each part of a path goes.
export function backwards(commands) {
  return join(
    runs(commands).map(({ closed, points }) => {
      const turned = points.map((p) => ({ x: p.x, y: p.y, in: p.out, out: p.in })).reverse()
      // A closed one keeps where it starts.
      return { closed, points: closed ? [turned.at(-1), ...turned.slice(0, -1)] : turned }
    }),
  )
}
