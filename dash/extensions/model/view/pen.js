// pen.js: what the two hands have in common that draw on a sculpt: one draws the lines that the edges of its light mesh are to
// follow (flowing.js), the other lays faces on it one by one (laying.js). Each stands in for the hand of the mesh (meshing.js)
// while its tools are out, and gets the pointer in its place. What it draws lies on the sculpt itself, wherever that or the
// light body stands.
import { partedAt } from '../geo/across.js'
import { longOf } from '../geo/flow.js'
import { cross, distance, dot, sub, unit } from '../geo/vec.js'
import { Group } from '../vendor/three.js'
import { freed, linesOf, litOf } from './shown.js'
import { isItself, onSide, sidesOf } from './tracing.js'

export const SLACK = 4 // px a press may wander and still be a click
const WAYS = 12 // that are tried for a ring that is to be the same on both sides
const ASKEW = 0.35 // how much a ring may lean and still be meant to be the same on both sides
const FLAT = 0.5 // how much a ring may look the way that the surface does where it begins
const LIFT = 0.006 // of the size of a sculpt: how deep in it a line on it is still seen
export const INKS = { line: '#1673e6', dense: '#8e44d6', pointed: '#ffd9a0', picked: '#ff9d2e', trial: '#ffb224', under: '#ffffff', wrong: '#e0162b' }

export class Pen {
  constructor(mesh) {
    this.mesh = mesh
    this.studio = mesh.studio
    this.drag = null // what a held pointer is at
    this.at = null // where the pointer is on the sculpt
    this.stale = true
    this.group = new Group()
    this.stage.world.three.add(this.group)
  }

  get stage() {
    return this.studio.stage
  }

  get ways() {
    return this.mesh.ways
  }

  get own() {
    return this.mesh.own
  }

  get beneath() {
    return this.mesh.beneath
  }

  get object() {
    return this.mesh.held.object
  }

  // axes are the numbers of those across whose middle the same is done on the other side.
  get axes() {
    return this.mesh.axes
  }

  // pixel is how long one of the screen is at a place of the sculpt, in its own metres.
  pixel(hit) {
    return this.stage.pixel(hit.place) / hit.stand.size
  }

  // home is a place on the side of each middle that a mirror makes itself, and signs what brings it back.
  home(p) {
    const signs = [0, 1, 2].map((k) => (this.axes.includes(k) && p[k] < 0 ? -1 : 1))
    return { at: onSide(p, signs), signs }
  }

  // onMiddle has a place that comes near to a middle lie in it.
  onMiddle(p, near) {
    let out = p
    for (const k of this.axes) if (Math.abs(out[k]) < near) out = this.beneath.ground.near(out.with(k, 0)).at.with(k, 0)
    return out
  }

  // wayRound is which way a ring looks that goes round the sculpt from a place, or null for the one in which it is shortest. One
  // that goes through the middle is to be the same on both sides, as round a neck: it is the shortest of those then.
  wayRound(at) {
    const { ground, long } = this.beneath
    for (const axis of this.axes) {
      const signs = [1, 1, 1].with(axis, -1)
      const free = ground.ring(at)
      if (partedAt(free, axis).length < 2 || isItself(free.points, free.closed, signs, long * 0.002)) continue
      const { looks } = ground.near(at)
      const cutAt = (angle) => {
        const way = [Math.cos(angle), Math.sin(angle)].toSpliced(axis, 0, 0).map((n) => Math.round(n * 1000) / 1000 || 0)
        // One that lies nearly flat on the surface goes round a dent in it, and not round the limb.
        if (Math.abs(dot(way, looks)) > FLAT) return { way, angle, far: Infinity }
        try {
          const line = ground.ring(at, way)
          return { way, angle, far: ground.isRound(line) ? longOf(line) : Infinity }
        } catch {
          return { way, angle, far: Infinity } // the surface looks that very way
        }
      }
      let best = Array.from({ length: WAYS }, (_, k) => cutAt((k * Math.PI) / WAYS)).reduce((a, b) => (b.far < a.far * 0.999 ? b : a))
      for (let wide = Math.PI / WAYS / 2; wide > 0.01; wide /= 2) for (const one of [cutAt(best.angle - wide), cutAt(best.angle + wide)]) if (one.far < best.far * 0.999) best = one
      if (best.far < Infinity) return best.way
    }
    return null
  }

