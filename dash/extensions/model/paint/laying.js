// laying.js: lays the layers of a texture on bits of a ground (ground.js), one over the other. programOf makes of a list of
// layers what does that; a bit is some hundred spots, of which each layer is asked where it is and what it looks like there.
//
// A state is what has been laid so far, a list of numbers for each: r, g, b and a, rough, metal, high (metres), dark (how
// little light comes to it by a picture), er, eg and eb (its glow), and cover, how much of a group has a colour, or null.
// A bit is { count, n (which spots), at, looks, tri, u, v, relief (as state.high), low and high (between which it lies),
// within (how much of the group that the layer is in goes on to be seen there, or null) }.
import { RAD } from '../geo/vec.js'
import { lit } from '../doc/looks.js'
import { adjusted } from './adjust.js'
import { PAINTS, coatedWith } from './fields.js'
import { labelled, shapeOf } from './label.js'
import { letteredBy } from './letters.js'
import { PLACED } from './masks.js'
import { clouds, step } from './noise.js'
import { LAYERS, PIXEL, sample } from './patterns.js'
import { mirrored } from './strokes.js'
import { Halt, halted } from './anchor.js'
import { Stage, Wide, isWide, widely } from './wide.js'

export const BIT = 2048 // spots at a time
const LEAST = 0.004 // of a layer: what is less is not there

const clamp = (n) => (n < 0 ? 0 : n > 1 ? 1 : n)
// back is a part of light as one of a colour's three numbers.
export const back = (n) => (n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055)

const STATE = ['r', 'g', 'b', 'a', 'rough', 'metal', 'high', 'dark', 'er', 'eg', 'eb']
export const stateFor = (count = BIT) => ({ ...Object.fromEntries(STATE.map((key) => [key, new Float32Array(count)])), cover: null })

