// edit.js: what a person does to the elements they picked, and an AI with its tools: move, size, turn, flip, order, group,
// join. Each works on a Draft (drawing.js) and writes a change as a person who knows SVG would: numbers in the shape
// itself where that says it, a transform where nothing else does.
import * as matrix from '../geo/matrix.js'
import { digitsFor, length, number } from '../geo/number.js'
import { areas, box as extent, curves, flat, partsOf, shift, transform, within, write } from '../geo/path.js'
import { pointsOf } from '../geo/shapes.js'
import { together } from '../geo/together.js'
import { decimalsOf } from './decimals.js'
import { Change, Draft, unitOf } from './drawing.js'
import { pin } from './gradient.js'
import { animated, enclose, held, holds, shownBy, stays, store } from './held.js'
import { aroundOf, boxIn, boxOf, common, drawnKids, fitted, insideOf, isGroup, isShape, kindOf, pathOf, readView, targetOf, union, viewOf } from './measure.js'
import { dress, dressAll, INITIAL, inherits, isProperty, stylesOf } from './style.js'
import * as css from '../~kit/css.js'
import { attr, isElement, parse, walk } from './xml.js'

const GEOMETRY = {
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
  path: ['d'],
}

const transformOf = (change, node) => matrix.read(change.now(node, 'transform')) ?? matrix.NONE

const setTransform = (change, node, m, by) => {
  const fit = decimalsOf(change.drawing)
  return change.set(node, 'transform', matrix.write(m, fit.own(node, 'transform', by), fit.reach(node)) || null)
}

// upright says that a transform moves and sizes only, and quarter that it turns by a right angle on top.
const upright = (m) => Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9
const quarter = (m) => Math.abs(m[0]) < 1e-9 && Math.abs(m[3]) < 1e-9
const onlyMoves = (m) => upright(m) && Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[3] - 1) < 1e-9

