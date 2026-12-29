// laying.js: a box whose things stand free in it lays them out itself from now on, as a row, a column or a grid. It
// takes the gaps between them and the room around them for its own, so that they stay where they stand, but for a few
// pixels where a length is as good as one of the board's. A drawn frame (view/frame.js) says how that is now.
import { hold, isFree, loose, sizing } from './box.js'
import { isLocked } from './edit.js'
import { around as roomAround, ownOf } from './lean.js'
import { elements, isText, takes, walk } from './markup.js'
import { isWindow } from './sizes.js'
import { said, unsaid } from './style.js'
import { px, strung } from './wrap.js'

const SIDES = { x: { size: 'width', near: 'left', far: 'right' }, y: { size: 'height', near: 'top', far: 'bottom' } }
const ACROSS = { x: 'y', y: 'x' }
const EVEN = 3 // px between two gaps that were meant to be one
const OVER = 6 // px that a thing may reach over the next one and still stand before it, as lines of large type do
export const WIDE = 120 // px between two things that nobody means as a gap: they stand at the two ends
const FAR = 64 // px: what stands further than this from both edges stands in the middle, and not beside a margin
const FOOT = 96 // px over the end of a page where something still stands at its foot
const SNUG = 24 // px that stay around what is in the middle, where a window is hardly wider than that
const TOKEN = 1.5 // px from which a length is the one of a token
const GROUND = 0.95 // of a box: what is as large as this lies under the rest
const SPARE = 48 // px more below what is on a card than above it: the card is high for its own sake

// What a box says of how it lays things out, and the first value of each.
const PLAIN = { display: 'flex', 'flex-direction': 'row', 'grid-template-columns': 'none', gap: 'normal', 'align-items': 'normal', 'justify-content': 'normal', padding: '0' }

const near = (a, b, by = 2) => Math.abs(a - b) <= by
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
const end = (box, axis) => box[axis] + box[SIDES[axis].size]
const isMiddle = (a, b) => Math.min(a, b) > FAR && near(a, b, 8)
const outside = (boxes, room, axis) => [Math.min(...boxes.map((box) => box[axis])) - room[axis], end(room, axis) - Math.max(...boxes.map((box) => end(box, axis)))]
const around = (things) => {
  const boxes = things.map(({ box }) => box)
  const [x, y] = ['x', 'y'].map((axis) => Math.min(...boxes.map((box) => box[axis])))
  return { x, y, width: Math.max(...boxes.map((box) => end(box, 'x'))) - x, height: Math.max(...boxes.map((box) => end(box, 'y'))) - y }
}
const holds = (outer, inner) => ['x', 'y'].every((axis) => inner[axis] >= outer[axis] - 1 && end(inner, axis) <= end(outer, axis) + 1)

// roomOf is a box without its border: what the place of a free thing in it is counted in. window is the size of the
// frame, for the page itself, which is as high as what flows in it.
export function roomOf(view, key, window) {
  if (key === view.page.body.key) return { x: 0, y: 0, width: window.width, height: window.height }
  const [box, style] = [ownOf(view, key), view.style(key)]
  const border = (side) => parseFloat(style[`border${side}Width`]) || 0
  return { x: box.x + border('Left'), y: box.y + border('Top'), width: box.width - border('Left') - border('Right'), height: box.height - border('Top') - border('Bottom') }
}

// parted tells what stands free in a box: things, {key, box}, are what it would lay out: not a ground under the others,
// nor what lies on one of them. There are none where something stands in its flow: what is free there is so on purpose.
function parted(view, key, window, room = roomOf(view, key, window)) {
  const { page } = view
  const node = page.node(key)
  const words = node.children.some((child) => child.type === 'text' && /\S/.test(page.text.slice(child.start, child.end)))
  const kids = elements(node).map((kid) => ({ key: kid.key, box: ownOf(view, kid.key) })).filter(({ box }) => box?.width && box.height)
  if (words || kids.some((kid) => !isFree(view, kid.key))) return { room, things: [], ground: false }
  const above = kids.filter(({ box }) => kids.length < 2 || box.width < room.width * GROUND || box.height < room.height * GROUND)
  const things = above.filter((one) => !above.some((other) => other !== one && holds(other.box, one.box) && !holds(one.box, other.box)))
  return { room, things, ground: above.length < kids.length }
}
export const looseIn = (view, key, window, all) => parted(view, key, window, all).things

