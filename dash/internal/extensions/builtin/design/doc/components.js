// components.js: the components of a board. Each is a page of its own in components/, with the thing itself
// in its body, and what dresses it in components.css. A frame has copies of it: elements that say which one
// they are (data-component). When the component changes, its copies follow and keep what is their own: their
// words, pictures, links, and what was styled on them. The design system's components are the same (home.js).
import { inHtml, leads } from './addresses.js'
import * as css from './css.js'
import { isShared, slug } from './board.js'
import { written } from './dress.js'
import { unlocked } from './edit.js'
import { guiseIn } from './guise.js'
import { componentOf, componentsOf, copiesOf, fileOf, homeOf, isSpot, nameIn, PLACE } from './home.js'
import { leadFrom, linked, unlinked } from './linking.js'
import { linkSheet } from './links.js'
import { attr, classes, elements, find, isText, outer, Page, replace, setAttr, setInner, value, walk } from './markup.js'
import { variantsOf } from './variants.js'

export { componentOf, componentsOf, copiesOf, fileOf, isSpot, nameIn, PLACE }

// What a copy may say for itself, wherever it stands in it.
const OWN = ['src', 'srcset', 'alt', 'href', 'value', 'placeholder', 'checked', 'disabled', 'selected', 'title', 'aria-label', 'data-locked']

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
  const html = unlocked(outer(one.page.text, one.node))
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
    if (mine && theirs && mine.file !== theirs.file) made = made.edit(replace(made.text, node, follow(markupOf(mine, file, from), markupOf(theirs, file), made, node)))
  }
  return made
}

// saysIn is what an element's style says, [name, value] of each, and asStyle is that as an attribute, null for nothing.
export const saysIn = (node) => css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl').map((decl) => [decl.name, written(decl)])
export const asStyle = (says) => says.map(([name, to]) => `${name}: ${to}`).join('; ') || null

// styled is the style of a copy after its component changed: what the copy says otherwise than the component did (was)
// stays, and the rest is as the component has it (now).
function styled(mine, was, now) {
  if (value(was, 'style') === value(now, 'style')) return value(mine, 'style')
  const [own, old] = [new Map(saysIn(mine)), new Map(saysIn(was))]
  const next = new Map(saysIn(now).filter(([name]) => own.has(name) || !old.has(name)))
  for (const [name, to] of own) if (old.get(name) !== to) next.set(name, to)
  return asStyle([...next])
}

const nth = (node, without) => elements(node.parent).filter((n) => n.tag === node.tag && !without.includes(n)).indexOf(node)
// like is the element that stands in another copy where a node does in its own; without are those that do not count.
const like = (node, other, without = []) => (other && elements(other).find((n) => n.tag === node.tag && !without.includes(n) && nth(n, without) === nth(node, without))) ?? null
const inner = (page, node) => page.text.slice(node.open, node.close)
// parts are what an element holds: other elements, and what it says itself.
const parts = (page, node) => node.children.filter((child) => child.type === 'element' || (child.type === 'text' && /\S/.test(page.text.slice(child.start, child.end))))
// shape is what an element holds, without its words.
const shape = (page, node) => parts(page, node).map((child) => child.tag ?? '#').join(' ')

// pairsOf are the parts of an element with those of another one like it: [its, the other's]. The words of either may stand
// in a <span> of their own, for a face among them (faces.js). Where they hold different things, only texts are, in order.
function pairsOf(page, node, other, like) {
  const [mine, theirs] = [parts(page, node), parts(other, like)]
  const isApart = (from, child) => child.tag === 'span' && !child.attrs.length && isText(from.text, child)
  const isPair = (one, two) => one.tag === two.tag || (!one.tag && isApart(other, two)) || (!two.tag && isApart(page, one))
  if (mine.length === theirs.length && mine.every((one, i) => isPair(one, theirs[i]))) return mine.map((one, i) => [one, theirs[i]])
  const its = theirs.filter((child) => !child.tag)
  return mine.filter((child) => !child.tag).map((one, i) => [one, its[i] ?? null])
}

