// mend.js: takes out of a mesh of quads what the grid could not settle: a triangle goes from face to face until it meets another
// one and both become a quad, a point with two faces goes, and so does a face that has points with three edges across from one
// another where that leaves more points with four. The mesh stays closed, and no line is crossed.

const FAR = 24 // faces that a triangle goes at most

// mended does so with { points, faces, lines }, and gives the like.
export function mended({ points, faces, lines }) {
  const work = new Mending(points, faces, lines)
  for (let round = 0; round < 6; round++) {
    let many = work.pairs()
    many += work.walks()
    many += work.twos()
    many += work.flats()
    if (!many) break
  }
  return work.done()
}

// withoutTwos takes out points that only two faces have: two halves that came together in a mirror may leave such on their middle,
// where each has one face at the point. free are the numbers of the lines that do not hold them.
export function withoutTwos(mesh, free) {
  const work = new Mending(mesh.points, mesh.faces, mesh.lines, free)
  let many = 0
  for (let now = work.twos(); now; now = work.twos()) many += now
  return many ? work.done() : mesh
}

// withoutChords gets one half ready to come together with its mirror on the line `middle`: an edge from one point of the middle to
// another that is not on the middle itself, as across a very thin part, would be its own mirror, and have four faces.
export function withoutChords(mesh, middle) {
  const work = new Mending(mesh.points, mesh.faces, mesh.lines, [], mesh.faces.length)
  return work.chords(middle) ? work.done() : mesh
}

class Mending {
  // room is for how many points more there is place.
  constructor(points, faces, lines, free = [], room = 0) {
    this.points = room ? points.slice() : points
    this.faces = faces.map((face) => face.slice())
    this.beside = new Map() // a * count + b -> the face that goes from a to b
    this.count = points.length / 3 + room
    this.edges = new Int32Array(this.count) // how many edges a point has
    this.lines = new Map(lines.map(([a, b, which]) => [this.keyOf(a, b), which]))
    this.lined = new Set(lines.flatMap(([a, b, which]) => (free.includes(which) ? [] : [a, b])))
    this.faces.forEach((face, f) => this.put(f, face))
    this.rim = new Set()
    for (const key of this.beside.keys()) if (!this.beside.has(this.over(key))) this.rim.add(Math.floor(key / this.count)).add(key % this.count)
  }

  keyOf = (a, b) => Math.min(a, b) * this.count + Math.max(a, b)
  over = (key) => (key % this.count) * this.count + Math.floor(key / this.count)
  at = (a, b) => this.beside.get(a * this.count + b)
  isEdge = (a, b) => this.at(a, b) !== undefined || this.at(b, a) !== undefined
  // off is how far a point is from having four edges: at a rim three do.
  off = (i, by = 0) => Math.abs(this.edges[i] + by - (this.rim.has(i) ? 3 : 4))

  put(f, face) {
    this.faces[f] = face
    face.forEach((a, k) => {
      const b = face[(k + 1) % face.length]
      if (!this.isEdge(a, b)) {
        this.edges[a]++
        this.edges[b]++
      }
      this.beside.set(a * this.count + b, f)
    })
  }

  take(f) {
    const face = this.faces[f]
    face.forEach((a, k) => {
      const b = face[(k + 1) % face.length]
      this.beside.delete(a * this.count + b)
      if (!this.isEdge(a, b)) {
        this.edges[a]--
        this.edges[b]--
      }
    })
    this.faces[f] = null
    return face
  }

  *triangles() {
    for (let f = 0; f < this.faces.length; f++) if (this.faces[f]?.length === 3) yield f
  }

  // joined is the outline of two faces without the edge from a to b that they share: it begins after b in the first.
  joined(f, g, a, b) {
    const [one, two] = [this.faces[f], this.faces[g]]
    const from = (face, i) => [...face.slice(face.indexOf(i)), ...face.slice(0, face.indexOf(i))]
    return [...from(one, b).slice(0, -1), ...from(two, a).slice(0, -1)]
  }

  // ---- two triangles side by side

  pairs() {
    let many = 0
    for (const f of this.triangles()) {
      let best = null
      this.faces[f].forEach((a, k, face) => {
        const b = face[(k + 1) % 3]
        const g = this.at(b, a)
        if (g === undefined || this.faces[g].length !== 3 || this.lines.has(this.keyOf(a, b))) return
        const four = this.joined(f, g, a, b)
        if (new Set(four).size !== 4) return
        const much = this.square(four)
        if (!best || much > best.much) best = { g, four, much }
      })
      if (!best) continue
      this.take(f)
      this.take(best.g)
      this.put(f, best.four)
      many++
    }
    return many
  }

