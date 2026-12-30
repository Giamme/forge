// health.js: how well a design system is kept: tokens that nobody uses or that are nearly the same, values written out that a token
// says, sizes off the scale, things drawn again and again that are no component, copies that differ much, and what is outdated
// and still used. It asks one board, or a system with the boards that use it, and needs no page: only files.
import { areAlike } from './alike.js'
import { whole } from './bits.js'
import * as css from './css.js'
import { componentsOf, copiesOf, dropComponent, fits, isSpot, markupOf, nameIn, saysIn } from './components.js'
import { idOf } from './found.js'
import { far, NEAR, SAME } from './hues.js'
import { classes, elements, isText, Page, value } from './markup.js'
import { swapCopy } from './swap.js'
import { dropToken, namesIn, setToken, tokensOf, usesOf } from './tokens.js'
import { held, inStead, isOwn, pathsOf, scaleOf, tokenFor } from './values.js'
import { variantsOf } from './variants.js'

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const all = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : (list[0] ?? ''))
const some = (list, most = 5) => (list.length > most + 1 ? `${list.slice(0, most).join(', ')} and ${list.length - most} more` : all(list))
const px = (n) => String(Math.round(n * 100) / 100)

export const isSystem = (board) => board.data.kind === 'system'
// isStrict says that what stands on a board is held to its system: a board that uses the project's is, unless somebody said
// otherwise (asked, true or false).
export const isStrict = (board, asked = null) => asked ?? board.data.system === true

// ---- what the files say of the tokens and the components

const NOTE = /^[ \t]*\/\*\s*([\s\S]*?)\s*\*\//
const OUTDATED = /\bdeprecated\b[^]*?(--[\w-]+)|\bdeprecated\b/i
// tokenNotes are the words behind the tokens of a sheet, on their lines: name -> {about, isOutdated, instead}.
export function tokenNotes(text) {
  const notes = new Map()
  for (const item of css.walk(css.parse(text ?? '').items)) {
    if (item.kind !== 'decl' || !item.name.startsWith('--')) continue
    const said = NOTE.exec(text.slice(item.ended ? item.end + 1 : item.end))?.[1]
    if (!said) continue
    const outdated = OUTDATED.exec(said)
    notes.set(item.name, { about: said, isOutdated: !!outdated, instead: outdated?.[1] ?? null })
  }
  return notes
}

// componentNotes is what components.json says of each component, {} where it says nothing.
export function componentNotes(board) {
  const notes = {}
  for (const path of ['../../system/components.json', 'components.json']) {
    try {
      Object.assign(notes, JSON.parse(board.text(path) ?? '{}').components)
    } catch {
      // It does not read: the check of the board says so.
    }
  }
  return notes
}

const sheetsOf = (board) => [...new Set([board.tokensPath, ...(board.tokenSheets ?? []).map(({ path }) => path)])].filter(Boolean)
// tokensHere are the tokens that a board says itself, not those it has of the project's system.
function tokensHere(board) {
  const own = new Set(sheetsOf(board).filter(isOwn).flatMap((path) => [...css.walk(css.parse(board.text(path) ?? '').items)].flatMap((item) => (item.kind === 'decl' ? [item.name] : []))))
  return tokensOf(board).list.filter(({ name }) => own.has(name))
}

// renameUses has a draft say another token wherever it uses one; the token itself stays as it is.
function renameUses(draft, name, to) {
  const used = new RegExp(`(var\\(\\s*)${name}(?![\\w-])`, 'g')
  for (const path of pathsOf(draft)) {
    const text = draft.text(path)
    draft.edit(path, [...text.matchAll(used)].map((m) => ({ start: m.index + m[1].length, end: m.index + m[0].length, text: to })))
  }
}

// ---- the tokens

