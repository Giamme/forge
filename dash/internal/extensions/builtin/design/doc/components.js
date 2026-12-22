// components.js: the components of a board. Each is a page of its own in components/, with the thing itself
// in its body, and what dresses it in components.css. A frame has copies of it: elements that say which one
// they are (data-component). When the component changes, its copies follow and keep what is their own: their
// words, pictures, links, and what was styled on them.
import * as css from './css.js'
import { slug, unique } from './board.js'
import { pack } from './carry.js'
import { unlocked } from './edit.js'
import { attr, classes, elements, insert, isText, outer, Page, replace, setAttr, value, walk } from './markup.js'
import { addRule, classNames, selectorOf } from './style.js'

export const SHEET = 'components.css'
const FILE = /^components\/([A-Za-z0-9_-][A-Za-z0-9._-]*)\.html$/
// What a copy may say for itself, wherever it stands in it.
const OWN = ['src', 'srcset', 'alt', 'href', 'value', 'placeholder', 'checked', 'disabled', 'selected', 'title', 'aria-label', 'data-locked', 'style']
// What of an element's style is about its place, not its look: a copy's, not the component's.
const PLACE = /^(position|inset|left|top|right|bottom|margin(-.*)?|z-index|align-self|justify-self|flex|flex-(grow|shrink|basis)|order|grid-(row|column|area)(-.*)?|rotate)$/

export const nameIn = (path) => FILE.exec(path)?.[1] ?? null
export const fileOf = (name) => `components/${name}.html`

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

