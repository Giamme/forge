// style.js: what a page's stylesheets say of one of its elements, and where a change of its style is
// written: in the rule that is this element's alone, in the rule a person picked, or on the element itself.
// It asks a drawn frame (view/frame.js) which rules hold. The rules of a component's page are in components.css
// (home.js).
import { inCss, leads } from './addresses.js'
import { unique } from './board.js'
import * as css from './css.js'
import { asked, asks, isPlain, sameGuise } from './guise.js'
import { componentOf, fileOf, homeOf, isOwnGround, linkOurs, marked, nameIn, ours, PLACE, rootOf } from './home.js'
import { classes, cut, elements, insert, setAttr, unit, value, walk } from './markup.js'
import { isTighter, limitOf, sameLimit } from './reach.js'
import { classesIn, classNamed } from './selector.js'
import { paints, tokensOf } from './tokens.js'
import { asBase, elsewhere, forEverySize, setWithin, widened } from './within.js'

// selectorOf is a rule's selector with those of the rules around it in it.
export function selectorOf(rule) {
  let up = rule.parent
  while (up && up.kind !== 'rule') up = up.parent
  if (!up) return rule.selector
  const outer = `:is(${selectorOf(up)})`
  return css
    .split(rule.selector)
    .map((part) => (/&/.test(part) ? part.replace(/&/g, outer) : `${outer} ${part}`))
    .join(', ')
}

// envOf is what the conditions of a page ask a drawn frame for.
export const envOf = ({ port, width, height, scheme, modes }) => ({ width, height, ...port, scheme, modes })
// holds says whether the conditions a rule stands in are met in a frame.
function holds(rule, env) {
  for (let up = rule.parent; up; up = up.parent) {
    if (up.kind !== 'at') continue
    if (up.name === 'media' && !css.media(up.prelude, env)) return false
    if (up.name === 'supports' && !CSS.supports(up.prelude)) return false
    if (!/^(media|supports|layer|scope)$/.test(up.name)) return false
  }
  return true
}

const layered = (rule) => {
  for (let up = rule.parent; up; up = up.parent) if (up.kind === 'at' && up.name === 'layer') return true
  return false
}

// matches says that a selector of a stylesheet finds an element of a drawn page.
export const matches = (el, selector) => {
  try {
    return el.matches(css.scopedSelector(selector))
  } catch {
    return false // a selector this browser does not know, or one of a pseudo-element
  }
}

// ownIn tells which rules that find only one element of a page are that one's: those of the page itself, and on a
// component's page those of components.css too. What stands there as a copy of another component is dressed by that one's
// rules as well, which are not its own; and a component that is seen as a variant has only the rules of that variant.
export function ownIn(view, el) {
  const home = homeOf(view.file)
  if (!home || el === view.el(view.page.body.key)) return ({ path }) => !path
  const name = el.closest('[data-component]')?.getAttribute('data-component')
  const page = name && view.board.page(fileOf(name, view.board, view.file))
  const theirs = new Set(page ? [...walk(page.body)].flatMap((node) => (node.type === 'element' ? classes(node) : [])) : [])
  const isTheirs = (selector) => !!name && (!classesIn(selector).length || classesIn(selector).some((one) => theirs.has(one)))
  const one = view.guise && componentOf(view.board, view.guise.name)
  const isSeen = (selector) => !one || css.split(selector).every((part) => sameGuise(asks(part, one) ?? NONE, view.guise))
  return ({ path }, selector) => (!path || (path === home && !isTheirs(selector))) && isSeen(selector)
}
const NONE = { attributes: {}, words: [] }

