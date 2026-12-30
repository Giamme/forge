// within.js: what an element says only as far as a change goes (reach.js), as on a phone: in a rule in a condition of its page,
// @media (max-width: 768px). What stands on the element's tag holds at every size and wins over any rule: what is said of the
// same there goes to a rule of its own first, so that the page looks as it did at the other widths.
import { inCss, leads } from './addresses.js'
import { aroundOf, isMet, ruleOf, sayersOf } from './cascade.js'
import * as css from './css.js'
import { written } from './dress.js'
import { classFor } from './edit.js'
import { homeOf, linkOurs, ours } from './home.js'
import { classes, elements, value, walk } from './markup.js'
import { limitOf, narrower } from './reach.js'
import { classesIn, classText, drawnIn, isGround, isPlainName } from './selector.js'
import { addRule, envOf, hides, inRule, isMine, matches, nameOwn, onElement, partOf, plain, ruleIn, rulesOf, said, saidOf, selectorOf, sets, spotIn, strong, styleOf, wrapOf } from './style.js'
import { catalogue, wordFor } from './utility.js'

const conditionsOf = aroundOf
// isHere says that a rule holds at no width that a change leaves alone, where there are such.
const isHere = ({ inline, at }) => !inline && at.length > 0 && !at.includes(true)

// setWithin writes values of an element so that they hold only as far as view.reach says: where that is said now, else in a rule
// of the element's own, or with to in the rule with that one's selector. Things that are changed alike share one, when a
// selector finds them all (reach.all). What the page says for every size as well needs no word here.
export function setWithin(draft, view, key, values, to, rules) {
  const { reach } = view
  const { all = null } = reach
  const isOne = isIts(to, all)
  const own = rules.findLast((entry) => isHere(entry) && isOne(entry))
  const rest = rules.filter((entry) => !(isHere(entry) && isOne(entry)))
  const isSaid = (name, next) => Object.entries(css.expand(name, next)).every(([one, says]) => said(rest, one)?.value === says)
  const [fresh, shared] = [{}, {}]
  for (const [name, value] of Object.entries(values)) {
    const next = value !== null && isSaid(name, value) ? null : value
    const now = saidOf(rules, name)
    const weighs = (says) => strong(now, says)
    if (to) {
      if (isHere(to)) inRule(draft, view, to, name, next)
      else if (next === null && own) inRule(draft, view, own, name, null)
      else if (next !== null) shared[name] = next
      // What wins over that rule on this element would hide the change of it.
      if (next !== null && now && now.entry !== to && now.entry !== own && hides(rules, now, to)) fresh[name] = weighs(next)
      continue
    }
    const place = now && (isMine(now.entry, name) || now.entry === own) ? now.entry : own && !hides(rules, now, own) ? own : null
    if (place) inRule(draft, view, place, name, place === now?.entry ? next : weighs(next))
    else if (next !== null) fresh[name] = weighs(next)
  }
  if (Object.keys(shared).length) sayIn(draft, view, selectorOf(to.rule), shared, reach.query, { path: to.sheet.path, wraps: conditionsOf(to.rule).map(wrapOf) })
  draft.reach = reach
  for (const { layer, says } of tiers(fresh, rules)) sayHere(draft, view, key, says, rules, layer)
}

// tiers sorts values by the layer that a rule has to stand in to win over what says the same of an element now: [{layer, says}],
// layer null for a rule in none. That wins over all layers, but for what is important in one: there it takes another word in it.
export function tiers(values, rules) {
  const list = new Map()
  for (const [name, to] of Object.entries(values)) {
    const now = saidOf(rules, name)
    const layer = now?.decl.important && now.entry.layer && !now.entry.layer.includes('(') ? now.entry.layer : null
    list.set(layer, { ...list.get(layer), [name]: strong(now, to) })
  }
  return [...list].map(([layer, says]) => ({ layer, says }))
}