  // wayAcross is which way a ring looks that goes from a place of the sculpt toward another, or null while that is too near. One
  // through the middle that is nearly the same on both sides is wholly so, and with even always: what is laid askew there
  // would lie on its own mirror.
  wayAcross({ at, looks }, to, even = false) {
    const way = unit(cross(looks, sub(to, at)), null)
    if (!way) return null
    let out = way
    for (const axis of this.axes) {
      if (!even && Math.abs(way[axis]) > ASKEW) continue
      const flat = unit(way.with(axis, 0), null)
      if (!flat) continue
      try {
        if (partedAt(this.beneath.ground.ring(at, flat), axis).length > 1) out = flat
      } catch {
        // The surface looks that very way: the ring stays as it was drawn.
      }
    }
    return out.map((n) => Math.round(n * 1000) / 1000 || 0)
  }

  others(points) {
    return sidesOf(this.axes).map((signs) => points.map((p) => onSide(p, signs)))
  }

  // ---- what lies over the sculpt

  // lies draws lines and lit faces on the sculpt, wherever the two stand: lines are [{ points, closed, colour, alpha, wide }],
  // dots [{ at, colour, wide }], faces [{ corners, colour, strong }] with corners the places of those of each face.
  lies(into, { lines = [], dots = [], faces = [], under = true }) {
    for (const one of into.children.slice()) this.free(one)
    const pairs = ({ points, closed }) => {
      const out = []
      for (let i = closed ? 0 : 1; i < points.length; i++) out.push(...points[i ? i - 1 : points.length - 1], ...points[i])
      return Float32Array.from(out)
    }
    const all = lines.filter(({ points }) => points.length > 1).map((one) => ({ ...one, list: pairs(one) }))
    // A pale line under each keeps it clear on what is dark as well as on what is light.
    const groups = [
      ...(under ? all.map(({ list, wide }) => ({ list, colour: INKS.under, alpha: 0.75, wide: wide + 2.5 })) : []),
      ...all,
      ...dots.map(({ at, colour, wide }) => ({ list: Float32Array.from([...at, ...at]), colour, wide })),
    ]
    if (!groups.length && !faces.length) return
    const lit = faces.map(({ corners, colour, strong = 0.45 }) => ({ places: corners.flatMap((one) => this.mesh.draped.over(one)), colour, strong }))
    for (const stand of this.beneath.stands()) {
      const one = new Group()
      one.matrixAutoUpdate = false
      one.matrix.fromArray(stand.matrix)
      const near = this.beneath.long * stand.size * LIFT
      for (const { places, colour, strong } of lit) if (places.length) one.add(litOf(places, new Array(places.length / 3).fill(strong), colour, near))
      if (groups.length) one.add(linesOf(groups, { near: near * 1.5 }))
      for (const each of one.children) each.renderOrder = 5
      into.add(one)
    }
    into.updateMatrixWorld(true)
  }

  free(group) {
    for (const one of group.children.slice()) freed(one)
    group.removeFromParent()
  }

  // standing says whether what lies here lies where the two stand now.
  standing() {
    const now = this.beneath.stands().map(({ matrix }) => matrix.map((n) => n.toFixed(6)).join()).join('|')
    if (now !== this.stood) this.stale = true
    this.stood = now
  }

  again() {
    this.stale = true
    this.stage.wake()
    this.studio.draw('panes')
  }

  // leaves is told that the pointer is no longer on the sculpt, or turns the view: what showed where it was goes.
  leaves() {
    Object.assign(this, { at: null, guess: null, fresh: true })
    clearTimeout(this.rests)
    this.stage.wake()
  }

  // says tells what could not be done, and what to do in its place.
  says(text) {
    this.ways.says(text[0].toUpperCase() + text.slice(1))
  }

  leave() {
    this.drag = null
    for (const one of this.group.children.slice()) for (const each of one.children.slice()) this.free(each)
    this.group.removeFromParent()
  }

  // ---- where the pointer is

  // turns has a drag with Alt turn the view, where the sculpt fills it.
  turns(x, y) {
    const { last } = this.drag
    if (this.at) this.leaves()
    this.stage.turn(x - last.x, y - last.y)
    this.drag.last = { x, y }
  }

  // wandered says whether a press has become a drag.
  wandered(x, y) {
    const { drag } = this
    drag.wandered ||= Math.hypot(x - drag.from.x, y - drag.from.y) >= SLACK
    return drag.wandered
  }

  // traced puts the place under the pointer to a line that is being drawn.
  traced(x, y) {
    const { drag } = this
    const hit = this.beneath.meet(x, y)
    if (!hit) return
    const last = drag.raw.at(-1)
    if (last && distance(last, hit.at) < this.pixel(hit) * 1.5) return
    drag.raw.push(hit.at)
    drag.hit = hit
  }
}