// rulesOf lists the rules that hold for an element, the weakest first: {rule, n, sheet, selector, weight,
// count, own}. count is how many elements of the page a rule is for; own says it is this one's alone, in the
// page's own <style>, or in components.css for a component's page. The element's style attribute is the last one, when
// it has one: {inline: true}. Where a change goes only so far (view.reach), at says of each width that it leaves alone
// whether the rule holds there too, and above are the rules that win over it only there.
export function rulesOf(view, key) {
  const el = view.el(key)
  const list = []
  if (!el) return list
  const env = envOf(view)
  const others = view.reach?.others.map((width) => ({ ...env, width })) ?? []
  const isOwn = ownIn(view, el)
  view.sheets.forEach((sheet, order) => {
    const isIn = (one) => css.media(sheet.media, one)
    if (![env, ...others].some(isIn)) return
    let n = -1
    for (const rule of css.walk(sheet.items)) {
      if (rule.kind === 'decl') continue
      n++
      if (rule.kind !== 'rule') continue
      const selector = selectorOf(rule)
      const hit = css.split(selector).filter((part) => matches(el, part))
      if (!hit.length) continue
      const [here, ...at] = [env, ...others].map((one) => isIn(one) && holds(rule, one))
      if (!here && !at.includes(true)) continue
      const count = view.root.querySelectorAll(css.scopedSelector(selector)).length
      list.push({ rule, n, sheet, file: view.file, order, selector: rule.selector, weight: Math.max(...hit.map(css.weight)), layer: layered(rule) ? 0 : 1, count, own: count === 1 && isOwn(sheet, selector), state: stateOf(rule.selector), here, at })
    }
  })
  list.sort((a, b) => a.layer - b.layer || a.weight - b.weight || a.order - b.order || a.n - b.n)
  const now = list.filter(({ here }) => here)
  for (const entry of now) entry.above = list.slice(list.indexOf(entry) + 1).filter(({ here }) => !here)
  const node = view.page.node(key)
  const style = value(node, 'style')
  if (style !== null) now.push({ inline: true, rule: css.inline(style), selector: '', count: 1, own: true, at: others.map(() => true), above: [] })
  return now
}

// isMine says that a word of a rule is an element's own as far as a change goes: no other element has it, nor the page at a
// width that the change leaves alone, unless something else wins there.
export const isMine = (entry, name) => entry.own && !entry.at?.some((holds, i) => holds && !entry.above.some((other) => other.at[i] && sets(other.rule, name)))

export const stateOf = (selector) => /:(hover|active|focus-visible|focus)\b/.exec(selector)?.[1].replace('focus-visible', 'focus') ?? null

// sets is what a rule says of a property: {decl, value}, through a shorthand or not; null when nothing. isPicture tells
// the tokens that are a gradient or a picture from the colours (paints of tokens.js).
export function sets(rule, name, isPicture) {
  const names = [name, ...css.covers(name)]
  const decl = rule.items.findLast((item) => item.kind === 'decl' && names.includes(item.name))
  if (!decl) return null
  const said = decl.name === name ? decl.value : css.expand(decl.name, decl.value, isPicture)[name]
  return said === undefined ? null : { decl, value: said }
}

// pageSays gives what a rule says as the page it dresses says it. A stylesheet beside the pages may stand in another
// folder, and counts its addresses from there.
export const pageSays = ({ sheet, file }, text) => (sheet?.path ? inCss(text, leads(sheet.path, file)) : text)

// said is what sets a property of an element, as its page says it: {value, entry, decl}, null when no rule does and it is
// inherited or its first value. rules is rulesOf's list.
export function said(rules, name, isPicture) {
  let best = null
  for (const entry of rules) {
    const has = sets(entry.rule, name, isPicture)
    if (has && (!best?.decl.important || has.decl.important)) best = { ...has, entry }
  }
  return best && { ...best, value: pageSays(best.entry, best.value) }
}

// saidOf is what sets a property, or the strongest of those that set a part of it.
export const saidOf = (rules, name) => [name, ...(WHOLES[name] ?? [])].map((one) => said(rules, one)).reduce((most, one) => (one && (!most || rules.indexOf(one.entry) > rules.indexOf(most.entry)) ? one : most), null)

// unsaid is what to write for a property of an element to be as if nobody had said it: nothing, or its first value where what
// is not the element's own says another. held has the element's rules, and the view that they are of.
export function unsaid({ rules, view }, name, first) {
  const isOwn = view?.reach?.wide ? ({ own }) => own : (entry) => isMine(entry, name)
  const rest = said(rules.filter((entry) => !isOwn(entry)), name)
  return rest && rest.value !== first ? first : null
}

// ---- writing

const BOX = /^(padding|margin|inset|border-radius|gap|border-(width|style|color)|(padding|margin)-(block|inline)|overflow)$/
const EDGE = /^border(-top|-right|-bottom|-left)?$/

