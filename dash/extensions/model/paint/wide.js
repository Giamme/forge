// wide.js: layers that bring nothing of their own, but take what lies beneath from around, or from somewhere else: clone,
// smudge, blur and sharpen. All other layers know only the spot that they are asked about; these have to see the whole
// body as it is beneath them. So a texture with one of them is laid in stages (Work in brush.js): all that is under it
// everywhere, then this, then the rest. They go over the cuts of the square, since they go by places on the body.
import { RAD, cross, tangent, unit } from '../geo/vec.js'
import { Hand, STROKES, filledStroke, laid, mirrored } from './strokes.js'

const LEAST = 0.004
const RING = 8 // places around a spot that it is evened out with
const DRAWN = 14 // places along its way that a smudge is mixed of

const NOTHING = ['color', 'color2', 'roughness', 'roughness2', 'metalness', 'height', 'levels', 'glow', 'alpha', 'seed', 'turn', 'warp', 'blend']
const plain = { base: {}, high: () => 0, filter: true, without: NOTHING }
const width = (of, about) => ({ kind: 'length', of, some: true, about })
const blur = {
  ...plain,
  label: 'Blur',
  about: 'evens out what lies beneath. only names what: { "kind": "blur", "width": 0.02, "only": ["color"] } leaves the bumps sharp',
  fields: { width: width(0.01, 'how far it spreads') },
}
const sharpen = {
  ...plain,
  label: 'Sharpen',
  about: 'makes what lies beneath crisper: each spot goes away from the mean around it',
  fields: { width: width(0.004, 'how wide what is made crisper is'), amount: { kind: 'factor', of: 1, max: 5, about: 'how much' } },
}
const along = (field) => ({ ...STROKES, needed: false, about: `where it ${field}: strokes as a brush paints them. Left out it does so everywhere, or where its mask says` })

// WIDE are those that a material can have as well, and RETOUCH those of paint on one body, which go along strokes.
export const WIDE = { blur, sharpen }
export const RETOUCH = {
  clone: {
    ...plain,
    label: 'Clone',
    about: 'paints with what is somewhere else on the same body: what is at from comes to where its first stroke begins, and all around it goes along',
    fields: { strokes: STROKES, from: { kind: 'point', place: true, of: null, needed: true, about: 'the place on the body whose look is taken' }, turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'how far that is turned' } },
    without: NOTHING.filter((key) => key !== 'turn'),
  },
  smudge: {
    ...plain,
    label: 'Smudge',
    about: 'draws what lies beneath along the way of the stroke, as a finger does in wet paint',
    fields: { strokes: STROKES, length: width(null, 'how far it is drawn along; when left out three times the radius') },
  },
  blur: { ...blur, fields: { strokes: along('blurs'), ...blur.fields } },
  sharpen: { ...sharpen, fields: { strokes: along('sharpens'), ...sharpen.fields } },
}
export const isWide = (kind) => Object.hasOwn(RETOUCH, kind)

// KEYS are what of a state each channel means.
const KEYS = { color: ['r', 'g', 'b'], roughness: ['rough'], metalness: ['metal'], height: ['high'], glow: ['er', 'eg', 'eb'], alpha: ['a'] }
const ALL = ['r', 'g', 'b', 'a', 'rough', 'metal', 'high', 'dark', 'er', 'eg', 'eb']

// ---- all of a body as it is beneath a layer

// Stage has what each spot looks like. What is the same everywhere is one number.
export class Stage {
  constructor(count) {
    this.count = count
    this.there = new Uint8Array(count)
    this.lists = {}
    this.values = {}
  }

  // keep takes down a bit of a state.
  keep(state, { n, count }) {
    for (const key of ALL) {
      const from = state[key]
      let list = this.lists[key]
      if (!list) {
        const value = (this.values[key] ??= from[0])
        let i = 0
        while (i < count && from[i] === value) i++
        if (i === count) continue
        list = this.lists[key] = new Float32Array(this.count).fill(value)
      }
      for (let i = 0; i < count; i++) list[n[i]] = from[i]
    }
    for (let i = 0; i < count; i++) this.there[n[i]] = 1
  }

