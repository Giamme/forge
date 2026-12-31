// cloth.js: a sheet of cloth that falls until it lies: its points are held at their distances from one another, and kept
// out of what they fall on. There is no chance in it and no clock: the same cloth over the same table falls the same.
import { netOf } from './net.js'
import { Tree } from './tree.js'
import { cross, determinant, distance, dot, length, moved, normalMatrix, sub, unit } from './vec.js'
import { pointOf } from './body.js'

const STEP = 1 / 60 // seconds
const ROUNDS = 16 // times a step that the threads are pulled back to their length
const LAST = 20 // and this often it is evened out at the end
const PULL = 9.81
const SLOW = 0.985 // of its speed that it keeps each step
const AIR = 3 // how much the air pushes at a cloth, for how heavy that is
const MOST = 20

// solidsOf puts the bodies that something falls on, each { mesh, matrix }, in one tree, with where their skin looks.
export function solidsOf(parts) {
  const [points, index, looks] = [[], [], []]
  for (const { mesh, matrix } of parts) {
    const from = points.length / 3
    const turn = normalMatrix(matrix)
    // A body that is mirrored has its faces the other way round.
    const flip = determinant(matrix) < 0
    for (let i = 0; i < mesh.positions.length; i += 3) {
      for (const n of moved(matrix, [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]])) points.push(n)
      const [x, y, z] = [mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]]
      const n = unit([0, 1, 2].map((k) => turn[k] * x + turn[3 + k] * y + turn[6 + k] * z))
      for (const one of n) looks.push(flip ? -one : one)
    }
    for (let i = 0; i < mesh.index.length; i += 3) index.push(from + mesh.index[i], from + mesh.index[i + (flip ? 2 : 1)], from + mesh.index[i + (flip ? 1 : 2)])
  }
  const tree = new Tree(Float64Array.from(points), Uint32Array.from(index))
  // lookAt is where the skin looks at the place that the tree has found last.
  const lookAt = () => {
    const out = [0, 0, 0]
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[k] += looks[index[tree.found * 3 + j] * 3 + k] * tree.parts[j]
    return unit(out)
  }
  return { tree, lookAt }
}

// drape lets a body fall as cloth does. pins says how firmly each point is held, down is the way it falls, wind what blows
// at it, in metres a second. It gives the places of its points.
export function drape(of, how) {
  const cloth = new Cloth(of, how)
  const steps = Math.round(how.time / STEP)
  // The last part of the time it comes to rest.
  for (let step = 0; step < steps; step++) cloth.fall(step > steps * 0.75 ? 0.9 : SLOW)
  cloth.settle()
  return Array.from(cloth.now)
}

// Cloth is a body while it falls: now and was are the places of its points in this step and in the one before.
class Cloth {
  constructor(of, { solids, pins, down, gap, stiff, wind }) {
    const count = of.points.length / 3
    const net = netOf(of)
    this.free = Float64Array.from({ length: count }, (_, i) => ((pins && pins[i] > 0.5) || !net.around(i).length ? 0 : 1))
    if (!this.free.some((n) => n)) throw new Error('pin holds all of it: nothing is left to fall')
    Object.assign(this, { of, net, down, gap, wind, tree: solids?.tree, lookAt: solids?.lookAt })
    this.now = Float64Array.from(of.points)
    this.was = this.now.slice()
    this.threads = threadsOf(of, net, stiff)
    this.tethers = pins ? tethersOf(pins, count, this.threads) : null
    this.near = new Uint8Array(count) // the points that have the solid close by: threads between those are looked at as well
    this.reach = Math.max(gap * 3, this.threads.longs.slice(0, net.edges.length).reduce((sum, n) => sum + n, 0) / Math.max(1, net.edges.length))
    this.blows = length(wind) > 0
  }

  // fall is one step of the time. keep is how much of its speed stays.
  fall(keep) {
    const { now, was, free, down } = this
    const push = this.blows ? this.blown() : null
    const before = now.slice()
    for (let i = 0; i < free.length; i++) {
      if (!free[i]) continue
      for (let k = 0; k < 3; k++) {
        const o = i * 3 + k
        now[o] += (now[o] - was[o]) * keep + (down[k] * PULL + (push ? push[o] : 0)) * STEP * STEP
      }
    }
    was.set(before)
    this.pull(ROUNDS)
    if (this.tethers) this.tether()
    if (!this.tree) return
    this.lie(before)
    this.lieBetween(before)
  }

