// brush.js: makes the pictures of a texture out of its layers: its colour, how it is bumped, how rough, metallic and
// shaded it is, and where it glows. It works through the spots of a ground (ground.js) in bits, one layer after the
// other (laying.js), so that it takes little room; the same order always gives the same bytes. It runs beside the page (worker.js).
import { unpack } from '../geo/body.js'
import { Ground, numbered, placed } from './ground.js'
import { Anchor } from './anchor.js'
import { BIT, beneath, marksIn, programOf, rowsIn, stateFor } from './laying.js'
import { Pad, standOf, textOf } from './pad.js'
import { worn } from './wearing.js'

const KEPT = 3 // grounds that are kept
const ROOM = 300_000 // and triangles that they have at the most, all together: one of a million takes half a gigabyte
const STEEP = 3 // how steep a bump may be: more is a wall that no light comes to

export class Brush {
  constructor({ room = ROOM } = {}) {
    this.room = room
    this.grounds = new Map() // a body, as a text -> its ground
    this.pads = new Map() // what somebody paints on -> its Pad
    this.stand = null // the texture that was made last, for a pad that begins with it (standOf)
  }

  // make takes an order and gives { mesh, was, maps }:
  //   key, mesh, shift, body   what is painted on: see Ground. body is there where a mask asks for marks or names
  //   coats     for each run of the mesh what is on it: { under, layers, occlusion }, or null (see painted)
  //   tiles     for each run how many metres a square covers that goes on into itself, or 0
  //   size      how many spots the square has across
  //   pictures  those that layers name: { path: { width, height, data } }
  // mesh is the mesh with places for the maps, where it needs others than it has, and was says which corner each of its
  // corners was. maps are null where no run has a texture of the body's own.
  // An order may also be { pad, … }, for what somebody is just painting (pad.js), or have a peek, for one layer or one number
  // of the body alone (peeked).
  make(order) {
    const { key, mesh, shift, body, coats, tiles = [], size, pictures = {} } = order
    if (order.square) return { maps: this.square(order) }
    if (order.sources) return worn(order)
    if (order.pad && !coats) return this.goOn(order)
    const own = coats.map((coat, r) => Boolean(coat) && !tiles[r])
    let ground = null
    if (own.some(Boolean)) {
      const known = `${key} ${own.map(Number).join('')}`
      ground = this.grounds.get(known) ?? new Ground({ mesh, shift, wanted: own, body: body && unpack(body) })
      if (body) ground.body ??= unpack(body)
      this.grounds.delete(known)
      this.grounds.set(known, ground)
      this.tidy()
    }
    if (order.peek) return { ...peeked(ground, coats.map((coat, r) => (own[r] ? coat : null)), size, pictures, order.peek), ...(ground.fresh && order.peek.placed ? placed(mesh, ground.uvs.slice()) : {}) }
    const wanted = coats.map((coat, r) => (own[r] ? coat : null))
    if (order.pad) {
      // What another hand was just painting is as good as what was made last.
      const stands = [...[...this.pads.values()].map((one) => one.stand()), this.stand].filter(Boolean)
      const text = textOf(wanted)
      const pad = new Pad(ground, wanted, size, pictures, { ...order, stand: stands.find((one) => one.ground === ground && one.size === size && one.text === text) })
      this.pads.set(order.pad, pad)
      return { maps: pad.maps(), ...(ground.fresh ? placed(mesh, ground.uvs.slice()) : {}) }
    }
    const work = ground && new Work(ground, wanted, size, pictures)
    work?.lays()
    if (work && size <= 2048 && !Object.keys(pictures).length) this.stand = standOf(work, wanted)
    const maps = work && work.closed()
    if (!ground?.fresh && !tiles.some(Boolean)) return { maps }
    const uvs = ground ? ground.uvs.slice() : Float64Array.from({ length: mesh.index.length * 2 }, (_, i) => mesh.uvs[mesh.index[i >> 1] * 2 + (i & 1)])
    mesh.runs.forEach((run, r) => tiles[r] && laidInSquares(mesh, shift, run, tiles[r], uvs))
    return { maps, ...placed(mesh, uvs), ...(ground?.strips ? { strips: true } : {}) }
  }