  load(state, { n, count }) {
    for (const key of ALL) {
      const list = this.lists[key]
      if (list) for (let i = 0; i < count; i++) state[key][i] = list[n[i]]
      else state[key].fill(this.values[key], 0, count)
    }
    state.cover = null
  }

  // ofWhat are the lists of some channels that are not the same everywhere.
  ofWhat(channels) {
    return channels.flatMap((one) => KEYS[one]).filter((key) => this.lists[key])
  }
}

// ---- from one spot to another

// Paths finds the spot at a place that is some way off another, on the body.
export class Paths {
  constructor(spots) {
    this.spots = spots
    this.AT = new Float64Array(3)
    this.LOOK = new Float64Array(3)
  }

  // from is the number of the spot that is dx, dy, dz metres off the n-th, or -1.
  from(n, dx, dy, dz) {
    const { cell, of, size, tri, isle, grows, flat, px } = this.spots
    const c = cell[n]
    const x = c % size
    const y = (c - x) / size
    if (flat) return ((((y + Math.round(dy / px)) % size) + size) % size) * size + ((((x + Math.round(dx / px)) % size) + size) % size)
    const g = tri[n] * 6
    const to = Math.round(x + (grows[g] * dx + grows[g + 1] * dy + grows[g + 2] * dz) * size)
    const up = Math.round(y + (grows[g + 3] * dx + grows[g + 4] * dy + grows[g + 5] * dz) * size)
    if (to >= 0 && up >= 0 && to < size && up < size) {
      const o = of[up * size + to]
      if (o >= 0 && isle[tri[o]] === isle[tri[n]]) return o
    }
    this.spots.place(n, this.AT, this.LOOK)
    return this.at(this.AT[0] + dx, this.AT[1] + dy, this.AT[2] + dz)
  }

  // beside is the same by a list of three, for one beyond the piece.
  beside(n, way) {
    this.spots.place(n, this.AT, this.LOOK)
    return this.at(this.AT[0] + way[0], this.AT[1] + way[1], this.AT[2] + way[2])
  }

  // at is the number of the spot nearest to a place, or -1. x and y are left where exactly on the square that is.
  at(x, y, z) {
    const { ground, of, size, tri, isle } = this.spots
    const t = ground.tree.nearest(x, y, z)
    if (t < 0) return -1
    const { hitU: q, hitV: r, far } = ground.tree
    const { uvs } = ground
    this.far = far
    this.x = (uvs[t * 6] * (1 - q - r) + uvs[t * 6 + 2] * q + uvs[t * 6 + 4] * r) * size - 0.5
    this.y = (uvs[t * 6 + 1] * (1 - q - r) + uvs[t * 6 + 3] * q + uvs[t * 6 + 5] * r) * size - 0.5
    // At the rim of a piece the next spot may be one of another piece, which lies anywhere on the body.
    const [i, j] = [Math.round(this.x), Math.round(this.y)]
    for (let k = 0; k < 5; k++) {
      const [a, b] = [i + (k === 1 ? 1 : k === 2 ? -1 : 0), j + (k === 3 ? 1 : k === 4 ? -1 : 0)]
      const o = a < 0 || b < 0 || a >= size || b >= size ? -1 : of[b * size + a]
      if (o >= 0 && isle[tri[o]] === isle[t]) return o
    }
    return -1
  }
}

// Ring has the ways to the places around a spot, as steps on the square: they are the same for all of one triangle.
class Ring {
  constructor(spots, radius, turn) {
    Object.assign(this, { spots, radius, turn })
    this.steps = new Int16Array(spots.flat ? 16 : (spots.grows.length / 6) * 16)
    this.known = new Uint8Array(this.steps.length / 16)
  }

