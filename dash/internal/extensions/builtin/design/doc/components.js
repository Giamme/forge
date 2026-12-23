// components.js: the components of a board. Each is a page of its own in components/, with the thing itself
// in its body, and what dresses it in components.css. A frame has copies of it: elements that say which one
// they are (data-component). When the component changes, its copies follow and keep what is their own: their
// words, pictures, links, and what was styled on them.
import * as css from './css.js'
import { slug } from './board.js'
import { written } from './dress.js'
import { unlocked } from './edit.js'
import { linkSheet, SHEET } from './links.js'
import { attr, classes, elements, find, isText, outer, Page, replace, setAttr, setInner, value, walk } from './markup.js'

const FILE = /^components\/([A-Za-z0-9_-][A-Za-z0-9._-]*)\.html$/
// What a copy may say for itself, wherever it stands in it.
const OWN = ['src', 'srcset', 'alt', 'href', 'value', 'placeholder', 'checked', 'disabled', 'selected', 'title', 'aria-label', 'data-locked', 'style']
// What of an element's style is about its place, not its look: a copy's, not the component's.
export const PLACE = /^(position|inset|left|top|right|bottom|margin(-.*)?|z-index|align-self|justify-self|flex|flex-(grow|shrink|basis)|order|grid-(row|column|area)(-.*)?|rotate)$/

export const nameIn = (path) => FILE.exec(path)?.[1] ?? null
export const fileOf = (name) => `components/${name}.html`
// titleOf is what the frame is called that shows a component to be changed.
export const titleOf = (name) => `Component: ${name}`.slice(0, 80)

const rootOf = (page) => elements(page.body)[0] ?? null
const nodesOf = (page) => [...walk(page.body)].filter((node) => node.type === 'element')

// componentsOf lists a board's components: {name, file, page, node}. from is a board or a draft of one.
export function componentsOf(from) {
  const paths = [...(from.board ?? from).texts.keys(), ...(from.board ? from.texts.keys() : [])]
  return [...new Set(paths)]
    .filter((path) => FILE.test(path) && from.text(path) !== null)
    .sort()
    .map((file) => ({ name: nameIn(file), file, page: from.page(file) }))
    .map((one) => ({ ...one, node: rootOf(one.page) }))
    .filter((one) => one.node)
}

// copiesOf lists where a board has copies of a component: {file, key}. Its own page is none of them.
export function copiesOf(from, name) {
  const paths = [...new Set([...(from.board ?? from).texts.keys(), ...(from.board ? from.texts.keys() : [])])]
  return paths
    .filter((path) => /\.html$/.test(path) && path !== fileOf(name) && from.text(path) !== null)
    .flatMap((file) => nodesOf(from.page(file)).filter((node) => value(node, 'data-component') === name).map((node) => ({ file, key: node.key })))
}

// markupOf is the HTML of a component for a copy, with its name on it. What is locked in the component is not in
// its copies: each has locks of its own.
export function markupOf(one) {
  const copy = Page.of(unlocked(outer(one.page.text, one.node)))
  return copy.edit(setAttr(copy.text, elements(copy.root)[0], 'data-component', one.name)).text
}

const nth = (node) => elements(node.parent).filter((n) => n.tag === node.tag).indexOf(node)
// like is the element that stands in another copy where a node does in its own.
const like = (node, other) => (other && elements(other).find((n) => n.tag === node.tag && nth(n) === nth(node))) ?? null
const inner = (page, node) => page.text.slice(node.open, node.close)
const wordsIn = (page, node) => node.children.filter((child) => child.type === 'text' && /\S/.test(page.text.slice(child.start, child.end)))
// shape is what an element holds, without its words.
const shape = (page, node) => node.children.filter((child) => child.type === 'element' || wordsIn(page, node).includes(child)).map((child) => child.tag ?? '#').join(' ')

// follow writes a component's markup anew for a copy. What the copy says otherwise than the component did
// before (was, when it is known) is its own, and stays. A drawing is one thing: a copy with another keeps it whole.
function follow(markup, was, from, copy) {
  let made = Page.of(markup)
  const before = was && Page.of(was)
  const flat = (page, node) => outer(page.text, node).replace(/\s+/g, ' ')
  const meet = (key, other, old, top) => {
    const node = () => made.node(key)
    if (other.tag === 'svg' && !top) {
      if (!old || flat(from, other) !== flat(before, old)) made = made.edit(replace(made.text, node(), outer(from.text, other)))
      return
    }
    const names = [...OWN, ...(top ? ['id', 'data-name'] : [])]
    for (const name of names) {
      const [mine, theirs] = [attr(other, name), old && attr(old, name)]
      if (old ? mine?.value !== theirs?.value : mine) made = made.edit(setAttr(made.text, node(), name, mine ? mine.value : null))
    }
    if (old) for (const { name, value: to } of other.attrs) if (!/^(class|data-component)$/.test(name) && !names.includes(name) && value(old, name) !== to) made = made.edit(setAttr(made.text, node(), name, to))
    const more = classes(other).filter((name) => !classes(node()).includes(name) && (old ? !classes(old).includes(name) : top))
    if (more.length) made = made.edit(setAttr(made.text, node(), 'class', [...classes(node()), ...more].join(' ')))
    if (isText(made.text, node()) && isText(from.text, other) && shape(from, other) !== (old ? shape(before, old) : shape(made, node()))) {
      made = made.edit([{ start: node().open, end: node().close, text: inner(from, other) }])
      return
    }
    wordsIn(from, other).forEach((words, i) => {
      const said = from.text.slice(words.start, words.end)
      const theirs = old && wordsIn(before, old)[i]
      const place = wordsIn(made, node())[i]
      if (place && !(theirs && before.text.slice(theirs.start, theirs.end) === said)) made = made.edit([{ start: place.start, end: place.end, text: said }])
    })
    for (const kid of elements(node()).map((n) => n.key)) {
      const same = like(made.node(kid), other)
      if (same) meet(kid, same, like(made.node(kid), old), false)
    }
  }
  meet(elements(made.root)[0].key, copy, before && elements(before.root)[0], true)
  return made.text
}

