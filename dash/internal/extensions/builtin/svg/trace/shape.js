// shape.js: an edge that is a shape of its own: a circle, an ellipse, a rectangle, with round corners or without.
import { REACH } from './edges.js'

const { hypot, abs, max, min, sqrt, PI } = Math

// about is what a closed line of points encloses: its area (more than 0 when it goes clockwise), its middle, how it is
// spread around that, and how long it is.
export function about(points) {
  let [area, x, y, xx, xy, yy, long] = [0, 0, 0, 0, 0, 0, 0]
  const [ox, oy] = points[0]
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]]
    const [ax, ay, bx, by] = [a[0] - ox, a[1] - oy, b[0] - ox, b[1] - oy]
    const d = ax * by - bx * ay
    area += d
    x += (ax + bx) * d
    y += (ay + by) * d
    xx += (ax * ax + ax * bx + bx * bx) * d
    yy += (ay * ay + ay * by + by * by) * d
    xy += (ax * by + 2 * ax * ay + 2 * bx * by + bx * ay) * d
    long += hypot(bx - ax, by - ay)
  }
  area /= 2
  if (abs(area) < 1e-9) return { area: 0, x: ox, y: oy, xx: 0, xy: 0, yy: 0, long }
  ;[x, y] = [x / (6 * area), y / (6 * area)]
  return { area, x: ox + x, y: oy + y, xx: xx / (12 * area) - x * x, xy: xy / (24 * area) - x * y, yy: yy / (12 * area) - y * y, long }
}

// roundOf sees a circle or an ellipse in a contour; null when it is none.
export function roundOf({ points, count, hidden }, { sigma }) {
  const all = about(points)
  const size = abs(all.area)
  // Of a few pixels no more can be said than how large they are, and whether they are about as wide as high.
  const small = size < 14
  if (!small && (4 * PI * size) / (all.long * all.long) < 0.55) return null
  // good says whether an edge may be so far off, more than 0 to the inside: hardly at all where it shows, and beneath
  // another part as long as nothing is seen of it, neither the part around that one nor a gap.
  const [near, spread] = small ? [Infinity, 0.35] : [max(0.25, sigma * 3.5), max(0.05, sigma * 0.9)]
  const good = (off) => {
    let [sum, weight] = [0, 0]
    for (let i = 0; i < points.length; i++) {
      if (hidden[i] ? off[i] > REACH + 0.3 || -off[i] > hidden[i] + 0.3 : abs(off[i]) * min(1, count[i] * 2) > near) return false
      if (hidden[i]) continue
      sum += count[i] * off[i] * off[i]
      weight += count[i]
    }
    return sum <= weight * spread * spread
  }
  const [mean, half] = [(all.xx + all.yy) / 2, sqrt(((all.xx - all.yy) / 2) ** 2 + all.xy ** 2)]
  const [a, b] = [2 * sqrt(max(0, mean + half)), 2 * sqrt(max(0, mean - half))]
  if (!(b > 0.2) || (small && a / b > 1.6)) return null
  const turn = Math.atan2(2 * all.xy, all.xx - all.yy) / 2
  // A line of points cuts the corners of a round one a little: as much as makes the area right.
  const grow = sqrt(size / (PI * a * b)) || 1
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)]
  let [mid, weight] = [0, 0]
  const off = points.map((p, i) => {
    const [dx, dy] = [p[0] - all.x, p[1] - all.y]
    const [u, v] = [(dx * cos + dy * sin) / a, (dy * cos - dx * sin) / b]
    const far = hypot(u, v)
    // Along the way out, near enough for one that is not flat.
    const away = ((far - 1) * far) / hypot(u / a, v / b)
    const worth = hidden[i] ? count[i] * 0.02 : count[i]
    mid += worth * away
    weight += worth
    return away
  })
  mid /= weight
  if (!good(off.map((v) => v - mid))) return null
  if (small || a - b < max(0.12, sigma * 1.6) || a / b < 1.004) return { kind: 'circle', cx: all.x, cy: all.y, r: small ? sqrt(size / PI) : (a + b) / 2 + mid }
  const [rx, ry] = [a * grow + mid, b * grow + mid]
  // Lying or standing, unless it is clearly turned.
  const quarter = turn / (PI / 2)
  const slack = abs(quarter - Math.round(quarter)) * (PI / 2) * (a - b)
  if (slack < max(0.15, sigma * 2)) return Math.round(quarter) % 2 ? { kind: 'ellipse', cx: all.x, cy: all.y, rx: ry, ry: rx } : { kind: 'ellipse', cx: all.x, cy: all.y, rx, ry }
  return { kind: 'ellipse', cx: all.x, cy: all.y, rx, ry, turn: (turn * 180) / PI }
}

// rectOf sees a rectangle that stands straight in an outline, its corners sharp or all as round; null when it is none.
export function rectOf({ from, pieces }) {
  const [lines, arcs] = [[], []]
  let at = from
  for (const { to, round, c } of pieces) {
    if (c) return null
    if (round) arcs.push({ from: at, to, ...round })
    else if (hypot(to[0] - at[0], to[1] - at[1]) > 0.01) {
      if (abs(to[0] - at[0]) > 0.01 && abs(to[1] - at[1]) > 0.01) return null
      lines.push({ from: at, to })
    }
    at = to
  }
  const all = [from, ...pieces.map((piece) => piece.to)]
  let [x0, y0, x1, y1] = [min(...all.map((p) => p[0])), min(...all.map((p) => p[1])), max(...all.map((p) => p[0])), max(...all.map((p) => p[1]))]
  if (!arcs.length) return lines.length === 4 ? { kind: 'rect', x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 0 } : null
  if (arcs.some((arc) => arc.large)) return null
  const wide = ({ from: a, to: b }) => [abs(a[0] - b[0]), abs(a[1] - b[1])]
  if (arcs.length === 4 && lines.length >= 2 && lines.length <= 4) {
    const r = arcs.reduce((sum, arc) => sum + arc.r, 0) / 4
    const even = arcs.every((arc) => abs(arc.r - r) < max(0.3, r * 0.08) && wide(arc).every((v) => abs(v - r) < max(0.35, r * 0.1)))
    return even ? { kind: 'rect', x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: r } : null
  }
  if (arcs.length === 2 && lines.length === 2) {
    // Two half circles: as round as it gets.
    const lying = abs(lines[0].from[1] - lines[0].to[1]) < 0.01
    const r = (lying ? y1 - y0 : x1 - x0) / 2
    if (!arcs.every((arc) => abs(arc.r - r) < max(0.3, r * 0.06))) return null
    if (lying) [x0, x1] = [x0 - r, x1 + r]
    else [y0, y1] = [y0 - r, y1 + r]
    return { kind: 'rect', x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: r }
  }
  return null
}
