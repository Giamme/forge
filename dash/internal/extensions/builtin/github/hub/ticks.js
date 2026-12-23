// ticks.js: the files of a change that the person ticked as seen, each with a print of what it held then: one that
// changed since is to be seen again. Kept for the last pull requests that they went through.
import { keep, keptOf } from './kept.js'

const MOST = 40 // pull requests

export class Ticks {
  constructor(store) {
    Object.assign(this, { store, all: {}, turn: 0, mine: 0, work: Promise.resolve() })
  }

  // begin forgets those of the project before, and reads those of this one.
  begin(project) {
    Object.assign(this, { all: {}, turn: this.turn + 1, mine: 0 })
    return project ? this.heard() : null
  }

  // heard takes in what another window of the page kept. What was ticked here and is not written yet stays.
  heard() {
    return this.next(async (now) => {
      const there = await keptOf(this.store, 'seen')
      if (now() && !this.mine) this.all = there ?? {}
    })
  }

  of(number) {
    return this.all[number]?.files ?? {}
  }

  // tick notes a file with its print, or with null that it is to be seen again. It is written beside what another window
  // ticked meanwhile.
  tick(number, path, print) {
    this.all = put(this.all, number, path, print)
    this.mine++
    return this.next(async (now) => {
      const there = put((await keptOf(this.store, 'seen')) ?? {}, number, path, print)
      if (!now()) return
      await keep(this.store, 'seen', there)
      if (now()) this.mine--
    })
  }

  // next has one come after the other. now says whether the project is still the same.
  next(does) {
    const { turn } = this
    const now = () => turn === this.turn
    return (this.work = this.work.then(() => now() && does(now)))
  }
}

function put(all, number, path, print) {
  const files = { ...all[number]?.files }
  if (print === null) delete files[path]
  else files[path] = print
  const next = { ...all, [number]: { at: Date.now(), files } }
  return Object.fromEntries(Object.entries(next).sort(([, a], [, b]) => (a.at ?? 0) - (b.at ?? 0)).slice(-MOST))
}
