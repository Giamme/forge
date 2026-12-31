// tips.js: what a brush leaves where it touches a body. A round tip leaves a line as wide as itself (strokes.js); any other
// is printed again and again along the stroke, each print lying flat on the body where it is: a stiff brush, a piece of
// chalk, a sponge, drops, or a picture of the project.
import { RAD, cross, sub, unit } from '../geo/vec.js'
import { CELL, cells, chance, clouds, soft, step } from './noise.js'
import { PIXEL, sample } from './patterns.js'

const DROPS = 16 // of one print of a spatter
const MOST = 6000 // prints of one stroke

// FORMS has for each form what of a print is at a place of it, x across and y along the way from -1 to 1: at(x, y, print, place),
// how far apart its prints are when nothing is said, as a part of the radius, and whether it turns with the way.
const FORMS = {
  round: { apart: 0.2, at: (x, y, { edge }) => edge(Math.sqrt(x * x + y * y)) },
  square: { apart: 0.07, follow: true, at: (x, y, { edge }) => edge(Math.max(Math.abs(x), Math.abs(y))) },
  // A pen with a broad nib: held at one angle it draws thick and thin.
  flat: { apart: 0.06, at: (x, y, { edge }) => edge(Math.max(Math.abs(x), Math.abs(y) * 5)) },
  bristle: { apart: 0.05, follow: true, at: (x, y, { edge, far, seed }) => {
    const v = edge(Math.sqrt(x * x + y * y * 30))
    return v > 0 ? v * step(-0.18, 0.12, soft(x * 9, far * 0.16, 0.5, seed) + 0.35 * soft(x * 23, far * 0.3, 7.5, seed)) : 0
  } },
  // The grain is the body's, as that of paper is.
  chalk: { apart: 0.14, at: (x, y, { edge, radius, seed }, place) => {
    const r = Math.sqrt(x * x + y * y)
    const v = edge(r)
    if (v <= 0) return 0
    const grain = radius * 0.16
    return v * step(0.5, 0.62, clouds(place[0] / grain, place[1] / grain, place[2] / grain, 3, seed) * 0.5 + 0.5 + (0.75 - r) * 0.22)
  } },
  sponge: { apart: 0.6, at: (x, y, { edge, one, seed }) => {
    const v = edge(Math.sqrt(x * x + y * y))
    if (v <= 0) return 0
    cells(x * 2.6 + one * 3.7, y * 2.6 + one * 1.9, 0.5, seed)
    return v * step(0.2, 0.42, CELL[0]) * step(-0.55, 0.1, soft(x * 1.6 + one, y * 1.6, 3.5, seed))
  } },
  spatter: { apart: 1.1, at: (x, y, print) => {
    let best = 0
    for (const [px, py, size] of (print.drops ??= dropsOf(print))) {
      const d = Math.sqrt((x - px) ** 2 + (y - py) ** 2)
      if (d < size) best = Math.max(best, 1 - step(size * 0.72, size, d))
    }
    return best
  } },
} // prettier-ignore

const dropsOf = ({ one, seed }) => Array.from({ length: DROPS }, (_, i) => {
  const [r, turn, size] = [0, 1, 2].map((k) => chance(one, i, k, seed + 5))
  const out = Math.sqrt(r) * 0.95
  return [Math.cos(turn * 2 * Math.PI) * out, Math.sin(turn * 2 * Math.PI) * out, Math.min(1 - out, 0.035 + 0.2 * size ** 4)]
})

const LIKE = 'when left out as suits the form'
export const TIP = {
  form: { kind: 'choice', of: 'round', from: Object.keys(FORMS), about: 'round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around' },
  file: { kind: 'text', of: null, most: 300, about: 'a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts' },
  invert: { kind: 'flag', of: false, about: 'of a picture: what is dark paints' },
  spacing: { kind: 'factor', of: null, min: 0.02, max: 20, about: `how far one print is from the next, as a part of the radius; ${LIKE}` },
  scatter: { kind: 'factor', of: 0, max: 20, about: 'how far beside the line prints land, as a part of the radius' },
  turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'turns each print' },
  follow: { kind: 'flag', of: null, about: `whether prints turn with the way of the stroke; ${LIKE}` },
  vary: { kind: 'part', of: 0, about: 'how much the prints differ in size, turn and strength' },
  seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number throws them another way' },
  from: { kind: 'text', of: null, most: 60, about: 'what on the shelf it is' },
}

const filled = (tip) => ({ ...Object.fromEntries(Object.entries(TIP).map(([key, { of }]) => [key, of])), ...tip })

// isPlain says whether a tip leaves nothing but a line.
export const isPlain = (tip) => !tip || (!tip.file && (tip.form ?? 'round') === 'round' && !tip.scatter && !tip.vary && !(tip.spacing > 0.5))

// Prints are those of one stroke, laid as it goes on: along(line) gives the ones on another piece of it. first is the place
// where the stroke begins: by that two strokes with one seed are not the same.
export class Prints {
  constructor(ground, stroke, pictures) {
    const tip = filled(stroke.tip)
    const picture = tip.file ? pictures[tip.file] : null
    const form = tip.file ? { apart: 0.8, follow: true, at: picture ? printed(picture, tip.invert) : () => 0 } : FORMS[tip.form]
    Object.assign(this, { ground, stroke, tip, form, left: 0, far: 0, count: 0, seed: null })
    this.gap = stroke.radius * (tip.spacing ?? form.apart)
    this.follow = tip.follow ?? form.follow ?? false
  }

