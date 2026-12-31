// brush.js: makes the pictures of a texture out of its layers: its colour, how it is bumped, how rough, metallic and
// shaded it is, and where it glows. It works through the spots of a ground (ground.js) in bits, one layer after the
// other, so that it takes little room; the same order always gives the same bytes. It runs beside the page (worker.js).
import { unpack } from '../geo/body.js'
import { lit } from '../doc/looks.js'
import { RAD } from '../geo/vec.js'
import { coatedWith } from './fields.js'
import { Ground, lightIn, placed } from './ground.js'
import { letteredBy } from './letters.js'
import { PLACED, mirrored } from './masks.js'
import { clouds, step } from './noise.js'
import { LAYERS, PIXEL, sample } from './patterns.js'
import { Tree } from './tree.js'

const BIT = 2048 // spots at a time
const KEPT = 3 // grounds that are kept
const STEEP = 3 // how steep a bump may be: more is a wall that no light comes to

const clamp = (n) => (n < 0 ? 0 : n > 1 ? 1 : n)

export class Brush {
  constructor() {
    this.grounds = new Map() // a body, as a text -> its ground
  }

  // make takes an order and gives { mesh, was, maps }:
  //   key, mesh, shift, body   what is painted on: see Ground. body is there where a mask asks for marks or names
  //   coats     for each run of the mesh what is on it: { under, layers, occlusion }, or null (see painted)
  //   tiles     for each run how many metres a square covers that goes on into itself, or 0
  //   size      how many spots the square has across
  //   pictures  those that layers name: { path: { width, height, data } }
  // mesh is the mesh with places for the maps, where it needs others than it has, and was says which corner each of its
  // corners was. maps are null where no run has a texture of the body's own.
  make(order) {
    const { key, mesh, shift, body, coats, tiles = [], size, pictures = {} } = order
    if (order.square) return { maps: this.square(order) }
    if (order.sources) return onto(order)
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
    const maps = ground && painted(ground, coats.map((coat, r) => (own[r] ? coat : null)), size, pictures)
    if (!ground?.fresh && !tiles.some(Boolean)) return { maps }
    const uvs = ground ? ground.uvs.slice() : Float64Array.from({ length: mesh.index.length * 2 }, (_, i) => mesh.uvs[mesh.index[i >> 1] * 2 + (i & 1)])
    mesh.runs.forEach((run, r) => tiles[r] && laidInSquares(mesh, shift, run, tiles[r], uvs))
    return { maps, ...placed(mesh, uvs) }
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
    return { size, count, cell, px: tile / size, ranges: [[0, count]], fill, bit: (from, many, into) => (fill(from, many, into.at, into.looks), Object.assign(into, { from, count: many })), flat: true }
  }
}

// ---- layers ---------------------------------------------------------------------------------------------------

// painted gives the maps of a ground, whose runs have a coat each, or null: { size, colour, normal, rough, glow, plain },
// each four bytes a spot, row by row from below, or null where it would say the same everywhere: plain says that then.
// covers says for each run how much of it each of its layers is on, from 0 to 1.
export function painted(ground, coats, size, pictures) {
  const spots = ground.spots(size)
  const { count, cell } = spots
  const all = size * size * 4
  const out = { colour: new Uint8ClampedArray(all), rough: new Uint8ClampedArray(all), glow: new Uint8ClampedArray(all) }
  const high = new Float32Array(count)
  let tilts = null
  const span = { colour: spanOf(), rough: spanOf(), glow: spanOf(), high: [Infinity, -Infinity] }
  const covers = coats.map((coat) => coat && coat.layers.map(() => 0))
  const state = Object.fromEntries(['r', 'g', 'b', 'a', 'rough', 'metal', 'high', 'dark', 'er', 'eg', 'eb'].map((key) => [key, new Float32Array(BIT)]))
  const bit = { at: new Float32Array(BIT * 3), looks: new Float32Array(BIT * 3), relief: state.high }
  coats.forEach((coat, r) => {
    const [begin, end] = spots.ranges[r]
    if (!coat || begin === end) return
    const { tile = 0 } = ground
    const room = { ground, spots, box: ground.box, px: spots.px, tile, pictures }
    const layers = coat.layers.map((layer, n) => ready(layer, room, (part) => (covers[r][n] += part / (end - begin))))
    const under = beneath(coat.under, room)
    if (under.normal) tilts ??= new Float32Array(count * 3)
    const shade = coat.occlusion && !tile ? spots.shade() : null
    for (let from = begin; from < end; from += BIT) {
      const many = Math.min(BIT, end - from)
      spots.bit(from, many, bit)
      under.lay(state, bit, tilts)
      bit.low = 0
      bit.high = 0
      for (const layer of layers) layer(state, bit)
      for (let i = 0; i < many; i++) {
        const to = cell[from + i] * 4
        high[from + i] = state.high[i]
        if (state.high[i] < span.high[0]) span.high[0] = state.high[i]
        if (state.high[i] > span.high[1]) span.high[1] = state.high[i]
        put(out.colour, to, span.colour, state.r[i], state.g[i], state.b[i], state.a[i])
        const light = shade ? 1 - (1 - shade[from + i]) * coat.occlusion : 1
        put(out.rough, to, span.rough, light * state.dark[i], state.rough[i], state.metal[i], 1)
        put(out.glow, to, span.glow, state.er[i], state.eg[i], state.eb[i], 1)
      }
    }
  })
  const bumped = span.high[1] - span.high[0] > spots.px * 1e-3 || tilts !== null
  const normal = bumped ? tilted(ground, spots, high, tilts) : null
  return { ...closed(spots, out, normal, span), covers }
}