// sayHere has a rule of the element's own say something for the widths of the reach alone.
function sayHere(draft, view, key, fresh, rules, layer) {
  const { reach } = view
  const { all = null } = reach
  const names = Object.keys(fresh)
  const words = spoken(draft, view, key, names)
  const base = lasting(draft, view, key, words, rules, all && sayAlike(view, all, words) ? all : null)
  const against = rules.filter((entry) => !entry.inline && names.some((name) => sets(entry.rule, name)))
  sayIn(draft, view, ownSelector(draft, view, key, rules, against, { query: reach.query, made: base, all, layer }), fresh, reach.query, { wraps: layer ? [`@layer ${layer}`] : [] })
}

// isFor says that a rule is one with the selector of the rule that is meant, or with none one of the element's own; isIts, that
// it is one of the page's own with a selector for those that are changed alike (all), too.
const isFor = (to) => (entry) => !entry.inline && (to ? plain(entry.selector) === plain(to.selector) && entry.sheet.path === to.sheet.path : entry.own && !entry.state)
const isIts = (to, all) => (entry) => isFor(to)(entry) || (!to && !!all && !entry.inline && !entry.sheet.path && plain(entry.selector) === all)

// onlyHere is what an element says only as far as a change goes, itself or by the rule that is meant: [{entry, name, value}].
export const onlyHere = (rules, to = null, all = null) =>
  rules.filter((entry) => isHere(entry) && isIts(to, all)(entry)).flatMap((entry) => entry.rule.items.filter((item) => item.kind === 'decl').map(({ name, value: says }) => ({ entry, name, value: says })))

// widened takes what an element says only here of some properties out of its page: a change for every size is to show here, too.
// It answers the rules that are left, and the one with the selector that is meant among them.
export function widened(draft, view, names, to, rules) {
  const gone = rules.filter((entry) => isHere(entry) && isFor(to)(entry))
  for (const entry of gone) for (const name of names) if (sets(entry.rule, name)) inRule(draft, view, entry, name, null)
  const left = rules.filter((entry) => !gone.includes(entry))
  return { rules: left, base: to && left.findLast(isFor(to)) }
}

// asBase writes values for every size in a rule with the selector of one that stands in a condition, where there is no such.
export function asBase(draft, view, { rule, sheet }, values) {
  const says = Object.fromEntries(Object.entries(values).filter(([, to]) => to !== null))
  if (Object.keys(says).length) sayIn(draft, view, selectorOf(rule), says, null, { path: sheet.path })
}

// forEverySize writes values of an element in a rule of its own, where a rule for another width says something of the same.
export function forEverySize(draft, view, key, values, rules) {
  const moved = spoken(draft, view, key, Object.keys(values))
  lasting(draft, view, key, { ...moved, ...values }, rules)
}

// offTag has what an element says of some properties on its tag stand in a rule of its own, for every size. It answers the
// rule's selector, null where the tag says nothing of them.
export const offTag = (draft, view, key, names, rules) => lasting(draft, view, key, spoken(draft, view, key, names), rules)

// limitIn is how far the conditions go that a rule stands in: {most}, {least} or both, null for none that asks for a width alone.
export const limitIn = (rule) => conditionsOf(rule).filter((item) => item.name === 'media').map((item) => limitOf(item.prelude)).filter(Boolean).reduce((a, b) => (a ? (narrower(a, b) ?? b) : b), null)

// whenSays is what a rule stands in beside the widths that it is for: its layer, a container, another condition.
export const whenSays = ({ rule, layer }) => [
  ...(layer ? [`layer ${layer}`] : []),
  ...aroundOf(rule).flatMap(({ name, prelude }) => (name === 'layer' || (name === 'media' && limitOf(prelude)) ? [] : [name === 'media' ? prelude : `${name} ${prelude}`])),
]

