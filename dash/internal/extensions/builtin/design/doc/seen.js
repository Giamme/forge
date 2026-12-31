// seen.js: a page of a board as its stylesheets dress it at any time, without a browser that draws it: what is said of each of its
// elements always, in a state, in a mode or at a width, what of that wins, and what a value comes to once the words that rules have
// from each other are filled in. itself.js writes the look of a component of it.
import { byStrength, beats, find } from './cascade.js'
import * as css from './css.js'
import { conditions, last, longs, rulesIn } from './dress.js'
import { sheetsFor } from './links.js'
import { setAttr, value, walk } from './markup.js'
import { inMode, rootWords } from './modes.js'
import { drawnIn, lasting } from './selector.js'
import { sets } from './style.js'
import { namesIn, tokensIn } from './tokens.js'

// What an element has of the one around it where nothing says it of itself.
export const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-variant', 'font-variant-numeric', 'font-feature-settings', 'font-variation-settings', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'text-indent', 'text-rendering', 'text-wrap', 'white-space', '-webkit-font-smoothing', '-moz-osx-font-smoothing']
const ALWAYS = { when: '', state: '', wraps: [] }
const isAlways = ({ when, state, wraps }) => !when && !state && !wraps.length
const isSame = (a, b) => a.when === b.when && a.state === b.state && a.wraps.join('{') === b.wraps.join('{')
const isElement = (node) => node.type === 'element'
const isOwn = (name) => name.startsWith('--')
const namesOf = (decls) => new Set(decls.flatMap((decl) => Object.keys(longs(decl))))
// holds says that what is said under some conditions is so under others, at.
const holds = (entry, at) => (!entry.when || entry.when === at.when) && (!entry.state || entry.state === at.state) && entry.wraps.every((wrap) => at.wraps.includes(wrap))

