// adding.js: where a new thing goes: one from the assets, a picture, or what was copied (gestures.js says what a thing is).
import { flowOf, isFree } from '../doc/box.js'
import { addFrame, isLocked } from '../doc/edit.js'
import { elements, takes, value } from '../doc/markup.js'
import { addAt, FRAME, letGo, placeAt, put, write } from './gestures.js'

// spotOf is where a new frame stands: in the middle of what a person sees. Where others are in the way it says nothing,
// and the frame goes beside them (addFrame).
export function spotOf({ canvas, board }, { width, height }) {
  const seen = canvas.stage.seen()
  const at = { x: Math.round(seen.x + (seen.width - width) / 2), y: Math.round(seen.y + (seen.height - height) / 2) }
  const over = board.frames.some((frame) => frame.x < at.x + width && frame.x + frame.width > at.x && frame.y < at.y + height && frame.y + frame.height > at.y)
  return over ? {} : at
}

function newFrameOf(studio, thing, title) {
  const at = spotOf(studio, FRAME)
  return studio.act(
    title,
    (draft) => {
      const id = addFrame(draft, { title: `Frame ${studio.board.frames.length + 1}`, ...at, ...FRAME })
      const { file } = draft.data.frames.find((frame) => frame.id === id)
      return write(draft, file, null, Infinity, thing).map((key) => ({ frame: id, key }))
    },
    { pick: (made) => made },
  )
}

// holds says that a box of a page has room for one more among those it holds.
const holds = (page, node) => takes(page.text, node) && elements(node).length > 0

// middleOf is the box that the things of a page stand in: its <main>, or the only one there is. Else it is the page.
function middleOf(page) {
  const all = elements(page.body)
  const mains = all.filter((node) => node.tag === 'main')
  const box = mains.length === 1 ? mains[0] : all.length === 1 ? all[0] : null
  return box && holds(page, box) && !isLocked(box) && value(box, 'data-component') === null ? box : page.body
}

// target is where a new thing goes: into the box that is picked when it holds others, after a thing that does
// not, or at the end of what the frame's page holds.
export function target(studio) {
  const { one, frames } = studio
  const frame = one?.frame ?? frames[0] ?? (studio.board.frames.length === 1 ? studio.board.frames[0] : null)
  const page = frame && studio.board.page(frame.file)
  if (!page) return null
  const at = (parent, index) => ({ frame, file: frame.file, parent: parent.key, index })
  if (!one) return at(middleOf(page), Infinity)
  if (holds(page, one.node)) return at(one.node, Infinity)
  return at(one.node.parent, elements(one.node.parent).indexOf(one.node) + 1)
}

// add puts a new thing (gestures.js) where the next one goes, or where the pointer is; on a page that lays
// nothing out, near its top left corner.
export function add(studio, thing, { title = `Add ${thing.title.toLowerCase()}`, event = null } = {}) {
  const { canvas, board } = studio
  const spot = event && placeAt(canvas, event)
  const place = spot ?? target(studio)
  if (place && thing.fits && !thing.fits(place.file)) throw new Error('A component cannot stand in itself')
  if (spot) return letGo(canvas, spot, { to: canvas.stage.world(event) }, thing, title)
  if (!place) return newFrameOf(studio, thing, title)
  const { frame, file, parent } = place
  const view = canvas.viewOf(frame.id)
  if (!studio.one && flowOf(view, parent).kind === 'block' && elements(board.page(file).body).every((node) => isFree(view, node.key))) {
    const p = { x: frame.x + 24, y: frame.y + 24 }
    return put(canvas, { frame, p }, thing, p, title)
  }
  return addAt(studio, place, thing, title)
}

