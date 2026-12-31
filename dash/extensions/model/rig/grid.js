// grid.js: bodies as cells of a grid that are filled or not, to find what form they have: where their legs part, where an
// arm ends and where it leaves the trunk. fit.js reads a skeleton out of it.
import { clamp } from '../geo/vec.js'

const FINE = 110 // cells along the longest side
const EDGE = 2 // empty ones all around
const OFF = [1.37e-4, 0, 2.71e-4]

export class Grid {
  // bodies are { positions, index } in the scene; box is what of the scene the grid is about.
  constructor(bodies, box, fine = FINE) {
    const size = box.max.map((n, k) => n - box.min[k])
    this.cell = Math.max(...size, 1e-9) / fine
    this.low = box.min.map((n) => n - EDGE * this.cell)
    this.many = size.map((n) => Math.ceil(n / this.cell) + 2 * EDGE)
    const [nx, ny, nz] = this.many
    this.count = nx * ny * nz
    this.steps = [1, nx, nx * ny] // from a cell to the next one along each axis
    this.full = new Uint8Array(this.count)
    for (const body of bodies) this.fill(body)
  }

  // fill goes up through a body in columns and fills what lies between where a column goes in and where it comes out.
  fill({ positions, index }) {
    const { low, cell, many, full } = this
    const [nx, ny, nz] = many
    const columns = new Map()
    // A hair beside the middle of the cells, where no edge of a body lies.
    const at = (corner, k) => (positions[corner * 3 + k] - low[k]) / cell - 0.5 + OFF[k]
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
      const [ax, az, bx, bz, cx, cz] = [at(a, 0), at(a, 2), at(b, 0), at(b, 2), at(c, 0), at(c, 2)]
      const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
      if (Math.abs(area) < 1e-12) continue
      const [ay, by, cy] = [at(a, 1), at(b, 1), at(c, 1)]
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(nx - 1, Math.max(ax, bx, cx)); x++) {
        for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= Math.min(nz - 1, Math.max(az, bz, cz)); z++) {
          const u = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / area
          const v = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / area
          if (u < 0 || v < 0 || u + v > 1) continue
          const key = z * nx + x
          if (!columns.has(key)) columns.set(key, [])
          columns.get(key).push([u * ay + v * by + (1 - u - v) * cy, area > 0 ? -1 : 1])
        }
      }
    }
    for (const [key, list] of columns) {
      list.sort((a, b) => a[0] - b[0])
      const [x, z] = [key % nx, Math.floor(key / nx)]
      let deep = 0
      list.forEach(([y, by], i) => {
        // What looks down is gone in by, what looks up is gone out by; a body inside out is one all the same.
        deep += by
        const next = list[i + 1]
        if (!deep || !next) return
        for (let k = Math.max(0, Math.ceil(y)); k <= Math.min(ny - 1, next[0]); k++) full[(z * ny + k) * nx + x] = 1
      })
    }
  }

  number = (x, y, z) => (z * this.many[1] + y) * this.many[0] + x
  placeOf = (i) => {
    const [nx, ny] = this.many
    return [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
  }

  // spot is where the middle of a cell is in the scene; cellAt the other way.
  spot = (i) => this.placeOf(i).map((n, k) => this.low[k] + (n + 0.5) * this.cell)
  cellAt = (p) => this.number(...p.map((n, k) => Math.round((n - this.low[k]) / this.cell - 0.5)))
  level = (y) => clamp(Math.round((y - this.low[1]) / this.cell - 0.5), 0, this.many[1] - 1)
  height = (level) => this.low[1] + (level + 0.5) * this.cell

  // slice calls work(i, x, z) for the filled cells of a level.
  slice(level, work) {
    const [nx, , nz] = this.many
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      const i = this.number(x, level, z)
      if (this.full[i]) work(i, x, z)
    }
  }

  // away is how far every filled cell is from some of them, through filled ones, in cells; Infinity where there is no way.
  // within(i) false keeps out of a cell.
  away(from, within = () => true) {
    const { full } = this
    const far = new Float32Array(this.count).fill(Infinity)
    const [, up, deep] = this.steps
    const ways = []
    for (const z of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const x of [-1, 0, 1]) if (x || y || z) ways.push([x + y * up + z * deep, Math.hypot(x, y, z)])
    // The nearest first, in rows of a part of a cell.
    const rows = [[]]
    for (const i of from) {
      far[i] = 0
      rows[0].push(i)
    }
    for (let row = 0; row < rows.length; row++) {
      const list = rows[row] ?? []
      for (let n = 0; n < list.length; n++) {
        const i = list[n]
        if (Math.floor(far[i] * 2) < row) continue
        for (const [way, long] of ways) {
          const j = i + way
          const now = Math.fround(far[i] + long)
          if (!full[j] || now >= far[j] || !within(j)) continue
          far[j] = now
          const to = Math.floor(now * 2)
          ;(rows[to] ??= []).push(j)
        }
      }
      rows[row] = undefined
    }
    return far
  }

  // parts numbers what hangs together among the cells that within(i) says: { of, sizes }, of[i] being 0 for the others.
  parts(within) {
    const of = new Int32Array(this.count)
    const sizes = [0]
    const [, up, deep] = this.steps
    for (let i = 0; i < this.count; i++) {
      if (!this.full[i] || of[i] || !within(i)) continue
      const number = sizes.length
      const stack = [i]
      of[i] = number
      let size = 0
      while (stack.length) {
        const at = stack.pop()
        size++
        for (const way of [1, -1, up, -up, deep, -deep]) {
          const next = at + way
          if (!this.full[next] || of[next] || !within(next)) continue
          of[next] = number
          stack.push(next)
        }
      }
      sizes.push(size)
    }
    return { of, sizes }
  }
}

