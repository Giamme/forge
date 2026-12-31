// goal.js: a board in words: the goal of a run that builds it, what goes with a message that a frame or a board is
// attached to, and which board a text such as a run's goal names.
import { placeOf, SYSTEM } from './board.js'
import { componentsOf } from './components.js'
import { contractOf } from './contract.js'
import { linksOf } from './edit.js'
import { codeOf, propsSay } from './incode.js'
import { value, walk } from './markup.js'
import { notesOf } from './notes.js'
import { originOf } from './project.js'
import { cameAs, sinceOf } from './since.js'
import { changedIn, movedOn, sourceOf } from './source.js'

const MOST = 9000
const MESSAGE = 6000 // characters of a board that go with a message
const NAMED = /design[\\/]boards[\\/]([A-Za-z0-9](?:[\w-]|\.(?=\w))*)(?:[\\/]((?:frames|components)[\\/][\w./\\-]*?\.html))?/g

const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
const NAMES_SYSTEM = /design[\\/]system(?![\w-])/
const isScreen = (frame) => frame.file.startsWith('frames/')
const lineOf = (at, frame) => `${frame.title || frame.id}: ${at}/${frame.file} (${frame.width} × ${frame.height})${frame.note ? `, ${frame.note}` : ''}`

// cameFrom is where a frame was taken from in the app (source.js); null for one that was drawn here.
function cameFrom(board, { id }) {
  const source = sourceOf(board, id)
  const route = source?.route || source?.url || null
  return route || source?.files.length ? { ...source, route } : null
}
const FILES = 8 // of a screen that are named
const madeBy = ({ files, export: name }) => `${files.slice(0, FILES).map((file, i) => (name && !i ? `${file} (${name})` : file)).join(', ')}${files.length > FILES ? ` and ${files.length - FILES} more (source of the frame in board.json)` : ''}`
const whereIs = ({ route, state }) => `${route ?? 'a part of a screen'}${state ? `, when it is ${state}` : ''}`

// usedOn are the components whose copies stand on some frames, by their names.
function usedOn(board, frames) {
  const names = new Set()
  for (const { file } of frames) for (const node of board.page(file) ? walk(board.page(file).root) : []) if (node.type === 'element' && value(node, 'data-component')) names.add(value(node, 'data-component'))
  return componentsOf(board).filter(({ name }) => names.has(name))
}

// inApp are the lines on the frames that the app has already: which files make each, and what became of it on the board since. told
// says that by the page's file (goalFor), and room how much of it there is place for.
function inApp(board, frames, told, room) {
  const known = Map.groupBy(frames.filter((frame) => cameFrom(board, frame)), ({ file }) => file)
  if (!known.size) return []
  const lines = ['', 'The app has these already. Change the files that make them; do not build them a second time:']
  for (const [file, same] of known) {
    const source = cameFrom(board, same.find((frame) => cameFrom(board, frame).files.length) ?? same[0])
    lines.push(`- ${[...new Set(same.map((frame) => frame.title || frame.id))].join(' and ')}: ${whereIs(source)}${source.files.length ? `, made by ${madeBy(source)}` : '. Look for the files that make it'}`)
    const { says, path, moved } = told?.get(file) ?? {}
    if (moved?.length) lines.push(`  Its code moved on since it was drawn from it: ${madeBy({ files: moved })}. What that brought stays, unless the board shows otherwise on purpose.`)
    if (!says) continue
    if (!says.length) lines.push('  It is on the board as it was in the app.')
    else {
      const some = says.slice(0, room.lines).map((line) => cut(line, room.long))
      if (some.length) lines.push('  What the board has otherwise than the app had:', ...some.map((line) => `  - ${line}`))
      if (says.length > some.length) lines.push(`  ${some.length ? `And ${says.length - some.length} more` : `${says.length} things are another`}: compare the page with ${placeOf(board.name, path)}, which is how it came.`)
    }
  }
  return lines
}

// inCode are the lines on the components that the project's code has: how each is brought in, and what it takes.
function inCode(board, components, room) {
  const lines = components.flatMap(({ name }) => {
    const code = codeOf(board, name)
    if (!code) return []
    const { source, about, status, instead } = contractOf(board, name)
    const props = room.props ? propsSay(board, name) : []
    const takes = props.length ? ` It takes ${props.join(', ')}.` : ''
    const old = status === 'outdated' ? ` It is outdated${instead ? `: use ${instead}` : ''}.` : ''
    return [`- ${name}: \`${code.line}\`${source.file && !code.from.includes(source.file) ? ` (${source.file})` : ''}.${room.props && about ? ` ${cut(about.replace(/\s+/g, ' ').replace(/\.?$/, '.'), 160)}` : ''}${takes}${old}`]
  })
  return lines.length ? ['', 'These components are in the code already. Use them, and do not draw them again:', ...lines] : []
}

