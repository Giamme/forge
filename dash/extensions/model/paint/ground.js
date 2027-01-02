// ground.js: a body as a texture is painted on it: which place of it each spot of the square is, where that looks, how the
// body bends there and how much light comes to it. A Ground is made of a mesh once, and has all that is asked of it
// reckoned when it is asked for, and kept.
import { EMPTY, Shell, fullOf, layFlat, twinsOf } from '../geo/charts.js'
import { facesOf, pointsOf } from '../geo/select.js'
import { boxOf } from '../geo/vec.js'
import { REGIONS } from '../geo/person/places.js'
import { ROOTS } from '../geo/person/teeth.js'
import { chance, step } from './noise.js'
import { Tiles } from './strokes.js'
import { Tree } from './tree.js'

const MARGIN = 0.006 // between the pieces of a body that is laid flat for its texture
const LOOK = 400 // spots across, when it is asked whether the places that a body brings are good for a texture
const FULLER = 1.25 // times as much of the square has to be covered for good places to be given up for others
const RAYS = 16 // from each place that is asked how much light comes to it
const PLACES = 26_000 // that are asked, about: those between them have what lies between theirs
const RIM = 1.45 // spots that a piece goes on beyond its edge, so that what lies between two spots there is right too
const nextOf = (h) => (h % 3 === 2 ? h - 2 : h + 1)

export class Ground {
  // mesh is as body.js has them, shift how far it stands from the body's own place, which all places here are in. wanted
  // says of each run whether it gets a texture. body is the body that it was made of, where a mask asks for its marks.
  constructor({ mesh, shift = [0, 0, 0], wanted, body = null }) {
    Object.assign(this, { mesh, shift, body })
    this.points = welded(mesh)
    this.at = mesh.positions.map((n, i) => n - shift[i % 3])
    this.box = boxOf(this.at)
    this.long = Math.max(...this.box.max.map((n, k) => n - this.box.min[k]), 1e-6)
    this.tris = Uint32Array.from(mesh.index, (i) => this.points[i])
    this.runOf = new Uint16Array(mesh.index.length / 3)
    mesh.runs.forEach(({ start, count }, r) => this.runOf.fill(r + 1, start / 3, (start + count) / 3))
    this.list = Array.from(this.runOf.keys()).filter((t) => wanted[this.runOf[t] - 1])
    this.sizes = new Map()
    this.lay()
    // How wide it is across, about: of a strap, a rod or a plank that is far less than it is long.
    this.narrow = this.list.reduce((sum, t) => sum + this.shell.areas[t], 0) / (2 * this.long) || this.long
  }

  // lay finds places for all that gets a texture: those that the body brings, where no two of its faces share one, or new
  // ones. fresh says that they are new, and strips that its long pieces are cut across in them. What is long and thin leaves
  // much of the square empty in any case: its places are good, unless others cover far more of it.
  lay() {
    const { mesh, list } = this
    const all = Float64Array.from({ length: mesh.index.length * 2 }, (_, i) => mesh.uvs[mesh.index[i >> 1] * 2 + (i & 1)])
    const isIts = isGood(this.at, mesh.index, all, list)
    const full = isIts ? fullOf(all, list) : 0
    this.fresh = !isIts
    this.strips = false
    if (full < EMPTY) {
      const places = Float64Array.from(this.at)
      const tris = Uint32Array.from(list.flatMap((t) => [this.tris[t * 3], this.tris[t * 3 + 1], this.tris[t * 3 + 2]]))
      const laid = layFlat(this.first(places), tris, { margin: MARGIN, strips: EMPTY })
      if (laid.full > full * FULLER) {
        this.fresh = true
        this.strips = laid.cut
        list.forEach((t, i) => all.set(laid.uvs.subarray(i * 6, i * 6 + 6), t * 6))
      }
    }
    this.uvs = all
  }

  // first are the places of the welded points.
  first(places) {
    const out = new Float64Array((this.most ??= this.points.reduce((most, n) => Math.max(most, n), -1) + 1) * 3)
    this.points.forEach((p, i) => out.set(places.subarray(i * 3, i * 3 + 3), p * 3))
    return out
  }

  get shell() {
    this.shell_ ??= new Shell(this.first(Float64Array.from(this.at)), this.tris)
    return this.shell_
  }

  get tree() {
    this.tree_ ??= new Tree(this.at, this.mesh.index)
    return this.tree_
  }

  // corners says which of the mesh's corners are one: in one place, and looking the same way. at the border of a piece there
  // are several of them.
  get corners() {
    if (!this.corners_) {
      const { normals } = this.mesh
      const known = new Map()
      const first = Uint32Array.from(this.points, (p, i) => {
        const key = `${p} ${Math.round(normals[i * 3] * 50)} ${Math.round(normals[i * 3 + 1] * 50)} ${Math.round(normals[i * 3 + 2] * 50)}`
        return known.get(key) ?? (known.set(key, i), i)
      })
      this.corners_ = { first, count: known.size }
    }
    return this.corners_
  }

  // isFine says whether the corners of the body are about as near to one another as `step`.
  isFine(step) {
    const { areas } = this.shell
    const mean = this.list.reduce((sum, t) => sum + areas[t], 0) / (this.list.length || 1)
    return this.list.length > 4000 && Math.sqrt(mean * 2.3) < step * 1.8
  }

