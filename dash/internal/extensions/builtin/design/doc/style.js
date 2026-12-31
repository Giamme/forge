// style.js: what a page's stylesheets say of one of its elements, and where a change of its style is
// written: in the rule that is this element's alone, in the rule a person picked, or on the element itself.
// It asks a drawn frame (view/frame.js) which rules hold; cascade.js says which of them wins. The rules of a component's
// page are in components.css (home.js).
import { inCss, leads } from './addresses.js'
import { slug, unique } from './board.js'
import { beats, byStrength, finds, isMet, isOn, layersOf, nearIn, sayersOf, selectorOf } from './cascade.js'
import * as css from './css.js'
import { asked, asks, isPlain, sameGuise } from './guise.js'
import { componentOf, fileOf, homeOf, isOwnGround, linkOurs, marked, nameIn, ours, PLACE, rootOf } from './home.js'
import { classes, cut, elements, insert, setAttr, unit, value, walk } from './markup.js'
import { isTighter, limitOf, sameLimit } from './reach.js'
import { classesIn, classNamed, classText, classWords, isPlainName, stateIn } from './selector.js'
import { paints, tokensOf } from './tokens.js'
import { catalogue, isUtility, nameFor, wordFor } from './utility.js'
import { asBase, elsewhere, forEverySize, heavier, offTag, setWithin, tiers, widened } from './within.js'

export { selectorOf }

// envOf is what the conditions of a page ask a drawn frame for.
export const envOf = ({ port, width, height, scheme, modes }) => ({ width, height, ...port, scheme, modes })

// matches says that a selector of a stylesheet finds an element of a drawn page.
export const matches = finds

// ownIn tells which rules that find only one element of a page are that one's: those of the page itself, and on a
// component's page those of components.css too. What stands there as a copy of another component is dressed by that one's
// rules as well, which are not its own; and a component that is seen as a variant has only the rules of that variant. A class
// that says one small thing of whatever wears it is nobody's own (utility.js).
export function ownIn(view, el) {
  const home = homeOf(view.file)
  const isAnyones = (sheet, sayer) => !!sayer && isUtility(sheet, sayer)
  if (!home || el === view.el(view.page.body.key)) return (sheet, _, sayer) => !sheet.path && !isAnyones(sheet, sayer)
  const name = el.closest('[data-component]')?.getAttribute('data-component')
  const page = name && view.board.page(fileOf(name, view.board, view.file))
  const theirs = new Set(page ? [...walk(page.body)].flatMap((node) => (node.type === 'element' ? classes(node) : [])) : [])
  const isTheirs = (selector) => !!name && (!classesIn(selector).length || classesIn(selector).some((one) => theirs.has(one)))
  const one = view.guise && componentOf(view.board, view.guise.name)
  const isSeen = (selector) => !one || css.split(selector).every((part) => sameGuise(asks(part, one) ?? NONE, view.guise))
  return (sheet, selector, sayer) => (!sheet.path || (sheet.path === home && !isTheirs(selector))) && isSeen(selector) && !isAnyones(sheet, sayer)
}
const NONE = { attributes: {}, words: [] }

// partOf is the part of an element that a view is about, ::before or ::after, where somebody changes that: null for the element.
export const partOf = (view, key) => (view.part?.keys.includes(key) ? view.part.name : null)
// ofPart is a view of a frame that is about a part of some of its elements: what it says of their style is about that part.
export const ofPart = (view, keys, name) => Object.create(view, { part: { value: { keys, name } } })

