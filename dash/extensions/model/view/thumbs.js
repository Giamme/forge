// thumbs.js: a small picture of every model, and of every 3D file. They are drawn one after the other when the page has
// nothing else to do, and the last ones are kept in the extension's store, so that a wall of them is there at once.
import { readScene } from '../doc/scene.js'
import { wordsOf, stemOf } from '../doc/library.js'
import { Builder } from '../geo/build.js'
import { START, Eye, fitting } from './eye.js'
import { idle, soon } from './soon.js'
import { World } from './world.js'

export const WIDE = 480
const HIGH = 330
const KEPT = 48 // pictures that are kept
const ROOM = 900_000 // letters they may take in the store

export class Thumbs {
  // draw is called when more are there.
  constructor(studio, draw) {
    this.studio = studio
    this.changed = draw
    this.known = new Map() // key -> { src, wrong, count }, or null while it is wanted
    this.queue = []
    this.saved = {}
    this.keep = soon(() => this.save(), 1500)
  }

  // begin takes what is kept for a project.
  async begin() {
    this.known.clear()
    this.queue = []
    this.saved = (await this.studio.bridge.store.get({ key: 'thumbs', scope: 'project' }).catch(() => null))?.value ?? {}
  }

  get theme() {
    return this.studio.stage?.painter?.colours.back ?? ''
  }

  // of is the picture of a model or a file: { src, wrong }, or null until it is there.
  of(one) {
    const key = `${one.path} ${one.modified} ${this.theme}`
    if (this.known.has(key)) return this.known.get(key)
    const saved = this.saved[one.path]
    if (saved?.key === key) {
      this.known.set(key, saved)
      return saved
    }
    this.known.set(key, null)
    this.queue.push({ key, one })
    if (this.queue.length === 1) idle(() => this.work())
    // Until the new one is there, the one before stands.
    return saved ?? null
  }

  async work() {
    const { studio } = this
    const { stage, library } = studio
    if (!stage?.painter || stage.lost || !this.queue.length) return
    if (studio.place !== 'wall') return void setTimeout(() => this.work(), 700)
    const { key, one } = this.queue[0]
    let made
    try {
      made = await this.make(one)
    } catch (error) {
      made = { wrong: error.message }
    }
    if (library !== studio.library) return
    this.queue.shift()
    this.known.set(key, { ...made, key })
    if (made.src) {
      this.saved = { ...this.saved, [one.path]: { ...made, key } }
      this.keep()
    }
    this.changed()
    if (this.queue.length) idle(() => this.work())
  }

  async make(one) {
    const { studio } = this
    if (one.file) {
      const text = new TextDecoder().decode(await studio.library.bytes(one.file))
      const { scene } = readScene(text)
      return this.picture(scene)
    }
    return this.picture({ world: {}, materials: {}, clips: {}, objects: [{ name: wordsOf(stemOf(one.path)), shape: 'file', file: one.path }] })
  }

  // picture draws a scene small, as a model is seen that is opened for the first time.
  async picture(scene) {
    const { studio } = this
    const { painter } = studio.stage
    const builder = new Builder({ join: (tree, of) => studio.bench.join(tree, of.materials), load: (path, part) => studio.shelf.load(path, part) })
    await Promise.all([builder.ready(scene), studio.stage.pictures.ready(scene)])
    const world = new World(builder, { patch: painter.patch, picture: (map) => studio.stage.pictures.texture(map) })
    try {
      world.show(scene, { mode: 'material' })
      const { objects } = world.count()
      const eye = new Eye()
      eye.state = fitting({ ...START }, world.pointsOf(), WIDE / HIGH, 0.12)
      const canvas = painter.picture(world, eye, { width: WIDE, height: HIGH, samples: painter.soft ? 6 : 32 })
      const wrong = scene.objects.map((object) => (object.shape ? builder.of(object, scene)?.error : null)).find(Boolean)
      return { src: canvas.toDataURL('image/webp', 0.86), count: objects, clips: Object.keys(scene.clips).length, ...(wrong && !world.pointsOf().length ? { wrong } : {}) }
    } finally {
      world.dispose()
    }
  }

  save() {
    const { studio } = this
    const there = new Set([...(studio.library?.models ?? []), ...(studio.library?.files ?? [])].map((one) => one.path))
    const list = Object.entries(this.saved).filter(([path]) => there.has(path)).slice(-KEPT)
    while (list.reduce((sum, [, { src }]) => sum + src.length, 0) > ROOM) list.shift()
    this.saved = Object.fromEntries(list)
    studio.bridge.store.set({ key: 'thumbs', scope: 'project', value: this.saved }).catch(() => {}) // they are drawn again the next time
  }
}
