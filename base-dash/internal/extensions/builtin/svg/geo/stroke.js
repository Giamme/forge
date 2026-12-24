// stroke.js: what a line of some width covers.
import { curves, each } from './path.js'

const SMOOTH = 0.99 // a turn whose cosine is more than this is as good as none

const unit = (x, y) => {
  const long = Math.hypot(x, y)
  return long > 1e-9 ? [x / long, y / long] : null
}

// strokeBox is the box around a path's stroke, {x, y, width, height}, half of its width to each side of the path, with
// ends and corners as they are said to be; null when there is nothing of it.
export function strokeBox(commands, half, { cap = 'butt', join = 'miter', limit = 4 } = {}) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  const see = (x, y) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  const around = ([x, y]) => {
    see(x - half, y - half)
    see(x + half, y + half)
  }
  const sides = ([x, y], [ux, uy]) => {
    see(x - uy * half, y + ux * half)
    see(x + uy * half, y - ux * half)
  }
  const corner = ([x, y], [ax, ay], [bx, by]) => {
    const turn = ax * bx + ay * by
    if (turn > SMOOTH) return undefined
    if (join === 'round') return around([x, y])
    // How far out both sides meet, over half the width.
    const far = 1 / Math.sqrt(Math.max(1e-12, (1 + turn) / 2))
    if (join !== 'miter' || far > limit) return undefined
    const [dx, dy] = unit(ax - bx, ay - by)
    return see(x + dx * half * far, y + dy * half * far)
  }
  // The pieces of one part, each {from, to, first, last}: its ends, and which way it goes at them; dot is where it goes
  // nowhere, which shows when its ends stand out.
  let [pieces, dot] = [[], null]
  const end = (closed) => {
    if (!pieces.length) {
      if (dot && cap !== 'butt') around(dot)
    } else {
      for (const [i, { from, first }] of pieces.entries()) if (i || closed) corner(from, pieces.at(i - 1).last, first)
      if (!closed && cap === 'round') [pieces[0].from, pieces.at(-1).to].forEach(around)
      if (!closed && cap === 'square') {
        const [{ from, first }, { to, last }] = [pieces[0], pieces.at(-1)]
        sides([from[0] - first[0] * half, from[1] - first[1] * half], first)
        sides([to[0] + last[0] * half, to[1] + last[1] * half], last)
      }
    }
    ;[pieces, dot] = [[], null]
  }
  const line = (from, to) => {
    const way = unit(to[0] - from[0], to[1] - from[1])
    if (!way) return void (dot = from)
    sides(from, way)
    sides(to, way)
    pieces.push({ from, to, first: way, last: way })
  }
  each(curves(commands), ([name, ...c], from, start) => {
    if (name === 'M') end(false)
    else if (name === 'L') line(from, c)
    else if (name === 'Z') {
      line(from, start)
      end(true)
    } else {
      const [b, d, to] = [c.slice(0, 2), c.slice(2, 4), c.slice(4)]
      const turns = [[from, b], [b, d], [d, to]].map(([p, q]) => unit(q[0] - p[0], q[1] - p[1])).filter(Boolean)
      if (!turns.length) return void (dot = from)
      // As many looks as it takes to see it bend, a few degrees each.
      const bend = turns.reduce((sum, way, i) => (i ? sum + Math.acos(Math.min(1, Math.max(-1, way[0] * turns[i - 1][0] + way[1] * turns[i - 1][1]))) : 0), 0)
      const looks = Math.min(64, Math.max(2, Math.ceil(bend / 0.08)))
      for (let i = 0; i <= looks; i++) {
        const [t, s] = [i / looks, 1 - i / looks]
        const p = [0, 1].map((k) => s * s * s * from[k] + 3 * s * s * t * b[k] + 3 * s * t * t * d[k] + t * t * t * to[k])
        const way = i === 0 ? turns[0] : i === looks ? turns.at(-1) : unit(...[0, 1].map((k) => s * s * (b[k] - from[k]) + 2 * s * t * (d[k] - b[k]) + t * t * (to[k] - d[k])))
        if (way) sides(p, way)
      }
      pieces.push({ from, to, first: turns[0], last: turns.at(-1) })
    }
  })
  end(false)
  return x0 <= x1 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null
}
