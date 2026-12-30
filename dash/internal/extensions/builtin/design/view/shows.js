// shows.js: what somebody sees of an element of a page as it is drawn: whether it shows at all, how solid it is, in which
// colour, and whether it has words of its own.
import { rgba } from '../~kit/controls.js'
import { read } from '../doc/hues.js'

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
// colour reads one: as a browser says it, or with its help.
export const colour = once((text) => read(text) ?? rgba(text))

export const solid = (style) => {
  const said = parseFloat(style.opacity)
  return Number.isFinite(said) ? said : 1
}

export const isShown = (view, key) => {
  const box = view.box(key)
  return !!box && box.width > 0 && box.height > 0 && view.style(key).visibility === 'visible'
}

export { decorates, says } from '../doc/spoken.js'

// twins puts the things of a page together that look alike: what they wear and what they stand in say the same. What is found of
// one of them is so of all, and a list of a thousand rows is looked at once.
const WORN = /^(class|style|disabled|hidden|open|checked|data-(?!name$|locked$|icon$).*|aria-(selected|pressed|current|checked|disabled|expanded))$/
export function twins(page, nodes) {
  const wears = once((node) => (node?.type === 'element' && node !== page.body ? `${wears(node.parent)} > ${node.tag}${node.attrs.filter(({ name }) => WORN.test(name)).map(({ name, value }) => `[${name}=${value}]`).join('')}` : ''))
  return [...Map.groupBy(nodes, wears).values()]
}
