// states.js: which state of an element the rules of a stylesheet are for: under the pointer, with the focus, pressed, or off. The
// check looks at a page in each of them (view/states.js), and the page of a design system shows a component so.
import { selectorOf } from './cascade.js'
import * as css from './css.js'
import { componentOf } from './home.js'
import { sheetsFor } from './links.js'
import { nodesBy } from './properties.js'
import { compounds, drawnIn, lasting } from './selector.js'

// SAYS are the states in words, in the order in which somebody goes through them.
export const SAYS = { hover: 'under the pointer', focus: 'with the focus', active: 'pressed', disabled: 'off' }

const NAMES = { hover: 'hover', active: 'active', focus: 'focus', 'focus-visible': 'focus', disabled: 'disabled' }
const PASSES = /:(hover|active|focus-visible|focus|disabled)(?![\w-])/g
export const NOT = /:not\((?:[^()]|\([^()]*\))*\)/g
const ONE_OF = /:(?:is|where)\(([^()]*)\)/g
export const FORM = /^(button|input|select|textarea|fieldset)$/

// passing takes the states out of one compound of a selector: {states, rest}. What it says of a state that is not, stays.
function passing(compound) {
  const kept = []
  let text = compound.replace(NOT, (words) => `\u0001${kept.push(words) - 1}\u0002`)
  const states = new Set()
  const take = (_, state) => (states.add(state), '')
  text = text.replace(ONE_OF, (words, inner) => (new RegExp(PASSES).test(inner) ? (inner.replace(PASSES, take), '') : words)).replace(PASSES, take)
  // eslint-disable-next-line no-control-regex
  return { states: [...states], rest: text.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]) || '*' }
}

// stateOf is what one selector asks of a state: {states, by}, by being the selector of the element that is in it; no states, and
// the whole selector, for one that holds at any time.
export function stateOf(part) {
  const list = compounds(part)
  const at = list.findLastIndex((one, i) => i % 2 === 0 && passing(one).states.length)
  if (at < 0) return { states: [], by: part }
  const { states, rest } = passing(list[at])
  const lead = list.slice(0, at).map((one, i) => (i % 2 ? one : passing(one).rest)).join('')
  return { states: [...new Set(states.map((state) => NAMES[state]))], by: `${lead}${rest}` }
}

// statesOf lists the states that the rules of a component say something of: [{state, key}], key being that of the element which is
// in it: the component itself where a rule is for that, or else the first thing in it.
export function statesOf(from, name) {
  const one = componentOf(from, name)
  const found = new Map() // state -> the elements
  for (const { items } of one ? sheetsFor(from, one.file) : []) {
    for (const rule of css.walk(items)) {
      if (rule.kind !== 'rule' || !rule.items.some(({ kind }) => kind === 'decl')) continue
      for (const part of css.split(selectorOf(rule))) {
        const { states, by } = stateOf(part)
        if (!states.length) continue
        // As any of its variants: which one asks for it is no matter here.
        const nodes = nodesBy(one, lasting(drawnIn(by).base).text)
        for (const state of states) found.set(state, [...(found.get(state) ?? []), ...nodes.filter(({ tag }) => state !== 'disabled' || FORM.test(tag))])
      }
    }
  }
  return Object.keys(SAYS).flatMap((state) => {
    const nodes = found.get(state) ?? []
    const [first] = nodes.includes(one.node) ? [one.node] : nodes.sort((a, b) => a.start - b.start)
    return first ? [{ state, key: first.key }] : []
  })
}
