// pen.js: takes what the painter draws and writes it down as SVG: it knows the few calls of a canvas that the painters
// use, no more.
import { ICONS } from '../~kit/icons.js'

const round = (n) => Math.round(n * 100) / 100
const safe = (text) => String(text).replace(/[&<>"]/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter])
const alike = (one, two) => one === two || one.every((value, i) => value === two[i])
const BARE = [1, 0, 0, 1, 0, 0]

// put is a place under a matrix.
const put = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f]

// bends are the curves that make up a piece of a circle, each [x1, y1, x2, y2, x, y].
function bends(x, y, r, from, to) {
  const count = Math.max(1, Math.ceil(Math.abs(to - from) / (Math.PI / 2) - 1e-6))
  const step = (to - from) / count
  const out = (4 / 3) * Math.tan(step / 4) * r
  return Array.from({ length: count }, (_, i) => {
    const [one, two] = [from + step * i, from + step * (i + 1)]
    return [x + r * Math.cos(one) - out * Math.sin(one), y + r * Math.sin(one) + out * Math.cos(one), x + r * Math.cos(two) + out * Math.sin(two), y + r * Math.sin(two) - out * Math.cos(two), x + r * Math.cos(two), y + r * Math.sin(two)]
  })
}

export class SvgPen {
  constructor(size, colours) {
    this.size = size
    this.colours = colours
    this.out = []
    this.defs = []
    this.stack = []
    this.measure = document.createElement('canvas').getContext('2d')
    Object.assign(this, { globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '12px sans-serif', textAlign: 'left', textBaseline: 'alphabetic', dash: [], clipped: '', matrix: BARE, path: [] })
  }

  save() {
    const { globalAlpha, fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, font, textAlign, textBaseline, dash, clipped, matrix } = this
    this.stack.push({ globalAlpha, fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, font, textAlign, textBaseline, dash, clipped, matrix })
  }
  restore() {
    Object.assign(this, this.stack.pop())
  }
  setTransform(...matrix) {
    this.matrix = matrix
  }
  transform(...[a, b, c, d, e, f]) {
    const [m, n, o, p] = this.matrix
    this.matrix = [m * a + o * b, n * a + p * b, m * c + o * d, n * c + p * d, ...put(this.matrix, e, f)]
  }
  translate(x, y) {
    this.transform(1, 0, 0, 1, x, y)
  }
  scale(x, y) {
    this.transform(x, 0, 0, y, 0, 0)
  }
  rotate(angle) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    this.transform(cos, sin, -sin, cos, 0, 0)
  }
  clearRect() {}
  setLineDash(dash) {
    this.dash = dash
  }
  measureText(text) {
    this.measure.font = this.font
    return this.measure.measureText(text)
  }

  // ---- paths: each piece is kept with the matrix it was drawn under

  beginPath() {
    this.path = []
  }
  add(kind, ...at) {
    this.path.push({ kind, at, matrix: this.matrix })
    if (kind !== 'z') this.last = at.slice(-2)
  }
  moveTo(x, y) {
    this.add('M', x, y)
  }
  lineTo(x, y) {
    this.add('L', x, y)
  }
  bezierCurveTo(...at) {
    this.add('C', ...at)
  }
  quadraticCurveTo(...at) {
    this.add('Q', ...at)
  }
  // arcTo rounds a corner; a curve through it looks the same at this size.
  arcTo(x1, y1, x2, y2, r) {
    const [x0, y0] = this.last
    const near = (x, y) => {
      const long = Math.hypot(x - x1, y - y1) || 1
      const by = Math.min(r, long / 2) / long
      return [x1 + (x - x1) * by, y1 + (y - y1) * by]
    }
    this.lineTo(...near(x0, y0))
    this.quadraticCurveTo(x1, y1, ...near(x2, y2))
  }
  arc(x, y, r, from = 0, to = Math.PI * 2, back = false) {
    if (Math.abs(to - from) >= Math.PI * 2 - 1e-6) return this.path.push({ kind: 'ring', at: [x, y, r], matrix: this.matrix })
    const whole = Math.PI * 2
    const way = back ? -((((from - to) % whole) + whole) % whole) : (((to - from) % whole) + whole) % whole
    this.add(this.path.length ? 'L' : 'M', x + r * Math.cos(from), y + r * Math.sin(from))
    for (const bend of bends(x, y, r, from, from + way)) this.add('C', ...bend)
    return undefined
  }
  rect(x, y, w, h) {
    this.moveTo(x, y)
    this.lineTo(x + w, y)
    this.lineTo(x + w, y + h)
    this.lineTo(x, y + h)
    this.closePath()
  }
  roundRect(x, y, w, h, r) {
    this.path.push({ kind: 'rect', at: [x, y, w, h, Math.min(r, w / 2, h / 2)], matrix: this.matrix })
  }
  closePath() {
    this.add('z')
  }

  // drawn is the path as SVG says it, and the matrix it stands under. One whose pieces were drawn under several, or
  // under another than the line around it, is written in the picture's own places.
  drawn(bare = false) {
    const { path, matrix } = this
    const own = !bare && path.every((piece) => alike(piece.matrix, matrix))
    if (own) return { d: path.map(({ kind, at }) => said(kind, at)).join(''), place: this.place }
    const d = path.map(({ kind, at, matrix: under }) => (alike(under, BARE) ? said(kind, at) : plain(kind, at).map(([letter, ...points]) => `${letter}${points.flatMap((_, i) => (i % 2 ? [] : put(under, points[i], points[i + 1]))).map(round).join(' ')}`).join(''))).join('')
    return { d, place: '' }
  }
  clip() {
    const id = `c${this.defs.length + 1}`
    this.defs.push(`<clipPath id="${id}"${this.clipped}><path d="${this.drawn(true).d}"/></clipPath>`)
    this.clipped = ` clip-path="url(#${id})"`
  }

  // ---- marks
  get place() {
    return alike(this.matrix, BARE) ? '' : ` transform="matrix(${this.matrix.map((n) => Math.round(n * 10_000) / 10_000).join(' ')})"`
  }
  get seen() {
    return this.globalAlpha < 0.995 ? ` opacity="${round(this.globalAlpha)}"` : ''
  }
  paint(style) {
    if (typeof style === 'string') return style
    const id = `g${this.defs.length + 1}`
    const stops = style.stops.map(([at, colour]) => `<stop offset="${round(at)}" stop-color="${colour}"/>`).join('')
    const { x1, y1, x2, y2, r } = style
    this.defs.push(
      r === undefined
        ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}">${stops}</linearGradient>`
        : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${round(x1)}" cy="${round(y1)}" r="${round(r)}">${stops}</radialGradient>`,
    )
    return `url(#${id})`
  }
  write(shape) {
    this.out.push(this.clipped ? `<g${this.clipped}>${shape}</g>` : shape)
  }
  fill(strips) {
    // The lines of code from afar (written.js) come as one shape that knows its bars.
    if (strips?.bars) {
      this.write(`<path d="${strips.bars.map(([x, y, w, h]) => `M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`).join('')}" fill="${this.fillStyle}"${this.seen}${this.place}/>`)
      return
    }
    const { d, place } = this.drawn()
    this.write(`<path d="${d}" fill="${this.paint(this.fillStyle)}"${this.seen}${place}/>`)
  }
  stroke(icon) {
    if (icon?.name) {
      this.write(`<g fill="none" stroke="${this.strokeStyle}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${this.seen}${this.place}>${ICONS[icon.name] ?? ''}</g>`)
      return
    }
    const { d, place } = this.drawn()
    const dash = this.dash.length ? ` stroke-dasharray="${this.dash.map(round).join(' ')}"` : ''
    const ends = this.lineCap === 'round' ? ' stroke-linecap="round"' : ''
    this.write(`<path d="${d}" fill="none" stroke="${this.paint(this.strokeStyle)}" stroke-width="${round(this.lineWidth)}" stroke-linejoin="round"${ends}${dash}${this.seen}${place}/>`)
  }
  fillRect(x, y, w, h) {
    this.write(`<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" fill="${this.paint(this.fillStyle)}"${this.seen}${this.place}/>`)
  }
  createLinearGradient(x1, y1, x2, y2) {
    return gradient({ x1, y1, x2, y2 })
  }
  createRadialGradient(x1, y1, _, x2, y2, r) {
    return gradient({ x1: x2, y1: y2, r })
  }
  fillText(words, from, y) {
    const [, weight, size, family] = /^(\d+) ([\d.]+)px (.+)$/.exec(this.font) ?? [null, 400, 12, 'sans-serif']
    // SVG leaves out the spaces at the ends of a text, and the second of two: code has many of them.
    const text = words.trim()
    if (!text) return
    const x = this.textAlign === 'left' && words !== text ? from + this.measureText(words.slice(0, words.indexOf(text))).width : from
    const gaps = /\s\s/.test(text) ? ' xml:space="preserve"' : ''
    const anchor = { center: ' text-anchor="middle"', right: ' text-anchor="end"' }[this.textAlign] ?? ''
    // Viewers differ on dominant-baseline: the middle of the letters is set by hand.
    const down = this.textBaseline === 'middle' ? Number(size) * 0.35 : 0
    // Where the font is not at hand another one stands in, which may be wider: the words keep the room they had.
    const wide = text.length > 1 ? ` textLength="${round(this.measureText(text).width)}" lengthAdjust="spacingAndGlyphs"` : ''
    this.write(`<text x="${round(x)}" y="${round(y + down)}"${wide}${gaps} font-family="${safe(family)}" font-size="${size}" font-weight="${weight}" fill="${this.fillStyle}"${anchor}${this.seen}${this.place}>${safe(text)}</text>`)
  }

  text() {
    const { width, height } = this.size
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs>${this.defs.join('')}</defs><rect width="100%" height="100%" fill="${this.colours.desk}"/>${this.out.join('')}</svg>\n`
  }
}

function gradient(from) {
  const stops = []
  return { ...from, stops, addColorStop: (at, colour) => stops.push([at, colour]) }
}

// said is a piece as short as SVG has it.
function said(kind, at) {
  if (kind === 'rect') {
    const [x, y, w, h, c] = at
    return `M${round(x + c)} ${round(y)}h${round(w - 2 * c)}a${round(c)} ${round(c)} 0 0 1 ${round(c)} ${round(c)}v${round(h - 2 * c)}a${round(c)} ${round(c)} 0 0 1 ${round(-c)} ${round(c)}h${round(2 * c - w)}a${round(c)} ${round(c)} 0 0 1 ${round(-c)} ${round(-c)}v${round(2 * c - h)}a${round(c)} ${round(c)} 0 0 1 ${round(c)} ${round(-c)}z`
  }
  if (kind === 'ring') {
    const [x, y, r] = at
    return `M${round(x + r)} ${round(y)}A${round(r)} ${round(r)} 0 1 1 ${round(x - r)} ${round(y)}A${round(r)} ${round(r)} 0 1 1 ${round(x + r)} ${round(y)}`
  }
  return `${kind}${at.map(round).join(' ')}`
}
// plain is a piece in lines and curves alone, which stay what they are under any matrix.
function plain(kind, at) {
  if (kind === 'ring') {
    const [x, y, r] = at
    return [['M', x + r, y], ...bends(x, y, r, 0, Math.PI * 2).map((bend) => ['C', ...bend])]
  }
  if (kind === 'rect') {
    const [x, y, w, h, c] = at
    const corner = (cx, cy, from) => bends(cx, cy, c, from, from + Math.PI / 2).map((bend) => ['C', ...bend])
    return [
      ['M', x + c, y],
      ['L', x + w - c, y],
      ...corner(x + w - c, y + c, -Math.PI / 2),
      ['L', x + w, y + h - c],
      ...corner(x + w - c, y + h - c, 0),
      ['L', x + c, y + h],
      ...corner(x + c, y + h - c, Math.PI / 2),
      ['L', x, y + c],
      ...corner(x + c, y + c, Math.PI),
      ['z'],
    ]
  }
  return [[kind, ...at]]
}
