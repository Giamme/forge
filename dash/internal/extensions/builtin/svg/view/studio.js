// studio.js: what the parts of the page share: the project's drawings and which of them are marked, the results that are
// no files yet, the drawing that is open, and how a change is made and told. gallery.js, details.js, make.js and the
// editor's parts draw it.
import * as acts from '../doc/acts.js'
import { Doc } from '../doc/doc.js'
import { folderOf, HOME, Library, nameOf } from '../doc/library.js'
import { Steps } from '../doc/steps.js'
import { Takes } from '../doc/takes.js'
import { idle, soon } from './soon.js'

export const GROUNDS = [
  { id: 'light', title: 'On light', icon: 'sun' },
  { id: 'dark', title: 'On dark', icon: 'moon' },
]

export class Studio {
  constructor(bridge, { readOnly = false, settings = {}, draw = () => {} } = {}) {
    this.bridge = bridge
    this.readOnly = readOnly
    this.settings = settings
    this.project = undefined // {id, name, root}, or null when none is picked; undefined until the app said
    this.paint = draw
    this.parts = new Set()
    this.frame = 0
    this.ground = 'light' // what the drawings are shown on
    this.checker = false // whether the ground shows where they are see-through
    this.size = 104 // of a drawing in the gallery
    this.sort = 'folder'
    this.tellPicked = soon(() => this.sayPicked(), 200)
    this.clear()
  }

  clear() {
    this.library = null
    this.steps = null
    this.takes = null
    this.loaded = false
    this.place = 'gallery' // or make, edit, engines, compare
    this.shelf = { kind: 'all' } // or {kind: 'folder', path}, {kind: 'takes'}, {kind: 'pictures'}
    this.find = ''
    this.filter = null
    this.marked = new Set() // the paths, or a take's ids, that are picked in the gallery
    this.lead = null // the one of them that keys go on from
    this.doc = null // the drawing that is open
    this.picked = [] // the keys of its elements that are
    this.looking = null // the library whose drawings are being looked over
  }

  // draw has the page drawn again before the next picture. A part is 'canvas' for what lies over it, 'wall' for the
  // drawings in view, 'all' for everything.
  draw(part = 'all') {
    this.parts.add(part)
    this.frame ||= requestAnimationFrame(() => this.now())
  }

