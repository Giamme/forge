// surface.js: a body as brushes work on it. A body (body.js) is lists within lists, which is well to read and slow to
// change; a Surface has the same in flat arrays that grow, knows what lies round each point, and finds the place of its
// skin that is nearest to any other. Its faces keep the number of corners they have. Only where fit.js makes it finer or
// coarser are they cut in triangles, and all others come out as they went in.
//
//   count, points, normals   its points, three numbers each, and where the skin looks there
//   faces, first, sides      its faces: where the corners of each begin, and how many they are; 0 for one that is gone
//   corners, owner, next     the point of a corner, its face, and the next corner at the same point; head[i] is a point's first
//   uvs                      two numbers a corner, or null
//   layers                   what else its points hold, by name: { wide, data, mix }. It goes along when an edge is cut
//   from                     the face of the body `of` that a face came from: what that says of its look and its tags stays true
import { pointOf, triangles } from './body.js'

const MORE = 1.6 // times as much room when there is none left
const NONE = 1e-6 // of a face: a part of it with no more than that is none
const CROWD = 6 // points in a cell of the grid, about
const CELLS = 1 << 20
const UNKNOWN = -2
const LIGHT = 60_000 // points of a surface that is looked at anew all over after each stroke. A larger one only where it moved
const STAYS = 0.1 // of its cells: by so much they may be too wide or too narrow by then, before the grid is another one
const LEANS = 0.5 // how much a point in the middle has to look to one side before it is asked whether another part touches it there
const SAME = 1e-3 // what differs by less counts as the same: places as a part of how far one may be, and how alike two points look

const numbers = (count) => {
  const out = new Int32Array(count)
  for (let i = 0; i < count; i++) out[i] = i
  return out
}

const longer = (list, size) => {
  const out = new list.constructor(size)
  out.set(list)
  return out
}

export class Surface {
  constructor(of) {
    const { points, faces, uvs, colours, marks } = of
    const sides = new Int32Array(faces.length)
    let all = 0
    for (let f = 0; f < faces.length; f++) all += sides[f] = faces[f].length
    const corners = new Int32Array(all)
    const places = uvs && new Float64Array(all * 2)
    for (let f = 0, c = 0; f < faces.length; f++) {
      const face = faces[f]
      if (places) for (let i = 0; i < face.length * 2; i++) places[c * 2 + i] = uvs[f][i]
      for (let i = 0; i < face.length; i++) corners[c++] = face[i]
    }
    this.of = of
    // Each field is there from the beginning and none is ever deleted: a program reads an object whose fields come and go
    // three times as slowly.
    this.worked = false // whether a brush was at work on it
    this.kinds = null
    this.slot = null // what slots (large.js) gives out
    this.closing = null // called just before the gaps close that work has left: see settle
    this.layers = new Map()
    if (colours) this.layers.set('colours', { wide: 3, data: Float64Array.from(colours) })
    for (const [name, list] of Object.entries(marks ?? {})) this.layers.set(`mark ${name}`, { wide: 1, data: Float64Array.from(list) })
    this.piece = null // where somebody wants to know of which face of then each one came, a number for each (view/dress.js)
    this.load({ points: Float64Array.from(points), sides, corners, uvs: places, from: numbers(sides.length), made: new Uint8Array(sides.length) })
  }

  // again has it be a body that somebody has written something beside since: the same points and faces, other tags.
  again(of) {
    this.of = of
    this.kinds = null
    this.from = numbers(this.faces)
    this.cut = false
    this.made.fill(0)
    return this
  }

  // load takes arrays that have no gaps, and finds out all else from them. The same arrays always give the same Surface:
  // one that was worked on and settled is as one that is made anew of its body.
  load({ points, sides, corners, uvs, from, made }) {
    this.count = points.length / 3
    this.points = points
    this.faces = this.whole = sides.length // whole: those there are, without the ones that are gone
    this.sides = sides
    this.corners = corners
    this.uvs = uvs
    this.from = from
    this.made = made // 1 for a face that the last stroke that made any has made
    this.cut = false // whether another face than those of `of` is in it
    this.loose = false // whether its faces are others than when it was settled last
    this.known = null // see lookAnew
    this.placed = [] // points that the grid was told of since then
    this.first = new Int32Array(this.faces)
    this.owner = new Int32Array(corners.length)
    this.next = new Int32Array(corners.length)
    this.head = new Int32Array(this.count).fill(-1)
    this.gone = new Uint8Array(this.count)
    this.stamp = new Int32Array(this.count)
    this.seen = new Int32Array(this.faces)
    this.now = 0
    this.still = null // the layer that has the ground
    this.twins = null
    this.changed = null // where somebody wants to know, the faces that are other ones now
    this.used = corners.length
    for (let f = 0, c = 0; f < this.faces; f++) {
      this.first[f] = c
      for (let end = c + sides[f]; c < end; c++) {
        this.owner[c] = f
        this.next[c] = this.head[corners[c]]
        this.head[corners[c]] = c
      }
    }
    this.lookAnew()
  }

