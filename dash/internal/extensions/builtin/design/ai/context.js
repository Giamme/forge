// context.js: what goes with each message that a person writes to the Designer while a board is open: the board in brief
// (brief.js), and what they have picked, or marked and asked about (view/ask.js). The app takes 8 things, 8,000 characters and 4
// pictures at most, and sends them all with every message: it does not say which one begins a chat.
import { SYSTEM } from '../doc/board.js'
import { nameOf, outerOf, refOf } from '../doc/edit.js'
import { framesIn } from '../doc/leaves.js'
import { briefOf, MOST } from './brief.js'

const FEW = 3 // things picked that are told one by one; more of them come as one
const MANY = 40 // of those, how many are named: a message has only so much room
export const ROOM = 5000 // characters that are left for what is picked or asked about

const briefs = new WeakMap() // a board -> {turns, isHeld, text}
function briefly(board, isHeld) {
  const had = briefs.get(board)
  if (had?.turns === board.turns && had.isHeld === isHeld) return had.text
  let text
  try {
    text = briefOf(board, { isHeld })
  } catch {
    text = `The board ${board.name} (${board.place}) is open in Design.` // a file of it does not read: the message goes all the same
  }
  briefs.set(board, { turns: board.turns, isHeld, text })
  return text
}

// contextOf lists it for a page that has a board open. asked are the marks that go along, as items, in place of what is picked,
// look is what the project has that the board does not use yet, in words, moved which screens' code has changed since, and
// page is what a page that lies over the canvas shows, as that of a design system does, {title, icon, text}.
export function contextOf(studio, { isHeld = false, asked = null, look = '', page = null, moved = '' } = {}) {
  const { board, past = null } = studio
  if (!board) return []
  // An earlier version can only be looked at: the tools go on with the board as it is.
  const seen = past ? `The user looks at an earlier version of it in Design, “${past.version.title}”: the tools change the board as it is now.` : 'It is open in Design, before the user.'
  const text = [briefly(board, isHeld).slice(0, MOST), look, moved, `${seen}${board.isSystem ? ` The tools call it ${SYSTEM}.` : ''}`]
  return [{ id: 'board', title: board.title, icon: 'pen-tool', text: text.filter(Boolean).join('\n') }, ...(page ? [{ id: 'page', ...page }] : []), ...(asked ?? pickedOf(studio))]
}

function pickedOf({ board, items, frames, standing = frames, sections = [] }) {
  const picked = [
    ...sections.map((one) => ({ id: `section ${one.id}`, title: one.title, icon: 'square-dashed', ref: `the section ${one.title}`, text: `It has the frames ${framesIn(board, one).map(({ id }) => id).join(', ') || 'none yet'}.` })),
    ...standing.map((frame) => ({ id: frame.id, title: frame.title || frame.id, icon: 'frame', ref: `the frame ${frame.id}`, text: `${frame.file}, ${frame.width} × ${frame.height}.` })),
    ...items.map(({ frame, page, node, key }) => ({ id: `${frame.id} ${key}`.slice(0, 120), title: nameOf(page, node), icon: 'square-mouse-pointer', ref: `${refOf(page, node)} in the frame ${frame.id} (${frame.file})`, node, page })),
  ]
  const saysOf = ({ node, page, text }) => text ?? outerOf(page, node).slice(0, 900)
  if (picked.length <= FEW) return picked.map((one) => ({ id: one.id, title: one.title, icon: one.icon, text: `Picked: ${one.ref}:\n${saysOf(one)}` }))
  const [first] = picked
  const names = new Set(picked.map(({ title }) => title))
  const list = picked.slice(0, MANY).map(({ ref }) => `- ${ref.slice(0, 100)}`).join('\n')
  const head = `Picked, ${picked.length} things${picked.length > MANY ? `, of which these are ${MANY}` : ''}:`
  return [{ id: 'picked', title: names.size === 1 ? `${picked.length} × ${first.title}` : `${picked.length} things`, icon: first.icon, text: `${head}\n${list}\nThe first of them:\n${saysOf(first)}`.slice(0, ROOM) }]
}
