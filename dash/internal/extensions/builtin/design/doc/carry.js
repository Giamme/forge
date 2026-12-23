// carry.js: elements that go from one page to another, by a drag, a copy or a paste, and look there as they did: what
// dresses them goes along. The page takes what it does not say yet, and what is on it stays as it is: a class that means
// something else there gets another name.
import * as css from './css.js'
import { slug, unique } from './board.js'
import { around, classesIn, dressing, find, isMotion, lasting, lasts, markOf, moves, renamed, rulesIn, written } from './dress.js'
import { does, inOrder, kindOf } from './edit.js'
import { linkSheet, SHEET, sheetsFor, tokensFile } from './links.js'
import { classes, insert, outer, Page, setAttr, value, walk } from './markup.js'
import { addBlock, addRule } from './style.js'
import { setToken, tokensOf } from './tokens.js'

// ---- what goes along

// pack takes elements of a drawn page: html as its file has them, what dresses them (dress.js says rules, own and
// motion), and the tokens they need.
export function pack(view, keys) {
  const { page, file, board } = view
  const nodes = inOrder(page, keys)
  const html = nodes.map((node) => outer(page.text, node)).join('\n')
  const { rules, own, motion } = dressing(view, nodes)
  return { board: board.name, file, html, rules, own, motion, tokens: tokensIn(board, html + JSON.stringify([rules, own, motion])) }
}

