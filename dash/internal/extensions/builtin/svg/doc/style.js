// style.js: what dresses an element of a drawing: its style attribute, a rule of the drawing's <style>, its own
// attributes, and what it takes from the ones around it; and a change of it, written where it was said.
import * as css from '../~kit/css.js'
import { attr, isElement, localName } from './xml.js'

// The properties that may stand as attributes; the rest are said in a style only.
const ATTRIBUTES = new Set(
  'alignment-baseline baseline-shift clip-path clip-rule color color-interpolation color-interpolation-filters cursor direction display dominant-baseline fill fill-opacity fill-rule filter flood-color flood-opacity font-family font-size font-size-adjust font-stretch font-style font-variant font-weight image-rendering letter-spacing lighting-color marker-end marker-mid marker-start mask opacity overflow paint-order pointer-events shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor text-decoration text-rendering unicode-bidi vector-effect visibility word-spacing writing-mode'.split(' '),
)
const ALONE = new Set('alignment-baseline baseline-shift clip-path display filter flood-color flood-opacity isolation lighting-color mask mix-blend-mode opacity overflow stop-color stop-opacity text-decoration transform unicode-bidi vector-effect'.split(' '))

export const isProperty = (name) => ATTRIBUTES.has(name)
// inherits says that an element which says nothing of a property takes it from the one around it.
export const inherits = (name) => !ALONE.has(name)

// What a property is where nobody says it.
export const INITIAL = {
  'clip-rule': 'nonzero',
  color: 'black',
  display: 'inline',
  fill: 'black',
  'fill-opacity': '1',
  'fill-rule': 'nonzero',
  'flood-color': 'black',
  'flood-opacity': '1',
  'font-family': 'serif',
  'font-size': '16px',
  'font-style': 'normal',
  'font-weight': '400',
  'letter-spacing': 'normal',
  'lighting-color': 'white',
  'mix-blend-mode': 'normal',
  opacity: '1',
  'paint-order': 'normal',
  'stop-color': 'black',
  'stop-opacity': '1',
  stroke: 'none',
  'stroke-dasharray': 'none',
  'stroke-dashoffset': '0',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'stroke-opacity': '1',
  'stroke-width': '1',
  'text-anchor': 'start',
  'vector-effect': 'none',
  visibility: 'visible',
}

// ---- selectors

const TOKEN = /\*|\.([\w-]+)|#([\w-]+)|\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]|:not\(((?:[^()]|\([^()]*\))*)\)|:([\w-]+)(?:\(\s*([^()]*)\s*\))?|([a-zA-Z][\w-]*)/y

const place = (node, same = () => true) => (node.parent?.kids ?? []).filter((kid) => isElement(kid) && same(kid)).indexOf(node) + 1
const PSEUDO = {
  root: (node) => node.parent?.kind === 'document',
  'first-child': (node) => place(node) === 1,
  'last-child': (node) => node.parent.kids.filter(isElement).at(-1) === node,
  'only-child': (node) => node.parent.kids.filter(isElement).length === 1,
  'first-of-type': (node) => place(node, (kid) => kid.name === node.name) === 1,
  'nth-child': (node, said) => nth(said, place(node)),
  'nth-of-type': (node, said) => nth(said, place(node, (kid) => kid.name === node.name)),
}

function nth(said, n) {
  const text = said.replace(/\s+/g, '').replace(/^odd$/, '2n+1').replace(/^even$/, '2n')
  const [, step, from] = /^(?:([-+]?\d*)n)?([-+]?\d+)?$/.exec(text) ?? []
  if (step === undefined) return n === Number(from)
  const [a, b] = [/^[-+]?$/.test(step) ? Number(`${step}1`) : Number(step), Number(from ?? 0)]
  return a ? (n - b) / a >= 0 && (n - b) % a === 0 : n === b
}

const holds = (node, name, op, to) => {
  const value = attr(node, name)
  if (value === undefined || !op) return value !== undefined
  if (op === '=') return value === to
  if (op === '~=') return value.split(/\s+/).includes(to)
  if (op === '|=') return value === to || value.startsWith(`${to}-`)
  return to !== '' && (op === '^=' ? value.startsWith(to) : op === '$=' ? value.endsWith(to) : value.includes(to))
}

