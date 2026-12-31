// itself.js: a component that says all of its look itself. One that was made of a screen of an app wears that app's classes, and
// what they say stands in sheets of the whole board (shared.css and styles/, landing.js), with what the app sets back on every
// page. In the design system and on another board these sheets are not there, and they are no matter of either: they speak of all
// that stands on a page. So what they say of each of its elements becomes a rule of that one's own in components.css, by a class of
// its own, and the classes that nothing else speaks of go. What it had of the page around it, its type and its colour, it says too.
//
// Nobody is to see a difference: what a copy would look otherwise in by that, the copy says itself (keepCopies).
import { inCss, leads } from './addresses.js'
import { ruleOf, rulesIn as listed } from './blend.js'
import { isShared, slug, unique } from './board.js'
import { besideOf } from './copy.js'
import * as css from './css.js'
import { asWords, isMotion, last, longs, moves, written } from './dress.js'
import { within } from './edit.js'
import { componentOf, copiesOf, copyIn, homeOf, markIn, rootOf, wornApart } from './home.js'
import { SHEET, sheetsFor } from './links.js'
import { sayEach } from './looks.js'
import { classes, cut, elements, setAttr, value, walk } from './markup.js'
import { whileOn } from './modes.js'
import { followElements } from './properties.js'
import { INHERITED, Seen } from './seen.js'
import { classesIn, classNamed, classText, held, isNamed } from './selector.js'
import { putRules } from './sheeting.js'
import { addRule, classNames, plain, nameOwn, setClasses, wrapsOf } from './style.js'
import { tokensOf } from './tokens.js'
import { nameFor } from './utility.js'

const isElement = (node) => node.type === 'element'
const ALWAYS = { when: '', state: '', wraps: [] }
const isLasting = ({ when, state, wraps }) => !when && !state && !wraps.length
const longsOf = (decls) => decls.flatMap((decl) => Object.entries(longs(decl)))

// ownSheets are those of a board that say its tokens and dress its components: every page has them, here or in the design system.
const ownSheets = (from, file) => new Set([...tokensOf(from.board ?? from).sheets.map(({ path }) => path), (from.board ?? from).tokensPath, homeOf(file) ?? SHEET])
// leansOn are the other sheets that a page links, by their paths.
export function leansOn(from, file) {
  const own = ownSheets(from, file)
  return new Set(sheetsFor(from, file).map(({ path }) => path).filter((path) => path && !isShared(path) && !own.has(path)))
}
const namedIn = (sheets, isMeant) => new Set(sheets.filter(({ path }) => isMeant(path)).flatMap(({ items }) => [...css.walk(items)].flatMap((item) => (item.kind === 'rule' ? classesIn(item.selector) : []))))

// ownNodes are the elements of a component that are its own, and copyNodes those of the copies of others in it.
const allIn = (root) => [...walk(root)].filter(isElement)
const isOfCopy = (root) => (node) => node !== root && copyIn(node) !== null && copyIn(node) !== root
const ownNodes = (root) => allIn(root).filter((node) => !isOfCopy(root)(node))
const copyNodes = (root) => allIn(root).filter(isOfCopy(root))

// ---- what is said of an element

// What a browser says of these itself: what an app sets back there is a word of its own.
const DRESSED = /^(body|p|h[1-6]|ul|ol|dl|dd|menu|blockquote|figure|fieldset|legend|pre|hr|table|td|th|button|input|select|textarea|iframe|dialog|progress|meter|optgroup)$/
const isNone = (said) => /^0(px|rem|em)?$/.test(said)
const SIDE = /^(?:(padding|margin)-\w+|border-(\w+)-width)$/

// needful are the words of an element without those that say what it is anyway: no distance, no line.
function needful(tag, decls, others) {
  const rest = [...decls, ...others]
  const longs = longsOf(rest)
  const isRoomy = longs.some(([name, said]) => /^(padding-|border-\w+-width$)/.test(name) && !isNone(said))
  const has = (part, but) => new Set(longsOf(rest.filter((decl) => decl !== but)).filter(([name]) => name.startsWith('border-') && name.endsWith(part)).map(([name]) => name.slice(7, -part.length)))
  const isPlainBorder = (decl) => {
    const [styles, widths] = [has('-style', decl), has('-width', decl)]
    return [...new Set([...styles, ...widths])].every((side) => styles.has(side) && widths.has(side))
  }
  return decls.filter((decl) => {
    if (decl.name === 'box-sizing') return isRoomy
    if (DRESSED.test(tag)) return true
    const sides = longsOf([decl]).filter(([name]) => SIDE.test(name))
    if (!sides.length || !sides.every(([, said]) => isNone(said))) return true
    return decl.name === 'border' && !isPlainBorder(decl)
  })
}

