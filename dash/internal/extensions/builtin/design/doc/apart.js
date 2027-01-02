// apart.js: the look of a component under other names. A copy that is detached takes it to its own page, so that nothing the
// component says later reaches it, and a component that is duplicated has one that goes its own way from there.
import { inCss, leads } from './addresses.js'
import { isDressing, pageBeside } from './beside.js'
import { slug, unique } from './board.js'
import { moveContract } from './contract.js'
import * as css from './css.js'
import { asWords, find, isMotion, moves, rulesIn, written } from './dress.js'
import { asks, isPlain, isWorn } from './guise.js'
import { componentOf, copyIn, homeOf, nameIn } from './home.js'
import { sheetsFor } from './links.js'
import { classes, elements, find as findNode, Page, setAttr, setInner, value, walk } from './markup.js'
import { inMode, rootWords } from './modes.js'
import { classesIn, classNamed, lasting, renamed } from './selector.js'
import { slotsOf, SLOT } from './slots.js'
import { addBlock, addRule, classNames, selectorOf, wrapsOf } from './style.js'
import { tokensOf } from './tokens.js'

const isElement = (node) => node.type === 'element'

// wearsOf are the elements of a component, or of a copy of one, with the classes that are its own: {node, names}. A copy that
// stands in it goes by those of its component, and what somebody put into a slot is none of its.
function wearsOf(from, root) {
  const slots = new Set(slotsOf(root).values())
  const own = value(root, 'data-component')
  const list = []
  const look = (node) => {
    const copy = node === root ? null : copyIn(node)
    const name = copy && copy !== root ? value(copy, 'data-component') : null
    const inner = name !== null && name !== own ? componentOf(from, name) : null
    const theirs = new Set(inner ? [...walk(inner.node)].filter(isElement).flatMap(classes) : [])
    list.push({ node, names: classes(node).filter((one) => !theirs.has(one)) })
    if (node.tag !== 'svg' && !slots.has(node)) elements(node).forEach(look)
  }
  look(root)
  return list
}

// ---- a copy that follows no more

// ahead puts rules before all others of a page's own, as those of components.css come before them: {selector, decls, wraps}.
function ahead(draft, file, rules) {
  const own = [...walk(draft.page(file).root)].find((node) => isElement(node) && node.tag === 'style' && !node.svg)
  const sheet = own && draft.sheet(file, own)
  const first = own && css.parse(sheet.text).items.find((item) => !(item.kind === 'at' && !item.items && /^(import|charset|layer)$/.test(item.name)))
  if (!first || nameIn(file)) {
    for (const { selector, decls, wraps } of rules) addRule(draft, file, selector, decls, null, wraps, { inTurn: true })
    return
  }
  const [indent, step] = [css.indentAt(sheet.text, first.start), css.step(sheet.text)]
  const said = rules.map(({ selector, decls, wraps }) => wraps.reduceRight((inner, wrap) => `${wrap} {\n${inner.replace(/^(?=.)/gm, step)}\n}`, css.ruleText(selector, decls, step)))
  sheet.edit([{ start: first.start, end: first.start, text: said.map((text) => `${text.replace(/^(?=.)/gm, indent).slice(indent.length)}\n${indent}`).join('') }])
}

// detachAll has copies on a page follow their component no more. They look as they did, by rules of the page itself under names
// that nothing else goes by; what stands in their slots stays as it is, and copies of others in them go on to follow those.
export function detachAll(draft, file, keys) {
  const kinds = Map.groupBy(keys.filter((key) => draft.page(file).node(key)), (key) => value(draft.page(file).node(key), 'data-component'))
  for (const [name, some] of kinds) if (name !== null) detachOf(draft, file, name, some)
}

