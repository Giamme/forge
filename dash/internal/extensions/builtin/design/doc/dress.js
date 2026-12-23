// dress.js: what dresses elements of a drawn page: every rule that is for them at some time, in some state or at
// some width, and what is stronger than what. It is what a thing takes along to look the same in another place
// (carry.js), and what a component says of itself (components.js).
import { inCss, leads } from './addresses.js'
import * as css from './css.js'
import { value, walk } from './markup.js'
import { selectorOf, sets, wrapOf } from './style.js'
import { namesIn } from './tokens.js'

// ---- what a selector says

// What passes, or is only drawn with an element: its states, and the parts that no tag stands for.
const PASSING = /::[\w-]+(\([^()]*\))?|:(hover|active|focus|focus-visible|focus-within|target|visited|checked|indeterminate|disabled|placeholder-shown|autofill|valid|invalid|user-valid|user-invalid|in-range|out-of-range|open|popover-open|modal|fullscreen|before|after|first-line|first-letter)(?![\w(-])|\[(aria-|data-|open|disabled|hidden|checked)[^\]]*\]/g
const GROUP = /:(?:not|is|where|has)\(([^()]*)\)/g
const PIECE = /\\.|"[^"]*"|'[^']*'|[()[\]]|\s*[>+~]\s*|\s+|[^\\"'()[\]>+~\s]+/g
const CLASS = /\.(-?[_a-zA-Z][\w-]*)/g

// compounds cuts a selector where it goes from one element to the next: .card > b is '.card', ' > ' and 'b'.
function compounds(selector) {
  const list = ['']
  let depth = 0
  for (const [piece] of selector.trim().matchAll(PIECE)) {
    if (!depth && /^\s*[>+~]?\s*$/.test(piece)) list.push(piece, '')
    else list[list.length - 1] += piece
    if (/^[([]$/.test(piece)) depth++
    else if (/^[)\]]$/.test(piece)) depth--
  }
  return list
}

// lasting is a selector without what passes: text finds its elements at any time, and state is what is left out of
// the last of them. It is null when that is said of an element around it.
export function lasting(selector) {
  const list = compounds(selector)
  let state = ''
  const text = list.map((one, i) => {
    if (i % 2) return one
    const out = (what) => {
      if (i < list.length - 1) state = null
      else if (state !== null) state += what
      return ''
    }
    const rest = one.replace(GROUP, (whole, inner) => (inner.replace(PASSING, '').replace(/[\s,]/g, '') ? whole : out(whole)))
    return rest.replace(PASSING, out) || '*'
  })
  return { text: text.join(''), state }
}

