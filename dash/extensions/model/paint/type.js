// type.js: words set in a typeface, as outlines: for what is pressed on a body, for labels, and for bodies that are words.
// The faces are in vendor/faces.js, as outlines too, so that a word looks the same on every computer.
import { FACES } from '../vendor/faces.js'

// FONTS are the faces by the plain names that they have here, each with what it is for. thin and bold are how far its outlines
// move at the least and the greatest weight, in capitals: what is heavy or has hairlines bears little of it.
export const FONTS = {
  round: { about: 'even lines with round ends, as somebody engraves or plots them' },
  block: { about: 'plain and sturdy: machines, crates, signs', thin: 0.045, bold: 0.04 },
  narrow: { about: 'the same, condensed: data plates, much in little room', thin: 0.04, bold: 0.03 },
  wide: { about: 'wide and thin, each letter about 1.3 times as wide as it is high: instruments, space ships', thin: 0.025, bold: 0.055 },
  mono: { about: 'each letter as wide as the next: serial numbers, displays', thin: 0.03, bold: 0.04 },
  stencil: { about: 'heavy, cut as a spray stencil is', thin: 0.02, bold: 0.012 },
  'old stencil': { about: 'a stencil with serifs: old army and tea crates', thin: 0.006, bold: 0.015 },
  serif: { about: 'of a book: old labels, brass plates, shops', thin: 0.008, bold: 0.025 },
  slab: { about: 'with thick serifs: old machines, posters', thin: 0.025, bold: 0.02 },
  script: { about: 'joined handwriting: names on radios and cars of the fifties', thin: 0.006, bold: 0.02 },
}

export const LINE = 1.6 // from one line to the next, in capitals
const kept = new Map()

// faceOf has a face ready to set words in: its outlines, its letters as [width, [outline, x, y], …], and its pairs.
function faceOf(font) {
  if (kept.has(font)) return kept.get(font)
  const { shapes, letters, pairs, capital, small, space } = FACES[font]
  const nearer = new Map()
  for (const [by, row] of Object.entries(pairs)) {
    const all = [...row]
    for (let i = 0; i + 1 < all.length; i += 2) nearer.set(all[i] + all[i + 1], Number(by))
  }
  const face = { paths: shapes.split('|'), letters, nearer, capital, small, space, drawn: new Map() }
  kept.set(font, face)
  return face
}

// loopsOf are the outlines of a letter as rows of points, in the face's own numbers. near is how far from a curve its
// straight pieces may lie.
function loopsOf(face, letter, near) {
  const key = `${letter} ${near}`
  const before = face.drawn.get(key)
  if (before) return before
  const [width, ...numbers] = face.letters[letter].split(' ').map(Number)
  const loops = []
  for (let i = 0; i < numbers.length; i += 3) loops.push(traced(face.paths[numbers[i]], numbers[i + 1], numbers[i + 2], near))
  const out = { width, loops }
  if (face.drawn.size > 600) face.drawn.clear()
  face.drawn.set(key, out)
  return out
}

// traced follows an outline from where it begins: lines, and curves of one or two pulling points, each from where the last
// one ended.
function traced(path, x, y, near) {
  const out = [[x, y]]
  for (const [, letter, rest] of path.matchAll(/([a-z])([^a-z]*)/g)) {
    const n = rest.match(/-?\d+/g).map(Number)
    if (letter === 'h') out.push([(x += n[0]), y])
    else if (letter === 'v') out.push([x, (y += n[0])])
    else if (letter === 'l') out.push([(x += n[0]), (y += n[1])])
    else {
      const [ax, ay, bx, by, cx, cy] = letter === 'q' ? [(n[0] * 2) / 3, (n[1] * 2) / 3, (n[0] * 2 + n[2]) / 3, (n[1] * 2 + n[3]) / 3, n[2], n[3]] : n
      const bent = Math.max(Math.hypot(bx - 2 * ax, by - 2 * ay), Math.hypot(cx - 2 * bx + ax, cy - 2 * by + ay))
      const parts = Math.min(24, Math.max(1, Math.ceil(Math.sqrt((0.75 * bent) / near))))
      for (let i = 1; i <= parts; i++) {
        const t = i / parts
        const [a, b, c] = [3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3]
        out.push([x + ax * a + bx * b + cx * c, y + ay * a + by * b + cy * c])
      }
      x += cx
      y += cy
    }
  }
  const [last, first] = [out[out.length - 1], out[0]]
  if (Math.abs(last[0] - first[0]) < 0.01 && Math.abs(last[1] - first[1]) < 0.01) out.pop()
  return out
}

