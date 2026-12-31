// dress.js: what dresses elements of a drawn page: every rule that is for them at some time, in some state or at
// some width, and what is stronger than what. It is what a thing takes along to look the same in another place
// (carry.js), and what a component says of itself (components.js).
import { inCss, leads } from './addresses.js'
import { beats, byStrength, find, finds, layersOf, sayersOf } from './cascade.js'
import * as css from './css.js'
import { value, walk } from './markup.js'
import { inMode, rootWords, whileOn } from './modes.js'
import { DRAWN, isNamed, isTag, lasting } from './selector.js'
import { sets, wrapOf } from './style.js'
import { namesIn, tokensOf } from './tokens.js'

export { find, finds as isFound }

// ---- what stylesheets say

export const written = ({ value: said, important }) => `${said}${important ? ' !important' : ''}`
export const asWords = (decls) => Object.fromEntries(decls.map((decl) => [decl.name, written(decl)]))

// last keeps of declarations of the same thing the one that holds, in the order in which they do.
export function last(decls) {
  const kept = new Map()
  for (const decl of decls) {
    kept.delete(decl.name)
    kept.set(decl.name, decl)
  }
  return [...kept.values()]
}

// sayIn gives what a stylesheet of a page says as the page would say it itself.
const sayIn = ({ path }, file) => (path ? (text) => inCss(text, leads(path, file)) : (text) => text)

// rulesIn lists the rules of a page's stylesheets: {path, sheet, rule, n, selector, wraps, decls, rank, order}. rule is what has
// the words, a rule or a condition within one, n its number in its sheet, and wraps are the at-rules it stands in, outermost
// first; rank is the turn of its layer (cascade.js). Its addresses are as the page, a file, says them.
export function rulesIn(sheets, file) {
  const list = []
  const turns = layersOf(sheets)
  for (const [order, sheet] of sheets.entries()) {
    const say = sayIn(sheet, file)
    const media = /^(all|screen)?$/i.test(sheet.media.trim()) ? [] : [`@media ${sheet.media.trim()}`]
    for (const { item, n, selector, around } of sayersOf(sheet.items)) {
      const decls = item.items.filter((one) => one.kind === 'decl').map(({ name, value: said, important = false }) => ({ name, value: say(said), important }))
      if (decls.length) list.push({ path: sheet.path, sheet, rule: item, n, selector, wraps: [...media, ...around.map(wrapOf)], decls, rank: turns.of(sheet, around).rank, order })
    }
  }
  return list
}

// markOf is one selector with what its rule says, as a text to compare: two pages that have the same say the same.
export const markOf = (selector, { wraps, decls }) => [...wraps, selector, decls.map((decl) => `${decl.name}: ${written(decl)}`).join('; ')].join(' { ').replace(/\s+/g, ' ')

// What an element has of its surroundings when nothing says it of the element itself.
export const HANDED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform']

// madeOf are the custom properties that some text names, and those that they are made of.
export function madeOf(rules, text) {
  const names = new Set(namesIn(text))
  for (const name of names) for (const { decls } of rules) for (const decl of decls) if (decl.name === name) for (const one of namesIn(decl.value)) names.add(one)
  return [...names]
}

// strongest is what holds of a property among places by strength, {items, rank, i}, as sets has it: null for nothing.
function strongest(places, name) {
  let best = null
  for (const place of places) {
    const has = sets(place, name)
    if (has && (!best || beats(place, best.place, !!has.decl.important, !!best.decl.important))) best = { ...has, place }
  }
  return best
}

// handed is what an element of a page hands down of that to what stands in it, and of some custom properties, names:
// {name: value}, as the nearest that says it says it. rules are rulesIn's.
export function handed(rules, el, names = []) {
  const found = {}
  const all = [...HANDED, ...names]
  const is = (up, selector) => {
    const { text, state } = lasting(selector)
    return state === '' && finds(up, text)
  }
  for (let up = el; up; up = up.parentElement) {
    const mine = rules.flatMap((rule) => {
      const weights = conditions(rule).length ? [] : css.split(rule.selector).filter((one) => is(up, one)).map(css.weight)
      return weights.length ? [{ ...rule, weight: Math.max(...weights) }] : []
    })
    const places = [...mine.sort(byStrength), { inline: true, rank: Infinity, decls: css.inline(up.getAttribute('style') ?? '').items.filter((item) => item.kind === 'decl') }].map((one, i) => ({ ...one, i, items: one.decls.map((decl) => ({ kind: 'decl', ...decl })) }))
    for (const name of all) {
      if (found[name] !== undefined) continue
      const has = strongest(places, name)
      if (has && has.value !== 'inherit') found[name] = has.value
    }
  }
  return found
}