// withVars gives a value with each var() in it as say(name, fallback, whole) has it: fallback is null for none.
function withVars(text, say) {
  const at = text.search(/(?<![\w-])var\(/i)
  if (at < 0) return text
  let [end, depth] = [at + 4, 1]
  for (; end < text.length && depth; end++) depth += (text[end] === '(') - (text[end] === ')')
  const inner = text.slice(at + 4, end - 1)
  const comma = inner.indexOf(',')
  const name = (comma < 0 ? inner : inner.slice(0, comma)).trim()
  return `${text.slice(0, at)}${say(name, comma < 0 ? null : inner.slice(comma + 1).trim(), text.slice(at, end))}${withVars(text.slice(end), say)}`
}

// tidy is a value as a person writes it: without a shadow that is none among others.
function tidy(name, said) {
  const text = said.replace(/\s+/g, ' ').trim()
  if (name !== 'box-shadow') return text
  const list = css.split(text)
  const shown = list.filter((one) => !/^(0(px)? ){2}(0(px)? ){0,2}(#0000|transparent|rgba?\(0,? 0,? 0(,| \/) 0\))$/.test(one))
  return shown.length === list.length ? text : shown.join(', ') || 'none'
}

// Blocks are the words of an element as rules have them, those of the same conditions together, unless something between them would
// win over the later ones then.
class Blocks {
  constructor() {
    this.list = [{ ...ALWAYS, decls: [] }]
  }

  put({ when, state, wraps }, decls) {
    const names = namesOf(decls)
    const isOver = (block) => [...namesOf(block.decls)].some((name) => names.has(name))
    const at = { when, state, wraps }
    const i = this.list.findLastIndex((block) => isSame(block, at))
    if (i >= 0 && (isAlways(at) || !this.list.slice(i + 1).some(isOver))) this.list[i].decls.push(...decls)
    else this.list.push({ ...at, decls })
  }

  // has says that something is said of what a word is about, under some conditions.
  has = (at, decl) => this.list.some((block) => isSame(block, at) && [...namesOf(block.decls)].some((name) => name in longs(decl)))
  all = () => this.list.map((block) => ({ ...block, decls: last(block.decls).filter(({ value: said }) => said !== '') })).filter(({ decls }) => decls.length)
}

export class Seen {
  // leans are the paths of the sheets whose words are asked for (lookOf), sheets are all that dress the page, in their order, and
  // page is it as it was at another time.
  constructor(draft, file, leans, { sheets = sheetsFor(draft, file), page = draft.page(file) } = {}) {
    const tokens = tokensIn(draft)
    Object.assign(this, { file, page, sheets, leans })
    this.tokens = new Set(tokens.list.map(({ name }) => name))
    this.isToken = new Set(tokens.sheets.map(({ path }) => path))
    this.passing = [] // what hangs on the state of something around: {text, nodes, …}
    this.said = new Map() // the key of an element -> what is said of it, the weakest first
    const nodes = [...walk(page.root)].filter(isElement)
    const doc = new DOMParser().parseFromString(css.apply(page.text, nodes.flatMap((node) => setAttr(page.text, node, 'data-n', node.key))), 'text/html')
    const nodesOf = (els) => els.map((el) => page.node(el.getAttribute('data-n') ?? (el === doc.body ? page.body.key : ''))).filter(Boolean)
    const words = rootWords(tokens)
    for (const rule of rulesIn(sheets, file)) for (const text of css.split(rule.selector)) this.note(rule, text, doc, words, nodesOf)
    for (const node of nodes) {
      const own = css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl')
      if (own.length) this.keep(node, { ...ALWAYS, drawn: '', text: '', path: null, lean: false, inline: true, decls: own, items: own, rank: Infinity, weight: 0, order: 0, n: 0 })
    }
    for (const list of this.said.values()) list.sort((a, b) => (a.inline || b.inline ? !!a.inline - !!b.inline : byStrength(a, b)))
  }

  // note takes down one selector of a rule. What it asks of the root of the page, as .dark, is when it holds.
  note(rule, text, doc, words, nodesOf) {
    const { base, drawn } = drawnIn(text)
    const mode = inMode(base, words)
    const { text: any, state } = lasting(mode?.text ?? base)
    const entry = { when: '', state, wraps: conditions(rule), drawn: drawn ?? '', text, path: rule.path, lean: this.leans.has(rule.path), rule: rule.rule, decls: rule.decls, items: rule.decls.map((decl) => ({ kind: 'decl', ...decl })), rank: rule.rank, weight: css.weight(text), order: rule.order, n: rule.n }
    const take = (nodes, when) => {
      if (state === null && nodes.length && entry.lean) this.passing.push({ ...entry, when, nodes })
      if (state !== null) for (const node of nodes) this.keep(node, { ...entry, when })
    }
    const found = nodesOf(find(doc, mode ? lasting(base).text : any))
    take(found, '')
    if (mode) take(nodesOf(find(doc, any)).filter((node) => !found.includes(node)), mode.word)
  }

  keep(node, entry) {
    if (!this.said.has(node.key)) this.said.set(node.key, [])
    this.said.get(node.key).push(entry)
  }

  // all is what is said of an element and of its parts, and of of one of these: '' for itself.
  all = (node) => this.said.get(node.key) ?? []
  of = (node, drawn = '') => this.all(node).filter((entry) => entry.drawn === drawn)

  // ---- what wins

  // best is what holds of a property in a list of what is said, under some conditions: {value, decl, entry}, null for nothing.
  best(list, name, at = ALWAYS) {
    let best = null
    for (const [i, entry] of list.entries()) {
      const has = holds(entry, at) && sets(entry, name)
      if (has && (!best || beats({ ...entry, i }, { ...best.entry, i: best.i }, !!has.decl.important, !!best.decl.important))) best = { ...has, entry, i }
    }
    return best
  }

  // seenOf are the longhands of a word that something says always which is stronger hides none of.
  seenOf(list, entry, decl) {
    const i = list.indexOf(entry)
    const isHidden = (name) => list.some((other, k) => {
      const has = k !== i && isAlways(other) && sets(other, name)
      return has && beats({ ...other, i: k }, { ...entry, i }, !!has.decl.important, !!decl.important)
    })
    return Object.entries(longs(decl)).filter(([name]) => !isHidden(name))
  }

  // ---- what a value comes to

  // defined is what a custom property is for an element, or a part of it, under some conditions: what it says itself, else the
  // nearest around it, isGround for what the page itself says.
  defined(node, name, at, drawn = '') {
    const places = [...(drawn ? [[this.of(node, drawn), at]] : []), [this.of(node), at]]
    for (let up = node.parent; up; up = up.parent) if (isElement(up)) places.push([this.of(up), { ...at, state: '' }, this.groundNodes().includes(up)])
    for (const [list, there, isGround = false] of places) {
      const has = this.best(list, name, there)
      if (has && has.value !== 'inherit') return /^initial$/i.test(has.value.trim()) ? null : { ...has, isGround }
    }
    return null
  }

  // resolved is a value with what only the sheets that are leaned on say filled in: a token stays, and so does what the page says
  // elsewhere, but with isAll. live are names that stay.
  resolved(text, node, at = ALWAYS, { drawn = '', live = new Set(), isAll = false } = {}, depth = 0) {
    if (depth > 12) return text
    const go = (words) => this.resolved(words, node, at, { drawn, live, isAll }, depth + 1)
    return withVars(text, (name, fallback, whole) => {
      if (live.has(name)) return fallback === null ? whole : `var(${name}, ${go(fallback)})`
      const is = this.defined(node, name, at, drawn)
      if (is && (this.isToken.has(is.entry.path) || (is.isGround && this.tokens.has(name)) || (!isAll && !is.entry.lean))) return `var(${name})`
      if (is) return go(is.value)
      if (this.tokens.has(name)) return `var(${name})`
      return fallback === null ? whole : go(fallback)
    })
  }

  // turns are the conditions under which the custom properties that some words name are other ones: Map(name -> [{when, state, wraps}]).
  turns(text, node, drawn, found = new Map()) {
    for (const name of namesIn(text)) {
      if (found.has(name)) continue
      found.set(name, [])
      const places = [...(drawn ? [this.of(node, drawn)] : []), this.of(node)]
      for (let up = node.parent; up; up = up.parent) if (isElement(up)) places.push(this.of(up).filter(({ state }) => !state))
      const near = places.map((list) => list.filter((entry) => entry.lean && entry.decls.some((decl) => decl.name === name))).find((list) => list.length) ?? []
      for (const entry of near) {
        if (!isAlways(entry) && !found.get(name).some((one) => isSame(one, entry))) found.get(name).push(entry)
        for (const decl of entry.decls) if (decl.name === name) this.turns(decl.value, node, drawn, found)
      }
    }
    return found
  }

  // ---- a look in the words of a rule

  // turning tells of what is said of an element, words, how that hangs on a state, a mode or a width through the custom properties in
  // it: turns are the conditions under which one comes to another value, a Map(word -> [at]), and live the names that several of
  // them have to do with. Those stay: a shadow of the pointer and a ring of the keyboard are there together.
  turning(node, drawn, words) {
    const live = new Set()
    const turns = new Map()
    for (const word of words) {
      const found = [...this.turns(word.decl.value, node, drawn)].filter(([, some]) => some.length)
      const all = found.flatMap(([, some]) => some)
      const isMany = all.some((one) => !isSame(one, all[0]))
      if (isMany) for (const [name] of found) live.add(name)
      turns.set(word, isMany ? [] : all.slice(0, 1))
    }
    return { live, turns }
  }

  // lookOf is what the sheets that are leaned on say of an element, or of a part of it: [{when, state, wraps, decls}], what always holds
  // first, each with what wins of it, in the order in which one wins over another. only(entry) picks some of it.
  lookOf(node, { drawn = '', only = null } = {}) {
    const list = this.of(node, drawn)
    const mine = list.filter((entry) => entry.lean && (!only || only(entry)))
    const words = mine.flatMap((entry) => entry.decls.filter((decl) => !isOwn(decl.name)).map((decl) => ({ entry, decl, seen: this.seenOf(list, entry, decl) }))).filter(({ seen }) => seen.length)
    const { live, turns } = this.turning(node, drawn, words)
    const say = ({ name, value: said, important = false }, at) => ({ name, value: tidy(name, this.resolved(said, node, at, { drawn, live })), important })
    const blocks = new Blocks()
    for (const name of live) blocks.put(ALWAYS, [say({ name, value: this.defined(node, name, ALWAYS, drawn)?.value ?? 'initial' }, ALWAYS)])
    for (const { entry, decl, seen } of words) {
      const isWhole = isAlways(entry) || seen.length === Object.keys(longs(decl)).length
      blocks.put(entry, isWhole ? [say(decl, entry)] : seen.map(([name, said]) => say({ ...decl, name, value: said }, entry)))
    }
    for (const entry of mine.filter((one) => !isAlways(one))) for (const decl of entry.decls) if (live.has(decl.name)) blocks.put(entry, [say(decl, entry)])
    for (const [{ entry, decl }, at] of [...turns].flatMap(([word, some]) => some.map((one) => [word, one]))) {
      const now = say(decl, at)
      if (isAlways(entry) && say(decl, ALWAYS).value !== now.value && !blocks.has(at, now)) blocks.put(at, [now])
    }
    return blocks.all()
  }

  // ---- what it has of what is around it

  groundNodes = () => [this.page.body, ...(this.page.body.parent?.type === 'element' ? [this.page.body.parent] : [])]
  // ground is what the page itself says of a property that is handed down: {value, lean}, null for nothing.
  ground(name, at = ALWAYS) {
    for (const node of this.groundNodes()) {
      const has = isElement(node) ? this.best(this.of(node), name, at) : null
      if (has && has.value !== 'inherit') return { value: tidy(name, this.resolved(has.value, node, at)), lean: has.entry.lean }
    }
    return null
  }
  // groundTurns are the modes and the widths in which it says another.
  groundTurns(name) {
    const all = this.groundNodes().filter(isElement).flatMap((node) => this.of(node)).filter((entry) => entry.lean && !isAlways(entry) && !entry.state && sets(entry, name))
    return all.filter((entry, i) => all.findIndex((one) => isSame(one, entry)) === i)
  }
  // around is what the boxes between an element and its page say of such a property, null for nothing that the page does not.
  around(node, name) {
    const ground = new Set(this.groundNodes())
    for (let up = node.parent; up && !ground.has(up); up = up.parent) {
      const has = isElement(up) ? this.best(this.of(up), name) : null
      if (!has || has.value === 'inherit') continue
      const said = tidy(name, this.resolved(has.value, up))
      return said === this.ground(name)?.value ? null : said
    }
    return null
  }

  // ---- how it comes out, to compare

  namesOf = (node) => namesOf(this.of(node).flatMap(({ decls }) => decls.filter((decl) => !isOwn(decl.name))))
  turnsOf = (node) => this.of(node).filter((entry) => !isAlways(entry)).map(({ when, state, wraps }) => ({ when, state, wraps }))
  // says is whether something says a property of an element under some conditions and at no other time.
  says = (node, name, at) => this.of(node).some((entry) => isSame(entry, at) && !!sets(entry, name))
  // words is what is said of a property of an element, with all filled in, null for nothing.
  words(node, name, at = ALWAYS) {
    const has = this.best(this.of(node), name, at)
    return has && !/^(inherit|unset|revert)$/.test(has.value) ? tidy(name, this.resolved(has.value, node, at, { isAll: true })) : null
  }
  // shown is that, or what it has of what is around it, in a form to compare.
  shown(node, name, at = ALWAYS) {
    let said = this.words(node, name, at)
    for (let up = node.parent; said === null && INHERITED.includes(name) && up; up = up.parent) if (isElement(up)) said = this.words(up, name, { ...at, state: '' })
    return said && said.replace(/(?<![\w.])0(px|rem|em)\b/g, '0').replace(/\s*,\s*/g, ',').toLowerCase()
  }
}
