// sight.js: whether the way from one place to another goes through a body or out of it: what tells the ribs from the arm
// that hangs beside them. The triangles of the body lie in a tree of boxes, in the order of a line that fills space.
import { ON, onTriangle } from '../geo/surface.js'

const LEAF = 4

export class Sight {
  // points are three numbers each, corners three points a triangle.
  constructor(points, corners) {
    const count = corners.length / 3
    this.count = count
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < points.length; i++) {
      const k = i % 3
      if (points[i] < low[k]) low[k] = points[i]
      if (points[i] > high[k]) high[k] = points[i]
    }
    const fine = low.map((n, k) => 1023 / Math.max(high[k] - n, 1e-12))
    const keys = new Float64Array(count)
    for (let t = 0; t < count; t++) {
      let key = 0
      for (let k = 0; k < 3; k++) key |= spread(((points[corners[t * 3] * 3 + k] + points[corners[t * 3 + 1] * 3 + k] + points[corners[t * 3 + 2] * 3 + k]) / 3 - low[k]) * fine[k]) << k
      keys[t] = key * 2 ** 21 + t
    }
    keys.sort()
    this.at = new Float64Array(count * 9)
    this.order = Uint32Array.from(keys, (key) => key % 2 ** 21) // which triangle each of them is
    keys.forEach((key, i) => {
      const t = key % 2 ** 21
      for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) this.at[i * 9 + j * 3 + k] = points[corners[t * 3 + j] * 3 + k]
    })
    // The leaves are so many triangles in their order; each box above holds the two below it.
    this.leaves = 1
    while (this.leaves * LEAF < count) this.leaves *= 2
    this.boxes = new Float64Array(this.leaves * 2 * 6)
    for (let node = this.leaves * 2 - 1; node > 0; node--) {
      const box = node * 6
      for (let k = 0; k < 3; k++) [this.boxes[box + k], this.boxes[box + 3 + k]] = [Infinity, -Infinity]
      if (node >= this.leaves) {
        const from = (node - this.leaves) * LEAF
        for (let i = from * 3; i < Math.min(from + LEAF, count) * 3; i++) {
          for (let k = 0; k < 3; k++) {
            const n = this.at[i * 3 + k]
            if (n < this.boxes[box + k]) this.boxes[box + k] = n
            if (n > this.boxes[box + 3 + k]) this.boxes[box + 3 + k] = n
          }
        }
        continue
      }
      for (const child of [node * 2, node * 2 + 1]) {
        for (let k = 0; k < 3; k++) {
          this.boxes[box + k] = Math.min(this.boxes[box + k], this.boxes[child * 6 + k])
          this.boxes[box + 3 + k] = Math.max(this.boxes[box + 3 + k], this.boxes[child * 6 + 3 + k])
        }
      }
    }
    this.stack = new Int32Array(64)
    this.far = [] // where the way goes through the skin: how far along it, and whether out or in
    this.out = []
  }

  // meets finds where the way from a place to another goes through the skin, as parts of the way up to `most`.
  meets(px, py, pz, dx, dy, dz, most) {
    const { at, boxes, stack, far, out, leaves, count } = this
    far.length = out.length = 0
    const ix = 1 / dx
    const iy = 1 / dy
    const iz = 1 / dz
    let top = 0
    stack[top++] = 1
    while (top) {
      const node = stack[--top]
      const b = node * 6
      if (boxes[b] > boxes[b + 3]) continue // there is nothing in it
      const ax = (boxes[b] - px) * ix
      const bx = (boxes[b + 3] - px) * ix
      const ay = (boxes[b + 1] - py) * iy
      const by = (boxes[b + 4] - py) * iy
      const az = (boxes[b + 2] - pz) * iz
      const bz = (boxes[b + 5] - pz) * iz
      const near = Math.max(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), 0)
      const last = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz), most)
      if (!(near <= last)) continue
      if (node < leaves) {
        stack[top++] = node * 2
        stack[top++] = node * 2 + 1
        continue
      }
      const from = (node - leaves) * LEAF
      for (let t = from; t < from + LEAF && t < count; t++) {
        const i = t * 9
        const ux = at[i + 3] - at[i]
        const uy = at[i + 4] - at[i + 1]
        const uz = at[i + 5] - at[i + 2]
        const vx = at[i + 6] - at[i]
        const vy = at[i + 7] - at[i + 1]
        const vz = at[i + 8] - at[i + 2]
        const qx = dy * vz - dz * vy
        const qy = dz * vx - dx * vz
        const qz = dx * vy - dy * vx
        const det = ux * qx + uy * qy + uz * qz
        if (det < 1e-18 && det > -1e-18) continue
        const sx = px - at[i]
        const sy = py - at[i + 1]
        const sz = pz - at[i + 2]
        const u = (sx * qx + sy * qy + sz * qz) / det
        if (u < 0 || u > 1) continue
        const rx = sy * uz - sz * uy
        const ry = sz * ux - sx * uz
        const rz = sx * uy - sy * ux
        const v = (dx * rx + dy * ry + dz * rz) / det
        if (v < 0 || u + v > 1) continue
        const t1 = (vx * rx + vy * ry + vz * rz) / det
        if (t1 < 0 || t1 > most) continue
        far.push(t1)
        out.push(det < 0) // it looks the way that we go
      }
    }
    return far.length
  }

  // nearest is where on the skin the place is that is nearest to another: { triangle, parts, far }, parts being how much it is
  // each corner of that triangle.
  nearest(px, py, pz) {
    const { at, boxes, leaves, count } = this
    const p = [px, py, pz]
    const off = (node) => {
      let sum = 0
      for (let k = 0; k < 3; k++) sum += Math.max(boxes[node * 6 + k] - p[k], 0, p[k] - boxes[node * 6 + 3 + k]) ** 2
      return sum
    }
    let best = { far: Infinity, triangle: 0, parts: [1, 0, 0] }
    const go = (node, far) => {
      if (!(far < best.far)) return
      if (node < leaves) {
        const [a, b] = [off(node * 2), off(node * 2 + 1)]
        if (a <= b) go(node * 2, a), go(node * 2 + 1, b)
        else go(node * 2 + 1, b), go(node * 2, a)
        return
      }
      for (let t = (node - leaves) * LEAF; t < Math.min((node - leaves + 1) * LEAF, count); t++) {
        const i = t * 9
        onTriangle(px, py, pz, at[i], at[i + 1], at[i + 2], at[i + 3], at[i + 4], at[i + 5], at[i + 6], at[i + 7], at[i + 8])
        const sum = (px - ON[0]) ** 2 + (py - ON[1]) ** 2 + (pz - ON[2]) ** 2
        if (sum < best.far) best = { far: sum, triangle: this.order[t], parts: [ON[3], ON[4], ON[5]] }
      }
    }
    if (count) go(1, off(1))
    return { ...best, far: Math.sqrt(best.far) }
  }

  // outside is which part of the way between two places inside a body lies outside of it, from 0 to 1.
  outside(px, py, pz, dx, dy, dz) {
    const many = this.meets(px, py, pz, dx, dy, dz, 1)
    if (!many) return 0
    const { far, out } = this
    const order = many === 1 ? [0] : Array.from({ length: many }, (_, i) => i).sort((a, b) => far[a] - far[b])
    let [deep, sum, since] = [1, 0, 0]
    for (const i of order) {
      if (deep <= 0) sum += far[i] - since
      since = far[i]
      deep += out[i] ? -1 : 1
    }
    return deep <= 0 ? sum + 1 - since : sum
  }
}

// spread puts two empty bits between the ten bits of a number.
function spread(n) {
  let x = Math.max(0, Math.min(1023, Math.floor(n)))
  x = (x | (x << 16)) & 0x030000ff
  x = (x | (x << 8)) & 0x0300f00f
  x = (x | (x << 4)) & 0x030c30c3
  return (x | (x << 2)) & 0x09249249
}
