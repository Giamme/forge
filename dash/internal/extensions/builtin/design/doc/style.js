// style.js: what a page's stylesheets say of one of its elements, and where a change of its style is
// written: in the rule that is this element's alone, in the rule a person picked, or on the element itself.
// It asks a drawn frame (view/frame.js) which rules hold.
import * as css from './css.js'
import { classes, elements, insert, setAttr, unit, value, walk } from './markup.js'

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

const matches = (el, selector) => {
  try {
    return el.matches(css.scopedSelector(selector))
  } catch {
    return false // a selector this browser does not know, or one of a pseudo-element
  }
}

// rulesOf lists the rules that hold for an element, the weakest first: {rule, n, sheet, selector, weight,
// count, own}. count is how many elements of the page a rule is for; own says it is this one's alone, in the
// page's own <style>. The element's style attribute is the last one, when it has one: {inline: true}.
export function rulesOf(view, key) {
  const el = view.el(key)
  const list = []
  if (!el) return list
  const env = { width: view.width, height: view.height, scheme: view.scheme }
  view.sheets.forEach((sheet, order) => {
    if (!css.media(sheet.media, env)) return
    let n = -1
    for (const rule of css.walk(sheet.items)) {
      if (rule.kind === 'decl') continue
      n++
      if (rule.kind !== 'rule') continue
      const selector = selectorOf(rule)
      const hit = css.split(selector).filter((part) => matches(el, part))
      if (!hit.length || !holds(rule, env)) continue
      const count = view.root.querySelectorAll(css.scopedSelector(selector)).length
      list.push({ rule, n, sheet, order, selector: rule.selector, weight: Math.max(...hit.map(css.weight)), layer: layered(rule) ? 0 : 1, count, own: count === 1 && !sheet.path, state: stateOf(rule.selector) })
    }
  })
  list.sort((a, b) => a.layer - b.layer || a.weight - b.weight || a.order - b.order || a.n - b.n)
  const node = view.page.node(key)
  const style = value(node, 'style')
  if (style !== null) list.push({ inline: true, rule: css.inline(style), selector: '', count: 1, own: true })
  return list
}

export const stateOf = (selector) => /:(hover|active|focus-visible|focus)\b/.exec(selector)?.[1].replace('focus-visible', 'focus') ?? null

// sets is what a rule says of a property: {decl, value}, through a shorthand or not; null when nothing.
export function sets(rule, name) {
  const names = [name, ...css.covers(name)]
  const decl = rule.items.findLast((item) => item.kind === 'decl' && names.includes(item.name))
  if (!decl) return null
  const said = decl.name === name ? decl.value : css.expand(decl.name, decl.value)[name]
  return said === undefined ? null : { decl, value: said }
}

// said is what sets a property of an element: {value, entry, decl}, null when no rule does and it is
// inherited or its first value. rules is rulesOf's list.
export function said(rules, name) {
  let best = null
  for (const entry of rules) {
    const has = sets(entry.rule, name)
    if (has && (!best?.decl.important || has.decl.important)) best = { ...has, entry }
  }
  return best
}

// ---- writing

const BOX = /^(padding|margin|inset|border-radius|gap|border-(width|style|color)|(padding|margin)-(block|inline)|overflow)$/
const EDGE = /^border(-top|-right|-bottom|-left)?$/