  // tidy lets go of the grounds that were used longest ago, while they are too many or take too much room: but for the last.
  tidy() {
    const room = () => [...this.grounds.values()].reduce((sum, { mesh }) => sum + mesh.index.length / 3, 0)
    while (this.grounds.size > 1 && (this.grounds.size > KEPT || room() > this.room)) this.grounds.delete(this.grounds.keys().next().value)
    this.stands()
  }

  // leave lets go of the grounds of a body that no object has any more.
  leave(key) {
    for (const known of [...this.grounds.keys()]) if (known.startsWith(`${key} `)) this.grounds.delete(known)
    this.stands()
  }

  // stands lets go of the texture that was made last when its ground is gone, which it would hold on to.
  stands() {
    if (this.stand && ![...this.grounds.values()].includes(this.stand.ground)) this.stand = null
  }

  // goOn has a pad do one more thing: { pad, does, … }, does being one of its methods, or close.
  goOn({ pad: id, does, ...more }) {
    const pad = this.pads.get(id)
    if (does === 'close') return this.pads.delete(id), {}
    if (!pad) throw new Error('what was painted on is not at hand any more')
    return pad[does](more)
  }

  // square makes a texture that goes on into itself, `tile` metres wide, on nothing but itself.
  square({ coat, square: tile, size, pictures = {} }) {
    return painted(new Square(tile), [coat], size, pictures)
  }
}

// laidInSquares has some triangles have the places of squares that lie on the body side by side, as seen from the nearest
// of its six sides.
function laidInSquares({ positions, index }, shift, { start, count }, tile, uvs) {
  const at = (i, k) => positions[index[i] * 3 + k] - shift[k]
  for (let i = start; i < start + count; i += 3) {
    const e = [0, 1, 2].map((k) => at(i + 1, k) - at(i, k))
    const f = [0, 1, 2].map((k) => at(i + 2, k) - at(i, k))
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
    const axis = [0, 1, 2].reduce((best, k) => (Math.abs(n[k]) > Math.abs(n[best]) * 1.0001 ? k : best), 0)
    const way = n[axis] < 0 ? -1 : 1
    for (let j = i; j < i + 3; j++) {
      const [x, y, z] = [at(j, 0), at(j, 1), at(j, 2)]
      const [u, v] = axis === 0 ? [-z * way, y] : axis === 1 ? [x, -z * way] : [x * way, y]
      uvs[j * 2] = u / tile
      uvs[j * 2 + 1] = v / tile
    }
  }
}

// Square is the ground of a texture that lies on no body: a square that looks to the front, and has another of its kind on
// each side.
class Square {
  constructor(tile) {
    const half = tile
    this.tile = tile
    this.box = { min: [0, 0, 0], max: [half, half, 0] }
    this.long = tile
    this.fresh = false
  }

  spots(size) {
    const { tile } = this
    const count = size * size
    const cell = Uint32Array.from({ length: count }, (_, i) => i)
    const fill = (from, many, places, looks) => {
      for (let i = 0; i < many; i++) {
        const c = from + i
        places[i * 3] = (((c % size) + 0.5) / size) * tile
        places[i * 3 + 1] = ((Math.floor(c / size) + 0.5) / size) * tile
        places[i * 3 + 2] = 0
        looks[i * 3] = looks[i * 3 + 1] = 0
        looks[i * 3 + 2] = 1
      }
    }
    const kept = new Map()
    const keep = (key, work) => (kept.has(key) ? kept : kept.set(key, work())).get(key)
    return { size, count, cell, px: tile / size, ranges: [[0, count]], keep, fill, bit: (from, many, into) => (fill(from, many, into.at, into.looks), numbered(into.n, from, many), Object.assign(into, { count: many })), flat: true }
  }
}

