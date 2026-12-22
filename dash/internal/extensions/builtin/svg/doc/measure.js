// measure.js: where things are in a drawing, in the units of its viewBox: the transform an element stands in, the path
// it draws and the box around it. Only text needs a page to be measured: the page says how (measureText).
import * as matrix from '../geo/matrix.js'
import { length } from '../geo/number.js'
import { box, transform } from '../geo/path.js'
import { commandsOf, SHAPES } from '../geo/shapes.js'
import { strokeBox } from '../geo/stroke.js'
import { stylesOf } from './style.js'
import { attr, isElement, localName } from './xml.js'

// What is never drawn where it stands.
const UNSEEN = new Set('defs symbol clipPath mask pattern marker linearGradient radialGradient filter metadata title desc style script view animate animateTransform animateMotion set stop'.split(' '))
const HOLDS = new Set(['g', 'a', 'switch', 'svg'])

export const kindOf = (node) => localName(node.name)
export const isShape = (node) => SHAPES.includes(kindOf(node))
export const isGroup = (node) => HOLDS.has(kindOf(node))
// isDrawn says that an element draws something where it stands, or holds what does.
export const isDrawn = (node) => isShape(node) || isGroup(node) || /^(text|image|use|foreignObject)$/.test(kindOf(node))
// drawnKids are those of an element that are drawn, the lowest first.
export const drawnKids = (node) => node.kids.filter((kid) => isElement(kid) && isDrawn(kid))

