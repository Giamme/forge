// finer.js: cuts the body of a person to the part that is wanted, and makes it finer as Catmull and Clark did, in lists of numbers, as
// a head has hundreds of thousands of points. What is known of a point, such as how red it is, goes along with it.

import { layFlat } from '../charts.js'
import { flatOf, sheetsOf } from './sheets.js'

const DM = 1e-3 // of what people.js counts in: the numbers here are tenths of a metre, of a person who stands 1.66 m high
const NEAR = 0.3 // of an edge: a point that is no further from a cut is on it

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
// less is the smaller of two numbers, rounded off where they are about the same.
const less = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25 } // prettier-ignore

// What is left of a body for each part: where the number is above 0, for a point of the plain body.
const CUTS = {
  // A head is cut straight, as what it has become is, and not as the plain one was: so it stands.
  head: (of, skin) => {
    let [low, many] = [0, 0]
    for (let i = 0; i < of.half; i++) {
      const [x, y, z] = [0, 1, 2].map((k) => of.points[i * 3 + k] * DM)
      if (Math.abs(y - 5.66) > 0.09 || Math.hypot(x, z - 0.15) > 0.64) continue
      low += skin[i * 3 + 1] * 10
      many++
    }
    return ([x, y, z], i) => (Math.hypot(x, z * 0.7) > 1.25 && y < 6 ? -1 : skin[i * 3 + 1] * 10 - low / many)
  },
  bust: () => ([x, y, z]) => less(y - 4.42 - Math.max(0, 0.5 - z) * 0.35 - x * x * 0.1, 2.02 - Math.abs(x) + (y - 4.9) * 0.35, 0.4),
  figure: () => () => 1,
  hand: (of) => {
    const [wrist, elbow] = [of.bones['l-hand'], of.bones['l-elbow']]
    const way = wrist.map((n, k) => n - elbow[k])
    const long = Math.hypot(...way)
    const at = wrist.map((n, k) => n - (way[k] / long) * 0.55)
    return (p) => (p[0] > 3.2 && p[1] > 0.6 ? dot([p[0] - at[0], p[1] - at[1], p[2] - at[2]], way) / long : -1) // and no leg, which is as far down
  },
  foot: () => ([x, y]) => (x > 0 ? -6.35 - y : -1),
}

// trimmed is a part of a body: { points, starts, corners, from, was, cap }: from is the face of the body that each came from, or -1 for
// the one that closes a cut, was the other way round for those that are whole, and cap the first of those that close one. lies says for each point between which two of the body it is, and how far on.
export function trimmed(of, part, skin) {
  if (part === 'head') slim(of, skin)
  const keeps = CUTS[part](of, skin)
  const { half, over, all, body } = of
  const plain = (i) => {
    const own = i < half ? i : i - over
    return [of.points[own * 3] * DM * (i < half ? 1 : -1), of.points[own * 3 + 1] * DM, of.points[own * 3 + 2] * DM]
  }
  const away = new Float64Array(body)
  for (let i = 0; i < body; i++) away[i] = keeps(plain(i), i)
  // What lies as good as on the cut is on it.
  const on = new Uint8Array(body)
  for (let f = 0; f < all.length; f += 4) for (let k = 0; k < 4; k++) {
    const [a, b] = [all[f + k], all[f + ((k + 1) & 3)]]
    if (away[a] > 0 === away[b] > 0) continue
    const t = away[a] / (away[a] - away[b])
    if (t < NEAR) on[a] = 1
    else if (t > 1 - NEAR) on[b] = 1
  }
  const points = []
  const index = new Map()
  const named = (i) => {
    if (!index.has(i)) {
      index.set(i, points.length / 3)
      points.push(skin[i * 3], skin[i * 3 + 1], skin[i * 3 + 2])
    }
    return index.get(i)
  }
  const between = new Map()
  const cutAt = (a, b) => {
    const key = a < b ? a * body + b : b * body + a
    if (!between.has(key)) {
      const t = away[a] / (away[a] - away[b])
      between.set(key, points.length / 3)
      for (let k = 0; k < 3; k++) points.push(skin[a * 3 + k] * (1 - t) + skin[b * 3 + k] * t)
    }
    return between.get(key)
  }
  const [starts, corners, from] = [[0], [], []]
  const was = new Map()
  for (let f = 0; f < all.length; f += 4) {
    const own = [all[f], all[f + 1], all[f + 2], all[f + 3]]
    const inside = own.map((i) => on[i] || away[i] > 0)
    if (!inside.some(Boolean) || own.every((i) => on[i] || away[i] <= 0)) continue
    const face = []
    for (let k = 0; k < 4; k++) {
      const [a, b] = [own[k], own[(k + 1) & 3]]
      if (inside[k]) face.push(named(a))
      if (inside[k] !== inside[(k + 1) & 3] && !on[a] && !on[b]) face.push(cutAt(a, b))
    }
    if (face.length < 3) continue
    if (inside.every(Boolean)) was.set(f / 4, from.length)
    from.push(f / 4)
    corners.push(...face)
    starts.push(corners.length)
  }
  const cap = from.length
  if (part === 'hand') upright(of, points)
  if (part === 'foot') aside(of, points)
  for (const rim of rimsOf(starts, corners)) {
    from.push(-1)
    corners.push(...rim)
    starts.push(corners.length)
    if (['head', 'hand', 'foot'].includes(part)) flat(points, rim)
  }
  // Where each point was on the whole body: on one of its points, or between two.
  const lies = new Array(points.length / 3)
  for (const [i, n] of index) lies[n] = [i, i, 0]
  for (const [key, n] of between) {
    const [a, b] = [Math.floor(key / body), key % body]
    lies[n] = [a, b, away[a] / (away[a] - away[b])]
  }
  return { points: Float64Array.from(points), lies, starts: Uint32Array.from(starts), corners: Uint32Array.from(corners), from: Int32Array.from(from), was, cap, index }
}