// elsewhere are the rules of an element that hold only at other widths than its frame has: [{rule, sheet}].
export function elsewhere(view, key) {
  const el = view.el(key)
  const env = envOf(view)
  const part = partOf(view, key)
  const asks = (item) => item.name === 'media' && limitOf(item.prelude)
  const isAway = ({ around }) => around.some((item) => asks(item) && !css.media(item.prelude, env)) && isMet(around.filter((item) => !asks(item)), env, (query) => view.meets?.(key, query, part) ?? false)
  const isIt = (sayer) => isAway(sayer) && sayer.parts.some((one) => one.drawn === part && matches(el, one.base))
  return view.sheets.flatMap((sheet) => sayersOf(sheet.items).filter(isIt).map(({ item }) => ({ rule: item, sheet })))
}

// ---- the element's own words

// spoken takes out of an element's tag what it says of some properties, whole declarations, and answers them.
function spoken(draft, view, key, names) {
  const isOf = ({ name: said }) => names.some((name) => said === name || css.covers(said).includes(name) || css.covers(name).includes(said))
  const decls = css.inline(value(draft.page(view.file).node(key), 'style') ?? '').items.filter((item) => item.kind === 'decl' && isOf(item))
  onElement(draft, view.file, key, Object.fromEntries(decls.map((decl) => [decl.name, null])))
  return Object.fromEntries(decls.map((decl) => [decl.name, written(decl)]))
}

// sayAlike says that all that a selector finds say the same words on their tags.
function sayAlike(view, selector, words) {
  const isSaid = ({ items }) => Object.entries(words).every(([name, to]) => items.some((item) => item.kind === 'decl' && item.name === name && written(item) === to))
  const those = [...walk(view.page.body)].filter(({ type, key }) => type === 'element' && view.el(key) && matches(view.el(key), selector))
  return those.every((node) => isSaid(css.inline(value(node, 'style') ?? '')))
}

// lasting has a rule of the element's own, or one for all that say the same (shared), say something for every size, and answers its
// selector, null for nothing to say.
function lasting(draft, view, key, values, rules, shared = null) {
  const names = Object.keys(values)
  if (!names.length) return null
  // What says the same at the widths that are left alone stays behind it, as it was behind the tag.
  const all = [...new Set(rules.flatMap((entry) => [entry, ...entry.above]))]
  const against = all.filter((entry) => !entry.inline && !isHere(entry) && names.some((name) => sets(entry.rule, name)))
  const selector = ownSelector(draft, view, key, rules, against, { all: shared })
  sayIn(draft, view, selector, values, null)
  return selector
}

// ---- a selector and a place

// ownSelector finds one element and nothing else, and wins over rules that say the same of it (against): one that it has
// already, made if it was made before in this draft, body for the page itself, or its own class. query is the condition that
// its rule is to stand in. all is one for those that are changed alike with it: that goes first, unless what this one says by
// itself (made) would win.
function ownSelector(draft, view, key, rules, against, { query = null, made = null, all = null, layer = null } = {}) {
  const { path, node } = takes(draft, view.file, key === view.page.body.key)
  const { text } = draft.sheet(path ?? view.file, node)
  const spot = spotIn(css.parse(text).items, query)
  const at = spot.into?.close ?? spot.before?.start ?? Infinity
  const order = view.sheets.findIndex((sheet) => (path ? sheet.path === path : sheet.node?.key === node.key))
  const isBefore = (entry) => (entry.order === order ? (ruleIn(text, entry)?.start ?? 0) < at : order < 0 || entry.order < order)
  const wins = (selector) => {
    const weight = css.weight(selector)
    // What stands in another layer than this one is stronger or weaker for that alone.
    return against.every((entry) => entry.layer !== layer || weight > entry.weight || (weight === entry.weight && isBefore(entry)))
  }
  const isAlone = ({ rule, sheet }) => (sheet.path ?? null) === path && oneClass(selectorOf(rule)) && !isAnyones(view, selectorOf(rule)) && view.root.querySelectorAll(selectorOf(rule)).length === 1
  const own = [
    ...rules.filter((entry) => entry.own && !entry.inline && !entry.state && !/[,&]/.test(entry.selector) && !ruleOf(ruleOf(entry.rule).parent)).reverse(),
    ...elsewhere(view, key).filter(isAlone).map(({ rule }) => ruleOf(rule)),
  ].map(({ selector }) => plain(selector))
  const shared = all && (!made || css.weight(all) >= css.weight(made)) ? (path ? held(draft, view.file, all) : all) : null
  const found = [shared, made, ...own, key === view.page.body.key && 'body'].find((selector) => selector && wins(selector))
  if (found) return found
  const name = own.map(oneClass).find(Boolean) ?? classText(freshClass(draft, view, key))
  if (wins(name)) return path ? held(draft, view.file, name) : name
  return beyond(view, key, name, against.filter((entry) => entry.layer === layer))
}
// oneClass is a selector that is one class and nothing else, null for any other.
const oneClass = (selector) => /^\.(?:[\w\u0080-\uffff-]|\\[0-9a-f]{1,6}\s?|\\[^\n])+$/i.exec(plain(selector))?.[0] ?? null

