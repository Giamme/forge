// anchor.js: where a layer lies that is further down, for the masks of those above it: exactly there, a little beyond its
// border, in a band along that, or below it, as what runs down from it. So one layer says where paint has come off, and the
// lip of the paint, the rust in the chip, the stain around it and what the rain washes down all go by the same border.
//
// An Anchor takes down how much of its layer each spot has while that is laid; far and runs are what masks ask of it. A Halt
// is where a texture stops until that is known of the whole body (Work in brush.js).
import { chance, soft } from './noise.js'

export class Anchor {
  constructor(spots) {
    this.spots = spots
    this.cover = new Float32Array(spots.count)
    this.kept = new Map()
    this.made = 0 // how often what was reckoned of it had to be thrown away
  }

  // stale says that the layer was laid anew, so that all that was reckoned of it has to be reckoned again.
  stale() {
    this.kept.clear()
    this.made++
  }

  keep(key, work) {
    if (!this.kept.has(key)) this.kept.set(key, work())
    return this.kept.get(key)
  }

  // far is how far each spot is from the border of the layer, in metres, up to about `reach`: above 0 beyond it, below 0
  // within. Two sweeps over the square hand on from spot to spot which one at the border is the nearest, and where a piece
  // of the body ends, the spot next to it on another piece hands on what it knows.
  far(reach, paths) {
    const { spots } = this
    const wide = 2 ** Math.ceil(Math.log2(Math.max(reach / spots.px, 4))) // spots
    return this.keep(`far ${wide}`, () => {
      const { cover } = this
      const { size, count, px, flat } = spots
      const home = homesOf(spots)
      const from = new Int32Array(size * size).fill(-1) // the one at the border that is the nearest, by its place on the square
      const best = new Float32Array(size * size).fill(Infinity) // and how far that is, in spots
      const own = new Float32Array(count) // how far those at the border are from it themselves
      const beside = flat ? (c, x, step) => (step === 1 ? (x + 1 < size ? c + 1 : c + 1 - size) : step === -1 ? (x ? c - 1 : c - 1 + size) : (c + step + size * size) % (size * size)) : (c, x, step) => ((step === 1 && x + 1 >= size) || (step === -1 && !x) ? -1 : c + step)
      for (let n = 0; n < count; n++) {
        const c = flat ? n : spots.cell[n]
        const here = cover[n]
        const x = c % size
        let steep = 0
        for (let k = 0; k < 4; k++) {
          const o = beside(c, x, k === 0 ? 1 : k === 1 ? -1 : k === 2 ? size : -size)
          if (o < 0 || home[o] !== home[c]) continue
          const there = cover[flat ? o : spots.of[o]]
          if (here >= 0.5 !== there >= 0.5 && Math.abs(here - there) > steep) steep = Math.abs(here - there)
        }
        if (!steep) continue
        from[c] = c
        best[c] = own[n] = Math.min(1, Math.abs(here - 0.5) / steep)
      }
      const more = (c) => own[flat ? c : spots.of[c]]
      swept({ size, home, from, best, more, wide, flat })
      if (!flat) {
        // Over the cuts: what one of a pair knows that is nearer, the other begins with.
        const pairs = bridgesOf(spots, paths)
        let some = false
        for (let i = 0; i < pairs.length; i += 2) {
          for (const [n, o] of [[pairs[i], pairs[i + 1]], [pairs[i + 1], pairs[i]]]) {
            const [c, d] = [spots.cell[n], spots.cell[o]]
            if (!(best[d] + 0.5 < best[c]) || cover[n] >= 0.5 !== cover[o] >= 0.5) continue
            from[c] = c
            best[c] = own[n] = best[d] + 0.5
            some = true
          }
        }
        if (some) swept({ size, home, from, best, more, wide, flat })
      }
      const out = new Float32Array(count)
      for (let n = 0; n < count; n++) out[n] = Math.min(best[flat ? n : spots.cell[n]], wide * 2) * px * (cover[n] >= 0.5 ? -1 : 1)
      return out
    })
  }

