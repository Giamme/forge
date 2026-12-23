// guise.js: how the rules of a component say its variants, such as a quiet button or a small one. A selector that names the
// component asks for something more: .button[data-kind="quiet"] for the variant quiet of the property kind, .button.wide for
// a word to wear. variants.js makes them, and style.js writes what one looks like.
//
// A guise is a variant that a component is seen as, or that a selector asks for: {name, attributes: {'data-kind': 'quiet'},
// words: ['wide']}, name the component's.
import { slug } from './board.js'
import { attr, classes, value } from './markup.js'
import { classesIn, compounds } from './selector.js'

// What a variant is said by: a data attribute that means nothing to the board, or what an element says of its state.
const SAID = /^(data-(?!(?:component|locked|name|icon|design|n)$)[\w-]+|aria-(?:selected|pressed|current|checked|disabled|expanded|invalid|busy)|disabled|open|checked)$/
export const isSaid = (attribute) => SAID.test(attribute)
const ASKED = /\[\s*([\w-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*[is]?\s*\]/g
const GROUP = /:(is|where|not|has)\(([^()]*)\)/
const HELD = /:where\(\.([\w-]+), \.\1 \*\)/ // how selector.js holds one to a component that names none of its classes

// bare is a compound of a selector without what it says of others, or of one of several.
function bare(compound) {
  let text = compound
  while (GROUP.test(text)) text = text.replace(GROUP, (_, name, inner) => (/^(is|where)$/.test(name) && !inner.includes(',') ? inner : ''))
  return text
}

// asks is the guise that one selector asks of a component, which it names by a class of its outer element or as
// [data-component]; null where it does not name it. one is the component (home.js).
export function asks(part, { name, node }) {
  const names = classes(node)
  for (const whole of compounds(part).filter((_, i) => i % 2 === 0)) {
    const compound = bare(whole)
    const said = [...compound.matchAll(ASKED)].map(([, attribute, a, b, c]) => [attribute, a ?? b ?? c ?? null])
    const worn = classesIn(compound)
    // A tag alone, button[data-kind="quiet"], means the component where it is that one's.
    const isIt = names.includes(HELD.exec(whole)?.[1]) && /^[\w-]+/.exec(compound)?.[0].toLowerCase() === node.tag
    if (!isIt && !worn.some((one) => names.includes(one)) && !said.some(([attribute, to]) => attribute === 'data-component' && to === name)) continue
    // An attribute that is only there is said by an empty word, and one of aria by true.
    const full = ([attribute, to]) => [attribute, to ?? (attribute.startsWith('aria-') ? 'true' : '')]
    return { name, attributes: Object.fromEntries(said.filter(([attribute]) => SAID.test(attribute)).map(full)), words: worn.filter((one) => !names.includes(one)) }
  }
  return null
}

// each is a guise as a list of its things: [attribute, value], and [null, word]; guiseOf is one of a single thing.
export const each = ({ attributes, words }) => [...Object.entries(attributes), ...words.map((word) => [null, word])]
export const guiseOf = ([attribute, to]) => (attribute === null ? { attributes: {}, words: [to] } : { attributes: { [attribute]: to }, words: [] })
export const isPlain = (guise) => !guise || !each(guise).length
export const sameGuise = (a, b) => JSON.stringify(each(a).sort()) === JSON.stringify(each(b).sort())

// asked is what a selector says to ask for a guise.
export const asked = (guise) => each(guise).map(([attribute, to]) => (attribute === null ? `.${to}` : to === '' ? `[${attribute}]` : `[${attribute}="${to}"]`)).join('')

// guiseIn is what an element says of some variants, props and words of variants.js.
export const guiseIn = (node, { props, words }) => ({
  attributes: Object.fromEntries(props.filter(({ attribute }) => attr(node, attribute)).map(({ attribute }) => [attribute, value(node, attribute) ?? ''])),
  words: words.filter((word) => classes(node).includes(word)),
})

// isWorn says that an element is such a variant.
export const isWorn = (node, guise) =>
  each(guise).every(([attribute, to]) => (attribute === null ? classes(node).includes(to) : !!attr(node, attribute) && (value(node, attribute) ?? '') === to))

// isTurn says that a property of a component is only on or off.
export const isTurn = ({ values }) => values.every((to) => /^(true|false)?$/.test(to))

// ---- as a person says it

const clean = (word) => word.replace(/[-_]+/g, ' ').trim()
const upper = (word) => (word ? word[0].toUpperCase() + word.slice(1) : word)
export const calledProp = (attribute) => upper(clean(attribute.replace(/^(data|aria)-/, '')))
export const calledValue = (to) => (to === null ? 'Default' : /^(true)?$/.test(to) ? 'On' : upper(clean(to)))
// calledGuise is a whole one: Quiet, small.
export const calledGuise = (guise) =>
  each(guise)
    .map(([attribute, to]) => (attribute === null ? upper(clean(to)) : /^(true)?$/.test(to) ? calledProp(attribute) : calledValue(to)))
    .map((word, i) => (i ? word.toLowerCase() : word))
    .join(', ') || 'Default'

// ---- as a person names it

const SIZE = /^(\d*x+ ?(s|l)|s|m|l|xs|sm|md|lg|xl|tiny|mini|small|medium|normal|large|big|huge|compact|dense|roomy)$/
const TURN = /^(disabled|loading|busy|selected|active|current|checked|pressed|open|expanded|wide|full|full width|block|inverted|rounded|round|(with|without|no|has|is) .+)$/
const FIELD = /^(button|input|select|textarea|fieldset)$/

// propertyFor guesses what a variant that is called so says something of: an attribute, or null for one that is on or off by
// itself. Of the properties that a component has, the one that is meant comes first.
export function propertyFor(title, props = []) {
  const word = title.trim().toLowerCase()
  if (TURN.test(word)) return null
  const lists = props.filter((prop) => !isTurn(prop)).map(({ attribute }) => attribute)
  const isSize = (attribute) => /(^|-)size$/.test(attribute)
  if (SIZE.test(word)) return lists.find(isSize) ?? 'data-size'
  return lists.find((attribute) => !isSize(attribute)) ?? 'data-kind'
}

// named is what a variant says that a person calls so: [attribute, value], a value of a property, or an attribute of its
// own for one that is on or off by itself; null without a name.
export function named(title, attribute, tag = '') {
  const word = slug(title, 24)
  // What has no letters that a file could be called by still has a name.
  const to = word || title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 24)
  if (!to) return null
  if (attribute || !word) return [attribute ?? 'data-kind', to]
  if (word === 'disabled' && FIELD.test(tag)) return ['disabled', '']
  return [SAID.test(`data-${word}`) ? `data-${word}` : `data-is-${word}`, '']
}
