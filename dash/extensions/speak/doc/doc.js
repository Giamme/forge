// doc.js: a script that is open: what it says now, what its file says, and what others write in it meanwhile. The page and
// the AI's tools both change a script through here, so that it is written and taken back the same way.
import { Changes, diff } from '../~kit/patch.js'
import { Owed, touches } from '../~kit/steps.js'
import { follow, read, write } from './script.js'

export const NAME = 'name' // what a change of the script's name joins
const REST = 600 // ms after the last key that what was typed is written
const JOIN = 20_000 // ms: what is typed in one line within it is one step
const CLASH = 'Somebody else changed the same line meanwhile: what they wrote stays'

const missing = (path) => Object.assign(new Error(`There is no script ${path}`), { kind: 'unavailable', gone: true })

export class Doc {
  // tell is as Owed takes it. Without it a change that the file does not get is not tried again: whoever made it is told,
  // as an AI is.
  constructor(steps, path, tell = null) {
    this.steps = steps
    this.path = path
    this.script = null
    this.source = null // the file's own words for as long as nothing was changed: somebody may write them another way
    this.disk = null // what the file was last seen to say
    this.changes = new Changes() // those the file does not have yet, and the last, for the next to go on with
    this.typed = null // the one that is being typed
    this.saved = Promise.resolve()
    this.owed = tell && new Owed(this, () => this.again(), tell)
  }

  static async open(steps, path, tell) {
    const doc = steps.owing.find((one) => one.path === path) ?? new Doc(steps, path, tell)
    if (!(await doc.follow())) throw missing(path)
    return doc
  }

  get text() {
    return (this.source ??= write(this.script))
  }

  get dirty() {
    return this.text !== this.disk
  }

  say(text) {
    this.script = this.script ? follow(this.script, text) : read(text)
    this.source = text
  }

  // meet brings in what somebody else wrote in the file. What was changed here meanwhile stays, unless it is the same
  // place: then theirs does.
  meet(there) {
    if (there === this.disk) return
    const mine = this.script && this.text
    const text = this.changes.onto(this.disk, mine, there)
    this.disk = there
    if (text !== mine) this.say(text)
  }

  // follow reads the file: it answers whether it is there.
  async follow() {
    const there = await this.steps.queue(() => this.look())
    if (there === null) return false
    this.meet(there)
    return true
  }

  async look() {
    try {
      return (await this.steps.bridge.files.read(this.steps.at(this.path))).text ?? ''
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  // change makes a change as one step, and has it written: work gets the script. It is there at once, and the promise is
  // of the step, or null where nothing changed.
  change(title, work, { by = 'You', join = null } = {}) {
    this.rest()
    const before = this.text
    this.touch(work)
    return this.text === before ? Promise.resolve(null) : this.commit(this.begin({ title, by, join }, before))
  }

  // begin puts a change of what the script said among those to write. One of the same thing (join) soon after another is
  // one step with it.
  begin({ title, by, join }, from = this.text) {
    const { last } = this.changes
    const joined = join && last && !last.lost && last.join === join && last.by === by && Date.now() - last.when < JOIN ? last : null
    return this.changes.add({ from, now: this.text, before: joined?.before ?? from, title: joined?.title ?? title, by, join, joined, when: Date.now(), id: null })
  }

  touch(work) {
    const next = structuredClone(this.script)
    work(next)
    // What makes no difference to the file, such as a line with nothing in it yet, leaves the file's own words alone.
    if (write(next) !== write(this.script)) this.source = null
    this.script = next
  }

  // type is a change that goes on, such as words that are being written: it is there at once, and written when the hands
  // rest.
  type(title, join, work, by = 'You') {
    if (this.typed && (this.typed.join !== join || this.typed.lost)) this.rest()
    this.typed ??= this.begin({ title, by, join })
    this.touch(work)
    Object.assign(this.typed, { now: this.text, when: Date.now() })
    clearTimeout(this.typed.timer)
    this.typed.timer = setTimeout(() => this.rest(), REST)
  }

  // rest writes what was typed while nobody waits for it: tell says why the file does not get it.
  rest() {
    this.flush().catch(() => {})
  }

  // flush writes what was typed.
  flush() {
    const { typed } = this
    if (!typed) return this.saved
    clearTimeout(typed.timer)
    this.typed = null
    return this.commit(typed)
  }

  // again writes what the file did not get: with what is being typed, once the hands rest.
  async again() {
    return this.typed ? null : this.commit(this.changes.list.at(-1))
  }

  // commit has the file get a change, and those before it that it did not get: a promise of the step, or null when nothing
  // changed.
  commit(mine) {
    const { title, by, join } = mine
    // By the time this one is written, the one it goes on with is, and has its id.
    const run = this.steps.run({ title, by, join, id: () => mine.joined?.id ?? null }, async (work) => {
      const { text } = await work.turn(this.path, (there) => {
        if (there === null) throw missing(this.path)
        this.meet(there)
        return this.text
      })
      this.disk = text
      const { from, lost } = this.changes.written(mine)
      if (mine.lost) throw new Error(CLASH)
      if (lost) this.owed?.tell(new Error(CLASH))
      const hunks = diff(from, mine.now)
      if (hunks.length) work.notes.push({ path: this.path, hunks })
    })
    this.saved = run.catch(() => {})
    return run.then(
      (step) => {
        Object.assign(mine, { id: step?.id ?? null, joined: null })
        this.owed?.is(null)
        return step
      },
      (error) => {
        this.owed?.is(this.changes.list.includes(mine) && !error.gone ? error : null)
        throw error
      },
    )
  }

  // rename gives the file another name, or one of library.open. Right after the script itself got one, both are one step.
  async rename(to, by = 'You') {
    await this.flush()
    await this.saved
    const { path } = this
    const { last } = this.changes
    const named = last?.join === NAME && last.by === by ? this.steps.list.find(({ id }) => id === last.id) : null
    let now
    await this.steps.run({ title: named?.title ?? `Rename ${path}`, by, id: () => named?.id ?? null }, async (work) => {
      now = await work.move(path, to)
      if (named) work.notes.unshift(...named.files)
    })
    this.path = now
    this.changes.last = null
  }

  get undoes() {
    return this.changes.list.at(-1) ?? this.steps.undoes(touches(this.path))
  }

  get redoes() {
    return this.changes.list.length ? null : this.steps.redoes(touches(this.path))
  }

  undo = () => this.go('undo')
  redo = () => this.go('redo')

  async go(way) {
    this.rest()
    for (let saved; saved !== this.saved; ) await (saved = this.saved)
    const { list } = this.changes
    if (list.length) {
      // The file did not get it: it is here alone.
      if (way === 'redo') return null
      const { title } = list.at(-1)
      this.say(this.changes.undone())
      if (!list.length) this.owed?.is(null)
      return { title, files: [{ path: this.path, hunks: [] }] }
    }
    this.changes.last = null
    const done = await this.steps[way](touches(this.path))
    if (!done) return null
    const [from, to] = way === 'undo' ? ['path', 'from'] : ['from', 'path']
    this.path = done.step.files.find((file) => file.from && file[from] === this.path)?.[to] ?? this.path
    await this.follow()
    return done.step
  }
}
