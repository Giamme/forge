// files.js: files from the person's computer that a board keeps in its folder: its pictures and its fonts.
import { Board, at as inBoard, isShared, SHARED, slug, unique } from '../doc/board.js'
import { TYPEFACE } from '../doc/library.js'

// The most a file may have, in MB: a board stands in the project's repository. `forge dash board check` says the same
// (MaxAsset of dash/internal/boards).
export const MOST = 20
const tooLarge = (name, size) => `${name} is ${Math.round(size / 2 ** 20)} MB: a board keeps files of up to ${MOST} MB`

// askFiles has a person choose files.
export function askFiles(accept, then, { multiple = true } = {}) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple })
  input.addEventListener('change', () => input.files.length && then([...input.files]))
  input.click()
}

// placer gives a file its path in the board's folder: name, or with a number behind it when that is taken. Two names that
// differ only in their capitals are one file on many computers.
function placer(board) {
  const taken = new Set(board.assets.map(({ path }) => path.toLowerCase()))
  return (name) => {
    const [, stem, ending] = /^(.+?)(\.\w+)?$/.exec(name)
    const path = `${unique(stem, (one) => taken.has(`${one}${ending ?? ''}`.toLowerCase()))}${ending ?? ''}`
    taken.add(path.toLowerCase())
    return path
  }
}

// inTurn has what brings files into a board wait for what does so already, and then look what is there by now. Of two
// pictures pasted one right after the other, both called image.png, the second would take the place of the first else.
const bringing = new WeakMap() // a board -> the last that does
function inTurn(studio, work) {
  const { board } = studio
  const run = (bringing.get(board) ?? Promise.resolve()).then(async () => {
    await studio.follow()
    return work(board, placer(board))
  })
  bringing.set(board, run.catch(() => {}))
  return run
}

// keepFiles writes files into the board's folder and answers their paths. nameOf gives the name one gets there,
// or nothing for one that is not taken. A step that then uses them names them (Draft.assets), so that they go
// with it when it is taken back. They go where the page that is to show them can: into, its file, may be of the design system.
export async function keepFiles(studio, files, nameOf, into = '') {
  const large = files.find((file) => file.size > MOST << 20)
  if (large) throw new Error(tooLarge(large.name, large.size))
  const paths = await inTurn(studio, async (board, place) => {
    const kept = []
    for (const file of files) {
      const name = nameOf(file)
      if (!name) continue
      const path = place(`${assetsFor(into)}${name}`)
      await board.bridge.files.put({ ...inBoard(board.name, path), data: await file.arrayBuffer() })
      kept.push(path)
    }
    await studio.follow()
    return kept
  })
  studio.draw()
  return paths
}

// bytesIn reads files of a board, by their path in its folder.
export const bytesIn = (board) => async (path) => {
  const data = await bytesOf(board.address(path))
  if (!data) throw new Error(`${path} cannot be read`)
  return data.buffer
}

const bytesOf = async (address) => {
  const answer = await fetch(address)
  return answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null
}

// copyFiles copies files of another board of the project into this one, copyIn (below) says what it answers.
export function copyFiles(studio, from, paths) {
  const there = new Board(studio.own, from)
  // What is of the design system is there already on a board that uses that, too.
  const as = (path) => (isShared(path) && !studio.board.system ? path.slice(SHARED.length) : path)
  return copyIn(studio, paths.map((path) => ({ name: path, path: as(path), address: there.address(path) })))
}

const assetsFor = (file) => `${isShared(file) ? SHARED : ''}assets/`

// takeIn copies files of the project (doc/library.js) into the board's folder, or, for a page of the design system (into),
// into that one's.
export function takeIn(studio, entries, into = '') {
  const large = entries.find(({ size }) => size > MOST << 20)
  if (large) throw new Error(tooLarge(large.path, large.size))
  return copyIn(studio, entries.map(({ path, href, modified }) => {
    const name = path.split('/').at(-1)
    return { name: path, path: `${assetsFor(into)}${TYPEFACE.test(name) ? fontName(name) : pictureName(name)}`, address: `${href}?v=${modified}` }
  }))
}

const named = (name, write) => name.replace(/^(.*)(\.\w+)$/, (_, stem, ending) => write(stem) + ending.toLowerCase())
// fontName is what a font file is called in the board's folder: as it was, for its name says which weight and style it
// holds.
export const fontName = (name) => named(name, (stem) => stem.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'font')
// pictureName is what a picture is called there.
export const pictureName = (name) => named(name, (stem) => slug(stem) || 'picture')

// copyIn copies files into the board's folder: each has a name to know it by, the path that it gets here, and the address
// it loads from. It answers names, which says the path each has here, and added, those that are new. One that is here
// already is not copied again, and one that does not load is left out.
const copyIn = (studio, files) =>
  inTurn(studio, async (board, place) => {
    const names = new Map()
    const added = []
    for (const { name, path, address } of files) {
      const data = await bytesOf(address)
      if (!data) continue
      // It may have come before, also under a name with a number.
      const [, stem, ending] = /^(.+?)(\.\w+)?$/.exec(path)
      const like = board.assets.filter((asset) => asset.size === data.length && asset.path.startsWith(stem) && /^(-\d+)?$/.test(asset.path.slice(stem.length, asset.path.length - (ending ?? '').length)) && asset.path.endsWith(ending ?? ''))
      let mine = null
      for (const asset of like) mine ??= (await bytesOf(board.address(asset.path)))?.every((byte, i) => byte === data[i]) ? asset.path : null
      if (mine) names.set(name, mine)
      if (mine) continue
      const to = place(path)
      await board.bridge.files.put({ ...inBoard(board.name, to), data: data.buffer })
      names.set(name, to)
      added.push(to)
    }
    if (added.length) await studio.follow()
    return { names, added }
  })
