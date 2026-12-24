// fitting.js: a page that has less room than it was drawn with, as on a phone. What stands side by side and has no room for that
// goes one under another there, on in the next line where it is small, or in fewer columns; what is wider than the room there is
// takes that room, tabs and tables scroll, long words break, wide edges get narrow, large type gets smaller, type that goes by the
// window stays large enough to read, and a box that says how high it is grows with what is in it. measure.js has how wide things
// are, and room.js does what is said here.
import { alike } from './alike.js'
import { flowOf, hold, isFree } from './box.js'
import { inside, isText, texts, walk } from './markup.js'
import {
  areTabs, areTiles, besideIn, edgesIn, goesPast, hasGround, holdsField, HOLDS, inFlow, inIt, isPlace, isRow, isShelf, isShown, leastOf, linesOf, longest, num, parentOf, partsOf, pastEnd, PICTURE,
  pxOf, roomIn, saidIn, saysOf, scrolls, sizeIn, sum, takes, tracksOf, widthOf, widthsOf, windowIn, WORDS, wordsIn,
} from './measure.js'
import { rulesOf, said } from './style.js'

export const SMALL = 0.55 // of the room: what is no wider, as links and buttons are, goes on in the next line
export const CLOSE = 12 // px between links and buttons are enough, where that keeps them in one line, and between lines of them
export const LEAST = 24 // px between things where nothing but the room that a wide page has to spare kept them apart
export const TEXT = 28 // px of type on a phone, that larger type gets closer to: a headline stays larger than what stands below it
const LARGE = 32 // px: larger type may be too large for a phone
const READ = 12 // px: smaller type is hard to read
const MINOR = 0.2 // of the room: where all the others take no more, as an icon beside words does, the row is not what lacks it
const ENOUGH = 320 // px in which anything finds room: a row that leaves so many to one of its things is not what lacks it
const COLUMN = 240 // px that are enough for a column, as three quarters of what it has on the wide page are, and
const TILE = 160 // px for one of small things, as over half of that is
const NEARLY = 0.8 // of that, where the last line is full so
const SHORT = 12 // letters: a number and what it counts are no more
const LOW = 120 // px: things no higher are small, as a number with a word below it is
const PHONE = 600 // px: a narrower window is that of a phone
const EDGE = 0.25 // of the window: edges that take more of it are those of a wide page, and on a phone
const SIDES = 64 // px for both are enough
const FAR = 40 // px at the end of a row on a ground of its own at most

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

// isTooWide says that an element says itself that it is wider than what it stands in, or the page than its window.
function isTooWide(view, key) {
  const at = parentOf(view, key)
  return Math.max(widthOf(view, key), leastOf(view, key)) > (at ? roomIn(view, at) : view.width) + 1
}
// isTight says that the only column of a grid does, as one of at least 480 px on a phone.
function isTight(view, key) {
  if (flowOf(view, key).kind !== 'grid' || tracksOf(view.style(key)).length !== 1) return false
  const room = roomIn(view, key)
  const isMore = ([, n, unit]) => n * (unit === 'px' ? 1 : 16) > room + 1
  return tracksOf(view.style(key))[0] > room + 1 && [...saidIn(view, key).join(' ').matchAll(/([\d.]+)(px|r?em)\b/g)].some(isMore)
}

// wideIn is what makes an element wider than the room that it has: itself or things in it that say that they are, pictures that
// are, tables, or rows whose things get no closer. needs says of a row how much of the room it takes itself: what else stands in
// its column may have made it wider.
function wideIn(view, key, needs) {
  const at = parentOf(view, key)
  if (!at || isFree(view, key)) return []
  return isTight(view, at) ? [at] : widerIn(view, view.page.node(key), roomIn(view, at), needs)
}
function widerIn(view, node, room, needs = () => Infinity) {
  const { key, tag } = node
  const isWide = view.box(key).width > room + 1
  if (tag === 'table' && isWide) return scrolls(view, key) || scrolls(view, parentOf(view, key)) ? [] : [key]
  const holds = PICTURE.test(tag) ? saysOf(view, key, 'width').unit !== 'percent' : isRow(view, key) && needs(key) > room + 1
  if (Math.max(widthOf(view, key), leastOf(view, key)) > room + 1 || (isWide && holds) || isTight(view, key)) return [key]
  return within(view, node, room, needs)
}
export const within = (view, node, room, needs) => (PICTURE.test(node.tag) || isShelf(view, node.key) ? [] : inFlow(view, node.key).flatMap((kid) => widerIn(view, kid, room, needs)))

