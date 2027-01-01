// skies.js: the light all around a scene. A sky is a function: the light that comes from a direction, as three
// numbers; and a key, the one light that throws the clear shadow. The same function makes what shines in things, and
// the many faint lights that make soft shadows (see painter.js). behind is what is seen of it behind a scene: that is
// looked down on, where a real sky has only dark ground.

const mix = (a, b, t) => a.map((n, k) => n + (b[k] - n) * t)
const smooth = (low, high, x) => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)))
  return t * t * (3 - 2 * t)
}
const unit = (v) => {
  const size = Math.hypot(...v)
  return v.map((n) => n / size)
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// way is where a lamp hangs, as a photographer says it: so many degrees round from the front, to the right, and so many up.
export const way = (round, up) => {
  const [a, b] = [(round * Math.PI) / 180, (up * Math.PI) / 180]
  return [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)]
}

// panel is a lamp with a flat front, as in a photographer's studio: where it hangs, how wide and high it is, how
// bright, and its colour. sharp is from where on it fades towards its edge.
export function panel(at, wide, high, power, colour = [1, 1, 1], sharp = 0.82) {
  const z = unit(at)
  const x = unit(Math.abs(z[1]) > 0.98 ? [1, 0, 0] : [z[2], 0, -z[0]])
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
  return (d) => {
    const far = dot(d, z)
    if (far <= 0.05) return null
    const [u, v] = [Math.abs(dot(d, x) / far) / wide, Math.abs(dot(d, y) / far) / high]
    const inside = (1 - smooth(sharp, 1, u)) * (1 - smooth(sharp, 1, v))
    return inside > 0 ? colour.map((n) => n * power * inside) : null
  }
}

export const lit = (ground, panels) => (d) => {
  const out = ground(d)
  for (const one of panels) {
    const more = one(d)
    if (more) for (let k = 0; k < 3; k++) out[k] += more[k]
  }
  return out
}

// rise goes from one colour to the next as a direction goes up: stops are [height from -1 to 1, colour].
export const rise = (...stops) => (d) => {
  const up = d[1]
  if (up <= stops[0][0]) return stops[0][1].slice()
  for (let i = 1; i < stops.length; i++) if (up <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], smooth(stops[i - 1][0], stops[i][0], up))
  return stops[stops.length - 1][1].slice()
}

// dimmed is a sky whose key is one of its own panels: { at, lamp, key }. at has the panel in it, for what shines; lamp has
// not, since its light comes from the key. glints are small ones that are only mirrored, and light nothing.
export function dimmed(ground, { at, wide, high, power, colour }, others, glints = []) {
  const own = panel(at, wide, high, power, colour)
  const face = 4 * Math.asin((wide * high * 0.83) / Math.sqrt((1 + wide * wide * 0.83) * (1 + high * high * 0.83))) // of all that is round it, in sr
  return {
    at: lit(ground, [own, ...others, ...glints]),
    lamp: lit(ground, others),
    key: { from: at, power: power * face, colour, soft: 0.91 * Math.sqrt((4 * wide * high) / Math.PI), shines: true },
  }
}

