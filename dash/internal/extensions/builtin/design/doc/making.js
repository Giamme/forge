// making.js: a component made of an element of a frame. The thing itself goes to a page of its own, and what dresses it
// to components.css, under classes that nothing else on the board wears: so its copies look the same on every page, and
// follow it, and nothing else does.
import { inCss, inHtml, leads } from './addresses.js'
import { layersOf } from './cascade.js'
import * as css from './css.js'
import { plainest } from './alike.js'
import { isShared, SHARED, slug, unique } from './board.js'
import { become, componentsOf, fileOf, isSpot } from './components.js'
import { homeOf } from './home.js'
import { asWords, dressing, find, last, lasts, moves, rulesIn, wornBy, written } from './dress.js'
import { addressOf, unlocked } from './edit.js'
import { linkSheet } from './links.js'
import { sayEach } from './looks.js'
import { attr, classes, elements, escapeText, indented, outer, Page, replace, setAttr, value, walk } from './markup.js'
import { around, classesIn, classNamed, compounds, lasting, renamed } from './selector.js'
import { addBlock, addRule, classNames, dropRule } from './style.js'
import { nameFor } from './utility.js'

// pageOf is the page of a component: links are the addresses of the sheets that it links.
export const pageOf = (name, links, html) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeText(name)}</title>
${links.map((address) => `    <link rel="stylesheet" href="${address}" />\n`).join('')}  </head>
  <body>
    ${indented(html, '    ')}
  </body>
