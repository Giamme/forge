// properties.js: what can be set of a copy of a component, as a form would ask for it: its texts, icons and pictures, which of
// its variants it is, what is on or off, and its slots. The component's markup and rules say what there is, and components.json
// how it is called, in which order, and what it is about.
import { contractOf, setContract } from './contract.js'
import { besideOf, sightOf } from './copy.js'
import * as css from './css.js'
import { find } from './dress.js'
import { labelled, refOf } from './edit.js'
import { calledProp, isTurn } from './guise.js'
import { componentOf } from './home.js'
import { attr, classes, elements, escapeText, inside, isText, outer, Page, setAttr, setInner, value, walk } from './markup.js'
import { flat, plainOf, sortOf } from './says.js'
import { SLOT, slotsOf } from './slots.js'
import { onElement } from './style.js'
import { swapIcon } from './swap.js'
import { twinsOf, wordsTwins } from './twins.js'
import { variantsOf, wear } from './variants.js'

export const KINDS = ['text', 'switch', 'choice', 'icon', 'picture', 'slot']
const isElement = (node) => node.type === 'element'

// ---- an element by its selector

const known = new WeakMap() // the page of a component -> a Map of selector -> the element it finds
// nodeBy is the first element of a component that a selector finds, null for none.
export function nodeBy({ page, node }, selector) {
  if (!known.has(page)) known.set(page, new Map())
  const all = known.get(page)
  if (!all.has(selector)) {
    const own = [...walk(node)].filter(isElement)
    const html = Page.of(outer(page.text, node))
    const stamped = css.apply(html.text, [...walk(html.root)].filter(isElement).flatMap((one, i) => setAttr(html.text, one, 'data-n', String(i))))
    const { content } = Object.assign(document.createElement('template'), { innerHTML: stamped })
    all.set(selector, own[find(content, selector)[0]?.getAttribute('data-n')] ?? null)
  }
  return all.get(selector)
}

// ---- what there is

// A class that says how something looks is no name for it, as utilities have it.
export const isLook = (name) => /[:[\]/.]/.test(name) || LOOK.test(name)
const LOOK = /^(-?[mp][xytrbl]?|text|font|bg|flex|grid|block|inline|hidden|static|relative|absolute|sticky|truncate|uppercase|italic|underline|rounded|border|shadow|ring|gap|items|justify|self|space|leading|tracking|min|max|size|w|h|z|top|left|right|bottom|inset|opacity|transition|duration|ease|cursor|select|overflow|object|col|row|order|grow|shrink|sr|is|has|pointer-events|no-underline|isolate|whitespace|outline|scroll|break|align|place|tabular-nums|antialiased|animate|appearance|resize|origin|scale|rotate|translate|skew|blur|brightness|backdrop|fill|stroke|divide|decoration|visible|invisible|float|aspect|columns|basis|peer|touch|snap|caret)(-|$)/
const ROLES = { heading: 'Title', press: 'Label', text: 'Text' }

// namedIn is what an element of a component is called by its name or by a class of its own, null where neither says it.
export function namedIn(one, node) {
  const own = value(node, 'data-name')
  if (own) return own
  const names = classes(node).filter((word) => node !== one.node && !/[^a-z-]/i.test(word) && !isLook(word))
  const name = names.find((word) => word.startsWith(`${one.name}-`))?.slice(one.name.length + 1) ?? names[0]
  return name ? calledProp(name) : null
}

// labelFor is what a thing of a component is called where nobody said it: so, or by what it is.
function labelFor({ kind, node, say = null, slot = null }, one) {
  if (slot !== null) return calledProp(slot)
  const own = namedIn(one, node)
  if (own) return own
  if (sortOf(node) === 'field') return labelled(one.page, node) || 'Field'
  return kind === 'icon' ? 'Icon' : kind === 'picture' ? 'Picture' : ROLES[say?.role ?? 'text']
}

// partsIn are the texts, icons, pictures, fields and slots of a component, in their order.
function partsIn(one) {
  const { says, slots } = sightOf(one.page, one.node)
  const of = (say) => {
    if (say.sort === 'words') return { kind: 'text', node: say.node, say }
    if (say.sort !== 'field') return { kind: say.sort, node: say.node }
    const { node } = say
    if (node.tag === 'select') return null
    if (/^(checkbox|radio)$/.test(value(node, 'type') ?? '')) return { kind: 'switch', node, attribute: 'checked' }
    return { kind: 'text', node, attribute: value(node, 'value') ? 'value' : 'placeholder' }
  }
  return [...says.map(of).filter(Boolean), ...[...slots].map(([slot, node]) => ({ kind: 'slot', node, slot }))].sort((a, b) => a.node.start - b.node.start)
}

