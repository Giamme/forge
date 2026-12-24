// fitting.js: a page that has less room than it was drawn with, as on a phone. What stands side by side and has no room for that
// goes one under another there, on in the next line where it is small, or in fewer columns; what is wider than the room there is
// takes that room, tabs and tables scroll, wide edges get narrow, large type gets smaller, and a box that says how high it is
// grows with what is in it.
import { alike, areAlike } from './alike.js'
import { flowOf, hold, isFree } from './box.js'
import { copyIn } from './home.js'
import { elements, inside, isText, texts, value, walk } from './markup.js'
import { said, setStyle, unsaid } from './style.js'
import { stepsOf, tokensOf } from './tokens.js'

const MOST = 32 // px between things that stood side by side: more was the room between two columns
const LEAST = 24 // px between them where nothing but the room that a wide page has to spare kept them apart
const SMALL = 0.55 // of the room: what is no wider, as links and buttons are, goes on in the next line
const CLOSE = 12 // px between links and buttons are enough, where that keeps them in one line, and between lines of them
const MINOR = 0.2 // of the room: where all the others take no more, as an icon beside words does, the row is not what lacks it
const ENOUGH = 320 // px in which anything finds room: a row that leaves so many to one of its things is not what lacks it
const COLUMN = 240 // px that are enough for a column, as three quarters of what it has on the wide page are, and
const TILE = 160 // px for one of small things, as over half of that is
const WORDS = 100 // px in which a few words find room: a row of a list stays one while its words have as many
const NEARLY = 0.8 // of that, where the last line is full so
const CELL = 200 // px: words of a table that are no wider stay in one line
const SHORT = 12 // letters: a number and what it counts are no more
const LOW = 120 // px: things no higher are small, as a number with a word below it is
const PHONE = 600 // px: a narrower window is that of a phone
const EDGE = 0.25 // of the window: edges that take more of it are those of a wide page, and on a phone
const SIDES = 64 // px for both are enough
const LARGE = 32 // px: larger type may be too large for a phone. It gets closer to
const TEXT = 28 // px there, so that a headline stays larger than what stands below it
const INSET = 24 // px that stay beside what stands on a ground of its own, and at the end of a row on one at most
const FAR = 40
const PICTURE = /^(img|svg|video|canvas|iframe|embed|object)$/
const HOLDS = /^(img|svg|video|canvas|iframe|input|select|textarea)$/
const TICKS = /^(checkbox|radio|range|color|file|image|button|submit|reset|hidden)$/
// isField says that an element is one to write or choose in, which is as wide as one likes.
const isField = (node) => /^(select|textarea)$/.test(node.tag) || (node.tag === 'input' && !TICKS.test(value(node, 'type') ?? ''))
const holdsField = (node) => [...walk(node)].some((one) => one.type === 'element' && isField(one))

const num = (length) => parseFloat(length) || 0
const inFlow = (view, key) => elements(view.page.node(key)).filter((kid) => view.box(kid.key) && !isFree(view, kid.key))
const parentOf = (view, key) => {
  const { parent } = view.page.node(key)
  return key !== view.page.body.key && parent?.type === 'element' && view.box(parent.key) ? parent.key : null
}

// saysOf is what an element says itself, whatever its row makes of that: {value, unit}, as a browser has it.
const saysOf = (view, key, name) => view.el(key)?.computedStyleMap?.().get(name) ?? {}
// widthOf is how wide it says that it is, in px; null where it says nothing of the kind.
export function widthOf(view, key) {
  const { value, unit } = saysOf(view, key, 'width')
  return unit === 'px' ? value : null
}

// say has an element say something: in the draft, or to view.says, which has it said where it belongs (view/giving.js).
const say = (draft, view, key, values, rules) => (view.says ? view.says(key, values) : setStyle(draft, view, key, values, null, rules))

// roomIn is how wide a box is for what stands in it.
const EDGES = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
const sum = (list) => list.reduce((all, n) => all + n, 0)
const edgesIn = (view, key, names = EDGES) => sum(names.map((name) => num(view.style(key)[name])))
export const roomIn = (view, key) => view.box(key).width - edgesIn(view, key)
// windowIn is how wide it is at most in this window: what it holds may have made it wider.
function windowIn(view, key) {
  let room = view.width
  for (let at = key; at; at = parentOf(view, at)) room -= edgesIn(view, at, at === view.page.body.key ? EDGES : [...EDGES, 'marginLeft', 'marginRight'])
  return Math.min(roomIn(view, key), Math.max(room, view.width / 4))
}

// ---- what lacks room

const tracksOf = (style) => style.gridTemplateColumns.split(' ').map(num)
const isAcross = (view, key) => {
  const flow = flowOf(view, key)
  return (flow.kind === 'flex' && flow.along === 'x' && !flow.wrap) || (flow.kind === 'grid' && tracksOf(view.style(key)).length > 1)
}
const isRow = (view, key) => inFlow(view, key).length > 1 && isAcross(view, key)
const pastEnd = (view, key) => {
  const { x, width } = view.box(key)
  return inFlow(view, key).filter((kid) => view.box(kid.key).x + view.box(kid.key).width > x + width + 1)
}
const goesPast = (view, key) => pastEnd(view, key).length > 0
const scrolls = (view, key) => /auto|scroll/.test(view.style(key).overflowX)

// besides is how much of the room in a row all but one of its things take, and what is between them.
function besides(view, row, key) {
  const style = view.style(row)
  const isGrid = flowOf(view, row).kind === 'grid'
  const widths = isGrid ? tracksOf(style) : inFlow(view, row).map((kid) => view.box(kid.key).width)
  return sum(widths) - (isGrid ? Math.max(...widths) : view.box(key).width) + num(style.columnGap) * (widths.length - 1)
}
const areSmall = (view, row, key) => besides(view, row, key) <= roomIn(view, row) * MINOR

