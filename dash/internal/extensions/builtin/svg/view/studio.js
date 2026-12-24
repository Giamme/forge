// studio.js: what the parts of the page share: the project's drawings and which of them are marked, the results that are
// no files yet, the drawing that is open, and how a change is made and told. gallery.js, details.js, make.js and the
// editor's parts draw it.
import { Steps } from '../~kit/steps.js'
import * as acts from '../doc/acts.js'
import { Aside } from '../doc/aside.js'
import { Doc } from '../doc/doc.js'
import { betterOn } from '../doc/inks.js'
import { folderOf, HOME, Library, nameOf } from '../doc/library.js'
import { isShape, kindOf, viewOf } from '../doc/measure.js'
import { called, rename, selectorOf } from '../doc/names.js'
import { Asks } from '../doc/asks.js'
import { Takes } from '../doc/takes.js'
import { Ground } from './ground.js'
import { idle, soon } from './soon.js'

export const YOU = 'You'

const SAID = 60 // of what is picked that an AI is told by name
const SENT = 400 // of the drawings that another page of the studio is to show
const SMALL = 64 // units of an icon's longer side: its grid shows unless somebody put it away

export const LOOKS = ['select', 'hand'] // the tools that change nothing
export const GROUNDS = [
  { id: 'light', title: 'On light', icon: 'sun' },
  { id: 'dark', title: 'On dark', icon: 'moon' },
]

export class Studio {
  #shelf = null

  constructor(bridge, { readOnly = false, draw = () => {} } = {}) {
    this.bridge = bridge
    this.aside = new Aside(bridge.worker && (() => bridge.worker('./doc/worker.js', { name: 'drawings' })))
    this.locked = readOnly // whether the app lets nothing be changed
    this.project = undefined // {id, name, root}, or null when none is picked; undefined until the app said
    this.paint = draw
    this.parts = new Set()
    this.frame = 0
    this.ground = 'light' // what the drawings are shown on
    this.under = new Ground(this) // what the open one is shown on
    this.checker = false // whether the ground shows where they are see-through
    this.size = 104 // of a drawing in the gallery
    this.iconSize = 64 // of an icon of the set
    this.many = 4 // how many ideas an AI draws from words
    this.by = 'tracer' // or model, ai: who draws a picture again
    this.sort = 'folder'
    this.canvas = null // of the editor, once the page has one
    this.code = null // its field for the code
    this.pane = 'layers' // or code: what the left pane of the editor shows
    this.grid = null // as somebody chose, or null: it shows on what is as small as an icon
    this.keylines = false
    this.snaps = true
    this.moves = true // whether what is animated in a drawing runs
    this.ring = { many: 5, inner: 0.5 } // of the last polygon or star: its corners, and how deep they are cut
    this.theirs = null // what an AI does meanwhile (theirs.js), once the page has it
    this.tab = null // the drawing that the page is open for alone (tab.js); null in the page that has them all
    this.last = true // whether this is the page of the studio that the person came to last
    this.follows = true // whether the view goes along with that
    this.design = null // the app's extension for boards, {title, icon}, while it is on
    this.went = 0 // how often the page has gone somewhere: what comes late leaves a person where they went since
    this.tellPicked = soon(() => this.sayPicked(), 200)
    this.clear()
  }

  // shelf is what the gallery shows of the project.
  get shelf() {
    return this.#shelf
  }
  set shelf(to) {
    this.#shelf = to
    this.went++
  }