  // lookAnew finds the normals, the open rims, and where in the grid everything lies. Of a large surface whose faces are those
  // of the time before it looks only round the points that lie elsewhere since: what comes of that is the same to the last bit,
  // as each number is reckoned from the same ones in the same order.
  lookAnew() {
    if (this.known && !this.loose) return this.lookAround()
    const { count, points, used, corners } = this
    this.known = count < LIGHT ? null : { points: points.slice(0, count * 3), sizes: new Float64Array(this.faces), longs: new Float64Array(used), stale: new Uint8Array(count) }
    this.normals = new Float64Array(count * 3)
    let area = 0
    let long = 0
    for (let f = 0; f < this.faces; f++) {
      const [size, round] = this.lookAt(f, long)
      area += size / 2
      long = round
    }
    for (let i = 0; i < count; i++) this.unit(i)
    this.area = area
    this.edge = used ? long / used : 0 // how long an edge is in the mean
    this.rim = new Uint8Array(count)
    for (let c = 0; c < used; c++) {
      const [a, b] = [corners[c], corners[this.after(c)]]
      if (this.edgeAt(b, a) < 0) this.rim[a] = this.rim[b] = 1
    }
    this.placed = []
    this.grid = new Grid(this)
    return undefined
  }

  // lookAt adds what a face says to the normals of its points, and its edges to a sum of them all: [twice its area, the sum].
  lookAt(f, long) {
    const { points, corners, first, sides, known, normals } = this
    let [x, y, z] = this.areaOf(f, points)
    const size = Math.sqrt(x * x + y * y + z * z)
    if (known) known.sizes[f] = size
    // A large flat face beside the narrow ones that round its edge off counts for much more than those, so that it stays
    // flat when it is made finer.
    ;[x, y, z] = [x * size, y * size, z * size]
    for (let c = first[f], end = c + sides[f]; c < end; c++) {
      const i = corners[c] * 3
      const j = corners[c + 1 < end ? c + 1 : first[f]] * 3
      normals[i] += x
      normals[i + 1] += y
      normals[i + 2] += z
      const own = Math.hypot(points[i] - points[j], points[i + 1] - points[j + 1], points[i + 2] - points[j + 2])
      if (known) known.longs[c] = own
      long += own
    }
    return [size, long]
  }

  lookAround() {
    const { count, points, corners, first, sides, owner, next, head, normals, known, seen } = this
    const { sizes, longs, stale } = known
    const mark = ++this.now
    const faces = []
    for (let i = 0; i < count; i++) {
      const o = i * 3
      if (points[o] === known.points[o] && points[o + 1] === known.points[o + 1] && points[o + 2] === known.points[o + 2]) continue
      for (let k = o; k < o + 3; k++) known.points[k] = points[k]
      this.placed.push(i)
      for (let c = head[i]; c >= 0; c = next[c]) {
        const f = owner[c]
        if (seen[f] === mark) continue
        seen[f] = mark
        faces.push(f)
      }
    }
    for (const f of faces) {
      const [x, y, z] = this.areaOf(f, points)
      sizes[f] = Math.sqrt(x * x + y * y + z * z)
      for (let c = first[f], end = c + sides[f]; c < end; c++) {
        const [i, j] = [corners[c] * 3, corners[c + 1 < end ? c + 1 : first[f]] * 3]
        longs[c] = Math.hypot(points[i] - points[j], points[i + 1] - points[j + 1], points[i + 2] - points[j + 2])
        stale[corners[c]] = 1
      }
    }
    const round = []
    for (let i = 0; i < count; i++) {
      if (!stale[i]) continue
      stale[i] = 0
      round.length = 0
      for (let c = head[i]; c >= 0; c = next[c]) round.push(owner[c])
      let [a, b, c] = [0, 0, 0]
      for (let n = round.length - 1; n >= 0; n--) {
        const [x, y, z] = this.areaOf(round[n], points)
        const size = sizes[round[n]]
        a += x * size
        b += y * size
        c += z * size
      }
      normals[i * 3] = a
      normals[i * 3 + 1] = b
      normals[i * 3 + 2] = c
      this.unit(i)
    }
    let area = 0
    let long = 0
    for (let f = 0; f < sizes.length; f++) area += sizes[f] / 2
    for (let c = 0; c < longs.length; c++) long += longs[c]
    this.area = area
    this.edge = longs.length ? long / longs.length : 0
    this.grid.follow(this.placed, faces, mark)
    this.placed = []
  }

