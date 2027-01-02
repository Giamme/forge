// desk.js: a project's models as an AI works on them. The background page keeps a project's library at hand for a while,
// takes one call after the other, and says in the page, if that is open, what was done.
import { Desk } from '../~kit/desk.js'
import { touches } from '../~kit/steps.js'
import { check, fresh } from '../doc/check.js'
import { Doc } from '../doc/doc.js'
import { write } from '../doc/format.js'
import { FILES, Library, baseOf } from '../doc/library.js'
import { highsIn, lightsIn, usedOf } from '../doc/pair.js'
import { withLook } from '../doc/edit.js'
import { colour } from '../doc/fields.js'
import { readyFor } from '../doc/looks.js'
import { filesOf } from '../doc/scene.js'
import { Steps } from '../doc/steps.js'
import { Bench as Joins } from '../geo/bench.js'
import { Builder, placed } from '../geo/build.js'
import { Heights } from '../geo/picture.js'
import { sceneOf } from '../in/apart.js'
import { Shelf } from '../in/files.js'
import { Coats, Hands } from '../paint/coats.js'
import { SmartShelf, materialFrom } from '../paint/shelf.js'
import { Painter } from '../view/painter.js'
import { Pictures } from '../view/pictures.js'
import { Space } from './place.js'
import { brokenSay, clip, listed } from './words.js'

const MARKED = 12 // changes that the page points at
const isFile = (said) => FILES.some((kind) => String(said).trim().toLowerCase().endsWith(`.${kind}`))

// SAID is what each call was asked with, which the bench looks through for names that only the shelf knows (stocked).
export const SAID = new WeakMap()

// deskOf is where the tools find a project: its Bench, for one call after the other. worker starts a worker of the
// extension's (forge.worker).
export const deskOf = ({ worker }) => new Desk(async (call, project, before) => {
  const bench = before ?? new Bench(project, { worker })
  await bench.open(call)
  return bench
}, { close: (bench) => bench.dispose() })

// Bench is a project on the desk.
export class Bench {
  constructor(project, { worker }) {
    this.project = project
    this.library = new Library(null)
    this.library.heard = (paths) => this.forget(paths)
    this.steps = new Steps(null)
    this.joins = new Joins(() => worker('./geo/worker.js', { name: 'joins' }))
    this.scene = null // the scene that was made ready last
    this.shelf = new Shelf((path) => this.library.bytes(path), () => worker('./in/worker.js', { name: 'files' }), () => this.files)
    this.heights = new Heights((path) => this.library.bytes(path)) // pictures that brushes press in
    this.builder = new Builder({ join: (tree, scene) => this.joins.join(tree, scene.materials), load: (...of) => this.shelf.load(...of), make: (name, order) => this.joins.make(name, order), pictures: this.heights })
    this.pictures = new Pictures((path) => this.library.bytes(path), () => {})
    this.hands = new Hands(() => worker('./paint/worker.js', { name: 'paint' }))
    this.coats = new Coats(this.builder, { bytesOf: (path) => this.library.bytes(path), hands: this.hands })
    this.smarts = new SmartShelf(null, this.steps) // smart materials, masks, tips and stencils, as smart() has read them
    this.last = new Map() // who -> the model they worked on last
    this.sheets = new Map() // who -> what the last picture they got was of: { folder, tiles, plane }, see look.js
    this.checked = null // { scene, found }: what the check said last
    this.reviews = new Map() // model -> the last round that was judged of it: { round, bands, bare }, see review.js
  }

  async open(call) {
    const { library, steps } = this
    // What the last call had to do with stays at hand as far as this one may have to as well.
    this.builder.begin()
    this.coats.begin({ same: true })
    this.pictures.keep(this.files)
    this.call = call
    this.smarts.bridge = call
    this.by = call.by || 'An AI'
    library.bridge = call
    steps.bridge = call
    const [{ found, value }] = await Promise.all([call.store.get({ key: 'picked', scope: 'project' }), library.load(), steps.load()])
    this.picked = found ? value : null // what the person has before them, as Studio.sayPicked writes it down
  }

  // smart is the shelf of smart materials, masks, tips and stencils as it is now.
  smart = () => this.smarts.load()

