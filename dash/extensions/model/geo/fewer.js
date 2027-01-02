// fewer.js: a body with fewer faces that looks as much as it did as so many can: of all edges the one goes first whose
// loss moves the surface least, by the sum of the squares of how far a point is from the planes that met there (Garland
// and Heckbert). Open rims, the borders of materials and tags, the seams of the uvs and sharp edges keep their lines.
import { CREASE, cut } from './body.js'
import { Work } from './fit.js'
import { piecesOf } from './pieces.js'
import { Surface } from './surface.js'
import { RAD } from './vec.js'

const FIRM = 20 // how much more it counts that a line keeps its place than a face
const THIN = 0.02 // of its longest side: narrower no triangle becomes that was not so before
const [FREE, LINE, CORNER] = [0, 1, 2]

// fewer gives a body with as many triangles as `to` says, or about as many when no more can go. With clean each of its pieces
// keeps a form of its own: no edge goes that would move the piece by more than that part of how thick it is, so that a bolt
// among larger things stays one or keeps the body from coming down to so few. thin is how narrow a triangle may become against
// its longest side.
export function fewer(body, to, { clean = 0, thin = THIN } = {}) {
  const of = cut(body)
  if (of.faces.length <= to) return body
  const on = new Surface(of)
  const work = new Work(on, () => {}, null)
  const { corners, points } = on
  const sharp = Math.cos(Math.min(100, Math.max(30, of.crease ?? CREASE)) * RAD)
  const sums = new Float64Array(on.count * 10)
  // How far a point may go at the most, squared, and how much all counts that says where it belongs.
  const most = clean ? goesIn(of, on.count, clean) : null
  const mass = new Float64Array(on.count)
  const add = (i, n, d, much) => {
    addPlane(sums, i, n, d, much)
    mass[i] += much
  }
  const turn = new Float64Array(on.faces * 3)
  for (let f = 0; f < on.faces; f++) {
    const v = on.areaOf(f, points)
    const size = Math.hypot(...v)
    if (!(size > 0)) continue
    const n = v.map((one) => one / size)
    turn.set(n, f * 3)
    const i = corners[f * 3] * 3
    const d = -(n[0] * points[i] + n[1] * points[i + 1] + n[2] * points[i + 2])
    for (let k = 0; k < 3; k++) add(corners[f * 3 + k], n, d, size / 6)
  }
  // What each point is: free, on a line that keeps its place, or where such lines meet or end.
  const kind = new Uint8Array(on.count)
  const lines = new Uint8Array(on.count)
  const line = (c, d) => {
    if (d < 0 || work.border(c, d)) return true
    const [f, g] = [on.owner[c] * 3, on.owner[d] * 3]
    return turn[f] * turn[g] + turn[f + 1] * turn[g + 1] + turn[f + 2] * turn[g + 2] < sharp
  }
  for (let c = 0; c < on.used; c++) {
    const [a, b] = [corners[c], corners[on.after(c)]]
    const d = on.edgeAt(b, a)
    if ((d >= 0 && a > b) || !line(c, d)) continue
    lines[a]++
    lines[b]++
    // The line counts as a wall that stands on each of its faces.
    const way = [0, 1, 2].map((k) => points[b * 3 + k] - points[a * 3 + k])
    const long = Math.hypot(...way)
    for (const one of [c, d]) {
      if (one < 0 || !(long > 0)) continue
      const f = on.owner[one] * 3
      const n = [way[1] * turn[f + 2] - way[2] * turn[f + 1], way[2] * turn[f] - way[0] * turn[f + 2], way[0] * turn[f + 1] - way[1] * turn[f]].map((v) => v / long)
      const off = -(n[0] * points[a * 3] + n[1] * points[a * 3 + 1] + n[2] * points[a * 3 + 2])
      for (const i of [a, b]) add(i, n, off, long * long * FIRM)
    }
  }
  for (let i = 0; i < on.count; i++) kind[i] = lines[i] === 0 ? FREE : lines[i] === 2 ? LINE : CORNER

  const heap = new Heap()
  const age = new Uint32Array(on.count)
  const place = new Float64Array(3)
  const sum = new Float64Array(10)
  const plain = on.area / Math.max(1, on.faces)
  // cost is what it costs to have an edge be a point, and where that is best: in `place`.
  const cost = (a, b) => {
    for (let k = 0; k < 10; k++) sum[k] = sums[a * 10 + k] + sums[b * 10 + k]
    const p = on.points
    const [ka, kb] = [kind[a], kind[b]]
    const far = (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2
    let best = Infinity
    const look = (x, y, z) => {
      const e = off(sum, x, y, z)
      if (e < best) {
        best = e
        place[0] = x
        place[1] = y
        place[2] = z
      }
    }
    if (ka === kb) {
      if (ka === CORNER) return Infinity
      if (ka !== FREE || !solved(sum, p, a, b, far, look)) look((p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2, (p[a * 3 + 2] + p[b * 3 + 2]) / 2)
    }
    if (ka >= kb) look(p[a * 3], p[a * 3 + 1], p[a * 3 + 2])
    if (kb >= ka) look(p[b * 3], p[b * 3 + 1], p[b * 3 + 2])
    if (most && best > most[a] * (mass[a] + mass[b])) return Infinity
    // Where all is flat the shortest edge goes first, so that the triangles stay even.
    return Math.max(best, 0) + far * plain * 1e-6
  }
  const offer = (a, b) => {
    const much = cost(a, b)
    if (much < Infinity) heap.push(much, a, b, age[a] + age[b])
  }
  for (let c = 0; c < on.used; c++) {
    const [a, b] = [corners[c], corners[on.after(c)]]
    if (a < b || on.edgeAt(b, a) < 0) offer(a, b)
  }
  const touched = { add() {} }
  while (on.whole > to && heap.pop()) {
    const { a, b } = heap
    if (on.gone[a] || on.gone[b] || age[a] + age[b] !== heap.age) continue
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (c < 0 && d < 0) continue
    if (kind[a] && kind[b] && !(c < 0 || d < 0 || work.border(c, d) || steep(on, c, d, sharp))) continue
    cost(a, b)
    if (!free(on, a, b, c, d, place, thin)) continue
    const p = on.points
    const way = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k])
    const t = Math.min(1, Math.max(0, way.reduce((all, n, k) => all + n * (place[k] - p[a * 3 + k]), 0) / (way.reduce((all, n) => all + n * n, 0) || 1)))
    work.draw(a, b, t, touched)
    on.points.set(place, b * 3)
    for (let k = 0; k < 10; k++) sums[b * 10 + k] += sums[a * 10 + k]
    mass[b] += mass[a]
    kind[b] = Math.max(kind[a], kind[b])
    age[b]++
    for (const i of work.around(b)) offer(b, i)
  }
  on.settle()
  return on.body()
}

