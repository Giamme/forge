// files.js: files from the person's computer that a board keeps in its folder: its pictures and its fonts.
import { at as inBoard, unique } from '../doc/board.js'

// The most a file may have, in MB: a board stands in the project's repository.
const MOST = 20

// askFiles has a person choose files.
export function askFiles(accept, then, { multiple = true } = {}) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple })
  input.addEventListener('change', () => input.files.length && then([...input.files]))
  input.click()
}

// keepFiles writes files into the board's folder and answers their paths. nameOf gives the name one gets there,
// or nothing for one that is not taken. A step that then uses them names them (Draft.assets), so that they go
// with it when it is taken back.
export async function keepFiles(studio, files, nameOf) {
  const { board, bridge } = studio
  const large = files.find((file) => file.size > MOST << 20)
  if (large) throw new Error(`${large.name} is ${Math.round(large.size / 2 ** 20)} MB: a board keeps files of up to ${MOST} MB`)
  const paths = []
  for (const file of files) {
    const [, name, ending] = /^(.+)(\.\w+)$/.exec(nameOf(file) ?? '') ?? []
    if (!name) continue
    // Two names that differ only in their capitals are one file on many computers.
    const taken = (path) => [...paths, ...board.assets.map((asset) => asset.path)].some((one) => one.toLowerCase() === path.toLowerCase())
    const path = `${unique(`assets/${name}`, (one) => taken(one + ending))}${ending}`
    await bridge.files.put({ ...inBoard(board.name, path), data: await file.arrayBuffer() })
    paths.push(path)
  }
  await studio.follow()
  studio.draw()
  return paths
}
