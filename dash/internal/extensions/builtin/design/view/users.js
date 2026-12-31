// users.js: the other boards of the project that use its design system, held while somebody looks at what of it they use: where a
// token or a component is on them (places.js), and how well they keep to it (health.js). They are read when first asked for and
// follow their files from then on. What is done to one of them from the open board is a step there; so that it can be taken back
// here, this has a list of such steps.
import { isShared, SYSTEM } from '../doc/board.js'
import { refreshAll } from '../doc/components.js'
import { userOf } from '../doc/health.js'
import { usesOf } from '../doc/tokens.js'
import { sweep } from '../doc/within.js'
import { soon } from './soon.js'

const LATER = 250 // ms after their files changed until they are read again: one step may write many

export class Users {
  constructor(studio) {
    this.studio = studio
    this.clear()
    this.follows = soon(() => studio.attempt(() => this.follow()), LATER)
  }

  // clear lets go of all, as another project has others.
  clear() {
    this.own = null
    this.held = new Map() // name -> {board}, board being null until it is read
    this.stale = new Set() // the names of those whose files changed
    this.used = null // how often tokens are used on all of them (uses)
    this.done = [] // what was done to them from here, {title, when, own, parts: [{name, title, id}]}, the newest last
    this.undone = []
    this.passed = null // the step of the open board that could be done again before something was done from here: it is no more
  }

  // names are the boards that count: all that use the design system but the open one, and none for one that does not use it itself.
  get names() {
    const { board, boards } = this.studio
    if (!board || !(board.isSystem || board.system)) return []
    return (boards ?? []).filter((one) => one.uses && !one.broken && one.name !== board.name).map(({ name }) => name)
  }

  // all are those that are read by now; the others are being read, and the page is drawn again as they come. isWhole says that
  // none is on its way.
  get all() {
    const { studio } = this
    if (this.own !== studio.own) {
      this.clear()
      this.own = studio.own
    }
    const { names, held, own } = this
    for (const name of [...held.keys()]) if (!names.includes(name) && name !== studio.board?.name) held.delete(name)
    for (const name of names.filter((one) => !held.has(one))) {
      const at = { board: null }
      held.set(name, at)
      userOf(own, name).then(
        (board) => {
          if (this.own !== own || held.get(name) !== at) return
          at.board = board
          studio.draw()
        },
        () => {}, // it went meanwhile: the list of boards says so
      )
    }
    return names.map((name) => held.get(name).board).filter(Boolean)
  }
  get isWhole() {
    return this.all.length === this.names.length
  }

  // uses is how often each token is used on the open board and on these: name -> times. The design system's files are with each board
  // that uses it, and count once.
  uses() {
    const { board } = this.studio
    const boards = [board, ...this.all]
    const said = boards.map((one) => `${one.name} ${one.turns}`).join()
    if (this.used?.board !== board || this.used.said !== said) {
      const all = usesOf(board)
      for (const other of boards.slice(1)) for (const [name, n] of usesOf(other, (file) => !isShared(file))) all.set(name, (all.get(name) ?? 0) + n)
      this.used = { board, said, all }
    }
    return this.used.all
  }

  // changed is told of files that somebody wrote: paths in one of the two folders that boards stand in.
  changed(folder, paths) {
    for (const name of this.held.keys()) if (folder === SYSTEM || !paths.length || paths.some((path) => path === name || path.startsWith(`${name}/`))) this.stale.add(name)
    if (this.stale.size) this.follows()
  }

  async follow() {
    const boards = [...this.stale].map((name) => this.held.get(name)?.board).filter(Boolean)
    this.stale.clear()
    const changed = await Promise.all(boards.map((board) => board.follow().catch(() => null)))
    if (changed.some((one) => one?.size)) this.studio.draw()
  }

  // ---- what is done to them from here

  // change makes a change of one of them, as a step there.
  async change(board, title, work) {
    if (this.studio.readOnly) throw new Error('The app runs read-only: nothing can be changed')
    const step = await board.change(title, 'You', (draft) => {
      work(draft)
      refreshAll(draft)
      sweep(draft)
    })
    if (step) this.did({ title, when: step.when, own: null, parts: [{ name: board.name, title: board.title, id: step.id }] })
    this.studio.draw()
    return step
  }

  // everywhere makes a change of the open board, and then of all others that use the design system: work gets a draft of the open
  // one, and spread(bridge, from, made) sees to those, telling made of each step. Taken back here, it is so on all of them.
  async everywhere(title, work, spread) {
    const { studio } = this
    const { board } = studio
    const done = await studio.act(title, work)
    const parts = []
    await spread(board.bridge, board.name, (other, step) => parts.push({ name: other.name, title: other.title, id: step.id }))
    if (parts.length) this.did({ title, when: done?.step.when ?? Date.now(), own: done?.step.id ?? null, parts })
    for (const { name } of parts) this.stale.add(name)
    await this.follow()
  }

  did(entry) {
    this.done.push(entry)
    this.undone = []
    this.passed = this.studio.board?.redoes?.id ?? null
  }

  // turn takes the last of these back, or does it again, on each board that it was done to. One that was changed since keeps what it has, and
  // that is said.
  async turn(back = true) {
    const [from, to] = back ? [this.done, this.undone] : [this.undone, this.done]
    const entry = from.at(-1)
    if (!entry) return
    const kept = []
    for (const part of entry.parts) {
      const board = this.held.get(part.name)?.board ?? (await userOf(this.studio.own, part.name))
      await board.loadSteps()
      if ((back ? board.undoes : board.redoes)?.id !== part.id) kept.push(part.title)
      else await (back ? board.undo() : board.redo())
    }
    from.pop()
    if (kept.length < entry.parts.length) to.push({ ...entry, parts: entry.parts.filter(({ title }) => !kept.includes(title)) })
    this.studio.draw()
    if (kept.length) throw new Error(`Something else was done on ${kept.join(' and ')} since: take it back there`)
  }
}