// isAnyones says that a selector is a class that says one small thing of whatever wears it (utility.js): no name of these alone.
export const isAnyones = (view, selector) => !!oneClass(selector) && !!catalogue(view).get(classesIn(selector)[0])?.isUtility

// beyond is a selector of an element's own that weighs more than any of those against it: with the words of the heaviest one.
function beyond(view, key, name, against) {
  const most = against.reduce((a, b) => (b.weight > a.weight ? b : a))
  const parts = css.split(selectorOf(most.rule)).map((part) => drawnIn(part).base).filter((part) => matches(view.el(key), part))
  return parts.length ? `${parts.reduce((a, b) => (css.weight(b) > css.weight(a) ? b : a))}${name}` : name
}
// heavier is a selector of an element's own as it is, or one that weighs enough for a rule in a layer, null for none, to win over
// others with all that passes behind it, such as :hover::before.
export function heavier(view, key, selector, passing, against, layer = null) {
  const those = against.filter((entry) => entry.layer === layer)
  return those.every((entry) => css.weight(`${selector}${passing}`) >= entry.weight) || !oneClass(selector) ? selector : beyond(view, key, selector, those)
}

// ofAll is a selector that finds some elements of a page and nothing else on it: a class that they alone have, what a rule says
// for them, as ".items label", or their place in things of which there is one, as ".row > :nth-child(3)", or in the rows of a
// table, as "tbody > tr > :nth-child(3)". null for none.
export function ofAll(view, keys) {
  const [first, ...more] = keys.map((key) => classes(view.page.node(key)))
  const name = first.find((one) => isPlainName(one) && !isAnyones(view, `.${one}`) && more.every((list) => list.includes(one)) && view.root.querySelectorAll(`.${one}`).length === keys.length)
  if (name) return `.${name}`
  const isTheirs = ({ inline, state, selector, count, rule }) => !inline && !state && count === keys.length && !/[,&]/.test(selector) && !ruleOf(ruleOf(rule).parent) && !isAnyones(view, selector) && keys.every((key) => matches(view.el(key), selector))
  const theirs = rulesOf(view, keys[0]).findLast(isTheirs)
  return theirs ? plain(theirs.selector) : byPlace(view, keys)
}
function byPlace(view, keys) {
  const nodes = keys.map((key) => view.page.node(key))
  const [{ tag }] = nodes
  const finds = (selector) => !!selector && view.root.querySelectorAll(selector).length === keys.length && keys.every((key) => matches(view.el(key), selector))
  if (/^t(able|head|body|foot|r)$/.test(tag) && finds(tag)) return tag
  const holders = [...new Set(nodes.map(({ parent }) => parent))]
  const [place, ...others] = new Set(nodes.map((node) => elements(node.parent).indexOf(node) + 1))
  const areRows = tag === 'tr' && holders.length === 1
  const theirs = (areRows || (holders.length === keys.length && !others.length)) && ofAll(view, holders.map(({ key }) => key))
  const selector = theirs && `${theirs} > ${areRows ? 'tr' : `:nth-child(${place})`}`
  return finds(selector) ? selector : null
}

