// blend.js: views of one thing, each taken at another width or in the dark, as the one thing that they are views of. A view has
// the rules that something of it was dressed by, and the elements that showed: its stylesheet and its markup are parts of the
// whole ones, in the same order. What only some of the views have says where it holds (bring.js).
import * as css from './css.js'
import { escapeAttr, parse } from './markup.js'

// ---- rules

const plain = (text) => text.replace(/\s+/g, ' ').trim()
const saysOf = ({ value, important }) => `${value}${important ? ' !important' : ''}`
export const declText = (decl) => `${decl.name}: ${saysOf(decl)};`
const declsKey = (decls) => decls.map((decl) => plain(declText(decl))).join(' ')

// ruleOf is a rule by itself: {kind: 'rule', wraps, selectors, decls, in}. wraps are the conditions around it, outermost first,
// and in is a set of the views that have it. One that was read has its item, by which it is found in its sheet.
export const ruleOf = (selectors, decls, wraps = [], from = new Set()) => ({ kind: 'rule', wraps, selectors, decls, in: from })

// rulesIn reads a stylesheet into such rules, in its order. What is no rule for elements, as @font-face and @keyframes, comes
// as {kind: 'at', name, prelude, wraps, text, in}.
export function rulesIn(text, view = null) {
  const from = () => new Set(view === null ? [] : [view])
  const list = []
  const look = (items, wraps) => {
    for (const item of items) {
      if (item.kind === 'rule') {
        const decls = item.items.filter(({ kind }) => kind === 'decl').map(({ name, value, important }) => ({ name, value, important }))
        if (decls.length) list.push({ ...ruleOf(css.split(item.selector), decls, wraps, from()), item })
      } else if (item.kind === 'at' && item.items && /^(media|supports|container|layer|scope|starting-style)$/.test(item.name)) look(item.items, [...wraps, plain(`@${item.name} ${item.prelude}`)])
      else if (item.kind === 'at') list.push({ kind: 'at', name: item.name, prelude: item.prelude, wraps, text: css.moved(text, item), in: from(), item })
    }
  }
  look(css.parse(text).items, [])
  return list
}

// cssOf writes them as a stylesheet: those with the same conditions, one after the other, stand in them together.
export function cssOf(rules, step = '  ') {
  const lines = []
  let open = []
  const pad = () => step.repeat(open.length)
  const shut = (n) => {
    while (open.length > n) {
      open = open.slice(0, -1)
      lines.push(`${pad()}}`)
    }
  }
  for (const rule of rules) {
    let same = 0
    while (same < open.length && open[same] === rule.wraps[same]) same++
    shut(same)
    for (const wrap of rule.wraps.slice(same)) {
      lines.push(`${pad()}${wrap} {`)
      open = [...open, wrap]
    }
    const at = pad()
    if (rule.kind === 'at') lines.push(rule.text.replace(/^(?=.)/gm, at))
    else lines.push(`${rule.selectors.map((one) => `${at}${one}`).join(',\n')} {`, ...rule.decls.map((decl) => `${at}${step}${declText(decl)}`), `${at}}`)
  }
  shut(0)
  return lines.length ? `${lines.join('\n')}\n` : ''
}

const keys = new WeakMap() // a rule -> what it is compared by
function keyOf(rule) {
  if (!keys.has(rule)) {
    const wraps = rule.wraps.map(plain).join(' { ')
    keys.set(rule, rule.kind === 'at' ? { wraps, all: plain(rule.text) } : { wraps, selectors: rule.selectors.map(plain).join(', '), decls: declsKey(rule.decls), parts: new Set(rule.selectors.map(plain)) })
  }
  return keys.get(rule)
}

// signOf is what a rule speaks of, whatever it says: its conditions and its selectors.
export const signOf = (rule) => {
  const { wraps, selectors, all } = keyOf(rule)
  return `${wraps} { ${selectors ?? all}`
}
// isSaying says that two rules say the same of the same.
export const isSaying = (a, b) => near(a, b) === SAME

