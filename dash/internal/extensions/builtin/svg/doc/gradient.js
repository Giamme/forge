// gradient.js: a shape's paint that goes from one colour to others: which one it has, its stops, and where it goes from
// and to. A gradient that stands in the file for several shapes changes for them all.
import * as matrix from '../geo/matrix.js'
import { length, number } from '../geo/number.js'
import { read, write } from './color.js'
import { decimalsOf } from './decimals.js'
import { store } from './held.js'
import { boxIn, insideOf, kindOf, ownMatrix, viewOf } from './measure.js'
import { dress, stylesOf } from './style.js'
import { attr, isElement, quoted } from './xml.js'

const HREF = /^(xlink:)?href$/
const ONE = { x: 0, y: 0, width: 1, height: 1 }
// Where a gradient goes that does not say it, as parts of the box or of the page.
const USUAL = { x1: 0, y1: 0, x2: 1, y2: 0, cx: 0.5, cy: 0.5, r: 0.5, fx: 0.5, fy: 0.5 }
export const idIn = (value) => /^\s*url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(value ?? '')?.[1] ?? null

// gradientOf is the gradient that a paint names, or null.
export function gradientOf(drawing, value) {
  const node = drawing.byId(idIn(value))
  return node && /^(linear|radial)Gradient$/.test(kindOf(node)) ? node : null
}

const stopNodes = (home) => home.kids.filter((kid) => isElement(kid) && kindOf(kid) === 'stop')

// said finds the first gradient of which something holds: itself, or one that it goes on from.
function said(drawing, node, holds) {
  for (let [at, n] = [node, 0]; at && n < 8; n++) {
    if (holds(at)) return at
    at = drawing.byId(at.attrs.find((a) => HREF.test(a.name))?.value.slice(1))
  }
  return null
}

// holder is where a gradient's stops stand: itself, or the one it takes them from.
const holder = (drawing, node) => said(drawing, node, (one) => stopNodes(one).length) ?? node

const share = (text) => Math.min(1, Math.max(0, (parseFloat(text) || 0) * (/%\s*$/.test(text ?? '') ? 0.01 : 1)))

// stopsOf lists a gradient's stops: {at (0 to 1), color, opacity}.
export function stopsOf(drawing, node) {
  const styles = stylesOf(drawing)
  return stopNodes(holder(drawing, node)).map((stop) => ({ at: share(attr(stop, 'offset')), color: styles.get(stop, 'stop-color') || '#000', opacity: attr(stop, 'stop-opacity') === undefined && !styles.from(stop, 'stop-opacity') ? 1 : styles.number(stop, 'stop-opacity') }))
}

// own is what a gradient says of itself, or what the one that it goes on from says.
const own = (drawing, node, name) => attr(said(drawing, node, (one) => attr(one, name) !== undefined) ?? node, name)

// spaceOf is where a gradient's numbers lie when it paints a shape: m takes them to the coordinates that around are told
// in, the shape's own for one, and at says one of them. null for a shape that has no box to go by.
function spaceOf(drawing, node, shape, around, box = boxOfPaint(drawing, shape)) {
  const { width, height } = viewOf(drawing)
  const whole = own(drawing, node, 'gradientUnits') === 'userSpaceOnUse'
  if (!whole && !box) return null
  const inBox = whole ? around : matrix.mul(around, [box.width, 0, 0, box.height, box.x, box.y])
  const far = whole ? { x: width, y: height, r: Math.hypot(width, height) / Math.SQRT2 } : { x: 1, y: 1, r: 1 }
  const m = matrix.mul(inBox, matrix.read(own(drawing, node, 'gradientTransform')) ?? matrix.NONE)
  const back = matrix.invert(m)
  const at = (name) => {
    const all = far[/[xyr]/.exec(name)[0]]
    return length(own(drawing, node, name), all) ?? USUAL[name] * all
  }
  return back && { m, back, at }
}

