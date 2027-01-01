// studio.js: what the parts of the page share: the project's models, the one that is open, what is picked in it, the
// clip that plays, and how a change is made and told. wall.js, stage.js, outliner.js, inspector.js and timeline.js
// draw it.
import * as acts from '../doc/acts.js'
import { placeIn } from '../anim/clip.js'
import { poseOf } from '../anim/pose.js'
import { Doc } from '../doc/doc.js'
import { change, outermost, setKey } from '../doc/edit.js'
import { FILES, Library, baseOf } from '../doc/library.js'
import { atRest, filesOf, find, trackOf, walk, withRest } from '../doc/scene.js'
import { Steps } from '../doc/steps.js'
import { Bench } from '../geo/bench.js'
import { Builder } from '../geo/build.js'
import { Heights } from '../geo/picture.js'
import { clamp } from '../geo/vec.js'
import { Shelf } from '../in/files.js'
import { Coats, Hands } from '../paint/coats.js'
import { Pictures } from './pictures.js'
import { soon } from './soon.js'

export const YOU = 'You'
const SAID = 60 // of what is picked that an AI is told by name

export const TOOLS = {
  select: { title: 'Pick', icon: 'mouse-pointer', keys: 'V' },
  move: { title: 'Move', icon: 'move-3d', keys: 'G' },
  turn: { title: 'Turn', icon: 'rotate-3d', keys: 'R' },
  size: { title: 'Size', icon: 'scale-3d', keys: 'S' },
}

export class Studio {
  constructor(bridge, { readOnly = false, draw = () => {} } = {}) {
    this.bridge = bridge
    this.locked = readOnly // whether the app lets nothing be changed
    this.project = undefined // { id, name, root }, or null when none is picked; undefined until the app said
    this.paint = draw
    this.parts = new Set()
    this.frame = 0
    this.stage = null // the view, once the page has one
    this.ways = null // how it is worked on: as objects, or one body by its mesh, a brush or paint (ways.js), once the page has it
    this.theirs = null // what an AI does meanwhile (theirs.js), once the page has it
    this.tab = null // what the page is open for alone (tab.js); null in the page that has the wall
    this.ready = null // { name, data }: a file that was made and waits for a press to be saved (files.js)
    this.wanted = null // { why, went, choose }: what did not come in without the folder that it lies in (files.js)
    this.bench = new Bench(() => bridge.worker('./geo/worker.js', { name: 'joins' }))
    this.shelf = new Shelf((path) => this.library.bytes(path), () => bridge.worker('./in/worker.js', { name: 'files' }), () => (this.scene ? filesOf(this.scene) : []))
    this.heights = new Heights((path) => this.library.bytes(path), () => this.draw('panes')) // pictures that brushes press in
    this.builder = new Builder({
      join: (tree, scene) => this.bench.join(tree, scene.materials),
      load: (...of) => this.shelf.load(...of),
      make: (name, order) => this.bench.make(name, order),
      pictures: this.heights,
      changed: (name) => this.built(name),
    })
    this.pictures = new Pictures((path) => this.library.bytes(path), () => this.built()) // those on materials
    this.hands = new Hands(() => bridge.worker('./paint/worker.js', { name: 'paint' }))
    this.coats = new Coats(this.builder, { bytesOf: (path) => this.library.bytes(path), hands: this.hands, changed: () => this.built(), quick: true })
    // How a person likes the page; it is kept.
    this.tool = 'move'
    this.mode = 'material'
    this.grid = true
    this.snaps = true
    this.own = false // whether the handles lie along the object's own sides
    this.pane = 'objects' // or materials: what the left pane shows
    this.map = null // the map of a texture that shows alone (flat.js), or null for all of it
    this.hold = null // how the tools of each way to work are set (ways.js)
    this.follows = true // whether the view goes along with an AI
    this.last = true // whether this is the page of Model that the person came to last
    this.went = 0 // how often the page has gone somewhere: what comes late leaves a person where they went since
    this.coming = null // the path of a 3D file that takes a while to open
    this.tellPicked = soon(() => this.sayPicked(), 200)
    this.clear()
  }

  clear() {
    this.library = null
    this.steps = null
    this.running = null // whether the agent of the chat is at work; null until the app has said it
    this.loaded = false
    this.place = 'wall' // or edit
    this.find = ''
    this.images = null // the pictures of the project, once something asked for them
    this.marked = new Set() // the paths that are picked on the wall
    this.markings = 0 // how often somebody marked some there
    this.turns = 0 // how many things were begun that mark what comes of them (leading),
    this.led = 0 // and which of them did so last
    this.close()
  }