// become makes an element that is built like a component a copy of it. was is what the component was made of: what the
// element says otherwise is its own.
export function become(draft, file, key, name, was) {
  const now = draft.page(file)
  const node = now.node(key)
  draft.edit(file, replace(now.text, node, follow(markupOf(componentsOf(draft).find((c) => c.name === name)), was, now, node)))
  linkSheet(draft, file, SHEET)
}

// refresh has the copies of a component follow it, and answers how many said something else before.
export function refresh(draft, name) {
  const find = (from) => componentsOf(from).find((c) => c.name === name)
  const one = find(draft)
  if (!one) return 0
  const markup = markupOf(one)
  const old = find(draft.board)
  let n = 0
  for (const { file, key } of copiesOf(draft, name)) {
    const now = draft.page(file)
    const copy = now.node(key)
    if (!copy) continue
    const next = follow(markup, old && markupOf(old), now, copy)
    if (next === outer(now.text, copy)) continue
    draft.edit(file, replace(now.text, copy, next))
    linkSheet(draft, file, SHEET)
    n++
  }
  return n
}

// refreshAll does so for each component a draft changed, and for those that changed by it.
export function refreshAll(draft) {
  const done = new Set()
  let n = 0
  for (;;) {
    const name = [...draft.texts.keys()].map(nameIn).find((one) => one && !done.has(one) && draft.text(fileOf(one)) !== null)
    if (!name) return n
    done.add(name)
    n += refresh(draft, name)
  }
}

// fits says that a copy of a component can stand in a file: not in its own, nor in what it is made of.
export function fits(from, name, file) {
  const own = nameIn(file)
  if (!own) return true
  const used = new Set()
  const look = (one) => {
    if (used.has(one)) return
    used.add(one)
    const page = from.page(fileOf(one))
    if (page) for (const node of nodesOf(page)) if (value(node, 'data-component')) look(value(node, 'data-component'))
  }
  look(name)
  return !used.has(own)
}

// reset makes a copy say what its component does, in its place.
export function reset(draft, file, key) {
  const now = draft.page(file)
  const node = now.node(key)
  const one = componentsOf(draft).find((c) => c.name === value(node, 'data-component'))
  if (!one) throw new Error('Its component is not on the board any more')
  let made = Page.of(markupOf(one))
  const place = css.inline(value(node, 'style') ?? '').items.filter((d) => d.kind === 'decl' && PLACE.test(d.name)).map((d) => `${d.name}: ${written(d)}`).join('; ')
  if (place) made = made.edit(setAttr(made.text, elements(made.root)[0], 'style', place))
  draft.edit(file, replace(now.text, node, made.text))
}

export function detach(draft, file, key) {
  const now = draft.page(file)
  draft.edit(file, setAttr(now.text, now.node(key), 'data-component', null))
}

// renameComponent gives a component another name, which its copies and its frames take over. It answers the name.
export function renameComponent(draft, name, title) {
  const to = slug(title, 40)
  if (!to || to === name) return name
  if (draft.has(fileOf(to))) throw new Error(`There is a component ${to} already`)
  const text = draft.text(fileOf(name))
  const page = Page.of(text)
  const head = find(page.root, (n) => n.tag === 'title')
  draft.write(fileOf(to), page.edit(head && text.slice(head.open, head.close).trim() === name ? setInner(text, head, to) : []).text)
  for (const { file, key } of copiesOf(draft, name)) {
    const now = draft.page(file)
    draft.edit(file, setAttr(now.text, now.node(key), 'data-component', to))
  }
  for (const frame of draft.data.frames.filter((f) => f.file === fileOf(name))) draft.set(frame.id, { file: fileOf(to), ...(frame.title === titleOf(name) ? { title: titleOf(to) } : {}) })
  draft.write(fileOf(name), null)
  return to
}

// dropComponent takes a component away; its copies stay as they are, and are none any more.
export function dropComponent(draft, name) {
  for (const { file, key } of copiesOf(draft, name)) detach(draft, file, key)
  for (const frame of draft.data.frames.filter((f) => f.file === fileOf(name))) draft.dropFrame(frame.id)
  draft.write(fileOf(name), null)
}

