// letters.js: words as a picture, in one of the faces (type.js) or in letters of our own: lines with round ends, as a plotter
// has them. Neither needs a font of the computer, so that a text on a body looks the same everywhere.
import { Print } from './fill.js'
import { LINE as LINES, lacking, typeset } from './type.js'

// Each letter is its width and its lines, in a field from 0 at the foot of a capital to 6 at its top, with 4 for the top of
// a small one and -2 for what hangs down. A line is a row of places; a curve goes from a place to the next by "c" with
// two places that pull it.
const L = {
  A: [4.4, '0 0 2.2 6 4.4 0', '.8 2 3.6 2'], B: [4, '0 0 0 6 2.2 6 c 4 6 4 3.2 2.2 3.2 0 3.2', '2.2 3.2 c 4.6 3.2 4.6 0 2.2 0 0 0'], C: [4.4, '4.3 4.9 c 3 6.7 0 6.6 0 3 c 0 -.6 3 -.7 4.3 1.1'],
  D: [4.4, '0 0 0 6 1.6 6 c 5.3 6 5.3 0 1.6 0 0 0'], E: [3.6, '3.6 6 0 6 0 0 3.6 0', '0 3.1 3 3.1'], F: [3.5, '3.5 6 0 6 0 0', '0 3.1 2.9 3.1'], G: [4.6, '4.4 4.9 c 3 6.7 0 6.6 0 3 c 0 -.7 4.6 -.9 4.6 2.8 2.6 2.8'],
  H: [4.2, '0 0 0 6', '4.2 0 4.2 6', '0 3.1 4.2 3.1'], I: [0, '0 0 0 6'], J: [2.8, '2.8 6 2.8 1.8 c 2.8 -.5 .4 -.5 0 1.3'], K: [4, '0 0 0 6', '4 6 0 2.2', '1.4 3.5 4 0'], L: [3.3, '0 6 0 0 3.3 0'],
  M: [5, '0 0 0 6 2.5 1.8 5 6 5 0'], N: [4.2, '0 0 0 6 4.2 0 4.2 6'], O: [4.8, '2.4 6 c -.8 6 -.8 0 2.4 0 c 5.6 0 5.6 6 2.4 6'], P: [4, '0 0 0 6 2.2 6 c 4.6 6 4.6 2.6 2.2 2.6 0 2.6'],
  Q: [4.8, '2.4 6 c -.8 6 -.8 0 2.4 0 c 5.6 0 5.6 6 2.4 6', '3 1.6 4.8 -.4'], R: [4, '0 0 0 6 2.2 6 c 4.6 6 4.6 2.8 2.2 2.8 0 2.8', '2.2 2.8 4 0'], S: [3.8, '3.6 5 c 2.9 6.5 .1 6.3 .1 4.5 c .1 2.6 3.8 3.4 3.8 1.5 c 3.8 -.4 .7 -.5 0 1.1'],
  T: [4.2, '0 6 4.2 6', '2.1 6 2.1 0'], U: [4.2, '0 6 0 2.2 c 0 -.7 4.2 -.7 4.2 2.2 4.2 6'], V: [4.4, '0 6 2.2 0 4.4 6'], W: [6, '0 6 1.5 0 3 5 4.5 0 6 6'], X: [4.2, '0 6 4.2 0', '4.2 6 0 0'], Y: [4.2, '0 6 2.1 3 4.2 6', '2.1 3 2.1 0'],
  Z: [4, '0 6 4 6 0 0 4 0'],
  a: [3.2, '.3 3.4 c 1 4.3 3.2 4.3 3.2 2.6 3.2 0', '3.2 2.3 c 1.6 2.6 0 2.4 0 1.1 c 0 -.4 2.6 -.4 3.2 1.1'], b: [3.3, '0 6 0 0', '0 2 c 0 4.7 3.3 4.7 3.3 2 c 3.3 -.7 0 -.7 0 2'], c: [3, '3 3.3 c 2 4.5 0 4.3 0 2 c 0 -.3 2 -.5 3 .7'],
  d: [3.3, '3.3 6 3.3 0', '3.3 2 c 3.3 4.7 0 4.7 0 2 c 0 -.7 3.3 -.7 3.3 2'], e: [3.3, '0 2.1 3.3 2.1 c 3.3 4.7 0 4.7 0 2 c 0 -.5 2.3 -.5 3.1 .8'], f: [2.1, '2.1 5.9 c .9 6.2 .7 5.4 .7 4.5 .7 0', '0 4 1.9 4'], g: [3.3, '3.3 4 3.3 -.4 c 3.3 -2.6 .8 -2.4 .2 -1.3', '3.3 2 c 3.3 4.7 0 4.7 0 2 c 0 -.7 3.3 -.7 3.3 2'],
  h: [3, '0 6 0 0', '0 2.3 c 0 4.5 3 4.7 3 2.3 3 0'], i: [0, '0 4 0 0', '0 5.7 0 5.7'], j: [.9, '.9 4 .9 -.8 c .9 -2 .4 -2 0 -1.9', '.9 5.7 .9 5.7'], k: [2.9, '0 6 0 0', '2.7 4 0 1.5', '1 2.4 2.9 0'], l: [.8, '0 6 0 1 c 0 .1 .4 0 .8 0'],
  m: [5, '0 4 0 0', '0 2.3 c 0 4.5 2.5 4.7 2.5 2.3 2.5 0', '2.5 2.3 c 2.5 4.5 5 4.7 5 2.3 5 0'], n: [3, '0 4 0 0', '0 2.3 c 0 4.5 3 4.7 3 2.3 3 0'], o: [3.4, '1.7 4 c -.6 4 -.6 0 1.7 0 c 4 0 4 4 1.7 4'], p: [3.3, '0 4 0 -2', '0 2 c 0 4.7 3.3 4.7 3.3 2 c 3.3 -.7 0 -.7 0 2'],
  q: [3.3, '3.3 4 3.3 -2', '3.3 2 c 3.3 4.7 0 4.7 0 2 c 0 -.7 3.3 -.7 3.3 2'], r: [1.8, '0 4 0 0', '0 2.3 c 0 3.6 .8 4.2 1.8 3.9'], s: [2.7, '2.5 3.4 c 1.9 4.4 .1 4.2 .1 3 c .1 1.7 2.7 2.2 2.7 1 c 2.7 -.3 .5 -.3 0 .7'], t: [1.9, '.7 5.4 .7 1.1 c .7 -.1 1.3 -.1 1.9 .1', '0 4 1.8 4'],
  u: [3, '0 4 0 1.7 c 0 -.7 3 -.5 3 1.7', '3 4 3 0'], v: [3, '0 4 1.5 0 3 4'], w: [4.6, '0 4 1.2 0 2.3 3.4 3.4 0 4.6 4'], x: [2.9, '0 4 2.9 0', '2.9 4 0 0'], y: [3, '0 4 1.5 0', '3 4 1.2 -1.4 c .9 -2 .5 -2 0 -1.9'], z: [2.8, '0 4 2.8 4 0 0 2.8 0'],
  0: [3.8, '1.9 6 c -.7 6 -.7 0 1.9 0 c 4.5 0 4.5 6 1.9 6'], 1: [1.7, '0 4.7 1.7 6 1.7 0'], 2: [3.6, '.1 4.7 c .5 6.5 3.5 6.3 3.5 4.4 c 3.5 3 1.4 1.8 0 0 3.6 0'], 3: [3.6, '.2 5.1 c 1 6.5 3.4 6.2 3.4 4.6 c 3.4 3.3 2.2 3.2 1.4 3.2', '1.4 3.2 c 2.4 3.2 3.6 3 3.6 1.6 c 3.6 -.4 .6 -.6 0 1'],
  4: [4, '2.8 0 2.8 6 0 1.7 4 1.7'], 5: [3.6, '3.3 6 .6 6 .3 3.3 c 1.5 4.3 3.6 3.9 3.6 2 c 3.6 -.4 .8 -.7 0 .9'], 6: [3.7, '3.1 6 c 1.2 5.2 0 3.4 0 1.9 c 0 -.6 3.7 -.6 3.7 1.9 c 3.7 4.3 .3 4.3 0 1.9'], 7: [3.6, '0 6 3.6 6 1.3 0'],
  8: [3.7, '1.85 3.3 c -.3 3.3 -.3 6 1.85 6 c 4 6 4 3.3 1.85 3.3 c -.6 3.3 -.6 0 1.85 0 c 4.3 0 4.3 3.3 1.85 3.3'], 9: [3.7, '.6 0 c 2.5 .8 3.7 2.6 3.7 4.1 c 3.7 6.6 0 6.6 0 4.1 c 0 1.7 3.4 1.7 3.7 4.1'],
  '.': [0, '0 0 0 0'], ',': [.5, '.5 0 0 -1.1'], ':': [0, '0 .1 0 .1', '0 3.4 0 3.4'], ';': [.5, '.5 .1 0 -1.1', '.5 3.4 .5 3.4'], '!': [0, '0 6 0 2', '0 0 0 0'], '?': [3.2, '0 4.8 c .4 6.5 3.2 6.3 3.2 4.5 c 3.2 3.2 1.6 3.1 1.6 1.7', '1.6 0 1.6 0'],
  '-': [2.2, '0 2.6 2.2 2.6'], '–': [3.2, '0 2.6 3.2 2.6'], '—': [4.8, '0 2.6 4.8 2.6'], _: [4, '0 -.8 4 -.8'], '+': [3.4, '1.7 4.4 1.7 1', '0 2.7 3.4 2.7'], '=': [3.2, '0 3.5 3.2 3.5', '0 1.8 3.2 1.8'], '/': [2.6, '0 -.4 2.6 6.4'], '\\': [2.6, '0 6.4 2.6 -.4'], '|': [0, '0 -1 0 7'],
  '(': [1.4, '1.4 6.8 c -.4 4.6 -.4 1.2 1.4 -1'], ')': [1.4, '0 6.8 c 1.8 4.6 1.8 1.2 0 -1'], '[': [1.3, '1.3 6.8 0 6.8 0 -.9 1.3 -.9'], ']': [1.3, '0 6.8 1.3 6.8 1.3 -.9 0 -.9'], '<': [2.8, '2.8 4.9 0 2.7 2.8 .5'], '>': [2.8, '0 4.9 2.8 2.7 0 .5'],
  "'": [0, '0 6.2 0 4.7'], '’': [.4, '.4 6.2 0 4.7'], '"': [1.2, '0 6.2 0 4.7', '1.2 6.2 1.2 4.7'], '*': [2.4, '1.2 6 1.2 3.4', '0 5.4 2.4 4', '2.4 5.4 0 4'], '°': [1.6, '.8 6.2 c -.3 6.2 -.3 4.6 .8 4.6 c 1.9 4.6 1.9 6.2 .8 6.2'],
  '#': [4, '1.3 0 1.9 6', '2.7 0 3.3 6', '0 1.9 3.8 1.9', '.4 4.1 4.2 4.1'], '%': [5, '4.2 6 .8 0', '1 6 c -.3 6 -.3 3.5 1 3.5 c 2.3 3.5 2.3 6 1 6', '4 2.5 c 2.7 2.5 2.7 0 4 0 c 5.3 0 5.3 2.5 4 2.5'], '&': [4.8, '4.8 0 1 4.3 c .2 5.4 1 6.1 1.9 6 c 3.4 5.9 3.2 4.2 1.9 3.5 c -.5 2.3 -.4 0 1.7 0 c 3.3 0 4.1 1.3 4.3 2.6'],
  '@': [5.6, '3.9 3.9 c 1.2 5 .8 1.4 2.4 1.4 c 3.8 1.4 3.9 4 3.9 4 3.8 1.9 c 4 1 5.6 1.7 5.6 3.3 c 5.6 7 0 7 0 2.6 c 0 -.9 2.9 -1.2 4.4 -.5'], '€': [4.4, '4.4 5 c 3 6.7 .8 6.4 .8 3 c .8 -.4 3 -.7 4.4 1', '0 3.7 3.2 3.7', '0 2.3 3 2.3'], $: [3.8, '3.6 5 c 2.9 6.5 .1 6.3 .1 4.5 c .1 2.6 3.8 3.4 3.8 1.5 c 3.8 -.4 .7 -.5 0 1.1', '1.9 6.8 1.9 -.8'],
  '·': [0, '0 2.7 0 2.7'], '×': [2.6, '0 4 2.6 1.4', '2.6 4 0 1.4'], ß: [3.4, '0 0 0 4.4 c 0 6.5 3 6.5 3 4.6 c 3 3.6 1.6 3.4 1.6 3.2 c 4.2 3 4 -.3 1.4 0'], ı: [0, '0 4 0 0'],
} // prettier-ignore