const unquoted = (selector) => selector.replace(/\[[^\]]*\]/g, '')
export const classesIn = (selector) => [...unquoted(selector).matchAll(CLASS)].map(([, name]) => name)
export const isNamed = (selector) => /[.#][\w\\-]/.test(unquoted(selector))
const isTag = (selector) => /(^|[\s>+~])[a-z]/i.test(unquoted(selector).replace(/:[\w-]+(\([^()]*\))?/g, ''))

// renamed is a selector after some of its classes got other names.
export const renamed = (selector, names) => selector.replace(CLASS, (whole, name) => (names.has(name) ? `.${names.get(name)}` : whole))

// around gives the selectors of a rule's parts (dressing). One that names tags alone is held to what is in an element with
// a class, scope, and weighs as little as before.
export const around = (parts, scope) => parts.map(({ text, named }) => (named ? text : `:where(.${scope}) ${text}`)).join(', ')

// ---- what stylesheets say

export const written = ({ value: said, important }) => `${said}${important ? ' !important' : ''}`

function wrapsOf(rule) {
  const wraps = []
  for (let up = rule.parent; up; up = up.parent) if (up.kind === 'at') wraps.unshift(wrapOf(up))
  return wraps
}

// sayIn gives what a stylesheet of a page says as the page would say it itself.
const sayIn = ({ path }, file) => (path ? (text) => inCss(text, leads(path, file)) : (text) => text)

// rulesIn lists the rules of a page's stylesheets: {path, sheet, n, selector, wraps, decls}. n is a rule's number in its
// sheet, and wraps are the conditions it stands in, outermost first. Its addresses are as the page, a file, says them.
export function rulesIn(sheets, file) {
  const list = []
  for (const sheet of sheets) {
    const say = sayIn(sheet, file)
    const media = /^(all|screen)?$/i.test(sheet.media.trim()) ? [] : [`@media ${sheet.media.trim()}`]
    let n = -1
    for (const rule of css.walk(sheet.items)) {
      if (rule.kind === 'decl') continue
      n++
      const decls = rule.kind === 'rule' ? rule.items.filter((item) => item.kind === 'decl').map(({ name, value: said, important = false }) => ({ name, value: say(said), important })) : []
      if (decls.length) list.push({ path: sheet.path, sheet, n, selector: selectorOf(rule), wraps: [...media, ...wrapsOf(rule)], decls })
    }
  }
  return list
}

// markOf is one selector with what its rule says, as a text to compare: two pages that have the same say the same.
export const markOf = (selector, { wraps, decls }) => [...wraps, selector, decls.map((decl) => `${decl.name}: ${written(decl)}`).join('; ')].join(' { ').replace(/\s+/g, ' ')

// find is every element that a selector finds, none for one that this browser does not know.
export function find(root, selector) {
  try {
    return [...root.querySelectorAll(css.scopedSelector(selector))]
  } catch {
    return []
  }
}

// What an element has of its surroundings when nothing says it of the element itself.
const HANDED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform']

// madeOf are the custom properties that some text names, and those that they are made of.
export function madeOf(rules, text) {
  const names = new Set(namesIn(text))
  for (const name of names) for (const { decls } of rules) for (const decl of decls) if (decl.name === name) for (const one of namesIn(decl.value)) names.add(one)
  return [...names]
}

// handed is what an element of a page hands down of that to what stands in it, and of some custom properties, names:
// {name: value}, as the nearest that says it says it. rules are rulesIn's.
export function handed(rules, el, names = []) {
  const found = {}
  const all = [...HANDED, ...names]
  const is = (up, selector) => {
    const { text, state } = lasting(selector)
    try {
      return state === '' && up.matches(css.scopedSelector(text))
    } catch {
      return false
    }
  }
  for (let up = el; up; up = up.parentElement) {
    const mine = rules.flatMap((rule, i) => {
      const weights = rule.wraps.length ? [] : css.split(rule.selector).filter((one) => is(up, one)).map(css.weight)
      return weights.length ? [{ rule, i, weight: Math.max(...weights) }] : []
    })
    const said = mine.sort((a, b) => a.weight - b.weight || a.i - b.i).map(({ rule }) => ({ items: rule.decls.map((decl) => ({ kind: 'decl', ...decl })) }))
    for (const place of [css.inline(up.getAttribute('style') ?? ''), ...said.reverse()]) {
      for (const name of all) {
        const has = found[name] === undefined && sets(place, name)
        if (has && has.value !== 'inherit') found[name] = has.value
      }
    }
  }
  return found
}

// ---- what elements wear

const isLayered = ({ wraps }) => wraps.some((wrap) => wrap.startsWith('@layer'))
// lasts says that a rule holds at any time.
export const lasts = ({ state, wraps }) => state === '' && !wraps.length
const longs = (decl) => css.expand(decl.name, decl.value)

// dressing gives what dresses some elements of a page, and all that is in them.
// rules are those that dress them wherever they stand: {path, wraps, decls, parts: [{text, named}]}. A part is one
// selector of a rule, and named says that it has a class or an id: one that names tags alone is there for what is in
// the elements, and what it says of the elements themselves is their own.
// own is what each of them wears only where it stands, by its number among them all: {at, says: [{text, base, state,
// wraps, decls, left}], alone}, the weakest first. left is what holds of decls past what is stronger, and alone says that
// no other rule has a say in it: then the element can say it itself.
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
  for (const { path, sheet, n, selector, wraps, decls } of rulesIn(view.sheets, view.file)) {
    const parts = css.split(selector).map((text) => {
      const { text: base, state } = lasting(text)
      const found = find(view.root, base)
      const hits = found.map((el) => numbers.get(el)).filter((i) => i !== undefined)
      const named = isNamed(text)
      const anywhere = hits.length && (named || tags || path || !isTag(text)) ? find(apart, base).map((el) => twins.get(el)) : []
      const goes = named || (path && !tags) ? anywhere : anywhere.filter((i) => !roots.has(i))
      return { text, base, state, named, hits, others: found.filter((el) => !numbers.has(el) && !near.has(el)).length, goes }
    })
    const go = new Set(parts.flatMap((part) => part.goes))
    for (const { text, base, state, hits, goes } of parts) for (const at of hits) if (!go.has(at) || goes.includes(at)) worn[at].push({ text, base, state, wraps, decls, goes: go.has(at), weight: css.weight(text) })
    const kept = parts.filter((part) => part.goes.length)
    if (kept.length) rules.push({ path, wraps, decls, parts: kept.map(({ text, named }) => ({ text, named })) })
    if (!path && parts.some((part) => part.hits.length) && parts.every((part) => part.named && !part.others)) moved.push({ sheet, n, left: parts.filter((part) => !part.hits.length).map((part) => part.text) })
  }
  const own = worn.flatMap((list, at) => {
    const { says, alone } = ownOf(list, css.inline(value(all[at], 'style') ?? ''))
    return says.length ? [{ at, says, alone }] : []
  })
  return { rules, own, moved, motion: motionOf(view, worn.flat()) }
}

function ownOf(list, inline) {
  // Its place in the list is where its sheet has it.
  const sorted = list.map((entry, i) => ({ ...entry, i })).sort((a, b) => isLayered(b) - isLayered(a) || a.weight - b.weight || a.i - b.i)
  const left = (entry) => {
    const over = [...sorted.slice(sorted.indexOf(entry) + 1).filter(lasts).map(({ decls }) => ({ items: decls.map((decl) => ({ kind: 'decl', ...decl })) })), inline]
    const hidden = (name, important) => over.some((rule) => {
      const has = sets(rule, name)
      return has && (has.decl.important || !important)
    })
    return entry.decls.flatMap((decl) => {
      const each = Object.entries(longs(decl))
      const seen = each.filter(([name]) => !hidden(name, decl.important))
      return seen.length === each.length ? [decl] : seen.map(([name, said]) => ({ name, value: said, important: decl.important }))
    })
  }
  const says = sorted
    .filter((entry) => !entry.goes && entry.state !== null)
    .map((entry) => ({ text: entry.text, base: entry.base, state: entry.state, wraps: entry.wraps, decls: entry.decls, left: left(entry) }))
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
