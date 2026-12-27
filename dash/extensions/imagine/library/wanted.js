// wanted.js: what a person ordered and is not drawn yet, in a file that Imagine keeps for itself: ~own/wanted.json, {orders,
// when}. The page that draws may end in the middle: its window is closed, forge is updated, or the browser finds that it
// takes too much memory. With the note, the next one goes on from there.
import { OWN } from './library.js'

export const WANTED = 'wanted.json'
const FIELDS = ['id', 'words', 'sent', 'look', 'width', 'height', 'count', 'seed', 'engine', 'by', 'project', 'at', 'stage', 'n', 'tries']

// noteOnly says whether what changed among Imagine's own files is this note alone. Nothing that shows goes by it.
export const noteOnly = ({ folder, paths = [] }) => folder === OWN && paths.length > 0 && paths.every((path) => path === WANTED)

export class Wanted {
  constructor(files) {
    this.files = files
    this.line = Promise.resolve() // one after the other: what was noted last is what stays
    this.there = false
  }

  // read answers what the page before this one noted: {orders, when}, when as Date.now() had it.
  async read() {
    try {
      const { orders, when } = JSON.parse((await this.files.read({ folder: OWN, path: WANTED })).text)
      this.there = true
      return { orders: orders.filter((one) => one?.id && one.sent && one.count), when }
    } catch {
      return { orders: [], when: 0 } // nothing was noted, or nothing that reads
    }
  }

  // note writes what is wanted now. It never fails: the drawing goes on without it.
  note(orders) {
    const text = JSON.stringify({ orders: orders.map((one) => Object.fromEntries(FIELDS.map((field) => [field, one[field]]))), when: Date.now() })
    this.line = this.line.then(() => this.keep(orders.length > 0, text)).catch(() => {})
    return this.line
  }

  async keep(some, text) {
    if (some) await this.files.write({ folder: OWN, path: WANTED, text })
    else if (this.there) await this.files.remove({ folder: OWN, path: WANTED, gone: true })
    this.there = some
  }
}
