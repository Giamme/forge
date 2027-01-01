// live.js: the drawn mesh of a body while a hand is at work on it. It is made of the mesh that the view shows, and follows
// the surface under the hand (geo/surface.js) from one dab to the next: only the corners that a dab moved are written, into
// the very buffers that the card has. What it shows is what finish (geo/body.js) will make of the body once the hand lets
// go: the same edges, the same normals, the same cut of each face. So nothing jumps when that comes.
//
//   const live = new Live(state, made)        made is what the builder has of the object (geo/build.js), state begun of its body
//   live.follow({ points, faces })            what a dab says that it changed (geo/brush.js); may be called many times
//   live.done(stroke)                         ends a stroke, as finish in geo/brush.js does
//   live.flush()                              hands what has changed to the card, once a picture. It answers whether the
//                                             geometry itself is another one, as the old one had no more room
//   live.form                                 the geometry
//   live.plain = places                       draws the points where these have them, as the form without its fine detail does; null
//                                             where they are. follow says for which points that is looked at anew
import { heldIn, triangles, turnAt } from '../geo/body.js'
import { finish } from '../geo/brush.js'
import { Places } from '../geo/links.js'
import { fade } from '../geo/select.js'
import { RAD, boxOf } from '../geo/vec.js'
import { Box3, BufferAttribute, BufferGeometry, Sphere, Vector3 } from '../vendor/three.js'
import { Dress } from './dress.js'

const CREASE = 40
const ROUND = 80 // degrees: what a brush leaves is smooth below that (geo/brush.js)
const ROOM = 1.5 // times as much room when there is none left
const PIECE = 8 // a power of two: what is handed to the card goes in pieces of so many corners

// linked is a mesh whose corners say of which point they are and whose triangles of which face, as finish has it. A join and
// a file say it not: their body is what weld makes of them, so a corner is of the point that lies where it does.
function linked(made, state) {
  const { mesh, shift } = made
  if (mesh.from && mesh.faces) return mesh
  const { positions, index } = mesh
  const at = shift?.some((n) => n) ? positions.map((n, i) => n - shift[i % 3]) : positions
  const { min, max } = boxOf(at)
  const step = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6) * 1e-6
  const places = new Places(state.count)
  const known = new Int32Array(state.count) // a place -> the point that lies there
  const placeOf = (list, i, key) => places[key](Math.round(list[i * 3] / step), Math.round(list[i * 3 + 1] / step), Math.round(list[i * 3 + 2] / step))
  for (let i = 0; i < state.count; i++) known[placeOf(state.points, i, 'of')] = i
  const from = new Uint32Array(positions.length / 3)
  for (let i = 0; i < from.length; i++) from[i] = known[Math.max(0, placeOf(at, i, 'find'))]
  // A triangle that weld leaves out, as two of its corners are one, is of no face. All others are of one after the other: a
  // face of four corners, as a frozen body has them, takes two.
  const faces = new Int32Array(index.length / 3)
  for (let t = 0, face = 0, left = state.sides[0] - 2; t < faces.length; t++) {
    const [a, b, c] = [from[index[t * 3]], from[index[t * 3 + 1]], from[index[t * 3 + 2]]]
    if (left === state.sides[face] - 2 && (a === b || b === c || a === c)) faces[t] = -1
    else {
      faces[t] = face
      if (--left === 0) left = state.sides[++face] - 2
    }
  }
  return { ...mesh, from, faces }
}

const longer = (list, size, empty = 0) => {
  const out = new list.constructor(size)
  if (empty) out.fill(empty, list.length)
  out.set(list)
  return out
}