  // atCorners gives what ask(place, look, n) answers for each corner of the mesh, evened out with those beside it. It is the
  // same on both sides of the border of a piece.
  atCorners(ask) {
    const { mesh: { index, normals }, at, corners: { first }, points } = this
    const own = new Float32Array(first.length)
    for (let i = 0; i < first.length; i++) if (first[i] === i) own[i] = ask(at.slice(i * 3, i * 3 + 3), normals.subarray(i * 3, i * 3 + 3), points[i])
    const [sum, all] = [own.map((n) => n * 2), new Float32Array(first.length).fill(2)]
    for (let h = 0; h < index.length; h++) {
      const [a, b] = [first[index[h]], first[index[nextOf(h)]]]
      sum[a] += own[b]
      sum[b] += own[a]
      all[a]++
      all[b]++
    }
    return Float32Array.from(first, (i) => sum[i] / all[i])
  }

  // lookAt is where the body looks at the place of it that is nearest to p.
  lookAt([x, y, z]) {
    const t = this.tree.nearest(x, y, z)
    if (t < 0) return [0, 1, 0]
    const { normals, index } = this.mesh
    const [u, v] = [this.tree.hitU, this.tree.hitV]
    const out = [0, 1, 2].map((k) => normals[index[t * 3] * 3 + k] * (1 - u - v) + normals[index[t * 3 + 1] * 3 + k] * u + normals[index[t * 3 + 2] * 3 + k] * v)
    const long = Math.hypot(...out) || 1
    return out.map((n) => n / long)
  }

  // onto is the place of the body that is nearest to p.
  onto(p) {
    const t = this.tree.nearest(...p)
    if (t < 0) return p
    const { index } = this.mesh
    const [u, v] = [this.tree.hitU, this.tree.hitV]
    return [0, 1, 2].map((k) => this.at[index[t * 3] * 3 + k] * (1 - u - v) + this.at[index[t * 3 + 1] * 3 + k] * u + this.at[index[t * 3 + 2] * 3 + k] * v)
  }

  // along has a line through some places lie on the body all the way, also between them. Steps are about so long.
  along(line, step) {
    const out = [this.onto(line[0])]
    line.slice(1).forEach((to, i) => {
      const from = line[i]
      const count = Math.min(80, Math.max(1, Math.ceil(Math.hypot(...to.map((n, k) => n - from[k])) / step)))
      for (let n = 1; n <= count; n++) out.push(this.onto(to.map((one, k) => from[k] + ((one - from[k]) * n) / count)))
    })
    return out
  }

  // spots are those of a square of so many across that the body covers: see Spots.
  spots(size) {
    if (!this.sizes.has(size)) this.sizes.set(size, new Spots(this, size))
    return this.sizes.get(size)
  }

  // faceOf is the face of the body that a triangle of the mesh was cut from.
  get faceOf() {
    if (!this.faces) {
      const { index, faces, positions } = this.mesh
      if (faces) this.faces = faces
      else {
        // Of a mesh alone each triangle is a face, but for those with two corners in one place (weld in body.js).
        this.faces = new Uint32Array(index.length / 3)
        const one = (i, j) => [0, 1, 2].every((k) => positions[index[i] * 3 + k] === positions[index[j] * 3 + k])
        let f = 0
        for (let t = 0; t < this.faces.length; t++) {
          this.faces[t] = Math.min(f, this.body.faces.length - 1)
          if (!one(t * 3, t * 3 + 1) && !one(t * 3 + 1, t * 3 + 2) && !one(t * 3, t * 3 + 2)) f++
        }
      }
    }
    return this.faces
  }

  // between is a mask out of a number for each point of the body.
  between(values) {
    const { index, from } = this.mesh
    const of = from ? (i) => values[from[i]] : (() => {
      // Without a word of the mesh, by the faces that its triangles are.
      const known = new Float64Array(this.at.length / 3)
      for (let t = 0; t < index.length / 3; t++) for (let k = 0; k < 3; k++) known[index[t * 3 + k]] = values[this.body.faces[this.faceOf[t]][k]]
      return (i) => known[i]
    })()
    const corners = Float32Array.from(index, (i) => of(i))
    return (i, { tri, u, v }) => {
      const t = tri[i] * 3
      return corners[t] * (1 - u[i] - v[i]) + corners[t + 1] * u[i] + corners[t + 2] * v[i]
    }
  }

  // marked is a mask that a mark of the body says, and chosen one that a choice means.
  marked(name) {
    const values = this.body?.marks?.[name]
    // A skin goes by the places of a person: on a hand there is no nose, and a beast of one's own may have none of them. What teeth are
    // made of also does for a claw or a horn, which come out of no gum.
    if (!values && (Object.hasOwn(REGIONS, name) || name === ROOTS)) return () => 0
    if (!values) throw new Error(`the body has no mark called ${name}${told(Object.keys(this.body?.marks ?? {}))}`)
    return this.between(values)
  }

  // hasTag says whether a face of the body is called so.
  hasTag(name) {
    this.tags ??= new Set((this.body?.tags ?? []).flat())
    return this.tags.has(name)
  }