  // square is how good a face with four corners is: 1 for one whose corners are all right ones, less than nothing for one with a dent.
  square(face) {
    const p = this.points
    const way = (i, j) => [0, 1, 2].map((k) => p[face[j] * 3 + k] - p[face[i] * 3 + k])
    const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const up = cross(way(0, 2), way(1, 3))
    const size = Math.hypot(...up) || 1
    let least = 1
    for (let i = 0; i < 4; i++) {
      const [u, v] = [way(i, (i + 1) % 4), way(i, (i + 3) % 4)]
      const c = cross(u, v)
      least = Math.min(least, (c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) / (size * Math.hypot(...u) * Math.hypot(...v) || 1))
    }
    return least
  }

  // ---- a triangle that goes

  walks() {
    let many = 0
    for (const first of this.triangles()) {
      const way = this.wayFrom(first)
      if (!way) continue
      let f = first
      let done = true
      for (let k = 0; k + 1 < way.length && done; k++) {
        const [a, b] = way[k]
        const g = this.at(b, a)
        if (g === undefined || this.faces[g].length === 3) break
        done = this.moved(f, g, a, b, way[k + 1])
        f = done ? this.at(...way[k + 1]) : f
      }
      many += this.pairs()
    }
    return many
  }

  // wayFrom is the shortest way from a triangle to the next one: the edges that it goes over, as the face before each has them.
  wayFrom(first) {
    const came = new Map([[first, null]])
    let ring = [first]
    for (let far = 0; far < FAR && ring.length; far++) {
      const out = []
      for (const f of ring) {
        const face = this.faces[f]
        for (let k = 0; k < face.length; k++) {
          const [a, b] = [face[k], face[(k + 1) % face.length]]
          const g = this.at(b, a)
          if (g === undefined || came.has(g) || this.lines.has(this.keyOf(a, b))) continue
          came.set(g, [f, a, b])
          if (this.faces[g].length === 3) {
            const way = []
            for (let one = g; came.get(one); one = came.get(one)[0]) way.unshift(came.get(one).slice(1))
            return way
          }
          out.push(g)
        }
      }
      ring = out
    }
    return null
  }

  // moved has a triangle and the quad beside it be a quad and a triangle again, so that the triangle has the edge `to` of the quad.
  moved(f, g, a, b, [c, d]) {
    const five = this.joined(f, g, a, b)
    if (new Set(five).size !== 5) return false
    let best = null
    for (let k = 0; k < 5; k++) {
      const three = [0, 1, 2].map((n) => five[(k + n) % 5])
      if (![0, 1].some((n) => three[n] === c && three[n + 1] === d)) continue
      const [i, , j] = three
      // The new edge must not be there already.
      if (this.isEdge(i, j)) continue
      const four = [2, 3, 4, 5].map((n) => five[(k + n) % 5])
      const by = (p) => (p === a || p === b ? -1 : 0) + (p === i || p === j ? 1 : 0)
      const much = five.reduce((sum, p) => sum + this.off(p, by(p)), 0) - this.square(four)
      if (!best || much < best.much) best = { three, four, much }
    }
    if (!best) return false
    this.take(f)
    this.take(g)
    this.put(f, best.three)
    this.put(g, best.four)
    return true
  }

  // ---- points that need not be

  facesAt(i) {
    const out = []
    const first = this.faces.findIndex((face) => face?.includes(i))
    for (let f = first; f !== undefined && f >= 0 && !out.includes(f); ) {
      out.push(f)
      const face = this.faces[f]
      f = this.at(i, face[(face.indexOf(i) + face.length - 1) % face.length])
    }
    return out
  }

  // twos takes points out that only two faces have, and that lie on no line: the two are one face then.
  twos() {
    let many = 0
    for (let i = 0; i < this.count; i++) {
      if (this.edges[i] !== 2 || this.rim.has(i) || this.lined.has(i)) continue
      const [f, g] = this.facesAt(i)
      if (g === undefined || this.faces[f].length !== 4 || this.faces[g].length !== 4) continue
      const [one, two] = [this.faces[f], this.faces[g]]
      const turned = (face) => [1, 2, 3].map((k) => face[(face.indexOf(i) + k) % 4])
      const [[a, x, b], [, y]] = [turned(one), turned(two)]
      if (x === y || new Set([a, x, b, y]).size !== 4) continue
      this.take(f)
      this.take(g)
      this.put(f, [a, x, b, y])
      many++
    }
    return many
  }

