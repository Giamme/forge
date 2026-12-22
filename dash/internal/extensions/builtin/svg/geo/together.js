// together.js: what shapes make together. A shape is {commands, even}: its path in the same coordinates as the
// others, and whether its fill rule is evenodd. The answer is one path, with the nonzero rule.
import { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData, pathToPathData } from './path-bool.js'
import { box, partsOf, read, write } from './path.js'

const WAYS = { union: PathBooleanOperation.Union, subtract: PathBooleanOperation.Difference, intersect: PathBooleanOperation.Intersection, exclude: PathBooleanOperation.Exclusion }

// closed ends each part of a path where it began: a shape is what its fill covers.
const closed = (commands) => partsOf(commands).flatMap((part) => (part.at(-1)[0] === 'Z' ? part : [...part, ['Z']]))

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
  return all.flatMap((path) => read(pathToPathData(path))).map((c) => scaled(c, 1 / k))
}

const scaled = (c, k) => (c[0] === 'A' ? ['A', c[1] * k, c[2] * k, c[3], c[4], c[5], c[6] * k, c[7] * k] : [c[0], ...c.slice(1).map((v) => v * k)])
