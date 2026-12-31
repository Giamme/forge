// volume.js: a body as what it fills: which places of a grid lie inside it, and where the lines of the grid go through its
// skin. That asks nothing of how it is put together: its parts may overlap, its holes are closed. From there comes another
// mesh of the same form (remeshed), nearly all of it even quads, and how far any place is from the body (distanceOf), for
// the joins that run softly into one another.
//
// The places of the grid stand half a step from the middle of the body's own place, on both sides alike, so that a body
// that mirrors itself gets a mesh that does. A line goes through a triangle or past it by a rule that has no gaps between
// two triangles; how often it has gone in and out by then says whether a place is inside.
import { topOf } from './groups.js'
import { ON, onTriangle } from './surface.js'
import { Tree } from './tree.js'

const LARGEST = 24_000_000 // places of a grid

// closedUp gives triangles whose every hole has a lid: a fan from the middle of its rim. What has no hole stays as it is.
// lids says how many there are, and gap how large they are together: next to nothing where only a sliver was missing.
export function closedUp(points, index) {
  const count = points.length / 3
  const open = new Map() // an edge, one way less the other -> how often
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [index[i + k], index[i + ((k + 1) % 3)]]
      const [key, back] = [a * count + b, b * count + a]
      const has = open.get(back)
      if (has) has === 1 ? open.delete(back) : open.set(back, has - 1)
      else open.set(key, (open.get(key) ?? 0) + 1)
    }
  }
  if (!open.size) return { points, index, lids: 0, gap: 0 }
  // Every point of what is left is come to as often as it is left, so that all of it falls into rings.
  const from = new Map()
  for (const [key, many] of open) for (let n = 0; n < many; n++) from.set(Math.floor(key / count), [...(from.get(Math.floor(key / count)) ?? []), key % count])
  const [out, more] = [Array.from(points), Array.from(index)]
  let [lids, gap] = [0, 0]
  for (const start of from.keys()) {
    while (from.get(start)?.length) {
      const ring = [start]
      let at = from.get(start).pop()
      while (at !== start) {
        ring.push(at)
        at = from.get(at).pop()
      }
      const middle = out.length / 3
      for (let k = 0; k < 3; k++) out.push(ring.reduce((sum, i) => sum + points[i * 3 + k], 0) / ring.length)
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]
        more.push(b, a, middle)
        const [u, v] = [[0, 1, 2].map((k) => out[a * 3 + k] - out[middle * 3 + k]), [0, 1, 2].map((k) => out[b * 3 + k] - out[middle * 3 + k])]
        gap += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
      })
      lids++
    }
  }
  return { points: out, index: Uint32Array.from(more), lids, gap }
}

// Volume is a body in a grid whose steps are about `step` long; each axis has its own, so that the body's sides lie in the
// middle between two places.
export class Volume {
  constructor(points, index, step, margin = 1) {
    const closed = closedUp(points, index)
    this.points = closed.points
    this.index = closed.index
    this.lids = closed.lids
    const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    for (let i = 0; i < this.points.length; i++) {
      low[i % 3] = Math.min(low[i % 3], this.points[i])
      high[i % 3] = Math.max(high[i % 3], this.points[i])
    }
    this.step = [0, 1, 2].map((k) => {
      const most = Math.max(Math.abs(low[k]), Math.abs(high[k]), 1e-9)
      const size = most / Math.max(1, Math.round(most / step))
      return Math.abs(size / step - 1) < 0.25 ? size : step
    })
    this.low = low.map((n, k) => Math.floor(n / this.step[k] - 0.5) - margin)
    this.across = high.map((n, k) => Math.ceil(n / this.step[k] - 0.5) + margin - this.low[k] + 1)
    const [nx, ny, nz] = this.across
    if (nx * ny * nz > LARGEST) throw new Error(`steps of ${Number(step.toPrecision(2))} m make a grid of ${nx} x ${ny} x ${nz}: take longer ones`)
    this.strides = [1, nx, nx * ny]
    this.inside = new Uint8Array(nx * ny * nz)
    this.lines = [0, 1, 2].map((axis) => this.through(axis))
    this.fill()
  }

