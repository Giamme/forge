// shown.js: a surface under a brush, as triangles that can be drawn, and that follow it from one dab to the next without
// being made anew: 200 000 faces take some 20 ms to make, and a dab changes a few hundred. While a stroke goes on it is drawn
// smooth all over and with one look; sharp edges, uvs and materials are for the mesh that is made of the body afterwards.
//
//   const shown = new Shown(state)            { positions, normals, index }: the last with three points a triangle; some
//                                             at its end or between may be empty (three times the same point)
//   shown.follow(dab(live, place))            writes what has changed: { points, corners, larger }: which numbers of positions
//                                             and normals, and which of index, are other ones now, as spans [first, how many].
//                                             larger says that the arrays themselves are other ones, as they had no more room
//   shown.renew()                             after finish(), cancel() and stroke(): all of it anew
const ROOM = 1.5 // how much more there is room for than there is now
const GAP = 192 // numbers between two that have changed that are written along

export class Shown {
  constructor(state) {
    this.state = state
    this.renew()
  }

  renew() {
    const { state } = this
    this.positions = new Float32Array(Math.ceil(state.count * ROOM) * 3)
    this.normals = new Float32Array(this.positions.length)
    this.starts = new Int32Array(Math.ceil(state.faces * ROOM)).fill(-1) // face -> where its triangles are in index
    this.many = new Int32Array(this.starts.length) // and how many
    this.used = 0
    let triangles = 0
    for (let f = 0; f < state.faces; f++) triangles += Math.max(0, state.sides[f] - 2)
    this.index = new Uint32Array(Math.ceil(triangles * ROOM) * 3)
    this.free = [] // places of one triangle that no face has any more
    for (let i = 0; i < state.count; i++) this.place(i)
    for (let f = 0; f < state.faces; f++) this.face(f)
  }

  follow({ points, faces }) {
    const { state } = this
    let larger = false
    const longer = (key, size, empty = 0) => {
      if (this[key].length >= size) return
      const out = new this[key].constructor(Math.ceil(size * ROOM)).fill(empty)
      out.set(this[key])
      this[key] = out
      larger = true
    }
    longer('positions', state.count * 3)
    longer('normals', state.count * 3)
    for (const i of points) this.place(i)
    if (!faces) return { points: spans(points.map((i) => i * 3)), corners: [], larger }
    longer('starts', state.faces, -1)
    longer('many', state.faces)
    const touched = []
    for (const f of faces) this.drop(f, touched)
    let needs = this.used
    for (const f of faces) needs += Math.max(0, state.sides[f] - 2) * 3
    longer('index', needs)
    for (const f of faces) this.face(f, touched)
    return { points: spans(points.map((i) => i * 3)), corners: spans(touched), larger }
  }

  place(i) {
    const { points, normals } = this.state
    for (let k = i * 3; k < i * 3 + 3; k++) {
      this.positions[k] = points[k]
      this.normals[k] = normals[k]
    }
  }

  drop(f, touched) {
    const from = this.starts[f]
    if (from < 0) return
    for (let t = 0; t < this.many[f]; t++) {
      this.index.fill(0, from + t * 3, from + t * 3 + 3)
      this.free.push(from + t * 3)
      touched.push(from + t * 3)
    }
    this.starts[f] = -1
  }

  face(f, touched) {
    const { corners, first, sides } = this.state
    const many = sides[f] - 2
    if (many < 1) return
    let at = this.used
    if (many === 1 && this.free.length) at = this.free.pop()
    else this.used += many * 3
    this.starts[f] = at
    this.many[f] = many
    for (let t = 0; t < many; t++, at += 3) {
      this.index[at] = corners[first[f]]
      this.index[at + 1] = corners[first[f] + t + 1]
      this.index[at + 2] = corners[first[f] + t + 2]
      touched?.push(at)
    }
  }
}

// spans are the numbers, three from each of these on, in as few pieces as is worth it.
function spans(from) {
  const list = Float64Array.from(from).sort()
  const out = []
  for (const at of list) {
    const last = out.at(-1)
    if (last && at <= last[0] + last[1] + GAP) last[1] = Math.max(last[1], at + 3 - last[0])
    else out.push([at, 3])
  }
  return out
}