  clear() {
    this.library = null
    this.steps = null
    this.takes = null
    this.asks = null
    this.running = null // whether the agent of the chat is at work; null until the app has said it
    this.loaded = false
    this.place = 'gallery' // or make, edit, engines
    this.shelf = { kind: 'all' } // or {kind: 'folder', path}, {kind: 'takes'}, {kind: 'pictures'}
    this.find = ''
    this.filter = null
    this.marked = new Set() // the paths, or a take's ids, that are picked in the gallery
    this.lead = null // the one of them that keys go on from
    this.chose = 0 // how often somebody marked something there
    this.turns = 0 // how many things were begun that mark what comes of them (leading),
    this.led = 0 // and which of them did so last
    this.doc = null // the drawing that is open
    this.picked = [] // the keys of its elements that are
    this.tool = 'select'
    this.stop = 0 // which stop of a gradient is picked
    this.over = null // the key of the one under the pointer
    this.gesture = null // what a hand is doing on the canvas
    this.editing = null // the text whose words are being written: {key, end, lay}
    this.marks = [] // what somebody else has just changed: {id, keys, by}
    this.brush = null // the key of the shape that was picked last: the next one is painted as it is
    this.twin = null // the copies that were made last, and what they are of: {made, of}, keys
    this.looking = null // the library whose drawings are being looked over
  }

  // readOnly says that nothing can be changed: anywhere, or in a drawing that does not read, but in its code.
  get readOnly() {
    return this.locked || !!this.doc?.drawing.problem
  }

  // draw has the page drawn again before the next picture: all of it, or only 'canvas', what lies over that.
  draw(part = 'all') {
    this.parts.add(part)
    this.frame ||= requestAnimationFrame(() => this.now())
  }

  // now draws at once what was asked for, and part.
  now(part = 'canvas') {
    this.parts.add(part)
    cancelAnimationFrame(this.frame)
    this.frame = 0
    const { parts } = this
    this.parts = new Set()
    this.paint(parts.has('all') ? 'all' : 'canvas')
  }

  // ---- the project's drawings

  async start(project) {
    this.clear()
    this.project = project
    this.draw()
    if (!project || project.missing) return
    const own = this.bridge.for(project) // what is still on its way when another one is picked goes to this one
    const [library, steps, takes, asks] = [new Library(own, this.aside), new Steps(own), new Takes(own), new Asks(own)]
    await Promise.all([library.load(), steps.load(), takes.load(), asks.load()])
    if (this.project !== project) return
    Object.assign(this, { library, steps, takes, asks, loaded: true })
    this.draw()
    this.survey()
  }

