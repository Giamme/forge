// variants.js: a component and its variants as an AI reads and names them: "kind quiet or danger, size small, wide". What it
// says back is found among those that there are (doc/variants.js), however it puts it.
import { slug } from '../doc/board.js'
import { asked, each, guiseIn, guiseOf, isTurn, named, propertyFor } from '../doc/guise.js'
import { componentOf, componentsOf, markIn } from '../doc/home.js'
import { value } from '../doc/markup.js'
import { variantsOf, wear } from '../doc/variants.js'

// short is what a property is called: kind for data-kind.
const short = (attribute) => attribute.replace(/^(data|aria)-/, '')
const plain = (words) => String(words).trim().toLowerCase().replace(/[\s_-]+/g, ' ')
const isLike = (a, b) => plain(a) === plain(b)
const isIts = (prop, word) => isLike(prop.attribute, word) || isLike(short(prop.attribute), word)
const isOff = (to) => to === null || to === false || /^(default|none|no|off|false)?$/.test(plain(to))

// guiseSay tells a variant: kind quiet, size small.
export const guiseSay = (guise) =>
  each(guise)
    .map(([attribute, to]) => (attribute === null ? to : /^(true)?$/.test(to) ? short(attribute) : `${short(attribute)} ${to}`))
    .join(', ')

// variantsSay tells those that a component has: kind quiet or danger, size small, wide.
export function variantsSay(from, name) {
  const { props, words } = variantsOf(from, name)
  return [...props.map((prop) => (isTurn(prop) ? short(prop.attribute) : `${short(prop.attribute)} ${prop.values.map((to) => (to === prop.first ? `${to} (its own)` : to)).join(' or ')}`)), ...words].join(', ')
}

// copySay tells which variant a copy is, and nothing where it is as its component is.
export function copySay(from, name, node) {
  const variants = variantsOf(from, name)
  const { attributes, words } = guiseIn(node, variants)
  const own = Object.entries(attributes).filter(([attribute, to]) => variants.props.find((prop) => prop.attribute === attribute).first !== to)
  return guiseSay({ attributes: Object.fromEntries(own), words })
}

// ruleFor is how a rule would name a variant that somebody calls so, of a property where they say one.
export function ruleFor(from, name, called = 'quiet', key = null) {
  const { props } = variantsOf(from, name)
  const attribute = key ? (props.find((prop) => isIts(prop, key))?.attribute ?? `data-${slug(key)}`) : propertyFor(called, props)
  const thing = named(called, attribute, componentOf(from, name).node.tag) ?? ['data-kind', 'quiet']
  return `.${markIn(from, name) ?? name}${asked(guiseOf(thing))}`
}

// ---- which one an AI means

export const COMPONENT = /^component:/ // what a component's own page is called, as a frame

// wantedComponent is a component of the board by its name.
export function wantedComponent(from, name) {
  const own = String(name).replace(COMPONENT, '')
  const all = componentsOf(from)
  const found = all.find((one) => one.name === own)
  if (!found) throw new Error(`There is no component ${own}. ${all.length ? `The components are ${all.map((one) => one.name).join(', ')}.` : 'The board has none yet: make_component makes one.'}`)
  return found
}

// wanted is what an AI says a copy is to be, as what the copy puts on and takes off: [[thing, on], …]. It names a variant by
// its property, {"kind": "quiet", "wide": true}, or by words alone, "quiet, wide"; default takes all off.
export function wanted(from, name, said) {
  const { props, words } = variantsOf(from, name)
  const none = (prop) => (prop.first === null ? [[prop.attribute, null], false] : [[prop.attribute, prop.first], true])
  const refuse = (to, key = null) => {
    const has = variantsSay(from, name)
    throw new Error(`${name} has no variant ${key ? `${key} ` : ''}${to}. ${has ? `Its variants are ${has}.` : 'It has none yet.'} A rule of component:${name} makes one, such as ${ruleFor(from, name, String(to), key)} { … }.`)
  }
  // ofProp has a property say something: a value of it, on or off, or nothing.
  const ofProp = (prop, to) => {
    if (isTurn(prop)) return isOff(to) ? none(prop) : [[prop.attribute, prop.values.find((one) => one !== 'false') ?? ''], true]
    const found = prop.values.find((one) => isLike(one, to))
    if (found !== undefined) return [[prop.attribute, found], true]
    return isOff(to) ? none(prop) : refuse(to, short(prop.attribute))
  }
  // byWords finds what one word, or a few, mean; null for nothing.
  const byWords = (text) => {
    if (isOff(text)) return [...props.map(none), ...words.map((word) => [[null, word], false])]
    const turn = props.find((one) => isTurn(one) && isIts(one, text))
    if (turn) return [ofProp(turn, true)]
    const [, first, rest] = /^([\w-]+)\s*[\s:=]\s*(.+)$/.exec(text.trim()) ?? []
    const prop = first && props.find((one) => isIts(one, first))
    if (prop) return [ofProp(prop, rest)]
    const word = words.find((one) => isLike(one, text))
    if (word) return [[[null, word], true]]
    const found = props.flatMap(({ attribute, values }) => values.filter((to) => isLike(to, text)).map((to) => [[attribute, to], true]))
    if (found.length > 1) throw new Error(`${text} may be ${found.map(([[attribute, to]]) => `${short(attribute)} ${to}`).join(' or ')} of ${name}: say which.`)
    if (found.length) return found
    const all = first ? text.trim().split(/\s+/).map(byWords) : [null]
    return all.every(Boolean) ? all.flat() : null
  }
  if (typeof said === 'string') return said.split(/[,;]/).flatMap((text) => byWords(text) ?? refuse(text.trim()))
  return Object.entries(said ?? {}).flatMap(([key, to]) => {
    const prop = props.find((one) => isIts(one, key))
    if (prop) return [ofProp(prop, to)]
    const word = words.find((one) => isLike(one, key))
    if (word) return [[[null, word], !isOff(to)]]
    // {"quiet": true}, and {"variant": "quiet"} where its property has another name.
    const found = (typeof to === 'string' ? byWords(to) : byWords(key)) ?? (typeof to === 'string' ? refuse(to, key) : refuse(key))
    return isOff(to) ? found.map(([thing]) => [thing, false]) : found
  })
}

// wantedGuise is that as a variant to see a component as.
export function wantedGuise(from, name, said) {
  const on = wanted(from, name, said).filter(([, is]) => is).map(([thing]) => thing)
  return { name, attributes: Object.fromEntries(on.filter(([attribute]) => attribute !== null)), words: on.filter(([attribute]) => attribute === null).map(([, word]) => word) }
}

// become has a copy be what an AI wants it to be.
export function become(draft, file, key, list) {
  for (const [thing, on] of list) {
    const [attribute, to] = thing
    if (on || to === null || attribute === null || (value(draft.page(file).node(key), attribute) ?? '') === to) wear(draft, file, key, thing, on)
  }
}
