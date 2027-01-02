// tree.js: the triangles of a mesh in a tree of boxes, all in flat arrays, to ask very often what a ray meets and what is
// nearest: a texture asks some hundred thousand times. (geo/near.js answers the same for whole bodies, some times.)
const LEAF = 4 // triangles that are not divided any more
const STACK = new Int32Array(128)
const EDGE = 1e-7 // of a triangle: so far beyond its edge a ray meets it still
const PARTS = 16 // places along an axis where a node may be cut
const DEEP = 48 // cuts below one another: from there on each has as many on both sides
const [HOW_MANY, BOXED, COST] = [new Int32Array(PARTS), new Float64Array(PARTS * 6), new Float64Array(PARTS)]

export class Tree {
  // points are three numbers each, tris three of their numbers each.
  constructor(points, tris) {
    const count = tris.length / 3
    this.count = count
    this.met = [] // what the last ray went through
    this.order = Int32Array.from({ length: count }, (_, i) => i)
    const middles = new Float64Array(count * 3)
    const boxes = new Float64Array(count * 6)
    for (let t = 0; t < count; t++) {
      for (let k = 0; k < 3; k++) {
        const a = points[tris[t * 3] * 3 + k]
        const b = points[tris[t * 3 + 1] * 3 + k]
        const c = points[tris[t * 3 + 2] * 3 + k]
        boxes[t * 6 + k] = Math.min(a, b, c)
        boxes[t * 6 + 3 + k] = Math.max(a, b, c)
        middles[t * 3 + k] = (a + b + c) / 3
      }
    }
    // A node is its box, and then its first triangle and how many it has, or its second half and 0: the first half comes
    // right after it.
    this.boxes = []
    this.links = []
    if (count) this.divide(0, count, middles, boxes)
    this.boxes = Float64Array.from(this.boxes)
    this.links = Int32Array.from(this.links)
    this.sides = new Float64Array(count * 9) // of each triangle in its order: a corner, and the ways to the two others
    for (let i = 0; i < count; i++) {
      const t = this.order[i] * 3
      for (let k = 0; k < 3; k++) {
        const a = points[tris[t] * 3 + k]
        this.sides[i * 9 + k] = a
        this.sides[i * 9 + 3 + k] = points[tris[t + 1] * 3 + k] - a
        this.sides[i * 9 + 6 + k] = points[tris[t + 2] * 3 + k] - a
      }
    }
  }

  // divide makes the node of some triangles. It is cut where a ray would have the least to do with both halves: by how large their boxes are,
  // and how many triangles are in them. So the few large faces of a machine do not lie in one box with its thousands of small ones.
  divide(from, to, middles, boxes, deep = 0) {
    const { order } = this
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    const [least, most] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    for (let i = from; i < to; i++) {
      const t = order[i]
      for (let k = 0; k < 3; k++) {
        if (boxes[t * 6 + k] < box[k]) box[k] = boxes[t * 6 + k]
        if (boxes[t * 6 + 3 + k] > box[3 + k]) box[3 + k] = boxes[t * 6 + 3 + k]
        const m = middles[t * 3 + k]
        if (m < least[k]) least[k] = m
        if (m > most[k]) most[k] = m
      }
    }
    const node = this.links.length / 2
    this.boxes.push(...box)
    this.links.push(from, to - from)
    if (to - from <= LEAF) return
    const wide = most.map((n, k) => n - least[k])
    let middle = deep < DEEP ? this.parted(from, to, middles, boxes, least, wide) : 0
    if (!middle) {
      const axis = wide[0] >= wide[1] && wide[0] >= wide[2] ? 0 : wide[1] >= wide[2] ? 1 : 2
      middle = (from + to) >> 1
      if (wide[axis] > 0) this.halve(from, to - 1, middle, axis, middles)
    }
    this.links[node * 2 + 1] = 0
    this.divide(from, middle, middles, boxes, deep + 1)
    this.links[node * 2] = this.links.length / 2
    this.divide(middle, to, middles, boxes, deep + 1)
  }