</html>
`

const isElement = (node) => node.type === 'element'
// A browser gives these a margin of its own.
const APART = /^(p|h[1-6]|ul|ol|dl|dd|menu|blockquote|figure|fieldset|pre|hr)$/
const ofPlace = (decl) => isSpot(decl.name, decl.value)
const asText = (decls) => decls.map((decl) => `${decl.name}: ${written(decl)}`).join('; ')
// makeComponent makes an element of a frame a component, and the element its first copy. kin are the keys of others on the
// page that are built like it (alike.js) and become copies too, and more those on other pages: [{view, keys}]. It answers the
// component's name. What is made of a part of the design system's is one of that, too.
export function makeComponent(draft, view, key, title, kin = [], more = []) {
  const { file, page: from } = view
  const node = from.node(key)
  const like = kin.map((one) => from.node(one))
  const taken = componentsOf(draft).map((one) => one.name)
  const name = unique(slug(title, 40) || 'component', (n) => taken.includes(n))
  const home = `${isShared(file) ? SHARED : ''}${fileOf(name)}`
  const sheet = homeOf(home)
  const { rules, own, moved, motion } = dressing(view, [node], { tags: false, kin: like })
  // Where it stands is its copy's to say.
  const mine = rules.filter((rule) => !rule.path).map((rule) => (rule.parts.every((part) => part.outer) ? { ...rule, decls: rule.decls.filter((decl) => !ofPlace(decl)) } : rule))
  const used = classNames(draft)
  const fresh = (base) => {
    const id = unique(classNamed(base, node.tag), (one) => used.has(one))
    used.add(id)
    return id
  }

  const whole = outer(from.text, node)
  const made = Page.of(partless(whole, rules))
  const isPartless = made.text !== whole
  const isCopy = (at) => at.type === 'element' && at.parent.type === 'element' && (value(at, 'data-component') !== null || isCopy(at.parent))
  const all = [...walk(made.root)].filter(isElement).map((n, i) => ({ node: n, top: !i, copy: isCopy(n), names: classes(n) }))
  const others = elsewhere(draft, file, [node, ...like])
  const names = namesFor({ all, mine, rules, others }, name, fresh)
  for (const it of placing(view, all)) names.set(it, [])
  const calls = new Map([...names].filter(([, is]) => is.length).map(([was, is]) => [was, is.at(-1)]))
  for (const one of all) if (!one.copy) one.names = one.names.flatMap((it) => names.get(it) ?? [it])
  const [root] = all
  const isAlone = (it) => all.filter((one) => one.names.includes(it)).length === 1
  const sole = (it) => nameFor(view, [it]) !== null && !others.has(it) && !names.has(it) && isAlone(it)
  // The class that is the component's alone: what is said of all in it goes by that.
  const theirs = () => (root.name ??= root.names.find((it) => isAlone(it) && [...names.values()].some((list) => list.at(-1) === it) || (it === name && sole(it))) ?? fresh(name))

  const acts = new Map(motion.filter((one) => !one.path && draft.text(sheet)?.includes(`@keyframes ${one.name}`)).map((one) => [one.name, fresh(`${name}-${one.name}`)]))
  const there = leads(file, sheet)
  const say = (selector, decls, wraps = []) => {
    const said = decls.map((decl) => [decl.name, moves(decl) ? written(decl).replace(/[^\s,]+/g, (word) => acts.get(word) ?? word) : inCss(written(decl), there)])
    if (said.length) addRule(draft, file, selector, Object.fromEntries(said), sheet, wraps, { inTurn: true })
  }
  if (draft.text(sheet) === null) draft.write(sheet, '')
  if (mine.some(({ wraps }) => wraps.some((wrap) => wrap.startsWith('@layer')))) inTurns(draft, sheet, layersOf(view.sheets).names)
  for (const { name: act, path, text } of motion) if (!path) addBlock(draft, file, () => inCss(acts.has(act) ? text.replace(act, acts.get(act)) : text, there), sheet, [])
  for (const { parts, wraps, decls } of mine) {
    const held = parts.map((part) => ({ ...part, text: renamed(part.text, calls) }))
    say(around(held, parts.every((part) => part.named) ? null : theirs()), decls, wraps)
  }
  // What stood on its tags, and what only their place said of them, becomes rules, each by a class.
  const says = new Map(own.map((one) => [one.at, one.says]))
  const same = new Map()
  for (const [i, one] of all.entries()) {
    const style = css.inline(value(one.node, 'style') ?? '').items.filter((item) => item.kind === 'decl')
    const placed = says.get(i) ?? []
    let look = last([...placed.filter(lasts).flatMap((entry) => entry.left), ...style])
    let more = placed.filter((entry) => !lasts(entry))
    if (one.top) {
      look = [...firstOf(view, node), ...look.filter((decl) => !ofPlace(decl))]
      more = more.map((entry) => ({ ...entry, left: entry.left.filter((decl) => !ofPlace(decl)) })).filter((entry) => entry.left.length)
    }
    if (!look.length && !more.length) continue
    const base = `${name}-${slug(nameFor(view, one.names) ?? one.node.tag)}`
    const what = JSON.stringify([base, look.map((decl) => [decl.name, written(decl)]), more])
    const known = same.get(what)
    // Those that say the same share a class that says nothing else: what one of them has for itself alone stays its own.
    const its = one.top ? theirs() : (known ?? one.names.find(sole))
    const id = its ?? fresh(base)
    if (!one.names.includes(id)) one.names = [...one.names, id]
    if (known) continue
    if (!its) same.set(what, id)
    say(`.${id}`, look)
    for (const entry of more) say(`.${id}${entry.state}`, entry.left, entry.wraps)
  }
  if (root.name && !root.names.includes(root.name)) root.names = [...root.names, root.name]

  const dress = (more) => css.apply(made.text, all.flatMap((one) => [...(one.names.join(' ') === classes(one.node).join(' ') ? [] : setAttr(made.text, one.node, 'class', one.names.join(' ') || null)), ...more(one)]))
  const bare = dress(({ node: n, top }) => [...setAttr(made.text, n, 'style', null), ...(top ? ['id', 'data-component'].flatMap((it) => setAttr(made.text, n, it, null)) : [])])
  const spots = css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl' && ofPlace(item))
  const copy = dress(({ node: n, top }) => [...setAttr(made.text, n, 'style', (top && asText(spots)) || null), ...(top ? setAttr(made.text, n, 'data-component', name) : [])])
  const links = [...new Set(view.sheets.filter((one) => !one.via).map((one) => one.path).filter((path) => path && path !== sheet))]
  draft.write(home, pageOf(name, [...links, sheet].map((path) => addressOf(home, path)), unlocked(inHtml(bare, leads(file, home)))))
  linkSheet(draft, file, sheet)
  const now = draft.page(file)
  draft.edit(file, replace(now.text, now.node(key), copy))
  // Where the others stand is theirs to say, also where this one said the same.
  const said = css.inline(value(root.node, 'style') ?? '').items.filter((item) => item.kind === 'decl' && !ofPlace(item))
  const was = css.apply(made.text, setAttr(made.text, root.node, 'style', asText(said) || null))
  const joins = (at, keys) => {
    const page = draft.page(at)
    const parts = isPartless ? new Set(keys.flatMap((one) => [...walk(page.node(one))]).filter(isElement)) : []
    draft.edit(at, [...parts].flatMap((part) => setAttr(page.text, part, 'data-slot', null)))
    become(draft, at, keys, name, at === file ? was : inHtml(was, leads(file, at)))
  }
  if (kin.length) joins(file, kin)
  const first = new Set([...walk(node)].filter(isElement).map((one) => view.el(one.key)))
  const marks = marksOf(view, like, calls, ({ found }) => found.some((el) => first.has(el)))
  for (const rule of [...moved, ...marks.filter((one) => one.left)].sort((a, b) => b.n - a.n)) dropRule(draft.sheet(file, rule.sheet.node), rule)
  for (const { selector, decls, wraps } of marks) addRule(draft, file, selector, asWords(decls), null, wraps, { inTurn: true })
  const isLost = (text) => classesIn(text).some((it) => names.has(it) && !names.get(it).includes(it))
  leave(draft, view, [node, ...like], `${name}-place`, ({ path, sheet, n, text }) => !path && (moved.some((rule) => rule.sheet === sheet && rule.n === n) || isLost(text)))
  const known = new Set(mine.flatMap((rule) => rule.parts.map((part) => part.text)))
  for (const { view: there, keys } of more) follow(draft, { view: there, keys }, { name, joins, names: calls, isLost, known })
  return name
}

// inTurns has the sheet of a component name the layers of a page in their order, for every page reads it, and some of them
// first.
function inTurns(draft, sheet, names) {
  const text = draft.text(sheet)
  const { items } = css.parse(text)
  const said = items.filter((item) => item.kind === 'at' && item.name === 'layer' && !item.items)
  const more = names.filter((name) => !said.some(({ prelude }) => css.split(prelude).includes(name)))
  if (!more.length) return
  const line = `@layer ${more.join(', ')};\n`
  const at = said.at(-1)?.end ?? items[0]?.start ?? text.length
  draft.edit(sheet, [{ start: at, end: at, text: said.length ? `\n${line.trimEnd()}` : line }])
}

// follow has things on another page become copies (joins) of a component that was made of one like them. What that page says itself of
// all of them, by the names that they had, goes: the component says it. What it says of some of them alone stays.
function follow(draft, { view, keys }, { name, joins, names, isLost, known }) {
  const { file, page } = view
  const nodes = keys.map((key) => page.node(key))
  const theirs = new Set(nodes.flatMap((node) => [...walk(node)]).filter(isElement).map((one) => view.el(one.key)))
  const isTheirs = (text) => isLost(text) && find(view.root, lasting(text).text).every((el) => theirs.has(el))
  const marks = marksOf(view, nodes, names, ({ text }) => known.has(text))
  const gone = rulesIn(view.sheets, file).filter(({ path, selector }) => !path && css.split(selector).every((text) => isTheirs(text) && !marks.some((one) => one.texts.includes(text))))
  joins(file, keys)
  for (const rule of [...gone, ...marks.filter((one) => one.left)].sort((a, b) => b.n - a.n)) dropRule(draft.sheet(file, rule.sheet.node), { n: rule.n, left: rule.left ?? [] })
  for (const { selector, decls, wraps } of marks) addRule(draft, file, selector, asWords(decls), null, wraps, { inTurn: true })
  leave(draft, view, nodes, `${name}-place`, ({ path, text }) => !path && isLost(text))
}

// partless is the HTML of an element without what a library says there of its parts by the name that is a slot's here (slots.js), as
// shadcn does: on the element itself, on what holds no box, or on one within another. Where a rule goes by it, it stays.
const SLOTTED = /\[\s*data-slot/
function partless(html, rules) {
  const page = Page.of(html)
  const said = [...walk(page.root)].filter((node) => isElement(node) && attr(node, 'data-slot'))
  const isIn = (node, set) => !!node.parent && (set.includes(node.parent) || isIn(node.parent, set))
  const isTheirs = said.some((node) => node.parent === page.root || node.svg || node.alone || /^(a|button|svg|textarea|select)$/.test(node.tag) || isIn(node, said))
  if (!isTheirs || rules.some(({ parts }) => parts.some(({ text }) => SLOTTED.test(text)))) return html
  return css.apply(html, said.flatMap((node) => setAttr(html, node, 'data-slot', null)))
}

// makeOfAll makes one component of things that are alike and stand on several pages, items being {file, key}: of the plainest, with
// all others as its copies. viewOf(file) is a page as it is drawn. It answers its name.
export function makeOfAll(draft, items, title, viewOf) {
  const all = items.map(({ file, key }) => ({ file, key, node: viewOf(file).page.node(key) })).filter(({ node }) => node)
  if (!all.length) throw new Error('None of these is on the board any more')
  const plain = plainest(all.map(({ node }) => node))
  const first = all.find(({ node }) => node === plain)
  const others = Map.groupBy(all.filter((one) => one !== first), ({ file }) => file)
  const kin = (others.get(first.file) ?? []).map(({ key }) => key)
  others.delete(first.file)
  return makeComponent(draft, viewOf(first.file), first.key, title, kin, [...others].map(([file, some]) => ({ view: viewOf(file), keys: some.map(({ key }) => key) })))
}

// firstOf is what a component says of itself before anything else: it keeps no distance from others by itself, which is each
// copy's to say, and what stands free in it is placed by it, also where a copy stands in the flow.
function firstOf(view, node) {
  const holds = (at) => elements(at).some((kid) => {
    const position = view.style(kid.key)?.position || 'static'
    return position === 'absolute' || (position === 'static' && holds(kid))
  })
  const isPlaced = /^(absolute|fixed|sticky)$/.test(view.style(node.key)?.position ?? '')
  return [...(APART.test(node.tag) ? [{ name: 'margin', value: '0' }] : []), ...(isPlaced && holds(node) ? [{ name: 'position', value: 'relative' }] : [])]
}

// leave has the copies that a component is made of stand where they stood: what the page said of that, in rules that are
// gone or weaker now than the component's, is said by each on its tag, or by a class that is its own, or that of all who
// stand alike, where a tag cannot say it: at some width, or in some state.
function leave(draft, view, nodes, name, gone) {
  const list = nodes.map((node) => ({ key: node.key, ...standing(view, node, gone) })).filter(({ words, more }) => words.length || more.length)
  sayEach(draft, view.file, list, { name, few: Infinity })
}

const MARGINS = ['top', 'right', 'bottom', 'left'].map((side) => `margin-${side}`)
const isMargin = (name) => name.startsWith('margin')
const CLASS = css.weight('.a')

// standing is what an element has to say of where it stands once it is a copy, past what its tag says: words are what holds
// at any time, and more what does at some width or in some state.
function standing(view, node, gone) {
  const worn = wornBy(view, node)
  const said = worn.map((entry) => ({ ...entry, left: entry.left.filter(ofPlace) }))
  // A component of these keeps no distance by itself, whatever is said of its tag.
  const isApart = APART.test(node.tag)
  const { top } = layersOf(view.sheets) // a component's own words stand in no layer
  const isWeaker = ({ path, weight, rank }) => rank < top || weight < CLASS || (weight === CLASS && path !== null)
  const left = said.map((entry) => ({ ...entry, left: gone(entry) ? entry.left : entry.left.filter((decl) => isApart && isWeaker(entry) && isMargin(decl.name)) }))
  const [always, more] = [left.filter(lasts), left.filter((entry) => !lasts(entry) && entry.left.length)]
  // What a rule of the page still says of it would win over the component, where a stronger one that is gone said otherwise.
  const stays = worn.filter((entry) => lasts(entry) && !gone(entry) && !isWeaker(entry)).flatMap((entry) => entry.decls)
  const isOver = (decl) => Object.entries(css.expand(decl.name, decl.value)).some(([name, to]) => stays.some((one) => ![undefined, to].includes(css.expand(one.name, one.value)[name])))
  const looks = worn.filter((entry) => lasts(entry) && gone(entry)).flatMap((entry) => entry.left).filter((decl) => !ofPlace(decl) && isOver(decl))
  const words = last([...(isApart ? byBrowser(view, node, said) : []), ...always.flatMap((entry) => entry.left), ...looks])
  const margins = [...words, ...more.flatMap((entry) => entry.left)].filter((decl) => isMargin(decl.name))
  const isNone = margins.every((decl) => /^0(px)?( 0(px)?)*$/.test(decl.value))
  return { words: words.filter((decl) => !isNone || !isMargin(decl.name)), more, strong: looks.length > 0 }
}

// byBrowser is the margin that an element has of the browser, on the sides where nothing says one.
function byBrowser(view, node, said) {
  const words = [...said.filter(lasts).flatMap((entry) => entry.left), ...css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl')]
  const has = new Set(words.flatMap((decl) => Object.keys(css.expand(decl.name, decl.value))))
  const style = view.style(node.key)
  const sides = MARGINS.map((name) => (has.has(name) ? null : parseFloat(style?.getPropertyValue?.(name) ?? '') || 0))
  const px = (n) => (n ? `${Math.round(n * 100) / 100}px` : '0')
  const [top, right, bottom, left] = sides
  if (!sides.some(Boolean)) return []
  if (sides.every((n) => n !== null) && top === bottom && left === right) return [{ name: 'margin', value: `${px(top)} ${px(right)}` }]
  return MARGINS.flatMap((name, i) => (sides[i] ? [{ name, value: px(sides[i]) }] : []))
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
      const isFirst = top && !i && !all.some((other) => !other.top && other.names.includes(one))
      const id = fresh(isFirst ? name : `${name}-${one}`)
      names.set(one, shared.has(one) ? [one, id] : [id])
    }
  }
  return names
}

// placing are the classes of a component's outer element that say nothing but where things stand, as one that pushes to the
// right: they are no part of its look.
function placing(view, [top, ...inner]) {
  const rules = rulesIn(view.sheets, view.file)
  return top.names.filter((it) => {
    const named = rules.filter((rule) => classesIn(rule.selector).includes(it))
    const isPlace = ({ path, selector, decls }) => !path && decls.every(ofPlace) && css.split(selector).every((text) => classesIn(compounds(text).at(-1)).includes(it) || !classesIn(text).includes(it))
    return named.length > 0 && named.every(isPlace) && !inner.some((one) => one.names.includes(it))
  })
}

// marksOf are the rules of a page that dress only some of those that become copies there, like, as one that is late, and name
// classes that got other names, names: {selector, decls, wraps} by the new ones, and {sheet, n, left} of the old ones where nothing
// else on the page is dressed by them. isOfAll says of a selector, {text, found}, that the component says it already.
function marksOf(view, like, names, isOfAll) {
  if (!like.length || !names.size) return []
  const theirs = new Set(like.flatMap((one) => [...walk(one)]).filter(isElement).map((one) => view.el(one.key)))
  return rulesIn(view.sheets, view.file).flatMap(({ path, sheet, n, selector, wraps, decls }) => {
    if (path) return []
    const parts = css.split(selector).map((text) => {
      const found = find(view.root, lasting(text).text)
      return { text, mark: classesIn(text).some((it) => names.has(it)) && found.some((el) => theirs.has(el)) && !isOfAll({ text, found }), alone: found.every((el) => theirs.has(el)) }
    })
    const marks = parts.filter((part) => part.mark)
    if (!marks.length) return []
    const said = marks.map(({ text }) => renamed(text, names))
    return [{ sheet, n, selector: said.join(', '), texts: marks.map(({ text }) => text), wraps, decls, left: marks.every((part) => part.alone) ? parts.filter((part) => !part.mark).map((part) => part.text) : null }]
  })
}

// elsewhere are the classes that are worn or named on a board outside some elements of a page: on the pages, and in what
// every page says itself but their own.
function elsewhere(draft, file, nodes) {
  const found = new Set()
  for (const path of draft.board.texts.keys()) {
    if (!path.endsWith('.html') || draft.text(path) === null) continue
    const page = draft.page(path)
    const skip = path === file ? nodes.map((node) => page.node(node.key)) : []
    const look = (at) => {
      if (skip.includes(at)) return
      if (isElement(at)) for (const name of classes(at)) found.add(name)
      if (at.tag === 'style' && path !== file) for (const name of classesIn(page.text.slice(at.open, at.close).replace(/\{[^{}]*\}/g, '{}'))) found.add(name)
      for (const child of at.children ?? []) look(child)
    }
    look(page.root)
  }
  return found
}
