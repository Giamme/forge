// changes.js: what is another in one state of a board than in an earlier one, in words: its frames, and for each what its page
// says and looks like (doc/versions.js). An element that stands in both is known by where it stands and what it is, as when
// somebody else writes a page (Page.follow).
import * as css from './css.js'
import { calledFrame } from './components.js'
import { nameOf } from './edit.js'
import { Page, attr, isText, texts, value, walk } from './markup.js'
import { pageOf, pagesOf, sectionsOf } from './leaves.js'
import { clip } from './text.js'

const MOST = 40 // of what is said of one page
const LONG = 60 // characters of what stands between two quotes

const quoted = (words) => `“${clip(words, LONG)}”`
const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
const all = (page) => new Map([...walk(page.body)].filter((node) => node.type === 'element' && !(node.svg && node.tag !== 'svg')).map((node) => [node.key, node]))
const within = (nodes, node) => {
  for (let up = node.parent; up; up = up.parent) if (nodes.has(up.key)) return true
  return false
}

const declsIn = (text) => new Map(css.inline(text ?? '').items.filter((item) => item.kind === 'decl').map((one) => [one.name, plain(one.value)]))
// turns lists how the values of two maps differ: "padding 8px → 12px".
export function turns(was, now, say = (name) => name) {
  const list = []
  for (const name of new Set([...was.keys(), ...now.keys()])) {
    const [a, b] = [was.get(name), now.get(name)]
    if (a === b) continue
    list.push(a === undefined ? `${say(name)} ${clip(b, LONG)}` : b === undefined ? `no ${say(name)} (it was ${clip(a, LONG)})` : `${say(name)} ${clip(a, LONG)} → ${clip(b, LONG)}`)
  }
  return list
}

// Attributes that say how a thing is, not what it looks like: these are told as they are written.
const QUIET = /^(style|class|data-(shown|locked|name|component))$/

// pageChanges says what is another on a page, one line for each thing: was and now are its HTML.
export function pageChanges(was, now) {
  if (was === now) return []
  const before = Page.of(was)
  const after = before.follow(now)
  const [were, are] = [all(before), all(after)]
  const [gone, come] = [new Map([...were].filter(([key]) => !are.has(key))), new Map([...are].filter(([key]) => !were.has(key)))]
  const lines = []
  const words = (page, node) => (isText(page.text, node) ? plain(texts(page.text, node)) : null)
  for (const node of come.values()) if (!within(come, node)) lines.push(`${nameOf(after, node)} is new`)
  for (const node of gone.values()) if (!within(gone, node)) lines.push(`${nameOf(before, node)} is gone`)
  for (const [key, node] of are) {
    const had = were.get(key)
    if (!had) continue
    const called = nameOf(after, node)
    const [a, b] = [words(before, had), words(after, node)]
    if (a !== b && a !== null && b !== null) lines.push(a ? `${quoted(a)} says ${b ? quoted(b) : 'nothing'}` : `${called} says ${quoted(b)}`)
    const styles = turns(declsIn(value(had, 'style')), declsIn(value(node, 'style')))
    if (styles.length) lines.push(`${called}: ${styles.join(', ')}`)
    if (plain(value(had, 'class')) !== plain(value(node, 'class'))) lines.push(`${called}: class ${plain(value(had, 'class')) || 'none'} → ${plain(value(node, 'class')) || 'none'}`)
    const names = [...new Set([...had.attrs, ...node.attrs].map((one) => one.name))].filter((name) => !QUIET.test(name))
    const said = turns(...[had, node].map((one) => new Map(names.filter((name) => attr(one, name)).map((name) => [name, plain(value(one, name)) || 'set']))))
    if (said.length) lines.push(`${called}: ${said.join(', ')}`)
    if (had.parent && node.parent && had.parent.key !== node.parent.key && !come.has(node.parent.key)) lines.push(`${called} stands in ${nameOf(after, node.parent)} now`)
  }
  const sheets = (page) => [...walk(page.root)].filter((node) => node.type === 'element' && node.tag === 'style' && !node.svg).map((node) => page.text.slice(node.open, node.close)).join('\n')
  lines.push(...sheetChanges(sheets(before), sheets(after)))
  return lines.length > MOST ? [...lines.slice(0, MOST), `and ${lines.length - MOST} more`] : lines
}

