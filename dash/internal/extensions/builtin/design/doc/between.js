// between.js: what became another of a board between two versions of it, thing by thing, in words: for who did not do it, as an
// AI is that comes back to a board a person has worked on. Each thing is {about, says}: about calls it as the board has it now.
import * as css from './css.js'
import { nameOf, refOf } from './edit.js'
import { elements, inside, isText, Page, texts, value, walk } from './markup.js'
import { flat, sortOf } from './says.js'

const MOST = 80 // characters of what something said
const short = (text, most = MOST) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)
const quoted = (text, most) => `"${short(flat(text), most)}"`
const turn = (was, now) => (was === null ? `now ${now}` : now === null ? `no longer ${was}` : `${was} → ${now}`)

// ---- what sheets say

const plain = (text) => text.replace(/\s+/g, ' ').trim()
const placeOf = (item) => {
  const above = []
  for (let at = item.parent; at; at = at.parent) if (at.kind === 'at') above.unshift(`@${at.name} ${plain(at.prelude ?? '')}`.trim())
  return above.join(' ')
}
const declsOf = (items) => new Map(items.filter(({ kind }) => kind === 'decl').map(({ name, value: to, important }) => [name, `${plain(to)}${important ? ' !important' : ''}`]))

// rulesIn are the rules of a sheet by what they are for: "@media (…) .card" -> {selector, place, decls}. Those that say the same
// selector in one place are one.
function rulesIn(text) {
  const all = new Map()
  for (const item of css.walk(css.parse(text ?? '').items)) {
    if (item.kind !== 'rule' && item.name !== 'font-face') continue
    const [selector, place] = [item.kind === 'rule' ? plain(item.selector) : '@font-face', placeOf(item)]
    const id = `${place} ${selector}`
    const one = all.get(id) ?? { selector, place, decls: new Map() }
    for (const [name, to] of declsOf(item.items)) one.decls.set(name, to)
    all.set(id, one)
  }
  return all
}

// declsBetween says what one set of declarations has otherwise than another: "color: red → blue".
export function declsBetween(was, now) {
  const names = [...new Set([...was.keys(), ...now.keys()])]
  return names.filter((name) => was.get(name) !== now.get(name)).map((name) => {
    const [from, to] = [was.get(name), now.get(name)].map((one) => (one === undefined ? null : short(one)))
    return from === null ? `${name}: ${to}, new` : to === null ? `${name}: gone, was ${from}` : `${name}: ${from} → ${to}`
  })
}

function sheetsBetween(was, now, where = '') {
  const [before, after] = [rulesIn(was), rulesIn(now)]
  const list = []
  for (const id of new Set([...after.keys(), ...before.keys()])) {
    const [from, to] = [before.get(id), after.get(id)]
    const { selector, place } = to ?? from
    const said = declsBetween(from?.decls ?? new Map(), to?.decls ?? new Map())
    if (!said.length) continue
    const isRoot = said.every((one) => one.startsWith('--')) && /^(:root|html)/.test(selector)
    const at = [isRoot ? '' : `the rule ${selector}`, place, where].filter(Boolean).join(' ')
    if (isRoot) list.push(...said.map((one) => ({ about: `the token ${one.slice(0, one.indexOf(':'))}${selector === ':root' && !place ? '' : ` under ${[place, selector].filter(Boolean).join(' ')}`}`, says: one.slice(one.indexOf(':') + 2) })))
    else list.push({ about: at, says: !from ? `new, ${[...to.decls].map((one) => one.join(': ')).join('; ')}` : !to ? 'gone' : said.join('; ') })
  }
  return list.map(({ about, says }) => ({ about, says: short(says, 400) }))
}

// ---- what a page says

const LEFT = /^(style|link|meta|title|head|html|script)$/
const styleOf = (node) => declsOf(css.inline(value(node, 'style') ?? '').items)
// ownWords are those of an element itself, all of them where it is a text.
const ownWords = (page, node) => flat(isText(page.text, node) ? texts(page.text, node) : node.children.filter((kid) => kid.type === 'text').map((kid) => page.text.slice(kid.start, kid.end)).join(' '))
const isWhole = (page, node) => !!node.parent && isText(page.text, node.parent) && !!node.parent.parent

const thing = (page, node) => {
  const words = flat(texts(page.text, node))
  return `<${node.tag}>${words ? ` ${quoted(words, 50)}` : sortOf(node) ? '' : ` ${quoted(nameOf(page, node), 50)}`}`
}

// stays are those of a list that keep their turn: the longest run of rising numbers.
function stays(numbers) {
  const runs = numbers.map((n, i) => [i])
  let best = []
  numbers.forEach((n, i) => {
    for (let j = 0; j < i; j++) if (numbers[j] < n && runs[j].length >= runs[i].length) runs[i] = [...runs[j], i]
    if (runs[i].length > best.length) best = runs[i]
  })
  return new Set(best)
}

