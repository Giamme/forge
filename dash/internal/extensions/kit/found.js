// found.js: how a search lights what it found in the page (find.js). A match has a ground of its own, so that it can be read
// on whatever it stands, a page or glass, and the one that one is at has a stronger one.
//
// The browser draws them (CSS highlights): the page stays as it is, and what scrolls takes them along. WebKit, which is the
// app's own window on macOS and Linux, does so only for words whose box is an element's own. Words that stand straight in a
// flex box or a grid, in a key, or beside a block have a box there that no element has, and stay dark; and for words that
// nobody can mark it lights the ones next to them. So there the element that such words stand in draws their ground, as one
// more layer of its background, and what nobody can mark can be marked as long as it is lit.

const WEBKIT = navigator.vendor.startsWith('Apple')

// Words keep their colour where an element draws their ground, so that goes by it: the ground is dark under light words and
// light under dark ones, and a veil, for light ones, lies within the full yellow of the match that one is at.
const LIT = `
:root {
  --fd-found: color-mix(in srgb, var(--fd-term-yellow) 34%, oklch(from currentcolor calc((0.62 - l) * 999) 0 0));
  --fd-found-veil: oklch(from currentcolor 0 0 0 / calc(min(0.5, (l - 0.62) * 999)));
}
::highlight(found) { background-color: color-mix(in srgb, var(--fd-term-yellow) 38%, var(--fd-module)); color: var(--fd-ink-strong) }
::highlight(found-here) { background-color: var(--fd-term-yellow); color: var(--fd-glass) }`
const FRAME = 1.5 // px

let lit = null // {rule, all, here}: the rule, and the two sets of places that the browser draws
let shown = { all: null, here: null, places: new Map() } // the matches, and of each what is lit for it: {range, el that draws its ground or null, here}

// light lights the matches, given as ranges, and stronger the one that one is at, in the page and in the shadow roots that
// were read: in WebKit each has the rule for itself. Given the same list again it lights only the step from one to another.
// The sets stay the same ones, for WebKit draws anew what comes into a set and goes from it, and leaves what was in a set
// that another takes the place of. A webview too old to draw them marks the one that one is at.
export function light(all, here, roots) {
  if (typeof Highlight === 'undefined') {
    if (here) document.getSelection()?.setBaseAndExtent(here.startContainer, here.startOffset, here.endContainer, here.endOffset)
    return
  }
  if (!lit) {
    lit = { rule: new CSSStyleSheet(), all: new Highlight(), here: new Highlight() }
    lit.rule.replaceSync(LIT)
    lit.here.priority = 1
    CSS.highlights.set('found', lit.all)
    CSS.highlights.set('found-here', lit.here)
  }
  for (const root of [document, ...roots]) {
    if (!root.adoptedStyleSheets.includes(lit.rule)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, lit.rule]
  }
  if (all !== shown.all) {
    lit.all.clear()
    shown = { all, here: null, places: WEBKIT ? placesOf(all) : new Map(all.map((range) => [range, [{ range, el: null, here: false }]])) }
    for (const place of [...shown.places.values()].flat()) if (!place.el) lit.all.add(place.range)
  }
  lit.here.clear()
  const was = shown.places.get(shown.here) ?? []
  const now = shown.places.get(here) ?? []
  for (const place of was) place.here = false
  for (const place of now) {
    place.here = true
    if (!place.el) lit.here.add(place.range)
  }
  shown.here = here
  ground([...was, ...now].map(({ el }) => el))
}

// above is the element around a node, as the page is drawn.
export const above = (node) => node.assignedSlot ?? node.parentElement ?? node.getRootNode().host ?? null

// ---- in WebKit

const LAYER = ['background-image', 'background-position', 'background-size', 'background-repeat', 'background-attachment', 'background-origin', 'background-clip']

const holders = new Map() // element that the search has changed → {places, own: the layers it had, had: [name, value, priority]}
const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((all) => ground(all.map(({ target }) => target)))

