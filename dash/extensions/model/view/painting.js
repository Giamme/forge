// painting.js: paint in a hand, on the body or on its flat texture. A stroke shows at once as a coat over the drawn mesh; when
// the brush comes up it is a line of places in the text, in the layer or the mask that texturing.js says, and the coat stays
// until the texture that is made of it is there. A press can also fill a side, or press a picture or words on.
import { distance } from '../geo/vec.js'
import { thinned } from '../paint/strokes.js'
import { Coat } from './coat.js'
import { Pads } from './pads.js'
import { overBody, overFlat } from './paint-over.js'
import { PRESSES, lookAt } from './paint-press.js'
import { DRAWS, SPREADS, WORKS, brushOf, lookOf, strokeOf } from './paint-tools.js'
import { digitsFor, shortly, tidied } from './sculpting.js'

let strokes = 0 // moves of the hand so far
const APART = 0.25 // of its radius: how far the places of a stroke lie from one another as they are shown
const THIN = 0.04 // of its radius: how far off the line a place may be that is left out of the file

export class Painting {
  constructor(ways) {
    this.ways = ways
    this.studio = ways.studio
    this.stroke = null
    this.ending = null // a promise while a stroke is written down
    this.queue = []
    this.at = null
    this.coats = [] // what shows over the mesh until the texture has it
    this.pads = new Pads(this) // the texture that is painted on, kept ready
    this.last = null // where the stroke before ended, for a straight line from there: { at, looks, copy }
    if (!this.studio.images) this.studio.findImages().then(() => this.studio.draw('panes'), () => {})
  }

  get own() {
    return this.ways.set.paint
  }

  get works() {
    return this.studio.texturing
  }

  // erases says whether the brush takes away now: as the eraser does, or the brush with Ctrl held, and the eraser with Ctrl
  // puts on again.
  get erases() {
    return (this.own.tool === 'erase') !== Boolean(this.ways.keys.ctrl)
  }

  // kind is what sort of layer the tool makes, and look what such a one says besides its strokes.
  get kind() {
    return this.own.tool in WORKS ? this.own.tool : 'strokes'
  }