  // runs is how much each spot has of what runs down from the lower borders of the layer: 1 where a run begins, less the
  // further below. Each is as long as chance has it, `long` at the most, and about `thin` wide; amount says how many there are.
  runs({ down: long, thin, amount, seed }, paths) {
    return this.keep(`runs ${long} ${thin} ${amount} ${seed}`, () => {
      const { spots, cover } = this
      const { count, size, px, flat, grows, tri, of, cell } = spots
      const out = new Float32Array(count)
      const home = homesOf(spots)
      const [place, look] = [new Float64Array(3), new Float64Array(3)]
      const apart = Math.max(thin * 2.5, px * 2)
      const begun = new Set()
      // falls says how far down one comes on the square for a metre along the body, and how steep that is.
      const falls = flat ? () => [0, -1 / px, 1] : (t) => {
        const [x, y] = [-grows[t * 6 + 1] * size, -grows[t * 6 + 4] * size]
        const steep = Math.hypot(x, y) * px
        return steep > 0.05 ? [x / steep, y / steep, Math.min(1, steep)] : [0, 0, 0]
      }
      const stamp = (x, y, isle, r, v) => {
        const [x0, x1, y0, y1] = [Math.ceil(x - r - 0.5), Math.floor(x + r + 0.5), Math.ceil(y - r - 0.5), Math.floor(y + r + 0.5)]
        for (let j = y0; j <= y1; j++) {
          for (let i = x0; i <= x1; i++) {
            if (!flat && (i < 0 || j < 0 || i >= size || j >= size)) continue
            const c = flat ? ((j + size) % size) * size + ((i + size) % size) : j * size + i
            if (home[c] !== isle) continue
            const n = flat ? c : of[c]
            const s = v * Math.min(1, Math.max(0, r + 0.5 - Math.hypot(i - x, j - y)))
            if (s > out[n] && cover[n] < 0.5) out[n] = s
          }
        }
      }
      for (let n = 0; n < count; n++) {
        if (cover[n] < 0.5) continue
        const c = flat ? n : cell[n]
        let t = flat ? 0 : tri[n]
        let [dx, dy, steep] = falls(t)
        if (steep < 0.2) continue
        let [x, y] = [c % size, Math.floor(c / size)]
        const [bx, by] = [x + Math.round(dx * px), y + Math.round(dy * px)]
        if (!flat && (bx < 0 || by < 0 || bx >= size || by >= size)) continue
        const below = flat ? ((by + size) % size) * size + ((bx + size) % size) : by * size + bx
        if (home[below] !== home[c] || cover[flat ? below : of[below]] >= 0.5) continue
        spots.place ? spots.place(n, place, look) : spots.fill(n, 1, place, look)
        const [i, j, k] = [Math.floor(place[0] / apart), Math.floor(place[1] / apart), Math.floor(place[2] / apart)]
        const key = `${i} ${j} ${k}`
        if (begun.has(key)) continue
        begun.add(key)
        if (chance(i, j, k, seed) > amount) continue
        const whole = long * (0.12 + 0.88 * chance(i, j, k, seed + 1) ** 2)
        const r = Math.max(0.5, (thin * (0.3 + 0.7 * chance(i, j, k, seed + 2))) / 2 / px)
        const strong = 0.5 + 0.5 * chance(i, j, k, seed + 3)
        const id = chance(i, j, k, seed + 4) * 1000
        const step = Math.max(0.8, r * 0.6) * px
        let isle = home[c]
        for (let gone = 0; gone < whole; gone += step) {
          const sway = soft(gone / (thin * 7), id, 0.5, seed) * 0.35
          x += (dx - dy * sway) * step
          y += (dy + dx * sway) * step
          const [cx, cy] = [Math.round(x), Math.round(y)]
          const at = flat ? 0 : cx < 0 || cy < 0 || cx >= size || cy >= size ? -1 : cy * size + cx
          if (!flat && (at < 0 || home[at] !== isle)) {
            // Over the edge of a piece it goes on where the body does.
            const o = paths.at(place[0], place[1] - step * 1.5, place[2])
            if (o < 0 || paths.far > step * 3) break
            x = paths.x
            y = paths.y
            isle = home[cell[o]]
            t = tri[o]
            spots.place(o, place, look)
            ;[dx, dy, steep] = falls(t)
            if (steep < 0.2) break
          } else if (!flat) {
            const o = of[at]
            if (tri[o] !== t) {
              t = tri[o]
              ;[dx, dy, steep] = falls(t)
              if (steep < 0.2) break
            }
            spots.place(o, place, look)
          }
          stamp(x, y, isle, r * (1 - (0.4 * gone) / whole), strong * (1 - gone / whole) ** 0.7)
        }
      }
      return out
    })
  }
}

