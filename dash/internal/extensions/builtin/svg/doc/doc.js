// doc.js: a drawing that is open: what it says now, what its file says, and what others write in it meanwhile. The
// editor and the AI's tools both change a drawing through here, so that it is written and taken back the same way.
import { Changes, diff, merge } from '../~kit/patch.js'
import { CLASH, Owed, touches } from '../~kit/steps.js'
import { Draft, Drawing } from './drawing.js'

const JOIN = 1200 // ms: changes of the same thing within it are one step
const PAST = 40 // drawings kept as they were
const PAUSE = 50 // ms between two looks at whether a hand has let go

export const missing = (path) => Object.assign(new Error(`there is no ${path}`), { kind: 'unavailable', gone: true })

export class Doc {
  // tell is as Owed takes it. Without it a change that the file does not get is not tried again: whoever made it is told,
  // as an AI is.
  constructor(steps, path, tell = null) {
    this.steps = steps
    this.path = path
    this.drawing = null
    this.disk = null // what the file was last seen to say
    this.over = null // the drawing as it is shown while it is being changed
    this.hand = false // whether something of it is held on the canvas
    this.past = []
    this.changes = new Changes() // those the file does not have yet, and the last, for the next to go on with
    this.saved = Promise.resolve()
    this.owed = tell && new Owed(this, () => this.write(this.changes.list.at(-1)), tell)
  }

  static async open(steps, path, tell) {
    const doc = steps.owing.find((one) => one.path === path) ?? new Doc(steps, path, tell)
    if (!(await doc.follow())) throw missing(path)
    return doc
  }

  get shown() {
    return this.over ?? this.drawing
  }

  get text() {
    return this.drawing?.text ?? null
  }

  // say has the drawing say another text. One that comes back, as by an undo, is the drawing it was: its elements keep
  // their keys.
  say(text, drawing = null) {
    const had = this.drawing
    this.drawing = drawing ?? (had?.text === text ? had : (this.past.find((one) => one.text === text) ?? (had ? had.follow(text) : new Drawing(text))))
    if (had && had !== this.drawing) this.past = [...this.past.filter((one) => one !== had && one !== this.drawing), had].slice(-PAST)
  }

  // meet brings in what somebody else wrote in the file. What was changed here meanwhile stays, unless it is the same
  // place: then theirs does.
  meet(there) {
    if (there === this.disk) return
    const text = this.changes.onto(this.disk, this.text, there)
    this.disk = there
    if (text !== this.text) this.say(text)
  }

  // still answers what read got of the file at a moment when no hand was on the drawing. What a hand moves began with the
  // drawing as it was: what somebody else wrote comes in once it lets go.
  async still(read) {
    const held = () => !!this.over || this.hand
    for (;;) {
      const there = await read()
      if (there === null || there === this.disk || !held()) return there
      while (held()) await new Promise((done) => setTimeout(done, PAUSE))
    }
  }

  // follow reads the file. It answers whether it is there; changed says whether the drawing is another now.
  async follow() {
    const there = await this.still(() => this.steps.queue(() => read(this.steps, this.path)))
    if (there === null) return false
    const before = this.drawing
    this.meet(there)
    this.changed = this.drawing !== before
    return true
  }

  // show has the drawing look like another one, without writing it; null goes back.
  show(drawing) {
    this.over = drawing
  }

  draft = () => new Draft(this.drawing)

  // commit makes a drawing what this one says, at once, and has it written: a promise of the step, or null when nothing
  // changed. What came into the drawing since a draft of it was begun stays, and fails the draft where that is the same
  // place. A change of the same thing (join) soon after another is one step with it.
  commit(next, { title, by, join = null }) {
    this.over = null
    const before = this.text
    let drawing = next instanceof Draft ? next.drawing : next
    if (next instanceof Draft && next.base.text !== before) {
      const both = merge(next.base.text, drawing.text, before)
      if (both === undefined) throw new Error(CLASH)
      drawing = drawing.follow(both)
    }
    if (drawing.text === before) return null
    const { last } = this.changes
    const joined = join && last && !last.lost && last.join === join && last.by === by && Date.now() - last.when < JOIN ? last : null
    this.say(drawing.text, drawing)
    return this.write(this.changes.add({ from: before, now: drawing.text, before: joined?.before ?? before, title: joined?.title ?? title, join, by, joined, when: Date.now(), id: null }))
  }

  // write has the file get a change, and those before it that it did not get: a promise of the step.
  write(mine) {
    const { title, by, join } = mine
    // By the time this one is written, the one that it goes on with is, and has its id.
    this.saved = this.steps.run({ title, by, join, id: () => mine.joined?.id ?? null }, async (work) => {
      for (let written = false; !written; ) {
        let there = null
        await this.still(async () => (there = await work.look(this.path))?.text ?? null)
        if (!there) throw missing(this.path)
        this.meet(there.text)
        // Another change may come while this one is being written: it waits for its own turn. Where somebody else wrote
        // the file at the same moment, it is looked at again.
        const { text } = this
        written = text === there.text || (await work.put(this.path, text, there.version))
        if (written) this.disk = text
      }
      const { from, lost } = this.changes.written(mine)
      if (mine.lost) throw new Error(CLASH)
      if (lost) this.owed?.tell(new Error(CLASH))
      work.notes.push({ path: this.path, hunks: diff(from, mine.now) })
    })
    return this.saved.then(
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

  // change makes a change as one step: work gets a Draft.
  async change(title, by, work, how = {}) {
    const draft = this.draft()
    await work(draft)
    return (await this.commit(draft, { title, by, ...how })) ?? null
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
    for (let saved; saved !== this.saved; ) await (saved = this.saved).catch(() => {})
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
    if (done) await this.follow()
    return done?.step ?? null
  }
}

async function read(steps, path) {
  try {
    return (await steps.bridge.files.read({ folder: '.', path })).text ?? ''
  } catch (error) {
    if (error.kind === 'unavailable') return null
    throw error
  }
}
