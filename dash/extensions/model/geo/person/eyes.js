// eyes.js: eyes as they are made for film: a white with fine veins, an iris that lies deeper, with its fibres and its dark rim, a pupil,
// and over all of it a clear skin that bulges before the iris and is wet. Their colours are on their points, so they need no picture.
import { noise } from '../pattern.js'
import { openingOf } from './lids.js'

const clamp = (n, low, high) => Math.min(Math.max(n, low), high)
const soft = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) } // prettier-ignore
const mix = (a, b, t) => a.map((n, k) => n + (b[k] - n) * t)
const TAU = Math.PI * 2

export const PUPILS = ['round', 'slit', 'level slit']
const BED = 0.24 // of its radius is how far that skin goes out round an eye

// bulgeOf is how far out the clear skin lies, so many radians from where the eye looks. edge is where the iris ends.
const bulgeOf = (way, edge) => 0.995 + 0.074 * (1 - soft((way - edge * 0.2) / (edge * 1.1)))

// linear is a colour as light has it.
const linear = (hex) => [1, 3, 5].map((i) => ((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))(parseInt(hex.slice(i, i + 2), 16) / 255))

// eyeBall is one eye of radius 1 about its middle, which looks to +z: { points, faces, tags, colours }.
export function eyeBall({ iris, white, pupil, open, veins, clear, seed, detail, wide = 0.5, bed = false }) {
  const round = [48, 96, 192, 256][detail]
  const fine = [6, 14, 28, 40][detail]
  const out = { points: [], faces: [], tags: [], colours: [] }
  const edge = Math.asin(wide) // where the iris begins
  const [own, pale] = [linear(iris), linear(white)]
  // ring adds points round the way that it looks: at is [x, y, z] for an angle.
  let about = round // points in a ring
  const ring = (at, colour) => {
    const from = out.points.length / 3
    for (let j = 0; j < about; j++) {
      const a = (j / about) * TAU
      out.points.push(...at(a))
      out.colours.push(...colour(a))
    }
    return from
  }
  const band = (a, b, tag) => {
    for (let j = 0; j < about; j++) {
      const k = (j + 1) % about
      out.faces.push([a + j, a + k, b + k, b + j])
      out.tags.push([tag])
    }
  }
  const tip = (from, z, colour, tag, back = false) => {
    const at = out.points.length / 3
    out.points.push(0, 0, z)
    out.colours.push(...colour)
    for (let j = 0; j < about; j++) {
      const k = (j + 1) % about
      out.faces.push(back ? [from + k, from + j, at] : [from + j, from + k, at])
      out.tags.push([tag])
    }
  }

  // The white, from behind to the iris.
  const red = linear('#b3261e')
  const whiteAt = (way) => (a) => {
    const [x, y, z] = [Math.cos(a) * Math.sin(way), Math.sin(a) * Math.sin(way), Math.cos(way)]
    const far = soft((way - edge * 1.15) / 0.75) // from the iris to the corners
    // A vein is where a wavering field goes through nothing.
    const bent = [x + noise([x * 5, y * 5, z * 5], seed + 3) * 0.18, y + noise([x * 5 + 9, y * 5, z * 5], seed + 4) * 0.18, z]
    const vein = Math.max(1 - Math.abs(noise(bent.map((n) => n * 4.2), seed)) * 14, (1 - Math.abs(noise(bent.map((n) => n * 9 + 5), seed + 1)) * 12) * 0.6, 0)
    let own = mix(pale, mix(pale, red, 0.3), far * (0.4 + veins * 0.6))
    own = mix(own, red, clamp(vein * (0.25 + far * 0.9) * veins * 1.4, 0, 0.85)).map((n) => n * (1 - 0.35 * far))
    // The dark of the iris shows through round it, further here and less there: no eye has a line around its iris.
    const dim = 0.17 + 0.07 * noise([Math.cos(a) * 3, Math.sin(a) * 3, 7], seed + 6)
    return mix(own, [0.1, 0.08, 0.07], (1 - soft((way - edge * 0.97) / dim)) * 0.86)
  }
  const back = Math.round(round / 4)
  let last = null
  for (let i = 1; i <= back; i++) {
    const way = Math.PI - (Math.PI - edge) * Math.sqrt(i / back) // few behind, where nobody looks
    // Behind the lids of a person the skin over the white turns outward and goes on to them, so that nobody looks past the eye into the head.
    const far = bed ? 1 + BED * soft((way - 0.9) / 0.75) * soft((2.7 - way) / 0.6) : 1
    const now = ring((a) => [Math.cos(a) * Math.sin(way) * far, Math.sin(a) * Math.sin(way) * far, Math.cos(way) * far], whiteAt(way))
    if (last === null) tip(now, -1, pale, 'white', true)
    else band(last, now, 'white')
    last = now
  }

  // The iris: it goes in to a shallow bowl, and its fibres stand out a little.
  const rim = Math.cos(edge)
  const hole = (a) => {
    const size = wide * clamp(open, 0.08, 0.9)
    if (pupil === 'round') return size
    // A slit is as high as the iris has room for, and goes to a point at both ends.
    const b = pupil === 'slit' ? a : a + Math.PI / 2
    const [long, thin] = [wide * 0.84, size * 0.36]
    return Math.min(1 / Math.hypot(Math.cos(b) / thin, Math.sin(b) / long), long)
  }
  const fibre = (a, t) => {
    const [x, y] = [Math.cos(a), Math.sin(a)]
    const one = noise([x * 26, y * 26, t * 1.3], seed + 7)
    const two = noise([x * 60, y * 60, t * 2.2], seed + 8)
    const broad = noise([x * 7, y * 7, t * 2.5], seed + 9)
    return one * 0.6 + two * 0.5 + broad * 0.45
  }
  const irisAt = (t) => (a) => {
    // t goes from the pupil, 0, to the white, 1.
    const f = fibre(a, t)
    const ruff = Math.exp(-(((t - 0.3 - noise([Math.cos(a) * 5, Math.sin(a) * 5, 1], seed + 2) * 0.08) / 0.13) ** 2))
    let light = 0.72 + f * 1.15 + ruff * 0.5
    light *= 1 - 0.55 * soft((0.1 - t) / 0.1)
    light *= 1 - 0.42 * Math.sin(a) * (0.35 + 0.65 * t) // light from above goes through the clear skin and falls on its lower half
    light = clamp(light, 0.06, 1 / Math.max(...own)) // no brighter than paper, and so never another colour
    let colour = own.map((n, k) => clamp(n * light * (1 + ruff * [0.2, 0.14, -0.1][k]), 0, 1))
    const dark = soft((t - 0.66 + noise([Math.cos(a) * 9, Math.sin(a) * 9, 4], seed) * 0.08) / 0.3)
    colour = mix(colour, own.map((n) => n * 0.06), dark * 0.92)
    return colour
  }
  for (let i = 0; i <= fine; i++) {
    const t = 1 - i / fine
    const deep = 0.012 + 0.033 * soft((1 - t) / 0.16) + 0.05 * soft((1 - t) * 1.4) // from the white it goes down gently, and no wall catches light there
    const now = ring((a) => {
      const r = hole(a) + (wide * 0.998 - hole(a)) * t
      return [Math.cos(a) * r, Math.sin(a) * r, rim - (i ? deep + 0.012 * fibre(a, t) * (t < 0.9 ? 1 : 0) : 0.012)]
    }, irisAt(t))
    band(last, now, 'iris')
    last = now
  }
  const night = [0.002, 0.002, 0.002]
  const inner = ring((a) => [Math.cos(a) * hole(a), Math.sin(a) * hole(a), rim - 0.13], () => night)
  band(last, inner, 'pupil')
  tip(inner, rim - 0.13, night, 'pupil')

  // The clear skin before the iris, which goes down into the white beside it. Further out the white is wet by itself: a mirror there would show
  // lamps that the lids of a person keep from it.
  if (clear) {
    const glass = [1, 1, 1]
    about = round / 2 // it has no colours of its own
    const rows = Math.round(round / 5)
    last = null
    for (let i = 1; i < rows; i++) {
      const way = (edge * 1.35 * (rows - i)) / (rows - 1)
      const far = bulgeOf(way, edge)
      const now = ring((a) => [Math.cos(a) * Math.sin(way) * far, Math.sin(a) * Math.sin(way) * far, Math.cos(way) * far], () => glass)
      if (last !== null) band(last, now, 'clear')
      last = now
    }
    tip(last, bulgeOf(0, edge), glass, 'clear')
  }
  return out
}