// rowOf is the row, or the grid of several columns, that has too little room for an element, and the one of its things that this
// stands in: {row, at}, the nearest that it goes past, or is squeezed by. null for none.
function rowOf(view, key) {
  for (let at = key, row = parentOf(view, at); row; at = row, row = parentOf(view, at)) {
    if (isRow(view, row) && (isSqueezed(view, at) || (goesPast(view, row) && !areSmall(view, row, at)))) return { row, at }
  }
  return null
}

// blamed is the row that gives way for one that has too little room: the outermost that this stands in where that leaves it
// little.
function blamed(view, key, wide) {
  let out = key
  for (let at = key, row = parentOf(view, at); row; at = row, row = parentOf(view, at)) {
    const { width } = view.box(at)
    if (isRow(view, row) && width < ENOUGH && !(width >= wide?.box(at)?.width - 1) && !areSmall(view, row, at)) out = row
  }
  return out
}

// isSqueezed says that a row leaves an element much less than the width that it says.
export function isSqueezed(view, key) {
  const [wide, box, row] = [widthOf(view, key), view.box(key), parentOf(view, key)]
  if (!wide || !box || !row || isFree(view, key)) return false
  const flow = flowOf(view, row)
  return flow.kind === 'flex' && flow.along === 'x' && box.width < wide * 0.6 && wide - box.width >= 24 && box.width < roomIn(view, row) * (1 - MINOR)
}

// wideIn is what makes an element wider than the room that it has: itself or things in it that say that they are, pictures that
// are, tables, or rows whose things get no closer. needs says of a row how much of the room it takes itself: what else stands in
// its column may have made it wider.
function wideIn(view, key, needs) {
  const at = parentOf(view, key)
  return at && !isFree(view, key) ? widerIn(view, view.page.node(key), roomIn(view, at), needs) : []
}
function widerIn(view, node, room, needs = () => Infinity) {
  const { key, tag } = node
  const isWide = view.box(key).width > room + 1
  if (tag === 'table' && isWide) return scrolls(view, key) || scrolls(view, parentOf(view, key)) ? [] : [key]
  const holds = PICTURE.test(tag) ? saysOf(view, key, 'width').unit !== 'percent' : isRow(view, key) && needs(key) > room + 1
  if (widthOf(view, key) > room + 1 || (isWide && holds)) return [key]
  return within(view, node, room, needs)
}
const within = (view, node, room, needs) => (PICTURE.test(node.tag) ? [] : inFlow(view, node.key).flatMap((kid) => widerIn(view, kid, room, needs)))

// roomFor is what gives way so that some elements that a page has too little room for have it: [{key, how, n}], how it does so, as
// makeRoom takes them, and n the columns that are left. wide is the same page as a wider frame shows it, where that is known.
export function roomFor(view, keys, wide = null) {
  const found = new Map()
  // A row that says itself that it is wider than its place takes that first: its things may have room then.
  const isTooWide = (key) => widthOf(view, key) > roomIn(view, parentOf(view, key) ?? key) + 1
  const wayOf = (key) => (isTooWide(key) ? { how: 'fill' } : isRow(view, key) ? turned(view, key, wide) : { how: view.page.node(key).tag === 'table' ? 'scroll' : 'fill' })
  const add = (key) => found.set(key, { key, ...wayOf(key) })
  const look = (needs) => {
    for (const key of keys) {
      const { row, at } = rowOf(view, key) ?? {}
      if (!row) wideIn(view, key, needs).forEach(add)
      else {
        // Where a row leaves room enough, as a bar at the side does on a tablet, what stands in there gives way.
        const left = roomIn(view, row) - besides(view, row, at)
        const inner = left >= ENOUGH ? within(view, view.page.node(at), left) : []
        for (const one of inner.length ? inner : [blamed(view, row, wide)]) add(one)
      }
    }
  }
  look((row) => inIt(view, row, wide, true))
  // Where nothing needs that much by itself, whatever is as wide gives way.
  if (!found.size) look()
  return [...found.values()]
}

// turned is how a row, or a grid, gives way.
function turned(view, key, wide) {
  const kids = inFlow(view, key)
  const room = windowIn(view, key)
  if (between(view, key, wide).length) return { how: 'wrap' }
  if (hugged(view, key, wide)) return { how: 'hug' }
  const n = columnsIn(view, key, wide, room)
  if (flowOf(view, key).kind === 'grid') return n > 1 ? { how: 'columns', n } : { how: 'stack' }
  const isSmall = ({ key: kid }) => num(view.style(kid).flexGrow) === 0 && (widthOf(view, kid) ?? wide?.box(kid)?.width ?? view.box(kid).width) <= room * SMALL
  // Links that happen to be all as wide are no cards.
  if (kids.every(isSmall) && (n < 2 || (!areTiles(view, kids) && kids.some(({ key: kid }) => widthOf(view, kid) === null)))) {
    const gap = Math.floor((room - sum(kids.map(({ key: kid }) => takes(view, kid, wide)))) / (kids.length - 1))
    if (gap >= CLOSE && gap < num(view.style(key).columnGap)) return { how: 'closer', n: gap }
    return { how: areTabs(view, key) ? 'scroll' : 'wrap' }
  }
  return n > 1 ? { how: 'columns', n } : { how: 'stack' }
}

