// gesture.js: moving, turning or sizing what is picked, while a hand is at it: on a handle, on the thing itself, or
// with the pointer alone after a key (G, R, S); or setting it on whatever surface the pointer is over (T). It may be held to one direction, may be told a number, and snaps. The
// scene is shown as it would be, and is changed once the hand lets go.
import { readOnto, setOnto } from '../ai/onto.js'
import { Cannot, duplicate, resized } from '../doc/edit.js'
import { find, walk } from '../doc/scene.js'
import { RAD, SAME, add, anglesOf, cross, dot, inverse, length, moved, mul, partsOf, round, rounded, spin, sub, turnAbout, turnBack, turnOf, turned, unit } from '../geo/vec.js'

export const AXES = ['x', 'y', 'z']
const NAMES = { move: 'Move', turn: 'Turn', size: 'Size', set: 'Set' }

// onLine is how far along a line through `at` the line of sight comes nearest to it; null where they run side by side.
export function onLine(ray, at, way) {
  const across = cross(way, ray.to)
  const size = dot(across, across)
  if (size < 1e-7) return null
  return dot(cross(sub(ray.from, at), ray.to), across) / size
}

// onPlane is where a line of sight meets a plane, or null.
export function onPlane(ray, at, normal) {
  const steep = dot(ray.to, normal)
  if (Math.abs(steep) < 1e-6) return null
  const far = dot(sub(at, ray.from), normal) / steep
  return far < 0 ? null : add(ray.from, mul(ray.to, far))
}

const snapped = (n, step) => Math.round(n / step) * step

export class Gesture {
  // kind is move, turn, size or set. how: { axes: the numbers of the axes it is held to, or null for free; ground: whether
  // it moves along the ground; at: where on the thing it was taken; copy: whether copies go along instead }.
  constructor(stage, studio, kind, { x, y }, { axes = null, ground = false, at = null, copy = false } = {}) {
    Object.assign(this, { stage, studio, kind, axes, ground, copy, x, y, from: { x, y }, number: '', part: 0, turns: 0 })
    this.base = studio.doc.scene
    this.take(at, copy)
    this.start = this.measure()
    stage.changed('eye')
  }

  // take finds out what is moved, where the handles stand and how they lie. at is where on it the hand is.
  take(at, copy) {
    const { stage, studio, kind } = this
    this.names = freeOf(stage, studio)
    if (copy) Object.assign(this, (({ scene, names }) => ({ base: scene, names }))(duplicate(this.base, this.names)))
    const { world } = stage
    // Copies stand where what they were made of does.
    const sources = copy ? freeOf(stage, studio) : this.names
    this.items = this.names.map((name, i) => ({
      name,
      object: find(this.base, name).object,
      place: world.matrixOf(sources[i]) ?? SAME,
      group: world.groupOf(sources[i]),
      at: Object.fromEntries(['position', 'rotation', 'scale'].map((field) => [field, studio.at(sources[i], field)])),
    }))
    this.pivot = pivotOf(stage, sources)
    this.sides = sidesOf(stage, studio, sources)
    this.grab = at ?? this.pivot
    // What can be measured of it, for sizes that end on whole steps.
    const box = kind === 'size' && this.items.length === 1 ? this.items[0].object : null
    this.long = box ? this.extent(sources[0]) : null
  }

  get title() {
    const { kind, names, copy } = this
    const what = names.length === 1 ? names[0] : `${names.length} objects`
    return copy ? `Copy ${what}` : `${NAMES[kind]} ${what}`
  }

