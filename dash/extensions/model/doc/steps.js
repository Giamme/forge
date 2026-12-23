// steps.js: what was done to a project's models, to take it back. One list for the project, which the extension's store
// keeps: the page and the AI's tools both add to it, and each undoes what is its own to undo.
import { patch } from '../~kit/patch.js'

export const FOLDER = 'models'

// at is where the app keeps a path of the project for this extension: in its own folder, or among the files of the
// kinds that it may open.
export const at = (path) => (path === FOLDER || path.startsWith(`${FOLDER}/`) ? { folder: FOLDER, path: path.slice(FOLDER.length + 1) } : { folder: '.', path })

const PLACE = { key: 'steps', scope: 'project' }
const KEPT = 900_000 // characters of steps kept

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const gone = (path) => Object.assign(new Error(`${path} is not there any more`), { kind: 'unavailable' })
const within = (path, folder) => path === folder || path.startsWith(`${folder}/`)

// A step is { id, title, by, join, when, undone, files }. What a file of it went through is one of
//   { path, hunks }         its text changed
//   { path, made, trash }   it came (made) or went, a folder with all in it; trash is where it is while it is not
//                           there, by the name the app gave
//   { path, from }          it has another name, a file or a folder

// Work is a step being made. Each method does what it says at once, and notes how that is taken back.
class Work {
  constructor(files) {
    this.files = files
    this.notes = []
  }

  async read(path) {
    try {
      return (await this.files.read(at(path))).text ?? ''
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  // put writes a file with no note of it: the caller notes what it changed.
  put = (path, content) => (typeof content === 'string' ? this.files.write({ ...at(path), text: content }) : this.files.put({ ...at(path), data: content }))

  // create makes a file: a text, or bytes. The caller sees to it that there is none of that name.
  async create(path, content) {
    await this.put(path, content)
    this.notes.push({ path, made: true, trash: null })
  }

  async remove(path) {
    const { trash } = await this.files.remove(at(path))
    this.notes.push({ path, made: false, trash })
  }

  async move(path, to) {
    const { folder, path: own } = at(path)
    await this.files.move({ folder, path: own, to: at(to).path })
    this.notes.push({ path: to, from: path })
  }
}

// renamed has every step that knows a file by its old name know it by the new one.
const renamed = (list, from, to, but) => {
  const now = (path) => (path && within(path, from) ? to + path.slice(from.length) : path)
  return list.map((step) => (step === but ? step : { ...step, files: step.files.map((file) => ({ ...file, path: now(file.path), ...(file.from ? { from: now(file.from) } : {}) })) }))
}

// touches is for the steps of one model, which is a folder.
export const touches = (folder) => (step) => step.files.some((file) => within(file.path, folder) || (file.from && within(file.from, folder)))

export class Steps {
  constructor(bridge) {
    this.bridge = bridge
    this.list = []
    this.busy = Promise.resolve() // what changes files waits its turn
  }

  static async open(bridge) {
    const steps = new Steps(bridge)
    await steps.load()
    return steps
  }

  queue(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }

  async load() {
    const { found, value } = await this.bridge.store.get(PLACE)
    this.list = found && Array.isArray(value?.list) ? value.list : []
  }

  async save() {
    let from = this.list.length
    for (let size = 0; from > 0 && size < KEPT; from--) size += JSON.stringify(this.list[from - 1]).length
    // One that is larger than all that is kept cannot be taken back.
    if (from > 0) this.list = this.list.slice(from)
    await this.bridge.store.set({ ...PLACE, value: { list: this.list } })
  }

  // run makes a step: work gets a Work, and may also give notes of its own. It answers the step, or null when nothing
  // changed. What was done before something failed is a step too. title is words, or answers them once it is done, and
  // id the step that this one goes on with.
  run({ title, by, join = null, id = () => null }, work) {
    return this.queue(async () => {
      const own = new Work(this.bridge.files)
      let step = null
      try {
        await work(own)
      } finally {
        if (own.notes.length) {
          // The extension's other page may have added one since.
          await this.load()
          const before = id()
          step = { id: before ?? fresh(), title: typeof title === 'function' ? title() : title, by, join, when: Date.now(), undone: 0, files: own.notes }
          let list = this.list.filter((one) => one.id !== before)
          for (const { path, from } of own.notes) if (from) list = renamed(list, from, path)
          // What was undone in these files cannot be done again on top of this.
          const paths = own.notes.flatMap((note) => [note.path, note.from]).filter(Boolean)
          this.list = [...list.filter((one) => !one.undone || !one.files.some((file) => paths.some((path) => within(file.path, path) || within(path, file.path)))), step]
          await this.save()
        }
      }
      return step
    })
  }

  // undoes is the step that undo would take back, and redoes the one that redo would do again, among those that a
  // filter lets through.
  undoes = (of = () => true) => this.list.findLast((step) => !step.undone && of(step)) ?? null
  redoes = (of = () => true) => this.list.filter((step) => step.undone && of(step)).sort((a, b) => b.undone - a.undone)[0] ?? null

  undo = (of) => this.queue(() => this.go(true, of))
  redo = (of) => this.queue(() => this.go(false, of))

  // go answers the step that was taken, or null with nothing to do.
  async go(back, of) {
    await this.load()
    const step = back ? this.undoes(of) : this.redoes(of)
    if (!step) return null
    const own = new Work(this.bridge.files)
    const files = back ? step.files.toReversed() : step.files
    // First what can fail: every text that has to fit, under the name its file has until the step is taken.
    const fits = new Map()
    const now = new Map()
    for (const [i, file] of files.entries()) {
      if (!file.hunks) continue
      let name = file.path
      for (const { path, from } of files.slice(0, i).reverse()) {
        const [has, had] = back ? [from, path] : [path, from]
        if (from && within(name, has)) name = had + name.slice(has.length)
      }
      const text = now.get(name) ?? (await own.read(name))
      const to = text === null ? null : patch(text, file.hunks, back)
      if (to === null) await this.stuck(step, back, text === null ? `${name} is not there any more` : `${name} was changed since at the same place`)
      now.set(name, to)
      fits.set(file, to)
    }
    for (const file of files) {
      if (file.hunks) await own.put(file.path, fits.get(file))
      else if (file.from) {
        const [has, to] = back ? [file.path, file.from] : [file.from, file.path]
        await own.move(has, to)
        this.list = renamed(this.list, has, to, step)
      } else if (file.made === back) {
        try {
          file.trash = (await this.bridge.files.remove(at(file.path))).trash
        } catch (error) {
          // Somebody deleted it: it is gone, as it should be.
          if (error.kind !== 'unavailable') throw error
        }
      } else {
        try {
          await this.bridge.files.restore({ ...at(file.path), trash: file.trash })
        } catch (error) {
          if (!/^(unavailable|invalid)$/.test(error.kind)) throw error
          await this.stuck(step, back, error.message)
        }
        file.trash = null
      }
    }
    const next = { ...step, undone: back ? Date.now() : 0 }
    this.list = this.list.map((one) => (one.id === step.id ? next : one))
    await this.save()
    return next
  }

  // stuck takes out a step that is in the way of those behind it, and says why it could not be taken.
  async stuck(step, back, why) {
    this.list = this.list.filter((one) => one.id !== step.id)
    await this.save()
    throw new Error(`“${step.title}” cannot be ${back ? 'undone' : 'done again'}: ${why}`)
  }
}

export const missing = gone