  stepsOf(t) {
    if (!this.known[t]) {
      this.known[t] = 1
      const { size, flat, grows, px } = this.spots
      for (let i = 0; i < RING; i++) {
        const [x, y, z] = this.wayOf(t, i)
        this.steps[t * 16 + i * 2] = Math.round(flat ? x / px : (grows[t * 6] * x + grows[t * 6 + 1] * y + grows[t * 6 + 2] * z) * size)
        this.steps[t * 16 + i * 2 + 1] = Math.round(flat ? y / px : (grows[t * 6 + 3] * x + grows[t * 6 + 4] * y + grows[t * 6 + 5] * z) * size)
      }
    }
    return this.steps
  }

  // wayOf is the way to one of them on the body, from a triangle.
  wayOf(t, i) {
    const { spots, radius, turn } = this
    const a = (i / RING) * 2 * Math.PI + turn
    const [c, s] = [Math.cos(a) * radius, Math.sin(a) * radius]
    if (spots.flat) return [c, s, 0]
    const [u, v] = [0, 3].map((k) => [spots.grows[t * 6 + k], spots.grows[t * 6 + k + 1], spots.grows[t * 6 + k + 2]])
    const right = [spots.right[t * 4], spots.right[t * 4 + 1], spots.right[t * 4 + 2]]
    const up = cross(unit(cross(u, v)), right)
    return right.map((n, k) => n * c + up[k] * s)
  }
}

// Cells are all spots of a stage sorted into cells of space, a little wider than what is evened out, each with the mean of what
// is in it and in those around it. What looks six ways is kept apart, by how much it looks each way, so that nothing comes
// through a thin wall; and between the cells it runs from one to the next.
class Cells {
  constructor({ spots, stage, keys }, wide) {
    Object.assign(this, { spots, stage, wide, size: wide * 1.15, across: keys.length + 1, known: new Map() })
    const lists = keys.map((key) => stage.lists[key])
    const { across, size } = this
    let sums = new Float64Array(6 * across * 1024)
    const step = Math.max(1, Math.floor(wide / spots.px / 3))
    const [at, look] = [new Float64Array(3), new Float64Array(3)]
    let [last, base] = [null, 0]
    for (let n = 0; n < spots.count; n++) {
      if (step > 1) {
        const x = spots.cell[n] % spots.size
        if (x % step || ((spots.cell[n] - x) / spots.size) % step) continue
      }
      if (!stage.there[n]) continue
      spots.place(n, at, look)
      const key = keyOf(Math.floor(at[0] / size), Math.floor(at[1] / size), Math.floor(at[2] / size))
      if (key !== last) {
        last = key
        if (!this.known.has(key)) this.known.set(key, this.known.size)
        base = this.known.get(key) * 6 * across
        if (base + 6 * across > sums.length) {
          const more = new Float64Array(sums.length * 2)
          more.set(sums)
          sums = more
        }
      }
      for (let k = 0; k < 3; k++) {
        const w = look[k] * look[k]
        if (w < 0.01) continue
        const to = base + (k * 2 + (look[k] < 0 ? 1 : 0)) * across
        for (let c = 0; c < lists.length; c++) sums[to + c] += lists[c][n] * w
        sums[to + lists.length] += w
      }
    }
    // Each cell takes some of those around it.
    this.sums = new Float64Array(this.known.size * 6 * across)
    for (const [key, own] of this.known) {
      const [i, j, k] = placesOf(key)
      for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const other = this.known.get(keyOf(i + x, j + y, k + z))
        if (other === undefined) continue
        const w = (x ? 0.253 : 0.494) * (y ? 0.253 : 0.494) * (z ? 0.253 : 0.494)
        const [to, from] = [own * 6 * across, other * 6 * across]
        for (let c = 0; c < 6 * across; c++) this.sums[to + c] += sums[from + c] * w
      }
    }
  }

  // means are those of some spots, a list for each channel.
  means(list) {
    const { spots, sums, across, size, known } = this
    const out = Array.from({ length: across - 1 }, () => new Float32Array(list.length))
    const [at, look] = [new Float64Array(3), new Float64Array(3)]
    const near = new Int32Array(8)
    const own = new Float64Array(across)
    let last = null
    for (let j = 0; j < list.length; j++) {
      spots.place(list[j], at, look)
      const [x, y, z] = [at[0] / size - 0.5, at[1] / size - 0.5, at[2] / size - 0.5]
      const [i, k, l] = [Math.floor(x), Math.floor(y), Math.floor(z)]
      const key = keyOf(i, k, l)
      if (key !== last) {
        last = key
        for (let c = 0; c < 8; c++) near[c] = known.get(keyOf(i + (c & 1), k + ((c >> 1) & 1), l + (c >> 2))) ?? -1
      }
      const [fx, fy, fz] = [x - i, y - k, z - l]
      own.fill(0)
      for (let c = 0; c < 8; c++) {
        if (near[c] < 0) continue
        const w = (c & 1 ? fx : 1 - fx) * ((c >> 1) & 1 ? fy : 1 - fy) * (c >> 2 ? fz : 1 - fz)
        if (w < 1e-4) continue
        for (let a = 0; a < 3; a++) {
          const s = look[a] * look[a] * w
          if (s < 1e-4) continue
          const from = (near[c] * 6 + a * 2 + (look[a] < 0 ? 1 : 0)) * across
          for (let m = 0; m < across; m++) own[m] += sums[from + m] * s
        }
      }
      const share = own[across - 1]
      for (let m = 0; m < out.length; m++) out[m][j] = share > 0 ? own[m] / share : 0
    }
    return out
  }
}
const HALF = 65_536
const keyOf = (x, y, z) => (z + HALF) * 17_179_869_184 + (y + HALF) * 131_072 + (x + HALF)
const placesOf = (key) => [(key % 131_072) - HALF, (Math.floor(key / 131_072) % 131_072) - HALF, Math.floor(key / 17_179_869_184) - HALF]

