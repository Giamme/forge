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

// cut shortens a text to a width, with an ellipsis; what tells files apart is often at the end, so a name with an
// ending keeps it.
export function cut(ctx, text, width, { end = false } = {}) {
  if (widthOf(ctx, text) <= width) return text
  const dot = end ? text.lastIndexOf('.') : -1
  const tail = dot > 0 ? text.slice(dot) : ''
  const head = dot > 0 ? text.slice(0, dot) : text
  let [low, high] = [0, head.length]
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (widthOf(ctx, `${head.slice(0, mid)}…${tail}`) <= width) low = mid
    else high = mid - 1
  }
  return low ? `${head.slice(0, low)}…${tail}` : ''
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