  // survey goes over the project's drawings while the page has nothing else to do: what each has in common with the others,
  // and what is wrong with it. A page for one drawing asks that of those beside it.
  survey() {
    const { library, tab } = this
    if (this.looking === library) return
    this.looking = library
    const step = async () => {
      if (library !== this.library) return
      const next = library.entries.filter((entry) => !library.known(entry) && (!tab || entry.folder === folderOf(tab.name))).slice(0, 24)
      if (!next.length) {
        this.looking = null
        this.draw()
        return
      }
      await library.survey(next)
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
    await (this.doc ? this.follow() : this.tab?.show())
    if (!changed) return
    this.marked = new Set([...this.marked].filter((id) => library.entry(id) || this.takes.get(id) || library.pictures.some((one) => one.path === id)))
    this.survey()
    this.draw()
  }

  get isGrid() {
    if (this.grid !== null || !this.doc) return !!this.grid
    const { width, height } = viewOf(this.doc.shown)
    return Math.max(width, height) <= SMALL
  }

  // entries are the marked drawings that are files, in the gallery's order.
  get entries() {
    return this.library?.entries.filter((entry) => this.marked.has(entry.path)) ?? []
  }

  // fileOf is the file that a result became, while it is there.
  fileOf = (take) => (take.kept ? this.library.entry(take.kept) : null)

  // pictureOf is the picture that a result was drawn from: one of the project's, or {name, take} where a copy was kept of
  // another; null where there is none, or no more.
  pictureOf = (take) => (take.from && this.library.pictures.find((one) => one.path === take.from)) || (take.copied || take.picture ? { name: take.from, take } : null)

  // folder is where something new goes: the folder that shows, that of what is marked, or the project's own.
  get folder() {
    if (this.shelf.kind === 'folder') return this.shelf.path
    const [entry] = this.entries
    return entry ? entry.folder : this.home
  }

  get home() {
    return this.library?.home ?? HOME
  }

  mark(ids, lead = [...ids].at(-1) ?? null) {
    this.marked = new Set(ids)
    this.chose++
    this.lead = lead
    this.draw()
    this.tellPicked()
  }

  // shows says whether a file is on the shelf that the gallery has open.
  shows = (path) => this.shelf.kind === 'all' || (this.shelf.kind === 'folder' && this.shelf.path === folderOf(path))

  // show brings files into view in the gallery, marked.
  show(paths, { place = true, mark = true } = {}) {
    if (this.tab) return void this.attempt(() => this.tab.home({ files: paths.slice(0, SENT) }))
    if (place) this.go('gallery')
    if (!paths.every(this.shows)) this.shelf = new Set(paths.map(folderOf)).size === 1 ? { kind: 'folder', path: folderOf(paths[0]) } : { kind: 'all' }
    this.find = ''
    this.filter = null
    if (mark) this.mark(paths)
    this.reveal = paths[0]
    this.draw()
  }

  // lookIn shows what the gallery has in a folder, or all of it.
  lookIn(folder) {
    if (this.tab) return void this.attempt(() => this.tab.home({ folder }))
    this.go('gallery')
    this.shelf = folder ? { kind: 'folder', path: folder } : { kind: 'all' }
    this.find = ''
    this.filter = null
    this.draw()
  }

  // showTakes brings results into view, marked.
  showTakes(ids, { mark = true } = {}) {
    if (this.tab) return void this.attempt(() => this.tab.home({ takes: ids }))
    this.go('gallery')
    this.shelf = { kind: 'takes' }
    this.find = ''
    if (mark) this.mark(ids)
    this.reveal = ids[0]
    this.draw()
  }

  // ---- places

  // go is how a person gets to a place. The tab of a drawing has none but that: the others are the page's.
  go(place) {
    if (this.tab) this.attempt(() => this.tab.home())
    else this.turnTo(place)
  }

  turnTo(place) {
    if (this.place === place) return
    if (this.place === 'edit' && place !== 'edit') this.leave()
    this.went++
    this.place = place
    this.draw()
    this.sayPicked()
    // The app looks at the files of a project now and then, and of a large one seldom: the wall shows what is there now.
    if (place === 'gallery') this.attempt(() => this.reload())
  }

  // open shows a drawing on the canvas, unless the person went somewhere else before it was read.
  async open(path) {
    if (this.tab && !this.tab.is(path)) return this.tab.other(path)
    const went = ++this.went
    const doc = await Doc.open(this.steps, path, (error) => (error ? this.fail(error) : this.draw()))
    if (went !== this.went) return doc
    this.leave()
    this.doc = doc
    this.under.take(betterOn(doc.drawing), path)
    this.place = 'edit'
    this.marked = new Set([path])
    this.lead = path
    this.draw()
    this.sayPicked()
    return doc
  }

  leave() {
    if (!this.doc) return
    this.use('select')
    this.doc.show(null)
    Object.assign(this, { doc: null, picked: [], over: null, gesture: null, marks: [], brush: null, twin: null })
  }

  // use takes up a tool; what the one before was at is ended first.
  use(tool) {
    const { canvas, editing } = this
    editing?.end(true)
    if (canvas?.pen.works) canvas.pen.end()
    canvas?.points.pick([])
    if (this.readOnly && !LOOKS.includes(tool)) return
    this.tool = tool
    this.over = null
    this.draw()
  }

  // follow takes in what somebody else wrote in the open drawing's file, and stays with a drawing that gets another name.
  async follow() {
    const { doc } = this
    const { path } = doc
    if (!(await doc.follow()) && !(await this.renamed(doc, path))) {
      if (doc !== this.doc) return
      this.turnTo('gallery')
      if (this.tab) this.tab.lost()
      else if (doc !== this.stepping) await this.bridge.ui.toast({ title: `${nameOf(doc.path)} is not there any more`, lamp: 'amber' })
      return
    }
    if (doc.changed && doc === this.doc) {
      this.keep()
      this.draw()
    }
  }

  // renamed has a drawing that is not where it was be where it is now, and answers whether it is anywhere.
  async renamed(doc, was) {
    const { library, steps } = this
    const to = doc.path === was && (await steps.nowNamed(was, async (path) => (await library.load(), library.entry(path)), { once: doc === this.stepping }))
    if (to && doc.path === was) this.moved(doc, to)
    if (doc.path === was || !(await doc.follow())) return false
    doc.changed = true // its name is another
    return true
  }

  // moved has a drawing go on under another path. On the canvas it stays where it is, and on the ground that it was on.
  moved(doc, path) {
    if (this.canvas?.path === doc.path) this.canvas.path = path
    if (this.under.of === doc.path) this.under.of = path
    if (this.tab?.is(doc.path)) this.tab.name = path
    doc.path = path
    if (doc !== this.doc) return
    this.marked = new Set([path])
    this.lead = path
  }

  // ---- what is picked in the open drawing

  get nodes() {
    const { doc, picked } = this
    return doc?.drawing ? picked.map((key) => doc.drawing.get(key)).filter(Boolean) : []
  }

  pick(keys) {
    const next = [...new Set(keys)].filter((key) => this.doc?.drawing.get(key))
    this.held = null
    if (next.join() !== this.picked.join()) this.stop = 0
    this.picked = next
    // The next shape is painted as what was picked last (doc/brush.js).
    this.brush = next.findLast((key) => {
      const node = this.doc.drawing.get(key)
      return isShape(node) || kindOf(node) === 'text'
    }) ?? this.brush
    this.draw()
    this.tellPicked()
  }

  keep() {
    const there = this.picked.filter((key) => this.doc?.drawing.get(key))
    this.held = null
    if (there.length !== this.picked.length) this.pick(there)
  }

  // sayPicked writes down what the person has before them, for the AI's tools to work on: the first of many, and how many.
  // Another drawing is said at once, or an AI that asks in the same moment hears of the one before; picks wait a little.
  // Of several pages the one that they came to last says it.
  sayPicked() {
    const { project, bridge, doc } = this
    if (!project || !this.loaded || !this.last) return
    const value = doc
      ? { place: this.place, open: doc.path, picked: this.nodes.slice(0, SAID).map((node) => selectorOf(doc.drawing, node)), many: this.picked.length }
      : { place: this.place, marked: this.entries.slice(0, SAID).map((entry) => entry.path), many: this.marked.size, takes: this.takes.list.filter((take) => this.marked.has(take.id)).map((take) => take.id), folder: this.shelf.kind === 'folder' ? this.shelf.path : null }
    const said = `${project.id} ${JSON.stringify(value)}`
    if (said === this.told) return
    this.told = said
    bridge.store.set({ key: 'picked', scope: 'project', value }).catch(() => {}) // the panel is closing
  }

  // here is told that the person came to this page, or that they went to another one of the studio's, which says from then
  // on what they have before them.
  here(last) {
    this.last = last
    if (!last) return
    this.told = null
    this.sayPicked()
  }

  called = (keys = this.picked) => called(keys.map((key) => this.doc.drawing.get(key)).filter(Boolean))

  // step is how far an arrow key moves something: what can be seen in a drawing of this size.
  get step() {
    const { width, height } = viewOf(this.doc.drawing)
    return Math.max(width, height) <= 64 ? 0.5 : 1
  }

  // ---- changes

  // commit makes a draft what the open drawing says, as one step; pick are the keys that are picked from then on.
  commit(draft, title, { pick, join } = {}) {
    this.must()
    const saved = this.doc.commit(draft, { title, by: YOU, join })
    if (pick) this.pick(pick)
    else this.keep()
    this.draw()
    saved?.then(() => this.draw(), (error) => this.fail(error))
    return saved
  }

  // edit makes what work does to a draft what the open drawing says; live only shows it, while a hand is on a control.
  edit(title, work, { live = false, ...how } = {}) {
    this.must()
    if (this.readOnly) throw new Error('The file does not read: its code comes first')
    const draft = this.doc.draft()
    work(draft)
    if (!live) return this.commit(draft, title, how)
    this.doc.show(draft.drawing)
    return this.draw('canvas')
  }

  // renameFile gives the open drawing's file another name.
  async renameFile(name) {
    const { doc } = this
    if (!name || name === nameOf(doc.path)) return this.draw()
    this.must()
    await doc.saved
    const { path: was } = doc
    const path = await acts.rename(this, was, name, YOU)
    if (doc.path === was) this.moved(doc, path)
    this.draw()
    return this.reload()
  }

  // rename gives an element of the open drawing another name.
  rename(key, words) {
    this.must()
    const draft = this.doc.draft()
    const name = rename(draft, key, words)
    if (name === null) return this.draw()
    return this.commit(draft, name ? `Rename to ${name}` : 'Take the name away')
  }

  // turn puts the drawings on the other ground, check shows where they are see-through.
  turn() {
    this.ground = this.ground === 'dark' ? 'light' : 'dark'
    this.draw()
  }

  check() {
    this.checker = !this.checker
    this.draw()
  }

  // look says which element something points at, on the canvas and in the layers.
  look(key) {
    if (this.over === key) return
    this.over = key
    this.draw('canvas')
  }

  // can says that something may be changed; what a person asked for otherwise says why not.
  must() {
    if (this.locked) throw new Error('The app runs read-only: nothing can be changed')
  }

  // act does something to files, and takes in what came of it. to makes of its answer the paths that are marked then.
  async act(work, to) {
    this.must()
    const lead = to && this.leading()
    const done = await work({ steps: this.steps, library: this.library })
    await this.reload()
    lead?.(to(done))
    this.draw()
    return done
  }

  // leading is asked as something begins that ends with what comes of it marked. That it marks unless a person has marked
  // something else meanwhile, or has opened a drawing, and never what has gone again: of two that are done at once, such
  // as a new name and its undo, what the one that was begun last says holds, whichever of them the page hears of last.
  leading() {
    const { library, chose } = this
    const turn = ++this.turns
    return (paths) => {
      if (this.doc || library !== this.library || chose !== this.chose || turn < this.led) return
      this.led = turn
      this.mark(paths)
      this.chose = chose
    }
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

  // unwritten says why the file of a drawing did not get what was changed in it, for as long as it does not have it.
  get unwritten() {
    return this.steps?.owing[0]?.owed.why ?? null
  }

  fail(error) {
    this.draw()
    // What a file did not get stands in a line of its own.
    if (error?.kind === 'cancelled' || this.steps?.owing.some((doc) => doc.owed.why === error)) return
    this.bridge.ui.toast({ title: error?.message ?? String(error), lamp: 'red' }).catch(() => {})
  }

  say = (title, description, lamp = 'green') => this.bridge.ui.toast({ title, description, lamp }).catch(() => {})

  // back takes the last step back, or does it again: that of the open drawing, or of any in the gallery. A page whose one
  // drawing is gone has the steps of that.
  async back(undo = true) {
    this.held = null
    const { doc, tab } = this
    const lead = this.leading()
    if (undo && !doc && this.threw) {
      const back = await this.takes.back()
      return this.mark(back.map((take) => take.id))
    }
    this.stepping = doc // the person knows where its file went, if this takes it away
    this.code?.leave()
    const step = doc ? await (undo ? doc.undo() : doc.redo()) : (await this.steps[undo ? 'undo' : 'redo'](tab?.own))?.step
    this.keep()
    // What it did to the open drawing shows; anything else is read again.
    const only = doc && step?.files.every((file) => file.hunks && file.path === doc.path)
    if (!only) await this.reload()
    this.stepping = null
    if (step && !doc && !tab) {
      const there = step.files.map((file) => (undo ? (file.from ?? file.path) : file.path)).filter((path) => this.library.entry(path))
      if (there.length) lead(there)
    }
    this.draw()
    return step
  }

  // threw says whether the last thing done was to throw results away.
  get threw() {
    return !this.tab && !!this.takes?.thrown && this.takes.thrown > (this.steps.undoes()?.when ?? 0)
  }

  get canBack() {
    const { doc, steps, tab } = this
    return { undo: doc ? !!doc.undoes : this.threw || !!steps?.undoes(tab?.own), redo: !!(doc ? doc.redoes : steps?.redoes(tab?.own)) }
  }
}
