// origin.js: the names of the tokens that a board has from the project's own code, for what is drawn: they are known a moment
// after they are asked for first, and it is drawn again then. After each step they are asked for anew, since it may have brought some.
import { originOf } from '../doc/project.js'

const NONE = new Set()
const known = new WeakMap() // board -> {of, names}

export function namesOfCode(studio, board) {
  const { at, list } = board.steps
  const of = [list[at - 1]?.id, list.length, studio.brought].join(' ')
  const one = known.get(board) ?? { of: null, names: NONE }
  known.set(board, one)
  if (one.of === of) return one.names
  one.of = of
  originOf(studio.own ?? studio.bridge, board.name).then((origin) => {
    const names = new Set(Object.keys(origin?.said ?? {}))
    if (one.of !== of || (names.size === one.names.size && [...names].every((name) => one.names.has(name)))) return
    one.names = names
    studio.draw()
  }, () => {})
  return one.names
}