// ---- layers ---------------------------------------------------------------------------------------------------

// painted gives the maps of a ground, whose runs have a coat each, or null: { size, colour, normal, rough, glow, plain },
// each four bytes a spot, row by row from below, or null where it would say the same everywhere: plain says that then.
// covers says for each run how much of it each of its layers is on, from 0 to 1, those in groups after their group.
export const painted = (ground, coats, size, pictures) => new Work(ground, coats, size, pictures).all()

// Work makes the texture of a ground out of its coats.
export class Work {
  // more goes into the room that layers are made in: pad and peek (laying.js).
  constructor(ground, coats, size, pictures = {}, more = {}) {
    this.ground = ground
    this.spots = ground.spots(size)
    const { count, px, ranges } = this.spots
    const all = size * size * 4
    this.out = { colour: new Uint8ClampedArray(all), rough: new Uint8ClampedArray(all), glow: new Uint8ClampedArray(all) }
    this.high = new Float32Array(count)
    this.span = { colour: spanOf(), rough: spanOf(), glow: spanOf(), high: [Infinity, -Infinity] }
    this.covers = coats.map((coat) => coat && new Array(rowsIn(coat.layers)).fill(0))
    this.state = stateFor()
    this.bit = { n: new Uint32Array(BIT), at: new Float32Array(BIT * 3), looks: new Float32Array(BIT * 3), relief: this.state.high, state: this.state, within: null }
    const { tile = 0 } = ground
    this.wides = new Map() // layers that see all of the body as it is beneath them (wide.js), by how many are over them
    this.anchors = new Map() // layers that the masks of others go by (anchor.js), by their marks
    for (const coat of coats) for (const mark of coat ? marksIn(coat.layers) : []) if (!this.anchors.has(mark)) this.anchors.set(mark, new Anchor(this.spots))
    this.runs = coats.map((coat, r) => {
      const [begin, end] = ranges[r]
      if (!coat || begin === end) return null
      const room = { ground, spots: this.spots, box: ground.box, px, tile, pictures, wides: this.wides, anchors: this.anchors.size ? this.anchors : null, known: new Set(), run: r, rows: rowsIn(coat.layers), ...more, peek: more.peek && more.peek.rows[r] !== null ? { ...more.peek, row: more.peek.rows[r] } : null }
      const steps = programOf(coat.layers, room, (row, part) => (this.covers[r][row] += part / (end - begin)))
      const under = beneath(coat.under, room)
      return { begin, end, steps, under, shade: coat.occlusion && !tile ? this.spots.shade() : null, dim: coat.occlusion }
    })
    // Where the spots look by a picture of bumps that lies beneath.
    this.tilts = this.runs.some((run) => run?.under.normal) ? new Float32Array(count * 3) : null
  }

  all() {
    this.lays()
    return this.closed()
  }

  // closed are the maps once all is laid.
  closed() {
    const { spots, high, tilts, span } = this
    const bumped = span.high[1] - span.high[0] > spots.px * 1e-3 || tilts !== null
    const normal = bumped ? tilted(this.ground, spots, high, tilts) : null
    return { ...closed(spots, this.out, normal, span), covers: this.covers }
  }