// partsOf are the parts of an element that no tag stands for and that show something: '' for itself.
function partsOf(seen, node) {
  const shows = (drawn) => {
    const list = seen.of(node, drawn).filter(({ lean }) => lean)
    if (/^::(before|after)$/.test(drawn)) return seen.of(node, drawn).some(({ decls }) => decls.some((decl) => decl.name === 'content' && !/^(none|normal)$/.test(decl.value)))
    if (drawn === '::placeholder') return /^(input|textarea)$/.test(node.tag)
    return list.some(({ text }) => isNamed(text))
  }
  return ['', ...new Set(seen.all(node).map(({ drawn }) => drawn).filter((drawn) => drawn && shows(drawn)))]
}

// spoken is all that the sheets that it leans on say of an element: [{selector, wraps, decls}], selector being what comes behind its class.
// pick(entry) picks some of it.
function spoken(seen, node, pick = null) {
  return partsOf(seen, node).flatMap((drawn) => {
    const blocks = seen.lookOf(node, { drawn, only: pick })
    const [first] = blocks
    if (first && isLasting(first) && !pick) first.decls = needful(node.tag, first.decls, [...blocks.slice(1).flatMap(({ decls }) => decls), ...seen.of(node, drawn).filter(({ lean }) => !lean).flatMap(({ decls }) => decls)])
    return blocks.filter(({ decls }) => decls.length).map(({ when, state, wraps, decls }) => ({ selector: `${state}${when && whileOn(when)}${drawn}`, wraps, decls }))
  })
}

// ---- what it has of the page around it

const ROOT_SIZE = '1rem'
const FIRSTS = /^(normal|auto|none|initial|start|left|visible)$/

// reliesOn says that something in a component has a property of what stands around that.
function reliesOn(seen, root, name) {
  const says = (node) => {
    const has = seen.best(seen.of(node), name)
    return has && !/^(inherit|unset)$/.test(has.value) && !(name === 'font-size' && /(\d(em|%)|larger|smaller)$/.test(has.value))
  }
  const shows = (node) => (name === 'color' ? !elements(node).length : false) || node.children.some((kid) => kid.type === 'text' && /\S/.test(seen.page.text.slice(kid.start, kid.end)))
  return allIn(root).some((node) => {
    if (!shows(node)) return false
    for (let up = node; up; up = up.parent) {
      if (says(up)) return false
      if (up === root) return true
    }
    return false
  })
}

// fromAround are the words that the outer element of a component says for what it had of its page: [{when, wraps, decls}]. What the copies
// have of the box that each stands in goes on to be that one's to say. copies are {seen, node}.
function fromAround(seen, root, copies) {
  const found = new Map()
  const say = (at, name, said) => {
    const key = JSON.stringify([at.when, at.wraps])
    if (!found.has(key)) found.set(key, { when: at.when, state: '', wraps: at.wraps, decls: [] })
    found.get(key).decls.push({ name, value: said })
  }
  for (const name of INHERITED) {
    const always = seen.ground(name)
    const size = name === 'font-size' && !always ? ROOT_SIZE : null
    const passing = seen.groundTurns(name)
    if ((!always?.lean && !size && !passing.length) || !reliesOn(seen, root, name)) continue
    if (copies.some((copy) => copy.seen.around(copy.node, name) !== null && reliesOn(copy.seen, copy.node, name))) continue
    if (size || (always?.lean && !FIRSTS.test(always.value))) say(ALWAYS, name, size ?? always.value)
    for (const at of passing) say(at, name, seen.ground(name, at).value)
  }
  return [...found.values()]
}

// ---- the names of its elements

const CALLED = { a: 'link', b: 'strong', div: 'box', span: 'text', p: 'text', img: 'picture', svg: 'icon', ul: 'list', ol: 'list', li: 'item' }
const callFor = (seen, name, node) => {
  const own = nameFor(seen, classes(node))
  const word = slug(value(node, 'data-name') ?? '', 24) || (own ? slug(own, 24) : '') || (/^h[1-6]$/.test(node.tag) ? 'title' : (CALLED[node.tag] ?? node.tag))
  return word.startsWith(`${name}-`) ? word : `${name}-${word}`
}

const itemsOf = (draft, sheet) => [...css.walk(css.parse(draft.text(sheet) ?? '').items)].filter((item) => item.kind !== 'decl')
const isUnder = (one, wraps) => one.map(plain).join('{') === wraps.map(plain).join('{')
const ruleFor = (draft, sheet, selector, wraps = []) => itemsOf(draft, sheet).findLast((item) => item.kind === 'rule' && item.parent?.kind !== 'rule' && plain(item.selector) === selector && isUnder(wrapsOf(item), wraps))