// one reads a selector of one element, with nothing between: a test, or null for one that a still drawing never meets.
function one(text) {
  const tests = []
  let at = 0
  while (at < text.length) {
    TOKEN.lastIndex = at
    const found = TOKEN.exec(text)
    if (!found) return null
    const [, own, id, name, op, a, b, c, not, pseudo, said, kind] = found
    at = TOKEN.lastIndex
    if (own) tests.push((node) => holds(node, 'class', '~=', own))
    else if (id) tests.push((node) => attr(node, 'id') === id)
    else if (name) tests.push((node) => holds(node, name, op, a ?? b ?? c ?? ''))
    else if (not !== undefined) {
      const inner = css.split(not).map(selector)
      tests.push((node) => !inner.some((test) => test?.(node)))
    } else if (pseudo) {
      if (!Object.hasOwn(PSEUDO, pseudo)) return null
      tests.push((node) => PSEUDO[pseudo](node, said ?? ''))
    } else if (kind) tests.push((node) => localName(node.name) === kind)
  }
  return (node) => tests.every((test) => test(node))
}

// selector reads one with its combinators: a test of an element, or null. A list of them (a, b) is for the caller.
export function selector(text) {
  const parts = text.trim().replace(/\s*([>+~])\s*(?![^[]*\])/g, ' $1 ').split(/\s+(?![^[]*\]|[^(]*\))/)
  const steps = [{ test: one(parts[0]), by: null }]
  for (let i = 1; i < parts.length; i++) {
    const by = /^[>+~]$/.test(parts[i]) ? parts[i++] : ' '
    steps.push({ test: one(parts[i] ?? ''), by })
  }
  if (steps.some(({ test }) => !test)) return null
  const fits = (node, i) => {
    if (!steps[i].test(node)) return false
    if (!i) return true
    const { by } = steps[i]
    if (by === '>' || by === ' ') {
      for (let up = node.parent; up?.kind === 'element'; up = by === ' ' ? up.parent : null) if (fits(up, i - 1)) return true
      return false
    }
    const kids = node.parent.kids.filter(isElement)
    const before = kids.slice(0, kids.indexOf(node)).reverse()
    return (by === '+' ? before.slice(0, 1) : before).some((other) => fits(other, i - 1))
  }
  return (node) => fits(node, steps.length - 1)
}

// find lists the elements of a drawing that a selector names, in the order they are drawn; null when it does not read.
export function find(drawing, text) {
  const tests = css.split(text).map((part) => selector(part))
  if (!tests.length || tests.some((test) => !test)) return null
  return [...drawing.elements.values()].filter((node) => tests.some((test) => test(node)))
}

// ---- the drawing's own sheets

// sheetText is a <style> as CSS, each character where it stands in the file: what XML has around it are spaces.
export const sheetText = (drawing, node) => drawing.text.slice(node.head, node.tail).replace(/<!\[CDATA\[|\]\]>|<!--|-->/g, (mark) => ' '.repeat(mark.length)).replace(/&(gt|lt|amp|quot|apos);/g, (all, name) => ({ gt: '>', lt: '<', amp: '&', quot: '"', apos: "'" })[name].padEnd(all.length))

// meets says whether a media query holds for a drawing that shows on a light or a dark ground.
function meets(query, scheme) {
  return css.split(query.toLowerCase()).some((part) =>
    part.split(/\band\b/).every((word) => {
      const said = word.trim()
      const to = /prefers-color-scheme\s*:\s*(light|dark)/.exec(said)?.[1]
      if (to) return (to === scheme) !== said.startsWith('not')
      return !/^(print|speech)$|prefers-reduced-motion\s*:\s*reduce|forced-colors\s*:\s*active/.test(said)
    }),
  )
}

export class Styles {
  constructor(drawing, scheme = 'light') {
    this.drawing = drawing
    this.scheme = scheme
    this.sheets = [] // {node, text, items}
    this.rules = [] // {rule, sheet, tests: [[test, weight]]}, in the order they stand
    for (const node of drawing.elements.values()) {
      if (localName(node.name) !== 'style') continue
      const text = sheetText(drawing, node)
      const sheet = { node, text, items: css.parse(text).items }
      this.sheets.push(sheet)
      this.take(sheet, sheet.items)
    }
  }

  take(sheet, items) {
    for (const item of items ?? []) {
      if (item.kind === 'rule') {
        const tests = css.split(item.selector).map((text) => [selector(text), css.weight(text)]).filter(([test]) => test)
        this.rules.push({ rule: item, sheet, tests })
      } else if (item.kind === 'at' && (item.name === 'supports' || item.name === 'layer' || (item.name === 'media' && meets(item.prelude, this.scheme)))) this.take(sheet, item.items)
    }
  }

