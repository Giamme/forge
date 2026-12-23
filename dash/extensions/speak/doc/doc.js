// doc.js: a script that is open: what it says now, what its file says, and what others write in it meanwhile. The page and
// the AI's tools both change a script through here, so that it is written and taken back the same way.
import { diff, patch } from '../~kit/patch.js'
import { touches } from '../~kit/steps.js'
import { follow, read, write } from './script.js'

export const NAME = 'name' // what a change of the script's name joins
const REST = 600 // ms after the last key that what was typed is written
const JOIN = 20_000 // ms: what is typed in one line within it is one step

const missing = (path) => Object.assign(new Error(`There is no script ${path}`), { kind: 'unavailable' })

export class Doc {
  constructor(steps, path) {
    this.steps = steps
    this.path = path
    this.script = null
    this.source = null // the file's own words for as long as nothing was changed: somebody may write them another way
    this.disk = null // what the file was last seen to say
    this.typed = null // {before, join, title, timer}: what was typed and is not written yet
    this.last = null // the last step made here, for the next to go on with
    this.saved = Promise.resolve()
  }

  static async open(steps, path) {
    const doc = new Doc(steps, path)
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
  // place: then theirs does. It answers whether anything did that.
  meet(there) {
    const [was, mine] = [this.disk, this.script && this.text]
    this.disk = there
    if (there === was || there === mine) return false
    const both = mine === was || mine === null ? there : patch(mine, diff(was, there))
    this.say(both ?? there)
    return both === null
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
    this.flush()
    const before = this.text
    this.touch(work)
    return this.commit({ title, by, join, before })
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
    if (this.typed && this.typed.join !== join) this.flush()
    this.typed ??= { before: this.text, join, title, by }
    this.touch(work)
    clearTimeout(this.typed.timer)
    this.typed.timer = setTimeout(() => this.flush().catch(() => {}), REST)
  }

  // flush writes what was typed.
  flush() {
    const { typed } = this
    if (!typed) return this.saved
    clearTimeout(typed.timer)
    this.typed = null
    return this.commit(typed)
  }

  commit({ title, by, join, before }) {
    if (this.text === before) return Promise.resolve(null)
    const { last } = this
    const joined = join && last && last.join === join && last.by === by && Date.now() - last.when < JOIN ? last : null
    const mine = { join, by, when: Date.now(), before: joined?.before ?? before, title: joined?.title ?? title, id: null }
    this.last = mine
    const now = this.text
    const run = this.steps.run({ title: mine.title, by, join, id: () => joined?.id ?? null }, async (work) => {
      const there = await work.read(this.path)
      if (there === null) throw missing(this.path)
      const clash = this.meet(there)
      if (this.text !== there) {
        const { text } = this
        await work.put(this.path, text)
        this.disk = text
      }
      if (clash) throw new Error('Somebody else changed the same line meanwhile: what they wrote stays')
      const hunks = diff(mine.before, now)
      if (hunks.length) work.notes.push({ path: this.path, hunks })
    })
    this.saved = run.catch(() => {})
    return run.then((step) => {
      mine.id = step?.id ?? null
      return step
    })
  }

  // rename gives the file another name. Right after the script itself got one, both are one step.
  async rename(to, by = 'You') {
    await this.flush()
    await this.saved
    const { last, path } = this
    const named = last?.join === NAME && last.by === by ? this.steps.list.find(({ id }) => id === last.id) : null
    await this.steps.run({ title: named?.title ?? `Rename ${path}`, by, id: () => named?.id ?? null }, async (work) => {
      await work.move(path, to)
      if (named) work.notes.unshift(...named.files)
    })
    this.path = to
    this.last = null
  }

  get undoes() {
    return this.typed ? { title: this.typed.title } : this.steps.undoes(touches(this.path))
  }

  get redoes() {
    return this.typed ? null : this.steps.redoes(touches(this.path))
  }

  undo = () => this.go('undo')
  redo = () => this.go('redo')

  async go(way) {
    await this.flush()
    await this.saved
    this.last = null
    const done = await this.steps[way](touches(this.path))
    if (!done) return null
    const [from, to] = way === 'undo' ? ['path', 'from'] : ['from', 'path']
    this.path = done.step.files.find((file) => file.from && file[from] === this.path)?.[to] ?? this.path
    await this.follow()
    return done.step
  }
}