// Marks over and under a letter, as NFD has them, each about the middle of it.
const MARKS = { '\u0301': ['-.4 0 .6 1.1'], '\u0300': ['.4 0 -.6 1.1'], '\u0302': ['-1 0 0 1 1 0'], '\u0308': ['-.8 .4 -.8 .4', '.8 .4 .8 .4'], '\u0303': ['-1.1 .2 c -.6 1.1 .5 -.4 1.1 .7'], '\u030a': ['0 1.2 c -.8 1.2 -.8 0 0 0 c .8 0 .8 1.2 0 1.2'], '\u030c': ['-1 1 0 0 1 1'], '\u0327': ['.2 -6.9 c 1.2 -7.2 .4 -8.6 -.6 -8.2'] }

const HIGH = 6 // of a capital
const LINE = 9.6 // from one line to the next
const PIXELS = 96 // that a capital is tall, when nobody says
const WIDEST = 6000 // pixels that a picture is wide or tall at most
const WHITE = [255, 255, 255]

// linesOf reads the lines of a letter as rows of short straight ones.
function linesOf(text) {
  const words = text.split(' ')
  const out = []
  let last = null
  for (let i = 0; i < words.length; ) {
    if (words[i] !== 'c') {
      out.push((last = [Number(words[i]), Number(words[i + 1])]))
      i += 2
      continue
    }
    const [a, b, c, d, x, y] = words.slice(i + 1, i + 7).map(Number)
    const [px, py] = last
    for (let n = 1; n <= 10; n++) {
      const t = n / 10
      const s = 1 - t
      out.push([s * s * s * px + 3 * s * s * t * a + 3 * s * t * t * c + t * t * t * x, s * s * s * py + 3 * s * s * t * b + 3 * s * t * t * d + t * t * t * y])
    }
    last = [x, y]
    i += 7
  }
  return out
}

