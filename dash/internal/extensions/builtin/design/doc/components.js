// components.js: the components of a board. Each is a page of its own in components/, with the thing itself
// in its body, and what dresses it in components.css. A frame has copies of it: elements that say which one
// they are (data-component). When the component changes, its copies follow and keep what is their own: their
// words, pictures, links, and what was styled on them.
import { inHtml, leads } from './addresses.js'
import { detachAll, dropSlots } from './apart.js'
import { pageBeside, sheetFor } from './beside.js'
import { slug } from './board.js'
import { moveContract } from './contract.js'
import { unlocked } from './edit.js'
import { guiseIn } from './guise.js'
import { componentOf, componentsOf, copiesOf, fileOf, isSpot, nameIn, PLACE } from './home.js'
import { asStyle, goesTo, kept, saysIn } from './keeping.js'
import { leadFrom } from './linking.js'
import { linkSheet } from './links.js'
import { attr, classes, elements, find, indented, outer, Page, replace, setAttr, setInner, value, walk } from './markup.js'
import { followElements } from './properties.js'
import { filled, slotsOf } from './slots.js'
import { variantsOf } from './variants.js'

export { asStyle, componentOf, componentsOf, copiesOf, fileOf, isSpot, nameIn, PLACE, saysIn }

// titleOf is what the frame is called that shows a component to be changed. calledFrame is the name of a frame where a picture
// says what it is: that one goes by the component's own there, as long as nobody gave it another (goesBy).
export const titleOf = (name) => `Component: ${name}`.slice(0, 80)
export function goesBy({ file, title }) {
  const name = nameIn(file)
  return name && (!title || title === titleOf(name)) ? name : null
}
export const calledFrame = (frame) => goesBy(frame) ?? (frame.title || frame.id)

const nodesOf = (page) => [...walk(page.body)].filter((node) => node.type === 'element')

const isAbroad = (file) => file.startsWith('../')
// markupOf is the HTML of a component for a copy on a page, a file, with its name on it. What is locked in the component is not in
// its copies: each has locks of its own. Nor is where the component stands in its page, but that things may be placed in it.
export function markupOf(one, file = 'frames/any.html') {
  const html = indented(unlocked(outer(one.page.text, one.node)), '')
  const copy = Page.of(isAbroad(one.file) ? inHtml(html, leads(one.file, file)) : html)
  const style = saysIn(one.node).filter(([name, to]) => !isSpot(name, to))
  const [root] = elements(copy.root)
  return copy.edit([...setAttr(copy.text, root, 'data-component', one.name), ...setAttr(copy.text, root, 'style', asStyle(style))]).text
}

// asVersions is a component as it is now and as it was, {html, keys} each, for kept: keys are what its elements are called on its
// own page, by which those that are still there are known again.
function asVersions(now, was) {
  const [made, before] = [now, was].map(({ html }) => Page.of(html))
  const [mine, theirs] = [[made, now.keys], [before, was.keys]].map(([page, keys]) => new Map(nodesOf(page).map((node, i) => [node.key, keys?.[i]])))
  const asOne = (a, b) => !!theirs.get(a.key) && theirs.get(a.key) === mine.get(b.key)
  return { made, before, goes: goesTo(before, made, asOne) }
}
const versionOf = (one, file) => ({ html: markupOf(one, file), keys: [...walk(one.node)].filter((node) => node.type === 'element').map((node) => node.key) })

// keeps writes a copy anew after its component, and notes in the draft what of it has no place any more (lostIn).
function keeps(draft, name, component, file, key) {
  const now = draft.page(file)
  const node = now.node(key)
  const { html, lost } = kept(component, now, node)
  // The last copy comes first (refresh).
  if (lost.length) draft.lost = [...lost.map((one) => ({ ...one, component: name, file })), ...lostIn(draft)]
  if (html === outer(now.text, node)) return false
  draft.edit(file, replace(now.text, node, html))
  linkSheet(draft, file, sheetFor(componentOf(draft, name).file))
  return true
}

// lostIn is what copies said of their own that a draft has no place for: {sort, said, node, component, file}, as saysOf lists it.
export const lostIn = (draft) => draft.lost ?? []

// become makes an element that is built like a component a copy of it. was is the HTML that the component was made of: what the
// element says otherwise is its own.
export function become(draft, file, key, name, was) {
  keeps(draft, name, asVersions(versionOf(componentOf(draft, name), file), { html: was }), file, key)
  linkSheet(draft, file, sheetFor(componentOf(draft, name).file))
}

// heldBy is a component as the board holds it, also while the board shows a draft: what is only looked at has no copy follow it.
function heldBy(board, name) {
  const { over } = board
  board.show(null)
  try {
    return componentOf(board, name)
  } finally {
    board.show(over)
  }
}

