// system.js: how a board and the project's design system come together: a design system to begin with, or made of how a board
// looks; a board that uses it; and a component that goes there, or becomes the board's own. Each is a change of a draft, one
// step to take back, for a person and for the AI's tools alike.
//
// What a draft cannot do comes before it: board.meetSystem reads the design system, and share copies pictures and typefaces
// to it, which the step then names (Draft.assets).
import { inCss, inHtml, leads } from './addresses.js'
import { at, isShared, SHARED, SYSTEM, unique } from './board.js'
import * as css from './css.js'
import { within } from './edit.js'
import { fontsIn, namesFont } from './fonts.js'
import { followed } from './components.js'
import { componentOf, componentsOf, copiesOf, copyIn, fileOf, homeOf, nameIn, pathsOf, rootOf } from './home.js'
import { keepOver, sayThemselves } from './itself.js'
import * as json from './json.js'
import { linkSheet, linkSystem, SHEET, sheetsFor } from './links.js'
import { classes, cut, setAttr, value, walk } from './markup.js'
import { classesIn, isGround, renamed } from './selector.js'
import { addBlock, classNames, settle, wrapOf } from './style.js'
import { bareOf, cutOut, namesIn, setAbout, tokensIn, tokensOf } from './tokens.js'

const TOKENS = 'tokens.css'
const ABOUT = 'components.json'
export const NAME = 'Design system'
export const SYSTEM_TOKENS = `${SHARED}${TOKENS}`
// What the tokens of a design system say that begins with nothing but what comes to it.
const EMPTY = `/* The project's design tokens. Every board that uses the design system links this file.
   Name what a value is for, not what it looks like. */
:root {
}
`

const isPage = (path) => path.endsWith('.html') && !isShared(path)
const pagesOf = (draft) => pathsOf(draft).filter((path) => isPage(path) && draft.text(path) !== null)

const boardJson = (title, about = '') => `${JSON.stringify({ forge_design_board: 1, kind: 'system', name: title, about: about || undefined, tokens: TOKENS, frames: [] }, null, 2)}\n`

// newSystem writes a design system to begin with, in a project that has none: sheets are its {tokens, components}, as the
// starter has them (begin.js).
export async function newSystem(bridge, { title = NAME, about = '', sheets }) {
  const texts = { [TOKENS]: sheets.tokens, [SHEET]: sheets.components, 'board.json': boardJson(title, about) } // what makes it one comes last
  for (const [path, text] of Object.entries(texts)) await bridge.files.write({ ...at(SYSTEM, path), text, ...(path === 'board.json' && { version: '' }) })
  return SYSTEM
}

// begun gives a project its first design system in a draft, with nothing in it yet, where it has none.
function begun(draft, title = NAME) {
  if (draft.text(`${SHARED}board.json`) !== null) return
  for (const [path, text] of [['board.json', boardJson(title)], [TOKENS, EMPTY], [SHEET, '']]) draft.write(SHARED + path, text)
}

const needed = (draft) => {
  if (draft.text(`${SHARED}board.json`) === null) throw new Error(`The project has no design system yet: ${SYSTEM} is where it would be`)
}

// ---- what sheets say

