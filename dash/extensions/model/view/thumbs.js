// thumbs.js: a small picture of every model on the wall, and of every 3D file. They are drawn one after the other when
// the page has nothing else to do.
import { namesOf } from '../doc/scene.js'
import { Album, asImage, keyFor, leftOf } from './album.js'
import { small } from './small.js'
import { idle } from './soon.js'

export class Thumbs {
  // draw is called when more are there.
  constructor(studio, draw) {
    this.studio = studio
    this.changed = draw
    this.known = new Map() // key -> { src, wrong, none, count, clips }, or null while it is wanted
    this.queue = []
    this.album = new Album(studio.bridge, 'thumbs')
    this.album.there = (path) => !!studio.library && (studio.library.model(path) ?? studio.library.file(path)) !== null
  }

  // begin takes what is kept for a project.
  async begin() {
    this.known.clear()
    this.queue = []
    await this.album.begin()
  }

  // of is the picture of a model or a file: { src, wrong, none, left }, or null until it is there. left is what of it does
  // not read, wrong why there is no picture, and none says that this browser draws none.
  of(one) {
    const key = keyFor(one, this.studio.stage?.painter?.colours.back)
    if (this.known.has(key)) return this.known.get(key)
    const saved = this.album.of(one.path)
    if (saved?.key === key) {
      this.known.set(key, saved)
      return saved
    }
    this.known.set(key, null)
    this.queue.push({ key, one })
    if (this.queue.length === 1) idle(() => this.work())
    // Until the new one is there, the one before stands.
    return saved
  }

  async work() {
    const { studio } = this
    const { stage, library } = studio
    if (!stage || stage.lost || !this.queue.length) return
    if (studio.place !== 'wall') return void setTimeout(() => this.work(), 700)
    const { key, one } = this.queue[0]
    let made
    try {
      const { scene, problems } = await library.whole(one)
      made = { ...(await this.picture(scene)), ...leftOf(problems) }
    } catch (error) {
      made = { wrong: error.message }
    }
    if (library !== studio.library) return
    this.queue.shift()
    this.known.set(key, { ...made, key })
    if (made.src) this.album.put(one.path, { ...made, key })
    this.changed()
    if (this.queue.length) idle(() => this.work())
  }

  // tools are what a small picture is drawn with (small.js).
  get tools() {
    const { bench, shelf, stage } = this.studio
    return { painter: stage.painter, pictures: stage.pictures, join: (tree, of) => bench.join(tree, of.materials), load: (...of) => shelf.load(...of) }
  }

  async picture(scene) {
    if (this.studio.stage.problem) return { none: true, count: namesOf(scene).size, clips: Object.keys(scene.clips).length }
    return asImage(await small(this.tools, scene))
  }
}