// put says how a rule, or a style attribute read as one, comes to say something else of a property.
function put(text, rule, name, to, isPicture) {
  const decls = rule.items.filter((item) => item.kind === 'decl')
  // What a shorthand sets needs no word of its own.
  const within = decls.filter((item) => item.name !== name && (css.covers(item.name).includes(name) || item.name === `${name}-block` || item.name === `${name}-inline`))
  const edits = within.flatMap((item) => css.dropDecl(text, rule, item.name))
  const covers = decls.filter((item) => css.covers(name).includes(item.name))
  if (to === null) return [...edits, ...css.dropDecl(text, rule, name), ...covers.flatMap((item) => leave(text, rule, item, name, isPicture))]
  if (css.declOf(rule, name)) return [...edits, ...css.setDecl(text, rule, name, to)]
  const cover = covers.at(-1)
  if (cover && BOX.test(cover.name)) return css.setDecl(text, rule, cover.name, css.merge(cover.name, cover.value, { [name]: to }))
  if (cover?.name === 'background') {
    const whole = css.merge(cover.name, cover.value, { [name]: to }, isPicture)
    if (whole) return css.setDecl(text, rule, cover.name, whole)
  }
  const edge = EDGE.exec(cover?.name ?? '') ?? (/^border-(width|style|color)$/.test(name) ? EDGE.exec(css.declOf(rule, 'border')?.name ?? '') : null)
  const part = /^border(-\w+)?-(width|style|color)$/.exec(name)
  if (edge && part && (part[1] ?? '') === (edge[1] ?? '')) {
    const all = css.expand(edge[0], css.declOf(rule, edge[0]).value)
    const side = edge[1] ?? '-top'
    const parts = Object.fromEntries(['width', 'style', 'color'].map((p) => [p, p === part[2] ? to : all[`border${side}-${p}`]]))
    return css.setDecl(text, rule, edge[0], `${parts.width} ${parts.style} ${parts.color}`)
  }
  // A longhand said before its shorthand would not hold: it goes after it.
  return [...edits, ...css.setDecl(text, rule, name, to)]
}

// leave takes one of the longhands that a shorthand sets out of it: what is left of it says no more of that one.
function leave(text, rule, item, name, isPicture) {
  const left = Object.entries(css.without(item.name, item.value, name, isPicture))
  if (!left.length) return css.dropDecl(text, rule, item.name)
  const own = /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', item.start - 1) + 1, item.start)) && item.start > rule.open
  const said = left.map(([one, value]) => `${one}: ${value}${item.important ? ' !important' : ''}`)
  return [{ start: item.start, end: item.end, text: said.join(own ? `;\n${css.indentAt(text, item.start)}` : '; ') }]
}

// pictured tells the tokens of a draft's board that stand for a gradient or a picture from those that are a colour.
const pictured = (draft) => (value) => paints(tokensOf(draft.board), value)

const numbered = (items) => [...css.walk(items)].filter((item) => item.kind !== 'decl')
// ruleAt is a rule of a sheet, or an at-rule, by its number.
export const ruleAt = (text, n) => numbered(css.parse(text).items)[n]

// ruleIn is the rule of an entry of rulesOf in its sheet as a draft has it: others may have come before it, or gone.
export function ruleIn(text, { rule, n, sheet }) {
  const place = placeOf(rule)
  const isIt = (one) => one?.kind === 'rule' && placeOf(one) === place
  const all = numbered(css.parse(text).items)
  return isIt(all[n]) ? all[n] : all.filter(isIt)[numbered(sheet.items).filter(isIt).indexOf(rule)]
}

// inRule writes a value that a page says into a rule, which may stand in another file.
export function inRule(draft, view, entry, name, to) {
  const { path, node } = entry.sheet
  const sheet = draft.sheet(path ?? view.file, node)
  const rule = ruleIn(sheet.text, entry)
  const says = path && to !== null ? inCss(to, leads(view.file, path)) : to
  if (rule) sheet.edit(put(sheet.text, rule, name, says, pictured(draft)))
}

// onElement writes in the element's own style attribute; the attribute goes when nothing is left in it.
export function onElement(draft, file, key, values) {
  for (const [name, to] of Object.entries(values)) {
    const page = draft.page(file)
    const node = page.node(key)
    const text = value(node, 'style') ?? ''
    const edits = put(text, css.inline(text), name, to, pictured(draft))
    if (!edits.length) continue
    let next = text
    for (const edit of [...edits].sort((a, b) => b.start - a.start)) next = next.slice(0, edit.start) + edit.text + next.slice(edit.end)
    next = next.trim()
    draft.edit(file, setAttr(page.text, node, 'style', next || null))
  }
}