  // parted puts those of some triangles first that lie on one side of the best cut, and gives where the others begin, or 0 where none is good.
  parted(from, to, middles, boxes, least, wide) {
    const { order } = this
    let best = { cost: Infinity, axis: -1, cut: 0 }
    for (let axis = 0; axis < 3; axis++) {
      if (!(wide[axis] > 0)) continue
      const by = (PARTS / wide[axis]) * (1 - 1e-9)
      HOW_MANY.fill(0)
      for (let b = 0; b < PARTS * 6; b++) BOXED[b] = b % 6 < 3 ? Infinity : -Infinity
      for (let i = from; i < to; i++) {
        const t = order[i]
        const b = Math.floor((middles[t * 3 + axis] - least[axis]) * by)
        HOW_MANY[b]++
        for (let k = 0; k < 3; k++) {
          if (boxes[t * 6 + k] < BOXED[b * 6 + k]) BOXED[b * 6 + k] = boxes[t * 6 + k]
          if (boxes[t * 6 + 3 + k] > BOXED[b * 6 + 3 + k]) BOXED[b * 6 + 3 + k] = boxes[t * 6 + 3 + k]
        }
      }
      // What each cut costs on its far side, and then on its near one.
      for (const way of [-1, 1]) {
        const own = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
        let many = 0
        for (let n = 0; n < PARTS - 1; n++) {
          const b = way < 0 ? PARTS - 1 - n : n
          many += HOW_MANY[b]
          for (let k = 0; k < 3; k++) {
            if (BOXED[b * 6 + k] < own[k]) own[k] = BOXED[b * 6 + k]
            if (BOXED[b * 6 + 3 + k] > own[3 + k]) own[3 + k] = BOXED[b * 6 + 3 + k]
          }
          const [x, y, z] = [own[3] - own[0], own[4] - own[1], own[5] - own[2]]
          const cost = many ? many * (x * y + y * z + z * x) : Infinity // one side has to have some
          if (way < 0) COST[b] = cost
          else if (cost + COST[b + 1] < best.cost) best = { cost: cost + COST[b + 1], axis, cut: b + 1 }
        }
      }
    }
    if (best.axis < 0) return 0
    const by = (PARTS / wide[best.axis]) * (1 - 1e-9)
    let at = from
    for (let i = from; i < to; i++) {
      const t = order[i]
      if (Math.floor((middles[t * 3 + best.axis] - least[best.axis]) * by) >= best.cut) continue
      order[i] = order[at]
      order[at++] = t
    }
    return at > from && at < to ? at : 0
  }

  // halve has all before `at` be no further along an axis than all behind it.
  halve(low, high, at, axis, middles) {
    const { order } = this
    while (low < high) {
      const pivot = middles[order[(low + high) >> 1] * 3 + axis]
      let i = low
      let j = high
      while (i <= j) {
        while (middles[order[i] * 3 + axis] < pivot) i++
        while (middles[order[j] * 3 + axis] > pivot) j--
        if (i > j) break
        const t = order[i]
        order[i++] = order[j]
        order[j--] = t
      }
      if (at <= j) high = j
      else if (at >= i) low = i
      else return
    }
  }

