// packing.js: sets flat pieces side by side into one square, all in the size that they have to one another and a little
// apart. Each is turned so that its box is small, and lies on those below it as near as its outline lets it.
import { leftOf } from './vec.js'

const COLUMNS = 320 // in which the outlines are told, across the square
const TRIES = [0.86, 0.93, 1, 1.08, 1.17, 1.28] // widths of the square that are tried, against what would hold all if none were lost

// packed gives the places of the points of some pieces in a square from 0 to 1: a list for each. A piece is { uv, rims }:
// two numbers a point, and the points at the ends of the lines around it. margin is a part of the square.
export function packed(pieces, margin) {
  const all = pieces.map(upright)
  const whole = Math.sqrt(all.reduce((sum, { wide, high }) => sum + wide * high, 0)) || 1
  const gap = margin * whole * 1.08
  const room = Math.sqrt(all.reduce((sum, { wide, high }) => sum + (wide + gap) * (high + gap), 0))
  const widest = Math.max(...all.map(({ wide, high }) => Math.min(wide, high))) + gap
  const middling = all.map(({ wide, high }) => Math.min(wide, high)).sort((a, b) => a - b)[all.length >> 1] + gap
  const cell = Math.min(room / COLUMNS, Math.max(middling / 3, room / 2048))
  const order = all.map((_, i) => i).sort((a, b) => Math.max(all[b].wide, all[b].high) - Math.max(all[a].wide, all[a].high) || all[b].wide * all[b].high - all[a].wide * all[a].high || a - b)
  const outlines = all.map((one) => [0, 1, 2, 3].map((turn) => outline(one, turn, cell, gap)))
  let best = null
  for (const part of all.length > 1 ? TRIES : [1]) {
    const width = Math.max(room * part, widest)
    if (best && width >= best.side) break
    const tried = laidIn(outlines, order, Math.ceil(width / cell), cell)
    if (!best || tried.side < best.side) best = tried
  }
  // One that is long and alone lies as it does: the square is as wide as that.
  return all.map((one, i) => {
    const { turn, x, y } = best.places[i]
    const { uv, wide, high } = one
    const out = new Float64Array(uv.length)
    for (let k = 0; k < uv.length; k += 2) {
      const [u, v] = turnedBy(turn, uv[k], uv[k + 1], wide, high)
      out[k] = Math.min(1, Math.max(0, (u + x + gap / 2) / best.side))
      out[k + 1] = Math.min(1, Math.max(0, (v + y + gap / 2) / best.side))
    }
    return out
  })
}

const turnedBy = (turn, u, v, wide, high) => (turn === 0 ? [u, v] : turn === 1 ? [high - v, u] : turn === 2 ? [wide - u, high - v] : [v, wide - u])

// upright turns a piece so that the box around it is the smallest, and sets it at 0, 0. One that hardly gains by it stays
// as it is.
export function upright({ uv, rims }) {
  const hull = hullOf(uv, rims)
  const box = (c, s) => {
    const out = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [x, y] of hull) {
      const [u, v] = [x * c + y * s, y * c - x * s]
      out[0] = Math.min(out[0], u)
      out[1] = Math.min(out[1], v)
      out[2] = Math.max(out[2], u)
      out[3] = Math.max(out[3], v)
    }
    return out
  }
  let best = { c: 1, s: 0, box: box(1, 0) }
  const size = ([a, b, c, d]) => (c - a) * (d - b)
  let least = size(best.box) * 0.985
  for (let i = 0; i < hull.length; i++) {
    const [[ax, ay], [bx, by]] = [hull[i], hull[(i + 1) % hull.length]]
    const long = Math.hypot(bx - ax, by - ay)
    if (!(long > 0)) continue
    const [c, s] = [(bx - ax) / long, (by - ay) / long]
    const own = box(c, s)
    if (size(own) >= least) continue
    best = { c, s, box: own }
    least = size(own) * (1 - 1e-9)
  }
  const out = new Float64Array(uv.length)
  for (let k = 0; k < uv.length; k += 2) {
    out[k] = uv[k] * best.c + uv[k + 1] * best.s - best.box[0]
    out[k + 1] = uv[k + 1] * best.c - uv[k] * best.s - best.box[1]
  }
  return { uv: out, rims, wide: best.box[2] - best.box[0], high: best.box[3] - best.box[1] }
}

