// glyphs.js: the kit's icons and the page's words on a canvas.
import { ICONS } from '../~kit/icons.js'

const SHAPES = {
  path: (path, at) => path.addPath(new Path2D(at('d'))),
  circle: (path, at) => {
    const [x, y, r] = [Number(at('cx')), Number(at('cy')), Number(at('r'))]
    path.moveTo(x + r, y)
    path.arc(x, y, r, 0, Math.PI * 2)
  },
  ellipse: (path, at) => {
    const [x, y, rx, ry] = [Number(at('cx')), Number(at('cy')), Number(at('rx')), Number(at('ry'))]
    path.moveTo(x + rx, y)
    path.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  },
  line: (path, at) => {
    path.moveTo(Number(at('x1')), Number(at('y1')))
    path.lineTo(Number(at('x2')), Number(at('y2')))
  },
  rect: (path, at) => path.roundRect(Number(at('x')), Number(at('y')), Number(at('width')), Number(at('height')), Number(at('rx') ?? at('ry') ?? 0)),
  polyline: (path, at) => corners(path, at('points')),
  polygon: (path, at) => {
    corners(path, at('points'))
    path.closePath()
  },
}
function corners(path, points) {
  const all = points.trim().split(/[\s,]+/).map(Number)
  for (let i = 0; i < all.length; i += 2) path[i ? 'lineTo' : 'moveTo'](all[i], all[i + 1])
}

const drawn = new Map()
function shapeOf(name) {
  if (!drawn.has(name)) {
    const path = new Path2D()
    for (const [, tag, rest] of (ICONS[name] ?? ICONS.package).matchAll(/<(\w+)([^>]*)>/g)) {
      SHAPES[tag]?.(path, (key) => new RegExp(`(?:^|\\s)${key}="([^"]*)"`).exec(rest)?.[1])
    }
    path.name = name in ICONS ? name : 'package' // for a pen that writes shapes (pen.js)
    drawn.set(name, path)
  }
  return drawn.get(name)
}

// glyph draws an icon with its top left corner at a place, in the colour given.
export function glyph(ctx, name, x, y, size, colour) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 24, size / 24)
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = colour
  ctx.stroke(shapeOf(name))
  ctx.restore()
}

const widths = new Map()
export function widthOf(ctx, text) {
  const key = `${ctx.font}\n${text}`
  let width = widths.get(key)
  if (width === undefined) {
    if (widths.size > 20_000) widths.clear()
    width = ctx.measureText(text).width
    widths.set(key, width)
  }
  return width
}
// A size that changes with the zoom would fill the table: a font is rounded to half a pixel.
export const font = (colours, size, { weight = 400, mono = false } = {}) => `${weight} ${Math.round(size * 2) / 2}px ${mono ? colours.mono : colours.sans}`

// cut shortens a text to a width, with an ellipsis.
export function cut(ctx, text, width) {
  if (widthOf(ctx, text) <= width) return text
  let [low, high] = [0, text.length]
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (widthOf(ctx, `${text.slice(0, mid)}…`) <= width) low = mid
    else high = mid - 1
  }
  return low ? `${text.slice(0, low)}…` : ''
}

// lines breaks a text into so many lines of a width.
export function lines(ctx, text, width, most) {
  const out = []
  let line = ''
  const words = text.split(/\s+/)
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]
    if (widthOf(ctx, next) <= width || !line) {
      line = next
      continue
    }
    if (out.length === most - 1) {
      out.push(cut(ctx, `${line} ${words.slice(i).join(' ')}`, width))
      return out
    }
    out.push(line)
    line = words[i]
  }
  if (line) out.push(cut(ctx, line, width))
  return out
}

// parted are the ways to break a name into two lines: where its words part, or a capital begins one; one that people
// know as it is, such as PostgreSQL, only between words.
function parted(text, known) {
  const out = []
  for (const { index, 0: sign } of text.matchAll(known ? / /g : / |[-_./](?=.)|(?<=[a-z\d])(?=[A-Z])/g)) {
    const two = [text.slice(0, index + (sign === ' ' ? 0 : sign.length)), text.slice(index + sign.length)]
    if (two[0].length > 1 && two[1].length > 1) out.push(two)
  }
  return out
}

// longOf is how wide words are in letters one pixel high.
const longs = new Map()
function longOf(ctx, colours, words, weight) {
  const key = `${weight} ${colours.sans}\n${words}`
  let long = longs.get(key)
  if (long === undefined) {
    if (longs.size > 20_000) longs.clear()
    ctx.font = font(colours, 20, { weight })
    long = ctx.measureText(words).width / 20
    longs.set(key, long)
  }
  return long
}

// fitted sets a name as large as its place lets it be, in one line or in two: {size, rows}. One that is too long even
// in the smallest letters is said in the first of its shorter ways that fits, or cut; whole says that it was not.
export function fitted(ctx, colours, text, { width, height, most, least = 9, weight = 600, lead = 1.2, short = [], known = false }) {
  const long = (words) => longOf(ctx, colours, words, weight)
  const sizeOf = (rows) => Math.floor(Math.min(most, width / Math.max(...rows.map(long)), height / (lead * (rows.length - 1) + 1)) * 2) / 2
  let best = { size: sizeOf([text]), rows: [text] }
  // Two lines have to be worth it.
  for (const rows of height > least * (lead + 1) ? parted(text, known) : []) {
    const size = sizeOf(rows)
    if (size > best.size * (best.rows.length === 1 ? 1.12 : 1) || (size === best.size && best.rows.length === 2 && Math.abs(long(rows[0]) - long(rows[1])) < Math.abs(long(best.rows[0]) - long(best.rows[1])))) best = { size, rows }
  }
  if (best.size >= least) return { ...best, whole: true }
  for (const one of short) {
    const other = fitted(ctx, colours, one, { width, height, most, least, weight, lead, known })
    if (other.whole) return { ...other, whole: false }
  }
  ctx.font = font(colours, least, { weight })
  return { size: least, rows: [cut(ctx, short.at(-1) ?? text, width)], whole: false }
}