// takes is how much of a row a thing takes that has all of its room, with its margins: what it says, or as much as on the wide
// page. One that fills its place there, as in a grid or where it grows, takes what is in it. isLeast asks for no more than it
// has to have.
function takes(view, key, wide, isLeast = false) {
  const flow = flowOf(view, parentOf(view, key))
  const isItself = !isLeast && flow.kind === 'flex' && flow.along === 'x' && num(view.style(key).flexGrow) === 0
  const width = widthOf(view, key) ?? (isItself ? (wide?.box(key) ?? view.box(key)).width : inIt(view, key, wide, isLeast))
  return width + edgesIn(view, key, ['marginLeft', 'marginRight'])
}
// inIt is how wide what is in a thing is, with the edges around it: its words, its columns, or the widest thing in it.
function inIt(view, key, wide, isLeast = false) {
  const [node, style, from] = [view.page.node(key), view.style(key), wide?.box(key) ? wide : view]
  const edges = edgesIn(view, key)
  if (isText(view.page.text, node)) {
    const words = wordsIn(from, key)
    // Words go on in the next line, but where they may not.
    return (isLeast && !/nowrap|pre$/.test(style.whiteSpace) ? Math.min(words, WORDS) : words) + edges
  }
  const kids = inFlow(view, key).map((kid) => takes(view, kid.key, wide, isLeast))
  if (!kids.length) return !isLeast ? from.box(key).width : HOLDS.test(node.tag) && saysOf(view, key, 'width').unit !== 'percent' ? view.box(key).width : edges
  const says = saidIn(view, key)
  const n = !isRow(view, key) ? 1 : flowOf(view, key).kind === 'grid' ? tracksOf(style).length : kids.length
  const columns = Array.from({ length: n }, (_, i) => Math.max(pxOf(says[i]) ?? 0, ...kids.filter((_, at) => at % n === i)))
  return sum(columns) + num(style.columnGap) * (n - 1) + edges
}
// saidIn are the columns of a grid as its page says them, one by one, [] for none; pxOf is how wide one is that says so.
const saidIn = (view, key) => (flowOf(view, key).kind === 'grid' ? (said(hold(view, key).rules, 'grid-template-columns')?.value ?? '').split(/\s+(?![^(]*\))/).filter(Boolean) : [])
const pxOf = (column = '') => (/^[\d.]+px$/.test(column) ? num(column) : null)
// wordsIn is how wide the words of a text are, by its longest line, and widthsOf how wide each of its lines is.
const wordsIn = (view, key) => Math.max(0, ...widthsOf(view, key))
function widthsOf(view, key) {
  const scale = view.el(key).getBoundingClientRect().width / view.box(key).width || 1
  return linesOf(view, key).map(({ left, right }) => (right - left) / scale)
}

// areTabs says that what stands in a row are tabs: words that do not break, over one line below them all.
function areTabs(view, key) {
  const { borderTopWidth, borderBottomWidth } = view.style(key)
  const stays = ({ key: kid }) => isText(view.page.text, view.page.node(kid)) && view.style(kid).whiteSpace === 'nowrap'
  return value(view.page.node(key), 'role') === 'tablist' || (num(borderBottomWidth) > 0 && num(borderTopWidth) === 0 && inFlow(view, key).every(stays))
}
// areTiles says that things are built alike, each of a few lines, as numbers with a word below them are.
const areTiles = (view, kids) => kids.every((kid) => elements(kid).length > 1 && !isRow(view, kid.key)) && areAlike(kids)

// hugged is a row of a list whose words have room once the columns beside them, or what says a width there, take no more than the
// words in them: {columns, kids}, the columns of a grid and the things whose own width goes. Those of the other rows count too, so
// that they stay below each other. null where that is not enough, or there is nothing to gain.
function hugged(view, key, wide) {
  const rows = [view.page.node(key), ...alike(view.page, view.page.node(key))].filter((row) => view.box(row.key)).map((row) => inFlow(view, row.key))
  const [kids] = rows
  if (rows.length < 2 || rows.some((row) => row.length !== kids.length)) return null
  const style = view.style(key)
  const isGrid = flowOf(view, key).kind === 'grid'
  const says = saidIn(view, key)
  if (isGrid && says.length !== kids.length) return null
  const isWords = (i) => rows.every((row) => isText(view.page.text, row[i]))
  // Where no wide page says how they stand with all of their room, they stand in one line.
  const words = (one) => (wide?.box(one) ? wordsIn(wide, one) : sum(widthsOf(view, one)))
  const needs = kids.map((_, i) => isWords(i) && Math.ceil(Math.max(...rows.map((row) => words(row[i].key) + edgesIn(view, row[i].key)))))
  const given = kids.map((kid, i) => (isGrid ? pxOf(says[i]) : num(view.style(kid.key).flexGrow) > 0 ? null : widthOf(view, kid.key) ?? takes(view, kid.key, wide)))
  const goes = kids.map((kid, i) => given[i] !== null && !!needs[i] && needs[i] < given[i] - 1)
  const left = windowIn(view, key) - num(style.columnGap) * (kids.length - 1) - sum(given.map((n, i) => (goes[i] ? needs[i] : n ?? 0)))
  const open = given.filter((n) => n === null).length
  if (!open || !goes.includes(true) || left / open < WORDS) return null
  return { columns: isGrid && says.map((one, i) => (goes[i] ? `${needs[i]}px` : one)).join(' '), kids: kids.filter((kid, i) => goes[i] && widthOf(view, kid.key) !== null).map((kid) => kid.key) }
}