// tokensIn are the tokens of a board that a text names, and those that they name.
function tokensIn(board, text) {
  const { list } = tokensOf(board)
  const found = new Map()
  const look = (said) => {
    for (const [, name] of said.matchAll(/var\(\s*(--[\w-]+)/g)) {
      const token = !found.has(name) && list.find((one) => one.name === name)
      if (!token) continue
      found.set(name, { name, value: token.value, dark: token.dark })
      look(`${token.value} ${token.dark ?? ''}`)
    }
  }
  look(text)
  return [...found.values()]
}

// ---- where it comes to

const isElement = (node) => node.type === 'element'
// calls are the names to try for a class of an element: its own first, then with a number.
const calls = ({ node, names }) => (n) => [`${names[0] ?? slug(value(node, 'id') || kindOf(node))}${n > 1 ? `-${n}` : ''}`]

// Host is a page before something comes to it. rules are its selectors, {text, mark}, and marks those they say (markOf);
// names are the classes it knows, each with the rules that name it, worn those that an element of it has, and motion its
// movements. body is what comes, as a browser reads it.
class Host {
  constructor(draft, file, html) {
    this.body = Object.assign(document.createElement('template'), { innerHTML: html }).content
    const sheets = sheetsFor(draft, file)
    this.rules = rulesIn(sheets).flatMap((rule) => css.split(rule.selector).map((text) => ({ text, mark: markOf(text, rule) })))
    this.marks = new Set(this.rules.map((rule) => rule.mark))
    this.worn = new Set([...walk(draft.page(file).root)].filter(isElement).flatMap(classes))
    this.names = new Map([...this.worn].map((name) => [name, []]))
    for (const rule of this.rules) for (const name of classesIn(rule.text)) this.names.set(name, [...(this.names.get(name) ?? []), rule])
    this.motion = new Map(sheets.flatMap(({ text, items }) => [...css.walk(items)].filter(isMotion).map((item) => [item.prelude, css.moved(text, item)])))
  }

  // call finds names for something new: the first that nobody has here, or that say the same here already, as they do
  // when it comes a second time. of(n) are the names of try n, said(names) the rules under them, and fits(rule, names)
  // says of any other rule that names them that it may.
  call(of, said, fits = () => false) {
    for (let n = 1; ; n++) {
      const names = of(n)
      const known = names.filter((name) => this.names.has(name))
      const marks = known.length ? said(names).map((rule) => markOf(rule.selector, rule)) : []
      const same = marks.every((mark) => this.marks.has(mark)) && known.every((name) => this.names.get(name).every((rule) => marks.includes(rule.mark) || fits(rule, names)))
      if (known.length && !same) continue
      for (const name of names) if (!known.includes(name)) this.names.set(name, [])
      return names
    }
  }

  // dresses says that a selector finds something in what comes.
  dresses = (selector) => find(this.body, lasting(selector).text).length > 0

  // clashes are those of some classes that need another name: a rule of this page would dress what comes by them, or one
  // that comes along what is here.
  clashes({ rules }, mine) {
    const parts = rules.flatMap((rule) => rule.parts.map(({ text }) => ({ text, mark: markOf(text, rule) })))
    const marks = new Set(parts.map((part) => part.mark))
    const here = this.rules.filter(({ text, mark }) => !marks.has(mark) && classesIn(text).some((name) => mine.has(name)) && this.dresses(text))
    const there = parts.filter(({ text, mark }) => !this.marks.has(mark) && classesIn(text).every((name) => this.worn.has(name)))
    const lists = [...here, ...there].map(({ text }) => classesIn(text).filter((name) => mine.has(name))).filter((list) => list.length)
    const taken = new Set()
    // One name of a selector is enough.
    for (const list of lists.sort((a, b) => a.length - b.length)) if (!list.some((name) => taken.has(name))) taken.add(list.at(-1))
    return taken
  }
}

// ---- putting it there

// unpack puts what was packed into an element, before its child number index, and answers the new elements' keys.
export function unpack(draft, file, parentKey, index, packed) {
  const into = (html) => {
    const page = draft.page(file)
    return insert(page.text, page.node(parentKey) ?? page.body, index, html)
  }
  const home = packed.board === draft.board.name
  if (home && packed.file === file) return does(draft, file, into(packed.html))
  if (home && /\sdata-component=/.test(packed.html)) linkSheet(draft, file, SHEET)
  if (!home) bringTokens(draft, file, packed.tokens)
  const { html, rules, motion } = dressed(packed, new Host(draft, file, packed.html), { home, put: (text) => css.apply(draft.page(file).text, into(text)) })
  const keys = does(draft, file, into(html))
  for (const text of motion) addBlock(draft, file, () => text, null, [])
  for (const { selector, wraps, decls } of rules) addRule(draft, file, selector, Object.fromEntries(decls.map((decl) => [decl.name, written(decl)])), null, wraps)
  return keys
}

// dressed gives the HTML of what was packed as it stands on a page, and what the page has to say for it: rules
// {selector, wraps, decls} and the text of movements. put(html) is the text of the page with some HTML in that place.
function dressed(packed, host, { home, put }) {
  const made = Page.of(packed.html)
  // A copy of a component keeps its classes: they are the component's.
  const isCopy = (node) => home && !!node && ((isElement(node) && value(node, 'data-component') !== null) || isCopy(node.parent))
  const all = [...walk(made.root)].filter(isElement).map((node) => ({ node, own: !isCopy(node), names: classes(node), style: value(node, 'style') }))

  const mine = new Set(all.filter((one) => one.own).flatMap((one) => one.names))
  const taken = [...host.clashes(packed, mine)]
  const named = (list) => new Map(taken.map((name, i) => [name, list[i]]))
  const back = (list) => new Map(taken.map((name, i) => [list[i], name]))
  const under = (names) => packed.rules.flatMap((rule) => rule.parts.map((part) => ({ ...rule, selector: renamed(part.text, names) })))
  const names = named(taken.length ? host.call((n) => taken.map((name) => `${name}-${n + 1}`), (list) => under(named(list)).filter((rule) => classesIn(rule.selector).some((name) => list.includes(name))), ({ text }, list) => !host.dresses(renamed(text, back(list)))) : [])
  for (const one of all) if (one.own) one.names = one.names.map((name) => names.get(name) ?? name)

  const { motion, moved } = movements(packed, host)
  const rules = packed.rules.flatMap((rule) => {
    const parts = rule.parts.map(({ text, named }) => ({ text: renamed(text, names), named })).filter((part) => !host.marks.has(markOf(part.text, rule)))
    return parts.length ? [{ wraps: rule.wraps, decls: rule.decls, parts }] : []
  })
  const loose = rules.filter((rule) => rule.parts.some((part) => !part.named))
  const roots = all.filter(({ node }) => node.parent === made.root)
  const ours = new Set(under(names).map((rule) => markOf(rule.selector, rule)))
  const scope = loose.length ? scopeOf(roots, loose, host, ({ mark }) => ours.has(mark)) : null
  if (scope) for (const root of roots) if (!root.names.includes(scope)) root.names = [...root.names, scope]
  const adds = rules.map((rule) => ({ ...rule, selector: around(rule.parts, scope) }))

  // What only the place they stood in said of them, and this one does not.
  const doc = packed.own.length ? new DOMParser().parseFromString(put(css.apply(made.text, all.flatMap(({ node }, i) => setAttr(made.text, node, 'data-n', i)))), 'text/html') : null
  const kept = new Map()
  for (const { at, says, alone } of packed.own) {
    const one = all[at]
    const el = doc.querySelector(`[data-n="${at}"]`)
    const left = says.filter((entry) => !(host.marks.has(markOf(entry.text, entry)) && find(doc, entry.base).includes(el)))
    const words = [...new Map(left.filter(lasts).flatMap((entry) => entry.left).map((decl) => [decl.name, decl])).values()]
    const more = left.filter((entry) => !lasts(entry))
    if (alone && words.length) one.style = [...moved(words).map((decl) => `${decl.name}: ${written(decl)}`), ...(one.style?.trim() ? [one.style.trim()] : [])].join('; ')
    if (alone || !left.length) continue
    // One that says it for a while only needs a class: a word on the element would always win.
    const under = (name) => [...(words.length ? [{ selector: `.${name}`, wraps: [], decls: words }] : []), ...more.map((entry) => ({ selector: `.${name}${entry.state}`, wraps: entry.wraps, decls: entry.left }))]
    const same = JSON.stringify([one.names[0], one.node.tag, words, more])
    if (!kept.has(same)) {
      const [name] = host.call(calls(one), ([name]) => under(name))
      kept.set(same, name)
      adds.push(...under(name).filter((rule) => !host.marks.has(markOf(rule.selector, rule))))
    }
    one.names = [...one.names, kept.get(same)]
  }

  const edits = all.flatMap(({ node, names: list, style }) => [
    ...(list.join(' ') === classes(node).join(' ') ? [] : setAttr(made.text, node, 'class', list.join(' '))),
    ...(style === value(node, 'style') ? [] : setAttr(made.text, node, 'style', style)),
    ...(home ? [] : setAttr(made.text, node, 'data-component', null)),
  ])
  return { html: css.apply(made.text, edits), rules: adds.map((rule) => ({ ...rule, decls: moved(rule.decls) })), motion }
}

// movements are the texts of what was packed of @keyframes and the page does not have; moved has declarations name them,
// as one that is another here gets a new name.
function movements({ motion }, host) {
  const names = new Map()
  const texts = []
  for (const { name, text } of motion) {
    if (host.motion.get(name) === text) continue
    if (host.motion.has(name)) names.set(name, unique(name, (other) => host.motion.has(other)))
    texts.push(names.has(name) ? text.replace(name, names.get(name)) : text)
  }
  return { motion: texts, moved: (decls) => decls.map((decl) => (moves(decl) ? { ...decl, value: decl.value.replace(/[^\s,]+/g, (word) => names.get(word) ?? word) } : decl)) }
}

// A rule that names tags alone is for a whole page: here it is for what came and nothing else, by a class that only this
// wears.
function scopeOf(roots, loose, host, fits) {
  const own = roots.length === 1 && roots[0].names.find((name) => !host.names.has(name))
  if (own) return own
  return host.call(calls(roots[0]), ([name]) => loose.flatMap((rule) => css.split(around(rule.parts, name)).map((selector) => ({ ...rule, selector }))), fits)[0]
}

// bringTokens gives a board the tokens of another that it has not, for something that comes from there.
function bringTokens(draft, file, tokens) {
  const known = new Set(tokensOf(draft.board).list.map((token) => token.name))
  for (const { name, value: light, dark } of tokens) {
    if (known.has(name)) continue
    const path = tokensFile(draft)
    linkSheet(draft, file, path)
    setToken(draft, path, name, light)
    if (dark) setToken(draft, path, name, dark, 'dark')
  }
}