  close() {
    this.doc = null // the model that is open
    this.picked = [] // the names of its objects that are
    this.over = null // the name of the one under the pointer
    this.look = null // the material that is picked in the pane of materials
    this.gesture = null // what a hand is doing in the view
    this.marks = [] // what somebody else has just changed: names
    this.clip = null // the clip whose timeline is open; without one the model is shown at rest
    this.time = 0
    this.playing = null // { from, at }: since when it plays, and from which time
    this.record = false // whether every move by hand sets a key
    this.keys = [] // the keys that are picked in the timeline
    this.open_ = new Set() // the groups that are open in the outliner
  }

  // readOnly says that nothing can be changed: anywhere, in a model whose file does not read, or in one that only shows.
  get readOnly() {
    return this.locked || !!this.doc?.problem || !!this.doc?.fixed
  }

  // showMap has one map of the textures show alone, on the bodies and laid flat, or all of them again.
  showMap(map) {
    this.map = map
    this.stage?.update()
    this.tellPicked()
    this.draw()
  }

  // draw has the page drawn again before the next picture: all of it, only its 'panes', or only what goes along with the
  // 'view'.
  draw(part = 'all') {
    this.parts.add(part)
    this.frame ||= requestAnimationFrame(() => this.now())
  }

  // now draws at once what was asked for, and part.
  now(part = 'view') {
    this.parts.add(part)
    cancelAnimationFrame(this.frame)
    this.frame = 0
    const { parts } = this
    this.parts = new Set()
    this.paint(['all', 'panes', 'view'].find((one) => parts.has(one)))
  }

  // ---- the project's models

  async start(project) {
    this.clear()
    this.project = project
    this.draw()
    if (!project || project.missing) return
    const own = this.bridge.for(project) // what is still on its way when another one is picked goes to this one
    const [library, steps] = [new Library(own), new Steps(own)]
    Object.assign(library, { heard: (paths) => this.forget(paths), learned: () => this.draw() })
    await Promise.all([library.load(), steps.load()])
    if (this.project !== project) return
    Object.assign(this, { library, steps, loaded: true })
    this.draw()
    this.attempt(() => this.stock?.open(own, steps)) // which nothing waits for
  }

  // openLook has the pane of materials show one of the scene's.
  openLook(name) {
    this.pick([])
    Object.assign(this, { pane: 'materials', look: name })
    this.draw()
  }

  // forget lets go of what was read of files that are others now, and has the view show what they are.
  forget(paths) {
    this.library?.forget(paths)
    const bodies = this.shelf.forget(paths)
    if (bodies.length) this.builder.forget(bodies)
    const [pictures, coats, heights] = [this.pictures.forget(paths), this.coats.forget(paths), this.heights.forget(paths)]
    if (pictures || coats || bodies.length || heights) this.stage?.update()
  }

  // reload takes in what changed in the project's files. paths are those that are known to have: a project may hold more
  // files than the library lists.
  async reload(paths = []) {
    const { library } = this
    if (!library) return
    this.forget(paths)
    const changed = await library.load()
    if (library !== this.library) return
    await (this.doc ? this.follow() : this.tab?.show())
    if (!changed) return
    this.marked = new Set([...this.marked].filter((path) => library.model(path) || library.file(path)))
    this.draw()
  }

  mark(paths) {
    this.markings++
    this.marked = new Set(paths)
    this.draw()
    this.tellPicked()
  }

  // ---- places

  // go is how a person gets to a place. The tab of one model has no wall: that is the page's.
  go(place) {
    if (this.tab && place === 'wall') this.attempt(() => this.tab.home())
    else this.turnTo(place)
  }

  turnTo(place) {
    if (this.place === place) return
    if (this.place === 'edit') this.leave()
    this.went++
    this.place = place
    this.draw()
    this.tellPicked()
  }

  // open shows a model, unless the person went somewhere else before it was read.
  async open(path) {
    if (this.tab && !this.tab.is(path)) return this.tab.other(path)
    const went = ++this.went
    const doc = await Doc.open(this.steps, path)
    return went === this.went ? this.enter(doc) : null
  }

  // enter shows a model that was read; or one that only shows: as a run left it (versions.js), or a 3D file (viewed.js).
  // Like all that opens one it answers with what is open then: null when the person went elsewhere meanwhile.
  enter(doc) {
    this.leave()
    this.doc = doc
    this.place = 'edit'
    this.marks = doc.marks ?? []
    this.marked = new Set([doc.one?.path ?? doc.folder].filter((path) => this.library.model(path)))
    this.pictures.clear()
    this.builder.begin()
    this.coats.begin()
    this.stage?.begin(doc)
    this.draw()
    this.tellPicked()
    return doc
  }

