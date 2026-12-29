// marks.js: where two looks of one drawing are not the same: a picture of just that, to lie over them, and how much it is.
import { toBlob } from '../~kit/picture.js'
import { Drawing } from '../doc/drawing.js'
import { drawn, sizeFor } from './picture.js'

const LONG = 1024 // dots of the longer side
const FAINT = 28 // of 255: from when on two dots count as others
export const SAME = 0.0006 // of what is drawn: less than that nobody sees

// What came, what went, and what has another colour: the same three on every page, apart for who tells no red from green.
export const COLORS = {
  light: { came: '#1c6fd4', went: '#c64a0c', other: '#cf2b77' },
  dark: { came: '#62adff', went: '#ff9a5c', other: '#ff7db0' },
}
const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))

// marksOf compares two texts, the first as it was and the second as it is: {address, came, went, other}, the last three as
// shares of all that is drawn in either.
export async function marksOf(was, is, scheme) {
  const { width, height } = sizeFor(new Drawing(is), LONG)
  const [a, b] = (await Promise.all([was, is].map((text) => drawn(text, { width, height, scheme })))).map((canvas) => canvas.getContext('2d').getImageData(0, 0, width, height).data)
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const to = canvas.getContext('2d')
  const marks = to.createImageData(width, height)
  const colors = Object.entries(COLORS[scheme]).map(([name, hex]) => ({ name, dots: 0, rgb: rgb(hex) }))
  let all = 0
  for (let i = 0; i < a.length; i += 4) {
    const [before, after] = [a[i + 3], b[i + 3]]
    if (!before && !after) continue
    all++
    let apart = Math.abs(after - before)
    // Where there is more or less of it than before that says it; else its colour may.
    let kind = after > before ? 0 : 1
    if (apart <= FAINT) {
      kind = 2
      apart = 0
      for (let k = 0; k < 3; k++) apart = Math.max(apart, (Math.abs(a[i + k] - b[i + k]) * Math.min(before, after)) / 255)
    }
    if (apart <= FAINT) continue
    const color = colors[kind]
    color.dots++
    marks.data.set(color.rgb, i)
    marks.data[i + 3] = kind === 2 ? Math.min(before, after) : apart
  }
  to.putImageData(marks, 0, 0)
  return { address: URL.createObjectURL(await toBlob(canvas, 'image/png')), ...Object.fromEntries(colors.map(({ name, dots }) => [name, dots / (all || 1)])) }
}