// rulesOf lists the rules that hold for an element, the weakest first: {rule, n, sheet, selector, weight,
// count, own}. rule is what has the words: a rule, or a condition within one. count is how many elements of the page a rule is
// for; own says it is this one's alone, in the page's own <style>, or in components.css for a component's page. rank is the turn
// of the layer that it stands in, and layer its name, null for none. The element's style attribute is the last one, when
// it has one: {inline: true}. Where a change goes only so far (view.reach), at says of each width that it leaves alone
// whether the rule holds there too, and above are the rules that win over it only there. Of a view that is about a part of the
// element (ofPart), they are those of that part.
export function rulesOf(view, key) {
  const el = view.el(key)
  const list = []
  if (!el) return list
  const env = envOf(view)
  const others = view.reach?.others.map((width) => ({ ...env, width })) ?? []
  const isOwn = ownIn(view, el)
  const part = partOf(view, key)
  const turns = layersOf(view.sheets, env)
  const meets = (query) => view.meets?.(key, query, part) ?? false
  view.sheets.forEach((sheet, order) => {
    if (![env, ...others].some((one) => isOn(sheet, one))) return
    for (const sayer of sayersOf(sheet.items)) {
      const { item, n, rule, selector, around } = sayer
      const hit = sayer.parts.flatMap((one) => {
        const near = one.drawn === part ? nearIn(el, one.base, around, sheet) : null
        return near === null ? [] : [{ ...one, near }]
      })
      if (!hit.length) continue
      const [here, ...at] = [env, ...others].map((one) => isOn(sheet, one) && isMet(around, one, meets))
      if (!here && !at.includes(true)) continue
      const best = hit.reduce((most, one) => (one.weight > most.weight || (one.weight === most.weight && one.near < most.near) ? one : most))
      const { rank, name: layer } = turns.of(sheet, around)
      const count = countOf(view, sayer, part, sheet)
      list.push({ rule: item, n, sheet, file: view.file, order, selector: rule.selector, weight: best.weight, near: best.near, rank, layer, count, own: count === 1 && isOwn(sheet, selector, sayer), state: stateOf(selector), here, at })
    }
  })
  list.sort(byStrength)
  const now = list.filter(({ here }) => here)
  for (const entry of now) entry.above = list.slice(list.indexOf(entry) + 1).filter(({ here }) => !here)
  const node = view.page.node(key)
  const style = part ? null : value(node, 'style')
  if (style !== null) now.push({ inline: true, rule: css.inline(style), selector: '', count: 1, own: true, rank: Infinity, layer: null, at: others.map(() => true), above: [] })
  return now
}

// countOf is how many elements of a page a rule is for.
function countOf({ root }, { parts, around }, drawn, sheet) {
  const those = parts.filter((one) => one.drawn === drawn)
  if (around.some(({ name }) => name === 'scope')) return [...root.querySelectorAll('*')].filter((el) => those.some((one) => nearIn(el, one.base, around, sheet) !== null)).length
  const known = those.flatMap(({ base }) => {
    try {
      return [...root.querySelectorAll(css.scopedSelector(base))]
    } catch {
      return []
    }
  })
  return those.length > 1 ? new Set(known).size : known.length
}

// isMine says that a word of a rule is an element's own as far as a change goes: no other element has it, nor the page at a
// width that the change leaves alone, unless something else wins there.
export const isMine = (entry, name) => entry.own && !entry.at?.some((holds, i) => holds && !entry.above.some((other) => other.at[i] && sets(other.rule, name)))

export const stateOf = stateIn

// sets is what a rule says of a property: {decl, value}, through a shorthand or not; null when nothing. isPicture tells
// the tokens that are a gradient or a picture from the colours (paints of tokens.js).
export function sets(rule, name, isPicture) {
  const names = [name, ...css.covers(name), ...(/^(--|direction$|unicode-bidi$)/.test(name) ? [] : ['all'])]
  const those = rule.items.filter((item) => item.kind === 'decl' && names.includes(item.name))
  const decl = those.findLast((item) => item.important) ?? those.at(-1)
  if (!decl) return null
  const said = decl.name === name || decl.name === 'all' ? decl.value : css.expand(decl.name, decl.value, isPicture)[name]
  return said === undefined ? null : { decl, value: said }
}

// pageSays gives what a rule says as the page it dresses says it. A stylesheet beside the pages may stand in another
// folder, and counts its addresses from there.
export const pageSays = ({ sheet, file }, text) => (sheet?.path ? inCss(text, leads(sheet.path, file)) : text)

// isOver says that of two words that rules say, {decl, entry}, the first one holds. rules is rulesOf's list.
const isOver = (rules, a, b) => beats({ ...a.entry, i: rules.indexOf(a.entry) }, { ...b.entry, i: rules.indexOf(b.entry) }, !!a.decl.important, !!b.decl.important)

// said is what sets a property of an element, as its page says it: {value, entry, decl}, null when no rule does and it is
// inherited or its first value. rules is rulesOf's list.
export function said(rules, name, isPicture) {
  let best = null
  for (const entry of rules) {
    const has = sets(entry.rule, name, isPicture)
    if (has && (!best || isOver(rules, { ...has, entry }, best))) best = { ...has, entry }
  }
  return best && { ...best, value: pageSays(best.entry, best.value) }
}

// saidOf is what sets a property, or the strongest of those that set a part of it.
export const saidOf = (rules, name) => [name, ...(WHOLES[name] ?? [])].map((one) => said(rules, one)).reduce((most, one) => (one && (!most || isOver(rules, one, most)) ? one : most), null)

