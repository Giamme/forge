// framing.js: on the canvas the frame of a component goes with it, as a change is made and while it is on its way: its edges are
// those of the component. A frame that shows all of a page goes on to, as the page gets longer.
import { contentHeight, hold, setSizing, sizing } from '../doc/box.js'
import { setHeight } from '../doc/edit.js'
import { fitted, follows, freed, grows, isHome, longer, sidesOf } from '../doc/framing.js'
import { rootOf } from '../doc/home.js'
import { sheetOf } from '../doc/sizes.js'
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

// wholeAt is how high a frame of another size is to be to show all of the page of a frame.
let spare = null // where a page is drawn that no frame shows
export function wholeAt({ board, scheme }, frame, size) {
  if (isHome(frame) || sheetOf(size)) return size.height
  spare ??= spareView()
  spare.draw(board, frame.file, { ...size, scheme })
  const height = flow(spare)
  spare.stop()
  return Math.max(size.height, height)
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
