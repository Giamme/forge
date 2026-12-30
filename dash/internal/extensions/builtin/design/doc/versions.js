// versions.js: named versions of a board, in versions/<name>.json beside its pages: {title, at, by, files: {path: text}}. files
// are what the board itself is made of. What the design system says, the notes and the pictures are not in it: those are as they
// are now. A version is no step of the board. It stands aside, and is read when somebody asks for it.
import { at as placed, Board, isAside, isShared, slug, unique } from './board.js'
import { pageOf, pagesOf } from './leaves.js'

const FILE = /^versions\/[^/]+\.json$/
const LARGEST = 2_000_000 // characters: the app reads no larger file as text
const NOTES = 'comments.json'

const isOwn = (path) => !isShared(path) && !isAside(path) && path !== NOTES
const ownOf = (from) => [...from.texts].filter(([path, text]) => isOwn(path) && text !== null)

// versionsIn are the files of a board's versions, {path, modified, size}, as its folder was last read.
export const versionsIn = (board) => board.aside.filter(({ path }) => FILE.test(path))

// saveVersion keeps the board as it is under a name, and answers the file.
export async function saveVersion(board, { title, by, when = new Date() }) {
  const files = Object.fromEntries(ownOf(board).sort(([a], [b]) => (a < b ? -1 : 1)))
  const text = `${JSON.stringify({ title: title.trim().slice(0, 80), at: when.toISOString(), ...(by && { by: by.slice(0, 80) }), files }, null, 2)}\n`
  if (text.length > LARGEST) throw new Error('This board is too large to keep as a version: 2 MB of pages and stylesheets at most. Git keeps every commit of it')
  const path = `versions/${unique(slug(title) || 'version', (name) => board.aside.some((one) => one.path === `versions/${name}.json`))}.json`
  await board.putAside(path, text)
  return path
}

// readVersion answers what a version says: {path, title, at, by, files}.
export async function readVersion(board, path) {
  const { text } = await board.fetch(path)
  if (text === null) throw new Error('That version is not there any more')
  let said
  try {
    said = JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} does not read: ${error.message}`, { cause: error })
  }
  const files = Object.fromEntries(Object.entries(said?.files ?? {}).filter(([name, one]) => isOwn(name) && !name.includes('..') && typeof one === 'string'))
  if (typeof files['board.json'] !== 'string') throw new Error(`${path} has no board.json in it`)
  const board_ = JSON.parse(files['board.json'])
  return { path, title: String(said.title ?? path), at: String(said.at ?? ''), by: String(said.by ?? ''), files, name: String(board_.name ?? '') }
}

// boardAt is a board as a version has it, to look at. It is drawn with the pictures and the design system that there are now, and
// nothing writes it.
export function boardAt(board, { files }) {
  const past = new Board(board.bridge, board.name)
  const shared = [...board.texts].filter(([path]) => isShared(path))
  Object.assign(past, { texts: new Map([...Object.entries(files), ...shared]), assets: board.assets, root: board.root, near: board.near, sizes: board.sizes })
  past.follow = async () => new Set()
  past.loadSteps = async () => {}
  past.goOn = async () => ({ done: [], isLater: false })
  past.queue = () => Promise.reject(new Error('An earlier version of the board is only looked at'))
  return past
}

// bringBack has a draft say what a version does: all of it, or one frame with its page.
export function bringBack(draft, { files }, frame = null) {
  if (frame) return bringFrame(draft, files, frame)
  for (const [path] of ownOf({ texts: new Map([...draft.base, ...draft.texts]) })) if (!(path in files)) draft.write(path, null)
  for (const [path, text] of Object.entries(files)) if (draft.text(path) !== text) draft.write(path, text)
  return null
}

function bringFrame(draft, files, id) {
  const was = JSON.parse(files['board.json']).frames.find((one) => one.id === id)
  const text = files[was?.file]
  if (text === undefined) throw new Error('That version has no page for it')
  const now = draft.data.frames.find((one) => one.id === id)
  if (now) {
    if (draft.text(now.file) !== text) draft.write(now.file, text)
    draft.set(id, { title: was.title, width: was.width, height: was.height, note: was.note })
    return id
  }
  // Its page may have gone with it, or show in another frame still.
  if (draft.text(was.file) !== text) draft.write(was.file, text)
  const page = pagesOf(draft).some((one) => one.id === was.page) ? was.page : undefined
  draft.addFrame({ ...was, page: pageOf(draft, { page }) === pagesOf(draft)[0]?.id ? undefined : page })
  return id
}

// lostIn are the pictures and fonts that the pages of a version load and the board has no more.
export function lostIn(board, { files }) {
  const there = new Set(board.assets.map(({ path }) => path))
  const said = new Set(Object.values(files).flatMap((text) => [...text.matchAll(/(?:\.\.\/)?(assets\/[\w%./ -]+\.\w+)/g)].map(([, path]) => decodeURI(path))))
  return [...said].filter((path) => !there.has(path))
}

export const placeOfVersion = (board, path) => placed(board.name, path)