// hullOf is the outline of some points without its dents, counter-clockwise.
function hullOf(uv, rims) {
  const own = rims.length ? [...new Set(rims)] : Array.from({ length: uv.length / 2 }, (_, i) => i)
  const points = own.map((i) => [uv[i * 2], uv[i * 2 + 1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (points.length < 3) return points
  const half = (list) => {
    const out = []
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2), out.at(-1)]
        if (leftOf(a, b, p) > 0) break
        out.pop()
      }
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(points), ...half(points.reverse())]
}

// outline tells of a piece, turned by so many quarters, how low and how high it goes in each column, with half the gap
// around it.
function outline({ uv, rims, wide, high }, turn, cell, gap) {
  const [w, h] = turn % 2 ? [high, wide] : [wide, high]
  const columns = Math.max(1, Math.ceil((w + gap) / cell - 1e-9))
  const low = new Float64Array(columns).fill(Infinity)
  const top = new Float64Array(columns).fill(-Infinity)
  const reach = gap / 2
  for (let i = 0; i < rims.length; i += 2) {
    const [ax, ay] = turnedBy(turn, uv[rims[i] * 2], uv[rims[i] * 2 + 1], wide, high)
    const [bx, by] = turnedBy(turn, uv[rims[i + 1] * 2], uv[rims[i + 1] * 2 + 1], wide, high)
    const [x0, x1] = [Math.min(ax, bx), Math.max(ax, bx)]
    const at = (x) => (x1 - x0 < 1e-12 ? null : ay + ((by - ay) * (Math.min(x1, Math.max(x0, x)) - ax)) / (bx - ax))
    // A column hears of all that comes within half the gap of it.
    const [from, to] = [Math.floor(x0 / cell), Math.floor((x1 + gap) / cell)]
    for (let c = Math.max(0, from); c <= Math.min(columns - 1, to); c++) {
      const [one, two] = [at(c * cell - gap), at((c + 1) * cell)]
      const [y0, y1] = one === null ? [Math.min(ay, by), Math.max(ay, by)] : [Math.min(one, two), Math.max(one, two)]
      low[c] = Math.min(low[c], y0)
      top[c] = Math.max(top[c], y1 + reach * 2)
    }
  }
  for (let c = 0; c < columns; c++) if (low[c] === Infinity) [low[c], top[c]] = [0, h + gap]
  return { columns, low, top, high: h + gap }
}

// laidIn lays pieces down one after the other, each where it comes to lie lowest and loses the least below it:
// { side, places }.
function laidIn(outlines, order, columns, cell) {
  const sky = new Float64Array(columns)
  const places = []
  let height = 0
  let width = 0
  for (const i of order) {
    let best = null
    for (let turn = 0; turn < 4; turn++) {
      const { columns: wide, low, top, high } = outlines[i][turn]
      if (wide > columns) continue
      for (let x = 0; x + wide <= columns; x++) {
        let y = 0
        for (let c = 0; c < wide; c++) if (sky[x + c] - low[c] > y) y = sky[x + c] - low[c]
        if (best && y > best.worth) continue
        let lost = 0
        for (let c = 0; c < wide; c++) lost += y + low[c] - sky[x + c]
        const worth = y + high + (lost / wide) * 0.5
        if (!best || worth < best.worth - 1e-12) best = { worth, turn, x, y, low, top, wide }
      }
    }
    if (!best) {
      // It is wider than the square whichever way it lies: it makes the square wider.
      const turn = outlines[i][0].columns <= outlines[i][1].columns ? 0 : 1
      return laidIn(outlines, order, outlines[i][turn].columns, cell)
    }
    for (let c = 0; c < best.wide; c++) {
      sky[best.x + c] = best.y + best.top[c]
      height = Math.max(height, best.y + best.top[c])
    }
    width = Math.max(width, (best.x + best.wide) * cell)
    places[i] = { turn: best.turn, x: best.x * cell, y: best.y }
  }
  return { side: Math.max(height, width), places }
}

// ---- pieces in the gaps of others

const ROWS = 640 // of cells that the square has when pieces are laid into the gaps of others
const NESTS = [0.68, 0.72, 0.76, 0.8, 0.84, 0.88, 0.92, 0.96] // sides of the square that are tried, against how large it is without that

const FEW = 800 // pieces that are laid so: of more, as thousands of loose leaves, each is hardly larger than a cell, and it takes long

