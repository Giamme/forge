// desk.js: a project's drawings as an AI works on them. The background page keeps a project's library at hand for a while,
// takes one call after the other, and says in the studio, if that is open, what was done.
import { Steps } from '../~kit/steps.js'
import { Draft } from '../doc/drawing.js'
import { fileName, Library, nameOf } from '../doc/library.js'
import { lockIn, locksOf } from '../doc/lock.js'
import { selectorOf } from '../doc/names.js'
import { find } from '../doc/style.js'
import { Takes } from '../doc/takes.js'
import { lineOf as placeOf } from '../doc/xml.js'
import { clip, homeOf, listed } from './words.js'

const IDLE = 300_000 // ms after which a project that nobody asks for is put away
const MARKED = 12 // changes that the studio points at

export class Desk {
  // aside is where the work goes that takes a while (doc/aside.js).
  constructor(aside) {
    this.aside = aside
    this.benches = new Map() // a project's root -> Bench
  }

  // on does some work in the project that a call is for, once nobody else is at it: work gets the project's Bench.
  async on(call, work) {
    const project = await call.project.get()
    if (!project) throw new Error('The app knows no project here.')
    const { root } = project
    if (!this.benches.has(root)) this.benches.set(root, new Bench(project, this))
    const bench = this.benches.get(root)
    return bench.turn(async () => {
      clearTimeout(bench.idle)
      try {
        await bench.open(call)
        return await work(bench)
      } finally {
        bench.idle = setTimeout(() => this.benches.delete(root), IDLE)
      }
    })
  }
}

// Bench is a project on the desk.
class Bench {
  constructor(project, { aside }) {
    this.project = project
    this.library = new Library(null, aside)
    this.steps = new Steps(null)
    this.takes = new Takes(null)
    this.busy = Promise.resolve()
  }

  turn(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }

  async open(call) {
    const { library, steps, takes } = this
    this.call = call
    this.by = call.by || 'An AI'
    for (const one of [library, steps, takes]) one.bridge = call
    const [{ found, value }] = await Promise.all([call.store.get({ key: 'picked', scope: 'project' }), library.load(), steps.load(), takes.load()])
    this.picked = found ? value : null // what the person has before them, as Studio.sayPicked writes it down
  }

  // ---- finding things

  // inside is a path from the project's folder, also of one that was said from the disk's, or as if the project were all
  // of it: /src/icons.
  inside(said) {
    const plain = (path) => String(path).trim().replaceAll('\\', '/')
    const [path, root] = [plain(said), plain(this.project.root).replace(/\/$/, '')]
    const here = `${path.toLowerCase()}/`.startsWith(`${root.toLowerCase()}/`)
    const own = (here ? path.slice(root.length) : path).replace(/^(\.?\/)+/, '').replace(/\/+$/, '')
    const parts = own.split('/')
    const absolute = !here && /^(\/|[a-z]:)/i.test(path)
    if (parts.includes('..') || (absolute && !this.library.entries.some((entry) => entry.path.startsWith(`${parts[0]}/`)))) throw new Error(`${said} is not in the project, whose folder is ${this.project.root}.`)
    return own
  }

  // entry is a drawing, by its path, or by its name where only one is called so. Without either it is the one that the
  // person has open.
  entry(said) {
    const { library, picked } = this
    if (said === undefined) {
      const before = library.entry(picked?.open ?? (picked?.marked?.length === 1 ? picked.marked[0] : ''))
      if (before) return before
      throw new Error('Say which drawing: the user has none open.')
    }
    const path = this.inside(said)
    const own = library.entry(path) ?? library.entry(`${path}.svg`)
    if (own) return own
    const words = [nameOf(path).toLowerCase(), fileName(path.split('/').at(-1))]
    const named = path.includes('/') ? [] : library.entries.filter((entry) => words.includes(entry.name.toLowerCase()))
    if (named.length === 1) return named[0]
    if (named.length) throw new Error(`${named.length} drawings are called ${said}: ${listed(named.map((entry) => entry.path))}. Say which one, by its path.`)
    const near = library.entries.filter((entry) => words.some((word) => entry.name.toLowerCase().includes(word) || (entry.name.length > 2 && word.includes(entry.name.toLowerCase()))))
    throw new Error(`There is no drawing ${said}. ${near.length ? `Near it: ${listed(near.map((entry) => entry.path), 8)}.` : 'The tool drawings lists them.'}`)
  }

  // entries are drawings by their paths, their names and their folders. Without any it is what the person has marked,
  // or open.
  entries({ drawings, folder }) {
    const { library, picked } = this
    const of = (path) => library.entries.filter((entry) => entry.folder === path || entry.path.startsWith(`${path}/`))
    if (folder !== undefined) {
      const path = this.inside(folder)
      const all = path && path !== '.' ? of(path) : library.entries
      if (!all.length) throw new Error(`There are no drawings in ${homeOf(path)}. ${library.folders.length ? `They are in ${listed(library.folders.map((one) => homeOf(one.path)))}.` : 'The project has none yet: draw makes one.'}`)
      return all
    }
    if (drawings?.length) {
      return [...new Set(drawings.flatMap((said) => {
        const path = this.inside(said).replace(/\/\*(\.svg)?$/, '')
        const all = library.entry(path) ? [] : of(path)
        return all.length ? all : [this.entry(said)]
      }))]
    }
    const before = (picked?.open ? [picked.open] : (picked?.marked ?? [])).map((path) => library.entry(path)).filter(Boolean)
    if (!before.length) throw new Error('Say which drawings, or a folder: the user has none open or marked.')
    if (picked.many > before.length && !picked.open) throw new Error(`The user has ${picked.many} drawings marked: say which, or their folder.`)
    return before
  }

