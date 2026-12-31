// edit.js: what a person or an AI does to the elements and frames of a board, as changes of a draft
// (board.js). The canvas, the layers, the keys and the AI's tools all do it through here.
import { Page, classes, cut, elements, find, insert, inside, isText, outer, parse, place, replace, setAttr, setInner, takes, texts, unwrap, value, walk, wrap } from './markup.js'
import { inHtml, leads } from './addresses.js'
import { isShared, SHARED, slug, unique } from './board.js'
import { gridFor } from './grid.js'
import { nameIn, rootOf } from './home.js'
import { ownIds } from './ids.js'
import { systemSheets } from './links.js'
import { on, pageOf, pagesOf } from './leaves.js'
import { isLook } from './selector.js'
import { clip } from './text.js'

// ---- saying what an element is

const WORDS = { h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading', h5: 'Heading', h6: 'Heading', p: 'Text', span: 'Text', a: 'Link', button: 'Button', img: 'Picture', picture: 'Picture', video: 'Video', svg: 'Icon', input: 'Field', textarea: 'Field', select: 'Choice', label: 'Label', form: 'Form', ul: 'List', ol: 'List', li: 'Item', table: 'Table', nav: 'Navigation', header: 'Header', footer: 'Footer', main: 'Main', section: 'Section', article: 'Article', aside: 'Aside', dialog: 'Dialog', hr: 'Line' }

// An ellipse is a box with nothing in it, round all the way.
const isEllipse = (node) => !node.children.length && /(^|;)\s*border-radius:\s*50%\s*(;|$)/.test(value(node, 'style') ?? '')

export const kindOf = (node) => WORDS[node.tag] ?? (isEllipse(node) ? 'Ellipse' : 'Box')

// labelOf is the label of a field: the one around it, or the one that names its id; null when it has none.
export function labelOf(page, node) {
  for (let up = node.parent; up; up = up.parent) if (up.tag === 'label') return up
  const id = value(node, 'id')
  return id ? find(page.body, (n) => n.tag === 'label' && value(n, 'for') === id) : null
}

// labelled is what the label of a field says, without what the field itself holds.
export function labelled(page, node) {
  const label = labelOf(page, node)
  return label?.children.filter((child) => child !== node && !inside(node, child)).map((child) => (child.type === 'text' ? page.text.slice(child.start, child.end) : texts(page.text, child))).join(' ').replace(/\s+/g, ' ').trim()
}

// isRoot says that an element is a component itself, on the page that it is changed on.
export const isRoot = (page, node) => !!page.path && nameIn(page.path) !== null && rootOf(page)?.key === node.key

// isDressed says of a page that utility classes dress it, as Tailwind makes them: there a class is no name for what wears it.
const SURE = /[:[\]/]|^-?(p|m|gap|w|h|size|space|inset|text|bg|font|leading|rounded|z|top|left)[xytrbl]?-(\d|px$|full$|auto$|xs$|sm$|md$|lg$|\d?xl$|screen$)/
const dressed = new WeakMap()
function isDressed(page) {
  if (!dressed.has(page)) {
    const worn = [...walk(page.root)].filter((node) => node.type === 'element').map(classes).filter((list) => list.length)
    const sure = worn.filter((list) => list.some((name) => SURE.test(name))).length
    dressed.set(page, sure >= 5 && sure >= worn.length / 5)
  }
  return dressed.get(page)
}
const isWord = (name) => !isLook(name) && !/^(group|peer|container|prose|dark|contents|clearfix)$/.test(name)

const ROLES = { banner: 'Header', contentinfo: 'Footer', navigation: 'Navigation', main: 'Main', complementary: 'Aside', search: 'Search', dialog: 'Dialog', alertdialog: 'Dialog', tablist: 'Tabs', tabpanel: 'Tab panel', menu: 'Menu', menubar: 'Menu', listbox: 'Choices', list: 'List', listitem: 'Item', table: 'Table', grid: 'Table', row: 'Row', toolbar: 'Toolbar', alert: 'Notice', status: 'Notice', progressbar: 'Progress', radiogroup: 'Choices', separator: 'Line', figure: 'Figure', region: 'Section', group: 'Group' }
const FEW = 14 // elements of a thing that goes by the first words in it
// callBy is what a thing on such a page is called: by its role, the heading over it, or the first words in it.
function callBy(page, node) {
  const role = ROLES[value(node, 'role')]
  if (role) return role
  const inner = [...walk(node)].filter((one) => one !== node && one.type === 'element' && !one.svg)
  if (WORDS[node.tag] && !/^(section|article|aside|form|dialog|li|span|p)$/.test(node.tag)) return null
  const heading = inner.find((one) => /^h[1-6]$/.test(one.tag)) ?? (inner.length < FEW ? inner.find((one) => isText(page.text, one) && /[\p{L}]{2}/u.test(texts(page.text, one))) : null)
  return heading ? clip(texts(page.text, heading), 40) || null : null
}

// nameOf is what a layer is called: the name a person gave it, its component's, what it says, its class, or its tag.
export function nameOf(page, node) {
  const own = value(node, 'data-name') ?? value(node, 'data-component') ?? (node.tag === 'svg' ? value(node, 'data-icon') : null) ?? (isRoot(page, node) ? nameIn(page.path) : null)
  if (own) return own
  const field = /^(input|select|textarea|meter|progress)$/.test(node.tag)
  if (field || isText(page.text, node) || /^(a|button|label|option|summary|legend|caption|h[1-6])$/.test(node.tag)) {
    const words = field ? labelled(page, node) : texts(page.text, node)
    if (words) return clip(words, 40)
  }
  const isBare = isDressed(page)
  // "box-2" is a class that somebody needed one for, and says no more than its kind does.
  const first = classes(node).find((name) => name.replace(/-\d+$/, '') !== slug(kindOf(node)) && (!isBare || isWord(name)))
  const file = node.tag === 'img' && /([^/?#]+?)(\.\w+)?([?#].*)?$/.exec(value(node, 'src') ?? '')?.[1]
  return first || value(node, 'aria-label') || value(node, 'alt') || file || value(node, 'placeholder') || value(node, 'id') || (isBare && callBy(page, node)) || kindOf(node)
}

// classFor is a name for a class of an element: what it is called, or for a box with nothing in it but copies of one component
// what those are.
export function classFor(page, node) {
  const [first, ...more] = elements(node).map((kid) => value(kid, 'data-component'))
  if (first && more.length && more.every((name) => name === first)) return many(first)
  // Of what a text says, the first sentence is enough to know it by.
  return slug(nameOf(page, node).split(/[.!?:;]\s/)[0], 24) || node.tag
}
const many = (name) => (/(x|z|ch|sh|ss)$/.test(name) ? `${name}es` : /s$/.test(name) ? `${name}-list` : `${name.replace(/([^aeiou])y$/, '$1ie')}s`)

const NAME = /^[a-zA-Z_][\w-]*$/
const like = (node) => elements(node.parent).filter((n) => n.tag === node.tag)

// tally counts how often the simplest selectors of a page's elements find one.
const tallies = new WeakMap() // Page -> Map(selector -> how often)
function tally(page) {
  let counts = tallies.get(page)
  if (counts) return counts
  counts = new Map()
  const add = (selector) => counts.set(selector, (counts.get(selector) ?? 0) + 1)
  const before = new Map() // an element -> how many of each tag it has held so far: a list may have thousands of rows
  for (const node of walk(page.body)) {
    if (node.type !== 'element') continue
    add(node.tag)
    if (value(node, 'id')) add(`#${value(node, 'id')}`)
    const names = new Set(classes(node))
    if (!before.has(node.parent)) before.set(node.parent, new Map())
    const held = before.get(node.parent)
    const at = (held.get(node.tag) ?? 0) + 1
    held.set(node.tag, at)
    for (const name of names) {
      add(`.${name}`)
      add(`.${name}:nth-of-type(${at})`)
    }
  }
  tallies.set(page, counts)
  return counts
}

// refOf is a short selector that finds an element in its page and nothing else: what an AI calls it by.
export function refOf(page, node) {
  if (node === page.body) return 'body'
  const counts = tally(page)
  const names = classes(node).filter((name) => NAME.test(name))
  const id = value(node, 'id')
  const same = like(node)
  const at = `:nth-of-type(${same.indexOf(node) + 1})`
  const alone = [...(NAME.test(id ?? '') ? [`#${id}`] : []), ...names.map((name) => `.${name}`), node.tag, ...names.map((name) => `.${name}${at}`)].find((selector) => counts.get(selector) === 1)
  if (alone) return alone
  const name = names.find((one) => same.filter((n) => classes(n).includes(one)).length === 1)
  const own = name ? `.${name}` : same.length > 1 ? `${node.tag}${at}` : node.tag
  // A browser puts the rows of a table into a tbody, whether the file says one or not.
  return !node.parent || node.parent === page.root ? own : `${refOf(page, node.parent)}${node.tag === 'tr' && node.parent.tag === 'table' ? ' ' : ' > '}${own}`
}

// ---- the elements of a page

const top = (nodes) => nodes.filter((node) => !nodes.some((other) => other !== node && inside(node, other)))
// inOrder are the nodes of some keys as they stand in the page, without those inside another of them.
export const inOrder = (page, keys) => top(keys.map((key) => page.node(key)).filter(Boolean)).sort((a, b) => a.start - b.start)

// added are the outermost elements of a page that were not in it before.
export function added(before, after) {
  const list = []
  const look = (node) => {
    for (const child of elements(node)) {
      if (!before.keys.has(child.key)) list.push(child.key)
      else look(child)
    }
  }
  look(after.root)
  return list
}

// does makes an edit in a page and answers the keys of the elements it brought.
export function does(draft, file, edits) {
  const before = draft.page(file)
  draft.edit(file, edits)
  return added(before, draft.page(file))
}

export function insertHtml(draft, file, parentKey, index, html) {
  const page = draft.page(file)
  const parent = page.node(parentKey) ?? page.body
  return does(draft, file, insert(page.text, parent, index, clean(html)))
}

// clean leaves out of pasted or written HTML what is no part of a design: scripts, handlers, the marks of a
// copied page.
export function clean(html) {
  let text = html.replace(/<!--(Start|End)Fragment-->/g, '').replace(/^[\s\S]*?<body[^>]*>|<\/body>[\s\S]*$/gi, '')
  for (;;) {
    const root = parse(text)
    const bad = [...walk(root)].find((n) => n.type === 'element' && (/^(script|meta|base|link)$/.test(n.tag) || n.attrs.some((a) => /^on/.test(a.name))))
    if (!bad) return text.trim()
    const name = bad.attrs.find((a) => /^on/.test(a.name))?.name
    const edits = /^(script|meta|base|link)$/.test(bad.tag) ? cut(text, bad) : setAttr(text, bad, name, null)
    for (const edit of edits) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  }
}

export function removeAll(draft, file, keys) {
  for (const key of inOrder(draft.page(file), keys).map((n) => n.key)) {
    const page = draft.page(file)
    draft.edit(file, cut(page.text, page.node(key)))
  }
}

// moveTo puts elements into another one, before its child number index, in the order they stood.
export function moveTo(draft, file, keys, parentKey, index) {
  let at = index
  for (const key of inOrder(draft.page(file), keys).map((n) => n.key)) {
    const page = draft.page(file)
    const node = page.node(key)
    const parent = page.node(parentKey)
    const now = node.parent === parent ? elements(parent).indexOf(node) : -1
    const edits = place(page.text, node, parent, at)
    if (edits) draft.edit(file, edits)
    // The one that was before the place has left it.
    if (now < 0 || now >= at) at++
  }
}

// copyOf puts a copy of each element after it, and answers their keys.
export function copyOf(draft, file, keys) {
  const made = []
  for (const key of inOrder(draft.page(file), keys).map((n) => n.key)) {
    const html = ownIds(draft, file, outer(draft.page(file).text, draft.page(file).node(key)))
    const page = draft.page(file)
    const node = page.node(key)
    made.push(...does(draft, file, insert(page.text, node.parent, elements(node.parent).indexOf(node) + 1, html)))
  }
  return made
}

// outerOf is the HTML of an element as it reads by itself, without the room its file has before each line.
export function outerOf(page, node) {
  const room = /[ \t]*$/.exec(page.text.slice(0, node.start))[0]
  return room ? outer(page.text, node).replaceAll(`\n${room}`, '\n') : outer(page.text, node)
}

// beside says that elements stand side by side, with nothing between them: they can be put into one.
export function beside(page, keys) {
  const nodes = inOrder(page, keys)
  if (!nodes.length || nodes.some((n) => n.parent !== nodes[0].parent)) return false
  const kids = elements(nodes[0].parent)
  return nodes.every((n, i) => i === 0 || kids.indexOf(n) === kids.indexOf(nodes[i - 1]) + 1)
}

// group puts elements into a new box and answers its key. Those that stand apart are brought together first.
export function group(draft, file, keys, open = '<div>', close = '</div>') {
  const nodes = inOrder(draft.page(file), keys)
  if (!nodes.length) return null
  const from = new Set(nodes.map((node) => node.parent.key))
  if (!beside(draft.page(file), keys)) {
    const first = nodes[0]
    let at = elements(first.parent).indexOf(first) + 1
    for (const { key } of nodes.slice(1)) {
      const page = draft.page(file)
      const edits = place(page.text, page.node(key), page.node(first.parent.key), at++)
      if (edits) draft.edit(file, edits)
    }
  }
  const page = draft.page(file)
  const made = does(draft, file, wrap(page.text, inOrder(page, keys), open, close))[0] ?? null
  for (const key of from) {
    for (let node = draft.page(file).node(key); node && isHollow(draft.page(file).text, node); ) {
      const { parent } = node
      removeAll(draft, file, [node.key])
      node = draft.page(file).node(parent.key)
    }
  }
  return made
}

// isHollow says that a box was only there to hold what is no longer in it: it would still take a gap beside it.
const PAINT = /(?:^|;)\s*(?:background|border|box-shadow|outline|mask|(?:backdrop-)?filter)\b/
const isHollow = (text, node) =>
  /^(div|span)$/.test(node.tag) && !elements(node).length && !/\S/.test(text.slice(node.open, node.close)) && node.attrs.every(({ name }) => name === 'style') && !PAINT.test(value(node, 'style') ?? '')

// ungroup takes a box away and answers the keys of what was in it.
export function ungroup(draft, file, key) {
  const page = draft.page(file)
  const node = page.node(key)
  const kids = elements(node).map((n) => n.key)
  draft.edit(file, unwrap(page.text, node))
  return kids
}

// ---- frames

// frameFile is a free file for a frame of that name.
export const frameFile = (draft, title) => `frames/${unique(slug(title) || 'frame', (name) => draft.has(`frames/${name}.html`))}.html`
const frameId = (draft, title) => unique(slug(title) || 'frame', (id) => draft.data.frames.some((f) => f.id === id))
export const GAP = 120 // px between two frames
export const ROW = 160 // px between two rows of them

// spotFor is a free place for a frame of a size: right of a frame, or of them all; under says under the frame.
// On a board of several pages it is one of the page that the other frame is on, or that is drawn on.
export function spotFor(draft, size, beside = null, { under = false, page = draft.onto } = {}) {
  const frames = on(draft, draft.data.frames, pageOf(draft, beside ?? { page }))
  if (!frames.length) return { x: 0, y: 0 }
  const row = beside ?? frames.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x > a.x) ? b : a))
  const spot = under ? { x: row.x, y: row.y + row.height + ROW } : { x: row.x + row.width + GAP, y: row.y }
  for (;;) {
    const hit = frames.find((f) => f.x < spot.x + size.width + GAP / 2 && f.x + f.width + GAP / 2 > spot.x && f.y < spot.y + size.height && f.y + f.height > spot.y)
    if (!hit) return spot
    spot.x = hit.x + hit.width + GAP
  }
}