// tied says that an element is painted with, cut by or filtered through something that would not come along when its
// numbers do what m says: what stands in its own coordinates (a gradient in userSpaceOnUse, a clip path) never does, and
// what goes by its box does not turn or flip with it. Nor do dashes, where the shape itself says where they begin.
export function tied(drawing, node, m = matrix.NONE) {
  const styles = stylesOf(drawing)
  const straight = upright(m) && m[0] > 0 && m[3] > 0
  if (!straight && /^(rect|circle|ellipse)$/.test(kindOf(node)) && ['stroke', 'stroke-dasharray'].every((name) => styles.get(node, name) !== 'none')) return true
  return ['fill', 'stroke', 'clip-path', 'mask', 'filter'].some((name) => {
    const id = /url\(\s*["']?#([^"')\s]+)/.exec(styles.get(node, name))?.[1]
    const by = id && drawing.byId(id)
    if (!by) return false
    if (!straight) return true
    const units = { linearGradient: 'gradientUnits', radialGradient: 'gradientUnits', pattern: 'patternUnits', clipPath: 'clipPathUnits', mask: 'maskContentUnits', filter: 'filterUnits' }[kindOf(by)]
    const usual = /^(clipPath|mask)$/.test(kindOf(by)) ? 'userSpaceOnUse' : 'objectBoundingBox'
    return (attr(by, units) ?? usual) === 'userSpaceOnUse'
  })
}

const LEAST = 1e-3 // of its size, for which an element still gets decimals of its own

// bake has an element's own numbers do what a transform says, m being said inside the element. It answers false when they
// cannot. whole says that what is not a place goes along: the corners' rounding; by is how much larger the drawing's page
// gets with it, which says how many decimals a number needs then.
function bake(change, node, m, { whole = false, by = Math.max(LEAST, Math.min(1, matrix.evenScale(m))) } = {}) {
  const { drawing } = change
  const kind = kindOf(node)
  const view = viewOf(drawing)
  const digits = decimalsOf(drawing).inside(node, by)
  const n = (v) => number(v, digits)
  const across = (name) => length(change.now(node, name), view.width) ?? 0
  const down = (name) => length(change.now(node, name), view.height) ?? 0
  // put writes a number; a 0 that was not written stays so.
  const put = (name, value, one = node) => (n(value) === '0' && change.now(one, name) === undefined ? change : change.set(one, name, n(value)))
  const place = (x, y, [px, py]) => {
    put(x, px)
    put(y, py)
  }
  if (kind === 'path') {
    change.set(node, 'd', onlyMoves(m) ? shift(attr(node, 'd') ?? '', m[4], m[5], digits) : write(transform(pathOf(drawing, node), m), digits))
    return true
  }
  if (kind === 'line') {
    place('x1', 'y1', matrix.apply(m, [across('x1'), down('y1')]))
    place('x2', 'y2', matrix.apply(m, [across('x2'), down('y2')]))
    return true
  }
  if (kind === 'polyline' || kind === 'polygon') {
    change.set(node, 'points', pointsOf(attr(node, 'points')).map((p) => matrix.apply(m, p).map(n).join(',')).join(' '))
    return true
  }
  if (kind === 'circle') {
    if (!matrix.isEven(m) && !upright(m)) return false
    const r = length(attr(node, 'r'), Math.hypot(view.width, view.height) / Math.SQRT2) ?? 0
    place('cx', 'cy', matrix.apply(m, [across('cx'), down('cy')]))
    if (matrix.isEven(m)) put('r', r * matrix.evenScale(m))
    else change.name(node, node.name.replace('circle', 'ellipse')).sets(node, { r: null, rx: n(r * Math.abs(m[0])), ry: n(r * Math.abs(m[3])) })
    return true
  }
  if (kind === 'ellipse') {
    if (!upright(m) && !quarter(m)) return false
    const [rx, ry] = [across('rx') || down('ry'), down('ry') || across('rx')]
    place('cx', 'cy', matrix.apply(m, [across('cx'), down('cy')]))
    change.sets(node, upright(m) ? { rx: n(rx * Math.abs(m[0])), ry: n(ry * Math.abs(m[3])) } : { rx: n(ry * Math.abs(m[2])), ry: n(rx * Math.abs(m[1])) })
    return true
  }
  const boxed = /^(rect|image|foreignObject|svg)$/.test(kind)
  if (boxed) {
    if (!upright(m) && !(quarter(m) && kind === 'rect')) return false
    // A picture is not flipped by its numbers.
    if (kind !== 'rect' && (m[0] < 0 || m[3] < 0)) return false
    const [x, y, w, h] = [across('x'), down('y'), across('width'), down('height')]
    const [a, b] = [matrix.apply(m, [x, y]), matrix.apply(m, [x + w, y + h])]
    place('x', 'y', [Math.min(a[0], b[0]), Math.min(a[1], b[1])])
    if (!onlyMoves(m)) {
      change.sets(node, { width: n(Math.abs(b[0] - a[0])), height: n(Math.abs(b[1] - a[1])) })
      if (kind === 'image' && Math.abs(Math.abs(m[0]) - Math.abs(m[3])) > 1e-6) change.set(node, 'preserveAspectRatio', 'none')
      if (whole) for (const name of ['rx', 'ry']) if (attr(node, name) !== undefined) put(name, across(name) * matrix.evenScale(m))
      if (quarter(m) && attr(node, 'rx') !== undefined && attr(node, 'ry') !== undefined) change.sets(node, { rx: change.now(node, 'ry'), ry: change.now(node, 'rx') })
    }
    return true
  }
  if (kind === 'use') {
    if (!onlyMoves(m)) return false
    place('x', 'y', [across('x') + m[4], down('y') + m[5]])
    return true
  }
  if (kind === 'text') {
    // A place for each letter, or one counted in letters, does not go with a number.
    const plain = (text) => text === undefined || (!/[\s,]\S/.test(text.trim()) && length(text) !== undefined && !/em\s*$/.test(text))
    const parts = [node, ...node.kids.filter((kid) => isElement(kid) && kindOf(kid) === 'tspan')]
    if (!upright(m) || !(m[0] > 0) || Math.abs(m[0] - m[3]) > 1e-9 || parts.some((one) => ['x', 'y', 'dx', 'dy'].some((name) => !plain(attr(one, name))))) return false
    const styles = stylesOf(drawing)
    for (const one of parts) {
      for (const [name, far] of [['x', m[4]], ['y', m[5]]]) {
        const at = length(attr(one, name))
        if (one === node || at !== undefined) put(name, (at ?? 0) * m[0] + far, one)
      }
      if (onlyMoves(m)) continue
      for (const name of ['dx', 'dy']) if (attr(one, name) !== undefined) put(name, length(attr(one, name)) * m[0], one)
      for (const name of ['letter-spacing', 'word-spacing']) {
        const own = one === node || styles.said(one, name) ? styles.get(one, name) : undefined
        if (length(own) && !/e[mx]\s*$/.test(own)) dress(change, one, name, n(length(own) * m[0]))
      }
      if (one === node || styles.said(one, 'font-size')) dress(change, one, 'font-size', n((length(styles.get(one, 'font-size')) ?? 16) * m[0]))
    }
    return true
  }
  return false
}

// thicken has the strokes of elements go along with a change of their size: each says so itself, or, where they are all
// that is drawn in one that is given, that does, or whoever in it says it now.
export function thicken(change, nodes, by, top = null) {
  const styles = stylesOf(change.drawing)
  const lined = Math.abs(by - 1) < 1e-9 ? [] : nodes.filter((node) => styles.get(node, 'stroke') !== 'none')
  const grown = (node, text) => text.trim().split(/[\s,]+/).map((v) => number((length(v) ?? 1) * by, decimalsOf(change.drawing).inside(node))).join(' ')
  for (const name of ['stroke-width', 'stroke-dasharray', 'stroke-dashoffset']) {
    const all = lined.map((node) => [node, styles.get(node, name)]).filter(([, value]) => value !== INITIAL[name] || name === 'stroke-width').map(([node, value]) => [node, grown(node, value)])
    if (top) dressAll(change, all, name, top)
    else for (const [node, value] of all) dress(change, node, name, value)
  }
}

// place has an element do what a transform says, m being said around it: beside it, in its parent's coordinates. whole
// says that roundings grow with it, and strokes too unless they are seen to elsewhere (strokes: false). It answers
// whether the element's numbers say it all now, with no transform for it.
export function place(change, node, m, { whole = false, strokes = whole } = {}) {
  const lines = []
  const all = inPlace(change, node, m, { whole, strokes, lines })
  thicken(change, lines, matrix.evenScale(m), all ? node : null)
  return all
}

// inPlace is place, but for the shapes whose strokes have to go along: it puts them on the list.
function inPlace(change, node, m, { whole, strokes, lines }) {
  if (matrix.isNone(m)) return true
  const { drawing } = change
  const own = transformOf(change, node)
  const back = matrix.invert(own)
  const inner = back && matrix.mul(matrix.mul(back, m), own)
  const loose = !tied(drawing, node, onlyMoves(m) ? matrix.NONE : (inner ?? m))
  if (onlyMoves(m)) {
    // The element moves in its own numbers, and what turns it turns about a point that moved along.
    if (loose && !/^(g|a|switch)$/.test(kindOf(node)) && bake(change, node, m)) {
      if (!matrix.isNone(own)) setTransform(change, node, matrix.mul(matrix.mul(m, own), matrix.invert(m)))
      return true
    }
    setTransform(change, node, matrix.mul(m, own))
    return false
  }
  // A turn is kept as one, so that it can be seen and taken back, but for a right angle.
  const turns = !upright(m) && !quarter(m)
  if (loose && inner && isGroup(node) && kindOf(node) !== 'svg' && !turns && !holds(drawing, node)) return drawnKids(node).map((kid) => inPlace(change, kid, inner, { whole, strokes, lines })).every(Boolean)
  // A stroke that grows more one way than the other takes a transform.
  const skews = strokes && !matrix.isEven(m) && stylesOf(drawing).get(node, 'stroke') !== 'none'
  if (loose && inner && !turns && !skews && bake(change, node, inner, { whole })) {
    if (strokes) lines.push(node)
    return true
  }
  setTransform(change, node, matrix.mul(m, own))
  return false
}

// placeAll does it to elements by a transform that is said in the drawing's own coordinates.
function placeAll(draft, keys, m, how) {
  if (matrix.isNone(m)) return
  const own = held(draft, keys)
  draft.do((change, drawing) => {
    for (const node of topmost(draft.nodes(own))) {
      const around = aroundOf(drawing, node)
      const back = matrix.invert(around)
      if (back) place(change, node, matrix.mul(matrix.mul(back, m), around), how)
    }
  })
}

// topmost leaves out the elements that are inside another of the list.
export const topmost = (nodes) => {
  const all = new Set(nodes)
  return nodes.filter((node) => {
    for (let up = node.parent; up; up = up.parent) if (all.has(up)) return false
    return true
  })
}

export const boxOfAll = (drawing, nodes, how) => union(nodes.map((node) => boxOf(drawing, node, how)))
export const middleOf = (b) => [b.x + b.width / 2, b.y + b.height / 2]

export const move = (draft, keys, dx, dy) => placeAll(draft, keys, matrix.translate(dx, dy))

export function turn(draft, keys, degrees, about = null) {
  const box = boxOfAll(draft.drawing, draft.nodes(keys))
  if (box || about) placeAll(draft, keys, matrix.rotate(degrees, about ?? middleOf(box)))
}

export function flip(draft, keys, axis) {
  const box = boxOfAll(draft.drawing, draft.nodes(keys))
  if (box) placeAll(draft, keys, matrix.scale(axis === 'x' ? -1 : 1, axis === 'x' ? 1 : -1, middleOf(box)))
}

// stretched is the transform that takes one box to another; a side of no length stays as it is.
export function stretched(from, to) {
  const [sx, sy] = [from.width > 1e-9 ? to.width / from.width : 1, from.height > 1e-9 ? to.height / from.height : 1]
  return [sx, 0, 0, sy, to.x - from.x * sx, to.y - from.y * sy]
}

// resize takes the box around elements to another.
export const resize = (draft, keys, from, to, how) => placeAll(draft, keys, stretched(from, to), how)

// reshape sizes one element along its own sides, which may be turned: the boxes are said inside it.
export function reshape(draft, key, from, to) {
  const [around] = held(draft, [key])
  draft.do((change, drawing) => {
    const node = drawing.get(key)
    const own = transformOf(change, node)
    const m = stretched(from, to)
    if (around !== key) {
      const inside = matrix.mul(transformOf(change, drawing.get(around)), own)
      place(change, drawing.get(around), matrix.mul(matrix.mul(inside, m), matrix.invert(inside) ?? matrix.NONE))
    } else if (tied(drawing, node, m) || !bake(change, node, m)) setTransform(change, node, matrix.mul(own, m))
  })
}

// ---- where they lie

// align brings elements to a side or the middle of a box: the one around them all, or the drawing's for a single one.
export function align(draft, keys, to) {
  const own = held(draft, keys)
  draft.do((change, drawing) => {
    const nodes = topmost(draft.nodes(own))
    const all = nodes.length > 1 ? boxOfAll(drawing, nodes) : viewOf(drawing)
    for (const node of nodes) {
      const box = boxOf(drawing, node)
      if (!box) continue
      const by = {
        left: [all.x - box.x, 0],
        center: [all.x + all.width / 2 - box.x - box.width / 2, 0],
        right: [all.x + all.width - box.x - box.width, 0],
        top: [0, all.y - box.y],
        middle: [0, all.y + all.height / 2 - box.y - box.height / 2],
        bottom: [0, all.y + all.height - box.y - box.height],
      }[to]
      const around = aroundOf(drawing, node)
      place(change, node, matrix.mul(matrix.mul(matrix.invert(around), matrix.translate(...by)), around))
    }
  })
}

// spread gives three or more elements the same room between each two.
export function spread(draft, keys, axis) {
  const [at, long] = axis === 'x' ? ['x', 'width'] : ['y', 'height']
  const own = held(draft, keys)
  draft.do((change, drawing) => {
    const all = topmost(draft.nodes(own)).map((node) => ({ node, box: boxOf(drawing, node) })).filter(({ box }) => box).sort((a, b) => a.box[at] + a.box[long] / 2 - b.box[at] - b.box[long] / 2)
    if (all.length < 3) return
    const [first, last] = [all[0].box, all.at(-1).box]
    const room = (last[at] + last[long] - first[at] - all.reduce((sum, { box }) => sum + box[long], 0)) / (all.length - 1)
    let next = first[at]
    for (const { node, box } of all) {
      const by = next - box[at]
      const around = aroundOf(drawing, node)
      place(change, node, matrix.mul(matrix.mul(matrix.invert(around), matrix.translate(axis === 'x' ? by : 0, axis === 'x' ? 0 : by)), around))
      next += box[long] + room
    }
  })
}

// reorder puts elements over or under the others beside them: front, back, up, down (by one).
export function reorder(draft, keys, to) {
  const nodes = topmost(draft.nodes(keys))
  for (const parent of new Set(nodes.map((node) => node.parent.key))) {
    draft.do((change, drawing) => {
      const beside = drawnKids(drawing.get(parent))
      const own = beside.filter((node) => keys.includes(node.key))
      const rest = beside.filter((node) => !own.includes(node))
      if (!rest.length) return
      const first = beside.indexOf(own[0])
      const last = beside.indexOf(own.at(-1))
      const at = { front: rest.length, back: 0, up: rest.filter((node) => beside.indexOf(node) <= last + 1).length, down: Math.max(0, rest.filter((node) => beside.indexOf(node) < first).length - 1) }[to]
      const now = [...rest.slice(0, at), ...own, ...rest.slice(at)]
      if (now.every((node, i) => node === beside[i])) return
      const kids = drawing.get(parent).kids.filter(isElement)
      change.move(own, drawing.get(parent), rest[at] ? kids.indexOf(rest[at]) : kids.length)
    })
  }
}

// ---- elements in another place of the tree

// looks is what an element takes from those around it: what it would lose elsewhere.
const LOOKS = Object.keys(INITIAL).filter((name) => inherits(name) && isProperty(name))

// settle has an element look the same once it stands in another parent: it brings what it took from the old one, and
// its place. Two changes on a draft: this one, then the move.
function settle(change, node, into) {
  const { drawing } = change
  const styles = stylesOf(drawing)
  for (const name of LOOKS) {
    if (styles.said(node, name)) continue
    const [now, then] = [styles.get(node.parent, name), styles.get(into, name)]
    if (now !== then) dress(change, node, name, now)
  }
  const back = matrix.invert(insideOf(drawing, into))
  if (back) place(change, node, matrix.mul(back, aroundOf(drawing, node)))
}

// moveInto puts elements inside another one, before its element at an index, where they looked and lay.
export function moveInto(draft, keys, into, index = Infinity) {
  const before = draft.get(into).kids.filter(isElement)[index]?.key
  const own = held(draft, topmost(draft.nodes(keys)).filter((node) => node.parent.key !== into).map((node) => node.key))
  const nodes = topmost(draft.nodes([...new Set([...own, ...keys])])).filter((node) => {
    for (let up = draft.get(into); up; up = up.parent) if (up === node) return false
    return true
  })
  if (!nodes.length) return
  draft.do((change, drawing) => nodes.filter((node) => node.parent.key !== into).forEach((node) => settle(change, node, drawing.get(into))))
  draft.do((change, drawing) => {
    const parent = drawing.get(into)
    const kids = parent.kids.filter(isElement)
    // Its place is told by the first of those behind it that stays.
    const stay = before ? kids.slice(kids.findIndex((kid) => kid.key === before)).find((kid) => !nodes.some((node) => node.key === kid.key)) : undefined
    change.move(nodes.map((node) => drawing.get(node.key)), parent, stay ? kids.indexOf(stay) : kids.length)
  })
}

// group puts elements into a new group, which it answers.
export function group(draft, keys) {
  const nodes = topmost(draft.nodes(keys))
  if (!nodes.length) return null
  const into = nodes.at(-1).parent.key
  const others = nodes.filter((node) => node.parent.key !== into).map((node) => node.key)
  if (others.length) {
    const last = nodes.at(-1).key
    moveInto(draft, others, into, draft.get(into).kids.filter(isElement).findIndex((kid) => kid.key === last))
  }
  const [first] = nodes
  draft.do((change) => change.group(draft.nodes(nodes.map((node) => node.key)), '<g>'))
  return draft.get(first.key).parent.key
}

const CARRIED = ['clip-path', 'mask', 'filter', 'mix-blend-mode']

// ungroup takes groups apart: what they said of their elements, the elements say themselves, or a group around one that
// cannot. One that is animated stays: that is said of it as a whole. It answers these elements.
export function ungroup(draft, keys) {
  const out = []
  let left = new Set(keys.filter((key) => draft.get(key) && kindOf(draft.get(key)) === 'g' && !animated(draft.drawing, draft.get(key))))
  while (left.size) {
    // One in another is taken apart after it.
    const now = [...left].filter((key) => {
      for (let up = draft.get(key).parent; up; up = up.parent) if (left.has(up.key)) return false
      return true
    })
    leaveCopies(draft, now)
    const cannot = now.flatMap((key) => unable(draft.drawing, draft.get(key)))
    if (cannot.length) enclose(draft, cannot.map((node) => node.key))
    draft.do((change, drawing) => {
      const styles = stylesOf(drawing)
      for (const own of now.map((key) => drawing.get(key))) {
        for (const kid of drawnKids(own)) {
          out.push(kid.key)
          for (const name of LOOKS) {
            const said = styles.said(own, name)
            if (said && !styles.said(kid, name)) dress(change, kid, name, said.value)
          }
          const see = styles.number(own, 'opacity') * styles.number(kid, 'opacity')
          if (styles.said(own, 'opacity')) dress(change, kid, 'opacity', number(see, 2))
          for (const name of CARRIED) if (styles.said(own, name) && !styles.said(kid, name)) dress(change, kid, name, styles.said(own, name).value)
        }
      }
    })
    // Once they say what they are painted and cut by themselves, it is known whether their numbers can do what the group did.
    draft.do((change, drawing) => {
      for (const own of now.map((key) => drawing.get(key))) {
        const m = transformOf(change, own)
        for (const kid of drawnKids(own)) place(change, kid, m, { whole: true })
      }
    })
    draft.do((change, drawing) => now.forEach((key) => change.ungroup(drawing.get(key))))
    left = new Set([...left].filter((key) => !now.includes(key)))
  }
  return out.filter((key) => draft.get(key))
}

// unable are the elements of a group that cannot say themselves what it says of them: one that stays as it is, and one
// that is cut already, or stands elsewhere than what the group is cut by.
function unable(drawing, group) {
  const styles = stylesOf(drawing)
  const said = (node, names) => names.some((name) => styles.said(node, name))
  const cut = said(group, CARRIED)
  const says = cut || said(group, [...LOOKS, 'opacity']) || attr(group, 'transform') !== undefined
  // What a <use> says of its place is a transform too.
  const elsewhere = (kid) => attr(kid, 'transform') !== undefined || (kindOf(kid) === 'use' && ['x', 'y'].some((name) => length(attr(kid, name))))
  return drawnKids(group).filter((kid) => (says && stays(drawing, kid)) || (cut && (said(kid, CARRIED) || elsewhere(kid))))
}

// leaveCopies has what draws a group again elsewhere draw one in the <defs>: the group that stands there can go.
function leaveCopies(draft, keys) {
  for (const key of keys) {
    if (!shownBy(draft.drawing).has(draft.get(key))) continue
    draft.do((change, drawing) => {
      const node = drawing.get(key)
      const ids = idsFor(drawing, node)
      const next = (name, value) => (name === 'id' ? (ids.get(value) ?? value) : value.replace(/(url\(\s*["']?#|^#)([^"')\s]+)/g, (all, link, to) => link + (ids.get(to) ?? to)))
      walk(node, (one) => one.attrs.forEach(({ name, value }) => void (next(name, value) !== value && change.set(one, name, next(name, value)))))
      store(change, [drawing.source(node)])
    })
  }
}

// detach makes what a <use> draws elements of their own, which no longer follow the one that it is a copy of. It answers
// them.
export function detach(draft, keys) {
  return keys.flatMap((key) => {
    const { drawing } = draft
    const node = drawing.get(key)
    const target = targetOf(drawing, node)
    if (!target) throw new Error('What it is a copy of is not in this drawing')
    const view = viewOf(drawing)
    const at = (name, whole) => length(attr(node, name), whole)
    let place = matrix.mul(matrix.read(attr(node, 'transform')) ?? matrix.NONE, matrix.translate(at('x', view.width) ?? 0, at('y', view.height) ?? 0))
    let text = drawing.source(target)
    if (kindOf(target) === 'symbol') {
      const own = readView(attr(target, 'viewBox'))
      const size = { width: at('width', view.width) ?? view.width, height: at('height', view.height) ?? view.height }
      const said = (names) => target.attrs.filter(({ name }) => names(name)).map((a) => ` ${drawing.text.slice(a.from, a.to)}`).join('')
      const drawn = own && union(target.kids.filter(isElement).map((kid) => boxIn(drawing, kid, matrix.NONE, { ink: true })))
      // A symbol shows no more than its view.
      const cut = drawn && (drawn.x < own.x - 1e-6 || drawn.y < own.y - 1e-6 || drawn.x + drawn.width > own.x + own.width + 1e-6 || drawn.y + drawn.height > own.y + own.height + 1e-6)
      if (own && !cut) place = matrix.mul(place, fitted(own, size, attr(target, 'preserveAspectRatio')))
      const rest = said((name) => isProperty(name) || /^(class|style)$/.test(name) || (cut && /^(viewBox|preserveAspectRatio)$/.test(name)))
      text = `${cut ? `<svg width="${number(size.width)}" height="${number(size.height)}"` : '<g'}${rest}>${drawing.text.slice(target.head, target.tail)}</${cut ? 'svg' : 'g'}>`
    }
    const says = node.attrs.filter(({ name }) => !/^((xlink:)?href|x|y|width|height|transform|id)$/.test(name)).map((a) => ` ${drawing.text.slice(a.from, a.to)}`).join('')
    const fit = decimalsOf(drawing)
    const move = matrix.write(place, fit.own(node, 'transform'), fit.reach(target))
    const id = attr(node, 'id')
    draft.do((change) => change.replace(node, freshIds(drawing, `<g${says}${move && ` transform="${move}"`}>${text}</g>`), [[key, 0]]))
    if (id) draft.do((change, now) => change.set(now.get(key), 'id', id))
    // One thing needs no group around it: neither that of the copy, nor that of a symbol.
    let own = key
    for (let n = kindOf(target) === 'symbol' ? 2 : 1; n > 0; n--) {
      const [only, second] = drawnKids(draft.get(own))
      if (!only || second || kindOf(draft.get(own)) !== 'g') break
      ungroup(draft, [own])
      own = only.key
    }
    if (id && draft.get(own) && !draft.drawing.byId(id)) draft.do((change, now) => change.set(now.get(own), 'id', id))
    return [own]
  })
}

// remove deletes elements. One that others draw again goes on being there for them, where it is not drawn itself.
export function remove(draft, keys) {
  const { drawing } = draft
  const nodes = topmost(draft.nodes(keys)).filter((node) => node !== drawing.root)
  const goes = (node) => nodes.some((one) => one === node || inside(node, one))
  const stay = [...shownBy(drawing, { after: true })].filter(([node, by]) => goes(node) && by.some((one) => !goes(one))).map(([node]) => node)
  const texts = topmost(stay).map((node) => drawing.source(node))
  draft.do((change) => change.remove(...nodes))
  if (texts.length) draft.do((change) => store(change, texts))
}

// ---- new ones

// idsFor are the new ids for those of an element and all in it that a drawing has already: Map(id -> the new one).
function idsFor(drawing, root) {
  const own = new Set()
  walk(root, (node) => void own.add(attr(node, 'id')))
  const next = new Map()
  for (const id of own) {
    if (id === undefined || !drawing.byId(id)) continue
    let n = 2
    while (drawing.byId(`${id}-${n}`) || own.has(`${id}-${n}`)) n++
    next.set(id, `${id}-${n}`)
    own.add(`${id}-${n}`)
  }
  return next
}

// freshIds gives markup that comes into a drawing ids that nobody there has, and has its own references follow.
export function freshIds(drawing, markup) {
  const { root, problem } = parse(`<g>${markup}</g>`)
  if (problem) throw new Error(`This is no SVG: ${problem.say}`)
  const taken = idsFor(drawing, root)
  if (!taken.size) return markup
  return markup.replace(/\b(id=)(["'])([^"']+)\2|(url\(\s*["']?#|href=["']#)([^"')\s]+)/g, (all, own, quote, id, link, to) => (own ? `${own}${quote}${taken.get(id) ?? id}${quote}` : `${link}${taken.get(to) ?? to}`))
}

// add puts markup into the drawing, over all else of a parent (the drawing itself), and answers the keys of what it is.
export function add(draft, markup, { into = draft.drawing.root.key, index = Infinity } = {}) {
  const before = new Set(draft.drawing.elements.keys())
  const texts = [markup].flat().map((one) => freshIds(draft.drawing, one.trim()))
  draft.do((change, drawing) => change.insert(drawing.get(into), index, texts))
  return draft.get(into).kids.filter((kid) => isElement(kid) && !before.has(kid.key)).map((kid) => kid.key)
}

// copyOf is elements as markup that stands by itself in another drawing: with what they take from around them.
export function copyOf(drawing, nodes) {
  const defs = new Map()
  const need = (node) => {
    walk(node, (one) => {
      for (const { value } of one.attrs) {
        for (const [, a, b] of value.matchAll(/url\(\s*["']?#([^"')\s]+)|^#(.+)$/g)) {
          const target = drawing.byId(a ?? b)
          if (!target || defs.has(target)) continue
          defs.set(target, drawing.elsewhere(target))
          need(target)
        }
      }
    })
  }
  const texts = topmost(nodes).map((node) => {
    need(node)
    const alone = new Draft(drawing)
    alone.do((change) => settle(change, node, drawing.root))
    return alone.drawing.elsewhere(alone.get(node.key))
  })
  return { markup: texts, defs: [...defs].filter(([target]) => !topmost(nodes).some((node) => node === target || inside(target, node))).map(([, text]) => text) }
}
const inside = (node, other) => {
  for (let up = node.parent; up; up = up.parent) if (up === other) return true
  return false
}

// duplicate puts a copy of elements over them, or over those of after, one for each of them, moved by a little, and
// answers the copies.
export function duplicate(draft, keys, by = [0, 0], after = null) {
  const out = []
  for (const [i, node] of topmost(draft.nodes(keys)).entries()) {
    const under = draft.get(after?.[i] ?? node.key)
    const at = under.parent.kids.filter(isElement).indexOf(under) + 1
    out.push(...add(draft, draft.drawing.source(draft.get(node.key)), { into: under.parent.key, index: at }))
  }
  if (by[0] || by[1]) move(draft, out, ...by)
  return out
}

// ---- shapes as paths

// asPath makes a shape a path of the same look.
export function asPath(draft, key) {
  draft.do((change, drawing) => {
    const node = drawing.get(key)
    const kind = kindOf(node)
    if (kind === 'path' || !isShape(node)) return
    const d = write(pathOf(drawing, node), decimalsOf(drawing).inside(node))
    for (const name of GEOMETRY[kind]) change.set(node, name, null)
    change.name(node, node.name.replace(kind, 'path')).set(node, 'd', d)
  })
}

// shapesIn are the shapes that an element is, or shows of what it holds.
const shapesIn = (drawing, node) => {
  if (stylesOf(drawing).said(node, 'display')?.value === 'none') return []
  return isShape(node) ? [node] : isGroup(node) ? drawnKids(node).flatMap((kid) => shapesIn(drawing, kid)) : []
}

// combined are those of some elements that become one shape, the lowest first: shapes, and groups with a shape in them,
// each of which counts as one. Of a group alone it is what it holds.
export function combined(drawing, nodes) {
  const all = topmost(nodes).filter((node) => shapesIn(drawing, node).length)
  return all.length === 1 && isGroup(all[0]) ? combined(drawing, drawnKids(all[0])) : all
}

// combine makes one shape of several: union, subtract (the lowest less the others), intersect, exclude. It takes the look
// of the lowest, or of the highest when they are joined. It answers the new shape's key, null when nothing is left.
export function combine(draft, keys, way) {
  const from = combined(draft.drawing, draft.nodes(keys))
  const outer = topmost(draft.nodes(keys)).filter(isGroup)
  if (from.length < 2) throw new Error('This takes two shapes or more')
  const parts = from.map((node) => shapesIn(draft.drawing, node).map(({ key }) => key))
  const kept = (way === 'subtract' ? parts[0] : parts.at(-1)).at(-1)
  let left = true
  draft.do((change, drawing) => {
    const styles = stylesOf(drawing)
    const said = (key) => {
      const node = drawing.get(key)
      return { commands: transform(curves(pathOf(drawing, node)), insideOf(drawing, node)), even: styles.get(node, 'fill-rule') === 'evenodd' }
    }
    const all = together(way, parts.map((some) => (some.length > 1 ? { commands: together('union', some.map(said)), even: false } : said(some[0]))))
    left = all.length > 0
    if (!left) return
    const node = drawing.get(kept)
    const back = matrix.invert(insideOf(drawing, node))
    const kind = kindOf(node)
    if (kind !== 'path') {
      for (const name of GEOMETRY[kind]) change.set(node, name, null)
      change.name(node, node.name.replace(kind, 'path'))
    }
    change.set(node, 'd', write(transform(all, back), decimalsOf(drawing).inside(node)))
    if (styles.said(node, 'fill-rule')) dress(change, node, 'fill-rule', null)
  })
  remove(draft, parts.flat().filter((key) => !left || key !== kept))
  // A group that is left with nothing goes, and one that is left with the new shape alone becomes it.
  for (const { key } of outer) {
    const groups = []
    walk(draft.get(key), (node) => void groups.unshift(node.key))
    remove(draft, groups.filter((one) => kindOf(draft.get(one)) === 'g' && !contentsOf(draft.get(one)).length))
    const own = draft.get(key)
    if (!own || kindOf(own) !== 'g' || own.kids.filter(isElement).length > 1 || own.kids.find(isElement)?.key !== kept) continue
    const id = attr(own, 'id')
    ungroup(draft, [key])
    if (id && !draft.get(key) && !attr(draft.get(kept), 'id')) draft.do((change, drawing) => change.set(drawing.get(kept), 'id', id))
  }
  return left ? kept : null
}

// contentsOf are the shapes, words and pictures in an element, however deep.
const contentsOf = (node) => drawnKids(node).flatMap((kid) => (isGroup(kid) ? contentsOf(kid) : [kid]))

// partsApart are the parts of a path that stand apart, each as commands. What lies on another part stays with it: a hole
// that it cuts, or something that shows no more than the part does. So do two that lie across each other, where one cuts
// the other or its line shows on it.
const apart = new WeakMap()
export function partsApart(drawing, node) {
  if (!apart.has(node)) apart.set(node, findParts(drawing, node))
  return apart.get(node)
}

function findParts(drawing, node) {
  const styles = stylesOf(drawing)
  const parts = partsOf(pathOf(drawing, node))
  if (parts.length < 2 || styles.get(node, 'fill') === 'none') return parts
  const rings = parts.map((part, i) => {
    const own = extent(part) ?? { x: 0, y: 0, width: 0, height: 0 }
    const tolerance = Math.hypot(own.width, own.height) / 200 || 1
    return { i, box: own, points: flat(part, tolerance)[0], size: areas(part, tolerance)[0] ?? 0 }
  })
  const large = rings.toSorted((a, b) => Math.abs(b.size) - Math.abs(a.size))
  const even = styles.get(node, 'fill-rule') === 'evenodd'
  for (const [n, ring] of large.entries()) {
    const under = large.slice(0, n).filter((one) => around(one, ring))
    // How often they go around it says whether the ground there is filled.
    const turns = under.reduce((sum, one) => sum + (even ? 1 : Math.sign(one.size)), 0)
    ring.on = (even ? turns % 2 : turns) ? under.findLast((one) => !one.on) : null
  }
  const plain = styles.get(node, 'stroke') === 'none' && ['opacity', 'fill-opacity'].every((name) => styles.number(node, name) === 1)
  const base = (ring) => {
    while (ring.on) ring = ring.on
    return ring
  }
  for (const [n, one] of large.entries()) {
    for (const other of large.slice(n + 1)) {
      const [a, b] = [base(one), base(other)]
      if (a === b || (plain && !even && Math.sign(one.size) === Math.sign(other.size)) || !across(one, other)) continue
      if (a.i < b.i) b.on = a
      else a.on = b
    }
  }
  return rings.filter((ring) => !ring.on).map((ring) => rings.filter((one) => base(one) === ring).flatMap((one) => parts[one.i]))
}

// around says that one part of a path lies inside another: most of it, as their edges may touch.
function around(outer, inner) {
  const [a, b] = [outer.box, inner.box]
  const slack = 1e-3 * Math.max(a.width, a.height)
  if (a.x > b.x + slack || a.y > b.y + slack || a.x + a.width < b.x + b.width - slack || a.y + a.height < b.y + b.height - slack) return false
  const step = Math.max(1, Math.floor(inner.points.length / 12))
  const some = inner.points.filter((_, i) => i % step === 0)
  return some.filter((point) => within(outer.points, point)).length * 2 > some.length
}

// across says that two parts of a path lie across each other: some of the edge of one is well inside the other, and some
// of it well outside.
const SPOTS = 72 // of an edge that are looked at
function across(one, other) {
  const box = common(one.box, other.box)
  const near = Math.min(...[one.box, other.box].map((b) => Math.max(b.width, b.height))) / 200
  if (!box || Math.min(box.width, box.height) < 2 * near) return false
  return [[one, other], [other, one]].some(([edge, ground]) => {
    let [inner, outer] = [0, 0]
    for (const [x, y, dx, dy] of spots(edge)) {
      const [a, b] = [within(ground.points, [x + dx * near, y + dy * near]), within(ground.points, [x - dx * near, y - dy * near])]
      if (a && b) inner++
      else if (!a && !b) outer++
      if (inner && outer) return true
    }
    return false
  })
}
// spots are places along the edge of a part, evenly spread, each with the way that leads off it.
function spots(ring) {
  ring.spots ??= (() => {
    const { points } = ring
    const sides = points.map((p, i) => [p, points[(i + 1) % points.length]]).map(([p, q]) => [p, q, Math.hypot(q[0] - p[0], q[1] - p[1])]).filter(([, , long]) => long > 0)
    const step = sides.reduce((sum, [, , long]) => sum + long, 0) / SPOTS
    const found = []
    let next = step / 2
    for (const [p, q, long] of sides) {
      for (; next < long; next += step) {
        const t = next / long
        found.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, -(q[1] - p[1]) / long, (q[0] - p[0]) / long])
      }
      next -= long
    }
    return found
  })()
  return ring.spots
}

// breakUp makes one path for each of them, and answers their keys. One that is drawn again elsewhere becomes a group of
// them, which is what is drawn there now. A gradient goes on over them all as it did.
export function breakUp(draft, key) {
  if (partsApart(draft.drawing, draft.get(key)).length < 2) return [key]
  pin(draft, key)
  const node = draft.get(key)
  const parts = partsApart(draft.drawing, node)
  const digits = decimalsOf(draft.drawing).inside(node)
  const open = draft.drawing.source(node)
  const { root } = parse(open)
  const d = root.attrs.find((a) => a.name === 'd')
  const shown = shownBy(draft.drawing, { after: true }).has(node)
  const texts = parts.map((part, i) => {
    const text = open.slice(0, d.valueFrom) + write(part, digits) + open.slice(d.valueTo)
    return i || shown ? text.replace(/\sid=("[^"]*"|'[^']*')/, '') : text
  })
  const before = new Set(draft.drawing.elements.keys())
  const indent = indentBefore(draft.drawing, node)
  const deeper = indent && indent + unitOf(draft.drawing)
  const head = `<g id="${attr(node, 'id')}">${deeper}`
  draft.do((change) => change.replace(node, shown ? `${head}${texts.join(deeper)}${indent}</g>` : texts.join(indent), [[key, shown ? head.length : 0]]))
  return [key, ...draft.get(key).parent.kids.filter((kid) => isElement(kid) && !before.has(kid.key)).map((kid) => kid.key)]
}
const indentBefore = (drawing, node) => /\r?\n[ \t]*$/.exec(drawing.text.slice(0, node.from))?.[0] ?? ''

// ---- the drawing itself

const four = (v, digits = 3) => v.map((n) => number(n, digits).replace(/^(-?)\./, '$10.')).join(' ')

// setView gives a drawing another part of its plane to show, and the size it says it is if it says one: what is in it
// stays where it is. The file's own width and height keep their share.
export function setView(draft, view) {
  draft.do((change, drawing) => {
    const now = viewOf(drawing)
    change.set(drawing.root, 'viewBox', four([view.x, view.y, view.width, view.height]))
    for (const [name, long] of [['width', view.width / now.width], ['height', view.height / now.height]]) {
      const said = attr(drawing.root, name)
      const own = length(said)
      if (own && !/%/.test(said)) change.set(drawing.root, name, number(own * long, 3) + (/[a-z]+\s*$/i.exec(said)?.[0] ?? ''))
    }
  })
}

// Lengths that a drawing says of its strokes and its words, which grow with it.
const LONG = ['stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'letter-spacing', 'word-spacing']
const LINEAR = ['x1', 'y1', 'x2', 'y2']
const RADIAL = ['cx', 'cy', 'r', 'fx', 'fy', 'fr']

// growAll has all of a drawing do an even transform with no turn, in its numbers; false when they cannot say it.
function growAll(change, m) {
  const { drawing } = change
  const [k] = m
  const all = [...drawing.elements.values()]
  if (all.some((node) => /^(use|symbol|pattern|filter|foreignObject|animate\w*|set)$/.test(kindOf(node)))) return false
  const shared = all.filter((node) => /^(linearGradient|radialGradient|clipPath|mask)$/.test(kindOf(node)))
  if (shared.length && all.some((node) => attr(node, 'transform') !== undefined)) return false
  const digits = digitsFor(Math.max(viewOf(drawing).width, viewOf(drawing).height) * k)
  const grown = (text) => text.trim().split(/[\s,]+/).map((v) => (length(v) === undefined ? v : number(length(v) * k, digits))).join(' ')
  for (const node of shared) {
    const kind = kindOf(node)
    if (/Gradient$/.test(kind)) {
      if (attr(node, 'gradientUnits') !== 'userSpaceOnUse') continue
      if (['gradientTransform', 'href', 'xlink:href'].some((name) => attr(node, name) !== undefined)) return false
      for (const name of kind === 'linearGradient' ? LINEAR : RADIAL) {
        const at = length(attr(node, name))
        if (at === undefined) return false
        change.set(node, name, number(at * k + (/^(x|cx|fx)/.test(name) ? m[4] : /^(y|cy|fy)/.test(name) ? m[5] : 0), digits))
      }
    } else if (attr(node, kind === 'mask' ? 'maskContentUnits' : 'clipPathUnits') === 'objectBoundingBox') continue
    else if (!drawnKids(node).every((kid) => grow(change, kid, m))) return false
    else for (const [name, by] of kind === 'mask' ? [['x', m[4]], ['y', m[5]], ['width', 0], ['height', 0]] : []) if (attr(node, 'maskUnits') === 'userSpaceOnUse' && length(attr(node, name)) !== undefined) change.set(node, name, number(length(attr(node, name)) * k + by, digits))
  }
  if (!drawnKids(drawing.root).every((kid) => grow(change, kid, m))) return false
  // What is said of strokes grows where it is said, once.
  const styles = stylesOf(drawing)
  let said = false
  for (const node of all) {
    for (const name of LONG) {
      const own = styles.said(node, name)
      if (!own || own.where === 'rule' || /^(none|normal|inherit)$/.test(own.value)) continue
      if (name === 'stroke-width') said = true
      dress(change, node, name, grown(own.value))
    }
  }
  for (const { node, items } of styles.sheets) {
    for (const item of css.walk(items)) {
      if (item.kind !== 'decl' || !LONG.includes(item.name) || /^(none|normal)$/.test(item.value)) continue
      if (item.name === 'stroke-width') said = true
      change.swap(node.head + item.from, node.head + item.to, grown(item.value))
    }
  }
  if (!said && all.some((node) => isShape(node) && styles.get(node, 'stroke') !== 'none')) change.set(drawing.root, 'stroke-width', number(k, digits))
  return true
}

// grow has an element and all in it do an even transform with no turn, each in its own numbers. What turns or moves
// something goes on doing so, about the same place of it.
function grow(change, node, m) {
  const own = transformOf(change, node)
  const by = matrix.evenScale(m)
  if (!matrix.isNone(own)) setTransform(change, node, matrix.mul(matrix.mul(m, own), matrix.invert(m)), by)
  return isGroup(node) && kindOf(node) !== 'svg' ? drawnKids(node).every((kid) => grow(change, kid, m)) : bake(change, node, m, { whole: true, by })
}

// inNumbers has an element and all in it do a transform with no transform of its own for it.
export function inNumbers(change, node, m) {
  const own = transformOf(change, node)
  const inner = matrix.mul(matrix.mul(matrix.invert(own) ?? matrix.NONE, m), own)
  if (isGroup(node) && kindOf(node) !== 'svg') return drawnKids(node).every((kid) => inNumbers(change, kid, inner))
  return bake(change, node, inner, { whole: true })
}

// scaleTo is by how much rescale makes a drawing larger, and from which box; null when there is nothing to scale.
export function scaleTo(drawing, { width, height }, { margin = 0, tight = false } = {}) {
  const from = (tight && boxOf(drawing, drawing.root, { ink: true })) || viewOf(drawing)
  if (!(from.width > 0 || from.height > 0)) return null
  return { from, k: Math.min((width - 2 * margin) / (from.width || 1e-9), (height - 2 * margin) / (from.height || 1e-9)) }
}

// rescale makes a whole drawing larger or smaller, strokes and all, to fit a size, in its middle. margin is left free
// around it, and tight takes what is drawn as its size, not what the file says.
export function rescale(draft, { width, height }, how) {
  const { drawing } = draft
  const scale = scaleTo(drawing, { width, height }, how)
  if (!scale) return
  const { from, k } = scale
  const m = [k, 0, 0, k, (width - from.width * k) / 2 - from.x * k, (height - from.height * k) / 2 - from.y * k]
  if (!matrix.isNone(m)) {
    const change = new Change(drawing)
    if (growAll(change, m)) draft.drawing = change.done()
    else {
      const kids = drawnKids(drawing.root).map((kid) => kid.key)
      const all = kids.length === 1 && kindOf(drawing.get(kids[0])) === 'g' && !tied(drawing, drawing.get(kids[0])) ? kids[0] : group(draft, kids)
      if (all) draft.do((then, { root }) => setTransform(then, draft.get(all), matrix.mul(m, root && transformOf(then, draft.get(all))))) // else nothing is drawn yet
    }
  }
  draft.do((change, { root }) => {
    change.set(root, 'viewBox', four([0, 0, width, height]))
    for (const [name, value] of [['width', width], ['height', height]]) if (length(attr(root, name)) && !/%/.test(attr(root, name))) change.set(root, name, number(value, 3))
  })
}
