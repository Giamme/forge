// adding.js: where a new thing goes: one from the assets, a picture, or what was copied (gestures.js says what a thing is).
import { flowOf, hold, isFree, pinOf, settle } from '../doc/box.js'
import { addFrame, isLocked, removeAll } from '../doc/edit.js'
import { ownOf } from '../doc/lean.js'
import { elements, takes, value } from '../doc/markup.js'
import { takePlace } from '../doc/place.js'
import { addAt, FRAME, letGo, placeAt, put, write } from './gestures.js'
import { holderOf, isFilledIn, slotAt } from './slots.js'
import { keepSizes } from './stand.js'
import { tops } from './studio.js'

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

// target is where a new thing goes: into the box that is picked when it holds others, or the slot of a copy, after a thing that
// does not, or at the end of what the frame's page holds.
export function target(studio) {
  const { one, frames } = studio
  const frame = one?.frame ?? frames[0] ?? (studio.board.frames.length === 1 ? studio.board.frames[0] : null)
  const page = frame && studio.board.page(frame.file)
  if (!page) return null
  const at = (parent, index) => ({ frame, file: frame.file, parent: parent.key, index })
  if (!one) return at(middleOf(page), Infinity)
  // Onto a copy with slots it goes into one.
  const copy = holderOf(one.node)
  const slot = isFilledIn(one.node) ? one.node : copy && one.view?.page && slotAt(one.view, copy)?.node
  if (slot) return { ...at(slot, Infinity), fills: true }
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

// over puts a new thing in the place of each of some others: among the same neighbours, or free, on the side that held that
// one, and as large as it was where it comes from.
export function over(studio, items, { dress, ...thing }, title) {
  const olds = tops(items).map((item) => ({ key: item.key, old: studio.hold(item) }))
  if (!olds.length) return undefined
  const [{ frame, file }] = items
  return studio.throughout(() => {
    const draft = studio.board.draft()
    const drawn = () => (studio.show(draft), studio.canvas.viewOf(frame.id))
    dress?.(draft, file)
    const made = olds.flatMap(({ key, old }) => {
      const node = draft.page(file).node(key)
      const keys = write(draft, file, node.parent.key, elements(node.parent).indexOf(node), thing)
      removeAll(draft, file, [key])
      return keys.map((one, i) => ({ key: one, old, size: thing.sizes?.[i], from: thing.sizes?.[0] }))
    })
    const before = drawn()
    for (const { key, old } of made) takePlace(draft, hold(before, key), old)
    const free = made.filter(({ old }) => old.free && old.box)
    if (free.length) {
      const view = drawn()
      const wide = ({ key, old }, axis, size) => (pinOf(old, axis) === 'both' ? { [size]: ownOf(view, key)[size] } : null)
      keepSizes(studio, draft, frame, free.filter(({ size }) => size).map((one) => ({ ...hold(before, one.key), box: { ...one.size, ...wide(one, 'x', 'width'), ...wide(one, 'y', 'height') } })))
      const now = drawn()
      for (const one of free) {
        const box = ownOf(now, one.key)
        settle(draft, now, one.key, { x: standsAt(one, 'x', 'width', box), y: standsAt(one, 'y', 'height', box) }, { whole: true })
      }
    }
    return studio.commit(draft, title, { picks: made.map(({ key }) => ({ frame: frame.id, key })) })
  })
}

// standsAt is where one that takes the place of another begins along an axis: by the side, or the middle, that held that one.
// Of several each stands where it did beside the first.
function standsAt({ old, size, from }, axis, long, box) {
  const room = old.box[long] - box[long]
  const beside = size && from ? size[axis] - from[axis] : 0
  return old.box[axis] + beside + { near: 0, both: 0, far: room, middle: room / 2 }[pinOf(old, axis)]
}