const blank = (title, links) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>
${links.map((path) => `    <link rel="stylesheet" href="../${path}" />\n`).join('')}    <style>
    </style>
  </head>
  <body>
  </body>
</html>
`

// addFrame makes a frame, with a page of its own when no file is given, and answers its id. page is the page of the board that it
// is on, the one that is drawn on where none is said.
export function addFrame(draft, { title, width, height, x, y, file, html, note, guides, grid, index, page = draft.onto }) {
  const id = frameId(draft, title)
  const path = file ?? frameFile(draft, title)
  if (!file || html !== undefined) draft.write(path, html ?? blank(title, [...systemSheets(draft), ...['tokens.css', 'components.css'].filter((p) => draft.text(p) !== null)]))
  const there = pageOf(draft, { page })
  const spot = x === undefined ? spotFor(draft, { width, height }, null, { page: there }) : { x, y }
  draft.addFrame({ id, title, file: path, x: spot.x, y: spot.y, width, height, note, guides, grid, page: there === pagesOf(draft)[0]?.id ? undefined : (there ?? undefined) }, index)
  return id
}

// copyFrame makes a copy of a frame beside it, with a page of its own, or showing the same page at another
// size (same), and answers its id.
export function copyFrame(draft, id, { same = false, file, ...more } = {}) {
  const { frames } = draft.data
  const frame = frames.find((f) => f.id === id)
  const index = frames.indexOf(frame) + 1
  const size = { width: more.width ?? frame.width, height: more.height ?? frame.height }
  const title = more.title ?? (same ? frame.title : `${frame.title} copy`)
  // At another width its guides would stand elsewhere on the page, and it has the columns that such a width has.
  const guides = size.width === frame.width ? frame.guides : undefined
  const grid = frame.grid && size.width !== frame.width ? gridFor(size) : frame.grid
  return addFrame(draft, { ...size, ...(more.x === undefined ? spotFor(draft, size, frame) : { x: more.x, y: more.y }), title, guides, grid, index, page: pageOf(draft, frame), ...(same || file ? { file: file ?? frame.file } : { html: draft.text(frame.file) ?? undefined }) })
}

// copyFrames copies several frames: two that show one page at two sizes still do, and links between them lead from copy
// to copy. It answers the ids.
export function copyFrames(draft, ids) {
  const files = new Map() // a page -> its copy
  const fileOf = (id) => draft.data.frames.find((frame) => frame.id === id).file
  const made = ids.map((id) => {
    const from = fileOf(id)
    const to = copyFrame(draft, id, { file: files.get(from) })
    files.set(from, fileOf(to))
    return to
  })
  relink(draft, files)
  return made
}

// relink has pages that were copied together lead to each other where those they are copies of did: files says which is
// whose copy.
export function relink(draft, files) {
  for (const file of new Set(files.values())) draft.write(file, inHtml(draft.text(file), leads(file, file, files)))
}

// setHeight gives a frame another height. What stands under it makes room, a row at a time, so that a row stays one.
export function setHeight(draft, id, height) {
  const { frames } = draft.data
  const frame = frames.find((f) => f.id === id)
  const [was, now] = [frame.y + frame.height, frame.y + height]
  draft.set(id, { height })
  const under = on(draft, frames, pageOf(draft, frame)).filter((f) => f !== frame && f.y >= was)
  const near = Math.min(...under.filter((f) => f.x < frame.x + frame.width && f.x + f.width > frame.x).map((f) => f.y))
  if (now + ROW / 2 <= near || near === Infinity) return
  for (const f of under) draft.set(f.id, { y: f.y + now - was })
}

// ---- the element itself

// rename calls a layer something; its own name goes with an empty one.
export function rename(draft, file, key, name) {
  const page = draft.page(file)
  draft.edit(file, setAttr(page.text, page.node(key), 'data-name', name.trim() || null))
}

export function setAttribute(draft, file, key, name, to) {
  const page = draft.page(file)
  draft.edit(file, setAttr(page.text, page.node(key), name, to))
}

// What a person locked stays as it is: the pointer goes past it on the canvas, and an AI leaves it alone.
const LOCKED = 'data-locked'
const hasLock = (node) => node.type === 'element' && value(node, LOCKED) !== null

// locksOf are the locked elements that a node is or stands in, the innermost first.
export function locksOf(node) {
  const list = []
  for (let up = node; up; up = up.parent) if (hasLock(up)) list.push(up)
  return list
}
export const isLocked = (node) => locksOf(node).length > 0

// lockIn is the first locked element that a node is or holds; null for none.
export const lockIn = (node) => find(node, hasLock)

export const setLocked = (draft, file, key, on) => setAttribute(draft, file, key, LOCKED, on)

// unlockIn takes every lock away from an element and what is in it: a copy that an AI made is its own to change.
export function unlockIn(draft, file, key) {
  for (;;) {
    const page = draft.page(file)
    const lock = lockIn(page.node(key) ?? page.root)
    if (!lock) return
    setLocked(draft, file, lock.key, false)
  }
}

// unlocked is HTML without its locks.
export function unlocked(html) {
  let page = Page.of(html)
  for (let lock = lockIn(page.root); lock; lock = lockIn(page.root)) page = page.edit(setAttr(page.text, lock, LOCKED, null))
  return page.text
}

export function setHtml(draft, file, key, html) {
  const page = draft.page(file)
  draft.edit(file, setInner(page.text, page.node(key), html))
}

export function replaceWith(draft, file, key, html) {
  const page = draft.page(file)
  draft.edit(file, replace(page.text, page.node(key), clean(html)))
}

// addressOf is how one page of a board says where another one is. The design system, which other boards use too, says nothing of
// what is this board's own.
export function addressOf(from, to) {
  if (isShared(from) && !isShared(to)) throw new Error(`The design system cannot use ${to}, which is this board’s own: bring that into the design system first`)
  return wayTo(from, to)
}
function wayTo(from, to) {
  const a = from.split('/').slice(0, -1)
  const b = to.split('/')
  while (a.length && b.length > 1 && a[0] === b[0]) {
    a.shift()
    b.shift()
  }
  return [...a.map(() => '..'), ...b.map(encodeURIComponent)].join('/')
}

// isUsed says whether a page or a stylesheet of a board loads a file of it: a picture, a font.
export function isUsed(board, path) {
  const loads = (text, name) => text.split(name).slice(0, -1).some((before) => !/[\w.%-]$/.test(before))
  return [...board.texts].some(([file, text]) => {
    if (!/\.(html|css)$/.test(file) || (isShared(file) && !isShared(path))) return false
    const names = isShared(file) ? [path.slice(SHARED.length)] : [path]
    return names.flatMap((name) => [name, name.split('/').map(encodeURIComponent).join('/')]).some((name) => loads(text, name))
  })
}

// within gives the path in the board that an address in one of its files leads to; null when it leads out. A file of the
// project's design system has one too (SHARED of board.js).
export function within(from, address) {
  const plain = address.trim()
  if (!plain || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(plain)) return null
  const parts = from.split('/').slice(0, -1)
  for (const part of plain.replace(/[?#].*$/, '').split('/')) {
    if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  try {
    const path = decodeURIComponent(parts.join('/'))
    return /(^|\/)\.\.(\/|$)/.test(isShared(path) ? path.slice(SHARED.length) : path) ? null : path
  } catch {
    return null
  }
}

// linkOf is the link an element is, or stands in.
export function linkOf(node) {
  for (let at = node; at; at = at.parent) if (at.type === 'element' && at.tag === 'a') return at
  return null
}

// sender is the button that sends a form.
const sender = (form) => find(form, (n) => n.tag === 'button' && !/^(button|reset)$/i.test(value(n, 'type') ?? '')) ?? find(form, (n) => n.tag === 'input' && value(n, 'type') === 'submit')

// linksOf lists where a page leads: {key, address}: its links, and its forms, each by the button that sends it.
export function linksOf(page) {
  const list = []
  for (const node of walk(page.body)) {
    const address = node.type === 'element' && value(node, { a: 'href', form: 'action', button: 'formaction' }[node.tag])
    if (address) list.push({ key: (node.tag === 'form' ? (sender(node) ?? node) : node).key, address })
  }
  return list
}

// containerOf is the element that takes what is put at one: itself, or the nearest around it that does.
export function containerOf(page, key) {
  for (let node = page.node(key) ?? page.body; node; node = node.parent) if (inside(node, page.body) && takes(page.text, node)) return node
  return page.body
}