// slim has the neck of a head go straight down, where it would widen to the shoulders.
function slim(of, skin) {
  const at = (i) => { const k = i < of.half ? i : i - of.over; return [of.points[k * 3] * DM, of.points[k * 3 + 1] * DM, of.points[k * 3 + 2] * DM] } // prettier-ignore
  let wide = 0
  const middle = [0, 0]
  for (let i = 0; i < of.half; i++) {
    const [, y, z] = at(i)
    if (Math.abs(y - 6.02) > 0.07 || z > 0.55) continue
    wide = Math.max(wide, skin[i * 3])
    middle[0] += skin[i * 3 + 2]
    middle[1]++
  }
  const back = middle[0] / middle[1] + wide * 0.35
  for (let i = 0; i < of.body; i++) {
    const [, y] = at(i)
    const t = Math.min(Math.max((6.1 - y) / 0.3, 0), 1)
    if (!t) continue
    const [x, z] = [skin[i * 3], skin[i * 3 + 2] - back]
    const far = Math.hypot(x, z)
    if (far <= wide) continue
    const goes = (wide + (far - wide) * (1 - 0.94 * t * t * (3 - 2 * t))) / far
    skin[i * 3] = x * goes
    skin[i * 3 + 2] = back + z * goes
  }
}

// flat has a rim lie in one plane that looks down.
function flat(points, rim) {
  const low = rim.reduce((sum, i) => sum + points[i * 3 + 1], 0) / rim.length
  for (const i of rim) points[i * 3 + 1] = low
}

// aside has a foot stand under its own ankle, and not where the body had it.
function aside(of, points) {
  const [x, , z] = of.bones['l-ankle']
  for (let i = 0; i < points.length; i += 3) {
    points[i] -= x * 0.1
    points[i + 2] -= z * 0.1
  }
}

// upright turns a hand so that its fingers point up and its back looks to the front.
function upright(of, points) {
  const unit = (v) => { const long = Math.hypot(...v); return v.map((n) => n / long) } // prettier-ignore
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const at = (name) => of.bones[name]
  const up = unit(at('l-finger-3-1').map((n, k) => n - at('l-hand')[k]))
  const side = at('l-finger-2-1').map((n, k) => n - at('l-finger-5-1')[k])
  const out = unit(cross(side, up)) // out of the palm or of the back of it
  const right = cross(up, out)
  const from = at('l-hand').map((n) => n * 0.1)
  for (let i = 0; i < points.length; i += 3) {
    const p = [points[i] - from[0], points[i + 1] - from[1], points[i + 2] - from[2]]
    points[i] = dot(p, right)
    points[i + 1] = dot(p, up)
    points[i + 2] = dot(p, out)
  }
}