  // blown is how the wind pushes at each point.
  blown() {
    const { of, net, now, was, wind } = this
    const push = new Float64Array(now.length)
    for (const face of of.faces) {
      const at = (i) => pointOf(now, i)
      // The way a face looks is that of its two diagonals, which for a triangle are two of its sides.
      const [a, b, c, d = a] = face
      const n = unit(cross(sub(at(c), at(a)), sub(at(d), at(b))))
      // The air pushes at what stands in its way, as fast as it goes past it, and drags a little along the rest.
      const past = [0, 1, 2].map((k) => wind[k] - face.reduce((sum, i) => sum + now[i * 3 + k] - was[i * 3 + k], 0) / face.length / STEP)
      const against = dot(n, past)
      const much = Math.min(MOST, Math.abs(against) * AIR) * against
      const drags = Math.min(MOST, length(past) * AIR * 0.12)
      for (const i of face) for (let k = 0; k < 3; k++) push[i * 3 + k] += (n[k] * much + past[k] * drags) / net.around(i).length
    }
    return push
  }

  // pull gives the threads their length back, so many times over.
  pull(rounds) {
    const { now, free } = this
    const { ends, longs, firms } = this.threads
    for (let round = 0; round < rounds; round++) {
      // Once from the first to the last and once back, so that a pull goes through all of the cloth.
      for (let m = 0; m < longs.length; m++) {
        const n = round & 1 ? longs.length - 1 - m : m
        const [a, b] = [ends[n * 2], ends[n * 2 + 1]]
        const both = free[a] + free[b]
        if (!both) continue
        const [i, j] = [a * 3, b * 3]
        const [x, y, z] = [now[j] - now[i], now[j + 1] - now[i + 1], now[j + 2] - now[i + 2]]
        const far = Math.sqrt(x * x + y * y + z * z)
        if (far < 1e-12) continue
        const much = ((far - longs[n]) / far) * firms[n]
        const [p, q] = [(much * free[a]) / both, (much * free[b]) / both]
        now[i] += x * p
        now[i + 1] += y * p
        now[i + 2] += z * p
        now[j] -= x * q
        now[j + 1] -= y * q
        now[j + 2] -= z * q
      }
    }
  }

  // tether brings back what got further from where it is pinned than the cloth reaches.
  tether() {
    const { now, free } = this
    const { tied, most } = this.tethers
    for (let i = 0; i < free.length; i++) {
      if (!free[i] || tied[i] < 0) continue
      const [o, p] = [i * 3, tied[i] * 3]
      const far = Math.hypot(now[o] - now[p], now[o + 1] - now[p + 1], now[o + 2] - now[p + 2])
      if (far > most[i]) for (let k = 0; k < 3; k++) now[o + k] = now[p + k] + ((now[o + k] - now[p + k]) * most[i]) / far
    }
  }

  // lie puts the points that met the solid on it. before are the places they came from.
  lie(before) {
    const { now, was, free, near, gap } = this
    for (let i = 0; i < free.length; i++) {
      if (!free[i]) {
        near[i] = 1
        continue
      }
      const met = this.met(i, before)
      if (!met) continue
      const o = i * 3
      for (let k = 0; k < 3; k++) {
        now[o + k] = met.at[k] + met.n[k] * gap
        // It drags on what it lies on.
        was[o + k] = now[o + k] - (now[o + k] - was[o + k]) * 0.3
      }
      const speed = [0, 1, 2].map((k) => now[o + k] - was[o + k])
      const into = Math.min(0, dot(speed, met.n))
      for (let k = 0; k < 3; k++) was[o + k] += met.n[k] * into
    }
  }

  // met is where a point went into the solid, or came closer to it than the gap: { at, n }, n being the way the solid looks
  // there, or null. It finds out as well whether the point is near.
  met(i, before) {
    const { now, near, tree, gap } = this
    const o = i * 3
    near[i] = 0
    const [x, y, z] = [before[o], before[o + 1], before[o + 2]]
    const way = [now[o] - x, now[o + 1] - y, now[o + 2] - z]
    const far = Math.hypot(...way)
    if (far > gap * 0.5 && tree.ray(x, y, z, way[0] / far, way[1] / far, way[2] / far, far)) {
      near[i] = 1
      const n = this.lookAt()
      if (dot(n, way) < 0) return { at: Array.from(tree.at), n }
    }
    if (!tree.nearest(now[o], now[o + 1], now[o + 2], this.reach)) return null
    near[i] = 1
    const n = this.lookAt()
    return dot(this.off(now[o], now[o + 1], now[o + 2]), n) < gap ? { at: Array.from(tree.at), n } : null
  }

  // off is the way to a place from the one that the tree found last.
  off(x, y, z) {
    const { at } = this.tree
    return [x - at[0], y - at[1], z - at[2]]
  }

