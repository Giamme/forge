// making.js: a component made of an element of a frame. The thing itself goes to a page of its own, and what dresses it
// to components.css, under classes that nothing else on the board wears: so its copies look the same on every page, and
// follow it, and nothing else does.
import * as css from './css.js'
import { slug, unique } from './board.js'
import { componentsOf, fileOf, PLACE } from './components.js'
import { around, classesIn, dressing, lasts, moves, renamed, written } from './dress.js'
import { unlocked, within } from './edit.js'
import { linkSheet, SHEET } from './links.js'
import { attr, classes, escapeText, indented, outer, Page, replace, setAttr, value, walk } from './markup.js'
import { addBlock, addRule, classNames, ruleAt } from './style.js'

const pageOf = (name, links, html) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeText(name)}</title>
${links.map((path) => `    <link rel="stylesheet" href="../${path}" />\n`).join('')}  </head>
  <body>
    ${indented(html, '    ')}
  </body>
</html>
`

const isElement = (node) => node.type === 'element'
// A browser gives these a margin of its own.
const APART = /^(p|h[1-6]|ul|ol|dl|menu|blockquote|figure|pre|hr)$/
const asText = (decls) => decls.map((decl) => `${decl.name}: ${written(decl)}`).join('; ')
// last keeps of declarations of the same thing the one that holds.
const last = (decls) => [...new Map(decls.map((decl) => [decl.name, decl])).values()]

// makeComponent makes an element of a frame a component, and the element its first copy. It answers the component's
// name.
export function makeComponent(draft, view, key, title) {
  const { file, page: from } = view
  const node = from.node(key)
  const taken = componentsOf(draft).map((one) => one.name)
  const name = unique(slug(title, 40) || 'component', (n) => taken.includes(n))
  const { rules, own, moved, motion } = dressing(view, [node], { tags: false })
  const mine = rules.filter((rule) => !rule.path)
  const used = classNames(draft)
  const fresh = (base) => {
    const id = unique(base, (one) => used.has(one))
    used.add(id)
    return id
  }

  const made = Page.of(outer(from.text, node))
  const isCopy = (at) => at.type === 'element' && at.parent.type === 'element' && (value(at, 'data-component') !== null || isCopy(at.parent))
  const all = [...walk(made.root)].filter(isElement).map((n, i) => ({ node: n, top: !i, copy: isCopy(n), names: classes(n) }))
  const others = elsewhere(draft, file, node)
  const names = namesFor({ all, mine, rules, others }, name, fresh)
  for (const one of all) if (!one.copy) one.names = one.names.flatMap((it) => names.get(it) ?? [it])
  const [root] = all
  const sole = (it) => !others.has(it) && !names.has(it) && all.filter((one) => one.names.includes(it)).length === 1
  // The class that is the component's alone: what is said of all in it goes by that.
  const theirs = () => (root.name ??= root.names.find((it) => [...names.values()].some((list) => list.at(-1) === it) || (it === name && sole(it))) ?? fresh(name))

  const acts = new Map(motion.filter((one) => !one.path && draft.text(SHEET)?.includes(`@keyframes ${one.name}`)).map((one) => [one.name, fresh(`${name}-${one.name}`)]))
  const say = (selector, decls, wraps = []) => {
    const said = decls.map((decl) => [decl.name, moves(decl) ? written(decl).replace(/[^\s,]+/g, (word) => acts.get(word) ?? word) : written(decl)])
    if (said.length) addRule(draft, file, selector, Object.fromEntries(said), SHEET, wraps)
  }
  if (draft.text(SHEET) === null) draft.write(SHEET, '')
  for (const { name: act, path, text } of motion) if (!path) addBlock(draft, file, () => (acts.has(act) ? text.replace(act, acts.get(act)) : text), SHEET, [])
  for (const { parts, wraps, decls } of mine) {
    const held = parts.map((part) => ({ ...part, text: renamed(part.text, new Map([...names].map(([was, is]) => [was, is.at(-1)]))) }))
    say(around(held, parts.every((part) => part.named) ? null : theirs()), decls, wraps)
  }
  // What stood on its tags, and what only their place said of them, becomes rules, each by a class.
  const says = new Map(own.map((one) => [one.at, one.says]))
  const same = new Map()
  let place = []
  for (const [i, one] of all.entries()) {
    const style = css.inline(value(one.node, 'style') ?? '').items.filter((item) => item.kind === 'decl')
    const placed = says.get(i) ?? []
    const words = last([...placed.filter(lasts).flatMap((entry) => entry.left), ...style])
    const more = placed.filter((entry) => !lasts(entry))
    let look = words
    if (one.top) {
      // How far it is from others is each copy's to say: none, while it says nothing.
      const none = APART.test(one.node.tag) ? [{ name: 'margin', value: '0' }] : []
      place = words.filter((decl) => PLACE.test(decl.name) && !none.some((it) => it.name === decl.name && it.value === decl.value))
      look = [...none, ...words.filter((decl) => !PLACE.test(decl.name))]
    }
    if (!look.length && !more.length) continue
    const base = `${name}-${slug(one.names[0] ?? one.node.tag)}`
    const what = JSON.stringify([base, look.map((decl) => [decl.name, written(decl)]), more])
    const known = same.get(what)
    const id = one.top ? theirs() : (known ?? one.names.find(sole) ?? fresh(base))
    if (!one.names.includes(id)) one.names = [...one.names, id]
    if (known) continue
    same.set(what, id)
    say(`.${id}`, look)
    for (const entry of more) say(`.${id}${entry.state}`, entry.left, entry.wraps)
  }
  if (root.name && !root.names.includes(root.name)) root.names = [...root.names, root.name]

  const dress = (more) => css.apply(made.text, all.flatMap((one) => [...(one.names.join(' ') === classes(one.node).join(' ') ? [] : setAttr(made.text, one.node, 'class', one.names.join(' ') || null)), ...more(one)]))
  const bare = dress(({ node: n, top }) => [...setAttr(made.text, n, 'style', null), ...(top ? ['id', 'data-component'].flatMap((it) => setAttr(made.text, n, it, null)) : []), ...addresses(made.text, n, file)])
  const copy = dress(({ node: n, top }) => [...setAttr(made.text, n, 'style', (top && asText(place)) || null), ...(top ? setAttr(made.text, n, 'data-component', name) : [])])
  const links = [...new Set(view.sheets.map((sheet) => sheet.path).filter((path) => path && path !== SHEET))]
  draft.write(fileOf(name), pageOf(name, [...links, SHEET], unlocked(bare)))
  linkSheet(draft, file, SHEET)
  const now = draft.page(file)
  draft.edit(file, replace(now.text, now.node(key), copy))
  for (const rule of [...moved].reverse()) drop(draft.sheet(file, rule.sheet.node), rule)
  return name
}

// namesFor gives the classes of a component's elements that cannot stay as they are the ones they get: {name: [...]}. One
// that something else wears, or that another page says something of, stays with that; and one that a sheet of the whole
// board says something of is worn beside the new one.
function namesFor({ all, mine, rules, others }, name, fresh) {
  const inParts = (list) => new Set(list.flatMap((rule) => rule.parts.flatMap((part) => classesIn(part.text))))
  const said = inParts(mine)
  const shared = inParts(rules.filter((rule) => rule.path))
  const names = new Map()
  for (const { copy, top, names: list } of all) {
    if (copy) continue
    for (const [i, one] of list.entries()) {
      if (!said.has(one) || names.has(one) || !(others.has(one) || shared.has(one))) continue
      const id = fresh(top && !i ? name : `${name}-${one}`)
      names.set(one, shared.has(one) ? [one, id] : [id])
    }
  }
  return names
}

// elsewhere are the classes that are worn or named on a board outside an element: on the pages, and in what every page
// says itself but its own.
function elsewhere(draft, file, node) {
  const found = new Set()
  for (const path of draft.board.texts.keys()) {
    if (!path.endsWith('.html') || draft.text(path) === null) continue
    const page = draft.page(path)
    const skip = path === file ? page.node(node.key) : null
    const look = (at) => {
      if (at === skip) return
      if (isElement(at)) for (const name of classes(at)) found.add(name)
      if (at.tag === 'style' && path !== file) for (const name of classesIn(page.text.slice(at.open, at.close).replace(/\{[^{}]*\}/g, '{}'))) found.add(name)
      for (const child of at.children ?? []) look(child)
    }
    look(page.root)
  }
  return found
}

// addresses has what leads to a page beside a frame lead there from the component's own page, too.
function addresses(text, node, file) {
  return ['href', 'src', 'action'].flatMap((name) => {
    const has = attr(node, name)
    const path = has && !has.value.startsWith('../') ? within(file, has.value) : null
    return path ? setAttr(text, node, name, `../${path}${/[?#].*$/.exec(has.value)?.[0] ?? ''}`) : []
  })
}

// drop takes a rule that moved out of its sheet; left are selectors of it that stay.
function drop(sheet, { n, left }) {
  let rule = ruleAt(sheet.text, n)
  if (!rule) return
  if (left.length) return rule.parent ? undefined : sheet.edit([{ start: rule.start, end: rule.to, text: left.join(', ') }])
  if (rule.items.some((item) => item.kind !== 'decl')) return sheet.edit([...new Set(rule.items.filter((item) => item.kind === 'decl').map((item) => item.name))].flatMap((name) => css.dropDecl(sheet.text, rule, name)))
  while (rule.parent?.items.length === 1) rule = rule.parent
  // Between two others on one line, a space stays.
  const [edit] = css.dropBlock(sheet.text, rule)
  const inLine = /\S/.test(sheet.text[edit.start - 1] ?? '\n') && /\S/.test(sheet.text[edit.end] ?? '\n')
  sheet.edit([{ ...edit, text: inLine ? ' ' : edit.text }])
}
