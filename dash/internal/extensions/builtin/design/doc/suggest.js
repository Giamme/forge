// suggest.js: what would make good components of a board: things that are built alike and stand on its frames several times, as
// its buttons, its cards and its rows. It reads the pages alone, and nothing has to be drawn for it. A page dressed by utilities
// has classes that say how something looks and none that say what it is: then what most of them share says that they are one.
import { slug, unique } from './board.js'
import { componentsOf, nameIn } from './home.js'
import { isLocked } from './edit.js'
import { isAround, through } from './linking.js'
import { classes, elements, inside, isText, texts, value } from './markup.js'
import { sortOf } from './says.js'
import { isLook } from './properties.js'

const LEAST = 2 // of a thing for it to come back
const LARGE = 90 // elements of one: more than that is a page
const MOST = 24 // suggestions
const INNER = 0.3 // what a box within others counts
const VALUES = 6 // looks that are variants of one thing: more than that are things that have nothing in common

const isPress = ({ tag }) => /^(a|button)$/.test(tag)
const isField = ({ tag }) => /^(input|select|textarea)$/.test(tag)
const kindOf = (node) => (isPress(node) ? 'press' : /^h[1-6]$/.test(node.tag) ? 'heading' : isField(node) ? `${node.tag} ${value(node, 'type') ?? ''}` : node.tag)
// A thing without anything in it is a text, and no component, but for one that is pressed or typed into, and what goes by such a name.
const SMALL = /(^|[-_])(badge|tag|chip|pill|avatar|status|kbd|key|btn|button)([-_]|$)/i
const isWhole = (node) => isPress(node) || isField(node) || node.tag === 'kbd' || classes(node).some((name) => SMALL.test(name))

// ---- what stands on a page

const shapes = new Map() // how something is built -> its number
const numberOf = (says) => shapes.get(says) ?? shapes.set(says, shapes.size).get(says)
const pages = new WeakMap() // a page -> what may be a component on it, and what wears a class there
const shapeOf = new WeakMap() // an element -> that number
// told are the things of a box, but for those that are built as the one before them: a row more is no other list.
const told = (page, node) => (node.tag === 'svg' || value(node, 'data-component') !== null || isText(page.text, node) ? [] : elements(node).map(through).filter((kid, i, all) => !i || shapeOf.get(kid) !== shapeOf.get(all[i - 1])))

// thingsOn lists the elements of a page that may be one, each with how it is built: {list: [{node, shape, size}], worn}. What a text
// has in it, such as a word in bold, is a matter of its words.
function thingsOn(page) {
  if (pages.has(page)) return pages.get(page)
  const list = []
  const worn = new Map() // a class -> the kinds of elements that wear it
  const have = (node, says, size) => {
    shapeOf.set(node, numberOf(says))
    return size
  }
  const look = (node) => {
    if (value(node, 'data-component') !== null) return have(node, `copy of ${value(node, 'data-component')}`, 1)
    if (node.tag === 'svg') return have(node, 'svg', 1)
    for (const name of classes(node)) if (!isLook(name)) worn.set(name, (worn.get(name) ?? new Set()).add(kindOf(node)))
    const isBare = isText(page.text, node)
    const size = isBare ? 1 : elements(node).map(through).reduce((sum, kid) => sum + look(kid), 1)
    const kids = told(page, node)
    have(node, `${kindOf(node)}${isBare ? ' words' : ''}(${kids.map((kid) => shapeOf.get(kid)).join()})`, size)
    const shape = shapeOf.get(node)
    const isOne = kids.length ? size <= LARGE : isWhole(node)
    if (isOne && !isAround(node) && !isLocked(node) && !/^(main|option|optgroup|tbody|thead|tr|td|th|body)$/.test(node.tag)) list.push({ page, node, shape, size })
    return size
  }
  elements(page.body).filter(({ tag }) => !/^(style|script|link|template)$/.test(tag)).forEach(look)
  const found = { list, worn }
  pages.set(page, found)
  return found
}

// ---- which of them are one

