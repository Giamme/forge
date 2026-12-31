// wear.js: has the page that it is put into show a look of its board: its root wears what the board's sheets ask for the dark, or
// for a mode of a group. `forge dash board shot` serves a frame with it (dash/internal/boards/bench.go), where its picture is to
// be in one. The app has Play do the same (dash/internal/server/live.js).
import { Board } from './doc/board.js'
import { folderBridge } from './doc/folder.js'
import { wearing, whenOf } from './doc/modes.js'
import { tokensOf } from './doc/tokens.js'

const { searchParams: asked } = new URL(import.meta.url)
const board = await Board.open(folderBridge(new URL('.', import.meta.url)), asked.get('board'))
const { scheme, ...modes } = whenOf(asked.get('wear'))
const root = document.documentElement
for (const { name, value } of wearing(tokensOf(board), { scheme, modes })) {
  if (name === 'class') root.classList.add(value)
  else root.setAttribute(name, value)
}