// between is what stands between the name of a page and what is at its other end, a button or a few: its links, and a field to
// search in, which has a line of its own. Where the two ends have room beside each other they stay in one line on a phone, and the
// rest goes below, unless that takes a line more than one after the other does. Nothing for any other row: links in a nav, and
// things that are all alike, have no name before them.
function between(view, key, wide) {
  const kids = inFlow(view, key)
  const inNav = (node) => node?.type === 'element' && (node.tag === 'nav' || inNav(node.parent))
  if (kids.length < 3 || inNav(view.page.node(key)) || (flowOf(view, key).kind === 'grid' && tracksOf(view.style(key)).length !== kids.length)) return []
  const [first, last, links] = [kids[0], kids.at(-1), kids.slice(1, -1)]
  const isPress = ({ key: kid, tag }) => tag === 'button' || hasGround(view, kid)
  const arePresses = (some) => some.length > 0 && some.every(isPress)
  const isNav = ({ key: kid, tag }) => tag === 'nav' || isRow(view, kid)
  const isHead = (links.length === 1 && isNav(links[0])) || ((isPress(last) || arePresses(inFlow(view, last.key))) && links.every((one) => holdsField(one) || (one.tag !== first.tag && !isPress(one))))
  if (!isHead || isPress(first) || holdsField(first) || holdsField(last)) return []
  const [room, gap] = [windowIn(view, key), num(view.style(key).columnGap)]
  const widths = kids.map((kid) => (holdsField(kid) ? room : takes(view, kid.key, wide)))
  const isSmall = (i) => widths.at(i) <= room * SMALL && (i === 0 || num(view.style(kids.at(i).key).flexGrow) === 0)
  if (!isSmall(0) || !isSmall(-1) || widths[0] + gap + widths.at(-1) > room || !links.every((one, i) => isNav(one) || holdsField(one) || isSmall(i + 1))) return []
  // Where nothing but a field takes more than there is, the links stay, as on a tablet.
  const others = widths.filter((_, i) => !holdsField(kids[i]))
  if (others.length < kids.length && linesIn(others, room, gap) === 1) return links.filter(holdsField).map((one) => one.key)
  return 1 + linesIn(widths.slice(1, -1), room, gap) <= linesIn(widths, room, gap) ? links.map((one) => one.key) : []
}
// linesIn is how many lines things of some widths take that go on in the next one.
function linesIn(widths, room, gap) {
  let [n, left] = [0, 0]
  for (const width of widths) {
    if (n && width <= left) left -= width + gap
    else [n, left] = [n + 1, room - width - gap]
  }
  return n
}

// columnsIn is how many columns there is room for of things that are all as wide on the wide page, or tiles: 1 where they are not.
// The last line is to be as full as can be: four things go two by two, and not three and one. Where nothing but the width that
// three say has no room, they stay side by side with a little less for each, rather than two and one.
function columnsIn(view, key, wide, room) {
  const kids = inFlow(view, key)
  const boxes = kids.map((kid) => (wide ? wide.box(kid.key) : { width: widthOf(view, kid.key) ?? 0, height: view.box(kid.key).height }))
  const isEven = (sizes) => Math.max(...sizes) - Math.min(...sizes) <= 4
  const sizes = boxes.map((box) => box?.width ?? -Infinity)
  const isTiled = !isEven(sizes) && areTiles(view, kids)
  const most = Math.max(...(isTiled ? kids.map((kid) => takes(view, kid.key, wide)) : sizes))
  const isDrawn = kids.every((kid) => PICTURE.test(kid.tag) || isPlace(view, kid))
  const isGrid = flowOf(view, key).kind === 'grid'
  const style = view.style(key)
  // Pictures of which some are twice as wide as the others stand two by two, and such a one alone.
  if (kids.length > 2 && !isEven(sizes) && isDrawn && isGrid && kids.every((kid) => isSpan(view.style(kid.key), 2))) return (room - num(style.columnGap)) / 2 >= TILE * NEARLY ? 2 : 1
  if (kids.length < 3 || (!isEven(sizes) && !isTiled)) return 1
  const isSaid = isGrid ? isFixed(said(hold(view, key).rules, 'grid-template-columns')?.value ?? '') : kids.every((kid) => widthOf(view, kid.key) !== null)
  const isLow = boxes.every(({ height }) => height <= LOW)
  const least = isTiled || isDrawn ? Math.min(isTiled ? most : most * 0.55, TILE * NEARLY) : isLow ? Math.min(most * 0.55, TILE) : Math.min(most * 0.75, COLUMN)
  const now = isGrid ? tracksOf(style).length : kids.length
  const gap = num(style.columnGap)
  const each = (n) => (room - gap * (n - 1)) / n
  const full = (n) => (kids.length % n || n) / n
  const all = Array.from({ length: isSaid ? now : now - 1 }, (_, i) => i + 1).filter((n) => n > 1)
  const best = all.filter((n) => each(n) >= least).reduce((one, n) => (one > 1 && full(one) > full(n) ? one : n), 1)
  return (full(best) < 1 && all.find((n) => n > best && full(n) === 1 && each(n) >= least * NEARLY)) || best
}
// isSpan says of a thing in a grid that it says at most how many columns it goes over, no more than n, and not in which it stands.
const isSpan = ({ gridColumnStart = '', gridColumnEnd = '' }, n) => [gridColumnStart, gridColumnEnd].every((one) => /^(auto)?$/.test(one) || num(/^span (\d+)$/.exec(one)?.[1] ?? Infinity) <= n)
const isFixed = (columns) => /\d(px|rem|em)\b/.test(columns) && !/fr|auto|min|max|%/.test(columns)