// ---- what elements wear

// conditions are the at-rules around a rule that it hangs on: a layer says which one wins, and not when.
export const conditions = ({ wraps }) => wraps.filter((wrap) => !wrap.startsWith('@layer'))
// lasts says that a rule holds at any time.
export const lasts = (rule) => rule.state === '' && !conditions(rule).length
export const longs = (decl) => css.expand(decl.name, decl.value)

// dressing gives what dresses some elements of a page, and all that is in them.
// rules are those that dress them wherever they stand: {path, wraps, decls, parts: [{text, named, outer}]}. A part is one
// selector of a rule, and named says that it has a class or an id: one that names tags alone is there for what is in
// the elements, and what it says of the elements themselves is their own. outer says that it finds the elements themselves
// only, and nothing in them.
// own is what each of them wears only where it stands, by its number among them all: {at, says: [{text, base, state,
// wraps, decls, left}], alone}, the weakest first. left is what holds of decls past what is stronger, and alone says that
// no other rule has a say in it: then the element can say it itself. Its wraps name no layer: who takes these words along has
// them in their order.
// moved are the rules of the page's own that dress nothing else there: {sheet, n, left}, with the selectors in left that
// find nothing now. motion is the movements that the rules name.
// tags: false has what the page itself says of tags alone be the elements' own.
export function dressing(view, nodes, { tags = true, kin = [] } = {}) {
  const all = nodes.flatMap((node) => [...walk(node)]).filter((node) => node.type === 'element')
  const numbers = new Map(all.map((node, i) => [view.el(node.key), i]))
  const near = new Set(kin.flatMap((node) => [...walk(node)]).filter((node) => node.type === 'element').map((node) => view.el(node.key)))
  // What they are with nothing around them: no selector names the tag that holds them.
  const apart = document.createElement('design-apart')
  const twins = new Map()
  const pair = (el, twin) => {
    if (numbers.has(el)) twins.set(twin, numbers.get(el))
    for (const [i, kid] of [...el.children].entries()) pair(kid, twin.children[i])
  }
  const roots = new Set()
  for (const el of nodes.map((node) => view.el(node.key)).filter(Boolean)) {
    pair(el, apart.appendChild(el.cloneNode(true)))
    roots.add(numbers.get(el))
  }
  const rules = []
  const moved = []
  const worn = all.map(() => [])
  const words = view.board ? rootWords(tokensOf(view.board)) : []
  for (const { path, sheet, n, selector, wraps, decls, rank, order } of rulesIn(view.sheets, view.file)) {
    const parts = css.split(selector).map((text) => {
      const { text: base, state, away = base } = lastingIn(view, text, words)
      const found = find(view.root, base)
      const hits = found.map((el) => numbers.get(el)).filter((i) => i !== undefined)
      const named = isNamed(text)
      const anywhere = hits.length && (named || tags || path || !isTag(text)) ? find(apart, away).map((el) => twins.get(el)) : []
      const goes = named || (path && !tags) ? anywhere : anywhere.filter((i) => !roots.has(i))
      return { text, base, state, named, hits, others: found.filter((el) => !numbers.has(el) && !near.has(el)).length, goes }
    })
    const go = new Set(parts.flatMap((part) => part.goes))
    for (const { text, base, state, hits, goes } of parts) for (const at of hits) if (!go.has(at) || goes.includes(at)) worn[at].push({ text, base, state, wraps, decls, goes: go.has(at), weight: css.weight(text), rank, order, n })
    const kept = parts.filter((part) => part.goes.length)
    if (kept.length) rules.push({ path, wraps, decls, parts: kept.map(({ text, state, named, goes }) => ({ text, named, outer: goes.every((i) => roots.has(i)) && !DRAWN.test(state ?? '') })) })
    if (!path && parts.some((part) => part.hits.length) && parts.every((part) => part.named && !part.others)) moved.push({ sheet, n, left: parts.filter((part) => !part.hits.length).map((part) => part.text) })
  }
  const own = worn.flatMap((list, at) => {
    const { says, alone } = ownOf(list, css.inline(value(all[at], 'style') ?? ''))
    return says.length ? [{ at, says, alone }] : []
  })
  return { rules, own, moved, motion: motionOf(view, worn.flat()) }
}