  // settle closes the gaps that work on it has left.
  settle() {
    const { closing } = this
    this.closing = null
    closing?.()
    if (this.loose) {
      const to = new Int32Array(this.count).fill(-1)
      let count = 0
      for (let i = 0; i < this.count; i++) if (!this.gone[i]) to[i] = count++
      const pick = (data, wide) => {
        const out = new Float64Array(count * wide)
        for (let i = 0; i < this.count; i++) if (to[i] >= 0) for (let k = 0; k < wide; k++) out[to[i] * wide + k] = data[i * wide + k]
        return out
      }
      let all = 0
      for (let f = 0; f < this.faces; f++) all += this.sides[f]
      const [sides, from, made] = [new Int32Array(this.whole), new Int32Array(this.whole), new Uint8Array(this.whole)]
      const piece = this.piece && new Int32Array(this.whole)
      const corners = new Int32Array(all)
      const uvs = this.uvs && new Float64Array(all * 2)
      for (let f = 0, n = 0, c = 0; f < this.faces; f++) {
        if (!this.sides[f]) continue
        sides[n] = this.sides[f]
        made[n] = this.made[f]
        if (piece) piece[n] = this.piece[f]
        from[n++] = this.from[f]
        for (let i = this.first[f], end = i + this.sides[f]; i < end; i++, c++) {
          corners[c] = to[this.corners[i]]
          if (uvs) uvs.set(this.uvs.subarray(i * 2, i * 2 + 2), c * 2)
        }
      }
      for (const layer of this.layers.values()) layer.data = pick(layer.data, layer.wide)
      this.piece = piece
      this.load({ points: pick(this.points, 3), sides, corners, uvs, from, made })
      this.cut = true
    } else this.lookAnew()
  }

  // ---- what lies where

  after(c) {
    const f = this.owner[c]
    return c + 1 === this.first[f] + this.sides[f] ? this.first[f] : c + 1
  }

  before(c) {
    const f = this.owner[c]
    return c === this.first[f] ? c + this.sides[f] - 1 : c - 1
  }

  // edgeAt is the corner at a whose face goes on to b, or -1.
  edgeAt(a, b) {
    for (let c = this.head[a]; c >= 0; c = this.next[c]) if (this.corners[this.after(c)] === b) return c
    return -1
  }

