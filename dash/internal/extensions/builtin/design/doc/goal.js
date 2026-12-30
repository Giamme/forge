// goal.js: a board in words: the goal of a run that builds it, what goes with a message that a frame or a board is
// attached to, and which board a text such as a run's goal names.
import { placeOf, SYSTEM } from './board.js'
import { componentsOf } from './components.js'
import { linksOf } from './edit.js'
import { notesOf } from './notes.js'

const MOST = 9000
const MESSAGE = 6000 // characters of a board that go with a message
const NAMED = /design[\\/]boards[\\/]([A-Za-z0-9](?:[\w-]|\.(?=\w))*)(?:[\\/]((?:frames|components)[\\/][\w./\\-]*?\.html))?/g

const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
const NAMES_SYSTEM = /design[\\/]system(?![\w-])/
const isScreen = (frame) => frame.file.startsWith('frames/')
const lineOf = (at, frame) => `${frame.title || frame.id}: ${at}/${frame.file} (${frame.width} × ${frame.height})${frame.note ? `, ${frame.note}` : ''}`

// rest are the lines on what the frames share, and what is still open on them.
function rest(board, frames) {
  const lines = []
  const flow = frames.some((frame) => board.page(frame.file) && linksOf(board.page(frame.file)).length)
  if (flow) lines.push('', 'The links between the pages are the flow: each leads where it should in the product.')
  if (board.tokenSheets.length) lines.push('', `The design tokens are in ${tokensAt(board)}: use the same values.`)
  const where = Map.groupBy(componentsOf(board), ({ file }) => placeOf(board.name, file.slice(0, file.lastIndexOf('/'))))
  if (where.size) lines.push('', `What comes back on more than one screen is in ${[...where].map(([folder, all]) => `${folder}: ${all.map((one) => one.name).join(', ')}`).join('; and in ')}. Build each once.`)
  const open = notesOf(board).filter((note) => !note.done && frames.some((frame) => frame.id === note.frame))
  if (open.length) {
    lines.push('', 'Notes still open on the board (comments.json):')
    for (const note of open) lines.push(`- On ${board.frame(note.frame).title || note.frame}: ${note.text.replace(/\s+/g, ' ').slice(0, 300)}`)
  }
  return lines
}

// tokensAt is where a board says its tokens: the design system's, and what it says otherwise itself.
const tokensAt = (board) => board.tokenSheets.map(({ path }) => placeOf(board.name, path)).join(', and over them in ')

// goalOf is what Start a run is given of a board, or of some of its frames: they in their order, the tokens,
// components and open notes, by their files. The person reads it there, changes it and sends it.
export function goalOf(board, frames = board.frames) {
  const at = board.place
  const mine = frames.filter(isScreen)
  const all = mine.length === board.frames.filter(isScreen).length
  const lines = [all ? `Build the screens of the design board "${board.title}" (${at})` : `Build ${mine.length === 1 ? 'a screen' : `${mine.length} screens`} of the design board "${board.title}" (${at})`]
  if (board.data.about) lines.push('', String(board.data.about))
  lines.push('', `Its frames are the reference, an HTML page each in ${at}/frames, in the order of the flow:`)
  lines.push(...mine.map((frame) => `- ${lineOf(at, frame)}`), ...rest(board, mine))
  lines.push('', 'Match the frames: their layout, words and states. They are pictures of the product, not code to copy.')
  return cut(lines.join('\n'), MOST)
}

// aboutBoard is what goes with a message that a whole board is attached to, beside its picture.
export function aboutBoard(board) {
  const at = board.place
  const mine = board.frames.filter(isScreen)
  const lines = [`The design board "${board.title}" (${at}).`]
  if (board.data.about) lines.push('', String(board.data.about))
  lines.push('', 'Its frames, an HTML page each, in the order of the flow:', ...mine.map((frame) => `- ${lineOf(at, frame)}`), ...rest(board, mine))
  return cut(lines.join('\n'), MESSAGE)
}

// aboutFrame is the same of one frame.
export function aboutFrame(board, frame) {
  const at = board.place
  const lines = [`A frame of the design board "${board.title}". ${lineOf(at, frame)}`]
  if (board.tokenSheets.length) lines.push(`The colours, type and spacing it uses are in ${tokensAt(board)}.`)
  return lines.join('\n')
}

// boardIn is the board a text names by its folder, with the files of its frames that the text names as well:
// {board, files}; null when it names none.
export function boardIn(text) {
  let board = null
  const files = new Set()
  for (const [, name, file] of String(text ?? '').matchAll(NAMED)) {
    board ??= name
    if (file && name === board) files.add(file.replaceAll('\\', '/'))
  }
  board ??= NAMES_SYSTEM.test(text ?? '') ? SYSTEM : null
  return board && { board, files: [...files] }
}
