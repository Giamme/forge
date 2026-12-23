// steps.js: what was done to a project's files, to take it back: for an extension whose document is files that others
// write too. One list for the project, which the extension's store keeps, so that a page and the AI's tools both add to it
// and each step says who made it: import { Steps } from './~kit/steps.js'.
//
//   const steps = await Steps.open(forge, { folder: 'notes' })
//   await steps.run({ title: 'Rename it', by: 'You' }, (work) => work.move('a.md', 'b.md'))
//   await steps.undo(), await steps.redo()                 // or only what touches a file: steps.undo(touches('b.md'))
//
// An undo takes back what the step did, not what others wrote in the same file since.
import { diff, patch } from './patch.js'

const PLACE = { key: 'steps', scope: 'project' }
const KEPT = 600_000 // characters of steps kept

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const gone = (path) => Object.assign(new Error(`${path} is not there any more`), { kind: 'unavailable' })
const within = (path, folder) => path === folder || path.startsWith(`${folder}/`)
// moved is a path once a file, or the folder that it lies in, has another name.
const moved = (path, from, to) => (within(path, from) ? to + path.slice(from.length) : path)

// A step is {id, title, by, join, when, undone, files}. What a file of it went through is one of
//   {path, hunks}         its text changed
//   {path, made, trash}   it came (made) or went, a folder with all that is in it; trash is where it is while it is not
//                         there, by the name the app gave
//   {path, from}          it has another name, a file or a folder

// Work is a step being made. Each method does what it says at once, and notes how that is taken back.
class Work {
  constructor(files, at) {
    this.files = files
    this.at = at
    this.notes = []
  }

  async read(path) {
    try {
      return (await this.files.read(this.at(path))).text ?? ''
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  // has says whether a file is there, also one that is too large to be read here.
  async has(path) {
    try {
      return (await this.read(path)) !== null
    } catch (error) {
      if (error.kind === 'too_large') return true
      throw error
    }
  }

  // put writes a file, a text or bytes, with no note of it: the caller notes what it changed.
  put = (path, content) => (typeof content === 'string' ? this.files.write({ ...this.at(path), text: content }) : this.files.put({ ...this.at(path), data: content }))

  async write(path, text) {
    const was = await this.read(path)
    if (was === null) throw gone(path)
    if (was === text) return
    await this.put(path, text)
    // One that this step made comes and goes as a whole.
    if (!this.notes.some((note) => note.made && note.path === path)) this.notes.push({ path, hunks: diff(was, text) })
  }

  // create makes a file: a text, or bytes. One that is there already is refused.
  async create(path, content) {
    if (await this.has(path)) throw Object.assign(new Error(`${path} is there already`), { kind: 'invalid' })
    await this.put(path, content)
    this.notes.push({ path, made: true, trash: null })
  }

  async remove(path) {
    const { trash } = await this.files.remove(this.at(path))
    this.notes.push({ path, made: false, trash })
  }

  async move(path, to) {
    await this.files.move({ ...this.at(path), to: this.at(to).path })
    this.notes.push({ path: to, from: path })
  }
}

// renamed has every step that knows a file by its old name know it by the new one.
const renamed = (list, from, to, but) => list.map((step) => (step === but ? step : { ...step, files: step.files.map((file) => ({ ...file, path: moved(file.path, from, to), ...(file.from ? { from: moved(file.from, from, to) } : {}) })) }))

// touches lets through the steps that have to do with a file, or with a folder and what is in it.
export const touches = (path) => (step) => step.files.some((file) => within(file.path, path) || (file.from && within(file.from, path)))

export class Steps {
  // folder is one of the folders that the manifest declares, or "." for the files of its kinds wherever they are. An
  // extension with files in both gives at instead, which says of a path of the project in which of them it is.
  constructor(bridge, { folder = '.', at = (path) => ({ folder, path }) } = {}) {
    this.bridge = bridge
    this.at = at
    this.list = []
    this.busy = Promise.resolve() // what changes files waits its turn
  }

  static async open(bridge, how) {
    const steps = new this(bridge, how)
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
    if (from > 0) this.list = this.list.slice(from)
    await this.bridge.store.set({ ...PLACE, value: { list: this.list } })
  }

  // run makes a step: work gets a Work, and may also give notes of its own. It answers the step, or null when nothing
  // changed. What was done before something failed is a step too. title is words, or answers them once it is done, and
  // id the step that this one goes on with.
  run({ title, by, join = null, id = () => null }, work) {
    return this.queue(async () => {
      const own = new Work(this.bridge.files, this.at)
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

  // go answers {step, texts: Map(path → what the file says now, null for one that went)}, or null with nothing to do.
  async go(back, of) {
    await this.load()
    const step = back ? this.undoes(of) : this.redoes(of)
    if (!step) return null
    const own = new Work(this.bridge.files, this.at)
    const texts = new Map()
    const files = back ? step.files.toReversed() : step.files
    // First what can fail: every text that has to fit, under the name its file has until the step is taken.
    const fits = new Map()
    for (const [i, file] of files.entries()) {
      if (!file.hunks) continue
      let name = file.path
      for (const { path, from } of files.slice(0, i).reverse()) if (from) name = back ? moved(name, from, path) : moved(name, path, from)
      const now = texts.get(name) ?? (await own.read(name))
      const to = now === null ? null : patch(now, file.hunks, back)
      if (to === null) await this.stuck(step, back, now === null ? `${name} is not there any more` : `${name} was changed since at the same place`)
      texts.set(name, to)
      fits.set(file, to)
    }
    texts.clear()
    for (const file of files) {
      if (file.hunks) {
        await own.put(file.path, fits.get(file))
        texts.set(file.path, fits.get(file))
      } else if (file.from) {
        const [now, to] = back ? [file.path, file.from] : [file.from, file.path]
        await this.bridge.files.move({ ...this.at(now), to: this.at(to).path })
        this.list = renamed(this.list, now, to, step)
        texts.set(now, null)
        texts.set(to, undefined)
      } else if (file.made === back) {
        try {
          file.trash = (await this.bridge.files.remove(this.at(file.path))).trash
        } catch (error) {
          // Somebody deleted it: it is gone, as it should be.
          if (error.kind !== 'unavailable') throw error
        }
        texts.set(file.path, null)
      } else {
        try {
          await this.bridge.files.restore({ ...this.at(file.path), trash: file.trash })
        } catch (error) {
          if (!/^(unavailable|invalid)$/.test(error.kind)) throw error
          await this.stuck(step, back, error.message)
        }
        file.trash = null
        texts.set(file.path, undefined)
      }
    }
    const next = { ...step, undone: back ? Date.now() : 0 }
    this.list = this.list.map((one) => (one.id === step.id ? next : one))
    await this.save()
    return { step: next, texts }
  }

  // stuck takes out a step that is in the way of those behind it, and says why it could not be taken.
  async stuck(step, back, why) {
    this.list = this.list.filter((one) => one.id !== step.id)
    await this.save()
    throw new Error(`“${step.title}” cannot be ${back ? 'undone' : 'done again'}: ${why}`)
  }
}