export class Live {
  constructor(state, made) {
    const mesh = linked(made, state)
    this.state = state
    this.shift = made.shift ?? [0, 0, 0]
    this.count = mesh.positions.length / 3 // corners
    this.wide = { position: 3, normal: 3, uv: 2, color: 3 } // how many numbers each of them has in a list
    this.lists = { position: mesh.positions.slice(), normal: mesh.normals.slice(), uv: mesh.uvs.slice(), ...(mesh.colours ? { color: mesh.colours.slice() } : {}) }
    this.index = mesh.index.slice()
    this.used = this.index.length
    this.free = [] // where a triangle lay that is no more
    this.at = new Int32Array(state.corners.length).fill(-1) // the corner here that each corner of the surface has
    this.starts = new Int32Array(state.faces).fill(-1) // where the triangles of a face begin
    this.many = new Uint16Array(state.faces) // and how many they are
    this.runs = mesh.runs.map(({ start, count }) => ({ start, count }))
    this.runOf = null
    const { first, sides, corners } = state
    for (let t = 0; t < mesh.faces.length; t++) {
      const f = mesh.faces[t]
      if (f < 0) continue
      if (this.starts[f] < 0) this.starts[f] = t * 3
      this.many[f]++
      for (let i = t * 3; i < t * 3 + 3; i++) {
        const p = mesh.from[mesh.index[i]]
        for (let c = first[f], end = c + sides[f]; c < end; c++) if (corners[c] === p) this.at[c] = mesh.index[i]
      }
    }
    // Its places on a texture are not those that the body has: who is to say where a new corner lies is the mesh that it was.
    this.dress = made.worn ? new Dress(state, mesh, this.starts, this.many) : null
    if (this.runs.length > 1) this.sortRuns(mesh.faces)
    this.held = state.cut ? null : heldIn(state.of)
    this.plain = null
    this.now = 0
    this.seen = new Int32Array(state.faces) // of a face, when it was last asked where it looks,
    this.looks = new Float64Array(state.faces * 4) // and that: a unit vector, and twice its area
    this.turned = new Int32Array(state.faces) // when its triangles were last written
    this.moved = new Set() // pieces of the corners that are others now,
    this.fresh = new Set() // those whose places on a picture are,
    this.cut = new Set() // and pieces of the triangles
    this.larger = false
    this.strewn = false // whether there are triangles that do not lie in their run
    this.least = 0
    this.box = made.box ? { min: made.box.min.slice(), max: made.box.max.slice() } : boxOf(mesh.positions)
    this.mesh = made.mesh
    this.make()
  }

  // sortRuns says of each face, by what it came of, in which run of triangles it lies: those that are made of it go there too.
  sortRuns(faces) {
    const { state, runs } = this
    this.runOf = new Map()
    runs.forEach(({ start, count }, r) => {
      for (let t = start / 3; t < (start + count) / 3; t++) if (faces[t] >= 0) this.runOf.set(state.from[faces[t]], r)
    })
  }

  // places are where the points are drawn.
  get places() {
    return this.plain ?? this.state.points
  }

  // make gives it a geometry of its own, with all that it has now.
  make() {
    const form = new BufferGeometry()
    for (const [name, list] of Object.entries(this.lists)) form.setAttribute(name, new BufferAttribute(list, this.wide[name]))
    form.setIndex(new BufferAttribute(this.index, 1))
    Object.assign(form.userData, { mesh: this.mesh, live: this })
    if (this.runs.length > 1) this.runs.forEach(({ start, count }, r) => form.addGroup(start, count, r))
    else form.setDrawRange(0, this.used)
    this.form?.dispose()
    this.form = form
    for (const set of [this.moved, this.fresh, this.cut]) set.clear()
    this.larger = false
    this.bound()
  }

  // owns says whether a geometry is that of here, or was before it had no more room.
  owns = (form) => form.userData.live === this

  // masked has it say of each corner how much of the mask its point has: values has them by points, or is null for none.
  masked(values) {
    const from = this.points()
    this.marks = values ? Float32Array.from(values.subarray(0, this.state.count)) : new Float32Array(this.state.count)
    this.wide.mask = 1
    this.lists.mask = Float32Array.from({ length: this.lists.position.length / 3 }, (_, i) => (i < this.count ? this.marks[from[i]] : 0))
    this.from = from
    this.larger = true
  }

  // mask puts more of it about a place, or takes some away, fading out from six tenths of the radius on.
  mask([x, y, z], radius, less) {
    const { marks, from, lists, places: points } = this
    const near = radius * radius
    for (let i = 0; i < this.count; i++) {
      const p = from[i] * 3
      const far = (points[p] - x) ** 2 + (points[p + 1] - y) ** 2 + (points[p + 2] - z) ** 2
      if (far >= near) continue
      const by = fade((Math.sqrt(far) / radius - 0.6) / 0.4)
      const was = lists.mask[i]
      const now = less ? Math.max(0, was - by) : Math.max(was, by)
      if (now === was) continue
      lists.mask[i] = marks[from[i]] = now
      this.fresh.add(i >> PIECE)
    }
  }