const clashes = (a, b) => a.decls.some((one) => {
  // Of several words for one thing the last holds: each may be there for another browser.
  const [mine, theirs] = [a, b].map(({ decls }) => decls.filter(({ name }) => name === one.name).map(saysOf).map(plain).join('; '))
  return theirs && mine !== theirs
})

const SAME = 4
const CLASH = 1
// near says how much one rule is another view of the other: SAME for all of it, CLASH where they say otherwise of the same
// elements, and 0 for two rules.
function near(a, b) {
  if (a.kind !== b.kind) return 0
  const [one, two] = [keyOf(a), keyOf(b)]
  if (one.wraps !== two.wraps) return 0
  if (a.kind === 'at') return one.all === two.all ? SAME : 0
  if (one.selectors === two.selectors) return one.decls === two.decls ? SAME : clashes(a, b) ? CLASH : 3
  return one.decls === two.decls && [...one.parts].some((part) => two.parts.has(part)) ? 3 : 0
}

// inOrder is what two lists have between them, each in its own order, pairs of which at most one is null: those that belong
// together (score, 0 for not at all), as many as go without crossing.
export function inOrder(a, b, score) {
  const [n, m] = [a.length, b.length]
  let top = 0
  while (top < n && top < m && score(a[top], b[top]) >= SAME) top++
  let foot = 0
  while (foot < n - top && foot < m - top && score(a[n - 1 - foot], b[m - 1 - foot]) >= SAME) foot++
  const [rows, columns] = [n - top - foot, m - top - foot]
  const best = Array.from({ length: rows + 1 }, () => new Float64Array(columns + 1))
  const is = Array.from({ length: rows }, () => new Float64Array(columns))
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      is[i][j] = score(a[top + i], b[top + j])
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], is[i][j] ? is[i][j] + best[i + 1][j + 1] : 0)
    }
  }
  const pairs = a.slice(0, top).map((one, i) => [one, b[i]])
  for (let [i, j] = [0, 0]; i < rows || j < columns; ) {
    if (i < rows && j < columns && is[i][j] && best[i][j] === is[i][j] + best[i + 1][j + 1]) pairs.push([a[top + i++], b[top + j++]])
    else if (i < rows && (j === columns || best[i][j] === best[i + 1][j])) pairs.push([a[top + i++], null])
    else pairs.push([null, b[top + j++]])
  }
  return [...pairs, ...a.slice(n - foot).map((one, i) => [one, b[m - foot + i]])]
}

// union has all of two lists in the order of both.
const union = (a, b, same) => inOrder(a, b, (one, two) => (same(one, two) ? SAME : 0)).map(([one, two]) => one ?? two)

// blendRules are the rules of two views as those of one sheet: a is the one that says more, or came first. Where they say
// otherwise of the same elements, clash(a, b) answers the rules that stand there, or else both do, one after the other.
export function blendRules(a, b, clash = (one, two) => [one, two]) {
  return inOrder(a, b, near).flatMap(([one, two]) => {
    if (!one || !two) return [one ?? two]
    const both = new Set([...one.in, ...two.in])
    const how = near(one, two)
    if (how === CLASH) return clash(one, two)
    if (one.kind === 'at' || how === SAME) return [{ ...one, in: both }]
    return [{ ...one, selectors: union(one.selectors, two.selectors, (x, y) => plain(x) === plain(y)), decls: union(one.decls, two.decls, (x, y) => x.name === y.name && plain(saysOf(x)) === plain(saysOf(y))), in: both }]
  })
}

// ---- elements

// A node of a tree here is {type: 'element', tag, attrs: Map(name -> words, or true for one without), children, in} or
// {type: 'text', text, in}, in a set of the views that have it.
export function treeOf(text, view = null) {
  const make = (node) => {
    const own = new Set(view === null ? [] : [view])
    if (node.type !== 'element' && node.type !== 'root') return { type: 'text', text: text.slice(node.start, node.end), in: own }
    return { type: 'element', tag: node.tag, svg: node.svg, alone: node.alone, attrs: new Map(node.attrs.map((one) => [one.source, one.bare ? true : one.value])), children: node.children.map(make), in: own }
  }
  return make(parse(text))
}