  // lays has all layers laid everywhere. Up to each that takes from elsewhere it is done by itself, as a stage from which it
  // goes on. live is the one, by how many are over it, that a hand is painting: what is before it stays at hand.
  lays(live = null) {
    const all = (run, does) => {
      for (let from = run.begin; from < run.end; from += BIT) does.call(this, run, this.spots.bit(from, Math.min(BIT, run.end - from), this.bit))
    }
    this.covers.forEach((covers) => covers?.fill(0))
    for (const run of this.runs) if (run) run.start = null
    // How much of it a layer is on counts once: what is laid again is counted anew, and what was taken down before stays.
    const anew = (run, r) => this.covers[r].fill(0, run.start ? run.steps[run.start.at].row : 0)
    const done = []
    for (const op of this.ops) {
      op.begin()
      this.runs.forEach((run, r) => run && op.runs.has(r) && anew(run, r))
      this.stage(op, all)
      op.work()
      if (live === null || op.key >= live) this.beginAt(op)
      // What was taken down for an earlier one, nobody begins with any more.
      done.push(op)
      if (live === null) for (const one of done) if (!this.runs.some((run) => run?.start?.stage === one.stage)) one.stage = null
    }
    this.runs.forEach((run, r) => run && (anew(run, r), all(run, this.lay)))
    if (live === null) for (const op of this.ops) op.stage = op.result = null
  }

  // ops are the layers that take from elsewhere, from below up.
  get ops() {
    return [...this.wides].sort(([a], [b]) => b - a).map(([key, op]) => Object.assign(op, { key }))
  }

  // stage takes down what is beneath one of them, by each(run, does), which has does be done with bits of a run.
  stage(op, each) {
    op.mode = 'keep'
    this.bit.whole = true
    this.runs.forEach((run, r) => run && op.runs.has(r) && each(run, this.advance))
    this.bit.whole = false
  }

  // beginAt has runs begin at one of them from then on, where it is in no group.
  beginAt(op) {
    for (const run of this.runs) {
      const at = run ? run.steps.findIndex((step) => step.op === op) : -1
      if (at >= 0) run.start = { at, stage: op.stage }
    }
  }

  // some has them laid anew on some spots, which are in the order of their numbers.
  some(list, live = null) {
    const each = (run, does) => {
      let [from, end] = [0, list.length]
      while (from < end && list[from] < run.begin) from++
      while (end > from && list[end - 1] >= run.end) end--
      for (; from < end; from += BIT) does.call(this, run, this.spots.pick(list, from, Math.min(BIT, end - from), this.bit))
    }
    // What lies over a stroke and takes from elsewhere is only right where the stroke itself is: lays has it all right.
    for (const op of this.ops) {
      if (live === null || op.key >= live) continue
      this.stage(op, each)
      op.work(list)
    }
    for (const run of this.runs) if (run) each(run, this.lay)
  }

  // advance has the layers of a run laid on a bit, from where that begins.
  advance({ steps, under, start }, bit) {
    const { state } = this
    bit.stop = false
    bit.within = null
    state.cover = null
    if (start) start.stage.load(state, bit)
    else under.lay(state, bit, this.tilts)
    for (let i = start?.at ?? 0; i < steps.length && !bit.stop; i++) steps[i](state, bit)
  }

  // lay makes one bit of a run.
  lay(run, bit) {
    const { state, out, span, high } = this
    const { cell } = this.spots
    const { shade, dim } = run
    this.advance(run, bit)
    for (let i = 0; i < bit.count; i++) {
      const n = bit.n[i]
      const to = cell[n] * 4
      high[n] = state.high[i]
      if (state.high[i] < span.high[0]) span.high[0] = state.high[i]
      if (state.high[i] > span.high[1]) span.high[1] = state.high[i]
      put(out.colour, to, span.colour, state.r[i], state.g[i], state.b[i], state.a[i])
      const light = shade ? 1 - (1 - shade[n]) * dim : 1
      put(out.rough, to, span.rough, light * state.dark[i], state.rough[i], state.metal[i], 1)
      put(out.glow, to, span.glow, state.er[i], state.eg[i], state.eb[i], 1)
    }
  }
}