  // extent is how large an object is along its own sides, in the scene's metres.
  extent(name) {
    const { world } = this.stage
    const matrix = world.matrixOf(name)
    const back = matrix && inverse(matrix)
    if (!back) return null
    const points = world.pointsOf([name])
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < points.length; i += 3) {
      const p = moved(back, [points[i], points[i + 1], points[i + 2]])
      for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], p[k])
        high[k] = Math.max(high[k], p[k])
      }
    }
    if (!(high[0] >= low[0])) return null
    const { scale } = partsOf(matrix)
    return low.map((n, k) => (high[k] - n) * Math.abs(scale[k]))
  }

  // plane is what a free move goes along: the ground, or what faces the eye.
  get plane() {
    const [, , back] = this.stage.axes()
    if (this.axes?.length === 2) return this.sides[3 - this.axes[0] - this.axes[1]]
    if (this.ground && Math.abs(back[1]) > 0.2) return [0, 1, 0]
    return this.ground ? unit([back[0], 0, back[2]]) : back
  }

  // measure reads what the pointer says: a way along a line, a point on a plane, an angle, or how far from the middle.
  measure() {
    const { stage, kind, axes, pivot, x, y } = this
    if (kind === 'set') return null
    const ray = stage.ray(x, y)
    const spot = stage.spot(pivot) ?? [x, y]
    if (kind === 'move') return axes?.length === 1 ? onLine(ray, pivot, this.sides[axes[0]]) : onPlane(ray, this.grab, this.plane)
    if (kind === 'turn') {
      const axis = this.axis
      const [, , back] = stage.axes()
      const facing = dot(axis, back)
      if (Math.abs(facing) > 0.12) {
        const at = onPlane(ray, pivot, axis)
        if (at) {
          const [u, v] = around(axis)
          const off = sub(at, pivot)
          return Math.atan2(dot(off, v), dot(off, u)) / RAD
        }
      }
      // Seen from its edge a ring is a line: along it, the way is the angle.
      const along = unit(cross(axis, back))
      const [right, up] = stage.axes()
      return ((x - this.from.x) * dot(along, right) - (y - this.from.y) * dot(along, up)) * 0.6
    }
    if (axes?.length === 1) return onLine(ray, pivot, this.sides[axes[0]])
    return Math.max(Math.hypot(x - spot[0], y - spot[1]), 1)
  }

  get axis() {
    return this.axes ? this.sides[this.axes[0]] : this.stage.axes()[2]
  }

  // to follows the pointer. free leaves out the snapping, or brings it in where it is off.
  to(x, y, { free = false } = {}) {
    Object.assign(this, { x, y, free })
    this.show()
  }

  // hold keeps it to one direction, or frees it again when it is held to that already.
  hold(axis) {
    const same = this.axes?.length === 1 && this.axes[0] === axis
    this.axes = same ? null : [axis]
    this.again()
  }

  again() {
    const { x, y } = this
    Object.assign(this, this.from)
    this.start = this.measure()
    Object.assign(this, { x, y, turns: 0, last: undefined })
    this.show()
  }

  // type takes a key of a number: digits, a point, a minus; Backspace takes one back.
  type(key) {
    if (key === 'Backspace') this.number = this.number.slice(0, -1)
    else if (key === '-') this.number = this.number.startsWith('-') ? this.number.slice(1) : `-${this.number}`
    else if (/^[0-9]$/.test(key) || (key === '.' && !this.number.includes('.')) || key === ',') this.number += key === ',' ? '.' : key
    else return false
    this.show()
    return true
  }

  get typed() {
    const n = Number(this.number)
    return this.number && this.number !== '-' && this.number !== '.' && Number.isFinite(n) ? n : null
  }

  show() {
    const { studio, stage } = this
    const next = this[this.kind]()
    this.scene = next
    studio.doc.show(next)
    stage.update()
    studio.draw('view')
  }

  get snaps() {
    return this.studio.snaps !== this.free
  }

  move() {
    const { axes, sides, pivot, start, stage, typed } = this
    const now = this.measure()
    let by = [0, 0, 0]
    if (typed !== null) by = mul(axes?.length === 1 ? sides[axes[0]] : [1, 0, 0], typed)
    else if (now !== null && start !== null) by = axes?.length === 1 ? mul(sides[axes[0]], now - start) : sub(now, start)
    if (typed === null && this.snaps) {
      // Along an axis of the scene it ends on whole steps of the scene; along another it goes in whole steps.
      const { step } = stage
      if (this.straight) by = by.map((n, k) => (Math.abs(n) < 1e-9 ? 0 : snapped(pivot[k] + n, step) - pivot[k]))
      else if (axes?.length === 1) by = mul(sides[axes[0]], snapped(now - start, step))
    }
    this.by = by
    this.told = axes?.length === 1 ? [`${AXES[axes[0]]} ${metres(dot(by, sides[axes[0]]))}`] : by.map((n, k) => [n, k]).filter(([n]) => Math.abs(n) > 1e-9).map(([n, k]) => `${AXES[k]} ${metres(n)}`)
    return this.each((item) => {
      const back = inverse(item.group)
      return back ? { position: rounded(add(item.at.position, sub(moved(back, by), moved(back, [0, 0, 0]))), 5) } : {}
    })
  }

  // straight says that the handles lie along the scene, not along an object that is turned.
  get straight() {
    return this.sides.every((side, k) => Math.abs(side[k]) > 0.999999)
  }

  turn() {
    const { axis, pivot, start, typed } = this
    let by = typed
    if (by === null) {
      const now = this.measure()
      // Past half a turn the angle begins again: how often it did is counted.
      if (this.last !== undefined && Math.abs(now - this.last) > 180) this.turns += now < this.last ? 1 : -1
      this.last = now
      by = now - start + this.turns * 360
      by = this.snaps ? snapped(by, 15) : round(by, this.free ? 0 : 1)
    }
    this.by = by
    this.told = [`${round(by, 1)}°`]
    const q = turnAbout(axis, by)
    return this.each((item) => {
      const back = inverse(item.group)
      if (!back) return {}
      // In the group's own place the axis is another one.
      const own = turnAbout(spin(turnBack(partsOf(item.group).turn), axis), by)
      const rotation = rounded(anglesNear(anglesOf(turned(own, turnOf(item.at.rotation))), item.at.rotation), 2)
      const off = sub(moved(item.group, item.at.position), pivot)
      return { rotation, ...(length(off) > 1e-7 ? { position: rounded(moved(back, add(pivot, spin(q, off))), 5) } : {}) }
    })
  }

  size() {
    const { axes, start, typed, long, stage } = this
    const now = this.measure()
    let by = typed ?? (start ? now / start : 1)
    const k = axes?.length === 1 ? axes[0] : long ? long.indexOf(Math.max(...long)) : 0
    if (typed === null && this.snaps) {
      if (long?.[k] > 1e-6) by = Math.max(snapped(long[k] * by, stage.step), stage.step) / long[k]
      else by = Math.max(snapped(by, 0.1), 0.1)
    }
    if (!Number.isFinite(by) || Math.abs(by) < 1e-3) by = 1e-3
    this.by = by
    const factors = axes?.length === 1 ? [0, 1, 2].map((i) => (i === axes[0] ? by : 1)) : [by, by, by]
    this.told = [`× ${round(by, 2)}`, ...(long ? [axes?.length === 1 ? metres(long[k] * by) : long.map((n) => metres(n * by, '')).join(' × ') + ' m'] : [])]
    const { pivot } = this
    return this.each((item) => {
      const back = inverse(item.group)
      if (!back) return {}
      const position = this.items.length > 1 ? rounded(moved(back, add(pivot, mul(sub(moved(item.group, item.at.position), pivot), by))), 5) : null
      const scaled = this.studio.moves(item.name, 'scale') ? { scale: item.at.scale.map((n, i) => n * factors[i]) } : resized(item.object, factors)
      return { ...neat(scaled), ...(position ? { position } : {}) }
    })
  }

  // set has it stand on the surface under the pointer, turned with that: as the tool attach does it. A number turns it there. Over nothing
  // it stays as it was last.
  set() {
    const { stage, studio, names, base, typed, x, y } = this
    const own = new Set()
    for (const name of names) walk({ objects: [find(base, name).object] }, (one) => void own.add(one.name))
    const hit = stage.hit(x, y, { locked: true, without: own })
    if (!hit) return this.scene ?? base
    try {
      const { scene } = setOnto(base, studio.builder, names, readOnto({ object: hit.name, at: [hit.point], ...(typed === null ? {} : { turn: typed }) }, names[0]))
      this.told = [`on ${hit.name}`, ...(typed === null ? [] : [`${typed}°`])]
      return scene
    } catch (error) {
      if (!(error instanceof Cannot)) throw error
      this.told = [error.message]
      return this.scene ?? base
    }
  }

  // each gives the scene in which every one of them is as change(item) says.
  each(change) {
    let next = this.base
    for (const item of this.items) {
      const { position, rotation, scale, ...own } = change(item)
      const place = Object.fromEntries(Object.entries({ position, rotation, scale }).filter(([, value]) => value))
      next = this.studio.placed(next, item.name, { ...place, ...own })
    }
    return next
  }

  end() {
    const { studio, scene, copy, names } = this
    studio.gesture = null
    if (!scene || (scene === this.base && !copy)) return this.cancel()
    return studio.attempt(() => studio.commit(scene, this.title, copy ? { pick: names } : {}))
  }

  cancel() {
    const { studio, stage } = this
    studio.gesture = null
    studio.doc?.show(null)
    stage.update()
    studio.draw()
  }
}