// ---- in components.css

// fill has a rule say some words before its own, which are the stronger ones: with isOver these win over what it says.
function fill(draft, sheet, find, decls, isOver) {
  if (isOver) {
    for (const decl of decls) draft.edit(sheet, css.setDecl(draft.text(sheet), find(), decl.name, decl.value, { important: decl.important }))
    return
  }
  const text = draft.text(sheet)
  const item = find()
  const [first] = item.items
  const isInLines = text.slice(item.open, item.close).includes('\n')
  const by = isInLines ? `\n${first ? css.indentAt(text, first.start) : css.indentAt(text, item.start) + css.step(text)}` : ' '
  draft.edit(sheet, [{ start: item.open, end: item.open, text: decls.map((decl) => `${by}${decl.name}: ${written(decl)};`).join('') }])
}

// put writes the rules of one of a component's elements: list is as spoken has it, marks are the classes that the component goes by, and
// near is the rule behind which they go, {selector, wraps}, null for before all that it has. It answers the last of them.
function put(draft, sheet, own, list, { marks, isOver, near }) {
  for (const { selector: more, wraps, decls } of list) {
    const selector = `${classText(own)}${more}`
    const find = () => ruleFor(draft, sheet, selector, wraps)
    if (find() && (isOver || (!more && !wraps.length))) fill(draft, sheet, find, decls, isOver)
    else {
      const text = draft.text(sheet) ?? ''
      const all = listed(text)
      const isAt = (rule, place) => rule.kind === 'rule' && rule.selectors.join(', ') === place.selector && isUnder(rule.wraps, place.wraps)
      const behind = near ? all.findLastIndex((rule) => isAt(rule, near)) + 1 : all.findIndex((rule) => rule.kind === 'rule' && rule.selectors.some((one) => classesIn(one).some((name) => marks.has(name))))
      all.splice(behind < 0 || (near && !behind) ? all.length : behind, 0, ruleOf([selector], decls, wraps))
      draft.write(sheet, putRules(text, all))
    }
    near = { selector, wraps }
  }
  return near
}

