// home.js: where the components of a board stand, and what they say of their looks. A frame says that in a <style> of
// its own. A component's page says it in components.css, which its copies read too: a rule that stood in its own page
// would never reach them.
import { inCss, leads } from './addresses.js'
import { unique } from './board.js'
import * as css from './css.js'
import { linkSheet, SHEET } from './links.js'
import { classes, elements, setAttr, value, walk } from './markup.js'
import { classesIn, classNamed, held, isGround } from './selector.js'
import { isMark } from './utility.js'

// What of an element's style is about its place, not its look: a copy's, not the component's.
export const PLACE = /^(position|inset|left|top|right|bottom|margin(-.*)?|z-index|align-self|justify-self|flex|flex-(grow|shrink|basis)|order|grid-(row|column|area)(-.*)?|rotate)$/
// isSpot says that a word is about where an element stands. That things may be placed in it is a matter of its look.
export const isSpot = (name, to) => PLACE.test(name) && !(name === 'position' && to === 'relative')

const FILE = /^components\/([A-Za-z0-9_-][A-Za-z0-9._-]*)\.html$/

// nameIn is the name of the component that a page is of, null for a frame's.
export const nameIn = (path) => FILE.exec(path)?.[1] ?? null
export const fileOf = (name) => `components/${name}.html`

// A board, or a draft of one, is asked the same way. pagesOf are its pages: {file, page}.
const pathsOf = (from) => [...new Set([...(from.board ?? from).texts.keys(), ...(from.board ? from.texts.keys() : [])])]
const pagesOf = (from) => pathsOf(from).filter((path) => /\.html$/.test(path) && from.text(path) !== null).map((file) => ({ file, page: from.page(file) }))

const isElement = (node) => node.type === 'element'
// shownOn are the outer elements of a page, without what one that has no head says there. A component is the first of them.
export const shownOn = (page) => elements(page.body).filter(({ tag }) => !/^(link|style|meta|title|base|script)$/.test(tag))
export const rootOf = (page) => shownOn(page)[0] ?? null
// copyIn is the copy of a component that an element is, or stands in: the nearest, null for none.
export const copyIn = (node) => (node?.type !== 'element' ? null : value(node, 'data-component') !== null ? node : copyIn(node.parent))
export const isInCopy = (node) => copyIn(node) !== null

// componentsOf lists a board's components: {name, file, page, node}.
export const componentsOf = (from) =>
  pathsOf(from)
    .filter((path) => FILE.test(path) && from.text(path) !== null)
    .sort()
    .map((file) => ({ name: nameIn(file), file, page: from.page(file) }))
    .map((one) => ({ ...one, node: rootOf(one.page) }))
    .filter((one) => one.node)

export const componentOf = (from, name) => componentsOf(from).find((one) => one.name === name) ?? null

// copiesOf lists where a board has copies of a component: {file, key}. Its own page is none of them.
export const copiesOf = (from, name) =>
  pagesOf(from)
    .filter(({ file }) => file !== fileOf(name))
    .flatMap(({ file, page }) => [...walk(page.body)].filter((node) => isElement(node) && value(node, 'data-component') === name).map((node) => ({ file, key: node.key })))

// ---- by which class the rules of a component go

// others are the classes that a board wears, or names in a page of its own, outside of a component and its copies.
function others(from, name) {
  const found = new Set()
  for (const { file, page } of pagesOf(from)) {
    if (file === fileOf(name)) continue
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

// markIn is the class of a component's outer element that its rules go by: one that components.css names, best one that
// nothing else on the board wears, and none that another component goes by; null when there is none.
export function markIn(from, name) {
  const names = classes(componentOf(from, name)?.node ?? { attrs: [] }).filter((one) => isMark(from, one))
  if (!names.length) return null
  const said = new Set([...css.walk(css.parse(from.text(SHEET) ?? '').items)].flatMap((item) => (item.kind === 'rule' ? classesIn(item.selector) : [])))
  const worn = others(from, name)
  const theirs = new Set(componentsOf(from).flatMap((one) => (one.name === name ? [] : classes(one.node))))
  const rank = (one) => (theirs.has(one) ? 0 : (said.has(one) ? 2 : 0) + (worn.has(one) ? 0 : 1))
  const best = names.reduce((most, one) => (rank(one) > rank(most) ? one : most))
  return rank(best) ? best : null
}

// marked is that class in a draft, which gives the component one of its own name where it has none.
export function marked(draft, name) {
  const mark = markIn(draft, name)
  if (mark) return mark
  const taken = others(draft, name)
  const { file, page, node } = componentOf(draft, name)
  const own = unique(classNamed(name, node.tag), (one) => taken.has(one))
  draft.edit(file, setAttr(page.text, node, 'class', [...classes(node), own].join(' ')))
  return own
}

// ---- where a page's rules go

// homeOf is the stylesheet that the rules of a page go to: null for its own <style>.
export const homeOf = (file) => (nameIn(file) ? SHEET : null)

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
    says ??= { mark: marked(draft, name), worn: others(draft, name) }
    return held(part, says.mark, (one) => one === says.mark || !says.worn.has(one))
  }
  const look = (items) => {
    for (const item of items ?? []) {
      if (item.kind === 'rule') edits.push({ start: item.start, end: item.to, text: css.split(item.selector).map(say).join(', ') })
      else if (item.kind === 'at' && !/keyframes$|^(font-face|property|page)$/.test(item.name)) look(item.items)
    }
  }
  look(css.parse(text).items)
  return inCss(css.apply(text, edits), leads(file, SHEET))
}

// linkOurs has a component's page read components.css, and every page that has a copy of it.
export function linkOurs(draft, file) {
  for (const one of new Set([file, ...copiesOf(draft, nameIn(file)).map((copy) => copy.file)])) linkSheet(draft, one, SHEET)
}
