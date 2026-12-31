// remark.js: what became of the markup of a screen in its app, on the page that a person has been working on since. base is the
// page as it came, theirs as the app has it by now, and mine is the board's. Only what is another in the app is looked at: where
// the page still says what it came with it gets the new, where it says something else by now a person decides.
import * as css from './css.js'
import { nameOf } from './edit.js'
import { besideOf } from './copy.js'
import { copyIn } from './home.js'
import { attr, classes, elements, find, indented, inside, isText, outer, Page, setAttr, setInner, texts, value } from './markup.js'
import { pairsOf, partsOf, plainly } from './pairing.js'

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const inner = (page, node) => page.text.slice(node.open, node.close)
const isSaid = /^(src|srcset|poster|alt|href|action|formaction|data-href|data-action|value|placeholder|title|aria-label|checked|disabled|selected|content|open)$/

const wordsIn = (said) => (said ?? '').split(/\s+/).filter(Boolean)
const declsIn = (said) => new Map(css.inline(said ?? '').items.filter(({ kind }) => kind === 'decl').map(({ name, value: to, important }) => [name, `${to}${important ? ' !important' : ''}`]))
const stemOf = (name) => name.replace(/-?(\[.*\]|[^-:]*)$/, '')

// ---- what the app changed

// changesOf lists what is another in theirs than in base: {kind, at, …}, at a node of base. Its twins lead from what is on the one to
// what is on the other.
//   words    what a text says: {from, to}, as HTML
//   shape    a drawing, whole: {from, to}
//   attr     {name, from, to}, null for none
//   gone     the thing is no longer there
//   moved    it stands elsewhere now: {parent, after, before}, things of base beside which it stands
//   more     things that are new: {html, parent, after, before}
export function changesOf(base, theirs) {
  const { pairs, moved } = pairsOf(base, theirs)
  const back = new Map([...pairs].map(([a, b]) => [b, a]))
  const list = []
  // beside is where a thing of theirs stands, among those of base.
  const beside = (node) => {
    const parts = partsOf(theirs, node.parent)
    const i = parts.indexOf(node)
    const known = (one) => one.type === 'element' && back.has(one) && !moved.has(back.get(one))
    return { parent: back.get(node.parent), after: back.get(parts.slice(0, i).findLast(known)) ?? null, before: back.get(parts.slice(i + 1).find(known)) ?? null }
  }
  const look = (a, b) => {
    if (outer(base.text, a) === outer(theirs.text, b)) return
    for (const name of new Set([...a.attrs, ...b.attrs].map((one) => one.name))) {
      const [from, to] = [a, b].map((node) => (attr(node, name) ? (attr(node, name).bare ? true : value(node, name)) : null))
      if (from !== to) list.push({ kind: 'attr', at: a, name, from, to })
    }
    const isDrawn = a.tag === 'svg'
    if (isDrawn || (isText(base.text, a) && isText(theirs.text, b))) {
      const [from, to] = [inner(base, a), inner(theirs, b)]
      if (flat(from) !== flat(to)) list.push({ kind: isDrawn ? 'shape' : 'words', at: a, from, to })
      return
    }
    for (const kid of partsOf(base, a)) {
      const twin = pairs.get(kid)
      if (!twin) list.push({ kind: 'gone', at: kid })
      else if (kid.type === 'element') look(kid, twin)
      else if (flat(outer(base.text, kid)) !== flat(outer(theirs.text, twin))) list.push({ kind: 'words', at: kid, from: outer(base.text, kid), to: outer(theirs.text, twin) })
    }
    let last = null
    for (const kid of partsOf(theirs, b)) {
      if (back.has(kid)) {
        last = null
        if (moved.has(back.get(kid)) && back.has(kid.parent)) list.push({ kind: 'moved', at: back.get(kid), ...beside(kid) })
        continue
      }
      if (last) last.html += `\n${outer(theirs.text, kid)}`
      else list.push((last = { kind: 'more', at: a, html: outer(theirs.text, kid), ...beside(kid) }))
    }
  }
  look(base.body, theirs.body)
  return Object.assign(list, { twins: pairs })
}

// ---- on the page as it is now

// putBeside gives the edits that put some HTML into an element, beside things of it that stay.
function putBeside(text, parent, after, before, html) {
  const near = after ?? before
  if (!near) {
    const by = css.indentAt(text, parent.start)
    return [{ start: parent.open, end: parent.open, text: `\n${by}  ${indented(html, `${by}  `)}${elements(parent).length ? '' : `\n${by}`}` }]
  }
  const by = css.indentAt(text, near.start)
  const isAlone = !/\S/.test(text.slice(text.lastIndexOf('\n', near.start - 1) + 1, near.start))
  if (!isAlone) return [{ start: after ? near.end : near.start, end: after ? near.end : near.start, text: html }]
  const piece = indented(html, by)
  return [after ? { start: near.end, end: near.end, text: `\n${by}${piece}` } : { start: near.start, end: near.start, text: `${piece}\n${by}` }]
}

