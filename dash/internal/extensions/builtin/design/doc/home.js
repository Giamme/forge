// home.js: where the components of a board stand, and what they say of their looks. A frame says that in a <style> of
// its own. A component's page says it in components.css, which its copies read too: a rule that stood in its own page
// would never reach them.
//
// A board that uses the design system has that one's components beside its own, each with its rules in the system's
// components.css. A name means the board's own first; to the system's pages it means the system's.
import { inCss, leads } from './addresses.js'
import { isAside, isShared, SHARED, unique } from './board.js'
import * as css from './css.js'
import { linkSheet, SHEET } from './links.js'
import { classes, elements, setAttr, value, walk } from './markup.js'
import { classesIn, classNamed, held, isGround } from './selector.js'
import { isMark } from './utility.js'

// What of an element's style is about its place, not its look: a copy's, not the component's.
export const PLACE = /^(position|inset|left|top|right|bottom|margin(-.*)?|z-index|align-self|justify-self|flex|flex-(grow|shrink|basis)|order|grid-(row|column|area)(-.*)?|rotate)$/
// isSpot says that a word is about where an element stands. That things may be placed in it is a matter of its look.
export const isSpot = (name, to) => PLACE.test(name) && !(name === 'position' && to === 'relative')

const FILE = /^(?:\.\.\/\.\.\/system\/)?components\/([A-Za-z0-9_-][A-Za-z0-9._-]*)\.html$/

// nameIn is the name of the component that a page is of, null for a frame's.
export const nameIn = (path) => FILE.exec(path)?.[1] ?? null
// fileOf is the page of a component: the one that a board has itself, or, with from, a board or a draft of one, the one that
// the name means there, to the page by.
export function fileOf(name, from = null, by = '') {
  const own = `components/${name}.html`
  if (!from?.system) return own
  return isShared(by) || (from.text(own) === null && from.text(SHARED + own) !== null) ? SHARED + own : own
}

// A board, or a draft of one, is asked the same way. pathsOf are its files, with those of the design system where it uses
// that, and pagesOf its pages: {file, page}.
export function pathsOf(from) {
  const { system } = from
  return [...new Set([...(from.board ?? from).texts.keys(), ...(from.board ? from.texts.keys() : [])])].filter((path) => !isAside(path) && (system || !isShared(path)))
}
const pagesOf = (from) => pathsOf(from).filter((path) => /\.html$/.test(path) && from.text(path) !== null).map((file) => ({ file, page: from.page(file) }))

const isElement = (node) => node.type === 'element'
// shownOn are the outer elements of a page, without what one that has no head says there. A component is the first of them.
export const shownOn = (page) => elements(page.body).filter(({ tag }) => !/^(link|style|meta|title|base|script)$/.test(tag))
export const rootOf = (page) => shownOn(page)[0] ?? null
// copyIn is the copy of a component that an element is, or stands in: the nearest, null for none.
export const copyIn = (node) => (node?.type !== 'element' ? null : value(node, 'data-component') !== null ? node : copyIn(node.parent))
export const isInCopy = (node) => copyIn(node) !== null

// partAt is the component that a page of a board is: {name, file, page, node, system}, system for one of the design system;
// null where there is none.
function partAt(from, file) {
  const page = from.text(file) === null ? null : from.page(file)
  const node = page && rootOf(page)
  return node ? { name: nameIn(file), file, page, node, system: isShared(file) } : null
}

// componentsOf lists the components that a board has, its own and then the design system's, but for those of a name that one
// of its own has.
export function componentsOf(from) {
  const files = pathsOf(from).filter((path) => FILE.test(path))
  const own = files.filter((file) => !isShared(file)).sort().map((file) => partAt(from, file)).filter(Boolean)
  const theirs = files.filter((file) => isShared(file) && from.text(fileOf(nameIn(file))) === null).sort()
  return [...own, ...theirs.map((file) => partAt(from, file)).filter(Boolean)]
}

// componentOf is the one that a name means, to the page by; null for none.
export const componentOf = (from, name, by = '') => partAt(from, fileOf(name, from, by))

