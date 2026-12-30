// copy.js: a copy of a component beside that component, element by element and word by word, as both stand in their pages.
import { componentOf } from './home.js'
import { value } from './markup.js'
import { saysOf } from './says.js'
import { slotsOf } from './slots.js'
import { twinsOf, wordsTwins } from './twins.js'

// sightOf is an element of a page as twins.js and says.js look at it, without what stands in its slots.
export function sightOf(page, root) {
  const slots = slotsOf(root)
  const apart = new Set(slots.values())
  const isApart = (node) => apart.has(node)
  return { page, root, slots, isApart, says: saysOf(page, root, isApart) }
}

// besideOf gives a copy, an element of a page, and its component: {one, mine, its, twins, theirs, words, said}. mine and its are how
// the two look; twins leads from an element of the copy to that of the component and theirs back; words does so for the words
// of the copy, as saysOf lists them, and said back. null for what is no copy, or whose component is gone.
export function besideOf(from, file, key) {
  const page = from.page(file)
  const node = page?.node(key)
  const one = node && value(node, 'data-component') !== null ? componentOf(from, value(node, 'data-component'), file) : null
  if (!one) return null
  const [mine, its] = [sightOf(page, node), sightOf(one.page, one.node)]
  const twins = twinsOf(mine, its, { isNested: true })
  const [own, others] = [mine, its].map(({ says }) => says.filter(({ sort }) => sort === 'words'))
  const words = wordsTwins(own, others, twins)
  const back = (map) => new Map([...map].map(([a, b]) => [b, a]))
  return { one, mine, its, twins, theirs: back(twins), words, said: back(words) }
}