// linkSheet has a page link a stylesheet of its board, before what the page says itself.
export function linkSheet(draft, file, path) {
  const page = draft.page(file)
  const links = [...walk(page.root)].filter((n) => n.type === 'element' && n.tag === 'link' && /stylesheet/i.test(value(n, 'rel') ?? ''))
  const depth = file.split('/').length - 1
  const href = `${'../'.repeat(depth)}${path}`
  if (links.some((n) => value(n, 'href')?.replace(/^\.\//, '') === href)) return
  const html = `<link rel="stylesheet" href="${href}" />`
  const { head } = page
  if (links.length) {
    const last = links.at(-1)
    draft.edit(file, insert(page.text, last.parent, elements(last.parent).indexOf(last) + 1, html))
  } else if (head) {
    const first = elements(head).findIndex((n) => n.tag === 'style')
    draft.edit(file, insert(page.text, head, first < 0 ? Infinity : first, html))
  } else {
    const at = elements(page.root)[0]?.start ?? 0
    draft.edit(file, [{ start: at, end: at, text: `${html}\n` }])
  }
}

// tokensFile is the sheet of the board's tokens, which every page links: a new one where there is none.
export function tokensFile(draft) {
  const { tokensPath, texts } = draft.board
  if (tokensPath) return tokensPath
  for (const file of texts.keys()) if (file.endsWith('.html') && draft.text(file) !== null) linkSheet(draft, file, 'tokens.css')
  return 'tokens.css'
}

const page = (name, links, html) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${name}</title>
${links.map((path) => `    <link rel="stylesheet" href="../${path}" />\n`).join('')}  </head>
  <body>
${html
  .split('\n')
  .map((line) => (line ? `    ${line}` : line))
  .join('\n')}
  </body>
</html>
`

// markupOf is the HTML of a component for a copy, with its name on it. What is locked in the component is not in
// its copies: each has locks of its own.
export function markupOf(one) {
  const copy = Page.of(unlocked(outer(one.page.text, one.node)))
  return copy.edit(setAttr(copy.text, elements(copy.root)[0], 'data-component', one.name)).text
}

const without = (style, test) => css.inline(style).items.filter((d) => d.kind === 'decl' && test(d.name)).map((d) => `${d.name}: ${d.value}${d.important ? ' !important' : ''}`).join('; ')

// makeComponent makes an element of a frame a component, and the element its first copy: what its page said
// of its look goes to components.css. It answers the component's name.
export function makeComponent(draft, view, key, title) {
  const { file } = view
  const taken = componentsOf(draft).map((one) => one.name)
  const name = unique(slug(title, 40) || 'component', (n) => taken.includes(n))
  const packed = pack(view, [key])
  if (draft.text(SHEET) === null) draft.write(SHEET, '')
  let made = Page.of(packed.dressed)
  const root = () => elements(made.root)[0]
  const own = value(root(), 'style') ?? ''
  const place = without(own, (prop) => PLACE.test(prop))
  // What stood on its tags becomes rules, each by a class.
  const used = classNames(draft)
  for (const { key: at } of [root(), ...walk(root())].filter((n) => n.type === 'element')) {
    const node = made.node(at)
    const style = value(node, 'style')
    if (style === null) continue
    const top = node === root()
    const decls = css.inline(top ? without(style, (prop) => !PLACE.test(prop)) : style).items.filter((d) => d.kind === 'decl')
    made = made.edit(setAttr(made.text, node, 'style', null))
    if (!decls.length) continue
    const id = unique(top ? name : `${name}-${slug(classes(node)[0] ?? node.tag)}`, (n) => used.has(n))
    used.add(id)
    made = made.edit(setAttr(made.text, made.node(at), 'class', [...classes(made.node(at)), id].join(' ')))
    addRule(draft, file, `.${id}`, Object.fromEntries(decls.map((d) => [d.name, d.value])), SHEET)
  }
  for (const attribute of ['id', 'data-component']) made = made.edit(setAttr(made.text, root(), attribute, null))
  moveRules(draft, file, packed.rules)
  const links = [draft.board.tokensPath, SHEET].filter(Boolean)
  draft.write(fileOf(name), page(name, links, unlocked(made.text)))
  linkSheet(draft, file, SHEET)
  const now = draft.page(file)
  let copy = Page.of(made.text)
  copy = copy.edit(setAttr(copy.text, elements(copy.root)[0], 'data-component', name))
  if (place) copy = copy.edit(setAttr(copy.text, elements(copy.root)[0], 'style', place))
  draft.edit(file, replace(now.text, now.node(key), copy.text))
  return name
}

// moveRules takes rules of a page's own to components.css, where the page finds them again.
function moveRules(draft, file, rules) {
  const there = new Set()
  for (const rule of css.walk(css.parse(draft.text(SHEET)).items)) if (rule.kind === 'rule') there.add(selectorOf(rule))
  for (const { path, selector, wraps, decls } of rules) {
    if (path) continue
    if (!wraps.length && !there.has(selector)) addRule(draft, file, selector, Object.fromEntries(decls), SHEET)
    if (wraps.length) continue
    for (const node of [...walk(draft.page(file).root)].filter((n) => n.type === 'element' && n.tag === 'style')) {
      const sheet = draft.sheet(file, node)
      const rule = [...css.walk(css.parse(sheet.text).items)].find((r) => r.kind === 'rule' && !r.parent && selectorOf(r) === selector)
      if (!rule) continue
      sheet.edit(css.dropBlock(sheet.text, rule))
      break
    }
  }
}

const nth = (node) => elements(node.parent).filter((n) => n.tag === node.tag).indexOf(node)
// like is the element that stands in another copy where a node does in its own.
const like = (node, other) => (other && elements(other).find((n) => n.tag === node.tag && nth(n) === nth(node))) ?? null
const inner = (page, node) => page.text.slice(node.open, node.close)
const wordsIn = (page, node) => node.children.filter((child) => child.type === 'text' && /\S/.test(page.text.slice(child.start, child.end)))
// shape is what an element holds, without its words.
const shape = (page, node) => node.children.filter((child) => child.type === 'element' || wordsIn(page, node).includes(child)).map((child) => child.tag ?? '#').join(' ')

// follow writes a component's markup anew for a copy. What the copy says otherwise than the component did
// before (was, when it is known) is its own, and stays.
function follow(markup, was, from, copy) {
  let made = Page.of(markup)
  const before = was && Page.of(was)
  const meet = (key, other, old, top) => {
    const node = () => made.node(key)
    for (const name of [...OWN, ...(top ? ['id', 'data-name'] : [])]) {
      const [mine, theirs] = [attr(other, name), old && attr(old, name)]
      if (old ? mine?.value !== theirs?.value : mine) made = made.edit(setAttr(made.text, node(), name, mine ? mine.value : null))
    }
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
  if (!one) throw new Error('its component is not on the board any more')
  let made = Page.of(markupOf(one))
  const place = without(value(node, 'style') ?? '', (prop) => PLACE.test(prop))
  if (place) made = made.edit(setAttr(made.text, elements(made.root)[0], 'style', place))
  draft.edit(file, replace(now.text, node, made.text))
}

export function detach(draft, file, key) {
  const now = draft.page(file)
  draft.edit(file, setAttr(now.text, now.node(key), 'data-component', null))
}

// dropComponent takes a component away; its copies stay as they are, and are none any more.
export function dropComponent(draft, name) {
  for (const { file, key } of copiesOf(draft, name)) detach(draft, file, key)
  for (const frame of draft.data.frames.filter((f) => f.file === fileOf(name))) draft.dropFrame(frame.id)
  draft.write(fileOf(name), null)
}

