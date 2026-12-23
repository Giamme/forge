// thumbs.js: a small picture of every model on the wall, and of every 3D file. They are drawn one after the other when
// the page has nothing else to do.
import { namesOf } from '../doc/scene.js'
import { Album, asImage, drawn, keyFor } from './album.js'
import { small } from './small.js'
import { idle } from './soon.js'

export class Thumbs {
  // draw is called when more are there.
  constructor(studio, draw) {
    this.studio = studio
    this.changed = draw
    this.known = new Map() // the path of each that was drawn here -> { key, of, src, wrong, none, count, clips }
    this.wanted = new Map() // the path of each that is to be drawn -> { key, one }
    this.album = new Album(studio.bridge, 'thumbs')
    this.album.there = (path) => !!studio.library && (studio.library.model(path) ?? studio.library.file(path)) !== null
  }

  // begin takes what is kept for a project.
  async begin() {
    this.known.clear()
    this.wanted.clear()
    await this.album.begin()
  }

  // of is the picture of a model or a file: { src, wrong, none, left }, or null until it is there. left is what of it does
  // not read, wrong why there is no picture, and none says that this browser draws none.
  of(one) {
    const key = keyFor(one, this.studio.stage?.painter?.colours.back)
    const made = this.known.get(one.path) ?? this.album.of(one.path)
    if (made?.key === key && this.studio.library.same(made.of)) return made
    if (this.wanted.get(one.path)?.key !== key) {
      this.wanted.set(one.path, { key, one })
      if (this.wanted.size === 1) idle(() => this.work())
    }
    // Until the new one is there, the one before stands.
    return made ?? null
  }

  async work() {
    const { studio } = this
    const { stage, library } = studio
    if (!stage || stage.lost || !this.wanted.size) return
    if (studio.place !== 'wall') return void setTimeout(() => this.work(), 700)
    const [[path, { key, one }]] = this.wanted
    const made = await drawn(key, { read: () => library.whole(one), small: (scene) => this.picture(scene), library, shelf: () => studio.shelf })
    if (library !== studio.library) return
    if (this.wanted.get(path)?.key === key) this.wanted.delete(path)
    this.known.set(path, made)
    if (made.src) this.album.put(path, made)
    this.changed()
    if (this.wanted.size) idle(() => this.work())
  }

  // tools are what a small picture is drawn with (small.js).
  get tools() {
    const { bench, library, shelf, stage } = this.studio
    return { painter: stage.painter, bytes: (path) => library.bytes(path), join: (tree, of) => bench.join(tree, of.materials), load: (...of) => shelf.load(...of) }
  }

  async picture(scene) {
    if (this.studio.stage.problem) return { none: true, count: namesOf(scene).size, clips: Object.keys(scene.clips).length }
    return asImage(await small(this.tools, scene))
  }
}