// closed are the maps in the end: without those that say the same everywhere, and with what lies beside the pieces filled.
function closed(spots, out, normal, span) {
  const plain = {}
  for (const key of ['colour', 'rough', 'glow']) {
    const [low, top] = span[key]
    if (!low.every((n, k) => top[k] - n < 0.008)) continue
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

// beneath is what lies under all layers: the numbers of a material, and its pictures as they lie on the body.
function beneath({ color, roughness, metalness, glow, opacity, maps = {}, repeat = [1, 1], offset = [0, 0], turn = 0, heightScale = 0, normalScale = 1, colours = false }, { ground, tile, pictures }) {
  const own = Object.fromEntries(Object.entries(maps).filter(([, name]) => pictures[name]).map(([key, name]) => [key, pictures[name]]))
  const some = Object.keys(own).length > 0
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  const linear = color.map(lit)
  const shine = glow.map(lit)
  const { mesh } = ground
  // Which way the picture of bumps lies on each triangle: as its places go.
  const ways = own.normal && !tile ? waysIn(ground) : null
  const lay = (state, bit, tilts) => {
    for (let i = 0; i < bit.count; i++) {
      state.r[i] = color[0]
      state.g[i] = color[1]
      state.b[i] = color[2]
      state.a[i] = opacity
      state.rough[i] = roughness
      state.metal[i] = metalness
      state.high[i] = 0
      state.dark[i] = 1
      state.er[i] = glow[0]
      state.eg[i] = glow[1]
      state.eb[i] = glow[2]
      if (tilts) for (let k = 0; k < 3; k++) tilts[(bit.from + i) * 3 + k] = bit.looks[i * 3 + k]
      if (!some && !colours) continue
      let u
      let v
      if (tile) [u, v] = [bit.at[i * 3] / tile, bit.at[i * 3 + 1] / tile]
      else {
        const t = bit.tri[i] * 3
        const [a, b, c] = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]
        const [q, r] = [bit.u[i], bit.v[i]]
        const p = 1 - q - r
        if (colours) {
          state.r[i] = back(Math.max(0, mesh.colours[a * 3] * p + mesh.colours[b * 3] * q + mesh.colours[c * 3] * r))
          state.g[i] = back(Math.max(0, mesh.colours[a * 3 + 1] * p + mesh.colours[b * 3 + 1] * q + mesh.colours[c * 3 + 1] * r))
          state.b[i] = back(Math.max(0, mesh.colours[a * 3 + 2] * p + mesh.colours[b * 3 + 2] * q + mesh.colours[c * 3 + 2] * r))
        }
        if (!some) continue
        const x = (mesh.uvs[a * 2] * p + mesh.uvs[b * 2] * q + mesh.uvs[c * 2] * r) * repeat[0]
        const y = (mesh.uvs[a * 2 + 1] * p + mesh.uvs[b * 2 + 1] * q + mesh.uvs[c * 2 + 1] * r) * repeat[1]
        u = x * cos + y * sin + offset[0]
        v = y * cos - x * sin + offset[1]
      }
      if (own.colour) {
        sample(own.colour, u, v)
        state.r[i] = back(lit(PIXEL[0]) * linear[0])
        state.g[i] = back(lit(PIXEL[1]) * linear[1])
        state.b[i] = back(lit(PIXEL[2]) * linear[2])
        state.a[i] *= PIXEL[3]
      }
      if (own.opacity) {
        sample(own.opacity, u, v)
        state.a[i] *= PIXEL[1] * PIXEL[3]
      }
      if (own.rough) {
        sample(own.rough, u, v)
        state.rough[i] *= PIXEL[1]
      }
      if (own.metal) {
        sample(own.metal, u, v)
        state.metal[i] *= PIXEL[2]
      }
      if (own.shade) {
        sample(own.shade, u, v)
        state.dark[i] = PIXEL[0]
      }
      if (own.glow) {
        sample(own.glow, u, v)
        state.er[i] = back(lit(PIXEL[0]) * shine[0])
        state.eg[i] = back(lit(PIXEL[1]) * shine[1])
        state.eb[i] = back(lit(PIXEL[2]) * shine[2])
      }
      if (own.height) {
        sample(own.height, u, v)
        state.high[i] = (0.2126 * PIXEL[0] + 0.7152 * PIXEL[1] + 0.0722 * PIXEL[2] - 0.5) * heightScale
      }
      if (own.normal && tilts) {
        sample(own.normal, u, v)
        const [x, y, z] = [(PIXEL[0] * 2 - 1) * normalScale, (PIXEL[1] * 2 - 1) * normalScale, PIXEL[2] * 2 - 1]
        const n = (bit.from + i) * 3
        if (tile) tilts.set([x, y, z], n)
        else {
          const w = bit.tri[i] * 6
          for (let k = 0; k < 3; k++) tilts[n + k] = ways[w + k] * x + ways[w + 3 + k] * y + bit.looks[i * 3 + k] * z
        }
      }
    }
  }
  return { lay, normal: Boolean(own.normal) }
}

// waysIn are for each triangle of a mesh the ways to the right and up of the picture that lies on it by its own places.
function waysIn({ at, mesh: { index, uvs } }) {
  const out = new Float32Array(index.length * 2)
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]]
    const e = [0, 1, 2].map((k) => at[b * 3 + k] - at[a * 3 + k])
    const f = [0, 1, 2].map((k) => at[c * 3 + k] - at[a * 3 + k])
    const [u1, v1, u2, v2] = [uvs[b * 2] - uvs[a * 2], uvs[b * 2 + 1] - uvs[a * 2 + 1], uvs[c * 2] - uvs[a * 2], uvs[c * 2 + 1] - uvs[a * 2 + 1]]
    const det = u1 * v2 - u2 * v1 || 1
    const right = e.map((n, k) => (n * v2 - f[k] * v1) / det)
    const up = e.map((n, k) => (f[k] * u1 - n * u2) / det)
    const [r, s] = [Math.hypot(...right) || 1, Math.hypot(...up) || 1]
    out.set([...right.map((n) => n / r), ...up.map((n) => n / s)], t * 2)
  }
  return out
}