  // areaOf is where a face looks, as long as twice its area. `at` is where the points are.
  areaOf(f, at) {
    const { corners } = this
    const from = this.first[f]
    const n = this.sides[f]
    const a = corners[from] * 3
    let [x, y, z] = [0, 0, 0]
    for (let i = 1; i < n - 1; i++) {
      const b = corners[from + i] * 3
      const c = corners[from + i + 1] * 3
      const [ux, uy, uz] = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2]]
      const [vx, vy, vz] = [at[c] - at[a], at[c + 1] - at[a + 1], at[c + 2] - at[a + 2]]
      x += uy * vz - uz * vy
      y += uz * vx - ux * vz
      z += ux * vy - uy * vx
    }
    return [x, y, z]
  }

  unit(i, normals = this.normals) {
    const size = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) || 1
    for (let k = i * 3; k < i * 3 + 3; k++) normals[k] /= size
  }

  // turnAt finds anew where the skin looks at a point.
  turnAt(i, at = this.points, normals = this.normals) {
    const { corners, owner, next, first, sides, known } = this
    let x = 0
    let y = 0
    let z = 0
    for (let c = this.head[i]; c >= 0; c = next[c]) {
      const f = owner[c]
      const o = first[f]
      const p = corners[o] * 3
      // The way that a face looks is the sum of those of its triangles, as areaOf has it.
      let fx = 0
      let fy = 0
      let fz = 0
      for (let d = o + 1, end = o + sides[f] - 1; d < end; d++) {
        const q = corners[d] * 3
        const r = corners[d + 1] * 3
        const ux = at[q] - at[p]
        const uy = at[q + 1] - at[p + 1]
        const uz = at[q + 2] - at[p + 2]
        const vx = at[r] - at[p]
        const vy = at[r + 1] - at[p + 1]
        const vz = at[r + 2] - at[p + 2]
        fx += uy * vz - uz * vy
        fy += uz * vx - ux * vz
        fz += ux * vy - uy * vx
      }
      x += fx
      y += fy
      z += fz
    }
    if (known !== null && normals === this.normals) known.stale[i] = 1
    const size = Math.sqrt(x * x + y * y + z * z)
    if (!(size > 0)) return
    normals[i * 3] = x / size
    normals[i * 3 + 1] = y / size
    normals[i * 3 + 2] = z / size
  }

  // turnAll does so for some points and all that share a face with one of them, and answers which those are.
  turnAll(list) {
    const all = this.about(list)
    for (const i of all) this.turnAt(i)
    return all
  }

  // about are some points with all that share a face with one of them.
  about(list) {
    const { head, next, owner, first, sides, corners, stamp } = this
    const mark = ++this.now
    const out = []
    for (const i of list) {
      for (let c = head[i]; c >= 0; c = next[c]) {
        for (let d = first[owner[c]], end = d + sides[owner[c]]; d < end; d++) {
          if (stamp[corners[d]] === mark) continue
          stamp[corners[d]] = mark
          out.push(corners[d])
        }
      }
    }
    return out
  }

  // edgeNear is how long the edges at a point are in the mean.
  edgeNear(i, at = this.points) {
    let sum = 0
    let many = 0
    for (let c = this.head[i]; c >= 0; c = this.next[c], many++) {
      const j = this.corners[this.after(c)]
      sum += Math.hypot(at[i * 3] - at[j * 3], at[i * 3 + 1] - at[j * 3 + 1], at[i * 3 + 2] - at[j * 3 + 2])
    }
    return many ? sum / many : 0
  }

  // ground is where the points are as the grid knows them. While a stroke goes on that is mostly where they were before it.
  get ground() {
    return this.still ? this.layers.get(this.still).data : this.points
  }

  // place has the grid know where a point is now.
  place = (i) => {
    this.placed.push(i)
    this.grid.put(i, this.ground)
  }

  // others is told of a face that is another one now.
  others(f) {
    this.cut = this.loose = true
    this.changed?.push(f)
  }

  // nearest is the place of the skin that is nearest to another: { far, face, at, corners, parts }, or null where there is
  // no face. parts is how much of each of the three corners that place is. look has only faces count that look that way: of a thin wall
  // those of the side that is meant.
  nearest(place, look = null, at = this.ground) {
    return this.grid.nearest(place, at, look)
  }

  // pair has the surface know for some axes which point mirrors which: twin(axis, i) finds that when somebody asks.
  pair(axes) {
    this.twins = axes.length ? new Map(axes.map((axis) => [axis, new Int32Array(this.gone.length).fill(UNKNOWN)])) : null
  }

  // twin is the point across the middle from another: itself for one that lies in the middle, -1 when there is none. Where parts touch
  // several points share a place, and each has one that looks as it does in the mirror: with that of the other part its edges would lead
  // from part to part. No point is the twin of two.
  twin(axis, i) {
    const known = this.twins.get(axis)
    if (known[i] !== UNKNOWN) return known[i]
    const at = this.ground
    const near = Math.max(this.edge * 1e-3, 1e-9)
    const looks = this.layers.get('looks')?.data ?? this.normals
    const isMiddle = Math.abs(at[i * 3 + axis]) <= near / 2
    if (isMiddle && Math.abs(looks[i * 3 + axis]) < LEANS) return (known[i] = i)
    const [p, look] = [at, looks].map((data) => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]])
    p[axis] = -p[axis]
    look[axis] = -look[axis]
    const alike = (j) => look[0] * looks[j * 3] + look[1] * looks[j * 3 + 1] + look[2] * looks[j * 3 + 2]
    let j = this.grid.within(p, near, at, alike, (j) => j !== i && (known[j] === UNKNOWN || known[j] === i))
    if (isMiddle && (j < 0 || alike(j) < alike(i) + LEANS)) j = i
    known[i] = j
    if (j >= 0) known[j] = i
    return j
  }

  // apart has two points that mirrored one another do so no more: they have gone to other places, and what is done to one of them is not
  // done to the other any longer.
  apart(axis, i, j) {
    const known = this.twins.get(axis)
    if (i >= 0) known[i] = -1
    if (j >= 0) known[j] = -1
  }

  // ---- another mesh: what fit.js puts together

  // room makes sure that there is place for so many more.
  room(points, faces, corners) {
    if (this.count + points > this.gone.length) {
      const size = Math.ceil((this.count + points) * MORE)
      this.points = longer(this.points, size * 3)
      this.normals = longer(this.normals, size * 3)
      for (const layer of this.layers.values()) layer.data = longer(layer.data, size * layer.wide)
      for (const key of ['gone', 'stamp', 'rim']) this[key] = longer(this[key], size)
      const { length } = this.head
      this.head = longer(this.head, size).fill(-1, length)
      for (const [axis, twin] of this.twins?.entries() ?? []) this.twins.set(axis, longer(twin, size).fill(-1, twin.length))
      this.grid.room(size)
    }
    if (this.faces + faces > this.sides.length) {
      const size = Math.ceil((this.faces + faces) * MORE)
      for (const key of ['sides', 'first', 'from', 'seen', 'made']) this[key] = longer(this[key], size)
      if (this.piece) this.piece = longer(this.piece, size)
    }
    if (this.used + corners > this.corners.length) {
      const size = Math.ceil((this.used + corners) * MORE)
      for (const key of ['corners', 'owner', 'next']) this[key] = longer(this[key], size)
      if (this.uvs) this.uvs = longer(this.uvs, size * 2)
    }
  }

  // addPoint puts a point between two others, a part t of the way from a to b. It is in no cell of the grid yet.
  addPoint(a, b, t) {
    this.room(1, 0, 0)
    const i = this.count++
    const s = 1 - t
    for (const data of [this.points, this.normals]) for (let k = 0; k < 3; k++) data[i * 3 + k] = data[a * 3 + k] * s + data[b * 3 + k] * t
    this.unit(i)
    this.mixed(i, a, b, t)
    this.head[i] = -1
    return i
  }

  // mixed has a point hold of each layer what lies between two others there, a part t of the way from a to b. A layer may say itself how.
  mixed(i, a, b, t) {
    for (const { wide, data, mix } of this.layers.values()) {
      if (mix) mix(i, a, b, t)
      else for (let k = 0; k < wide; k++) data[i * wide + k] = data[a * wide + k] * (1 - t) + data[b * wide + k] * t
    }
  }

  // addFace adds a face: its points, two numbers of a uv for each of them, and the face that it came of.
  addFace(points, uvs, like) {
    this.room(0, 1, points.length)
    const f = this.faces++
    this.whole++
    this.first[f] = this.used
    this.sides[f] = points.length
    this.from[f] = this.from[like]
    if (this.piece) this.piece[f] = this.piece[like]
    this.made[f] = 1
    points.forEach((i, n) => {
      const c = this.used++
      this.owner[c] = f
      if (uvs) this.uvs.set(uvs[n], c * 2)
      this.link(c, i)
    })
    this.grid.weigh(f, this.ground)
    this.others(f)
    return f
  }

  dropFace(f) {
    for (let c = this.first[f], end = c + this.sides[f]; c < end; c++) this.unlink(c)
    this.sides[f] = 0
    this.whole--
    this.others(f)
  }

  link(c, i) {
    this.corners[c] = i
    this.next[c] = this.head[i]
    this.head[i] = c
  }

  unlink(c) {
    const i = this.corners[c]
    if (this.head[i] === c) this.head[i] = this.next[c]
    else {
      let d = this.head[i]
      while (this.next[d] !== c) d = this.next[d]
      this.next[d] = this.next[c]
    }
  }

  // bytes is how much memory it takes.
  get bytes() {
    let sum = 0
    const seen = new Set()
    const add = (one) => {
      if (!ArrayBuffer.isView(one) || seen.has(one.buffer)) return
      seen.add(one.buffer)
      sum += one.buffer.byteLength
    }
    for (const of of [this, this.grid, this.known ?? {}]) Object.values(of).forEach(add)
    for (const { data } of this.layers.values()) add(data)
    return sum
  }

  uvAt = (c) => (this.uvs ? [this.uvs[c * 2], this.uvs[c * 2 + 1]] : null)
  listOf = (f) => Array.from({ length: this.sides[f] }, (_, n) => this.first[f] + n)

  // body is all of it as a body again. fresh is what its new faces are tagged with.
  body({ fresh = null, crease } = {}) {
    const { of } = this
    const out = { ...of, crease: crease ?? of.crease, points: Array.from(this.points.subarray(0, this.count * 3)) }
    if (!this.cut) return out
    // Edges that are held (body.js) are told by the numbers of their points, which are other ones now.
    delete out.held
    const each = (work) => {
      const all = []
      for (let f = 0; f < this.faces; f++) all.push(work(f))
      return all
    }
    const list = (data, f, wide) => {
      const own = []
      for (let i = this.first[f] * wide, end = i + this.sides[f] * wide; i < end; i++) own.push(data[i])
      return own
    }
    out.faces = each((f) => list(this.corners, f, 1))
    out.uvs = this.uvs && each((f) => list(this.uvs, f, 2))
    if (of.looks) out.looks = each((f) => of.looks[this.from[f]])
    if (of.tags || fresh) {
      const known = new Map() // the tags that a face had -> the list that all new ones of such have
      out.tags = each((f) => {
        const was = of.tags?.[this.from[f]] ?? null
        if (!fresh || !this.made[f]) return was
        if (!known.has(was)) known.set(was, [...(was ?? []), fresh])
        return known.get(was)
      })
    }
    if (of.colours) out.colours = Array.from(this.layers.get('colours').data)
    if (of.marks) out.marks = Object.fromEntries(Object.keys(of.marks).map((name) => [name, Array.from(this.layers.get(`mark ${name}`).data)]))
    return out
  }

  // wideAt is how much there is of a triangle with its point b between a and c: twice its area.
  wideAt(a, b, c) {
    const { points: p } = this
    const [i, j, k] = [a * 3, b * 3, c * 3]
    const [ux, uy, uz] = [p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]]
    const [vx, vy, vz] = [p[k] - p[j], p[k + 1] - p[j + 1], p[k + 2] - p[j + 2]]
    return Math.sqrt((uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2)
  }

  // cornersOf cuts a face with more than three corners in triangles: which of its corners each has. It is told by where
  // the points are and not by their numbers, so that two sides of a body that mirror one another are cut alike.
  cornersOf(f, lower) {
    const own = this.listOf(f)
    const at = own.map((c) => this.corners[c])
    if (own.length === 3) return [own]
    if (own.length === 4) {
      const far = (a, b) => Math.hypot(...[0, 1, 2].map((k) => this.points[at[a] * 3 + k] - this.points[at[b] * 3 + k]))
      const [one, two] = [far(0, 2), far(1, 3)]
      let first = one < two
      if (Math.abs(one - two) < 1e-6 * (one + two)) {
        const least = [1, 2, 3].reduce((best, i) => (lower(at[i], at[best]) ? i : best), 0)
        first = least % 2 === 0
      }
      // A corner on a straight side, where the face beside it was cut, gets the cut from there: along that side there is no face.
      const [left, right] = [[1, 3], [0, 2]].map((ends) => Math.min(...ends.map((k) => this.wideAt(at[(k + 3) % 4], at[k], at[(k + 1) % 4]))))
      if (Math.min(left, right) < Math.max(left, right) * NONE) first = left > right
      if (this.isBound(at[first ? 0 : 1], at[first ? 2 : 3]) && !this.isBound(at[first ? 1 : 0], at[first ? 3 : 2])) first = !first
      const [a, b, c, d] = own
      return first ? [[a, b, c], [a, c, d]] : [[b, c, d], [b, d, a]]
    }
    // Begun at the same corner, and gone round the same way, on both sides.
    const n = own.length
    const least = at.reduce((best, i, k) => (lower(i, at[best]) ? k : best), 0)
    const back = lower(at[(least + n - 1) % n], at[(least + 1) % n])
    const order = at.map((_, k) => (back ? least + n - k : least + k) % n)
    const [points, face] = [order.flatMap((k) => pointOf(this.points, at[k])), at.map((_, k) => k)]
    const isBound = (a, b) => this.isBound(at[order[a]], at[order[b]])
    let list = triangles(points, face)
    if (list.some((a, i) => isInside(a, list[i % 3 === 2 ? i - 2 : i + 1], n) && isBound(a, list[i % 3 === 2 ? i - 2 : i + 1]))) list = triangles(points, face, isBound)
    const out = []
    for (let i = 0; i < list.length; i += 3) {
      const three = [list[i], list[i + 1], list[i + 2]].map((k) => own[order[k]])
      out.push(back ? three.reverse() : three)
    }
    return out
  }

  // isBound says whether an edge goes from one point to another already, or back. A face that is cut from the one to the other gives it two
  // faces more, and none has more than two: where two faces meet along more than one side both would like to be cut there.
  isBound(a, b) {
    return this.edgeAt(a, b) >= 0 || this.edgeAt(b, a) >= 0
  }
}