// A step of a scale that is used, as --space-5 among the others, is there for the next who needs it.
const stemOf = (name) => name.replace(/-[a-z\d]+$/i, '')
function* unusedTokens({ board, boards }) {
  const mine = tokensHere(board)
  const seers = isSystem(board) ? boards : [board]
  // What a system is used for only the boards that use it say; and a board that is just begun has not come to all of its tokens.
  if ((isSystem(board) && boards.length < 2) || (!isSystem(board) && board.frames.length < 3)) return
  const uses = seers.map(usesOf)
  const isUsed = ({ name }) => uses.some((one) => one.get(name))
  const isStep = (token) => mine.some((other) => other !== token && other.kind === token.kind && stemOf(other.name) === stemOf(token.name) && isUsed(other))
  const names = mine.filter((token) => !isUsed(token) && !isStep(token)).map(({ name }) => name)
  if (!names.length) return
  yield {
    rule: 'unused', tab: 'tokens', about: names, title: names.length === 1 ? `Nobody uses ${names[0]}` : 'Tokens nobody uses', text: `${some(names, 8)} ${names.length > 1 ? 'stand' : 'stands'} in ${board.tokensPath}, and no page says ${names.length > 1 ? 'any of them' : 'it'}.`,
    mend: { title: 'Delete them', takes: true, work: (draft) => names.forEach((name) => dropToken(draft, board.tokensPath, name)) },
  }
}

