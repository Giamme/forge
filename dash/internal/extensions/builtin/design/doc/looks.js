// looks.js: what a thing looks like stays when it goes to another place of its page, into a new box or out of one. What only the
// place it stood in said of it, as a rule for all that is in some box, it says itself from then on.
import * as css from './css.js'
import { asWords, conditions, dressing, find, handed, HANDED, isFound, last, lasts, madeOf, rulesIn, written } from './dress.js'
import { classFor, inOrder, moveTo } from './edit.js'
import { nameIn, PLACE } from './home.js'
import { sheetsFor } from './links.js'
import { classes, outer, setAttr, value, walk } from './markup.js'
import { lasting } from './selector.js'
import { addRule, dropRule, nameOwn, setClasses } from './style.js'
import { tokensOf } from './tokens.js'

const allIn = (node) => [...walk(node)].filter((one) => one.type === 'element')
const namesIn = (decls) => decls.flatMap((decl) => Object.keys(css.expand(decl.name, decl.value)))

// What is said of the first, of every other one or of the one behind another is said anew of who stands there.
const AMONG = /:(first|last|nth|only)-|[+~]/
// How something stands in a row or in a grid is a matter of that one.
const FLOW = /^(align-self|justify-self|flex|flex-(grow|shrink|basis)|order|grid-(row|column|area)(-.*)?)$/
const CLASS = css.weight('.a')
const FEW = 3 // words that stand on a tag

// read is a page of a draft as a browser reads it; el(key) finds one of its elements.
function read(draft, file, keys) {
  const page = draft.page(file)
  const nodes = [...new Set(keys)].map((key) => page.node(key)).filter(Boolean)
  const doc = new DOMParser().parseFromString(css.apply(page.text, nodes.flatMap((node) => setAttr(page.text, node, 'data-n', node.key))), 'text/html')
  return { doc, el: (key) => doc.querySelector(`[data-n="${key}"]`) }
}
const rulesOn = (draft, file) => rulesIn(sheetsFor(draft, file), file)

// ---- something that goes to another place

// lookOf notes what dresses elements of a page, and all that is in them, before they go: {keys, own, needs}. needs are the
// custom properties that this takes, no tokens of the board, and that each has from the box it stands in: [{name: value}].
export function lookOf(view, keys) {
  const { page } = view
  const nodes = inOrder(page, keys)
  const { rules, own } = dressing(view, nodes)
  const all = rulesIn(view.sheets, view.file)
  const tokens = new Set(tokensOf(view.board).list.map(({ name }) => name))
  const names = madeOf(all, nodes.map((node) => outer(page.text, node)).join('') + JSON.stringify([rules, own])).filter((name) => !tokens.has(name))
  const needs = nodes.map((node) => {
    const [had, mine] = [node.parent.key, node.key].map((key) => handed(all, view.el(key), names))
    return Object.fromEntries(names.filter((name) => had[name] !== undefined && had[name] === mine[name]).map((name) => [name, had[name]]))
  })
  return { keys: nodes.map((node) => node.key), own, needs }
}

