// variants.js: the variants of a component (guise.js says how its rules name them): which there are, one that a copy wears,
// one made of how a copy looks, and another name for one, or none.
import { inCss, leads } from './addresses.js'
import * as css from './css.js'
import { conditions, find, rulesIn, written } from './dress.js'
import { asked, asks, each, guiseOf, isPlain, isSaid, isWorn, named, sameGuise } from './guise.js'
import { componentOf, copiesOf, homeOf, PLACE } from './home.js'
import { sheetsFor } from './links.js'
import { attr, classes, elements, setAttr, value } from './markup.js'
import { compounds, lasting, renamed as withNames } from './selector.js'
import { dressVariant, dropEmpty, inRule, onElement, selectorOf } from './style.js'

// rulesFor are the rules that say something of a variant of a component: {path, node, n, rule, i, part, guise}, one for each
// selector that does: part, the i-th of its rule. node is the <style> they stand in where they are in no file.
function rulesFor(from, one) {
  return sheetsFor(from, one.file).flatMap(({ path, node, items }) => {
    let n = -1
    return [...css.walk(items)].flatMap((rule) => {
      if (rule.kind !== 'decl') n++
      if (rule.kind !== 'rule') return []
      const [at, own] = [n, css.split(rule.selector).length]
      // A rule in another says its selectors for each of that one's.
      return css.split(selectorOf(rule)).flatMap((part, i) => {
        const guise = asks(part, one)
        return isPlain(guise) ? [] : [{ path, node, n: at, rule, i: i % own, part, guise }]
      })
    })
  })
}

// variantsOf says what variants a component has: props, the properties, {attribute, values, first}, with first what the
// component says itself, null for nothing, and words, the classes that change it.
export function variantsOf(from, name) {
  const one = componentOf(from, name)
  const props = new Map()
  const words = new Set()
  if (!one) return { props: [], words: [] }
  const own = (attribute) => (attr(one.node, attribute) ? (value(one.node, attribute) ?? '') : null)
  for (const { guise } of rulesFor(from, one)) {
    for (const [attribute, to] of Object.entries(guise.attributes)) {
      if (!props.has(attribute)) props.set(attribute, new Set(own(attribute) === null ? [] : [own(attribute)]))
      props.get(attribute).add(to)
    }
    for (const word of guise.words) words.add(word)
  }
  return { props: [...props].map(([attribute, values]) => ({ attribute, values: [...values], first: own(attribute) })), words: [...words] }
}

// guisesOf are the variants that the rules of a component name, those of two things at once behind the others.
export function guisesOf(from, name) {
  const one = componentOf(from, name)
  const list = []
  for (const { guise } of one ? rulesFor(from, one) : []) if (!list.some((other) => sameGuise(other, guise))) list.push(guise)
  return list.sort((a, b) => each(a).length - each(b).length)
}

// variantRules are those rules as a person reads them, in the order they weigh: {guise, path, selector, text}.
export const variantRules = (from, name) =>
  rulesFor(from, componentOf(from, name)).map(({ path, rule, part, guise }) => ({
    guise,
    path,
    selector: part,
    text: rule.items.filter((item) => item.kind === 'decl').map((decl) => `${decl.name}: ${written(decl)}`).join('; '),
  }))

// hasGuise says that a component has such a variant, or all of the variants that one of several at once is made of.
export function hasGuise(from, guise) {
  const { props, words } = variantsOf(from, guise.name)
  return each(guise).every(([attribute, to]) => (attribute === null ? words.includes(to) : !!props.find((prop) => prop.attribute === attribute)?.values.includes(to)))
}

// ---- a copy as one of them

// wear has an element say one thing of a variant: [attribute, value], with null for none, or [null, word], which is on or not.
export function wear(draft, file, key, [attribute, to], on = true) {
  const { text } = draft.page(file)
  const node = draft.page(file).node(key)
  if (attribute !== null) return draft.edit(file, setAttr(text, node, attribute, on ? to : null))
  const names = classes(node).filter((one) => one !== to)
  return draft.edit(file, setAttr(text, node, 'class', [...names, ...(on ? [to] : [])].join(' ') || null))
}

// What most likely is a variant, also where no rule of the component speaks of such a property.
const USUAL = /^data-(kind|variant|size|tone|look)$/

