// label.js: labels, data plates and signs, set from rows: words, small print, barcodes, signs, lines, stripes. Whoever writes
// one says what is on it, and not where: the rows lie one below the other, and words that are too long for theirs get smaller.
import { barsOf, squareOf } from './codes.js'
import { EMBLEMS, FRAMES } from './emblems.js'
import { Print } from './fill.js'
import { LINE, typeset } from './type.js'

const MARGIN = 0.045 // all is in parts of the label's width
const GAP = 0.032
const HAZARD = '#f2b61a'
const HIGH = { text: 0.055, code: 0.13, square: 0.3, signs: 0.2, stripes: 0.09 }
export const WHATS = ['text', 'code', 'square', 'signs', 'line', 'stripes'] // what a row can be

const three = (colour) => (Array.isArray(colour) ? colour : [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)))
const bright = (colour) => three(colour).reduce((sum, n, i) => sum + (n / 255) ** 2.2 * [0.21, 0.72, 0.07][i], 0)
const upon = (colour) => (bright(colour) > 0.22 ? '#171717' : '#f6f4ee') // what is read on it
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] // prettier-ignore

function rounded(x0, y0, x1, y1, r) {
  const most = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2)
  if (most < 1e-6) return box(x0, y0, x1, y1)
  return [[x1 - most, y1 - most, 0], [x0 + most, y1 - most, 90], [x0 + most, y0 + most, 180], [x1 - most, y0 + most, 270]].flatMap(([x, y, from]) => Array.from({ length: 9 }, (_, i) => {
    const a = ((from + i * 11.25) * Math.PI) / 180
    return [x + most * Math.cos(a), y + most * Math.sin(a)]
  })) // prettier-ignore
}

// Sheet is a print that takes places in parts of the label's width, from its upper left corner down.
class Sheet {
  constructor(print, scale) {
    Object.assign(this, { print, scale })
  }

  fill(loops, colour) {
    const { print, scale } = this
    print.fill(loops.map((loop) => loop.map(([x, y]) => [x * scale, print.height - y * scale])), colour && three(colour))
  }
}

const cellsOf = (row) => row.text.replaceAll('\\n', '\n').split('\n').map((line) => line.split(/ *\| */))

// set puts one row on the sheet between x0 and x1 with its upper side at y; without a sheet it only tells how tall it is.
function set(row, sheet, x0, x1, y, look) {
  const { ink, paper } = look
  const room = x1 - x0
  const font = row.font ?? look.font
  const align = row.align ?? 'left'
  const high = (row.high ?? HIGH[row.what]) * look.scale
  const from = (wide) => (align === 'left' ? x0 : align === 'right' ? x1 - wide : x0 + (room - wide) / 2)
  if (row.what === 'text') {
    // Each line has its columns, all as wide as one another, and all of it is so tall that the longest fits.
    const lines = cellsOf(row)
    const columns = Math.max(...lines.map((line) => line.length))
    const gutter = columns > 1 ? high * 0.5 : 0
    const each = (room - gutter * (columns - 1)) / columns
    const typed = lines.map((line) => line.map((text) => typeset({ text, font, weight: row.weight, spacing: row.spacing, align: 'left', near: 0.004 })))
    const capital = Math.min(high, ...typed.flat().map(({ width }) => each / width))
    if (sheet) {
      typed.forEach((line, n) => line.forEach(({ loops, width }, c) => {
        const wide = width * capital
        const left = x0 + c * (each + gutter) + (align === 'left' ? 0 : align === 'right' ? each - wide : (each - wide) / 2)
        const foot = y + capital * (1 + n * LINE)
        sheet.fill(loops.map((loop) => loop.map(([px, py]) => [left + px * capital, foot - py * capital])), ink)
      })) // prettier-ignore
    }
    return capital * (1 + (lines.length - 1) * LINE)
  }
  if (row.what === 'code') {
    const bars = barsOf(row.code)
    const count = bars.reduce((sum, n) => sum + n, 0)
    const wide = row.align ? Math.min(room, count * high * 0.035) : room
    const words = typeset({ text: row.code, font: 'mono', align: 'left', near: 0.01 })
    const capital = Math.min(high * 0.2, (wide * 0.94) / words.width)
    if (sheet) {
      const left = from(wide)
      let x = 0
      bars.forEach((n, i) => {
        if (i % 2 === 0) sheet.fill([box(left + (x * wide) / count, y, left + ((x + n) * wide) / count, y + high)], ink)
        x += n
      })
      const middle = left + (wide - words.width * capital) / 2
      sheet.fill(words.loops.map((loop) => loop.map(([px, py]) => [middle + px * capital, y + high + capital * 1.45 - py * capital])), ink)
    }
    return high + capital * 1.5
  }
  if (row.what === 'square') {
    const cells = squareOf(row.square)
    const k = high / cells.length
    const left = from(high)
    if (sheet) sheet.fill(cells.flatMap((line, r) => line.flatMap((dark, c) => (dark ? [box(left + c * k, y + r * k, left + (c + 1) * k, y + (r + 1) * k)] : []))), ink)
    return high
  }
  if (row.what === 'signs') {
    const gap = high * 0.22
    const size = Math.min(high, (room - gap * (row.signs.length - 1)) / row.signs.length)
    const all = size * row.signs.length + gap * (row.signs.length - 1)
    if (sheet) row.signs.forEach((name, i) => stamp(sheet, name, row.frame, from(all) + i * (size + gap), y, size, { ink, paper }))
    return size
  }
  if (row.what === 'line') {
    if (sheet) sheet.fill([box(x0, y, x1, y + row.line * look.scale)], ink)
    return row.line * look.scale
  }
  // Stripes lean to the left as they go down, and run from border to border.
  if (sheet) {
    const [a, b] = [look.edge, 1 - look.edge]
    sheet.fill([box(a, y, b, y + high)], row.band ?? HAZARD)
    const step = high * 1.5
    for (let x = a - high - step; x < b; x += step) {
      const stripe = [[x + high, y], [x + high + step / 2, y], [x + step / 2, y + high], [x, y + high]] // prettier-ignore
      const cut = clipped(clipped(stripe, a, 1), b, -1)
      if (cut.length > 2) sheet.fill([cut], row.ink ?? '#171717')
    }
  }
  return high
}