const kept = new Map()

// without are the letters of a text that a font has not, nor any that could stand in for it.
export const without = (text, font = 'block') => (font === 'round' ? [...new Set(text.normalize('NFD'))].filter((letter) => !/\s/.test(letter) && !MARKS[letter] && !L[letter] && !L[letter.toUpperCase()]) : lacking(text, font))

// letteredBy gives a text as a picture { width, height, data, em, inner }: white, and as solid as it is written. em is how many
// of its pixels a capital is tall: as many as are asked for, as long as the picture is not too large.
export function letteredBy({ text, font = 'block', weight = 0.4, spacing = 0, align = 'center' }, asked = PIXELS) {
  const key = JSON.stringify([text, font, weight, spacing, align, asked])
  if (kept.has(key)) return kept.get(key)
  const out = font === 'round' ? plotted({ text, weight, spacing, align }, asked) : printed({ text, font, weight, spacing, align }, asked)
  if (kept.size > 40) kept.clear()
  kept.set(key, out)
  return out
}

const fitting = (em, wide, high) => Math.min(em, WIDEST / wide, WIDEST / high)

// printed sets a text in one of the faces.
function printed(words, asked) {
  const { loops, width: wide, rows } = typeset({ ...words, near: 0.1 / asked })
  const tall = 1 + (rows - 1) * LINES
  // The letters stand in its middle, with room about them for what reaches out of their row.
  const [out, over] = [0, 1].map((k) => {
    const most = [wide, tall][k]
    return loops.reduce((far, loop) => loop.reduce((n, p) => Math.max(n, -p[k], p[k] - most), far), 0) + 0.06
  })
  const em = fitting(asked, wide + out * 2, tall + over * 2)
  const [width, height] = [Math.ceil((wide + out * 2) * em), Math.ceil((tall + over * 2) * em)]
  const { data } = new Print(width, height).fill(loops.map((loop) => loop.map(([x, y]) => [(x + out) * em, (y + over) * em])), WHITE)
  return { width, height, data, em, inner: [(wide * em) / width, (tall * em) / height] }
}

