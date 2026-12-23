// desk.js: a project's models as an AI works on them. The background page keeps a project's library at hand for a while,
// takes one call after the other, and says in the page, if that is open, what was done.
import { check, fresh } from '../doc/check.js'
import { Doc } from '../doc/doc.js'
import { FILES, Library, baseOf } from '../doc/library.js'
import { Steps, touches } from '../doc/steps.js'
import { Bench as Joins } from '../geo/bench.js'
import { Builder, placed } from '../geo/build.js'
import { Shelf } from '../in/files.js'
import { Stamps } from '../out/stamp.js'
import { Painter } from '../view/painter.js'
import { Pictures } from '../view/pictures.js'
import { Space } from './place.js'
import { clip, listed } from './words.js'

const IDLE = 300_000 // ms after which a project that nobody asks for is put away
const MARKED = 12 // changes that the page points at

export class Desk {
  // worker starts a worker of the extension's (forge.worker).
  constructor({ worker }) {
    this.worker = worker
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
        bench.idle = setTimeout(() => {
          this.benches.delete(root)
          bench.dispose()
        }, IDLE)
      }
    })
  }
}

// Bench is a project on the desk.
export class Bench {
  constructor(project, { worker }) {
    this.project = project
    this.library = new Library(null)
    this.steps = new Steps(null)
    this.busy = Promise.resolve()
    this.joins = new Joins(() => worker('./geo/worker.js', { name: 'joins' }))
    this.shelf = new Shelf((path) => this.library.bytes(path))
    this.builder = new Builder({ join: (tree, scene) => this.joins.join(tree, scene.materials), load: (path, part) => this.shelf.load(path, part) })
    this.pictures = new Pictures((path) => this.library.bytes(path), () => {})
    this.stamps = new Stamps((file, many) => this.library.bytes(file.path, many))
    this.last = new Map() // who -> the model they worked on last
    this.checked = null // { scene, found }: what the check said last
  }

  turn(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }

  async open(call) {
    const { library, steps } = this
    this.call = call
    this.by = call.by || 'An AI'
    library.bridge = call
    steps.bridge = call
    const before = new Map(library.files.map((one) => [one.path, one.modified]))
    const [{ found, value }] = await Promise.all([call.store.get({ key: 'picked', scope: 'project' }), library.load(), steps.load()])
    this.picked = found ? value : null // what the person has before them, as Studio.sayPicked writes it down
    // A 3D file that is another now is read anew.
    for (const { path, modified } of library.files) {
      if (!before.has(path) || before.get(path) === modified) continue
      this.shelf.forget(path)
      this.builder.forget()
    }
  }

  // painter takes the pictures; null where the window has no WebGL.
  get painter() {
    if (this.brush === undefined) {
      try {
        this.brush = new Painter()
      } catch {
        this.brush = null
      }
    }
    return this.brush
  }

  dispose() {
    this.joins.dispose()
    this.pictures.forget()
    this.brush?.dispose()
    this.brush = undefined
  }

  // ---- finding things

  // model is a model of the library, by its name, its title or its path. Without one it is the one that the person has
  // open, or that this AI worked on last; where those are two it has to be said. One that is only looked at may also be
  // the only one there is.
  model(said, { reads = false } = {}) {
    const { library, picked, last, by } = this
    if (said !== undefined) {
      const found = library.find(said)
      if (found) return found
      const words = String(said).toLowerCase()
      const near = library.models.filter(({ name }) => name.includes(words) || words.includes(name))
      throw new Error(`There is no model ${said}. ${library.models.length ? `There ${near.length === 1 || library.models.length === 1 ? 'is' : 'are'} ${listed((near.length ? near : library.models).map((one) => one.name), 20)}.` : 'The project has none yet: create makes one.'}`)
    }
    const open = library.model(picked?.open ?? '')
    const own = library.model(last.get(by) ?? '')
    if (open && own && open !== own) throw new Error(`Say which model: the user has ${open.name} open, and you worked on ${own.name} last.`)
    const found = open ?? own ?? (reads && library.models.length === 1 ? library.models[0] : null)
    if (found) return found
    throw new Error(library.models.length ? `Say which model: there ${library.models.length === 1 ? 'is' : 'are'} ${listed(library.models.map((one) => one.name), 20)}.` : 'The project has no models yet: create makes one.')
  }