// closed are the maps in the end: without those that say the same everywhere, and with what lies beside the pieces filled.
// all has them there as well, which a hand goes on painting on; glows says whether one with a glow is among them.
export function closed(spots, out, normal, span, { all = false, glows = false } = {}) {
  const plain = {}
  for (const key of ['colour', 'rough', 'glow']) {
    const [low, top] = span[key]
    if (!low.every((n, k) => top[k] - n < 0.008) || (all && (key !== 'glow' || glows))) continue
    plain[key] = low.map((n, k) => Number(((n + top[k]) / 2).toFixed(4)))
    out[key] = null
  }
  const maps = { size: spots.size, colour: out.colour, normal, rough: out.rough, glow: out.glow, plain, clear: span.colour[0][3] < 0.996 }
  if (!spots.flat) for (const key of ['colour', 'normal', 'rough', 'glow']) if (maps[key]) spread(maps[key], spots)
  if (!spots.flat && normal) lengthened(normal, spots)
  for (const key of ['colour', 'normal', 'rough', 'glow']) if (maps[key]) maps[key] = new Uint8Array(maps[key].buffer)
  return maps
}

export const spanOf = () => [[1, 1, 1, 1], [0, 0, 0, 0]]

// put writes four numbers from 0 to 1 at a spot, and keeps in a span between which they lie.
export function put(to, at, span, a, b, c, d) {
  const low = span[0]
  const top = span[1]
  to[at] = a * 255
  to[at + 1] = b * 255
  to[at + 2] = c * 255
  to[at + 3] = d * 255
  if (a < low[0]) low[0] = a
  if (a > top[0]) top[0] = a
  if (b < low[1]) low[1] = b
  if (b > top[1]) top[1] = b
  if (c < low[2]) low[2] = c
  if (c > top[2]) top[2] = c
  if (d < low[3]) low[3] = d
  if (d > top[3]) top[3] = d
}

// ---- from heights to bumps

// tilted is where each spot looks, against where its body does, as a picture of bumps has it: red to the right of the
// square, green up. tilts is where they look by a picture of bumps that lay beneath.
export function tilted(ground, spots, high, tilts) {
  const { size, count } = spots
  const out = new Uint8ClampedArray(size * size * 4)
  const [places, looks] = [new Float32Array(BIT * 3), new Float32Array(BIT * 3)]
  const tilt = tiltOf(ground, spots, high, tilts, out)
  for (let from = 0; from < count; from += BIT) {
    const many = Math.min(BIT, count - from)
    if (!spots.flat) spots.fill(from, many, places, looks)
    for (let i = 0; i < many; i++) tilt(from + i, looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2])
  }
  return out
}