  // takes has it have what else a geometry says of its corners: which bones move them, say.
  takes({ attributes }) {
    let more = false
    for (const [name, one] of Object.entries(attributes)) {
      if (this.lists[name] || one.count > this.count) continue
      this.wide[name] = one.itemSize
      this.lists[name] = longer(one.array, (this.lists.position.length / 3) * one.itemSize)
      more = true
    }
    if (more) this.larger = true
  }

  bound() {
    const { min, max } = this.box
    this.form.boundingBox = new Box3(new Vector3(...min), new Vector3(...max))
    this.form.boundingSphere = this.form.boundingBox.getBoundingSphere(new Sphere())
  }

  // crease is from which turn on an edge is one: as the body will say it once a brush has worked on it.
  get crease() {
    const { of, worked } = this.state
    const own = of.crease ?? CREASE
    return worked && own !== 0 ? Math.max(own, ROUND) : own
  }

  // soften is told that a brush begins: edges that turn less than what a brush leaves as one are smooth from then on, on all
  // of the body. It answers the points that this is about.
  soften() {
    const { state } = this
    if (state.worked) return []
    state.worked = true
    const own = new Int32Array(state.count).fill(-1)
    const out = new Set()
    for (let f = 0; f < state.faces; f++) {
      for (let c = state.first[f], end = c + state.sides[f]; c < end; c++) {
        const i = state.corners[c]
        if (own[i] < 0) own[i] = this.at[c]
        else if (own[i] !== this.at[c]) out.add(i)
      }
    }
    return [...out]
  }

  // ---- after a dab

  follow({ points, faces }) {
    const { state } = this
    if (this.at.length < state.corners.length) this.at = longer(this.at, state.corners.length, -1)
    if (this.starts.length < state.sides.length) {
      const size = state.sides.length
      this.starts = longer(this.starts, size, -1)
      for (const key of ['many', 'seen', 'turned']) this[key] = longer(this[key], size)
      this.looks = longer(this.looks, size * 4)
    }
    const now = ++this.now
    const around = []
    let list = points
    if (faces) {
      this.held = null // edges are told by the numbers of points, which may be others now
      const more = new Set(points)
      for (const f of faces) {
        this.drop(f)
        for (let c = state.first[f], end = c + state.sides[f]; c < end; c++) {
          this.at[c] = -1
          more.add(state.corners[c])
        }
      }
      list = [...more]
    }
    for (const i of list) {
      if (state.gone[i]) continue
      for (let c = state.head[i]; c >= 0; c = state.next[c]) {
        const f = state.owner[c]
        if (this.turned[f] === now) continue
        this.turned[f] = now
        around.push(f)
      }
    }
    this.least = Math.cos(Math.min(180, this.crease) * RAD) - 1e-9 // the cosine of the turn from which on an edge is one
    for (const i of list) if (!state.gone[i]) this.place(i)
    for (const f of around) this.write(f)
  }

  // look finds where a face looks now, once for each dab: at which place of `looks` that is.
  look(f) {
    const o = f * 4
    if (this.seen[f] === this.now) return o
    this.seen[f] = this.now
    const { state, looks } = this
    const [x, y, z] = state.areaOf(f, this.places)
    const size = Math.sqrt(x * x + y * y + z * z)
    const by = size > 0 ? 1 / size : 0
    looks[o] = x * by
    looks[o + 1] = y * by
    looks[o + 2] = z * by
    looks[o + 3] = size
    return o
  }