  chosen(select) {
    if (select.soft || select.mark || select.points) return this.between(pointsOf(this.body, select))
    const own = new Uint8Array(this.body.faces.length)
    const found = facesOf(this.body, select)
    if (!found.length) throw new Error(`${select.tag ? `no face of the body is called ${select.tag}` : 'select means no face of the body'}${select.tag ? told([...new Set((this.body.tags ?? []).flat().filter(Boolean))]) : ''}`)
    for (const f of found) own[f] = 1
    const { faceOf } = this
    return (i, { tri }) => own[faceOf[tri[i]]]
  }
}

const told = (names) => (names.length ? `: there are ${names.slice(0, 12).join(', ')}` : ': it has none')

// welded gives each corner of a mesh the number of its place: those in one place have one.
function welded({ positions, from }) {
  if (from) return from
  const out = new Uint32Array(positions.length / 3)
  let size = 0
  const box = boxOf(positions)
  for (let k = 0; k < 3; k++) size = Math.max(size, box.max[k] - box.min[k])
  const step = Math.max(size, 1e-6) * 1e-6
  const known = new Map()
  for (let i = 0; i < out.length; i++) {
    const key = `${Math.round(positions[i * 3] / step)} ${Math.round(positions[i * 3 + 1] / step)} ${Math.round(positions[i * 3 + 2] / step)}`
    let at = known.get(key)
    if (at === undefined) known.set(key, (at = known.size))
    out[i] = at
  }
  return out
}

// isGood says whether the places that a body brings will do for a texture: all in the square, no two faces over one another,
// none without room, and not one part of it much finer than the rest. How much of the square they cover makes no difference.
export function isGood(points, index, uvs, list) {
  const taken = new Uint8Array(LOOK * LOOK)
  let [twice, once, whole, lost] = [0, 0, 0, 0]
  const sizes = []
  for (const t of list) {
    const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
    const u = [uvs[t * 6], uvs[t * 6 + 2], uvs[t * 6 + 4]]
    const v = [uvs[t * 6 + 1], uvs[t * 6 + 3], uvs[t * 6 + 5]]
    const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
    const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]]
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
    whole += area
    const det = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0])
    if (!(Math.abs(det) > 1e-12)) {
      lost += area
      continue
    }
    if (Math.min(...u, ...v) < -1e-4 || Math.max(...u, ...v) > 1.0001) return false
    if (area > 0) sizes.push([Math.abs(det) / 2 / area, area])
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(...u) * LOOK - 0.5)), Math.min(LOOK - 1, Math.ceil(Math.max(...u) * LOOK - 0.5))]
    const [y0, y1] = [Math.max(0, Math.floor(Math.min(...v) * LOOK - 0.5)), Math.min(LOOK - 1, Math.ceil(Math.max(...v) * LOOK - 0.5))]
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [(x + 0.5) / LOOK - u[0], (y + 0.5) / LOOK - v[0]]
        const p = (px * (v[2] - v[0]) - py * (u[2] - u[0])) / det
        const q = (py * (u[1] - u[0]) - px * (v[1] - v[0])) / det
        if (p < 1e-6 || q < 1e-6 || p + q > 1 - 1e-6) continue
        if (taken[y * LOOK + x]) twice++
        else {
          taken[y * LOOK + x] = 1
          once++
        }
      }
    }
  }
  if (!sizes.length || twice > once * 0.004 || lost > whole * 0.004) return false
  sizes.sort((a, b) => a[0] - b[0])
  const at = (part) => {
    let left = whole * part
    for (const [size, area] of sizes) if ((left -= area) <= 0) return size
    return sizes.at(-1)[0]
  }
  return at(0.9) < at(0.1) * 9
}

// placed gives a mesh other places on the square, two numbers for each corner of its triangles: { mesh, was }. A corner that
// has several is there several times; was says which one of the mesh before each is. It shares no memory with that one: it
// is handed to another thread (memoryOf in brush.js), and the ground is still asked after that.
export function placed(mesh, uvs) {
  const { index } = mesh
  const next = new Uint32Array(index.length)
  const was = []
  const own = []
  const first = new Int32Array(mesh.positions.length / 3).fill(-1)
  const more = []
  for (let i = 0; i < index.length; i++) {
    const [u, v] = [uvs[i * 2], uvs[i * 2 + 1]]
    let at = first[index[i]]
    while (at >= 0 && (Math.abs(own[at * 2] - u) > 1e-6 || Math.abs(own[at * 2 + 1] - v) > 1e-6)) at = more[at]
    if (at < 0) {
      at = was.push(index[i]) - 1
      own.push(u, v)
      more.push(first[index[i]])
      first[index[i]] = at
    }
    next[i] = at
  }
  const those = (list, wide) => {
    const out = new list.constructor(was.length * wide)
    was.forEach((from, i) => {
      for (let k = 0; k < wide; k++) out[i * wide + k] = list[from * wide + k]
    })
    return out
  }
  return { was: Uint32Array.from(was), mesh: { ...mesh, positions: those(mesh.positions, 3), normals: those(mesh.normals, 3), uvs: Float32Array.from(own), index: next, ...(mesh.from ? { from: those(mesh.from, 1) } : {}), ...(mesh.faces ? { faces: mesh.faces.slice() } : {}), ...(mesh.colours ? { colours: those(mesh.colours, 3) } : {}) } }
}