// isBare says that a box could hold things and that nothing stands in its flow: what is put into it stands where it is put.
export const isBare = (view, node) =>
  takes(view.page.text, node) && !isLocked(node) && node.children.every((child) => (child.type === 'text' ? !/\S/.test(view.page.text.slice(child.start, child.end)) : child.type !== 'element' || isFree(view, child.key)))

// lying are the things that lie on a bare box beside them, as words do that were put on a card: [the box's key, theirs] for
// each such box, the innermost first. What is as large as the room is the ground of all, and none of these. among has only some
// of the things looked at, whatever their size.
export function lying(view, key, window, among = null) {
  const { page } = view
  const room = roomOf(view, key, window)
  const isGround = ({ box }) => !among && box.width >= room.width * GROUND && box.height >= room.height * GROUND
  const level = (one) => parseInt(view.style(one.key).zIndex) || 0
  const things = elements(page.node(key))
    .filter((node) => isFree(view, node.key) && (!among || among.includes(node.key)))
    .map((node) => ({ node, key: node.key, box: view.box(node.key) }))
    .filter(({ box }) => box?.width && box.height)
    .toSorted((a, b) => level(a) - level(b)) // as they are drawn, one over the other
  const size = ({ box }) => box.width * box.height
  const on = new Map()
  things.forEach((one, i) => {
    const under = things.slice(0, i).filter((other) => holds(other.box, one.box) && !holds(one.box, other.box) && !isGround(other) && isBare(view, other.node) && !ownOf(view, other.key).turn)
    const [home] = under.toSorted((a, b) => size(a) - size(b))
    if (home) on.set(home, [...(on.get(home) ?? []), one.key])
  })
  return [...on].toSorted(([a], [b]) => size(a) - size(b)).map(([home, keys]) => [home.key, keys])
}

// bandsOf parts things along an axis wherever nothing stands across: lists of what stays together, one after another.
function bandsOf(things, axis) {
  const bands = []
  let till = -Infinity
  for (const one of things.toSorted((a, b) => a.box[axis] - b.box[axis])) {
    if (bands.length && one.box[axis] < till - OVER) bands.at(-1).push(one)
    else bands.push([one])
    till = Math.max(till, end(one.box, axis))
  }
  return bands
}

// cells are bands that go on in the same columns, so that all of them are one grid.
const isEven = (a, b) => a.length > 1 && a.length === b.length && a.every(({ box }, i) => near(box.x, b[i].box.x) && near(box.width, b[i].box.width))
function cells(bands) {
  const list = []
  for (const band of bands.map((things) => things.toSorted((a, b) => a.box.x - b.box.x))) {
    const last = list.at(-1)
    if (last && isEven(last.slice(-band.length), band) && last.length % band.length === 0) last.push(...band)
    else list.push([...band])
  }
  return list
}

// wayOf is how things go that stand free: as a 'column', a 'row' or a 'grid', by where nothing stands across. null where they
// lie over each other either way.
export function wayOf(things) {
  const boxes = things.map(({ box }) => box)
  if (things.length < 2) return 'column'
  const [across, down] = ['x', 'y'].map((axis) => bandsOf(things, axis))
  const [x, y] = [across, down].map((bands) => bands.length === things.length)
  if (x !== y) return x ? 'row' : 'column'
  if (x) return strung(boxes).axis === 'x' ? 'row' : 'column'
  if (down.length > 1) return cells(down).length === 1 ? 'grid' : 'column'
  return across.length > 1 ? 'row' : null
}

// partsOf are the things that a box is to have in boxes of their own before it lays out what it holds one way: those that
// stand side by side on its way down, or over each other on its way across, or together at one end of that. Lists of things.
export function partsOf(view, key, way, { window, all } = {}) {
  if (way === 'grid') return []
  const bands = bandsOf(parted(view, key, window, all).things, way === 'row' ? 'x' : 'y')
  return bands.length > 1 ? (way === 'row' ? endsOf(bands) : cells(bands)).filter((band) => band.length > 1) : []
}

