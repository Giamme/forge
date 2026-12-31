// example.js: a copy of a component to try things on, on the page of a design system: it stands on a page that no file is of, so that
// what is set of it changes nothing of the board. For the form of a copy (filling.js) and the list of icons (swap.js) it is a
// studio with that one copy in it: what they do goes to this page, and is done again once the board says something else.
import { Draft } from '../doc/board.js'
import { componentOf, markupOf } from '../doc/components.js'
import { addressOf } from '../doc/edit.js'
import { homeOf } from '../doc/home.js'
import { systemSheets } from '../doc/links.js'
import { indented, outer, value, walk } from '../doc/markup.js'
import { Swap } from './swap.js'

const FILE = 'frames/~example.html'
const MOST = 60 // things set, of which each is done again

export class Example {
  // on is the studio of the page, and name the component.
  constructor(on, name) {
    this.on = on
    this.name = name
    this.works = [] // what was set of it so far
    this.readOnly = false
    this.picked = []
    this.swap = new Swap(this, { pane: null })
    this.canvas = { onswap: (anchor, items) => this.swap.open(anchor, items), boxOf: () => null }
    this.read()
  }

  get scheme() {
    return this.on.scheme
  }
  get modes() {
    return this.on.modes
  }

  // read has it stand on the board as that is by now, with all that was set. What does not hold any more, such as the words of
  // something that went, is left out.
  read() {
    const { on, name } = this
    const { board } = on
    const { turns, over } = board
    if (this.at?.turns === turns && this.at.over === over && this.at.board === board) return
    this.at = { board, turns, over }
    const one = componentOf(board, name)
    if (!one) return
    const base = new Map([...board.texts.keys(), ...(over?.texts.keys() ?? [])].map((path) => [path, board.text(path)]))
    this.board = Object.create(board)
    const sheets = [...new Set([...systemSheets(board), board.tokensPath, homeOf(one.file)])].filter((path) => path && board.text(path) !== null)
    const page = `<!doctype html>\n<html lang="en">\n  <head>\n${sheets.map((path) => `    <link rel="stylesheet" href="${addressOf(FILE, path)}" />\n`).join('')}  </head>\n  <body>\n    ${markupOf(one, FILE, board)}\n  </body>\n</html>\n`
    const draft = this.begun(base, page)
    this.board.over = draft
    this.works = this.works.filter((work) => this.does(work))
  }
  begun(base, page) {
    const draft = new Draft(this.board)
    draft.base = base
    draft.write(FILE, page)
    return draft
  }

  // does has a piece of work done on the page, and says whether it could be. One that fails leaves the page as it was.
  does(work) {
    const { over } = this.board
    const [texts, pages] = [new Map(over.texts), new Map(over.pages)]
    try {
      work(over)
      return true
    } catch {
      Object.assign(over, { texts, pages })
      return false
    }
  }

  // item is the copy, as the form of one takes it.
  get item() {
    const page = this.board.page(FILE)
    const node = page && [...walk(page.body)].find((one) => one.type === 'element' && value(one, 'data-component') === this.name)
    return node ? { frame: { id: 'example' }, file: FILE, key: node.key, node, page } : null
  }
  get html() {
    const { item } = this
    return item ? indented(outer(item.page.text, item.node), '') : ''
  }
  get isSet() {
    return this.works.length > 0
  }
  clear() {
    this.works = []
    this.at = null
    this.read()
    this.on.draw()
  }

  // ---- what a studio is asked for

  items = []
  isPicked = () => true
  isThere = () => !!this.item
  attempt = (work) => this.on.attempt(work)
  fail = (error) => this.on.fail(error)
  pick() {}

  act(_, work) {
    this.tries = null
    work(this.board.over)
    // A field that says something else each time is one thing: a few of them are enough to come to the same.
    this.works = [...this.works, work].slice(-MOST)
    this.on.draw()
    return null
  }

  // preview shows what is only pointed at, null for as it was.
  preview(work) {
    if (this.tries) Object.assign(this.board.over, this.tries)
    this.tries = null
    if (work) {
      const { over } = this.board
      this.tries = { texts: new Map(over.texts), pages: new Map(over.pages) }
      this.does(work)
    }
    this.on.draw()
  }
}