const isPlain = (token) => !/var\(/.test(token.value) && !/var\(/.test(token.dark ?? '')
function* sameTokens({ board, scale }) {
  const mine = tokensHere(board).filter(isPlain)
  const isMine = ({ name }) => mine.some((token) => token.name === name)
  const uses = usesOf(board)
  const n = ({ name }) => uses.get(name) ?? 0
  const [near, twins] = [[], []]
  // Two of one row of shades or sizes are meant to be close, and a ground and the words on another one may well be one colour.
  const isKin = (a, b) => stemOf(a.name) === stemOf(b.name)
  const colours = scale.colours.filter(isMine)
  for (const [i, a] of colours.entries()) {
    yield null
    for (const b of colours.slice(i + 1)) {
      const by = a.role === b.role && !isKin(a, b) ? Math.max(far(a.light, b.light), far(a.dark, b.dark)) : 1
      if (by < NEAR) (by < SAME ? twins : near).push([a, b, a.value, b.value])
    }
  }
  for (const steps of Object.values(scale.steps)) {
    const own = steps.filter(isMine)
    for (const [i, a] of own.entries()) for (const b of own.slice(i + 1)) if (Math.abs(a.n - b.n) <= 1 && !isKin(a, b)) (a.n === b.n ? twins : near).push([a, b, `${px(a.n)}px`, `${px(b.n)}px`])
  }
  const path = board.tokensPath
  const gone = new Set()
  for (const [a, b, isA, isB] of near) {
    // The one that is used more stays.
    const [stays, goes, told, other] = n(b) > n(a) ? [b, a, isB, isA] : [a, b, isA, isB]
    if (gone.has(goes.name) || gone.has(stays.name)) continue
    gone.add(goes.name)
    yield {
      rule: 'same', tab: 'tokens', about: [goes.name, stays.name], title: `${goes.name} is nearly ${stays.name}`, text: `${other} and ${told}: nobody sees which of the two it is. ${stays.name} is used ${count(n(stays), 'time')}, ${goes.name} ${count(n(goes), 'time')}.`,
      mend: { title: `Merge it into ${stays.name}`, work: (draft) => (renameUses(draft, goes.name, stays.name), dropToken(draft, path, goes.name)) },
    }
  }
  const first = new Map() // a token -> the one that says the same before it
  for (const [a, b] of twins) if (!first.has(b.name)) first.set(b.name, first.get(a.name) ?? a.name)
  if (!first.size) return
  const groups = [...Map.groupBy(first, ([, to]) => to)].map(([to, list]) => [to, ...list.map(([name]) => name)])
  // Names for two things that look alike today are no slip. That one follows the other is for somebody to want.
  yield {
    rule: 'twins', tab: 'tokens', about: groups.flat(), title: 'Tokens that say the same', text: `${some(groups.map(all), 4)} ${groups.length > 1 ? 'are each' : 'are'} one value under several names.`,
    mend: { title: 'Say the value once', takes: true, work: (draft) => groups.forEach(([to, ...names]) => names.forEach((name) => follow(draft, path, name, to))) },
  }
}
// follow makes a token another name of one.
function follow(draft, path, name, to) {
  setToken(draft, path, name, `var(${to})`)
  if (tokensOf(draft.board).list.find((token) => token.name === name)?.dark) setToken(draft, path, name, `var(${to})`, 'dark')
}

function* outdatedTokens({ board }) {
  const notes = new Map(sheetsOf(board).flatMap((path) => [...tokenNotes(board.text(path))]))
  const uses = usesOf(board)
  const names = new Set(tokensOf(board).list.map(({ name }) => name))
  for (const [name, { isOutdated, instead }] of notes) {
    const n = isOutdated ? (uses.get(name) ?? 0) : 0
    if (!n) continue
    const to = instead && names.has(instead) ? instead : null
    yield {
      rule: 'outdated', tab: 'tokens', about: [name], title: `${name} is outdated`, text: `It still stands in ${count(n, 'place')}. ${to ? `${to} takes its place.` : 'What takes its place is not said.'}`, at: atUses(board, name),
      ...(to && { mend: { title: `Take ${to}`, work: (draft) => renameUses(draft, name, to) } }),
    }
  }
}
// atUses are the places of a token, by the selectors of the rules and the keys of the elements that say it.
const atUses = (board, name) => pathsOf(board).filter((path) => namesIn(board.text(path)).includes(name)).map((file) => ({ file, key: null }))

// ---- what is written out

const WHAT = { color: 'colours', space: 'gaps', size: 'type', radius: 'corners', font: 'typefaces' }
const atOf = (list) => list.map(({ file, key, selector }) => ({ file, key, selector }))
const wherever = (list) => {
  const files = new Set(list.map(({ file }) => file)).size
  return `${count(list.length, 'place')}${files > 1 ? ` of ${files} files` : ''}`
}
function* writtenValues({ values, isHeld }) {
  const known = values.filter(({ how }) => how === 'is' || how === 'near')
  for (const [, list] of Map.groupBy(known, ({ kind, how, token }) => `${kind} ${how} ${token}`)) {
    const [{ kind, how, token, says }] = list
    const said = [...new Set(list.map((one) => one.said))]
    const verb = said.length > 1 ? 'are' : 'is'
    const isMeant = (one) => one.kind === kind && one.how === how && one.token === token
    yield {
      rule: 'written', grave: isHeld, about: [kind, how, token], n: list.length, at: atOf(list), title: `${some(said, 3)} ${verb} ${how === 'near' ? 'nearly ' : ''}${token}`,
      text: `Written out in ${wherever(list)}. ${how === 'near' ? `The token says ${says}.` : 'The token says the same, and what says it follows when it changes.'}`,
      mend: { title: `Say ${token}`, work: (draft) => inStead(draft, isMeant) },
    }
  }
}

function* offScale({ values, scale, isHeld }) {
  for (const kind of ['space', 'size', 'radius']) {
    const steps = scale.steps[kind]
    const list = values.filter((one) => one.kind === kind && one.how === 'none')
    if (!list.length || (!isHeld && steps.length < 3)) continue
    const said = [...new Set(list.map(({ n }) => n))].sort((a, b) => a - b).map((n) => `${px(n)}px`)
    yield {
      rule: 'off', grave: isHeld, about: [kind], n: list.length, at: atOf(list), title: `${{ space: 'Gaps', size: 'Type', radius: 'Corners' }[kind]} off the scale`,
      text: `${some(said, 6)}, in ${wherever(list)}. ${steps.length ? `The steps are ${some(steps.map(({ n }) => `${px(n)}`), 12)}.` : `No token is for ${WHAT[kind]} yet.`}`,
    }
  }
  if (!isHeld) return
  for (const kind of ['color', 'font']) {
    const list = values.filter((one) => one.kind === kind && one.how === 'none')
    if (!list.length) continue
    const said = [...new Map(list.map((one) => [one.said, one])).values()]
    yield {
      rule: 'foreign', grave: true, about: [kind], n: list.length, at: atOf(list), title: kind === 'color' ? 'Colours that no token says' : 'Typefaces that no token says',
      text: `${some(said.map(({ said: text, token }) => `${text}${token ? ` (${token} is the nearest)` : ''}`), 5)}, in ${wherever(list)}.`,
    }
  }
}

// ---- the components

const isPress = ({ tag }) => tag === 'a' || tag === 'button'
const WHOLE = /^(header|footer|nav|table|dialog|input|select|textarea)$/
const isSimple = (node) => elements(node).every((kid) => kid.tag === 'svg' || (kid.tag === 'span' && !elements(kid).length))
// doneBy is the component that does what an element is that somebody drew by hand: one that is built alike, or another button,
// another header, another field; null for none.
export const doneBy = (components, node) => components.find((one) => areAlike([one.node, node])) ?? components.find((one) => (isPress(node) && isPress(one.node) && isSimple(node) && isSimple(one.node)) || (WHOLE.test(node.tag) && one.node.tag === node.tag)) ?? null

const pagesOf = (board) => [...new Set(board.frames.map(({ file }) => file))].filter((file) => !nameIn(file) && board.page(file))
function* byHand({ board, isHeld }) {
  const components = isHeld ? componentsOf(board) : []
  if (!components.length) return
  const found = new Map()
  for (const file of pagesOf(board)) {
    yield null
    const look = (node) => {
      if (value(node, 'data-component') !== null || node.svg) return
      const one = node.parent && !/^(html|body|main)$/.test(node.tag) ? doneBy(components, node) : null
      if (one) found.set(one.name, [...(found.get(one.name) ?? []), { file, key: node.key }])
      else elements(node).forEach(look)
    }
    look(board.page(file).body)
  }
  for (const [name, at] of found) yield { rule: 'by hand', grave: true, about: [name], n: at.length, at, title: `Drawn by hand, though ${name} does it`, text: `${count(at.length, 'thing')} ${at.length > 1 ? 'are' : 'is'} built as the component ${name} is, and ${at.length > 1 ? 'follow' : 'follows'} none.` }
}

const LEAST = 3 // elements that a thing has at least, and times that it stands somewhere, to be worth a component
function* drawnAgain({ board }) {
  const shapes = new Map()
  const groups = new Map()
  // shape is a number for what an element is built of: two that have the same are built alike.
  const shape = (node, file, isCopy) => {
    const inCopy = isCopy || value(node, 'data-component') !== null
    const kids = node.tag === 'svg' ? [] : elements(node).map((kid) => shape(kid, file, inCopy))
    const words = `${node.tag}(${kids.map(({ id }) => id).join(' ')})`
    if (!shapes.has(words)) shapes.set(words, shapes.size)
    const [id, size] = [shapes.get(words), kids.reduce((sum, kid) => sum + kid.size, 1)]
    if (!inCopy && size >= LEAST && !/^(html|body|main|head|tr|td|th|thead|tbody|svg|ul|ol|form)$/.test(node.tag)) {
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id).push({ file, node, size })
    }
    return { id, size }
  }
  for (const file of pagesOf(board)) {
    yield null
    shape(board.page(file).body, file, false)
  }
  const often = [...groups.values()].map((like) => like.filter(({ node }) => areAlike([like[0].node, node]))).filter((like) => like.length >= LEAST).sort((a, b) => b[0].size - a[0].size)
  const taken = new Set()
  const outer = often.filter((like) => {
    const isIn = like.every(({ node }) => {
      for (let up = node.parent; up; up = up.parent) if (taken.has(up)) return true
      return false
    })
    if (!isIn) for (const { node } of like) taken.add(node)
    return !isIn
  })
  if (!outer.length) return
  const called = ({ file, node }) => (classes(node)[0] ? `.${classes(node)[0]}` : isText(board.page(file).text, node) ? node.tag : `<${node.tag}>`)
  const list = outer.sort((a, b) => b.length - a.length)
  yield {
    rule: 'again', about: [], n: list.length, at: list.flatMap((like) => like.map(({ file, node }) => ({ file, key: node.key }))), title: 'Drawn again and again',
    text: `${some(list.map((like) => `${called(like[0])} ${like.length} times`), 4)}, and ${list.length > 1 ? 'none of them is' : 'it is not'} a component: a change of one leaves the others as they are.`,
  }
}

const MUCH = 4 // things that a copy says otherwise than its component
// ownWords counts what a copy says of its look otherwise than its component does.
function ownWords(copy, was, words, isTop = true) {
  const said = new Map(was ? saysIn(was) : [])
  const styles = saysIn(copy).filter(([name, to]) => said.get(name) !== to && !(isTop && isSpot(name, to))).length
  const worn = was ? classes(copy).filter((name) => !classes(was).includes(name) && !(isTop && words.includes(name))).length : 0
  if (copy.tag === 'svg') return styles
  const [mine, theirs] = [elements(copy), was ? elements(was) : []]
  return styles + worn + Math.abs(mine.length - theirs.length) + mine.slice(0, theirs.length).reduce((sum, kid, i) => sum + (kid.tag === theirs[i].tag ? ownWords(kid, theirs[i], [], false) : 1), 0)
}
function* farCopies({ board }) {
  for (const one of componentsOf(board)) {
    yield null
    const [root] = elements(Page.of(markupOf(one)).root)
    const { words } = variantsOf(board, one.name)
    const far = copiesOf(board, one.name).filter(({ file }) => isOwn(file)).map((copy) => ({ ...copy, n: ownWords(board.page(copy.file).node(copy.key), root, words) })).filter(({ n }) => n >= MUCH)
    if (far.length) yield { rule: 'far', about: [one.name], n: far.length, at: far, title: `${far.length > 1 ? 'Copies' : 'A copy'} of ${one.name} that ${far.length > 1 ? 'differ' : 'differs'} much`, text: `${far.length > 1 ? `${count(far.length, 'copy', 'copies')} say up to ${Math.max(...far.map(({ n }) => n))} things` : `It says ${far[0].n} things`} otherwise than the component does. Make a variant of how it looks, or have it follow again.` }
  }
}

function* outdatedComponents({ board }) {
  const notes = componentNotes(board)
  const names = new Set(componentsOf(board).map(({ name }) => name))
  for (const [name, { status, instead }] of Object.entries(notes)) {
    const at = status === 'outdated' && names.has(name) ? copiesOf(board, name).filter(({ file }) => isOwn(file)) : []
    if (!at.length) continue
    const to = names.has(instead) && instead !== name && at.every(({ file }) => fits(board, instead, file)) ? instead : null
    yield {
      rule: 'outdated', about: [`component ${name}`], n: at.length, at, title: `${name} is outdated`, text: `${count(at.length, 'copy', 'copies')} of it still ${at.length > 1 ? 'stand' : 'stands'} on the board. ${to ? `${to} takes its place.` : 'What takes its place is not said.'}`,
      ...(to && { mend: { title: `Take ${to}`, work: (draft) => copiesOf(draft, name).filter(({ file }) => isOwn(file)).forEach(({ file, key }) => swapCopy(draft, file, key, to)) } }),
    }
  }
}

function* unusedComponents({ board, boards }) {
  if (isSystem(board) && boards.length < 2) return
  const seers = isSystem(board) ? boards : [board]
  const names = componentsOf(board).filter((one) => !one.system || isSystem(board)).map(({ name }) => name).filter((name) => !seers.some((one) => copiesOf(one, name).length))
  if (!names.length) return
  yield {
    rule: 'idle', tab: 'assets', about: names, title: names.length === 1 ? `Nobody uses ${names[0]}` : 'Components nobody uses', text: `${some(names, 8)} ${names.length > 1 ? 'have' : 'has'} no copy on any page.`,
    mend: { title: names.length > 1 ? 'Delete them' : 'Delete it', takes: true, work: (draft) => names.forEach((name) => dropComponent(draft, name)) },
  }
}

// ---- all of it

const RULES = [writtenValues, offScale, byHand, outdatedTokens, outdatedComponents, sameTokens, farCopies, drawnAgain, unusedTokens, unusedComponents]

// saysScore says in plain words how much of a board goes by its system, with what was counted.
function saysScore(boards, found, values) {
  const named = boards.reduce((sum, board) => sum + pathsOf(board).reduce((n, path) => n + (sheetsOf(board).includes(path) ? 0 : namesIn(board.text(path)).length), 0), 0)
  const out = values.filter(({ how }) => how !== null).length
  const has = boards.some((board) => tokensOf(board).list.length)
  if (!has) return { word: 'No system yet', text: 'Give the colours, sizes and gaps names, and make what comes back a component.', named, out }
  if (!named && !out) return { word: 'Not used yet', text: 'No page says a colour, a size or a gap yet.', named, out }
  const share = named / (named + out)
  const word = share >= 0.95 ? (found.length ? 'Nearly all by the system' : 'In good order') : share >= 0.8 ? 'Mostly by the system' : share >= 0.5 ? 'Half by the system' : 'Mostly drawn by hand'
  return { word, text: `${named} of ${named + out} colours, sizes and gaps say a token${out ? `, ${out} ${out > 1 ? 'are' : 'is'} written out` : ''}.`, named, out }
}

// looking goes over the design system of a board, or of a system with the boards that use it, and yields where it may be
// interrupted. It answers {findings, score}: each finding is {id, board, rule, title, text, grave, n, at, tab, mend}, at the places
// it is about, {file, key, selector}, and mend a step that sees to it, {title, work(draft), takes}, where that is safe; score is
// {word, text}. strict holds what stands on the boards to the system, and work reads a colour that only a browser can.
export function* looking(boards, { strict = false, work } = {}) {
  const list = [boards].flat()
  const findings = []
  const written = []
  for (const board of list) {
    const values = yield* held(board, work)
    written.push(...values)
    const at = { board, boards: list, values, scale: scaleOf(board, work), isHeld: strict }
    for (const rule of RULES) {
      for (const one of rule(at)) {
        if (!one) {
          yield null
          continue
        }
        const { about, grave = false, at: places = [], n = 1, tab = null, ...rest } = one
        findings.push({ id: idOf('system', one.rule, ...about), board: board.name, kind: 'system', grave, n, at: places, tab, ...rest })
      }
    }
  }
  return { findings: findings.sort((a, b) => b.grave - a.grave), score: saysScore(list, findings, written) }
}
export const health = (boards, how) => whole(looking(boards, how))

// ---- holding what somebody writes to the system

// strays lists what somebody writes, in CSS, in styles or in HTML, that the board's system would say, or does not know:
// {said, to, component}. to is what to write instead, null where no token is near.
export function strays(board, { written = [], html = '' }, work) {
  const scale = scaleOf(board, work)
  const list = []
  for (const one of written) {
    const { how, token, says } = tokenFor(scale, one)
    if (how === null) continue
    list.push({ kind: one.kind, said: one.said, name: one.name, selector: one.selector, how, token, says })
  }
  const components = componentsOf(board)
  const drawn = []
  const page = html ? Page.of(html) : null
  const look = (node) => {
    if (node.type === 'element' && (value(node, 'data-component') !== null || node.svg)) return
    const one = node.type === 'element' ? doneBy(components, node) : null
    if (one) drawn.push({ name: one.name, node, page })
    else elements(node).forEach(look)
  }
  if (page && components.length) look(page.root)
  return { values: list, drawn }
}