// follow writes a component's markup anew for a copy. What the copy says otherwise than the component did
// before (was, when it is known) is its own, and stays, and so does where it leads. A drawing is one thing: a copy with
// another keeps it whole.
function follow(markup, was, page, copy) {
  let made = Page.of(markup)
  const before = was && Page.of(was)
  const from = unlinked(outer(page.text, copy), elements((before ?? made).root)[0])
  const flat = ({ text }, node) => outer(text, node).replace(/\s+/g, ' ')
  const meet = (key, other, old, top) => {
    const node = () => made.node(key)
    if (other.tag === 'svg' && !top) {
      if (!old || flat(from, other) !== flat(before, old)) made = made.edit(replace(made.text, node(), outer(from.text, other)))
      return
    }
    const names = (old ? [...other.attrs, ...old.attrs] : other.attrs.filter(({ name }) => name.startsWith('data-'))).map(({ name }) => name)
    for (const name of new Set([...OWN, ...(top ? ['id', 'data-name'] : []), ...names])) {
      if (/^(class|style|data-component)$/.test(name)) continue
      const [mine, theirs] = [attr(other, name), old && attr(old, name)]
      if (old ? mine?.value !== theirs?.value : mine) made = made.edit(setAttr(made.text, node(), name, mine ? mine.value : null))
    }
    const style = old ? styled(other, old, node()) : (value(other, 'style') ?? value(node(), 'style'))
    if (style !== value(node(), 'style')) made = made.edit(setAttr(made.text, node(), 'style', style))
    const more = classes(other).filter((name) => !classes(node()).includes(name) && (old ? !classes(old).includes(name) : top))
    if (more.length) made = made.edit(setAttr(made.text, node(), 'class', [...classes(node()), ...more].join(' ')))
    if (isText(made.text, node()) && isText(from.text, other) && shape(from, other) !== (old ? shape(before, old) : shape(made, node()))) {
      made = made.edit([{ start: node().open, end: node().close, text: inner(from, other) }])
      return
    }
    const now = node()
    const places = pairsOf(made, now, before ?? made, old ?? now)
    const said = pairsOf(from, other, before ?? made, old ?? now).filter(([words, its]) => !words.tag || (its && !its.tag))
    const put = said.map(([words, its], i) => ({ words, its, place: places.find(([, one]) => its && one === its)?.[0] ?? places.filter(([one]) => !one.tag)[i]?.[0] })).filter(({ place }) => place)
    const texts = put.flatMap(({ words, its, place }) => [words, its, place])
    const kids = elements(now).filter((kid) => !texts.includes(kid)).map((kid) => [kid.key, like(kid, other, texts), like(kid, old, texts)])
    made = made.edit(
      put.flatMap(({ words, its, place }) => {
        const says = outer(from.text, words)
        if (old && its && outer(before.text, its) === says) return []
        // The spaces beside words are in a text, and outside of an element.
        const [first, last] = words.tag && !place.tag ? [/^\s*/, /\s*$/].map((edge) => edge.exec(outer(made.text, place))[0].length) : [0, 0]
        return [{ start: place.start + first, end: place.end - last, text: place.tag && !words.tag ? says.trim() : says }]
      }),
    )
    for (const [kid, same, its] of kids) if (same) meet(kid, same, its, false)
  }
  meet(elements(made.root)[0].key, elements(from.root)[0], before && elements(before.root)[0], true)
  return linked(made).text
}

// become makes an element that is built like a component a copy of it. was is what the component was made of: what the
// element says otherwise is its own.
export function become(draft, file, key, name, was) {
  const now = draft.page(file)
  const node = now.node(key)
  const one = componentOf(draft, name, file)
  draft.edit(file, replace(now.text, node, follow(markupOf(one, file, draft), was, now, node)))
  linkSheet(draft, file, homeOf(one.file))
}

// refresh has the copies of a component follow it, and answers how many said something else before. of is its page, where the
// name means another one on the board. It may be another one than they were of before: the board's own in place of the design
// system's, or the other way round.
export function refresh(draft, name, of = fileOf(name, draft)) {
  const one = componentOf(draft, name, of)
  if (!one) return 0
  return catchUp(draft, copiesOf(draft, name, one.file), () => one, (file) => componentOf(draft.board, name, file))
}

// catchUp has copies follow a component: now(file) and was(file) are what it is for a page of the board, and what it was before.
// It answers how many said something else. One that was not there before, or not under this name, has its copies as they were
// just made.
export function catchUp(draft, copies, now, was) {
  let n = 0
  const folders = new Map() // where a page is says how it calls the files that the component shows -> [the markup, what it was]
  const markups = (file) => {
    const folder = file.replace(/[^/]*$/, '')
    const old = folders.has(folder) ? null : was(file)
    if (!folders.has(folder)) folders.set(folder, [markupOf(now(file), file, draft), old && markupOf(old, file, draft.board)])
    return folders.get(folder)
  }
  for (const { file, key } of copies) {
    const [markup, was] = markups(file)
    const page = draft.page(file)
    const copy = page.node(key)
    // What changed is only of its own page.
    if (!copy || !was || was === markup) continue
    const next = follow(markup, was, page, copy)
    if (next === outer(page.text, copy)) continue
    draft.edit(file, replace(page.text, copy, next))
    linkSheet(draft, file, homeOf(now(file).file))
    n++
  }
  return n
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
// does.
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
  draft.edit(file, replace(now.text, node, made.text))
  if (leadsBy(node)) leadFrom(draft, file, key, leadsBy(node))
}
// leadsBy is where a copy leads by itself, null for nowhere.
export const leadsBy = (node) => (node.tag === 'a' && !/^#?$/.test(value(node, 'href') ?? '') ? value(node, 'href') : null)

export function detach(draft, file, key) {
  const now = draft.page(file)
  draft.edit(file, setAttr(now.text, now.node(key), 'data-component', null))
}

// renameComponent gives a component another name, which its copies and its frames take over. It answers the name.
export function renameComponent(draft, name, title) {
  const to = slug(title, 40)
  if (!to || to === name) return name
  const was = fileOf(name, draft)
  if (draft.text(fileOf(to, draft)) !== null) throw new Error(`There is a component ${to} already`)
  const now = was.replace(/[^/]+$/, `${to}.html`)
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
  draft.write(was, null)
  return to
}

// dropComponent takes a component away; its copies stay as they are, and are none any more.
export function dropComponent(draft, name) {
  const page = fileOf(name, draft)
  for (const { file, key } of copiesOf(draft, name)) detach(draft, file, key)
  for (const frame of draft.data.frames.filter((f) => f.file === page)) draft.dropFrame(frame.id)
  draft.write(page, null)
}