  // hits are the rules for an element, the weakest first.
  hits(node) {
    this.hit ??= new Map()
    if (!this.hit.has(node)) {
      const found = []
      for (const { rule, sheet, tests } of this.rules) {
        const weight = Math.max(...tests.filter(([test]) => test(node)).map(([, w]) => w), -1)
        if (weight >= 0) found.push({ rule, sheet, weight })
      }
      this.hit.set(node, found.sort((a, b) => a.weight - b.weight))
    }
    return this.hit.get(node)
  }

  // said is what an element itself says of a property: {value, where: 'attribute' | 'rule' | 'style', rule, sheet}, or null.
  said(node, name) {
    let best = null
    const take = (value, where, important, more) => {
      if (value !== undefined && (!best || important || !best.important)) best = { value: value.trim(), where, important, ...more }
    }
    if (ATTRIBUTES.has(name)) take(attr(node, name), 'attribute', false)
    for (const { rule, sheet } of this.rules.length ? this.hits(node) : []) {
      const decl = css.declOf(rule, name)
      if (decl) take(decl.value, 'rule', decl.important, { rule, sheet, decl })
    }
    const style = attr(node, 'style')
    const decl = style && css.declOf(css.inline(style), name)
    if (decl) take(decl.value, 'style', decl.important)
    return best
  }

  // from is who says what an element has: {node, said}; null when nobody does.
  from(node, name) {
    for (let at = node; at?.kind === 'element'; at = at.parent) {
      const said = this.said(at, name)
      if (said && !/^(inherit|unset|revert)$/.test(said.value)) return said.value === 'initial' ? null : { node: at, said }
      if (!said && !inherits(name)) return null
    }
    return null
  }

  get(node, name) {
    return this.from(node, name)?.said.value ?? INITIAL[name] ?? ''
  }

  number(node, name) {
    const value = parseFloat(this.get(node, name))
    return Number.isFinite(value) ? value * (/%\s*$/.test(this.get(node, name)) ? 0.01 : 1) : 0
  }
}

const cache = new WeakMap()
// stylesOf is a drawing's styles, on a light ground or a dark one, read once.
export function stylesOf(drawing, scheme = 'light') {
  if (!cache.has(drawing)) cache.set(drawing, {})
  return (cache.get(drawing)[scheme] ??= new Styles(drawing, scheme))
}

// ---- changing it

// dressAll gives a property to all elements inside one for which it matters, [[element, value]], where it is said for them
// now: once at the group or in the rule that they take it from. Those that take it from the same place get the same. What
// is said beyond top, or by nobody, top says from then on.
export function dressAll(change, all, name, top = change.drawing.root) {
  const styles = stylesOf(change.drawing)
  const done = new Set()
  for (const [node, value] of all) {
    const from = styles.from(node, name)
    const rule = from?.said.where === 'rule' && from.said
    // A rule can be for others too, unless all of the drawing is meant.
    const swaps = rule && top === change.drawing.root
    const at = swaps ? rule.decl : rule ? node : from && isWithin(from.node, top) ? from.node : top
    if (done.has(at)) continue
    done.add(at)
    if (swaps) change.swap(rule.sheet.node.head + rule.decl.from, rule.sheet.node.head + rule.decl.to, String(value))
    else dress(change, at, name, value)
  }
}
const isWithin = (node, top) => node === top || (!!node.parent && isWithin(node.parent, top))

// dress gives an element a property, where it is said now: its style, or an attribute. One that a rule says goes to the
// element's style, which is stronger than the rule and nobody else's. null takes it away, so that it is as its group's.
export function dress(change, node, name, value) {
  const inline = change.now(node, 'style') ?? ''
  const styled = css.declOf(css.inline(inline), name)
  const ruled = stylesOf(change.drawing).hits(node).some(({ rule }) => css.declOf(rule, name))
  const write = (edits) => change.set(node, 'style', css.apply(inline, edits).trim() || null)
  if (value === null || value === undefined) {
    if (ATTRIBUTES.has(name) && change.now(node, name) !== undefined) change.set(node, name, null)
    if (ruled) write(css.setDecl(inline, css.inline(inline), name, 'inherit'))
    else if (styled) write(css.dropDecl(inline, css.inline(inline), name))
    return change
  }
  if (styled || ruled || !ATTRIBUTES.has(name)) write(css.setDecl(inline, css.inline(inline), name, String(value), { important: styled?.important }))
  else change.set(node, name, value)
  return change
}