const plain = (text) => text.replace(/\s+/g, ' ').trim()
// placeOf is under which conditions and selectors a rule stands, with one name for a page's root.
function placeOf(rule) {
  const wraps = []
  for (let up = rule.parent; up; up = up.parent) wraps.unshift(up.kind === 'at' ? wrapOf(up) : up.selector)
  return plain([...wraps, rule.selector.replace(/^html(?=$|[[.:])/, ':root')].join(' { '))
}
// saysIn lists what a sheet says: {rule, place, decl, id}. id is what it speaks of: a token wherever it is said, and anything
// else in its place alone.
function saysIn(items) {
  return [...css.walk(items)].flatMap((rule) => {
    if (rule.kind !== 'rule') return []
    const place = placeOf(rule)
    return rule.items.filter((item) => item.kind === 'decl').map(bareOf).map((decl) => ({ rule, place, decl, id: decl.name.startsWith('--') ? decl.name : `${place} ${decl.name}` }))
  })
}
const wordsOf = ({ value: said, important }) => plain(`${said}${important ? ' !important' : ''}`)
// allSaid is a Map(id -> Map(place -> what it says)); say brings the addresses into the words of another file.
function allSaid(text, say = (words) => words) {
  const found = new Map()
  for (const { place, decl, id } of saysIn(css.parse(text).items)) {
    if (!found.has(id)) found.set(id, new Map())
    found.get(id).set(place, say(wordsOf(decl)))
  }
  return found
}

// alike says that two places say the same of a thing: all that the one says, and nothing that only the other does.
const alike = (one, two) => !!two && one.size === two.size && [...one].every(([place, words]) => two.get(place) === words)

// dropSame takes out of a sheet of the board what the design system's says in the same words, and answers the tokens that went
// and those that stay for they say something else. What the board says that one is for goes along, where the design system does not
// say it.
function dropSame(draft, path, theirs) {
  const own = allSaid(draft.text(path), (words) => inCss(words, compared(path, theirs, sharedNames(draft))))
  const system = allSaid(draft.text(theirs) ?? '')
  const same = new Set([...own].filter(([id, said]) => alike(said, system.get(id))).map(([id]) => id))
  const told = tokensIn(draft).list.filter(({ name, about, outdated }) => same.has(name) && (about || outdated))
  drop(draft, path, ({ id }) => same.has(id))
  for (const { name, about, outdated, instead } of told) {
    const now = tokensIn(draft).list.find((token) => token.name === name)
    if (now?.system && !now.about && !now.outdated) setAbout(draft, name, { about, outdated, instead })
  }
  const isToken = (id) => id.startsWith('--')
  return { dropped: [...same].filter(isToken), kept: [...own.keys()].filter((id) => isToken(id) && !same.has(id)) }
}

// drop takes some declarations out of a sheet, and the rules that say nothing by that, but for the first of the tokens: the
// next one goes there.
function drop(draft, path, isMeant) {
  for (let any = false; ; any = true) {
    const text = draft.text(path)
    const found = saysIn(css.parse(text).items).find(isMeant)
    if (!found) return any && closeUp(draft, path)
    const { rule } = found
    const isLast = rule.items.length === 1
    // A rule for a mode, as :root[data-density="compact"], is none that the next token goes into.
    const isBase = !rule.parent && isGround(rule.selector) && !/[.[]/.test(rule.selector) && found.decl.name.startsWith('--')
    if (!isLast || isBase) {
      // With a token goes what is said of it behind it.
      draft.edit(path, found.decl.name.startsWith('--') ? cutOut(text, [{ decl: found.decl, place: { item: rule } }]) : css.dropDecl(text, rule, found.decl.name))
      continue
    }
    let gone = rule
    while (gone.parent?.items.length === 1) gone = gone.parent
    draft.edit(path, css.dropBlock(text, gone))
  }
}

// closeUp takes out the empty lines that a drop leaves where groups of tokens stood.
function closeUp(draft, path) {
  const text = draft.text(path)
  const gaps = (body) => body.replace(/^\n(?:[ \t]*\n)+/, '\n').replace(/\n(?:[ \t]*\n)+([ \t]*)$/, '\n$1').replace(/\n(?:[ \t]*\n){2,}/g, '\n\n')
  const edits = css.parse(text).items.filter((item) => item.kind === 'rule' && isGround(item.selector)).map(({ open, close }) => ({ start: open, end: close, text: gaps(text.slice(open, close)) }))
  const above = /^(?:[ \t]*\n)+/.exec(text)
  if (above) edits.push({ start: 0, end: above[0].length, text: '' })
  draft.edit(path, edits.filter(({ start, end, text: said }) => said !== text.slice(start, end)))
}

// bringTokens has the design system say some tokens of the board that it does not know, in the places where the board says them,
// and answers those that it says otherwise.
function bringTokens(draft, names) {
  const own = draft.board.tokensPath
  if (!own || !names.length) return []
  const to = `${SHARED}${TOKENS}`
  const say = sent(own, to, sharedNames(draft))
  const [mine, theirs] = [allSaid(draft.text(own), (words) => inCss(words, say)), allSaid(draft.text(to) ?? '')]
  const { fresh, all } = reached(names, mine, theirs)
  for (const name of fresh) for (const [place, words] of mine.get(name)) sayAt(draft, to, place, name, words)
  dropSame(draft, own, to)
  return all.filter((name) => theirs.has(name) && !alike(mine.get(name), theirs.get(name)))
}

// reached are the tokens of the board that some names come to: all of them, and the fresh ones, which the design system does
// not know, with those that they are made of.
function reached(names, mine, theirs) {
  const all = new Set()
  const want = (name) => {
    if (all.has(name) || !mine.has(name)) return
    all.add(name)
    if (theirs.has(name)) return
    for (const words of mine.get(name).values()) for (const one of namesIn(words)) want(one)
    // Beside a text style stand its spacing and its case.
    for (const part of ['tracking', 'case']) want(`${name}-${part}`)
  }
  for (const name of names) want(name)
  return { all: [...all], fresh: [...all].filter((name) => !theirs.has(name)) }
}

// sayAt has a sheet say something in a place, as saysIn has it.
function sayAt(draft, path, place, name, words) {
  const text = draft.text(path) ?? ''
  const { items } = css.parse(text)
  const rule = [...css.walk(items)].findLast((item) => item.kind === 'rule' && placeOf(item) === place)
  if (rule) return draft.edit(path, css.setDecl(text, rule, name, words))
  const parts = place.split(' { ')
  const unit = css.step(text)
  const block = parts.slice(0, -1).reduceRight((inner, wrap) => `${wrap} {\n${inner.replace(/^(?=.)/gm, unit)}\n}`, css.ruleText(parts.at(-1), { [name]: words }, unit))
  return draft.edit(path, css.addBlock(text, block))
}

// facesOf are the typefaces that a sheet of the board brings and some words name: {family, item, files}.
function facesOf(from, path, words) {
  const text = path && from.text(path)
  if (!text) return []
  return css.parse(text).items.filter((item) => item.kind === 'at' && item.name === 'font-face').flatMap((item) => {
    const [font] = fontsIn([item], path).values()
    return font && namesFont(words, font.family) ? [{ family: font.family, item, files: font.faces.map((face) => face.path).filter(Boolean) }] : []
  })
}

// bringFaces has the design system bring the typefaces of the board that some words name, unless it has one of that name.
function bringFaces(draft, words) {
  const own = draft.board.tokensPath
  const to = `${SHARED}${TOKENS}`
  const has = fontsIn(css.parse(draft.text(to) ?? '').items, to)
  for (const { family, item } of facesOf(draft, own, words).reverse()) {
    if (has.has(family)) continue
    const text = draft.text(own)
    draft.edit(to, css.addBlock(draft.text(to) ?? '', inCss(css.moved(text, item), sent(own, to, sharedNames(draft)))))
    draft.edit(own, css.dropBlock(text, item))
  }
}

// ---- pictures and typefaces

// addressesIn are the files of the board that one of its pages or sheets names.
function addressesIn(from, path) {
  const found = new Set()
  const look = (address) => {
    const to = within(path, address)
    if (to) found.add(to)
    return address
  }
  const text = from.text(path)
  if (text !== null) path.endsWith('.css') ? inCss(text, look) : inHtml(text, look)
  return [...found]
}

// needsOf are the pictures and typefaces of the board that go along to the design system: with a component of that name and
// those in it, or, without a name, with all of the board's look.
export function needsOf(board, name = null) {
  const from = board.draft()
  settled(from, name === null ? ownParts(from) : insideOf(from, name))
  const parts = name === null ? ownParts(from) : insideOf(from, name)
  const files = [...parts.map(({ file }) => file), ...(name === null ? [board.tokensPath, SHEET] : [])].filter(Boolean)
  const said = new Set(files.flatMap((file) => addressesIn(from, file)))
  if (name !== null && parts.length) {
    const { rules, names } = lookOf(from, parts)
    const own = board.tokensPath
    const mine = own ? allSaid(from.text(own)) : new Map()
    const { fresh } = reached(names, mine, allSaid(from.text(`${SHARED}${TOKENS}`) ?? ''))
    const values = fresh.flatMap((one) => [...mine.get(one).values()])
    const look = (path) => (address) => (said.add(within(path, address)), address)
    for (const { text } of rules) inCss(text, look(SHEET))
    for (const words of values) inCss(words, look(own))
    for (const { files: some } of facesOf(from, own, wordsFor(rules, parts, values))) for (const file of some) said.add(file)
  }
  return board.assets.filter(({ path }) => !isShared(path) && said.has(path)).map(({ path }) => path)
}

const sames = new WeakMap() // a board -> Map(a file of its own -> the same one in the design system)
const sharedNames = (draft) => sames.get(draft.board) ?? new Map()

// share copies files of the board to the design system, so that this can show them, and answers those that are new there, for
// the step to name. read(path) answers the bytes of one. One that is there already, byte for byte, is not copied again.
export async function share(board, paths, read) {
  const names = new Map()
  const added = []
  const taken = new Set(board.assets.map(({ path }) => path.toLowerCase()))
  for (const path of paths) {
    const data = await read(path)
    const there = board.assets.find((asset) => asset.path === SHARED + path)
    if (there && isSame(data, await read(there.path))) {
      names.set(path, there.path)
      continue
    }
    const [, stem, ending] = /^(.+?)(\.\w+)?$/.exec(path)
    const to = `${unique(SHARED + stem, (one) => taken.has(`${one}${ending ?? ''}`.toLowerCase()))}${ending ?? ''}`
    taken.add(to.toLowerCase())
    await board.bridge.files.put({ ...at(board.name, to), data })
    names.set(path, to)
    added.push(to)
  }
  sames.set(board, names)
  return added
}
const isSame = (one, two) => {
  const [a, b] = [one, two].map((data) => new Uint8Array(data))
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

// sent gives an address in a file that goes to the design system as it has to be said there. What a page there would lead to on
// this board leads nowhere, and what is not there stays as it was written.
const sent = (from, to, names) => {
  const lead = leads(from, to, names)
  return (address) => {
    const path = within(from, address)
    if (path === null) return address
    if (isShared(path) || names.has(path)) return lead(address)
    return /^frames\//.test(path) ? '#' : address
  }
}

// compared gives an address of the board as the design system would say it, for the two to be told apart: a file that both have
// under one name is not the same for that.
const compared = (from, to, names) => {
  const say = sent(from, to, names)
  return (address) => {
    const path = within(from, address)
    return path === null || isShared(path) || names.has(path) ? say(address) : `${path} of the board`
  }
}

// ---- a board that uses it

// useSystem has a board use the project's design system: its pages link that one's sheets before its own, and what the board's
// tokens say in the same words goes. It answers {dropped, kept}: the tokens that are the system's now, and those that the
// board goes on saying otherwise.
export function useSystem(draft) {
  needed(draft)
  draft.set(null, { system: true })
  for (const file of pagesOf(draft)) linkSystem(draft, file)
  const own = draft.board.tokensPath
  return own ? dropSame(draft, own, `${SHARED}${TOKENS}`) : { dropped: [], kept: [] }
}

// makeSystem has the project's design system begin as what a board looks like: its tokens, its components with what dresses
// them, and what share has copied of the pictures and typefaces that they name (added). The board uses it from then on, and
// looks as it did. sheets are {own, components}, what its own sheets say then, as the starter has them (begin.js). It answers
// the names of the components.
export function makeSystem(draft, { title = NAME, added = [], sheets = { own: '', components: '' } } = {}) {
  if (draft.text(`${SHARED}board.json`) !== null) throw new Error('The project has a design system already: use that one, and move to it what it lacks')
  const { board } = draft
  const tokens = board.tokensPath
  const parts = ownParts(draft)
  const keep = settled(draft, parts)
  // The sheets that the one of the tokens imports go with it.
  const more = tokensOf(board).sheets.filter(({ path, system }) => !system && path !== tokens).map(({ path }) => path)
  const names = new Map([...sharedNames(draft), ...(tokens ? [[tokens, `${SHARED}${TOKENS}`]] : []), ...more.map((path) => [path, SHARED + path]), [SHEET, SHARED + SHEET], ...parts.map(({ file }) => [file, SHARED + file])])
  const pages = pagesOf(draft).filter((file) => !nameIn(file) && sheetsFor(draft, file).some(({ path }) => path === tokens || path === SHEET))
  const move = (path, to, empty) => {
    const text = draft.text(path)
    if (text === null) return
    draft.write(to, (path.endsWith('.css') ? inCss : inHtml)(text, sent(path, to, names)))
    draft.write(path, empty)
  }
  draft.write(`${SHARED}board.json`, boardJson(title))
  if (tokens) move(tokens, `${SHARED}${TOKENS}`, sheets.own)
  else draft.write(`${SHARED}${TOKENS}`, EMPTY)
  for (const path of more) move(path, SHARED + path, null)
  if (draft.text(SHEET) === null) draft.write(SHARED + SHEET, '')
  else move(SHEET, SHARED + SHEET, sheets.components)
  for (const { file } of parts) move(file, SHARED + file, null)
  if (draft.text(ABOUT) !== null) {
    draft.write(SHARED + ABOUT, draft.text(ABOUT))
    draft.write(ABOUT, null)
  }
  draft.set(null, { system: true })
  for (const file of pages) linkSystem(draft, file)
  reframe(draft, names)
  keep()
  draft.assets.push(...added)
  tidy(draft)
  return parts.map(({ name }) => name).sort()
}

// reframe has the frames that showed a component show the page that it has now.
function reframe(draft, names) {
  for (const { id, file } of draft.data.frames) if (names.has(file)) draft.set(id, { file: names.get(file) })
}

// tidy takes the board's own copies of what went to the design system away, where nothing on the board shows them any more.
function tidy(draft) {
  const used = new Set(pathsOf(draft).filter((path) => /\.(css|html)$/.test(path) && !isShared(path) && draft.text(path) !== null).flatMap((path) => addressesIn(draft, path)))
  draft.gone.push(...[...sharedNames(draft).keys()].filter((path) => !used.has(path) && !draft.gone.includes(path)))
}

// ---- a component that goes from one to the other

// insideOf are a component of the board and those of the board's own that it is made of, the innermost first.
function insideOf(from, name, seen = new Set()) {
  if (seen.has(name)) return []
  seen.add(name)
  const one = componentOf(from, name)
  if (!one || one.system) return []
  const names = [...walk(one.node)].map((node) => (node.type === 'element' && node !== one.node ? value(node, 'data-component') : null)).filter(Boolean)
  return [...names.flatMap((inner) => insideOf(from, inner, seen)), one]
}

// ownParts are the components of the board's own, each after those that it is made of.
function ownParts(from) {
  const seen = new Set()
  return componentsOf(from).filter(({ system }) => !system).flatMap(({ name }) => insideOf(from, name, seen))
}

// settled has the look of some components stand in components.css alone, whatever else dressed them on the board (itself.js). It
// answers what is to be done once they are where they go, for their copies to look as they did.
function settled(draft, parts) {
  for (const { file } of parts) settle(draft, file)
  const { names, keep } = sayThemselves(draft, parts.map(({ name }) => name))
  for (const name of names) followed(draft, name)
  return keep
}

// ownWorn answers for an element of a component which of its classes are the component's: of a copy of another one in it, those that
// this other one does not wear. from is where the components are.
function ownWorn(from, { file, node }) {
  const theirs = new Map() // a component -> what it wears
  return (at) => {
    const copy = copyIn(at.parent) ?? (at === node ? null : copyIn(at))
    const other = value(at, 'data-component') !== null && at !== node ? at : copy === node ? null : copy
    const name = other && value(other, 'data-component')
    if (!name) return classes(at)
    if (!theirs.has(name)) theirs.set(name, new Set([...walk(componentOf(from, name, file)?.node ?? { children: [] })].filter(({ type }) => type === 'element').flatMap(classes)))
    return classes(at).filter((it) => !theirs.get(name).has(it))
  }
}

// wornIn are the classes of a component's elements, but for those that the copies of others in it have of these.
const wornIn = (from, one) => new Set([...walk(one.node)].filter(({ type }) => type === 'element').flatMap(ownWorn(from, one)))

// lookOf is what a sheet says for some components: rules, {n, wraps, parts, text, left}, with the selectors that are for them,
// the text of the rule with those alone, and the selectors that it is for besides; the movements that they name; and the
// names of the tokens that all this and their pages speak of. A selector is for a component when it names a class of it and none that is
// another one's alone.
function lookOf(from, parts, sheet = homeOf(parts[0].file)) {
  const mine = new Set(parts.flatMap((one) => [...wornIn(from, one)]))
  const others = new Set(componentsOf(from).filter(({ file }) => !parts.some((one) => one.file === file) && homeOf(file) === sheet).flatMap((one) => [...wornIn(from, one)]))
  const text = from.text(sheet) ?? ''
  const isTheirs = (part) => {
    const names = classesIn(part)
    return names.some((name) => mine.has(name)) && !names.some((name) => others.has(name) && !mine.has(name))
  }
  const rules = []
  const all = [...css.walk(css.parse(text).items)]
  for (const [n, rule] of all.entries()) {
    if (rule.kind !== 'rule' || rule.parent?.kind === 'rule') continue
    const selectors = css.split(rule.selector)
    const its = selectors.filter(isTheirs)
    if (!its.length) continue
    const wraps = []
    for (let up = rule.parent; up; up = up.parent) wraps.unshift(wrapOf(up))
    const said = css.moved(text, rule)
    rules.push({
      n,
      wraps,
      parts: its,
      text: its.length === selectors.length ? said : `${its.join(', ')} ${said.slice(said.indexOf('{'))}`,
      left: selectors.filter((part) => !its.includes(part) || classesIn(part).some((name) => others.has(name))),
    })
  }
  const words = wordsFor(rules, parts)
  const motion = all.filter((item) => item.kind === 'at' && /keyframes$/.test(item.name) && new RegExp(`animation[^;}]*[\\s:,]${item.prelude}(?![\\w-])`).test(words)).map((item) => ({ name: item.prelude, text: css.moved(text, item) }))
  return { rules, motion, names: [...new Set([...namesIn(words), ...motion.flatMap((one) => namesIn(one.text))])] }
}

const wordsFor = (rules, parts, more = []) => [...rules.map((one) => one.text), ...parts.map(({ page }) => page.text), ...more.map((words) => `: ${words}`)].join('\n')

// dress has a sheet say what lookOf found, with the addresses and the classes as they are there.
function dress(draft, file, sheet, { rules, motion }, say, calls) {
  if (draft.text(sheet) === null) draft.write(sheet, '')
  const has = (name) => [...css.walk(css.parse(draft.text(sheet)).items)].some((item) => item.kind === 'at' && /keyframes$/.test(item.name) && item.prelude === name)
  for (const { name, text } of motion) if (!has(name)) addBlock(draft, file, () => inCss(text, say), sheet, [], { inTurn: true })
  for (const { text, wraps } of rules) {
    const open = text.indexOf('{')
    addBlock(draft, file, () => inCss(`${renamed(text.slice(0, open), calls)}${text.slice(open)}`, say), sheet, wraps, { inTurn: true })
  }
}

// callAnew gives the classes of some components other names on their pages, a Map(was -> now).
function callAnew(draft, file, calls) {
  if (!calls.size) return
  const page = draft.page(file)
  const node = rootOf(page)
  const own = ownWorn(draft, { file, node })
  draft.edit(file, [...walk(node)].flatMap((at) => {
    const names = at.type === 'element' ? own(at).filter((name) => calls.has(name)) : []
    return names.length ? setAttr(page.text, at, 'class', classes(at).map((name) => (names.includes(name) ? calls.get(name) : name)).join(' ')) : []
  }))
}

// freshNames are other names for the classes of some components that taken(name) says somebody has.
function freshNames(names, taken) {
  const calls = new Map()
  const used = new Set(names)
  for (const name of names) {
    if (!taken(name)) continue
    const to = unique(name, (one) => used.has(one) || taken(one))
    used.add(to)
    calls.set(name, to)
  }
  return calls
}

// sayOf brings what components.json says of a component along to another one.
function sayOf(draft, name, from, to) {
  const told = from && draft.text(from) !== null ? JSON.parse(draft.text(from)).components?.[name] : null
  if (!told) return
  if (draft.text(to) === null) draft.write(to, `${JSON.stringify({ forge_design_components: 1, components: {} }, null, 2)}\n`)
  draft.edit(to, json.set(draft.text(to), ['components', name], told))
}

// toSystem moves a component of the board to the design system, with those of the board's own that it is made of: their
// pages, what dresses them, the tokens that only the board knew, and the pictures that share copied (added). A project that
// has no design system gets one by it, and a board that does not use it does so from then on. Its copies on the board stay as
// they are, and follow it there. It answers {names, others}: the components that went, and the tokens that they use and that
// the design system says otherwise than this board.
export function toSystem(draft, name, { added = [] } = {}) {
  const parts = insideOf(draft, name)
  if (!parts.length) throw new Error(`The board has no component ${name} of its own`)
  begun(draft)
  if (!draft.system) useSystem(draft)
  const taken = parts.find((one) => draft.text(SHARED + one.file) !== null)
  if (taken) throw new Error(`The design system has a component ${taken.name} already: give this one another name first`)
  const keep = settled(draft, parts)
  const its = parts.map((one) => componentOf(draft, one.name))
  const look = lookOf(draft, its)
  const others = bringTokens(draft, look.names)
  bringFaces(draft, `${wordsFor(look.rules, its)}\n${draft.text(`${SHARED}${TOKENS}`)}`)
  const [first] = parts
  const names = new Map([...sharedNames(draft), [draft.board.tokensPath, `${SHARED}${TOKENS}`], [SHEET, SHARED + SHEET], ...parts.map(({ file }) => [file, SHARED + file])])
  const theirs = classNames(draft, isShared)
  const calls = freshNames(new Set(its.flatMap((one) => [...wornIn(draft, one)])), (one) => theirs.has(one))
  dress(draft, SHARED + first.file, SHARED + SHEET, look, sent(SHEET, SHARED + SHEET, names), calls)
  leave(draft, SHEET, look)
  for (const { file, name: own } of parts) {
    callAnew(draft, file, calls)
    draft.write(SHARED + file, inHtml(draft.text(file), sent(file, SHARED + file, names)))
    linkOnce(draft, SHARED + file)
    for (const path of [TOKENS, SHEET]) linkSheet(draft, SHARED + file, SHARED + path)
    draft.write(file, null)
    sayOf(draft, own, ABOUT, SHARED + ABOUT)
    if (draft.text(ABOUT) !== null) draft.edit(ABOUT, json.remove(draft.text(ABOUT), ['components', own]))
    for (const copy of copiesOf(draft, own)) linkSystem(draft, copy.file)
  }
  reframe(draft, names)
  keep()
  draft.assets.push(...added)
  tidy(draft)
  return { names: parts.map((one) => one.name), others }
}

// linkOnce takes the links out of a page that lead to a sheet which it links already.
function linkOnce(draft, file) {
  for (;;) {
    const page = draft.page(file)
    const links = [...walk(page.root)].filter((node) => node.type === 'element' && node.tag === 'link').map((node) => ({ node, path: within(file, value(node, 'href') ?? '') }))
    const again = links.find(({ path }, i) => path && links.findIndex((one) => one.path === path) < i)
    if (!again) return
    draft.edit(file, cut(page.text, again.node))
  }
}

// leave takes out of the board's sheet what went with some components and is for nothing else there.
function leave(draft, sheet, { rules, motion }) {
  for (const { n, left } of rules.toSorted((a, b) => b.n - a.n)) {
    const text = draft.text(sheet)
    let gone = [...css.walk(css.parse(text).items)][n]
    if (left.length) {
      if (left.length < css.split(gone.selector).length) draft.edit(sheet, [{ start: gone.start, end: gone.to, text: left.join(', ') }])
      continue
    }
    while (gone.parent?.items.length === 1) gone = gone.parent
    draft.edit(sheet, css.dropBlock(text, gone))
  }
  for (const { name } of motion) {
    const text = draft.text(sheet)
    if (new RegExp(`animation[^;}]*[\\s:,]${name}(?![\\w-])`).test(text)) continue
    const act = css.parse(text).items.find((item) => item.kind === 'at' && /keyframes$/.test(item.name) && item.prelude === name)
    if (act) draft.edit(sheet, css.dropBlock(text, act))
  }
}

// toBoard makes a component of the design system one of the board's own, by the same name: it looks as it did, its copies on
// this board follow it from then on, and what becomes of it in the design system is no matter of this board. Its classes get
// names of their own, or the system's rules would go on dressing it.
export function toBoard(draft, name) {
  const one = componentOf(draft, name)
  if (!one) throw new Error(`There is no component ${name}`)
  if (!one.system) throw new Error(`${name} is this board’s own already`)
  const file = fileOf(name)
  const { isAny, keep } = keepOver(draft, name)
  const look = lookOf(draft, [one])
  const said = new Set(look.rules.flatMap(({ parts }) => parts.flatMap(classesIn)))
  const taken = classNames(draft)
  const calls = freshNames(new Set([...wornIn(draft, one)].filter((it) => said.has(it))), (it) => taken.has(it))
  const { page } = one
  draft.write(file, inHtml(page.text, leads(one.file, file)))
  callAnew(draft, file, calls)
  dress(draft, file, SHEET, look, leads(SHARED + SHEET, SHEET), calls)
  if (draft.board.tokensPath) linkSheet(draft, file, draft.board.tokensPath)
  linkSheet(draft, file, SHEET)
  for (const copy of copiesOf(draft, name)) linkSheet(draft, copy.file, SHEET)
  if (isAny) {
    keep()
    followed(draft, name)
  }
  reframe(draft, new Map([[one.file, file]]))
  sayOf(draft, name, SHARED + ABOUT, ABOUT)
  return name
}