// isBuiltAs says whether two things are the same but for what they say.
const isBuiltAs = (a, b) => a.tag === b.tag && [...classes(a)].sort().join(' ') === [...classes(b)].sort().join(' ') && elements(a).length === elements(b).length && elements(a).every((kid, i) => isBuiltAs(kid, elements(b)[i]))

// asCopies has what is new be a copy of the components that something beside it is one of, where the two are built the same: a
// list with one card more has one copy more.
function asCopies(html, parent) {
  const isCopy = (node) => value(node, 'data-component') !== null
  const beside = elements(parent).filter((one) => find(one, isCopy))
  const page = new Page(html)
  const edits = []
  const mark = (node, like) => {
    for (const name of ['data-component', 'data-slot']) if (value(like, name) !== null) edits.push(...setAttr(html, node, name, value(like, name)))
    elements(node).forEach((kid, i) => mark(kid, elements(like)[i]))
  }
  for (const node of elements(page.root)) {
    const like = beside.find((one) => isBuiltAs(node, one))
    if (like) mark(node, like)
  }
  return css.apply(html, edits)
}

// listed takes a change of an attribute that is a list, as the classes, apart into what went and what came.
function listed(name, from, to) {
  if (name === 'class') return { has: (said) => new Map(wordsIn(said).map((one) => [one, true])), write: (all) => [...all.keys()].join(' ') || null, from: wordsIn(from), to: wordsIn(to) }
  if (name === 'style') return { has: declsIn, write: (all) => [...all].map(([one, said]) => `${one}: ${said}`).join('; ') || null, from: [...declsIn(from).keys()], to: [...declsIn(to).keys()] }
  return null
}

// said is what an attribute says after a change of it, {now} or {clash} where a person has changed the same.
function said(name, mine, { from, to }) {
  if (mine === to) return { now: mine }
  if (mine === from) return { now: to }
  const list = listed(name, from, to)
  if (!list) return { clash: true, now: to }
  const [all, had, next] = [mine, from, to].map(list.has)
  let isClash = false
  if (name === 'class') {
    const [went, came] = [[...had.keys()].filter((one) => !next.has(one)), [...next.keys()].filter((one) => !had.has(one))]
    const own = [...all.keys()].filter((one) => !had.has(one))
    // p-4 became p-6 there, and p-8 here.
    isClash = came.some((one) => stemOf(one) && own.some((other) => other !== one && stemOf(other) === stemOf(one)) && went.some((other) => stemOf(other) === stemOf(one) && !all.has(other)))
    for (const one of went) all.delete(one)
    for (const one of came) all.set(one, true)
    if (isClash) for (const one of own) if (came.some((other) => stemOf(other) === stemOf(one) && other !== one)) all.delete(one)
  } else {
    for (const one of new Set([...had.keys(), ...next.keys()])) {
      if (had.get(one) === next.get(one) || all.get(one) === next.get(one)) continue
      if (all.get(one) !== had.get(one)) isClash = true
      if (next.has(one)) all.set(one, next.get(one))
      else all.delete(one)
    }
  }
  return { clash: isClash, now: list.write(all) }
}

// placer answers where a change of the markup of something goes: the page, or that of the component that it is a part of by now, as
// {page, node, isPart, add(id, edits)}, null for nowhere. An edit of a component is made once, whichever of its copies asks for it.
// parts is a Map of those pages -> {edits}.
function placer(draft, file, mine, edits) {
  const parts = new Map()
  const copies = new Map()
  const besideFor = (copy) => {
    if (!copies.has(copy)) {
      const beside = besideOf(draft, file, copy.key)
      copies.set(copy, beside && { file: beside.one.file, page: beside.one.page, of: new Map([...beside.twins].map(([a, b]) => [a.key, b])) })
    }
    return copies.get(copy)
  }
  const onPage = (node) => ({ page: mine, node, isPart: false, add: (_id, some) => edits.push(...some) })
  const place = (node) => {
    const copy = copyIn(node)
    if (!copy) return onPage(node)
    const beside = besideFor(copy)
    const its = beside?.of.get(node.key)
    if (!its) return null
    if (!parts.has(beside.file)) parts.set(beside.file, { edits: [], done: new Set() })
    const part = parts.get(beside.file)
    const add = (id, some) => {
      if (!part.done.has(id)) part.edits.push(...some)
      part.done.add(id)
    }
    return { page: beside.page, file: beside.file, node: its, isPart: true, add }
  }
  return { parts, onPage, place }
}

// What each kind of change does to the thing of the page that it is about (node), true where that made one. on is what remark
// gives them.
const DOES = { words: write, shape: write, attr: say, gone: drop, more: put, moved: put }

function write({ mine, edits, clash }, change, node) {
  const { at, from, to } = change
  const isBare = at.type === 'text'
  const now = flat(isBare ? outer(mine.text, node) : inner(mine, node))
  if (now === flat(to) || (now !== flat(from) && !clash(change, node, now, flat(to)))) return false
  edits.push(...(isBare ? [{ start: node.start, end: node.end, text: to }] : setInner(mine.text, node, to)))
  return true
}

