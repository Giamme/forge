// notes.js: the notes pinned on a board's frames, in comments.json: {id, frame, x, y, text, by, name, at, done,
// answer, replies}. A person pins one, an AI answers it and marks it done; either may reply. name is what who wrote it is
// called, where that is known: the file goes with the code to everyone who works on it.
import * as json from './json.js'

const FILE = 'comments.json'
const EMPTY = `${JSON.stringify({ forge_design_comments: 1, comments: [] }, null, 2)}\n`

export function notesOf(board) {
  try {
    const { comments } = JSON.parse(board.text(FILE) ?? EMPTY)
    return Array.isArray(comments) ? comments.filter((c) => typeof c?.id === 'string' && typeof c.frame === 'string') : []
  } catch {
    return []
  }
}

// ready makes the file when there is none, or it does not read.
function ready(draft) {
  try {
    if (Array.isArray(JSON.parse(draft.text(FILE)).comments)) return
  } catch {
    // written anew below
  }
  draft.write(FILE, EMPTY)
}

export function pin(draft, note) {
  ready(draft)
  const now = { id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, by: 'person', at: new Date().toISOString(), ...note }
  const { id, frame, x, y, text, ...rest } = now
  draft.edit(FILE, json.insert(draft.text(FILE), ['comments'], Infinity, { id, frame, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), text, ...rest }))
  return id
}

const place = (draft, id) => JSON.parse(draft.text(FILE)).comments.findIndex((c) => c.id === id)

// update sets fields of a note; undefined takes one away.
export function update(draft, id, fields) {
  for (const [key, value] of Object.entries(fields)) draft.edit(FILE, json.set(draft.text(FILE), ['comments', place(draft, id), key], value))
}

export function reply(draft, id, { by, name, text }) {
  const i = place(draft, id)
  const note = JSON.parse(draft.text(FILE)).comments[i]
  const said = { by, ...(name && { name }), text, at: new Date().toISOString() }
  if (Array.isArray(note.replies)) draft.edit(FILE, json.insert(draft.text(FILE), ['comments', i, 'replies'], Infinity, said))
  else update(draft, id, { replies: [said] })
}

export function drop(draft, id) {
  draft.edit(FILE, json.remove(draft.text(FILE), ['comments', place(draft, id)]))
}