// partsOf are the elements of a thing in their order, as far as its shape says them.
function partsOf({ page, node }) {
  const list = []
  const look = (one) => {
    list.push(one)
    told(page, one).forEach(look)
  }
  look(node)
  return list
}
const share = (a, b) => {
  const both = a.filter((name) => b.includes(name)).length
  return a.length || b.length ? both / (a.length + b.length - both) : 1
}
const isNamed = (name) => !isLook(name)
// A library may say on its elements what they are, as shadcn does.
const partName = (node) => value(node, 'data-slot')
// isOne says that two things of one shape are the same thing: they go by a name that both have, or look the same but for a few
// words of it, and so does most of what is in them.
function isOne(a, b) {
  const [mine, theirs] = [a.names[0], b.names[0]]
  if (partName(a.node) !== partName(b.node)) return false
  const goes = mine.some((name) => isNamed(name) && theirs.includes(name)) || (mine.length || theirs.length ? share(mine, theirs) >= 0.55 : a.node.tag === b.node.tag && a.size > 1)
  if (!goes) return false
  const inner = a.names.slice(1).map((names, i) => share(names, b.names[i + 1]))
  return !inner.length || inner.reduce((sum, n) => sum + n, 0) / inner.length >= 0.5
}

function groupsOf(things) {
  const groups = []
  for (const some of Map.groupBy(things, ({ shape }) => shape).values()) {
    if (some.length < LEAST) continue
    const found = []
    const known = new Map() // the classes of one -> the group that it is in
    for (const one of some) {
      one.parts = partsOf(one)
      one.names = one.parts.map(classes)
      const says = JSON.stringify(one.names)
      const group = known.get(says) ?? found.find(([first]) => isOne(first, one)) ?? found[found.push([]) - 1]
      known.set(says, group)
      group.push(one)
    }
    groups.push(...found)
  }
  return groups.filter((group) => group.length >= LEAST)
}

// ---- how they differ

const uncommon = (lists) => {
  const every = lists.reduce((all, one) => all.filter((name) => one.includes(name)))
  return lists.map((one) => one.filter((name) => !every.includes(name)))
}

// differsIn says what is not the same in all of a group: {kind, n} for its texts, icons, pictures, links and fields, n being in how
// many places of it, and {kind: 'choice', values} or {kind: 'switch', values} for the classes that some have on their outer element
// and others have not. values are [{classes, n}], n being how many wear them.
function differsIn(group) {
  const [first] = group
  const counts = new Map()
  const add = (kind) => counts.set(kind, (counts.get(kind) ?? 0) + 1)
  first.parts.forEach((part, i) => {
    const all = group.map(({ page, parts }) => ({ page, node: parts[i] }))
    const isOther = (read) => all.some((one) => read(one) !== read(all[0]))
    const sort = sortOf(part)
    if (sort === 'icon') return isOther(({ page, node }) => value(node, 'data-icon') ?? page.text.slice(node.open, node.close).replace(/\s+/g, '')) && add('icon')
    if (sort === 'picture') return isOther(({ node }) => value(node, 'src')) && add('picture')
    if (sort === 'field') return isOther(({ node }) => value(node, 'placeholder') ?? value(node, 'value')) && add('field')
    if (part.tag === 'a' && isOther(({ node }) => value(node, 'href'))) add('link')
    return isText(first.page.text, part) && isOther(({ page, node }) => texts(page.text, node)) && add('text')
  })
  const looks = Map.groupBy(uncommon(group.map(({ names }) => names[0])), (names) => names.toSorted().join(' '))
  const values = [...looks].map(([, all]) => ({ classes: all[0], n: all.length })).sort((a, b) => b.n - a.n)
  const list = [...counts].map(([kind, n]) => ({ kind, n }))
  if (values.length < 2) return list
  const worn = values.filter((one) => one.classes.length)
  return [...list, worn.length === 1 ? { kind: 'switch', values: worn } : { kind: values.length > VALUES ? 'class' : 'choice', values: values.slice(0, VALUES) }]
}

// ---- what they are called, and which are the best