// endsOf puts together what stands at one end of a row, as the links of a page do that has its name at the other: they stay
// together where there is less room. The bands as they are where nothing stands so far away.
function endsOf(bands) {
  const ends = []
  for (const band of bands) {
    const { x } = around(band)
    if (ends.length && x - end(around(ends.at(-1)), 'x') <= WIDE) ends.at(-1).push(...band)
    else ends.push([...band])
  }
  return ends.length > 1 ? ends : bands
}

// bulk are the things of a page that stand in its middle all together, but not each by itself: the fields of a form, or what a
// wide screen shows between two margins. In one box they stand there at any width. None where that is not so.
export function bulk(view, key, window) {
  const { room, things, ground } = parted(view, key, window)
  if (key !== view.page.body.key || ground || things.length < 2) return []
  const lines = bandsOf(things, 'y').map(around)
  return isMiddle(...outside(lines, room, 'x')) && (lines.length < 2 || strung(lines, { axis: 'y', loose: 'flex-start' }).align !== 'center') ? things : []
}

// laying is what a box and the things in it say from then on: {style, kids, fills}, style for the box, {name: value}, kids
// a map of key -> such a style, in the order they are to stand in, and fills those that go from edge to edge across that way. spaces are the board's lengths for gaps, {name, n}.
// null when nothing is in the box that it could lay out. all is the box around the things where the one that holds them
// is only there for them: from now on it is as large as they are, unless a ground lies under them. wide has it stay as wide
// as it is where there is room for that, a row only where that is what keeps its things apart.
export function laying(view, key, way, { window, spaces = [], all, wide = false }) {
  const { room, things, ground } = parted(view, key, window, all)
  if (!things.length) return null
  const words = wordsOf(spaces)
  const axis = way === 'row' ? 'x' : 'y'
  const held = hold(view, key)
  const page = !all && key === view.page.body.key
  const hug = !!all && !ground && !wide
  const snug = wide && !all // a box that somebody drew, on a page that is laid out: it is as high as what is in it, with the room there is around that
  const fixed = !hug && !wide && !page && sizing(held, axis).mode === 'fixed'
  // Which of its sides stay as long as they are, whatever is in it: a page fills its window.
  const firm = Object.fromEntries(['x', 'y'].map((side) => [side, snug ? side === 'x' : !hug && !wide && (page ? side === 'x' || isWindow(window) : sizing(held, side).mode !== 'hug')]))
  const list = things.map((thing) => ({ ...thing, hugs: hugsWords(view, thing.key) }))
  const { style, things: laid, tall, spans = true, spare = null } = way === 'grid' ? inCells(list, room, words, { snug }) : inLine(list, room, words, { axis, fixed, hug, firm, page, snug })
  const centred = way === 'column' && style['align-items'] === 'center'
  const kids = laid.map(({ key: kid, values, fills }) => {
    // What is free lies over what is not: those that stay so are not to cover the rest.
    const over = ground && { position: 'relative' }
    const now = hold(view, kid)
    const bound = fills && said(now.rules, 'max-width')?.value === '100%' && { 'max-width': null } // it is no wider any more
    return [kid, { ...settled(now, axis, fills && { aligned: !!style['align-items'] }), ...(way === 'column' && !hug && !fills && yields(view, now)), ...(page && centred && bounded(view, now)), ...bound, ...over, ...values }]
  })
  const says = Object.keys(PLAIN).map((name) => [name, style[name] || unsaid(held, name, PLAIN[name])])
  if (hug || (wide && !spans && !snug)) says.push(['width', null], ['height', null])
  else if (wide) says.push(['max-width', '100%'], ['height', null])
  if (page && tall && !(parseFloat(view.style(key).minHeight) >= window.height - 1)) says.push(['min-height', '100vh'])
  if (spare !== null) says.push(['min-height', px(Math.round(view.style(key).boxSizing === 'border-box' ? ownOf(view, key).height : room.height - spare * 2))])
  says.push(...wholly(held, Object.fromEntries(says)))
  return { style: Object.fromEntries(says), kids: new Map(kids), fills: new Set(laid.filter(({ fills }) => fills).map((one) => one.key)) }
}