// bolder moves outlines out by so much, or in below 0. What runs the other way round, a hole, gets smaller by it.
function bolder(loops, by) {
  if (Math.abs(by) < 1e-6) return loops
  const way = Math.sign(loops.reduce((sum, loop) => sum + area(loop), 0)) || 1
  return loops.map((loop) => {
    const sides = loop.map(([x, y], i) => {
      const [ax, ay] = loop[(i || loop.length) - 1]
      const long = Math.hypot(x - ax, y - ay) || 1
      return [((y - ay) / long) * way, ((ax - x) / long) * way]
    })
    return loop.map(([x, y], i) => {
      const [a, b] = [sides[i], sides[(i + 1) % loop.length]]
      const k = by / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]) // a sharp corner goes out no further than three times as far
      return [x + (a[0] + b[0]) * k, y + (a[1] + b[1]) * k]
    })
  })
}

const area = (loop) => loop.reduce((sum, [x, y], i) => {
  const [ax, ay] = loop[(i || loop.length) - 1]
  return sum + ax * y - x * ay
}, 0) / 2

// letterIn finds who has a letter: the face, or another in its place, the plain one first. What none has is an empty box.
const OTHERS = ['block', 'slab', ...Object.keys(FACES)]
const letterIn = (font, letter) => [font, ...OTHERS].find((one) => Object.hasOwn(FACES[one].letters, letter))

// lacking are the letters of a text that no face has here.
export const lacking = (text, font) => [...new Set(text.normalize('NFC'))].filter((letter) => !/\s/.test(letter) && !letterIn(font, letter))

// typeset sets a text: { loops, width, rows }, in capitals: a capital is 1 tall, and the foot of the last row is at 0.
//   weight   how bold: .4 as the face is, 0 and 1 as thin and as thick as it bears
//   spacing  how much further apart the letters stand, in capitals
//   align    how the rows stand to one another
//   near     how far a straight piece may lie from the curve that it is of, in capitals
export function typeset({ text, font, weight = 0.4, spacing = 0, align = 'center', near = 0.002 }) {
  const face = faceOf(font)
  const { thin, bold } = FONTS[font]
  const by = weight < 0.4 ? -thin * (1 - weight / 0.4) : (bold * (weight - 0.4)) / 0.6
  const more = spacing + Math.max(0, by * 1.3) // bold letters want more room
  const rows = text.replaceAll('\\n', '\n').split('\n').map((words) => {
    const loops = []
    let x = 0
    let before = ''
    for (const letter of words.normalize('NFC')) {
      if (/\s/.test(letter)) {
        x += face.space / face.capital + spacing
        before = ''
        continue
      }
      const name = letterIn(font, letter)
      const own = name ? faceOf(name) : face
      const k = 1 / own.capital
      if (before) x += (face.nearer.get(before + letter) ?? 0) * k
      const { width, loops: outlines } = name ? loopsOf(own, letter, Math.max(0.05, Math.round((near / k) * 20) / 20)) : BOX(own)
      for (const loop of bolder(outlines, by / k)) loops.push(loop.map(([px, py]) => [x + px * k, py * k]))
      x += width * k + more
      before = letter
    }
    return { loops, width: Math.max(0, before ? x - more : x) }
  })
  const width = Math.max(...rows.map((row) => row.width), 0.01)
  const loops = rows.flatMap((row, n) => {
    const left = align === 'left' ? 0 : align === 'right' ? width - row.width : (width - row.width) / 2
    const foot = (rows.length - 1 - n) * LINE
    return row.loops.map((loop) => loop.map(([x, y]) => [x + left, y + foot]))
  })
  return { loops, width, rows: rows.length }
}

// What stands for a letter that nobody has.
const BOX = ({ capital: h }) => ({ width: h * 0.7, loops: [[[h * 0.1, 0], [h * 0.1, h], [h * 0.6, h], [h * 0.6, 0]], [[h * 0.17, h * 0.07], [h * 0.53, h * 0.07], [h * 0.53, h * 0.93], [h * 0.17, h * 0.93]]] })
