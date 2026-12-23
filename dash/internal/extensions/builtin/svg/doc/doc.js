// doc.js: a drawing that is open: what it says now, what its file says, and what others write in it meanwhile. The
// editor and the AI's tools both change a drawing through here, so that it is written and taken back the same way.
import { diff, patch } from '../~kit/patch.js'
import { Draft, Drawing } from './drawing.js'
import { CLASH, touches } from './steps.js'

const JOIN = 1200 // ms: changes of the same thing within it are one step
const PAST = 40 // drawings kept as they were
const PAUSE = 50 // ms between two looks at whether a hand has let go

const missing = (path) => Object.assign(new Error(`there is no ${path}`), { kind: 'unavailable' })

export class Doc {
  constructor(steps, path) {
    this.steps = steps
    this.path = path
    this.drawing = null
    this.disk = null // what the file was last seen to say
    this.over = null // the drawing as it is shown while it is being changed
    this.hand = false // whether something of it is held on the canvas
    this.past = []
    this.last = null // the last step made here, for the next to go on with
    this.saved = Promise.resolve()
  }

  static async open(steps, path) {
    const doc = new Doc(steps, path)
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
  // place: then theirs does, and clash says so.
  meet(there) {
    const [was, mine] = [this.disk, this.text]
    this.disk = there
    if (there === was || there === mine) return { changed: false, clash: false }
    const both = mine === was || mine === null ? there : patch(mine, diff(was, there))
    this.say(both ?? there)
    return { changed: true, clash: both === null }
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
      const both = patch(before, diff(next.base.text, drawing.text))
      if (both === null) throw new Error(CLASH)
      drawing = drawing.follow(both)
    }
    if (drawing.text === before) return null
    const { last } = this
    const joined = join && last && last.join === join && last.by === by && Date.now() - last.when < JOIN ? last : null
    this.say(drawing.text, drawing)
    const mine = { join, by, when: Date.now(), before: joined?.before ?? before, id: null, title: joined?.title ?? title }
    this.last = mine
    const now = this.text
    // By the time this one is written, the one before it is, and has its id.
    this.saved = this.steps.run({ title: mine.title, by, join, id: () => joined?.id ?? null }, async (work) => {
      let clash = false
      for (let written = false; !written; ) {
        let there = null
        await this.still(async () => (there = await work.look(this.path))?.text ?? null)
        if (!there) throw missing(this.path)
        clash = this.meet(there.text).clash || clash
        // Another change may come while this one is being written: it waits for its own turn. Where somebody else wrote
        // the file at the same moment, it is looked at again.
        const { text } = this
        written = text === there.text || (await work.put(this.path, text, there.version))
        if (written) this.disk = text
      }
      if (clash) throw new Error(CLASH)
      work.notes.push({ path: this.path, hunks: diff(mine.before, now) })
    })
    return this.saved.then((step) => {
      mine.id = step?.id ?? null
      return step
    })
  }

  // change makes a change as one step: work gets a Draft.
  async change(title, by, work, how = {}) {
    const draft = this.draft()
    await work(draft)
    return (await this.commit(draft, { title, by, ...how })) ?? null
  }

  get undoes() {
    return this.steps.undoes(touches(this.path))
  }

  get redoes() {
    return this.steps.redoes(touches(this.path))
  }

  undo = () => this.go('undo')
  redo = () => this.go('redo')

  async go(way) {
    await this.saved.catch(() => {})
    this.last = null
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
