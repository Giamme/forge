// vec.js: the few sums with points, turns and matrices that the shapes, the clips and the files need. A point is
// [x, y, z], a turn is a quaternion [x, y, z, w], and a matrix is sixteen numbers, column after column, as WebGL
// and glTF have them. Nothing here changes what it is given.

export const RAD = Math.PI / 180

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
export const times = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
// tripleOf is a · (b x c), six times what the body between these three and nothing holds: less than nothing where they go
// round clockwise as seen from outside.
export const tripleOf = (a, b, c) => a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
export const length = (a) => Math.hypot(a[0], a[1], a[2])
// between2 is how far two points of a flat list of them are apart, times itself: from it every browser has the same root to the last bit.
export const between2 = (p, a, b) => (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

// unit is the direction of a, or `other` when a has none.
export function unit(a, other = [0, 1, 0]) {
  const size = length(a)
  return size > 1e-12 ? [a[0] / size, a[1] / size, a[2] / size] : other
}

const ALONG = 0.05 // of its length: how much of a way has to go along a surface to say which way that is

// tangent is a way along a surface that looks to `look`, as near to another as can be. Of upwards it is the way to the back on
// what looks up, as on a map that lies before one, and to the front on what looks down: also where that is a few degrees off, as a
// hair more to one side would have a picture lie there the other way round else.
export function tangent(way, look) {
  const on = (v) => sub(v, mul(look, dot(v, look)))
  const own = on(way)
  return length(own) > length(way) * ALONG ? unit(own) : unit(on(Math.abs(look[2]) < 0.9 ? [0, 0, look[1] > 0 ? -1 : 1] : [1, 0, 0]))
}

// ---- in a plane ----------------------------------------------------------------------------------------------

// These take places of a plane, [x, y] with y going up.
export const distance2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const halfway = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

// leftOf is above 0 where c lies on the left of the line from a to b, and below on its right: twice the area of the three,
// which is how far c is from the line times how long that is.
export const leftOf = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

// areaWithin is what an outline holds, less than nothing for one that goes clockwise.
export const areaWithin = (flat) => flat.reduce((sum, [x, y], i) => sum + x * flat[(i + 1) % flat.length][1] - flat[(i + 1) % flat.length][0] * y, 0) / 2

// ---- turns ---------------------------------------------------------------------------------------------------

export const STILL = [0, 0, 0, 1]

// turnOf is the turn of three angles in degrees, about x, then y, then z of the object itself: the order that
// three.js calls XYZ.
export function turnOf([x, y, z]) {
  const [c1, c2, c3] = [Math.cos((x * RAD) / 2), Math.cos((y * RAD) / 2), Math.cos((z * RAD) / 2)]
  const [s1, s2, s3] = [Math.sin((x * RAD) / 2), Math.sin((y * RAD) / 2), Math.sin((z * RAD) / 2)]
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3]
}

// anglesOf is turnOf the other way: the three angles in degrees.
export function anglesOf(q) {
  const m = matrixOf([0, 0, 0], q, [1, 1, 1])
  const y = Math.asin(clamp(m[8], -1, 1))
  if (Math.abs(m[8]) < 0.9999999) return [Math.atan2(-m[9], m[10]) / RAD, y / RAD, Math.atan2(-m[4], m[0]) / RAD]
  return [Math.atan2(m[6], m[5]) / RAD, y / RAD, 0]
}

// turnAbout is the turn by `degrees` about an axis.
export function turnAbout(axis, degrees) {
  const [x, y, z] = unit(axis)
  const s = Math.sin((degrees * RAD) / 2)
  return [x * s, y * s, z * s, Math.cos((degrees * RAD) / 2)]
}

// turnBetween is the shortest turn that takes direction a to direction b.
export function turnBetween(a, b) {
  const from = unit(a)
  const to = unit(b)
  const w = dot(from, to) + 1
  if (w < 1e-9) return turnAbout(Math.abs(from[0]) < 0.9 ? cross(from, [1, 0, 0]) : cross(from, [0, 1, 0]), 180)
  const [x, y, z] = cross(from, to)
  return turnUnit([x, y, z, w])
}

export function turnUnit(q) {
  const size = Math.hypot(...q)
  return size ? q.map((n) => n / size) : STILL
}

// turned is what turn b does after turn a: a * b, as three.js multiplies.
export function turned(a, b) {
  return [
    a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
    a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
    a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]
}

// turnBack is the turn that undoes q.
export const turnBack = (q) => [-q[0], -q[1], -q[2], q[3]]

// spin turns a point by q.
export function spin(q, v) {
  const u = [q[0], q[1], q[2]]
  const t = mul(cross(u, v), 2)
  return add(add(v, mul(t, q[3])), cross(u, t))
}

// between is the turn a part t of the way from a to b, the shorter way round.
export function between(a, b, t) {
  let cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const to = cos < 0 ? b.map((n) => -n) : b
  cos = Math.abs(cos)
  if (cos > 0.9995) return turnUnit(a.map((n, i) => n + (to[i] - n) * t))
  const angle = Math.acos(clamp(cos, -1, 1))
  const s = Math.sin(angle)
  const [ka, kb] = [Math.sin((1 - t) * angle) / s, Math.sin(t * angle) / s]
  return a.map((n, i) => n * ka + to[i] * kb)
}

// lookAt is the turn of an object at `from` whose front, its -z when `back` is false and its +z otherwise, points
// at `to`, with its up as near to +y as it goes.
export function lookAt(from, to, back = false) {
  const z = unit(back ? sub(to, from) : sub(from, to), [0, 0, 1])
  const x = unit(Math.abs(z[1]) > 0.99999 ? cross([0, 0, z[1] > 0 ? -1 : 1], z) : cross([0, 1, 0], z))
  const y = cross(z, x)
  return turnOfAxes(x, y, z)
}

