// near.js: how bodies stand to one another: whether they touch, how wide the gap between them is and where, what lies
// inside another, and how far one goes until it meets another. A Skin is a body's triangles where they are in the
// scene, in a tree of boxes, so that only those that lie near one another are looked at.
import { onTriangle } from './select.js'
import { add, cross, dot, moved, mul, sub, unit } from './vec.js'

const LEAF = 6 // triangles that are not divided any more
const PIECE = 16 // of them that are put in order one by one

// Sorter puts the numbers of triangles in the order of their middles along an axis. Those that lie at one place stay in the
// order that they had.
class Sorter {
  constructor(count) {
    this.keys = new Float64Array(count)
    this.others = new Float64Array(count)
    this.spare = new Uint32Array(count)
  }

  sort(order, from, to, middle, axis) {
    const many = to - from
    const { keys } = this
    for (let i = 0; i < many; i++) keys[i] = middle[order[from + i] * 3 + axis]
    // Small pieces one by one, then two pieces side by side made one, and again.
    for (let low = 0; low < many; low += PIECE) {
      for (let i = low + 1; i < Math.min(many, low + PIECE); i++) {
        const [key, own] = [keys[i], order[from + i]]
        let at = i
        for (; at > low && keys[at - 1] > key; at--) {
          keys[at] = keys[at - 1]
          order[from + at] = order[from + at - 1]
        }
        keys[at] = key
        order[from + at] = own
      }
    }
    let [a, b, x, y] = [keys, this.others, order.subarray(from, to), this.spare]
    for (let wide = PIECE; wide < many; wide *= 2) {
      for (let low = 0; low < many; low += wide * 2) {
        const [middle_, high] = [Math.min(many, low + wide), Math.min(many, low + wide * 2)]
        for (let i = low, j = middle_, n = low; n < high; n++) {
          const one = i < middle_ && (j >= high || a[i] <= a[j]) ? i++ : j++
          b[n] = a[one]
          y[n] = x[one]
        }
      }
      ;[a, b, x, y] = [b, a, y, x]
    }
    if (x === this.spare) order.set(x.subarray(0, many), from)
  }
}