// nested gives places as packed does, and lays small pieces into what the large ones leave empty: into a frame, beside a slanted edge. It
// takes longer, and is as good at the least.
export function nested(pieces, margin) {
  const plain = packed(pieces, margin)
  if (pieces.length < 2 || pieces.length > FEW) return plain
  const all = pieces.map(upright)
  const reachOf = (uv, first) => {
    let [from, to] = [Infinity, -Infinity]
    for (let k = first; k < uv.length; k += 2) [from, to] = [Math.min(from, uv[k]), Math.max(to, uv[k])]
    return to - from
  }
  // How large the square was in the pieces' own size: by the piece that is the longest.
  const long = all.reduce((best, one, i) => (Math.max(one.wide, one.high) > Math.max(all[best].wide, all[best].high) ? i : best), 0)
  const was = Math.max(all[long].wide, all[long].high) / Math.max(reachOf(plain[long], 0), reachOf(plain[long], 1))
  const order = all.map((_, i) => i).sort((a, b) => Math.max(all[b].wide, all[b].high) - Math.max(all[a].wide, all[a].high) || all[b].wide * all[b].high - all[a].wide * all[a].high || a - b)
  let [low, high] = [0, NESTS.length]
  let best = null
  while (low < high) {
    const middle = (low + high) >> 1
    const side = was * NESTS[middle]
    const places = filledIn(all, order, side, margin * side)
    if (places) [best, high] = [{ side, places }, middle]
    else low = middle + 1
  }
  if (!best) return plain
  const { side, places } = best
  return all.map(({ uv, wide, high: tall }, i) => {
    const { turn, x, y } = places[i]
    const out = new Float64Array(uv.length)
    for (let k = 0; k < uv.length; k += 2) {
      const [u, v] = turnedBy(turn, uv[k], uv[k + 1], wide, tall)
      out[k] = Math.min(1, Math.max(0, (u + x) / side))
      out[k + 1] = Math.min(1, Math.max(0, (v + y) / side))
    }
    return out
  })
}

// filledIn lays all pieces into a square of that side, each as low as it goes, or is null where they have no room in it.
function filledIn(all, order, side, gap) {
  const cell = side / ROWS
  const words = Math.ceil(ROWS / 32)
  const taken = new Uint32Array(ROWS * words)
  const [band, wide, blocked] = [new Uint32Array(words), new Uint32Array(words), new Uint32Array(words)]
  const places = []
  const free = new Uint16Array(ROWS).fill(ROWS) // the longest row of free cells in each row
  // Where a plain piece had no room, one that is as large both ways has none either.
  const full = []
  for (const i of order) {
    let best = null
    const shapes = [0, 1, 2, 3].map((turn) => cellsOf(all[i], turn, cell, gap))
    const turns = shapes[0].plain ? [0, 1] : [0, 1, 2, 3]
    for (const turn of turns) {
      const { rows, columns, runs } = shapes[turn]
      if (columns > ROWS || rows > ROWS) continue
      const from = !shapes[turn].plain ? 0 : full.reduce((most, one) => (one.columns <= columns && one.rows <= rows ? Math.max(most, one.y) : most), 0)
      let found = null
      // Most rows are told at once: no gap in them is as long as the piece is wide there.
      const needs = runs.map(({ from: a, to: b, spans }) => [a, b, Math.max(0, ...spans.map(([c, d]) => d - c))]).sort((a, b) => b[2] - a[2])
      for (let y = from; y + rows <= (best ? Math.min(best.y + best.rows - 1, ROWS) : ROWS); y++) {
        if (!fits(free, y, needs)) continue
        const x = roomAt(taken, words, y, runs, columns, { band, wide, blocked })
        if (x < 0) continue
        found = { turn, x, y, rows, runs }
        break
      }
      if (found) best = found
      if (shapes[turn].plain && found) full.push({ columns, rows, y: found.y })
    }
    if (!best) return null
    for (const { from, to, spans } of best.runs)
      for (let r = best.y + from; r < best.y + to; r++) {
        for (const [a, b] of spans) setBits(taken, r * words, best.x + a, best.x + b)
        free[r] = longestIn(taken, r * words)
      }
    places[i] = { turn: best.turn, x: best.x * cell + gap / 2, y: best.y * cell + gap / 2 }
  }
  return places
}

// fits says whether each row that a piece would lie in has a gap as long as it needs there.
function fits(free, y, needs) {
  for (const [from, to, wide] of needs) for (let r = y + from; r < y + to; r++) if (free[r] < wide) return false
  return true
}

// longestIn is how many cells the longest gap of a row has.
function longestIn(taken, start) {
  let [most, have] = [0, 0]
  for (let x = 0; x < ROWS; x++) {
    if ((taken[start + (x >> 5)] >>> (x & 31)) & 1) have = 0
    else if (++have > most) most = have
  }
  return most
}