  leave() {
    if (!this.doc) return
    this.gesture?.cancel()
    this.ways?.leave()
    this.doc.show(null)
    this.stage?.end()
    this.close()
  }

  // follow takes in what somebody else wrote in the open model's file, and stays with a model that gets another name.
  async follow() {
    const { doc } = this
    const unread = doc.good === null
    if (!(await doc.follow())) {
      if (doc.fixed || !(await this.renamed(doc))) {
        if (doc !== this.doc) return
        this.turnTo('wall')
        if (this.tab) this.tab.lost()
        else if (doc !== this.stepping) await this.bridge.ui.toast({ title: `${doc.name} is not there any more`, lamp: 'amber' })
        return
      }
      if (doc === this.doc) this.marked = new Set([doc.folder])
      doc.changed = true
    }
    if (doc.changed && doc === this.doc) {
      // One that reads at last is looked at like one that was just opened.
      if (unread && !doc.problem) this.stage?.begin(doc)
      this.keep()
      this.draw()
    }
  }

  // renamed has a model that is not where it was be where it is now, and answers whether it is anywhere.
  async renamed(doc) {
    const { library, steps } = this
    const to = await steps.nowNamed(doc.folder, async (path) => (await library.load(), library.model(path)), { once: doc === this.stepping })
    if (!to) return false
    doc.folder = to
    if (this.tab) this.tab.name = to
    return doc.follow()
  }

  // built is told that a body is ready that took a while, or a picture on a material.
  built() {
    this.stage?.update()
    this.draw()
  }

  // ---- what is picked

  get scene() {
    return this.doc?.shown ?? null
  }

  // objects are the picked ones, in the order they were picked.
  get objects() {
    const { scene } = this
    return scene ? this.picked.map((name) => find(scene, name)?.object).filter(Boolean) : []
  }

  // tops leaves out what lies in something else that is picked too.
  get tops() {
    return this.scene ? outermost(this.scene, this.picked) : []
  }

  pick(names, { add = false } = {}) {
    const { scene } = this
    if (!scene) return
    const wanted = (Array.isArray(names) ? names : [names]).filter(Boolean)
    const next = add ? [...this.picked.filter((one) => !wanted.includes(one)), ...wanted.filter((one) => !this.picked.includes(one))] : wanted
    this.picked = [...new Set(next)].filter((name) => find(scene, name))
    // The outliner opens the groups that they lie in.
    for (const name of this.picked) for (const { name: group } of find(scene, name).path) this.open_.add(group)
    this.stage?.changed('picked')
    this.draw()
    this.tellPicked()
  }

  // keep lets go of what is not there any more.
  keep() {
    const { doc } = this
    const there = this.picked.filter((name) => find(doc.scene, name))
    if (this.look && !doc.scene.materials[this.look]) this.look = null
    if (this.clip && !doc.scene.clips[this.clip]) this.showClip(Object.keys(doc.scene.clips)[0] ?? null)
    if (there.length !== this.picked.length) this.pick(there)
    this.stage?.update()
    this.builder.again()
  }

  // sayPicked writes down what the person has before them, for the AI's tools to work on: the first of many, and how many.
  // Of several pages the one that they came to last says it.
  sayPicked() {
    const { project, bridge, doc, stage } = this
    if (!project || !this.loaded || !this.last) return
    const value = doc
      ? { ...(doc.told ?? { place: 'edit', open: doc.folder }), picked: this.picked.slice(0, SAID), many: this.picked.length, look: this.look, clip: this.clip, time: this.clip ? Math.round(this.time * 1000) / 1000 : null, view: stage?.told ?? null, map: this.map, texture: this.texturing?.told ?? null }
      : { place: 'wall', marked: [...this.marked].slice(0, SAID), many: this.marked.size }
    const said = `${project.id} ${JSON.stringify(value)}`
    if (said === this.told) return
    this.told = said
    bridge.store.set({ key: 'picked', scope: 'project', value }).catch(() => {}) // the panel is closing
  }

  // here is told that the person came to this page, or that they went to another one of Model's, which says from then on
  // what they have before them.
  here(last) {
    this.last = last
    if (!last) return
    this.told = null
    this.tellPicked()
  }

  // called is what is picked, in words.
  called = (names = this.picked) => (names.length === 0 ? 'nothing' : names.length === 1 ? names[0] : `${names.length} objects`)

  // ---- the clip

  // pose is where the open clip has everything now, or null at rest.
  get pose() {
    const clip = this.clip && this.scene?.clips[this.clip]
    return this.scene ? poseOf(this.scene, clip || null, this.time) : null
  }

