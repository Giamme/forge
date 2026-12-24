// together.js: what shapes make together. A shape is {commands, even}: its path in the same coordinates as the
// others, and whether its fill rule is evenodd. The answer is one path, with the nonzero rule.
import { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData, pathToPathData } from './path-bool.js'
import { box, partsOf, read, write } from './path.js'

const WAYS = { union: PathBooleanOperation.Union, subtract: PathBooleanOperation.Difference, intersect: PathBooleanOperation.Intersection, exclude: PathBooleanOperation.Exclusion }

// closed ends each part of a path where it began: a shape is what its fill covers.
const closed = (commands) => partsOf(commands).flatMap((part) => (part.at(-1)[0] === 'Z' ? part : [...part, ['Z']]))

// clean is one part of what comes out, closed, and without the points that lie on a straight line between the two beside
// them: where the edge of one shape met that of another.
const STRAIGHT = 2e-3 // how far off the line such a point may be, of a drawing 1000 wide
function clean(part) {
  const start = part[0].slice(1)
  const lines = []
  let from = start
  for (const c of part.slice(1)) {
    const to = c[0] === 'Z' ? start : c.slice(-2)
    if (c[0] !== 'Z' || Math.hypot(to[0] - from[0], to[1] - from[1]) > STRAIGHT) lines.push({ c: c[0] === 'Z' ? ['L', ...start] : c, from, to })
    from = to
  }
  const goesOn = (one, next) => {
    if (one.c[0] !== 'L' || next.c[0] !== 'L') return false
    const [x, y, x2, y2] = [one.to[0] - one.from[0], one.to[1] - one.from[1], next.to[0] - one.from[0], next.to[1] - one.from[1]]
    return x * x2 + y * y2 > 0 && Math.hypot(x, y) < Math.hypot(x2, y2) && Math.abs(x * y2 - y * x2) < STRAIGHT * Math.hypot(x2, y2)
  }
  const out = []
  for (const line of lines) {
    const last = out.at(-1)
    if (last && goesOn(last, line)) out[out.length - 1] = { c: line.c, from: last.from, to: line.to }
    else out.push(line)
  }
  // The point where it begins may be one of them.
  if (out.length > 2 && goesOn(out.at(-1), out[0])) out.push({ c: out[0].c, from: out.pop().from, to: out.shift().to })
  if (out.at(-1)?.c[0] === 'L') out.at(-1).c = ['Z']
  return [['M', ...(out[0]?.from ?? start)], ...out.map(({ c }) => c), ...(out.at(-1)?.c[0] === 'Z' ? [] : [['Z']])]
}

// together does one of union, subtract (the first less the others), intersect and exclude; [] when nothing is left.
export function together(way, shapes) {
  const boxes = shapes.map((s) => box(s.commands))
  const size = Math.max(1e-9, ...boxes.map((b) => (b ? Math.max(b.width, b.height, Math.abs(b.x) + b.width, Math.abs(b.y) + b.height) : 0)))
  // The library's tolerances are for a drawing some hundred units wide.
  const k = 1000 / size
  const inputs = shapes.map(({ commands, even }) => ({
    path: pathFromPathData(write(closed(commands).map((c) => scaled(c, k)), 4)),
    fillRule: even ? FillRule.EvenOdd : FillRule.NonZero,
  }))
  const all = new PathBoolean(inputs).get(WAYS[way])
  return all.flatMap((path) => partsOf(read(pathToPathData(path))).flatMap(clean)).map((c) => scaled(c, 1 / k))
}

const scaled = (c, k) => (c[0] === 'A' ? ['A', c[1] * k, c[2] * k, c[3], c[4], c[5], c[6] * k, c[7] * k] : [c[0], ...c.slice(1).map((v) => v * k)])