// keepLook has them look as they did where a draft put them, under keys, which are others where they are copies. flow has
// them say how they stand in a row too, as in a box that is new around them all, box is the key of a new one that stands in
// their place, and hands, key -> words, are what they say besides.
export function keepLook(draft, file, { own, needs, keys: before }, { keys = before, flow = false, box = null, hands = new Map() } = {}) {
  const page = draft.page(file)
  const all = keys.flatMap((key) => allIn(page.node(key))).map((node) => node.key)
  const says = new Map(own.map((one) => [all[one.at], one.says]))
  const { doc, el } = read(draft, file, [...keys, ...says.keys(), ...(box ? [box] : [])])
  const isOver = strongerOn(draft, file)
  const gone = new Set()
  const takes = new Map(keys.map((key, i) => [key, [...lacking(rulesOn(draft, file), el(key), needs[i]), ...(hands.get(key) ?? [])]]))
  const list = [...new Set([...takes.keys(), ...says.keys()])].flatMap((key) => {
    const lost = (says.get(key) ?? []).filter((entry) => (!AMONG.test(entry.text) || (box && !isFound(el(box), entry.base))) && !isFound(el(key), entry.base))
    for (const entry of lost) gone.add(entry.text)
    const left = lost.map((entry) => ({ ...entry, left: entry.left.filter((decl) => flow || !FLOW.test(decl.name)) })).filter((entry) => entry.left.length)
    const words = last([...(takes.get(key) ?? []), ...left.filter(lasts).flatMap((entry) => entry.left)])
    const more = left.filter((entry) => !lasts(entry))
    return words.length || more.length ? [{ key, words, more, strong: isOver(el(key), words) }] : []
  })
  sayEach(draft, file, list)
  forget(draft, file, doc, gone)
}

// lacking are the custom properties, needs, that an element had from its old box and does not have from the one it is in now.
function lacking(rules, el, needs) {
  const has = handed(rules, el.parentElement, Object.keys(needs))
  return Object.entries(needs).filter(([name, to]) => has[name] !== to).map(([name, value]) => ({ name, value }))
}

// moveIn moves elements within a page, file, as moveTo does, or copies of them, made. In view, where it is drawn, they look as
// they did; hands is for keepLook.
export function moveIn(draft, { file, view }, keys, parentKey, index, { made = keys, hands } = {}) {
  const look = view?.page ? lookOf(view, keys) : null
  moveTo(draft, file, made, parentKey, index)
  if (look) keepLook(draft, file, look, { keys: made, hands })
}

// strongerOn says of words of an element that some rule of its page would win over a class that says them.
function strongerOn(draft, file) {
  const rules = rulesOn(draft, file).filter((rule) => !conditions(rule).length)
  return (el, words) => {
    const mine = new Set(namesIn(words))
    const isOver = (text) => css.weight(text) > CLASS && lasting(text).state === '' && isFound(el, text)
    return rules.some(({ selector, decls }) => namesIn(decls).some((name) => mine.has(name)) && css.split(selector).some(isOver))
  }
}

// forget takes away the rules of a page's own that dressed only what went, by the selectors gone, and that find nothing now.
function forget(draft, file, doc, gone) {
  const isLeft = (text) => !gone.has(text) || find(doc, lasting(text).text).length > 0
  const rules = rulesOn(draft, file).filter(({ path, selector }) => !path && !css.split(selector).some(isLeft))
  for (const { sheet, n } of rules.reverse()) dropRule(draft.sheet(file, sheet.node), { n })
}

// ---- a box that comes, or goes

// What a word comes to where nothing is to be seen of it.
const NOTHING = [
  [/^(padding|border|outline)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|-(width|radius)$/, '0'],
  [/^(background|background-image|box-shadow|text-shadow|filter|backdrop-filter|transform|animation|transition|text-decoration)$/, 'none'],
  [/^background-color$/, 'transparent'],
  [/./, 'unset'],
]
const nothing = (name, tag) => (name === 'display' ? (tag === 'span' ? 'inline' : 'block') : NOTHING.find(([is]) => is.test(name))[1])

// bare has a new box look like nothing, whatever its page says of all that stands where it does.
export function bare(draft, file, key) {
  const { tag } = draft.page(file).node(key)
  const el = read(draft, file, [key]).el(key)
  const any = document.createElement(tag)
  const isHere = (text) => {
    const { text: base, state } = lasting(text)
    return state === '' && isFound(el, base) && !isFound(any, base)
  }
  const said = rulesOn(draft, file).filter(({ selector }) => css.split(selector).some(isHere)).flatMap(({ decls }) => decls)
  const names = new Set(said.map(({ name }) => name).filter((name) => !name.startsWith('--') && !PLACE.test(name) && !/^(min-|max-)?(width|height)$/.test(name)))
  if (names.size) onTag(draft, file, key, [...names].map((name) => ({ name, value: nothing(name, tag) })))
}