export const SKIES = {
  studio: {
    label: 'Studio',
    at: lit(rise([-1, [0.12, 0.12, 0.124]], [-0.12, [0.19, 0.19, 0.196]], [0.35, [0.2, 0.2, 0.208]], [1, [0.18, 0.18, 0.19]]), [
      panel([0.1, 1, 0.12], 0.7, 0.7, 1.1),
      panel([-1, 0.35, 0.55], 0.28, 0.85, 2.3),
      panel([1, 0.3, 0.2], 0.12, 0.8, 1.8),
      panel([0.25, 0.25, -1], 0.7, 0.3, 1.2),
    ]),
    behind: rise([-1, [0.3, 0.31, 0.33]], [-0.35, [0.42, 0.43, 0.45]], [0.1, [0.6, 0.61, 0.63]], [1, [0.72, 0.73, 0.75]]),
    key: { from: [-0.62, 1.05, 0.78], power: 2.4, colour: [1, 0.985, 0.96], soft: 0.13 },
  },
  // A studio with its walls painted dark: what is seen of a thing is what its lamps give it. Large soft ones, as for the picture
  // of a product: the key high up on the left, from which a top is bright, a front is half as bright and a side stays dark; one
  // behind, as wide as the wall, that lies on tops as a sheen; two narrow ones behind at the sides, which draw the edges; a narrow one on the
  // right, for what shines to have more than one light in it; and a small one beside the camera, which is the glint in an eye. The
  // key is one of the panels: what shines has it as it hangs there, and what it throws a shadow of comes from all over its face.
  dark: {
    label: 'Dark',
    ...dimmed(
      rise([-1, [0.1, 0.1, 0.098]], [-0.25, [0.1, 0.1, 0.098]], [-0.02, [0.045, 0.045, 0.044]], [0.06, [0.016, 0.016, 0.018]], [1, [0.02, 0.02, 0.022]]),
      { at: way(-50, 50), wide: 0.3, high: 0.3, power: 16.5, colour: [1, 0.985, 0.955] },
      [
        panel(way(180, 40), 1.1, 0.42, 1.25, [0.97, 0.985, 1], 0.35),
        panel(way(122, 20), 0.085, 0.75, 4.4, [0.93, 0.965, 1]),
        panel(way(-122, 20), 0.085, 0.75, 6.5, [0.95, 0.975, 1]),
        panel(way(35, 24), 1.1, 0.8, 0.2, [1, 0.99, 0.97], 0),
      ],
      [panel(way(62, 30), 0.1, 0.55, 1.5, [0.97, 0.985, 1]), panel(way(-14, 16), 0.1, 0.1, 6.5, [1, 0.995, 0.98])],
    ),
    behind: rise([-1, [0.02, 0.02, 0.0197]], [-0.02, [0.034, 0.034, 0.0335]], [0.12, [0.029, 0.029, 0.0285]], [0.6, [0.015, 0.015, 0.015]], [1, [0.01, 0.01, 0.01]]),
    walks: true, // round a thing with the eye, in pictures
    film: 1,
  },
  soft: {
    label: 'Soft',
    at: rise([-1, [0.5, 0.5, 0.5]], [0, [0.78, 0.78, 0.79]], [1, [1.12, 1.12, 1.13]]),
    key: { from: [-0.4, 1.2, 0.6], power: 0.9, colour: [1, 1, 1], soft: 0.32 },
  },
  day: {
    label: 'Day',
    at: rise([-1, [0.22, 0.21, 0.19]], [-0.03, [0.34, 0.33, 0.3]], [0.03, [0.92, 0.97, 1.02]], [0.35, [0.56, 0.74, 1.02]], [1, [0.3, 0.5, 0.92]]),
    behind: rise([-1, [0.2, 0.42, 0.66]], [-0.5, [0.34, 0.58, 0.8]], [-0.02, [0.74, 0.88, 0.96]], [0.06, [0.8, 0.91, 0.98]], [0.4, [0.44, 0.68, 0.98]], [1, [0.24, 0.46, 0.88]]),
    key: { from: [0.55, 1.1, 0.62], power: 3.3, colour: [1, 0.95, 0.86], soft: 0.02 },
    sky: true,
  },
  sunset: {
    label: 'Sunset',
    at: lit(rise([-1, [0.13, 0.1, 0.11]], [-0.03, [0.24, 0.16, 0.15]], [0.02, [1.05, 0.56, 0.32]], [0.22, [0.72, 0.42, 0.44]], [0.6, [0.3, 0.27, 0.46]], [1, [0.15, 0.17, 0.36]]), [panel([-1, 0.1, 0.35], 0.35, 0.12, 2.4, [1, 0.55, 0.25])]),
    behind: rise([-1, [0.15, 0.09, 0.17]], [-0.5, [0.36, 0.19, 0.25]], [-0.04, [0.95, 0.5, 0.34]], [0.05, [1, 0.58, 0.36]], [0.3, [0.62, 0.38, 0.44]], [1, [0.15, 0.17, 0.38]]),
    key: { from: [-1, 0.36, 0.42], power: 3, colour: [1, 0.62, 0.34], soft: 0.05 },
    sky: true,
  },
  night: {
    label: 'Night',
    at: rise([-1, [0.012, 0.014, 0.022]], [0, [0.045, 0.06, 0.105]], [0.4, [0.028, 0.042, 0.09]], [1, [0.014, 0.022, 0.055]]),
    key: { from: [0.5, 1, -0.35], power: 0.42, colour: [0.62, 0.76, 1], soft: 0.04 },
    sky: true,
  },
  none: { label: 'None', at: () => [0, 0, 0], key: null },
}

export const WIDE = 512
export const HIGH = 256

// pictureOf is a sky as the pixels of a map of the world: rows from below to above, four numbers each.
export function pictureOf(at) {
  const out = new Float32Array(WIDE * HIGH * 4)
  for (let row = 0; row < HIGH; row++) {
    const up = Math.sin(((row + 0.5) / HIGH - 0.5) * Math.PI)
    const flat = Math.sqrt(1 - up * up)
    for (let i = 0; i < WIDE; i++) {
      const a = ((i + 0.5) / WIDE - 0.5) * 2 * Math.PI
      out.set([...at([Math.cos(a) * flat, up, Math.sin(a) * flat]), 1], (row * WIDE + i) * 4)
    }
  }
  return out
}