// neat rounds the numbers of fields.
const neat = (fields) => {
  const go = (value) => (typeof value === 'number' ? round(value, 5) : Array.isArray(value) ? value.map(go) : value)
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, go(value)]))
}

export const metres = (n, unit = ' m') => `${round(n, 3)}${unit}`

// around are two directions at right angles to an axis.
export function around(axis) {
  const u = unit(cross(Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], axis))
  return [u, cross(axis, u)]
}

// anglesNear writes the same turn with the angles nearest to those it had, so that a full round stays one.
export function anglesNear(angles, last) {
  const near = (list) => list.map((n, k) => n + Math.round((last[k] - n) / 360) * 360)
  const one = near(angles)
  const other = near([angles[0] + 180, 180 - angles[1], angles[2] + 180])
  const off = (list) => list.reduce((sum, n, k) => sum + Math.abs(n - last[k]), 0)
  return off(other) < off(one) - 1e-6 ? other : one
}

// freeOf are those of what is picked that a hand can take: not what is locked, nor what nobody sees.
export const freeOf = ({ world }, { tops }) => tops.filter((name) => !world.isLocked(name) && !world.isHidden(name))

// pivotOf is what the handles stand at: where an object has its own middle, or the middle of several.
export function pivotOf(stage, names) {
  const { world } = stage
  if (names.length === 1) {
    const matrix = world.matrixOf(names[0])
    if (matrix) return [matrix[12], matrix[13], matrix[14]]
  }
  const points = names.map((name) => world.middleOf(name)).filter(Boolean)
  return points.length ? mul(points.reduce(add), 1 / points.length) : [0, 0, 0]
}

// sidesOf are the three directions of the handles: the scene's, or the object's own. Sizes are always along its own.
export function sidesOf(stage, studio, names, kind = studio.tool) {
  if (names.length !== 1 || (!studio.own && kind !== 'size')) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]] // prettier-ignore
  const matrix = stage.world.matrixOf(names[0])
  if (!matrix) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]] // prettier-ignore
  return [0, 4, 8].map((i) => unit([matrix[i], matrix[i + 1], matrix[i + 2]]))
}