  showClip(name) {
    this.playing = null
    this.clip = name
    this.keys = []
    this.time = 0
    this.stage?.changed('pose')
    this.draw()
    this.tellPicked()
  }

  // show brings something of the open model before the person: objects, picked; a movement, which plays; from a side,
  // { turn, lift }, or as a camera sees it, by its name. Anybody may ask for it, so what is not there is passed over.
  show({ objects, clip, view }) {
    const { scene, stage } = this
    if (!scene) return
    const there = [objects ?? []].flat().filter((name) => find(scene, name))
    if (there.length) this.pick(there)
    if (Object.hasOwn(scene.clips, clip ?? '')) {
      if (this.clip !== clip) this.showClip(clip)
      if (!this.playing) this.play(true)
    }
    if (typeof view === 'string') return void (find(scene, view)?.object.camera && stage?.lookThrough(view))
    const side = { ...(Number.isFinite(view?.turn) ? { turn: view.turn % 360 } : {}), ...(Number.isFinite(view?.lift) ? { lift: clamp(view.lift, -90, 90) } : {}) }
    if (there.length || Object.keys(side).length) stage?.fit(there.length ? there : null, side)
  }

  play(on = !this.playing) {
    const { scene } = this
    if (!scene) return
    if (!this.clip) this.clip = Object.keys(scene.clips)[0] ?? null
    if (!this.clip) return
    const clip = scene.clips[this.clip]
    if (on && this.time >= clip.length && clip.play !== 'swing') this.time = 0
    this.playing = on ? { from: performance.now(), at: this.time } : null
    this.stage?.changed('pose')
    this.draw()
    if (!on) this.tellPicked()
  }

  // tick is told that time goes on while a clip plays; it answers whether it still does.
  tick(now) {
    const { playing, scene } = this
    const clip = playing && scene?.clips[this.clip]
    if (!clip) return false
    const seconds = playing.at + (now - playing.from) / 1000
    if (clip.play === 'once' && seconds >= clip.length) {
      this.time = clip.length
      this.play(false)
      return false
    }
    this.time = seconds % (clip.length * (clip.play === 'swing' ? 2 : 1))
    return true
  }

  seek(time) {
    const clip = this.scene?.clips[this.clip]
    if (!clip) return
    this.playing = null
    this.time = Math.min(Math.max(time, 0), clip.length)
    this.stage?.changed('pose')
    this.draw()
    this.tellPicked()
  }

  // at is where an object stands in its group now: as it is, or as the open clip has it.
  at(name, field) {
    const object = this.scene && find(this.scene, name)?.object
    return object ? (this.pose?.[name]?.[field] ?? atRest(object, field)) : trackOf(field).of
  }

  // moves says whether a field of an object moves in the open clip, so that a hand on it sets a key.
  moves = (name, field) => !!this.clip && (this.record || !!this.scene.clips[this.clip]?.tracks[name]?.[field])

  // placed is a scene in which an object stands elsewhere: { position, rotation, scale }, any of them. In a clip that
  // moves it, that is a key at the time that shows.
  placed(scene, name, fields) {
    let next = scene
    const still = {}
    for (const [field, value] of Object.entries(fields)) {
      if (this.moves(name, field)) next = setKey(next, this.clip, name, field, placeIn(next.clips[this.clip], this.time), value)
      else Object.assign(still, withRest({ ...find(next, name).object, ...still }, field, value))
    }
    return Object.keys(still).length ? change(next, name, still) : next
  }

  // ---- changes

  // commit makes a scene what the open model says, as one step; pick are the names that are picked from then on, and files
  // what it is made of besides (Doc.commit).
  commit(scene, title, { pick, join, files } = {}) {
    this.must()
    const saved = this.doc.commit(scene, { title, by: YOU, join, files })
    if (pick) this.pick(pick)
    this.keep()
    this.draw()
    // The view may have asked for a file before it was there.
    saved?.then(() => (files?.length && this.forget(files.map(([path]) => path)), this.draw()), (error) => this.fail(error))
    return saved
  }

  // edit makes what work does to the scene what the open model says; live only shows it, while a hand is on a control. Who has
  // the next scene already gives it to commit, and has asked ways.hurry before they made it, or attempt.
  edit(title, work, { live = false, ...how } = {}) {
    this.must()
    this.ways?.hurry()
    if (this.doc.problem) throw new Error('The file does not read: mend it first')
    const next = work(this.doc.scene)
    if (!live) return this.commit(next, title, how)
    this.doc.show(next)
    this.stage?.update()
    return this.draw()
  }