// narrowed is what a page lacks room for where nothing sticks out of it and nothing says so, by the same page on a wider frame, as
// roomFor says it: things that go past their box, words in a row that go on over more lines in half the width, edges as wide as
// they are there, type as large, and boxes that are too low for what is in them now.
export function narrowed(view, wide) {
  const { page } = view
  const all = [...walk(page.body)].filter((node) => node.type === 'element' && view.box(node.key) && wide.box(node.key))
  const isPast = (from, key) => parentOf(from, key) && from.box(key).width > roomIn(from, parentOf(from, key)) + 1
  const past = all.filter(({ key }) => !isFree(view, key) && isPast(view, key) && !isPast(wide, key))
  // What is no wider than its row may go past the end of that all the same, as a button after a field does.
  const beyond = all.filter(({ key, svg }) => !svg && isRow(view, key) && !scrolls(view, key) && !goesPast(wide, key)).flatMap(({ key }) => pastEnd(view, key).slice(-1))
  const found = [...roomFor(view, [...past, ...beyond].map(({ key }) => key), wide), ...tooLarge(view, wide, all)]
  for (const { key, svg } of all) {
    if (svg || isFree(view, key)) continue
    if (edgesOf(view, key)) found.push({ key, how: 'edges' }) // there may be room for the rest then
    else if (isRow(view, key) && inFlow(view, key).some((kid) => isNarrowed(view, wide, kid, roomIn(view, key), isListed(view, wide, page.node(key))))) {
      const row = blamed(view, key, wide)
      found.push({ key: row, ...turned(view, row, wide) })
    } else if (saysOf(view, key, 'height').unit === 'px' && spills(view, key) && !spills(wide, key)) found.push({ key, how: 'grow' })
    else if (isRow(view, key) && hasGround(view, key)) found.push(...atEnd(view, wide, key))
  }
  return found
}

// isListed says that a row is one of a list: low, and with others on the page that are built as it is.
const isListed = (view, wide, node) => wide.box(node.key).height <= LOW && alike(view.page, node).length > 0

function isNarrowed(view, wide, kid, room, isListed) {
  const [now, was] = [view.box(kid.key), wide.box(kid.key)]
  // The words of a row in a list go on in a second line: it stays a row.
  if (!was || now.width >= was.width - 1 || (isListed && now.width >= WORDS)) return false
  const breaks = (node) => isText(view.page.text, node) && !!view.box(node.key) && view.box(node.key).height > (wide.box(node.key)?.height ?? Infinity) * 1.3
  if (flowOf(view, parentOf(view, kid.key)).kind === 'flex' && was.width <= room * SMALL && num(view.style(kid.key).flexGrow) === 0) {
    // What is as wide as its words, as the name of a page is, has a line of its own here too.
    if (breaks(kid) && widthOf(view, kid.key) === null) return true
    // So has a button, which may be as high with its words in two.
    if (hasGround(view, kid.key) && isText(view.page.text, kid) && linesOf(view, kid.key).length > linesOf(wide, kid.key).length) return true
  }
  // A number stays in one line with what it counts, as "€ 41.20".
  if (textsIn(view, kid).some((node) => isNumber(texts(view.page.text, node)) && breaks(node))) return true
  // Two lines are no harm where they are not too short.
  const isCramped = (node) => breaks(node) && !(view.box(node.key).width >= TILE && linesOf(view, node.key).length <= 2)
  return now.width < Math.min(was.width / 2, COLUMN) && [...walk(kid)].some((node) => node.type === 'element' && !(node.svg && node.tag !== 'svg') && (HOLDS.test(node.tag) || isCramped(node) || isPlace(view, node)))
}
const isNumber = (words) => /\d/.test(words) && words.length <= SHORT
// textsIn are the texts in a thing of a row, but for those of a row in it.
const textsIn = (view, node) => (isText(view.page.text, node) ? [node] : isRow(view, node.key) ? [] : inFlow(view, node.key).flatMap((kid) => textsIn(view, kid)))
// isPlace says that an element is nothing but a ground, where a picture is to be.
const isPlace = (view, node) => !!view.box(node.key) && view.box(node.key).height > 80 && hasGround(view, node.key) && !node.children.some((child) => child.type === 'element' || /\S/.test(view.page.text.slice(child.start, child.end)))
const hasGround = (view, key) => {
  const style = view.style(key)
  return num(style.borderLeftWidth) > 0 || !/^(transparent|rgba\(0, 0, 0, 0\)|)$/.test(style.backgroundColor ?? '') || !/^(none|)$/.test(style.backgroundImage ?? '')
}

// linesOf are the lines that the words of an element go on over, each as {top, bottom, left, right}. What stands in one line may be
// of several sizes.
function linesOf(view, key) {
  const range = document.createRange()
  range.selectNodeContents(view.el(key))
  const lines = []
  for (const { top, bottom, left, right } of [...range.getClientRects()].filter(({ width }) => width > 0).sort((a, b) => b.height - a.height)) {
    const middle = (top + bottom) / 2
    const line = lines.find((one) => middle > one.top && middle < one.bottom)
    if (line) Object.assign(line, { left: Math.min(line.left, left), right: Math.max(line.right, right) })
    else lines.push({ top, bottom, left, right })
  }
  return lines
}