  at = (k, i) => (this.low[k] + i + 0.5) * this.step[k]

  // spot is where the place of a number lies: how many steps along each axis.
  spot = (at) => [at % this.across[0], Math.floor(at / this.across[0]) % this.across[1], Math.floor(at / this.strides[2])]

  // through finds where the lines along an axis go through triangles: of each line, one after the other, the places, which
  // triangle it was, and whether it goes in (1) or out (-1).
  through(axis) {
    const { points, index, low, across, step } = this
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const wide = across[u]
    const lines = []
    const [places, triangles, ways] = [[], [], []]
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t], index[t + 1], index[t + 2]]
      const [au, bu, cu] = [points[a * 3 + u], points[b * 3 + u], points[c * 3 + u]]
      const [av, bv, cv] = [points[a * 3 + v], points[b * 3 + v], points[c * 3 + v]]
      const area = (bu - au) * (cv - av) - (bv - av) * (cu - au)
      if (area === 0) continue
      const [fromU, toU] = [Math.ceil(Math.min(au, bu, cu) / step[u] - 0.5) - low[u], Math.floor(Math.max(au, bu, cu) / step[u] - 0.5) - low[u]]
      const [fromV, toV] = [Math.ceil(Math.min(av, bv, cv) / step[v] - 0.5) - low[v], Math.floor(Math.max(av, bv, cv) / step[v] - 0.5) - low[v]]
      if (fromU > toU || fromV > toV) continue
      const way = area > 0 ? 1 : -1
      for (let j = fromV; j <= toV; j++) {
        const y = (low[v] + j + 0.5) * step[v]
        for (let i = fromU; i <= toU; i++) {
          const x = (low[u] + i + 0.5) * step[u]
          const [p, q, r] = [side(b, c, bu, bv, cu, cv, x, y), side(c, a, cu, cv, au, av, x, y), side(a, b, au, av, bu, bv, x, y)]
          if (Math.sign(p) !== way || Math.sign(q) !== way || Math.sign(r) !== way) continue
          const all = p + q + r
          const parts = Number.isFinite(1 / all) && Math.abs(all) > 1e-290 ? [p / all, q / all, r / all] : [1 / 3, 1 / 3, 1 / 3]
          lines.push(j * wide + i)
          places.push(points[a * 3 + axis] * parts[0] + points[b * 3 + axis] * parts[1] + points[c * 3 + axis] * parts[2])
          triangles.push(t / 3)
          ways.push(-way) // a triangle that looks along the axis is where the line goes out
        }
      }
    }
    // Side by side by their lines, and on each line from below to above.
    const start = new Int32Array(across[u] * across[v] + 1)
    for (const line of lines) start[line + 1]++
    for (let i = 1; i < start.length; i++) start[i] += start[i - 1]
    const next = start.slice()
    const order = new Int32Array(lines.length)
    lines.forEach((line, i) => (order[next[line]++] = i))
    for (let line = 0; line + 1 < start.length; line++) if (start[line + 1] - start[line] > 1) order.subarray(start[line], start[line + 1]).sort((a, b) => places[a] - places[b] || ways[b] - ways[a] || a - b)
    return { start, places: Float64Array.from(order, (i) => places[i]), triangles: Int32Array.from(order, (i) => triangles[i]), ways: Int8Array.from(order, (i) => ways[i]) }
  }

  // fill says of each place whether it is inside. Lines along x have the say.
  fill() {
    const { across, strides, inside } = this
    const { start, places, ways } = this.lines[0]
    // What a line of x goes by is y and z: see through.
    for (let line = 0; line + 1 < start.length; line++) {
      const [from, end] = [start[line], start[line + 1]]
      if (from === end) continue
      const row = (line % across[1]) * strides[1] + Math.floor(line / across[1]) * strides[2]
      let [deep, n] = [0, from]
      for (let i = 0; i < across[0]; i++) {
        const x = this.at(0, i)
        const near = this.step[0] * 1e-7
        while (n < end && places[n] < x - near) deep += ways[n++]
        // A place right in the skin is inside, whichever side of the body that is.
        let touches = deep !== 0
        for (let m = n, d = deep; !touches && m < end && places[m] <= x + near; m++) touches = (d += ways[m]) !== 0
        if (touches) inside[row + i] = 1
      }
    }
  }

  // meets is where the line along an axis goes in or out for good between a place and the next: { at, triangle }.
  meets(axis, place) {
    const { across, strides, step } = this
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const of = (k) => Math.floor(place / strides[k]) % across[k]
    const { start, places, triangles, ways } = this.lines[axis]
    const line = of(v) * across[u] + of(u)
    const low = this.at(axis, of(axis))
    const high = low + step[axis]
    let deep = 0
    let best = null
    for (let n = start[line]; n < start[line + 1] && places[n] <= high + step[axis] * 1e-6; n++) {
      const was = deep
      deep += ways[n]
      if (places[n] < low - step[axis] * 1e-6 || (was === 0) === (deep === 0)) continue
      best ??= { at: Math.min(high, Math.max(low, places[n])), triangle: triangles[n] }
    }
    return best ?? { at: (low + high) / 2, triangle: -1 }
  }
}

