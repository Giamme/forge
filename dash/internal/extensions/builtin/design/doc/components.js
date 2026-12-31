// components.js: the components of a board. Each is a page of its own in components/, with the thing itself
// in its body, and what dresses it in components.css. A frame has copies of it: elements that say which one
// they are (data-component). When the component changes, its copies follow and keep what is their own: their
// words, pictures, links, and what was styled on them. The design system's components are the same (home.js).
import { inHtml, leads } from './addresses.js'
import { detachAll, dropSlots } from './apart.js'
import { pageBeside } from './beside.js'
import { isShared, slug } from './board.js'
import { moveContract } from './contract.js'
import { unlocked } from './edit.js'
import { guiseIn } from './guise.js'
import { componentOf, componentsOf, copiesOf, fileOf, homeOf, isSpot, nameIn, PLACE } from './home.js'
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

// markupOf is the HTML of a component for a copy on a page, a file, with its name on it. What is locked in the component is not
// in its copies: each has locks of its own. Nor is where the component stands in its page, but that things may be placed in it.
// from is the board that the page is on, for what the component is made of: that is there what its names mean there.
export function markupOf(one, file = 'frames/any.html', from = null) {
  const isAway = isShared(one.file) && !isShared(file)
  const html = indented(unlocked(outer(one.page.text, one.node)), '')
  const copy = Page.of(isAway ? inHtml(html, leads(one.file, file)) : html)
  const style = saysIn(one.node).filter(([name, to]) => !isSpot(name, to))
  const [root] = elements(copy.root)
  const made = copy.edit([...setAttr(copy.text, root, 'data-component', one.name), ...setAttr(copy.text, root, 'style', asStyle(style))])
  return (isAway && from ? withOwn(made, one, file, from) : made).text
}

// withOwn gives a component of the design system that is made of others those of the board in their place, where the board has
// one of the same name itself.
function withOwn(page, one, file, from) {
  let made = page
  const [root] = elements(made.root)
  for (const { key } of [...walk(root)].filter((node) => node !== root && node.type === 'element' && value(node, 'data-component') !== null)) {
    const node = made.node(key)
    const [mine, theirs] = node ? [file, one.file].map((by) => componentOf(from, value(node, 'data-component'), by)) : []
    if (mine && theirs && mine.file !== theirs.file) made = made.edit(replace(made.text, node, kept(asVersions({ html: markupOf(mine, file, from) }, { html: markupOf(theirs, file) }), made, node).html))
  }
  return made
}

// asVersions is a component as it is now and as it was, {html, keys} each, for kept: keys are what its elements are called on its
// own page, by which those that are still there are known again.
function asVersions(now, was) {
  const [made, before] = [now, was].map(({ html }) => Page.of(html))
  const [mine, theirs] = [[made, now.keys], [before, was.keys]].map(([page, keys]) => new Map(nodesOf(page).map((node, i) => [node.key, keys?.[i]])))
  const asOne = (a, b) => !!theirs.get(a.key) && theirs.get(a.key) === mine.get(b.key)
  return { made, before, goes: goesTo(before, made, asOne) }
}
// versionOf is a component as it is for a page. One that has others of the board in it there (withOwn) has no keys to go by.
function versionOf(one, file, from) {
  const html = markupOf(one, file, from)
  const keys = [...walk(one.node)].filter((node) => node.type === 'element').map((node) => node.key)
  return { html, keys: isShared(one.file) && html !== markupOf(one, file) ? null : keys }
}

// keeps writes copies on a page anew after their component, one, and notes in the draft what of them has no place any more (lostIn).
// It is one edit of the page for all of them, so none of them stands in another. The last comes first (catchUp).
function keeps(draft, one, versions, file, ...keys) {
  const now = draft.page(file)
  const edits = []
  for (const key of keys) {
    const node = now.node(key)
    const { html, lost } = kept(versions, now, node)
    if (lost.length) draft.lost = [...lost.map((it) => ({ ...it, component: one.name, file })), ...lostIn(draft)]
    if (html !== outer(now.text, node)) edits.push(...replace(now.text, node, html))
  }
  if (!edits.length) return false
  draft.edit(file, edits)
  linkSheet(draft, file, homeOf(one.file))
  return true
}

// lostIn is what copies said of their own that a draft has no place for: {sort, said, node, component, file}, as saysOf lists it.
export const lostIn = (draft) => draft.lost ?? []

// become makes elements of a page that are built like a component copies of it. was is the HTML that the component was made of:
// what an element says otherwise is its own.
export function become(draft, file, keys, name, was) {
  const one = componentOf(draft, name, file)
  const versions = () => asVersions(versionOf(one, file, draft), { html: was })
  const page = draft.page(file)
  const nodes = keys.map((key) => page.node(key))
  const isIn = (node) => !!node && (nodes.includes(node) || isIn(node.parent))
  if (nodes.some((node) => isIn(node.parent))) for (const key of keys) keeps(draft, one, versions(), file, key)
  else keeps(draft, one, versions(), file, ...keys)
  linkSheet(draft, file, homeOf(one.file))
}

// held does some work with a board as it is held, also while it shows a draft: what is only looked at has no copy follow it.
function held(board, work) {
  const { over } = board
  board.show(null)
  try {
    return work()
  } finally {
    board.show(over)
  }
}

