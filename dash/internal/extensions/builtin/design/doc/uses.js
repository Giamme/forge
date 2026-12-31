// uses.js: where a board uses a token: in which frames, which components, and what other tokens are made of it. And where it has
// copies of a component.
import * as css from './css.js'
import { componentsOf, copiesOf, fileOf, nameIn, pathsOf } from './home.js'
import { classes, value, walk } from './markup.js'
import { classesIn } from './selector.js'
import { namesIn, tokensOf } from './tokens.js'

const isElement = (node) => node.type === 'element'
// framed is the frame that shows a page of a board: {id, title}, id being null for a page that none does.
function framed(board, path) {
  const frame = board.frames.find(({ file }) => file === path)
  return { id: frame?.id ?? null, title: frame ? frame.title || frame.id : path }
}
// bare is a selector without what an element is only at times, or before its words: the elements that it is about.
const bare = (selector) => selector.replace(/::?(hover|focus|focus-visible|focus-within|active|checked|disabled|before|after|placeholder|selection|marker|first-line|first-letter|backdrop)\b(\([^)]*\))?/g, '').trim() || '*'

// placesOf lists where a board uses a token: {tokens, frames, components, rules, n}. tokens are the names of those that are made of
// it. A frame, {id, title, keys, selectors, n}, says it on elements and in rules of its own; a component, {name, n}, in what
// it looks like; rules, {path, selector, n}, are those of a stylesheet that belong to no component. isMeant picks the files, where not
// all that the board holds is to be told: those of the design system are there on every board that uses it.
export function placesOf(board, name, isMeant = () => true) {
  const mentions = (text) => namesIn(text).filter((one) => one === name).length
  const sheets = new Set(tokensOf(board).sheets.map(({ path }) => path))
  const components = componentsOf(board).map((one) => ({ name: one.name, words: new Set([...walk(one.node)].filter(isElement).flatMap(classes)) }))
  const found = { tokens: new Map(), frames: new Map(), components: new Map(), rules: new Map() }
  const add = (where, key, n, more = {}) => {
    const one = where.get(key) ?? { n: 0, ...more }
    one.n += n
    return where.set(key, one).get(key)
  }
  const ofRule = (path, selector, n) => {
    const words = classesIn(selector)
    const [own] = components.filter((one) => words.some((word) => one.words.has(word)))
    if (own) add(found.components, own.name, n)
    else add(found.rules, `${path} ${selector}`, n, { path, selector: bare(selector) })
  }
  // eachRule gives the rules of a sheet that say it, but for the tokens.
  const eachRule = (items, isSheet, then) => {
    for (const rule of css.walk(items)) {
      for (const decl of rule.items?.filter((one) => one.kind === 'decl' && mentions(one.value)) ?? []) {
        if (isSheet && decl.name.startsWith('--')) add(found.tokens, decl.name, mentions(decl.value))
        else then(selectorOf(rule), mentions(decl.value))
      }
    }
  }
  for (const [path, text] of board.texts) {
    if (!/\.(css|html)$/.test(path) || !isMeant(path) || !mentions(text)) continue
    if (path.endsWith('.css')) {
      eachRule(css.parse(text).items, sheets.has(path), (selector, n) => ofRule(path, selector, n))
      continue
    }
    const component = nameIn(path)
    const place = component ? add(found.components, component, 0) : add(found.frames, path, 0, { ...framed(board, path), keys: [], selectors: [] })
    for (const node of walk(board.page(path).root)) {
      if (!isElement(node)) continue
      const inline = mentions(value(node, 'style') ?? '')
      if (inline) {
        place.n += inline
        place.keys?.push(node.key)
      }
      if (node.tag !== 'style') continue
      eachRule(css.parse(text.slice(node.open, node.close)).items, false, (selector, n) => {
        place.n += n
        place.selectors?.push(bare(selector))
      })
    }
  }
  const lists = {
    tokens: [...found.tokens.keys()],
    frames: [...found.frames.values()].filter(({ n }) => n),
    components: [...found.components].map(([one, { n }]) => ({ name: one, n })).filter(({ n }) => n),
    rules: [...found.rules.values()],
  }
  const sum = (all) => [...all].reduce((n, one) => n + one.n, 0)
  return { ...lists, n: sum(found.tokens.values()) + sum(lists.frames) + sum(lists.components) + sum(lists.rules) }
}

// selectorOf is the selector of a rule, or of the one around a condition that stands in it.
const selectorOf = (rule) => (rule ? (rule.selector ?? selectorOf(rule.parent)) : '*')

// placesOfCopies lists where a board has copies of a component, in the same words: {frames, components, tokens, rules, n}. of is its
// page, as for copiesOf.
export function placesOfCopies(board, name, { isMeant = () => true, of = fileOf(name, board) } = {}) {
  const all = [...Map.groupBy(copiesOf(board, name, of).filter(({ file }) => isMeant(file)), ({ file }) => file)].map(([file, list]) => ({ file, keys: list.map(({ key }) => key), n: list.length }))
  const [parts, pages] = [all.filter(({ file }) => nameIn(file)), all.filter(({ file }) => !nameIn(file))]
  return {
    tokens: [],
    rules: [],
    frames: pages.map(({ file, keys, n }) => ({ ...framed(board, file), keys, selectors: [], n })),
    components: parts.map(({ file, n }) => ({ name: nameIn(file), n })),
    n: all.reduce((sum, one) => sum + one.n, 0),
  }
}

// copiesIn counts the copies that a board has of all components, in one go through its pages: a Map of a component's page -> how many.
export function copiesIn(board, isMeant = () => true) {
  const found = new Map()
  for (const file of pathsOf(board)) {
    if (!/\.html$/.test(file) || !isMeant(file) || board.text(file) === null) continue
    for (const node of walk(board.page(file).body)) {
      const name = isElement(node) ? value(node, 'data-component') : null
      const of = name && fileOf(name, board, file)
      if (of && of !== file) found.set(of, (found.get(of) ?? 0) + 1)
    }
  }
  return found
}