function say({ swaps, clash, onPage, place, isItself }, change, node) {
  const { name, from, to } = change
  const spot = isSaid.test(name) ? onPage(node) : place(node)
  // One that says its look itself wears none of the app's classes: what these say by now goes into that (itself.js).
  if (!spot || (name === 'class' && spot.isPart && isItself(spot.file))) return false
  const own = attr(spot.node, name)?.bare ? true : value(spot.node, name)
  const next = said(name, own, change)
  if (next.now === own || (next.clash && !clash(change, node, own, to))) return false
  if (spot.isPart && name === 'class') swaps.push({ key: node.key, from: wordsIn(from), to: wordsIn(to) })
  spot.add(`${name} ${spot.node.key}`, setAttr(spot.page.text, spot.node, name, next.now))
  return true
}

function drop({ base, mine, gone, called, clash, onPage, place }, change, node) {
  const isCopy = value(node, 'data-component') !== null
  let spot = node.type === 'text' ? onPage(node) : place(node)
  if (!spot) return false
  // A copy goes itself, and not its component.
  if (spot.isPart && isCopy && copyIn(node.parent) === null) spot = onPage(node)
  const isSame = plainly(outer(base.text, change.at)) === plainly(outer(mine.text, node))
  if (!isSame && !spot.isPart && !isCopy && !clash(change, node, texts(mine.text, node) || called(node), null)) return false
  if (!spot.isPart) gone.push(spot.node)
  spot.add(`gone ${spot.node.key}`, [{ ...without(spot.page.text, spot.node), whole: spot.node }])
  return true
}

function put(on, change, node) {
  const { mine, edits, gone, lost, called, place, twin } = on
  const isMove = change.kind === 'moved'
  const parent = twin(change.parent)
  if (!parent || parent.type !== 'element') {
    lost.push({ called: called(node), why: 'gone' })
    return false
  }
  const spot = place(parent)
  if (!spot || (isMove && (spot.isPart || copyIn(node.parent) || inside(parent, node)))) return false
  const [after, before] = [change.after, change.before].map((one) => {
    const near = twin(one)
    if (!near || near.parent !== parent) return null
    return spot.isPart ? place(near)?.node : near
  })
  if (isMove && node.parent === parent && isThere(node, after, before)) return false
  const html = isMove ? outer(mine.text, node) : asCopies(change.html, spot.node)
  if (!isMove && partsOf(mine, parent).some((one) => flat(outer(mine.text, one)) === flat(html))) return false
  spot.add(`more ${flat(html)}`, putBeside(spot.page.text, spot.node, after, before, html))
  if (isMove) {
    gone.push(node)
    edits.push({ ...without(mine.text, node), whole: node })
  }
  return true
}

// isThere says that a person has put something beside those things already.
function isThere(node, after, before) {
  const row = elements(node.parent)
  const i = row.indexOf(node)
  return after ? row[i - 1] === after : !before || row[i + 1] === before
}

// remark takes changes over into a page of a draft. decide says of one that a person changed too whether the app's is to be
// taken: decide({id, kind, key, called, mine, theirs}), and isItself(file) that a component says its look itself. It answers {n, swaps, lost}: how many were made; the classes that
// something in a copy of a component got others for, as its looks stand in the component's own rules; and what has no place
// here any more.
export function remark(draft, file, base, changes, decide, isItself = () => false) {
  const mine = draft.page(file)
  const { pairs } = pairsOf(base, mine)
  const [edits, gone, swaps, lost] = [[], [], [], []]
  const { parts, onPage, place } = placer(draft, file, mine, edits)
  const elementOf = (node) => (node.type === 'text' ? node.parent : node)
  const called = (node) => nameOf(mine, elementOf(node))
  const clash = ({ kind, name, at }, node, own, theirs) => decide({ id: `${file} ${kind} ${name ?? ''} ${at.start}`, kind, name, file, key: elementOf(node).key, called: called(node), mine: own, theirs })
  const twin = (node) => (node ? (pairs.get(node) ?? null) : null)
  const on = { base, mine, edits, gone, swaps, lost, called, clash, onPage, place, twin, isItself }
  let n = 0
  for (const change of changes) {
    const { kind, at, html } = change
    const node = twin(at)
    if (node) n += DOES[kind](on, change, node) ? 1 : 0
    // What a person took away stays away; what came into it has nowhere to go.
    else if (kind === 'more') lost.push({ called: texts(html, { children: [], ...at }) || at.tag, why: 'gone' })
  }
  // In what goes nothing else changes.
  const isLeft = (edit) => !gone.some((node) => edit.whole !== node && edit.start >= node.start && edit.end <= node.end && !(edit.start === edit.end && (edit.start === node.start || edit.start === node.end)))
  draft.edit(file, edits.filter(isLeft))
  for (const [path, { edits: some }] of parts) if (some.length) draft.edit(path, some)
  return { n, swaps, lost }
}

// without takes an element out with the line that it had for itself.
function without(text, { start, end }) {
  const line = text.lastIndexOf('\n', start - 1)
  const isAlone = line >= 0 && !/\S/.test(text.slice(line, start)) && /^[ \t]*(\n|$)/.test(text.slice(end))
  return { start: isAlone ? line : start, end, text: '' }
}