// wholly has a box that says how wide or high it is, without the room that it now has around what is in it, count that in: it would
// be larger by as much.
function wholly({ view, key, rules, style }, says) {
  const isSaid = (size) => !(size in says) && !/^(auto|initial|unset|(fit|min|max)-content|)$/.test(said(rules, size)?.value ?? '')
  const sizes = ['width', 'height'].filter(isSaid)
  if (!sizes.length || style.boxSizing === 'border-box') return []
  return [['box-sizing', 'border-box'], ...sizes.filter((size) => roomAround(style, size) > 0).map((size) => [size, px(ownOf(view, key)[size])])]
}

// lined is the same for things that stood in several boxes and go into one of their own: in a line along an axis, and where
// they stood. all is the box around them.
export function lined(view, keys, axis, { spaces = [], all }) {
  const { style, things } = inLine(keys.map((key) => ({ key, box: ownOf(view, key) })), all, wordsOf(spaces), { axis, hug: true })
  const says = Object.entries(style).filter(([, to]) => to)
  return { style: Object.fromEntries(says), kids: new Map(things.map(({ key, values }) => [key, { ...settled(hold(view, key), axis), ...values }])) }
}

// wordsOf says a length, by the name of the board's own that is as good.
const wordsOf = (spaces) => (n) => {
  const token = spaces.toSorted((a, b) => Math.abs(a.n - n) - Math.abs(b.n - n))[0]
  return token && near(token.n, n, TOKEN) ? `var(${token.name})` : px(Math.round(n))
}

// settled is what a thing says that stood free and is laid out now. fills has it be as large as there is room across the
// way they go, also where the others are aligned.
function settled(held, axis, fills) {
  const { size } = SIDES[ACROSS[axis]]
  const margin = ['Left', 'Right', 'Top', 'Bottom'].some((side) => parseFloat(held.style[`margin${side}`]))
  return { ...loose(held), ...(margin && { margin: '0' }), ...(fills && { [size]: unsaid(held, size, 'auto'), ...(fills.aligned && { 'align-self': 'stretch' }) }) }
}

// hugsWords says that a text is as wide as its words are, and bounded has anything else that is so many pixels wide be less so
// in a window that is narrower.
const hugsWords = (view, key) => isText(view.page.text, view.page.node(key)) && !said(hold(view, key).rules, 'width')
function bounded(view, held) {
  const width = said(held.rules, 'width')?.value
  return !isText(view.page.text, view.page.node(held.key)) && /^[\d.]+px$/.test(width) && !said(held.rules, 'max-width') ? { 'max-width': '100%' } : null
}

// yields has a text that goes on in the next line be less wide where there is less room, as on a phone: how wide a hand
// has made it is the most from then on, which looks the same here.
function yields(view, held) {
  const { key, rules } = held
  const { page } = view
  const style = view.style(key)
  const node = page.node(key)
  const width = said(rules, 'width')?.value
  if (!isText(page.text, node) || node.tag === 'button' || !/^[\d.]+px$/.test(width) || said(rules, 'max-width') || said(rules, 'height')) return null
  const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2
  const edges = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, side) => sum + (parseFloat(style[side]) || 0), 0)
  const breaks = !/^(start|left)$/.test(style.textAlign) && [...walk(node)].some(({ tag }) => tag === 'br')
  return ownOf(view, key).height - edges > line * 1.5 && !breaks ? { width: unsaid(held, 'width', 'auto'), 'max-width': width } : null
}

// padded says four lengths as short as CSS does.
function padded(words, { top, right, bottom, left }) {
  const [t, r, b, l] = [top, right, bottom, left].map((n) => (Math.round(n) > 0 ? words(n) : '0'))
  if ([t, r, b, l].every((side) => side === '0')) return null
  return l !== r ? [t, r, b, l].join(' ') : t !== b ? [t, r, b].join(' ') : t !== r ? [t, r].join(' ') : t
}
// both is the room on either side of some things: the smaller one, but the near one where the two are as good as even, the end
// of a text being a matter of its letters, or where they reach the far edge, as a text does that goes on in the next line there.
const both = (a, b) => Math.max(0, a > 0 && b > 0 && !near(a, b) ? Math.min(a, b) : a)