const literal = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// answers says that a selector asks for what an element says: this value of an attribute, or any.
const answers = (selector, attribute, to) =>
  [...selector.matchAll(new RegExp(`\\[\\s*${attribute}\\s*(?:([~|^$*]?=)\\s*(?:"([^"]*)"|'([^']*)'|([^\\]\\s]+))\\s*[is]?\\s*)?\\]`, 'g'))].some(([, how, a, b, c]) => how !== '=' || (a ?? b ?? c) === to)

// lostOn lists what a copy says of a variant that no rule on its page answers: {attribute, to, others}, others being what
// the component's rules know of that property.
export function lostOn(from, file, node) {
  const said = node.attrs.filter(({ name }) => name.startsWith('data-') && isSaid(name))
  if (!said.length) return []
  const { props } = variantsOf(from, value(node, 'data-component'))
  const selectors = sheetsFor(from, file).flatMap(({ items }) => [...css.walk(items)].filter((rule) => rule.kind === 'rule').map(selectorOf))
  return said.flatMap(({ name: attribute, value: is }) => {
    const prop = props.find((one) => one.attribute === attribute)
    const to = is ?? ''
    if ((!prop && !USUAL.test(attribute)) || prop?.first === to || selectors.some((selector) => answers(selector, attribute, to))) return []
    return [{ attribute, to, others: prop?.values ?? [] }]
  })
}

// ---- made of a copy