// rest are the lines on what the frames share, and what is still open on them. origin are the files that the project keeps its
// tokens in, and built says that the components in the code are told of already.
function rest(board, frames, { origin = [], built = false } = {}) {
  const lines = []
  const flow = frames.some((frame) => board.page(frame.file) && linksOf(board.page(frame.file)).length)
  if (flow) lines.push('', 'The links between the pages are the flow: each leads where it should in the product.')
  if (board.tokenSheets.length) lines.push('', `The design tokens are in ${tokensAt(board)}: use the same values.${origin.length ? ` The project keeps them in ${origin.join(', ')}: change one there, and name none twice.` : ''}`)
  const where = Map.groupBy(componentsOf(board).filter(({ name }) => !built || !codeOf(board, name)), ({ file }) => placeOf(board.name, file.slice(0, file.lastIndexOf('/'))))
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

// How much is said of each thing, from all to the least: what there is no place for, the board's files say.
const ROOMS = [
  { lines: 12, long: 220, props: true },
  { lines: 6, long: 160, props: true },
  { lines: 3, long: 120, props: false },
  { lines: 0, long: 0, props: false },
]

// goalOf is what Start a run is given of a board, or of some of its frames: they in their order, the code that they and their
// components have already, the tokens, and the open notes, by their files. The person reads it there, changes it and sends it. What
// has to be read for it is in told and origin: goalFor has them.
export function goalOf(board, frames = board.frames, { told = null, origin = [] } = {}) {
  const at = board.place
  const mine = frames.filter(isScreen)
  const all = mine.length === board.frames.filter(isScreen).length
  const some = mine.length === 1 ? 'a screen' : `${mine.length} screens`
  const isInApp = mine.length > 0 && mine.every((frame) => cameFrom(board, frame))
  const first = isInApp ? `Change ${all ? 'the screens' : some} of the app to what the design board "${board.title}" (${at}) shows` : all ? `Build the screens of the design board "${board.title}" (${at})` : `Build ${some} of the design board "${board.title}" (${at})`
  const text = (room) => {
    const lines = [first]
    if (board.data.about) lines.push('', String(board.data.about))
    lines.push('', `Its frames are the reference, an HTML page each in ${at}/frames, in the order of the flow:`)
    lines.push(...mine.map((frame) => `- ${lineOf(at, frame)}`), ...inApp(board, mine, told, room), ...inCode(board, usedOn(board, mine), room), ...rest(board, mine, { origin, built: true }))
    lines.push('', 'Match the frames: their layout, words and states. They are pictures of the product, not code to copy.')
    return lines.join('\n')
  }
  return cut(ROOMS.reduce((said, room) => (said !== null && said.length <= MOST ? said : text(room)), null), MOST)
}

// goalFor is that goal with what has to be read first: what became of each page since it was taken from the app, and in which files
// the project keeps the tokens that the board has from it.
export async function goalFor(board, frames = board.frames) {
  const told = new Map()
  const known = frames.filter((frame) => isScreen(frame) && cameFrom(board, frame))
  // Without git, or with no leave to ask it, nobody can say what moved on.
  const moved = known.length ? await movedOn(board, changedIn(board.bridge)).catch(() => new Map()) : new Map()
  for (const { file, id } of known) {
    if (told.has(file)) continue
    const was = await cameAs(board, file, id)
    const files = [...new Set(known.filter((frame) => frame.file === file).flatMap((frame) => moved.get(frame.id) ?? []))]
    told.set(file, { ...(was && { says: sinceOf(board, file, was), path: was.path }), moved: files })
  }
  const taken = await Promise.all([board.name, ...(board.system ? [SYSTEM] : [])].map((name) => originOf(board.bridge, name).catch(() => null)))
  const origin = [...new Set(taken.flatMap((one) => one?.files ?? []))]
  return goalOf(board, frames, { told, origin })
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
  const source = cameFrom(board, frame)
  if (source) lines.push(`The app has it already: ${whereIs(source)}${source.files.length ? `, made by ${madeBy(source)}` : ''}.`)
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