export class Skin {
  // positions and index are a mesh's; matrix puts it in the scene.
  constructor({ positions, index }, matrix) {
    const count = index.length / 3
    const at = new Float64Array(positions.length)
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = moved(matrix, [positions[i], positions[i + 1], positions[i + 2]])
      at[i] = x
      at[i + 1] = y
      at[i + 2] = z
    }
    const [low, high, middle] = [new Float64Array(count * 3), new Float64Array(count * 3), new Float64Array(count * 3)]
    for (let t = 0; t < count; t++) {
      for (let k = 0; k < 3; k++) {
        const [a, b, c] = [at[index[t * 3] * 3 + k], at[index[t * 3 + 1] * 3 + k], at[index[t * 3 + 2] * 3 + k]]
        low[t * 3 + k] = Math.min(a, b, c)
        high[t * 3 + k] = Math.max(a, b, c)
        middle[t * 3 + k] = (a + b + c) / 3
      }
    }
    const order = new Uint32Array(count)
    for (let i = 0; i < count; i++) order[i] = i
    // { min, max, from, to } and, where it is divided, left and right
    this.top = count ? this.divide(order, 0, count, { low, high, middle, sorter: new Sorter(count) }) : null
    this.count = count
    this.corners = new Float64Array(count * 9)
    this.ends = new Float64Array(count * 6) // the box of each triangle: its low corner and its high one
    this.planes = new Float64Array(count * 4) // its normal, and how far along that it lies
    for (let i = 0; i < count; i++) {
      const t = order[i] * 3
      for (let k = 0; k < 3; k++) {
        for (let j = 0; j < 3; j++) this.corners[i * 9 + j * 3 + k] = at[index[t + j] * 3 + k]
        this.ends[i * 6 + k] = low[t + k]
        this.ends[i * 6 + 3 + k] = high[t + k]
      }
      const [a, b, c] = this.triangle(i)
      const normal = unit(cross(sub(b, a), sub(c, a)))
      for (let k = 0; k < 3; k++) this.planes[i * 4 + k] = normal[k]
      this.planes[i * 4 + 3] = dot(normal, a)
    }
    this.points = at
    this.order = order // which triangle of the mesh each of these is
  }

  divide(order, from, to, of) {
    const node = { min: [0, 0, 0], max: [0, 0, 0], from, to, left: null, right: null }
    const [least, most] = [[0, 0, 0], [0, 0, 0]]
    for (let k = 0; k < 3; k++) {
      let [low, high, first, last] = [Infinity, -Infinity, Infinity, -Infinity]
      for (let i = from; i < to; i++) {
        const j = order[i] * 3 + k
        low = Math.min(low, of.low[j])
        high = Math.max(high, of.high[j])
        first = Math.min(first, of.middle[j])
        last = Math.max(last, of.middle[j])
      }
      node.min[k] = low
      node.max[k] = high
      least[k] = first
      most[k] = last
    }
    if (to - from <= LEAF) return node
    const wide = sub(most, least)
    const axis = wide[0] >= wide[1] && wide[0] >= wide[2] ? 0 : wide[1] >= wide[2] ? 1 : 2
    if (!(wide[axis] > 0)) return node // all in one place: nothing to divide by
    of.sorter.sort(order, from, to, of.middle, axis)
    const middle = (from + to) >> 1
    node.left = this.divide(order, from, middle, of)
    node.right = this.divide(order, middle, to, of)
    return node
  }

  corner = (t, j) => [this.corners[t * 9 + j * 3], this.corners[t * 9 + j * 3 + 1], this.corners[t * 9 + j * 3 + 2]]
  triangle = (t) => [this.corner(t, 0), this.corner(t, 1), this.corner(t, 2)]

  // hits calls found(far, triangle) for the triangles that a ray meets. found answers how far the ray still goes.
  hits(from, way, found) {
    let most = Infinity
    const back = way.map((n) => 1 / n)
    const stack = this.top ? [this.top] : []
    while (stack.length) {
      const node = stack.pop()
      if (!(enters(node, from, back) < most)) continue
      if (node.left) {
        stack.push(node.left, node.right)
        continue
      }
      for (let t = node.from; t < node.to; t++) {
        const far = pierced(from, way, this.corners, t * 9)
        if (far !== null && far < most) most = found(far, t) ?? most
      }
    }
  }

  // ray is how far it is to the first triangle that a ray meets, or Infinity.
  ray(from, way) {
    let near = Infinity
    this.hits(from, way, (far) => (near = Math.min(near, far)))
    return near
  }

  // near is the place of the skin that is nearest to a point: { far, at, triangle }, or null when there is none within `most`.
  near(point, most = Infinity) {
    let best = null
    let square = most * most
    const off = ({ min, max }) => point.reduce((sum, n, k) => sum + Math.max(min[k] - n, n - max[k], 0) ** 2, 0)
    const stack = this.top ? [[this.top, off(this.top)]] : []
    while (stack.length) {
      const [node, far] = stack.pop()
      if (far > square) continue
      if (node.left) {
        const halves = [node.left, node.right].map((half) => [half, off(half)])
        stack.push(...halves.sort((a, b) => b[1] - a[1])) // the nearer one is taken first
        continue
      }
      for (let t = node.from; t < node.to; t++) {
        const at = onTriangle(point, ...this.triangle(t))
        const way = sub(point, at)
        const own = dot(way, way)
        if (own > square || (best && own >= square)) continue
        square = own
        best = { at, triangle: t }
      }
    }
    return best && { ...best, far: Math.sqrt(square) }
  }

  // crossings calls found(a, b, place) for pairs of its triangles that run through one another by more than `little` and have
  // no corner in common: points[t] are the three points of a triangle. found answers whether to go on.
  crossings(points, little, found) {
    const over = (a, b) => a.min[0] <= b.max[0] && b.min[0] <= a.max[0] && a.min[1] <= b.max[1] && b.min[1] <= a.max[1] && a.min[2] <= b.max[2] && b.min[2] <= a.max[2]
    const stack = this.top ? [[this.top, this.top]] : []
    while (stack.length) {
      const [one, two] = stack.pop()
      if (one !== two && !over(one, two)) continue
      if (!one.left && !two.left) {
        for (let i = one.from; i < one.to; i++) {
          for (let j = one === two ? i + 1 : two.from; j < two.to; j++) {
            if (farther(this.ends, i * 6, this.ends, j * 6, 0) || apart0(this, i, j)) continue
            const [p, q] = [points[i], points[j]]
            if (p.some((n) => q.includes(n))) continue
            const at = through(this, i, j, little)
            if (at && !found(i, j, at)) return
          }
        }
        continue
      }
      if (one === two) stack.push([one.left, one.left], [one.right, one.right], [one.left, one.right])
      else if (one.left && (!two.left || sizeOf(one) >= sizeOf(two))) stack.push([one.left, two], [one.right, two])
      else stack.push([one, two.left], [one, two.right])
    }
  }

  // holds says whether a point lies inside a closed body: a ray out of it goes through its skin an odd number of times.
  // About asks along one way only: where that runs along an edge it may be wrong.
  holds(point, about = false) {
    if (!this.top || point.some((n, k) => n < this.top.min[k] || n > this.top.max[k])) return false
    let inside = 0
    for (const way of WAYS) {
      let count = 0
      this.hits(point, way, () => void count++)
      inside += count % 2
      if (about) return inside > 0
    }
    return inside > WAYS.length / 2
  }
}