// tiltOf gives what does that for one spot, whose body looks to lx, ly, lz.
export function tiltOf(ground, spots, high, tilts, out) {
  const { size, cell, of, flat, grows, right, tri, isle } = spots
  return (n, lx, ly, lz) => {
    const c = cell[n]
    const x = c % size
    const y = (c - x) / size
    const own = high[n]
    let nx
    let ny
    let nz = 1
    if (flat) {
      const row = y * size
      const k = size / (2 * ground.tile)
      let hu = (high[row + ((x + 1) % size)] - high[row + ((x + size - 1) % size)]) * k
      let hv = (high[((y + 1) % size) * size + x] - high[((y + size - 1) % size) * size + x]) * k
      if (tilts && !hu && !hv) {
        // Nothing but the picture: it stays as it is, however steep.
        hu = -tilts[n * 3]
        hv = -tilts[n * 3 + 1]
        nz = Math.max(0.02, tilts[n * 3 + 2])
      } else if (tilts) {
        const z = Math.max(0.05, tilts[n * 3 + 2])
        hu -= tilts[n * 3] / z
        hv -= tilts[n * 3 + 1] / z
      }
      nx = -hu
      ny = -hv
    } else {
      const t = tri[n]
      const home = isle[t]
      const at = (dx, dy) => {
        if (x + dx < 0 || x + dx >= size || y + dy < 0 || y + dy >= size) return -1
        const o = of[c + dy * size + dx]
        return o >= 0 && isle[tri[o]] === home ? o : -1
      }
      const slope = (dx, dy) => {
        const [a, b] = [at(-dx, -dy), at(dx, dy)]
        return a >= 0 && b >= 0 ? ((high[b] - high[a]) * size) / 2 : b >= 0 ? (high[b] - own) * size : a >= 0 ? (own - high[a]) * size : 0
      }
      const hu = slope(1, 0)
      const hv = slope(0, 1)
      const g = t * 6
      let gx = grows[g] * hu + grows[g + 3] * hv
      let gy = grows[g + 1] * hu + grows[g + 4] * hv
      let gz = grows[g + 2] * hu + grows[g + 5] * hv
      const steep = Math.sqrt(gx * gx + gy * gy + gz * gz)
      if (steep > STEEP) {
        gx *= STEEP / steep
        gy *= STEEP / steep
        gz *= STEEP / steep
      }
      const wx = (tilts ? tilts[n * 3] : lx) - gx
      const wy = (tilts ? tilts[n * 3 + 1] : ly) - gy
      const wz = (tilts ? tilts[n * 3 + 2] : lz) - gz
      // As the square lies there: to its right, up it, and out of it.
      const r = t * 4
      const along = right[r] * lx + right[r + 1] * ly + right[r + 2] * lz
      let [tx, ty, tz] = [right[r] - lx * along, right[r + 1] - ly * along, right[r + 2] - lz * along]
      const long = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1
      tx /= long
      ty /= long
      tz /= long
      const s = right[r + 3] || 1
      const [bx, by, bz] = [(ly * tz - lz * ty) * s, (lz * tx - lx * tz) * s, (lx * ty - ly * tx) * s]
      nx = wx * tx + wy * ty + wz * tz
      ny = wx * bx + wy * by + wz * bz
      nz = Math.max(0.02, wx * lx + wy * ly + wz * lz)
    }
    const long = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
    out[c * 4] = (nx / long) * 127.5 + 127.5
    out[c * 4 + 1] = (ny / long) * 127.5 + 127.5
    out[c * 4 + 2] = (nz / long) * 127.5 + 127.5
    out[c * 4 + 3] = 255
  }
}

// peeked is one thing of a ground alone, as a picture: { size, data, low, high }. what is a number of the body or of its
// texture, height, edges, hollows or light, from dark to light; or layer, for one layer by its row in each run, or null where
// a run has it not: by itself and clear where it is not, or with mask only where its masks let it be, in light on dark.
function peeked(ground, coats, size, pictures, { what, rows = [], mask = false }) {
  const spots = ground.spots(size)
  const { count, cell } = spots
  const data = new Uint8ClampedArray(size * size * 4)
  const grey = (values, low, high) => {
    const long = high - low || 1
    for (let n = 0; n < count; n++) {
      const to = cell[n] * 4
      data[to] = data[to + 1] = data[to + 2] = ((values[n] - low) / long) * 255
      data[to + 3] = 255
    }
    return { size, data: done(data, spots), low, high }
  }
  if (what === 'edges') return grey(spots.bend(), 0, 1)
  if (what === 'light') return grey(spots.shade(), 0, 1)
  if (what === 'hollows') {
    const [bend, shade] = [spots.bend(), spots.shade()]
    return grey(bend.map((n, i) => Math.min(1, Math.max(0, -n) * 0.6 + (1 - shade[i]) * 1.15)), 0, 1)
  }
  if (what === 'height') {
    const work = new Work(ground, coats, size, pictures)
    work.lays()
    const [low, high] = work.span.high
    return high - low > 1e-9 ? grey(work.high, low, high) : grey(new Float32Array(count).fill(0.5), 0, 1)
  }
  const part = new Float32Array(count)
  const peek = { rows, part, as: mask ? 'mask' : 'layer' }
  if (mask) {
    new Work(ground, coats, size, pictures, { peek }).lays()
    return grey(part, 0, 1)
  }
  // A layer by itself lies on nothing: its colour is what it leaves on grey.
  const work = new Work(ground, coats.map((coat, r) => (coat && rows[r] !== null ? { ...coat, layers: onlyRow(coat.layers, rows[r]).layers, under: { color: [0.5, 0.5, 0.5], roughness: 0.6, metalness: 0, glow: [0, 0, 0], opacity: 1 } } : null)), size, pictures, { peek })
  work.lays()
  const { colour } = work.out
  for (let n = 0; n < count; n++) {
    const to = cell[n] * 4
    for (let k = 0; k < 3; k++) data[to + k] = colour[to + k]
    data[to + 3] = part[n] * 255
  }
  return { size, data: done(data, spots) }
}