// tooLarge are the texts of a page whose type a phone has no room for, as narrowed has it: once one of them goes on over three
// lines, and more than on the wide page, all that are LARGE. What the page says itself for this width stays. n is the size with
// which a text breaks as it does there.
function tooLarge(view, wide, all) {
  if (view.width >= PHONE) return []
  const sizeOf = (from, key) => num(from.style(key).fontSize)
  const texts = all.filter((node) => isText(view.page.text, node) && sizeOf(view, node.key) > LARGE && sizeOf(view, node.key) === sizeOf(wide, node.key))
  const lines = new Map(texts.map(({ key }) => [key, linesOf(wide, key)]))
  if (!texts.some(({ key }) => linesOf(view, key).length > Math.max(2, lines.get(key).length))) return []
  const ways = texts.map(({ key }) => ({ key, how: 'type', size: sizeOf(view, key), n: (sizeOf(view, key) * roomIn(view, key)) / Math.max(...lines.get(key).map(({ left, right }) => right - left)) }))
  // What is as large stays as large.
  return ways.map(({ key, how, size }) => ({ key, how, n: Math.min(...ways.filter((one) => one.size === size).map(({ n }) => n)) }))
}

// atEnd has a row on a ground of its own keep an edge at its far end, where nothing but the room that the wide page has to spare
// kept what is in it away from there.
function atEnd(view, wide, key) {
  const besides = (from) => {
    const box = from.box(key)
    const kids = inFlow(view, key).flatMap((kid) => from.box(kid.key) ?? [])
    return [Math.min(...kids.map(({ x }) => x)) - box.x, box.x + box.width - Math.max(...kids.map(({ x, width }) => x + width))]
  }
  const n = Math.round(Math.min(...besides(wide), FAR))
  return n >= LEAST / 2 && besides(view)[1] < 2 ? [{ key, how: 'inset', n }] : []
}

const spills = (view, key) => {
  const { scrollHeight = 0, clientHeight = 0 } = view.el(key) ?? {}
  return scrollHeight > clientHeight + 1
}

// edgesOf is what the edges of an element take less of from now on, {name: value}: the padding of what goes over the page, and
// the margins of anything. null where they are none of a wide page.
function edgesOf(view, key) {
  const style = view.style(key)
  const [least, most] = view.width < PHONE ? [24, SIDES] : [40, view.width * EDGE]
  const says = {}
  for (const name of view.box(key).width > view.width * 0.6 ? ['padding', 'margin'] : ['margin']) {
    const sides = ['Left', 'Right'].map((side) => ({ name: `${name}-${side.toLowerCase()}`, n: num(style[`${name}${side}`]) }))
    if (sides[0].n + sides[1].n <= most) continue
    for (const side of sides) if (side.n > least && saysOf(view, key, side.name).value !== 'auto') says[side.name] = `${least}px`
  }
  return Object.keys(says).length ? says : null
}

// ---- giving it

// waySaid says what makeRoom does.
const WAYS = { wrap: 'Let them go on in the next line', closer: 'Let them stand closer', hug: 'Let them take no more than they need', scroll: 'Let it scroll', fill: 'Let it take the room there is', stack: 'Put them one under another' }
export const waySaid = ({ how, n }) => WAYS[how] ?? `Put them in ${n} columns`

// makeRoom has a row, a grid, or a box give way, as roomFor and narrowed say.
export function makeRoom(draft, view, { key, how, n }, wide = null) {
  if (how === 'wrap') goOn(draft, view, key, wide)
  else if (how === 'closer') say(draft, view, key, { gap: `${n}px`, ...(widthOf(view, key) !== null && { width: unsaid(hold(view, key), 'width', 'auto') }) }, hold(view, key).rules)
  else if (how === 'hug') {
    const { columns, kids } = hugged(view, key, wide)
    if (columns) say(draft, view, key, { 'grid-template-columns': columns })
    for (const kid of kids) say(draft, view, kid, { width: unsaid(hold(view, kid), 'width', 'auto') })
  } else if (how === 'scroll') scroll(draft, view, key, wide)
  else if (how === 'fill') fill(draft, view, key)
  else if (how === 'edges') say(draft, view, key, edgesOf(view, key) ?? {})
  else if (how === 'inset') say(draft, view, key, { 'padding-right': `${n}px` })
  else if (how === 'type') say(draft, view, key, smaller(draft.board, view, key, n))
  else if (how === 'grow') {
    // What stands beside it, and is as high, goes along.
    const row = parentOf(view, key)
    const all = row && isAcross(view, row) ? inFlow(view, row).map((kid) => kid.key) : [key]
    for (const one of all) if (saysOf(view, one, 'height').unit === 'px') say(draft, view, one, { height: unsaid(hold(view, one), 'height', 'auto') })
  } else stack(draft, view, key, n, wide)
}

// smaller is the type of a text for a phone, {name: value}: closer to that of what one reads, or most, with which it breaks as on
// the wide page, where that is about as large; a size of the board's own where there is one. Lines that say in px how high they
// are get lower with it.
function smaller(board, view, key, most) {
  const size = num(view.style(key).fontSize)
  const near = TEXT + (size - TEXT) * 0.45
  const breaks = most > near * 0.85 && most < near * 1.15
  const to = breaks ? Math.floor(most) : Math.round(near / 2) * 2
  const step = stepsOf({ tokens: tokensOf(board) }, 'size').filter(({ n }) => n < size && n >= to * 0.9 && n <= (breaks ? to : to * 1.1)).sort((a, b) => Math.abs(a.n - to) - Math.abs(b.n - to))[0]
  const line = saysOf(view, key, 'line-height')
  return { 'font-size': step ? `var(${step.name})` : `${to}px`, ...(line.unit === 'px' && { 'line-height': `${Math.round((line.value * (step?.n ?? to)) / size)}px` }) }
}