// clipped keeps of an outline what lies to the right of an upright line, or with way -1 to its left.
function clipped(loop, at, way) {
  const inside = ([x]) => (x - at) * way >= 0
  return loop.flatMap((p, i) => {
    const before = loop[(i || loop.length) - 1]
    const cross = inside(p) !== inside(before) ? [[at, before[1] + ((at - before[0]) / (p[0] - before[0])) * (p[1] - before[1])]] : []
    return [...cross, ...(inside(p) ? [p] : [])]
  })
}

// stamp puts a sign in its frame on a square with its upper left corner at x, y.
function stamp(sheet, name, frame, x, y, size, { ink, paper }) {
  const sign = EMBLEMS[name]
  const own = frame ?? sign.in
  const { colour, under = [], sign: at, over = [] } = FRAMES[own]
  const r = size / 2
  const put = (loops, by, [cx, cy, k] = [0, 0, 1]) => sheet.fill(loops.map((loop) => loop.map(([px, py]) => [x + r + (px * k + cx) * r, y + r - (py * k + cy) * r])), by)
  const filled = (own === sign.in && sign.colour) || colour
  // What is cut out of a sign shows what it lies on.
  const beneath = own === 'none' ? paper : own === 'ring' ? under[1][1] : filled
  for (const [loops, by] of under) put(loops, by === 'own' ? filled : by)
  for (const [loops, off] of sign.steps) put(loops, off ? beneath : at[3] === 'ink' ? ink : at[3], at)
  for (const [loops, by] of over) put(loops, by === 'own' ? filled : by)
}

const banded = (row) => row.what === 'stripes' || Boolean(row.band)