// side says on which side of the line from a to b a place is. It gives just the opposite for the line from b to a, also
// for a place on it, so that of two triangles that share an edge exactly one has each place of it.
function side(a, b, ax, ay, bx, by, x, y) {
  if (a > b) return -side(b, a, bx, by, ax, ay, x, y)
  const d = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
  if (d !== 0) return d
  // On the line: as if the place were a hair to the right, and then a hair up.
  return by !== ay ? (by > ay ? -1e-300 : 1e-300) : bx > ax ? 1e-300 : -1e-300
}

// ---- a mesh of it --------------------------------------------------------------------------------------------

// The twelve edges of a cell: the corner where each begins, and its axis. A corner is a number whose bits are x, y and z.
const EDGES = [0, 1, 2].flatMap((axis) => [0, 1, 2, 3, 4, 5, 6, 7].filter((corner) => !(corner & (1 << axis))).map((corner) => [corner, axis]))
const EDGE = new Map(EDGES.map(([corner, axis], n) => [corner * 3 + axis, n]))
const known = new Map()

// sheetsOf says for a cell, whose corners inside are the bits of a number, which of its edges the skin goes through in one
// sheet: a number for each edge, or -1.
function sheetsOf(bits) {
  if (known.has(bits)) return known.get(bits)
  const has = (corner) => (bits >> corner) & 1
  const out = EDGES.map(([corner, axis], n) => (has(corner) !== has(corner | (1 << axis)) ? n : -1))
  for (let axis = 0; axis < 3; axis++) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    for (const base of [0, 1 << axis]) {
      const around = [base * 3 + u, (base | (1 << u)) * 3 + v, (base | (1 << v)) * 3 + u, base * 3 + v].map((key) => EDGE.get(key)).filter((n) => out[n] >= 0)
      for (const n of around.slice(1)) out[topOf(out, n)] = topOf(out, around[0])
    }
  }
  const roots = [...new Set(out.map((n, i) => (n < 0 ? -1 : topOf(out, i))))].filter((n) => n >= 0)
  const sheets = out.map((n, i) => (n < 0 ? -1 : roots.indexOf(topOf(out, i))))
  known.set(bits, sheets)
  return sheets
}

