// folds.js: the folds of a person's skin, each along a line that is said on the plain body, so that it goes where the form goes: a smile
// takes the folds of the cheeks along. A fold is a narrow groove with a soft swelling on both of its sides, deepest in its middle and
// nowhere quite even.
import { noise } from '../pattern.js'
import { mirrored, spotAt } from './places.js'

const clamp = (n, low, high) => Math.min(Math.max(n, low), high)
const soft = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) } // prettier-ignore
const MM = 1e-3
const [CREST, REACH] = [2.3, 5.6] // how far beside a fold the flesh stands highest, and how far it swells at all, in widths of it

// A line is { at: [[x, y], …] as places.js has places, deep and wide in millimetres, out: how far it swells beside it, of its depth, and
// open: true where it goes on over the middle }. from is at what age a fold begins, and full at which one it is whole; does is which faces draw it.
export const FOLDS = {
  'forehead': { from: 38, full: 75, does: { 'brows up': 0.9, 'brows up inside': 0.6, 'brows up outside': 0.6 }, about: 'lines across the forehead', lines: [
    { at: [[0, 7.585], [0.15, 7.6], [0.3, 7.64], [0.45, 7.635], [0.56, 7.6]], deep: 1, wide: 1.9, open: true },
    { at: [[0, 7.69], [0.16, 7.7], [0.32, 7.745], [0.5, 7.735], [0.62, 7.69]], deep: 1.1, wide: 2, open: true },
    { at: [[0, 7.8], [0.16, 7.815], [0.33, 7.855], [0.5, 7.845], [0.6, 7.81]], deep: 0.9, wide: 1.9, open: true },
    { at: [[0, 7.915], [0.15, 7.925], [0.3, 7.955], [0.42, 7.955]], deep: 0.6, wide: 1.7, open: true },
    { at: [[0.1, 7.64], [0.22, 7.66], [0.36, 7.695]], deep: 0.45, wide: 1.3 }, { at: [[0.28, 7.8], [0.4, 7.795], [0.52, 7.785]], deep: 0.45, wide: 1.3 } ] },
  'frown': { from: 42, full: 80, does: { 'brows down': 1, 'eyes narrow': 0.3 }, about: 'upright lines between the brows', lines: [
    { at: [[0.085, 7.36], [0.092, 7.44], [0.085, 7.52], [0.1, 7.6]], deep: 1.3, wide: 2.1 }, { at: [[0.14, 7.44], [0.15, 7.5], [0.145, 7.55]], deep: 0.6, wide: 1.5 }, { at: [[0.03, 7.42], [0.028, 7.49], [0.034, 7.545]], deep: 0.5, wide: 1.5 } ] },
  'nose': { from: 50, full: 85, does: { 'nose wrinkled': 1, 'sneer': 0.7 }, about: 'lines across the root of the nose and down its sides', lines: [
    { at: [[0, 7.335], [0.05, 7.33], [0.1, 7.31]], deep: 0.9, wide: 1.7, open: true }, { at: [[0, 7.375], [0.05, 7.375], [0.1, 7.365]], deep: 0.55, wide: 1.5, open: true },
    { at: [[0.045, 7.27], [0.085, 7.235], [0.13, 7.16], [0.155, 7.08]], deep: 0.7, wide: 1.6 }, { at: [[0.055, 7.2], [0.1, 7.14], [0.135, 7.05]], deep: 0.45, wide: 1.5 } ] },
  "crow's feet": { from: 38, full: 72, does: { smile: 0.5, grin: 0.5, 'eyes narrow': 0.6, 'eyes shut': 0.4 }, about: 'lines that fan out from the outer corners of the eyes', lines: [
    { at: [[0.485, 7.3], [0.54, 7.325], [0.6, 7.37], [0.645, 7.43]], deep: 0.8, wide: 1.5 }, { at: [[0.485, 7.285], [0.55, 7.29], [0.62, 7.305], [0.69, 7.34]], deep: 1, wide: 1.6 },
    { at: [[0.485, 7.265], [0.545, 7.25], [0.615, 7.235], [0.68, 7.23]], deep: 0.9, wide: 1.6 }, { at: [[0.475, 7.24], [0.53, 7.205], [0.595, 7.165], [0.65, 7.12]], deep: 0.8, wide: 1.5 }, { at: [[0.46, 7.21], [0.505, 7.16], [0.56, 7.11]], deep: 0.5, wide: 1.4 } ] },
  'bags': { from: 35, full: 70, does: { 'eyes narrow': 0.3 }, about: 'folds under the eyes', lines: [
    { at: [[0.19, 7.225], [0.24, 7.2], [0.31, 7.188], [0.38, 7.196], [0.44, 7.222]], deep: 0.8, wide: 1.4, out: 0.6 }, { at: [[0.175, 7.2], [0.215, 7.135], [0.285, 7.085], [0.37, 7.075], [0.45, 7.105]], deep: 1.5, wide: 2.4, out: 0.9 },
    { at: [[0.2, 7.18], [0.26, 7.14], [0.34, 7.13], [0.42, 7.155]], deep: 0.55, wide: 1.3 }, { at: [[0.25, 7.035], [0.33, 7.005], [0.42, 7.01], [0.5, 7.045]], deep: 0.6, wide: 1.8 } ] },
  'lids': { from: 45, full: 80, does: {}, about: 'folds of the upper lids, which hang', lines: [
    { at: [[0.2, 7.375], [0.26, 7.395], [0.33, 7.4], [0.41, 7.39], [0.47, 7.36]], deep: 0.8, wide: 1.5, out: 0.8 }, { at: [[0.27, 7.425], [0.34, 7.428], [0.42, 7.415], [0.48, 7.385]], deep: 0.5, wide: 1.3 } ] },
  'smile': { from: 32, full: 68, does: { smile: 0.8, grin: 0.8, 'mouth drawn back': 0.5, sneer: 0.5 }, about: 'the folds from the nose down past the mouth', lines: [
    { at: [[0.185, 6.93], [0.225, 6.87], [0.28, 6.79], [0.325, 6.7], [0.345, 6.61], [0.335, 6.53]], deep: 2.1, wide: 3, out: 0.75 }, { at: [[0.3, 6.84], [0.35, 6.76], [0.385, 6.67], [0.395, 6.58]], deep: 0.7, wide: 1.7 } ] },
  'mouth corners': { from: 45, full: 78, does: { 'corners down': 1, 'lips pressed': 0.4, smile: 0.25 }, about: 'the folds from the corners of the mouth down', lines: [
    { at: [[0.27, 6.6], [0.3, 6.55], [0.315, 6.48], [0.31, 6.4], [0.285, 6.33]], deep: 1.4, wide: 2.3, out: 0.7 }, { at: [[0.34, 6.5], [0.36, 6.43], [0.35, 6.35]], deep: 0.5, wide: 1.5 } ] },
  'cheeks': { from: 55, full: 88, does: { smile: 0.5, grin: 0.5 }, about: 'long folds down the cheeks', lines: [
    { at: [[0.44, 6.92], [0.475, 6.82], [0.485, 6.7], [0.465, 6.58], [0.43, 6.48]], deep: 0.9, wide: 2 }, { at: [[0.52, 6.94], [0.56, 6.83], [0.565, 6.7], [0.54, 6.57]], deep: 0.7, wide: 1.9 }, { at: [[0.41, 6.78], [0.43, 6.7], [0.43, 6.61]], deep: 0.5, wide: 1.5 } ] },
  'lips': { from: 55, full: 88, does: { 'lips pressed': 0.5, kiss: 0.8, pout: 0.3 }, about: 'short upright lines over and under the lips', lines: [
    ...[[0.035, 0], [0.075, 0.012], [0.115, 0.03], [0.155, 0.045], [0.195, 0.06]].map(([x, lean]) => ({ at: [[x, 6.695 - x * 0.12], [x + lean * 0.4, 6.745], [x + lean, 6.795]], deep: 0.6, wide: 1.2 })),
    ...[[0.05, 0.01], [0.115, 0.02], [0.175, 0.035]].map(([x, lean]) => ({ at: [[x, 6.505 + x * 0.12], [x + lean * 0.5, 6.475], [x + lean, 6.445]], deep: 0.4, wide: 1.3 })) ] },
  'chin': { from: 48, full: 80, does: { 'lips up': 0.8, pout: 0.5 }, about: 'the crease over the chin, and what goes round it', lines: [
    { at: [[0, 6.428], [0.08, 6.43], [0.16, 6.42], [0.22, 6.385]], deep: 1.3, wide: 2.3, out: 0.6, open: true }, { at: [[0.03, 6.385], [0.1, 6.375], [0.17, 6.35]], deep: 0.45, wide: 1.7 }, { at: [[0.24, 6.42], [0.27, 6.36], [0.27, 6.28]], deep: 0.5, wide: 1.8 } ] },
  'neck': { from: 42, full: 80, does: { 'neck tight': 0.4 }, about: 'lines round the neck', lines: [
    { at: [[0, 5.98], [0.15, 6.0], [0.3, 6.06], [0.42, 6.13]], deep: 1.2, wide: 2.4, open: true }, { at: [[0, 5.83], [0.16, 5.85], [0.32, 5.91], [0.46, 6.0]], deep: 1.4, wide: 2.6, open: true }, { at: [[0, 5.68], [0.16, 5.69], [0.33, 5.74], [0.47, 5.82]], deep: 1, wide: 2.4, open: true },
    { at: [[0.07, 6.1], [0.085, 5.95], [0.08, 5.8], [0.07, 5.62]], deep: 1, wide: 2.6 } ] },
} // prettier-ignore