// onlyRow hides all layers but one, with what is in it and what it is in: { layers, next }.
function onlyRow(layers, row, first = 0) {
  let next = first
  const out = layers.map((layer) => {
    const own = next
    const end = own + rowsIn([layer])
    next = end
    if (own === row) return { ...layer, hidden: false }
    if (row > own && row < end) return { ...layer, hidden: false, layers: onlyRow(layer.layers, row, own + 1).layers }
    return { ...layer, hidden: true }
  })
  return { layers: out, next }
}

function done(data, spots) {
  spread(data, spots)
  return new Uint8Array(data.buffer)
}

// spread has what no piece covers take the colours of what is nearest to it, so that no seam shows where the picture is
// made smaller: from pictures that are half as large each time.
function spread(map, { size, of }) {
  const levels = [{ size, data: map, there: null }]
  for (let n = size; n > 1; n >>= 1) {
    const { data, there } = levels.at(-1)
    const half = n >> 1
    const next = { size: half, data: new Uint8ClampedArray(half * half * 4), there: new Uint8Array(half * half) }
    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        let all = 0
        for (let k = 0; k < 4; k++) {
          const c = (y * 2 + (k >> 1)) * n + x * 2 + (k & 1)
          if (there ? !there[c] : of[c] < 0) continue
          r += data[c * 4]
          g += data[c * 4 + 1]
          b += data[c * 4 + 2]
          a += data[c * 4 + 3]
          all++
        }
        if (!all) continue
        const to = y * half + x
        next.there[to] = 1
        next.data[to * 4] = r / all
        next.data[to * 4 + 1] = g / all
        next.data[to * 4 + 2] = b / all
        next.data[to * 4 + 3] = a / all
      }
    }
    levels.push(next)
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const { size: n, data, there } = levels[l]
    const { data: from, size: half } = levels[l + 1]
    for (let c = 0; c < n * n; c++) {
      if (there ? there[c] : of[c] >= 0) continue
      const x = c % n
      const s = (((c - x) / n) >> 1) * half + (x >> 1)
      for (let k = 0; k < 4; k++) data[c * 4 + k] = from[s * 4 + k]
      if (there) there[c] = 1
    }
  }
}

// lengthened has the bumps that were mixed for what no piece covers as long as all others: most games keep only two of their three numbers
// and reckon the third by that.
function lengthened(map, { of }) {
  for (let c = 0; c < of.length; c++) {
    if (of[c] >= 0) continue
    const [x, y, z] = [map[c * 4] - 127.5, map[c * 4 + 1] - 127.5, map[c * 4 + 2] - 127.5]
    const by = 127.5 / (Math.sqrt(x * x + y * y + z * z) || 1)
    map[c * 4] = x * by + 127.5
    map[c * 4 + 1] = y * by + 127.5
    map[c * 4 + 2] = z * by + 127.5
  }
}

// memoryOf are the arrays of what was made, to hand them to another thread without a copy.
export function memoryOf({ mesh, was, maps, data, patches = [] }) {
  const all = [was, data, ...patches.flatMap((one) => Object.values(one.maps)), ...(mesh ? ['positions', 'normals', 'uvs', 'index', 'from', 'faces', 'colours'].map((key) => mesh[key]) : []), ...(maps ? ['colour', 'normal', 'rough', 'glow'].map((key) => maps[key]) : [])]
  return [...new Set(all.filter(Boolean).map((one) => one.buffer))]
}