function detachOf(draft, file, name, keys) {
  const page = draft.page(file)
  const one = componentOf(draft, name, file)
  const roots = keys.map((key) => page.node(key))
  const worn = roots.flatMap((root) => wearsOf(draft, root))
  const doc = new DOMParser().parseFromString(css.apply(page.text, worn.flatMap(({ node }, i) => setAttr(page.text, node, 'data-n', String(i)))), 'text/html')
  const sheets = sheetsFor(draft, file)
  const theirs = sheets.filter(({ path }) => isDressing(path))
  const elsewhere = new Set(sheets.filter(({ path }) => !isDressing(path)).flatMap(({ items }) => [...css.walk(items)].flatMap((rule) => (rule.kind === 'rule' ? classesIn(rule.selector) : []))))
  const said = new Set([...theirs.flatMap(({ items }) => [...css.walk(items)].flatMap((rule) => (rule.kind === 'rule' ? classesIn(rule.selector) : []))), ...(one ? wearsOf(draft, one.node).flatMap(({ names }) => names) : [])])
  const words = new Set(worn.flatMap(({ names }) => names).filter((word) => said.has(word)))
  const byName = new RegExp(`\\[\\s*data-component\\s*=\\s*["']?${name}["']?\\s*\\]`, 'g')
  const modes = rootWords(tokensOf(draft.board))
  const isNaming = (text) => classesIn(text).some((word) => words.has(word)) || text.search(byName) >= 0
  // What a rule of theirs finds of them at some time, but for the variants that they are not.
  const isHere = (text) => {
    if (!isNaming(text)) return false
    const guise = one && asks(text, one)
    if (guise && !isPlain(guise) && !roots.some((root) => isWorn(root, guise))) return false
    return [text, inMode(text, modes)?.text].some((one) => one && find(doc, lasting(one).text).some((el) => el.hasAttribute('data-n')))
  }
  const rules = rulesIn(theirs, file).map((rule) => ({ ...rule, parts: css.split(rule.selector).filter(isHere) })).filter(({ parts }) => parts.length)
  const needed = new Set(rules.flatMap(({ parts }) => parts.flatMap(classesIn)))
  const isNamed = rules.some(({ parts }) => parts.some((part) => part.search(byName) >= 0))
  const used = classNames(draft)
  const calls = new Map()
  const call = (word, tag) => {
    const base = classNamed(word.replace(/-\d+$/, '') || word, tag)
    calls.set(word, unique(`${base}-own`, (id) => used.has(id)))
    used.add(calls.get(word))
  }
  for (const { node, names } of worn) for (const word of names) if (words.has(word) && needed.has(word) && !calls.has(word)) call(word, node.tag)
  const mark = isNamed ? unique(classNamed(`${name}-own`, roots[0].tag), (id) => used.has(id)) : null
  const asOwn = (part) => renamed(part, calls).replace(byName, `.${mark}`)

  // Its movements go by names of the page, too.
  const motions = theirs.flatMap(({ path, text, items }) => [...css.walk(items)].filter(isMotion).map((item) => ({ name: item.prelude, text: inCss(css.moved(text, item), leads(path, file)) })))
  const acts = new Map()
  for (const { decls } of rules) for (const decl of decls.filter(moves)) for (const { name: act } of motions) if (decl.value.split(/[\s,]+/).includes(act)) acts.set(act, `${act}-own`)
  const asSaid = (decls) => Object.fromEntries(decls.map((decl) => [decl.name, moves(decl) ? written(decl).replace(/[^\s,]+/g, (word) => acts.get(word) ?? word) : written(decl)]))

  draft.edit(file, worn.flatMap(({ node, names }) => {
    const isRoot = roots.includes(node)
    const list = classes(node).flatMap((word) => (!names.includes(word) || !words.has(word) ? [word] : [...(elsewhere.has(word) ? [word] : []), ...(calls.has(word) ? [calls.get(word)] : [])]))
    const next = [...new Set([...list, ...(isRoot && mark ? [mark] : [])])].join(' ') || null
    return [
      ...(next === classes(node).join(' ') ? [] : setAttr(page.text, node, 'class', next)),
      ...(isRoot ? setAttr(page.text, node, 'data-component', null) : []),
    ]
  }))
  for (const key of keys) dropSlots(draft, file, key)
  ahead(draft, file, rules.map(({ parts, decls, wraps }) => ({ selector: [...new Set(parts.map(asOwn))].join(', '), decls: asSaid(decls), wraps })))
  for (const [act, own] of acts) addBlock(draft, file, () => motions.find((one) => one.name === act).text.replace(act, own), null, [])
}

// dropSlots has an element that is no copy any more have no slots.
export function dropSlots(draft, file, key) {
  for (;;) {
    const page = draft.page(file)
    const [slot] = slotsOf(page.node(key)).values()
    if (!slot) return
    draft.edit(file, setAttr(page.text, slot, SLOT, null))
  }
}

// ---- a component once more

// duplicateComponent makes another component that is as one is now, with its variants, and answers its name.
export function duplicateComponent(draft, name, title) {
  const one = componentOf(draft, name)
  if (!one) throw new Error(`There is no component ${name} on the board`)
  const to = unique(slug(title, 40) || name, (taken) => draft.has(pageBeside(one.file, taken)) || !!componentOf(draft, taken))
  const sheet = homeOf(one.file)
  const { items } = css.parse(draft.text(sheet) ?? '')
  const rules = [...css.walk(items)].filter((item) => item.kind === 'rule')
  const said = new Set(rules.flatMap((rule) => classesIn(selectorOf(rule))))
  const used = classNames(draft)
  const calls = new Map()
  for (const { node, names } of wearsOf(draft, one.node)) {
    for (const word of names.filter((it) => said.has(it) && !calls.has(it))) {
      const id = unique(classNamed(word === name ? to : word.startsWith(`${name}-`) ? `${to}${word.slice(name.length)}` : `${to}-${word}`, node.tag), (taken) => used.has(taken))
      used.add(id)
      calls.set(word, id)
    }
  }
  const page = Page.of(one.page.text)
  const head = findNode(page.root, (node) => node.tag === 'title')
  const edits = [...walk(page.body)].filter((node) => isElement(node) && classes(node).some((word) => calls.has(word))).flatMap((node) => setAttr(page.text, node, 'class', classes(node).map((word) => calls.get(word) ?? word).join(' ')))
  draft.write(pageBeside(one.file, to), page.edit([...edits, ...(head && page.text.slice(head.open, head.close).trim() === name ? setInner(page.text, head, to) : [])]).text)
  const byName = (part) => part.replace(/(\[\s*data-component\s*=\s*["']?)([^"'\]\s]+)(["']?\s*\])/g, (whole, before, it, after) => (it === name ? `${before}${to}${after}` : whole))
  for (const rule of rules) {
    const parts = css.split(selectorOf(rule)).filter((part) => classesIn(part).some((word) => calls.has(word)) || byName(part) !== part)
    const decls = rule.items.filter((item) => item.kind === 'decl')
    if (!parts.length || (rule.items.length && !decls.length)) continue
    addRule(draft, one.file, parts.map((part) => byName(renamed(part, calls))).join(', '), asWords(decls), sheet, wrapsOf(rule), { inTurn: true })
  }
  moveContract(draft, one.file, pageBeside(one.file, to), true)
  return to
}