// goesIn is for each point of a body the square of how far it may go, by the piece that it is of.
function goesIn(of, count, clean) {
  const out = new Float64Array(count)
  for (const { faces, thick } of piecesOf(of)) for (const f of faces) for (const i of of.faces[f]) out[i] = (thick * clean) ** 2
  return out
}

function addPlane(sums, i, [a, b, c], d, much) {
  const o = i * 10
  sums[o] += a * a * much
  sums[o + 1] += a * b * much
  sums[o + 2] += a * c * much
  sums[o + 3] += a * d * much
  sums[o + 4] += b * b * much
  sums[o + 5] += b * c * much
  sums[o + 6] += b * d * much
  sums[o + 7] += c * c * much
  sums[o + 8] += c * d * much
  sums[o + 9] += d * d * much
}

// off is how far a place is from all the planes of a sum, squared.
const off = (q, x, y, z) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9]

// solved looks at the place that is nearest to all the planes, when there is one, not far from the edge.
function solved(q, p, a, b, far, look) {
  const [xx, xy, xz, , yy, yz, , zz] = q
  const [c0, c1, c2] = [yy * zz - yz * yz, xz * yz - xy * zz, xy * yz - xz * yy]
  const det = xx * c0 + xy * c1 + xz * c2
  const size = (xx + yy + zz) / 3
  if (!(Math.abs(det) > size * size * size * 1e-5)) return false
  const [rx, ry, rz] = [-q[3], -q[6], -q[8]]
  const x = (c0 * rx + c1 * ry + c2 * rz) / det
  const y = (c1 * rx + (xx * zz - xz * xz) * ry + (xy * xz - xx * yz) * rz) / det
  const z = (c2 * rx + (xy * xz - xx * yz) * ry + (xx * yy - xy * xy) * rz) / det
  const [mx, my, mz] = [0, 1, 2].map((k) => (p[a * 3 + k] + p[b * 3 + k]) / 2)
  if ((x - mx) ** 2 + (y - my) ** 2 + (z - mz) ** 2 > far) return false
  look(x, y, z)
  return true
}

