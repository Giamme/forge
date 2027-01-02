// volume.js: a body as what it fills: which places of a grid lie inside it, and where the lines of the grid go through its
// skin. That asks nothing of how it is put together: its parts may overlap, its holes are closed. From there comes another
// mesh of the same form (remeshed), nearly all of it even quads, and how far any place is from the body (distanceOf), for
// the joins that run softly into one another.
//
// The places of the grid stand half a step from the middle of the body's own place, on both sides alike, so that a body
// that mirrors itself gets a mesh that does. A line goes through a triangle or past it by a rule that has no gaps between
// two triangles; how often it has gone in and out by then says whether a place is inside.
//
// A mesh of a million faces needs a grid of some hundred million places, nearly all of them far from the skin. So of each row
// of places only those are written down where it goes in or out (turns): what a mesh is made of costs as much as it has faces.
import { topOf } from './groups.js'
import { Links, Places } from './links.js'
import { ON, onTriangle } from './surface.js'
import { Tree } from './tree.js'

const LARGEST = 24_000_000 // places of a grid that is asked for all of them, and lines that go through any grid one way
// Of a step: lines so near beside a triangle are asked about too. Without that a line that runs along an edge may be of neither of
// its triangles, by a rounding, and a whole layer of the body is not seen. Whoever asks for it gets it: the meshes of up to
// 250000 faces (remesh.js) stay as they always were, also the few that got fewer faces than were asked for because of it.
export const HAIR = 1e-7
const FEW = 24 // places on a line that are put in order one by one

