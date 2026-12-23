// balls.js: a material as a small ball, and a shape as a small body, for the panes that offer them. Each is drawn once,
// when the page has nothing else to do.
import { filled } from '../doc/fields.js'
import { EMPTY } from '../doc/scene.js'
import { SHAPES } from '../geo/shapes.js'
import { Builder } from '../geo/build.js'
import { Eye, fitting } from './eye.js'
import { idle } from './soon.js'
import { World } from './world.js'

const SIZE = 88 // px of one, for a dense screen
const SHOWN = 250 // ms after which those that are there show, while others are still drawn

export class Balls {
  // draw is called when more are there.
  constructor(stage, draw) {
    this.stage = stage
    this.changed = draw
    this.known = new Map() // key -> { src, on }: an address, or null while it is wanted, and the picture that it was drawn with
    this.queue = []
    this.showed = 0 // when what was there was shown last
    this.builder = new Builder()
  }

  // of is the picture of a material as an address, or null until it is there. One that came with a file is drawn as the
  // file has it. One with a picture of the project's waits for that, and is drawn anew when it is another.
  of = (look) => {
    const { pictures } = this.stage.studio
    const key = look.three?.uuid ?? JSON.stringify(look)
    const map = typeof look.map === 'string' ? pictures.texture(look.map) : null
    if (look.map && !look.three && !pictures.wrong.has(look.map)) return this.known.get(key)?.src ?? null
    return this.want(key, () => ({ objects: [{ name: 'Ball', shape: 'sphere', radius: 0.5, material: 'it' }], materials: { it: look } }), { on: look.map && (map?.uuid ?? 'none') })
  }

  // shape is the picture of a shape as it is when it is new.
  shape = (kind, more = {}) => this.want(`shape ${kind} ${JSON.stringify(more)} ${this.stage.painter?.colours.back}`, () => ({ objects: [{ name: 'It', shape: kind, ...more }], materials: {} }), { clay: true })

  want(key, scene, { clay = false, on } = {}) {
    const one = this.known.get(key)
    if (one && one.on === on) return one.src
    this.known.set(key, { src: one?.src ?? null, on }) // the one before shows until then
    // What has a picture has waited for that already.
    this.queue[on ? 'unshift' : 'push']({ key, scene, clay })
    if (this.queue.length === 1) idle(() => this.work())
    return one?.src ?? null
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

  make({ key, scene, clay }) {
    const { painter, studio } = this.stage
    const world = new World(this.builder, { patch: painter.patch, picture: (map) => studio.pictures.texture(map) })
    try {
      world.show({ ...EMPTY, ...scene(), world: { ground: 'none', background: 'clear' } }, { mode: clay ? 'clay' : 'material' })
      const eye = new Eye()
      eye.state = fitting({ ...eye.state, turn: 32, lift: clay ? 24 : 12, fov: 24 }, world.pointsOf(), 1, 0.08)
      this.known.get(key).src = painter.picture(world, eye, { width: SIZE, height: SIZE, samples: painter.soft ? 4 : 16, clear: true }).toDataURL()
    } finally {
      world.dispose()
    }
  }
}

// shapeOf is a small new body of a kind for the menu that adds one, with the size that fits a scene.
export const plainly = (kind) => filled(SHAPES[kind].fields, {})