// plain fills what would have two parts of the skin meet in an edge: four places round one square of which two across from
// one another are inside.
function plain({ inside, across, strides }) {
  const [nx, ny, nz] = across
  let list = null
  for (let round = 0; round < 64; round++) {
    const more = new Set()
    const look = (at, u, v) => {
      const [a, b, c, d] = [inside[at], inside[at + u], inside[at + v], inside[at + u + v]]
      if (a === d && b === c && a !== b) for (const one of a ? [at + u, at + v] : [at, at + u + v]) more.add(one)
    }
    const all = (at, x, y, z) => {
      if (x + 1 < nx && y + 1 < ny) look(at, strides[0], strides[1])
      if (y + 1 < ny && z + 1 < nz) look(at, strides[1], strides[2])
      if (x + 1 < nx && z + 1 < nz) look(at, strides[0], strides[2])
    }
    if (!list) {
      for (let z = 0, at = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, at++) all(at, x, y, z)
    } else {
      for (const at of list) all(at, at % nx, Math.floor(at / nx) % ny, Math.floor(at / strides[2]))
    }
    if (!more.size) return
    list = new Set()
    for (const at of more) {
      inside[at] = 1
      for (const back of [0, strides[0], strides[1], strides[2], strides[0] + strides[1], strides[1] + strides[2], strides[0] + strides[2]]) list.add(at - back)
    }
  }
}

// skinned gives the skin of a volume as quads: { points, faces, sharp }. A point stands in the middle of where the lines go
// through the skin round it. Where the triangles there turn by more than `edge` degrees it stands in their corner, and
// sharp says so.
export function skinned(volume, edge = 0) {
  const { inside, across, strides, step, points: old, index } = volume
  plain(volume)
  const [nx, ny] = across
  const points = []
  const many = []
  const sums = edge > 0 ? [] : null // of each point, what its corner is reckoned from
  const faces = []
  const numbers = new Map()
  const limit = Math.cos((edge * Math.PI) / 180)
  const cellOf = (at) => {
    let bits = 0
    for (let c = 0; c < 8; c++) if (inside[at + (c & 1 ? 1 : 0) + (c & 2 ? strides[1] : 0) + (c & 4 ? strides[2] : 0)]) bits |= 1 << c
    return sheetsOf(bits)
  }
  const place = [0, 0, 0]
  let normal = null
  const cells = new Map()
  const take = (cell, n) => {
    let sheets = cells.get(cell)
    if (!sheets) cells.set(cell, (sheets = cellOf(cell)))
    const key = cell * 8 + sheets[n]
    let i = numbers.get(key)
    if (i === undefined) {
      numbers.set(key, (i = many.length))
      points.push(0, 0, 0)
      many.push(0)
      sums?.push([])
    }
    for (let k = 0; k < 3; k++) points[i * 3 + k] += place[k]
    many[i]++
    if (sums && normal) sums[i].push([...place, ...normal])
    return i
  }
  for (let at = 0; at < inside.length; at++) {
    if (!inside[at] && !inside[at + 1] && !inside[at + strides[1]] && !inside[at + strides[2]]) continue
    for (let axis = 0; axis < 3; axis++) {
      const next = at + strides[axis]
      if (inside[at] === inside[next]) continue
      const { at: far, triangle } = volume.meets(axis, at)
      place[0] = volume.at(0, at % nx)
      place[1] = volume.at(1, Math.floor(at / nx) % ny)
      place[2] = volume.at(2, Math.floor(at / strides[2]))
      place[axis] = far
      normal = sums && triangle >= 0 ? normalOf(old, index, triangle) : null
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
      // The four cells round the edge, and where the edge lies in each.
      const [du, dv] = [strides[u], strides[v]]
      const [bu, bv] = [1 << u, 1 << v]
      const face = [take(at - du - dv, EDGE.get((bu | bv) * 3 + axis)), take(at - dv, EDGE.get(bv * 3 + axis)), take(at, EDGE.get(axis)), take(at - du, EDGE.get(bu * 3 + axis))]
      faces.push(inside[at] ? face : face.reverse())
    }
  }
  many.forEach((n, i) => {
    for (let k = 0; k < 3; k++) points[i * 3 + k] /= n
  })
  const sharp = new Uint8Array(many.length)
  if (sums) sums.forEach((planes, i) => {
    if (!planes.some((a) => planes.some((b) => a[3] * b[3] + a[4] * b[4] + a[5] * b[5] < limit))) return
    const to = cornerOf(planes, points.slice(i * 3, i * 3 + 3))
    if (to.some((n, k) => Math.abs(n - points[i * 3 + k]) > step[k] * 1.5)) return
    sharp[i] = 1
    for (let k = 0; k < 3; k++) points[i * 3 + k] = to[k]
  })
  return { points, faces, sharp }
}