// rimsOf are the loops of edges that only one face has, each the way a face goes that closes it.
function rimsOf(starts, corners) {
  const seen = new Set()
  const many = 2 ** 26
  for (let f = 0; f + 1 < starts.length; f++) for (let i = starts[f]; i < starts[f + 1]; i++) seen.add(corners[i] * many + corners[i + 1 === starts[f + 1] ? starts[f] : i + 1])
  const next = new Map()
  for (const key of seen) {
    const [a, b] = [Math.floor(key / many), key % many]
    if (!seen.has(b * many + a)) next.set(b, a)
  }
  const out = []
  while (next.size) {
    const first = next.keys().next().value
    const rim = []
    for (let i = first; next.has(i); ) {
      rim.push(i)
      const to = next.get(i)
      next.delete(i)
      i = to
    }
    if (rim.length > 2) out.push(rim)
  }
  return out
}

// Finer is a body that is made finer step by step. Its rims, and the edges round what closes a cut, stay as crisp as they are.
export class Finer {
  // marks are { name: a number for each point of the cut body }, tags { name } for each of its faces.
  constructor(cut, marks, tags) {
    this.names = Object.keys(marks)
    this.wide = 3 + this.names.length
    const many = cut.points.length / 3
    this.values = new Float64Array(many * this.wide)
    for (let i = 0; i < many; i++) {
      for (let k = 0; k < 3; k++) this.values[i * this.wide + k] = cut.points[i * 3 + k]
      this.names.forEach((name, k) => (this.values[i * this.wide + 3 + k] = marks[name][i]))
    }
    this.starts = cut.starts
    this.corners = cut.corners
    this.from = cut.from
    this.tag = tags
    this.root = Uint32Array.from(cut.from, (_, f) => f) // of each face, the one of the cut body that it is of
    this.first = null // where the faces of each face of the cut body begin, after one step
    this.steps = 0
    this.uvs = null // two numbers for each corner, where it was laid flat
  }

  // lay gives each corner its place on the square of a picture, from the coarse body: those of the finer ones lie between.
  // It is cut open along the sheets of the whole body (sheets.js), and each lies as on a plain one, as far as its form is that.
  lay(of, lies) {
    const { starts, corners, from, many } = this
    const sheets = sheetsOf(of)
    const sheetOf = (f) => (from[f] < 0 ? -1 : sheets[from[f]])
    const { a, b, left, right, count } = this.edges()
    const seams = new Set()
    for (let e = 0; e < count; e++) if (right[e] < 0 || sheetOf(left[e]) !== sheetOf(right[e])) seams.add(a[e] * many + b[e])
    const [tris, group, which] = [[], [], []]
    for (let f = 0; f + 1 < starts.length; f++) for (let i = starts[f] + 1; i + 1 < starts[f + 1]; i++) {
      tris.push(corners[starts[f]], corners[i], corners[i + 1])
      which.push(starts[f], i, i + 1)
      group.push(f)
    }
    const begin = (piece) => {
      const flat = from[group[piece.list[0]]] < 0 ? null : flatOf(of, sheetOf(group[piece.list[0]]))
      return flat && piece.from.flatMap((i) => {
        const [a, b, t] = lies[i]
        return [0, 1].map((k) => flat.get(a)[k] * (1 - t) + flat.get(b)[k] * t)
      })
    }
    const { uvs } = layFlat(this.points(), Int32Array.from(tris), { group: Int32Array.from(group), seams, margin: 0.005, wholly: true, starts: begin })
    this.uvs = new Float64Array(corners.length * 2)
    which.forEach((c, i) => this.uvs.set([uvs[i * 2], uvs[i * 2 + 1]], c * 2))
  }

  get many() {
    return this.values.length / this.wide
  }

