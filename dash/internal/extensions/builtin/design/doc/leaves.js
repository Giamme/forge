// leaves.js: the pages of a board, each a canvas of its own, and the sections on them, in board.json: {pages: [{id, title}],
// sections: [{id, title, x, y, width, height, page}]}. A frame and a section say on which page they are, and what says none, or
// one that is not there, is on the first. A board that names no pages is one page. What stands in a section is not written down:
// a frame is in one when its middle is.
import { inside as holds, middle, touch, union } from '../~kit/snap.js'
import { slug, unique } from './board.js'
import * as json from './json.js'

const FIRST = 'Page 1' // what the page is called that a board has been until it gets a second one
const MOST = 80 // characters of a title
export const ROOM = 80 // px around the frames that a section is put round
export const LEAST = 16 // px: a side of a section

const called = (title, instead) => String(title ?? '').trim().slice(0, MOST) || instead
const list = (all) => (Array.isArray(all) ? all : [])

// pagesOf are the pages of a board, or of a draft of one: none where it does not name any.
export const pagesOf = ({ data }) => list(data.pages).filter((one) => typeof one?.id === 'string')

// pageOf is the page that a frame or a section is on, by its id: null on a board of one.
export function pageOf(from, { page } = {}) {
  const pages = pagesOf(from)
  return pages.find(({ id }) => id === page)?.id ?? pages[0]?.id ?? null
}

// sectionsOf are the sections of a board. on has the frames, or the sections, of a list that are on a page.
export const sectionsOf = ({ data }) => list(data.sections).filter((one) => typeof one?.id === 'string' && ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(one[key])))
export const on = (from, all, page) => (pagesOf(from).length ? all.filter((one) => pageOf(from, one) === page) : all)

// sectionOf is the section that a frame is in: of several the smallest, for one may stand in another. null for none.
export function sectionOf(from, frame) {
  const page = pageOf(from, frame)
  const around = sectionsOf(from).filter((one) => pageOf(from, one) === page && holds(one, middle(frame)))
  return around.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null
}

// framesIn are the frames that a section has in it, and sectionsIn the sections that lie whole in it.
export const framesIn = (from, section) => on(from, from.data.frames, pageOf(from, section)).filter((frame) => holds(section, middle(frame)))
export const sectionsIn = (from, section) =>
  on(from, sectionsOf(from), pageOf(from, section)).filter((one) => one.id !== section.id && holds(section, one) && holds(section, { x: one.x + one.width, y: one.y + one.height }))

// ---- changes, on a draft

const write = (draft, edits) => draft.edit('board.json', edits)
const text = (draft) => draft.text('board.json')
const at = (draft, name, id) => list(draft.data[name]).findIndex((one) => one?.id === id)
// more adds one to a list of board.json, which begins with the first.
function more(draft, name, one, index = Infinity) {
  draft.land()
  if (Array.isArray(draft.data[name])) write(draft, json.insert(text(draft), [name], index, one))
  else write(draft, json.set(text(draft), [name], [one]))
}
function without(draft, name, id) {
  const i = at(draft, name, id)
  if (i < 0) return
  write(draft, list(draft.data[name]).length === 1 ? json.remove(text(draft), [name]) : json.remove(text(draft), [name, i]))
}
const fresh = (draft, name, title, else_) => unique(slug(title, 56) || else_, (id) => at(draft, name, id) >= 0)

// addPage puts another page behind the others and answers its id. What a board of one page has is on the first from then on.
export function addPage(draft, title) {
  if (!pagesOf(draft).length) more(draft, 'pages', { id: fresh(draft, 'pages', FIRST), title: FIRST })
  const name = called(title, `Page ${pagesOf(draft).length + 1}`)
  const id = fresh(draft, 'pages', name, 'page')
  more(draft, 'pages', { id, title: name })
  return id
}

export const renamePage = (draft, id, title) => write(draft, json.set(text(draft), ['pages', at(draft, 'pages', id), 'title'], called(title, id)))

// orderPages puts the pages in another order. What names no page is on the first: it stays with the one that was that.
export function orderPages(draft, ids) {
  const pages = ids.map((id) => pagesOf(draft).find((one) => one.id === id)).filter(Boolean)
  settle(draft)
  write(draft, json.set(text(draft), ['pages'], pages))
}

// settle has all that says no page, or one that is not there, say the first by its name.
function settle(draft) {
  for (const name of ['frames', 'sections']) {
    list(draft.data[name]).forEach((one, i) => {
      if (one?.page !== pageOf(draft, one)) write(draft, json.set(text(draft), [name, i, 'page'], pageOf(draft, one)))
    })
  }
}