// hides says that what sets a property of an element now, as said has it, wins over what another of its rules would say in the
// same way.
export const hides = (rules, now, entry) => !!now && now.entry !== entry && !isOver(rules, { entry, decl: now.decl }, now)

// strong says a value so that it holds past what says the same now (saidOf): where that is important, it is too.
export const strong = (now, value) => (value !== null && now?.decl.important && !/!\s*important$/i.test(value) ? `${value} !important` : value)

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
function put(text, rule, name, value, isPicture, isExact = false) {
  const decls = rule.items.filter((item) => item.kind === 'decl')
  // Words that win over others by being important go on doing so, unless somebody writes the rule itself.
  const had = css.declOf(rule, name) ?? decls.findLast((item) => css.covers(name).includes(item.name))
  const to = isExact ? value : strong(had && { decl: had }, value)
  // What a shorthand sets needs no word of its own.
  const within = decls.filter((item) => item.name !== name && (css.covers(item.name).includes(name) || item.name === `${name}-block` || item.name === `${name}-inline`))
  const edits = within.flatMap((item) => css.dropDecl(text, rule, item.name))
  const covers = decls.filter((item) => css.covers(name).includes(item.name))
  if (to === null) return [...edits, ...css.dropDecl(text, rule, name), ...covers.flatMap((item) => leave(text, rule, item, name, isPicture))]
  if (css.declOf(rule, name)) return [...edits, ...css.setDecl(text, rule, name, to)]
  const cover = covers.at(-1)
  // The same side by the way of the text, margin-block-start.
  if (cover && Object.keys(css.expand(cover.name, cover.value)).join() === name) return css.setDecl(text, rule, cover.name, to)
  const important = !!cover?.important
  const plain = to.replace(/\s*!\s*important$/i, '')
  // One side alone that is important says so by itself.
  if (plain !== to && !important) return [...edits, ...css.setDecl(text, rule, name, to)]
  if (cover && BOX.test(cover.name)) return css.setDecl(text, rule, cover.name, css.merge(cover.name, cover.value, { [name]: plain }), { important })
  if (cover?.name === 'background') {
    const whole = css.merge(cover.name, cover.value, { [name]: plain }, isPicture)
    if (whole) return css.setDecl(text, rule, cover.name, whole, { important })
  }
  const edge = EDGE.exec(cover?.name ?? '') ?? (/^border-(width|style|color)$/.test(name) ? EDGE.exec(css.declOf(rule, 'border')?.name ?? '') : null)
  const part = /^border(-\w+)?-(width|style|color)$/.exec(name)
  if (edge && part && (part[1] ?? '') === (edge[1] ?? '')) {
    const all = css.expand(edge[0], css.declOf(rule, edge[0]).value)
    const side = edge[1] ?? '-top'
    const parts = Object.fromEntries(['width', 'style', 'color'].map((p) => [p, p === part[2] ? plain : all[`border${side}-${p}`]]))
    return css.setDecl(text, rule, edge[0], `${parts.width} ${parts.style} ${parts.color}`, { important: !!css.declOf(rule, edge[0]).important })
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
  const isIt = (one) => !!one && placeOf(one) === place
  const all = numbered(css.parse(text).items)
  return isIt(all[n]) ? all[n] : all.filter(isIt)[numbered(sheet.items).filter(isIt).indexOf(rule)]
}

// inRule writes a value that a page says into a rule, which may stand in another file. isExact says that the words are all that
// it is to say, as somebody writes them: else what was important stays so.
export function inRule(draft, view, entry, name, to, isExact = false) {
  const { path, node } = entry.sheet
  const sheet = draft.sheet(path ?? view.file, node)
  const rule = ruleIn(sheet.text, entry)
  const says = path && to !== null ? inCss(to, leads(view.file, path)) : to
  if (rule) sheet.edit(put(sheet.text, rule, name, says, pictured(draft), isExact))
}

// onElement writes in the element's own style attribute; the attribute goes when nothing is left in it.
export function onElement(draft, file, key, values, isExact = false) {
  for (const [name, to] of Object.entries(values)) {
    const page = draft.page(file)
    const node = page.node(key)
    const text = value(node, 'style') ?? ''
    const edits = put(text, css.inline(text), name, to, pictured(draft), isExact)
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
// page the draft started from. On a frame whose changes go only so far (view.reach) it is said in a condition (within.js). isExact
// says that values are all that a rule is to say, as somebody writes them.
export function setStyle(draft, view, key, values, to = null, rules = rulesOf(view, key), isExact = false) {
  if (partOf(view, key)) return setPart(draft, view, key, together(values), to, rules, isExact)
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
      place = now?.entry.own ? (now.entry.inline ? 'element' : now.entry) : own && !hides(rules, now, own) ? own : 'element'
    }
    // Where a component stands in its page is no matter of its copies.
    if (!to && !now?.entry.own && PLACE.test(name) && isMade(view, key)) place = 'element'
    // Nothing of its own to take away.
    if (next === null && !to && !now?.entry.own) continue
    const isNew = place === 'element' && !to && next !== null && !now?.entry.inline
    const says = place === now?.entry || isExact ? next : strong(place === 'element' || !to ? now : null, next)
    if (isNew && takesRule(view, key, name)) fresh[name] = { to: next, now }
    // On its tag it would win over what a rule says of it at another width.
    else if (isNew && elsewhere(view, key).some(({ rule }) => sets(rule, name))) lasting[name] = says
    else if (place === 'element') onElement(draft, view.file, key, { [name]: says }, isExact)
    else inRule(draft, view, place, name, says, isExact)
  }
  if (Object.keys(fresh).length) firstRule(draft, view, key, fresh)
  if (Object.keys(lasting).length) forEverySize(draft, view, key, lasting, rules)
  return undefined
}

// setPart writes what a part of an element looks like, ::before or ::after, which no tag can say: in the rule that says it now
// where that is this element's alone, else in one of its own. One that shows nothing yet gets an empty text, or it would go on
// showing nothing, whatever is said of it.
function setPart(draft, view, key, values, to, rules, isExact) {
  if (to && to !== 'element') return Object.entries(values).forEach(([name, next]) => inRule(draft, view, to, name, next, isExact))
  const reach = view.reach && !view.reach.wide ? view.reach : null
  const isIts = (entry) => entry.own && !entry.state && (!reach || (entry.at.length > 0 && !entry.at.includes(true)))
  const own = rules.findLast(isIts)
  const fresh = {}
  for (const [name, next] of Object.entries(values)) {
    const now = saidOf(rules, name)
    const place = now && isMine(now.entry, name) ? now.entry : own && !hides(rules, now, own) ? own : null
    if (place) inRule(draft, view, place, name, place === now?.entry ? next : strong(now, next))
    else if (next !== null) fresh[name] = next
  }
  if (!Object.keys(fresh).length) return undefined
  const isBare = /^::(before|after)$/.test(partOf(view, key)) && !('content' in values) && !said(rules, 'content')
  return void ownRule(draft, view, key, { ...(isBare && { content: '""' }), ...fresh }, { rules })
}

// setState writes what an element looks like in a state, such as under the pointer: in the rule for it that is this element's
// alone, unless something else wins over that, and else in one of its own.
export function setState(draft, view, key, values, state, { name = null, rules = rulesOf(view, key) } = {}) {
  const own = rules.findLast((entry) => entry.own && entry.state === state)
  const isHidden = (one) => {
    const now = saidOf(rules, one)
    return !own || hides(rules, now, own)
  }
  const fresh = Object.entries(values).filter(([one, to]) => to !== null && isHidden(one))
  const there = Object.entries(values).filter(([one]) => own && !fresh.some(([other]) => other === one))
  if (there.length) setStyle(draft, view, key, Object.fromEntries(there), own, rules)
  if (fresh.length) ownRule(draft, view, key, Object.fromEntries(fresh), { name, state, rules })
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
  if (view.guise) return void ownRule(draft, view, key, Object.fromEntries(Object.entries(fresh).map(([name, { to }]) => [name, to])))
  // A rule in no layer wins over any that is in one, but for what is important there.
  const isWeak = ({ now }) => !now || (now.entry.layer === null ? now.entry.weight <= css.weight('.a') : !now.decl.important)
  const says = (wins) => Object.fromEntries(Object.entries(fresh).filter(([, one]) => isWeak(one) === wins).map(([name, { to, now }]) => [name, strong(now, to)]))
  const [rule, words] = [says(true), says(false)]
  if (Object.keys(rule).length) ownRule(draft, view, key, rule)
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
    else addRule(draft, view.file, `${classText(marked(draft, one.name))}${partIn(draft, one.name, key)}`, { [name]: said })
  }
  return rules.filter((entry) => !entry.inline)
}