// ---- one such layer

// Wide is one of them on a ground. Every run of the body has it in its program, and they share this: `runs` are those.
export class Wide {
  constructor(layer, room) {
    Object.assign(this, { layer, room, spots: room.spots, runs: new Set(), mode: 'mix', stage: null, result: {} })
    this.paths = new Paths(room.spots)
    this.channels = layer.only ?? Object.keys(KEYS)
  }

  begin() {
    this.stage = new Stage(this.spots.count)
    this.mode = 'keep'
  }

  // work reckons what becomes of the spots, once the stage is there: of all that it is about, or of some alone.
  work(list = null) {
    const { layer, stage } = this
    this.mode = 'mix'
    this.keys = stage.ofWhat(this.channels)
    if (!list) this.result = {}
    if (layer.kind === 'smudge') return this.smudged()
    const own = list ?? this.about()
    for (const key of this.keys) this.result[key] ??= new Float32Array(this.spots.count)
    if (!own.length) return
    if (layer.kind === 'clone') return this.cloned(own)
    this.blurred(own, layer.kind === 'sharpen' ? layer.amount : null)
  }

  // about are the spots where it does anything.
  about() {
    const { layer, spots, stage, room } = this
    const all = []
    const add = layer.strokes ? (layer.live ? room.pad.own : laid(spots, layer.strokes, room.pictures)).add : null
    for (let n = 0; n < spots.count; n++) if (stage.there[n] && (!add || add[n] > 0)) all.push(n)
    return all
  }

  // mix has the spots of a bit take what they became, as much as w says.
  mix(state, i, n, w) {
    for (const key of this.keys) state[key][i] += (this.result[key][n] - state[key][i]) * w
  }

  // ---- blur

  // blurred gives some spots the mean of what is around them. What is only a few spots wide is asked of the spots around each,
  // what is wider of cells of space that all spots were sorted into.
  blurred(list, amount) {
    const { stage, layer, keys, spots } = this
    const wide = layer.width / 2
    const mean = wide < spots.px * 2 || spots.flat ? this.around(list, wide) : this.inCells(list, wide)
    keys.forEach((key, i) => {
      const [out, was] = [this.result[key], stage.lists[key]]
      for (let j = 0; j < list.length; j++) {
        const n = list[j]
        const v = amount === null ? mean[i][j] : was[n] + (was[n] - mean[i][j]) * amount
        out[n] = key === 'high' ? v : v < 0 ? 0 : v > 1 ? 1 : v
      }
    })
  }