// roomFor is what gives way so that some elements that a page has too little room for have it: [{key, how, n}], how it does so, as
// makeRoom takes them, and n the columns that are left. wide is the same page as a wider frame shows it, where that is known.
export function roomFor(view, keys, wide = null) {
  const found = new Map()
  // What says itself that it is wider than its place takes that first, the page before all that is on it: the rest may have room then.
  if (keys.length && isTooWide(view, view.page.body.key)) return [{ key: view.page.body.key, how: 'fill' }]
  const wayOf = (key) => {
    if (isTooWide(view, key)) return { how: 'fill' }
    if (isRow(view, key)) return turned(view, key, wide)
    return { how: isTight(view, key) ? 'stack' : view.page.node(key).tag === 'table' ? 'scroll' : 'fill' }
  }
  const add = (key) => found.set(key, { key, ...wayOf(key) })
  const some = keys.filter((key) => !isShelved(view, key, wide))
  const look = (needs) => {
    for (const key of some) {
      const { row, at } = rowOf(view, key) ?? {}
      if (!row) {
        const inner = wideIn(view, key, needs)
        inner.forEach(add)
        if (!inner.length && isTooLong(view, view.page.node(key))) found.set(key, { key, how: wayOver(view, key) })
      } else {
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

// isShelved says that an element stands in something that scrolls sideways: there is room there.
const isShelved = (view, key, wide) => {
  const at = parentOf(view, key)
  return !!at && (isShelf(view, at, wide) || isShelved(view, at, wide))
}

// turned is how a row, or a grid, gives way.
function turned(view, key, wide) {
  const kids = inFlow(view, key)
  const room = windowIn(view, key)
  if (between(view, key, wide).length) return { how: 'wrap' }
  if (hugged(view, key, wide)) return { how: 'hug' }
  const n = columnsIn(view, key, wide, room)
  if (flowOf(view, key).kind === 'grid') return n > 1 ? { how: 'columns', n } : { how: 'stack' }
  // What reads as one line, as the way to a page does ("Teas / Green / Sencha"), goes on in the next one as words do.
  const most = isLine(view, key, wide) ? room : room * SMALL
  const isSmall = ({ key: kid }) => num(view.style(kid).flexGrow) === 0 && (widthOf(view, kid) ?? wide?.box(kid)?.width ?? view.box(kid).width) <= most
  // Links that happen to be all as wide are no cards.
  if (kids.every(isSmall) && (n < 2 || (!areTiles(view, kids) && kids.some(({ key: kid }) => widthOf(view, kid) === null)))) {
    const gap = Math.floor((room - sum(kids.map(({ key: kid }) => takes(view, kid, wide)))) / (kids.length - 1))
    if (gap >= CLOSE && gap < num(view.style(key).columnGap)) return { how: 'closer', n: gap }
    return { how: areTabs(view, key) ? 'scroll' : 'wrap' }
  }
  return n > 1 ? { how: 'columns', n } : { how: 'stack' }
}

// isLine says that a row is three or more texts of one line that stand no further apart than words do.
function isLine(view, key, wide) {
  const kids = inFlow(view, key)
  const isBare = (kid) => isText(view.page.text, kid) && !hasGround(view, kid.key) && linesOf(wide?.box(kid.key) ? wide : view, kid.key).length < 2
  return kids.length > 2 && num(view.style(key).columnGap) <= CLOSE && kids.every(isBare)
}

// hugged is a row of a list whose words have room once the columns beside them, or what says a width there, take no more than the
// words in them: {columns, kids}, the columns of a grid and the things whose own width goes. Those of the other rows count too, so
// that they stay below each other. null where that is not enough, or there is nothing to gain.
export function hugged(view, key, wide) {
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
export function between(view, key, wide) {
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
  if (others.length < kids.length && linesFor(others, room, gap) === 1) return links.filter(holdsField).map((one) => one.key)
  return 1 + linesFor(widths.slice(1, -1), room, gap) <= linesFor(widths, room, gap) ? links.map((one) => one.key) : []
}
// linesFor is how many lines things of some widths take that go on in the next one.
function linesFor(widths, room, gap) {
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
  const isDrawn = kids.every((kid) => isShown(view, kid))
  const flow = flowOf(view, key)
  const isGrid = flow.kind === 'grid'
  const style = view.style(key)
  // Pictures of which some are twice as wide as the others stand two by two, and such a one alone.
  if (kids.length > 2 && !isEven(sizes) && isDrawn && isGrid && kids.every((kid) => isSpan(view.style(kid.key), 2))) return (room - num(style.columnGap)) / 2 >= TILE * NEARLY ? 2 : 1
  if (kids.length < 3 || (!isEven(sizes) && !isTiled)) return 1
  const isSaid = isGrid ? isFixed(said(hold(view, key).rules, 'grid-template-columns')?.value ?? '') : kids.every((kid) => widthOf(view, kid.key) !== null)
  const gap = num(style.columnGap)
  const each = (n) => (room - gap * (n - 1)) / n
  const isLow = boxes.every(({ height }) => height <= LOW)
  // Numbers with a word above them need no more than these take, however much room there is around them.
  const widest = areTiles(view, kids) ? Math.max(...kids.map((kid) => inIt(view, kid.key, wide))) : Infinity
  const small = Math.min(isTiled ? most : most * 0.55, TILE * NEARLY)
  const least = isTiled || isDrawn ? small : widest <= each(2) ? Math.max(widest, small) : isLow ? Math.min(most * 0.55, TILE) : Math.min(most * 0.75, COLUMN)
  const now = isGrid ? tracksOf(style).length : flow.wrap ? Math.max(...kids.map((kid) => besideIn(view, kids, kid).length)) : kids.length
  const full = (n) => (kids.length % n || n) / n
  const all = Array.from({ length: isSaid ? now : now - 1 }, (_, i) => i + 1).filter((n) => n > 1)
  const best = all.filter((n) => each(n) >= least).reduce((one, n) => (one > 1 && full(one) > full(n) ? one : n), 1)
  return (full(best) < 1 && all.find((n) => n > best && full(n) === 1 && each(n) >= least * NEARLY)) || best
}
// isSpan says of a thing in a grid that it says at most how many columns it goes over, no more than n, and not in which it stands.
export const isSpan = ({ gridColumnStart = '', gridColumnEnd = '' }, n) => [gridColumnStart, gridColumnEnd].every((one) => /^(auto)?$/.test(one) || num(/^span (\d+)$/.exec(one)?.[1] ?? Infinity) <= n)
const isFixed = (columns) => /\d(px|rem|em)\b/.test(columns) && !/fr|auto|min|max|%/.test(columns)

// parted is how things in a box that go on in the next line, of which some say that they take a part of a line, as a third, have
// room for what is in them: {how, n}, null where all of them have.
function parted(view, wide, key) {
  const flow = flowOf(view, key)
  if (flow.kind === 'grid' || !flow.wrap || isText(view.page.text, view.page.node(key))) return null
  const kids = inFlow(view, key)
  const room = roomIn(view, key)
  const areTwo = (from) => kids.some((kid) => from.box(kid.key) && besideIn(from, kids.filter(({ key: one }) => from.box(one)), kid).length > 1)
  // Cards of a width in px have all of a line in which there is no room for a second one any more.
  const isCard = (kid) => [...walk(kid)].some((node) => isText(view.page.text, node)) && isBetween(sizeIn(view, kid.key), room * SMALL, room - 1)
  if (!areTwo(view)) return areTwo(wide) && kids.every(isCard) ? { how: 'stack' } : null
  const isTold = (kid) => isNarrowed(view, wide, kid, room, false) && besideIn(view, kids, kid).some((one) => partsOf(view, one.key).length)
  if (!kids.some((kid) => besideIn(view, kids, kid).length > 1 && isTold(kid))) return null
  const n = columnsIn(view, key, wide, windowIn(view, key))
  return n > 1 ? { how: 'columns', n } : { how: 'stack' }
}
const isBetween = (n, least, most) => n !== null && n > least && n < most

// narrowed is what a page lacks room for where nothing sticks out of it and nothing says so, by the same page on a wider frame, as
// roomFor says it: things that go past their box, words in a row that go on over more lines in half the width, edges as wide as
// they are there, type as large, or as small as the window makes it, and boxes that are too low for what is in them now.
export function narrowed(view, wide) {
  const { page } = view
  if (isTooWide(view, page.body.key)) return [{ key: page.body.key, how: 'fill' }]
  const all = [...walk(page.body)].filter((node) => node.type === 'element' && view.box(node.key) && wide.box(node.key))
  const isPast = (from, key) => parentOf(from, key) && from.box(key).width > roomIn(from, parentOf(from, key)) + 1
  const past = all.filter(({ key }) => !isFree(view, key) && isPast(view, key) && !isPast(wide, key))
  // What is no wider than its row may go past the end of that all the same, as a button after a field does.
  const beyond = all.filter(({ key, svg }) => !svg && isRow(view, key) && !scrolls(view, key) && !goesPast(wide, key)).flatMap(({ key }) => pastEnd(view, key).slice(-1))
  const found = [...roomFor(view, [...past, ...beyond].map(({ key }) => key), wide), ...tooSmall(view, wide, all), ...tooLong(view, wide, all)]
  for (const { key, svg } of all) {
    if (isAstray(view, wide, key)) found.push({ key, how: 'flow' })
    if (svg || isFree(view, key)) continue
    if (edgesOf(view, key)) found.push({ key, how: 'edges' }) // there may be room for the rest then
    else if (isRow(view, key) && !isShelf(view, key, wide) && inFlow(view, key).some((kid) => isNarrowed(view, wide, kid, roomIn(view, key), isListed(view, wide, page.node(key))))) {
      const row = blamed(view, key, wide)
      found.push({ key: row, ...turned(view, row, wide) })
    } else if (saysOf(view, key, 'height').unit === 'px' && spills(view, key) && !spills(wide, key)) found.push({ key, how: 'grow' })
    else if (isRow(view, key) && hasGround(view, key)) found.push(...atEnd(view, wide, key))
    else if (isParted(view, wide, page.node(key))) found.push({ key, how: 'whole' })
    else {
      const [lines, way] = [linesIn(view, key), parted(view, wide, key)]
      if (lines) found.push({ key, how: 'text', n: lines })
      else if (way) found.push({ key, ...way })
      else if (isPartAlone(view, wide, key)) found.push({ key, how: 'fill' })
    }
  }
  // Large type comes last: once all else has given way it may have room.
  return found.length ? found : tooLarge(view, wide, all)
}

// isAstray says that something with words in it that was put somewhere on a page, among things that make room for each other, is
// past the edge of this window, or over their words, and was not on the wide page.
function isAstray(view, wide, key) {
  const at = parentOf(view, key)
  if (!at || view.style(key).position !== 'absolute' || !inFlow(view, at).length) return false
  const { text } = view.page
  const textsOf = (node) => [...walk(node)].filter((one) => one.type === 'element' && isText(text, one) && view.box(one.key) && wide.box(one.key))
  const [own, others] = [textsOf(view.page.node(key)), inFlow(view, at).flatMap(textsOf)]
  const isPast = (from) => from.box(key).x + from.box(key).width > from.width + 1
  const isOver = (from) => own.some((one) => others.some((other) => areOver(wordsBox(from, one.key), wordsBox(from, other.key))))
  return own.length > 0 && [isPast, isOver].some((is) => is(view) && !is(wide))
}
const areOver = (a, b) => ['x', 'y'].every((axis) => a[axis].from < b[axis].to - 2 && b[axis].from < a[axis].to - 2)
// wordsBox is the room that the words of a text take, {x: {from, to}, y: {from, to}}.
function wordsBox(view, key) {
  const { x, y, width, height } = view.box(key)
  const [left, top] = [edgesIn(view, key, ['paddingLeft', 'borderLeftWidth']), num(view.style(key).paddingTop)]
  return { x: { from: x + left, to: x + left + Math.min(width, wordsIn(view, key)) }, y: { from: y + top, to: y + height - num(view.style(key).paddingBottom) } }
}

// isParted says that a number in a table goes on in the next line, as "€ 41.20" does, where there is a line for it on the wide page.
const isParted = (view, wide, node) => /^t[dh]$/.test(node.tag) && isNumber(wordsOf(view, node)) && linesOf(view, node.key).length > linesOf(wide, node.key).length

// linesIn is in how many columns the words of a box have room that are set in more than that, 0 where they have it.
function linesIn(view, key) {
  const { columnCount, columnGap } = view.style(key)
  const [n, gap, room] = [num(columnCount), num(columnGap), roomIn(view, key)]
  return n > 1 && (room - gap * (n - 1)) / n < COLUMN ? Math.max(1, Math.floor((room + gap) / (COLUMN + gap))) : 0
}

// isPartAlone says that an element that has a line of its own takes a part of it that is too little for the words in it.
function isPartAlone(view, wide, key) {
  const at = parentOf(view, key)
  if (!at || view.box(key).width > roomIn(view, at) * NEARLY || PICTURE.test(view.page.node(key).tag)) return false
  const flow = flowOf(view, at)
  return flow.along === 'y' && !flow.wrap && isNarrowed(view, wide, view.page.node(key), roomIn(view, at), false) && partsOf(view, key).includes('width') && !isDrawnIn(view, at)
}
// isDrawnIn says that a box draws something of its own between what is in it, as the line of a timeline.
const isDrawnIn = (view, key) => ['::before', '::after'].some((one) => {
  const { content, position } = getComputedStyle(view.el(key), one)
  return position === 'absolute' && content !== 'none'
})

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
  if (textsIn(view, kid).some((node) => isNumber(wordsOf(view, node)) && breaks(node))) return true
  // Two lines are no harm where they are not too short.
  const isCramped = (node) => breaks(node) && !(view.box(node.key).width >= TILE && linesOf(view, node.key).length <= 2)
  return now.width < Math.min(was.width / 2, COLUMN) && [...walk(kid)].some((node) => node.type === 'element' && !(node.svg && node.tag !== 'svg') && (HOLDS.test(node.tag) || isCramped(node) || isPlace(view, node)))
}
export const isNumber = (words) => /\d/.test(words) && words.length <= SHORT
// textsIn are the texts in a thing of a row, but for those of a row in it.
const textsIn = (view, node) => (isText(view.page.text, node) ? [node] : isRow(view, node.key) ? [] : inFlow(view, node.key).flatMap((kid) => textsIn(view, kid)))
// tooLarge are the texts of a page whose type a phone has no room for, as narrowed has it: once one of them goes on over three
// lines, and more than on the wide page, all that are LARGE. What the page says itself for this width stays. n is the size with
// which a text breaks as it does there.
function tooLarge(view, wide, all) {
  if (view.width >= PHONE) return []
  const large = all.filter((node) => isText(view.page.text, node) && sizeOf(view, node.key) > LARGE && sizeOf(view, node.key) === sizeOf(wide, node.key))
  const lines = new Map(large.map(({ key }) => [key, linesOf(wide, key)]))
  const isMore = (node) => linesOf(view, node.key).length > Math.max(isNumber(wordsOf(view, node)) ? 1 : 2, lines.get(node.key).length)
  if (!large.some(isMore)) return []
  const ways = large.map(({ key }) => ({ key, how: 'type', size: sizeOf(view, key), n: (sizeOf(view, key) * roomIn(view, key)) / Math.max(...lines.get(key).map(({ left, right }) => right - left)) }))
  // What is as large stays as large.
  return ways.map(({ key, how, size }) => ({ key, how, n: Math.min(...ways.filter((one) => one.size === size).map(({ n }) => n)) }))
}

const sizeOf = (view, key) => num(view.style(key).fontSize)
const wordsOf = (view, node) => texts(view.page.text, node)

// tooSmall are the texts of a page whose type goes by the width of the window, once that makes one of them too small to read. n is a
// size for each, closer to what it is on the wide page.
function tooSmall(view, wide, all) {
  const byWindow = (node) => {
    const size = said(rulesOf(view, node.key), 'font-size')?.value
    return size ? /\dv(w|i|min|max)/.test(size) : node.key !== view.page.body.key && node.parent?.type === 'element' && byWindow(node.parent)
  }
  const shrunk = all.filter((node) => isText(view.page.text, node) && sizeOf(view, node.key) < sizeOf(wide, node.key) - 0.5 && byWindow(node))
  if (!shrunk.some(({ key }) => sizeOf(view, key) < READ && sizeOf(wide, key) >= READ)) return []
  const near = (was) => Math.round(was > TEXT ? TEXT + (was - TEXT) / 5 : was)
  return shrunk.filter(({ key }) => near(sizeOf(wide, key)) > sizeOf(view, key)).map(({ key }) => ({ key, how: 'larger', n: near(sizeOf(wide, key)) }))
}

// tooLong are the texts that go past the room there is for them, as they do not on the wide page.
const tooLong = (view, wide, all) =>
  all.filter((node) => !isFree(view, node.key) && isTooLong(view, node) && !isTooLong(wide, node) && !isShelved(view, node.key, wide)).map(({ key }) => ({ key, how: wayOver(view, key) }))
// isTooLong says that a text has a line that may not break, or a word, as an address, that is longer than there is room for. wayOver
// is what gives way then: lines of code scroll, and large type gets smaller before a word of it is broken.
export function isTooLong(view, node) {
  const { key, svg } = node
  if (svg || !isText(view.page.text, node) || view.style(key).overflowX !== 'visible') return false
  const room = windowIn(view, key) + 1
  return wordsIn(view, key) > room && (/^(nowrap|pre)$/.test(view.style(key).whiteSpace) || longest(view, key) > room)
}
function wayOver(view, key) {
  const { whiteSpace } = view.style(key)
  if (whiteSpace === 'pre') return 'scroll'
  return whiteSpace !== 'nowrap' && sizeOf(view, key) > LARGE ? 'type' : 'break'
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
export function edgesOf(view, key) {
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

// outermost leaves out what stands in another one of some things that give way: that may have room then.
export const outermost = (view, list) => list.filter(({ key }) => !list.some((other) => other.key !== key && inside(view.page.node(key), view.page.node(other.key))))
