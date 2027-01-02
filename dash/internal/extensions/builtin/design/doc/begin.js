// begin.js: a new board, a copy of one, and one that goes. A page of the extension and the AI's tools do it
// through here.
import { inCss, leads } from './addresses.js'
import { at, Board, Draft, FOLDER, SHARED, slug, SYSTEM, unique } from './board.js'
import { addFrame, within } from './edit.js'
import { forget } from './project.js'
import { addPoint, addSample, lower, SAMPLE } from './starters.js'
import { stepsKey } from './steps.js'

// starter is a sheet that a board starts with, also one that `forge dash board new` makes.
const here = import.meta.url
const starter = async (name) => (await fetch(new URL(`../starter/${name}`, here))).text()
// sheets are those of a board, tokens and components, and own is what the tokens of one that uses the design system say.
export async function sheets() {
  const [tokens, components, own] = await Promise.all(['tokens.css', 'components.css', 'own.css'].map(starter))
  return { tokens, components, own }
}

// systemIn are the sheets of the project's design system, as a board names them; none where it has no such.
export async function systemIn({ files }) {
  try {
    const paths = (await files.list({ folder: SYSTEM })).entries.map(({ path }) => path)
    return paths.includes('board.json') ? paths.filter((path) => /^(tokens|components)\.css$/.test(path)).map((path) => SHARED + path) : []
  } catch (error) {
    if (error.kind === 'unavailable') return []
    throw error
  }
}

// freeName is a folder for a board of that name that no other has. One that had it before left its steps behind, and where it had its
// tokens from.
async function freeName(bridge, title) {
  let entries = []
  try {
    entries = (await bridge.files.list({ folder: FOLDER })).entries
  } catch (error) {
    if (error.kind !== 'unavailable') throw error
  }
  const name = unique(slug(title) || 'board', (one) => entries.some((entry) => entry.path.toLowerCase() === one))
  await bridge.store.remove(stepsKey(name))
  await forget(bridge, name)
  return name
}

const TOKENS = 'tokens.css'

// looksOf is what a new board takes from another one to look like it: its tokens, and the files that they name, such as
// those of its typefaces, and that it uses the design system if that one does. read(path) answers the bytes of one.
export async function looksOf(board, read) {
  const { system } = board
  const from = board.tokensPath
  const text = from && board.text(from)
  if (board.isSystem || (system && !text)) return { system: true }
  if (!text) throw new Error(`${board.title} has no tokens to take`)
  const named = new Set()
  const lead = leads(from, TOKENS)
  const tokens = inCss(text, (address) => {
    named.add(within(from, address))
    return lead(address)
  })
  const files = new Map()
  for (const { path } of board.assets) if (named.has(path)) files.set(path, await read(path))
  return { tokens, files, system }
}

// newBoard makes a board with a first frame, an empty one unless its HTML is given, and answers its name.
// tokens is the text of the tokens it starts with, when they are not the starter's, and files what they name. system says
// whether it uses the project's design system: it does where there is one, unless it has tokens of its own to begin with. With a
// starting point (starters.js) it begins with the frames of that one instead. texts are more of its files, by their paths, and more
// is what else its board.json says, such as frames that show these.
export async function newBoard(bridge, { title, about = '', tokens, files = new Map(), texts = new Map(), more = {}, system = tokens === undefined, frame = { title: 'Home', width: 1280, height: 800 }, point = null }) {
  const name = await freeName(bridge, title)
  const theirs = system ? await systemIn(bridge) : []
  const own = await sheets()
  // What they say matters to a starting point, whose pages take the tokens that are there.
  const said = await Promise.all(theirs.map(async (path) => [path, point ? (await bridge.files.read(at(name, path))).text : '']))
  const draft = new Draft({ texts: new Map(said), assets: [], pageOf: () => null })
  const data = { forge_design_board: 1, name: title, about: about || undefined, system: theirs.length > 0 || undefined, tokens: TOKENS, frames: [], ...more }
  draft.write('board.json', `${JSON.stringify(data, null, 2)}\n`)
  draft.write(TOKENS, tokens ?? (theirs.length ? own.own : own.tokens))
  draft.write('components.css', own.components)
  for (const [path, text] of texts) draft.write(path, text)
  if (point) draft.set(null, { start: addPoint(draft, point)[0] })
  else if (frame) draft.set(null, { start: addFrame(draft, { x: 0, y: 0, ...frame }) })
  for (const [path, data] of files) await bridge.files.put({ ...at(name, path), data })
  // board.json is what makes the folder a board: it comes last.
  for (const [path, text] of [...draft.texts].sort((a) => (a[0] === 'board.json' ? 1 : -1))) await bridge.files.write({ ...at(name, path), text })
  return name
}

// beginAt gives a board that was made without a frame those of a starting point, as a step of its own: where a look came to it
// after it was made, they take that on.
export async function beginAt(bridge, name, point, by = 'You') {
  const board = await Board.open(bridge, name)
  await board.change(`Begin with ${lower(point.title)}`, by, (draft) => draft.set(null, { start: addPoint(draft, point)[0] }))
}

// newSample makes the board to look around in, and answers its name. It has a look of its own, whatever the project's design system.
export async function newSample(bridge, title = SAMPLE.title) {
  const name = await freeName(bridge, title)
  await addSample(bridge.files, name, title)
  return name
}

// copyBoard copies a board's files to one of another name; read(path) answers the bytes of a file. All of them are read
// before one is written: where one cannot be, no part of a board stays behind.
export async function copyBoard(bridge, from, title, read) {
  const name = await freeName(bridge, title)
  const { entries } = await bridge.files.list({ ...at(from), deep: true })
  const paths = entries.filter((entry) => !entry.dir).map((entry) => entry.path.slice(from.length + 1))
  const files = []
  for (const path of paths.filter((p) => p !== 'board.json')) files.push([path, await read(path)])
  for (const [path, data] of files) await bridge.files.put({ ...at(name, path), data })
  const data = JSON.parse((await bridge.files.read(at(from, 'board.json'))).text)
  await bridge.files.write({ ...at(name, 'board.json'), text: `${JSON.stringify({ ...data, name: title }, null, 2)}\n` })
  return name
}

// dropBoard takes a board away and answers how to put it back.
export async function dropBoard(bridge, name) {
  const { trash } = await bridge.files.remove(at(name))
  return () => bridge.files.restore({ ...at(name), trash })
}