// settleWords has the rules that components have there already say what they have by name from the sheets of the whole board.
// parts are {one, seen}.
function settleWords(draft, sheet, parts) {
  const all = parts.flatMap(({ one, seen }) => ownNodes(seen.page.node(one.node.key)).flatMap((node) => seen.all(node).filter((entry) => entry.path === sheet).map((entry) => ({ seen, node, entry }))))
  const edits = [...new Map(all.reverse().map((one) => [one.entry.rule, one])).values()].flatMap(({ seen, node, entry }) =>
    entry.rule.items.filter((item) => item.kind === 'decl' && /var\(/i.test(item.value)).flatMap(({ from, value: said }) => {
      const to = seen.resolved(said, node, entry)
      return to === said ? [] : [{ start: from, end: from + said.length, text: to }]
    }),
  )
  draft.edit(sheet, edits.sort((a, b) => a.start - b.start))
}

// ---- a component

const keyOf = (list) => JSON.stringify(list)
const known = (one) => new Map(allIn(one.node).map((node) => [node.key, classes(node)]))

// movesOf brings the movements of the app along: says(decls) are words by the names that these have here, and write puts them there.
function movesOf(draft, seen, name, sheet) {
  const leaning = seen.sheets.filter(({ path }) => seen.leans.has(path))
  const all = new Map(leaning.flatMap(({ path, text, items }) => [...css.walk(items)].filter(isMotion).map((item) => [item.prelude, inCss(css.moved(text, item), leads(path, sheet))])))
  const calls = new Map()
  const call = (word) => {
    if (all.has(word) && !calls.has(word)) calls.set(word, unique(`${name}-${word}`, (one) => (draft.text(sheet) ?? '').includes(`@keyframes ${one} `)))
    return calls.get(word) ?? word
  }
  const says = (decls) => decls.map((decl) => ({ ...decl, value: moves(decl) ? decl.value.replace(/[^\s,]+/g, call) : inCss(decl.value, leads(seen.file, sheet)) }))
  const write = () => {
    for (const [was, now] of calls) draft.edit(sheet, css.addBlock(draft.text(sheet), all.get(was).replace(was, now)))
  }
  return { says, write }
}

// callsOf gives each of a component's elements that says something the class that it says it by, those that say the same one of them:
// {root, list: [{some, id}]}. One that is theirs alone already goes on to be so. says is a Map(node -> what it says).
function callsOf(draft, { name, sheet, root, nodes }, seen, says, leaning) {
  const [apart, taken] = [wornApart(draft, name), classNames(draft)]
  const free = (base, tag) => {
    const id = unique(classNamed(base, tag), (one) => taken.has(one))
    taken.add(id)
    return id
  }
  const isFree = (one) => !!one && !leaning.has(one) && !apart.has(one)
  const wear = (one) => nodes.filter((node) => classes(node).includes(one))
  const isTheirs = (one, some) => isFree(one) && !!ruleFor(draft, sheet, classText(one)) && wear(one).length === some.length && some.every((node) => wear(one).includes(node))
  const mark = markIn(draft, name)
  let own = isFree(mark) ? mark : null
  const list = [...Map.groupBy([...says.keys()], (node) => (node === root ? '' : `${node.tag} ${keyOf(says.get(node))}`)).values()].map((some) => {
    const [node] = some
    if (node === root) return { some, id: (own ??= free(name, node.tag)) }
    return { some, id: classes(node).find((one) => isTheirs(one, some)) ?? free(callFor(seen, name, node), node.tag) }
  })
  return { list, root: () => (own ??= free(name, root.tag)) }
}

// dressItself has a component say what its page has of the sheets it leans on, seen being a page of it that has them. picks(node) is null
// for all of what these say of an element, or a function(entry) that picks some, which then wins over what the component says already.
function dressItself(draft, name, seen, { copies = [], picks = () => null } = {}) {
  const { file, node: top } = componentOf(draft, name)
  const sheet = homeOf(file)
  if (draft.text(sheet) === null) draft.write(sheet, '')
  const root = seen.page.node(top.key)
  const nodes = ownNodes(root)
  const leaning = namedIn(seen.sheets, (path) => seen.leans.has(path))
  const motions = movesOf(draft, seen, name, sheet)
  const pickOf = new Map(nodes.map((node) => [node, picks(node)]))

  const says = new Map()
  for (const node of nodes) {
    const list = spoken(seen, node, pickOf.get(node))
    if (node === root && !pickOf.get(node)) for (const { when, wraps, decls } of fromAround(seen, root, copies)) join(list, { selector: when && whileOn(when), wraps, decls })
    if (list.length) says.set(node, list.map((block) => ({ ...block, decls: motions.says(block.decls) })))
  }
  const calls = callsOf(draft, { name, sheet, root, nodes }, seen, says, leaning)
  const own = new Map(calls.list.map(({ some, id }) => [id, some]))
  const marks = new Set([...nodes.flatMap(classes).filter((one) => !leaning.has(one)), ...own.keys()])
  let near = null
  for (const [id, [node]] of own) near = put(draft, sheet, id, says.get(node), { marks, isOver: !!pickOf.get(node), near })

  // What hangs on the state of something around it goes by the classes that it has there, within this component alone.
  const passing = seen.passing.filter(({ nodes: some }) => some.some((node) => nodes.includes(node) && !pickOf.get(node)))
  for (const entry of passing) {
    if (!own.has(calls.root())) own.set(calls.root(), [root])
    const node = entry.nodes.find((one) => nodes.includes(one))
    const decls = motions.says(last(entry.decls).map((decl) => ({ ...decl, value: seen.resolved(decl.value, node, entry) })))
    addRule(draft, file, held(entry.text, calls.root(), () => false), asWords(decls), sheet, entry.wraps, { inTurn: true })
  }
  motions.write()

  // The classes that said it go, unless something that stays speaks of them.
  const stays = new Set([...namedIn(sheetsFor(draft, file), (path) => !seen.leans.has(path)), ...passing.flatMap(({ text }) => classesIn(text))])
  const isLeft = (node, one) => !leaning.has(one) || stays.has(one) || (!!pickOf.get(node) && !isMeant(seen, node, one, pickOf.get(node)))
  const page = draft.page(file)
  draft.edit(file, nodes.flatMap((node) => {
    const now = page.node(node.key)
    const ids = [...own].filter(([, some]) => some.includes(node)).map(([id]) => id)
    const next = [...new Set([...classes(now).filter((one) => isLeft(node, one)), ...ids])].join(' ')
    return next === classes(now).join(' ') ? [] : setAttr(page.text, now, 'class', next || null)
  }))
}
// isMeant says that what a class says of an element is among what somebody picks.
const isMeant = (seen, node, name, pick) => seen.all(node).some((entry) => entry.lean && pick(entry) && classesIn(entry.text).includes(name))

// join puts words behind those that a list of rules has under the same conditions.
function join(list, block) {
  const same = list.find((one) => one.selector === block.selector && keyOf(one.wraps) === keyOf(block.wraps))
  if (same) same.decls = [...same.decls, ...block.decls]
  else if (!block.selector && !block.wraps.length) list.unshift(block)
  else list.push(block)
}

// groundOf has the page of a component go on standing on the ground that the app gives its pages: that is no matter of its copies.
function groundOf(draft, file, seen) {
  const [first] = seen.lookOf(seen.page.body)
  const own = first && isLasting(first) ? first.decls.filter(({ name }) => /^(margin|padding|background)(-|$)/.test(name) && !/^padding/.test(name)) : []
  const type = INHERITED.flatMap((name) => {
    const said = seen.ground(name)
    return said?.lean && !FIRSTS.test(said.value) ? [{ name, value: said.value }] : []
  })
  const decls = last([...own, ...type])
  if (decls.length) addRule(draft, file, 'body', Object.fromEntries(decls.map((decl) => [decl.name, decl.value])))
}

// unlink takes the links to some sheets out of a page, and those that lead to a sheet of the board that is not there.
function unlink(draft, file, leans) {
  for (;;) {
    const page = draft.page(file)
    const link = allIn(page.root).find((node) => {
      const path = node.tag === 'link' && /stylesheet/i.test(value(node, 'rel') ?? '') ? within(file, value(node, 'href') ?? '') : null
      return path && (leans.has(path) || draft.text(path) === null)
    })
    if (!link) return
    draft.edit(file, cut(page.text, link))
  }
}

// twinsIn are the copies of a component on the board's pages: {file, node, twins}, twins leading from the key of an element to that of
// the component's.
const twinsIn = (draft, name) => copiesOf(draft, name).flatMap(({ file, key }) => {
  const beside = besideOf(draft, file, key)
  if (!beside) return []
  const isOne = ([mine, its]) => value(mine, 'data-component') === value(its, 'data-component') || its === beside.its.root
  return [{ file, node: beside.mine.root, twins: [...beside.twins].filter(isOne).map(([mine, its]) => [mine.key, its.key]) }]
})

// follow gives the elements of some copies the classes that those of their component got for others.
function follow(draft, copies, was, now) {
  for (const [file, some] of Map.groupBy(copies, (copy) => copy.file)) {
    const page = draft.page(file)
    draft.edit(file, some.flatMap(({ twins }) => twins.flatMap(([mine, its]) => {
      const [node, before, after] = [page.node(mine), was.get(its), now.get(its)]
      if (!node || !before || !after) return []
      const next = [...new Set([...after.filter((it) => !before.includes(it)), ...classes(node).filter((it) => !before.includes(it) || after.includes(it))])]
      // What it goes by stands where that of the component does.
      return next.join(' ') === classes(node).join(' ') || [...next].sort().join(' ') === [...classes(node)].sort().join(' ') ? [] : setAttr(page.text, node, 'class', next.join(' ') || null)
    })))
  }
}

// keepCopies has elements of a page, keys, that are of copies look as they did (was): what a rule of the page said of them that is
// weaker now than the component's, or what their component says and they did not, they say themselves.
function keepCopies(draft, file, was, now, keys, name) {
  const isPart = homeOf(file) !== null
  const list = keys.flatMap((key) => {
    const [before, after] = [was, now].map((seen) => seen.page.node(key))
    if (!before || !after || !was.all(before).some(({ lean }) => lean)) return []
    const diff = differing(was, before, now, after, isPart)
    return diff ? [{ key, ...diff }] : []
  })
  // What is another in some state is said by a class: on its tag it would be so at any time.
  for (const isSteady of [true, false]) {
    const some = list.filter((one) => one.isSteady === isSteady)
    if (some.length) sayEach(draft, file, some, { name: isPart ? name : `${name}-here`, few: isSteady ? Infinity : 0 })
  }
}

// isAlike says that two values of a property look the same on an element: what a browser says anyway needs no word.
function isAlike(name, a, b, tag, isShown) {
  if (a === b) return true
  if (!isShown(name)) return true
  const isNothing = (said) => said === null || (name === 'font-size' && said === ROOT_SIZE) || css.FIRST[name] === said || said === 'normal' || (SIDE.test(name) && isNone(said) && !DRESSED.test(tag))
  return isNothing(a) && isNothing(b)
}

// differing is what an element of a copy, after, is to say itself to look as it did, before: {words, more, strong, isSteady}, as sayEach has it, null
// for nothing. isPart is for one that stands in another component: that says it by a class.
function differing(was, before, now, after, isPart) {
  const groups = [...new Map([...was.turnsOf(before), ...now.turnsOf(after)].map((at) => [keyOf([at.when, at.state, at.wraps]), at])).values()]
  const sides = ['top', 'right', 'bottom', 'left']
  const isRoomy = () => sides.some((side) => [`padding-${side}`, `border-${side}-width`].some((name) => !isNone(was.shown(before, name) ?? '0')))
  const isShown = (name) => {
    const side = /^border-(\w+)-(style|color)$/.exec(name)?.[1]
    if (side) return [was.shown(before, `border-${side}-width`), now.shown(after, `border-${side}-width`)].some((said) => said !== null && !isNone(said))
    return name !== 'box-sizing' || isRoomy()
  }
  const list = [...new Set([...was.namesOf(before), ...now.namesOf(after)])].flatMap((name) => {
    const [had, has] = [(at) => was.shown(before, name, at), (at) => now.shown(after, name, at)]
    const isOther = (at) => !isAlike(name, had(at), has(at), before.tag, isShown)
    const [isBase, turns] = [isOther(ALWAYS), groups.filter(isOther)]
    // Where nothing says another there, what it says always is enough.
    const needs = turns.filter((at) => !isBase || had(at) !== had(ALWAYS) || now.says(after, name, at))
    const say = (at) => ({ name, value: was.words(before, name, at) ?? (INHERITED.includes(name) ? 'inherit' : 'revert') })
    return isBase || needs.length ? [{ isBase, needs, say, isSteady: groups.every((at) => had(at) === had(ALWAYS)) }] : []
  })
  if (!list.length) return null
  // On its tag it says so at any time.
  if (!isPart && list.every(({ isSteady }) => isSteady)) return { words: together(list.map(({ say }) => say(ALWAYS))), more: [], strong: list.some(({ needs }) => needs.length), isSteady: true }
  const more = groups.map((at) => ({ state: `${at.state}${at.when && whileOn(at.when)}`, wraps: at.wraps, left: together(list.filter(({ needs }) => needs.includes(at)).map(({ say }) => say(at))) }))
  return { words: together(list.filter(({ isBase }) => isBase).map(({ say }) => say(ALWAYS))), more: more.filter(({ left }) => left.length), strong: false, isSteady: false }
}

// together says the same of all sides at once.
function together(decls) {
  const by = new Map(decls.map((decl) => [decl.name, decl]))
  for (const [whole, part] of [['margin', ''], ['padding', ''], ['border', '-width'], ['border', '-style'], ['border', '-color']]) {
    const names = ['top', 'right', 'bottom', 'left'].map((side) => `${whole}-${side}${part}`)
    const first = by.get(names[0])
    if (!first || names.some((name) => by.get(name)?.value !== first.value)) continue
    for (const name of names) by.delete(name)
    by.set(`${whole}${part}`, { name: `${whole}${part}`, value: first.value })
  }
  return [...by.values()]
}

// keepAll does so for all of some copies, {name, file, twins}, looks being how their pages were.
function keepAll(draft, looks, copies) {
  for (const [file, some] of Map.groupBy(copies, (copy) => copy.file)) {
    const now = new Seen(draft, file, leansOn(draft, file))
    // An element of a copy in another one is of the inner.
    const nameOf = (key) => value(copyIn(looks.get(file).page.node(key)), 'data-component')
    const keys = new Map(some.flatMap(({ name, twins }) => twins.map(([key]) => [key, name])))
    for (const { name, twins } of some) for (const [key] of twins) if (nameOf(key) === name) keys.set(key, name)
    for (const [name, those] of Map.groupBy([...keys.keys()], (key) => keys.get(key))) keepCopies(draft, file, looks.get(file), now, those, name)
  }
}

// keepOver is for a component that goes on being said, but in another sheet, as one that becomes the board's own: a class of the
// app that a copy wears for one of the component's may win over that no more. It answers {isAny, keep}: whether there are such copies,
// and what has them follow, and look as they did.
export function keepOver(draft, name) {
  const { node } = componentOf(draft, name)
  const copies = twinsIn(draft, name).filter(({ file }) => leansOn(draft, file).size).map((copy) => ({ ...copy, name }))
  const looks = new Map(copies.map(({ file }) => file).map((file) => [file, new Seen(draft, file, leansOn(draft, file))]))
  const was = known({ node })
  const keep = () => {
    const now = allIn(componentOf(draft, name).node)
    follow(draft, copies, was, new Map([...was.keys()].map((key, i) => [key, classes(now[i])])))
    keepAll(draft, looks, copies)
  }
  return { isAny: copies.length > 0, keep }
}

// sayThemselves has components of the board that lean on sheets of all of it say their whole look themselves, those that others are
// made of first. The copies on the board follow. It answers {names, keep}: those that did, and a function that has their copies look
// as they did, for whoever moves the components to somewhere else before that.
export function sayThemselves(draft, names) {
  const parts = names.map((name) => ({ name, one: componentOf(draft, name) })).map((part) => ({ ...part, leans: leansOn(draft, part.one.file) })).filter(({ leans }) => leans.size)
  if (!parts.length) return { names: [], keep: () => {} }
  const looks = new Map() // a page -> how it was
  const seenAt = (file) => {
    if (!looks.has(file)) looks.set(file, new Seen(draft, file, leansOn(draft, file)))
    return looks.get(file)
  }
  const all = parts.map((part) => ({ ...part, was: known(part.one), seen: seenAt(part.one.file), copies: twinsIn(draft, part.name) }))
  for (const { copies } of all) for (const { file } of copies) seenAt(file)
  const files = new Set(all.map(({ one }) => one.file))
  if (draft.text(SHEET) !== null) settleWords(draft, SHEET, all)
  for (const { name, one, was, seen, leans, copies } of all) {
    const { file } = one
    dressItself(draft, name, seen, { copies: copies.map((copy) => ({ seen: seenAt(copy.file), node: copy.node })) })
    groundOf(draft, file, seen)
    unlink(draft, file, leans)
    const inner = copyNodes(seen.page.node(one.node.key))
    if (inner.length) {
      const now = new Seen(draft, file, new Set())
      for (const [name, some] of Map.groupBy(inner, (node) => value(copyIn(node), 'data-component'))) keepCopies(draft, file, seen, now, some.map(({ key }) => key), name)
      const [gone, stays] = [namedIn(seen.sheets, (path) => leans.has(path)), namedIn(sheetsFor(draft, file), () => true)]
      for (const { key } of inner) {
        const has = classes(draft.page(file).node(key))
        const left = has.filter((it) => !gone.has(it) || stays.has(it))
        if (left.length < has.length) setClasses(draft, file, key, left)
      }
    }
    followElements(draft, name, one)
    follow(draft, copies, was, known(componentOf(draft, name)))
  }
  const keep = () => keepAll(draft, looks, all.flatMap(({ name, copies }) => copies.map((copy) => ({ ...copy, name }))).filter(({ file }) => !files.has(file)))
  return { names: all.map(({ name }) => name), keep }
}

// takeAlong has a component that got classes of a page (file) say itself what these say there, where its own page has none of their
// sheets: as after a copy gave it what it wears.
export function takeAlong(draft, name, file) {
  const one = componentOf(draft, name)
  const theirs = leansOn(draft, file)
  if (!one || !theirs.size) return
  const own = sheetsFor(draft, one.file)
  const has = namedIn(own, () => true)
  const more = sheetsFor(draft, file).filter(({ path }) => theirs.has(path) && !own.some((sheet) => sheet.path === path))
  const said = namedIn(more, () => true)
  const fresh = new Set(ownNodes(one.node).flatMap(classes).filter((it) => said.has(it) && !has.has(it)))
  if (!fresh.size) return
  const [was, copies] = [known(one), twinsIn(draft, name)]
  // Its addresses are as that page has them: a picture that the design system lacks is told of where one of these classes shows it.
  const seen = new Seen(draft, file, new Set(more.map(({ path }) => path)), { sheets: [...own, ...more], page: one.page })
  // What came into it from there is dressed by all of it, and what was there before by those classes alone.
  const isStrange = (node) => classes(node).some((it) => fresh.has(it)) && !classes(node).some((it) => has.has(it))
  dressItself(draft, name, seen, { picks: (node) => (isStrange(node) ? null : ({ text }) => classesIn(text).some((it) => fresh.has(it))) })
  follow(draft, copies, was, known(componentOf(draft, name)))
}

// ---- once the app moved on

// isItself says of components, by their pages, whether they say all of their look themselves: they wear none of the classes, names,
// that the app says it by.
export function isItself(draft, names) {
  const known = new Map()
  return (file) => {
    if (!known.has(file)) {
      const root = rootOf(draft.page(file))
      known.set(file, !leansOn(draft, file).size && !!root && !ownNodes(root).some((node) => classes(node).some((it) => names.has(it))))
    }
    return known.get(file)
  }
}

// asApp is a page of the app with what dresses it there.
const APP = 'app.css'
const asApp = (draft, file, { page, text }) => new Seen(draft, file, new Set([APP]), { page, sheets: [{ path: APP, node: null, from: APP, text, items: css.parse(text).items, media: '' }] })

// redress has the components that say their look themselves, and that a page has copies of, look as they do in the app by now. before and
// after are the page as it came and as it is there, {page, text}, pairs and twins lead from what is on the first to what is on
// the board and on the second, isMeant(file) picks the components, and decide is as in remark.js. It answers how much changed.
export function redress(draft, file, { before, after, pairs, twins, isMeant, decide }) {
  const parts = new Map() // the key of an element of a component -> {file, was, is, key}
  for (const [was, mine] of pairs) {
    const copy = mine.type === 'element' && twins.has(was) ? copyIn(mine) : null
    const beside = copy && besideOf(draft, file, copy.key)
    const its = beside && isMeant(beside.one.file) ? [...beside.twins].find(([node]) => node.key === mine.key)?.[1] : null
    if (its && !parts.has(its.key)) parts.set(its.key, { file: beside.one.file, name: beside.one.name, was, is: twins.get(was), key: mine.key })
  }
  if (!parts.size) return 0
  // What is new in them came with the classes of the app.
  for (const name of new Set([...parts.values()].map((part) => part.name))) takeAlong(draft, name, file)
  const [had, has] = [before, after].map((one) => asApp(draft, file, one))
  const wordsOf = (seen, node) => new Map(spoken(seen, node).flatMap(({ selector, wraps, decls }) => decls.map((decl) => [keyOf([selector, wraps, decl.name]), { selector, wraps, ...decl }])))
  for (const part of parts.values()) Object.assign(part, { from: wordsOf(had, part.was), to: wordsOf(has, part.is) })
  let n = 0
  for (const [its, { file: home, name, key, from, to }] of parts) {
    const stays = new Set() // what somebody has said otherwise, and is to stay so
    const placed = ({ selector, wraps, name: property, value: said }) => Object.keys(css.expand(property, said)).map((long) => keyOf([selector, wraps, long]))
    for (const id of new Set([...from.keys(), ...to.keys()])) {
      const [old, next] = [from.get(id) ?? null, to.get(id) ?? null]
      if (old?.value === next?.value || (next && placed(next).some((one) => stays.has(one)))) continue
      // A class that says it for others too, of which the app says something else, says no other for this one.
      const isApart = (one) => allIn(rootOf(draft.page(home))).some((node) => node.key !== its && classes(node).includes(one) && parts.get(node.key)?.to.get(id)?.value !== next?.value)
      const isDone = sayAnew(draft, { home, name, its, file, key, isApart }, old, next, decide)
      if (isDone) n++
      else if (isDone === null) for (const one of placed(old ?? next)) stays.add(one)
    }
  }
  return n
}

// sayAnew has an element of a component say something as the app does by now, next, null for nothing, where it said it as that did, old.
// It answers whether it did, and null where somebody has said it otherwise and it is to stay so.
function sayAnew(draft, { home, name, its, file, key, isApart }, old, next, decide) {
  const sheet = homeOf(home)
  const { selector: more, wraps, name: property } = next ?? old
  const node = draft.page(home).node(its)
  const lead = leads(file, sheet)
  const own = classes(node).filter((it) => ruleFor(draft, sheet, `${classText(it)}${more}`, wraps))
  const says = (it) => css.declOf(ruleFor(draft, sheet, `${classText(it)}${more}`, wraps), property)
  const id = own.findLast(says) ?? own.at(-1) ?? classes(node).findLast((it) => ruleFor(draft, sheet, classText(it)))
  const mine = own.includes(id) ? (says(id)?.value ?? null) : null
  const [from, to] = [old, next].map((one) => one && inCss(one.value, lead))
  if (mine === to || (mine === null && !to)) return false
  if (mine !== from && !decide({ id: `css ${name} ${its} ${more} ${wraps.join(' ')} ${property}`, kind: 'look', name: property, file, key, called: name, mine, theirs: to })) return null
  if (id && isApart(id)) {
    const word = CALLED[node.tag] ?? node.tag
    const own = nameOwn(draft, home, its, word)
    put(draft, sheet, own, [{ selector: more, wraps, decls: [{ name: property, value: to ?? (INHERITED.includes(property) ? 'inherit' : 'revert'), important: next?.important }] }], { marks: new Set(), isOver: true, near: null })
  } else if (to === null) draft.edit(sheet, css.dropDecl(draft.text(sheet), ruleFor(draft, sheet, `${classText(id)}${more}`, wraps), property))
  else {
    const called = id ?? unique(classNamed(name, node.tag), (it) => classNames(draft).has(it))
    if (!id) setClasses(draft, home, its, [...classes(node), called])
    put(draft, sheet, called, [{ selector: more, wraps, decls: [{ name: property, value: to, important: next.important }] }], { marks: new Set([called]), isOver: true, near: id ? { selector: classText(id), wraps: [] } : null })
  }
  return true
}