// boxOfPaint is the box that a shape's paint goes by, in the shape's own coordinates; null for a flat line, which has
// none.
function boxOfPaint(drawing, shape) {
  const back = matrix.invert(ownMatrix(drawing, shape))
  const box = back && boxIn(drawing, shape, back)
  return box?.width && box.height ? box : null
}

// straightTo is the way that a straight gradient goes in the coordinates that m comes from, when it goes that way in those
// it takes them to. What is of one colour stays straight across it, where the way itself would be stretched aslant.
function straightTo([a, b, c, d], [x, y]) {
  const [u, v] = [a * x + b * y, c * x + d * y]
  const by = (x * x + y * y) / (u * u + v * v || 1)
  return [u * by, v * by]
}

// lineOf is where a gradient goes from and to in the drawing where it paints a shape: from its middle to its edge for a
// round one, at the angle that is asked for, whose edge at a right angle to it is side.
export function lineOf(drawing, node, shape, { angle = 0, around = insideOf(drawing, shape), box } = {}) {
  const space = spaceOf(drawing, node, shape, around, box)
  if (!space) return null
  const { m, back, at } = space
  if (kindOf(node) === 'radialGradient') {
    const [x, y, r] = ['cx', 'cy', 'r'].map(at)
    const edge = (turned) => matrix.apply(m, [x + r * Math.cos(turned), y + r * Math.sin(turned)])
    return { from: matrix.apply(m, [x, y]), to: edge(angle), side: edge(angle + Math.PI / 2) }
  }
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(at)
  const from = matrix.apply(m, [x1, y1])
  const [dx, dy] = straightTo(back, [x2 - x1, y2 - y1])
  return { from, to: [from[0] + dx, from[1] + dy] }
}

// setLine has a gradient go from one place of the drawing to another where it paints a shape. It answers the angle at
// which the edge of a round one was put there.
export function setLine(draft, key, shape, { from, to }) {
  let angle = 0
  draft.do((change, drawing) => {
    const node = drawing.get(key)
    const space = spaceOf(drawing, node, drawing.get(shape), insideOf(drawing, drawing.get(shape)))
    if (!space) return
    const { m, back, at } = space
    const fit = decimalsOf(drawing)
    // What nobody said, and still is as it was, stays unsaid.
    const put = (says) => {
      for (const [name, value] of Object.entries(says)) {
        const [now, was] = [value, at(name)].map((v) => number(v, fit.own(node, name)))
        if (now !== was || own(drawing, node, name) !== undefined) change.set(node, name, now)
      }
    }
    const [x, y] = matrix.apply(back, from)
    if (kindOf(node) === 'linearGradient') {
      const [dx, dy] = straightTo(m, [to[0] - from[0], to[1] - from[1]])
      if (dx || dy) put({ x1: x, y1: y, x2: x + dx, y2: y + dy })
      return
    }
    const [ex, ey] = matrix.apply(back, to)
    const r = Math.hypot(ex - x, ey - y)
    if (!(r > 0)) return
    angle = Math.atan2(ey - y, ex - x)
    // Where its light stands goes along with it.
    const [cx, cy, had] = [at('cx'), at('cy'), at('r') || r]
    const light = [['fx', x, cx], ['fy', y, cy]].filter(([name]) => own(drawing, node, name) !== undefined)
    put({ cx: x, cy: y, r, ...Object.fromEntries(light.map(([name, now, was]) => [name, now + ((at(name) - was) * r) / had])) })
  })
  return angle
}

// angleOf is where a straight gradient goes in a shape, as one sees it there: 0 to the right, 90 down.
export function angleOf(drawing, node, shape) {
  const { from, to } = lineOf(drawing, node, shape, { around: matrix.NONE, box: boxOfPaint(drawing, shape) ?? ONE }) ?? { from: [0, 0], to: [1, 0] }
  return Math.round(((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI + 360) % 360)
}

// ends are where a gradient of an angle begins and ends in the shares of a box, so that it goes from one corner to the
// one across, at that angle as one sees it.
function ends(degrees, { width, height } = ONE) {
  const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)].map((v) => (Math.abs(v) < 1e-9 ? 0 : v))
  const long = Math.abs(width * dx) + Math.abs(height * dy)
  const [x, y] = straightTo([width, 0, 0, height], [dx * long, dy * long])
  // Straight across or down it runs along the edge, as people write it.
  const side = (d) => (d ? [0.5 - d / 2, 0.5 + d / 2] : [0, 0])
  const [[x1, x2], [y1, y2]] = [side(x), side(y)]
  return { x1, y1, x2, y2 }
}

