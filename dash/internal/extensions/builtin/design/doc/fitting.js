// fitting.js: a box that has less room for what is in it than it was drawn with, as on a phone: what stands side by side goes
// one under another there, and what is wider than the room there is takes that room.
import { flowOf, hold, isFree } from './box.js'
import { elements } from './markup.js'
import { setStyle, unsaid } from './style.js'

const MOST = 32 // px between things that stood side by side: more was the room between two columns
const LEAST = 24 // px between them where nothing but the room that a wide page has to spare kept them apart

const num = (length) => parseFloat(length) || 0
const inFlow = (view, key) => elements(view.page.node(key)).filter((kid) => view.box(kid.key) && !isFree(view, kid.key))

// saysOf is what an element says itself, whatever its row makes of that: {value, unit}, as a browser has it.
const saysOf = (view, key, name) => view.el(key)?.computedStyleMap?.().get(name) ?? {}
// widthOf is how wide it says that it is, in px; null where it says nothing of the kind.
export function widthOf(view, key) {
  const { value, unit } = saysOf(view, key, 'width')
  return unit === 'px' ? value : null
}

// roomIn is how wide a box is for what stands in it.
export function roomIn(view, key) {
  const style = view.style(key)
  return view.box(key).width - ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, side) => sum + num(style[side]), 0)
}

// fitIn has what says that it is wider than the room take that room.
export function fitIn(draft, view, key, room = roomIn(view, key)) {
  for (const kid of inFlow(view, key)) if (widthOf(view, kid.key) > room + 1) setStyle(draft, view, kid.key, { width: unsaid(hold(view, kid.key), 'width', 'auto'), 'align-self': 'stretch' })
}

// rowOf is the row, or the grid of several columns, that has too little room for an element: the nearest one that this stands in
// and goes past, or is squeezed by. null for none.
export function rowOf(view, key) {
  for (let node = view.page.node(key); node.parent?.type === 'element' && view.box(node.parent.key); node = node.parent) {
    const row = node.parent.key
    if (inFlow(view, row).length > 1 && isAcross(view, row) && (isSqueezed(view, node.key) || goesPast(view, row))) return row
  }
  return null
}
const isAcross = (view, key) => {
  const flow = flowOf(view, key)
  return (flow.kind === 'flex' && flow.along === 'x' && !flow.wrap) || (flow.kind === 'grid' && view.style(key).gridTemplateColumns.split(' ').length > 1)
}
const goesPast = (view, key) => {
  const { x, width } = view.box(key)
  return inFlow(view, key).some((kid) => view.box(kid.key).x + view.box(kid.key).width > x + width + 1)
}

// isSqueezed says that a row leaves an element much less than the width that it says.
export function isSqueezed(view, key) {
  const [wide, box, parent] = [widthOf(view, key), view.box(key), view.page.node(key).parent]
  if (!wide || !box || parent?.type !== 'element' || !view.box(parent.key) || isFree(view, key)) return false
  const flow = flowOf(view, parent.key)
  return flow.kind === 'flex' && flow.along === 'x' && box.width < wide * 0.6 && wide - box.width >= 24
}

// stack puts what stands side by side in a box one under another.
export function stack(draft, view, key) {
  const { rules } = hold(view, key)
  const style = view.style(key)
  const kids = inFlow(view, key).map((kid) => {
    const [left, right] = ['left', 'right'].map((side) => (saysOf(view, kid.key, `margin-${side}`).value === 'auto' ? 'auto' : num(view.style(kid.key)[`margin${side === 'left' ? 'Left' : 'Right'}`])))
    return { key: kid.key, left, right }
  })
  const lays = flowOf(view, key).kind === 'grid' ? { 'grid-template-columns': '1fr' } : { 'flex-direction': 'column', 'align-items': 'stretch' }
  const gap = num(style.columnGap)
  const between = kids.slice(1).map(({ left }, i) => [kids[i].right, left])
  const spread = /^space-/.test(style.justifyContent) || between.some((two) => two.includes('auto'))
  const apart = Math.min(MOST, Math.max(spread ? LEAST : 0, gap + Math.min(...between.map(([right, left]) => num(right) + num(left)))))
  setStyle(draft, view, key, { ...lays, ...(Math.abs(apart - gap) >= 1 && { gap: `${Math.round(apart)}px` }) }, null, rules)
  // What kept them apart, or pushed them to the far end, has nothing to do any more.
  for (const { key: kid, left, right } of kids) if (left || right) setStyle(draft, view, kid, { 'margin-left': '0', 'margin-right': '0' })
  fitIn(draft, view, key)
}
