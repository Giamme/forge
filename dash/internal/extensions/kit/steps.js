// steps.js: what was done to a project's files, to take it back: for an extension whose document is files that others
// write too. One list for the project, which the extension's store keeps, so that a page and the AI's tools both add to it
// and each step says who made it: import { Steps } from './~kit/steps.js'.
//
//   const steps = await Steps.open(forge, { folder: 'notes' })
//   await steps.run({ title: 'Rename it', by: 'You' }, (work) => work.move('a.md', 'b.md'))
//   await steps.undo(), await steps.redo()                 // or only what touches a file: steps.undo(touches('b.md'))
//
// An undo takes back what the step did, not what others wrote in the same file since. Each time a step is taken back or
// done again, what it changed is noted anew, with what stands around it by then.
import { diff, merge, patch } from './patch.js'

const PLACE = { key: 'steps', scope: 'project' }
const LATE = 400 // ms after which a file's new name is noted, if a page heard of it before its step was
const KEPT = 600_000 // bytes of steps kept
const ONE = 900_000 // bytes of the newest step: the store takes no more than 1 MB at once
const AT_ONCE = 6 // files read at once
const AGAIN = 5000 // ms until what a file did not get is tried again
export const CLASH = 'Somebody else changed the same place meanwhile: what they wrote stays'

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const gone = (path) => Object.assign(new Error(`${path} is not there any more`), { kind: 'unavailable' })
const within = (path, folder) => path === folder || path.startsWith(`${folder}/`)
// moved is a path once a file, or the folder that it lies in, has another name.
const moved = (path, from, to) => (within(path, from) ? to + path.slice(from.length) : path)

const sizeOf = (step) => new TextEncoder().encode(JSON.stringify(step)).length

