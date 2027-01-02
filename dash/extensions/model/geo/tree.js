// tree.js: triangles in a tree of boxes, all in flat arrays: which of them is nearest to a place, and which one a ray
// meets first. near.js has one for bodies that stand beside one another; this one is for being asked a million times.
import { ON, onTriangle } from './surface.js'

const LEAF = 4 // triangles in a box that is not divided any more
const MANY = 2 ** 22 // triangles whose numbers have room beside places of 10 bits each way in one number of 53 bits,
const MOST = 2 ** 25 // and beside places of 9 bits

export class Tree {
  // points are three numbers each, index three points a triangle.
  constructor(points, index) {
    const many = index.length / 3
    if (many > MOST) throw new Error(`${many} triangles are too many: there may be ${MOST} at the most`)
    const [room, cells] = many > MANY ? [MOST, 512] : [MANY, 1024]
    Object.assign(this, { points, index, many })
    this.found = -1 // the triangle that was found last
    this.far = Infinity
    this.at = new Float64Array(3)
    this.parts = new Float64Array(3) // how much of each of its corners that place is
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    const middle = new Float64Array(many * 3)
    for (let t = 0; t < many; t++) {
      for (let k = 0; k < 3; k++) {
        const n = (points[index[t * 3] * 3 + k] + points[index[t * 3 + 1] * 3 + k] + points[index[t * 3 + 2] * 3 + k]) / 3
        middle[t * 3 + k] = n
        if (n < low[k]) low[k] = n
        if (n > high[k]) high[k] = n
      }
    }
    this.hair = Math.max(...low.map(Math.abs), ...high.map(Math.abs)) * 1e-9
    // Along a line that fills the room, neighbours on it are neighbours there.
    const wide = low.map((n, k) => (cells - 0.001) / Math.max(high[k] - n, 1e-30))
    const keys = new Float64Array(many)
    for (let t = 0; t < many; t++) keys[t] = (spread((middle[t * 3] - low[0]) * wide[0]) + spread((middle[t * 3 + 1] - low[1]) * wide[1]) * 2 + spread((middle[t * 3 + 2] - low[2]) * wide[2]) * 4) * room + t
    keys.sort()
    this.order = Uint32Array.from(keys, (key) => key % room)
    const leaves = Math.max(1, Math.ceil(many / LEAF))
    this.first = 2 ** Math.ceil(Math.log2(leaves))
    this.boxes = new Float64Array(this.first * 2 * 6)
    for (let i = 0; i < this.boxes.length; i++) this.boxes[i] = i % 6 < 3 ? Infinity : -Infinity
    for (let i = 0; i < many; i++) {
      const box = (this.first + Math.floor(i / LEAF)) * 6
      for (let j = 0; j < 3; j++) {
        const p = index[this.order[i] * 3 + j] * 3
        for (let k = 0; k < 3; k++) {
          if (points[p + k] < this.boxes[box + k]) this.boxes[box + k] = points[p + k]
          if (points[p + k] > this.boxes[box + 3 + k]) this.boxes[box + 3 + k] = points[p + k]
        }
      }
    }
    for (let n = this.first - 1; n > 0; n--) {
      for (let k = 0; k < 3; k++) {
        this.boxes[n * 6 + k] = Math.min(this.boxes[n * 12 + k], this.boxes[n * 12 + 6 + k])
        this.boxes[n * 6 + 3 + k] = Math.max(this.boxes[n * 12 + 3 + k], this.boxes[n * 12 + 9 + k])
      }
    }
    this.stack = new Int32Array(128)
    this.fars = new Float64Array(128)
  }

  // apart is how far a box is from a place, squared.
  apart(n, x, y, z) {
    const { boxes } = this
    const o = n * 6
    let far = 0
    if (x < boxes[o]) far = (boxes[o] - x) * (boxes[o] - x)
    else if (x > boxes[o + 3]) far = (x - boxes[o + 3]) * (x - boxes[o + 3])
    if (y < boxes[o + 1]) far += (boxes[o + 1] - y) * (boxes[o + 1] - y)
    else if (y > boxes[o + 4]) far += (y - boxes[o + 4]) * (y - boxes[o + 4])
    if (z < boxes[o + 2]) far += (boxes[o + 2] - z) * (boxes[o + 2] - z)
    else if (z > boxes[o + 5]) far += (z - boxes[o + 5]) * (z - boxes[o + 5])
    return far
  }