  // lieBetween looks at the threads between points that are near. One whose ends are both outside may still go through a thin
  // rim: its middle does not go in either, from where it was, and takes them along.
  lieBetween(before) {
    const { net, now, was, free, near, tree, gap } = this
    for (const { a, b } of net.edges) {
      if (!near[a] || !near[b] || !(free[a] + free[b])) continue
      const [i, j] = [a * 3, b * 3]
      const mid = (at) => [0, 1, 2].map((k) => (at[i + k] + at[j + k]) / 2)
      const [from, to] = [mid(before), mid(now)]
      const way = sub(to, from)
      const far = length(way)
      if (far < 1e-9 || !tree.ray(...from, way[0] / far, way[1] / far, way[2] / far, far + gap * 0.5)) continue
      const n = this.lookAt()
      if (dot(n, way) >= 0) continue
      const deep = gap * 0.5 - dot(this.off(...to), n)
      if (!(deep > 0)) continue
      const much = (deep * 2) / (free[a] + free[b])
      for (const [o, own] of [[i, free[a]], [j, free[b]]]) for (let k = 0; k < 3; k++) {
        now[o + k] += n[k] * much * own
        was[o + k] += n[k] * much * own
      }
    }
  }

  // settle evens it out at the end where it lies: what still shows through it goes out, and the threads get their length back.
  settle() {
    const { of, net, tree, free } = this
    for (let round = 0; tree && round < LAST; round++) {
      this.pull(2)
      for (let i = 0; i < free.length; i++) this.out([i], [1])
      for (const { a, b } of net.edges) for (const part of [0.25, 0.5, 0.75]) this.out([a, b], [part, 1 - part])
      for (const face of of.faces) this.out(face, face.map(() => 1 / face.length))
    }
  }

  // out takes a place of the cloth out of the solid when it is a little within it. The place is a mean of some points, of
  // each a part.
  out(points, parts) {
    const { now, free, near, gap, reach } = this
    const own = points.reduce((sum, i, l) => sum + parts[l] * parts[l] * free[i], 0)
    if (!own || points.some((i) => !near[i])) return
    const [x, y, z] = [0, 1, 2].map((k) => points.reduce((sum, i, l) => sum + now[i * 3 + k] * parts[l], 0))
    if (!this.tree.nearest(x, y, z, reach)) return
    const n = this.lookAt()
    const deep = gap * 0.6 - dot(this.off(x, y, z), n)
    // One that is far within it has come there from another side than the nearest.
    if (!(deep > 0 && deep < reach * 0.6)) return
    points.forEach((i, l) => {
      for (let k = 0; k < 3; k++) now[i * 3 + k] += (n[k] * deep * free[i] * parts[l]) / own
    })
  }
}

// threadsOf are the threads of a cloth: ends has the two points of each, [a, b, …], longs how long it is, and firms how
// firmly it keeps that: the edges, which come first, and what goes across a face firmly, from one neighbour of a point to the
// one across from it as stiffly as the cloth is.
function threadsOf({ points, faces }, net, stiff) {
  const [ends, longs, firms] = [[], [], []]
  const thread = (a, b, firm) => {
    ends.push(a, b)
    longs.push(distance(pointOf(points, a), pointOf(points, b)))
    firms.push(firm)
  }
  for (const { a, b } of net.edges) thread(a, b, 1)
  for (const face of faces) for (let i = 2; i < face.length - 1; i++) {
    thread(face[0], face[i], 0.35)
    if (face.length === 4) thread(face[1], face[3], 0.35)
  }
  for (let i = 0; stiff > 0 && i < points.length / 3; i++) {
    const at = pointOf(points, i)
    const beside = net.at(i).map((e) => (net.edges[e].a === i ? net.edges[e].b : net.edges[e].a))
    const ways = beside.map((j) => unit(sub(pointOf(points, j), at)))
    for (let m = 0; m < beside.length; m++) for (let n = m + 1; n < beside.length; n++) if (dot(ways[m], ways[n]) < -0.9) thread(beside[m], beside[n], stiff * 0.4)
  }
  return { ends, longs, firms }
}

// tethersOf says for each point to which pinned one it is tied, or -1, and how far from there it gets at the most: no further
// than the way there over the cloth, which keeps that from growing long under its own weight.
function tethersOf(pins, count, { ends, longs }) {
  const [tied, most] = [new Int32Array(count).fill(-1), new Float64Array(count).fill(Infinity)]
  for (let i = 0; i < count; i++) if (pins[i] > 0.5) [tied[i], most[i]] = [i, 0]
  for (let changes = 1; changes; ) {
    changes = 0
    for (let n = 0; n < longs.length; n++) {
      const [a, b] = [ends[n * 2], ends[n * 2 + 1]]
      for (const [from, to] of [[a, b], [b, a]]) {
        if (most[from] + longs[n] >= most[to] - 1e-12) continue
        most[to] = most[from] + longs[n]
        tied[to] = tied[from]
        changes++
      }
    }
  }
  return { tied, most }
}
