// brief.js: a board in a few words, for a chat to begin with: its frames, its components, its tokens, and what it is held to. It
// goes with what a person writes (main.js), so the AI need not look any of it up first. It has a firm limit: what is used most
// comes first, and what has no room is counted.
import { isOutdated, contractOf } from '../doc/contract.js'
import { componentsOf, copiesOf, nameIn } from '../doc/components.js'
import { framesIn, sectionsOf } from '../doc/leaves.js'
import { notesOf } from '../doc/notes.js'
import { tokensOf, usesOf } from '../doc/tokens.js'
import { flowOf } from './flow.js'
import { variantsSay } from './variants.js'

export const MOST = 2500 // characters of a brief
const clip = (text, most) => {
  const plain = String(text).replace(/\s+/g, ' ').trim()
  return plain.length > most ? `${plain.slice(0, most - 1).trimEnd()}…` : plain
}

// listed puts as many of some things into a line as it has room for, and says how many are left.
function listed(head, things, room, { join = ', ' } = {}) {
  if (!things.length) return ''
  let text = head
  let n = 0
  for (const thing of things) {
    if (n && text.length + join.length + thing.length > room - 12) break
    text += `${n ? join : ''}${n ? thing : clip(thing, room - head.length - 12)}`
    n++
  }
  return n < things.length ? `${text}${join}${things.length - n} more` : text
}

const framesSay = (board) => {
  const { leads, start } = flowOf(board)
  return board.frames.filter(({ file }) => !nameIn(file)).map((frame) => {
    const title = frame.title && frame.title.toLowerCase() !== frame.id ? ` "${clip(frame.title, 40)}"` : ''
    const to = leads.get(frame.id) ?? []
    return `${frame.id}${title} ${frame.width}×${frame.height}${frame.id === start && board.frames.length > 1 ? ', start' : ''}${to.length ? ` → ${to.slice(0, 4).join(', ')}` : ''}`
  })
}

function partsSay(board) {
  const all = componentsOf(board).map((one) => ({ ...one, n: copiesOf(board, one.name).length }))
  return all.sort((a, b) => isOutdated(board, a.name) - isOutdated(board, b.name) || b.n - a.n).map(({ name, n, system }) => {
    const { about, status, instead } = contractOf(board, name)
    const variants = variantsSay(board, name)
    const more = [n ? `${n}×` : '', system && !board.isSystem ? 'system' : '', variants, status === 'outdated' ? `outdated${instead ? `, use ${instead}` : ''}` : status === 'draft' ? 'draft' : ''].filter(Boolean)
    return `${name}${more.length ? ` (${more.join('; ')})` : ''}${about ? `: ${clip(about, 90)}` : ''}`
  })
}

const KINDS = [['color', 'Colours'], ['type', 'Text styles'], ['font', 'Typefaces'], ['size', 'Text sizes'], ['weight', 'Weights'], ['line', 'Line heights'], ['space', 'Spacing'], ['radius', 'Corners'], ['shadow', 'Shadows'], ['gradient', 'Gradients'], ['border', 'Lines']]

// tokensBrief tells tokens by their kinds, those that are used most first, in so many characters. only are names, null for all.
export function tokensBrief(board, only = null, room = 1500) {
  const { list: all, groups = [] } = tokensOf(board)
  const list = only ? all.filter(({ name }) => only.includes(name)) : all
  const uses = usesOf(board)
  const lines = groups.length ? [listed('Modes: ', groups.map(({ id, names }) => `${id} (${names.map(({ name }) => name).join(', ')})`), 160)] : []
  const kinds = KINDS.map(([kind, title]) => [title, list.filter((token) => token.kind === kind && !token.outdated).sort((a, b) => (uses.get(b.name) ?? 0) - (uses.get(a.name) ?? 0))]).filter(([, all]) => all.length)
  let left = room - (lines[0]?.length ?? 0)
  kinds.forEach(([title, all], i) => {
    // Each kind has its share of what is left, colours twice as much.
    const share = Math.floor((left * (title === 'Colours' ? 2 : 1)) / (kinds.length - i + (title === 'Colours' ? 1 : 0)))
    if (share < title.length + 24) return
    const line = listed(`${title}: `, all.map(({ name, value, dark }) => `${name} ${clip(value, 44)}${dark ? ` / ${clip(dark, 24)}` : ''}`), share, { join: '; ' })
    lines.push(line)
    left -= line.length + 1
  })
  return lines
}

// briefOf is that. isHeld says that the board is held to its design system alone, and more are lines about what else is before the
// person.
export function briefOf(board, { isHeld = false, most = MOST } = {}) {
  const { data } = board
  const open = notesOf(board).filter((note) => !note.done).length
  const pages = Array.isArray(data.pages) && data.pages.length > 1 ? data.pages.map(({ id, title }) => title || id) : []
  const sections = sectionsOf(board).map((one) => `${one.title} (${framesIn(board, one).slice(0, 6).map(({ id }) => id).join(', ') || 'empty'})`)
  const head = [
    `${board.isSystem ? 'The project’s design system' : `The board ${board.name}, "${clip(board.title, 60)}"`} (${board.place})${data.about ? `: ${clip(data.about, 260)}` : ''}`,
    board.isSystem ? 'What changes here changes on every board that uses it.' : board.system ? 'It uses the project’s design system (design/system): a change of a token or component from there holds on every board.' : '',
    isHeld ? 'Our system only is on: every colour, size and typeface comes from a token, and what a component does is a copy of it.' : '',
    listed('Pages: ', pages, 160),
    listed('Sections: ', sections, 260),
    open ? `${open === 1 ? 'One open note' : `${open} open notes`}: read with of "notes".` : '',
  ].filter(Boolean)
  const foot = 'This is the board as it is now: no need to read it as a whole first. Dark values stand behind a slash.'
  let room = most - [...head, foot].join('\n').length - 4
  const frames = framesSay(board)
  const parts = partsSay(board)
  const framesLine = frames.length ? listed(`Frames (${frames.length}): `, frames, Math.floor(room * (parts.length ? 0.32 : 0.45)), { join: '; ' }) : 'No frames yet.'
  room -= framesLine.length + 1
  const partsLine = parts.length ? listed(`Components (${parts.length}): `, parts, Math.floor(room * 0.45), { join: '; ' }) : ''
  room -= partsLine.length + 1
  const tokens = tokensBrief(board, null, room)
  return [...head, framesLine, partsLine, ...(tokens.length ? tokens : ['No tokens yet: set_tokens makes them.']), foot].filter(Boolean).join('\n')
}