// numbered fills a list with so many numbers, from one on.
export function numbered(list, from, count) {
  for (let i = 0; i < count; i++) list[i] = from + i
}

// ---- the spots of a square -----------------------------------------------------------------------------------

// Spots are those places of a square of `size` across that a ground covers, and one more all around each of its pieces.
// cell[n] is where in the square the n-th is, row by row from below; tri[n], u[n] and v[n] on which triangle, and where on
// it; of[c] is the number of the one at a cell, or -1.
export class Spots {
  constructor(ground, size) {
    Object.assign(this, { ground, size, kept: new Map() })
    this.scan()
    this.ways()
    const { list, shell } = ground
    this.px = Math.sqrt(list.reduce((sum, t) => sum + shell.areas[t], 0) / (this.inner || 1)) || ground.long / size
  }

  scan() {
    const { ground, size } = this
    const { uvs, list, mesh } = ground
    const count = size * size
    const tri = new Int32Array(count).fill(-1)
    const far = new Float32Array(count)
    const [us, vs] = [new Float32Array(count), new Float32Array(count)]
    // The sides at which a piece ends: there no neighbour has the same places.
    const { mesh: own } = placed(mesh, uvs)
    const twins = twinsOf(own.positions.length / 3, own.index)
    const draw = (t, beyond) => {
      const ax = uvs[t * 6] * size - 0.5
      const ay = uvs[t * 6 + 1] * size - 0.5
      const bx = uvs[t * 6 + 2] * size - 0.5
      const by = uvs[t * 6 + 3] * size - 0.5
      const cx = uvs[t * 6 + 4] * size - 0.5
      const cy = uvs[t * 6 + 5] * size - 0.5
      const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (!(Math.abs(det) > 1e-9)) return
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - beyond - 1e-6))
      const x1 = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx) + beyond + 1e-6))
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - beyond - 1e-6))
      const y1 = Math.min(size - 1, Math.floor(Math.max(ay, by, cy) + beyond + 1e-6))
      // How far a part of 1 across from each corner is, in spots.
      const la = Math.abs(det) / (Math.hypot(cx - bx, cy - by) || 1)
      const lb = Math.abs(det) / (Math.hypot(cx - ax, cy - ay) || 1)
      const lc = Math.abs(det) / (Math.hypot(bx - ax, by - ay) || 1)
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const at = y * size + x
          if (tri[at] >= 0 && far[at] === 0) continue
          const u = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det
          const v = ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / det
          const off = Math.max(0, -(1 - u - v) * la, -u * lb, -v * lc)
          if (off > beyond + 1e-6 || (tri[at] >= 0 && off >= far[at])) continue
          tri[at] = t
          far[at] = off
          us[at] = u
          vs[at] = v
        }
      }
    }
    for (const t of list) draw(t, 0)
    this.inner = tri.reduce((sum, t) => sum + (t >= 0 ? 1 : 0), 0)
    const isle = new Int32Array(mesh.index.length / 3).map((_, i) => i)
    const root = (i) => {
      while (isle[i] !== i) i = isle[i] = isle[isle[i]]
      return i
    }
    for (const t of list) {
      let ends = false
      for (let h = t * 3; h < t * 3 + 3; h++) {
        if (twins[h] < 0) ends = true
        else isle[root(t)] = root(Math.floor(twins[h] / 3))
      }
      // A corner alone may end a piece as well: its triangle reaches beyond it only where nothing else is.
      if (ends || size > 128) draw(t, ends ? RIM : 0)
    }
    this.isle = isle.map((_, t) => root(t))
    // Those of one run stand side by side: ranges says from which to which.
    const { runOf } = ground
    const start = new Uint32Array(mesh.runs.length + 2)
    for (const t of tri) if (t >= 0) start[runOf[t] + 1]++
    for (let r = 0; r <= mesh.runs.length; r++) start[r + 1] += start[r]
    this.ranges = mesh.runs.map((_, r) => [start[r + 1], start[r + 2]])
    const total = start[mesh.runs.length + 1]
    this.count = total
    this.cell = new Uint32Array(total)
    this.tri = new Int32Array(total)
    this.u = new Float32Array(total)
    this.v = new Float32Array(total)
    this.of = new Int32Array(count).fill(-1)
    for (let c = 0; c < count; c++) {
      if (tri[c] < 0) continue
      const n = start[runOf[tri[c]]]++
      this.cell[n] = c
      this.tri[n] = tri[c]
      this.u[n] = us[c]
      this.v[n] = vs[c]
      this.of[c] = n
    }
  }

  // ways are for each triangle which way on the body the square goes across it: what u and v grow along, a unit of the square
  // for each metre, and the way to the right.
  ways() {
    const { uvs, at, mesh, list } = this.ground
    const { index } = mesh
    this.grows = new Float32Array((index.length / 3) * 6)
    this.right = new Float32Array((index.length / 3) * 4) // and whether the square lies on it as on paper, 1, or in a mirror, -1
    for (const t of list) {
      const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
      const e = [0, 1, 2].map((k) => at[b + k] - at[a + k])
      const f = [0, 1, 2].map((k) => at[c + k] - at[a + k])
      const [u1, v1, u2, v2] = [uvs[t * 6 + 2] - uvs[t * 6], uvs[t * 6 + 3] - uvs[t * 6 + 1], uvs[t * 6 + 4] - uvs[t * 6], uvs[t * 6 + 5] - uvs[t * 6 + 1]]
      const det = u1 * v2 - u2 * v1
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
      const square = n[0] * n[0] + n[1] * n[1] + n[2] * n[2]
      if (!det || !(square > 0)) continue
      // Of a number that is s at b and t at c, against a, the slope on the triangle.
      const slope = (s, r) => {
        const w = [0, 1, 2].map((k) => e[k] * r - f[k] * s)
        return [(n[1] * w[2] - n[2] * w[1]) / square, (n[2] * w[0] - n[0] * w[2]) / square, (n[0] * w[1] - n[1] * w[0]) / square]
      }
      this.grows.set([...slope(u1, u2), ...slope(v1, v2)], t * 6)
      const way = [0, 1, 2].map((k) => (e[k] * v2 - f[k] * v1) / det)
      const long = Math.hypot(...way) || 1
      this.right.set([...way.map((x) => x / long), Math.sign(det)], t * 4)
    }
  }

  // fill says of some spots, from one on, where they are and where the body looks there: three numbers each. One beyond the
  // edge of its piece is off the body, unless on asks for the place on it that is next to that.
  fill(from, count, places, looks, on = false) {
    const { mesh, at } = this.ground
    const { index, normals } = mesh
    const { tri, u, v } = this
    for (let i = 0; i < count; i++) {
      const t = tri[from + i] * 3
      const a = index[t] * 3
      const b = index[t + 1] * 3
      const c = index[t + 2] * 3
      let q = u[from + i]
      let r = v[from + i]
      let p = 1 - q - r
      if (on && (p < 0 || q < 0 || r < 0)) {
        ;[q, r] = this.atEdge(tri[from + i], q, r)
        p = 1 - q - r
      }
      places[i * 3] = at[a] * p + at[b] * q + at[c] * r
      places[i * 3 + 1] = at[a + 1] * p + at[b + 1] * q + at[c + 1] * r
      places[i * 3 + 2] = at[a + 2] * p + at[b + 2] * q + at[c + 2] * r
      const x = normals[a] * p + normals[b] * q + normals[c] * r
      const y = normals[a + 1] * p + normals[b + 1] * q + normals[c + 1] * r
      const z = normals[a + 2] * p + normals[b + 2] * q + normals[c + 2] * r
      const long = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
      looks[i * 3] = x * long
      looks[i * 3 + 1] = y * long
      looks[i * 3 + 2] = z * long
    }
  }

  // place says of one spot where it is and where the body looks there, as fill does of many: into two lists, from o on.
  place(n, places, looks, o = 0) {
    const { mesh, at } = this.ground
    const { index, normals } = mesh
    const t = this.tri[n] * 3
    const a = index[t] * 3
    const b = index[t + 1] * 3
    const c = index[t + 2] * 3
    const q = this.u[n]
    const r = this.v[n]
    const p = 1 - q - r
    places[o] = at[a] * p + at[b] * q + at[c] * r
    places[o + 1] = at[a + 1] * p + at[b + 1] * q + at[c + 1] * r
    places[o + 2] = at[a + 2] * p + at[b + 2] * q + at[c + 2] * r
    const x = normals[a] * p + normals[b] * q + normals[c] * r
    const y = normals[a + 1] * p + normals[b + 1] * q + normals[c + 1] * r
    const z = normals[a + 2] * p + normals[b + 2] * q + normals[c + 2] * r
    const long = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    looks[o] = x * long
    looks[o + 1] = y * long
    looks[o + 2] = z * long
  }

  // isBeyond says whether a spot lies beyond the edge of its piece.
  isBeyond = (n) => this.u[n] < 0 || this.v[n] < 0 || this.u[n] + this.v[n] > 1

  // sidesOf are two sides of a triangle on the picture, from its first corner on, in spots.
  sidesOf(t) {
    const { uvs } = this.ground
    const { size } = this
    const o = t * 6
    return [(uvs[o + 2] - uvs[o]) * size, (uvs[o + 3] - uvs[o + 1]) * size, (uvs[o + 4] - uvs[o]) * size, (uvs[o + 5] - uvs[o + 1]) * size]
  }

  // atEdge is the place on a triangle that is next to one beyond it on the picture, both as how much they have of its second and third corner.
  atEdge(t, q, r) {
    const [x1, y1, x2, y2] = this.sidesOf(t)
    const [x, y] = [q * x1 + r * x2, q * y1 + r * y2]
    let best = [Infinity, 0, 0]
    // Each side goes from one corner to another: [how much of the second corner and of the third at its beginning, and at its end].
    for (const [q0, r0, q1, r1] of [[0, 0, 1, 0], [0, 0, 0, 1], [1, 0, 0, 1]]) {
      const [ax, ay] = [q0 * x1 + r0 * x2, q0 * y1 + r0 * y2]
      const [bx, by] = [q1 * x1 + r1 * x2 - ax, q1 * y1 + r1 * y2 - ay]
      const along = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)))
      const far = (ax + bx * along - x) ** 2 + (ay + by * along - y) ** 2
      if (far < best[0]) best = [far, q0 + (q1 - q0) * along, r0 + (r1 - r0) * along]
    }
    return [best[1], best[2]]
  }

  // beside is as place, of a place in the square so many parts of a spot to the right of the middle of one and above it. Where that is not
  // on its piece any more it is the place next to it on the edge: what lies beyond is another side of the body, which has a picture of its own.
  beside(n, dx, dy, places, looks) {
    const { size, u, v, tri, of, cell, isle } = this
    const { uvs } = this.ground
    const own = tri[n]
    // whereOn is the place on a triangle, as place wants it.
    const whereOn = (t) => {
      const [x1, y1, x2, y2] = this.sidesOf(t)
      const det = x1 * y2 - x2 * y1
      const at = t === own ? [u[n] * x1 + v[n] * x2 + dx, u[n] * y1 + v[n] * y2 + dy] : [x - uvs[t * 6] * size, y - uvs[t * 6 + 1] * size]
      return [(at[0] * y2 - at[1] * x2) / det, (at[1] * x1 - at[0] * y1) / det]
    }
    const isOn = ([q, r]) => q >= -1e-6 && r >= -1e-6 && q + r <= 1 + 1e-6
    let [x, y] = [0, 0]
    let [t, found] = [own, whereOn(own)]
    if (!isOn(found)) {
      const [x1, y1, x2, y2] = this.sidesOf(own)
      x = uvs[own * 6] * size + u[n] * x1 + v[n] * x2 + dx
      y = uvs[own * 6 + 1] * size + u[n] * y1 + v[n] * y2 + dy
      const c = cell[n]
      const [right, up] = [dx < 0 ? -1 : 1, (dy < 0 ? -1 : 1) * size]
      for (const near of [c + right, c + up, c + right + up]) {
        const other = near >= 0 && near < of.length && of[near] >= 0 ? tri[of[near]] : own
        if (other === own || isle[other] !== isle[own]) continue
        const at = whereOn(other)
        if (!isOn(at)) continue
        ;[t, found] = [other, at]
        break
      }
      if (t === own) found = this.atEdge(own, ...found)
    }
    const [q, r] = [u[n], v[n]]
    tri[n] = t
    u[n] = found[0]
    v[n] = found[1]
    this.place(n, places, looks)
    tri[n] = own
    u[n] = q
    v[n] = r
  }

  // tiles are the spots in blocks, to find those near a place.
  get tiles() {
    this.tiles_ ??= new Tiles(this)
    return this.tiles_
  }

  // bit is all that a pattern and a mask are told of some spots.
  bit(from, count, into) {
    this.fill(from, count, into.at, into.looks)
    numbered(into.n, from, count)
    return Object.assign(into, { count, tri: this.tri.subarray(from, from + count), u: this.u.subarray(from, from + count), v: this.v.subarray(from, from + count) })
  }

  // pick is as bit, of spots that are anywhere: some of a list, from one on.
  pick(list, from, count, into) {
    into.own ??= { tri: new Int32Array(into.n.length), u: new Float32Array(into.n.length), v: new Float32Array(into.n.length) }
    const { tri, u, v } = into.own
    for (let i = 0; i < count; i++) {
      const n = list[from + i]
      into.n[i] = n
      this.place(n, into.at, into.looks, i * 3)
      tri[i] = this.tri[n]
      u[i] = this.u[n]
      v[i] = this.v[n]
    }
    return Object.assign(into, { count, tri, u, v })
  }

  // reckoned gives what ask(place, look) answers for every spot. Where that takes long only some are asked, `apart` spots
  // from one another, and the others have what lies between.
  reckoned(ask, apart) {
    const out = new Float32Array(this.count)
    const room = { at: new Float32Array(3), looks: new Float32Array(3) }
    const one = (n) => {
      this.fill(n, 1, room.at, room.looks, true)
      return ask(room.at, room.looks, n)
    }
    if (apart <= 1) {
      for (let n = 0; n < this.count; n++) out[n] = one(n)
      return out
    }
    if (this.ground.isFine(this.px * apart)) return this.between(this.ground.atCorners(ask))
    const { size } = this
    const wide = Math.ceil(size / apart)
    // The spot nearest to the middle of each block that is covered stands for it.
    const stands = new Int32Array(wide * wide).fill(-1)
    const near = new Float32Array(wide * wide).fill(Infinity)
    const half = (apart - 1) / 2
    for (let n = 0; n < this.count; n++) {
      const c = this.cell[n]
      const [x, y] = [c % size, Math.floor(c / size)]
      const b = Math.floor(y / apart) * wide + Math.floor(x / apart)
      const inside = this.u[n] >= 0 && this.v[n] >= 0 && this.u[n] + this.v[n] <= 1
      const d = ((x % apart) - half) ** 2 + ((y % apart) - half) ** 2 + (inside ? 0 : 1000)
      if (d < near[b]) {
        near[b] = d
        stands[b] = n
      }
    }
    const places = new Float32Array(wide * wide * 3)
    const looks = new Float32Array(wide * wide * 3)
    let values = new Float32Array(wide * wide)
    for (let b = 0; b < stands.length; b++) {
      if (stands[b] < 0) continue
      values[b] = one(stands[b])
      places.set(room.at, b * 3)
      looks.set(room.looks, b * 3)
    }
    const reach = (this.px * apart * 3) ** 2
    const alike = (b, x, y, z, nx, ny, nz) => (places[b * 3] - x) ** 2 + (places[b * 3 + 1] - y) ** 2 + (places[b * 3 + 2] - z) ** 2 < reach && looks[b * 3] * nx + looks[b * 3 + 1] * ny + looks[b * 3 + 2] * nz > 0.3
    // Each is evened out with those around it that lie near it on the body.
    const smooth = values.slice()
    for (let b = 0; b < stands.length; b++) {
      if (stands[b] < 0) continue
      let [sum, all] = [values[b] * 2, 2]
      const x = b % wide
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const o = b + dy * wide + dx
          if ((!dx && !dy) || x + dx < 0 || x + dx >= wide || o < 0 || o >= stands.length || stands[o] < 0) continue
          if (!alike(o, places[b * 3], places[b * 3 + 1], places[b * 3 + 2], looks[b * 3], looks[b * 3 + 1], looks[b * 3 + 2])) continue
          sum += values[o]
          all++
        }
      }
      smooth[b] = sum / all
    }
    values = smooth
    const bit = { at: new Float32Array(3 * 1024), looks: new Float32Array(3 * 1024) }
    for (let from = 0; from < this.count; from += 1024) {
      const count = Math.min(1024, this.count - from)
      this.fill(from, count, bit.at, bit.looks)
      for (let i = 0; i < count; i++) {
        const c = this.cell[from + i]
        const x = ((c % size) + 0.5) / apart - 0.5
        const y = (Math.floor(c / size) + 0.5) / apart - 0.5
        const x0 = Math.floor(x)
        const y0 = Math.floor(y)
        const [px, py, pz] = [bit.at[i * 3], bit.at[i * 3 + 1], bit.at[i * 3 + 2]]
        const [nx, ny, nz] = [bit.looks[i * 3], bit.looks[i * 3 + 1], bit.looks[i * 3 + 2]]
        let sum = 0
        let all = 0
        for (let k = 0; k < 4; k++) {
          const bx = x0 + (k & 1)
          const by = y0 + (k >> 1)
          if (bx < 0 || by < 0 || bx >= wide || by >= wide) continue
          const b = by * wide + bx
          if (stands[b] < 0 || !alike(b, px, py, pz, nx, ny, nz)) continue
          const w = (k & 1 ? x - x0 : 1 - x + x0) * (k >> 1 ? y - y0 : 1 - y + y0) + 1e-4
          sum += values[b] * w
          all += w
        }
        if (all > 0) out[from + i] = sum / all
        else {
          const own = stands[Math.floor(Math.floor(c / size) / apart) * wide + Math.floor((c % size) / apart)]
          out[from + i] = own === from + i ? values[Math.floor(Math.floor(c / size) / apart) * wide + Math.floor((c % size) / apart)] : one(from + i)
        }
      }
    }
    return out
  }

  // between has every spot take what lies between the corners of its triangle.
  between(values) {
    const { index } = this.ground.mesh
    const { tri, u, v } = this
    return Float32Array.from({ length: this.count }, (_, n) => {
      const t = tri[n] * 3
      return values[index[t]] * (1 - u[n] - v[n]) + values[index[t + 1]] * u[n] + values[index[t + 2]] * v[n]
    })
  }

  keep(key, work) {
    if (!this.kept.has(key)) this.kept.set(key, work())
    return this.kept.get(key)
  }

  // bend is how the body turns about each spot, within so many metres of it: 1 on an edge of a box, less the further from it,
  // about 0 on what is flat, and below 0 where it turns inwards.
  bend = (wide = this.ground.long / 50) => this.keep(`bend ${wide}`, () => {
    const bends = bendsOf(this.ground.shell, wide)
    let tried = 0
    const step = Math.max(1, Math.floor(this.count / 300))
    const room = { at: new Float32Array(3), looks: new Float32Array(3) }
    let many = 0
    for (let n = 0; n < this.count; n += step, many++) {
      this.fill(n, 1, room.at, room.looks)
      tried += bends.near(...room.at)
    }
    const work = (tried / (many || 1) + 30) * this.count
    return this.reckoned(bends.at, Math.min(6, Math.ceil(Math.sqrt(work / 90e6))))
  })

  // shade is how much of the light all around comes to each spot, from 0 to 1, past what of the body is within so many metres.
  shade = (far = this.ground.long / 3) => this.keep(`shade ${far}`, () => this.reckoned(lightIn(this.ground.tree, far, this.ground.long * 1e-4), this.sparsely))

  // sparsely is how far those spots are apart that are asked for what takes long.
  get sparsely() {
    return Math.max(1, Math.ceil(Math.sqrt(this.inner / PLACES)))
  }
}