  now() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    const { parts } = this
    this.parts = new Set()
    this.paint(parts.has('all') ? 'all' : [...parts][0])
  }

  // ---- the project's drawings

  async start(project) {
    this.clear()
    this.project = project
    this.draw()
    if (!project || project.missing) return
    const [library, steps, takes] = [new Library(this.bridge), new Steps(this.bridge), new Takes(this.bridge)]
    await Promise.all([library.load(), steps.load(), takes.load()])
    if (this.project !== project) return
    Object.assign(this, { library, steps, takes, loaded: true })
    this.draw()
    this.look()
  }

  // look goes over the project's drawings while the page has nothing else to do: what each has in common with the others,
  // and what is wrong with it.
  look() {
    const { library } = this
    if (this.looking === library) return
    this.looking = library
    const step = async () => {
      if (library !== this.library) return
      const next = library.entries.filter((entry) => !library.known(entry)).slice(0, 24)
      if (!next.length) {
        this.looking = null
        this.draw()
        return
      }
      await Promise.all(next.map((entry) => library.text(entry).catch(() => {})))
      const until = performance.now() + 24
      for (const entry of next) {
        // One that cannot be read is known to be so.
        await library.facts(entry).catch(() => (library.one(entry).facts = { traits: null, problems: [{ id: 'reads', lamp: 'fail', say: 'It cannot be read' }] }))
        if (performance.now() > until) break
      }
      this.drawSoon()
      idle(step)
    }
    idle(step)
  }

  drawSoon = soon(() => this.draw(), 250)

  // reload takes in what changed in the project's files.
  async reload() {
    const { library } = this
    if (!library) return
    const changed = await library.load()
    if (library !== this.library) return
    if (this.doc) await this.follow()
    if (!changed) return
    this.marked = new Set([...this.marked].filter((id) => library.entry(id) || this.takes.get(id) || library.pictures.some((one) => one.path === id)))
    this.look()
    this.draw()
  }

  // entries are the marked drawings that are files, in the gallery's order.
  get entries() {
    return this.library?.entries.filter((entry) => this.marked.has(entry.path)) ?? []
  }

  // folder is where something new goes: the folder that shows, that of what is marked, or the project's own.
  get folder() {
    if (this.shelf.kind === 'folder') return this.shelf.path
    const [entry] = this.entries
    return entry ? entry.folder : this.home
  }

  get home() {
    return this.library?.home(this.settings.folder) ?? HOME
  }

  mark(ids, lead = [...ids].at(-1) ?? null) {
    this.marked = new Set(ids)
    this.lead = lead
    this.draw()
    this.tellPicked()
  }

  // show brings files into view in the gallery, marked.
  show(paths, { place = true } = {}) {
    if (place) this.go('gallery')
    const folders = new Set(paths.map(folderOf))
    const { shelf } = this
    if (shelf.kind !== 'all' && !(shelf.kind === 'folder' && folders.size === 1 && folders.has(shelf.path))) this.shelf = folders.size === 1 ? { kind: 'folder', path: folderOf(paths[0]) } : { kind: 'all' }
    this.find = ''
    this.filter = null
    this.mark(paths)
    this.reveal = paths[0]
  }

  // ---- places

  go(place) {
    if (this.place === place) return
    if (this.place === 'edit' && place !== 'edit') this.leave()
    this.place = place
    this.draw()
    this.tellPicked()
  }

  async open(path) {
    const doc = await Doc.open(this.steps, path)
    this.leave()
    this.doc = doc
    this.place = 'edit'
    this.marked = new Set([path])
    this.lead = path
    this.draw()
    this.tellPicked()
    return doc
  }

  leave() {
    this.doc?.show(null)
    this.doc = null
    this.picked = []
  }

  // follow takes in what somebody else wrote in the open drawing's file.
  async follow() {
    const { doc } = this
    if (!(await doc.follow())) {
      if (doc === this.doc) {
        this.go('gallery')
        await this.bridge.ui.toast({ title: `${nameOf(doc.path)} is not there any more`, lamp: 'amber' })
      }
      return
    }
    if (doc.changed && doc === this.doc) {
      this.keep()
      this.draw()
    }
  }

  // ---- what is picked in the open drawing

  get nodes() {
    const { doc, picked } = this
    return doc?.drawing ? picked.map((key) => doc.drawing.get(key)).filter(Boolean) : []
  }

  pick(keys) {
    const next = [...new Set(keys)].filter((key) => this.doc?.drawing.get(key))
    this.held = null
    this.picked = next
    this.draw()
    this.tellPicked()
  }

  keep() {
    const there = this.picked.filter((key) => this.doc?.drawing.get(key))
    this.held = null
    if (there.length !== this.picked.length) this.pick(there)
  }

  // sayPicked writes down what the person has before them, for the AI's tools to work on.
  sayPicked() {
    const { project, bridge, doc } = this
    if (!project || !this.loaded) return
    const value = { place: this.place, ...(doc ? { open: doc.path, picked: this.picked.length ? this.names() : [] } : { marked: this.entries.slice(0, 60).map((entry) => entry.path), takes: this.takes.list.filter((take) => this.marked.has(take.id)).map((take) => take.id), folder: this.shelf.kind === 'folder' ? this.shelf.path : null }) }
    const said = `${project.id} ${JSON.stringify(value)}`
    if (said === this.told) return
    this.told = said
    bridge.store.set({ key: 'picked', scope: 'project', value }).catch(() => {}) // the panel is closing
  }

  names = () => []

  // ---- changes

  // can says that something may be changed; what a person asked for otherwise says why not.
  must() {
    if (this.readOnly) throw new Error('The app runs read-only: nothing can be changed')
  }

  // act does something to files, and takes in what came of it.
  async act(work) {
    this.must()
    const done = await work({ steps: this.steps, library: this.library })
    await this.reload()
    this.draw()
    return done
  }

  acts = acts

  // attempt runs what a person asked for, and says what went wrong.
  async attempt(work) {
    try {
      return await work()
    } catch (error) {
      this.fail(error)
      return undefined
    }
  }

  fail(error) {
    this.draw()
    if (error?.kind === 'cancelled') return
    this.bridge.ui.toast({ title: error?.message ?? String(error), lamp: 'red' }).catch(() => {})
  }

  say = (title, description, lamp = 'green') => this.bridge.ui.toast({ title, description, lamp }).catch(() => {})

  // back takes the last step back, or does it again: that of the open drawing, or of any in the gallery.
  async back(undo = true) {
    this.held = null
    const { doc } = this
    const step = doc ? await (undo ? doc.undo() : doc.redo()) : (await this.steps[undo ? 'undo' : 'redo']())?.step
    this.keep()
    await this.reload()
    if (step && !doc) {
      const there = step.files.map((file) => (undo ? (file.from ?? file.path) : file.path)).filter((path) => this.library.entry(path))
      if (there.length) this.mark(there)
    }
    this.draw()
    return step
  }

  get canBack() {
    const { doc, steps } = this
    return { undo: !!(doc ? doc.undoes : steps?.undoes()), redo: !!(doc ? doc.redoes : steps?.redoes()) }
  }
}