// levelOf is the part of some boxes that is level along an axis, as align-items has it, the middle before the others: null
// where they are all alike, and '' where none is.
function levelOf(boxes, axis) {
  const at = (box, part) => box[axis] + box[SIDES[axis].size] * part
  const off = (part) => Math.max(...boxes.map((box) => at(box, part))) - Math.min(...boxes.map((box) => at(box, part)))
  const [start, middle, far] = [off(0), off(0.5), off(1)]
  const least = Math.min(start, middle, far)
  if (start <= 1 && far <= 1) return null
  return least > EVEN ? '' : least === middle ? 'center' : least === start ? 'flex-start' : 'flex-end'
}

function inLine(list, room, words, { axis, fixed = false, hug = false, firm = {}, page = false, snug = false }) {
  const to = ACROSS[axis]
  const [long, wide] = [SIDES[axis], SIDES[to]]
  const things = list.toSorted((a, b) => a.box[axis] - b.box[axis] || a.box[to] - b.box[to])
  const boxes = things.map(({ box }) => box)
  const one = boxes.length === 1

  // Across the way they go. What reaches from edge to edge, as a picture on a card does, goes on so, and the others
  // keep their distance by margins. A box that is only as large as what is in it has no such edges.
  const edged = !hug && (to === 'x' || !!firm.y)
  const reaches = (box, side) => edged && near(box[to], room[to] + side) && near(end(box, to), end(room, to) - side)
  const inset = boxes.filter((box) => !reaches(box, 0))
  const mixed = inset.length > 0 && inset.length < boxes.length
  const some = inset.length ? inset : boxes
  const [before, after] = outside(some, room, to)
  const level = one ? (near(before, after) || isMiddle(before, after)) && 'center' : levelOf(some, to)
  const align = one && !edged ? null : level || (edged || level === '' ? 'flex-start' : null)
  const amid = !!firm[to] && level === 'center' && isMiddle(before, after)
  const side = amid ? SNUG : both(before, after)
  const start = !amid && before - side > EVEN ? before : side // where they begin, which may be further in than they end

  // Along it. The gap is the smallest there is; more than that is a margin, or all the room there is before what stands
  // at the far end.
  const gaps = boxes.slice(1).map((box, i) => box[axis] - end(boxes[i], axis))
  const straight = gaps.every((gap) => gap > -OVER)
  const small = gaps.filter((gap) => gap - Math.min(...gaps) <= EVEN)
  const gap = one ? 0 : straight ? Math.max(0, mean(small)) : 8
  const [first, last] = outside(boxes, room, axis)
  const high = page && axis === 'y' && firm.y // a page that is as high as its window: only what is far apart there is so on purpose
  const known = high || (!hug && (axis === 'x' || fixed)) // the box has room to share out
  const lot = high ? Math.max(WIDE, room.height / 4) : 0
  const atEnd = known && (high ? last <= FOOT : near(last, first > 0 ? first : side, 8))
  const spread = straight && gap > Math.max(WIDE, lot) && small.length === gaps.length && atEnd
  // Where that room is: before what follows the widest gap.
  const wider = straight ? gaps.flatMap((n, i) => (n - gap > EVEN && n > lot ? [i] : [])) : []
  const most = Math.max(...wider.map((i) => gaps[i]))
  const widest = atEnd ? wider.filter((i) => most - gaps[i] <= EVEN) : []
  const pushed = most > WIDE ? widest : widest.slice(-1)
  const middle = !!firm[axis] && (one || straight) && !spread && !pushed.length && isMiddle(first, last)
  // All of them stand at the far end.
  const turned = !spread && !middle && (high ? atEnd && first > lot : fixed && !wider.length && first - last > 8)

  const kept = things.map(({ key, box, hugs }, i) => {
    const values = {}
    const [into, more] = [align === 'flex-start' && !reaches(box, 0) ? box[to] - room[to] - before : 0, straight && i > 0 ? gaps[i - 1] - gap : 0]
    const inner = (mixed && !reaches(box, 0) ? start : 0) + (into > EVEN ? into : 0)
    if (inner > 0) values[`margin-${wide.near}`] = words(inner)
    if (mixed && side > 0 && !reaches(box, 0)) values[`margin-${wide.far}`] = words(side)
    if (more > EVEN) values[`margin-${long.near}`] = pushed.includes(i - 1) ? 'auto' : words(more)
    return { key, values, fills: reaches(box, 0) || (!hugs && reaches(box, side)) }
  })
  const [head, foot] = axis === 'y' ? [Math.max(0, first), last] : [start, after]
  const isHigh = snug && foot - head > SPARE
  const till = snug && axis === 'y' ? (isHigh ? head : last) : first > 0 ? both(first, last) : Math.min(side, last)
  const [from, rest] = middle ? [SNUG, SNUG] : turned ? [Math.max(0, last), last] : high && (spread || pushed.length) ? [first, last] : [first, page && first > FAR ? Math.min(SNUG, till) : till]
  return {
    things: kept,
    spans: axis === 'y' || spread || pushed.length > 0,
    // What stands at the middle or the foot of a page does so in all of its window.
    tall: high ? spread || turned || middle || pushed.length > 0 : page && to === 'y' && amid,
    style: {
      display: 'flex',
      'flex-direction': axis === 'y' && 'column',
      gap: !spread && gap >= 0.5 && words(gap),
      'align-items': !kept.every(({ fills }) => fills) && align,
      'justify-content': spread ? 'space-between' : turned ? 'flex-end' : (middle || (one && fixed && near(first, last))) && 'center',
      padding: padded(words, { [long.near]: from, [long.far]: rest, [wide.near]: mixed ? 0 : start, [wide.far]: mixed ? 0 : snug && to === 'y' ? (isHigh ? head : after) : side }),
    },
    spare: isHigh ? head : null,
  }
}

