// begin.js: a new board, a copy of one, and one that goes. A page of the extension and the AI's tools do it
// through here.
import { inCss, leads } from './addresses.js'
import { at, Draft, FOLDER, slug, unique } from './board.js'
import { addFrame, within } from './edit.js'
import { stepsKey } from './steps.js'

// starter is a sheet that a board starts with, also one that `forge dash board new` makes.
const here = import.meta.url
const starter = async (name) => (await fetch(new URL(`../starter/${name}`, here))).text()

// freeName is a folder for a board of that name that no other has. One that had it before left its steps behind.
async function freeName(bridge, title) {
  let entries = []
  try {
    entries = (await bridge.files.list({ folder: FOLDER })).entries
  } catch (error) {
    if (error.kind !== 'unavailable') throw error
  }
  const name = unique(slug(title) || 'board', (one) => entries.some((entry) => entry.path.toLowerCase() === one))
  await bridge.store.remove(stepsKey(name))
  return name
}

const TOKENS = 'tokens.css'

// looksOf is what a new board takes from another one to look like it: its tokens, and the files that they name, such as
// those of its typefaces. read(path) answers the bytes of one.
export async function looksOf(board, read) {
  const from = board.tokensPath
  const text = from && board.text(from)
  if (!text) throw new Error(`${board.title} has no tokens to take`)
  const named = new Set()
  const lead = leads(from, TOKENS)
  const tokens = inCss(text, (address) => {
    named.add(within(from, address))
    return lead(address)
  })
  const files = new Map()
  for (const { path } of board.assets) if (named.has(path)) files.set(path, await read(path))
  return { tokens, files }
}

// newBoard makes a board with a first frame, an empty one unless its HTML is given, and answers its name.
// tokens is the text of the tokens it starts with, when they are not the starter's, and files what they name.
export async function newBoard(bridge, { title, about = '', tokens, files = new Map(), frame = { title: 'Home', width: 1280, height: 800 } }) {
  const name = await freeName(bridge, title)
  const draft = new Draft({ texts: new Map(), assets: [], pageOf: () => null })
  const data = { forge_design_board: 1, name: title, about: about || undefined, tokens: TOKENS, frames: [] }
  draft.write('board.json', `${JSON.stringify(data, null, 2)}\n`)
  draft.write(TOKENS, tokens ?? (await starter('tokens.css')))
  draft.write('components.css', await starter('components.css'))
  if (frame) draft.set(null, { start: addFrame(draft, { x: 0, y: 0, ...frame }) })
  for (const [path, data] of files) await bridge.files.put({ ...at(name, path), data })
  // board.json is what makes the folder a board: it comes last.
  for (const [path, text] of [...draft.texts].sort((a) => (a[0] === 'board.json' ? 1 : -1))) await bridge.files.write({ ...at(name, path), text })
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