  // edges gives each edge a number: { of (a corner's edge, from it to the next), a, b, left, right }: right is -1 on a rim.
  edges() {
    const { starts, corners, many } = this
    const head = new Int32Array(many).fill(-1)
    const count = corners.length
    const [next, of, a, b, left, right] = [new Int32Array(count), new Int32Array(count), new Int32Array(count), new Int32Array(count), new Int32Array(count), new Int32Array(count)]
    let n = 0
    for (let f = 0; f + 1 < starts.length; f++) {
      for (let i = starts[f]; i < starts[f + 1]; i++) {
        const [p, q] = [corners[i], corners[i + 1 === starts[f + 1] ? starts[f] : i + 1]]
        const [low, high] = p < q ? [p, q] : [q, p]
        let e = head[low]
        while (e >= 0 && b[e] !== high) e = next[e]
        if (e < 0) {
          e = n++
          next[e] = head[low]
          head[low] = e
          a[e] = low
          b[e] = high
          left[e] = f
          right[e] = -1
        } else right[e] = f
        of[i] = e
      }
    }
    return { of, a, b, left, right, count: n }
  }

  step() {
    const { starts, corners, values, wide, from, root, many } = this
    const faces = starts.length - 1
    const net = this.edges()
    const total = many + net.count + faces
    const out = new Float64Array(total * wide)
    const [edgeAt, faceAt] = [many, many + net.count]
    // The middle of each face.
    for (let f = 0; f < faces; f++) {
      const to = (faceAt + f) * wide
      const n = starts[f + 1] - starts[f]
      for (let i = starts[f]; i < starts[f + 1]; i++) for (let k = 0, p = corners[i] * wide; k < wide; k++) out[to + k] += values[p + k] / n
    }
    // The middle of each edge, drawn to those of its faces.
    const sharp = (e) => net.right[e] < 0 || (from[net.left[e]] < 0) !== (from[net.right[e]] < 0)
    const [valence, rims] = [new Uint16Array(many), new Uint8Array(many)]
    const [round, along] = [new Float64Array(many * wide), new Float64Array(many * wide)]
    for (let e = 0; e < net.count; e++) {
      const [p, q, to] = [net.a[e] * wide, net.b[e] * wide, (edgeAt + e) * wide]
      const isSharp = sharp(e)
      const [l, r] = [(faceAt + net.left[e]) * wide, (faceAt + net.right[e]) * wide]
      valence[net.a[e]]++
      valence[net.b[e]]++
      if (isSharp) {
        rims[net.a[e]]++
        rims[net.b[e]]++
      }
      for (let k = 0; k < wide; k++) {
        const sum = values[p + k] + values[q + k]
        out[to + k] = isSharp ? sum / 2 : (sum + out[l + k] + out[r + k]) / 4
        round[p + k] += values[q + k]
        round[q + k] += values[p + k]
        if (isSharp) {
          along[p + k] += values[q + k]
          along[q + k] += values[p + k]
        }
      }
    }
    const about = new Float64Array(many * wide) // the middles of the faces round a point
    for (let f = 0; f < faces; f++) for (let i = starts[f]; i < starts[f + 1]; i++) for (let k = 0, p = corners[i] * wide, m = (faceAt + f) * wide; k < wide; k++) about[p + k] += out[m + k]
    for (let i = 0; i < many; i++) {
      const [n, p] = [valence[i], i * wide]
      for (let k = 0; k < wide; k++) {
        const own = values[p + k]
        if (rims[i] === 2) out[p + k] = own * 0.75 + along[p + k] * 0.125
        else if (rims[i]) out[p + k] = own
        else out[p + k] = (about[p + k] / n + round[p + k] / n + (n - 2) * own) / n
      }
    }
    const count = corners.length
    if (this.uvs) this.uvs = this.between(count)
    const [nextCorners, nextFrom, nextRoot] = [new Uint32Array(count * 4), new Int32Array(count), new Uint32Array(count)]
    for (let f = 0; f < faces; f++) {
      const [low, high] = [starts[f], starts[f + 1]]
      for (let i = low; i < high; i++) {
        const before = i === low ? high - 1 : i - 1
        nextCorners[i * 4] = corners[i]
        nextCorners[i * 4 + 1] = edgeAt + net.of[i]
        nextCorners[i * 4 + 2] = faceAt + f
        nextCorners[i * 4 + 3] = edgeAt + net.of[before]
        nextFrom[i] = from[f]
        nextRoot[i] = root[f]
      }
    }
    if (!this.first) this.first = starts
    this.values = out
    this.corners = nextCorners
    this.starts = Uint32Array.from({ length: count + 1 }, (_, f) => f * 4)
    this.from = nextFrom
    this.root = nextRoot
    this.steps++
  }