// readView takes a viewBox apart; null for one that shows nothing.
export function readView(text) {
  const v = (String(text ?? '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
  return v.length === 4 && v[2] > 0 && v[3] > 0 ? { x: v[0], y: v[1], width: v[2], height: v[3] } : null
}

// viewOf is what part of its plane a drawing shows, {x, y, width, height}, and size how large it says it is. said is
// false where the file has no viewBox.
export function viewOf(drawing) {
  const { root } = drawing
  const view = root && readView(attr(root, 'viewBox'))
  const [width, height] = ['width', 'height'].map((name) => {
    const text = root && attr(root, name)
    return /%\s*$/.test(text ?? '') ? undefined : length(text)
  })
  const own = view ?? { x: 0, y: 0, width: width || 300, height: height || 150 }
  const ratio = own.width / own.height
  const size = { width: width ?? (height && view ? height * ratio : own.width), height: height ?? (width && view ? width / ratio : own.height) }
  return { ...own, said: !!view, size, sized: width !== undefined || height !== undefined }
}

// fitted is the transform that a viewBox is shown with in a place of a size, as preserveAspectRatio says.
export function fitted(view, { x = 0, y = 0, width, height }, keep = '') {
  const [align = 'xMidYMid', how = 'meet'] = String(keep).trim().split(/\s+/).filter(Boolean)
  let [sx, sy] = [width / view.width, height / view.height]
  if (align === 'none') return [sx, 0, 0, sy, x - view.x * sx, y - view.y * sy]
  sx = sy = how === 'slice' ? Math.max(sx, sy) : Math.min(sx, sy)
  const [, h, v] = /^x(Min|Mid|Max)Y(Min|Mid|Max)$/.exec(align) ?? [null, 'Mid', 'Mid']
  const share = { Min: 0, Mid: 0.5, Max: 1 }
  return [sx, 0, 0, sy, x + (width - view.width * sx) * share[h] - view.x * sx, y + (height - view.height * sy) * share[v] - view.y * sy]
}

// ownMatrix is what an element does to what it draws: its transform, and for an <svg> inside another its place and view.
export function ownMatrix(drawing, node) {
  const own = matrix.read(attr(node, 'transform')) ?? matrix.NONE
  if (kindOf(node) !== 'svg' || node === drawing.root) return own
  const view = viewOf(drawing)
  const place = { x: length(attr(node, 'x'), view.width) ?? 0, y: length(attr(node, 'y'), view.height) ?? 0, width: length(attr(node, 'width'), view.width) ?? view.width, height: length(attr(node, 'height'), view.height) ?? view.height }
  const inner = readView(attr(node, 'viewBox'))
  return matrix.mul(own, inner ? fitted(inner, place, attr(node, 'preserveAspectRatio')) : matrix.translate(place.x, place.y))
}

// aroundOf takes a place beside an element (what its transform is said in) to the drawing's own; insideOf one within it.
export function aroundOf(drawing, node) {
  let all = matrix.NONE
  for (let up = node.parent; up?.kind === 'element' && up !== drawing.root; up = up.parent) all = matrix.mul(ownMatrix(drawing, up), all)
  return all
}
export const insideOf = (drawing, node) => (node === drawing.root ? matrix.NONE : matrix.mul(aroundOf(drawing, node), ownMatrix(drawing, node)))

// pathOf is the path a shape draws, in its own coordinates; null for one that is no shape.
export const pathOf = (drawing, node) => (isShape(node) ? commandsOf(kindOf(node), (name) => attr(node, name), viewOf(drawing)) : null)

const corners = ({ x, y, width, height }) => [['M', x, y], ['L', x + width, y], ['L', x + width, y + height], ['L', x, y + height], ['Z']]

export function union(boxes) {
  const all = boxes.filter(Boolean)
  if (!all.length) return null
  const [x, y] = [Math.min(...all.map((b) => b.x)), Math.min(...all.map((b) => b.y))]
  return { x, y, width: Math.max(...all.map((b) => b.x + b.width)) - x, height: Math.max(...all.map((b) => b.y + b.height)) - y }
}

// grown is a box with a margin around it.
export const grown = (b, by) => b && { x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by }

// measureText says how large words are; a page puts a better one in its place: measure.text = (words, font) => ({width,
// ascent, descent}), font as {family, size, weight, style, spacing}.
export const measure = {
  text: (words, { size, spacing }) => ({ width: words.length * (size * 0.56 + spacing), ascent: size * 0.92, descent: size * 0.24 }),
}

export const wordsOf = (node) => node.kids.map((kid) => (kid.kind === 'text' || kid.kind === 'cdata' ? kid.text : isElement(kid) && !UNSEEN.has(kindOf(kid)) ? wordsOf(kid) : '')).join('')

export function fontOf(drawing, node) {
  const styles = stylesOf(drawing)
  const size = length(styles.get(node, 'font-size')) || 16
  return { family: styles.get(node, 'font-family'), size, weight: styles.get(node, 'font-weight'), style: styles.get(node, 'font-style'), spacing: length(styles.get(node, 'letter-spacing')) ?? 0 }
}

// lineBox is the box of a run of text that starts at a place.
function lineBox(drawing, node, words, [x, y]) {
  const text = words.replace(/\s+/g, ' ')
  if (!text.trim()) return null
  const { width, ascent, descent } = measure.text(text.trim(), fontOf(drawing, node))
  const anchor = stylesOf(drawing).get(node, 'text-anchor')
  const middle = { middle: -descent + (ascent + descent) / 2, central: -descent + (ascent + descent) / 2, hanging: ascent * 0.8 }[stylesOf(drawing).get(node, 'dominant-baseline')] ?? 0
  return { x: x - (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0), y: y - ascent + middle, width, height: ascent + descent }
}

function textBox(drawing, node) {
  const view = viewOf(drawing)
  const font = fontOf(drawing, node)
  const at = (one, name, whole) => {
    const said = attr(one, name)?.trim().split(/[\s,]+/)[0]
    return /em$/.test(said ?? '') ? parseFloat(said) * font.size : length(said, whole)
  }
  let [x, y] = [at(node, 'x', view.width) ?? 0, at(node, 'y', view.height) ?? 0]
  const boxes = []
  let run = ''
  const end = (one = node) => {
    const line = lineBox(drawing, one, run, [x, y])
    if (line) boxes.push(line)
    run = ''
  }
  x += at(node, 'dx', view.width) ?? 0
  y += at(node, 'dy', view.height) ?? 0
  for (const kid of node.kids) {
    if (kid.kind !== 'element') run += kid.text ?? ''
    else if (kindOf(kid) === 'tspan') {
      const [px, py, dx, dy] = [at(kid, 'x', view.width), at(kid, 'y', view.height), at(kid, 'dx', view.width), at(kid, 'dy', view.height)]
      if ([px, py, dx, dy].some((v) => v !== undefined)) {
        end()
        x = (px ?? x) + (dx ?? 0)
        y = (py ?? y) + (dy ?? 0)
        run = wordsOf(kid)
        end(kid)
      } else run += wordsOf(kid)
    }
  }
  end()
  return union(boxes)
}

export const targetOf = (drawing, node) => {
  const to = attr(node, 'href') ?? attr(node, 'xlink:href')
  return to?.startsWith('#') ? drawing.byId(to.slice(1)) : undefined
}

// shownIn are the elements that draw something themselves, shapes, words and pictures, each once: those that a <use> shows
// too, and not those of a clip path.
export function shownIn(drawing) {
  const [found, seen] = [[], new Set()]
  const walk = (node) => {
    if (!node || seen.has(node) || stylesOf(drawing).said(node, 'display')?.value === 'none') return
    seen.add(node)
    if (kindOf(node) === 'use') walk(targetOf(drawing, node))
    else if (isDrawn(node) && !isGroup(node)) found.push(node)
    else for (const kid of drawnKids(node)) walk(kid)
  }
  walk(drawing.root)
  return found
}

// strokeOf is how far an element's stroke reaches past its edge, in its own coordinates.
export function strokeOf(drawing, node) {
  const styles = stylesOf(drawing)
  const paint = styles.get(node, 'stroke')
  if (paint === 'none' || paint === 'transparent') return 0
  return (length(styles.get(node, 'stroke-width')) ?? 1) / 2
}

// common is what two boxes share; null where that is nothing.
export const common = (one, by) => {
  const [x, y] = [Math.max(one.x, by.x), Math.max(one.y, by.y)]
  const [width, height] = [Math.min(one.x + one.width, by.x + by.width) - x, Math.min(one.y + one.height, by.y + by.height) - y]
  return width > 0 && height > 0 ? { x, y, width, height } : null
}
// CUTS are the ways to show only a part of an element: a property, and what of it says where.
export const CUTS = { 'clip-path': { kind: 'clipPath', units: 'clipPathUnits' }, mask: { kind: 'mask', units: 'maskContentUnits' } }
// cutterOf is the clip path or the mask of an element, {by, place (the transform that takes what is in it to the
// element's own coordinates)}; null where it has none, or one that goes by the element's size.
export function cutterOf(drawing, node, name) {
  const { kind, units } = CUTS[name]
  const [, id] = /url\(\s*["']?#([^"')]+)/.exec(stylesOf(drawing).said(node, name)?.value ?? '') ?? []
  const by = id && drawing.byId(id)
  return by && kindOf(by) === kind && attr(by, units) !== 'objectBoundingBox' ? { by, place: matrix.read(attr(by, 'transform')) ?? matrix.NONE } : null
}

// left is what these leave of an element's box, in the coordinates that it draws in: no more than their own.
function left(drawing, node, all, found, seen) {
  for (const name of Object.keys(CUTS)) {
    const cutter = found && cutterOf(drawing, node, name)
    if (!cutter || seen.has(cutter.by)) continue
    const [place, deeper] = [matrix.mul(all, cutter.place), new Set([...seen, cutter.by])]
    const whole = union(cutter.by.kids.filter(isElement).map((kid) => boxIn(drawing, kid, place, { ink: name === 'mask', seen: deeper })))
    const shown = whole && left(drawing, cutter.by, place, whole, deeper)
    found = shown && common(found, shown)
  }
  return found
}

// boxIn is the box around what an element draws, in the coordinates of a transform; null when it draws nothing. ink
// is what one sees of it: its strokes too, and no more than a clip path leaves.
export function boxIn(drawing, node, m, { ink = false, seen = new Set() } = {}) {
  if (UNSEEN.has(kindOf(node)) || stylesOf(drawing).said(node, 'display')?.value === 'none') return null
  const all = node === drawing.root ? m : matrix.mul(m, ownMatrix(drawing, node))
  const found = wholeIn(drawing, node, all, { ink, seen })
  return ink ? left(drawing, node, all, found, seen) : found
}
function wholeIn(drawing, node, all, { ink, seen }) {
  const kind = kindOf(node)
  const around = (path) => {
    if (!path?.length) return null
    const moved = transform(path, all)
    const found = box(moved)
    const half = found && ink ? strokeOf(drawing, node) * matrix.evenScale(all) : 0
    if (!half) return found
    if (!isShape(node) || !matrix.isEven(all)) return grown(found, half)
    const said = (name) => stylesOf(drawing).get(node, name)
    return union([found, strokeBox(moved, half, { cap: said('stroke-linecap'), join: said('stroke-linejoin'), limit: Number(said('stroke-miterlimit')) || 4 })])
  }
  if (HOLDS.has(kind)) return union(node.kids.filter(isElement).map((kid) => boxIn(drawing, kid, all, { ink, seen })))
  if (isShape(node)) return around(pathOf(drawing, node))
  if (kind === 'text') {
    const found = textBox(drawing, node)
    return found && around(corners(found))
  }
  const view = viewOf(drawing)
  const size = (name, whole) => length(attr(node, name), whole)
  const at = { x: size('x', view.width) ?? 0, y: size('y', view.height) ?? 0, width: size('width', view.width), height: size('height', view.height) }
  if (kind === 'image' || kind === 'foreignObject') return at.width > 0 && at.height > 0 ? box(transform(corners(at), all)) : null
  if (kind !== 'use') return null
  const target = targetOf(drawing, node)
  if (!target || seen.has(target)) return null
  const deeper = { ink, seen: new Set([...seen, target]) }
  const moved = matrix.mul(all, matrix.translate(at.x, at.y))
  if (kindOf(target) !== 'symbol') return boxIn(drawing, target, moved, deeper)
  const inner = readView(attr(target, 'viewBox'))
  const into = inner ? matrix.mul(moved, fitted(inner, { width: at.width ?? view.width, height: at.height ?? view.height }, attr(target, 'preserveAspectRatio'))) : moved
  return union(target.kids.filter(isElement).map((kid) => boxIn(drawing, kid, into, deeper)))
}

const cache = new WeakMap()
// boxOf is the box around what an element draws, in the drawing's own coordinates.
export function boxOf(drawing, node, { ink = false } = {}) {
  if (!cache.has(node)) cache.set(node, {})
  const known = cache.get(node)
  const key = ink ? 'ink' : 'box'
  if (known[key] === undefined) known[key] = boxIn(drawing, node, node === drawing.root ? matrix.NONE : aroundOf(drawing, node), { ink })
  return known[key]
}
