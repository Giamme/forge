// shows.js: what somebody sees of an element of a page as it is drawn: whether it shows at all, how solid it is, in which
// colour, and whether it has words of its own.
import { rgba } from '../~kit/controls.js'
import { attr, value } from '../doc/markup.js'

// once has some work done one time for each thing it is asked about.
export const once = (work, done = new Map()) => (of) => {
  if (!done.has(of)) done.set(of, work(of))
  return done.get(of)
}

// still is a view for as long as nothing on its page changes: it measures each element one time.
export const still = (view) => Object.create(view, { box: { value: once((key) => view.box(key)) }, style: { value: once((key) => view.style(key)) } })

// strips finds, of some things in their order, those at the height of a box, without going through all of a long page.
const STRIP = 240 // px
export function strips(things, boxOf) {
  const list = new Map()
  const all = ({ y, height }) => Array.from({ length: Math.min(Math.floor((y + height) / STRIP) - Math.floor(y / STRIP) + 1, 1000) }, (_, i) => Math.floor(y / STRIP) + i)
  for (const one of things) for (const at of all(boxOf(one))) (list.get(at) ?? list.set(at, []).get(at)).push(one)
  return (box) => [...new Set(all(box).flatMap((at) => list.get(at) ?? []))]
}
export const colour = once(rgba)

export const solid = (style) => {
  const said = parseFloat(style.opacity)
  return Number.isFinite(said) ? said : 1
}

export const isShown = (view, key) => {
  const box = view.box(key)
  return !!box && box.width > 0 && box.height > 0 && view.style(key).visibility === 'visible'
}

export const says = (page, node) => node.children.some((child) => child.type === 'text' && /[\p{L}\p{N}]/u.test(page.text.slice(child.start, child.end)))
export const decorates = (node) => value(node, 'aria-hidden') === 'true' || attr(node, 'alt')?.value === ''
