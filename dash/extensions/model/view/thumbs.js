// thumbs.js: a small picture of every model on the wall, and of every 3D file. They are drawn one after the other when
// the page has nothing else to do.
import { namesOf } from '../doc/scene.js'
import { Album, asImage, drawn, keyFor } from './album.js'
import { small } from './small.js'
import { idle } from './soon.js'

const LATER = 700 // ms after which it looks again whether the wall shows

export class Thumbs {
  // draw is called when more are there.
  constructor(studio, draw) {
    this.studio = studio
    this.changed = draw
    this.known = new Map() // the path of each that was drawn here -> { key, of, src, wrong, none, count, clips }
    this.wanted = new Map() // the path of each that is to be drawn -> { key, one }
    this.going = false // whether they are being drawn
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
      this.go()
    }
    // Until the new one is there, the one before stands.
    return made ?? null
  }

  // go draws what is wanted, one at a time: a file that is just being copied changes many times while it is drawn.
  async go() {
    if (this.going) return
    this.going = true
    try {
      while (this.wanted.size) {
        await new Promise(idle)
        await this.work()
      }
    } finally {
      this.going = false
    }
  }

  async work() {
    const { studio } = this
    const { stage, library } = studio
    if (!stage || stage.lost || studio.place !== 'wall') return new Promise((done) => setTimeout(done, LATER))
    const [first] = this.wanted
    if (!first) return // another project was opened
    const [path, { key, one }] = first
    const made = await drawn(key, { read: () => library.whole(one), small: (scene) => this.picture(scene), library, shelf: () => studio.shelf })
    if (library !== studio.library) return
    const next = this.wanted.get(path)
    this.wanted.delete(path)
    if (next && next.key !== key) this.wanted.set(path, next) // it changed meanwhile: the others come first
    this.known.set(path, made)
    if (made.src) this.album.put(path, made)
    this.changed()
  }

  // tools are what a small picture is drawn with (small.js).
  get tools() {
    const { bench, hands, library, shelf, stage } = this.studio
    return { painter: stage.painter, bytes: (path) => library.bytes(path), join: (tree, of) => bench.join(tree, of.materials), load: (...of) => shelf.load(...of), paint: hands.make }
  }

  async picture(scene) {
    if (this.studio.stage.problem) return { none: true, count: namesOf(scene).size, clips: Object.keys(scene.clips).length }
    return asImage(await small(this.tools, scene))
  }
}