function steep(on, c, d, limit) {
  const [u, v] = [on.areaOf(on.owner[c], on.points), on.areaOf(on.owner[d], on.points)]
  return u[0] * v[0] + u[1] * v[1] + u[2] * v[2] < limit * Math.hypot(...u) * Math.hypot(...v)
}

// free says whether an edge may become a point there: the body stays whole, and none of its faces turns over or thin.
function free(on, a, b, c, d, [x, y, z], thin) {
  const { corners, owner, next, head, stamp, points: p } = on
  const mark = (on.now += 2)
  for (let e = head[a]; e >= 0; e = next[e]) for (const n of [on.after(e), on.before(e)]) stamp[corners[n]] = mark
  let both = 0
  for (let e = head[b]; e >= 0; e = next[e]) {
    for (const n of [on.after(e), on.before(e)]) {
      if (stamp[corners[n]] !== mark) continue
      stamp[corners[n]] = mark + 1
      both++
    }
  }
  if (both !== (c < 0 || d < 0 ? 1 : 2)) return false
  for (const [own, other] of [[a, b], [b, a]]) {
    for (let e = head[own]; e >= 0; e = next[e]) {
      const [i, j] = [corners[on.after(e)], corners[on.before(e)]]
      if (i === other || j === other) continue
      const was = on.areaOf(owner[e], p)
      const [ux, uy, uz] = [p[i * 3] - x, p[i * 3 + 1] - y, p[i * 3 + 2] - z]
      const [vx, vy, vz] = [p[j * 3] - x, p[j * 3 + 1] - y, p[j * 3 + 2] - z]
      const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
      const size = Math.hypot(nx, ny, nz)
      const long = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2)
      // A thin one may stay as thin as it was.
      if ((size < long * thin && size < thinOf(p, corners[e], i, j) * long) || was[0] * nx + was[1] * ny + was[2] * nz < 0.3 * size * Math.hypot(...was)) return false
    }
  }
  return true
}

// thinOf is how wide a triangle is against its longest side.
function thinOf(p, a, b, c) {
  const [ux, uy, uz] = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]]
  const [vx, vy, vz] = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]]
  const long = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2)
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / (long || 1)
}

// Heap gives the least of many first: { much, a, b, age } after pop().
class Heap {
  constructor() {
    this.size = 0
    this.muchs = new Float64Array(1 << 16)
    this.data = new Int32Array(3 << 16)
  }

  push(much, a, b, age) {
    if (this.size === this.muchs.length) {
      const [muchs, data] = [new Float64Array(this.size * 2), new Int32Array(this.size * 6)]
      muchs.set(this.muchs)
      data.set(this.data)
      Object.assign(this, { muchs, data })
    }
    let i = this.size++
    while (i > 0) {
      const up = (i - 1) >> 1
      if (!this.less(much, a, b, up)) break
      this.move(up, i)
      i = up
    }
    this.put(i, much, a, b, age)
  }

  // Of two that cost the same the one with the lower numbers goes first, whatever order they came in.
  less(much, a, b, i) {
    return much < this.muchs[i] || (much === this.muchs[i] && (a < this.data[i * 3] || (a === this.data[i * 3] && b < this.data[i * 3 + 1])))
  }

  put(i, much, a, b, age) {
    this.muchs[i] = much
    this.data[i * 3] = a
    this.data[i * 3 + 1] = b
    this.data[i * 3 + 2] = age
  }

  move(from, to) {
    this.put(to, this.muchs[from], this.data[from * 3], this.data[from * 3 + 1], this.data[from * 3 + 2])
  }

  pop() {
    if (!this.size) return false
    const { muchs, data } = this
    this.much = muchs[0]
    this.a = data[0]
    this.b = data[1]
    this.age = data[2]
    const n = --this.size
    if (!n) return true
    const [much, a, b, age] = [muchs[n], data[n * 3], data[n * 3 + 1], data[n * 3 + 2]]
    let i = 0
    for (;;) {
      let down = i * 2 + 1
      if (down >= n) break
      if (down + 1 < n && this.less(muchs[down + 1], data[down * 3 + 3], data[down * 3 + 4], down)) down++
      if (this.less(much, a, b, down)) break
      this.move(down, i)
      i = down
    }
    this.put(i, much, a, b, age)
    return true
  }
}