  get look() {
    const { own, kind } = this
    if (kind === 'strokes') return lookOf(own)
    // How far a blur spreads goes by how large the body is, until somebody says it.
    return { ...(kind === 'clone' ? { from: own.from } : {}), ...(SPREADS[kind] ? { width: own.width[kind] ?? tidied(this.held.long * SPREADS[kind]) } : {}), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) }
  }

  // picks is told that another layer is picked: the brush goes on as that looks.
  picks() {
    const { layer, one, masks } = this.works
    if (!layer?.strokes || one.look !== null || masks) return
    const { kind, from = null, width, opacity = 1 } = layer
    if (kind === 'strokes') this.ways.change({ ...brushOf(layer), ...(this.own.tool in WORKS ? { tool: 'brush' } : {}) })
    else this.ways.change({ tool: this.own.tool === 'erase' ? 'erase' : kind, opacity, from, ...(SPREADS[kind] ? { width: { ...this.own.width, [kind]: width ?? null } } : {}) })
  }

  get stage() {
    return this.studio.stage
  }

  get held() {
    return this.ways.held
  }

  // radius is how far the brush reaches at a place, in the body's own metres: as wide as it shows where the pointer is.
  radius(hit) {
    const { own, ways, stage, studio, held } = this
    if (hit.flat) return tidied(own.wide ? own.wide / (held.copies()[0]?.size ?? 1) : own.size * studio.flat.metre(hit))
    return tidied(ways.reach(stage.pixel(hit.place)) / hit.copy.size)
  }

  // pixels are how many of them it reaches in the view.
  get pixels() {
    const pixel = this.stage.pixel(this.ways.middle())
    return this.ways.reach(pixel) / pixel
  }

  // meet is what lies under the pointer, on the body or on its flat texture.
  meet(x, y, flat, only = null) {
    return flat ? flat.meet(x, y, this.pixels * 0.75) : this.held.meet(x, y, only)
  }

  point(at, flat = null) {
    if (this.stroke) return
    this.at = at && this.held?.touch ? this.meet(at.x, at.y, flat) : null
    if (this.at && DRAWS.includes(this.own.tool)) this.ready()
  }

  // ready has the pad made for the stroke that may come next.
  ready() {
    if (this.kind === 'clone' && !this.own.from) return
    try {
      this.pads.want(this.works.goal(this.look, this.erases, this.kind), this.look, this.kind)
    } catch {
      // There is nothing there to rub out: a press says so.
    }
  }

  // ---- the pointer

  press({ x, y, flat = null }, event) {
    const { held, own, studio } = this
    if (event?.altKey) return false
    const there = held.ready(true)
    const hit = this.meet(x, y, flat)
    this.at = hit
    if (!hit) return false
    if (!there) return this.ways.says('It is being made anew: one moment'), true
    const radius = this.radius(hit)
    if (!DRAWS.includes(own.tool)) {
      studio.attempt(() => PRESSES[own.tool](this, hit, radius))
      return true
    }
    if (own.tool === 'clone' && !own.from) {
      this.ways.change({ from: shortly(hit.at, digitsFor(radius)) })
      return this.ways.says('It takes from there now: drag where it shall be as well'), true
    }
    // With Shift it goes on in a straight line from where the last one ended.
    const { last } = this
    const line = event?.shiftKey && last
    if (this.begin(line ? last : hit, { flat, radius, gesture: `stroke ${++strokes}` })) {
      if (line) this.straight(flat ? this.placed(last, flat) : null, [x, y], hit)
      this.stage.update()
    }
    return true
  }

  // straight has a stroke that began where the last one ended go on to a place: over the body, or from a place of the flat
  // texture straight across that.
  straight(from, to, hit) {
    if (!from) return this.lay(hit)
    const steps = Math.ceil(distance(from, to) / Math.max(1, this.pixels * APART))
    for (let i = 1; i <= steps; i++) this.move(...from.map((n, k) => n + ((to[k] - n) * i) / steps))
    return this.work()
  }

  // begin has a stroke start at a place. gesture is what all have in common that one move of the hand makes: they are one step.
  begin(hit, { flat, radius, gesture, parts = 0 }) {
    const { erases: erase, kind, own } = this
    const { points: _, ...says } = strokeOf(own, [], radius, erase)
    const stroke = { hit, last: hit, flat, radius, gesture, parts, digits: digitsFor(radius), look: this.look, kind, says, erase, points: [], sent: 0, goal: null, pad: null, coat: null }
    // While the stroke before is being written down this one only gathers its places: where it goes hangs on that.
    if (!this.ending) {
      try {
        this.aim(stroke)
      } catch (error) {
        return this.ways.says(error.message), false
      }
    }
    this.stroke = stroke
    this.studio.doc.hand = true
    this.lay(hit)
    return true
  }

  // placed is where a place of the body lies in the view of the flat texture, or null.
  placed(hit, flat) {
    const at = flat.to(hit.at)
    return at && flat.spot(at)
  }

  // leaps says whether the brush has gone over a cut of the flat texture, to somewhere else on the body.
  leaps({ flat, last, radius }, hit) {
    return Boolean(flat) && hit.piece !== last.piece && distance(hit.at, last.at) > radius
  }

  // aim finds where a stroke goes, and has it show there: on the pad where that is ready, and else as a coat.
  aim(stroke) {
    stroke.goal = this.works.goal(stroke.look, stroke.erase, stroke.kind)
    stroke.pad = this.pads.want(stroke.goal, stroke.look, stroke.kind)
    if (stroke.pad) return void stroke.pad.begin(stroke.says).catch(() => {})
    this.held.paints(true)
    if (stroke.goal.mask || stroke.erase || stroke.kind !== 'strokes') return
    stroke.coat = new Coat(this, stroke.radius)
    this.coats.push(stroke.coat)
  }

  move(x, y) {
    if (!this.stroke) return
    this.queue.push({ x, y })
    this.stage.wake()
  }

  lay(hit) {
    const { points, digits, coat } = this.stroke
    const at = shortly(hit.at, digits)
    points.push(at)
    this.stroke.rest = null
    coat?.lay(at, hit.looks)
  }

  work() {
    let { stroke } = this
    if (!stroke) return
    while (this.queue.length) {
      const { x, y } = this.queue.shift()
      const hit = this.meet(x, y, stroke.flat, stroke.hit.copy)
      if (!hit) continue
      if (this.leaps(stroke, hit)) {
        // There another stroke begins: else a line would run over all of the body that lies between.
        const { flat, radius, gesture, parts } = stroke
        this.finish(stroke)
        this.at = hit
        if (!this.begin(hit, { flat, radius, gesture, parts: parts + 1 })) return
        ;({ stroke } = this)
        continue
      }
      this.at = stroke.last = hit
      const far = distance(hit.at, stroke.points.at(-1))
      if (far >= stroke.radius * APART) this.lay(hit)
      else stroke.rest = hit
    }
    this.send(stroke)
  }

  // send gives the pad the places that it has not had yet.
  send(stroke) {
    const { pad, points, sent } = stroke
    if (!pad || sent >= points.length) return
    stroke.sent = points.length
    pad.lay(points.slice(sent)).then(
      () => {
        if (stroke.coat) this.drop(stroke.coat)
        stroke.coat = null
        this.stage.wake()
      },
      () => {},
    )
  }

  // padded is told that the pad is there which was asked for: a stroke that is under way goes on it.
  padded(pad) {
    const { stroke } = this
    if (!stroke?.goal || stroke.pad) return
    stroke.pad = pad
    pad.begin(stroke.says).catch(() => {})
    this.send(stroke)
  }

  release(lost) {
    if (!lost) this.work()
    const { stroke } = this
    if (!stroke) return
    this.queue = []
    if (!lost) return this.finish(stroke)
    this.stroke = null
    stroke.pad?.cancel().then(() => this.stage.wake(), () => {})
    if (stroke.coat) this.drop(stroke.coat)
    if (!this.ending) this.studio.doc.hand = false
    // What the same move of the hand painted before it went over a cut goes with it.
    if (stroke.parts) this.studio.attempt(() => this.studio.back())
  }

  // finish has a stroke written down.
  finish(stroke) {
    const { rest, points, radius, digits } = stroke
    if (rest && distance(rest.at, points.at(-1)) > radius * 0.1) points.push(shortly(rest.at, digits))
    this.send(stroke)
    this.stroke = null
    this.last = stroke.last
    if (!this.ending && !stroke.pad) return void this.write(stroke)
    // One after the other: where the next one goes hangs on what this one leaves.
    const ending = (this.ending ?? Promise.resolve()).then(() => this.end(stroke)).finally(() => {
      if (this.ending !== ending) return
      this.ending = null
      this.studio.doc.hand = Boolean(this.stroke)
      if (this.stroke && !this.stroke.goal) this.studio.attempt(() => this.late(this.stroke))
      else this.ready()
    })
    this.ending = ending
  }

  // late has a stroke find its place that began while the one before it was written down.
  late(stroke) {
    this.aim(stroke)
    for (const at of stroke.points) stroke.coat?.lay(at, stroke.hit.looks)
    this.send(stroke)
  }

  // end closes a stroke on its pad, which says what is written down of it.
  async end(stroke) {
    if (!this.held) return
    if (!stroke.goal) await this.studio.attempt(() => this.late(stroke))
    if (!stroke.goal) return
    const { pad } = stroke
    this.write(stroke, pad && !pad.lost ? await pad.end().catch(() => null) : null)
  }

  // write makes a step of it.
  write({ goal, points, radius, erase, look, says, coat, gesture }, done = null) {
    const { studio, held, works } = this
    studio.doc.hand = false
    studio.attempt(() => {
      try {
        const title = `${erase ? 'Rub out' : 'Paint'} on ${goal.mask ? `the mask of ${works.called}` : held.name}`
        works.as(gesture, () => {
          if (done) works.wrote(goal, done.write, title)
          else works.stroke(goal, look, { points: thinned(points, radius * THIN), ...says }, title)
        })
      } catch (error) {
        if (coat) this.drop(coat)
        throw error
      }
    })
  }

  cancel() {
    this.release(true)
  }

  leave() {
    this.pads.close()
    for (const coat of this.coats.slice()) this.drop(coat)
  }

  drop(coat) {
    coat.gone()
    this.coats = this.coats.filter((one) => one !== coat)
    if (!this.coats.length) this.held.paints(false)
    this.stage.update()
  }

  // settle is asked before the scene is shown anew: it takes the coats away that the texture has.
  settle() {
    if (this.stroke || !this.coats.length || !this.held.painted()) return
    for (const coat of this.coats.slice()) this.drop(coat)
  }

  // after has every copy of the body wear the coats.
  drawn(meshes) {
    for (const coat of this.coats) coat.wear(meshes)
  }

  // land presses a picture of the project on where somebody let go of it: { x, y } in the view.
  land({ x, y }, file) {
    const hit = this.held.ready(true) && this.held.meet(x, y)
    if (!hit) throw new Error(`Let go of the picture over ${this.held.name}`)
    this.ways.change({ file, tool: 'decal' })
    PRESSES.decal(this, hit, this.radius(hit))
  }

  // take has the brush look as the body does under the pointer.
  take() {
    if (!this.at) throw new Error('Put the pointer over the body first')
    this.ways.change({ ...lookAt(this.held, this.at.at), ...(DRAWS.includes(this.own.tool) ? { tool: 'brush' } : {}) })
  }

  over = () => overBody(this)
  overFlat = (flat) => overFlat(this, flat)
}