// shaded has an eye lie in the shadow of its lids, and be redder where it goes in under them. ways are where its points lie, of its radius.
const SHADE = { upper: [0.34, 0.74], lower: [0.13, 0.42], side: [0.3, 0.72] } // how far it reaches, in radians, and how dark it is there
const PINK = linear('#a85a4c')
function shaded(colours, ways, tags, opening) {
  return colours.map((colour, i) => {
    const { within, above } = opening.of(ways[i])
    const of = SHADE[above > 0 ? 'upper' : 'lower']
    const [far, dark] = of.map((n, k) => SHADE.side[k] + (n - SHADE.side[k]) * Math.abs(above))
    const own = tags[i] === 'white' ? mix(colour, PINK, 0.4 * (1 - soft(within / 0.12)) * (1 - 0.5 * Math.abs(above))) : colour
    return own.map((n) => n * (1 - dark * (1 - soft(within / far))))
  })
}

// rimsOf are the wet rims of both lids of an eye: where they touch it, and in its inner corner a little more flesh.
function rimsOf(opening, colour, { detail, seed, clear, wide: iris }, look) {
  const [round, rows] = [[48, 96, 160, 224][detail], [3, 4, 6, 8][detail]]
  const out = { points: [], faces: [], colours: [] }
  const own = linear(colour)
  for (let j = 0; j < round; j++) {
    const a = (j / round) * TAU
    const [end, above] = [opening.end(a), Math.sin(a)]
    const corner = soft((opening.inward(a) - 0.9) / 0.1)
    const wide = 0.045 + 0.025 * Math.max(-above, 0) + 0.045 * corner
    const bright = (1 - 0.5 * Math.max(above, 0)) * (0.9 + 0.35 * noise([Math.cos(a) * 6, Math.sin(a) * 6, 2], seed + 21))
    for (let n = 0; n <= rows; n++) {
      const t = n / rows
      const d = opening.way(a, end - wide * (1 - t) + 0.07 * t)
      const over = clear ? bulgeOf(Math.acos(Math.min(d[0] * look[0] + d[1] * look[1] + d[2] * look[2], 1)), Math.asin(iris)) - 0.995 : 0
      const r = 0.996 + Math.max(over, 0) + (0.035 + 0.04 * corner) * Math.sin(t * Math.PI * 0.62) ** 0.8
      out.points.push(...d.map((x) => x * r))
      // It is darker where it lies on the eye and where it goes in under the lid, and in the corner, which lies in the shade of both lids.
      const deep = (0.45 + 0.55 * Math.sin(Math.min(t * 1.15, 1) * Math.PI) ** 0.7) * (1 - 0.4 * corner) * (1 + 0.3 * corner * noise([d[0] * 30, d[1] * 30, d[2] * 30], seed + 22))
      out.colours.push(...own.map((c, k) => Math.min(c * bright * deep * (1 + 0.25 * corner * (k ? -1 : 1)), 1)))
    }
  }
  for (let j = 0; j < round; j++) for (let n = 0; n < rows; n++) {
    const [p, q] = [j * (rows + 1) + n, ((j + 1) % round) * (rows + 1) + n]
    out.faces.push([p, p + 1, q + 1, q])
  } // prettier-ignore
  return out
}

