// doc.js: a model that is open: its scene, what its file says, and what others write in it meanwhile. The page and the
// AI's tools both change a model through here, so that it is written and taken back the same way.
import { diff, patch } from '../~kit/patch.js'
import { touches } from '../~kit/steps.js'
import { write } from './format.js'
import { EMPTY, readScene } from './scene.js'

const JOIN = 1200 // ms: changes of the same thing within it are one step
const PAUSE = 50 // ms between two looks at whether a hand has let go

export const FILE = 'scene.json'

// share gives `next` with every part of it that is as it was in `last` as the very same object, so that who draws the
// scene sees at once what is another one.
export function share(last, next) {
  if (last === next || typeof last !== 'object' || typeof next !== 'object' || !last || !next || Array.isArray(last) !== Array.isArray(next)) return next
  if (Array.isArray(next)) {
    // Objects are found by their names: one that was put in between makes no others of those behind it.
    const names = new Map(last.filter((one) => one?.name).map((one) => [one.name, one]))
    const out = next.map((one, i) => share(one?.name ? names.get(one.name) : last[i], one))
    return out.length === last.length && out.every((one, i) => one === last[i]) ? last : out
  }
  const keys = Object.keys(next)
  const out = Object.fromEntries(keys.map((key) => [key, share(last[key], next[key])]))
  return keys.length === Object.keys(last).length && keys.every((key, i) => out[key] === last[key] && Object.keys(last)[i] === key) ? last : out
}

export class Doc {
  constructor(steps, folder) {
    this.steps = steps
    this.folder = folder // such as models/desk-lamp
    this.scene = null
    this.text = null // the scene as it is written
    this.problems = [] // what was left out of the file when it was read
    this.problem = null // why it does not read at all
    this.fault = null // and where: { at, line, says }
    this.good = null // what the file said when it last read
    this.disk = null // what the file was last seen to say
    this.over = null // the scene as it is shown while it is being changed
    this.hand = false // whether something of it is held in the view
    this.last = null // the last step made here, for the next to go on with
    this.saved = Promise.resolve()
  }

  get path() {
    return `${this.folder}/${FILE}`
  }

  get name() {
    return this.folder.slice(this.folder.lastIndexOf('/') + 1)
  }

  static async open(steps, folder) {
    const doc = new Doc(steps, folder)
    if (!(await doc.follow())) throw missing(doc.path)
    return doc
  }

  get shown() {
    return this.over ?? this.scene
  }

  // say has the scene be what a text says. A text that does not read leaves the scene as it was, and says why.
  say(text) {
    try {
      const { scene, problems } = readScene(text)
      this.scene = this.scene ? share(this.scene, scene) : scene
      this.text = text
      this.problems = problems
      this.problem = null
      this.fault = null
      this.good = text
    } catch (error) {
      this.scene ??= EMPTY
      this.text = text
      this.problem = error.message
      this.fault = error.fault ?? null
    }
  }

  // meet brings in what somebody else wrote in the file. What was changed here meanwhile stays, unless it is the same
  // place: then theirs does, and clash says so.
  meet(there) {
    const [was, mine] = [this.disk, this.text]
    this.disk = there
    if (there === was || there === mine) return { changed: false, clash: false }
    let both = mine === was || mine === null ? there : patch(mine, diff(was, there))
    if (both !== null && both !== there) {
      try {
        readScene(both)
      } catch {
        both = null
      }
    }
    this.say(both ?? there)
    return { changed: true, clash: both === null }
  }

  // still answers what read got of the file at a moment when no hand was on the model. What a hand moves began with the
  // model as it was: what somebody else wrote comes in once it lets go.
  async still(read) {
    const held = () => !!this.over || this.hand
    for (;;) {
      const there = await read()
      if (there === null || there === this.disk || !held()) return there
      while (held()) await new Promise((done) => setTimeout(done, PAUSE))
    }
  }

  // follow reads the file. It answers whether it is there; changed says whether the scene is another now.
  async follow() {
    const there = await this.still(() => this.steps.queue(() => read(this.steps, this.path)))
    if (there === null) return false
    const before = [this.scene, this.problem, this.problem && this.text]
    this.meet(there)
    this.changed = [this.scene, this.problem, this.problem && this.text].some((one, i) => one !== before[i])
    return true
  }

  // show has the model look like another scene, without writing it; null goes back.
  show(scene) {
    this.over = scene
  }

  // commit makes a scene the model's, at once, and has it written: a promise of the step, or null when nothing changed.
  // A change of the same thing (join) soon after another is one step with it. files are [path, bytes] of what the scene is
  // made of besides, which are written with it: one that is there is replaced.
  commit(scene, { title, by, join = null, files = [] }) {
    this.over = null
    if (this.problem) throw new Error(`the file does not read: ${this.problem}`)
    const before = this.text
    if (scene === this.scene && !files.length) return null
    const now = write(scene)
    if (now === before && !files.length) return null
    const { last } = this
    const joined = join && last && last.join === join && last.by === by && Date.now() - last.when < JOIN ? last : null
    this.scene = scene
    this.text = this.good = now
    const mine = { join, by, when: Date.now(), before: joined?.before ?? before, id: null, title: joined?.title ?? title }
    this.last = mine
    // By the time this one is written, the one before it is, and has its id.
    this.saved = this.steps.run({ title: mine.title, by, join, id: () => joined?.id ?? null }, async (work) => {
      for (const [path, bytes] of files) {
        if (await work.has(path)) await work.remove(path)
        await work.create(path, bytes)
      }
      let clash = false
      for (let written = false; !written; ) {
        let seen = null
        const there = await this.still(async () => (seen = await work.look(this.path))?.text ?? null)
        if (there === null) throw missing(this.path)
        clash = this.meet(there).clash || clash
        const { text } = this // the next change may come while this is written
        try {
          // Where somebody else wrote the file at the same moment, it is looked at again.
          written = text === there || (await work.put(this.path, text, seen.version))
        } catch (error) {
          if (error.kind !== 'too_large') throw error
          this.say(there) // it cannot be kept, whatever comes next
          throw new Error('The model would be over 1 MB, more than its file may hold: it stays as it was', { cause: error })
        }
        if (written) this.disk = text
      }
      if (clash) throw new Error('Somebody else changed the same place meanwhile: what they wrote stays')
      if (now !== mine.before) work.notes.push({ path: this.path, hunks: diff(mine.before, now) })
    })
    return this.saved.then((step) => {
      mine.id = step?.id ?? null
      return step
    })
  }

  // change makes a change as one step: work gets the scene and gives another. What it puts in how.files goes with it.
  async change(title, by, work, how = {}) {
    return (await this.commit(await work(this.scene), { title, by, ...how })) ?? null
  }

  get undoes() {
    return this.steps.undoes(touches(this.folder))
  }

  get redoes() {
    return this.steps.redoes(touches(this.folder))
  }

  undo = (of) => this.go('undo', of)
  redo = (of) => this.go('redo', of)

  async go(way, of = () => true) {
    await this.saved.catch(() => {})
    this.last = null
    const mine = touches(this.folder)
    const done = await this.steps[way]((one) => mine(one) && of(one))
    if (done) await this.follow()
    return done?.step ?? null
  }
}

const missing = (path) => Object.assign(new Error(`${path} is not there any more`), { kind: 'unavailable' })

async function read(steps, path) {
  try {
    return (await steps.bridge.files.read(steps.at(path))).text ?? ''
  } catch (error) {
    if (error.kind === 'unavailable') return null
    throw error
  }
}