// dropEmpty takes the rules of a sheet that say nothing any more out of it, those of numbers ns, with the conditions that then
// hold none.
export function dropEmpty(sheet, ns) {
  for (const n of [...new Set(ns)].sort((a, b) => b - a)) {
    const { text, edit } = sheet()
    let rule = ruleAt(text, n)
    if (!rule || rule.items?.length !== 0) continue
    while (rule.parent?.items.length === 1) rule = rule.parent
    edit(css.dropBlock(text, rule))
  }
}

// dropRule takes the rule number n out of a sheet; left are selectors of it that stay.
export function dropRule(sheet, { n, left = [] }) {
  let rule = ruleAt(sheet.text, n)
  if (!rule) return
  if (left.length) return rule.parent ? undefined : sheet.edit([{ start: rule.start, end: rule.to, text: left.join(', ') }])
  if (rule.items.some((item) => item.kind !== 'decl')) return sheet.edit([...new Set(rule.items.filter((item) => item.kind === 'decl').map((item) => item.name))].flatMap((name) => css.dropDecl(sheet.text, rule, name)))
  while (rule.parent?.items.length === 1) rule = rule.parent
  // Between two others on one line, a space stays.
  const [edit] = css.dropBlock(sheet.text, rule)
  const inLine = /\S/.test(sheet.text[edit.start - 1] ?? '\n') && /\S/.test(sheet.text[edit.end] ?? '\n')
  sheet.edit([{ ...edit, text: inLine ? ' ' : edit.text }])
}