// A size of letters that is counted from the one around it.
const isShare = (name, to) => name === 'font-size' && /(\d(em|%|ex|ch|cap|ic|lh)\b|larger|smaller)/.test(to)
const isPicture = (node) => /^(img|picture|video|canvas|iframe|hr|br)$/.test(node.tag)
const hasWords = (node) => node.tag !== 'svg' || allIn(node).some((one) => one.tag === 'text')

// takenAlong is the type and the colour that elements have from the box they stand in, and would not have in another one, to:
// key -> words, for them to say there. They are in the words of the page, or as they come out where a browser says them of a
// button.
export function takenAlong(view, keys, to) {
  const { page } = view
  const rules = rulesIn(view.sheets, view.file)
  const is = (key, name) => view.shows(key, name)
  // The height of a line goes with its letters.
  const comesTo = (key, name) => (name === 'line-height' ? (parseFloat(is(key, name)) / parseFloat(is(key, 'font-size')) || 0).toFixed(2) : is(key, name))
  const there = handed(rules, view.el(to))
  const moves = keys.filter((key) => page.node(key).parent.key !== to && !isPicture(page.node(key)) && view.el(key))
  return new Map(moves.flatMap((key) => {
    const node = page.node(key)
    const from = node.parent.key
    const [had, own] = [from, key].map((one) => handed(rules, view.el(one)))
    const isHanded = (name) => own[name] === had[name] && is(key, name) === is(from, name) && (name === 'color' || hasWords(node))
    const isOther = (name) => had[name] !== there[name] || comesTo(from, name) !== comesTo(to, name)
    const inWords = (name) => had[name] !== there[name] && had[name] !== undefined && !isShare(name, had[name])
    const words = HANDED.filter((name) => isHanded(name) && isOther(name)).map((name) => ({ name, value: inWords(name) ? had[name] : is(from, name) }))
    return words.length ? [[key, words]] : []
  }))
}

// ---- words of an element's own

// sayEach has elements of a page say words of their own: {key, words, more, strong} of each, words for any time and more for some
// width or some state, and strong where a class would not do. A few words stand on the tag of the one that says them. Many,
// those that several share and what a tag cannot say stand in a rule of the page, by a class of theirs, name.
export function sayEach(draft, file, list, { name = null, few = FEW } = {}) {
  const groups = new Map()
  for (const one of list) {
    const what = JSON.stringify([one.words, one.more.map(({ state, wraps, left }) => [state, wraps, left])])
    groups.set(what, [...(groups.get(what) ?? []), one])
  }
  for (const some of groups.values()) {
    const [{ key, words, more }] = some
    const isFew = some.length === 1 && words.length <= few && !nameIn(file)
    if (!more.length && (isFew || some.some((one) => one.strong))) {
      for (const one of some) onTag(draft, file, one.key, words)
      continue
    }
    const page = draft.page(file)
    const own = nameOwn(draft, file, key, name ?? classFor(page, page.node(key)))
    for (const one of some.slice(1)) setClasses(draft, file, one.key, [...classes(draft.page(file).node(one.key)), own])
    if (words.length) addRule(draft, file, `.${own}`, asWords(words), null, [], { inTurn: true })
    for (const { state, wraps, left } of more) addRule(draft, file, `.${own}${state}`, asWords(left), null, wraps, { inTurn: true })
  }
}

// onTag says words on an element's tag, before what it says already.
function onTag(draft, file, key, words) {
  const page = draft.page(file)
  const node = page.node(key)
  const style = [words.map((decl) => `${decl.name}: ${written(decl)}`).join('; '), (value(node, 'style') ?? '').trim()].filter(Boolean).join('; ')
  draft.edit(file, setAttr(page.text, node, 'style', style || null))
}