// placesOf has their element draw the ground of the matches that WebKit does not light, and says for all of them who does.
function placesOf(all) {
  sizes?.disconnect()
  for (const [el, { had }] of holders) for (const [name, value, priority] of had) el.style.setProperty(name, value, priority)
  holders.clear()
  const kinds = new Map()
  const unmarked = new Set()
  const places = new Map()
  for (const match of all) {
    const its = byText(match).map((range) => {
      const [el, kind] = holder(range.startContainer, kinds)
      if (kind === 'unmarked') unmarked.add(el)
      return { range, el: kind === 'own' ? el : null, here: false }
    })
    places.set(match, its)
    for (const place of its) {
      if (!place.el) continue
      if (!holders.has(place.el)) holders.set(place.el, { places: [], own: ownLayers(place.el), had: [] })
      holders.get(place.el).places.push(place)
    }
  }
  ground([...holders.keys()])
  for (const el of holders.keys()) sizes?.observe(el)
  for (const el of unmarked) {
    holders.set(el, { places: [], own: null, had: [] })
    put(el, '-webkit-user-select', 'text')
  }
  return places
}

// byText parts a range by the texts that it goes over.
function byText(range) {
  const { startContainer: first, endContainer: last } = range
  if (first === last) return [range]
  const parts = []
  const texts = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  texts.currentNode = first
  for (let node = first; node; node = node === last ? null : texts.nextNode()) {
    const part = document.createRange()
    part.setStart(node, node === first ? range.startOffset : 0)
    part.setEnd(node, node === last ? range.endOffset : node.length)
    parts.push(part)
  }
  return parts
}

// holder is the element whose box words stand in, and how: in a box of their 'own', 'unmarked' where nobody can mark them,
// or as WebKit lights them.
function holder(node, kinds) {
  let el = above(node)
  while (getComputedStyle(el).display === 'contents') el = above(el)
  if (!kinds.has(el)) {
    const style = getComputedStyle(el)
    kinds.set(el, ownBox(el, style) ? 'own' : style.webkitUserSelect === 'none' ? 'unmarked' : 'lit')
  }
  return [el, kinds.get(el)]
}

// ownBox says whether words straight in an element have a box of their own there.
function ownBox(el, { display }) {
  if (el.localName === 'button' || /flex|grid|-box/.test(display)) return true
  if (display === 'inline') return false
  return [...el.children].some((child) => {
    const its = getComputedStyle(child)
    return !/^(inline|none|contents)/.test(its.display) && its.float === 'none' && !/^(absolute|fixed)$/.test(its.position)
  })
}

function ownLayers(el) {
  const style = getComputedStyle(el)
  return style.backgroundImage === 'none' ? null : LAYER.map((name) => style.getPropertyValue(name))
}

// ground has elements draw the ground of their words: one layer for each line that these stand on, over those they have. All
// of them are measured before the first is changed.
function ground(els) {
  const drawings = [...new Set(els)].filter((el) => holders.has(el)).map((el) => [el, layersOf(el)])
  for (const [el, layers] of drawings) LAYER.forEach((name, i) => put(el, name, layers.map((layer) => layer[i]).join(', ')))
}

function layersOf(el) {
  const { places, own } = holders.get(el)
  const box = el.getBoundingClientRect()
  const zoom = box.width / el.offsetWidth || 1
  const [left, top] = [box.left + el.clientLeft * zoom - el.scrollLeft * zoom, box.top + el.clientTop * zoom - el.scrollTop * zoom]
  const layer = (color, at, less = 0) => [
    `linear-gradient(${color}, ${color})`,
    `${(at.left - left) / zoom + less}px ${(at.top - top) / zoom + less}px`,
    `${at.width / zoom - 2 * less}px ${at.height / zoom - 2 * less}px`,
    'no-repeat',
    'local', // what scrolls in the element takes them along
    'padding-box',
    'border-box',
  ]
  const layers = places.flatMap(({ range, here }) =>
    [...range.getClientRects()].flatMap((at) => (here ? [layer('var(--fd-found-veil)', at, FRAME), layer('var(--fd-term-yellow)', at)] : [layer('var(--fd-found)', at)])),
  )
  return own ? [...layers, own] : layers
}

// put sets a style of an element for as long as its words are lit.
function put(el, name, value) {
  const { had } = holders.get(el)
  if (!had.some(([one]) => one === name)) had.push([name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)])
  el.style.setProperty(name, value, 'important')
}