// fill has an element take the room there is and no more. A picture keeps its shape, and what stood in the middle of a page
// that has no edges of its own gets some.
function fill(draft, view, key) {
  const held = hold(view, key)
  if (PICTURE.test(held.tag)) {
    const shape = saysOf(view, key, 'height').unit === 'px' && { height: 'auto', 'aspect-ratio': `${Math.round(widthOf(view, key) ?? held.box.width)} / ${Math.round(held.box.height)}` }
    return say(draft, view, key, { 'max-width': '100%', ...shape })
  }
  const at = parentOf(view, key)
  const flow = flowOf(view, at)
  const isAmid = ['left', 'right'].every((side) => saysOf(view, key, `margin-${side}`).value === 'auto') || (flow.kind === 'flex' && flow.along === 'y' && view.style(at).alignItems === 'center')
  if (isAmid && roomIn(view, at) >= view.width - 1 && num(view.style(key).paddingLeft) < 12) return say(draft, view, key, { width: `calc(100% - ${LEAST * 2}px)` })
  say(draft, view, key, { width: unsaid(held, 'width', 'auto'), ...(flow.kind === 'flex' && { 'align-self': 'stretch' }), ...(flow.kind === 'grid' && { 'justify-self': 'stretch' }) })
}

// fitIn has what says that it is wider than most take the room in a box: than all of that, where nothing else is said. A picture
// does so only where it is wider than the room.
export function fitIn(draft, view, key, most = roomIn(view, key), room = most) {
  for (const { key: kid, tag } of inFlow(view, key)) {
    const width = widthOf(view, kid)
    if (PICTURE.test(tag) ? width > room + 1 : width > most + 1) {
      if (PICTURE.test(tag)) fill(draft, view, kid)
      else say(draft, view, kid, { width: unsaid(hold(view, kid), 'width', 'auto'), 'align-self': 'stretch' })
    }
  }
}

// scroll has a row of tabs scroll sideways, or a table: the box that holds nothing but the table, else the table itself. Its words
// stay in one line where they are short.
function scroll(draft, view, key, wide) {
  const node = view.page.node(key)
  if (node.tag !== 'table') {
    const breaks = inFlow(view, key).some((kid) => view.style(kid.key).whiteSpace !== 'nowrap')
    return say(draft, view, key, { 'overflow-x': 'auto', 'scrollbar-width': 'none', ...(breaks && { 'white-space': 'nowrap' }) })
  }
  const at = parentOf(view, key)
  const box = at && at !== view.page.body.key && inFlow(view, at).length === 1 ? at : key
  const cells = [...walk(node)].filter(({ tag, key: cell }) => /^t[dh]$/.test(tag) && view.box(cell))
  const isShort = cells.every((cell) => wordsIn(wide?.box(cell.key) ? wide : view, cell.key) <= CELL)
  say(draft, view, box, { 'overflow-x': 'auto', ...(box === key && { display: 'block' }) })
  if (isShort) say(draft, view, key, { 'white-space': 'nowrap' })
}

const isAuto = (view, key, side) => saysOf(view, key, `margin-${side}`).value === 'auto'
// grown is what has a box that says how high it is, or a header does by that, grow with what is in it: {} where it says nothing.
function grown(view, key, wide) {
  if (saysOf(view, key, 'height').unit !== 'px') return {}
  return { height: unsaid(hold(view, key), 'height', 'auto'), ...insetsOf(view, key, wide).high }
}

// goOn has a row go on in the next line. What it pushed to the far end begins one of its own, below what stood alone before it.
function goOn(draft, view, key, wide) {
  const lays = flowOf(view, key).kind === 'grid' ? { 'grid-template-columns': '1fr auto' } : { 'flex-wrap': 'wrap' }
  say(draft, view, key, { ...lays, ...(num(view.style(key).rowGap) < CLOSE && { 'row-gap': `${CLOSE}px` }), ...grown(view, key, wide) }, hold(view, key).rules)
  const kids = inFlow(view, key).map((kid) => kid.key)
  const [one, next] = kids
  const below = between(view, key, wide)
  if (below.length) return endsFirst(draft, view, key, below, wide)
  if (!isAuto(view, next, 'left') && !isAuto(view, one, 'right')) return
  say(draft, view, one, { width: '100%', ...(isAuto(view, one, 'right') && { 'margin-right': '0' }) })
  if (isAuto(view, next, 'left')) say(draft, view, next, { 'margin-left': '0' })
}

// endsFirst has the ends of a row stand in one line, and what is between them below, as between has it.
function endsFirst(draft, view, key, below, wide) {
  const kids = inFlow(view, key).map((kid) => kid.key)
  const isGrid = flowOf(view, key).kind === 'grid'
  const grows = (kid) => num(view.style(kid).flexGrow) > 0
  const isAlone = (kid) => grows(kid) || holdsField(view.page.node(kid))
  const auto = (kid, side) => isAuto(view, kid, side) && { [`margin-${side}`]: '0' }
  for (const kid of below) say(draft, view, kid, { order: '1', ...(isGrid ? { 'grid-column': '1 / -1' } : isAlone(kid) && { 'flex-basis': '100%' }), ...auto(kid, 'left'), ...auto(kid, 'right') })
  if (isGrid) return
  // What pushed the last thing to the far end is not beside it any more.
  const end = (from) => from.box(key).x + from.box(key).width - edgesIn(from, key, ['paddingRight', 'borderRightWidth']) - from.box(kids.at(-1)).x - from.box(kids.at(-1)).width
  const isPushed = wide?.box(key) && wide.box(kids.at(-1)) ? end(wide) < 2 : below.some((kid) => grows(kid) || isAuto(view, kid, 'left') || isAuto(view, kid, 'right'))
  if (isPushed && !isAuto(view, kids[0], 'right') && !grows(kids[0]) && !/^space-/.test(view.style(key).justifyContent)) say(draft, view, kids.at(-1), { 'margin-left': 'auto' })
}

