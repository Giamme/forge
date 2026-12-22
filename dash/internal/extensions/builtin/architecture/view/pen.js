// pen.js: takes what the painter draws and writes it down as SVG: it knows the few calls of a canvas that the painter
// uses, no more.
import { ICONS } from '../~kit/icons.js'

const round = (n) => Math.round(n * 100) / 100
const safe = (text) => String(text).replace(/[&<>"]/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter])

export class SvgPen {
  constructor(size, colours) {
    this.size = size
    this.colours = colours
    this.out = []
    this.defs = []
    this.stack = []
    this.measure = document.createElement('canvas').getContext('2d')
    Object.assign(this, { globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '12px sans-serif', textAlign: 'left', textBaseline: 'alphabetic', dash: [], clipped: '', matrix: [1, 0, 0, 1, 0, 0], path: [] })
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
  translate(x, y) {
    const [a, b, c, d, e, f] = this.matrix
    this.matrix = [a, b, c, d, e + a * x + c * y, f + b * x + d * y]
  }
  scale(x, y) {
    const [a, b, c, d, e, f] = this.matrix
    this.matrix = [a * x, b * x, c * y, d * y, e, f]
  }
  rotate(angle) {
    const [a, b, c, d, e, f] = this.matrix
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    this.matrix = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f]
  }
  clearRect() {}
  setLineDash(dash) {
    this.dash = dash
  }
  measureText(text) {
    this.measure.font = this.font
    return this.measure.measureText(text)
  }

  // ---- paths
  beginPath() {
    this.path = []
  }
  moveTo(x, y) {
    this.path.push(`M${round(x)} ${round(y)}`)
    this.last = [x, y]
  }
  lineTo(x, y) {
    this.path.push(`L${round(x)} ${round(y)}`)
    this.last = [x, y]
  }
  bezierCurveTo(...at) {
    this.path.push(`C${at.map(round).join(' ')}`)
    this.last = at.slice(-2)
  }
  quadraticCurveTo(...at) {
    this.path.push(`Q${at.map(round).join(' ')}`)
    this.last = at.slice(-2)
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
  arc(x, y, r) {
    this.path.push(`M${round(x + r)} ${round(y)}A${round(r)} ${round(r)} 0 1 1 ${round(x - r)} ${round(y)}A${round(r)} ${round(r)} 0 1 1 ${round(x + r)} ${round(y)}`)
  }
  roundRect(x, y, w, h, r) {
    const c = Math.min(r, w / 2, h / 2)
    this.path.push(`M${round(x + c)} ${round(y)}h${round(w - 2 * c)}a${round(c)} ${round(c)} 0 0 1 ${round(c)} ${round(c)}v${round(h - 2 * c)}a${round(c)} ${round(c)} 0 0 1 ${round(-c)} ${round(c)}h${round(2 * c - w)}a${round(c)} ${round(c)} 0 0 1 ${round(-c)} ${round(-c)}v${round(2 * c - h)}a${round(c)} ${round(c)} 0 0 1 ${round(c)} ${round(-c)}z`)
  }
  closePath() {
    this.path.push('z')
  }
  clip() {
    const id = `c${this.defs.length + 1}`
    this.defs.push(`<clipPath id="${id}"${this.clipped}><path d="${this.path.join('')}"/></clipPath>`)
    this.clipped = ` clip-path="url(#${id})"`
  }

  // ---- marks
  get place() {
    const [a, b, c, d, e, f] = this.matrix
    return a === 1 && !b && !c && d === 1 && !e && !f ? '' : ` transform="matrix(${[a, b, c, d, e, f].map((n) => Math.round(n * 1000) / 1000).join(' ')})"`
  }
  get seen() {
    return this.globalAlpha < 0.995 ? ` opacity="${round(this.globalAlpha)}"` : ''
  }
  paint(style) {
    if (typeof style === 'string') return style
    const id = `g${this.defs.length + 1}`
    this.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${round(style.x1)}" y1="${round(style.y1)}" x2="${round(style.x2)}" y2="${round(style.y2)}">${style.stops.map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join('')}</linearGradient>`)
    return `url(#${id})`
  }
  write(shape) {
    this.out.push(this.clipped ? `<g${this.clipped}>${shape}</g>` : shape)
  }
  fill() {
    this.write(`<path d="${this.path.join('')}" fill="${this.paint(this.fillStyle)}"${this.seen}${this.place}/>`)
  }
  stroke(icon) {
    if (icon?.name) {
      this.write(`<g fill="none" stroke="${this.strokeStyle}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${this.seen}${this.place}>${ICONS[icon.name] ?? ''}</g>`)
      return
    }
    const dash = this.dash.length ? ` stroke-dasharray="${this.dash.map(round).join(' ')}"` : ''
    this.write(`<path d="${this.path.join('')}" fill="none" stroke="${this.strokeStyle}" stroke-width="${round(this.lineWidth)}" stroke-linejoin="round"${dash}${this.seen}${this.place}/>`)
  }
  fillRect(x, y, w, h) {
    this.write(`<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" fill="${this.paint(this.fillStyle)}"${this.seen}/>`)
  }
  createLinearGradient(x1, y1, x2, y2) {
    const stops = []
    return { x1, y1, x2, y2, stops, addColorStop: (at, colour) => stops.push([at, colour]) }
  }
  fillText(text, x, y) {
    const [, weight, size, family] = /^(\d+) ([\d.]+)px (.+)$/.exec(this.font) ?? [null, 400, 12, 'sans-serif']
    const anchor = { center: ' text-anchor="middle"', right: ' text-anchor="end"' }[this.textAlign] ?? ''
    // Viewers differ on dominant-baseline: the middle of the letters is set by hand.
    const down = this.textBaseline === 'middle' ? Number(size) * 0.35 : 0
    this.write(`<text x="${round(x)}" y="${round(y + down)}" font-family="${safe(family)}" font-size="${size}" font-weight="${weight}" fill="${this.fillStyle}"${anchor}${this.seen}>${safe(text)}</text>`)
  }

  text() {
    const { width, height } = this.size
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs>${this.defs.join('')}</defs><rect width="100%" height="100%" fill="${this.colours.desk}"/>${this.out.join('')}</svg>\n`
  }
}
