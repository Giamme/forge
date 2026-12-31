// brush.js: makes the pictures of a texture out of its layers: its colour, how it is bumped, how rough, metallic and
// shaded it is, and where it glows. It works through the spots of a ground (ground.js) in bits, one layer after the
// other (laying.js), so that it takes little room; the same order always gives the same bytes. It runs beside the page (worker.js).
import { unpack } from '../geo/body.js'
import { lit } from '../doc/looks.js'
import { RAD } from '../geo/vec.js'
import { Ground, lightIn, numbered, placed } from './ground.js'
import { BIT, back, beneath, programOf, rowsIn, stateFor } from './laying.js'
import { Pad, standOf, textOf } from './pad.js'
import { PIXEL, sample } from './patterns.js'
import { Tree } from './tree.js'

const KEPT = 3 // grounds that are kept
const STEEP = 3 // how steep a bump may be: more is a wall that no light comes to

export class Brush {
  constructor() {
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
    if (order.sources) return onto(order)
    if (order.pad && !coats) return this.goOn(order)
    const own = coats.map((coat, r) => Boolean(coat) && !tiles[r])
    let ground = null
    if (own.some(Boolean)) {
      const known = `${key} ${own.map(Number).join('')}`
      ground = this.grounds.get(known) ?? new Ground({ mesh, shift, wanted: own, body: body && unpack(body) })
      if (body) ground.body ??= unpack(body)
      this.grounds.delete(known)
      this.grounds.set(known, ground)
      while (this.grounds.size > KEPT) this.grounds.delete(this.grounds.keys().next().value)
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
    return { size, count, cell, px: tile / size, ranges: [[0, count]], fill, bit: (from, many, into) => (fill(from, many, into.at, into.looks), numbered(into.n, from, many), Object.assign(into, { count: many })), flat: true }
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
    this.runs = coats.map((coat, r) => {
      const [begin, end] = ranges[r]
      if (!coat || begin === end) return null
      const room = { ground, spots: this.spots, box: ground.box, px, tile, pictures, wides: this.wides, run: r, rows: rowsIn(coat.layers), ...more, peek: more.peek && more.peek.rows[r] !== null ? { ...more.peek, row: more.peek.rows[r] } : null }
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
    for (const op of this.ops) {
      op.begin()
      this.stage(op, all)
      op.work()
      if (live === null || op.key >= live) this.beginAt(op)
    }
    this.covers.forEach((covers) => covers?.fill(0))
    for (const run of this.runs) if (run) all(run, this.lay)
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
  for (const key of ['colour', 'normal', 'rough', 'glow']) if (maps[key]) maps[key] = new Uint8Array(maps[key].buffer)
  return maps
}

const spanOf = () => [[1, 1, 1, 1], [0, 0, 0, 0]]

// put writes four numbers from 0 to 1 at a spot, and keeps in a span between which they lie.
function put(to, at, [low, top], ...values) {
  for (let k = 0; k < 4; k++) {
    const n = values[k]
    to[at + k] = n * 255
    if (n < low[k]) low[k] = n
    if (n > top[k]) top[k] = n
  }
}

// ---- one body onto another

// onto has a body wear what others look like that lie about it, as a fine one gives its bumps and colours to a coarse one:
// { fresh } where its places on the square will not do, or { maps, missed }. mesh and shift are as in Ground. sources are
// the others: { positions, normals, uvs, index, runs, looks }, in the place of the body, with looks saying for each run what it is made of, and
// slots of pictures { width, height, data, up, laid }. reach is how far from the body they are looked for, or null for as
// far as they are; occlusion how dark their hollows become. missed is the part of the body that finds nothing before it.
function onto({ mesh, shift, size, sources, reach, occlusion }) {
  const ground = new Ground({ mesh, shift, wanted: mesh.runs.map(() => true) })
  if (ground.fresh) return { fresh: true, strips: ground.strips }
  const spots = ground.spots(size)
  const { count, cell } = spots
  const corners = sources.reduce((sum, one) => sum + one.positions.length / 3, 0)
  const [points, looks] = [new Float32Array(corners * 3), new Float32Array(corners * 3)]
  const uvs = new Float32Array(corners * 2)
  const index = []
  const runs = [] // of all of them: { end, look }
  let base = 0
  for (const one of sources) {
    points.set(one.positions, base * 3)
    looks.set(one.normals, base * 3)
    uvs.set(one.uvs, base * 2)
    one.runs.forEach(({ start, count: many }, r) => {
      for (let i = start; i < start + many; i++) index.push(one.index[i] + base)
      runs.push({ end: index.length, look: one.looks[r] })
    })
    base += one.positions.length / 3
  }
  const lookOf = new Uint16Array(index.length / 3)
  let from = 0
  runs.forEach(({ end }, r) => (lookOf.fill(r, from / 3, end / 3), (from = end)))
  const tris = Uint32Array.from(index)
  const tree = new Tree(points, tris)
  const [at, look] = [new Float32Array(3), new Float32Array(3)]
  let far = reach
  if (far === null) {
    // As far as the furthest of some hundred places, and a little more.
    far = ground.long * 0.002
    for (let n = 0; n < count; n += Math.max(1, Math.floor(count / 600))) {
      spots.fill(n, 1, at, look)
      if (tree.nearest(...at) >= 0) far = Math.max(far, tree.far * 1.3)
    }
    far = Math.min(far, ground.long * 0.25)
  }
  const [hits, ways] = [new Float32Array(count * 3), new Float32Array(count * 3)]
  const tilts = new Float32Array(count * 3)
  const all = size * size * 4
  const out = { colour: new Uint8ClampedArray(all), rough: new Uint8ClampedArray(all), glow: new Uint8ClampedArray(all) }
  const span = { colour: spanOf(), rough: spanOf(), glow: spanOf() }
  const own = Array.from({ length: count }, () => null)
  let missed = 0
  for (let n = 0; n < count; n++) {
    spots.fill(n, 1, at, look)
    let t = tree.ray(at[0] + look[0] * far, at[1] + look[1] * far, at[2] + look[2] * far, -look[0], -look[1], -look[2], far * 2) < far * 2 ? tree.hit : -1
    if (t < 0) {
      missed++
      t = tree.nearest(...at)
    }
    const [q, r] = [tree.hitU, tree.hitV]
    const p = 1 - q - r
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]]
    const normal = [0, 1, 2].map((k) => looks[a * 3 + k] * p + looks[b * 3 + k] * q + looks[c * 3 + k] * r)
    const long = Math.hypot(...normal) || 1
    for (let k = 0; k < 3; k++) {
      hits[n * 3 + k] = points[a * 3 + k] * p + points[b * 3 + k] * q + points[c * 3 + k] * r
      ways[n * 3 + k] = tilts[n * 3 + k] = normal[k] / long
    }
    const { color, roughness, metalness, glow, opacity, maps = {} } = runs[lookOf[t]].look
    const [u, v] = [uvs[a * 2] * p + uvs[b * 2] * q + uvs[c * 2] * r, uvs[a * 2 + 1] * p + uvs[b * 2 + 1] * q + uvs[c * 2 + 1] * r]
    const seen = { color, opacity, rough: roughness, metal: metalness, dark: 1, glow }
    if (maps.colour) {
      taken(maps.colour, u, v)
      seen.color = color.map((one, k) => back(lit(PIXEL[k]) * lit(one)))
      seen.opacity = opacity * PIXEL[3]
    }
    if (maps.rough) {
      taken(maps.rough, u, v)
      seen.rough = roughness * PIXEL[1]
      seen.metal = metalness * PIXEL[2]
    }
    if (maps.shade) seen.dark = (taken(maps.shade, u, v), PIXEL[0])
    if (maps.glow) {
      taken(maps.glow, u, v)
      seen.glow = glow.map((one, k) => back(lit(PIXEL[k]) * lit(one)))
    }
    if (maps.normal) {
      taken(maps.normal, u, v)
      const [x, y, z] = [PIXEL[0] * 2 - 1, PIXEL[1] * 2 - 1, PIXEL[2] * 2 - 1]
      const [e, f] = [[0, 1, 2].map((k) => points[b * 3 + k] - points[a * 3 + k]), [0, 1, 2].map((k) => points[c * 3 + k] - points[a * 3 + k])]
      const [u1, v1, u2, v2] = [uvs[b * 2] - uvs[a * 2], uvs[b * 2 + 1] - uvs[a * 2 + 1], uvs[c * 2] - uvs[a * 2], uvs[c * 2 + 1] - uvs[a * 2 + 1]]
      const det = u1 * v2 - u2 * v1
      const nn = [ways[n * 3], ways[n * 3 + 1], ways[n * 3 + 2]]
      let right = e.map((one, k) => (one * v2 - f[k] * v1) * Math.sign(det))
      const along = right[0] * nn[0] + right[1] * nn[1] + right[2] * nn[2]
      right = right.map((one, k) => one - nn[k] * along)
      const wide = Math.hypot(...right)
      if (wide > 0 && det) {
        const s = Math.sign(det)
        const up = [nn[1] * right[2] - nn[2] * right[1], nn[2] * right[0] - nn[0] * right[2], nn[0] * right[1] - nn[1] * right[0]].map((one) => (one * s) / wide)
        for (let k = 0; k < 3; k++) tilts[n * 3 + k] = (right[k] / wide) * x + up[k] * y + nn[k] * z
      }
    }
    own[n] = seen
  }
  const light = occlusion ? spots.reckoned(((ask) => (_, __, n) => ask(hits.subarray(n * 3, n * 3 + 3), ways.subarray(n * 3, n * 3 + 3), n))(lightIn(tree, ground.long / 3, ground.long * 1e-4)), spots.sparsely) : null
  for (let n = 0; n < count; n++) {
    const { color, opacity, rough, metal, dark, glow } = own[n]
    const to = cell[n] * 4
    put(out.colour, to, span.colour, ...color, opacity)
    put(out.rough, to, span.rough, dark * (light ? 1 - (1 - light[n]) * occlusion : 1), rough, metal, 1)
    put(out.glow, to, span.glow, ...glow, 1)
  }
  return { maps: closed(spots, out, tilted(ground, spots, new Float32Array(count), tilts), span), missed: missed / count }
}

// taken reads a picture as it lies on a body: up says that its rows begin at the foot.
function taken({ laid, ...picture }, u, v) {
  const { repeat = [1, 1], offset = [0, 0], turn = 0 } = laid ?? {}
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  const [x, y] = [u * repeat[0], v * repeat[1]]
  const [a, b] = [x * cos + y * sin + offset[0], y * cos - x * sin + offset[1]]
  sample(picture, a, picture.up ? 1 - b : b)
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
      if (tilts) {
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

// memoryOf are the arrays of what was made, to hand them to another thread without a copy.
export function memoryOf({ mesh, was, maps, data, patches = [] }) {
  const all = [was, data, ...patches.flatMap((one) => Object.values(one.maps)), ...(mesh ? ['positions', 'normals', 'uvs', 'index', 'from', 'faces', 'colours'].map((key) => mesh[key]) : []), ...(maps ? ['colour', 'normal', 'rough', 'glow'].map((key) => maps[key]) : [])]
  return [...new Set(all.filter(Boolean).map((one) => one.buffer))]
}