export const kidsOf = (node) => node.children.filter(({ type }) => type === 'element')
export function* nodesIn(node) {
  yield node
  for (const child of node.children ?? []) yield* nodesIn(child)
}
export const attrOf = (node, name) => node.attrs?.get(name) ?? null
export const wordsIn = (node) => (node.type === 'text' ? node.text : node.children.map(wordsIn).join(' ')).replace(/\s+/g, ' ').trim()

// htmlOf writes a tree as it was written.
export function htmlOf(node) {
  if (node.type === 'text') return node.text
  const inner = node.children.map(htmlOf).join('')
  if (!node.tag) return inner
  const attrs = [...node.attrs].map(([name, to]) => (to === true ? ` ${name}` : ` ${name}="${escapeAttr(to)}"`)).join('')
  if (node.alone) return `<${node.tag}${attrs} />`
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`
}

const said = new WeakMap() // a node -> its HTML
const htmlIn = (node) => said.get(node) ?? (said.set(node, htmlOf(node)), said.get(node))
const classesOf = (node) => String(attrOf(node, 'class') ?? '').split(/\s+/).filter(Boolean)
const share = (a, b) => (a.length || b.length ? a.filter((one) => b.includes(one)).length / new Set([...a, ...b]).size : 1)
const isBlank = (node) => node.type === 'text' && !/\S/.test(node.text)

// alike says how sure it is that two nodes are the same one: as inOrder has it, the more the surer.
function alike(a, b) {
  if (a.type !== b.type) return 0
  if (a.type === 'text') return isBlank(a) !== isBlank(b) ? 0 : isBlank(a) ? 0.1 : plain(a.text) === plain(b.text) ? SAME : 1
  if (a.tag !== b.tag) return 0
  if (/^(html|head|body)$/.test(a.tag)) return SAME // whatever they wear: there is one of each
  if (htmlIn(a) === htmlIn(b)) return SAME + 1
  const [id, other] = [attrOf(a, 'id'), attrOf(b, 'id')]
  if (id !== other) return id && other ? 0 : 0.2
  if (id) return SAME
  const looks = share(classesOf(a), classesOf(b))
  if (looks < 0.34 && (classesOf(a).length || classesOf(b).length)) return 0
  const [mine, theirs] = [wordsIn(a), wordsIn(b)]
  return 0.5 + 2 * looks + (mine === theirs ? 1 : 0)
}

// A wrapper that does nothing in one of the views is not there in it: what it holds is.
const only = (node) => (node.type === 'element' && kidsOf(node).length === 1 && node.children.every((one) => one.type === 'element' || isBlank(one)) ? kidsOf(node)[0] : null)
const through = (outer, node) => {
  let depth = 0
  for (let at = only(outer); at && depth < 4; at = only(at), depth++) if (alike(at, node) >= 2) return true
  return false
}
const score = (a, b) => alike(a, b) || (a.type === 'element' && b.type === 'element' && (through(a, b) || through(b, a)) ? 1.5 : 0)

// blendTrees are two views of an element as one: a is the one that shows more. What is said of an element by its tag is said
// as a says it, but for what tell is told of: (a, b, name) for an attribute that b has otherwise.
export function blendTrees(a, b, tell = () => {}) {
  const both = new Set([...a.in, ...b.in])
  if (a.type === 'text') {
    if (plain(a.text) !== plain(b.text)) tell(a, b, 'text')
    return { ...a, in: both }
  }
  if (a.tag !== b.tag || !alike(a, b)) {
    // One of them stands in a wrapper that the other one has not.
    const [outer, inner, isMine] = through(a, b) ? [a, b, true] : [b, a, false]
    return { ...outer, in: both, children: outer.children.map((one) => (one.type === 'text' ? { ...one, in: both } : isMine ? blendTrees(one, inner, tell) : blendTrees(inner, one, tell))) }
  }
  for (const name of new Set([...a.attrs.keys(), ...b.attrs.keys()])) if (attrOf(a, name) !== attrOf(b, name)) tell(a, b, name)
  const children = inOrder(a.children, b.children, score).map(([one, two]) => (one && two ? blendTrees(one, two, tell) : (one ?? two)))
  return { ...a, in: both, children }
}
