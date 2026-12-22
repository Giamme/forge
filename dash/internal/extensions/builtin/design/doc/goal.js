// goal.js: what Start a run is given of a board: its frames in their order, its tokens, components and open
// notes, by their files. The person reads it there, changes it and sends it.
import { FOLDER } from './board.js'
import { componentsOf } from './components.js'
import { linksOf } from './edit.js'
import { notesOf } from './notes.js'

const MOST = 9000

export function goalOf(board, frames = board.frames) {
  const at = `${FOLDER}/${board.name}`
  const mine = frames.filter((frame) => frame.file.startsWith('frames/'))
  const all = mine.length === board.frames.filter((frame) => frame.file.startsWith('frames/')).length
  const lines = [all ? `Build the screens of the design board "${board.title}" (${at}).` : `Build ${mine.length === 1 ? 'a screen' : `${mine.length} screens`} of the design board "${board.title}" (${at}).`]
  if (board.data.about) lines.push('', String(board.data.about))
  lines.push('', `Its frames are the reference, an HTML page each in ${at}/frames, in the order of the flow:`)
  for (const frame of mine) lines.push(`- ${frame.title || frame.id}: ${at}/${frame.file} (${frame.width} × ${frame.height})${frame.note ? `, ${frame.note}` : ''}`)
  const flow = mine.some((frame) => board.page(frame.file) && linksOf(board.page(frame.file)).length)
  if (flow) lines.push('', 'The links between the pages are the flow: each leads where it should in the product.')
  if (board.tokensPath) lines.push('', `The design tokens are in ${at}/${board.tokensPath}: use the same values.`)
  const components = componentsOf(board)
  if (components.length) lines.push('', `What comes back on more than one screen is in ${at}/components: ${components.map((one) => one.name).join(', ')}. Build each once.`)
  const open = notesOf(board).filter((note) => !note.done && mine.some((frame) => frame.id === note.frame))
  if (open.length) {
    lines.push('', 'Notes still open on the board (comments.json):')
    for (const note of open) lines.push(`- On ${board.frame(note.frame).title || note.frame}: ${note.text.replace(/\s+/g, ' ').slice(0, 300)}`)
  }
  lines.push('', 'Match the frames: their layout, words and states. They are pictures of the product, not code to copy.')
  const goal = lines.join('\n')
  return goal.length > MOST ? `${goal.slice(0, MOST - 1)}…` : goal
}