// ready makes of a layer what lays it on a bit: work(state, bit).
function ready(raw, room, told) {
  const layer = coatedWith(raw)
  const { kind, color, color2, roughness, roughness2, metalness, glow, alpha, opacity, blend, levels, mask } = layer
  const high = layer.height
  const pattern = patternOf(layer, room)
  const covers = maskOf(mask, room)
  const out = new Float64Array(4)
  const mixed = BLENDS[blend]
  // What has no second colour is only where its first one is.
  const [allColour, allRough] = [color2 !== null || kind === 'picture', roughness2 !== null]
  const from = color2 ?? color
  return (state, bit) => {
    const { count } = bit
    const picture = kind === 'picture' && layer.as !== 'height'
    const decal = kind === 'decal' && layer.file
    // How high what was there stands, for masks and for what fills it up.
    const [low, top] = [bit.low, bit.high]
    let sum = 0
    for (let i = 0; i < count; i++) {
      let w = opacity
      if (covers) w *= covers(i, bit)
      if (w < 0.004) continue
      out[2] = 1
      pattern(i, bit, out)
      const v = out[0]
      const there = out[2]
      sum += w * there
      const wc = w * (allColour ? (picture ? there : 1) : there)
      if (wc > 0.002 && (color || picture || decal)) {
        let r
        let g
        let b
        if (picture || decal) {
          r = PIXEL[0]
          g = PIXEL[1]
          b = PIXEL[2]
          if (color) {
            r *= color[0]
            g *= color[1]
            b *= color[2]
          }
        } else {
          r = from[0] + (color[0] - from[0]) * v
          g = from[1] + (color[1] - from[1]) * v
          b = from[2] + (color[2] - from[2]) * v
        }
        if (out[3]) {
          const k = 1 + out[3]
          r *= k
          g *= k
          b *= k
        }
        if (mixed) {
          r = mixed(state.r[i], r)
          g = mixed(state.g[i], g)
          b = mixed(state.b[i], b)
        }
        state.r[i] = clamp(state.r[i] + (r - state.r[i]) * wc)
        state.g[i] = clamp(state.g[i] + (g - state.g[i]) * wc)
        state.b[i] = clamp(state.b[i] + (b - state.b[i]) * wc)
      } else if (!color && out[3] && wc > 0.002 && kind === 'brushed') {
        const k = 1 + out[3] * wc
        state.r[i] = clamp(state.r[i] * k)
        state.g[i] = clamp(state.g[i] * k)
        state.b[i] = clamp(state.b[i] * k)
      }
      const wr = w * (allRough ? 1 : there)
      if (roughness !== null) state.rough[i] += ((roughness2 === null ? roughness : roughness2 + (roughness - roughness2) * v) - state.rough[i]) * wr
      if (metalness !== null) state.metal[i] += (metalness - state.metal[i]) * w * there
      if (alpha !== null) state.a[i] += (alpha - state.a[i]) * w * there
      if (glow) {
        state.er[i] += (glow[0] - state.er[i]) * w * there
        state.eg[i] += (glow[1] - state.eg[i]) * w * there
        state.eb[i] += (glow[2] - state.eb[i]) * w * there
      }
      if (levels > 0) state.high[i] += (low + (top - low) * 0.9 - state.high[i]) * levels * w * there
      if (high) state.high[i] += out[1] * high * w
    }
    told(sum)
    bit.low = Math.min(low, low + Math.min(0, high))
    bit.high = Math.max(top, top + Math.max(0, high))
  }
}

