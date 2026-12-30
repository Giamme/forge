// slots.js: the places in a component that its copies fill in: data-slot="content" on an element of it. What a copy has in
// there is the copy's own, whatever it is, other components too, and stays when the component changes.
import { attr, elements, inside, insert, Page, setAttr, setInner, value } from './markup.js'

export const SLOT = 'data-slot'
export const isSlot = (node) => node?.type === 'element' && !!attr(node, SLOT)
const isCopy = (node) => value(node, 'data-component') !== null

// slotsOf are the slots of a component, or of a copy of one: a Map of its elements by their names. A copy in it has its own;
// what stands in those is of this one again.
export function slotsOf(root) {
  const found = new Map()
  const look = (node) => {
    if (isSlot(node)) {
      if (!found.has(value(node, SLOT))) found.set(value(node, SLOT), node)
      return
    }
    for (const kid of elements(node)) {
      if (!isCopy(kid)) look(kid)
      else for (const slot of slotsOf(kid).values()) elements(slot).forEach(look)
    }
  }
  look(root)
  return found
}

// giverOf is the copy of a component that gives an element of a page what it is, the outermost one: what is put in there is no
// matter of the page. null for what is the page's own, as a copy itself is, and all that stands in a slot of one.
export function giverOf(node) {
  let giver = null
  for (let up = node.parent; up?.type === 'element'; up = up.parent) {
    if (isCopy(up) && ![...slotsOf(up).values()].some((slot) => inside(node, slot))) giver = up
  }
  return giver
}
export const isGiven = (node) => giverOf(node) !== null

// isBareSlot says that a slot has nothing in it.
export const isBareSlot = ({ text }, node) => !/\S/.test(text.slice(node.open, node.close).replace(/<!--[\s\S]*?-->/g, ''))

// filled is a page with something in a slot of it, on lines of its own where it has several.
export function filled(page, key, html) {
  const bare = page.edit(setInner(page.text, page.node(key), ''))
  if (!/\S/.test(html)) return bare
  const node = bare.node(key)
  const words = html.trim()
  return bare.edit(/\n/.test(words) || /^\s*\n/.test(html) ? insert(bare.text, node, 0, words) : setInner(bare.text, node, words))
}

// setSlot makes an element of a component a slot by a name, or none any more: null.
export function setSlot(draft, file, key, name) {
  const page = draft.page(file)
  draft.edit(file, setAttr(page.text, page.node(key), SLOT, name || null))
}

// unslotted is the HTML of one element without its slots: outside of a component they are none.
export function unslotted(html) {
  let page = Page.of(html)
  const [root] = elements(page.root)
  for (const { key } of slotsOf(root).values()) page = page.edit(setAttr(page.text, page.node(key), SLOT, null))
  return page.text
}