// A deep fold is not alone: fainter ones go along with it, a few millimetres away, on both sides or only on that away from the middle.
const BESIDE = { 'forehead': [-1, 1], 'frown': [1], 'nose': [1], "crow's feet": [1], 'smile': [1], 'mouth corners': [1], 'cheeks': [-1, 1], 'chin': [-1, 1], 'neck': [-1, 1] } // prettier-ignore
const LINES = Object.fromEntries(Object.entries(FOLDS).map(([name, { lines }]) => [name, [...lines, ...lines.flatMap((line, n) => (BESIDE[name] ?? []).map((side, k) => beside(line, side, n * 2 + k)))]]))

function beside({ at, deep, wide, open }, side, n) {
  const chance = (m) => { const x = Math.sin((n + 1) * 91.7 + m * 37.3) * 43758.5453; return x - Math.floor(x) } // prettier-ignore
  const off = side * (0.034 + 0.016 * chance(1))
  const line = at.map(([x, y, ...z], i) => {
    const [a, b] = [at[Math.max(i - 1, 0)], at[Math.min(i + 1, at.length - 1)]]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    // Away from the middle for one that runs down, and upwards for one that runs across.
    const way = [(b[1] - a[1]) / long, -(b[0] - a[0]) / long]
    const turned = (Math.abs(way[0]) > Math.abs(way[1]) ? way[0] : way[1]) < 0 ? -1 : 1
    const much = off * turned * (0.85 + 0.3 * chance(i + 2))
    return [open && i === 0 ? 0 : Math.max(x + way[0] * much, 0.004), y + way[1] * much, ...z]
  })
  const end = line.length - 1
  line[end] = line[end].map((n, k) => n + (line[end - 1][k] - n) * 0.5 * chance(9))
  if (!open) line[0] = line[0].map((n, k) => n + (line[1][k] - n) * 0.5 * chance(10))
  return { at: line, deep: deep * (0.28 + 0.16 * chance(11)), wide: wide * 0.62, open, faint: true }
}