// pagesBetween tells it of two versions of a page, of which the later follows the first one (Page.follow): an element that is
// in both has one key.
export function pagesBetween(was, now) {
  const list = []
  const add = (node, says, page = now) => list.push({ about: refOf(page, node), key: page === now ? node.key : null, says })
  const isOf = (page) => (node) => node.type === 'element' && !node.svg && !LEFT.test(node.tag) && inside(node, page.body)
  const [these, those] = [[...walk(was.root)].filter(isOf(was)), [...walk(now.root)].filter(isOf(now))]
  const [gone, fresh] = [these.filter(({ key }) => !now.node(key)), those.filter(({ key }) => !was.node(key))]
  const outermost = (nodes) => nodes.filter((node) => !nodes.includes(node.parent))
  for (const node of outermost(fresh)) add(node, `new, ${thing(now, node)} in ${refOf(now, node.parent)}`)
  for (const node of outermost(gone)) add(node, `gone, ${thing(was, node)}`, was)
  for (const node of those) {
    const before = was.node(node.key)
    if (!before || node === now.body) continue
    const says = []
    if (!isWhole(now, node)) {
      const [from, to] = [ownWords(was, before), ownWords(now, node)]
      if (from !== to) says.push(`words ${from ? quoted(from) : 'none'} → ${to ? quoted(to) : 'none'}`)
    }
    if (before.tag !== node.tag) says.push(`<${before.tag}> → <${node.tag}>`)
    const names = new Set([...before.attrs, ...node.attrs].map(({ name }) => name))
    for (const name of names) {
      const [from, to] = [value(before, name), value(node, name)]
      if (from === to) continue
      if (name === 'style') says.push(...declsBetween(styleOf(before), styleOf(node)))
      else if (name === 'data-locked') says.push(to === null ? 'unlocked' : 'locked')
      else says.push(`${name} ${turn(from === null ? null : quoted(from), to === null ? null : quoted(to))}`)
    }
    if (before.parent.key !== node.parent.key && was.node(node.parent.key)) says.push(`moved into ${refOf(now, node.parent)}`)
    if (says.length) add(node, says.join('; '))
  }
  // Of those that stay in one box, the ones that have another turn now.
  for (const parent of [now.body, ...those]) {
    const before = was.node(parent.key)
    if (!before) continue
    const turns = new Map(elements(before).map(({ key }, i) => [key, i]))
    const kids = elements(parent).filter(({ key }) => turns.has(key))
    const kept = stays(kids.map(({ key }) => turns.get(key)))
    kids.forEach((node, i) => kept.has(i) || add(node, `moved to place ${elements(parent).indexOf(node) + 1} of ${elements(parent).length} in ${refOf(now, parent)}`))
  }
  const styleIn = (page) => [...walk(page.root)].filter((node) => node.type === 'element' && node.tag === 'style' && !node.svg).map((node) => page.text.slice(node.open, node.close)).join('\n')
  return [...list, ...sheetsBetween(styleIn(was), styleIn(now))]
}

// ---- what board.json and the notes say

const read = (text) => {
  try {
    return JSON.parse(text ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const said = (to) => (to === undefined ? 'none' : typeof to === 'string' ? quoted(to) : JSON.stringify(to))

function boardsBetween(was, now) {
  const [a, b] = [read(was), read(now)]
  const [before, after] = [a, b].map(({ frames = [] }) => new Map(frames.map((one) => [one.id, one])))
  const list = []
  for (const [id, one] of after) {
    const from = before.get(id)
    if (!from) {
      list.push({ about: `the frame ${id}`, says: `new, ${one.width}×${one.height}` })
      continue
    }
    const says = []
    if (from.x !== one.x || from.y !== one.y) says.push(`moved from ${from.x},${from.y} to ${one.x},${one.y}`)
    if (from.width !== one.width || from.height !== one.height) says.push(`${from.width}×${from.height} → ${one.width}×${one.height}`)
    for (const name of new Set([...Object.keys(from), ...Object.keys(one)])) if (!/^(id|x|y|width|height|file)$/.test(name) && JSON.stringify(from[name]) !== JSON.stringify(one[name])) says.push(`${name} ${said(from[name])} → ${said(one[name])}`)
    if (says.length) list.push({ about: `the frame ${id}`, says: short(says.join('; '), 300) })
  }
  for (const id of before.keys()) if (!after.has(id)) list.push({ about: `the frame ${id}`, says: 'gone' })
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) if (name !== 'frames' && JSON.stringify(a[name]) !== JSON.stringify(b[name])) list.push({ about: `the board’s ${name}`, says: short(`${said(a[name])} → ${said(b[name])}`, 300) })
  return list
}

function notesBetween(was, now) {
  const [before, after] = [was, now].map((text) => new Map((read(text).comments ?? read(text).notes ?? []).map((one) => [one.id, one])))
  const list = []
  for (const [id, one] of after) {
    const from = before.get(id)
    if (JSON.stringify(from) === JSON.stringify(one)) continue
    list.push({ about: `the note ${id}`, says: from ? `${from.done !== one.done ? (one.done ? 'done' : 'open again') : 'says more now'}, ${quoted(one.replies?.at(-1)?.text ?? one.text ?? '')}` : `new on ${one.frame}, ${quoted(one.text ?? '')}` })
  }
  for (const id of before.keys()) if (!after.has(id)) list.push({ about: `the note ${id}`, says: 'gone' })
  return list
}

// ---- a file

// between lists what became another of a file of the board, from one text to the other, null for none.
export function between(path, was, now) {
  if (was === now) return []
  if (/\.html$/.test(path)) {
    if (was === null || now === null) return [{ about: `the page ${path}`, says: was === null ? 'new' : 'gone' }]
    const before = Page.of(was, path)
    return pagesBetween(before, before.follow(now))
  }
  if (path.endsWith('.css')) return sheetsBetween(was, now)
  if (path === 'board.json') return boardsBetween(was, now)
  if (path === 'comments.json') return notesBetween(was, now)
  return [{ about: path, says: was === null ? 'new' : now === null ? 'gone' : 'changed' }]
}