  // stocked is a scene with the materials that this call names, that it does not have and that are no ready ones, but that lie
  // on the shelf: so a name from there does wherever a material is named.
  async stocked(scene) {
    const names = [...new Set(materialsIn(SAID.get(this.call)))].filter((name) => !Object.keys(scene.materials).some((one) => one.toLowerCase() === name.toLowerCase()) && !readyFor(name) && !isColour(name))
    if (!names.length) return scene
    const all = (await this.smart()).list('material').filter(({ wrong }) => !wrong)
    return names.reduce((next, name) => {
      const one = all.find((own) => own.name.toLowerCase() === name.toLowerCase())
      return one ? withLook(next, one.name, materialFrom(one)) : next
    }, scene)
  }

  // forget has files that are others now read anew.
  forget(paths) {
    const others = this.shelf.forget(paths)
    if (others.length) this.builder.forget(others)
    this.heights.forget(paths)
    this.pictures.forget(paths)
    this.coats.forget(paths)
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
    this.hands.dispose()
    this.coats.clear()
    this.pictures.clear()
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
      if (isFile(said)) throw new Error(`${this.file(said, FILES)} is a 3D file, which is not changed: look, read, measure and check take it as it is, create makes a model of it with from, and bring puts it into one.`)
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

  // isFree says whether a name is one for a new model: none has it, nor one that it may be meant for.
  isFree(said) {
    if (typeof said !== 'string' || !said.trim() || isFile(said)) return false
    const words = said.trim().toLowerCase()
    return !this.library.find(said) && !this.library.models.some(({ name }) => name.includes(words) || words.includes(name))
  }

  // doc opens a model, and has its bodies ready. Where files will do as well, it may be a 3D file: see fileDoc.
  async doc(said, { reads = false, broken = false, files = false } = {}) {
    const path = files ? this.looked(said) : null
    if (path) return this.fileDoc(path)
    const model = this.model(said, { reads })
    const doc = await Doc.open(this.steps, model.path)
    if (doc.problem && !broken) throw new Error(brokenSay(doc))
    if (!reads) this.last.set(this.by, model.path)
    await this.made(doc.scene)
    this.builder.again()
    return doc
  }

  // made waits until all that a scene is made of is there, and has at hand what is in the files that something was baked of.
  async made(scene) {
    this.scene = scene
    await Promise.all([this.builder.ready(scene), this.pictures.ready(scene)])
    await this.library.signed(lightsIn(scene).flatMap(({ object: { name, baked }, of }) => usedOf(scene, name, of, baked?.files)).map(({ path }) => path))
  }

  // seen waits for the textures as well, which only a picture and a file need; how says for which (ready in coats.js).
  async seen(scene, how) {
    await this.made(scene)
    await this.coats.ready(scene, null, how)
  }

  // missing are the pictures and the textures that a scene goes without.
  missing = (scene) => {
    const pictures = this.pictures.missing(scene)
    return [...pictures, ...this.coats.missing(scene).filter(({ why }) => !pictures.some((one) => one.why === why)).map((one) => ({ ...one, object: true }))]
  }

  // files are those that the scene at hand names.
  get files() {
    return this.scene ? filesOf(this.scene) : []
  }

  // looked is the 3D file that somebody means: the one they name, or the one that the person looks at; or null.
  looked(said) {
    const { picked, library, last, by } = this
    if (said !== undefined) return isFile(said) ? this.file(said, FILES) : null
    const path = picked?.place === 'file' ? library.file(picked.file)?.path : null
    const own = library.model(last.get(by) ?? '')
    if (path && own) throw new Error(`Say which one: the user looks at ${path}, and you worked on ${own.name} last.`)
    return path ?? null
  }

  // fileDoc is a 3D file as the tools read a model: with its parts as objects, and nothing that changes it. left is what
  // it has that Model has nothing for.
  async fileDoc(path) {
    const { scene, left } = await sceneOf(this.shelf, path)
    await this.made(scene)
    const { floor: _, ...plainly } = scene
    return { name: path, folder: path, path, file: true, scene, left, problems: [], text: write(plainly) }
  }

  file(said, kinds) {
    const path = String(said).trim().replaceAll('\\', '/').replace(/^(\.?\/)+/, '')
    const { files, late } = this.library
    const found = files.find((one) => one.path === path) ?? files.filter((one) => one.name.toLowerCase() === baseOf(path).toLowerCase())
    if (found.path) return found.path
    if (found.length === 1) return found[0].path
    if (found.length) throw new Error(`${found.length} files are called ${baseOf(path)}: ${listed(found.map((one) => one.path))}. Say which one, by its path.`)
    // Drawings and pictures are not listed, and of a large project perhaps not every 3D file: whether one is there shows when
    // it is read.
    if (kinds.some((kind) => (late || !FILES.includes(kind)) && path.toLowerCase().endsWith(`.${kind}`))) return path
    throw new Error(`There is no file ${said} that Model reads. ${files.length ? `The project has ${listed(files.map((one) => one.path), 20)}.` : 'The project has no .glb, .gltf or .obj.'}`)
  }

  // person is how the person looks at a model, or at a 3D file, when it is the one they have open.
  person = (doc) => ((this.picked?.open ?? this.picked?.file) === doc.folder ? this.picked : null)

  space = (doc, pose) => new Space(doc.scene, this.builder, pose)

  // measured is what a line about a whole model says of its size. High-poly bodies are not for the game, and counted apart.
  measured(scene) {
    const parts = placed(scene, this.builder)
    const highs = highsIn(scene)
    const count = (high) => parts.reduce((sum, { object, made }) => sum + (made && highs.has(object.name) === high ? made.mesh.index.length / 3 : 0), 0)
    return { box: new Space(scene, this.builder).around(scene.objects.filter((one) => !one.hidden).map((one) => one.name)), triangles: count(false), high: count(true) }
  }

  // found is what the check says of a scene.
  found(scene) {
    if (this.checked?.scene !== scene) this.checked = { scene, found: check(scene, this.builder, this.missing(scene), this.library.sign) }
    return this.checked.found
  }

  // ---- changing things

  // change makes a change of a model as one step: work gets the scene and gives another. What comes of it is
  // { names, step, fresh }: the objects it is about, and what the check says now that it did not say before; or null when
  // nothing changed. names(scene) says which objects those are. files are those that the scene is made of besides, as
  // [path, bytes]: work may add to them.
  async change(doc, title, work, { names = () => [], clip: moves = null, files = [] } = {}) {
    const before = doc.scene
    const said = this.found(before)
    // What came off the shelf for nothing is no change.
    const step = await doc.change(clip(title, 80), this.by, async (scene) => {
      const stocked = await this.stocked(scene)
      const next = await work(stocked)
      return next === stocked ? scene : next
    }, { files })
    if (!step) return null
    if (files.length) await this.library.load()
    await this.made(doc.scene)
    const about = names(doc.scene)
    this.tell(title, { path: doc.folder, names: about, clip: moves })
    return { names: about, step, fresh: fresh(this.found(doc.scene), said) }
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
    if (!folder) await this.smarts.mine.load()
    while (done.length < count) {
      // What was kept for all projects has a list of steps of its own: of both the one that came last.
      const lists = folder ? [this.steps] : [this.steps, this.smarts.mine]
      const [{ last, list }] = lists.map((one) => ({ list: one, last: one.undoes(own) })).sort((a, b) => (b.last?.when ?? 0) - (a.last?.when ?? 0))
      if (!last) break
      await list.undo((step) => step.id === last.id)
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
  done(title, { path = null, names = [], clip: moves = null, show = false } = {}) {
    return { project: this.project.id, by: this.by, title, path, names: names.slice(0, MARKED), clip: moves, show }
  }
}

const isColour = (name) => {
  try {
    return Boolean(colour(name))
  } catch {
    return false
  }
}

// materialsIn are the names of materials that an input says, however deep in it.
function materialsIn(input) {
  if (Array.isArray(input)) return input.flatMap(materialsIn)
  if (!input || typeof input !== 'object') return []
  return Object.entries(input).flatMap(([key, value]) => {
    if (typeof value === 'string') return key === 'material' || key === 'base' ? [value.trim()] : []
    if (key === 'pieces' && value && !Array.isArray(value)) return Object.values(value).filter((one) => typeof one === 'string').map((one) => one.trim())
    return materialsIn(value)
  })
}