// foldsOf says how deep each fold of a person is: what is said of it, and else what its age and its face do.
export function foldsOf({ age, face, folds }) {
  const out = {}
  for (const [name, { from, full, does }] of Object.entries(FOLDS)) {
    const drawn = Object.entries(does).reduce((sum, [one, n]) => sum + Math.max(face?.[one] ?? 0, 0) * n, 0)
    const n = folds?.[name] ?? clamp((age - from) / (full - from), 0, 1.3) + Math.min(drawn, 1) * (0.25 + 0.75 * clamp((age - 20) / 40, 0, 1))
    if (n > 0.02) out[name] = n
  }
  return out
}

const STEP = 0.012 // tenths of a metre between two points of a line
const kept = new Map() // the places of a line, for a seed: they do not depend on the form

// spotsOf are the places along a line of the left side: [{ spot, t, x, y }], t going from 0 to 1.
function spotsOf(of, name, n, { at }, seed) {
  const key = `${name} ${n} ${seed}`
  if (kept.has(key)) return kept.get(key)
  const out = []
  let total = 0
  const line = []
  for (let i = 0; i + 1 < at.length; i++) {
    const [a, b, c, d] = [at[i - 1] ?? at[i], at[i], at[i + 1], at[i + 2] ?? at[i + 1]]
    const many = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / STEP))
    for (let k = i ? 1 : 0; k <= many; k++) {
      const t = k / many
      const p = [0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))
      if (line.length) total += Math.hypot(p[0] - line.at(-1)[0], p[1] - line.at(-1)[1])
      line.push([...p, total])
    }
  }
  for (const [x, y, far] of line) {
    // It wavers a little, as if drawn by hand.
    const waver = [noise([x * 9, y * 9, n], seed + 5), noise([x * 9 + 40, y * 9, n], seed + 5)]
    const [px, py] = [Math.max(x + waver[0] * 0.012 * Math.min(1, x * 8), 0), y + waver[1] * 0.012]
    try {
      out.push({ spot: spotAt(of, [px, py]), t: total ? far / total : 0, x, y })
    } catch {
      // That bit of it is behind something: the line goes on after it.
    }
  }
  if (kept.size > 400) kept.clear()
  kept.set(key, out)
  return out
}

