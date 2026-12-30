// limb.js: two bones that bend like an arm or a leg: which way they bend, and how they stand so that their end is at a
// place. solve.js has a skeleton reach by it, and anim/gaits.js has one walk.
import { add, clamp, cross, distance, dot, length, mul, sub, turnBack, turnOfAxes, turned, unit } from '../geo/vec.js'

const [X, Y, Z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
const less = (v, way) => sub(v, mul(way, dot(v, way)))

// framed is the turn that takes z to a way and has y be as near to another as it goes.
export function framed(way, up) {
  const z = unit(way)
  const side = cross(up, z)
  const x = length(side) > 1e-6 ? unit(side) : unit(cross(Math.abs(z[0]) < 0.9 ? X : Z, z))
  return turnOfAxes(x, cross(z, x), z)
}

// hingeOf is the axis about which two bones bend that go from a over b to c. Where they stand in a line, hint says to which
// side the joint between them goes.
export function hingeOf(a, b, c, hint) {
  const way = unit(sub(c, a))
  let out = less(sub(b, a), way)
  if (length(out) < distance(a, c) * 0.01) {
    out = less(hint, way)
    if (length(out) < 1e-3) out = less(Y, way)
  }
  return unit(cross(way, out))
}

// bent is how two bones of these lengths go from a to a place, or as near to it as they reach: { middle, end, axis }. axis
// is that of their hinge, as far as it is square to the way there.
export function bent(a, one, two, to, axis) {
  const far = distance(a, to)
  const way = far > 1e-9 ? mul(sub(to, a), 1 / far) : [0, -1, 0]
  let about = less(axis, way)
  if (length(about) < 1e-6) about = cross(way, Math.abs(way[1]) < 0.9 ? Y : Z)
  about = unit(about)
  const long = clamp(far, Math.abs(one - two), one + two)
  const along = long > 1e-9 ? clamp((one * one - two * two + long * long) / (2 * long), -one, one) : 0
  const off = Math.sqrt(Math.max(0, one * one - along * along))
  return { middle: add(a, add(mul(way, along), mul(cross(about, way), off))), end: add(a, mul(way, long)), axis: about }
}

// stood is the turn of a bone that went one way at rest, with its hinge along an axis, when it goes another way now.
export function stood(goes, axis, wentRest, axisRest) {
  const way = unit(goes)
  return turned(framed(way, less(axis, way)), turnBack(framed(wentRest, axisRest)))
}

