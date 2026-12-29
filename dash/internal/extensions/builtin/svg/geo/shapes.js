// shapes.js: the elements that are shapes, as paths: a rectangle, a circle, an ellipse, a line, a polyline and a
// polygon; and the regular ones that a person draws, polygons and stars.
import { length } from './number.js'
import { read } from './path.js'

export const SHAPES = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']

// pointsOf reads a points attribute: [[x, y], ...].
export function pointsOf(text) {
  const v = (String(text ?? '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
  const out = []
  for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]])
  return out
}

// ellipse is one as four arcs' worth of path, from its right end, clockwise.
export const ellipse = (cx, cy, rx, ry) => [['M', cx + rx, cy], ['A', rx, ry, 0, 0, 1, cx, cy + ry], ['A', rx, ry, 0, 0, 1, cx - rx, cy], ['A', rx, ry, 0, 0, 1, cx, cy - ry], ['A', rx, ry, 0, 0, 1, cx + rx, cy], ['Z']]

export function rect(x, y, width, height, rx = 0, ry = rx) {
  ;[rx, ry] = [Math.min(rx, width / 2), Math.min(ry, height / 2)]
  if (!(rx > 0 && ry > 0)) return [['M', x, y], ['L', x + width, y], ['L', x + width, y + height], ['L', x, y + height], ['Z']]
  const [right, bottom] = [x + width, y + height]
  const line = (long, ...to) => (long > 1e-9 ? [['L', ...to]] : [])
  const corner = (...to) => ['A', rx, ry, 0, 0, 1, ...to]
  return [
    ['M', x + rx, y],
    ...line(width - 2 * rx, right - rx, y),
    corner(right, y + ry),
    ...line(height - 2 * ry, right, bottom - ry),
    corner(right - rx, bottom),
    ...line(width - 2 * rx, x + rx, bottom),
    corner(x, bottom - ry),
    ...line(height - 2 * ry, x, y + ry),
    corner(x + rx, y),
    ['Z'],
  ]
}

const line = (points, closed) => (points.length ? [['M', ...points[0]], ...points.slice(1).map((p) => ['L', ...p]), ...(closed ? [['Z']] : [])] : [])

// ring is a regular polygon, or with inner (0 to 1) a star of as many points: its corners from the top.
export function ring(cx, cy, rx, ry, many, inner = null) {
  const all = inner === null ? many : many * 2
  return Array.from({ length: all }, (_, i) => {
    const turn = -Math.PI / 2 + (i * 2 * Math.PI) / all
    const k = inner !== null && i % 2 ? inner : 1
    return [cx + Math.cos(turn) * rx * k, cy + Math.sin(turn) * ry * k]
  })
}

// commandsOf is the path a shape draws, from its name and its attributes (get answers one by name); null for an
// element that is no shape. view is the size its percentages are of.
export function commandsOf(name, get, view = { width: 100, height: 100 }) {
  const across = (key, or = 0) => length(get(key), view.width) ?? or
  const down = (key, or = 0) => length(get(key), view.height) ?? or
  const both = Math.hypot(view.width, view.height) / Math.SQRT2
  if (name === 'path') return read(get('d'))
  if (name === 'rect') {
    const [w, h] = [across('width'), down('height')]
    if (!(w > 0 && h > 0)) return []
    const [rx, ry] = [length(get('rx'), view.width), length(get('ry'), view.height)]
    return rect(across('x'), down('y'), w, h, rx ?? ry ?? 0, ry ?? rx ?? 0)
  }
  if (name === 'circle') {
    const r = length(get('r'), both) ?? 0
    return r > 0 ? ellipse(across('cx'), down('cy'), r, r) : []
  }
  if (name === 'ellipse') {
    // One that is said and is no length is none, one that is not said is as the other.
    const said = (key, whole) => (get(key) === undefined ? undefined : (length(get(key), whole) ?? 0))
    const [rx, ry] = [said('rx', view.width), said('ry', view.height)]
    const [w, h] = [rx ?? ry ?? 0, ry ?? rx ?? 0]
    return w > 0 && h > 0 ? ellipse(across('cx'), down('cy'), w, h) : []
  }
  if (name === 'line') return line([[across('x1'), down('y1')], [across('x2'), down('y2')]], false)
  if (name === 'polyline' || name === 'polygon') return line(pointsOf(get('points')), name === 'polygon')
  return null
}