  // doc opens a model, and has its bodies ready.
  async doc(said, { reads = false, broken = false } = {}) {
    const model = this.model(said, { reads })
    const doc = await Doc.open(this.steps, model.path)
    if (doc.problem && !broken) throw new Error(`${doc.path} does not read: ${doc.problem}. create with replace true writes it anew.`)
    if (!reads) this.last.set(this.by, model.path)
    await this.builder.ready(doc.scene)
    return doc
  }

  file(said, kinds) {
    const path = String(said).trim().replaceAll('\\', '/').replace(/^(\.?\/)+/, '')
    const { files } = this.library
    const found = files.find((one) => one.path === path) ?? files.filter((one) => one.name.toLowerCase() === baseOf(path).toLowerCase())
    if (found.path) return found.path
    if (found.length === 1) return found[0].path
    if (found.length) throw new Error(`${found.length} files are called ${baseOf(path)}: ${listed(found.map((one) => one.path))}. Say which one, by its path.`)
    // Drawings and pictures are not listed: whether one is there shows when it is read.
    if (kinds.some((kind) => !FILES.includes(kind) && path.toLowerCase().endsWith(`.${kind}`))) return path
    throw new Error(`There is no file ${said} that Model reads. ${files.length ? `The project has ${listed(files.map((one) => one.path), 20)}.` : 'The project has no .glb, .gltf or .obj.'}`)
  }

  // person is how the person looks at a model, when it is the one they have open.
  person = (doc) => (this.picked?.open === doc.folder ? this.picked : null)

  space = (doc, pose) => new Space(doc.scene, this.builder, pose)

  // measured is what a line about a whole model says of its size.
  measured(scene) {
    const parts = placed(scene, this.builder)
    const bodies = parts.filter(({ made }) => made?.mesh.index.length)
    return { box: new Space(scene, this.builder).around(scene.objects.map((one) => one.name)), triangles: bodies.reduce((sum, { made }) => sum + made.mesh.index.length / 3, 0) }
  }

  // found is what the check says of a scene.
  found(scene) {
    if (this.checked?.scene !== scene) this.checked = { scene, found: check(scene, this.builder) }
    return this.checked.found
  }

  // ---- changing things

  // change makes a change of a model as one step: work gets the scene and gives another. What comes of it is
  // { names, fresh }: the objects it is about, and what the check says now that it did not say before; or null when
  // nothing changed. names(scene) says which objects those are.
  async change(doc, title, work, { names = () => [], clip: moves = null } = {}) {
    const before = doc.scene
    const said = this.found(before)
    const step = await doc.change(clip(title, 80), this.by, work)
    if (!step) return null
    await this.builder.ready(doc.scene)
    const about = names(doc.scene)
    this.tell(title, { path: doc.folder, names: about, clip: moves })
    return { names: about, fresh: fresh(this.found(doc.scene), said) }
  }

  // act does something to files, by one of doc/acts.js, and takes in what came of it.
  async act(work) {
    const done = await work({ steps: this.steps, library: this.library }, this.by)
    await this.library.load()
    return done
  }

  // undo takes back the last steps that this AI made, in one model or in any.
  async undo(folder, count) {
    const own = (step) => step.by === this.by && (!folder || touches(folder)(step))
    const done = []
    while (done.length < count) {
      const last = this.steps.undoes(own)
      if (!last) break
      await this.steps.undo((step) => step.id === last.id)
      done.push(last)
    }
    await this.library.load()
    return done
  }

  // tell has the page, if it is open, show what was done and by whom.
  tell(title, what) {
    this.call.bus.send({ topic: 'done', data: this.done(title, what) }).catch(() => {}) // it is closed
  }

  // done is how the page hears of it (view/theirs.js).
  done(title, { path = null, names = [], clip: moves = null, show = false, view = null } = {}) {
    return { project: this.project.id, by: this.by, title, path, names: names.slice(0, MARKED), clip: moves, show, view }
  }
}