// folded presses the folds of a person into the finest of its points, and has its moles stand out. Both are marks as well (DRAWN), for a skin
// to be darker in the one and another colour on the other.
export const DRAWN = ['folds', 'moles']
export function folded(of, fine, cut, fields, scale) {
  const { seed } = fields
  const unit = MM * scale
  const near = new Near(unit * 8)
  for (const [name, much] of Object.entries(foldsOf(fields))) {
    LINES[name].forEach((line, n) => {
      if (line.faint && much < 0.5) return
      const spots = spotsOf(of, name, n, line, seed)
      for (const side of [1, -1]) {
        let last = null
        for (const { spot, t, x, y } of spots) {
          const one = side > 0 ? spot : mirrored(of, spot)
          const face = cut.was.get(one.face)
          if (face === undefined) {
            last = null
            continue
          }
          const ends = soft((1 - t) / 0.5) * (line.open ? 1 : soft(t / 0.22))
          const uneven = 0.78 + 0.45 * noise([x * side * 5, y * 5, n * 3.1], seed + 11)
          const now = { at: fine.spot(face, one.u, one.v).at, deep: line.deep * unit * much * ends * uneven * (line.faint ? soft((much - 0.5) / 0.6) : 1), wide: line.wide * unit * (0.8 + 0.2 * Math.min(much, 1.5)) * (0.55 + 0.45 * ends), out: line.out ?? 0.75 }
          if (last && last.deep + now.deep > unit * 0.02) near.add(last, now)
          last = now
        }
      }
    })
  }
  moles(of, fine, cut, fields, unit, near)
  const normals = fine.normals()
  const { values, wide, many, corners, names } = fine
  const [grooves, domes] = DRAWN.map((name) => names.indexOf(name))
  let by = new Float64Array(many)
  for (let i = 0; i < many; i++) {
    by[i] = near.at(values[i * wide], values[i * wide + 1], values[i * wide + 2])
    if (grooves >= 0 && near.groove) values[i * wide + 3 + grooves] = Math.min(near.groove / (unit * 0.8), 1)
    if (domes >= 0 && near.mole) values[i * wide + 3 + domes] = near.mole
  }
  // A groove is hardly wider than a face: each point takes something of those round it, so that it does not run in steps.
  const [sum, of4] = [new Float64Array(many), new Uint8Array(many)]
  for (let c = 0; c < corners.length; c += 4) {
    const mean = (by[corners[c]] + by[corners[c + 1]] + by[corners[c + 2]] + by[corners[c + 3]]) / 4
    for (let k = 0; k < 4; k++) {
      sum[corners[c + k]] += mean
      of4[corners[c + k]]++
    }
  }
  by = by.map((n, i) => (of4[i] ? n * 0.35 + (sum[i] / of4[i]) * 0.65 : n))
  for (let i = 0; i < many; i++) if (by[i]) for (let k = 0; k < 3; k++) values[i * wide + k] += normals[i * 3 + k] * by[i]
}