// closedUp gives triangles whose every hole has a lid: a fan from the middle of its rim. What has no hole stays as it is.
// lids says how many there are, and gap how large they are together: next to nothing where only a sliver was missing.
export function closedUp(points, index) {
  if (isShut(points.length / 3, index)) return { points, index, lids: 0, gap: 0 }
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

// isShut says whether each edge is gone along as often one way as the other. One that goes nowhere counts for a hole here.
function isShut(count, index) {
  const links = new Links(count, index.length / 2 + 8)
  const more = new Int32Array(index.length)
  for (let i = 0; i < index.length; i++) {
    const [a, b] = [index[i], index[i % 3 === 2 ? i - 2 : i + 1]]
    if (a === b) return false
    more[links.of(a, b)] += a < b ? 1 : -1
  }
  return more.every((n) => n === 0)
}

// Volume is a body in a grid whose steps are about `step` long; each axis has its own, so that the body's sides lie in the
// middle between two places.
export class Volume {
  constructor(points, index, step, margin = 1, hair = 0) {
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
    this.wanted = step
    this.hair = hair
    this.within(Math.max(nx * ny, ny * nz, nz * nx))
    this.strides = [1, nx, nx * ny]
    this.lines = [0, 1, 2].map((axis) => this.through(axis))
    this.rows = this.turnsIn()
  }

  // within sees to it that there is room for so much.
  within(size) {
    if (size > LARGEST) throw new Error(`steps of ${Number(this.wanted.toPrecision(2))} m make a grid of ${this.across.join(' x ')}: take longer ones`)
  }

  // inside says of every place whether it is, one after the other: for a grid that is small enough for that.
  get inside() {
    if (this.all) return this.all
    const [nx, ny, nz] = this.across
    this.within(nx * ny * nz)
    this.all = new Uint8Array(nx * ny * nz)
    const { start, turns } = this.rows
    for (let row = 0; row < ny * nz; row++) for (let n = start[row]; n < start[row + 1]; n += 2) this.all.fill(1, row * nx + turns[n], row * nx + turns[n + 1])
    return this.all
  }

  at = (k, i) => (this.low[k] + i + 0.5) * this.step[k]

  // spot is where the place of a number lies: how many steps along each axis.
  spot = (at) => [at % this.across[0], Math.floor(at / this.across[0]) % this.across[1], Math.floor(at / this.strides[2])]

  // through finds where the lines along an axis go through triangles: of each line, one after the other, the places, which
  // triangle it was, and whether it goes in (1) or out (-1).
  through(axis) {
    const { points, index, low, across, step, hair } = this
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
      const [fromU, toU] = [Math.ceil(Math.min(au, bu, cu) / step[u] - 0.5 - hair) - low[u], Math.floor(Math.max(au, bu, cu) / step[u] - 0.5 + hair) - low[u]]
      const [fromV, toV] = [Math.ceil(Math.min(av, bv, cv) / step[v] - 0.5 - hair) - low[v], Math.floor(Math.max(av, bv, cv) / step[v] - 0.5 + hair) - low[v]]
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
    const before = (a, b) => places[a] - places[b] || ways[b] - ways[a] || a - b
    for (let line = 0; line + 1 < start.length; line++) {
      if (start[line + 1] - start[line] > FEW) order.subarray(start[line], start[line + 1]).sort(before)
      else for (let n = start[line] + 1; n < start[line + 1]; n++) {
        const one = order[n]
        let to = n
        for (; to > start[line] && before(one, order[to - 1]) < 0; to--) order[to] = order[to - 1]
        order[to] = one
      }
    }
    const out = { start, places: new Float64Array(order.length), triangles: new Int32Array(order.length), ways: new Int8Array(order.length) }
    for (let n = 0; n < order.length; n++) {
      out.places[n] = places[order[n]]
      out.triangles[n] = triangles[order[n]]
      out.ways[n] = ways[order[n]]
    }
    return out
  }

  // turnsIn gives for each row of places along x where it comes in and where it goes out: { start, turns }. Those of row r
  // are turns[start[r]] up to start[r + 1], the first place that is inside, the first that is not any more, and so on.
  turnsIn() {
    const { across, step } = this
    // What a line of x goes by is y and z, so that its number is that of the row: see through.
    const { start: from, places, ways } = this.lines[0]
    const start = new Int32Array(from.length)
    const turns = []
    const near = step[0] * 1e-7
    for (let row = 0; row + 1 < from.length; row++) {
      const end = from[row + 1]
      let [deep, was] = [0, false]
      let next = 0 // the first place of the row that was not looked at
      // Between two places where the line goes through the skin nothing changes: only those beside such a one are looked at.
      for (let n = from[row], m = n; n < end; n++) {
        const at = Math.floor(places[n] / step[0] - 0.5) - this.low[0]
        for (let i = Math.max(next, at - 1); i <= at + 2 && i < across[0]; i++) {
          const x = this.at(0, i)
          while (m < end && places[m] < x - near) deep += ways[m++]
          // A place right in the skin is inside, whichever side of the body that is.
          let touches = deep !== 0
          for (let k = m, d = deep; !touches && k < end && places[k] <= x + near; k++) touches = (d += ways[k]) !== 0
          if (touches !== was) turns.push(i)
          was = touches
          next = i + 1
        }
      }
      if (was) turns.push(across[0])
      start[row + 1] = turns.length
    }
    return { start, turns: Int32Array.from(turns) }
  }

  // meets is where the line along an axis goes in or out for good between a place, x, y and z, and the next: in at and triangle.
  meets(axis, x, y, z) {
    const { across, step } = this
    const line = axis === 0 ? z * across[1] + y : axis === 1 ? x * across[2] + z : y * across[0] + x
    const { start, places, triangles, ways } = this.lines[axis]
    const low = this.at(axis, axis === 0 ? x : axis === 1 ? y : z)
    const high = low + step[axis]
    let deep = 0
    this.met = (low + high) / 2
    this.triangle = -1
    for (let n = start[line]; n < start[line + 1] && places[n] <= high + step[axis] * 1e-6; n++) {
      const was = deep
      deep += ways[n]
      if (places[n] < low - step[axis] * 1e-6 || (was === 0) === (deep === 0)) continue
      this.met = Math.min(high, Math.max(low, places[n]))
      this.triangle = triangles[n]
      return
    }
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
const known = []

// Round an edge along each axis lie four cells: which edge of each it is, going round.
const ROUND = [0, 1, 2].map((axis) => {
  const [u, v] = [1 << ((axis + 1) % 3), 1 << ((axis + 2) % 3)]
  return [u | v, v, 0, u].map((corner) => EDGE.get(corner * 3 + axis))
})

// sheetsOf says for a cell, whose corners inside are the bits of a number, which of its edges the skin goes through in one
// sheet: a number for each edge, or -1.
function sheetsOf(bits) {
  if (known[bits]) return known[bits]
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
  known[bits] = out.map((n, i) => (n < 0 ? -1 : roots.indexOf(topOf(out, i))))
  return known[bits]
}

// isIn says whether a place of a row is inside.
function isIn({ start, turns }, row, x) {
  let n = start[row]
  const end = start[row + 1]
  while (n < end && turns[n] <= x) n++
  return ((n - start[row]) & 1) === 1
}

// plain fills what would have two parts of the skin meet in an edge: four places round one square of which two across from
// one another are inside. Of those that it fills others may come, so it looks round them again.
function plain(volume) {
  let more = crossed(volume)
  for (let round = 1; more.size; round++) {
    volume.rows = filled(volume, more)
    if (round === 64) return
    more = crossedAt(volume, more)
  }
}

// crossed are the places that are missing round such squares, in all of a volume, by row and place in it.
function crossed({ across: [nx, ny, nz], rows }) {
  const more = new Set()
  const miss = (row, x) => more.add(row * nx + x)
  const has = (row) => rows.start[row + 1] > rows.start[row]
  for (let z = 0, row = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++, row++) {
      const [up, on] = [y + 1 < ny, z + 1 < nz]
      if (has(row) && up) crossedBeside(rows, row, row + 1, miss)
      if (has(row) && on) crossedBeside(rows, row, row + ny, miss)
      if (up && on && ((has(row) && has(row + ny + 1)) || (has(row + 1) && has(row + ny)))) crossedRound(rows, [row, row + 1, row + ny, row + ny + 1], miss)
    }
  }
  return more
}

// crossedBeside looks at two rows side by side: where both turn at one place, and not the same way.
function crossedBeside({ start, turns }, row, next, miss) {
  let [a, b] = [start[row], start[next]]
  while (a < start[row + 1] && b < start[next + 1]) {
    if (turns[a] < turns[b]) a++
    else if (turns[b] < turns[a]) b++
    else {
      const [here, there] = [(a - start[row]) & 1, (b - start[next]) & 1] // whether they are inside before that
      const x = turns[a]
      if (here !== there) here ? (miss(row, x), miss(next, x - 1)) : (miss(row, x - 1), miss(next, x))
      a++
      b++
    }
  }
}

// crossedRound looks at four rows round one line: where the first and the last are inside and the others are not, or the other
// way round.
function crossedRound({ start, turns }, four, miss) {
  const at = four.map((row) => start[row])
  const isInside = [0, 0, 0, 0]
  const next = (k) => (at[k] < start[four[k] + 1] ? turns[at[k]] : Infinity) // where a row turns next
  for (;;) {
    let x = Math.min(next(0), next(1), next(2), next(3))
    if (x === Infinity) return
    for (let k = 0; k < 4; k++) {
      if (next(k) !== x) continue
      isInside[k] ^= 1
      at[k]++
    }
    if (isInside[0] !== isInside[3] || isInside[1] !== isInside[2] || isInside[0] === isInside[1]) continue
    const end = Math.min(next(0), next(1), next(2), next(3))
    for (; x < end; x++) for (const k of isInside[0] ? [1, 2] : [0, 3]) miss(four[k], x)
  }
}

// crossedAt are the same, only round some places.
function crossedAt({ across: [nx, ny, nz], strides, rows }, list) {
  const more = new Set()
  const has = (at) => isIn(rows, Math.floor(at / nx), at % nx)
  const look = (at, u, v) => {
    const [a, b, c, d] = [has(at), has(at + u), has(at + v), has(at + u + v)]
    if (a === d && b === c && a !== b) for (const one of a ? [at + u, at + v] : [at, at + u + v]) more.add(one)
  }
  const [sx, sy, sz] = strides
  const near = new Set()
  for (const one of list) for (const back of [0, sx, sy, sz, sx + sy, sy + sz, sx + sz]) near.add(one - back)
  for (const at of near) {
    const [x, y, z] = [at % nx, Math.floor(at / nx) % ny, Math.floor(at / sz)]
    if (x + 1 < nx && y + 1 < ny) look(at, sx, sy)
    if (y + 1 < ny && z + 1 < nz) look(at, sy, sz)
    if (x + 1 < nx && z + 1 < nz) look(at, sx, sz)
  }
  return more
}

// filled are the rows of a volume with some places more in them.
function filled({ across: [nx], rows: { start, turns } }, list) {
  const byRow = new Map()
  for (const at of list) {
    const row = Math.floor(at / nx)
    byRow.has(row) ? byRow.get(row).push(at % nx) : byRow.set(row, [at % nx])
  }
  const next = new Int32Array(start.length)
  const out = []
  for (let row = 0; row + 1 < start.length; row++) {
    const more = byRow.get(row)
    if (!more) for (let n = start[row]; n < start[row + 1]; n++) out.push(turns[n])
    else {
      // Where one is filled it turns before it and after it; what turns twice does not turn.
      const own = new Set(turns.subarray(start[row], start[row + 1]))
      for (const x of more) for (const at of [x, x + 1]) own.delete(at) || own.add(at)
      out.push(...[...own].sort((a, b) => a - b))
    }
    next[row + 1] = out.length
  }
  return { start: next, turns: Int32Array.from(out) }
}

// Where two rows are not the same: from which place on, up to which, and so on. It goes on from one such stretch to the next.
class Apart {
  constructor({ start, turns }) {
    Object.assign(this, { start, turns })
  }

  // of begins with two rows; a second one that there is not is empty.
  of(row, next) {
    const { start } = this
    this.a = start[row]
    this.b = next + 1 < start.length ? start[next] : 0
    this.ends = [start[row + 1], next + 1 < start.length ? start[next + 1] : 0]
    this.on()
  }

  // on has `x` be the next place where they are not the same, and `end` the first after it where they are again.
  on() {
    this.x = this.turn()
    this.end = this.x === Infinity ? Infinity : this.turn()
  }

  turn() {
    const { turns, ends } = this
    for (;;) {
      const one = this.a < ends[0] ? turns[this.a] : Infinity
      const two = this.b < ends[1] ? turns[this.b] : Infinity
      if (one === Infinity && two === Infinity) return Infinity
      if (one <= two) this.a++
      if (two <= one) this.b++
      if (one !== two) return Math.min(one, two)
    }
  }

  // step goes one place on.
  step() {
    if (++this.x >= this.end) this.on()
  }
}

// facesIn is how many faces the skin of a volume will have: one for each two places side by side with the skin between them.
export function facesIn(volume) {
  plain(volume)
  const { across: [, ny], rows } = volume // prettier-ignore
  const apart = new Apart(rows)
  let sum = rows.turns.length
  for (let row = 0; row + 1 < rows.start.length; row++) for (const next of [row + 1, row + ny]) for (apart.of(row, next); apart.x < Infinity; apart.on()) sum += apart.end - apart.x
  return sum
}

// Cells are those of a grid that the skin of its volume goes through: each has a point for every sheet of the skin in it, by the
// numbers that they come in.
class Cells {
  constructor({ across, rows }, many) {
    this.ny = across[1]
    this.rows = rows
    this.cells = new Places(many)
    this.bits = new Uint8Array(many * 2 + 64) // of each cell which of its corners are inside,
    this.pointsAt = new Int32Array((many * 2 + 64) * 4).fill(-1) // and the points of its sheets
    this.points = 0
  }

  // point is that of a cell for the sheet of one of its edges.
  point(x, y, z, edge) {
    const { bits, pointsAt } = this
    const cell = this.cells.of(x, y, z)
    if (!bits[cell]) bits[cell] = this.corners(x, y, z)
    const at = cell * 4 + sheetsOf(bits[cell])[edge]
    if (pointsAt[at] < 0) pointsAt[at] = this.points++
    return pointsAt[at]
  }

  corners(x, y, z) {
    const { rows, ny } = this
    let bits = 0
    for (let c = 0; c < 4; c++) {
      const own = z * ny + y + (c & 1) + (c & 2 ? ny : 0)
      if (isIn(rows, own, x)) bits |= 1 << (c * 2)
      if (isIn(rows, own, x + 1)) bits |= 2 << (c * 2)
    }
    return bits
  }
}

// skinned gives the skin of a volume as quads: { points, corners, sharp }, corners being four points for each of them. A point
// stands in the middle of where the lines go through the skin round it. Where the triangles there turn by more than `edge`
// degrees it stands in their corner, and sharp says so.
export function skinned(volume, edge = 0) {
  const many = facesIn(volume)
  const { across: [, ny], rows, step } = volume // prettier-ignore
  const { start, turns } = rows
  const corners = new Int32Array(many * 4)
  const places = new Float64Array(many * 3) // where the line of each face goes through the skin,
  const through = new Int32Array(many) // and through which triangle
  const cells = new Cells(volume, many)
  let count = 0
  const [up, on] = [new Apart(rows), new Apart(rows)]
  for (let row = 0; row + 1 < start.length; row++) {
    const [y, z] = [row % ny, Math.floor(row / ny)]
    let along = start[row]
    const end = start[row + 1]
    up.of(row, row + 1)
    on.of(row, row + ny)
    for (;;) {
      const x = Math.min(along < end ? turns[along] - 1 : Infinity, up.x, on.x)
      if (x === Infinity) break
      const isInside = isIn(rows, row, x)
      for (let axis = 0; axis < 3; axis++) {
        if ((axis === 0 ? (along < end ? turns[along] - 1 : -1) : axis === 1 ? up.x : on.x) !== x) continue
        if (axis === 0) along++
        else if (axis === 1) up.step()
        else on.step()
        volume.meets(axis, x, y, z)
        places[count * 3] = axis === 0 ? volume.met : volume.at(0, x)
        places[count * 3 + 1] = axis === 1 ? volume.met : volume.at(1, y)
        places[count * 3 + 2] = axis === 2 ? volume.met : volume.at(2, z)
        through[count] = volume.triangle
        // The four cells round the edge.
        const [du, dv] = [(axis + 1) % 3, (axis + 2) % 3]
        for (let k = 0; k < 4; k++) {
          const [back, down] = [k === 0 || k === 3, k < 2]
          const own = cells.point(x - (back && du === 0) - (down && dv === 0), y - (back && du === 1) - (down && dv === 1), z - (back && du === 2) - (down && dv === 2), ROUND[axis][k])
          corners[count * 4 + (isInside ? k : 3 - k)] = own
        }
        count++
      }
    }
  }
  return cornered({ places, through, corners, count: cells.points }, volume, edge, step)
}

// cornered finds where the points of a skin stand, by where the lines of the faces round them go through it.
function cornered({ places, through, corners, count }, { points: old, index }, edge, step) {
  const points = new Float64Array(count * 3)
  // The faces round each point, one after the other.
  const start = new Int32Array(count + 1)
  for (let c = 0; c < corners.length; c++) start[corners[c] + 1]++
  for (let i = 0; i < count; i++) start[i + 1] += start[i]
  const around = new Int32Array(corners.length)
  const next = start.slice()
  for (let c = 0; c < corners.length; c++) around[next[corners[c]]++] = c >> 2
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      let sum = 0
      for (let n = start[i]; n < start[i + 1]; n++) sum += places[around[n] * 3 + k]
      points[i * 3 + k] = sum / (start[i + 1] - start[i])
    }
  }
  const sharp = new Uint8Array(count)
  if (!(edge > 0)) return { points, corners, sharp }
  const limit = Math.cos((edge * Math.PI) / 180)
  const looks = normalsOf(old, index, through)
  for (let i = 0; i < count; i++) {
    let turns = false
    for (let n = start[i]; n < start[i + 1] && !turns; n++) {
      const a = around[n]
      if (through[a] < 0) continue
      for (let m = n; m < start[i + 1] && !turns; m++) {
        const b = around[m]
        turns = through[b] >= 0 && looks[a * 3] * looks[b * 3] + looks[a * 3 + 1] * looks[b * 3 + 1] + looks[a * 3 + 2] * looks[b * 3 + 2] < limit
      }
    }
    if (!turns) continue
    const planes = []
    for (let n = start[i]; n < start[i + 1]; n++) if (through[around[n]] >= 0) planes.push([...places.subarray(around[n] * 3, around[n] * 3 + 3), ...looks.subarray(around[n] * 3, around[n] * 3 + 3)])
    const to = cornerOf(planes, [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])
    if (to.some((n, k) => Math.abs(n - points[i * 3 + k]) > step[k] * 1.5)) continue
    sharp[i] = 1
    for (let k = 0; k < 3; k++) points[i * 3 + k] = to[k]
  }
  return { points, corners, sharp }
}

// normalsOf are where some triangles look, three numbers each: nothing for -1.
function normalsOf(p, index, list) {
  const out = new Float64Array(list.length * 3)
  for (let n = 0; n < list.length; n++) {
    if (list[n] < 0) continue
    const [a, b, c] = [index[list[n] * 3] * 3, index[list[n] * 3 + 1] * 3, index[list[n] * 3 + 2] * 3]
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const size = Math.hypot(x, y, z) || 1
    out[n * 3] = x / size
    out[n * 3 + 1] = y / size
    out[n * 3 + 2] = z / size
  }
  return out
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
