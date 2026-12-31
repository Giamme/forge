// beneath.js: the sculpt that a light body lies over, while a hand works on the light one (meshing.js): which object that is,
// where a line of sight meets its surface, and that surface itself, for lines that are drawn on it (flowing.js) and faces that
// are laid on it (laying.js). A light body and its sculpt have their own places in common, wherever the two stand in the scene.
// It is made ready bit by bit while the page has nothing else to do.
import { triangles } from '../geo/body.js'
import { bodyAlone, packedIn } from '../geo/build.js'
import { denseIn, groundOf } from '../geo/lay.js'
import { formOf } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { SAME, add, aimed, cross, determinant, distance, inverse, length, moved, sub, unit } from '../geo/vec.js'
import { idle } from './soon.js'

const ALIKE = 0.012 // of its size: how far a place may be from the surface on the other side of a middle that parts it in two,
const MOST = 0.95 // how many of its places have to be so near,
const ASKED = 500 // and how many are asked

// sculptOf is the name of the object that a light body lies over, or null: what has its form from another says it, then what
// is laid on one, then what looks like one.
export function sculptOf(scene, object) {
  if (!object) return null
  const laid = object.modifiers?.find(({ kind, over }) => kind === 'lay' && over)?.over
  return [formOf(object), laid, ...(object.looksOf ?? [])].find((name) => name && name !== object.name && find(scene, name)) ?? null
}

// shows says whether an object is seen: neither it nor what it lies in is hidden.
export function shows(scene, name) {
  const found = name && find(scene, name)
  return Boolean(found) && ![found.object, ...found.path].some((one) => one.hidden)
}

const isSame = (one, other) => one.every((n, i) => Math.abs(n - other[i]) < 1e-9)

// plainly puts bodies together as triangles, in the place of the object that they are of: what denseIn takes as it is.
function plainly(parts) {
  const all = parts.map(packedIn)
  const points = new Float64Array(all.reduce((sum, { packed }) => sum + packed.points.length, 0))
  const index = new Uint32Array(all.reduce((sum, { packed: { starts, corners } }) => sum + corners.length - (starts.length - 1) * 2, 0) * 3)
  let [first, many] = [0, 0]
  for (const { packed: { points: own, starts, corners }, matrix } of all) {
    const still = isSame(matrix, SAME)
    if (still) points.set(own, first * 3)
    else for (let i = 0; i < own.length; i += 3) points.set(moved(matrix, [own[i], own[i + 1], own[i + 2]]), first * 3 + i)
    const turned = determinant(matrix) < 0
    const put = (a, b, c) => {
      if (a === b || b === c || a === c) return
      index[many++] = first + a
      index[many++] = first + (turned ? c : b)
      index[many++] = first + (turned ? b : c)
    }
    const far = (a, b) => Math.hypot(own[a * 3] - own[b * 3], own[a * 3 + 1] - own[b * 3 + 1], own[a * 3 + 2] - own[b * 3 + 2])
    for (let f = 0; f < starts.length - 1; f++) {
      const [o, sides] = [starts[f], starts[f + 1] - starts[f]]
      const [a, b, c, d] = [corners[o], corners[o + 1], corners[o + 2], corners[o + 3]]
      if (sides === 3) put(a, b, c)
      else if (sides === 4 && far(a, c) <= far(b, d) * 1.0001) put(a, b, c), put(a, c, d)
      else if (sides === 4) put(b, c, d), put(b, d, a)
      else {
        const face = Array.from(corners.subarray(o, o + sides))
        const cut = triangles(own, face)
        for (let i = 0; i < cut.length; i += 3) put(face[cut[i]], face[cut[i + 1]], face[cut[i + 2]])
      }
    }
    first += own.length / 3
  }
  const corners = index.slice(0, many)
  return { points, starts: Uint32Array.from({ length: many / 3 + 1 }, (_, t) => t * 3), corners, uvs: null }
}

export class Beneath {
  // held is the light body (held.js); without one it is of the object `name` alone.
  constructor(studio, held, name = null) {
    Object.assign(this, { studio, held, name })
    this.own = name
    this.key = null // of what bodies the surface here is
    this.ground = null // that surface: near(place), path(places), ring(place), round(place, radius) (geo/flow/lines.js)
    this.part = null // the same as a change gets it that names the sculpt (context.others)
    this.coming = null // the next of all that: { key, steps }
    this.scene = null // the scene that was looked at last, while nothing in it waits
  }

  // now is what the sculpt is made of: { key, parts }, or null while that is being made, or where there is none.
  now() {
    const { studio, held } = this
    const { scene } = studio.doc
    if (scene === this.scene) return this.known
    const name = this.own ?? sculptOf(scene, held.object)
    this.name = name
    const parts = name ? bodyAlone(scene, studio.builder, find(scene, name).object).filter(({ made }) => made) : []
    if (parts.some(({ made }) => made.waiting)) return null
    this.scene = scene
    this.wrong = parts.find(({ made }) => made.error)?.made.error ?? null
    const there = this.wrong ? [] : parts.filter(({ made }) => made.mesh.index.length)
    return (this.known = there.length ? { key: there.map(({ made, matrix }) => `${made.key} ${matrix.join()}`).join('\n'), parts: there } : null)
  }