// freshClass is a class that the element got in this draft, or gets now, named for it.
function freshClass(draft, view, key) {
  const was = view.page.node(key)
  const now = draft.page(view.file).node(key)
  const had = was ? classes(was) : []
  return classes(now).find((name) => !had.includes(name)) ?? nameOwn(draft, view.file, key, wordFor(view, had, now.tag, classFor(was ? view.page : draft.page(view.file), was ?? now)))
}

// takes is the stylesheet that new rules of a page go to, {path, node}: its own <style>, or components.css for the page of a
// component, but for those that are about the page itself.
function takes(draft, file, isPage) {
  const path = isPage ? null : homeOf(file)
  if (!path) return { path, node: styleOf(draft, file) }
  linkOurs(draft, file)
  if (draft.text(path) === null) draft.write(path, '')
  return { path, node: null }
}
// held is a selector of a component's page that finds nothing outside of its copies.
const held = (draft, file, selector) => css.parse(ours(draft, file, `${selector} {}`)).items[0].selector

// sayIn has the rule with a selector say something, in a condition or for every size: where new rules of the page go, or in a
// sheet of the board (to); wraps are more at-rules that it stands in. It makes the rule where there is none.
function sayIn(draft, view, selector, values, query, { path: to = null, wraps = [] } = {}) {
  const { file } = view
  const { path, node } = to ? { path: to, node: null } : takes(draft, file, css.split(selector).every(isGround))
  const says = path ? Object.fromEntries(Object.entries(values).map(([name, to]) => [name, inCss(to, leads(file, path))])) : values
  const find = () => {
    const sheet = draft.sheet(path ?? file, node)
    const { items } = css.parse(sheet.text)
    const { into, before } = spotIn(items, query)
    let list = query === null ? items.slice(0, before ? items.indexOf(before) : undefined) : (into?.items ?? [])
    for (const wrap of wraps) list = list.findLast((item) => item.kind === 'at' && item.items && plain(wrapOf(item)) === plain(wrap))?.items ?? []
    return { sheet, rule: list.findLast((item) => item.kind === 'rule' && plain(item.selector) === plain(selector)) }
  }
  if (!find().rule) return addRule(draft, file, selector, says, path, [...(query === null ? [] : [`@media ${query}`]), ...wraps])
  for (const [name, to] of Object.entries(says)) {
    const { sheet, rule } = find()
    sheet.edit(css.setDecl(sheet.text, rule, name, to))
  }
  return undefined
}

// sweep takes the rules out of a draft that said something for some widths only and say nothing now, with their conditions.
export function sweep(draft) {
  for (const path of draft.texts.keys()) {
    if (draft.text(path) === null || !/\.(html|css)$/.test(path)) continue
    const nodes = path.endsWith('.css') ? [null] : [...walk(draft.page(path).root)].filter((node) => node.type === 'element' && node.tag === 'style' && !node.svg)
    for (const node of nodes) {
      const sheet = () => draft.sheet(path, node)
      for (let bare = bareIn(sheet().text); bare; bare = bareIn(sheet().text)) {
        while (bare.parent?.items.length === 1) bare = bare.parent
        sheet().edit(css.dropBlock(sheet().text, bare))
      }
    }
  }
}
const bareIn = (text) =>
  [...css.walk(css.parse(text).items)].find((item) => item.kind === 'rule' && !/\S/.test(text.slice(item.open, item.close)) && conditionsOf(item).some((up) => up.name === 'media' && limitOf(up.prelude)))
