// names.js: what an element of a drawing is called: for a person, and for an AI, which names it as a page would.
import { isDrawn, kindOf, wordsOf } from './measure.js'
import { attr, isElement, localName } from './xml.js'

const KINDS = { rect: 'Rectangle', circle: 'Circle', ellipse: 'Ellipse', line: 'Line', polyline: 'Line of points', polygon: 'Polygon', path: 'Path', g: 'Group', a: 'Link', svg: 'Drawing', text: 'Text', image: 'Picture', use: 'Copy', foreignObject: 'Page', switch: 'Choice', linearGradient: 'Gradient', radialGradient: 'Round gradient', clipPath: 'Clip', mask: 'Mask', symbol: 'Symbol', pattern: 'Pattern', filter: 'Filter', marker: 'Marker', style: 'Styles', title: 'Title', desc: 'Description' }
const ICONS = { rect: 'square', circle: 'circle', ellipse: 'circle', line: 'slash', polyline: 'activity', polygon: 'hexagon', path: 'spline', g: 'group', a: 'link', text: 'type', image: 'image', use: 'copy', svg: 'frame' }

export const kindName = (node) => KINDS[kindOf(node)] ?? kindOf(node)
export const iconOf = (node) => ICONS[kindOf(node)] ?? 'code'

// nameOf is an element's own name: its id, its label as Inkscape writes one, the words of a text, or what it is.
export function nameOf(node) {
  const said = attr(node, 'id') ?? attr(node, 'inkscape:label') ?? attr(node, 'data-name')
  if (said?.trim()) return said.trim()
  if (kindOf(node) === 'text') return wordsOf(node).replace(/\s+/g, ' ').trim().slice(0, 60) || KINDS.text
  return kindName(node)
}

// called is what a step says it was done to: "a circle", "eye", "3 shapes".
export function called(nodes) {
  if (nodes.length !== 1) return `${nodes.length} ${nodes.every(isDrawn) ? 'shapes' : 'elements'}`
  const [node] = nodes
  if (attr(node, 'id')?.trim()) return attr(node, 'id').trim()
  const kind = kindName(node).toLowerCase()
  return `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind}`
}

const plain = /^[A-Za-z_][\w-]*$/

// selectorOf is the shortest selector that names one element and no other: #eye, or its place from the nearest one with
// an id.
export function selectorOf(drawing, node) {
  const steps = []
  for (let up = node; up?.kind === 'element'; up = up.parent) {
    const id = attr(up, 'id')
    if (id && plain.test(id) && drawing.byId(id) === up) {
      steps.unshift(`#${id}`)
      break
    }
    if (up === drawing.root) {
      steps.unshift(steps.length ? 'svg' : ':root')
      break
    }
    const alike = up.parent.kids.filter((kid) => isElement(kid) && kid.name === up.name)
    steps.unshift(alike.length > 1 ? `${up.name}:nth-of-type(${alike.indexOf(up) + 1})` : up.name)
  }
  return steps.join(' > ')
}

// rename gives an element another id, and has all in the drawing that names it follow. It answers the id, '' when it has
// none any more, or null when it is as it was.
export function rename(draft, key, words) {
  const { drawing } = draft
  const node = drawing.get(key)
  const next = words.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{M}\p{N}_.:-]/gu, '')
  const had = attr(node, 'id') ?? ''
  if (next === had) return null
  if (next && !/^[\p{L}_]/u.test(next)) throw new Error('A name begins with a letter')
  if (next && drawing.byId(next)) throw new Error(`Another one is called ${next}`)
  const name = had.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const refers = new RegExp(`(url\\(\\s*["']?#)${name}(?=["'\\s)])`, 'g')
  const rules = new RegExp(`#${name}(?![\\p{L}\\p{M}\\p{N}_-])`, 'gu')
  draft.do((change) => {
    change.set(node, 'id', next || null)
    if (!had || !next) return
    for (const one of drawing.elements.values()) {
      for (const { name: of, value } of one.attrs) {
        const now = /^(xlink:)?href$/.test(of) && value === `#${had}` ? `#${next}` : /^aria-(labelledby|describedby)$/.test(of) ? value.split(/\s+/).map((id) => (id === had ? next : id)).join(' ') : value.replace(refers, `$1${next}`)
        if (now !== value) change.set(one, of, now)
      }
      if (localName(one.name) !== 'style' || one.bare) continue
      const sheet = drawing.text.slice(one.head, one.tail)
      for (const { 0: found, index } of sheet.matchAll(rules)) change.swap(one.head + index, one.head + index + found.length, `#${next}`)
    }
  })
  return next
}