// plotted draws a text in our own letters.
function plotted({ text, weight, spacing, align }, asked) {
  const thick = 0.35 + weight * 1.35 // how wide a line is
  const gap = 1.1 + thick + spacing * HIGH
  const rows = text.replaceAll('\\n', '\n').split('\n').map((row) => {
    const lines = []
    let x = 0
    for (const letter of row.normalize('NFD')) {
      if (letter === ' ') {
        x += 2.6
        continue
      }
      if (MARKS[letter]) {
        const at = lines.at(-1)
        if (at) for (const mark of MARKS[letter]) lines.push({ ...at, points: linesOf(mark).map(([px, py]) => [px + at.middle, py + at.tall + 0.9 + thick / 2]) })
        continue
      }
      const [width, ...strokes] = L[letter] ?? L[letter.toUpperCase()] ?? [3, '0 0 0 5.6 3 5.6 3 0 0 0']
      const tall = /[acegmnopqrsuvwxyz]/.test(letter) ? 4 : HIGH
      for (const stroke of strokes) lines.push({ points: linesOf(stroke).map(([px, py]) => [px + x, py]), middle: x + width / 2, tall })
      x += width + gap
    }
    return { lines, width: Math.max(0, x - gap) }
  })
  const wide = Math.max(...rows.map(({ width }) => width), 0.1)
  const edge = thick / 2 + 0.3
  const k = fitting(asked, (wide + edge * 2) / HIGH, (HIGH + 4.2 + LINE * (rows.length - 1) + edge * 2) / HIGH) / HIGH
  const [width, height] = [Math.ceil((wide + edge * 2) * k), Math.ceil((HIGH + 4.2 + LINE * (rows.length - 1) + edge * 2) * k)]
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255
  rows.forEach((row, n) => {
    const left = edge + (align === 'left' ? 0 : align === 'right' ? wide - row.width : (wide - row.width) / 2)
    const foot = edge + 2.1 + LINE * (rows.length - 1 - n)
    for (const { points } of row.lines) {
      points.slice(points.length > 1 ? 1 : 0).forEach(([x, y], i) => {
        const [px, py] = points[i]
        drawn(data, width, height, (px + left) * k, (py + foot) * k, (x + left) * k, (y + foot) * k, (thick / 2) * k)
      })
    }
  })
  // inner is how much of the picture the letters take up: the rest is room for accents, and a margin.
  return { width, height, data, em: k * HIGH, inner: [((wide + thick) * k) / width, ((HIGH + thick + LINE * (rows.length - 1)) * k) / height] }
}

// drawn draws a line with round ends, y going up while the rows of the picture go down.
function drawn(data, width, height, ax, ay, bx, by, r) {
  const [dx, dy] = [bx - ax, by - ay]
  const square = dx * dx + dy * dy
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), Math.min(height - 1, Math.ceil(Math.max(ay, by) + r + 1))]
  const [x0, x1] = [Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), Math.min(width - 1, Math.ceil(Math.max(ax, bx) + r + 1))]
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
      const t = square ? Math.min(1, Math.max(0, (px * dx + py * dy) / square)) : 0
      const solid = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(px - dx * t, py - dy * t))) * 255
      const at = ((height - 1 - y) * width + x) * 4 + 3
      if (solid > data[at]) data[at] = solid
    }
  }
}