  // ready says whether the surface is there. With now it is made so at once.
  ready(now = false) {
    const next = this.now()
    if (!next) return false
    if (next.key === this.key) return true
    if (this.coming?.key !== next.key) {
      const own = { key: next.key }
      own.steps = [
        () => (own.part = { key: `beneath ${next.key}`, packed: plainly(next.parts), matrix: SAME }),
        () => (own.dense = denseIn([own.part], this.name)),
        () => (own.ground = groundOf(own.dense)),
        () => (own.area = areaOf(own.dense)),
      ]
      this.coming = own
    }
    const { steps } = this.coming
    if (now) while (steps.length) steps.shift()()
    if (!steps.length) this.take()
    else this.later()
    return !steps.length
  }

  later() {
    if (this.waits) return
    this.waits = true
    idle(() => {
      this.waits = false
      if (this.gone || !this.coming) return
      if (this.now()?.key === this.coming.key) this.coming.steps.shift()?.()
      else this.coming = null
      if (this.coming?.steps.length) return this.later()
      if (this.coming) this.take()
      this.studio.stage?.wake()
      return this.studio.draw('panes')
    })
  }

  take() {
    const { key, part, dense, ground, area } = this.coming
    Object.assign(this, { key, part, dense, ground, area, coming: null })
    this.alike = new Map()
  }

  // whole has it ready, however long that takes, without the page standing still for all of it.
  async whole() {
    await this.studio.builder.ready(this.studio.doc.scene)
    while (!this.ready()) {
      if (!this.now()) throw new Error(this.wrong ?? `${this.name} has no body that a light mesh could lie over`)
      await new Promise(idle)
    }
    return this
  }

  // others are the bodies that a change gets which names the sculpt.
  get others() {
    return { [`${this.name} by itself`]: [this.part] }
  }

  // long is how large the sculpt is from corner to corner, in its own metres.
  get long() {
    const { boxes } = this.ground.tree
    return Math.hypot(boxes[9] - boxes[6], boxes[10] - boxes[7], boxes[11] - boxes[8])
  }

  // isEven says whether both sides of an axis (0, 1, 2) are about the same.
  isEven(axis) {
    if (!this.alike.has(axis)) {
      const { points } = this.dense
      const step = Math.max(1, Math.floor(points.length / 3 / ASKED))
      const near = this.long * ALIKE
      let [all, good] = [0, 0]
      for (let i = 0; i < points.length / 3; i += step, all++) {
        const other = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
        other[axis] = -other[axis]
        if (this.ground.tree.nearest(...other, near)) good++
      }
      this.alike.set(axis, good >= all * MOST)
    }
    return this.alike.get(axis)
  }

  // ---- in the view

  // stands are the places where the two show, each once: those of the light body, and those of the sculpt where that stands
  // elsewhere. Each is { matrix, back, size } as copies in held.js.
  stands() {
    const out = []
    const put = (matrix) => {
      if (out.some((one) => isSame(one.matrix, matrix))) return
      const back = inverse(matrix)
      if (back) out.push({ matrix, back, size: Math.cbrt(Math.abs(determinant(matrix))) })
    }
    for (const { matrix } of this.held?.copies() ?? []) put(matrix)
    for (const { post } of this.studio.stage.world.nodes.get(this.name) ?? []) put(Array.from(post.matrixWorld.elements))
    return out
  }

  // meet is the place of the sculpt under a place of the view: { at, looks, stand, place, deep }, or null. at is told in the
  // place that both bodies have in common, and place in the scene.
  meet(x, y) {
    const { ground } = this
    if (!ground) return null
    const { from, to } = this.studio.stage.ray(x, y)
    let best = null
    for (const stand of this.stands()) {
      const { tree } = ground
      if (!tree.ray(...moved(stand.back, from), ...unit(aimed(stand.back, to)))) continue
      const at = Array.from(tree.at)
      const place = moved(stand.matrix, at)
      const deep = distance(place, from)
      if (!best || deep < best.deep) best = { at, looks: looksOf(tree), stand, place, deep }
    }
    return best
  }

  // sees says whether nothing of the sculpt lies before a place of it.
  sees(at, stand) {
    const { stage } = this.studio
    const spot = stage.spot(moved(stand.matrix, at))
    if (!spot) return false
    const from = moved(stand.back, stage.ray(spot[0], spot[1]).from)
    const way = sub(at, from)
    const far = length(way)
    return !this.ground.tree.ray(...from, ...unit(way), far - this.long * 0.01)
  }
}

// looksOf is where the triangle looks that a tree found last.
function looksOf({ points, index, found }) {
  const [a, b, c] = [0, 1, 2].map((k) => index[found * 3 + k] * 3).map((i) => [points[i], points[i + 1], points[i + 2]])
  return unit(cross(sub(b, a), sub(c, a)))
}

function areaOf({ points: p, index }) {
  let sum = 0
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3]
    const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return sum
}

// around is a circle about a place that lies on the surface, for where a ring that is as far off everywhere cannot be drawn.
export function circleOn(ground, at, looks, radius, many = 48) {
  const x = unit(cross(looks, Math.abs(looks[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]))
  const y = cross(looks, x)
  return Array.from({ length: many }, (_, i) => {
    const a = (i / many) * 2 * Math.PI
    return ground.near(add(at, add(x.map((n) => n * Math.cos(a) * radius), y.map((n) => n * Math.sin(a) * radius)))).at
  })
}