// eyesOf are the eyes of a person, or one alone: eyes says where they are, as person.js found out, and skin is the body round them, before it
// was made larger.
export function eyesOf(fields, eyes, skin = null) {
  const all = { points: [], faces: [], uvs: null, crease: 60, tags: [], colours: [] }
  const shape = eyeBall({ ...fields, bed: Boolean(fields.person) })
  const [aside, up] = fields.gaze ?? [0, 0]
  // Which piece each point is of.
  const own = new Array(shape.points.length / 3).fill('white')
  shape.faces.forEach((face, f) => { for (const i of face) if (shape.tags[f][0] !== 'white') own[i] = shape.tags[f][0] }) // prettier-ignore
  for (const { middle, radius, side, ball } of eyes) {
    // Both look at what is a little before them, as eyes do.
    const [a, b] = [((aside + (side ? -side * 2.5 : 0)) * Math.PI) / 180, (-up * Math.PI) / 180]
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
    const from = all.points.length / 3
    const ways = []
    const add = ([x, y, z]) => all.points.push(middle[0] + radius * x, middle[1] + radius * y, middle[2] + radius * z)
    for (let i = 0; i < shape.points.length; i += 3) {
      const x = shape.points[i] * (side < 0 ? -1 : 1)
      const [y, z] = [shape.points[i + 1] * cb - shape.points[i + 2] * sb, shape.points[i + 1] * sb + shape.points[i + 2] * cb]
      ways.push([x * ca + z * sa, y, z * ca - x * sa])
      add(ways.at(-1))
    }
    for (const face of shape.faces) all.faces.push((side < 0 ? [...face].reverse() : face).map((i) => i + from))
    all.tags.push(...shape.tags)
    const opening = skin && ball ? openingOf(skin, ball, side) : null
    let colours = Array.from({ length: ways.length }, (_, i) => shape.colours.slice(i * 3, i * 3 + 3))
    if (opening) colours = shaded(colours, ways.map((way) => { const l = Math.hypot(...way); return way.map((n) => n / l) }), own, opening) // prettier-ignore
    for (const colour of colours) all.colours.push(...colour)
    if (!opening) continue
    const rims = rimsOf(opening, fields.rims, fields, [cb * sa, -sb, cb * ca])
    const first = all.points.length / 3
    for (let i = 0; i < rims.points.length; i += 3) add(rims.points.slice(i, i + 3))
    for (const face of rims.faces) all.faces.push(face.map((i) => i + first))
    all.tags.push(...rims.faces.map(() => ['rims']))
    for (const n of rims.colours) all.colours.push(n)
  }
  return all
}