const TAGS = { header: 'header', nav: 'navigation', footer: 'footer', article: 'card', section: 'section', aside: 'side', form: 'form', li: 'row', label: 'field', kbd: 'key', figure: 'figure', dl: 'facts', table: 'table', ul: 'list', ol: 'list', details: 'details', dialog: 'dialog' }
// nameFor takes a class that all of them wear, and nothing of another kind does (worn), or else what the element is.
function nameFor([first, ...others], worn) {
  const every = classes(first.node).filter((name) => isNamed(name) && worn.get(name)?.size === 1 && others.every(({ names }) => names[0].includes(name)))
  const own = value(first.node, 'data-name') ?? partName(first.node) ?? every[0]
  if (own) return slug(own.replace(/^(c|u|o|js|is|fd|ui)[-_](?=\w{3})/, ''), 40)
  const { node, parts } = first
  if (isPress(node)) return node.tag === 'a' && !elements(node).length ? 'link' : 'button'
  if (isField(node)) return 'field'
  if (node.tag === 'label') return parts.some((one) => /^(checkbox|radio)$/.test(value(one, 'type') ?? '')) ? 'choice' : 'field'
  if (TAGS[node.tag]) return TAGS[node.tag]
  return parts.some((one) => /^h[1-6]$/.test(one.tag)) ? (parts.length > 3 ? 'card' : 'heading') : parts.some(isField) ? 'field' : 'row'
}

const worth = (group, files) => (group.length - 1) * (1 + Math.log2(group[0].size)) * (files > 1 ? 1.5 : 1) * (isPress(group[0].node) || /^(header|nav|footer|article)$/.test(group[0].node.tag) ? 1.5 : 1)

// suggestions lists them, the best first: {name, count, frames, items: [{file, key}], differs}, with frames the ids of those that
// have one. What is always a part of another one that is suggested, once in each, is a matter of that.
export function suggestions(board, { most = MOST } = {}) {
  const files = new Map([...Map.groupBy(board.frames.filter(({ file }) => !nameIn(file) && board.page(file)), ({ file }) => file)].map(([file, all]) => [file, all.map(({ id }) => id)]))
  const worn = new Map()
  const things = [...files.keys()].flatMap((file) => {
    const on = thingsOn(board.page(file))
    for (const [name, kinds] of on.worn) worn.set(name, new Set([...(worn.get(name) ?? []), ...kinds]))
    return on.list.map((one) => ({ ...one, file }))
  })
  const groups = groupsOf(things).map((group) => ({ group, n: worth(group, new Set(group.map(({ file }) => file)).size) })).sort((a, b) => b.n - a.n)
  const at = new Map() // an element -> the group that it is one of
  for (const [i, { group }] of groups.entries()) for (const { node } of group) at.set(node, i)
  const holderOf = (node) => {
    for (let up = node.parent; up; up = up.parent) if (at.has(up)) return up
    return null
  }
  const isPart = ({ group }) => {
    const holders = group.map(({ node }) => holderOf(node))
    if (holders.includes(null)) return false
    const kinds = new Set(holders.map((node) => at.get(node)))
    return kinds.size === 1 && (new Set(holders).size === holders.length || !isPress(group[0].node) || !classes(group[0].node).length)
  }
  // Of things that hold one another, only the outermost are copies of one component: one does not stand in itself.
  const outermost = (group) => group.filter(({ node }) => !group.some((other) => other.node !== node && inside(node, other.node)))
  const taken = new Set(componentsOf(board).map(({ name }) => name))
  return groups
    .filter((one) => !isPart(one))
    // What stands in others only is mostly how those lay out what they hold.
    .map(({ group, n }) => ({ group: outermost(group), n: isPress(group[0].node) || isField(group[0].node) || partName(group[0].node) || group.some(({ node }) => !holderOf(node)) ? n : n * INNER }))
    .filter(({ group }) => group.length >= LEAST)
    .sort((a, b) => b.n - a.n)
    .slice(0, most)
    .map(({ group }) => {
      const name = unique(nameFor(group, worn) || 'part', (one) => taken.has(one))
      taken.add(name)
      return { name, count: group.length, frames: [...new Set(group.flatMap(({ file }) => files.get(file)))], items: group.map(({ file, node }) => ({ file, key: node.key })), differs: differsIn(group) }
    })
}