// beneath is what lies under all layers: the numbers of a material, and its pictures as they lie on the body.
export function beneath({ color, roughness, metalness, glow, opacity, maps = {}, repeat = [1, 1], offset = [0, 0], turn = 0, heightScale = 0, normalScale = 1, colours = false }, { ground, tile, pictures }) {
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
      if (tilts) for (let k = 0; k < 3; k++) tilts[bit.n[i] * 3 + k] = bit.looks[i * 3 + k]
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
        const n = bit.n[i] * 3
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

// rowsIn is how many layers a list has with those in its groups.
export const rowsIn = (layers) => layers.reduce((sum, { kind, layers: own }) => sum + 1 + (kind === 'group' ? rowsIn(own) : 0), 0)

// programOf makes of some layers what lays them on a bit, one after the other: [work(state, bit)]. room is what they are laid
// on: { ground, spots, box, px, tile, pictures }, with pad where somebody paints just now (pad.js), and peek, { row, part, as },
// which takes down for each spot how much there is of one layer, whatever lies over it: as mask by its masks alone, and else
// of what it shows. told(row, sum) hears how much there is of each: row counts the layers with
// those in groups, a group before what is in it. under is between which heights lies what is beneath them.
export function programOf(layers, room, told = () => {}, { row = 0, under = { low: 0, high: 0 }, times } = {}) {
  const out = []
  for (const one of layers) {
    const raw = times === undefined ? one : { times, ...one }
    const own = row
    row += 1 + (raw.kind === 'group' ? rowsIn(raw.layers) : 0)
    if (raw.hidden && !(room.peek?.row >= own && room.peek.row < row)) continue
    // What goes by where another layer is waits until that lies everywhere.
    const asks = room.anchors ? namedBy(raw.mask).filter((mark) => room.anchors.has(mark) && !room.known.has(mark)) : []
    if (asks.length) out.push(waiting(asks, room, own))
    const anchor = room.anchors?.get(raw.mark)?.cover ?? null
    if (isWide(raw.kind)) out.push(taken(raw, room, own, (sum) => told(own, sum), anchor))
    else out.push(raw.kind === 'group' ? together(raw, room, told, { row: own, under, anchor }) : alone(raw, room, (sum) => told(own, sum), under, room.peek?.row === own ? room.peek : null, anchor))
    for (const step of out.slice(asks.length ? -2 : -1)) step.row = own
  }
  return out
}

// namedBy are the marks of the layers that some masks go by, and marksIn all that are asked for in a list of layers.
const namedBy = (masks) => (masks ? [masks].flat() : []).flatMap((one) => (one.by === 'layer' ? [one.of] : one.by === 'group' ? namedBy(one.masks) : []))
export const marksIn = (layers) => layers.flatMap(({ mask, layers: own }) => [...namedBy(mask), ...(own ? marksIn(own) : [])]).filter((mark) => mark !== undefined)

// waiting has the texture halt before a layer until those that its masks go by lie everywhere (anchor.js).
function waiting(asks, room, row) {
  const key = room.rows - row + 0.5
  if (!room.wides.has(key)) room.wides.set(key, new Halt(Stage, room.spots))
  const op = room.wides.get(key)
  op.runs.add(room.run)
  for (const mark of asks) {
    op.anchors.add(room.anchors.get(mark))
    room.known.add(mark)
  }
  return halted(op)
}

// taken lays a layer that takes what lies beneath from elsewhere (wide.js). Every run of a body has it as so many from the
// top: that is the same one for all of them.
function taken(raw, room, row, told, anchor) {
  const key = room.rows - row
  const layer = coatedWith(raw)
  if (!room.wides.has(key)) room.wides.set(key, new Wide(layer, room))
  const op = room.wides.get(key)
  op.runs.add(room.run)
  if (layer.live) room.pad?.wide(op)
  return widely(op, maskOf(layer.mask, room), told, room.peek?.row === row ? room.peek : null, anchor)
}

// together lays the layers of a group, and mixes what came of them with what was there, by its mask and its opacity.
function together(raw, room, told, { row, under, anchor }) {
  const { opacity, blend, mask, only } = coatedWith(raw)
  const covers = maskOf(mask, room)
  const { low, high } = under // before what is in it adds to that
  const { times = 1, scale = 1 } = raw
  const steps = programOf(raw.layers, room, told, { row: row + 1, under, times: times * scale === 1 ? undefined : times * scale })
  const mixed = BLENDS[blend]
  const was = stateFor()
  const part = new Float32Array(BIT)
  const cover = new Float32Array(BIT)
  const does = { color: ['r', 'g', 'b'], roughness: ['rough'], metalness: ['metal'], height: ['high'], glow: ['er', 'eg', 'eb'], alpha: ['a'] }
  const goes = only ? only.flatMap((channel) => does[channel]) : STATE.filter((key) => key !== 'dark')
  const stays = STATE.filter((key) => key !== 'dark' && !goes.includes(key))
  const colours = goes.includes('r')
  const inks = anchor && colours && isInked(raw.layers)
  const { peek } = room
  const [seen, inner] = [peek?.row === row ? peek : null, peek && peek.row > row && peek.row <= row + rowsIn(raw.layers)]
  return (state, bit) => {
    const { count, within } = bit
    bit.low = low
    bit.high = high
    let sum = 0
    for (let i = 0; i < count; i++) {
      let w = within && within[i] === 0 ? 0 : opacity
      if (covers && w > 0) w *= covers(i, bit)
      part[i] = w < LEAST ? 0 : w
      sum += within ? part[i] * within[i] : part[i]
      if (seen) seen.part[bit.n[i]] = opacity > 0 && seen.as === 'mask' ? w / opacity : w
    }
    told(row, sum)
    if (!sum && !inner && !bit.whole) return
    for (const key of STATE) was[key].set(count === BIT ? state[key] : state[key].subarray(0, count))
    const outer = state.cover
    const tells = Boolean(mixed || outer || anchor)
    if (tells) cover.fill(0)
    state.cover = tells ? cover : null
    bit.within = inner ? null : within ? part.map((w, i) => w * within[i]) : part
    for (const work of steps) {
      work(state, bit)
      if (bit.stop) return
    }
    bit.within = within
    state.cover = outer
    for (const key of stays) state[key].set(count === BIT ? was[key] : was[key].subarray(0, count))
    for (const key of goes) {
      const [now, before] = [state[key], was[key]]
      if (mixed && colours && (key === 'r' || key === 'g' || key === 'b')) {
        // The colour of the group by itself, without what shows through it.
        for (let i = 0; i < count; i++) {
          if (cover[i] > 0) now[i] = clamp(before[i] + (mixed(before[i], clamp(before[i] + (now[i] - before[i]) / cover[i])) - before[i]) * cover[i] * part[i])
        }
      } else for (let i = 0; i < count; i++) now[i] = before[i] + (now[i] - before[i]) * part[i]
    }
    if (outer && colours) for (let i = 0; i < count; i++) outer[i] += (1 - outer[i]) * cover[i] * part[i]
    if (anchor) for (let i = 0; i < count; i++) anchor[bit.n[i]] = (inks ? cover[i] : 1) * part[i] * (within ? within[i] : 1)
  }
}

// isInked says whether any of some layers has a colour.
const isInked = (layers) => layers.some((one) => (one.kind === 'group' ? isInked(one.layers) : one.color || one.file || PAINTS[one.kind]?.base?.color))

// changed lays one layer that only changes what lies beneath: adjust.
function changed(raw, room, told, under, peek, anchor) {
  const layer = coatedWith(raw)
  const { opacity } = layer
  const covers = maskOf(layer.mask, room)
  const change = adjusted(layer)
  const { low, high } = under
  return (state, bit) => {
    const { count, within } = bit
    bit.low = low
    bit.high = high
    let sum = 0
    for (let i = 0; i < count; i++) {
      if (within && within[i] === 0) continue
      const w = covers ? opacity * covers(i, bit) : opacity
      if (peek) peek.part[bit.n[i]] = w
      if (anchor) anchor[bit.n[i]] = within ? w * within[i] : w
      if (w < LEAST) continue
      sum += within ? w * within[i] : w
      change(state, i, w, bit)
    }
    told(sum)
  }
}

// alone lays one layer.
function alone(raw, room, told, under, peek, anchor) {
  if (raw.kind === 'adjust') return changed(raw, room, told, under, peek, anchor)
  const layer = coatedWith(raw)
  const { kind, color, color2, roughness, roughness2, metalness, glow, alpha, opacity, blend, levels, mask, bare = false } = layer
  const high = layer.height
  const pattern = patternOf(layer, room)
  const covers = maskOf(mask, room)
  const out = new Float64Array(4)
  const mixed = BLENDS[blend]
  // What has no second colour is only where its first one is, and what has one lies everywhere: but for those that say
  // themselves where they lie (own), as rust does.
  const own = LAYERS[kind]?.own ?? !LAYERS[kind]
  const [allColour, allRough] = [!own && color2 !== null, !own && roughness2 !== null]
  const from = color2 ?? color
  const picture = kind === 'picture' && layer.as !== 'height'
  const decal = (kind === 'decal' && layer.file) || kind === 'label' // it brings its own colours
  const paints = !bare && (color || picture || decal)
  const shades = !bare && !color && kind === 'brushed'
  // Between what heights lies what was there, for masks and for what fills it up.
  const { low, high: top } = under
  under.low = Math.min(low, low + Math.min(0, high))
  under.high = Math.max(top, top + Math.max(0, high))
  return (state, bit) => {
    const { count, within } = bit
    const { cover } = state
    bit.low = low
    bit.high = top
    let sum = 0
    for (let i = 0; i < count; i++) {
      if (within && within[i] === 0) continue
      let w = opacity
      if (covers) w *= covers(i, bit)
      if (peek) peek.part[bit.n[i]] = peek.as === 'mask' ? (opacity > 0 ? w / opacity : 0) : 0
      if (anchor) anchor[bit.n[i]] = 0
      if (w < LEAST) continue
      out[2] = 1
      pattern(i, bit, out)
      const v = out[0]
      const there = out[2]
      sum += within ? w * there * within[i] : w * there
      if (peek && peek.as !== 'mask') peek.part[bit.n[i]] = w * there
      const wc = w * (allColour ? 1 : there)
      if (anchor) anchor[bit.n[i]] = (within ? within[i] : 1) * (paints ? wc : w * there) // what has two colours lies everywhere
      if (wc > 0.002 && paints) {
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
        if (cover) cover[i] += (1 - cover[i]) * wc
      } else if (shades && out[3] && wc > 0.002) {
        const k = 1 + out[3] * wc
        state.r[i] = clamp(state.r[i] * k)
        state.g[i] = clamp(state.g[i] * k)
        state.b[i] = clamp(state.b[i] * k)
      }
      const wr = w * (allRough ? 1 : there)
      if (roughness !== null) state.rough[i] += ((roughness2 === null ? roughness : roughness2 + (roughness - roughness2) * v) - state.rough[i]) * wr
      if (metalness !== null) state.metal[i] += (metalness - state.metal[i]) * wc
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
  subtract: (a, b) => a - b,
  difference: (a, b) => Math.abs(a - b),
  dodge: (a, b) => (b >= 1 ? (a > 0 ? 1 : 0) : a / (1 - b)),
  burn: (a, b) => (a >= 1 ? 1 : b <= 0 ? 0 : 1 - (1 - a) / b),
}

// stencilled has a pattern say where something is: where its first colour would be, as much as there is of it.
function stencilled(pattern) {
  const out = [0, 0, 1, 0]
  return (i, bit) => {
    out[2] = 1
    pattern(i, bit, out)
    return out[0] * out[2]
  }
}

// ---- where a pattern is on a body

// patternOf has a pattern asked at a spot: (i, bit, out).
function patternOf(layer, room) {
  const { kind, seed, turn, warp } = layer
  if (kind === 'stroke' || kind === 'strokes') return (i, bit, out) => ((out[0] = out[1] = 1), (out[3] = 0))
  if (kind === 'decal' || kind === 'text' || kind === 'label') return pressed(layer, room)
  const one = LAYERS[kind]
  const { box, tile, px } = room
  const picture = kind === 'picture' ? room.pictures[layer.file] : null
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  const size = layer.scale ?? 0.1
  if (!one.flat) {
    const made = one.make(layer, { ...room, wraps: [0, 0] })
    const at = one.whole ? made : (_, bit, x, y, z, out) => made(x, y, z, out)
    const bend = warp > 0 && !tile
    return (i, bit, out) => {
      const { at: places } = bit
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
      at(i, bit, x, y, z, out)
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
  const { at, facing, turn, depth, mirror, bump, worn, seed } = layer
  const { ground, pictures, px } = room
  const printed = printOf(layer, pictures, px)
  if (!printed) return (i, bit, out) => ((out[0] = out[1] = out[2] = out[3] = 0), (PIXEL[3] = 0))
  const { picture, wide, high } = printed
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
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
  // What wears off goes in flakes as large as a letter, at the corners and the rim first.
  const flake = (layer.kind === 'text' ? layer.size : Math.min(wide, high)) * 0.4
  const limit = worn * 1.5 - 0.75
  const left = (p, u, v) => {
    const rim = 1 - step(0, 0.3, Math.min(Math.min(u, 1 - u) * wide, Math.min(v, 1 - v) * high) / Math.min(wide, high))
    const own = clouds(p[0] / flake, p[1] / flake, p[2] / flake, 5, 311 + seed) * 0.8 - (layer.kind === 'text' ? 0 : rim * 0.35 * Math.min(1, worn * 3))
    return step(limit - 0.03, limit + 0.03, own)
  }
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
      if (worn > 0 && out[2] > 0) out[2] *= left([spots[i * 3], spots[i * 3 + 1], spots[i * 3 + 2]], u, v)
      out[1] = bump === false ? 0 : out[2]
      return
    }
  }
}

// printOf is what is pressed on, as a picture, and how wide and high it lies there. Words and labels are printed as fine as the
// spots of the texture can show, in steps, so that one that is only a little larger need not be made anew.
function printOf(layer, pictures, px) {
  const { kind, size } = layer
  const stepped = (n, low, most) => Math.min(most, Math.max(low, 2 ** (Math.ceil(Math.log2(Math.max(1, n)) * 2) / 2)))
  if (kind === 'text') {
    const picture = letteredBy(layer, Math.round(stepped((size / px) * 1.2, 48, 1024)))
    const wide = (size * picture.width) / picture.em
    return { picture, wide, high: (wide * picture.height) / picture.width }
  }
  const picture = kind === 'label' ? labelled(layer, Math.round(stepped((size / px) * 1.2, 128, 3000))) : pictures[layer.file]
  return picture && { picture, wide: size, high: kind === 'label' ? size * shapeOf(layer).high : (size * picture.height) / picture.width }
}

const SIDES = { right: [1, 0, 0], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] }
const wayOf = (way) => (typeof way === 'string' ? SIDES[way] : way.map((n) => n / Math.hypot(...way)))

// maskOf puts the masks of a layer together: (i, bit) => how much of the layer is there, or null for all of it.
export function maskOf(masks, room) {
  if (!masks?.length) return null
  const { ground, spots, tile } = room
  const parts = masks.map((mask) => {
    const one = PLACED[mask.by]
    const { from, to, ragged, invert, how } = mask
    if (mask.by === 'group') {
      const own = maskOf(mask.masks, room) ?? (() => 1)
      return { how, at: invert ? (i, bit) => 1 - own(i, bit) : own }
    }
    if (tile && one.needs && one.needs !== 'anchor') throw new Error(`a mask by ${mask.by} is about the form of a body, and a texture with tile lies on none: leave out tile, or the mask`)
    const more = { ...room, ground }
    if (one.needs === 'bends' || one.needs === 'both') more.bend = spots.bend(one.needs === 'both' ? undefined : (mask.width ?? undefined))
    if (one.needs === 'turns') more.turns = [1, 0.25].map((part) => spots.bend((mask.width ?? Math.min(ground.long / 30, ground.narrow / 14)) * part))
    if (one.needs === 'both') more.shade = spots.shade(mask.width ?? undefined)
    if (one.needs === 'anchor') more.anchor = room.anchors?.get(mask.of) ?? null
    const at = mask.by === 'pattern' ? stencilled(patternOf(mask.pattern, room)) : one.make(mask, more)
    const grain = mask.by === 'edges' ? (mask.width ?? ground.long / 50) * 0.9 : ground.long / 18
    const near = mask.by === 'edges' || mask.by === 'hollows'
    const plainly = from === 0 && to === 1 && !ragged
    const ends = (v, i, bit) => {
      if (ragged > 0 && (!near || v > 0.02)) {
        const { at: places } = bit
        v += clouds(places[i * 3] / grain, places[i * 3 + 1] / grain, places[i * 3 + 2] / grain, 4, 71) * ragged * 0.55 * (near ? Math.min(1, v * 4) : 1)
      }
      v = from === 0 && to === 1 ? clamp(v) : step(from, to, v)
      return invert ? 1 - v : v
    }
    // What goes on from the masks before it does so before its own ends are taken.
    return { how, at: (i, bit) => ends(at(i, bit), i, bit), over: at.over && (plainly && !invert ? at.over : (v, i, bit) => ends(at.over(v, i, bit), i, bit)) }
  })
  if (parts.length === 1) return parts[0].at
  return (i, bit) => {
    let v = parts[0].at(i, bit)
    for (let n = 1; n < parts.length; n++) {
      const { how, at, over } = parts[n]
      if (how === 'over' && over) v = over(v, i, bit)
      else if (how === 'plus') v = v >= 1 ? 1 : Math.max(v, at(i, bit))
      else if (v > 0) v *= how === 'less' ? 1 - at(i, bit) : at(i, bit)
    }
    return v
  }
}