// lightIn asks how much of the light all around comes to a place that looks some way, past the triangles of a tree that are
// within `far`; off is how far from the surface it begins.
export function lightIn(tree, far, off) {
  const ways = Array.from({ length: RAYS }, (_, i) => {
    let [turn, bits] = [0, i]
    for (let k = 0.5; bits; k /= 2, bits >>= 1) turn += (bits & 1) * k
    const r = Math.sqrt((i + 0.5) / RAYS)
    return [r * Math.cos(turn * 2 * Math.PI), r * Math.sin(turn * 2 * Math.PI), Math.sqrt(1 - r * r)]
  })
  return (at, look, n) => {
    const [nx, ny, nz] = look
    const s = nz < 0 ? -1 : 1
    const a = -1 / (s + nz)
    const b = nx * ny * a
    const [tx, ty, tz, bx, by, bz] = [1 + s * nx * nx * a, s * b, -s * nx, b, s + ny * ny * a, -ny]
    const turn = chance(n, 1, 1, 5) * 2 * Math.PI
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    let dark = 0
    for (const [x, y, z] of ways) {
      const [u, v] = [x * cos - y * sin, x * sin + y * cos]
      const d = tree.ray(at[0] + nx * off, at[1] + ny * off, at[2] + nz * off, tx * u + bx * v + nx * z, ty * u + by * v + ny * z, tz * u + bz * v + nz * z, far)
      if (d < far) dark += 1 - (d / far) ** 2
    }
    return 1 - dark / RAYS
  }
}