// Three ways that no face or edge of a usual body lies along.
const WAYS = [[0.5281, 0.6613, 0.5327], [-0.7019, 0.3541, 0.6181], [0.2113, -0.8237, 0.5261]]

// These two are asked some million times for a large body, and so make no lists.
function enters({ min, max }, from, back) {
  let near = 0
  let far = Infinity
  for (let k = 0; k < 3; k++) {
    const a = (min[k] - from[k]) * back[k]
    const b = (max[k] - from[k]) * back[k]
    // Along a side of the box both are no number, or endless.
    if (a !== a || b !== b) continue
    if (a < b) {
      if (a > near) near = a
      if (b < far) far = b
    } else {
      if (b > near) near = b
      if (a < far) far = a
    }
  }
  return near <= far ? near : Infinity
}

// pierced is how far along a ray a triangle is met, or null. Its corners begin at i in a list of them.
function pierced(from, way, of, i) {
  const [wx, wy, wz] = way
  const ax = of[i]
  const ay = of[i + 1]
  const az = of[i + 2]
  const bx = of[i + 3] - ax
  const by = of[i + 4] - ay
  const bz = of[i + 5] - az
  const cx = of[i + 6] - ax
  const cy = of[i + 7] - ay
  const cz = of[i + 8] - az
  const px = wy * cz - wz * cy
  const py = wz * cx - wx * cz
  const pz = wx * cy - wy * cx
  const det = bx * px + by * py + bz * pz
  if (Math.abs(det) < 1e-18) return null
  const sx = from[0] - ax
  const sy = from[1] - ay
  const sz = from[2] - az
  const u = (sx * px + sy * py + sz * pz) / det
  if (u < -1e-9 || u > 1 + 1e-9) return null
  const qx = sy * bz - sz * by
  const qy = sz * bx - sx * bz
  const qz = sx * by - sy * bx
  const v = (wx * qx + wy * qy + wz * qz) / det
  if (v < -1e-9 || u + v > 1 + 1e-9) return null
  const far = (cx * qx + cy * qy + cz * qz) / det
  return far >= 0 ? far : null
}

// ---- the gap between two bodies

const between = (a, b) => {
  let sum = 0
  for (let k = 0; k < 3; k++) {
    const off = Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k], 0)
    sum += off * off
  }
  return sum
}

// farther says whether the boxes of two triangles are further from one another than a square.
function farther(a, i, b, j, square) {
  let sum = 0
  for (let k = 0; k < 3; k++) {
    const off = Math.max(a[i + k] - b[j + 3 + k], b[j + k] - a[i + 3 + k], 0)
    sum += off * off
  }
  return sum > square
}

// clear says whether a triangle lies wholly on one side of another's plane and further from it than a square.
function clear({ planes }, i, { corners }, j, square) {
  const [x, y, z, at] = [planes[i * 4], planes[i * 4 + 1], planes[i * 4 + 2], planes[i * 4 + 3]]
  const off = (k) => corners[j * 9 + k] * x + corners[j * 9 + k + 1] * y + corners[j * 9 + k + 2] * z - at
  const [a, b, c] = [off(0), off(3), off(6)]
  if ((a > 0) !== (b > 0) || (a > 0) !== (c > 0)) return false
  const near = Math.min(Math.abs(a), Math.abs(b), Math.abs(c))
  return near * near > square
}