// rulesIn are the rules of a stylesheet by what they are for, each with what it says.
export function rulesIn(text) {
  const rules = new Map()
  for (const item of css.walk(css.parse(text).items)) {
    if (item.kind !== 'rule') continue
    const wide = []
    for (let up = item.parent; up; up = up.parent) if (up.kind === 'at') wide.unshift(`@${up.name} ${up.prelude}`.trim())
    const name = plain([item.selector, ...wide].join(' in '))
    const decls = rules.get(name) ?? new Map()
    for (const one of item.items ?? []) if (one.kind === 'decl') decls.set(one.name, plain(one.value))
    rules.set(name, decls)
  }
  return rules
}

// sheetChanges says what is another in a stylesheet: a line for each rule, and the tokens by their names.
export function sheetChanges(was, now) {
  if (was === now) return []
  const [before, after] = [rulesIn(was ?? ''), rulesIn(now ?? '')]
  const lines = []
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const [a, b] = [before.get(name), after.get(name)]
    if (!b) lines.push(`${name} is gone`)
    else {
      const told = turns(a ?? new Map(), b)
      const where = /(^|, *)(:root|html)$/.test(name) ? '' : `${name}: `
      if (!a && !where) lines.push(...told)
      else if (!a) lines.push(`${name} is new: ${told.join(', ')}`)
      else if (told.length) lines.push(...(where ? [`${where}${told.join(', ')}`] : told))
    }
  }
  return lines
}

const SHEETS = ['tokens.css', 'components.css']

// changesOf says what is another on a board now than it was: {frames: [{id, title, kind, was, now, says}], board: [lines]}. kind
// is new, gone, changed, or looks for one whose page is the same and whose stylesheets are not. was and now are the frames.
export function changesOf(before, after) {
  const paths = [...new Set([...before.texts.keys(), ...after.texts.keys()])].filter((path) => path.endsWith('.css') && before.text(path) !== after.text(path))
  const looks = (board, frame) => {
    const text = board.text(frame.file) ?? ''
    return paths.some((path) => text.includes(path.split('/').at(-1)))
  }
  const frames = []
  for (const now of after.frames) {
    const was = before.frame(now.id)
    if (!was) {
      frames.push({ id: now.id, title: calledFrame(now), kind: 'new', was: null, now, says: ['It was not there'] })
      continue
    }
    const says = []
    if (calledFrame(was) !== calledFrame(now)) says.push(`It was called ${quoted(calledFrame(was))}`)
    if (was.width !== now.width || was.height !== now.height) says.push(`It was ${was.width} × ${was.height} and is ${now.width} × ${now.height}`)
    if (was.file !== now.file || before.text(was.file) !== after.text(now.file)) says.push(...pageChanges(before.text(was.file) ?? '', after.text(now.file) ?? ''))
    if (says.length) frames.push({ id: now.id, title: calledFrame(now), kind: 'changed', was, now, says })
    else if (looks(after, now)) frames.push({ id: now.id, title: calledFrame(now), kind: 'looks', was, now, says: ['Its page is the same. What dresses it is not'] })
  }
  for (const was of before.frames) if (!after.frame(was.id)) frames.push({ id: was.id, title: calledFrame(was), kind: 'gone', was, now: null, says: ['It is not there any more'] })
  const turn = ['changed', 'new', 'gone', 'looks']
  frames.sort((a, b) => turn.indexOf(a.kind) - turn.indexOf(b.kind))
  return { frames, board: boardChanges(before, after, paths) }
}

function boardChanges(before, after, sheets) {
  const lines = []
  if (before.title !== after.title) lines.push(`The board was called ${quoted(before.title)}`)
  for (const [what, of] of [['page', pagesOf], ['section', sectionsOf]]) {
    const [a, b] = [of(before), of(after)]
    for (const one of b) if (!a.some(({ id }) => id === one.id)) lines.push(`The ${what} ${quoted(one.title)} is new`)
    for (const one of a) if (!b.some(({ id }) => id === one.id)) lines.push(`The ${what} ${quoted(one.title)} is gone`)
  }
  const moved = after.frames.filter((now) => {
    const was = before.frame(now.id)
    return was && (was.x !== now.x || was.y !== now.y || pageOf(before, was) !== pageOf(after, now))
  })
  if (moved.length) lines.push(moved.length === 1 ? `${calledFrame(moved[0])} stands elsewhere` : `${moved.length} frames stand elsewhere`)
  for (const path of sheets) {
    const told = sheetChanges(before.text(path) ?? '', after.text(path) ?? '')
    const name = SHEETS.find((one) => path.endsWith(one)) === 'tokens.css' ? 'Tokens' : path
    lines.push(...told.slice(0, MOST).map((line) => `${name}: ${line}`))
    if (told.length > MOST) lines.push(`${name}: and ${told.length - MOST} more`)
  }
  return lines
}