const markup = (stops) => stops.map(({ at, color, opacity }) => `<stop offset="${number(at, 4)}" stop-color="${quoted(color)}"${opacity < 1 ? ` stop-opacity="${number(opacity, 3)}"` : ''}/>`)

// stopAt is what a gradient shows at a place, as one more stop there: {at, color, opacity}. Between two colours of which
// one is not said as such, currentColor for one, it is the nearer.
export function stopAt(stops, at) {
  const sorted = [...stops].sort((a, b) => a.at - b.at)
  const before = sorted.findLast((one) => one.at <= at) ?? sorted[0]
  const after = sorted.find((one) => one.at >= at) ?? sorted.at(-1)
  const part = after.at > before.at ? (at - before.at) / (after.at - before.at) : 0
  const [a, b] = [read(before.color), read(after.color)]
  if (!a || !b) return { ...(part < 0.5 ? before : after), at }
  const between = (m, n) => m + (n - m) * part
  return { at, color: write([0, 1, 2].map((i) => between(a[i], b[i]))), opacity: Math.round(between(before.opacity, after.opacity) * 1000) / 1000 }
}

// setStops gives a gradient other stops, in their order. The first of them are written where the ones before stood.
export function setStops(draft, key, stops) {
  const next = [...stops].sort((a, b) => a.at - b.at)
  draft.do((change, drawing) => {
    const styles = stylesOf(drawing)
    const home = holder(drawing, drawing.get(key))
    const had = stopNodes(home)
    for (const [i, node] of had.slice(0, next.length).entries()) {
      const { at, color, opacity } = next[i]
      change.set(node, 'offset', number(at, 4))
      dress(change, node, 'stop-color', color)
      if (opacity < 1 || styles.said(node, 'stop-opacity')) dress(change, node, 'stop-opacity', opacity < 1 ? number(opacity, 3) : null)
    }
    if (next.length > had.length) change.insert(home, Infinity, markup(next.slice(had.length)))
  })
  draft.do((change, drawing) => change.remove(...stopNodes(holder(drawing, drawing.get(key))).slice(next.length)))
}

export const setAngle = (draft, key, degrees, shape) =>
  draft.do((change, drawing) => {
    const node = drawing.get(key)
    for (const [name, value] of Object.entries(ends(degrees, boxOfPaint(drawing, drawing.get(shape)) ?? ONE))) change.set(node, name, number(value, 4))
    change.set(node, 'gradientUnits', null)
    change.set(node, 'gradientTransform', null)
  })

