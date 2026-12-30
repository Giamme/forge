// hues.js: colours to the eye: how far two of them are apart, and how well one can be read on another. shade.js reads them: #fff,
// #ffffff, white and rgb(255 255 255) are one colour here.
import { inSpace, lightOf, oklabOf, shadeOf } from './shade.js'

const known = new Map() // a text -> its numbers

// read gives a colour of CSS as [red, green, blue, how solid], 0 to 255 and 0 to 1, as sRGB comes nearest to it. Null for what is
// none, or one that hangs on something else, such as a token.
export function read(text) {
  if (!known.has(text)) {
    if (known.size > 4000) known.clear()
    const shade = shadeOf(text)
    known.set(text, shade && [...inSpace(shade, 'srgb').parts.map((c) => (c === 'none' ? 0 : Math.min(1, Math.max(0, c)) * 255)), shade.alpha])
  }
  return known.get(text)
}

// ---- how two of them are to the eye

// far is how far two colours are apart: 0 for the same one, 1 from black to white.
export function far(a, b) {
  if (a[3] < 0.004 && b[3] < 0.004) return 0
  const [x, y] = [a, b].map(([red, green, blue]) => oklabOf([red / 255, green / 255, blue / 255]))
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2], a[3] - b[3])
}
export const SAME = 0.004 // apart: two ways to write one colour, rounded
export const NEAR = 0.02 // apart: nobody sees which of the two it is

// over is one colour laid on another.
export function over(top, under) {
  const solid = top[3] + under[3] * (1 - top[3])
  return solid ? [...[0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / solid), solid] : [0, 0, 0, 0]
}
const light = (rgb) => {
  const [r, g, b] = rgb.map((c) => lightOf(c / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
// contrast is how far apart two colours are as WCAG counts it, from 1 to 21.
export function contrast(a, b) {
  const [x, y] = [light(a), light(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
