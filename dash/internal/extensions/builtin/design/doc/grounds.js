// grounds.js: which colours of a board stand on which: the token that says the colour of some words, with the one that says the
// ground under them. It is read from the pages and their stylesheets, with no page drawn: by weight and turn, as a browser reads
// them, but for layers. What a page writes out is nobody's token, and is not among them.
import { aroundOf, find } from './cascade.js'
import * as css from './css.js'
import { nameIn, pathsOf } from './home.js'
import { contrast, over, read } from './hues.js'
import { sheetsFor } from './links.js'
import { selectorOf } from './style.js'
import { stateOf } from './states.js'
import { namesIn, resolve, tokensOf } from './tokens.js'

const WHAT = { color: 'ink', background: 'ground', 'background-color': 'ground' }
const HANDS_DOWN = /^(inherit|currentcolor|unset|initial|revert|none|transparent)$/i
// saidIn is the token that a value of a colour names: undefined where it hands on what is around, null for any other colour.
function saidIn(value) {
  if (HANDS_DOWN.test(value)) return undefined
  const names = namesIn(value)
  return names.length === 1 && !/gradient\(|url\(/i.test(value) ? names[0] : null
}

// paintsIn are the rules of a sheet that say one of the two at any time: {what, to, selector, weight, n}.
const known = new WeakMap() // the items of a sheet, by the width of the page -> its rules
function paintsIn(items, env) {
  const all = known.get(items) ?? new Map()
  known.set(items, all)
  if (all.has(env.width)) return all.get(env.width)
  const list = []
  for (const rule of css.walk(items)) {
    const decls = rule.kind === 'rule' ? rule.items.filter((one) => one.kind === 'decl' && WHAT[one.name]) : []
    if (!decls.length || !aroundOf(rule).every(({ name, prelude }) => (name === 'media' ? css.media(prelude, env) : name !== 'container' && !/keyframes$/.test(name)))) continue
    for (const selector of css.split(selectorOf(rule))) {
      if (/::|:(before|after)\b/.test(selector) || stateOf(selector).states.length) continue
      for (const { name, value, important } of decls) list.push({ what: WHAT[name], to: saidIn(value), selector, weight: css.weight(selector) + (important ? 1e6 : 0) })
    }
  }
  all.set(env.width, list)
  return list
}

// paired counts on one page: a Map of "ink ground" -> how many texts.
function paired(board, file, width) {
  const page = new DOMParser().parseFromString(board.text(file), 'text/html')
  const says = new Map() // element -> {ink, ground}, each {to, weight}
  const say = (el, what, to, weight) => {
    const own = says.get(el) ?? says.set(el, {}).get(el)
    if (!own[what] || own[what].weight <= weight) own[what] = { to, weight }
  }
  for (const { items } of sheetsFor(board, file)) for (const { what, to, selector, weight } of paintsIn(items, { width, height: 800, scheme: 'light' })) for (const el of find(page, selector)) say(el, what, to, weight)
  for (const el of page.querySelectorAll('[style]')) for (const { kind, name, value } of css.inline(el.getAttribute('style')).items) if (kind === 'decl' && WHAT[name]) say(el, WHAT[name], saidIn(value), 1e5)
  const found = new Map()
  const look = (el, around) => {
    const own = says.get(el)
    const at = { ink: own?.ink?.to === undefined ? around.ink : own.ink.to, ground: own?.ground?.to === undefined ? around.ground : own.ground.to }
    for (const kid of el.childNodes) {
      if (kid.nodeType === 1) look(kid, at)
      else if (kid.nodeType === 3 && kid.data.trim() && at.ink && at.ground && !/^(style|script|title)$/i.test(el.tagName)) found.set(`${at.ink} ${at.ground}`, (found.get(`${at.ink} ${at.ground}`) ?? 0) + 1)
    }
  }
  look(page.documentElement, { ink: null, ground: null })
  return found
}

// pairsOf lists the pairs that some boards have, the most frequent first: [{ink, ground, n}]. It yields after each page, for
// it may take a while (bits.js). isMeant(board, file) picks the pages.
export function* pairsOf(boards, isMeant = () => true) {
  const all = new Map()
  for (const board of boards) {
    const width = new Map(board.frames.map((frame) => [frame.file, frame.width]))
    const pages = pathsOf(board).filter((file) => /\.html$/.test(file) && board.text(file) !== null && (width.has(file) || nameIn(file)) && isMeant(board, file))
    for (const file of pages) {
      yield null
      for (const [pair, n] of paired(board, file, width.get(file) ?? 1280)) all.set(pair, (all.get(pair) ?? 0) + n)
    }
  }
  return [...all].map(([pair, n]) => ({ ink: pair.split(' ')[0], ground: pair.split(' ')[1], n })).sort((a, b) => b.n - a.n)
}

// against is how well a colour can be read with those that it stands with, in a look: [{with, by, n, isInk}], by as WCAG counts it,
// isInk where the token is the words and the other one the ground. work reads a colour that only a browser can.
export const LEAST = 4.5
export function against(board, pairs, name, look, work = () => null) {
  const tokens = tokensOf(board)
  const colourOf = (one) => {
    const token = tokens.list.find((it) => it.name === one)
    const said = token && resolve(tokens, token.use, look)
    return said ? (read(said) ?? work(said)) : null
  }
  return pairs.flatMap(({ ink, ground, n }) => {
    if ((ink === name) === (ground === name)) return []
    const [words, under] = [ink, ground].map(colourOf)
    return words && under ? [{ with: ink === name ? ground : ink, isInk: ink === name, n, by: contrast(over(words, under), under) }] : []
  })
}
