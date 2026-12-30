// cascade.js: which rules of a page's stylesheets speak of an element, when they hold, and which of them wins: by the layers in
// the order in which the page says them, by weight, by how near a scope is, and by their turn. style.js asks for a drawn
// element, dress.js for what an element takes along. What only a browser knows, the container that an element stands in, a
// drawn frame answers (view/frame.js, meets).
import * as css from './css.js'
import { compounds, drawnIn, isTag } from './selector.js'

// ---- what says something

// aroundOf are the at-rules that something stands in, outermost first, and itself where it is one.
export function aroundOf(item) {
  const list = []
  for (let up = item; up; up = up.parent) if (up.kind === 'at') list.unshift(up)
  return list
}
// ruleOf is the rule that something says words of an element for: itself, or the one around it.
export const ruleOf = (item) => (!item || item.kind === 'rule' ? item : ruleOf(item.parent))

// selectorOf is a rule's selector with those of the rules around it in it.
export function selectorOf(item) {
  const rule = ruleOf(item)
  const up = ruleOf(rule.parent)
  if (!up) return rule.selector
  const outer = selectorOf(up)
  // One word needs no brackets, where it can stand as it is.
  const isWord = css.split(outer).length === 1 && compounds(outer).length === 1
  const as = (part) => part.replace(/(^|[\s>+~(,])?&/g, (_, before = null) => `${before ?? ''}${isWord && (before !== null || !isTag(outer)) ? outer : `:is(${outer})`}`)
  return css
    .split(rule.selector)
    .map((part) => as(/&/.test(part) ? part : `& ${part}`))
    .join(', ')
}

const GROUPS = /^(media|supports|layer|container|scope|starting-style)$/
const says = ({ items }) => !!items?.some((item) => item.kind === 'decl')

// sayersOf lists what in a sheet says something of elements: {item, n, rule, selector, around, parts}. item is a rule, or a
// condition within one, .card { @media (…) { … } }; n is its number among all the blocks of the sheet, and around are the
// at-rules that it stands in. A part is one selector: {text, base, drawn, weight}, with drawn for ::before and the like.
const known = new WeakMap()
export function sayersOf(items) {
  let list = known.get(items)
  if (list) return list
  list = []
  let n = -1
  for (const item of css.walk(items)) {
    if (item.kind === 'decl') continue
    n++
    const rule = ruleOf(item)
    if (!rule || (item !== rule && !says(item))) continue
    const around = aroundOf(item)
    if (!around.every(({ name }) => GROUPS.test(name))) continue
    let parts = null
    const selector = selectorOf(item)
    list.push({
      item,
      n,
      rule,
      selector,
      around,
      get parts() {
        return (parts ??= css.split(selector).map((text) => ({ text, ...drawnIn(text), weight: css.weight(text) })))
      },
    })
  }
  known.set(items, list)
  return list
}

// ---- when it holds

// isMet says that the at-rules around something hold in a frame: env is what its media queries ask for, and meets answers for a
// container.
export const isMet = (around, env, meets = () => false) =>
  around.every(({ name, prelude }) => {
    if (name === 'media') return css.media(prelude, env)
    if (name === 'supports') return css.supports(prelude)
    if (name === 'container') return meets(prelude)
    return name !== 'starting-style'
  })
// isOn says that a stylesheet is one for a frame.
export const isOn = (sheet, env) => css.media(sheet.media, env) && (sheet.supports ?? []).every(css.supports)

// finds says that a selector of a stylesheet finds an element of a drawn page.
export function finds(el, selector) {
  try {
    return el.matches(css.scopedSelector(selector))
  } catch {
    return false // a selector this browser does not know, or one of a pseudo-element
  }
}
// find is every element that a selector finds, none for one that this browser does not know.
export function find(root, selector) {
  try {
    return [...root.querySelectorAll(css.scopedSelector(selector))]
  } catch {
    return []
  }
}

// near is how many elements an element stands away from the scope that a rule is held to, 0 for the scope itself: null where the
// rule does not find it, and Infinity without a scope, which is weaker than any.
export function nearIn(el, base, around, sheet) {
  const scopes = around.filter(({ name }) => name === 'scope')
  if (!scopes.length) return finds(el, base) ? Infinity : null
  const { start, end } = css.scopeOf(scopes.at(-1))
  // A selector without a word for the scope finds what is in it, wherever that begins.
  const own = (/^[>+~]/.test(base) ? `:scope ${base}` : base).replace(/&/g, ':where(:scope)')
  const isIn = (root, selector) => (el === root ? finds(el, selector) : find(root, selector).includes(el))
  let away = 0
  for (let up = el; up; up = up.parentElement, away++) {
    if (!finds(up, start || sheet.around || ':root')) continue
    const ends = end ? find(up, /^[>+~]/.test(end) ? `:scope ${end}` : end) : []
    if (!ends.some((one) => one === el || one.contains(el)) && isIn(up, own)) return away
  }
  return null
}

// ---- which wins

// layersOf gives the layers of a page's stylesheets their turn, as the page first names them: rankOf(sheet, around) is that of
// what stands in some at-rules, {rank, name}, the weakest first, and name null for what stands in none, which is the last, top. names are all that have one, in
// the order in which another sheet would name them for the same turns.
const ordered = new WeakMap() // the sheets of a page -> a Map of what their conditions are asked -> their layers
export function layersOf(sheets, env = null) {
  const answers = ordered.get(sheets) ?? new Map()
  ordered.set(sheets, answers)
  const asks = env ? `${env.width} ${env.height} ${env.scheme}` : ''
  if (!answers.has(asks)) answers.set(asks, layers(sheets, env))
  return answers.get(asks)
}

function layers(sheets, env) {
  const root = { name: null, kids: [], up: null }
  const homes = new Map() // a sheet -> the layer that it stands in
  const own = new Map() // a sheet -> a Map of its @layer blocks -> their layers
  const add = (up, name) => {
    const one = { name: [up.name, name || '(no name)'].filter(Boolean).join('.'), word: name, kids: [], up }
    up.kids.push(one)
    return one
  }
  const named = (up, name) => name.split('.').reduce((at, word) => at.kids.find((kid) => kid.word === word) ?? add(at, word), up)
  const isMeant = (item, isAll) => isAll || !env || isMet([item], env, () => true)
  const go = (sheet, home, isAll) => {
    if (!homes.has(sheet)) homes.set(sheet, home)
    const blocks = own.get(sheet) ?? new Map()
    own.set(sheet, blocks)
    const look = (items, layer) => {
      for (const item of items ?? []) {
        if (item.kind === 'decl') continue
        if (item.kind === 'rule') look(item.items, layer)
        else if (item.name === 'import') {
          const other = sheet.imports?.get(item)
          const said = css.importOf(item).layer
          if (other && !isAll && env && !isOn(other, env)) continue
          const at = homes.get(other) ?? (said === null ? layer : said ? named(layer, said) : other ? add(layer, '') : layer)
          if (other) go(other, at, isAll)
        } else if (item.name === 'layer' && !item.items) css.split(item.prelude).forEach((name) => named(layer, name))
        else if (item.name === 'layer') {
          if (!blocks.has(item)) blocks.set(item, item.prelude ? named(layer, item.prelude) : add(layer, ''))
          look(item.items, blocks.get(item))
        } else if (GROUPS.test(item.name) && isMeant(item, isAll)) look(item.items, layer)
      }
    }
    look(sheet.items, homes.get(sheet))
  }
  // What stands in a condition that does not hold comes after all that does: it has no say in the order.
  for (const isAll of [false, true]) for (const sheet of sheets) if (!sheet.via && (isAll || !env || isOn(sheet, env))) go(sheet, root, isAll)
  let rank = 0
  const count = (layer) => {
    layer.kids.forEach(count)
    layer.rank = rank++
  }
  count(root)
  const all = (layer) => layer.kids.flatMap((kid) => (kid.word ? [kid.name, ...all(kid)] : []))
  return {
    top: root.rank,
    names: all(root),
    of: (sheet, around) => own.get(sheet)?.get(around.findLast(({ name, items }) => name === 'layer' && items)) ?? homes.get(sheet) ?? root,
  }
}

// byStrength puts what says something of an element in its order, the weakest first: each has {rank, weight, near, order, n}.
export const byStrength = (a, b) => a.rank - b.rank || a.weight - b.weight || (a.near === b.near ? 0 : b.near - a.near) || a.order - b.order || a.n - b.n

// beats says that of two words for the same thing of an element the first one holds: a and b are {rank, i, isInline}, i their
// places by strength, and important says that a word is. Among those that are important the first layer wins, and what the
// element says itself wins over all of its kind.
export function beats(a, b, isImportant, wasImportant) {
  if (isImportant !== wasImportant) return isImportant
  if (!isImportant || a.inline || b.inline || a.rank === b.rank) return a.i > b.i
  return a.rank < b.rank
}

// ---- the sheets that a sheet imports

const DEEP = 5
// withImports gives a sheet with those that it imports before it, each a sheet of its own: {path, from, items, media, supports,
// via}. read answers a path of the board as {text, items}, or null, and within an address in a file as such a path.
export function withImports(sheet, read, within, depth = 0) {
  const first = []
  for (const item of depth < DEEP ? sheet.items : []) {
    if (item.kind === 'rule' || (item.name !== 'import' && item.items)) break
    if (item.name !== 'import') continue
    const said = css.importOf(item)
    const path = within(sheet.from, said.address)
    const found = path && read(path)
    if (!found) continue
    const media = [sheet.media, said.media].filter(Boolean)
    const one = { path, node: null, from: path, ...found, media: media.join(' and '), supports: [...(sheet.supports ?? []), ...(said.supports === null ? [] : [said.supports])], via: sheet }
    ;(sheet.imports ??= new Map()).set(item, one)
    first.push(...withImports(one, read, within, depth + 1))
  }
  return [...first, sheet]
}