  // around gives the means of some spots, a list for each channel. It goes in several rounds, each twice as wide as the one
  // before: so eight places around a spot are as smooth as hundreds.
  around(list, wide) {
    const { spots, stage, keys } = this
    const { px, size, cell, of, tri, isle, flat } = spots
    const rounds = Math.max(1, Math.round(Math.log2(1 + (wide / px) ** 2 / 0.2) / 2))
    const first = wide / Math.sqrt(0.125 * (4 ** rounds - 1))
    const taps = new Int32Array(RING)
    // near finds the spots on the ring around one.
    const ringOf = (k) => {
      const ring = new Ring(spots, first * 2 ** k, k * 0.4)
      return (n) => {
        const c = cell[n]
        const x = c % size
        const y = (c - x) / size
        const t = flat ? 0 : tri[n]
        const steps = ring.stepsOf(t)
        for (let i = 0; i < RING; i++) {
          let [to, up] = [x + steps[t * 16 + i * 2], y + steps[t * 16 + i * 2 + 1]]
          if (flat) taps[i] = (((up % size) + size) % size) * size + (((to % size) + size) % size)
          else {
            const o = to >= 0 && up >= 0 && to < size && up < size ? of[up * size + to] : -1
            taps[i] = o >= 0 && isle[tri[o]] === isle[t] ? o : this.paths.beside(n, ring.wayOf(t, i))
          }
          if (taps[i] >= 0 && !stage.there[taps[i]]) taps[i] = -1
        }
      }
    }
    // Of some spots alone it is asked first from which others each round takes.
    const needs = Array(rounds).fill(null)
    needs[rounds - 1] = Uint32Array.from(list)
    if (list.length < stage.count / 3) {
      const mark = new Uint8Array(stage.count)
      for (let k = rounds - 1; k > 0; k--) {
        const ask = ringOf(k)
        const more = []
        mark.fill(0)
        for (const n of needs[k]) {
          ask(n)
          if (!mark[n]) more.push(n)
          mark[n] = 1
          for (const o of taps) if (o >= 0 && !mark[o]) more.push(o), (mark[o] = 1)
        }
        needs[k - 1] = Uint32Array.from(more)
      }
    }
    let from = keys.map((key) => stage.lists[key])
    let spare = null
    for (let k = 0; k < rounds; k++) {
      const to = spare ?? keys.map(() => new Float32Array(stage.count))
      const own = needs[k]
      const ask = ringOf(k)
      const many = own ? own.length : stage.count
      for (let j = 0; j < many; j++) {
        const n = own ? own[j] : j
        if (!stage.there[n]) continue
        ask(n)
        let share = 0.25
        for (let i = 0; i < RING; i++) if (taps[i] >= 0) share += 0.75 / RING
        for (let c = 0; c < keys.length; c++) {
          const list_ = from[c]
          let sum = 0
          for (let i = 0; i < RING; i++) if (taps[i] >= 0) sum += list_[taps[i]]
          to[c][n] = (list_[n] * 0.25 + (sum * 0.75) / RING) / share
        }
      }
      spare = k ? from : null
      from = to
    }
    return from.map((all) => Float32Array.from(list, (n) => all[n]))
  }

  // inCells gives them out of cells of space, for what is wide.
  inCells(list, wide) {
    if (this.cells?.stage !== this.stage || this.cells.wide !== wide) this.cells = new Cells(this, wide)
    return this.cells.means(list)
  }

  // ---- clone