  // flats draws two points across a face together where more points have four edges by it.
  flats() {
    let many = 0
    for (let f = 0; f < this.faces.length; f++) {
      const face = this.faces[f]
      if (face?.length !== 4) continue
      for (const k of [0, 1]) {
        const [a, b, c, d] = [0, 1, 2, 3].map((n) => face[(k + n) % 4])
        if (this.edges[a] !== 3 || this.edges[c] !== 3 || [a, b, c, d].some((i) => this.rim.has(i)) || [a, c].some((i) => this.lined.has(i))) continue
        const now = [a, b, c, d].reduce((sum, i) => sum + this.off(i), 0)
        const then = Math.abs(this.edges[a] + this.edges[c] - 2 - 4) + this.off(b, -1) + this.off(d, -1)
        if (then >= now || this.edges[b] < 4 || this.edges[d] < 4) continue
        // What c has beside it but b and d must be no neighbour of a.
        const around = this.facesAt(c)
        const next = new Set(around.flatMap((g) => this.faces[g]).filter((i) => this.isEdge(i, c) && i !== b && i !== d))
        if ([...next].some((i) => i === a || this.isEdge(i, a))) continue
        if (around.some((g) => g !== f && this.faces[g].includes(a))) continue
        this.take(f)
        for (const g of around) if (g !== f) this.put(g, this.take(g).map((i) => (i === c ? a : i)))
        for (let n = 0; n < 3; n++) this.points[a * 3 + n] = (this.points[a * 3 + n] + this.points[c * 3 + n]) / 2
        many++
        break
      }
    }
    return many
  }

  // ---- edges across a half

  chords(middle) {
    const on = new Set()
    for (const [key, which] of this.lines) if (which === middle) on.add(Math.floor(key / this.count)).add(key % this.count)
    let many = 0
    for (const key of [...this.beside.keys()]) {
      const [a, b] = [Math.floor(key / this.count), key % this.count]
      if (!on.has(a) || !on.has(b) || this.at(a, b) === undefined || this.lines.get(this.keyOf(a, b)) === middle || (a > b && this.at(b, a) !== undefined)) continue
      const m = this.points.push(...[0, 1, 2].map((k) => (this.points[a * 3 + k] + this.points[b * 3 + k]) / 2)) / 3 - 1
      const [f, g] = [this.at(a, b), this.at(b, a)]
      const isFree = g !== undefined && !this.lines.has(this.keyOf(a, b)) && this.faces[f].length === 4 && this.faces[g].length === 4
      const six = isFree ? this.joined(f, g, a, b) : []
      if (new Set(six).size === 6) this.threeAt(f, g, six, m)
      else this.cutAt(a, b, m)
      many++
    }
    return many
  }

  // threeAt has two faces be three that meet in a new point: it goes to every other corner of what is round them.
  threeAt(f, g, six, m) {
    const much = (first) => six.reduce((sum, i, k) => sum + this.off(i, (k % 2 === first ? 1 : 0) - (k % 3 === 0 ? 1 : 0)), 0)
    const first = much(0) <= much(1) ? 0 : 1
    this.take(f)
    this.take(g)
    const faces = [0, 2, 4].map((k) => [six[(first + k) % 6], six[(first + k + 1) % 6], six[(first + k + 2) % 6], m])
    this.put(f, faces[0])
    this.put(g, faces[1])
    this.put(this.faces.length, faces[2])
  }

  // cutAt puts a point on an edge: each face there becomes two.
  cutAt(a, b, m) {
    for (const [from, to] of [[a, b], [b, a]]) {
      const f = this.at(from, to)
      if (f === undefined) continue
      const face = this.take(f)
      const at = face.indexOf(to)
      const rest = Array.from({ length: face.length }, (_, k) => face[(at + k) % face.length]) // from `to` round to `from`
      this.put(f, [m, to, rest[1]])
      this.put(this.faces.length, [m, ...rest.slice(1)])
    }
    const which = this.lines.get(this.keyOf(a, b))
    if (which === undefined) return
    this.lines.delete(this.keyOf(a, b))
    this.lines.set(this.keyOf(a, m), which).set(this.keyOf(m, b), which)
  }

  // done is the mesh without the points that are in no face any more.
  done() {
    const faces = this.faces.filter(Boolean)
    const to = new Int32Array(this.count).fill(-1)
    const points = []
    const at = (i) => {
      if (to[i] < 0) {
        to[i] = points.length / 3
        points.push(this.points[i * 3], this.points[i * 3 + 1], this.points[i * 3 + 2])
      }
      return to[i]
    }
    const out = faces.map((face) => face.map(at))
    const lines = [...this.lines].map(([key, which]) => [Math.floor(key / this.count), key % this.count, which]).filter(([a, b]) => this.isEdge(a, b)).map(([a, b, which]) => [at(a), at(b), which])
    return { points, faces: out, lines }
  }
}