  // nearest finds the place nearest to another, no further away than `most`: whether there is one. What it found is in
  // found, far, at and parts until it is asked again. guess is a triangle that is likely near, or -1: with one it finds the
  // same, only sooner.
  nearest(x, y, z, most = Infinity, guess = -1) {
    const { stack, fars, points, index, order, first, many } = this
    let best = most === Infinity ? Infinity : most * most
    if (guess >= 0) {
      const [a, b, c] = [index[guess * 3] * 3, index[guess * 3 + 1] * 3, index[guess * 3 + 2] * 3]
      onTriangle(x, y, z, points[a], points[a + 1], points[a + 2], points[b], points[b + 1], points[b + 2], points[c], points[c + 1], points[c + 2])
      // A hair more than it is away, as a box may seem further off than what lies in it.
      const far = Math.hypot(ON[0] - x, ON[1] - y, ON[2] - z) + this.hair
      if (far * far < best) best = far * far
    }
    this.found = -1
    let top = 0
    if (many) {
      stack[0] = 1
      fars[top++] = this.apart(1, x, y, z)
    }
    while (top) {
      const n = stack[--top]
      if (fars[top] > best) continue
      if (n < first) {
        const a = this.apart(n * 2, x, y, z)
        const b = this.apart(n * 2 + 1, x, y, z)
        const one = a <= b ? 1 : 0 // the nearer one is looked at first
        if ((one ? b : a) <= best) {
          stack[top] = n * 2 + one
          fars[top++] = one ? b : a
        }
        if ((one ? a : b) <= best) {
          stack[top] = n * 2 + 1 - one
          fars[top++] = one ? a : b
        }
        continue
      }
      for (let i = (n - first) * LEAF, end = Math.min(many, i + LEAF); i < end; i++) {
        const t = order[i]
        const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
        onTriangle(x, y, z, points[a], points[a + 1], points[a + 2], points[b], points[b + 1], points[b + 2], points[c], points[c + 1], points[c + 2])
        const [dx, dy, dz] = [ON[0] - x, ON[1] - y, ON[2] - z]
        const far = dx * dx + dy * dy + dz * dz
        if (far > best || (far === best && this.found >= 0 && t > this.found)) continue
        best = far
        this.found = t
        for (let k = 0; k < 3; k++) {
          this.at[k] = ON[k]
          this.parts[k] = ON[3 + k]
        }
      }
    }
    this.far = Math.sqrt(best)
    return this.found >= 0
  }

  // ray finds the first triangle that a ray meets before `most`: whether there is one. at, far, found and parts say where.
  ray(x, y, z, vx, vy, vz, most = Infinity) {
    const { stack, points, index, order, first, many, boxes } = this
    this.found = -1
    this.far = most
    let top = 0
    if (many) stack[top++] = 1
    const enters = (n) => {
      let [near, far] = [0, this.far]
      for (let k = 0; k < 3; k++) {
        const [from, way] = k === 0 ? [x, vx] : k === 1 ? [y, vy] : [z, vz]
        const [low, high] = [boxes[n * 6 + k], boxes[n * 6 + 3 + k]]
        if (Math.abs(way) < 1e-300) {
          if (from < low || from > high) return false
          continue
        }
        const [a, b] = [(low - from) / way, (high - from) / way]
        near = Math.max(near, Math.min(a, b))
        far = Math.min(far, Math.max(a, b))
      }
      return near <= far
    }
    while (top) {
      const n = stack[--top]
      if (!enters(n)) continue
      if (n < first) {
        stack[top++] = n * 2 + 1
        stack[top++] = n * 2
        continue
      }
      for (let i = (n - first) * LEAF, end = Math.min(many, i + LEAF); i < end; i++) {
        const t = order[i]
        const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
        const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
        const [wx, wy, wz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]]
        const [px, py, pz] = [vy * wz - vz * wy, vz * wx - vx * wz, vx * wy - vy * wx]
        const det = ux * px + uy * py + uz * pz
        if (Math.abs(det) < 1e-300) continue
        const [sx, sy, sz] = [x - points[a], y - points[a + 1], z - points[a + 2]]
        const u = (sx * px + sy * py + sz * pz) / det
        if (u < -1e-9 || u > 1 + 1e-9) continue
        const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux]
        const v = (vx * qx + vy * qy + vz * qz) / det
        if (v < -1e-9 || u + v > 1 + 1e-9) continue
        const far = (wx * qx + wy * qy + wz * qz) / det
        if (far < 0 || far >= this.far) continue
        this.far = far
        this.found = t
        this.parts[0] = 1 - u - v
        this.parts[1] = u
        this.parts[2] = v
      }
    }
    if (this.found < 0) return false
    this.at[0] = x + vx * this.far
    this.at[1] = y + vy * this.far
    this.at[2] = z + vz * this.far
    return true
  }
}

// spread puts two noughts between the ten digits of a number.
function spread(n) {
  let x = Math.max(0, Math.min(1023, Math.floor(n)))
  x = (x | (x << 16)) & 0x030000ff
  x = (x | (x << 8)) & 0x0300f00f
  x = (x | (x << 4)) & 0x030c30c3
  return (x | (x << 2)) & 0x09249249
}
