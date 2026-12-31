// adjust.js: a layer that brings no paint, but changes what lies beneath it: darker, more contrast, another hue, or its light and
// dark as colours of their own. What it says of a number it does to each of a colour's three, and with `only` to how rough,
// how much metal, how high or how solid it is.
import { step } from './noise.js'

const part = (of, about) => ({ kind: 'part', of, about })
const FINE = 1024 // steps from dark to light

export const ADJUST = {
  label: 'Adjust',
  about: 'changes what lies beneath: levels, a curve, hue, saturation, its light and dark in colours of your own. It is about the colour, or about what only names: { "kind": "adjust", "only": ["roughness"], "darkest": 0.4 }',
  filter: true,
  fields: {
    black: part(0, 'what is as dark as this becomes black'),
    white: part(1, 'what is as light as this becomes white'),
    middle: { kind: 'part', of: 0.5, min: 0.01, about: 'what becomes half light: less makes all lighter, more darker' },
    darkest: part(0, 'how dark it is at the most then'),
    lightest: part(1, 'how light it is at the most then'),
    curve: { kind: 'profile', of: null, about: 'a line from dark to light by its places, [[0, 0], [0.3, 0.15], [0.7, 0.85], [1, 1]] for more contrast' },
    invert: { kind: 'flag', of: false, about: 'light becomes dark, rough smooth' },
    hue: { kind: 'angle', of: 0, min: -360, max: 360, about: 'turns its colours round the wheel: 120 has red be green' },
    saturation: { kind: 'factor', of: 1, max: 4, about: '0 is grey, 1 as it is, 2 much more colourful' },
    lightness: { kind: 'offset', of: 0, min: -1, max: 1, about: 'towards white, or below 0 towards black' },
    gradient: { kind: 'ramp', of: null, about: 'colours for its dark to its light, in place of its own: ["#1b0f0a", "#b3261e", "#ffd45a"]' },
  },
  without: ['color', 'color2', 'roughness', 'roughness2', 'metalness', 'height', 'levels', 'glow', 'alpha', 'seed', 'turn', 'warp', 'blend'],
  base: {},
  high: () => 0,
}

// adjusted gives what a layer makes of a state at a spot, by itself: change(state, i, w, bit), w being how much of it there is.
export function adjusted(layer) {
  const { hue, saturation, lightness, gradient } = layer
  const level = levelsOf(layer)
  const ramp = gradient && rampOf(gradient)
  const works = new Set(layer.only ?? ['color'])
  const colours = hue || saturation !== 1 || lightness || ramp ? (three) => {
    if (ramp) return ramp(lightOf(three), three)
    if (hue) turned(three, hue)
    if (saturation !== 1) {
      const grey = lightOf(three)
      for (let k = 0; k < 3; k++) three[k] = clamp(grey + (three[k] - grey) * saturation)
    }
    if (lightness) for (let k = 0; k < 3; k++) three[k] += ((lightness > 0 ? 1 : 0) - three[k]) * Math.abs(lightness)
  } : null
  const three = [0, 0, 0]
  const colour = (state, keys, i, w) => {
    for (let k = 0; k < 3; k++) three[k] = level(state[keys[k]][i])
    colours?.(three)
    for (let k = 0; k < 3; k++) state[keys[k]][i] += (three[k] - state[keys[k]][i]) * w
  }
  const number = (list, i, w) => void (list[i] += (level(list[i]) - list[i]) * w)
  return (state, i, w, { low, high }) => {
    if (works.has('color')) colour(state, ['r', 'g', 'b'], i, w)
    if (works.has('glow')) colour(state, ['er', 'eg', 'eb'], i, w)
    if (works.has('roughness')) number(state.rough, i, w)
    if (works.has('metalness')) number(state.metal, i, w)
    if (works.has('alpha')) number(state.a, i, w)
    // Heights go from the lowest to the highest that lies beneath.
    if (works.has('height') && high > low) state.high[i] += (low + level((state.high[i] - low) / (high - low)) * (high - low) - state.high[i]) * w
  }
}

