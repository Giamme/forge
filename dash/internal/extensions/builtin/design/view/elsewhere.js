// elsewhere.js: a picture of the board in another extension of the app that opens such files: a drawing in SVG Studio,
// say. The app knows who does; they come and go as the user turns them on and off.
import { FOLDER } from '../doc/board.js'
import { within } from '../doc/edit.js'
import { value } from '../doc/markup.js'

// fileOf is the file of the board that a picked <img> shows, null when it is none.
export function fileOf(board, one) {
  const path = one?.node.tag === 'img' ? within(one.file, value(one.node, 'src') ?? '') : null
  return path && board.assets.some((asset) => asset.path === path) ? path : null
}

export class Elsewhere {
  constructor(studio) {
    this.studio = studio
    this.known = new Map() // a kind of file -> {list, file}: who opens such a file, as asked of one
  }

  // of lists the extensions that open a file, {id, title, icon}: what the app said last. The page is drawn again once it
  // says something else.
  of(path) {
    const kind = path.split('.').at(-1).toLowerCase()
    const one = this.known.get(kind) ?? { list: [], file: null }
    this.known.set(kind, one)
    if (!one.file) this.ask(one, path)
    return one.list
  }

  ask(one, file) {
    one.file = file
    this.studio.bridge.ui.openers({ file }).then(({ openers }) => {
      if (JSON.stringify(openers) === JSON.stringify(one.list)) return
      one.list = openers
      this.studio.draw()
    }, () => {}) // then nobody does
  }

  // changed asks again: an extension was turned on or off, or one of its pages came or went.
  changed() {
    for (const one of this.known.values()) if (one.file) this.ask(one, one.file)
  }

  // entries are the lines of a menu, or the keys of a pane, that lead there: {title, icon, run}. A path is one of the
  // board, or of the project when it is not the board's own.
  entries(path, { own = true } = {}) {
    const { studio } = this
    const file = own ? `${FOLDER}/${studio.board.name}/${path}` : path
    return this.of(path).map(({ id, title, icon }) => ({ title: `Open in ${title}`, icon, run: () => studio.attempt(() => studio.bridge.ui.open({ file, with: id })) }))
  }
}