// put says how a rule, or a style attribute read as one, comes to say something else of a property.
function put(text, rule, name, to) {
  // What a shorthand sets needs no word of its own.
  const within = rule.items.filter((item) => item.kind === 'decl' && item.name !== name && css.covers(item.name).includes(name))
  const edits = within.flatMap((item) => css.dropDecl(text, rule, item.name))
  if (to === null) return [...edits, ...css.dropDecl(text, rule, name)]
  if (css.declOf(rule, name)) return [...edits, ...css.setDecl(text, rule, name, to)]
  const cover = rule.items.findLast((item) => item.kind === 'decl' && css.covers(name).includes(item.name))
  if (cover && BOX.test(cover.name)) return css.setDecl(text, rule, cover.name, css.merge(cover.name, cover.value, { [name]: to }))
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

// ruleAt is a rule of a sheet, or an at-rule, by its number.
export const ruleAt = (text, n) => [...css.walk(css.parse(text).items)].filter((item) => item.kind !== 'decl')[n]

function inRule(draft, view, entry, name, to) {
  const sheet = draft.sheet(entry.sheet.path ?? view.file, entry.sheet.node)
  const rule = ruleAt(sheet.text, entry.n)
  if (rule) sheet.edit(put(sheet.text, rule, name, to))
}

// onElement writes in the element's own style attribute; the attribute goes when nothing is left in it.
export function onElement(draft, file, key, values) {
  for (const [name, to] of Object.entries(values)) {
    const page = draft.page(file)
    const node = page.node(key)
    const text = value(node, 'style') ?? ''
    const edits = put(text, css.inline(text), name, to)
    if (!edits.length) continue
    let next = text
    for (const edit of [...edits].sort((a, b) => b.start - a.start)) next = next.slice(0, edit.start) + edit.text + next.slice(edit.end)
    next = next.trim()
    draft.edit(file, setAttr(page.text, node, 'style', next || null))
  }
}

// setStyle writes properties of an element: values is {name: value}, null for one to take away. to says
// where: 'element' for the element itself, one of rulesOf's entries for that rule, and nothing for the place
// each belongs to: where it is said now when that is this element's alone, else a rule that is, else the
// element itself. rules are those of the element in the page the draft started from.
export function setStyle(draft, view, key, values, to = null, rules = rulesOf(view, key)) {
  const inline = rules.find((entry) => entry.inline)
  const own = rules.findLast((entry) => entry.own && !entry.inline && !entry.state)
  for (const [name, next] of Object.entries(values)) {
    const now = said(rules, name)
    let place = to
    if (to && to !== 'element') {
      // The rule is what the person changes: a word of the element's own would hide it.
      if (inline && sets(inline.rule, name)) onElement(draft, view.file, key, { [name]: null })
    } else if (!to) {
      const stronger = now && own && rules.indexOf(now.entry) > rules.indexOf(own)
      place = now?.entry.own ? (now.entry.inline ? 'element' : now.entry) : own && !stronger ? own : 'element'
    }
    // Nothing of its own to take away.
    if (next === null && !to && !now?.entry.own) continue
    if (place === 'element') onElement(draft, view.file, key, { [name]: next })
    else inRule(draft, view, place, name, next)
  }
}

// ---- rules and classes of a page's own

// styleOf is the <style> of a page that takes new rules: its last one. It makes one when there is none.
function styleOf(draft, file) {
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
export const addRule = (draft, file, selector, decls, path = null, wraps = []) => addBlock(draft, file, (step) => css.ruleText(selector, decls, step), path, wraps)

export const wrapOf = (item) => `@${item.name} ${item.prelude}`.trim()
const plain = (text) => text.replace(/\s+/g, ' ').trim()

// addBlock puts a rule at the end of a stylesheet: block writes it from the left margin, with step for a level
// of indentation. The last at-rule there takes it when it says the same condition; one further up does not, as
// the rules behind that one would then win.
export function addBlock(draft, file, block, path, wraps) {
  if (path && draft.text(path) === null) draft.write(path, '')
  const node = path ? null : styleOf(draft, file)
  const sheet = draft.sheet(path ?? file, node)
  const step = node ? unit(draft.page(file).text) : css.step(sheet.text)
  const left = [...wraps]
  let within = css.parse(sheet.text)
  for (let last = within.items.at(-1); left.length && last?.kind === 'at' && last.items && plain(wrapOf(last)) === plain(left[0]); last = within.items.at(-1)) {
    within = last
    left.shift()
  }
  const text = left.reduceRight((inner, wrap) => `${wrap} {\n${inner.replace(/^(?=.)/gm, step)}\n}`, block(step))
  if (!node || within.items.length || within.kind === 'at') return sheet.edit(css.addBlock(sheet.text, text, { within: within.kind === 'at' ? within : null }))
  // The first of a page's own <style>: as deep as the tag is, and one more.
  const outer = css.indentAt(draft.page(file).text, node.start)
  return sheet.edit([{ start: 0, end: sheet.text.length, text: `\n${text.replace(/^(?=.)/gm, outer + step)}\n${outer}` }])
}

// addCss brings the text of a stylesheet into a page's own <style>, or into a stylesheet of the board (path): a
// rule that is there under the same conditions takes the new values, and what is new goes to the end.
export function addCss(draft, file, text, path = null) {
  const sheets = () => {
    if (path) return [draft.sheet(path)]
    return [...walk(draft.page(file).root)].filter((n) => n.type === 'element' && n.tag === 'style' && !n.svg).map((node) => draft.sheet(file, node))
  }
  // there is what says the same place already: the last one, which wins.
  const there = (place) =>
    sheets()
      .map((sheet) => ({ sheet, item: [...css.walk(css.parse(sheet.text).items)].findLast((item) => item.kind !== 'decl' && placeOf(item) === place) }))
      .findLast((found) => found.item)
  const bring = (items, wraps) => {
    for (const item of items) {
      if (item.kind === 'decl') continue
      if (item.kind === 'at' && item.items && /^(media|supports|container|layer)$/.test(item.name)) {
        bring(item.items, [...wraps, wrapOf(item)])
        continue
      }
      const has = there(placeOf(item))
      if (!has) addBlock(draft, file, () => css.moved(text, item), path, wraps)
      else if (item.kind === 'rule' && item.items.every((one) => one.kind === 'decl')) {
        for (const { name, value: to, important } of item.items) {
          const now = there(placeOf(item))
          now.sheet.edit(css.setDecl(now.sheet.text, now.item, name, to, { important }))
        }
      } else has.sheet.edit([{ start: has.item.start, end: has.item.end, text: css.moved(text, item, css.indentAt(has.sheet.text, has.item.start)) }])
    }
  }
  bring(css.parse(text).items, [])
}

// placeOf says where in a stylesheet something stands: its selector or condition, and those around it.
function placeOf(item) {
  const names = []
  for (let up = item; up; up = up.parent) names.unshift(up.kind === 'at' ? wrapOf(up) : up.selector)
  return plain(names.join(' { '))
}

// classNames are the class names a board's files use.
export function classNames(draft) {
  const names = new Set()
  for (const path of draft.board.texts.keys()) {
    const text = draft.text(path) ?? ''
    if (path.endsWith('.html')) for (const node of walk(draft.page(path).root)) if (node.type === 'element') for (const name of classes(node)) names.add(name)
    if (/\.(html|css)$/.test(path)) for (const [, name] of text.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(name)
  }
  return names
}

export function setClasses(draft, file, key, list) {
  const page = draft.page(file)
  draft.edit(file, setAttr(page.text, page.node(key), 'class', list.length ? list.join(' ') : null))
}

// ownRule gives an element a class of its own, named for it, with a rule in its page: values is what the
// rule says at first, state the state it is for. It answers the rule's selector.
export function ownRule(draft, view, key, values, { name, state = null } = {}) {
  const page = draft.page(view.file)
  const node = page.node(key)
  const unlike = rulesOf(view, key).findLast((entry) => entry.own && !entry.inline && !entry.state && /^\.[\w-]+$/.test(entry.selector))
  let selector = unlike?.selector
  if (!selector) {
    const taken = classNames(draft)
    let own = name
    for (let n = 2; taken.has(own); n++) own = `${name}-${n}`
    setClasses(draft, view.file, key, [...classes(node), own])
    selector = `.${own}`
  }
  const full = state ? `${selector}:${state === 'focus' ? 'focus-visible' : state}` : selector
  addRule(draft, view.file, full, values)
  return full
}