const SIDES = ['top', 'right', 'bottom', 'left']
const WHOLES = {
  padding: SIDES.map((side) => `padding-${side}`),
  margin: SIDES.map((side) => `margin-${side}`),
  'border-radius': ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius`),
  gap: ['row-gap', 'column-gap'],
  font: ['font-size', 'font-weight', 'line-height', 'font-family', 'font-style'],
  ...Object.fromEntries(['width', 'style', 'color'].map((part) => [`border-${part}`, SIDES.map((side) => `border-${side}-${part}`)])),
}
// together says what is the same all around in one word: padding: 8px, and not each side by itself.
function together(values) {
  const next = { ...values }
  for (const [whole, parts] of Object.entries(WHOLES)) {
    const to = values[parts[0]] ?? null
    if (to === null || whole in values || parts.some((name) => values[name] !== to)) continue
    for (const name of parts) delete next[name]
    next[whole] = to
  }
  return next
}
// setStyle writes properties of an element: values is {name: value}, null for one to take away. to says
// where: 'element' for the element itself, one of rulesOf's entries for that rule, and nothing for the place
// each belongs to: where it is said now when that is this element's alone, else a rule that is, else the
// element itself; on a component's page a rule of its own, which the copies read. rules are those of the element in the
// page the draft started from. On a frame whose changes go only so far (view.reach) it is said in a condition (within.js).
export function setStyle(draft, view, key, values, to = null, rules = rulesOf(view, key)) {
  if (view.guise && !to) rules = freed(draft, view, key, values, rules)
  if (view.reach && to !== 'element') {
    if (!view.reach.wide) return setWithin(draft, view, key, together(values), to, rules)
    const left = widened(draft, view, Object.keys(together(values)), to, rules)
    if (to && !left.base) return asBase(draft, view, to, together(values))
    rules = left.rules
    to = left.base ?? null
  }
  const inline = rules.find((entry) => entry.inline)
  const own = rules.findLast((entry) => entry.own && !entry.inline && !entry.state)
  const fresh = {}
  const lasting = {}
  for (const [name, next] of Object.entries(together(values))) {
    const now = saidOf(rules, name)
    let place = to
    if (to && to !== 'element') {
      // The rule is what the person changes: a word of the element's own would hide it.
      if (inline && sets(inline.rule, name)) onElement(draft, view.file, key, { [name]: null })
    } else if (!to) {
      const stronger = now && own && rules.indexOf(now.entry) > rules.indexOf(own)
      place = now?.entry.own ? (now.entry.inline ? 'element' : now.entry) : own && !stronger ? own : 'element'
    }
    // Where a component stands in its page is no matter of its copies.
    if (!to && !now?.entry.own && PLACE.test(name) && isMade(view, key)) place = 'element'
    // Nothing of its own to take away.
    if (next === null && !to && !now?.entry.own) continue
    const isNew = place === 'element' && !to && next !== null && !now?.entry.inline
    if (isNew && takesRule(view, key, name)) fresh[name] = { to: next, over: now?.entry.weight ?? 0 }
    // On its tag it would win over what a rule says of it at another width.
    else if (isNew && elsewhere(view, key).some(({ rule }) => sets(rule, name))) lasting[name] = next
    else if (place === 'element') onElement(draft, view.file, key, { [name]: next })
    else inRule(draft, view, place, name, next)
  }
  if (Object.keys(fresh).length) firstRule(draft, view, key, fresh)
  if (Object.keys(lasting).length) forEverySize(draft, view, key, lasting, rules)
  return undefined
}

// isMade says that an element is the component that its page is of.
const isMade = (view, key) => nameIn(view.file) !== null && rootOf(view.page)?.key === key
// takesRule says that a component's page gives an element a rule of its own, rather than words on its tag: not the page
// itself, nor what stands in a copy of another component, which follows that one.
function takesRule(view, key, name) {
  if (!homeOf(view.file) || key === view.page.body.key || (isMade(view, key) && PLACE.test(name))) return false
  return !view.el(key)?.parentElement?.closest('[data-component]')
}

// firstRule gives an element of a component's page the first rule that is its alone. Where another rule would win over
// it, the element says the words itself.
function firstRule(draft, view, key, fresh) {
  const node = view.page.node(key)
  if (view.guise) return void ownRule(draft, view, key, Object.fromEntries(Object.entries(fresh).map(([name, { to }]) => [name, to])))
  const says = (wins) => Object.fromEntries(Object.entries(fresh).filter(([, { over }]) => over <= css.weight('.a') === wins).map(([name, { to }]) => [name, to]))
  const [rule, words] = [says(true), says(false)]
  if (Object.keys(rule).length) ownRule(draft, view, key, rule, { name: classes(node)[0] ?? node.tag })
  return onElement(draft, view.file, key, words)
}

// freed are the rules of an element without what its tag says of some properties itself: that would hide what a variant
// says of them. It goes to a rule for the component as it is.
function freed(draft, view, key, values, rules) {
  const inline = rules.find((entry) => entry.inline)
  if (!inline) return rules
  const one = componentOf(view.board, view.guise.name)
  const says = Object.keys(values).flatMap((name) => {
    const has = !(isMade(view, key) && PLACE.test(name)) && sets(inline.rule, name)
    return has ? [[name, has.value]] : []
  })
  const base = rules.findLast((entry) => !entry.inline && !entry.state && entry.count === 1 && entry.sheet.path === homeOf(view.file) && css.split(selectorOf(entry.rule)).every((part) => isPlain(asks(part, one))))
  for (const [name, said] of says) {
    onElement(draft, view.file, key, { [name]: null })
    if (base) inRule(draft, view, base, name, said)
    else addRule(draft, view.file, `.${marked(draft, one.name)}${partIn(draft, one.name, key)}`, { [name]: said })
  }
  return rules.filter((entry) => !entry.inline)
}

// partIn finds an element of a component within it: by a class or a tag that it alone has there, or by a class it gets.
function partIn(draft, name, key) {
  const { file, node: root } = componentOf(draft, name)
  const node = draft.page(file).node(key)
  if (key === root.key) return ''
  const all = [...walk(root)].filter((one) => one.type === 'element' && one !== root)
  const own = classes(node).find((name) => all.filter((other) => classes(other).includes(name)).length === 1)
  if (own) return ` .${own}`
  return all.filter((other) => other.tag === node.tag).length === 1 ? ` ${node.tag}` : ` .${nameOwn(draft, file, key, classes(node)[0] ?? node.tag)}`
}

// dressVariant writes what an element of a component looks like in one of its variants, in the words of components.css: key is
// the element in the component's page, null for the component itself. With no values, the variant is there and says nothing.
export function dressVariant(draft, name, guise, key, values, { state = '', wraps = [] } = {}) {
  const file = fileOf(name, draft)
  const home = homeOf(file)
  linkOurs(draft, file)
  const mark = marked(draft, name)
  const selector = `.${mark}${asked(guise)}${key === null ? '' : partIn(draft, name, key)}${state}`
  if (wraps.length) return addRule(draft, file, selector, values, home, wraps)
  const text = draft.text(home) ?? ''
  const rules = [...css.walk(css.parse(text).items)].filter((item) => item.kind !== 'decl')
  const n = rules.findLastIndex((item) => item.kind === 'rule' && !item.parent && plain(item.selector) === selector)
  if (n >= 0) {
    for (const [property, to] of Object.entries(values)) draft.edit(home, css.setDecl(draft.text(home), ruleAt(draft.text(home), n), property, to))
    return undefined
  }
  // It stands with the others of its component.
  const after = rules.findLast((item) => item.kind === 'rule' && !item.parent && classesIn(item.selector).includes(mark)) ?? null
  return draft.edit(home, css.addBlock(text, css.ruleText(selector, values, css.step(text)), { after }))
}

// ---- rules and classes of a page's own

// styleOf is the <style> of a page that takes new rules: its last one. It makes one when there is none.
export function styleOf(draft, file) {
  const own = () => [...walk(draft.page(file).root)].findLast((n) => n.type === 'element' && n.tag === 'style' && !n.svg)
  if (!own()) {
    const page = draft.page(file)
    const head = page.head
    if (head) draft.edit(file, insert(page.text, head, Infinity, '<style>\n</style>'))
    else {
      const first = elements(page.root)[0]
      const at = first ? first.start : page.text.length
      draft.edit(file, [{ start: at, end: at, text: '<style>\n</style>\n' }])
    }
  }
  return own()
}

// addRule puts a rule in a page's own <style>, or in a stylesheet of the board (path); wraps are the
// at-rules it stands in, outermost first.
export const addRule = (draft, file, selector, decls, path = null, wraps = [], how = {}) => addBlock(draft, file, (step) => css.ruleText(selector, decls, step), path, wraps, how)

export const wrapOf = (item) => `@${item.name} ${item.prelude}`.trim()
export const plain = (text) => text.replace(/\s+/g, ' ').trim()

const limitIn = (item) => (item.kind === 'at' && item.name === 'media' && item.items ? limitOf(item.prelude) : null)
// spotIn is where a rule goes among those of a sheet: {into} the block of a condition that is there already, or {before} one;
// neither for the end. Behind the rules for every size stand those for some widths only, the tightest last, as each wins over
// what is before it. query is the condition, null for every size.
export function spotIn(items, query = null) {
  const isApart = (item) => limitIn(item) || (item.kind === 'at' && /keyframes$|^(font-face|property)$/.test(item.name))
  const run = items.slice(items.findLastIndex((item) => !isApart(item)) + 1).filter(limitIn)
  if (query === null) return { before: run[0] }
  const own = limitOf(query)
  if (!own) return {}
  return { into: run.findLast((item) => sameLimit(limitIn(item), own)), before: run.find((item) => isTighter(limitIn(item), own)) }
}

// addBlock puts a rule at the end of a stylesheet: block writes it from the left margin, with step for a level
// of indentation. The last at-rule there takes it when it says the same condition; one further up does not, as
// the rules behind that one would then win. The rules for some widths only stay behind those for every size, unless
// it is one of a list that is to stand as it is (inTurn).
export function addBlock(draft, file, block, path, wraps, { inTurn = false } = {}) {
  const home = path ? null : homeOf(file)
  if (home && !css.parse(block('  ')).items.some(isOwnGround)) {
    linkOurs(draft, file)
    return addBlock(draft, file, (step) => ours(draft, file, block(step)), home, wraps, { inTurn })
  }
  if (path && draft.text(path) === null) draft.write(path, '')
  const node = path ? null : styleOf(draft, file)
  const sheet = draft.sheet(path ?? file, node)
  const step = node ? unit(draft.page(file).text) : css.step(sheet.text)
  const left = [...wraps]
  let within = css.parse(sheet.text)
  const spot = inTurn ? {} : spotIn(within.items, left.length ? (/^@media\s+(.+)$/s.exec(left[0])?.[1] ?? '') : null)
  if (spot.into) {
    within = spot.into
    left.shift()
  }
  if (!spot.before || spot.into) {
    for (let last = within.items.at(-1); left.length && last?.kind === 'at' && last.items && plain(wrapOf(last)) === plain(left[0]); last = within.items.at(-1)) {
      within = last
      left.shift()
    }
  }
  const text = left.reduceRight((inner, wrap) => `${wrap} {\n${inner.replace(/^(?=.)/gm, step)}\n}`, block(step))
  if (spot.before && !spot.into) return sheet.edit(ahead(sheet.text, spot.before, text))
  if (!node || within.items.length || within.kind === 'at') return sheet.edit(css.addBlock(sheet.text, text, { within: within.kind === 'at' ? within : null }))
  // The first of a page's own <style>: as deep as the tag is, and one more.
  const outer = css.indentAt(draft.page(file).text, node.start)
  return sheet.edit([{ start: 0, end: sheet.text.length, text: `\n${text.replace(/^(?=.)/gm, outer + step)}\n${outer}` }])
}

// ahead puts a rule before a block of a sheet, and before the words that somebody wrote over that one.
function ahead(text, item, block) {
  const over = /(?:\/\*(?:(?!\*\/)[\s\S])*\*\/\s*)+$/.exec(text.slice(0, item.start))
  const at = over && !/\S/.test(text.slice(text.lastIndexOf('\n', over.index) + 1, over.index)) ? over.index : item.start
  const indent = css.indentAt(text, at)
  const apart = /\n[ \t]*\n[ \t]*$/.test(text.slice(0, at)) ? '\n\n' : '\n'
  return [{ start: at, end: at, text: `${block.replace(/^(?=.)/gm, indent).slice(indent.length)}${apart}${indent}` }]
}

// addCss brings the text of a stylesheet, as a page says it, into the page's own <style>, or into a stylesheet of the board
// (path): a rule that is there under the same conditions takes the new values, and what is new goes to the end. What a
// component's page gets goes to components.css.
export function addCss(draft, file, text, path = null) {
  const home = path ?? homeOf(file)
  if (home && !path) settle(draft, file)
  const sheets = () => [
    ...(home && draft.text(home) !== null ? [{ path: home, sheet: draft.sheet(home) }] : []),
    ...(path ? [] : [...walk(draft.page(file).root)].filter((n) => n.type === 'element' && n.tag === 'style' && !n.svg).map((node) => ({ path: null, sheet: draft.sheet(file, node) }))),
  ]
  // there is what says the same place already: the last one, which wins.
  const at = (place) =>
    sheets()
      .map((one) => ({ ...one, item: [...css.walk(css.parse(one.sheet.text).items)].findLast((item) => item.kind !== 'decl' && placeOf(item) === place) }))
      .findLast((found) => found.item)
  const there = (item) => at(placeOf(item)) ?? (home && !path && !isOwnGround(item) ? at(placeOf(item, (selector) => css.parse(ours(draft, file, `${selector} {}`)).items[0].selector)) : null)
  // say is what the page says, as the sheet has it where it goes.
  const say = ({ path: to }, value) => (to ? inCss(value, leads(file, to)) : value)
  const bring = (items, wraps) => {
    for (const item of items) {
      if (item.kind === 'decl') continue
      if (item.kind === 'at' && item.items && /^(media|supports|container|layer)$/.test(item.name)) {
        bring(item.items, [...wraps, wrapOf(item)])
        continue
      }
      const has = there(item)
      if (!has) addBlock(draft, file, () => (path ? inCss(css.moved(text, item), leads(file, path)) : css.moved(text, item)), path, wraps)
      else if (item.kind === 'rule' && item.items.every((one) => one.kind === 'decl')) {
        for (const { name, value: to, important } of item.items) {
          const now = there(item)
          now.sheet.edit(css.setDecl(now.sheet.text, now.item, name, say(now, to), { important }))
        }
      } else has.sheet.edit([{ start: has.item.start, end: has.item.end, text: say(has, css.moved(text, item, css.indentAt(has.sheet.text, has.item.start))) }])
    }
  }
  bring(css.parse(text).items, [])
}

// apartOf is what a page says in a <style> of its own of what stands on it: [{node, text, items}].
function apartOf(from, file) {
  const page = from.page(file)
  return [...walk(page.root)].flatMap((node) => {
    if (node.type !== 'element' || node.tag !== 'style' || node.svg) return []
    const text = page.text.slice(node.open, node.close)
    const items = css.parse(text).items.filter((item) => item.kind !== 'decl' && !isOwnGround(item))
    return items.length ? [{ node, text, items }] : []
  })
}

// isApart says that a component's page has words on the component's look that no copy of it reads.
export const isApart = (from, file) => homeOf(file) !== null && apartOf(from, file).length > 0

// settle has a component's page say those in components.css.
export function settle(draft, file) {
  for (const { node, text, items } of apartOf(draft, file)) {
    const sheet = () => draft.sheet(file, node)
    sheet().edit(items.flatMap((item) => css.dropBlock(text, item)))
    if (!/\S/.test(sheet().text)) draft.edit(file, cut(draft.page(file).text, draft.page(file).node(node.key)))
    addCss(draft, file, items.map((item) => css.moved(text, item)).join('\n\n'))
  }
}

// placeOf says where in a stylesheet something stands: its selector or condition, and those around it. as says a selector
// in another way.
function placeOf(item, as = (selector) => selector) {
  const names = []
  for (let up = item; up; up = up.parent) names.unshift(up.kind === 'at' ? wrapOf(up) : as(up.selector))
  return plain(names.join(' { '))
}

// classNames are the class names a board's files use, or those of them that isMeant picks. A pull asks for them at every move: a file is read again only when it says
// something else.
export function classNames(draft, isMeant = () => true) {
  const known = named.get(draft.board) ?? new Map()
  named.set(draft.board, known)
  const names = new Set()
  for (const path of draft.board.texts.keys()) {
    if (!isMeant(path)) continue
    const text = draft.text(path) ?? ''
    if (known.get(path)?.text !== text) known.set(path, { text, names: namesIn(draft, path, text) })
    for (const name of known.get(path).names) names.add(name)
  }
  return names
}
const named = new WeakMap() // board -> a Map of path -> {text, names}
function namesIn(draft, path, text) {
  const names = new Set()
  if (path.endsWith('.html')) for (const node of walk(draft.page(path).root)) if (node.type === 'element') for (const name of classes(node)) names.add(name)
  if (/\.(html|css)$/.test(path)) for (const [, name] of text.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(name)
  return names
}

export function setClasses(draft, file, key, list) {
  const page = draft.page(file)
  draft.edit(file, setAttr(page.text, page.node(key), 'class', list.length ? list.join(' ') : null))
}

// nameOwn gives an element a class that nothing else on the board has, and answers it. On a component's page it begins with
// the component's name.
export function nameOwn(draft, file, key, name) {
  const taken = classNames(draft)
  const node = draft.page(file).node(key)
  const own = unique(classNamed(nameIn(file) ? `${nameIn(file)}-${name}` : name, node.tag), (one) => taken.has(one))
  setClasses(draft, file, key, [...classes(node), own])
  return own
}

// ownRule gives an element a class of its own, named for it, with a rule in its page: values is what the
// rule says at first, state the state it is for. A component goes by the class that its rules have already. It answers
// the rule's selector.
export function ownRule(draft, view, key, values, { name, state = null } = {}) {
  const passing = state ? `:${state === 'focus' ? 'focus-visible' : state}` : ''
  if (view.guise) {
    const lead = leads(view.file, homeOf(view.file))
    return dressVariant(draft, view.guise.name, view.guise, isMade(view, key) ? null : key, Object.fromEntries(Object.entries(values).map(([one, to]) => [one, inCss(to, lead)])), { state: passing })
  }
  const unlike = rulesOf(view, key).findLast((entry) => entry.own && !entry.inline && !entry.state && (entry.sheet.path ? /^[^,:&]+$/ : /^\.[\w-]+$/).test(entry.selector))
  const selector = unlike?.selector ?? `.${isMade(view, key) ? marked(draft, nameIn(view.file)) : nameOwn(draft, view.file, key, name)}`
  addRule(draft, view.file, `${selector}${passing}`, values, null, view.reach && !view.reach.wide ? [`@media ${view.reach.query}`] : [])
  return `${selector}${passing}`
}