// roomAt is the first column at which a piece has room with its foot in row y, or -1.
function roomAt(taken, words, y, runs, columns, { band, wide, blocked }) {
  blocked.fill(0)
  for (const { from, to, spans } of runs) {
    band.fill(0)
    for (let r = y + from; r < y + to; r++) for (let w = 0, o = r * words; w < words; w++) band[w] |= taken[o + w]
    for (const [a, b] of spans) {
      wide.set(band)
      for (let have = 1; have < b - a; ) {
        const step = Math.min(have, b - a - have)
        orShifted(wide, wide, step)
        have += step
      }
      orShifted(blocked, wide, a)
    }
  }
  // The last column at which it still lies in the square.
  const last = ROWS - columns
  for (let w = 0; w * 32 <= last; w++) {
    const free = ~blocked[w] >>> 0
    if (!free) continue
    const x = w * 32 + (31 - Math.clz32(free & -free))
    if (x <= last) return x
  }
  return -1
}

// orShifted adds to bits those of others, moved down by so many columns. Going up, it may be the same list.
function orShifted(out, of, by) {
  const [words, bits] = [by >> 5, by & 31]
  for (let w = 0; w + words < of.length; w++) {
    const low = of[w + words] >>> bits
    const next = bits && w + words + 1 < of.length ? of[w + words + 1] << (32 - bits) : 0
    out[w] |= low | next
  }
}

function setBits(list, start, from, to) {
  for (let x = from; x < to; ) {
    const end = Math.min(to, (x | 31) + 1)
    const many = end - x
    list[start + (x >> 5)] |= (many === 32 ? 0xffffffff : ((1 << many) - 1) << (x & 31)) >>> 0
    x = end
  }
}

// cellsOf are the cells that a piece takes, turned by so many quarters, with half the gap around it: { rows, columns, runs, plain }. runs are
// rows that are alike, each { from, to, spans }, spans being the columns that are taken in them, from and to; plain says that it looks the
// same turned by a half.
function cellsOf({ uv, rims, wide, high }, turn, cell, gap) {
  const [w, h] = turn % 2 ? [high, wide] : [wide, high]
  const [columns, rows] = [w, h].map((n) => Math.max(1, Math.ceil((n + gap) / cell - 1e-9)))
  const marks = new Uint8Array(columns * rows)
  const ends = []
  for (let i = 0; i < rims.length; i++) ends.push(turnedBy(turn, uv[rims[i] * 2], uv[rims[i] * 2 + 1], wide, high).map((n) => (n + gap / 2) / cell))
  const reach = gap / 2 / cell + 0.5
  // Within its outline, by how often a row meets that on the way to the middle of a cell.
  for (let y = 0; y < rows; y++) {
    const met = []
    for (let i = 0; i < ends.length; i += 2) {
      const [[ax, ay], [bx, by]] = [ends[i], ends[i + 1]]
      if (ay > y + 0.5 !== by > y + 0.5) met.push(ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax))
    }
    met.sort((a, b) => a - b)
    for (let i = 0; i + 1 < met.length; i += 2) for (let x = Math.max(0, Math.ceil(met[i] - 0.5)); x + 0.5 < met[i + 1] && x < columns; x++) marks[y * columns + x] = 1
  }
  // And along it, as far as the gap goes.
  for (let i = 0; i < ends.length; i += 2) {
    const [[ax, ay], [bx, by]] = [ends[i], ends[i + 1]]
    const [dx, dy] = [bx - ax, by - ay]
    const long = dx * dx + dy * dy
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - reach)); y <= Math.min(rows - 1, Math.max(ay, by) + reach); y++)
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - reach)); x <= Math.min(columns - 1, Math.max(ax, bx) + reach); x++) {
        if (marks[y * columns + x]) continue
        const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
        const t = long ? Math.min(1, Math.max(0, (px * dx + py * dy) / long)) : 0
        if (Math.max(Math.abs(px - dx * t), Math.abs(py - dy * t)) < reach) marks[y * columns + x] = 1
      }
  }
  const runs = []
  for (let y = 0; y < rows; y++) {
    const spans = []
    for (let x = 0; x < columns; x++) {
      if (!marks[y * columns + x]) continue
      const from = x
      while (x < columns && marks[y * columns + x]) x++
      spans.push([from, x])
    }
    const key = spans.join()
    if (runs.at(-1)?.key === key) runs.at(-1).to = y + 1
    else runs.push({ key, from: y, to: y + 1, spans })
  }
  return { rows, columns, runs: runs.filter(({ spans }) => spans.length), plain: runs.length === 1 && runs[0].spans.length === 1 }
}