// dropPage takes a page away with all that is on it. The last one stays.
export function dropPage(draft, id) {
  if (pagesOf(draft).length < 2) throw new Error('A board has one page at least')
  settle(draft)
  for (const frame of draft.data.frames.filter((one) => one.page === id)) draft.dropFrame(frame.id)
  for (const section of sectionsOf(draft).filter((one) => one.page === id)) without(draft, 'sections', section.id)
  without(draft, 'pages', id)
}

// toPage moves frames, and sections with the frames in them, to another page, where they stand to each other as they did: at
// their place if that is free, else right of what is there.
export function toPage(draft, page, { frames = [], sections = [] }) {
  const areas = [...new Set(sections.flatMap((id) => within(draft, id)))]
  const ids = [...new Set([...frames, ...areas.flatMap((id) => framesIn(draft, section(draft, id)).map((one) => one.id))])]
  const [allFrames, allSections] = [draft.data.frames, sectionsOf(draft)]
  const parts = [allFrames.filter(({ id }) => ids.includes(id)), allSections.filter(({ id }) => areas.includes(id))]
  const there = [...on(draft, allFrames, page).filter(({ id }) => !ids.includes(id)), ...on(draft, allSections, page).filter(({ id }) => !areas.includes(id))]
  const all = union(parts.flat())
  const isTaken = there.some((one) => touch(one, all))
  const by = isTaken ? { x: union(there).x + union(there).width + 2 * ROOM - all.x, y: union(there).y - all.y } : { x: 0, y: 0 }
  const to = ({ x, y }) => ({ x: Math.round(x + by.x), y: Math.round(y + by.y), page: page === pagesOf(draft)[0]?.id ? undefined : page })
  for (const one of parts[0]) draft.set(one.id, to(one))
  for (const one of parts[1]) setSection(draft, one.id, to(one))
}

// ---- sections

const section = (draft, id) => sectionsOf(draft).find((one) => one.id === id)
// within are a section and those that lie in it, by their ids.
const within = (from, id) => [id, ...sectionsIn(from, section(from, id)).map((one) => one.id)]

const whole = ({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), width: Math.max(LEAST, Math.round(width)), height: Math.max(LEAST, Math.round(height)) })

// addSection makes a section and answers its id. It is on the page that is drawn on, unless it says another.
export function addSection(draft, { title, page = draft.onto, note, ...box }) {
  const name = called(title, freeTitle(draft))
  const id = fresh(draft, 'sections', name, 'section')
  const other = page && page !== pagesOf(draft)[0]?.id && pagesOf(draft).some((one) => one.id === page)
  more(draft, 'sections', { id, title: name, ...whole(box), ...(other && { page }), ...(note && { note }) })
  return id
}
const freeTitle = (draft) => nextTitle(draft, 'Section', 1)
// nextTitle is a name for a section that no other has: "Checkout 2" beside "Checkout".
export function nextTitle(draft, title, from = 2) {
  const taken = new Set(sectionsOf(draft).map((one) => one.title))
  for (let n = from; ; n++) if (!taken.has(`${title} ${n}`)) return `${title.slice(0, MOST - 5)} ${n}`
}

export function setSection(draft, id, fields) {
  const said = 'width' in fields || 'height' in fields ? { ...fields, ...whole({ ...section(draft, id), ...fields }) } : fields
  for (const [key, value] of Object.entries(said)) write(draft, json.set(text(draft), ['sections', at(draft, 'sections', id), key], key === 'title' ? called(value, id) : value))
}

// roomAround is the box of a section round some frames, with room at their sides and for their names over them.
export function roomAround(frames) {
  const all = union(frames)
  return { x: all.x - ROOM, y: all.y - ROOM, width: all.width + 2 * ROOM, height: all.height + 2 * ROOM }
}

// moveSection moves a section by so much, with all that is in it.
export function moveSection(draft, id, { x, y }) {
  const areas = within(draft, id).map((one) => section(draft, one))
  const frames = framesIn(draft, section(draft, id))
  for (const one of areas) setSection(draft, one.id, { x: Math.round(one.x + x), y: Math.round(one.y + y) })
  for (const one of frames) draft.set(one.id, { x: Math.round(one.x + x), y: Math.round(one.y + y) })
}

// dropSection takes a section away: with what is in it, or only the line round that.
export function dropSection(draft, id, { inside = false } = {}) {
  if (!section(draft, id)) return
  const areas = inside ? within(draft, id) : [id]
  if (inside) for (const { id: frame } of framesIn(draft, section(draft, id))) draft.dropFrame(frame)
  for (const one of areas) without(draft, 'sections', one)
}