// A step is {id, title, by, join, when, undone, files}. What a file of it went through is one of
//   {path, hunks}         its text changed; with much by more than can be kept, and hunks is empty then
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

  // look reads a file as it is now: {text, version}, or null where there is none.
  async look(path) {
    try {
      const { text = '', version } = await this.files.read(this.at(path))
      return { text, version }
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  read = async (path) => (await this.look(path))?.text ?? null

  // has says whether a file is there, also one that is too large to be read here.
  async has(path) {
    try {
      return (await this.look(path)) !== null
    } catch (error) {
      if (error.kind === 'too_large') return true
      throw error
    }
  }

  // put writes a file with no note of it: the caller notes what it changed. The version is that of what was there when
  // somebody looked, '' for none: once the file says something else, put writes nothing and answers false.
  async put(path, text, version) {
    try {
      await this.files.write({ ...this.at(path), text, version })
      return true
    } catch (error) {
      if (error.kind === 'changed') return false
      throw error
    }
  }

  // turn gives a file the text that make answers for the one it has, null for none: {was, text}. When somebody else
  // writes it at the same moment, make is asked again about what they left. The caller notes what it changed.
  async turn(path, make) {
    for (;;) {
      const there = await this.look(path)
      const was = there?.text ?? null
      const text = make(was)
      if (text === was || (await this.put(path, text, there?.version ?? ''))) return { was, text }
    }
  }

  // write gives a file another text. on is the text that it was made from: what somebody else wrote since stays, and the
  // write fails where that is the same place. Without it, the text takes the place of whatever is there.
  async write(path, text, on = null) {
    const { was, text: now } = await this.turn(path, (there) => {
      if (there === null) throw gone(path)
      const next = on === null ? text : merge(on, text, there)
      if (next === undefined) throw new Error(CLASH)
      return next
    })
    // One that this step made comes and goes as a whole.
    if (now !== was && !this.notes.some((note) => note.made && note.path === path)) this.notes.push({ path, hunks: diff(was, now) })
  }

  // placed has put(path) put something at a path, and answers which one: named, or what it says when it is a function,
  // (taken) => a path for which taken(path) is false. put answers false where something is there already: then it is asked
  // for another. A page knows the names in its project from its last look, and the second of two quick presses of a key is
  // before the next one.
  async placed(named, put) {
    const met = new Set()
    for (;;) {
      const path = typeof named === 'function' ? named((one) => met.has(one)) : named
      if (await put(path)) return path
      if (path === named || met.has(path)) throw Object.assign(new Error(`${path} is there already`), { kind: 'invalid' })
      met.add(path)
    }
  }

  // create makes a file and answers its path: a text, bytes, or what a function makes of the path that it got. One that
  // is there already is refused, unless the path is a function that has another name for it (placed).
  async create(named, content) {
    const path = await this.placed(named, async (path) => {
      const own = typeof content === 'function' ? content(path) : content
      if (typeof own === 'string') return this.put(path, own, '')
      if (await this.has(path)) return false
      await this.files.put({ ...this.at(path), data: own })
      return true
    })
    this.notes.push({ path, made: true, trash: null })
    return path
  }

  async remove(path) {
    const { trash } = await this.files.remove(this.at(path))
    this.notes.push({ path, made: false, trash })
  }

  // move gives a file or a folder another name and answers it. For a file the name can be a function (placed).
  async move(path, named) {
    const to = await this.placed(named, async (to) => {
      try {
        await this.files.move({ ...this.at(path), to: this.at(to).path })
        return true
      } catch (error) {
        if (to === named || !(await this.has(to))) throw error
        return false
      }
    })
    this.notes.push({ path: to, from: path })
    return to
  }
}

// renamed has every step that knows a file by its old name know it by the new one, but for the step of the id but.
const renamed = (list, from, to, but = null) => list.map((step) => (step.id === but ? step : { ...step, files: step.files.map((file) => ({ ...file, path: moved(file.path, from, to), ...(file.from ? { from: moved(file.from, from, to) } : {}) })) }))

// stepsIn is the list that the store has, without what is no step.
const stepsIn = (value) => (Array.isArray(value?.list) ? value.list.filter((step) => Array.isArray(step?.files)) : [])

// Stuck is why a step cannot be taken.
class Stuck extends Error {}

// turned is what a text says with a step's change of it taken back, or done again. text is null where there is no file.
function turned({ hunks, much }, path, text, back) {
  if (much) throw new Stuck(`it changed more of ${path} than the app keeps of a step`)
  const to = text === null ? null : patch(text, hunks, back)
  if (to === null) throw new Stuck(text === null ? `${path} is not there any more` : `${path} was changed since at the same place`)
  return to
}

// fits fails where one of a step's texts is in the way of it, before anything is done: each file still has the name that
// it had before the step, or after it.
async function fits(own, files, back) {
  const names = files.map((file, i) => {
    let name = file.path
    if (file.hunks) for (const { path, from } of files.slice(0, i).reverse()) if (from) name = back ? moved(name, from, path) : moved(name, path, from)
    return file.hunks ? name : null
  })
  const paths = [...new Set(names.filter(Boolean))]
  const texts = new Map()
  for (let i = 0; i < paths.length; i += AT_ONCE) await Promise.all(paths.slice(i, i + AT_ONCE).map(async (path) => texts.set(path, await own.read(path))))
  for (const [i, name] of names.entries()) if (name) texts.set(name, turned(files[i], name, texts.get(name), back))
}

// lighter is a step that changed more text than the store takes, with no more of that than where it was: it stands among the
// others, and says why it cannot be taken back once somebody asks for that.
const lighter = (step) => ({ ...step, files: step.files.map((file) => (file.hunks ? { ...file, hunks: [], much: true } : file)) })

// touches lets through the steps that have to do with a file, or with a folder and what is in it.
export const touches = (path) => (step) => step.files.some((file) => within(file.path, path) || (file.from && within(file.from, path)))

// noted has keep note a step that was made, or as much of it as was made before it failed with wrong, which it throws then.
// Where only the noting fails, as on a full disk, it says that the rest is done.
export async function noted(keep, wrong = null) {
  try {
    await keep()
  } catch (error) {
    wrong ??= Object.assign(new Error(`This is done, but undo will not know of it: ${error.message}`, { cause: error }), { kind: error.kind })
  }
  if (wrong) throw wrong
}

// Owed is what the file of an open document did not get, as when the disk is full. The document keeps it, and is among
// steps.owing, until the file has it: again writes it, every few seconds. tell is called when that begins and when it is
// over, and with an error when what was kept is lost after all.
export class Owed {
  constructor(doc, again, tell) {
    Object.assign(this, { doc, again, tell, why: null })
  }

  // is takes the reason why the file did not get the last change, or null when it has all of them.
  is(why) {
    const { doc, why: before } = this
    this.why = why
    clearTimeout(this.waits)
    if (why) this.waits = setTimeout(() => this.again().catch((error) => error !== this.why && this.tell(error)), AGAIN)
    if (!before === !why) return
    doc.steps.owing = why ? [...doc.steps.owing, doc] : doc.steps.owing.filter((one) => one !== doc)
    this.tell()
  }
}

export class Steps {
  // folder is one of the folders that the manifest declares, or "." for the files of its kinds wherever they are. An
  // extension with files in both gives at instead, which says of a path of the project in which of them it is.
  constructor(bridge, { folder = '.', at = (path) => ({ folder, path }) } = {}) {
    this.bridge = bridge
    this.at = at
    this.list = []
    this.known = 0 // how often the list was learned anew
    this.owing = [] // the open documents whose files did not get all of what they say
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

  // load reads the list again. An answer that was on its way while this page learned of a newer list, or wrote one, does
  // not know of that: it is asked for anew then. It never waits for the queue, for what is in the queue may call it.
  async load() {
    for (;;) {
      const { known } = this
      const { value } = await this.bridge.store.get(PLACE)
      if (known === this.known) return this.learn(stepsIn(value))
    }
  }

  learn(list) {
    this.list = list
    this.known++
  }

  // change has work change the list as it is by now: the extension's other pages add to it too, in this window and in
  // others. When one of them was faster, work is done again on what that one left.
  async change(work) {
    let list
    await this.bridge.store.update(PLACE, (value) => {
      this.list = stepsIn(value)
      work()
      const last = this.list.at(-1)
      if (last && sizeOf(last) > ONE) this.list = [...this.list.slice(0, -1), lighter(last)]
      // The newest stays whatever it takes, and of those before it as many as there is room for.
      let from = this.list.length - 1
      for (let size = from >= 0 ? sizeOf(this.list[from]) : 0; from > 0; from--) if ((size += sizeOf(this.list[from - 1])) > KEPT) break
      if (from > 0) this.list = this.list.slice(from)
      list = this.list
      return { list }
    })
    // While it was written, load may have read what was there before.
    this.learn(list)
  }

  // run makes a step: work gets a Work, and may also give notes of its own. It answers the step, or null when nothing
  // changed. What was done before something failed is a step too. title is words, or answers them once it is done, and
  // id the step that this one goes on with.
  run({ title, by, join = null, id = () => null }, work) {
    return this.queue(async () => {
      const own = new Work(this.bridge.files, this.at)
      let step = null
      let wrong = null
      try {
        await work(own)
      } catch (error) {
        wrong = error
      }
      const { notes } = own
      if (notes.length) {
        const before = id()
        step = { id: before ?? fresh(), title: typeof title === 'function' ? title() : title, by, join, when: Date.now(), undone: 0, files: notes }
        const paths = notes.flatMap((note) => [note.path, note.from]).filter(Boolean)
        const keep = () => {
          let list = this.list.filter((one) => one.id !== before)
          for (const { path, from } of notes) if (from) list = renamed(list, from, path)
          // What was undone in these files cannot be done again on top of this.
          this.list = [...list.filter((one) => !one.undone || !one.files.some((file) => paths.some((path) => within(file.path, path) || within(path, file.path)))), step]
        }
        await noted(() => this.change(keep), wrong)
      }
      if (wrong) throw wrong
      return step
    })
  }

  // undoes is the step that undo would take back, and redoes the one that redo would do again, among those that a
  // filter lets through.
  undoes = (of = () => true) => this.list.findLast((step) => !step.undone && of(step)) ?? null
  redoes = (of = () => true) => this.list.filter((step) => step.undone && of(step)).sort((a, b) => b.undone - a.undone)[0] ?? null

  // nowNamed answers the name that a file has by now which had this one: the first of its names for which find(name) finds
  // something, or null. Whoever gave it that name notes the step afterwards, so it is looked for again a little later, but
  // only once where the page itself just did it.
  async nowNamed(path, find, { once = false } = {}) {
    for (const late of once ? [0] : [0, LATE]) {
      if (late) await new Promise((done) => setTimeout(done, late))
      await this.queue(() => this.load())
      for (const name of this.names(path)) if (await find(name)) return name
    }
    return null
  }

  // names are those that a file may have by now which had this one, as far as the steps tell: it or a folder that it lies
  // in was given another, once or several times. All steps tell of it in the names of today, so a later one can come before
  // an earlier one, but each only once.
  names(path) {
    const ways = new Map([[path, []]]) // each name, and the steps that lead to it
    for (const [name, way] of ways) {
      for (const step of this.list) {
        if (way.includes(step)) continue
        for (const file of step.files) {
          const [was, is] = step.undone ? [file.path, file.from] : [file.from, file.path]
          const now = was && is && within(name, was) ? moved(name, was, is) : name
          if (!ways.has(now)) ways.set(now, [...way, step])
        }
      }
    }
    return [...ways.keys()].slice(1)
  }

  undo = (of) => this.queue(() => this.go(true, of))
  redo = (of) => this.queue(() => this.go(false, of))

  // go answers {step, texts: Map(path → what the file says now, null for one that went)}, or null with nothing to do.
  async go(back, of) {
    await this.load()
    const step = back ? this.undoes(of) : this.redoes(of)
    if (!step) return null
    const own = new Work(this.bridge.files, this.at)
    const files = (back ? step.files.toReversed() : step.files).map((file) => ({ ...file }))
    const texts = new Map()
    const moved = []
    try {
      if (files.length > 1) await fits(own, files, back)
      for (const file of files) {
        if (file.hunks) {
          const { was, text } = await own.turn(file.path, (there) => turned(file, file.path, there, back))
          file.hunks = back ? diff(text, was) : diff(was, text)
          texts.set(file.path, text)
        } else if (file.from) {
          const [now, to] = back ? [file.path, file.from] : [file.from, file.path]
          await this.bridge.files.move({ ...this.at(now), to: this.at(to).path })
          moved.push([now, to])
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
            throw /^(unavailable|invalid)$/.test(error.kind) ? new Stuck(error.message) : error
          }
          file.trash = null
          texts.set(file.path, undefined)
        }
      }
    } catch (error) {
      if (!(error instanceof Stuck)) throw error
      // It is in the way of those behind it.
      await this.change(() => void (this.list = this.list.filter((one) => one.id !== step.id)))
      throw new Error(`“${step.title}” cannot be ${back ? 'undone' : 'done again'}: ${error.message}`, { cause: error })
    }
    const next = { ...step, undone: back ? Date.now() : 0, files: back ? files.toReversed() : files }
    await this.change(() => {
      for (const [now, to] of moved) this.list = renamed(this.list, now, to, step.id)
      // Another page may have dropped it, for a change on top of what was undone: done again, it is the last one.
      const kept = this.list.some((one) => one.id === step.id)
      if (kept) this.list = this.list.map((one) => (one.id === step.id ? next : one))
      else if (!back) this.list = [...this.list, next]
    })
    return { step: next, texts }
  }
}