// copiesOf lists where a board has copies of a component: {file, key}. Its own page is none of them. of is its page, where it
// is not the one that the name means on the board.
export const copiesOf = (from, name, of = fileOf(name, from)) => copiesOn(from, name, (file) => file !== of && fileOf(name, from, file) === of)
// copiesOn lists those that say a name on the pages that isMeant picks, whether there is such a component or not.
export const copiesOn = (from, name, isMeant) =>
  pagesOf(from)
    .filter(({ file }) => isMeant(file))
    .flatMap(({ file, page }) => [...walk(page.body)].filter((node) => isElement(node) && value(node, 'data-component') === name).map((node) => ({ file, key: node.key })))

// ---- by which class the rules of a component go

// wornApart are the classes that a board wears, or names in a page of its own, outside of a component and its copies.
export function wornApart(from, name) {
  const found = new Set()
  for (const { file, page } of pagesOf(from)) {
    if (file === fileOf(name, from)) continue
    const look = (node) => {
      if (isElement(node)) {
        if (value(node, 'data-component') === name) return
        for (const one of classes(node)) found.add(one)
        if (node.tag === 'style') for (const rule of css.walk(css.parse(page.text.slice(node.open, node.close)).items)) if (rule.kind === 'rule') for (const one of classesIn(rule.selector)) found.add(one)
      }
      for (const child of node.children ?? []) look(child)
    }
    look(page.root)
  }
  return found
}

// markIn is the class of a component's outer element that its rules go by: one that its sheet names, best one that
// nothing else on the board wears, and none that another component goes by; null when there is none.
export function markIn(from, name) {
  const one = componentOf(from, name)
  const names = one ? classes(one.node).filter((it) => isMark(from, it)) : []
  if (!names.length) return null
  const said = new Set([...css.walk(css.parse(from.text(homeOf(one.file)) ?? '').items)].flatMap((item) => (item.kind === 'rule' ? classesIn(item.selector) : [])))
  const worn = wornApart(from, name)
  const theirs = new Set(componentsOf(from).flatMap((one) => (one.name === name ? [] : classes(one.node))))
  const rank = (one) => (theirs.has(one) ? 0 : (said.has(one) ? 2 : 0) + (worn.has(one) ? 0 : 1))
  const best = names.reduce((most, one) => (rank(one) > rank(most) ? one : most))
  return rank(best) ? best : null
}

// marked is that class in a draft, which gives the component one of its own name where it has none.
export function marked(draft, name) {
  const mark = markIn(draft, name)
  if (mark) return mark
  const taken = wornApart(draft, name)
  const { file, page, node } = componentOf(draft, name)
  const own = unique(classNamed(name, node.tag), (one) => taken.has(one))
  draft.edit(file, setAttr(page.text, node, 'class', [...classes(node), own].join(' ')))
  return own
}

// ---- where a page's rules go

// homeOf is the stylesheet that the rules of a page go to: null for its own <style>.
export const homeOf = (file) => (nameIn(file) ? (isShared(file) ? SHARED + SHEET : SHEET) : null)

// isOwnGround says that a rule is for a component's page itself, as how far the component stands from its edge: that is no
// matter of the copies, and stays there.
export const isOwnGround = (item) => item.kind === 'rule' && css.split(item.selector).every(isGround)

// ours says a rule of a component's page, or several in their conditions, as components.css has them: their addresses
// count from there, and a selector that would find something else on other pages finds only what is in the component.
export function ours(draft, file, text) {
  const name = nameIn(file)
  const edits = []
  let says = null
  const say = (part) => {
    says ??= { mark: marked(draft, name), worn: wornApart(draft, name) }
    return held(part, says.mark, (one) => one === says.mark || !says.worn.has(one))
  }
  const look = (items) => {
    for (const item of items ?? []) {
      if (item.kind === 'rule') edits.push({ start: item.start, end: item.to, text: css.split(item.selector).map(say).join(', ') })
      else if (item.kind === 'at' && !/keyframes$|^(font-face|property|page)$/.test(item.name)) look(item.items)
    }
  }
  look(css.parse(text).items)
  return inCss(css.apply(text, edits), leads(file, homeOf(file)))
}

// linkOurs has a component's page read the sheet that dresses it, and every page that has a copy of it.
export function linkOurs(draft, file) {
  for (const one of new Set([file, ...copiesOf(draft, nameIn(file), file).map((copy) => copy.file)])) linkSheet(draft, one, homeOf(file))
}
