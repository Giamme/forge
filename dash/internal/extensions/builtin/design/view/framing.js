// framing.js: on the canvas the frame of a component goes with it, as a change is made and while it is on its way: its edges are
// those of the component. A frame that shows all of a page goes on to, as the page gets longer.
import { contentHeight, hold, setSizing, sizing } from '../doc/box.js'
import { setHeight } from '../doc/edit.js'
import { narrowed, outermost, roomFor } from '../doc/fitting.js'
import { aloneIn, fitted, follows, freed, grows, isFull, isHome, longer, ownSize, sidesOf, WIDER } from '../doc/framing.js'
import { rootOf } from '../doc/home.js'
import { shownIn } from '../doc/modes.js'
import { reachOf } from '../doc/reach.js'
import { sheetOf } from '../doc/sizes.js'
import { checkFrame } from './check.js'
import { give } from './giving.js'
import { spareView } from './spare.js'

const found = new WeakMap() // board -> {turns, sides}: how its frames hold their components, until something changes

// sidesIn is how a frame holds its component, by the board without a change that is on its way.
function sidesIn({ board, canvas }, { id }) {
  if (found.get(board)?.turns !== board.turns) found.set(board, { turns: board.turns, sides: new Map() })
  const mine = found.get(board).sides
  if (!mine.has(id)) {
    const { over } = board
    board.show(null)
    mine.set(id, sidesOf(board.frame(id), canvas.viewOf(id, null)))
    board.show(over)
  }
  return mine.get(id)
}

// isSnug says that a frame is as large as its component.
export const isSnug = (studio, frame) => Object.values(sidesIn(studio, frame)).every((side) => side === 'as')

// keepUp gives the frames of components that a draft changes the size that their components have by it: every frame, or those
// that only lets through.
export function keepUp(studio, draft, only = () => true) {
  const { board, canvas } = studio
  const { over } = board
  board.show(null)
  const list = follows(draft, board.frames, (frame) => canvas.usesOf(frame.id))
    .filter(({ frame }) => only(frame))
    .map(({ frame, now, free }) => ({ now, sides: freed(sidesIn(studio, frame), free) }))
    .filter(({ sides }) => sides.width || sides.height)
  if (list.length) board.show(draft)
  for (const { now, sides } of list) {
    const size = fitted(now, sides, canvas.viewOf(now.id, null))
    if (size) draft.set(now.id, size)
  }
  board.show(over)
}

// flow is how far down a page goes in a frame, without what stands free on it.
const flow = (view) => contentHeight(view, { loose: false })

// keepWhole gives the frames that show all of their page the height that they need to show all of it once a draft holds.
export function keepWhole({ board, canvas }, draft) {
  const { over } = board
  board.show(null)
  const list = grows(draft, board.frames, (frame) => canvas.usesOf(frame.id))
    .filter(({ frame }) => canvas.viewOf(frame.id, null)?.page)
    .map((one) => ({ ...one, was: flow(canvas.viewOf(one.frame.id, null)) }))
  if (list.length) board.show(draft)
  for (const { now, was } of list) {
    const height = longer(now, was, flow(canvas.viewOf(now.id, null)))
    if (height) setHeight(draft, now.id, height)
  }
  board.show(over)
}

// giveWay has what a page has too little room for on a frame give way there, in a draft: view is the page as this one shows it, and
// wide as a wider one does. It answers what it did, as give does (giving.js): that may leave less room for the next, or more, so
// look again until it does nothing. What keeps(node) says stays.
export const TURNS = 8 // how often a page is looked over at most
export function giveWay(draft, board, frame, view, wide, keeps = () => false) {
  const found = checkFrame(board, frame, view, ['size', 'tight']).flatMap(({ keys }) => keys)
  // Edges come before all else that is found of a thing: it may have room then.
  const each = [...roomFor(view, found, wide), ...narrowed(view, wide)].sort((a, b) => (a.how === 'edges') - (b.how === 'edges'))
  const all = new Map(each.map((one) => [one.key, one]))
  return give(draft, board, view, outermost(view, [...all.values()].filter(({ key }) => !keeps(view.page.node(key)))), wide, keeps)
}