// isInside says whether the line between two corners of a face of n goes through it, and is none of its sides.
const isInside = (a, b, n) => Math.abs(a - b) !== 1 && Math.abs(a - b) !== n - 1

// ---- where things are ----------------------------------------------------------------------------------------

// Grid finds the points near a place: it has them in cells. Points beyond its sides are in the cells at its rim, and a
// face that is larger than a cell is looked at each time.
class Grid {
  constructor(surface) {
    const { points, count } = surface
    this.surface = surface
    const { low, size, wide } = this.fits()
    this.wide = wide
    this.low = low
    this.across = size.map((n) => Math.max(1, Math.ceil(n / this.wide)))
    this.heads = new Int32Array(this.across[0] * this.across[1] * this.across[2]).fill(-1)
    this.nexts = new Int32Array(count)
    this.backs = new Int32Array(count)
    this.cells = new Int32Array(count).fill(-1)
    for (let i = count - 1; i >= 0; i--) this.put(i, points)
    this.large = []
    for (let f = 0; f < surface.faces; f++) this.weigh(f, points)
  }

  // fits is what a grid would be for the surface as it is: { low, size, wide }: where it begins, how large it is, and how wide
  // a cell of it.
  fits() {
    const { points, count, area } = this.surface
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < count * 3; i += 3) {
      for (let k = 0; k < 3; k++) {
        const n = points[i + k]
        if (n < low[k]) low[k] = n
        if (n > high[k]) high[k] = n
      }
    }
    const size = low.map((n, k) => Math.max(high[k] - n, 1e-9))
    let wide = Math.max(Math.sqrt((area * CROWD) / Math.max(count, 1)), Math.max(...size) / 400, 1e-9)
    while (size.reduce((all, n) => all * Math.ceil(n / wide), 1) > CELLS) wide *= 1.26
    return { low, size, wide }
  }

  // follow has it know where some points are now, and which of some faces are large. Where the surface has become another one
  // by much, a new grid takes its place.
  follow(list, faces, mark) {
    const { surface } = this
    const { low, size, wide } = this.fits()
    const isBeyond = low.some((n, k) => Math.max(this.low[k] - n, n + size[k] - this.low[k] - this.across[k] * this.wide) > this.wide * this.across[k] * STAYS + this.wide)
    if (isBeyond || Math.abs(wide / this.wide - 1) > STAYS) return void (surface.grid = new Grid(surface))
    for (const i of list) this.put(i, surface.points)
    this.large = this.large.filter((f) => surface.seen[f] !== mark)
    for (const f of faces) this.weigh(f, surface.points)
  }

  // weigh has a face among the large ones when it is one.
  weigh(f, at) {
    const { first, sides, corners } = this.surface
    const a = corners[first[f]] * 3
    for (let c = first[f] + 1, end = first[f] + sides[f]; c < end; c++) {
      const b = corners[c] * 3
      if (Math.max(Math.abs(at[a] - at[b]), Math.abs(at[a + 1] - at[b + 1]), Math.abs(at[a + 2] - at[b + 2])) > this.wide) return void this.large.push(f)
    }
  }

  room(size) {
    for (const key of ['nexts', 'backs']) this[key] = longer(this[key], size)
    const { length } = this.cells
    this.cells = longer(this.cells, size).fill(-1, length)
  }

  cellOf(x, y, z) {
    const { low, across, wide } = this
    const i = Math.min(across[0] - 1, Math.max(0, Math.floor((x - low[0]) / wide)))
    const j = Math.min(across[1] - 1, Math.max(0, Math.floor((y - low[1]) / wide)))
    const k = Math.min(across[2] - 1, Math.max(0, Math.floor((z - low[2]) / wide)))
    return i + across[0] * (j + across[1] * k)
  }

  // put has a point in the cell where it is now.
  put(i, at) {
    const cell = this.cellOf(at[i * 3], at[i * 3 + 1], at[i * 3 + 2])
    const was = this.cells[i]
    if (was === cell) return
    if (was >= 0) this.drop(i)
    this.cells[i] = cell
    const head = this.heads[cell]
    this.nexts[i] = head
    this.backs[i] = -1
    if (head >= 0) this.backs[head] = i
    this.heads[cell] = i
  }

  drop(i) {
    const [next, back] = [this.nexts[i], this.backs[i]]
    if (back >= 0) this.nexts[back] = next
    else this.heads[this.cells[i]] = next
    if (next >= 0) this.backs[next] = back
    this.cells[i] = -1
  }

  // within is the point that is nearest to a place and no further from it than `most`, or -1. Of some that are as near it is the one that is
  // most alike(i), and of those the one with the lowest number: in which order a cell has them says nothing. isFree says which count.
  within([x, y, z], most, at, alike = () => 0, isFree = () => true) {
    const [low, high] = [this.cellOf(x - most, y - most, z - most), this.cellOf(x + most, y + most, z + most)]
    const cells = low === high ? [low] : [...new Set([0, 1, 2, 3, 4, 5, 6, 7].map((n) => this.cellOf(x + (n & 1 ? most : -most), y + (n & 2 ? most : -most), z + (n & 4 ? most : -most))))]
    const all = []
    for (const cell of cells) {
      for (let i = this.heads[cell]; i >= 0; i = this.nexts[i]) {
        const far = Math.hypot(at[i * 3] - x, at[i * 3 + 1] - y, at[i * 3 + 2] - z)
        if (far <= most && isFree(i)) all.push({ i, far })
      }
    }
    if (all.length < 2) return all[0]?.i ?? -1
    const nearest = Math.min(...all.map(({ far }) => far)) + most * SAME
    const near = all.flatMap(({ i, far }) => (far <= nearest ? [i] : []))
    const best = Math.max(...near.map(alike)) - SAME
    return Math.min(...near.filter((i) => alike(i) >= best))
  }

  // nearest looks in the cell of a place, then in those round it, until nothing nearer can come.
  nearest(place, at, look) {
    const { surface, across, wide } = this
    const [x, y, z] = place
    const mark = ++surface.now
    const best = { far: Infinity, face: -1, at: [0, 0, 0], corners: null, parts: null }
    for (const f of this.large) if (surface.sides[f]) nearestOf(surface, f, at, x, y, z, best, look)
    const cell = this.cellOf(x, y, z)
    const ci = cell % across[0]
    const cj = Math.floor(cell / across[0]) % across[1]
    const ck = Math.floor(cell / (across[0] * across[1]))
    const most = Math.max(ci, across[0] - ci, cj, across[1] - cj, ck, across[2] - ck)
    for (let r = 0; r <= most; r++) {
      // Whatever lies further out than the cells that were looked at is at least so far away, but for the size of a face.
      if (best.far <= (r - 2) * wide) break
      for (let k = Math.max(0, ck - r); k <= Math.min(across[2] - 1, ck + r); k++) {
        for (let j = Math.max(0, cj - r); j <= Math.min(across[1] - 1, cj + r); j++) {
          const shell = Math.abs(k - ck) === r || Math.abs(j - cj) === r
          for (let i = Math.max(0, ci - r); i <= Math.min(across[0] - 1, ci + r); i++) {
            if (!shell && Math.abs(i - ci) !== r) {
              i = Math.max(i, ci + r - 1) // straight to the other side of the shell
              continue
            }
            for (let p = this.heads[i + across[0] * (j + across[1] * k)]; p >= 0; p = this.nexts[p]) {
              if (Math.hypot(at[p * 3] - x, at[p * 3 + 1] - y, at[p * 3 + 2] - z) > best.far + wide * 3.5) continue
              for (let c = surface.head[p]; c >= 0; c = surface.next[c]) {
                const f = surface.owner[c]
                if (surface.seen[f] === mark) continue
                surface.seen[f] = mark
                nearestOf(surface, f, at, x, y, z, best, look)
              }
            }
          }
        }
      }
    }
    return best.face < 0 ? null : best
  }
}