function normalOf(points, index, t) {
  const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
  const [u, v] = [[0, 1, 2].map((k) => points[b + k] - points[a + k]), [0, 1, 2].map((k) => points[c + k] - points[a + k])]
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const size = Math.hypot(...n) || 1
  return n.map((one) => one / size)
}

// cornerOf is the place that lies on all of some planes as nearly as can be, and near `from` where they leave it open.
function cornerOf(planes, from) {
  const little = 1e-3
  const m = [little, 0, 0, little, 0, little] // xx xy xz yy yz zz
  const r = [0, 0, 0]
  for (const [x, y, z, a, b, c] of planes) {
    const d = a * (x - from[0]) + b * (y - from[1]) + c * (z - from[2])
    m[0] += a * a
    m[1] += a * b
    m[2] += a * c
    m[3] += b * b
    m[4] += b * c
    m[5] += c * c
    r[0] += a * d
    r[1] += b * d
    r[2] += c * d
  }
  const [xx, xy, xz, yy, yz, zz] = m
  const [p, q, s] = [yy * zz - yz * yz, xz * yz - xy * zz, xy * yz - xz * yy]
  const det = xx * p + xy * q + xz * s
  const out = [
    (p * r[0] + q * r[1] + s * r[2]) / det,
    (q * r[0] + (xx * zz - xz * xz) * r[1] + (xy * xz - xx * yz) * r[2]) / det,
    (s * r[0] + (xy * xz - xx * yz) * r[1] + (xx * yy - xy * xy) * r[2]) / det,
  ]
  return out.map((n, k) => n + from[k])
}

// ---- how far it is -------------------------------------------------------------------------------------------

// distanceOf gives how far any place is from a body, less than nothing inside it, as a function of x, y and z. It is worked
// out once for a grid with steps of about `step`, `reach` beyond its box, and read off between its places, so that it
// goes smoothly from one to the next: an edge comes out as round as a step is long.
export function distanceOf(points, index, step, reach) {
  const volume = new Volume(points, index, step, Math.ceil(reach / step) + 2)
  return readOff(volume, farsOf(volume))
}

// farsOf says of each place of a grid how far it is from the body. Beside the skin the tree is asked; further out each place
// takes what is nearest to one of its neighbours.
function farsOf(volume) {
  const { inside } = volume
  const far = new Float32Array(inside.length).fill(Infinity)
  const near = new Int32Array(inside.length).fill(-1) // which triangle that is, or -1 where it is not known yet
  let list = besideSkin(volume, far, near)
  while (list.length) {
    const found = Array.from(roundThose(volume, list, near), (at) => nearestFrom(volume, at, near))
    for (const { at, best, least } of found) {
      near[at] = best
      far[at] = least
    }
    list = found.map(({ at }) => at)
  }
  for (let at = 0; at < far.length; at++) if (inside[at]) far[at] = -far[at]
  return far
}

// besideSkin finds the places that have the skin between them and the next one, and how far each is from it.
function besideSkin(volume, far, near) {
  const { strides, inside } = volume
  const tree = new Tree(volume.points, volume.index)
  const out = []
  for (let at = 0; at < inside.length; at++) {
    const edge = [0, 1, 2].some((k) => (at + strides[k] < inside.length && inside[at] !== inside[at + strides[k]]) || (at >= strides[k] && inside[at] !== inside[at - strides[k]]))
    if (!edge) continue
    const [x, y, z] = volume.spot(at)
    tree.nearest(volume.at(0, x), volume.at(1, y), volume.at(2, z))
    far[at] = tree.far
    near[at] = tree.found
    out.push(at)
  }
  return out
}