// lastingIn is a selector without what passes. That the page shows another mode now is something that passes, too: away is it for what
// stands on no page then.
function lastingIn(view, text, words) {
  const now = lasting(text)
  const mode = inMode(text, words)
  if (!mode || find(view.root, now.text).length) return now
  const on = lasting(mode.text)
  return { text: on.text, away: lasting(inMode(text, words, ':is(*)').text).text, state: on.state === null ? null : `${on.state}${whileOn(mode.word)}` }
}

// inOrder has all that dresses an element, the weakest first.
const inOrder = (list) => list.toSorted(byStrength)

// pastIn answers of one of those what it says that holds past what is stronger: the others, and what the element says itself.
function pastIn(sorted, inline) {
  const places = [...sorted.map((entry) => (lasts(entry) ? { ...entry, items: entry.decls.map((decl) => ({ kind: 'decl', ...decl })) } : { items: [] })), { ...inline, inline: true, rank: Infinity }].map((one, i) => ({ ...one, i }))
  return (entry) => {
    const own = { ...entry, i: sorted.indexOf(entry) }
    const hidden = (name, important) => places.some((place) => {
      const has = place.i !== own.i && sets(place, name)
      return has && beats(place, own, !!has.decl.important, !!important)
    })
    return entry.decls.flatMap((decl) => {
      const each = Object.entries(longs(decl))
      const seen = each.filter(([name]) => !hidden(name, decl.important))
      // What a background only sets back needs no word where nothing said otherwise.
      const needed = ([name, said]) => css.FIRST[name] !== said || sorted.some(({ decls }) => decls.some((one) => ![undefined, said].includes(longs(one)[name])))
      return seen.length === each.length ? [decl] : seen.filter(needed).map(([name, said]) => ({ name, value: said, important: decl.important }))
    })
  }
}

// wornBy is what the stylesheets of a page say of an element, the weakest first: {path, sheet, n, text, state, wraps, weight,
// rank, decls, left}. left is what holds of it, and wraps names no layer, as in dressing.
export function wornBy(view, node) {
  const el = view.el(node.key)
  const list = rulesIn(view.sheets, view.file).flatMap((rule) =>
    css.split(rule.selector).flatMap((text) => {
      const { text: base, state } = lasting(text)
      return state !== null && !DRAWN.test(state) && finds(el, base) ? [{ ...rule, wraps: conditions(rule), text, state, weight: css.weight(text) }] : []
    }),
  )
  const sorted = inOrder(list)
  const left = pastIn(sorted, css.inline(value(node, 'style') ?? ''))
  return sorted.map((entry) => ({ ...entry, left: left(entry) }))
}

function ownOf(list, inline) {
  const sorted = inOrder(list)
  const left = pastIn(sorted, inline)
  const says = sorted
    .filter((entry) => !entry.goes && entry.state !== null)
    .map((entry) => ({ text: entry.text, base: entry.base, state: entry.state, wraps: conditions(entry), decls: entry.decls, left: left(entry) }))
    .filter((entry) => entry.left.length)
  const names = new Set(says.filter(lasts).flatMap((entry) => entry.left.flatMap((decl) => Object.keys(longs(decl)))))
  const alone = says.every(lasts) && !sorted.some((entry) => entry.goes && !lasts(entry) && entry.decls.some((decl) => Object.keys(longs(decl)).some((name) => names.has(name))))
  return { says, alone }
}

// motionOf are the movements that rules name, as their sheets say them: {name, path, text}.
function motionOf({ sheets, file }, rules) {
  const names = new Set(rules.flatMap(({ decls }) => decls.filter(moves).flatMap((decl) => decl.value.split(/[\s,]+/))))
  const found = new Map()
  if (names.size) for (const sheet of sheets) for (const item of css.walk(sheet.items)) if (isMotion(item) && names.has(item.prelude)) found.set(item.prelude, { name: item.prelude, path: sheet.path, text: sayIn(sheet, file)(css.moved(sheet.text, item)) })
  return [...found.values()]
}
export const moves = (decl) => /^animation(-name)?$/.test(decl.name)
export const isMotion = (item) => item.kind === 'at' && item.name === 'keyframes'