function numbered(list) {
  const taken = new Set()
  return list.map((one) => {
    let { label } = one
    for (let n = 2; taken.has(label.toLowerCase()); n++) label = `${one.label} ${n}`
    taken.add(label.toLowerCase())
    return { ...one, label }
  })
}

// foundIn is the thing of a component that components.json gives a name, {kind, element, attribute}; null where it is there no more.
function foundIn(one, all, label, { kind, element, attribute }) {
  if (!element && attribute) return all.find((it) => it.isVariant && it.attribute === attribute) ?? null
  if (!element) return all.find((it) => it.kind === kind && it.label.toLowerCase() === label.toLowerCase()) ?? null
  const node = nodeBy(one, element)
  if (!node) return null
  const isIt = (it) => it.kind === kind && (!attribute || it.attribute === attribute)
  const there = all.find((it) => it.node === node && isIt(it)) ?? all.find((it) => it.node && inside(it.node, node) && isIt(it))
  if (there) return there
  if (kind === 'switch') return { kind, node, ...(attribute ? { attribute } : { isShown: true }) }
  return kind === 'text' && attribute ? { kind, node, attribute } : null
}

// propertiesOf lists what can be set of the copies of a component: {label, kind, about}, with node the element of the component
// that it is of, and isSaid where components.json names it. A choice has its values and the first of them, which the component is
// itself, null for none; isVariant says that attribute, or word, a class, is the copy's own to wear. A switch that isShown has an
// element show or not. What is named and not there any more isGone. Those that are named come first.
export function propertiesOf(from, name) {
  const one = componentOf(from, name)
  if (!one) return []
  const { props, words } = variantsOf(from, name)
  const variants = [
    ...props.map((prop) => ({ kind: isTurn(prop) ? 'switch' : 'choice', label: calledProp(prop.attribute), attribute: prop.attribute, values: prop.values, first: prop.first, isVariant: true })),
    ...words.map((word) => ({ kind: 'switch', label: calledProp(word), word, isVariant: true })),
  ]
  const all = numbered([...variants.sort((a, b) => (a.kind === 'switch') - (b.kind === 'switch')), ...partsIn(one).map((part) => ({ ...part, label: labelFor(part, one) }))])
  const said = Object.entries(contractOf(from, name).properties).map(([label, is]) => {
    const there = foundIn(one, all, label, is)
    return { there, ...(there ?? { kind: KINDS.includes(is.kind) ? is.kind : 'text', isGone: true }), label, about: typeof is.about === 'string' ? is.about : '', isSaid: true, says: is }
  })
  const taken = new Set(said.map(({ there }) => there))
  return numbered([...said.map(({ there: _, ...rest }) => rest), ...all.filter((it) => !taken.has(it)).map((it) => ({ about: '', ...it }))])
}

// setProperties writes in components.json how the things of a component are called, in which order, and what they are about: list
// has them as propertiesOf does, and those that isSaid are written.
export function setProperties(draft, name, list) {
  const { page } = componentOf(draft, name)
  const labels = list.map(({ label }) => label.trim().toLowerCase())
  const twice = list.find(({ label }, i) => label.trim() && labels.indexOf(label.trim().toLowerCase()) !== i)
  if (twice) throw new Error(`Something of ${name} is called ${twice.label.trim()} already`)
  const entries = list.filter(({ isSaid, label, word }) => isSaid && label.trim() && !word).map((one) => {
    const { label, kind, about, node, slot, attribute, isVariant, isGone, says } = one
    const element = isGone ? says.element : isVariant ? undefined : slot === undefined ? refOf(page, node) : `[${SLOT}="${slot}"]`
    return [label.trim(), { kind, about: about?.trim() || undefined, element, attribute: isGone ? says.attribute : attribute }]
  })
  setContract(draft, name, { properties: entries.length ? Object.fromEntries(entries) : null })
}

// followElements has the names go on to mean the same things of a component that was built another way: old is how it was.
export function followElements(draft, name, old) {
  const one = componentOf(draft, name)
  const { properties } = contractOf(draft, name)
  const entries = Object.entries(properties)
  if (!entries.some(([, { element }]) => element && !element.startsWith(`[${SLOT}`))) return
  const [then, now] = [old, one].map(({ page, node }) => sightOf(page, node))
  const twins = twinsOf(then, now, { asOne: (a, b) => a.key === b.key })
  const words = new Map([...wordsTwins(...[then, now].map(({ says }) => says.filter(({ sort }) => sort === 'words')), twins)].map(([was, is]) => [was.node, is.node]))
  const next = entries.map(([label, is]) => {
    const was = is.element && !is.element.startsWith(`[${SLOT}`) ? nodeBy(old, is.element) : null
    const to = was && ((is.kind === 'text' && words.get(was)) || twins.get(was))
    return [label, to && nodeBy(one, is.element) !== to ? { ...is, element: refOf(one.page, to) } : is]
  })
  if (JSON.stringify(next) !== JSON.stringify(entries)) setContract(draft, name, { properties: Object.fromEntries(next) })
}