// roundThose are the places next to some others of which it is not known yet how far they are.
function roundThose(volume, list, near) {
  const { across, strides } = volume
  const [nx, ny, nz] = across
  const out = new Set()
  for (const at of list) {
    const [x, y, z] = volume.spot(at)
    if (x > 0 && near[at - 1] < 0) out.add(at - 1)
    if (x + 1 < nx && near[at + 1] < 0) out.add(at + 1)
    if (y > 0 && near[at - strides[1]] < 0) out.add(at - strides[1])
    if (y + 1 < ny && near[at + strides[1]] < 0) out.add(at + strides[1])
    if (z > 0 && near[at - strides[2]] < 0) out.add(at - strides[2])
    if (z + 1 < nz && near[at + strides[2]] < 0) out.add(at + strides[2])
  }
  return out
}

// nearestFrom is the nearest to a place of the triangles that are nearest to those round it: { at, best, least }.
function nearestFrom(volume, at, near) {
  const { across, strides } = volume
  const [nx, ny, nz] = across
  const [x, y, z] = volume.spot(at)
  const those = new Set()
  for (let dz = z ? -1 : 0; dz <= (z + 1 < nz ? 1 : 0); dz++) for (let dy = y ? -1 : 0; dy <= (y + 1 < ny ? 1 : 0); dy++) for (let dx = x ? -1 : 0; dx <= (x + 1 < nx ? 1 : 0); dx++) {
    const one = near[at + dx + dy * strides[1] + dz * strides[2]]
    if (one >= 0) those.add(one)
  }
  let [best, least] = [-1, Infinity]
  for (const one of those) {
    const d = farTriangle(volume.points, volume.index, one, volume.at(0, x), volume.at(1, y), volume.at(2, z))
    if (d < least) [best, least] = [one, d]
  }
  return { at, best, least }
}

// readOff gives what the places of a grid say for any place, between them and beyond.
function readOff(volume, far) {
  const { across, strides, low } = volume
  const [nx, ny, nz] = across
  const [sx, sy, sz] = volume.step
  const [wx, wy, wz] = [new Float64Array(4), new Float64Array(4), new Float64Array(4)]
  return (x, y, z) => {
    const u = x / sx - 0.5 - low[0]
    const v = y / sy - 0.5 - low[1]
    const w = z / sz - 0.5 - low[2]
    const [a, b, c] = [Math.min(nx - 2.000001, Math.max(1, u)), Math.min(ny - 2.000001, Math.max(1, v)), Math.min(nz - 2.000001, Math.max(1, w))]
    const [i, j, k] = [Math.floor(a), Math.floor(b), Math.floor(c)]
    weights(wx, a - i)
    weights(wy, b - j)
    weights(wz, c - k)
    let sum = 0
    for (let r = 0; r < 4; r++) {
      for (let q = 0; q < 4; q++) {
        const o = i - 1 + (j + q - 1) * strides[1] + (k + r - 1) * strides[2]
        sum += (far[o] * wx[0] + far[o + 1] * wx[1] + far[o + 2] * wx[2] + far[o + 3] * wx[3]) * wy[q] * wz[r]
      }
    }
    return sum + Math.hypot((u - a) * sx, (v - b) * sy, (w - c) * sz)
  }
}

// weights are how much four places in a row count for one between the second and the third: those of a cubic B-spline.
function weights(out, t) {
  const s = 1 - t
  out[0] = (s * s * s) / 6
  out[1] = (3 * t * t * t - 6 * t * t + 4) / 6
  out[2] = (3 * s * s * s - 6 * s * s + 4) / 6
  out[3] = (t * t * t) / 6
}

function farTriangle(p, index, t, x, y, z) {
  const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
  onTriangle(x, y, z, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2])
  return Math.hypot(ON[0] - x, ON[1] - y, ON[2] - z)
}