const clamp = (n) => (n < 0 ? 0 : n > 1 ? 1 : n)
const lightOf = (three) => 0.2126 * three[0] + 0.7152 * three[1] + 0.0722 * three[2]

// levelsOf is what becomes of one number, read off a list that was reckoned once.
function levelsOf({ black, white, middle, darkest, lightest, curve, invert }) {
  const power = Math.log(0.5) / Math.log(Math.min(0.99, middle))
  const bent = curve && curveOf(curve)
  const list = Float32Array.from({ length: FINE + 1 }, (_, i) => {
    let v = white > black ? clamp((i / FINE - black) / (white - black)) : i / FINE >= black ? 1 : 0
    if (middle !== 0.5) v **= power
    if (bent) v = clamp(bent(v))
    if (invert) v = 1 - v
    return darkest + v * (lightest - darkest)
  })
  return (n) => {
    const at = clamp(n) * FINE
    const i = Math.min(FINE - 1, at | 0)
    return list[i] + (list[i + 1] - list[i]) * (at - i)
  }
}

// curveOf is a smooth line through some places that never turns back between two of them (Fritsch and Carlson).
export function curveOf(places) {
  const own = places.toSorted((a, b) => a[0] - b[0]).filter(([x], i, all) => !i || x > all[i - 1][0])
  if (own.length < 2) return () => own[0][1]
  const slopes = own.slice(1).map(([x, y], i) => (y - own[i][1]) / (x - own[i][0]))
  const lean = own.map((_, i) => {
    const [a, b] = [slopes[i - 1] ?? slopes[0], slopes[i] ?? slopes.at(-1)]
    return a * b <= 0 ? 0 : (3 * (own[Math.min(i + 1, own.length - 1)][0] - own[Math.max(i - 1, 0)][0])) / ((3 * (own[Math.min(i + 1, own.length - 1)][0] - own[Math.max(i - 1, 0)][0])) * 0.5 * (1 / a + 1 / b))
  })
  return (x) => {
    if (x <= own[0][0]) return own[0][1]
    if (x >= own.at(-1)[0]) return own.at(-1)[1]
    const i = own.findIndex(([at], n) => n && x <= at) - 1
    const [[x0, y0], [x1, y1]] = [own[i], own[i + 1]]
    const long = x1 - x0
    const t = (x - x0) / long
    return y0 * (1 + 2 * t) * (1 - t) ** 2 + lean[i] * long * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) + lean[i + 1] * long * t * t * (t - 1)
  }
}

// rampOf writes the colour of a light into three numbers.
function rampOf(gradient) {
  const all = gradient.map(([at, colour]) => [at, [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)])
  return (light, three) => {
    let i = 0
    while (i < all.length - 2 && light > all[i + 1][0]) i++
    const [[from, a], [to, b]] = [all[i], all[i + 1]]
    const t = to > from ? clamp((light - from) / (to - from)) : step(from, from + 1e-6, light)
    for (let k = 0; k < 3; k++) three[k] = a[k] + (b[k] - a[k]) * t
  }
}

// turned has a colour go round the wheel, as light and as colourful as it was.
function turned(three, degrees) {
  const [r, g, b] = three
  const most = Math.max(r, g, b)
  const least = Math.min(r, g, b)
  const span = most - least
  if (!span) return
  let at = (most === r ? ((g - b) / span) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4) * 60 + degrees
  at = (((at % 360) + 360) % 360) / 60
  const mid = span * (1 - Math.abs((at % 2) - 1))
  const [x, y, z] = at < 1 ? [span, mid, 0] : at < 2 ? [mid, span, 0] : at < 3 ? [0, span, mid] : at < 4 ? [0, mid, span] : at < 5 ? [mid, 0, span] : [span, 0, mid]
  three[0] = x + least
  three[1] = y + least
  three[2] = z + least
}