const BLENDS = {
  normal: null,
  multiply: (a, b) => a * b,
  screen: (a, b) => 1 - (1 - a) * (1 - b),
  overlay: (a, b) => (a < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b)),
  soft: (a, b) => (1 - 2 * b) * a * a + 2 * b * a,
  add: (a, b) => a + b,
  darken: Math.min,
  lighten: Math.max,
}

// ---- where a pattern is on a body

// patternOf has a pattern asked at a spot: (i, bit, out).
function patternOf(layer, room) {
  const { kind, seed, turn, warp } = layer
  if (kind === 'stroke') return (i, bit, out) => ((out[0] = out[1] = 1), (out[3] = 0))
  if (kind === 'decal' || kind === 'text') return pressed(layer, room)
  const one = LAYERS[kind]
  const { box, tile, px } = room
  const picture = kind === 'picture' ? room.pictures[layer.file] : null
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  const size = layer.scale ?? 0.1
  if (!one.flat) {
    const at = one.make(layer, { ...room, wraps: [0, 0] })
    const bend = warp > 0 && !tile
    return (i, { at: places }, out) => {
      let x = places[i * 3]
      let y = places[i * 3 + 1]
      let z = places[i * 3 + 2]
      if (bend) {
        const [a, b, c] = [x / (size * 4), y / (size * 4), z / (size * 4)]
        const by = warp * size * 1.5
        const [p, q, r] = [clouds(a, b, c, 2, seed + 61) * by, clouds(a + 7, b, c, 2, seed + 62) * by, clouds(a, b + 5, c, 2, seed + 63) * by]
        x += p
        y += q
        z += r
      }
      if (turn && !tile) {
        const w = x * cos + z * sin
        z = z * cos - x * sin
        x = w
      }
      at(x, y, z, out)
    }
  }
  const [unitU, unitV] = one.unit(layer, { picture })
  if (tile) {
    const wraps = [Math.max(1, Math.round(tile / unitU)), Math.max(1, Math.round(tile / unitV))]
    const at = one.make(layer, { ...room, wraps, picture })
    const [ku, kv] = [(wraps[0] * unitU) / tile, (wraps[1] * unitV) / tile]
    const quarter = Math.round(turn / 90) & 3
    return (i, { at: places }, out) => {
      const [x, y] = [places[i * 3], places[i * 3 + 1]]
      const [u, v] = quarter === 0 ? [x, y] : quarter === 1 ? [y, tile - x] : quarter === 2 ? [tile - x, tile - y] : [tile - y, x]
      at(u * ku, v * kv, 0, out)
    }
  }
  const { lay } = layer
  const bent = (u, v, n) => clouds(u / (size * 5), v / (size * 5), n, 2, seed + 61) * warp * size
  if (lay === 'around') {
    // Once about the upright axis through its middle, a whole number of times.
    const [cx, cz] = [(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2]
    const { spots } = room
    const radius = spots.keep('radius', () => {
      const [places, looks] = [new Float32Array(3), new Float32Array(3)]
      let [sum, all] = [0, 0]
      for (let n = 0; n < spots.count; n += Math.max(1, Math.floor(spots.count / 2000))) {
        spots.fill(n, 1, places, looks)
        if (Math.abs(looks[1]) > 0.85) continue
        sum += Math.hypot(places[0] - cx, places[2] - cz)
        all++
      }
      return all ? sum / all : (box.max[0] - box.min[0]) / 2
    })
    const round = 2 * Math.PI * radius
    const upright = Math.abs(sin) > 0.7
    const times = Math.max(1, Math.round(round / (upright ? unitV : unitU)))
    const k = (times * (upright ? unitV : unitU)) / round
    const at = one.make(layer, { ...room, wraps: upright ? [0, times] : [times, 0], picture })
    return (i, { at: places, looks }, out) => {
      const [x, y, z] = [places[i * 3] - cx, places[i * 3 + 1] - box.min[1], places[i * 3 + 2] - cz]
      if (Math.abs(looks[i * 3 + 1]) > 0.85) return at(x * cos - z * sin, -z * cos - x * sin, 0, out)
      const u = (Math.atan2(x, z) + Math.PI) * radius * k
      const v = y + (warp ? bent(u, y, 1) : 0)
      return upright ? at(v, u, 0, out) : at(u, v, 0, out)
    }
  }
  const at = one.make(layer, { ...room, wraps: [0, 0], picture })
  const { min, max } = box
  const show = (axis, way, x, y, z, out) => {
    let u = axis === 0 ? (way > 0 ? max[2] - z : z - min[2]) : axis === 1 ? x - min[0] : way > 0 ? x - min[0] : max[0] - x
    let v = axis === 1 ? (way > 0 ? max[2] - z : z - min[2]) : y - min[1]
    if (warp) [u, v] = [u + bent(u, v, 1), v + bent(u, v, 5)]
    if (turn) [u, v] = [u * cos + v * sin, v * cos - u * sin]
    at(u, v, 0, out)
  }
  if (lay === 'front' || lay === 'top') return (i, { at: places }, out) => show(lay === 'top' ? 1 : 2, 1, places[i * 3], places[i * 3 + 1], places[i * 3 + 2], out)
  if (lay === 'places') {
    const { mesh, long } = room.ground
    const [w, h] = kind === 'picture' ? [unitU, unitV] : [long, long]
    return (i, { tri, u, v }, out) => {
      const t = tri[i] * 3
      const [a, b, c] = [mesh.index[t] * 2, mesh.index[t + 1] * 2, mesh.index[t + 2] * 2]
      const p = 1 - u[i] - v[i]
      const x = (mesh.uvs[a] * p + mesh.uvs[b] * u[i] + mesh.uvs[c] * v[i]) * w
      const y = (mesh.uvs[a + 1] * p + mesh.uvs[b + 1] * u[i] + mesh.uvs[c + 1] * v[i]) * h
      at(x * cos + y * sin, y * cos - x * sin, 0, out)
    }
  }
  // From all six sides, and where a place looks between two of them a little of both.
  const [other, tint] = [new Float64Array(4), new Float64Array(4)]
  const soft = Math.max(0.05, Math.min(0.2, (px * 3) / size))
  return (i, { at: places, looks }, out) => {
    const x = places[i * 3]
    const y = places[i * 3 + 1]
    const z = places[i * 3 + 2]
    const nx = looks[i * 3]
    const ny = looks[i * 3 + 1]
    const nz = looks[i * 3 + 2]
    const ax = Math.abs(nx)
    const ay = Math.abs(ny)
    const az = Math.abs(nz)
    const first = ax > ay && ax > az ? 0 : ay >= az ? 1 : 2
    const next = first === 0 ? (ay >= az ? 1 : 2) : first === 1 ? (ax > az ? 0 : 2) : ax > ay ? 0 : 1
    const [a, b] = [first === 0 ? ax : first === 1 ? ay : az, next === 0 ? ax : next === 1 ? ay : az]
    show(first, first === 0 ? nx : first === 1 ? ny : nz, x, y, z, out)
    const part = 0.5 - (a - b) / (2 * soft)
    if (part <= 0) return
    tint.set(PIXEL)
    show(next, next === 0 ? nx : next === 1 ? ny : nz, x, y, z, other)
    for (let k = 0; k < 4; k++) {
      out[k] += (other[k] - out[k]) * part
      PIXEL[k] = tint[k] + (PIXEL[k] - tint[k]) * part
    }
  }
}

// pressed is a picture or a text that is pressed on a body at a place, as seen from where the body looks there.
function pressed(layer, room) {
  const { at, facing, size, turn, depth, mirror, bump } = layer
  const { ground, pictures, px } = room
  const picture = layer.kind === 'text' ? letteredBy(layer) : pictures[layer.file]
  if (!picture) return (i, bit, out) => ((out[0] = out[1] = out[2] = out[3] = 0), (PIXEL[3] = 0))
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  const wide = layer.kind === 'text' ? (size * picture.width) / picture.em : size
  const high = (wide * picture.height) / picture.width
  const places = mirrored([[at]], mirror).map(([place], n) => {
    const p = ground.onto(place)
    const look = facing && !n ? wayOf(facing) : ground.lookAt(p)
    const flat = Math.hypot(look[0], look[2])
    const right = flat > 0.05 ? [look[2] / flat, 0, -look[0] / flat] : [1, 0, 0]
    const up = [look[1] * right[2] - look[2] * right[1], look[2] * right[0] - look[0] * right[2], look[0] * right[1] - look[1] * right[0]]
    return { p, look, right: right.map((k, i) => k * cos + up[i] * sin), up: up.map((k, i) => k * cos - right[i] * sin) }
  })
  const deep = depth ?? Math.max(wide, high) / 2
  const fine = (px / wide) * picture.width // pixels of the picture that a spot covers
  const reads = fine > 1.5 ? Math.min(4, Math.ceil(fine)) : 1
  return (i, { at: spots, looks }, out) => {
    out[0] = 1
    out[1] = out[2] = out[3] = 0
    for (const { p, look, right, up } of places) {
      const [x, y, z] = [spots[i * 3] - p[0], spots[i * 3 + 1] - p[1], spots[i * 3 + 2] - p[2]]
      const u = (x * right[0] + y * right[1] + z * right[2]) / wide + 0.5
      const v = (x * up[0] + y * up[1] + z * up[2]) / high + 0.5
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) continue
      const off = Math.abs(x * look[0] + y * look[1] + z * look[2])
      if (off >= deep) continue
      const sees = step(0.02, 0.3, looks[i * 3] * look[0] + looks[i * 3 + 1] * look[1] + looks[i * 3 + 2] * look[2]) * (1 - step(deep * 0.85, deep, off))
      if (sees <= 0) continue
      // A picture that is finer than the spots is read several times for each, its colours by how solid they are.
      let [r, g, b, a] = [0, 0, 0, 0]
      for (let m = 0; m < reads; m++) {
        for (let n = 0; n < reads; n++) {
          sample(picture, u + (((m + 0.5) / reads - 0.5) * px) / wide, v + (((n + 0.5) / reads - 0.5) * px) / high, false)
          r += PIXEL[0] * PIXEL[3]
          g += PIXEL[1] * PIXEL[3]
          b += PIXEL[2] * PIXEL[3]
          a += PIXEL[3]
        }
      }
      if (a > 0) {
        PIXEL[0] = r / a
        PIXEL[1] = g / a
        PIXEL[2] = b / a
      }
      out[2] = (a / (reads * reads)) * sees
      out[1] = bump === false ? 0 : out[2]
      return
    }
  }
}