// lookOf is what an element of a frame says of its look by itself, on its tag and in rules of the page that find nothing else:
// {decls, state, wraps, entry}, with entry where it stands. Where the copy stands is no part of its look.
function lookOf(view, node, all, isOuter) {
  const looks = (decls) => decls.filter((decl) => !(isOuter && PLACE.test(decl.name)))
  const inline = looks(css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl'))
  const own = all.toSorted((a, b) => a.rank - b.rank).flatMap(({ path, sheet, rule, n, selector, wraps, decls }) => {
    if (path || css.split(selector).length > 1 || !looks(decls).length) return []
    const { text, state } = lasting(selector)
    const found = state === null ? [] : find(view.root, text)
    return found.length === 1 && found[0] === view.el(node.key) ? [{ decls: looks(decls), state, wraps: conditions({ wraps }), entry: { sheet, rule, n } }] : []
  })
  return [...own, ...(inline.length ? [{ decls: inline, state: '', wraps: [], entry: null }] : [])]
}

// makeVariant gives a component a variant, which looks as the component does. With a copy, {view, key}, that one becomes it,
// and what was styled on it alone is what the variant looks like. It answers how much of that there was.
export function makeVariant(draft, name, guise, copy = null) {
  if (!guisesOf(draft, name).some((one) => sameGuise(one, guise))) dressVariant(draft, name, guise, null, {})
  if (!copy) return 0
  const { view, key } = copy
  const { file, page } = view
  const all = rulesIn(view.sheets, file)
  const lead = leads(file, homeOf(componentOf(draft, name).file))
  const gone = []
  const left = new Map() // the key of a <style> -> the numbers of its rules that say less now
  const meet = (node, twin, isOuter) => {
    for (const { decls, state, wraps, entry } of lookOf(view, node, all, isOuter)) {
      dressVariant(draft, name, guise, twin.key, Object.fromEntries(decls.map((decl) => [decl.name, inCss(written(decl), lead)])), { state, wraps })
      for (const decl of decls) gone.push(() => (entry ? inRule(draft, view, entry, decl.name, null) : onElement(draft, file, node.key, { [decl.name]: null })))
      if (entry) left.set(entry.sheet.node.key, [...(left.get(entry.sheet.node.key) ?? []), entry.n])
    }
    // A copy of another component in it follows that one.
    if (!isOuter && value(node, 'data-component')) return
    for (const kid of elements(twin)) {
      const nth = elements(twin).filter((one) => one.tag === kid.tag).indexOf(kid)
      const like = elements(node).filter((one) => one.tag === kid.tag)[nth]
      if (like) meet(like, kid, false)
    }
  }
  meet(page.node(key), componentOf(draft, name).node, true)
  for (const go of gone) go()
  for (const [style, ns] of left) dropEmpty(() => draft.sheet(file, draft.page(file).node(style)), ns)
  for (const thing of each(guise)) wear(draft, file, key, thing)
  return gone.length
}

// ---- another name, and none

// change has the selectors of a component that isMeant picks, by the guise they ask for, say something else: work gets one and
// answers it as it is to be, or null for it to go.
function change(draft, name, isMeant, work) {
  const one = componentOf(draft, name)
  const sheets = new Map()
  for (const found of rulesFor(draft, one)) {
    if (!isMeant(found.guise)) continue
    const id = found.path ?? found.node.key
    if (!sheets.has(id)) sheets.set(id, new Map())
    const rules = sheets.get(id)
    rules.set(found.n, { ...found, parts: new Set([...(rules.get(found.n)?.parts ?? []), found.i]) })
  }
  for (const rules of sheets.values()) {
    const [{ path, node }] = rules.values()
    const sheet = path ? draft.sheet(path) : draft.sheet(one.file, node)
    const edits = [...rules.values()].flatMap(({ rule, parts }) => {
      const next = css.split(rule.selector).flatMap((part, i) => (parts.has(i) ? (work(part) ?? []) : [part]))
      return next.length ? [{ start: rule.start, end: rule.to, text: next.join(', ') }] : css.dropBlock(sheet.text, rule)
    })
    // What stands in a rule that goes, goes with it.
    sheet.edit(edits.filter((edit) => !edits.some((other) => other !== edit && other.text === '' && other.start <= edit.start && other.end >= edit.end)))
  }
}
const holds = ([attribute, to]) => (guise) => (attribute === null ? guise.words.includes(to) : guise.attributes[attribute] === to)

// saying is a selector that says something else, to, of one thing of a variant: null for nothing. One that is only on may be said
// without a word.
function saying(part, [attribute, was], to) {
  if (attribute === null) return withNames(part, new Map([[was, to && to[1]]]))
  const said = `=\\s*["']?${literal(was)}["']?\\s*[is]?\\s*`
  const is = new RegExp(`\\[\\s*${attribute}\\s*${/^(true)?$/.test(was) ? `(${said})?` : said}\\]`, 'g')
  return part.replace(is, to === null ? '' : asked(guiseOf(to)))
}

// plainOf is a selector without what it asks of a variant: it finds the same things while no variant is worn.
export const plainOf = (part, guise) =>
  compounds(each(guise).reduce((text, thing) => saying(text, thing, null), part))
    .map((one, i) => (i % 2 ? one : one || '*'))
    .join('')

// wearers are the component itself and its copies that say one thing of a variant.
const wearers = (draft, name, thing) =>
  [componentOf(draft, name), ...copiesOf(draft, name)].map(({ file, key, node }) => ({ file, key: key ?? node.key })).filter(({ file, key }) => isWorn(draft.page(file).node(key), guiseOf(thing)))

// canRename says that a variant has a name of the board's own: what an element says of its state, such as disabled, has not.
export const canRename = (guise) => each(guise).length === 1 && each(guise).every(([attribute]) => attribute === null || attribute.startsWith('data-'))

// renamed is what a thing of a variant is that a person calls something else. One that is on or off by itself is called as
// its attribute is, or as its class.
function renamed([attribute, was], title) {
  if (attribute !== null) return named(title, /^(true)?$/.test(was) ? null : attribute)
  const said = named(title, 'class')
  return said && [null, /^\d/.test(said[1]) ? `is-${said[1]}` : said[1]]
}

// renameVariant gives one thing of a variant the name that a person says, which its copies take over. It answers the thing.
export function renameVariant(draft, name, thing, title) {
  const to = renamed(thing, title)
  if (!to || sameGuise(guiseOf(to), guiseOf(thing))) return thing
  if (guisesOf(draft, name).some((guise) => holds(to)(guise))) throw new Error('A variant is called that already')
  const worn = wearers(draft, name, thing)
  change(draft, name, holds(thing), (part) => saying(part, thing, to))
  for (const { file, key } of worn) {
    wear(draft, file, key, thing, false)
    wear(draft, file, key, to)
  }
  return to
}

// dropVariant takes one away: its rules go, and the copies that were it are as the component is. Of one that is two things at
// once only its own rules go, those for just that.
export function dropVariant(draft, name, guise) {
  const things = each(guise)
  if (things.length > 1) return change(draft, name, (other) => sameGuise(other, guise), () => null)
  const worn = wearers(draft, name, things[0])
  change(draft, name, holds(things[0]), () => null)
  for (const { file, key } of worn) wear(draft, file, key, things[0], false)
  return undefined
}