// ---- what a copy says

const isHiding = (node) => css.inline(value(node, 'style') ?? '').items.some((item) => item.name === 'display' && item.value === 'none')
// unitOf are the words of a copy that stand where those of a property do in its component.
const unitOf = (beside, { say }) => [...beside.words].find(([, its]) => its.start === say.start)?.[0] ?? null

// saidOf is what a copy says of a property: {value, node}: words, the name of an icon (null for a drawing of its own), the address
// of a picture, true or false, a value of a choice (null for none), or how many things are in a slot. node is its element; a copy
// that has it no more answers null. beside is besideOf the copy.
export function saidOf(beside, property) {
  const { mine, theirs } = beside
  const { kind, node, attribute, word, slot, say, isVariant, isShown, isGone } = property
  if (isGone) return null
  if (isVariant) {
    const { root } = mine
    if (word) return { value: classes(root).includes(word), node: root }
    const is = attr(root, attribute) ? (value(root, attribute) ?? '') : null
    return { value: kind === 'switch' ? is !== null && is !== 'false' : is, node: root }
  }
  if (slot !== undefined) {
    const there = mine.slots.get(slot)
    return there ? { value: elements(there).length || (isText(mine.page.text, there) ? 1 : 0), node: there } : null
  }
  const unit = say ? unitOf(beside, property) : null
  if (unit) return { value: plainOf(unit.said), node: unit.node }
  const twin = theirs.get(node)
  if (!twin) return null
  if (say) return { value: '', node: twin }
  if (isShown) return { value: !isHiding(twin), node: twin }
  if (kind === 'switch') return { value: !!attr(twin, attribute) && value(twin, attribute) !== 'false', node: twin }
  if (kind === 'icon') return { value: value(twin, 'data-icon'), node: twin }
  return { value: value(twin, kind === 'picture' ? 'src' : attribute) ?? '', node: twin }
}

// propertyBy is a property by what it is called, however that is written.
export function propertyBy(list, label) {
  const plain = (words) => flat(String(words)).toLowerCase().replace(/[-_]+/g, ' ')
  return list.find((one) => one.label === label) ?? list.find((one) => plain(one.label) === plain(label)) ?? null
}

// setProperty has a copy say something of a property, as an edit by hand would. library has the icons, for one of them.
export function setProperty(draft, file, key, property, to, { library = null } = {}) {
  const beside = besideOf(draft, file, key)
  const said = beside && saidOf(beside, property)
  if (!said) throw new Error(`This copy has nothing any more that is called ${property.label}`)
  const { text } = beside.mine.page
  const { kind, attribute, word, slot, say, isVariant, isShown, values = [] } = property
  if (slot !== undefined) throw new Error(`${property.label} is a place to put things in: nothing is set of it`)
  if (isVariant) {
    if (word) return wear(draft, file, key, [null, word], !!to)
    if (kind === 'choice') return wear(draft, file, key, [attribute, to], to !== null)
    const on = values.find((one) => one !== 'false') ?? (attribute.startsWith('aria-') ? 'true' : '')
    return wear(draft, file, key, [attribute, to ? on : 'false'], !!to || values.includes('false'))
  }
  if (isShown) return onElement(draft, file, said.node.key, { display: to ? null : 'none' })
  if (say) {
    const unit = unitOf(beside, property)
    const words = escapeText(String(to)).replace(/\n/g, '<br />')
    return draft.edit(file, unit ? [{ start: unit.start, end: unit.end, text: words }] : setInner(text, said.node, words))
  }
  if (kind === 'icon') return swapIcon(draft, file, said.node.key, to, library)
  if (kind === 'switch') return draft.edit(file, setAttr(text, said.node, attribute, to ? true : null))
  return draft.edit(file, setAttr(text, said.node, kind === 'picture' ? 'src' : attribute, String(to)))
}

// hasSlots says that a component has places for its copies to fill in.
export const hasSlots = (from, name) => {
  const one = componentOf(from, name)
  return !!one && slotsOf(one.node).size > 0
}