// partIn finds an element of a component within it: by a class or a tag that it alone has there, or by a class it gets.
function partIn(draft, name, key) {
  const { file, node: root } = componentOf(draft, name)
  const node = draft.page(file).node(key)
  if (key === root.key) return ''
  const all = [...walk(root)].filter((one) => one.type === 'element' && one !== root)
  const own = classes(node).find((name) => isPlainName(name) && all.filter((other) => classes(other).includes(name)).length === 1)
  if (own) return ` .${own}`
  return all.filter((other) => other.tag === node.tag).length === 1 ? ` ${node.tag}` : ` ${classText(nameOwn(draft, file, key, nameFor(null, classes(node)) ?? node.tag))}`
}

// dressVariant writes what an element of a component looks like in one of its variants, in the words of components.css: key is
// the element in the component's page, null for the component itself. With no values, the variant is there and says nothing.
export function dressVariant(draft, name, guise, key, values, { state = '', wraps = [] } = {}) {
  const file = fileOf(name, draft)
  const home = homeOf(file)
  linkOurs(draft, file)
  const mark = marked(draft, name)
  const selector = `${classText(mark)}${asked(guise)}${key === null ? '' : partIn(draft, name, key)}${state}`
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
// wrapsOf are the at-rules that a rule stands in, outermost first.
export function wrapsOf(rule) {
  const wraps = []
  for (let up = rule.parent; up; up = up.parent) if (up.kind === 'at') wraps.unshift(wrapOf(up))
  return wraps
}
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
      if (item.kind === 'at' && item.items && /^(media|supports|container|layer|scope)$/.test(item.name)) {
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
  // A page that a draft took away says nothing.
  if (text && path.endsWith('.html')) for (const node of walk(draft.page(path).root)) if (node.type === 'element') for (const name of classes(node)) names.add(name)
  if (/\.(html|css)$/.test(path)) for (const name of classWords(text)) names.add(name)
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
  const word = isPlainName(name) ? name : slug(name, 24) || node.tag
  const own = unique(classNamed(nameIn(file) ? `${nameIn(file)}-${word}` : word, node.tag), (one) => taken.has(one))
  setClasses(draft, file, key, [...classes(node), own])
  return own
}

// ownRule gives an element a class of its own, named for it, with a rule in its page: values is what the
// rule says at first, state the state it is for. A component goes by the class that its rules have already, and a view of a part
// of the element has the rule be for that. What says the same of it in that state now does not hide it, be it stronger, important
// or on the tag. It answers the rule's selector.
export function ownRule(draft, view, key, values, { name = null, state = null, rules = rulesOf(view, key) } = {}) {
  const part = partOf(view, key)
  const passing = `${state ? `:${state === 'focus' ? 'focus-visible' : state}` : ''}${part ?? ''}`
  if (view.guise) {
    const lead = leads(view.file, homeOf(view.file))
    return dressVariant(draft, view.guise.name, view.guise, isMade(view, key) ? null : key, Object.fromEntries(Object.entries(values).map(([one, to]) => [one, inCss(to, lead)])), { state: passing })
  }
  const isPlain = ({ sheet, selector }) => (sheet.path ? /^[^,:&]+$/ : /^\.(?:[\w-]|\\.)+$/).test(selector)
  const unlike = (part ? rulesOf(Object.create(view, { part: { value: null } }), key) : rules).findLast((entry) => entry.own && !entry.inline && !entry.state && isPlain(entry))
  const node = view.page.node(key)
  // For a state or a part of it, a class that only this one wears and that has a rule for another one of them.
  const isOwn = passing && !unlike ? ownIn(view, view.el(key)) : null
  const its = isOwn && classes(node).find((one) => catalogue(view).get(one)?.says.some(({ sheet, sayer }) => isOwn(sheet, sayer.selector, sayer)) && view.root.querySelectorAll(classText(one)).length === 1)
  const base = unlike?.selector ?? classText(isMade(view, key) ? marked(draft, nameIn(view.file)) : its || nameOwn(draft, view.file, key, wordFor(view, classes(node), node.tag, name ?? nameFor(view, classes(node)) ?? node.tag)))
  // The tag would win over it in any state: what it says of that goes to a rule for the element as it is.
  const inline = state && rules.find((entry) => entry.inline)
  const onTag = inline ? Object.keys(values).filter((one) => sets(inline.rule, one)) : []
  const lead = (onTag.length && offTag(draft, view, key, onTag, rules)) || base
  const wraps = view.reach && !view.reach.wide ? [`@media ${view.reach.query}`] : []
  let selector = `${lead}${passing}`
  for (const { layer, says } of tiers(values, rules)) {
    const against = rules.filter((entry) => !entry.inline && Object.keys(says).some((one) => sets(entry.rule, one)))
    selector = `${heavier(view, key, lead, passing, against, layer)}${passing}`
    addRule(draft, view.file, selector, says, null, [...wraps, ...(layer ? [`@layer ${layer}`] : [])])
  }
  return selector
}
