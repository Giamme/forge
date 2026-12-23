// files.js: files from the person's computer that a board keeps in its folder: its pictures and its fonts.
import { Board, at as inBoard, unique } from '../doc/board.js'

// The most a file may have, in MB: a board stands in the project's repository.
const MOST = 20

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

// keepFiles writes files into the board's folder and answers their paths. nameOf gives the name one gets there,
// or nothing for one that is not taken. A step that then uses them names them (Draft.assets), so that they go
// with it when it is taken back.
export async function keepFiles(studio, files, nameOf) {
  const { board, bridge } = studio
  const large = files.find((file) => file.size > MOST << 20)
  if (large) throw new Error(`${large.name} is ${Math.round(large.size / 2 ** 20)} MB: a board keeps files of up to ${MOST} MB`)
  const place = placer(board)
  const paths = []
  for (const file of files) {
    const name = nameOf(file)
    if (!name) continue
    const path = place(`assets/${name}`)
    await bridge.files.put({ ...inBoard(board.name, path), data: await file.arrayBuffer() })
    paths.push(path)
  }
  await studio.follow()
  studio.draw()
  return paths
}

// bytesIn reads files of a board, by their path in its folder.
export const bytesIn = (board) => async (path) => (await fetch(board.address(path))).arrayBuffer()

const bytesOf = async (address) => {
  const answer = await fetch(address)
  return answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null
}

// copyFiles copies files of another board of the project into this one: names says which path each has here, and added
// are those that are new. One that is here already is not copied again, and one that is not there is left out.
export async function copyFiles(studio, from, paths) {
  const { board, bridge } = studio
  const there = new Board(bridge, from)
  const place = placer(board)
  const names = new Map()
  const added = []
  for (const path of paths) {
    const data = await bytesOf(there.address(path))
    if (!data) continue
    // It may have come before, also under a name with a number.
    const [, stem, ending] = /^(.+?)(\.\w+)?$/.exec(path)
    const like = board.assets.filter((asset) => asset.size === data.length && asset.path.startsWith(stem) && /^(-\d+)?$/.test(asset.path.slice(stem.length, asset.path.length - (ending ?? '').length)) && asset.path.endsWith(ending ?? ''))
    let mine = null
    for (const asset of like) mine ??= (await bytesOf(board.address(asset.path)))?.every((byte, i) => byte === data[i]) ? asset.path : null
    if (mine) names.set(path, mine)
    if (mine) continue
    const to = place(path)
    await bridge.files.put({ ...inBoard(board.name, to), data: data.buffer })
    names.set(path, to)
    added.push(to)
  }
  if (added.length) await studio.follow()
  return { names, added }
}