// along says how far along a line that goes through all places of a square, and never leaves one for another far away, a place
// lies (Hilbert's).
function along(x, y, side) {
  let at = 0
  for (let s = side >> 1; s > 0; s >>= 1) {
    const [a, b] = [x & s ? 1 : 0, y & s ? 1 : 0]
    at += s * s * ((3 * a) ^ b)
    if (b) continue
    if (a) [x, y] = [side - 1 - x, side - 1 - y]
    ;[x, y] = [y, x]
  }
  return at
}

// inTurn is so many numbers from 0 on, in an order in which any first few of them are spread well over all.
function inTurn(count) {
  const bits = Math.ceil(Math.log2(Math.max(count, 2)))
  const turned = (n) => Array.from({ length: bits }, (_, i) => ((n >> i) & 1) << (bits - 1 - i)).reduce((sum, bit) => sum + bit, 0)
  return Array.from({ length: 2 ** bits }, (_, n) => turned(n)).filter((n) => n < count)
}

// Walls that look every way: what they get of some lamps says how well these stand for the whole sky.
const WALLS = Array.from({ length: 26 }, (_, i) => {
  const up = 1 - (2 * (i + 0.5)) / 26
  const flat = Math.sqrt(1 - up * up)
  return [Math.cos(i * 2.39996) * flat, up, Math.sin(i * 2.39996) * flat]
})
const onWalls = (list) => WALLS.map((wall) => list.reduce((sum, { from, bright }) => sum + Math.max(dot(from, wall), 0) * bright, 0))

// What a sky gives, cell by cell, in the order in which near ones are near: { order, till, total, whole }. The cells are so small
// that the narrow lamps of a studio are not missed or counted twice. It is made once for each sky.
const [ACROSS, UP] = [256, 128]
const cells = new WeakMap()
const sines = (row) => [Math.sin((row / UP - 0.5) * Math.PI), Math.sin(((row + 1) / UP - 0.5) * Math.PI)]
const towards = (turn, up) => {
  const flat = Math.sqrt(1 - up * up)
  return [Math.cos(turn) * flat, up, Math.sin(turn) * flat]
}
const inCell = (row, i, u = 0.5, v = 0.5) => {
  const [low, top] = sines(row)
  return towards(((i + u) / ACROSS - 0.5) * 2 * Math.PI, low + (top - low) * v)
}
const ofLamps = (sky) => sky.lamp ?? sky.at
function cellsOf(sky) {
  if (cells.has(sky)) return cells.get(sky)
  const order = new Uint16Array(ACROSS * UP)
  const weights = new Float64Array(ACROSS * UP)
  const all = []
  for (let row = 0; row < UP; row++) {
    const [low, top] = sines(row)
    const room = ((top - low) * 2 * Math.PI) / ACROSS
    for (let i = 0; i < ACROSS; i++) {
      const from = inCell(row, i)
      const bright = Math.max(...ofLamps(sky)(from)) * room
      const far = along(i, row, ACROSS)
      const at = far < order.length / 2 ? far : far - order.length // the other half of the square has no sky: the line goes round the world there
      order[at] = row * ACROSS + i
      weights[at] = bright
      all.push({ from, bright })
    }
  }
  let total = 0
  const till = weights.map((n) => (total += n))
  const made = { order, till, total, whole: total ? onWalls(all) : [] }
  cells.set(sky, made)
  return made
}

// lampsOf spreads a sky's light over so many far lamps, more of them where it is brighter: [{ from, colour, at }], whose
// mean gives what the sky gives. They are taken at even steps from all its places in a row, in which near ones are near on the
// sky too, and come in an order in which any first few are spread well: at is which one in the row it is. Of some places to begin
// at the best is taken.
export function lampsOf(sky, count) {
  const { order, till, total, whole } = cellsOf(sky)
  if (!total) return []
  const turns = inTurn(count)
  const begun = (start) => turns.map((step, n) => {
    const at = ((step + start) / count) * total
    let [a, b] = [0, till.length - 1]
    while (a < b) {
      const middle = (a + b) >> 1
      if (till[middle] < at) a = middle + 1
      else b = middle
    }
    const [row, i] = [Math.floor(order[a] / ACROSS), order[a] % ACROSS]
    const colour = ofLamps(sky)(inCell(row, i))
    const bright = Math.max(...colour)
    return { from: inCell(row, i, (n * 0.7548776662466927 + start) % 1, (n * 0.5698402909980532 + 0.5) % 1), colour: colour.map((n1) => (n1 / bright) * total), at: step, bright: total / count }
  })
  let best = [Infinity, null]
  for (let i = 0; i < 16; i++) {
    const lamps = begun((i + 0.5) / 16)
    const off = onWalls(lamps).reduce((sum, got, k) => sum + (got / (whole[k] || 1) - 1) ** 2, 0)
    if (off < best[0]) best = [off, lamps]
  }
  return best[1].map(({ from, colour, at }) => ({ from, colour, at }))
}
