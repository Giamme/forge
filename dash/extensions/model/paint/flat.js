// flat.js: a body's texture as it lies on the square: where the borders of its pieces are, and which place on the body is
// which on the square, both ways. made is what Coats gives (of, flat): its mesh has the places.
import { sub, unit } from '../geo/vec.js'
import { Tree } from './tree.js'

const GRID = 64 // fields across, to find what lies at a place

const known = new WeakMap()
export function flatOf(made) {
  if (!known.has(made.mesh)) known.set(made.mesh, new Flat(made))
  return known.get(made.mesh)
}

class Flat {
  constructor({ mesh, shift = [0, 0, 0] }) {
    Object.assign(this, { mesh, shift })
    const { uvs, index } = mesh
    // Corners that several triangles have on the same place of the square are one, whatever way each looks there.
    const own = new Map()
    this.same = Array.from({ length: uvs.length / 2 }, (_, i) => {
      const key = `${Math.round(uvs[i * 2] * 1e5)} ${Math.round(uvs[i * 2 + 1] * 1e5)}`
      if (!own.has(key)) own.set(key, own.size)
      return own.get(key)
    })
    const edges = new Map()
    for (let i = 0; i < index.length; i++) {
      const next = i % 3 === 2 ? i - 2 : i + 1
      const [a, b] = [this.same[index[i]], this.same[index[next]]]
      const key = a < b ? `${a} ${b}` : `${b} ${a}`
      edges.set(key, edges.has(key) ? null : [index[i], index[next]])
    }
    // lines are the borders of the pieces: four numbers each, from u, v to u, v, from 0 to 1 and v from below.
    this.lines = Float32Array.from([...edges.values()].filter(Boolean).flatMap(([a, b]) => [uvs[a * 2], uvs[a * 2 + 1], uvs[b * 2], uvs[b * 2 + 1]]))
  }

  // pieces says of each triangle to which piece of the square it belongs.
  get pieces() {
    if (this.pieces_) return this.pieces_
    const { mesh: { index }, same } = this
    const up = Array.from({ length: same.reduce((most, n) => Math.max(most, n), -1) + 1 }, (_, i) => i)
    const top = (i) => {
      while (up[i] !== i) i = up[i] = up[up[i]]
      return i
    }
    for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) up[top(same[index[i + k]])] = top(same[index[i]])
    const names = new Map()
    this.pieces_ = Int32Array.from({ length: index.length / 3 }, (_, t) => {
      const root = top(same[index[t * 3]])
      if (!names.has(root)) names.set(root, names.size)
      return names.get(root)
    })
    return this.pieces_
  }

  // at is what lies at a place of the square: { at, looks, triangle, parts, piece }, or null where nothing does. at is a place
  // on the body in its own place, as strokes have them, looks where the body looks there, and parts how much each corner of
  // the triangle has to do with it.
  at(u, v) {
    this.fields ??= this.sorted()
    const { mesh: { index, uvs, positions, normals }, shift, fields } = this
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null
    for (const t of fields[Math.min(GRID - 1, Math.floor(v * GRID)) * GRID + Math.min(GRID - 1, Math.floor(u * GRID))]) {
      const [a, b, c] = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]]
      const [bu, bv, cu, cv] = [uvs[b * 2] - uvs[a * 2], uvs[b * 2 + 1] - uvs[a * 2 + 1], uvs[c * 2] - uvs[a * 2], uvs[c * 2 + 1] - uvs[a * 2 + 1]]
      const all = bu * cv - bv * cu
      if (!all) continue
      const [pu, pv] = [u - uvs[a * 2], v - uvs[a * 2 + 1]]
      const q = (pu * cv - pv * cu) / all
      const r = (bu * pv - bv * pu) / all
      if (q < -1e-6 || r < -1e-6 || q + r > 1 + 1e-6) continue
      const parts = [1 - q - r, q, r]
      const mean = (list) => [0, 1, 2].map((k) => list[a * 3 + k] * parts[0] + list[b * 3 + k] * parts[1] + list[c * 3 + k] * parts[2])
      return { at: sub(mean(positions), shift), looks: unit(mean(normals)), triangle: t, parts, piece: this.pieces[t] }
    }
    return null
  }

  sorted() {
    const { index, uvs } = this.mesh
    const fields = Array.from({ length: GRID * GRID }, () => [])
    const of = (n) => Math.max(0, Math.min(GRID - 1, Math.floor(n * GRID)))
    for (let t = 0; t < index.length / 3; t++) {
      const [us, vs] = [0, 1].map((k) => [0, 1, 2].map((c) => uvs[index[t * 3 + c] * 2 + k]))
      for (let y = of(Math.min(...vs)); y <= of(Math.max(...vs)); y++) for (let x = of(Math.min(...us)); x <= of(Math.max(...us)); x++) fields[y * GRID + x].push(t)
    }
    return fields
  }

  // to is the place on the square of what of the body is nearest to a place, in the body's own place: [u, v], or null.
  to(place) {
    const { mesh: { index, uvs, positions }, shift } = this
    this.tree ??= new Tree(positions, index)
    const p = place.map((n, k) => n + shift[k])
    const t = this.tree.nearest(...p)
    if (t < 0) return null
    const [a, b, c] = [0, 1, 2].map((k) => index[t * 3 + k])
    const { hitU: q, hitV: r } = this.tree
    return [0, 1].map((k) => uvs[a * 2 + k] * (1 - q - r) + uvs[b * 2 + k] * q + uvs[c * 2 + k] * r)
  }
}