const SIDES = { right: [1, 0, 0], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] }
const wayOf = (way) => (typeof way === 'string' ? SIDES[way] : way.map((n) => n / Math.hypot(...way)))

// maskOf puts the masks of a layer together: (i, bit) => how much of the layer is there, or null for all of it.
function maskOf(masks, room) {
  if (!masks?.length) return null
  const { ground, spots, tile } = room
  const parts = masks.map((mask) => {
    const one = PLACED[mask.by]
    if (tile && one.needs) throw new Error(`a mask by ${mask.by} is about the form of a body, and a texture with tile lies on none: leave out tile, or the mask`)
    const more = { ...room, ground }
    if (one.needs === 'bends' || one.needs === 'both') more.bend = spots.bend(one.needs === 'both' ? undefined : (mask.width ?? undefined))
    if (one.needs === 'both') more.shade = spots.shade(mask.width ?? undefined)
    const at = one.make(mask, more)
    const { from, to, ragged, invert, how } = mask
    const grain = mask.by === 'edges' ? (mask.width ?? ground.long / 50) * 0.9 : ground.long / 18
    const near = mask.by === 'edges' || mask.by === 'hollows'
    return { how, at: (i, bit) => {
      let v = at(i, bit)
      if (ragged > 0 && (!near || v > 0.02)) {
        const { at: places } = bit
        v += clouds(places[i * 3] / grain, places[i * 3 + 1] / grain, places[i * 3 + 2] / grain, 4, 71) * ragged * 0.55 * (near ? Math.min(1, v * 4) : 1)
      }
      v = from === 0 && to === 1 ? clamp(v) : step(from, to, v)
      return invert ? 1 - v : v
    } }
  })
  if (parts.length === 1) return parts[0].at
  return (i, bit) => {
    let v = parts[0].at(i, bit)
    for (let n = 1; n < parts.length; n++) {
      const { how, at } = parts[n]
      if (how === 'plus') v = v >= 1 ? 1 : Math.max(v, at(i, bit))
      else if (v > 0) v *= how === 'less' ? 1 - at(i, bit) : at(i, bit)
    }
    return v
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
  if (ground.fresh) return { fresh: true }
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

const back = (n) => (n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055)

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
function tilted(ground, spots, high, tilts) {
  const { size, count, cell, of } = spots
  const out = new Uint8ClampedArray(size * size * 4)
  const [places, looks] = [new Float32Array(BIT * 3), new Float32Array(BIT * 3)]
  const flat = spots.flat
  const { grows, right, tri, isle } = spots
  for (let from = 0; from < count; from += BIT) {
    const many = Math.min(BIT, count - from)
    if (!flat) spots.fill(from, many, places, looks)
    for (let i = 0; i < many; i++) {
      const n = from + i
      const c = cell[n]
      const x = c % size
      const y = (c - x) / size
      const own = high[n]
      let hu
      let hv
      let nx
      let ny
      let nz = 1
      if (flat) {
        const row = y * size
        const k = size / (2 * ground.tile)
        hu = (high[row + ((x + 1) % size)] - high[row + ((x + size - 1) % size)]) * k
        hv = (high[((y + 1) % size) * size + x] - high[((y + size - 1) % size) * size + x]) * k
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
        hu = slope(1, 0)
        hv = slope(0, 1)
        const g = t * 6
        const [lx, ly, lz] = [looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2]]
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
  return out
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
export function memoryOf({ mesh, was, maps }) {
  const all = [was, ...(mesh ? ['positions', 'normals', 'uvs', 'index', 'from', 'faces', 'colours'].map((key) => mesh[key]) : []), ...(maps ? ['colour', 'normal', 'rough', 'glow'].map((key) => maps[key]) : [])]
  return [...new Set(all.filter(Boolean).map((one) => one.buffer))]
}
