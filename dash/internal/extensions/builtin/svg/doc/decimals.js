// decimals.js: how many decimals a number of a drawing needs, so that rounding it moves nothing a person sees. That hangs
// on what the number counts in: the drawing's units, those of a group that is shown larger or smaller, a symbol's own, or
// shares of the box of what is painted.
import { apply, evenScale, invert } from '../geo/matrix.js'
import { digitsFor, length } from '../geo/number.js'
import { boxOf, insideOf, kindOf, readView, viewOf } from './measure.js'
import { attr } from './xml.js'

const REFERS = /url\(\s*["']?#([^"')\s]+)|^#([^\s]+)$/g
// namedIn lists the ids that a value names: url(#a), #a.
export const namedIn = (value) => (value.includes('#') ? [...value.matchAll(REFERS)].map(([, a, b]) => a ?? b) : [])

const SHARES = 4 // decimals of a share: 1 is the whole box
// What says the units of an element's own numbers, and of what stands in it. Its own are shares unless it says so.
const OWN = { linearGradient: 'gradientUnits', radialGradient: 'gradientUnits', mask: 'maskUnits', pattern: 'patternUnits', filter: 'filterUnits' }
const INNER = { clipPath: 'clipPathUnits', mask: 'maskContentUnits', pattern: 'patternContentUnits', filter: 'primitiveUnits' }
const FAR = /^(x|y|width|height|x1|y1|x2|y2|cx|cy|r|fx|fy)$/ // the numbers of a gradient or a pattern that say how far it goes

function build(drawing) {
  const view = viewOf(drawing)
  const size = Math.max(view.width, view.height)
  const [scales, factors] = [new Map(), new Map()]
  let users = null
  const scale = (node) => {
    if (!scales.has(node)) scales.set(node, evenScale(insideOf(drawing, node)) || 1)
    return scales.get(node)
  }
  const usersOf = (id) => {
    if (!users) {
      users = new Map()
      for (const node of drawing.elements.values()) for (const { value } of node.attrs) for (const one of namedIn(value)) users.set(one, [...(users.get(one) ?? []), node])
    }
    return users.get(id) ?? []
  }
  // How much larger something is shown where others use it than where it stands.
  const factor = (node) => {
    if (factors.has(node)) return factors.get(node)
    factors.set(node, 1) // for what uses itself
    let most = 1
    for (let up = node; up?.kind === 'element' && up !== drawing.root; up = up.parent) {
      const id = attr(up, 'id')
      if (id) for (const user of usersOf(id)) most = Math.max(most, scale(user) * factor(user))
    }
    factors.set(node, most)
    return most
  }
  const units = (node, name, seen = new Set()) => {
    if (seen.has(node)) return undefined
    const other = drawing.byId((attr(node, 'href') ?? attr(node, 'xlink:href') ?? '').slice(1))
    return attr(node, name) ?? (other && units(other, name, seen.add(node)))
  }
  // around is for what stands where an element does, drawn that much larger; by is how much larger the drawing is to be.
  const around = (node, larger, by) => {
    for (let up = node.parent; up?.kind === 'element' && up !== drawing.root; up = up.parent) {
      const kind = kindOf(up)
      if (attr(up, INNER[kind]) === 'objectBoundingBox') return SHARES
      const own = /^(symbol|marker|pattern)$/.test(kind) && readView(attr(up, 'viewBox'))
      if (own) return digitsFor(Math.max(own.width, own.height) / larger)
      if (kind === 'marker') return Math.max(3, digitsFor(size))
    }
    return digitsFor((size * by) / (larger * factor(node)))
  }
  return {
    // inside is for the numbers of what an element draws.
    inside: (node, by = 1) => around(node, scale(node), by),
    // own is for a number that an element says of itself: one of its attributes.
    own(node, name, by = 1) {
      const kind = kindOf(node)
      if (name === 'transform') return around(node, node.parent?.kind === 'element' ? scale(node.parent) : 1, by)
      if (OWN[kind] && name !== 'patternTransform') return units(node, OWN[kind]) === 'userSpaceOnUse' ? digitsFor(size / factor(node)) : SHARES
      if (kind === 'marker') return Math.max(3, digitsFor(size))
      return around(node, scale(node), by)
    },
    // reach is how far from 0 something lies, in the numbers that one of an element's transforms is said of.
    reach(node, name = 'transform') {
      if (name !== 'transform') return Math.max(1, ...node.attrs.filter((one) => FAR.test(one.name)).map((one) => Math.abs(length(one.value) ?? 0)))
      const box = boxOf(drawing, node)
      const back = box && invert(insideOf(drawing, node))
      if (!back) return 0
      const [far, low] = [box.x + box.width, box.y + box.height]
      return Math.max(...[[box.x, box.y], [far, box.y], [box.x, low], [far, low]].flatMap((p) => apply(back, p).map(Math.abs)))
    },
  }
}

const cache = new WeakMap()
// decimalsOf answers for the numbers of a drawing.
export function decimalsOf(drawing) {
  if (!cache.has(drawing)) cache.set(drawing, build(drawing))
  return cache.get(drawing)
}