// stack puts what stands side by side in a box one under another, or in n columns. The box is as high as that is then.
function stack(draft, view, key, n = 1, wide = null) {
  const { rules } = hold(view, key)
  const style = view.style(key)
  const room = windowIn(view, key)
  const isGrid = flowOf(view, key).kind === 'grid'
  const kids = inFlow(view, key).map((kid) => {
    const [left, right] = ['left', 'right'].map((side) => (isAuto(view, kid.key, side) ? 'auto' : num(view.style(kid.key)[`margin${side === 'left' ? 'Left' : 'Right'}`])))
    return { key: kid.key, left, right }
  })
  const columns = { 'grid-template-columns': n > 1 ? `repeat(${n}, 1fr)` : '1fr' }
  const areas = isGrid && !/^(none)?$/.test(style.gridTemplateAreas ?? '') && { 'grid-template-areas': 'none' }
  const lays = isGrid ? { ...columns, ...areas } : n > 1 ? { display: 'grid', ...columns } : { 'flex-direction': 'column', 'align-items': 'stretch' }
  const gap = num(style.columnGap)
  const between = kids.slice(1).map(({ left }, i) => [kids[i].right, left])
  const spread = /^space-/.test(style.justifyContent) || between.some((two) => two.includes('auto'))
  const apart = Math.min(MOST, Math.max(spread ? LEAST : 0, gap + Math.min(...between.map(([right, left]) => num(right) + num(left)))))
  say(draft, view, key, { ...lays, ...(Math.abs(apart - gap) >= 1 && { gap: `${Math.round(apart)}px` }), ...grown(view, key, wide), ...insetsOf(view, key, wide).sides }, rules)
  for (const { key: kid, left, right } of kids) {
    // What kept them apart, or pushed them to the far end, has nothing to do any more, and neither has a place in columns that are gone.
    if (left || right) say(draft, view, kid, { 'margin-left': '0', 'margin-right': '0' })
    const own = view.style(kid)
    const isPlaced = isGrid && ['gridColumnStart', 'gridColumnEnd', 'gridRowStart', 'gridRowEnd'].some((name) => !/^(auto)?$/.test(own[name] ?? ''))
    if (isPlaced && !(n > 1 && isSpan(own, n))) say(draft, view, kid, { 'grid-area': 'auto' })
    // A button is as wide as it was, and not as wide as the page.
    else if (n === 1 && isKey(view, kid) && (isGrid ? inIt(view, kid, wide) : view.box(kid).width) <= room * SMALL) {
      say(draft, view, kid, isGrid ? { 'justify-self': 'start' } : { 'align-self': style.justifyContent === 'center' ? 'center' : 'flex-start' })
    }
  }
  // A field below its label is as wide as the page, where it had a good part of the room, and so are those like it in other lines.
  const inKids = n > 1 ? [] : kids.flatMap(({ key: kid }) => [...walk(view.page.node(kid))].filter((one) => one.key !== kid))
  for (const field of inKids.filter((one) => one.type === 'element' && isField(one) && widthOf(view, one.key) > room * SMALL)) {
    const isSame = ({ key: one }) => view.box(one) && widthOf(view, one) === widthOf(view, field.key) && !isRow(view, parentOf(view, one) ?? one)
    for (const one of [field, ...alike(view.page, field).filter(isSame)]) say(draft, view, one.key, { width: '100%', 'box-sizing': 'border-box' })
  }
  // What had a good part of the room, as a card, has all of it.
  const each = (room - apart * (n - 1)) / n
  fitIn(draft, view, key, n > 1 ? each : room * SMALL, room)
  // A column gets no narrower than what stands in it says to be.
  const isOurs = (one) => copyIn(view.page.node(one)) === copyIn(view.page.node(key))
  if (n > 1) for (const { key: kid } of kids) for (const one of within(view, view.page.node(kid), each - edgesIn(view, kid))) if (!isRow(view, one) && isOurs(one)) fill(draft, view, one)
}
const isKey = (view, key) => hasGround(view, key) && widthOf(view, key) === null && num(view.style(key).flexGrow) === 0 && isText(view.page.text, view.page.node(key))

// insetsOf is the room that a box is to have around what it holds one under another, where nothing but margins kept that away from
// its sides, or its height from above and below: {sides: {padding-left: …}, high: {padding-top: …}}. Sides are of a box that one
// sees.
function insetsOf(view, key, wide) {
  const from = wide?.box(key) ? wide : view
  const [box, style, kids] = [from.box(key), view.style(key), inFlow(view, key).map((kid) => from.box(kid.key)).filter(Boolean)]
  if (!kids.length) return {}
  const left = Math.min(...kids.map((kid) => kid.x)) - box.x
  const right = from === wide ? box.x + box.width - Math.max(...kids.map((kid) => kid.x + kid.width)) : left
  const [top, bottom] = [Math.min(...kids.map((kid) => kid.y)) - box.y, box.y + box.height - Math.max(...kids.map((kid) => kid.y + kid.height))]
  const [x, y] = [Math.min(left, right, INSET), Math.min(top, bottom, MOST)].map(Math.round)
  return {
    sides: hasGround(view, key) && x > num(style.paddingLeft) + 1 && { 'padding-left': `${x}px`, 'padding-right': `${x}px` },
    high: y > num(style.paddingTop) + 1 && { 'padding-top': `${y}px`, 'padding-bottom': `${y}px` },
  }
}

// outermost leaves out what stands in another one of some things that give way: that may have room then.
export const outermost = (view, list) => list.filter(({ key }) => !list.some((other) => other.key !== key && inside(view.page.node(key), view.page.node(other.key))))