// turnOfAxes is the turn that takes x, y and z to these three, which stand square to one another.
export function turnOfAxes(x, y, z) {
  const trace = x[0] + y[1] + z[2]
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1)
    return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s]
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2])
    return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2])
    return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s]
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1])
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s]
}

// ---- matrices ------------------------------------------------------------------------------------------------

export const SAME = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

// matrixOf is the matrix of a place, a turn and a size.
export function matrixOf(at, q, size) {
  const [x, y, z, w] = q
  const [sx, sy, sz] = size
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    at[0], at[1], at[2], 1,
  ] // prettier-ignore
}

// partsOf is matrixOf the other way. A matrix that leans (a turned object in a parent with uneven size) has no such
// parts: what comes back is the nearest.
export function partsOf(m) {
  let sx = Math.hypot(m[0], m[1], m[2])
  const sy = Math.hypot(m[4], m[5], m[6])
  const sz = Math.hypot(m[8], m[9], m[10])
  if (determinant(m) < 0) sx = -sx
  const x = unit([m[0] / (sx || 1), m[1] / (sx || 1), m[2] / (sx || 1)], [1, 0, 0])
  const y0 = [m[4], m[5], m[6]]
  const y = unit(sub(y0, mul(x, dot(x, y0))), Math.abs(x[1]) < 0.9 ? unit(cross(cross(x, [0, 1, 0]), x)) : [0, 0, 1])
  return { position: [m[12], m[13], m[14]], turn: turnUnit(turnOfAxes(x, y, cross(x, y))), scale: [sx, sy, sz] }
}

// seatOf is where a matrix puts something as a scene writes it down: { position, rotation, scale }, to so many places.
export function seatOf(m, places = 5) {
  const { position, turn, scale } = partsOf(m)
  return { position: rounded(position, places), rotation: rounded(plainAngles(anglesOf(turn)), places - 2), scale: rounded(scale, places) }
}

// plainAngles says a turn in the one of its two ways that turns less: half round is [0, 180, 0] and not [180, 0, 180].
export function plainAngles([x, y, z]) {
  const over = (angle) => (angle > 0 ? angle - 180 : angle + 180)
  const other = [over(x), (y < 0 ? -180 : 180) - y, over(z)]
  const much = (angles) => angles.reduce((sum, angle) => sum + Math.abs(angle), 0)
  return much(other) < much([x, y, z]) - 0.01 ? other : [x, y, z]
}

// product is a * b: what b does first, and a after it.
export function product(a, b) {
  const out = new Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
  return out
}

export function determinant(m) {
  return (
    m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5])
  )
}

// inverse undoes a matrix of places, turns and sizes, or null for one that flattens what it moves.
export function inverse(m) {
  const d = determinant(m)
  if (Math.abs(d) < 1e-18) return null
  const k = 1 / d
  const out = [
    (m[5] * m[10] - m[6] * m[9]) * k, (m[2] * m[9] - m[1] * m[10]) * k, (m[1] * m[6] - m[2] * m[5]) * k, 0,
    (m[6] * m[8] - m[4] * m[10]) * k, (m[0] * m[10] - m[2] * m[8]) * k, (m[2] * m[4] - m[0] * m[6]) * k, 0,
    (m[4] * m[9] - m[5] * m[8]) * k, (m[1] * m[8] - m[0] * m[9]) * k, (m[0] * m[5] - m[1] * m[4]) * k, 0,
    0, 0, 0, 1,
  ] // prettier-ignore
  const at = moved(out, [-m[12], -m[13], -m[14]])
  out[12] = at[0]
  out[13] = at[1]
  out[14] = at[2]
  return out
}

// moved is a point after a matrix; aimed is a direction after it, with no place added.
export const moved = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
]
export const aimed = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z]

// normalMatrix is the nine numbers that keep a normal square to its surface after m.
export function normalMatrix(m) {
  return [
    m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8],
    m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9],
    m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4],
  ] // prettier-ignore
}

// ---- boxes ---------------------------------------------------------------------------------------------------

// A box is { min, max }; NOTHING holds no point.
export const NOTHING = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
export const isNothing = (box) => !(box.max[0] >= box.min[0])

export function boxOf(positions) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const n = positions[i + k]
      if (n < min[k]) min[k] = n
      if (n > max[k]) max[k] = n
    }
  }
  return { min, max }
}

export const boxJoin = (a, b) => ({
  min: [0, 1, 2].map((k) => Math.min(a.min[k], b.min[k])),
  max: [0, 1, 2].map((k) => Math.max(a.max[k], b.max[k])),
})

export const boxCentre = (box) => mix(box.min, box.max, 0.5)
export const boxSize = (box) => (isNothing(box) ? [0, 0, 0] : sub(box.max, box.min))

// boxAfter is the box around a box that a matrix moved.
export function boxAfter(m, box) {
  if (isNothing(box)) return NOTHING
  let out = NOTHING
  for (let i = 0; i < 8; i++) {
    const p = moved(m, [i & 1 ? box.max[0] : box.min[0], i & 2 ? box.max[1] : box.min[1], i & 4 ? box.max[2] : box.min[2]])
    out = boxJoin(out, { min: p, max: p })
  }
  return out
}

// ---- numbers -------------------------------------------------------------------------------------------------

// round keeps a number to a few places, and gives no -0.
export function round(value, places = 4) {
  const k = 10 ** places
  const out = Math.round(value * k) / k
  return out === 0 ? 0 : out
}
export const rounded = (list, places = 4) => list.map((n) => round(n, places))