  // between has the places on the square for the next step.
  between(count) {
    const { starts, uvs } = this
    const out = new Float64Array(count * 8)
    for (let f = 0; f + 1 < starts.length; f++) {
      const [low, high] = [starts[f], starts[f + 1]]
      for (let j = 0; j < 2; j++) {
        let middle = 0
        for (let i = low; i < high; i++) middle += uvs[i * 2 + j] / (high - low)
        for (let i = low; i < high; i++) {
          const [own, after, before] = [uvs[i * 2 + j], uvs[(i + 1 === high ? low : i + 1) * 2 + j], uvs[(i === low ? high - 1 : i - 1) * 2 + j]]
          out[i * 8 + j] = own
          out[i * 8 + 2 + j] = (own + after) / 2
          out[i * 8 + 4 + j] = middle
          out[i * 8 + 6 + j] = (own + before) / 2
        }
      }
    }
    return out
  }

  // spot is a place of a face of the cut body as it lies on the finest one: { at, face, corners }.
  spot(face, u, v) {
    let f = face
    for (let n = 0; n < this.steps; n++) {
      const k = v <= 0.5 ? (u <= 0.5 ? 0 : 1) : u <= 0.5 ? 3 : 2
      const [a, b] = [[u, v], [v, 1 - u], [1 - u, 1 - v], [1 - v, u]][k] // prettier-ignore
      f = (n ? f * 4 : this.first[f]) + k
      u = Math.min(a * 2, 1)
      v = Math.min(b * 2, 1)
    }
    const own = this.corners.subarray(this.starts[f], this.starts[f] + 4)
    const mix = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v]
    return { face: f, at: [0, 1, 2].map((j) => mix.reduce((sum, n, k) => sum + n * this.values[own[k] * this.wide + j], 0)) }
  }

  // normals are where the skin looks at each point.
  normals() {
    const { starts, corners, values, wide, many } = this
    const out = new Float64Array(many * 3)
    for (let f = 0; f + 1 < starts.length; f++) {
      const [s, n] = [starts[f], starts[f + 1] - starts[f]]
      const [a, b, c, d] = [corners[s] * wide, corners[s + 1] * wide, corners[s + 2] * wide, corners[s + (n > 3 ? 3 : 2)] * wide]
      const [px, py, pz] = [values[c] - values[a], values[c + 1] - values[a + 1], values[c + 2] - values[a + 2]]
      const [qx, qy, qz] = n > 3 ? [values[d] - values[b], values[d + 1] - values[b + 1], values[d + 2] - values[b + 2]] : [values[c] - values[b], values[c + 1] - values[b + 1], values[c + 2] - values[b + 2]]
      const [x, y, z] = [py * qz - pz * qy, pz * qx - px * qz, px * qy - py * qx]
      for (let i = s; i < s + n; i++) {
        const to = corners[i] * 3
        out[to] += x
        out[to + 1] += y
        out[to + 2] += z
      }
    }
    for (let i = 0; i < out.length; i += 3) {
      const long = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1
      for (let k = 0; k < 3; k++) out[i + k] /= long
    }
    return out
  }

  points() {
    const { values, wide, many } = this
    const out = new Array(many * 3)
    for (let i = 0; i < many; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = values[i * wide + k]
    return out
  }

  faces() {
    const { starts, corners } = this
    return Array.from({ length: starts.length - 1 }, (_, f) => Array.from(corners.subarray(starts[f], starts[f + 1])))
  }

  body() {
    const { values, wide, many, starts, names } = this
    const marks = Object.fromEntries(names.map((name, k) => [name, Array.from({ length: many }, (_, i) => Math.min(Math.max(values[i * wide + 3 + k], 0), 1))]))
    const uvs = this.uvs && Array.from({ length: starts.length - 1 }, (_, f) => Array.from(this.uvs.subarray(starts[f] * 2, starts[f + 1] * 2)))
    return { points: this.points(), faces: this.faces(), uvs, crease: 60, tags: Array.from(this.root, (f) => this.tag[f]), marks }
  }
}