// rowsOf are the lines some boxes stand in along an axis, by where they begin.
function rowsOf(boxes, axis) {
  const lines = []
  for (const box of boxes.toSorted((a, b) => a[axis] - b[axis])) {
    if (lines.length && near(lines.at(-1)[0][axis], box[axis], EVEN)) lines.at(-1).push(box)
    else lines.push([box])
  }
  return lines
}

function inCells(list, room, words, { snug = false } = {}) {
  const boxes = list.map(({ box }) => box)
  const [columns, rows] = ['x', 'y'].map((axis) => rowsOf(boxes, axis))
  const between = (lines, axis) => {
    const gaps = lines.slice(1).map((line, i) => line[0][axis] - Math.max(...lines[i].map((box) => end(box, axis))))
    return gaps.length && gaps.every((gap) => gap > 0) ? Math.min(...gaps) : null
  }
  const stands = columns.length > 1 && between(columns, 'x') !== null && (rows.length === 1 || between(rows, 'y') !== null)
  const across = stands ? between(columns, 'x') : 16
  const down = stands ? (between(rows, 'y') ?? across) : 16
  const [side, top] = ['x', 'y'].map((axis) => both(...outside(boxes, room, axis)))
  const [above, foot] = snug ? outside(boxes, room, 'y') : [top, top]
  const isHigh = snug && foot - above > SPARE
  const below = isHigh ? above : foot
  const n = stands ? columns.length : 2
  const share = (room.width - side * 2 - across * (n - 1)) / n
  const even = !stands || boxes.every((box) => near(box.width, share, 4))
  const order = list.toSorted((a, b) => (near(a.box.y, b.box.y, EVEN) ? a.box.x - b.box.x : a.box.y - b.box.y))
  const [r, c] = [words(down), words(across)]
  return {
    things: order.map(({ key }) => ({ key, fills: stands && even })),
    style: { display: 'grid', 'grid-template-columns': even ? `repeat(${n}, 1fr)` : `repeat(${n}, max-content)`, gap: r === c ? r : `${r} ${c}`, padding: padded(words, { top: above, right: side, bottom: below, left: side }) },
    spare: isHigh ? above : null,
  }
}