// moles puts small domes on the skin of the face and the neck, no two alike.
function moles(of, fine, cut, { moles: many, seed }, unit, near) {
  const chance = (n) => { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x) } // prettier-ignore
  for (let n = 0, put = 0; put < many && n < many * 8; n++) {
    const [x, y] = [(chance(n * 3) * 2 - 1) * 0.72, 5.9 + chance(n * 3 + 1) * 2.1]
    // None on the eyes, the lips or the nostrils.
    const side = Math.abs(x)
    if (Math.hypot((side - 0.31) / 0.2, (y - 7.28) / 0.1) < 1 || (side < 0.31 && y > 6.44 && y < 6.78) || (side < 0.16 && y > 6.74 && y < 6.88)) continue
    let spot
    try {
      spot = spotAt(of, [side, y])
    } catch {
      continue
    }
    if (x < 0) spot = mirrored(of, spot)
    const face = cut.was.get(spot.face)
    if (face === undefined) continue
    put++
    const wide = unit * (1.1 + 2.2 * chance(n * 3 + 2) ** 3)
    near.dome(fine.spot(face, spot.u, spot.v).at, wide, wide * (0.45 + 0.4 * chance(n + 0.5)))
  }
}

// Near finds the lines that a point is near to: bits of them, in boxes of space.
class Near {
  constructor(size) {
    this.size = size
    this.boxes = new Map()
  }

  key(x, y, z) {
    return (x + 4096) * 67108864 + (y + 4096) * 8192 + (z + 4096)
  }

  add(a, b) {
    const reach = Math.max(a.wide, b.wide) * REACH
    const bit = [...a.at, ...b.at, a.deep, b.deep, a.wide, b.wide, a.out]
    const [low, high] = [0, 1, 2].reduce(([l, h], k) => [[...l, Math.floor((Math.min(a.at[k], b.at[k]) - reach) / this.size)], [...h, Math.floor((Math.max(a.at[k], b.at[k]) + reach) / this.size)]], [[], []]) // prettier-ignore
    for (let x = low[0]; x <= high[0]; x++) for (let y = low[1]; y <= high[1]; y++) for (let z = low[2]; z <= high[2]; z++) {
      const key = this.key(x, y, z)
      if (!this.boxes.has(key)) this.boxes.set(key, [])
      this.boxes.get(key).push(bit)
    }
  }

  dome(at, wide, high) {
    const one = { at, wide: wide / 1.7, deep: -high, out: 0 }
    this.add(one, one)
  }

  // at is how far a point goes out, or in: the deepest groove that it lies in, and the highest swelling.
  at(x, y, z) {
    this.groove = this.mole = 0 // how deep a groove is there, and how much of a mole
    const bits = this.boxes.get(this.key(Math.floor(x / this.size), Math.floor(y / this.size), Math.floor(z / this.size)))
    if (!bits) return 0
    let [low, high] = [0, 0]
    for (const [ax, ay, az, bx, by, bz, aDeep, bDeep, aWide, bWide, out] of bits) {
      const [dx, dy, dz] = [bx - ax, by - ay, bz - az]
      const long = dx * dx + dy * dy + dz * dz
      const t = long ? clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / long, 0, 1) : 0
      const far = Math.hypot(ax + dx * t - x, ay + dy * t - y, az + dz * t - z) / (aWide + (bWide - aWide) * t)
      if (far > REACH) continue
      const deep = aDeep + (bDeep - aDeep) * t
      if (deep < 0) {
        high = Math.max(high, -deep * Math.sqrt(Math.max(1 - (far / 1.7) ** 2, 0)))
        this.mole = Math.max(this.mole, 1 - soft((far - 1.5) / 0.7))
        continue
      }
      if (far < 1.5) low = Math.min(low, -deep * (1 - far / 1.5) ** 1.8)
      // Flesh is round up to the very edge of a fold: steep beside it, then level, and far away it ends without a step.
      const swell = far < CREST ? 1 - (1 - far / CREST) ** 2.2 : 1 - soft((far - CREST) / (REACH - CREST))
      high = Math.max(high, deep * out * swell)
    }
    this.groove = -low
    return low + high
  }
}