// refresh has the copies of a component follow it, and answers how many said something else before. Of one that has followed
// it in this draft already, only what changed since is news.
export function refresh(draft, name) {
  const one = componentOf(draft, name)
  // One that was not there before, or not under this name, has its copies as they were just made.
  const old = one && heldBy(draft.board, name)
  if (!old) return 0
  draft.brought ??= new Map()
  const [now, was] = [one, draft.brought.get(name) ?? old]
  // What changed is only of its own page.
  if (markupOf(was) === markupOf(now)) return 0
  draft.brought.set(name, now)
  followElements(draft, name, was)
  const folders = new Map() // where a page is says how it calls the files that the component shows
  const versions = (file) => {
    const folder = file.replace(/[^/]*$/, '')
    if (!folders.has(folder)) folders.set(folder, asVersions(versionOf(now, file), versionOf(was, file)))
    return folders.get(folder)
  }
  // One that stands in another is there first: the other one takes it along.
  return copiesOf(draft, name).reverse().filter(({ file, key }) => draft.page(file).node(key) && keeps(draft, name, versions(file), file, key)).length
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

// reset makes a copy say what its component does, in its place, under its own name, as the variant it is, and leading where it
// does. What stands in its slots was never the component's, and stays.
export function reset(draft, file, key) {
  const now = draft.page(file)
  const node = now.node(key)
  const one = componentOf(draft, value(node, 'data-component'))
  if (!one) throw new Error('Its component is not on the board any more')
  let made = Page.of(markupOf(one, file))
  const place = saysIn(node).filter(([name]) => PLACE.test(name))
  if (place.length) made = made.edit(setAttr(made.text, elements(made.root)[0], 'style', asStyle(place)))
  const { attributes, words } = guiseIn(node, variantsOf(draft, one.name))
  // What others know it by, and where it leads, is no part of what it looks like.
  for (const name of ['id', 'data-name', 'data-locked']) if (attr(node, name)) attributes[name] = value(node, name) ?? ''
  for (const [attribute, to] of Object.entries(attributes)) made = made.edit(setAttr(made.text, elements(made.root)[0], attribute, to))
  const more = words.filter((word) => !classes(elements(made.root)[0]).includes(word))
  if (more.length) made = made.edit(setAttr(made.text, elements(made.root)[0], 'class', [...classes(elements(made.root)[0]), ...more].join(' ')))
  for (const [name, slot] of slotsOf(node)) {
    const there = slotsOf(elements(made.root)[0]).get(name)
    if (there) made = filled(made, there.key, now.text.slice(slot.open, slot.close))
  }
  draft.edit(file, replace(now.text, node, made.text))
  if (leadsBy(node)) leadFrom(draft, file, key, leadsBy(node))
}
// leadsBy is where a copy leads by itself, null for nowhere.
export const leadsBy = (node) => (node.tag === 'a' && !/^#?$/.test(value(node, 'href') ?? '') ? value(node, 'href') : null)

// detach has a copy follow its component no more: it looks as it did, by rules of its page (apart.js).
export const detach = (draft, file, key) => detachAll(draft, file, [key])

// renameComponent gives a component another name, which its copies, its frames and what is said of it take over. It answers the name.
export function renameComponent(draft, name, title) {
  const to = slug(title, 40)
  if (!to || to === name) return name
  if (componentOf(draft, to) || draft.has(fileOf(to))) throw new Error(`There is a component ${to} already`)
  const { file: from } = componentOf(draft, name)
  const file = pageBeside(from, to)
  const text = draft.text(from)
  const page = Page.of(text)
  const head = find(page.root, (n) => n.tag === 'title')
  draft.write(file, page.edit(head && text.slice(head.open, head.close).trim() === name ? setInner(text, head, to) : []).text)
  for (const { file: on, key } of copiesOf(draft, name)) {
    const now = draft.page(on)
    draft.edit(on, setAttr(now.text, now.node(key), 'data-component', to))
  }
  for (const frame of draft.data.frames.filter((f) => f.file === from)) draft.set(frame.id, { file, ...(frame.title === titleOf(name) ? { title: titleOf(to) } : {}) })
  moveContract(draft, from, file)
  draft.write(from, null)
  return to
}

// dropComponent takes a component away; its copies stay as they are, and are none any more.
export function dropComponent(draft, name) {
  const { file } = componentOf(draft, name)
  for (const { file: on, key } of copiesOf(draft, name)) {
    dropSlots(draft, on, key)
    const now = draft.page(on)
    draft.edit(on, setAttr(now.text, now.node(key), 'data-component', null))
  }
  for (const frame of draft.data.frames.filter((f) => f.file === file)) draft.dropFrame(frame.id)
  moveContract(draft, file, null)
  draft.write(file, null)
}