  cloned(list) {
    const { layer, spots, stage, paths } = this
    const { ground } = spots
    const strokes = layer.strokes.length || !layer.live ? layer.strokes : [this.room.pad.stroke].filter((one) => one?.points.length)
    if (!strokes.length) return
    const [there, here] = [strokes[0].points[0], layer.from].map((p, i) => {
      const at = ground.onto(p)
      const look = ground.lookAt(at)
      const up = tangent([0, 1, 0], look)
      const across = cross(up, look)
      const [cos, sin] = [Math.cos(i ? layer.turn * RAD : 0), Math.sin(i ? layer.turn * RAD : 0)]
      return { at, look, across: across.map((n, k) => n * cos + up[k] * sin), up: up.map((n, k) => n * cos - across[k] * sin) }
    })
    const { size, of, isle, tri } = spots
    const lists = this.keys.map((key) => [this.result[key], stage.lists[key]])
    for (const n of list) {
      spots.place(n, AT, LOOK)
      const d = [AT[0] - there.at[0], AT[1] - there.at[1], AT[2] - there.at[2]]
      const [a, b, h] = [there.across, there.up, there.look].map((way) => d[0] * way[0] + d[1] * way[1] + d[2] * way[2])
      const o = paths.at(...here.at.map((p, k) => p + here.across[k] * a + here.up[k] * b + here.look[k] * h))
      if (o < 0 || !stage.there[o]) {
        for (const [to, from] of lists) to[n] = from[n]
        continue
      }
      // What lies between four spots of the same piece.
      const [x, y] = [Math.floor(paths.x), Math.floor(paths.y)]
      const [fx, fy] = [paths.x - x, paths.y - y]
      let share = 0
      for (let k = 0; k < 4; k++) {
        const [cx, cy] = [x + (k & 1), y + (k >> 1)]
        const m = cx < 0 || cy < 0 || cx >= size || cy >= size ? -1 : of[cy * size + cx]
        FOUR[k] = m >= 0 && stage.there[m] && isle[tri[m]] === isle[tri[o]] ? m : -1
        PARTS[k] = FOUR[k] < 0 ? 0 : (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy)
        share += PARTS[k]
      }
      for (const [to, from] of lists) {
        if (share < 1e-3) to[n] = from[o]
        else {
          let sum = 0
          for (let k = 0; k < 4; k++) if (PARTS[k]) sum += from[FOUR[k]] * PARTS[k]
          to[n] = sum / share
        }
      }
    }
  }

  // ---- smudge

  // smudged lays its strokes one after the other, each on what those before it left.
  smudged() {
    const { stage, layer, room, spots } = this
    this.done = new Float32Array(stage.count)
    for (const key of this.keys) this.result[key] = stage.lists[key].slice()
    for (const raw of layer.strokes) {
      const stroke = filledStroke(raw)
      const part = new Map()
      new Hand(spots, stroke, room.pictures).go(stroke.points, (n, v) => void (v > (part.get(n) ?? 0) && part.set(n, v)))
      this.smear([...part.keys()], (n) => part.get(n), stroke, this.wayOf(stroke, stroke.points))
    }
  }

  // hold is said before a stroke of a hand begins: what it draws along is what is there now. back has some spots be that
  // again.
  hold() {
    this.held = Object.fromEntries(this.keys.map((key) => [key, this.result[key].slice()]))
    this.heldDone = this.done.slice()
  }
  back(list) {
    for (const key of this.keys) for (const n of list) this.result[key][n] = this.held[key][n]
    for (const n of list) this.done[n] = this.heldDone[n]
  }

  // wayOf is the way of a stroke over the body, on each side that it goes along: places with how far each is on it.
  wayOf(stroke, points) {
    return mirrored([points], stroke.mirror).map((line) => {
      let far = 0
      const { ground, px } = this.spots
      const places = ground.along(line, Math.max(px * 2, stroke.radius / 4))
      return places.map((p, i) => {
        if (i) far += Math.hypot(...p.map((n, k) => n - places[i - 1][k]))
        return { p, far }
      })
    })
  }