  // place puts the corners at a point where that is now. Those whose faces hang together smoothly there have one normal, and
  // are one corner where their places on a picture are the same too.
  place(i) {
    const { state, looks, held, shift, places: points, dress } = this
    const { corners, owner, next, head, first, sides } = state
    let many = 0
    for (let c = head[i]; c >= 0; c = next[c]) {
      const f = owner[c]
      const from = first[f]
      const end = from + sides[f]
      RING[many] = c
      GROUP[many] = many
      AFTER[many] = corners[c + 1 === end ? from : c + 1]
      BEFORE[many] = corners[c === from ? end - 1 : c - 1]
      LOOK[many] = this.look(f)
      many++
    }
    const { least } = this
    if (least < 1 - 1e-9) {
      for (let a = 0; a < many; a++) {
        const to = AFTER[a]
        for (let b = 0; b < many; b++) {
          if (a === b) continue
          // The other face at the edge from here to that point; one that is turned over goes along it the same way.
          if (BEFORE[b] !== to && (b < a || AFTER[b] !== to)) continue
          const p = LOOK[a]
          const q = LOOK[b]
          if (looks[p] * looks[q] + looks[p + 1] * looks[q + 1] + looks[p + 2] * looks[q + 2] < least || held?.(i, to) >= 0.5) continue
          const one = GROUP[a]
          const other = GROUP[b]
          if (one !== other) for (let n = 0; n < many; n++) if (GROUP[n] === other) GROUP[n] = one
        }
      }
    }
    const x = points[i * 3]
    const y = points[i * 3 + 1]
    const z = points[i * 3 + 2]
    for (let a = 0; a < many; a++) NORMAL[a * 3] = NORMAL[a * 3 + 1] = NORMAL[a * 3 + 2] = 0
    for (let a = 0; a < many; a++) {
      const p = AFTER[a] * 3
      const q = BEFORE[a] * 3
      const ux = points[p] - x
      const uy = points[p + 1] - y
      const uz = points[p + 2] - z
      const vx = points[q] - x
      const vy = points[q + 1] - y
      const vz = points[q + 2] - z
      const long = Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz))
      const o = LOOK[a]
      const wide = Math.acos(long > 0 ? Math.min(1, Math.max(-1, (ux * vx + uy * vy + uz * vz) / long)) : 0) * looks[o + 3]
      const g = GROUP[a] * 3
      NORMAL[g] += looks[o] * wide
      NORMAL[g + 1] += looks[o + 1] * wide
      NORMAL[g + 2] += looks[o + 2] * wide
    }
    let chosen = 0
    for (let a = 0; a < many; a++) {
      const c = RING[a]
      const own = this.at[c]
      const { uv } = this.lists
      let u = 0
      let v = 0
      if (state.uvs && !dress) {
        u = Math.fround(state.uvs[c * 2])
        v = Math.fround(state.uvs[c * 2 + 1])
      } else if (own >= 0) {
        u = uv[own * 2]
        v = uv[own * 2 + 1]
      } else if (dress) ({ u, v } = dress.lay(c, i))
      let found = -1
      let taken = false
      for (let n = 0; n < chosen; n++) {
        if (PICK[n] === own) taken = true
        if (GROUP[OF[n]] === GROUP[a] && Math.abs(uv[PICK[n] * 2] - u) < 1e-6 && Math.abs(uv[PICK[n] * 2 + 1] - v) < 1e-6) found = PICK[n]
      }
      if (found < 0) {
        found = own >= 0 && !taken ? this.laid(own, u, v) : this.corner(own >= 0 ? own : PICK[0], u, v, chosen > 0 || own >= 0)
        PICK[chosen] = found
        OF[chosen++] = a
      }
      this.at[c] = found
    }
    const { position, normal } = this.lists
    for (let n = 0; n < chosen; n++) {
      const k = PICK[n] * 3
      const g = GROUP[OF[n]] * 3
      const size = Math.sqrt(NORMAL[g] * NORMAL[g] + NORMAL[g + 1] * NORMAL[g + 1] + NORMAL[g + 2] * NORMAL[g + 2])
      const o = LOOK[OF[n]]
      const nx = size > 1e-12 ? NORMAL[g] / size : looks[o]
      const ny = size > 1e-12 ? NORMAL[g + 1] / size : looks[o + 1]
      const nz = size > 1e-12 ? NORMAL[g + 2] / size : looks[o + 2]
      position[k] = x + shift[0]
      position[k + 1] = y + shift[1]
      position[k + 2] = z + shift[2]
      normal[k] = nx
      normal[k + 1] = ny
      normal[k + 2] = nz
      this.moved.add(PICK[n] >> PIECE)
    }
    const { min, max } = this.box
    for (let k = 0; k < 3; k++) {
      const n = points[i * 3 + k] + shift[k]
      if (n < min[k]) min[k] = n
      if (n > max[k]) max[k] = n
    }
  }

  // laid has a corner lie at a place of a picture.
  laid(i, u, v) {
    const { uv } = this.lists
    if (uv[i * 2] !== u || uv[i * 2 + 1] !== v) {
      uv[i * 2] = u
      uv[i * 2 + 1] = v
      this.fresh.add(i >> PIECE)
    }
    return i
  }

  // corner adds one, like another where there is one.
  corner(like, u, v, known) {
    const i = this.count++
    if (this.count * 3 > this.lists.position.length) {
      const size = Math.ceil(this.count * ROOM)
      for (const [name, list] of Object.entries(this.lists)) this.lists[name] = longer(list, size * this.wide[name])
      this.larger = true
    }
    this.lists.uv[i * 2] = u
    this.lists.uv[i * 2 + 1] = v
    for (const [name, list] of Object.entries(this.lists)) {
      if (name === 'position' || name === 'normal' || name === 'uv') continue
      const wide = this.wide[name]
      for (let k = 0; k < wide; k++) list[i * wide + k] = known ? list[like * wide + k] : name === 'color' || !k ? 1 : 0
    }
    this.fresh.add(i >> PIECE)
    return i
  }

  // drop takes the triangles of a face away.
  drop(f) {
    const from = this.starts[f]
    if (from < 0) return
    for (let t = from; t < from + this.many[f] * 3; t += 3) {
      this.index[t] = this.index[t + 1] = this.index[t + 2] = 0
      this.free.push(t)
      this.cut.add(t >> PIECE)
    }
    this.starts[f] = -1
    this.many[f] = 0
    this.strewn = true
  }

  // write puts the triangles of a face where they are, cut as finish cuts them.
  write(f) {
    const { state } = this
    const n = state.sides[f]
    if (n < 3 || !(this.looks[this.look(f) + 3] >= 1e-14)) return
    const { corners, first } = state
    const points = this.places
    const o = first[f]
    let order = THREE
    if (n === 4) order = this.across(o) ? FIRST : SECOND
    else if (n > 4) order = triangles(points, Array.from(corners.subarray(o, o + n)))
    if (this.starts[f] < 0) this.room(f, n - 2)
    const at = this.starts[f]
    for (let i = 0; i < order.length; i++) {
      const to = this.at[o + order[i]]
      if (this.index[at + i] === to) continue
      this.index[at + i] = to
      this.cut.add((at + i) >> PIECE)
    }
  }

  // room finds a place for the triangles of a new face.
  room(f, many) {
    this.many[f] = many
    this.strewn = true
    if (many === 1 && this.free.length) return void (this.starts[f] = this.free.pop())
    if (this.used + many * 3 > this.index.length) {
      this.index = longer(this.index, Math.ceil((this.used + many * 3) / 3) * 3 * ROOM)
      this.larger = true
    }
    this.starts[f] = this.used
    this.used += many * 3
  }

  // across says whether a face of four corners is cut from its first to its third, as triangles (geo/body.js) has it.
  across(o) {
    const { corners } = this.state
    const p = this.places
    const [a, b, c, d] = [corners[o] * 3, corners[o + 1] * 3, corners[o + 2] * 3, corners[o + 3] * 3]
    // Where the face looks: the half of what its two ways across span.
    const [ex, ey, ez] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const [fx, fy, fz] = [p[d] - p[b], p[d + 1] - p[b + 1], p[d + 2] - p[b + 2]]
    const [ux, uy, uz] = [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx]
    const one = Math.min(turnAt(p, a, b, c, ux, uy, uz), turnAt(p, a, c, d, ux, uy, uz))
    const two = Math.min(turnAt(p, b, c, d, ux, uy, uz), turnAt(p, b, d, a, ux, uy, uz))
    if (one > 0 && two > 0) return Math.sqrt(ex * ex + ey * ey + ez * ez) <= Math.sqrt(fx * fx + fy * fy + fz * fz) * 1.0001
    return one >= two
  }

  // done ends a stroke of geo/brush.js, and answers what its finish does. That may make the mesh a little finer, puts both
  // sides of a mirror in line, and closes the gaps that work has left: it is looked at just before those close, as long as
  // points and faces have the numbers that they have here.
  done(stroke) {
    const { state } = this
    const changed = (state.changed = [])
    let was = null // the faces with the numbers that they have here, where they get others
    state.closing = () => {
      state.changed = null
      this.follow({ points: this.round(stroke.stirred), faces: changed.length ? [...new Set(changed)] : null })
      const { sides, first, faces, loose } = state
      if (loose) was = { sides, first, faces }
    }
    const done = finish(stroke)
    if (was) this.renumber(was.sides, was.first, was.faces)
    return done
  }

  // round gives points with all that share a face with one of them: those look another way too.
  round(list) {
    const { gone, head, next, owner, first, sides, corners } = this.state
    const out = new Set()
    for (const i of list) if (!gone[i]) for (let c = head[i]; c >= 0; c = next[c]) for (let d = first[owner[c]], end = d + sides[owner[c]]; d < end; d++) out.add(corners[d])
    return [...out]
  }

  // renumber has faces and corners go by the numbers that they have since the gaps closed.
  renumber(sides, first, faces) {
    const { state } = this
    const [at, starts, many] = [new Int32Array(state.corners.length), new Int32Array(state.faces), new Uint16Array(state.faces)]
    for (let f = 0, n = 0; f < faces; f++) {
      if (!sides[f]) continue
      starts[n] = this.starts[f]
      many[n] = this.many[f]
      for (let i = 0; i < sides[f]; i++) at[state.first[n] + i] = this.at[first[f] + i]
      n++
    }
    Object.assign(this, { at, starts, many, held: null, now: 0, seen: new Int32Array(state.faces), turned: new Int32Array(state.faces), looks: new Float64Array(state.faces * 4) })
  }

  // ---- to the card

  flush() {
    if (!this.moved.size && !this.fresh.size && !this.cut.size && !this.larger) return false
    if (this.runs.length > 1 && this.strewn) this.regather()
    const anew = this.larger
    if (anew) this.make()
    else {
      const { attributes } = this.form
      hand(attributes.position, this.moved, 3)
      hand(attributes.normal, this.moved, 3)
      hand(attributes.uv, this.fresh, 2)
      for (const [name, wide] of Object.entries(this.wide)) if (name !== 'uv' && name !== 'position' && name !== 'normal' && attributes[name]) hand(attributes[name], this.fresh, wide)
      hand(this.form.index, this.cut, 1)
      if (this.runs.length < 2) this.form.setDrawRange(0, this.used)
      for (const set of [this.moved, this.fresh, this.cut]) set.clear()
      this.bound()
    }
    return anew
  }

  // regather sorts all triangles by their runs again: each run is one material, and new faces came at the end.
  regather() {
    const { state, runOf, runs } = this
    const lists = runs.map(() => [])
    for (let f = 0; f < state.faces; f++) if (this.starts[f] >= 0) lists[runOf.get(state.from[f]) ?? 0].push(f)
    const out = new Uint32Array(Math.max(this.index.length, this.used))
    let to = 0
    lists.forEach((list, r) => {
      runs[r] = { start: to, count: 0 }
      for (const f of list) {
        const from = this.starts[f]
        this.starts[f] = to
        for (let i = from; i < from + this.many[f] * 3; i++) out[to++] = this.index[i]
      }
      runs[r].count = to - runs[r].start
    })
    this.index = out
    this.used = to
    this.free = []
    this.larger = true
    this.strewn = false
  }

  // points says of which point of the surface each corner is.
  points() {
    const { state, at } = this
    const out = new Int32Array(this.count)
    for (let f = 0; f < state.faces; f++) for (let c = state.first[f], end = c + state.sides[f]; c < end; c++) if (at[c] >= 0) out[at[c]] = state.corners[c]
    return out
  }

  dispose() {
    this.form.dispose()
    this.dress?.off()
  }
}

// What one point has at the most is some dozens; one with more is not whole.
const RING = new Int32Array(4096)
const AFTER = new Int32Array(4096)
const BEFORE = new Int32Array(4096)
const LOOK = new Int32Array(4096)
const GROUP = new Int32Array(4096)
const PICK = new Int32Array(4096)
const OF = new Int32Array(4096)
const NORMAL = new Float64Array(4096 * 3)
const THREE = [0, 1, 2]
const FIRST = [0, 1, 2, 0, 2, 3]
const SECOND = [1, 2, 3, 1, 3, 0]

// hand has the card take some pieces of a list anew.
function hand(attribute, pieces, wide) {
  if (!pieces.size) return
  const list = [...pieces].sort((a, b) => a - b)
  const size = 1 << PIECE
  let from = list[0]
  let last = from
  const add = () => attribute.addUpdateRange(from * size * wide, Math.min((last + 1 - from) * size * wide, attribute.array.length - from * size * wide))
  for (const one of list.slice(1)) {
    if (one > last + 2) {
      add()
      from = one
    }
    last = one
  }
  add()
  attribute.needsUpdate = true
}