// laid goes down the rows of a label and gives how tall it is, all in parts of its width; with a sheet it draws them too.
function laid(label, scale, sheet, spare = 0) {
  const { border, sign, clear } = label
  const edge = border
  const rows = label.rows.map((row) => ({ ...row, what: WHATS.find((what) => row[what] !== undefined && row[what] !== null) }))
  const look = { font: label.font, edge, scale, paper: clear ? null : label.paper }
  const side = edge + (clear ? 0.004 : MARGIN)
  const gapOf = (row, before) => (row.gap ?? (before === undefined ? (banded(row) || clear ? 0 : MARGIN) : banded(row) && banded(before) ? 0 : GAP)) * scale
  const tallOf = (row, x0) => set(row, null, x0, 1 - side, 0, look) + (row.band && row.what !== 'stripes' ? padOf(row) * 2 : 0)
  const padOf = (row) => (row.high ?? HIGH[row.what] ?? 0.05) * scale * 0.5
  // A sign stands beside all rows that lie on no band: as tall as they are, within reason.
  const beside = rows.filter((row) => !banded(row))
  let left = side
  let wide = 0
  if (sign && beside.length) {
    for (let n = 0; n < 2; n++) {
      const tall = beside.reduce((sum, row, i) => sum + tallOf(row, left) + (i ? GAP * scale + spare : 0), 0)
      wide = Math.min(0.42, Math.max(0.14, tall))
      left = side + wide + GAP * 1.3
    }
  }
  const spots = []
  let y = edge
  rows.forEach((row, i) => {
    y += gapOf(row, rows[i - 1]) + (i || !banded(row) ? spare : 0)
    const tall = tallOf(row, banded(row) ? side : left)
    spots.push({ row, y, tall })
    y += tall
  })
  const lone = spots.filter(({ row }) => !banded(row))
  if (sign) {
    const [first, last] = [lone[0]?.y ?? y, lone.length ? lone.at(-1).y + lone.at(-1).tall : y]
    if (!lone.length) wide = 0.42
    // A sign that is taller than what stands beside it makes room for itself.
    const more = Math.max(0, wide - (last - first))
    for (const spot of spots) if (spot.y > last) spot.y += more
    y += more
    if (sheet) stamp(sheet, sign, label.frame, lone.length ? side : 0.5 - wide / 2, first + Math.max(0, (last - first - wide) / 2), wide, { ink: label.ink, paper: look.paper })
    if (more) for (const spot of lone) spot.y += more / 2
  }
  if (sheet) {
    for (const { row, y: top, tall } of spots) {
      if (row.what === 'stripes') {
        set(row, sheet, edge, 1 - edge, top, { ...look, ink: row.ink })
        continue
      }
      const paper = row.band ?? look.paper
      if (row.band) sheet.fill([box(edge, top, 1 - edge, top + tall)], row.band)
      set(row, sheet, banded(row) ? side : left, 1 - side, top + (row.band ? padOf(row) : 0), { ...look, paper, ink: row.ink ?? (row.band ? upon(row.band) : label.ink) })
    }
  }
  const last = rows.at(-1)
  return y + (last && banded(last) ? 0 : (clear ? 0 : MARGIN * scale) + spare) + edge
}

// shapeOf says how a label comes out: { high, scale, spare }, high as a part of its width. One that is to be taller than its rows
// gets more room between them, and for one that is to be less tall they get smaller.
export function shapeOf(label) {
  const own = laid(label, 1, null)
  const wanted = label.tall ? label.tall / label.size : own
  if (wanted >= own - 1e-6) {
    const many = label.rows.length + 1
    return { high: wanted, scale: 1, spare: wanted > own + 1e-6 ? (wanted - own) / many : 0 }
  }
  let [low, top] = [0.02, 1]
  for (let n = 0; n < 12; n++) {
    const middle = (low + top) / 2
    if (laid(label, middle, null) > wanted) top = middle
    else low = middle
  }
  return { high: wanted, scale: low, spare: Math.max(0, wanted - laid(label, low, null)) / (label.rows.length + 1) }
}

const kept = new Map()

// labelled gives a label as a picture { width, height, data }, so many pixels wide as asked for.
export function labelled(label, asked = 512) {
  const { rows, size, tall, paper, ink, border, round, font, sign, frame, clear } = label
  const key = JSON.stringify([rows, tall ? tall / size : 0, paper, ink, border, round, font, sign, frame, clear, asked])
  if (kept.has(key)) return kept.get(key)
  const { high, scale, spare } = shapeOf(label)
  const width = Math.round(Math.min(asked, 3000, 3000 / high))
  const height = Math.max(2, Math.round(width * high))
  const print = new Print(width, height)
  const sheet = new Sheet(print, width)
  if (!clear) sheet.fill([rounded(0, 0, 1, high, round)], paper)
  laid(label, scale, sheet, spare)
  // The border goes over the bands, and what sticks out at round corners is taken away.
  if (border) sheet.fill([rounded(0, 0, 1, high, round), rounded(border, border, 1 - border, high - border, Math.max(0, round - border)).reverse()], ink)
  if (round && !clear) sheet.fill([box(0, 0, 1, high), rounded(0, 0, 1, high, round).reverse()], null)
  const out = { width, height, data: print.data }
  if (kept.size > 24) kept.clear()
  kept.set(key, out)
  return out
}