// showAll gives a frame that a draft puts on the board for a page at another size, by its id, the height that shows all of it.
// Where it is narrower than was, what has too little room there gives way first. It answers the names of the components that did.
const spares = [] // where a page is drawn that no frame shows
export function showAll({ board, scheme, modes }, draft, id, was) {
  const frame = draft.data.frames.find((one) => one.id === id)
  const look = shownIn(frame, { scheme, modes })
  if (isHome(frame) || sheetOf(frame)) return []
  const { over } = board
  const [view, wide] = [0, 1].map((i) => (spares[i] ??= spareView()))
  view.reaches = () => reachOf(draft, frame)
  const draw = () => {
    board.show(draft)
    view.draw(board, frame.file, { width: frame.width, height: frame.height, ...look })
    if (frame.width < was.width) wide.draw(board, was.file, { width: was.width, height: was.height, ...look })
  }
  draw()
  const names = new Set()
  for (let turn = 0; turn < TURNS && frame.width < was.width; turn++) {
    const ways = giveWay(draft, board, frame, view, wide)
    if (!ways.length) break
    for (const { name } of ways) if (name) names.add(name)
    draw()
  }
  const height = flow(view)
  view.reaches = null
  for (const one of spares) one.stop()
  board.show(over)
  if (height > frame.height) setHeight(draft, id, height)
  return [...names]
}

// showOwn gives a frame that a draft puts on the board for a component, by its id, the size that this has by itself. wider are
// widths to try where it has no room at that of the frame.
export function showOwn({ board, scheme, modes }, draft, id, wider = []) {
  const frame = draft.data.frames.find((one) => one.id === id)
  const { over } = board
  const view = (spares[0] ??= spareView())
  let size = null
  board.show(draft)
  for (const width of [frame.width, ...wider.filter((one) => one > frame.width)]) {
    view.draw(board, frame.file, { width, height: frame.height, ...shownIn(frame, { scheme, modes }) })
    size = ownSize({ ...frame, width }, view)
    if (!isFull(view.page && view.el(rootOf(view.page)?.key))) break
  }
  view.stop()
  board.show(over)
  if (size) draft.set(id, size)
}

// sizeParts measures the components of a design system that has given them no frames yet, for those that show them to be as
// large as they are by themselves: all of them, or with changed those whose files, or a sheet, say something else now.
const ONCE = 60 // components: past these a page would be slow to open, and they get the size of any
export function sizeParts({ scheme, modes }, board, changed = null) {
  if (!board.isBare) return
  const isSame = ({ file }) => changed && board.sizes.has(file) && !changed.has(file) && ![...changed].some((path) => path.endsWith('.css'))
  const list = board.frames.filter((frame) => !isSame(frame)).slice(0, ONCE)
  if (!list.length) return
  const sizes = new Map(board.sizes)
  const view = (spares[0] ??= spareView())
  for (const frame of list) {
    const node = rootOf(board.page(frame.file))
    if (!node) continue
    let size = null
    for (const width of [aloneIn(board, node), ...WIDER]) {
      if (size && width <= size.width) continue
      view.draw(board, frame.file, { width, height: frame.height, scheme, modes })
      size = ownSize({ ...frame, width }, view)
      if (!isFull(view.page && view.el(rootOf(view.page)?.key))) break
    }
    if (size) sizes.set(frame.file, size)
  }
  view.stop()
  board.sizes = sizes
}

// partOf is the component that a frame shows the page of, as what a change of it starts from; null for a frame of a page.
export function partOf({ board, canvas }, frame) {
  const page = isHome(frame) ? board.page(frame.file) : null
  const root = page && rootOf(page)
  const view = root ? canvas.viewOf(frame.id) : null
  return view?.box(root.key) ? hold(view, root.key) : null
}

const SIDES = [['x', 'width'], ['y', 'height']]

// sizer gives a frame another box, or a part of one, in a draft. Where it is as long as its component, the component gets the
// size and the frame follows; one that takes the width of what it stands in takes that of the frame.
export function sizer(studio, frame) {
  const held = partOf(studio, frame)
  const sides = held && sidesIn(studio, frame)
  const goes = SIDES.filter(([axis, side]) => held && sides[side] === 'as' && sizing(held, axis).mode !== 'fill')
  return (draft, box) => {
    const own = { ...box }
    for (const [axis, side] of goes) {
      if (own[side] !== undefined && Math.abs(own[side] - frame[side]) >= 0.5) setSizing(draft, held, axis, 'fixed', Math.max(1, own[side] - frame[side] + held.box[side]), studio.entry(held.rules))
      delete own[side]
    }
    draft.set(frame.id, own)
  }
}