// refresh has the copies of a component follow it, and answers how many said something else before. of is its page, where the
// name means another one on the board. It may be another one than they were of before: the board's own in place of the design
// system's, or the other way round.
export function refresh(draft, name, of = fileOf(name, draft)) {
  const one = componentOf(draft, name, of)
  if (!one) return 0
  draft.named ??= new Map() // a component's page -> the component whose elements components.json names by now
  const was = draft.named.get(one.file) ?? held(draft.board, () => componentOf(draft.board, name, of))
  draft.named.set(one.file, one)
  if (was?.file === one.file && was.page !== one.page && componentOf(draft, name)?.file === one.file) followElements(draft, name, was)
  return catchUp(draft, copiesOf(draft, name, one.file), () => one, (file) => componentOf(draft.board, name, file))
}

// catchUp has copies follow a component: now(file) and was(file) are what it is for a page of the board, and what it was before.
// It answers how many said something else. One that was not there before, or not under this name, has its copies as they were
// just made. Of one that they have followed in this draft already, only what changed since is news.
export function catchUp(draft, copies, now, was) {
  draft.brought ??= new Map()
  const folders = new Map() // where a page is says how it calls the files that the component shows
  const versions = (file) => {
    const folder = file.replace(/[^/]*$/, '')
    if (!folders.has(folder)) {
      const one = now(file)
      const old = held(draft.board, () => was(file))
      const known = `${folder} ${one.name}`
      const next = versionOf(one, file, draft)
      const last = draft.brought.get(known) ?? (old && held(draft.board, () => versionOf(old, file, draft.board)))
      draft.brought.set(known, next)
      // What changed may be only of its own page.
      folders.set(folder, last && last.html !== next.html ? asVersions(next, last) : null)
    }
    return folders.get(folder)
  }
  // One that stands in another is there first: the other one takes it along.
  return [...copies].reverse().filter(({ file, key }) => draft.page(file).node(key) && versions(file) && keeps(draft, now(file), versions(file), file, key)).length
}

// followed says that the copies of a component have gone along with all that a draft made of it by now: what changes it later is news.
export function followed(draft, name) {
  const one = componentOf(draft, name)
  draft.brought ??= new Map()
  for (const { file } of copiesOf(draft, name, one.file)) draft.brought.set(`${file.replace(/[^/]*$/, '')} ${name}`, versionOf(one, file, draft))
}

// refreshAll does so for each component a draft changed, and for those that changed by it.
export function refreshAll(draft) {
  const done = new Set()
  let n = 0
  for (;;) {
    const file = [...draft.texts.keys()].find((one) => nameIn(one) && !done.has(one) && draft.text(one) !== null)
    if (!file) return n
    done.add(file)
    n += refresh(draft, nameIn(file), file)
  }
}

// fits says that a copy of a component can stand in a file: not in its own, nor in what it is made of.
export function fits(from, name, file) {
  if (!nameIn(file)) return true
  // The design system has nothing that is this board's own.
  if (isShared(file) && from.text(fileOf(name, from, file)) === null) return false
  const used = new Set()
  const look = (one) => {
    if (used.has(one)) return
    used.add(one)
    const page = from.page(one)
    if (page) for (const node of nodesOf(page)) if (value(node, 'data-component')) look(fileOf(value(node, 'data-component'), from, one))
  }
  look(fileOf(name, from, file))
  return !used.has(file)
}

// reset makes a copy say what its component does, in its place, under its own name, as the variant it is, and leading where it
// does. What stands in its slots was never the component's, and stays.
export function reset(draft, file, key) {
  const now = draft.page(file)
  const node = now.node(key)
  const one = componentOf(draft, value(node, 'data-component'), file)
  if (!one) throw new Error('Its component is not on the board any more')
  let made = Page.of(markupOf(one, file, draft))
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

// release has a copy be none any more, of a component that goes: what dresses it stays where it is.
export function release(draft, file, key) {
  dropSlots(draft, file, key)
  const page = draft.page(file)
  draft.edit(file, setAttr(page.text, page.node(key), 'data-component', null))
}

// renameComponent gives a component another name, which its copies, its frames and what is said of it take over. It answers the name.
export function renameComponent(draft, name, title) {
  const to = slug(title, 40)
  if (!to || to === name) return name
  const was = fileOf(name, draft)
  const now = pageBeside(was, to)
  if (componentOf(draft, to) || draft.has(now)) throw new Error(`There is a component ${to} already`)
  const text = draft.text(was)
  const page = Page.of(text)
  const head = find(page.root, (n) => n.tag === 'title')
  const copies = copiesOf(draft, name)
  draft.write(now, page.edit(head && text.slice(head.open, head.close).trim() === name ? setInner(text, head, to) : []).text)
  for (const { file, key } of copies) {
    const page = draft.page(file)
    draft.edit(file, setAttr(page.text, page.node(key), 'data-component', to))
  }
  for (const frame of draft.data.frames.filter((f) => f.file === was)) draft.set(frame.id, { file: now, ...(frame.title === titleOf(name) ? { title: titleOf(to) } : {}) })
  moveContract(draft, was, now)
  draft.write(was, null)
  return to
}

// dropComponent takes a component away; its copies stay as they are, and are none any more.
export function dropComponent(draft, name) {
  const page = fileOf(name, draft)
  for (const { file, key } of copiesOf(draft, name)) release(draft, file, key)
  for (const frame of draft.data.frames.filter((f) => f.file === page)) draft.dropFrame(frame.id)
  moveContract(draft, page, null)
  draft.write(page, null)
}