// setKind makes a straight gradient a round one or the other way round.
export const setKind = (draft, key, kind) =>
  draft.do((change, drawing) => {
    const node = drawing.get(key)
    if (kindOf(node) === `${kind}Gradient`) return
    change.name(node, node.name.replace(/(linear|radial)Gradient$/, `${kind}Gradient`))
    for (const name of ['x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'fx', 'fy', 'fr', 'gradientUnits', 'gradientTransform']) change.set(node, name, null)
    if (kind === 'linear') for (const [name, value] of Object.entries(ends(90))) change.set(node, name, number(value, 4))
  })

// begin paints elements with a new gradient, which goes on from the colour they have. It answers the gradient's key.
export function begin(draft, keys, name, kind) {
  const { drawing } = draft
  const styles = stylesOf(drawing)
  const [first] = draft.nodes(keys)
  const had = read(styles.get(first, name))
  const [r, g, b, a] = had ?? [0.36, 0.49, 0.98, 1]
  // From lighter to the colour it is; from a light one on to darker, or nobody would see it.
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.8
  const [one, two] = light ? [[r, g, b], [r, g, b].map((v) => v * 0.72)] : [[r, g, b].map((v) => v + (1 - v) * 0.6), [r, g, b]]
  const stops = markup([{ at: 0, color: write(one), opacity: a }, { at: 1, color: write(two), opacity: a }])
  let id = 'gradient'
  for (let n = 2; drawing.byId(id); n++) id = `gradient-${n}`
  const { x1, y1, x2, y2 } = ends(90)
  const text = `<${kind}Gradient id="${id}"${kind === 'linear' ? ` x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"` : ''}>${stops.join('')}</${kind}Gradient>`
  draft.do((change, now) => {
    const defs = now.root.kids.find((kid) => isElement(kid) && kindOf(kid) === 'defs')
    if (defs) change.insert(defs, Infinity, [text])
    else change.insert(now.root, 0, [`<defs>${text}</defs>`])
    for (const node of keys.map((key) => now.get(key))) dress(change, node, name, `url(#${id})`)
  })
  return draft.drawing.byId(id).key
}

// pin has a shape's gradients stay where they go in the shape as it is, whatever its box is after this.
export function pin(draft, key) {
  for (const name of ['fill', 'stroke']) {
    draft.do((change, drawing) => {
      const node = drawing.get(key)
      const by = gradientOf(drawing, stylesOf(drawing).get(node, name))
      const back = by && matrix.invert(ownMatrix(drawing, node))
      const box = back && boxIn(drawing, node, back)
      const says = box?.width && box.height ? pinned(drawing, by, box, decimalsOf(drawing).inside(node)) : null
      if (!says) return
      const id = attr(by, 'id')
      let next = id
      for (let n = 2; drawing.byId(next); n++) next = `${id}-${n}`
      const href = drawing.text.includes('xmlns:xlink') ? 'xlink:href' : 'href'
      store(change, [`<${by.name} id="${next}" ${href}="#${id}"${Object.entries(says).map(([one, value]) => ` ${one}="${value}"`).join('')}/>`])
      dress(change, node, name, `url(#${next})`)
    })
  }
}

// pinned is what a gradient that goes by a shape's box says to go there in the shape's own numbers; null for one that
// does.
function pinned(drawing, node, box, digits) {
  if (own(drawing, node, 'gradientUnits') === 'userSpaceOnUse') return null
  const straight = kindOf(node) === 'linearGradient'
  const from = straight ? { x1: 0, y1: 0, x2: 1, y2: 0 } : { cx: 0.5, cy: 0.5, r: 0.5, fx: undefined, fy: undefined, fr: undefined }
  const at = Object.entries(from).map(([name, none]) => [name, length(own(drawing, node, name), 1) ?? none]).filter(([, value]) => value !== undefined)
  const { x1, y1, x2, y2 } = Object.fromEntries(at)
  const turned = matrix.read(own(drawing, node, 'gradientTransform')) ?? matrix.NONE
  // What goes aslant in a box that is no square, or is round there, is stretched with it.
  const plain = matrix.isNone(turned) && (Math.abs(box.width - box.height) < 1e-3 * box.width || (straight && (Math.abs(x1 - x2) < 1e-9 || Math.abs(y1 - y2) < 1e-9)))
  const place = (name, value) => (/x/.test(name) ? box.x + value * box.width : /y/.test(name) ? box.y + value * box.height : value * box.width)
  return {
    ...Object.fromEntries(at.map(([name, value]) => [name, plain ? number(place(name, value), digits) : number(value, 4)])),
    gradientUnits: 'userSpaceOnUse',
    ...(plain ? {} : { gradientTransform: matrix.write(matrix.mul([box.width, 0, 0, box.height, box.x, box.y], turned), digits, 1) }),
  }
}

// usersOf counts the shapes that a gradient paints.
export function usersOf(drawing, node) {
  const id = attr(node, 'id')
  const styles = stylesOf(drawing)
  let n = 0
  for (const one of drawing.elements.values()) if (isElement(one) && (idIn(styles.said(one, 'fill')?.value) === id || idIn(styles.said(one, 'stroke')?.value) === id)) n++
  return n
}