// gapOf is how near two skins come to one another: { far, from, to }, with the places on the one and on the other; far
// is 0 where they touch or cross. One that is no wider than `stop` is not looked at more closely, and null is given
// when it is wider than `most`. Of two round things that are far apart nearly all triangles have to be looked at to know it
// to the hair, and hardly any to know it about: after `looks` pairs of them one that is a little too wide will do.
const LITTLE = 0.03 // of the gap itself
export function gapOf(a, b, { stop = 0, most = Infinity, looks = Infinity } = {}) {
  if (!a.top || !b.top) return null
  let best = { square: most * most, from: null, to: null }
  let limit = best.square // what is no nearer than this is not looked at
  let left = looks
  const enough = stop * stop
  const stack = [[a.top, b.top, between(a.top, b.top)]]
  while (stack.length) {
    const [one, two, far] = stack.pop()
    if (far > limit || (best.from && (best.square <= enough || far === best.square))) continue
    if (!one.left && !two.left) {
      for (let i = one.from; i < one.to; i++) {
        let first = null
        for (let j = two.from; j < two.to; j++) {
          if (farther(a.ends, i * 6, b.ends, j * 6, limit) || clear(a, i, b, j, limit) || clear(b, j, a, i, limit)) continue
          first ??= a.triangle(i)
          const found = apart(first, b.triangle(j))
          if (found.square < best.square || (!best.from && found.square <= best.square)) best = found
          limit = best.from && --left < 0 ? best.square * (1 - LITTLE) ** 2 : best.square
        }
      }
      continue
    }
    const first = one.left && (!two.left || sizeOf(one) >= sizeOf(two))
    const pairs = (first ? [one.left, one.right].map((half) => [half, two]) : [two.left, two.right].map((half) => [one, half])).map(([x, y]) => [x, y, between(x, y)])
    pairs.sort((x, y) => y[2] - x[2]) // the nearer one is taken first
    stack.push(...pairs)
  }
  return best.from ? { far: Math.sqrt(best.square), from: best.from, to: best.to } : null
}

// apart0 says whether one of two triangles of a skin lies wholly on one side of the other's plane.
const apart0 = (skin, i, j) => clear(skin, i, skin, j, 0) || clear(skin, j, skin, i, 0)

// through is a place where an edge of one of two triangles of a skin goes through the other, or null. One that only touches
// it, or goes no further than `little` past it, does not.
function through(skin, i, j, little) {
  const off = (t, p) => dot(p, [skin.planes[t * 4], skin.planes[t * 4 + 1], skin.planes[t * 4 + 2]]) - skin.planes[t * 4 + 3]
  for (const [one, two] of [[i, j], [j, i]]) {
    const [edges, face] = [skin.triangle(one), skin.triangle(two)]
    for (let k = 0; k < 3; k++) {
      const [from, to] = [edges[k], edges[(k + 1) % 3]]
      const [a, b] = [off(two, from), off(two, to)]
      if (a * b >= 0 || Math.min(Math.abs(a), Math.abs(b)) < little) continue
      const way = sub(to, from)
      const far = pierced(from, way, face.flat(), 0)
      if (far !== null && far <= 1) return add(from, mul(way, far))
    }
  }
  return null
}

const sizeOf = ({ min, max }) => max[0] - min[0] + max[1] - min[1] + max[2] - min[2]

// apart is how near two triangles come to one another.
function apart(a, b) {
  let best = { square: Infinity, from: null, to: null }
  const take = (from, to) => {
    const off = sub(from, to)
    const square = dot(off, off)
    if (square < best.square) best = { square, from, to }
  }
  // Where an edge of the one goes through the other they cross.
  for (const [one, two] of [[a, b], [b, a]]) {
    for (let i = 0; i < 3; i++) {
      const [from, to] = [one[i], one[(i + 1) % 3]]
      const way = sub(to, from)
      const far = pierced(from, way, two.flat(), 0)
      if (far !== null && far <= 1) {
        const at = add(from, mul(way, far))
        return { square: 0, from: at, to: at }
      }
    }
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) take(...edgesNear(a[i], a[(i + 1) % 3], b[j], b[(j + 1) % 3]))
  for (const p of a) {
    const on = overFace(p, b)
    if (on) take(p, on)
  }
  for (const p of b) {
    const on = overFace(p, a)
    if (on) take(on, p)
  }
  return best
}