  // folder is where something goes: the one that was said, or the project's own for drawings.
  folder(said) {
    return said === undefined ? this.library.home : this.inside(said).replace(/^\.$/, '')
  }

  picture(said) {
    const { pictures } = this.library
    const path = this.inside(said)
    const found = pictures.find((one) => one.path === path) ?? pictures.filter((one) => one.path.split('/').at(-1).toLowerCase() === path.toLowerCase())
    if (found.path) return found
    if (found.length === 1) return found[0]
    if (found.length) throw new Error(`${found.length} pictures are called ${said}: ${listed(found.map((one) => one.path))}. Say which one, by its path.`)
    throw new Error(`There is no picture ${said} in the project. ${pictures.length ? `It has ${listed(pictures.map((one) => one.path), 20)}.` : 'It has none: put a PNG, JPEG, WebP, GIF or AVIF into its files.'}`)
  }

  take(id) {
    const found = this.takes.get(id)
    if (found) return found
    throw new Error(`There is no result ${id}. ${this.takes.list.length ? `They are ${listed(this.takes.list.map((take) => take.id))}.` : 'None waits.'}`)
  }

  // asked is what a person asked for on the page that makes drawings from words: {id, words, …}; null for an id that
  // nobody knows.
  async asked(id) {
    const { found, value } = await this.call.store.get({ key: 'asks', scope: 'project' })
    return (found && value.find((one) => one.id === id)) || null
  }

  async drawing(entry) {
    const drawing = await this.library.drawing(entry)
    if (!drawing.problem) return drawing
    throw new Error(`${entry.path} does not read. ${this.fault(drawing)} Write it anew with draw, replace true.`)
  }

  // fault is why a text is no drawing.
  fault = ({ text, problem }) => `Line ${placeOf(text, problem.at).line}: ${problem.say}.`

  // keys are the elements of a drawing that a selector finds; there is one at least.
  keys(drawing, selector) {
    const nodes = find(drawing, selector)
    if (!nodes) throw new Error(`${selector} is not a CSS selector that is understood here.`)
    if (nodes.length) return nodes.map((node) => node.key)
    const ids = [...drawing.elements.values()].flatMap((node) => node.attrs.filter((one) => one.name === 'id').map((one) => `#${one.value}`))
    throw new Error(`Nothing in it fits ${selector}. ${ids.length ? `It has ${listed(ids, 20)}. ` : ''}The tool read says what is there, each with a selector.`)
  }

  // key is the only element that a selector finds.
  key(drawing, selector) {
    const keys = this.keys(drawing, selector)
    if (keys.length === 1) return keys[0]
    throw new Error(`${selector} fits ${keys.length} elements. Say which one: ${listed(keys.map((key) => selectorOf(drawing, drawing.get(key))), 6)}.`)
  }

  // ---- changing things

  // mind refuses a change of elements that the user locked; whole, also of one that holds a locked one, for a change that
  // takes along what is in it.
  mind(drawing, keys, { whole = false } = {}) {
    for (const node of keys.map((key) => drawing.get(key)).filter(Boolean)) {
      const lock = locksOf(node)[0] ?? (whole ? lockIn(node) : null)
      if (lock) throw new Error(`${selectorOf(drawing, lock)} is locked: the user wants it left as it is. Nothing was changed. Leave it out, or ask them to unlock it.`)
    }
  }

  // change makes a change of one drawing as one step: work gets a Draft, and answers the keys of what it changed. What
  // comes of it is {path, drawing, keys}, or null when nothing did.
  async change(entry, title, work) {
    const drawing = await this.drawing(entry)
    const draft = new Draft(drawing)
    const keys = ((await work(draft)) ?? []).filter((key) => draft.get(key))
    if (draft.drawing.text === drawing.text) return null
    const { path } = entry
    await this.steps.run({ title: clip(title, 80), by: this.by }, (step) => step.write(path, draft.drawing.text, drawing.text))
    await this.library.load()
    // The drawing itself is shown as changed only where none of its elements is.
    const inside = keys.filter((key) => key !== draft.drawing.root.key)
    const shown = (inside.length ? inside : keys).slice(0, MARKED)
    this.tell(title, { marks: [{ path, refs: shown.map((key) => selectorOf(draft.drawing, draft.get(key))) }] })
    return { path, drawing: draft.drawing, keys }
  }

  // act does something to files, by one of doc/acts.js, and takes in what came of it. more is for tell.
  async act(title, work, more = {}) {
    const done = await work({ steps: this.steps, library: this.library }, this.by)
    await this.library.load()
    const paths = done.changed ?? done.paths ?? []
    if (paths.length || !done.changed) this.tell(typeof title === 'function' ? title(paths) : title, { marks: paths.slice(0, 200).map((path) => ({ path, refs: [] })), ...more })
    return done
  }

  // tell has the studio, if it is open, show what was done and by whom. icons is the drawing that an app's were made of.
  tell(title, { marks = [], takes = [], ...icons } = {}) {
    this.call.bus.send({ topic: 'done', data: { project: this.project.id, by: this.by, title, marks, takes, ...icons } }).catch(() => {}) // it is closed
  }
}