  // ray gives how far it is along a ray to the first triangle that it meets, no further than `most`, or Infinity. any will
  // do with the first one that comes. Which it is, is in hit, with the place on it in hitU and hitV.
  ray(x, y, z, dx, dy, dz, most, any = false) {
    const { boxes, links, sides } = this
    this.hit = -1
    if (!this.count) return Infinity
    const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz]
    let best = most
    let top = 0
    STACK[top++] = 0
    while (top) {
      const node = STACK[--top]
      const b = node * 6
      const x0 = (boxes[b] - x) * ix
      const x1 = (boxes[b + 3] - x) * ix
      const y0 = (boxes[b + 1] - y) * iy
      const y1 = (boxes[b + 4] - y) * iy
      const z0 = (boxes[b + 2] - z) * iz
      const z1 = (boxes[b + 5] - z) * iz
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1))
      const far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))
      if (!(far >= 0 && near <= far && near < best)) continue
      const size = links[node * 2 + 1]
      if (!size) {
        STACK[top++] = links[node * 2]
        STACK[top++] = node + 1
        continue
      }
      for (let i = links[node * 2]; i < links[node * 2] + size; i++) {
        const s = i * 9
        const ax = sides[s + 3]
        const ay = sides[s + 4]
        const az = sides[s + 5]
        const bx = sides[s + 6]
        const by = sides[s + 7]
        const bz = sides[s + 8]
        const px = dy * bz - dz * by
        const py = dz * bx - dx * bz
        const pz = dx * by - dy * bx
        const det = ax * px + ay * py + az * pz
        if (det > -1e-20 && det < 1e-20) continue
        const inv = 1 / det
        const tx = x - sides[s]
        const ty = y - sides[s + 1]
        const tz = z - sides[s + 2]
        const u = (tx * px + ty * py + tz * pz) * inv
        if (u < 0 || u > 1) continue
        const qx = ty * az - tz * ay
        const qy = tz * ax - tx * az
        const qz = tx * ay - ty * ax
        const v = (dx * qx + dy * qy + dz * qz) * inv
        if (v < 0 || u + v > 1) continue
        const d = (bx * qx + by * qy + bz * qz) * inv
        if (d <= 0 || d >= best) continue
        best = d
        this.hit = this.order[i]
        this.hitU = u
        this.hitV = v
        if (any) return best
      }
    }
    return this.hit < 0 ? Infinity : best
  }

  // through finds all triangles that a ray meets, no further than `most`: how many they are. They are in `met`, the nearest first, each
  // { far, t, u, v }, and those of two that are as far in the order of their numbers. None slips through between two triangles, and one
  // that goes through their edge meets both. What is in there is written over the next time.
  through(x, y, z, dx, dy, dz, most) {
    const { boxes, links, sides, met } = this
    let count = 0
    if (!this.count) return count
    const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz]
    let top = 0
    STACK[top++] = 0
    while (top) {
      const node = STACK[--top]
      const b = node * 6
      const x0 = (boxes[b] - x) * ix
      const x1 = (boxes[b + 3] - x) * ix
      const y0 = (boxes[b + 1] - y) * iy
      const y1 = (boxes[b + 4] - y) * iy
      const z0 = (boxes[b + 2] - z) * iz
      const z1 = (boxes[b + 5] - z) * iz
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1))
      const far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))
      if (!(far >= 0 && near <= far && near < most)) continue
      const size = links[node * 2 + 1]
      if (!size) {
        STACK[top++] = links[node * 2]
        STACK[top++] = node + 1
        continue
      }
      for (let i = links[node * 2]; i < links[node * 2] + size; i++) {
        const s = i * 9
        const ax = sides[s + 3]
        const ay = sides[s + 4]
        const az = sides[s + 5]
        const bx = sides[s + 6]
        const by = sides[s + 7]
        const bz = sides[s + 8]
        const px = dy * bz - dz * by
        const py = dz * bx - dx * bz
        const pz = dx * by - dy * bx
        const det = ax * px + ay * py + az * pz
        if (det > -1e-20 && det < 1e-20) continue
        const inv = 1 / det
        const tx = x - sides[s]
        const ty = y - sides[s + 1]
        const tz = z - sides[s + 2]
        const u = (tx * px + ty * py + tz * pz) * inv
        if (u < -EDGE || u > 1 + EDGE) continue
        const qx = ty * az - tz * ay
        const qy = tz * ax - tx * az
        const qz = tx * ay - ty * ax
        const v = (dx * qx + dy * qy + dz * qz) * inv
        if (v < -EDGE || u + v > 1 + EDGE) continue
        const d = (bx * qx + by * qy + bz * qz) * inv
        if (d <= 0 || d >= most) continue
        // They are few: each goes to its place among those that are there.
        const one = (met[count] ??= { far: 0, t: 0, u: 0, v: 0 })
        Object.assign(one, { far: d, t: this.order[i], u, v })
        let to = count++
        for (; to && (met[to - 1].far > d || (met[to - 1].far === d && met[to - 1].t > one.t)); to--) met[to] = met[to - 1]
        met[to] = one
      }
    }
    return count
  }

  // nearest finds the triangle that is nearest to a place: its number, with the place on it in hitU and hitV and how far it
  // is in far.
  nearest(x, y, z) {
    const { boxes, links, sides } = this
    let best = Infinity
    this.hit = -1
    const away = (node) => {
      const b = node * 6
      const dx = Math.max(boxes[b] - x, 0, x - boxes[b + 3])
      const dy = Math.max(boxes[b + 1] - y, 0, y - boxes[b + 4])
      const dz = Math.max(boxes[b + 2] - z, 0, z - boxes[b + 5])
      return dx * dx + dy * dy + dz * dz
    }
    const stack = this.count ? [0] : []
    while (stack.length) {
      const node = stack.pop()
      if (away(node) >= best) continue
      const size = links[node * 2 + 1]
      if (!size) {
        const [one, two] = [node + 1, links[node * 2]]
        if (away(one) < away(two)) stack.push(two, one)
        else stack.push(one, two)
        continue
      }
      for (let i = links[node * 2]; i < links[node * 2] + size; i++) {
        const s = i * 9
        const p = [x - sides[s], y - sides[s + 1], z - sides[s + 2]]
        const a = [sides[s + 3], sides[s + 4], sides[s + 5]]
        const b = [sides[s + 6], sides[s + 7], sides[s + 8]]
        const [u, v] = onto(p, a, b)
        const d = (p[0] - a[0] * u - b[0] * v) ** 2 + (p[1] - a[1] * u - b[1] * v) ** 2 + (p[2] - a[2] * u - b[2] * v) ** 2
        if (d >= best) continue
        best = d
        this.hit = this.order[i]
        this.hitU = u
        this.hitV = v
      }
    }
    this.far = Math.sqrt(best)
    return this.hit
  }
}

// onto is the place of the triangle 0, a, b that is nearest to p: its parts of a and of b.
function onto(p, a, b) {
  const dot = (m, n) => m[0] * n[0] + m[1] * n[1] + m[2] * n[2]
  const [aa, ab, bb, pa, pb] = [dot(a, a), dot(a, b), dot(b, b), dot(p, a), dot(p, b)]
  const det = aa * bb - ab * ab
  if (det > 0) {
    const [u, v] = [(bb * pa - ab * pb) / det, (aa * pb - ab * pa) / det]
    if (u >= 0 && v >= 0 && u + v <= 1) return [u, v]
  }
  const part = (n) => Math.min(1, Math.max(0, n || 0))
  const c = b.map((n, k) => n - a[k])
  const t = part((dot(p, c) - dot(a, c)) / dot(c, c))
  let [best, least] = [null, Infinity]
  for (const [u, v] of [[part(pa / aa), 0], [0, part(pb / bb)], [1 - t, t]]) {
    const d = (p[0] - a[0] * u - b[0] * v) ** 2 + (p[1] - a[1] * u - b[1] * v) ** 2 + (p[2] - a[2] * u - b[2] * v) ** 2
    if (d < least) [best, least] = [[u, v], d]
  }
  return best
}