// overFace is the foot of a point on a triangle's plane, where that is in the triangle; its edges are looked at apart.
function overFace(p, [a, b, c]) {
  const n = cross(sub(b, a), sub(c, a))
  const size = dot(n, n)
  if (size < 1e-24) return null
  const foot = sub(p, mul(n, dot(sub(p, a), n) / size))
  const within = [[a, b], [b, c], [c, a]].every(([from, to]) => dot(cross(sub(to, from), sub(foot, from)), n) >= 0)
  return within ? foot : null
}

// edgesNear are the nearest places of two edges.
function edgesNear(p1, q1, p2, q2) {
  const [d1, d2, r] = [sub(q1, p1), sub(q2, p2), sub(p1, p2)]
  const [a, e, f] = [dot(d1, d1), dot(d2, d2), dot(d2, r)]
  const part = (n) => Math.min(1, Math.max(0, n))
  let [s, t] = [0, 0]
  if (a <= 1e-24 && e <= 1e-24) return [p1, p2]
  if (a <= 1e-24) t = part(f / e)
  else {
    const c = dot(d1, r)
    if (e <= 1e-24) s = part(-c / a)
    else {
      const b = dot(d1, d2)
      const under = a * e - b * b
      s = under > 1e-18 * a * e ? part((b * f - c * e) / under) : 0
      t = (b * s + f) / e
      if (t < 0) [s, t] = [part(-c / a), 0]
      else if (t > 1) [s, t] = [part((b - c) / a), 1]
    }
  }
  return [add(p1, mul(d1, s)), add(p2, mul(d2, t))]
}

// ---- how far one goes until it meets the other

const POINTS = 3000 // corners of a body that are tried
const RASTER = 36 // lines across what both cover, each way

// until is how far some skins can go along an axis before they meet others: `up` says which way along it. They have to
// stand clear of them on that axis. Infinity is given where they pass one another.
export function until(goes, stands, axis, up) {
  const [u, v] = [0, 1, 2].filter((k) => k !== axis)
  const way = [0, 1, 2].map((k) => (k === axis ? (up ? 1 : -1) : 0))
  const back = way.map((n) => -n || 0)
  let near = Infinity
  const cover = (skins) => skins.reduce((out, { top }) => (top ? [Math.min(out[0], top.min[u]), Math.max(out[1], top.max[u]), Math.min(out[2], top.min[v]), Math.max(out[3], top.max[v])] : out), [Infinity, -Infinity, Infinity, -Infinity])
  const [a, b] = [cover(goes), cover(stands)]
  const both = [Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.min(a[3], b[3])]
  if (both[0] > both[1] || both[2] > both[3]) return Infinity
  const corners = (from, to, along) => {
    for (const { points } of from) {
      const step = Math.max(1, Math.ceil(points.length / 3 / POINTS)) * 3
      for (let i = 0; i < points.length; i += step) {
        const p = [points[i], points[i + 1], points[i + 2]]
        if (p[u] < both[0] || p[u] > both[1] || p[v] < both[2] || p[v] > both[3]) continue
        for (const skin of to) near = Math.min(near, skin.ray(p, along))
      }
    }
  }
  corners(goes, stands, way)
  corners(stands, goes, back)
  // Edges that cross one another meet at no corner: lines over all that both cover find about where, and closer ones
  // around the nearest find it.
  const start = goes.reduce((out, { top }) => (top ? (up ? Math.max(out, top.max[axis]) : Math.min(out, top.min[axis])) : out), up ? -Infinity : Infinity)
  let [middle, half] = [[(both[0] + both[1]) / 2, (both[2] + both[3]) / 2], [(both[1] - both[0]) / 2, (both[3] - both[2]) / 2]]
  for (const lines of [RASTER, 7, 7, 7, 7]) {
    let best = [Infinity, middle]
    for (let i = 0; i < lines; i++) {
      for (let j = 0; j < lines; j++) {
        const at = [middle[0] + half[0] * ((2 * i + 1) / lines - 1), middle[1] + half[1] * ((2 * j + 1) / lines - 1)]
        const p = [0, 0, 0]
        Object.assign(p, { [axis]: start, [u]: at[0], [v]: at[1] })
        const own = Math.min(...goes.map((skin) => skin.ray(p, back)))
        if (own === Infinity) continue
        const far = own + Math.min(...stands.map((skin) => skin.ray(p, way)))
        if (far < best[0]) best = [far, at]
      }
    }
    near = Math.min(near, best[0])
    if (best[0] === Infinity) break
    middle = best[1]
    half = half.map((n) => (n * 1.5) / lines)
  }
  return near
}
