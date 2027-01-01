// sent.js: how the files of a change were when the comments on it were sent, so that the page can show what is another
// since then. The files have no trace of that, so the extension's store keeps it for the project, until the last of the
// comments is done.
const PLACE = { key: 'sent', scope: 'project' }
const KEPT = 24 // changes
const ROOM = 800_000 // letters of all of them: the oldest make room

const isMap = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const sizeOf = ({ texts }) => Object.values(texts).reduce((n, text) => n + text.length, 0)
// keptIn is what the store has, without what is no such thing: {change: {at, texts: {path in its folder: text}}}.
const keptIn = (value) => Object.fromEntries(Object.entries(isMap(value) ? value : {}).filter(([, one]) => isMap(one?.texts) && Object.values(one.texts).every((text) => typeof text === 'string')))

// fitting are as many of them as there is room for, the newest of all.
function fitting(all) {
  let room = ROOM
  const newest = Object.entries(all).toSorted(([, a], [, b]) => b.at - a.at).slice(0, KEPT)
  return Object.fromEntries(newest.filter(([, one]) => (room -= sizeOf(one)) >= 0))
}

export class Sent {
  constructor(forge) {
    this.forge = forge
    this.all = new Map() // name of a change -> {at, texts: Map}
  }

  take(value) {
    this.all = new Map(Object.entries(value).map(([name, one]) => {
      const was = this.all.get(name)
      return [name, was?.at === one.at ? was : { at: one.at, texts: new Map(Object.entries(one.texts)) }]
    }))
  }
  async read() {
    this.take(keptIn((await this.forge.store.get(PLACE)).value))
  }
  of = (name) => this.all.get(name) ?? null

  async change(work) {
    const value = await this.forge.store.update(PLACE, (there) => {
      const kept = keptIn(there)
      return work(kept) === false ? undefined : fitting(kept)
    })
    this.take(keptIn(value))
  }
  // note keeps how the files of a change are, and forget lets go of that.
  note = (name, texts, at = Date.now()) => this.change((kept) => void (kept[name] = { at, texts: Object.fromEntries(texts) }))
  forget = (name) => this.change((kept) => (name in kept ? delete kept[name] : false))
}
