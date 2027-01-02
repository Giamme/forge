// balls.js: a material as a small ball, and a shape as a small body, for the panes that offer them. Each is drawn once,
// when the page has nothing else to do.
import { filled } from '../doc/fields.js'
import { filesIn } from '../doc/looks.js'
import { EMPTY } from '../doc/scene.js'
import { PARTS } from '../geo/parts.js'
import { SHAPES } from '../geo/shapes.js'
import { Builder } from '../geo/build.js'
import { Coats } from '../paint/coats.js'
import { readLayer } from '../paint/fields.js'
import { Eye, fitting } from './eye.js'
import { idle } from './soon.js'
import { stencilShown, tipShown } from './tips.js'
import { World } from './world.js'

const BALL = 0.25 // m that it is thick
const SIZE = 88 // px of one, for a dense screen
const STEP = { shape: 'extrude', path: 'M-0.25 -0.25H0.25V0H0V0.25H-0.25Z', depth: 0.4, bevel: 0.06 } // what a mask is shown on
const BUMPS = { kind: 'noise', color: '#23272c', color2: '#23272c', scale: 0.12, height: 0.02 } // for one that goes by the relief
const AT_ONCE = 3 // textures that are made for them at the same time
const SHOWN = 250 // ms after which those that are there show, while others are still drawn

export class Balls {
  // draw is called when more are there.
  constructor(stage, draw) {
    this.stage = stage
    this.changed = draw
    this.known = new Map() // key -> { src, on }: an address, or null while it is wanted, and the picture that it was drawn with
    this.queue = []
    this.unpainted = [] // those whose texture is still to be made: { scene, go }
    this.painting = 0 // how many of these are being made
    this.showed = 0 // when what was there was shown last
    const { join, load, make } = stage.studio.builder // a part of somebody's own may be joined, or changed by hand
    this.builder = new Builder({ join, load, make })
    const { studio } = stage
    this.coats = new Coats(this.builder, { bytesOf: (path) => studio.library.bytes(path), make: (...of) => studio.hands.make(...of) })
  }

  // of is the picture of a material as an address, or null until it is there. One that came with a file is drawn as the
  // file has it. One with pictures of the project's waits for them, and is drawn anew when they are others; one with
  // layers waits for its texture.
  of = (look) => {
    const { pictures } = this.stage.studio
    const key = look.three?.uuid ?? JSON.stringify(look)
    const files = look.three ? [] : filesIn(look)
    const maps = files.map((file) => pictures.texture(file))
    if (files.some((file) => !pictures.wrong.has(file))) return this.known.get(key)?.src ?? null
    // Its layers are painted on the ball itself, also those of a square: it would show too few of them.
    const fine = look.layers?.length ? { ...look, tile: 0, size: 256 } : look
    return this.want(key, () => ({ objects: [{ name: `Ball ${key}`, shape: 'sphere', radius: BALL, material: 'it' }], materials: { it: fine } }), { on: files.length ? maps.map((map) => map?.uuid ?? 'none').join() : undefined, late: Boolean(look.layers?.length) })
  }

  // shape is the picture of a shape as it is when it is new.
  shape = (kind, more = {}) => this.want(`shape ${kind} ${JSON.stringify(more)} ${this.stage.painter?.colours.back}`, () => ({ objects: [{ name: 'It', shape: kind, ...more }], materials: {} }), { clay: true })

  // part is a part of the shelf, or a ready one.
  part = ({ id, name, part, one }) => {
    if (part) return this.shape('part', { part, pieces: PARTS[part].wears })
    return this.want(`part ${id} ${JSON.stringify(one.thing)}`, () => ({ objects: [{ ...one.thing.object, name: `Part ${name}` }], materials: one.thing.materials }), { late: true })
  }

  // mask is where a mask lets a layer show, light on dark, on a small body with edges, a hollow and a top.
  mask = (thing) => this.want(`mask ${JSON.stringify(thing)}`, () => ({ objects: [{ name: `Mask ${JSON.stringify(thing)}`, ...STEP, material: 'it' }], materials: { it: { color: '#23272c', roughness: 0.8, size: 256, layers: [...(JSON.stringify(thing).includes('"relief"') ? [BUMPS] : []), { kind: 'fill', color: '#f4f1ea', mask: thing }].map((layer) => readLayer(layer)) } } }), { late: true })

  // tip is a stroke that a brush leaves, and stencil what paint leaves that goes through one: each on a plate, from the front.
  tip = (thing) => this.want(`tip ${JSON.stringify(thing)}`, () => tipShown(thing), { late: true, front: true })
  stencil = (thing) => this.want(`stencil ${JSON.stringify(thing)}`, () => stencilShown(thing), { late: true, front: true })

  want(key, scene, { clay = false, on, late = false, front = false } = {}) {
    const one = this.known.get(key)
    if (one && one.on === on) return one.src
    this.known.set(key, { src: one?.src ?? null, on }) // the one before shows until then
    // What has a picture has waited for that already.
    const go = () => {
      this.queue[on ? 'unshift' : 'push']({ key, scene, clay, front })
      if (this.queue.length === 1) idle(() => this.work())
    }
    if (late) this.paint(scene, go)
    else go()
    return one?.src ?? null
  }

  // paint has the texture of one made, and then goes on with it: a few at a time, and none while a hand is at work on a body
  // or waits for its texture, since the same threads make that.
  paint(scene, go) {
    this.unpainted.push({ scene, go })
    if (this.painting < AT_ONCE) void this.paints()
  }

  async paints() {
    this.painting++
    try {
      while (this.unpainted.length) {
        const { ways } = this.stage.studio
        if (ways?.busy || ways?.waits) {
          await new Promise((done) => setTimeout(done, 100))
          continue
        }
        const { scene, go } = this.unpainted.shift()
        const all = { ...EMPTY, ...scene() }
        await this.builder.ready(all)
        await this.coats.ready(all)
        go()
      }
    } finally {
      this.painting--
    }
  }

  work() {
    const { painter, studio } = this.stage
    if (!painter || this.stage.lost) return
    // While a hand is at work the card is for the view.
    if (studio.gesture || studio.playing) return void setTimeout(() => this.work(), 300)
    const now = performance.now()
    while (this.queue.length && performance.now() < now + 24) this.make(this.queue.shift())
    if (!this.queue.length || now - this.showed > SHOWN) {
      this.showed = now
      this.changed()
    }
    if (this.queue.length) idle(() => this.work())
  }

  make({ key, scene, clay, front }) {
    const { painter, studio } = this.stage
    const world = new World(this.builder, { patch: painter.patch, picture: (...of) => studio.pictures.texture(...of) })
    painter.quick = painter.soft
    try {
      world.show({ ...EMPTY, ...scene(), world: { ground: 'none', background: 'clear' } }, { mode: clay ? 'clay' : 'material' })
      const eye = new Eye()
      eye.state = fitting({ ...eye.state, ...(front ? { turn: 0, lift: 0 } : { turn: 32, lift: clay ? 24 : 12 }), fov: 24 }, world.pointsOf(), 1, front ? 0 : 0.08)
      this.known.get(key).src = painter.picture(world, eye, { width: SIZE, height: SIZE, samples: painter.soft ? 4 : 16, clear: true }).toDataURL()
    } finally {
      painter.quick = false
      world.dispose()
      this.coats.begin() // it need not stay
    }
  }
}

// shapeOf is a small new body of a kind for the menu that adds one, with the size that fits a scene.
export const plainly = (kind) => filled(SHAPES[kind].fields, {})
