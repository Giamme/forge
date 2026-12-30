// ready.js: a component that is of no element of a page: an empty box to begin with, or one of the ready parts (view/parts.js),
// whose HTML says on its tags how it looks. As a component it says that in rules, each by a class of its own.
import { slug, unique } from './board.js'
import { sheetFor } from './beside.js'
import { componentsOf, fits, markupOf } from './components.js'
import * as css from './css.js'
import { written } from './dress.js'
import { insertHtml } from './edit.js'
import { calledGuise, guiseOf } from './guise.js'
import { componentOf, fileOf } from './home.js'
import { linkSheet } from './links.js'
import { pageOf } from './making.js'
import { classes, elements, isText, Page, setAttr, setInner, value, walk } from './markup.js'
import { classNamed } from './selector.js'
import { addRule, classNames, dressVariant } from './style.js'
import { guisesOf, wear } from './variants.js'

// A ready part is for the whole project: where the board uses the design system, it goes there.
const SYSTEM = '../../system/'
const isElement = (node) => node.type === 'element'
const saysOf = (node) => Object.fromEntries(css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl').map((decl) => [decl.name, written(decl)]))

// begin writes a component whose HTML says on its tags how it looks. calls is what its elements are called, by their tags, says
// what the component says otherwise, and more what it does in some state: [[':hover', {...}]].
function begin(draft, name, { html, calls = {}, says = {}, more = [] }, { isShared = false } = {}) {
  const file = `${isShared ? SYSTEM : ''}${fileOf(name)}`
  const sheet = sheetFor(file)
  const used = classNames(draft)
  const fresh = (base, tag) => {
    const id = unique(classNamed(base, tag), (one) => used.has(one))
    used.add(id)
    return id
  }
  const page = Page.of(html)
  const [root] = elements(page.root)
  const rules = new Map() // what is said of an element -> the class that says it
  const edits = [...walk(root)].filter(isElement).flatMap((node) => {
    const look = node === root ? { ...saysOf(node), ...says } : saysOf(node)
    if (!Object.keys(look).length) return []
    const base = node === root ? name : `${name}-${calls[node.tag] ?? node.tag}`
    const what = JSON.stringify([base, look])
    if (!rules.has(what)) rules.set(what, { id: fresh(base, node.tag), look })
    return [...setAttr(page.text, node, 'class', [...classes(node), rules.get(what).id].join(' ')), ...setAttr(page.text, node, 'style', null)]
  })
  draft.write(file, pageOf(name, [], css.apply(page.text, edits)))
  if (draft.text(sheet) === null) draft.write(sheet, '')
  const tokens = isShared ? `${SYSTEM}tokens.css` : draft.board.tokensPath
  for (const path of [tokens, sheet]) if (path && draft.text(path) !== null) linkSheet(draft, file, path)
  for (const { id, look } of rules.values()) addRule(draft, file, `.${id}`, look, sheet)
  const [{ id: mark }] = rules.values()
  for (const [state, look] of more) addRule(draft, file, state.includes('&') ? state.replaceAll('&', `.${mark}`) : `.${mark}${state}`, look, sheet)
  return name
}

const EMPTY = '<div style="display: grid; gap: 8px; padding: 24px"></div>'
// newComponent begins one from nothing: a box, to draw into. It answers its name.
export function newComponent(draft, title) {
  const taken = componentsOf(draft).map((one) => one.name)
  return begin(draft, unique(slug(title, 40) || 'component', (name) => taken.includes(name)), { html: EMPTY })
}

// ---- ready parts

// guiseFor is the variant of a component that a part is: one of that name that is there, or a new one.
function guiseFor(draft, name, [thing, says]) {
  const guise = guiseOf(thing)
  const there = guisesOf(draft, name).find((one) => calledGuise(one) === calledGuise(guise))
  if (!there) dressVariant(draft, name, guise, null, says)
  return there ?? guise
}

// putReady puts a copy of a ready part on a page, {html, own}, and makes its component the first time: own is {name, base, calls,
// says, more, variants, variant}, with base the HTML of the component where the part is another variant of it. It answers the
// keys of what it put in.
export function putReady(draft, file, parent, index, { html, own }) {
  const { name, base = html, variants = [], variant = null } = own
  if (!componentOf(draft, name)) {
    begin(draft, name, { ...own, html: base }, { isShared: !!draft.system })
    for (const one of variants) guiseFor(draft, name, one)
  }
  const one = componentOf(draft, name)
  const guise = variant && guiseFor(draft, name, variants.find(([[, to]]) => to === variant))
  linkSheet(draft, file, sheetFor(one.file))
  const made = insertHtml(draft, file, parent, index, markupOf(one, file))
  if (!guise) return made
  for (const key of made) {
    for (const [attribute, to] of [...Object.entries(guise.attributes), ...guise.words.map((word) => [null, word])]) wear(draft, file, key, [attribute, to])
    // It says what it does as a part, as long as the component has its first words.
    const page = draft.page(file)
    const [its, mine] = [base, html].map((text) => { const own = Page.of(text); return own.text.slice(elements(own.root)[0].open, elements(own.root)[0].close) })
    const node = page.node(key)
    if (isText(page.text, node) && page.text.slice(node.open, node.close).trim() === its) draft.edit(file, setInner(page.text, node, mine))
  }
  return made
}

// canPut says that a ready part may stand on a page: a component does not in itself.
export const canPut = (from, { name }, file) => !componentOf(from, name) || fits(from, name, file)
