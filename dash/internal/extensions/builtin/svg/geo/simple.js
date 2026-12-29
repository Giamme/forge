// simple.js: the same path said with less: clean leaves out what draws nothing, simplify draws it with fewer points, no
// further off than it is told.
import { smooth } from './fit.js'
import { each, flat, halfway, join, runs, through } from './path.js'

const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const sub = (a, b) => [a.x - b.x, a.y - b.y]
const unit = ([x, y]) => [x / (Math.hypot(x, y) || 1), y / (Math.hypot(x, y) || 1)]

// beside is how far a point is from the line between two, and along how far on its way it stands, 0 to 1.
function beside(p, a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const long = dx * dx + dy * dy
  if (!long) return { off: away(p, a), along: 0 }
  const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long
  return { off: Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.sqrt(long), along }
}

const between = (p, a, b, tolerance) => {
  const { off, along } = beside(p, a, b)
  return off <= tolerance && along >= -1e-9 && along <= 1 + 1e-9
}

// clean leaves out of a path what draws nothing: steps that go nowhere, points on a straight line, a line back to the
// start before it closes; and writes a curve that is straight as a line.
export function clean(commands, tolerance = 1e-4) {
  const out = []
  let base = null // where the last line in out starts
  let passed = [] // the points left out on it
  let pen = null // where it is without what was left out
  const put = (c) => {
    out.push(c)
    pen = c.slice(-2)
  }
  each(commands, (c, from, start, i) => {
    const kind = c[0]
    if (kind === 'M') {
      if (out.at(-1)?.[0] === 'M') out.pop()
      put(c)
      base = null
      return
    }
    if (kind === 'Z') {
      const last = out.at(-1)
      if (last?.[0] === 'L' && away(last.slice(1), start) <= tolerance && out.at(-2)?.[0] !== 'M') out.pop()
      out.push(c)
      pen = start
      base = null
      return
    }
    const to = c.slice(-2)
    const straight = kind === 'L' || (kind === 'C' && between(c.slice(1, 3), from, to, tolerance) && between(c.slice(3, 5), from, to, tolerance)) || (kind === 'Q' && between(c.slice(1, 3), from, to, tolerance))
    // An arc back to where it starts is nothing, and one back to nearly there a whole circle.
    if (away(from, to) <= tolerance && (straight || (kind === 'A' && (!c[4] || away(from, to) === 0)))) {
      // A dot: a line that goes nowhere shows its round end, when it is all there is.
      if (out.at(-1)?.[0] === 'M' && (!commands[i + 1] || /[MZ]/.test(commands[i + 1][0]))) put(['L', ...to])
      return
    }
    if (!straight) {
      // An arc that starts a hair away from where it did would go another way round.
      put(kind === 'A' && away(pen, from) > 0 ? through(pen, c, halfway(from, c)) : c)
      base = null
      return
    }
    if (base && [...passed, from].every((p) => between(p, base, to, tolerance))) passed.push(out.pop().slice(1))
    else [base, passed] = [from, []]
    put(['L', ...to])
  })
  while (out.at(-1)?.[0] === 'M') out.pop()
  return out
}

const CORNER = (18 * Math.PI) / 180

// simplify draws a path with fewer points, none of it further off than error. Corners stay, and straight sides.
export function simplify(commands, error) {
  return clean(
    join(
      runs(clean(commands, error / 8)).map(({ closed, points }) => {
        const n = points.length
        const [before, after] = [(i) => points[(i + n - 1) % n], (i) => points[(i + 1) % n]]
        const towards = (p, handle, other) => {
          const [dx, dy] = handle ? [handle[0] - p.x, handle[1] - p.y] : [other.x - p.x, other.y - p.y]
          const long = Math.hypot(dx, dy) || 1
          return [dx / long, dy / long]
        }
        // A corner: an end of an open path, a point where the way turns, and either end of a straight side, but for the
        // many short ones that stand for a curve.
        const corner = points.map((p, i) => {
          if (!closed && (i === 0 || i === n - 1)) return true
          const sides = [!p.in && !before(i).out, !p.out && !after(i).in]
          if (sides[0] !== sides[1]) return true
          const [a, b] = [towards(p, p.in, before(i)), towards(p, p.out, after(i))]
          const turn = Math.acos(Math.min(1, Math.max(-1, -a[0] * b[0] - a[1] * b[1])))
          const long = sides[0] ? Math.max(Math.hypot(p.x - before(i).x, p.y - before(i).y), Math.hypot(p.x - after(i).x, p.y - after(i).y)) : 0
          return turn > CORNER || (long * turn) / 8 > error
        })
        const first = Math.max(0, corner.indexOf(true))
        const at = (i) => points[(first + i) % n]
        const kept = [{ x: at(0).x, y: at(0).y, in: null, out: null }]
        const many = closed ? n : n - 1
        let line = [[at(0).x, at(0).y]]
        let from = at(0)
        for (let i = 1; i <= many; i++) {
          const [a, b] = [at(i - 1), at(i)]
          const curve = a.out || b.in
          if (curve) line.push(...flat([['M', a.x, a.y], ['C', ...(a.out ?? [a.x, a.y]), ...(b.in ?? [b.x, b.y]), b.x, b.y]], error / 6)[0].slice(1))
          else line.push([b.x, b.y])
          if (!corner[(first + i) % n] && i < many) continue
          const add = (x, y, leaves, comes) => {
            kept.at(-1).out = leaves
            kept.push({ x, y, in: comes, out: null })
          }
          if (line.length === 2) add(b.x, b.y, null, null)
          else {
            // Where it goes round with no corner at all, it leaves its start the way it comes back to it.
            const round = closed && !corner[first]
            const start = round ? unit(sub(after(first), before(first))) : towards(from, from.out, { x: line[1][0], y: line[1][1] })
            const end = round ? start.map((v) => -v) : towards(b, b.in, { x: line.at(-2)[0], y: line.at(-2)[1] })
            for (const [p1, p2, p] of smooth(line, error, { first: start, last: end })) add(p[0], p[1], p1, p2)
          }
          line = [[b.x, b.y]]
          from = b
        }
        if (closed) {
          const last = kept.pop()
          kept[0].in = last.in
        }
        return { closed, points: kept }
      }),
    ),
    error / 8,
  )
}

// pointsIn is how many points a path has.
export const pointsIn = (commands) => runs(commands).reduce((sum, run) => sum + run.points.length, 0)