// bendsOf has the edges of a body at hand, cut in short pieces, each by how much its faces turn there, so that all of them
// near a place are found at once.
function bendsOf(shell, wide) {
  const { points, tris, twins, normals } = shell
  const list = []
  for (let h = 0; h < twins.length; h++) {
    const g = twins[h]
    if (g >= 0 && g < h) continue
    const [t, a, b] = [Math.floor(h / 3) * 3, tris[h] * 3, tris[nextOf(h)] * 3]
    let [nx, ny, nz, turn] = [normals[t], normals[t + 1], normals[t + 2], Math.PI / 2]
    if (g >= 0) {
      const o = Math.floor(g / 3) * 3
      const same = nx * normals[o] + ny * normals[o + 1] + nz * normals[o + 2]
      if (same > 0.99995) continue
      const c = tris[g % 3 === 0 ? g + 2 : g - 1] * 3 // the corner of the neighbour across from the edge
      const out = nx * (points[c] - points[a]) + ny * (points[c + 1] - points[a + 1]) + nz * (points[c + 2] - points[a + 2]) < 0
      turn = Math.acos(Math.min(1, Math.max(-1, same))) * (out ? 1 : -1)
      nx += normals[o]
      ny += normals[o + 1]
      nz += normals[o + 2]
    }
    const size = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
    const way = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
    const long = Math.hypot(...way)
    if (!(long > 0)) continue
    const parts = Math.min(4000, Math.ceil(long / (wide * 0.4)))
    for (let i = 0; i < parts; i++) {
      const s = (i + 0.5) / parts
      list.push(points[a] + way[0] * s, points[a + 1] + way[1] * s, points[a + 2] + way[2] * s, nx / size, ny / size, nz / size, (turn * long) / parts)
    }
  }
  const count = list.length / 7
  const many = Math.max(16, 2 ** Math.ceil(Math.log2(count * 2 + 1)))
  const start = new Uint32Array(many + 1)
  const slot = (x, y, z) => {
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
    h ^= h >>> 13
    return h & (many - 1)
  }
  const cellOf = (n) => Math.floor(n / wide)
  const own = new Uint32Array(count)
  for (let i = 0; i < count; i++) {
    own[i] = slot(cellOf(list[i * 7]), cellOf(list[i * 7 + 1]), cellOf(list[i * 7 + 2]))
    start[own[i] + 1]++
  }
  for (let i = 0; i < many; i++) start[i + 1] += start[i]
  const fill = start.slice(0, many)
  const pieces = new Float64Array(list.length)
  for (let i = 0; i < count; i++) {
    const to = fill[own[i]]++ * 7
    for (let k = 0; k < 7; k++) pieces[to + k] = list[i * 7 + k]
  }
  const whole = 1 / (wide * (16 / 15) * (Math.PI / 2))
  const square = wide * wide
  const near = (x, y, z) => {
    let sum = 0
    const [cx, cy, cz] = [cellOf(x), cellOf(y), cellOf(z)]
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const s = slot(cx + i, cy + j, cz + k)
      sum += start[s + 1] - start[s]
    }
    return sum
  }
  const at = (place, look) => {
    const x = place[0]
    const y = place[1]
    const z = place[2]
    const cx = cellOf(x)
    const cy = cellOf(y)
    const cz = cellOf(z)
    let sum = 0
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let k = cz - 1; k <= cz + 1; k++) {
          const s = slot(i, j, k)
          for (let p = start[s] * 7; p < start[s + 1] * 7; p += 7) {
            const dx = pieces[p] - x
            const dy = pieces[p + 1] - y
            const dz = pieces[p + 2] - z
            const d = (dx * dx + dy * dy + dz * dz) / square
            // What only shares the slot of the cell is of another one.
            if (d >= 1 || cellOf(pieces[p]) !== i || cellOf(pieces[p + 1]) !== j || cellOf(pieces[p + 2]) !== k) continue
            const with_ = pieces[p + 3] * look[0] + pieces[p + 4] * look[1] + pieces[p + 5] * look[2]
            if (with_ <= -0.2) continue
            sum += pieces[p + 6] * (1 - d) * (1 - d) * (with_ >= 0.3 ? 1 : step(-0.2, 0.3, with_))
          }
        }
      }
    }
    return sum * whole
  }
  return { at, near }
}