// homesOf says of each place on the square which piece of the body is there, or -1.
const homesOf = (spots) => spots.keep('homes', () => {
  const { size, flat, tri, isle, cell, count } = spots
  const out = new Int32Array(size * size).fill(flat ? 0 : -1)
  if (!flat) for (let n = 0; n < count; n++) out[cell[n]] = isle[tri[n]]
  return out
})

// bridgesOf are the pairs of spots that lie next to one another on the body and on two pieces of the square: n, o, n, o, …
const bridgesOf = (spots, paths) => spots.keep('bridges', () => {
  const out = []
  const [place, look] = [new Float64Array(3), new Float64Array(3)]
  const home = homesOf(spots)
  for (let n = 0; n < spots.count; n++) {
    if (!spots.isBeyond(n)) continue
    spots.place(n, place, look)
    const o = paths.at(place[0], place[1], place[2])
    if (o >= 0 && home[spots.cell[o]] !== home[spots.cell[n]] && paths.far < spots.px * 2) out.push(n, o)
  }
  return Int32Array.from(out)
})

// swept has each place on the square take from those beside it on the same piece which one at the border is the nearest.
function swept({ size, home, from, best, more, wide, flat }) {
  const mask = size - 1
  const half = size / 2
  const tell = (c, x, y, o) => {
    const s = from[o]
    if (s < 0 || s === from[c] || home[o] !== home[c]) return
    const sx = s % size
    let dx = Math.abs(x - sx)
    let dy = Math.abs(y - (s - sx) / size)
    if (flat) {
      if (dx > half) dx = size - dx
      if (dy > half) dy = size - dy
    }
    const d = Math.sqrt(dx * dx + dy * dy) + more(s)
    if (d < best[c] && d <= wide + 1) {
      best[c] = d
      from[c] = s
    }
  }
  const times = flat ? 2 : 1 // what goes on into itself is gone through once more, for what comes over its border
  const all = size * size
  for (let k = 0; k < times; k++) {
    for (let y = 0; y < size; y++) {
      const row = y * size
      const up = y ? row - size : flat ? all - size : -1
      for (let x = 0; x < size; x++) {
        const c = row + x
        if (home[c] < 0) continue
        if (x) tell(c, x, y, c - 1)
        else if (flat) tell(c, x, y, row + size - 1)
        if (up < 0) continue
        tell(c, x, y, up + x)
        if (x) tell(c, x, y, up + x - 1)
        if (x < mask) tell(c, x, y, up + x + 1)
      }
      for (let x = size - 2; x >= 0; x--) if (home[row + x] >= 0) tell(row + x, x, y, row + x + 1)
    }
    for (let y = size - 1; y >= 0; y--) {
      const row = y * size
      const down = y < mask ? row + size : flat ? 0 : -1
      for (let x = size - 1; x >= 0; x--) {
        const c = row + x
        if (home[c] < 0) continue
        if (x < mask) tell(c, x, y, c + 1)
        else if (flat) tell(c, x, y, row)
        if (down < 0) continue
        tell(c, x, y, down + x)
        if (x) tell(c, x, y, down + x - 1)
        if (x < mask) tell(c, x, y, down + x + 1)
      }
      for (let x = 1; x < size; x++) if (home[row + x] >= 0) tell(row + x, x, y, row + x - 1)
    }
  }
}

// Halt is where a texture stops while it is laid, as for what sees the whole body beneath it (wide.js): until then the anchors
// of the masks that follow know their layers everywhere.
export class Halt {
  constructor(Stage, spots) {
    Object.assign(this, { Stage, spots, runs: new Set(), anchors: new Set(), mode: 'mix', stage: null, result: null })
  }

  begin() {
    this.stage = new this.Stage(this.spots.count)
    this.mode = 'keep'
  }

  // work has all be reckoned anew. While a hand paints only some spots are laid again, and what was reckoned stays until it is done.
  work(list = null) {
    this.mode = 'mix'
    if (list && list.length < this.spots.count) return
    for (const one of this.anchors) one.stale()
  }
}

export function halted(op) {
  return Object.assign((state, bit) => {
    if (op.mode !== 'keep') return
    op.stage.keep(state, bit)
    bit.stop = true
  }, { op })
}