  // smear has some spots take what lies behind them on the way of a stroke, as much as part(n) says.
  smear(list, part, stroke, ways) {
    const { spots, stage, paths, keys, layer, done } = this
    const from = keys.map((key) => this.held?.[key] ?? this.result[key].slice())
    const long = layer.length ?? stroke.radius * 3
    const sums = new Float64Array(keys.length)
    for (const n of list) {
      spots.place(n, AT, LOOK)
      // How far along the way what is nearest to it lies, and on which side.
      let [near, way, i, begin] = [Infinity, null, 0, 0]
      let last = null
      for (const line of ways) {
        for (let j = 0; j < Math.max(1, line.length - 1); j++) {
          const [{ p: a, far }, { p: b, far: end }] = [line[j], line[Math.min(j + 1, line.length - 1)]]
          const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
          const square = x * x + y * y + z * z
          const t = square > 0 ? Math.min(1, Math.max(0, ((AT[0] - a[0]) * x + (AT[1] - a[1]) * y + (AT[2] - a[2]) * z) / square)) : 0
          const d = (a[0] + x * t - AT[0]) ** 2 + (a[1] + y * t - AT[1]) ** 2 + (a[2] + z * t - AT[2]) ** 2
          if (d >= near) continue
          near = d
          way = line
          i = Math.min(j + 1, line.length - 1)
          begin = far + (end - far) * t
          last = [a[0] + x * t, a[1] + y * t, a[2] + z * t]
        }
      }
      if (!way) continue
      // Each spot asks a little further on than those beside it, evenly spread: else a border would show once for each place.
      const c = spots.cell[n]
      const some = (52.9829189 * ((0.06711056 * (c % spots.size) + 0.00583715 * Math.floor(c / spots.size)) % 1)) % 1
      let [o, share] = [n, 1]
      for (let i = 0; i < keys.length; i++) sums[i] = from[i][n]
      for (let k = 1; k <= DRAWN && o >= 0; k++) {
        const far = Math.max(0, begin - (long * (k - some)) / DRAWN)
        while (i > 0 && way[i - 1].far >= far) i--
        // Between two places of the way.
        const [a, b] = [way[Math.max(0, i - 1)], way[i]]
        const t = b.far > a.far ? (far - a.far) / (b.far - a.far) : 1
        const here = a.p.map((q, c) => q + (b.p[c] - q) * t)
        o = paths.from(o, here[0] - last[0], here[1] - last[1], here[2] - last[2])
        last = here
        if (o < 0 || !stage.there[o]) break
        const w = 1 - ((k - some) / (DRAWN + 1)) * 0.5
        share += w
        for (let j = 0; j < keys.length; j++) sums[j] += from[j][o] * w
        if (!far) break
      }
      const v = part(n) * stroke.strength
      keys.forEach((key, i) => (this.result[key][n] = from[i][n] + (sums[i] / share - from[i][n]) * v))
      const was = this.heldDone?.[n] ?? done[n]
      done[n] = was + (1 - was) * v
    }
  }
}
const [AT, LOOK] = [new Float64Array(3), new Float64Array(3)]
const [FOUR, PARTS] = [new Int32Array(4), new Float64Array(4)]

// widely is what lays such a layer on a bit, as those of laying.js do: first it takes down what is beneath, and once that
// was reckoned (Wide.work), it mixes in what became of it.
export function widely(op, covers, told, peek, anchor = null) {
  const { opacity } = op.layer
  const step = (state, bit) => {
    if (op.mode === 'keep') {
      op.stage.keep(state, bit)
      bit.stop = true
      return
    }
    const { count, within, n } = bit
    let sum = 0
    for (let i = 0; i < count; i++) {
      if (within && within[i] === 0) continue
      const w = covers ? opacity * covers(i, bit) : opacity
      const share = op.done ? op.done[n[i]] * w : w
      if (peek) peek.part[n[i]] = share
      if (anchor) anchor[n[i]] = within ? share * within[i] : share
      if (w < LEAST || (op.done && !share)) continue
      sum += within ? share * within[i] : share
      op.mix(state, i, n[i], w)
    }
    told(sum)
  }
  return Object.assign(step, { op })
}