// joined fills lines of cells between parts of a body that do not touch, so that there is a way from each to the others.
export function joined(grid) {
  const { of, sizes } = grid.parts(() => true)
  if (sizes.length < 3) return grid
  const skins = sizes.map(() => [])
  const [, up, deep] = grid.steps
  for (let i = 0; i < grid.count; i++) {
    if (of[i] && [1, -1, up, -up, deep, -deep].some((way) => !grid.full[i + way])) skins[of[i]].push(grid.placeOf(i))
  }
  const main = sizes.indexOf(Math.max(...sizes))
  const left = new Set(sizes.keys())
  left.delete(0)
  left.delete(main)
  const near = new Map([...left].map((n) => [n, nearestOf(skins[n], skins[main])]))
  while (left.size) {
    // The one that is nearest to what hangs together so far comes next.
    const next = [...left].reduce((a, b) => (near.get(b).far < near.get(a).far ? b : a))
    const { from, to, far } = near.get(next)
    for (let t = 0; t <= far * 2 + 1; t++) {
      const [x, y, z] = from.map((n, k) => Math.round(n + ((to[k] - n) * t) / (far * 2 + 1)))
      grid.full[grid.number(x, y, z)] = 1
    }
    left.delete(next)
    for (const n of left) {
      const one = nearestOf(skins[n], skins[next])
      if (one.far < near.get(n).far) near.set(n, one)
    }
  }
  return grid
}

// nearestOf is where two lists of cells come nearest to one another; of long lists only some cells are looked at.
function nearestOf(one, two) {
  let best = { far: Infinity }
  const [a, b] = [Math.ceil(one.length / 600), Math.ceil(two.length / 3000)]
  for (let i = 0; i < one.length; i += a) {
    const [x, y, z] = one[i]
    for (let j = 0; j < two.length; j += b) {
      const to = two[j]
      const far = Math.hypot(x - to[0], y - to[1], z - to[2])
      if (far < best.far) best = { far, from: one[i], to }
    }
  }
  return best
}

// middleOf is the middle of some cells.
export function middleOf(grid, cells) {
  const sum = [0, 0, 0]
  for (const i of cells) grid.placeOf(i).forEach((n, k) => (sum[k] += n))
  return sum.map((n, k) => grid.low[k] + (n / cells.length + 0.5) * grid.cell)
}

// lineOf is the line through the middle of a limb, from its end inwards: [{ at, far, wide }], far being the way from the
// end and wide how thick it is there, as the radius of a disc. within says which cells there are.
export function lineOf(grid, end, within, most = Infinity) {
  const far = grid.away([end], within)
  const rows = []
  for (let i = 0; i < grid.count; i++) if (far[i] < most) (rows[Math.floor(far[i] / STEP)] ??= []).push(i)
  return Array.from(rows, (cells, n) => (cells ? { at: middleOf(grid, cells), far: (n + 0.5) * STEP * grid.cell, wide: Math.sqrt(cells.length / STEP / Math.PI) * grid.cell } : null)).filter(Boolean)
}
const STEP = 1.5 // cells

// along is where a line is after some way of it.
export function along(line, far) {
  const i = line.findIndex((one) => one.far >= far)
  if (i <= 0) return line.at(i).at
  const [a, b] = [line[i - 1], line[i]]
  const t = (far - a.far) / (b.far - a.far)
  return a.at.map((n, k) => n + (b.at[k] - n) * t)
}