  along(line) {
    const { ground, gap, stroke } = this
    this.seed ??= (line[0].reduce((sum, n, k) => sum + Math.round(n / stroke.radius * 40) * [73, 179, 283][k], 0) + this.tip.seed * 7919) | 0
    const places = ground.along(line, Math.min(gap, stroke.radius / 2))
    const out = []
    if (!this.count) out.push(this.print(places[0], places[1] ? sub(places[1], places[0]) : null))
    for (let i = 1; i < places.length && this.count < MOST; i++) {
      const way = sub(places[i], places[i - 1])
      const long = Math.hypot(...way)
      let at = gap - this.left
      while (at <= long && this.count < MOST) {
        this.far += gap
        out.push(this.print(places[i - 1].map((n, k) => n + (way[k] * at) / long), way))
        at += gap
      }
      this.left = long - (at - gap)
    }
    return out
  }

  // print is the next one, at a place of the body: { at, look, across, up, radius, strength, box, … }.
  print(place, way) {
    const { ground, stroke, tip, seed, follow } = this
    const one = this.count++
    const by = (k) => chance(one, k, 11, seed)
    let look = ground.lookAt(place)
    // A brush does not swing round in a corner at once.
    if (way) this.way = this.way ? unit(unit(way).map((n, k) => n * Math.min(1, (this.gap / stroke.radius) * 0.9) + this.way[k])) : unit(way)
    let up = tangent(follow && this.way ? this.way : [0, 1, 0], look)
    if (tip.scatter) {
      const across = cross(up, look)
      const [a, b] = [by(0) * 2 - 1, by(1) * 2 - 1].map((n) => n * tip.scatter * stroke.radius)
      place = ground.onto(place.map((n, k) => n + across[k] * a + up[k] * b))
      look = ground.lookAt(place)
      up = tangent(up, look)
    }
    const turn = (tip.turn + (tip.vary ? (by(2) * 2 - 1) * 180 * tip.vary : 0)) * RAD
    const across = cross(up, look)
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const radius = stroke.radius * (1 - tip.vary * 0.6 * by(3))
    const reach = radius * (tip.file || tip.form === 'square' ? 1.415 : 1)
    const inner = Math.max(0, 1 - Math.max(stroke.soft, this.fine / radius))
    return {
      at: place, look, radius, one, seed, far: this.far / stroke.radius,
      across: across.map((n, k) => n * cos + up[k] * sin), up: up.map((n, k) => n * cos - across[k] * sin),
      strength: 1 - tip.vary * 0.5 * by(4), edge: (r) => (r >= 1 ? 0 : 1 - step(inner, 1, r)),
      box: [0, 1, 2].flatMap((k) => [place[k] - reach, place[k] + reach]),
    } // prettier-ignore
  }

  // covered tells each spot that some prints reach how much of them is there: each(n, part).
  covered(spots, prints, each) {
    if (!prints.length) return
    const { at: of } = this.form
    spots.tiles.visit(prints, (list, from, to, near) => {
      for (let i = from; i < to; i++) {
        const n = list[i]
        spots.place(n, AT, LOOK)
        const [x, y, z] = AT
        let best = 0
        for (const print of near) {
          const { box, at, look, across, up, radius, strength } = print
          if (x < box[0] || x > box[1] || y < box[2] || y > box[3] || z < box[4] || z > box[5]) continue
          const [dx, dy, dz] = [x - at[0], y - at[1], z - at[2]]
          // A print goes a little around an edge, and not through the body.
          const deep = Math.abs(dx * look[0] + dy * look[1] + dz * look[2]) / radius
          if (deep > 1) continue
          const away = look[0] * LOOK[0] + look[1] * LOOK[1] + look[2] * LOOK[2]
          if (away < -0.2) continue
          const v = of((dx * across[0] + dy * across[1] + dz * across[2]) / radius, (dx * up[0] + dy * up[1] + dz * up[2]) / radius, print, AT) * strength * step(-0.2, 0.25, away) * (1 - step(0.7, 1, deep))
          if (v > best) best = v
        }
        if (best > 0) each(n, best)
      }
    })
  }
}
const [AT, LOOK] = [new Float64Array(3), new Float64Array(3)]

// tangent is a way along the body where that looks to `look`, as near to another as can be. Of upwards it is the way to the
// back on what looks up, as on a map that lies before one, and to the front on what looks down.
export function tangent(way, look) {
  const on = (v) => {
    const out = v.reduce((sum, n, k) => sum + n * look[k], 0)
    return v.map((n, k) => n - look[k] * out)
  }
  const own = on(way)
  return Math.hypot(...own) > Math.hypot(...way) * 1e-3 ? unit(own) : unit(on(Math.abs(look[2]) < 0.9 ? [0, 0, look[1] > 0 ? -1 : 1] : [1, 0, 0]))
}

// printed is a tip out of a picture: its light, or in one with clear parts what is solid.
function printed(picture, invert) {
  const { data } = picture
  let clear = false
  for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] < 250
  return (x, y) => {
    if (x < -1 || x > 1 || y < -1 || y > 1) return 0
    sample(picture, (x + 1) / 2, (y + 1) / 2, false)
    if (clear) return invert ? 1 - PIXEL[3] : PIXEL[3]
    const light = 0.2126 * PIXEL[0] + 0.7152 * PIXEL[1] + 0.0722 * PIXEL[2]
    return invert ? 1 - light : light
  }
}
