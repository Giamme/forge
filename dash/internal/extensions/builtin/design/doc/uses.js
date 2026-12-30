// uses.js: where a board uses a token: in which frames, which components, and what other tokens are made of it.
import * as css from './css.js'
import { componentsOf, nameIn } from './home.js'
import { classes, value, walk } from './markup.js'
import { classesIn } from './selector.js'
import { namesIn, tokensOf } from './tokens.js'

const isElement = (node) => node.type === 'element'
// bare is a selector without what an element is only at times, or before its words: the elements that it is about.
const bare = (selector) => selector.replace(/::?(hover|focus|focus-visible|focus-within|active|checked|disabled|before|after|placeholder|selection|marker|first-line|first-letter|backdrop)\b(\([^)]*\))?/g, '').trim() || '*'

// placesOf lists where a board uses a token: {tokens, frames, components, rules, n}. tokens are the names of those that are made of
// it. A frame, {id, title, keys, selectors, n}, says it on elements and in rules of its own; a component, {name, n}, in what
// it looks like; rules, {path, selector, n}, are those of a stylesheet that belong to no component.
export function placesOf(board, name) {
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
    if (!/\.(css|html)$/.test(path) || !mentions(text)) continue
    if (path.endsWith('.css')) {
      eachRule(css.parse(text).items, sheets.has(path), (selector, n) => ofRule(path, selector, n))
      continue
    }
    const component = nameIn(path)
    const frame = component ? null : board.frames.find(({ file }) => file === path)
    const place = component ? add(found.components, component, 0) : add(found.frames, frame?.id ?? path, 0, { id: frame?.id ?? null, title: frame ? frame.title || frame.id : path, keys: [], selectors: [] })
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
