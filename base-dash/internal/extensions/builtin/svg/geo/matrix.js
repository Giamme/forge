// matrix.js: the transforms of a drawing, [a, b, c, d, e, f] as SVG writes matrix(): a point goes to
// [a x + c y + e, b x + d y + f].
import { number } from './number.js'

export const NONE = [1, 0, 0, 1, 0, 0]

// mul is the transform that does n first, then m.
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

export const determinant = (m) => m[0] * m[3] - m[1] * m[2]

// invert is the transform that takes m back; null when m flattens everything to a line.
export function invert(m) {
  const d = determinant(m)
  if (!Number.isFinite(1 / d)) return null
  const [a, b, c, e] = [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d]
  return [a, b, c, e, -(a * m[4] + c * m[5]), -(b * m[4] + e * m[5])]
}

export const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

export const translate = (x, y) => [1, 0, 0, 1, x, y]
export const scale = (x, y = x, [cx, cy] = [0, 0]) => [x, 0, 0, y, cx - x * cx, cy - y * cy]

export function rotate(degrees, [cx, cy] = [0, 0]) {
  // A quarter turn is one, not nearly one.
  const quarter = ((degrees % 360) + 360) % 360
  const [cos, sin] = quarter % 90 === 0 ? [[1, 0], [0, 1], [-1, 0], [0, -1]][quarter / 90] : [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return [cos, sin, 0 - sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]
}

const TOLERANCE = 1e-9
export const isNone = (m) => m.every((v, i) => Math.abs(v - NONE[i]) < TOLERANCE)

// isEven says that a transform keeps shapes as they are: a move, a turn, a flip, a size, no stretch or slant. How
// much larger it makes them is evenScale.
export const isEven = (m) => {
  const most = Math.max(Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3]), 1e-12)
  return Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9 * most * most && Math.abs(m[0] ** 2 + m[1] ** 2 - m[2] ** 2 - m[3] ** 2) < 1e-9 * most * most
}
export const evenScale = (m) => Math.sqrt(Math.abs(determinant(m)))

// parts take a transform apart: a size, a slant, a turn and a move, in the order they are done.
export function parts(m) {
  const wide = Math.hypot(m[0], m[1])
  const turn = Math.atan2(m[1], m[0])
  const high = wide ? determinant(m) / wide : Math.hypot(m[2], m[3])
  const slant = wide ? (m[0] * m[2] + m[1] * m[3]) / wide : 0
  return { x: m[4], y: m[5], rotate: (turn * 180) / Math.PI, sx: wide, sy: high, skew: high ? (Math.atan2(slant, high) * 180) / Math.PI : 0 }
}

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

// read takes a transform attribute; null when it is no transform.
export function read(text) {
  if (!text?.trim() || text.trim() === 'none') return NONE
  let all = NONE
  let rest = text.trim()
  while (rest) {
    const one = /^([a-zA-Z]+)\s*\(([^)]*)\)[\s,]*/.exec(rest)
    if (!one) return null
    const v = (one[2].match(NUMBER) ?? []).map(Number)
    const turn = (degrees) => Math.tan((degrees * Math.PI) / 180)
    let m
    if (one[1] === 'matrix' && v.length === 6) m = v
    else if (one[1] === 'translate' && v.length) m = translate(v[0], v[1] ?? 0)
    else if (one[1] === 'scale' && v.length) m = scale(v[0], v[1] ?? v[0])
    else if (one[1] === 'rotate' && v.length) m = rotate(v[0], v.length > 2 ? [v[1], v[2]] : [0, 0])
    else if (one[1] === 'skewX' && v.length) m = [1, 0, turn(v[0]), 1, 0, 0]
    else if (one[1] === 'skewY' && v.length) m = [1, turn(v[0]), 0, 1, 0, 0]
    else return null
    all = mul(all, m)
    rest = rest.slice(one[0].length)
  }
  return all
}

// write is the shortest attribute that says a transform; '' for none. reach is how far from 0 there is something in what
// it is said of: that much further off, a size or a turn takes more decimals to leave it where it is.
export function write(m, digits = 3, reach = 0) {
  if (isNone(m)) return ''
  const n = (v) => number(v, digits)
  const [a, b, c, d, e, f] = m
  // What stretches counts for the far end of a drawing: as many decimals as leave that where it is.
  const most = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d))
  const more = (far) => (far > 0 ? Math.ceil(Math.log10(far)) + digits - 1 : 0)
  const s = (v) => number(v, Math.min(9, Math.max(0, Math.ceil(Math.log10(5000 / most)), more(reach))))
  const move = n(e) !== '0' || n(f) !== '0' ? `translate(${n(e)}${n(f) === '0' ? '' : ` ${n(f)}`})` : ''
  if (Math.abs(b) < TOLERANCE && Math.abs(c) < TOLERANCE) {
    const size = Math.abs(a - 1) < TOLERANCE && Math.abs(d - 1) < TOLERANCE ? '' : `scale(${s(a)}${s(a) === s(d) ? '' : ` ${s(d)}`})`
    return [move, size].filter(Boolean).join(' ')
  }
  if (Math.abs(a - d) < TOLERANCE && Math.abs(b + c) < TOLERANCE && Math.abs(determinant(m) - 1) < 1e-7) {
    // A turn, about a point when it moves too.
    const angle = (Math.atan2(b, a) * 180) / Math.PI
    const degrees = (far) => number(angle, Math.min(9, Math.max(2, more((far * Math.PI) / 180))))
    if (!move) return `rotate(${degrees(reach)})`
    const k = 2 - 2 * a
    const [cx, cy] = [(e * (1 - a) - f * b) / k, (f * (1 - a) + e * b) / k]
    return `rotate(${degrees(Math.hypot(cx, cy) + reach)} ${n(cx)} ${n(cy)})`
  }
  return `matrix(${[a, b, c, d].map(s).join(' ')} ${n(e)} ${n(f)})`
}