  // must says that something of the open model may be changed; what a person asked for otherwise says why not.
  must() {
    this.may()
    if (this.doc?.fixed) throw new Error(this.doc.why)
  }

  // may says so of the project, whatever is open.
  may() {
    if (this.locked) throw new Error('The app runs read-only: nothing can be changed')
  }

  // act does something to files, and takes in what came of it. to makes of its answer the paths that are marked on the wall
  // then.
  async act(work, to) {
    this.may()
    const lead = to && this.leading()
    const done = await work({ steps: this.steps, library: this.library })
    await this.reload()
    lead?.(to(done))
    this.draw()
    return done
  }

  // leading is asked as something begins, and answers what marks on the wall what came of it. Who marked something else
  // meanwhile keeps that, and of several things the one that began last says what is marked: an undo, say, that was
  // pressed while a model still got its name.
  leading() {
    const { library, markings } = this
    const turn = ++this.turns
    return (paths) => {
      if (this.doc || library !== this.library || markings !== this.markings || turn < this.led) return
      this.led = turn
      this.mark(paths)
      this.markings = markings
    }
  }

  acts = acts

  // attempt runs what a person asked for, and says what went wrong.
  async attempt(work) {
    try {
      this.ways?.hurry()
      return await work()
    } catch (error) {
      this.fail(error)
      return undefined
    }
  }

  fail(error) {
    this.doc?.show(null)
    if (this.doc) this.keep()
    this.draw()
    if (error?.kind === 'cancelled') return
    const text = error?.message ?? String(error)
    // A path keeps its letters.
    this.bridge.ui.toast({ title: /^[^\s/]*[/.]\S/.test(text) ? text : text[0].toUpperCase() + text.slice(1), lamp: 'red' }).catch(() => {})
  }

  say = (title, description, lamp = 'green') => this.bridge.ui.toast({ title, description, lamp }).catch(() => {})

  // back takes the last step back, or does it again: that of the open model, or of any on the wall, where the models that
  // it was about are marked then. One that got another name has the one before again, and the other way round. A tab whose
  // model is gone has the steps of that one.
  async back(undo = true) {
    const { ending } = this.ways?.hand ?? {}
    if (ending) await ending // a stroke that is just being written down is the last thing done
    if (undo && this.ways?.drops()) return null // what was only begun goes first
    if (this.ways) this.ways.told = null // what was said of the step that goes
    const { doc, tab } = this
    const lead = this.leading()
    this.gesture?.cancel()
    this.stepping = doc // the person knows where its file went, if this takes it away
    const step = doc ? await (undo ? doc.undo() : doc.redo()) : (await this.steps[undo ? 'undo' : 'redo'](tab?.own))?.step
    await this.reload()
    this.stepping = null
    if (step && !doc) lead(step.files.flatMap(({ path, from }) => [path.replace(/\/scene\.json$/, ''), from]).filter((path) => path && this.library.model(path)))
    this.draw()
    return step
  }

  get canBack() {
    const { doc, steps, tab } = this
    return { undo: Boolean(this.ways?.hand?.begun) || !!(doc ? doc.undoes : steps?.undoes(tab?.own)), redo: !!(doc ? doc.redoes : steps?.redoes(tab?.own)) }
  }

  // ---- asking

  // rows are the objects of the scene with how deep they lie, those of closed groups left out.
  get rows() {
    const out = []
    if (this.scene) {
      walk(this.scene, (object, parent, depth) => {
        out.push({ object, parent, depth })
        return this.open_.has(object.name)
      })
    }
    return out
  }

  // findImages reads which pictures the project has, for a material to have one on it, or a brush: the last one first, as a
  // menu has only so many of them.
  async findImages() {
    const { library } = this
    const { entries } = await library.list({ folder: '.', kinds: ['png', 'jpg', 'jpeg', 'webp', 'svg'] })
    if (library === this.library) this.images = entries.filter((one) => !one.dir).sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0)).map((one) => one.path)
  }

  // photos are those of them that have pixels of their own: a drawing can be pressed on, and is no picture of a material.
  get photos() {
    return (this.images ?? []).filter((path) => !/\.svg$/i.test(path))
  }

  // heard is told by the app which files of the project are others now: once the pictures were looked up, one that came since is
  // among them, and one that went is not. None of them named means that it cannot say.
  async heard(paths) {
    if (!this.images || (paths.length && !paths.some((path) => /\.(png|jpe?g|webp|svg)$/i.test(path)))) return
    await this.findImages()
    this.draw('panes')
  }

  isFile = (path) => FILES.includes(path.slice(path.lastIndexOf('.') + 1).toLowerCase())
  baseOf = baseOf
}
