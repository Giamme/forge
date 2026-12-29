// brush.js: how a new shape is painted, with no question asked: as what was painted last, as most of the drawing is, and
// never in the colour of what lies under it, where nobody would see it.
import { number } from '../geo/number.js'
import { INK } from './colors.js'
import { apart, contrast, read } from './color.js'
import { gradientOf, lineOf, stopAt, stopsOf } from './gradient.js'
import { boxOf, drawnKids, isShape, kindOf, viewOf } from './measure.js'
import { stylesOf } from './style.js'

const LINES = ['stroke-width', 'stroke-linecap', 'stroke-linejoin']
const LOOK = ['fill', 'stroke', ...LINES]
const TOLD = 0.12 // how far two colours are apart (color.js) to be told from each other at a glance
const SEEN = 0.5 // the opacity from which something counts as lying under a new shape
const MOST = 0.9 // of the page, from which a shape is what the others lie on

// homeOf is where a new shape goes: over all else, in the group around everything where a file has one.
export function homeOf(drawing) {
  let into = drawing.root
  for (let kids = drawnKids(into); kids.length === 1 && kindOf(kids[0]) === 'g'; kids = drawnKids(into)) into = kids[0]
  return into
}

// lineFor is how wide a line is in a drawing that has none yet: 2 of 24 for an icon, and as fine in a picture.
export function lineFor(drawing) {
  const { width, height } = viewOf(drawing)
  const size = Math.max(width, height)
  return size > 64 ? `${Math.max(2, Math.round(size / 120))}` : number(size / 12, 1)
}

const rgb = (color) => read(/^currentcolor$/i.test(color ?? '') ? INK.light : color)
const solid = (stops) => stops.filter((stop) => stop.opacity >= SEEN)

// shownAt is the colour that a shape has at a place of the drawing, [x, y]; null where it shows what lies under it.
function shownAt(drawing, node, [x, y]) {
  const styles = stylesOf(drawing)
  if (!isShape(node) || styles.number(node, 'opacity') < SEEN || styles.number(node, 'fill-opacity') < SEEN) return null
  const fill = styles.get(node, 'fill')
  const gradient = gradientOf(drawing, fill)
  if (!gradient) return rgb(fill) ? fill : null
  const line = lineOf(drawing, gradient, node)
  const stops = stopsOf(drawing, gradient)
  if (!line || !stops.length) return null
  const { from, to } = line
  const [dx, dy, px, py] = [to[0] - from[0], to[1] - from[1], x - from[0], y - from[1]]
  const long = dx * dx + dy * dy || 1
  const at = kindOf(gradient) === 'radialGradient' ? Math.sqrt((px * px + py * py) / long) : (px * dx + py * dy) / long
  const { color, opacity } = stopAt(stops, Math.min(1, Math.max(0, at)))
  return opacity < SEEN ? null : color
}

// inside says that a shape is drawn where it stands, and not for others to use.
const inside = (node, root) => {
  for (let up = node; up; up = up.parent) {
    if (up === root) return true
    if (/^(defs|clipPath|mask|symbol|pattern|marker)$/.test(kindOf(up))) return false
  }
  return false
}

// lookFor is the paint that a new shape says of itself: {name: value}, with nothing that is so anyway. An open line has a
// stroke in any case. last is the key of what a person painted or picked last, on are those of what lies where the new
// one begins, the front first, and at is that place. like is how the lines of the drawings beside it are, {ends,
// corners}: the first line here is as they are.
export function lookFor(drawing, { open = false, into = homeOf(drawing), last = null, on = [], at = [0, 0], like = {} } = {}) {
  const styles = stylesOf(drawing)
  const around = (name) => styles.get(into, name)
  // Where the page says how its lines are, as that of an icon does, every shape is drawn so.
  if (around('stroke') !== 'none') return open && around('fill') !== 'none' ? { fill: 'none' } : {}

  let under = null
  for (const key of on) {
    const node = drawing.get(key)
    const color = node && shownAt(drawing, node, at)
    if (!color) continue
    under = { color, node }
    break
  }
  const far = (color) => (under && rgb(color) ? apart(rgb(color), rgb(under.color)) : 1)
  // One colour of a gradient: the one that is told best from what lies there.
  const plain = (paint) => {
    const gradient = gradientOf(drawing, paint)
    if (!gradient) return /^\s*url/.test(paint) ? 'none' : paint
    const stops = solid(stopsOf(drawing, gradient)).map((stop) => stop.color)
    return (under ? stops.toSorted((a, b) => far(b) - far(a)) : stops)[0] ?? 'none'
  }
  const lookOf = (node) => Object.fromEntries(LOOK.map((name) => [name, styles.get(node, name)]))
  const looks = new Map()
  const add = (look, n) => {
    if (look.fill === 'none' && look.stroke === 'none') return
    const key = JSON.stringify(look)
    looks.set(key, { look, n: (looks.get(key)?.n ?? 0) + n })
  }
  const own = drawing.get(last)
  if (own && (isShape(own) || kindOf(own) === 'text') && inside(own, drawing.root)) {
    const look = lookOf(own)
    add({ ...look, fill: plain(look.fill), stroke: plain(look.stroke) }, Infinity)
  }
  for (const node of drawing.elements.values()) {
    if (!isShape(node) || !inside(node, drawing.root)) continue
    const look = lookOf(node)
    if (!/^\s*url/.test(look.fill) && !/^\s*url/.test(look.stroke)) add(look, 1)
  }

  const all = [...looks.values()].sort((a, b) => b.n - a.n).map((one) => one.look)
  const told = (color) => color !== 'none' && far(color) >= TOLD
  const said = (look) => Object.fromEntries(Object.entries(look).filter(([name, value]) => value !== around(name) && (look.stroke !== 'none' || !LINES.includes(name))))
  // On what all of it lies, such as a sky, nothing is of that same colour; on any other shape it may be meant.
  const { width, height } = viewOf(drawing)
  const box = under && boxOf(drawing, under.node)
  const ground = !!box && box.width * box.height >= width * height * MOST
  const ink = ground && contrast(rgb(under.color), read(INK.light)) < 3 ? '#ffffff' : 'currentColor'
  if (open) {
    const lines = all.filter((look) => look.stroke !== 'none')
    const line = lines.find((look) => told(look.stroke)) ?? (ground ? null : lines[0])
    const first = () => ({ fill: 'none', stroke: all.map((look) => look.fill).find(told) ?? ink, 'stroke-width': lineFor(drawing), ...(like.ends && { 'stroke-linecap': like.ends }), ...(like.corners && { 'stroke-linejoin': like.corners }) })
    return said({ ...(line ?? first()), fill: 'none' })
  }
  const look = all.find((one) => told(one.fill) || told(one.stroke)) ?? (ground ? null : all[0])
  return said(look ?? { fill: ground || around('fill') === 'none' ? ink : around('fill'), stroke: 'none' })
}
