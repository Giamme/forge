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

// panel is a lamp with a flat front, as in a photographer's studio: where it hangs, how wide and high it is, how
// bright, and its colour.
function panel(at, wide, high, power, colour = [1, 1, 1]) {
  const z = unit(at)
  const x = unit(Math.abs(z[1]) > 0.98 ? [1, 0, 0] : [z[2], 0, -z[0]])
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
  return (d) => {
    const far = dot(d, z)
    if (far <= 0.05) return null
    const [u, v] = [Math.abs(dot(d, x) / far) / wide, Math.abs(dot(d, y) / far) / high]
    const inside = (1 - smooth(0.82, 1, u)) * (1 - smooth(0.82, 1, v))
    return inside > 0 ? colour.map((n) => n * power * inside) : null
  }
}

const lit = (ground, panels) => (d) => {
  const out = ground(d)
  for (const one of panels) {
    const more = one(d)
    if (more) for (let k = 0; k < 3; k++) out[k] += more[k]
  }
  return out
}

// rise goes from one colour to the next as a direction goes up: stops are [height from -1 to 1, colour].
const rise = (...stops) => (d) => {
  const up = d[1]
  if (up <= stops[0][0]) return stops[0][1].slice()
  for (let i = 1; i < stops.length; i++) if (up <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], smooth(stops[i - 1][0], stops[i][0], up))
  return stops[stops.length - 1][1].slice()
}

export const SKIES = {
  studio: {
    label: 'Studio',
    at: lit(rise([-1, [0.2, 0.2, 0.21]], [-0.12, [0.36, 0.36, 0.37]], [0.35, [0.4, 0.4, 0.42]], [1, [0.36, 0.36, 0.38]]), [
      panel([0.1, 1, 0.12], 0.75, 0.75, 1.05),
      panel([-1, 0.35, 0.55], 0.28, 0.85, 2.4),
      panel([1, 0.3, 0.2], 0.2, 0.8, 1.9),
      panel([0.25, 0.25, -1], 0.7, 0.3, 1),
    ]),
    behind: rise([-1, [0.3, 0.31, 0.33]], [-0.35, [0.42, 0.43, 0.45]], [0.1, [0.6, 0.61, 0.63]], [1, [0.72, 0.73, 0.75]]),
    key: { from: [-0.62, 1.05, 0.78], power: 1.45, colour: [1, 0.985, 0.96], soft: 0.13 },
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

export const WIDE = 256
export const HIGH = 128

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

// lampsOf spreads a sky's light over so many far lamps, more of them where it is brighter: [{ from, colour }], whose
// mean gives what the sky gives. They come in an order in which any first few are spread well.
export function lampsOf(sky, count) {
  const [wide, high] = [64, 32]
  const cells = []
  let total = 0
  for (let row = 0; row < high; row++) {
    const [low, top] = [Math.sin((row / high - 0.5) * Math.PI), Math.sin(((row + 1) / high - 0.5) * Math.PI)]
    const room = ((top - low) * 2 * Math.PI) / wide
    for (let i = 0; i < wide; i++) {
      const a = ((i + 0.5) / wide - 0.5) * 2 * Math.PI
      const up = (low + top) / 2
      const flat = Math.sqrt(1 - up * up)
      const colour = sky.at([Math.cos(a) * flat, up, Math.sin(a) * flat])
      const weight = Math.max(...colour) * room
      total += weight
      cells.push({ row, i, colour, till: total })
    }
  }
  if (!total) return []
  const golden = 0.6180339887498949
  return Array.from({ length: count }, (_, n) => {
    const part = ((n + 0.5) * golden) % 1
    const at = part * total
    let [a, b] = [0, cells.length - 1]
    while (a < b) {
      const middle = (a + b) >> 1
      if (cells[middle].till < at) a = middle + 1
      else b = middle
    }
    const { row, i, colour } = cells[a]
    const [u, v] = [(n * 0.7548776662466927 + 0.5) % 1, (n * 0.5698402909980532 + 0.5) % 1]
    const turn = ((i + u) / wide - 0.5) * 2 * Math.PI
    const [low, top] = [Math.sin((row / high - 0.5) * Math.PI), Math.sin(((row + 1) / high - 0.5) * Math.PI)]
    const up = low + (top - low) * v
    const flat = Math.sqrt(1 - up * up)
    const bright = Math.max(...colour)
    return { from: [Math.cos(turn) * flat, up, Math.sin(turn) * flat], colour: colour.map((n1) => (n1 / bright) * total) }
  })
}