// nearestOf has `best` be the nearest place of a face, when that is nearer than what it is already.
function nearestOf(surface, f, at, x, y, z, best, look) {
  const { first, sides, corners } = surface
  const a = corners[first[f]] * 3
  for (let c = first[f] + 1, end = first[f] + sides[f] - 1; c < end; c++) {
    const [b, d] = [corners[c] * 3, corners[c + 1] * 3]
    onTriangle(x, y, z, at[a], at[a + 1], at[a + 2], at[b], at[b + 1], at[b + 2], at[d], at[d + 1], at[d + 2])
    const far = Math.hypot(ON[0] - x, ON[1] - y, ON[2] - z)
    if (far > best.far || (far === best.far && f >= best.face)) continue
    if (look && isAway(surface.areaOf(f, at), look)) return
    best.far = far
    best.face = f
    best.at = [ON[0], ON[1], ON[2]]
    best.corners = [a / 3, b / 3, d / 3]
    best.parts = [ON[3], ON[4], ON[5]]
  }
}

const isAway = ([x, y, z], look) => x * look[0] + y * look[1] + z * look[2] <= 0

// onTriangle writes the place of a triangle that is nearest to another place into ON, and after it how much of each of
// its corners that is.
export const ON = new Float64Array(6)
export function onTriangle(x, y, z, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const [ux, uy, uz] = [bx - ax, by - ay, bz - az]
  const [vx, vy, vz] = [cx - ax, cy - ay, cz - az]
  const [px, py, pz] = [x - ax, y - ay, z - az]
  const d1 = ux * px + uy * py + uz * pz
  const d2 = vx * px + vy * py + vz * pz
  let [b, c] = [0, 0]
  if (d1 > 0 || d2 > 0) {
    const uu = ux * ux + uy * uy + uz * uz
    const uv = ux * vx + uy * vy + uz * vz
    const vv = vx * vx + vy * vy + vz * vz
    const [d3, d4] = [d1 - uu, d2 - uv]
    const [d5, d6] = [d1 - uv, d2 - vv]
    const vc = d1 * d4 - d3 * d2
    const vb = d5 * d2 - d1 * d6
    const va = d3 * d6 - d5 * d4
    if (d3 >= 0 && d4 <= d3) b = 1
    else if (d6 >= 0 && d5 <= d6) c = 1
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) b = d1 / (d1 - d3 || 1)
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) c = d2 / (d2 - d6 || 1)
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      c = (d4 - d3) / (d4 - d3 + d5 - d6 || 1)
      b = 1 - c
    } else {
      const all = va + vb + vc || 1
      b = vb / all
      c = vc / all
    }
  }
  ON[0] = ax + ux * b + vx * c
  ON[1] = ay + uy * b + vy * c
  ON[2] = az + uz * b + vz * c
  ON[3] = 1 - b - c
  ON[4] = b
  ON[5] = c
}
