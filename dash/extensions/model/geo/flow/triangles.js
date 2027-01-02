// triangles.js: a surface of triangles in flat arrays that can be cut, drawn together and turned while it always hangs
// together as it did: what a light mesh is worked out on (flow.js). An edge is told by its number, 3 * triangle + corner:
// it goes from that corner to the next one, and across[e] is the same edge as the triangle beside it has it, or -1 at a rim.
//
//   points, count      its points, three numbers each
//   corners, faces     three points a triangle, counter-clockwise seen from outside; a triangle that is gone has -1
//   across             the same edge from the other side
//   at                 an edge that begins at each point, at a rim the first of all; -1 for a point that is gone
//   line               which line an edge is a part of, 0 for none
//   on                 two numbers a corner, where somebody lays a grid over it (grid.js), or null
//   turn, shift        how those of the triangle beside an edge follow from its own: quarter turns and two whole numbers

const MORE = 1.7 // times as much room when there is none left

export const next = (e) => (e % 3 === 2 ? e - 2 : e + 1)
export const back = (e) => (e % 3 === 0 ? e + 2 : e - 1)
export const faceOf = (e) => (e / 3) | 0

const longer = (list, size, fill = 0) => {
  const out = new list.constructor(size)
  out.set(list)
  if (fill) out.fill(fill, list.length)
  return out
}

export class Triangles {
  // points are three numbers each, index three points a triangle. Where a point belongs to two parts that only meet there it
  // becomes two. broken is how many edges have more than two triangles, or two that go the same way: those hang together no more.
  // where is the first of them, { a, b, faces }, best one with more than two.
  constructor(points, index) {
    this.points = Float64Array.from(points)
    this.count = points.length / 3
    this.corners = Int32Array.from(index)
    this.faces = index.length / 3
    this.across = new Int32Array(index.length).fill(-1)
    this.line = new Int32Array(index.length)
    this.at = new Int32Array(this.count).fill(-1)
    this.on = this.turn = this.shift = null
    this.round = new Int32Array(64)
    this.stamp = new Int32Array(this.count)
    this.now = 0
    this.broken = 0
    this.where = null
    this.join()
    this.part()
  }

  join() {
    const { corners, across, count } = this
    const start = new Int32Array(count + 1)
    for (const i of corners) start[i + 1]++
    for (let i = 0; i < count; i++) start[i + 1] += start[i]
    const fill = start.slice()
    const edges = new Int32Array(corners.length)
    for (let e = 0; e < corners.length; e++) edges[fill[corners[e]]++] = e
    for (let e = 0; e < corners.length; e++) {
      const [a, b] = [corners[e], corners[next(e)]]
      let [other, many] = [-1, 0]
      for (let k = start[b]; k < start[b + 1]; k++) if (corners[next(edges[k])] === a) (other = edges[k]), many++
      let same = 0
      for (let k = start[a]; k < start[a + 1]; k++) if (corners[next(edges[k])] === b) same++
      if (many > 1 || same > 1) {
        this.broken++
        const faces = many + same
        if (!this.where || (faces > 2 && this.where.faces === 2)) this.where = { a, b, faces }
      } else across[e] = other
    }
    // An edge that is broken from one side is so from the other.
    for (let e = 0; e < corners.length; e++) if (across[e] >= 0 && across[across[e]] !== e) across[e] = -1
  }

  // part finds an edge for each point, and has every fan of triangles that only meets others in its point have its own.
  part() {
    const { corners, at } = this
    const seen = new Uint8Array(corners.length)
    for (let e = 0; e < corners.length; e++) {
      if (seen[e]) continue
      let i = corners[e]
      if (at[i] >= 0) i = this.addPoint(this.points[i * 3], this.points[i * 3 + 1], this.points[i * 3 + 2])
      this.at[i] = this.first(e)
      for (let k = 0, many = this.spokes(i); k < many; k++) {
        seen[this.round[k]] = 1
        corners[this.round[k]] = i
      }
    }
  }

  // first goes back from an edge round its beginning, to the one at the rim where there is one.
  first(e) {
    let one = e
    while (this.across[one] >= 0) {
      one = next(this.across[one])
      if (one === e) break
    }
    return one
  }

  // spokes puts the edges that begin at a point into `round`, one after the other counter-clockwise, and says how many they
  // are. At a rim one more edge ends there: back() of the last.
  spokes(i) {
    let many = 0
    const from = this.at[i]
    if (from < 0) return 0
    for (let e = from; ; ) {
      if (many === this.round.length) this.round = longer(this.round, many * 2)
      this.round[many++] = e
      e = this.across[back(e)]
      if (e < 0 || e === from) return many
    }
  }

  isRim(i) {
    return this.at[i] >= 0 && this.across[this.at[i]] < 0
  }

  far(a, b) {
    const { points: p } = this
    return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2])
  }

  long(e) {
    return this.far(this.corners[e], this.corners[next(e)])
  }

  // area writes where a triangle looks into `out`, as long as twice its area, and gives that length.
  area(f, out) {
    const { points: p, corners } = this
    const [a, b, c] = [corners[f * 3] * 3, corners[f * 3 + 1] * 3, corners[f * 3 + 2] * 3]
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    out[0] = uy * vz - uz * vy
    out[1] = uz * vx - ux * vz
    out[2] = ux * vy - uy * vx
    return Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2])
  }

  // ---- room

  addPoint(x, y, z) {
    if (this.count === this.at.length) {
      const size = Math.ceil(this.count * MORE) + 16
      this.points = longer(this.points, size * 3)
      this.at = longer(this.at, size, -1)
      this.grown?.(size)
    }
    const i = this.count++
    this.points[i * 3] = x
    this.points[i * 3 + 1] = y
    this.points[i * 3 + 2] = z
    this.at[i] = -1
    return i
  }

  addFace() {
    if (this.faces * 3 === this.corners.length) {
      const size = (Math.ceil(this.faces * MORE) + 16) * 3
      this.corners = longer(this.corners, size, -1)
      this.across = longer(this.across, size, -1)
      this.line = longer(this.line, size)
      if (this.on) {
        this.on = longer(this.on, size * 2)
        this.turn = longer(this.turn, size)
        this.shift = longer(this.shift, size * 2)
      }
    }
    return this.faces++
  }

  // tie has two edges be one from both sides; b may be -1.
  tie(a, b) {
    this.across[a] = b
    if (b >= 0) this.across[b] = a
  }

  // copy has an edge say what another one says: its line, and how the grid goes on over it.
  copy(from, to) {
    this.line[to] = this.line[from]
    if (!this.on) return
    this.turn[to] = this.turn[from]
    this.shift[to * 2] = this.shift[from * 2]
    this.shift[to * 2 + 1] = this.shift[from * 2 + 1]
  }

  plain(e) {
    this.line[e] = 0
    if (this.on) this.turn[e] = this.shift[e * 2] = this.shift[e * 2 + 1] = 0
  }

  // ---- what is done to it

  // split cuts an edge in two, a part t of the way from where it begins, and gives the new point. The triangles on both sides
  // become two each: e goes from its beginning to the new point afterwards.
  split(e, t = 0.5) {
    const { points: p, corners } = this
    const other = this.across[e]
    const [a, b] = [corners[e] * 3, corners[next(e)] * 3]
    const m = this.addPoint(p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t)
    const beyond = this.halve(e, m, t)
    this.at[m] = beyond
    if (other >= 0) {
      const rest = this.halve(other, m, 1 - t)
      // e: a to m, beyond: m to b; other: b to m, rest: m to a.
      this.tie(e, rest)
      this.tie(beyond, other)
    }
    this.at[m] = this.first(beyond)
    return m
  }

  // halve cuts the triangle of an edge from the new point on it to the corner across: its half keeps the first part of the
  // edge, and the edge from the new point on is given.
  halve(e, m, t) {
    const f = this.addFace()
    const { corners, on } = this
    const [n, l] = [next(e), back(e)]
    const [e2, n2, l2] = [f * 3, f * 3 + 1, f * 3 + 2]
    const [b, c] = [corners[n], corners[l]]
    corners[e2] = m
    corners[n2] = b
    corners[l2] = c
    corners[n] = m
    this.copy(e, e2)
    this.across[e2] = -1
    this.copy(n, n2)
    this.tie(n2, this.across[n])
    this.plain(n)
    this.plain(l2)
    this.tie(n, l2)
    if (on) {
      const at = this.on
      for (let k = 0; k < 2; k++) {
        const middle = at[e * 2 + k] + (at[n * 2 + k] - at[e * 2 + k]) * t
        at[n2 * 2 + k] = at[n * 2 + k]
        at[l2 * 2 + k] = at[l * 2 + k]
        at[e2 * 2 + k] = at[n * 2 + k] = middle
      }
    }
    if (this.at[b] === n) this.at[b] = n2
    // The corner across has one spoke more; the one at the rim is still the first.
    return e2
  }

  // canDraw says whether an edge may become a point without the surface growing together with itself, or falling apart.
  canDraw(e) {
    const { corners, across } = this
    const [a, b] = [corners[e], corners[next(e)]]
    const other = across[e]
    if (other >= 0 && this.isRim(a) && this.isRim(b)) return false
    const c = corners[back(e)]
    const d = other >= 0 ? corners[back(other)] : -1
    if (c === d) return false
    // A triangle that has no other beside it but this one would be left as a sheet of nothing.
    if (across[next(e)] < 0 && across[back(e)] < 0) return false
    if (other >= 0 && across[next(other)] < 0 && across[back(other)] < 0) return false
    // What both have beside them is just what lies across from the edge.
    if (this.stamp.length < this.at.length) this.stamp = longer(this.stamp, this.at.length)
    const mark = ++this.now
    const { stamp } = this
    const all = this.mark(b, mark)
    let many = 0
    let clear = true
    const look = (i) => {
      many++
      if (stamp[i] === mark && i !== c && i !== d) clear = false
    }
    const last = this.each(a, look)
    if (last >= 0) look(last)
    // Of a body of four points nothing would be left.
    return clear && !(other >= 0 && many === 3 && all === 3 && last < 0 && !this.isRim(b))
  }

  // mark stamps the points beside another, and says how many they are.
  mark(i, mark) {
    let many = 0
    const put = (j) => {
      this.stamp[j] = mark
      many++
    }
    const last = this.each(i, put)
    if (last >= 0) put(last)
    return many
  }

  // each calls look for each point beside another but the last one at a rim, which it gives; -1 where there is no rim.
  each(i, look) {
    const { corners, across } = this
    const from = this.at[i]
    for (let e = from; ; ) {
      look(corners[next(e)])
      const l = back(e)
      if (across[l] < 0) return corners[l]
      e = across[l]
      if (e === from) return -1
    }
  }

  // beside are the points that an edge goes to from another, counter-clockwise.
  beside(i) {
    const out = []
    const last = this.each(i, (j) => out.push(j))
    return last < 0 ? out : [...out, last]
  }

  // draw has the two ends of an edge become one: the one where it ends stays where it is, or with `begin` the one where it
  // begins. Ask canDraw first.
  draw(e, begin = false) {
    const { corners, across } = this
    const [a, b] = begin ? [corners[next(e)], corners[e]] : [corners[e], corners[next(e)]]
    const other = across[e]
    for (let k = 0, many = this.spokes(a); k < many; k++) corners[this.round[k]] = b
    const start = this.close(e, b)
    const rest = other >= 0 ? this.close(other, b) : -1
    this.at[a] = -1
    this.at[b] = this.first(start >= 0 ? start : rest)
  }

  // close takes the triangle of an edge that has no length any more away: the two others of its edges become one. It gives an
  // edge that begins at i.
  close(e, i) {
    const { across, corners, line } = this
    const [n, l] = [next(e), back(e)]
    const [one, two] = [across[n], across[l]]
    const c = corners[l]
    const kept = Math.max(line[n], line[l])
    if (this.on && one >= 0 && two >= 0) this.pass(n, l, one, two)
    if (one >= 0) this.tie(one, two)
    else if (two >= 0) across[two] = -1
    for (const edge of [one, two]) if (edge >= 0) line[edge] = kept
    const f = faceOf(e) * 3
    corners[f] = corners[f + 1] = corners[f + 2] = -1
    across[f] = across[f + 1] = across[f + 2] = -1
    // n went from i to c, and l from c to i.
    const from = [one, two].filter((edge) => edge >= 0).flatMap((edge) => [edge, next(edge)])
    this.at[c] = this.first(from.find((edge) => corners[edge] === c))
    return from.find((edge) => corners[edge] === i) ?? -1
  }

  // pass has the grid go on from the one neighbour of a triangle that goes to the other: over `one` into it and over l out of it.
  pass(n, l, one, two) {
    const put = (edge, by, go) => {
      const { turn, shift } = this
      const [t, x, y] = [turn[by], shift[by * 2], shift[by * 2 + 1]]
      const [u, v] = turned(t, shift[edge * 2], shift[edge * 2 + 1])
      go((turn[edge] + t) & 3, u + x, v + y)
    }
    let first
    put(one, l, (...said) => (first = said))
    let second
    put(two, n, (...said) => (second = said))
    for (const [edge, [t, x, y]] of [[one, first], [two, second]]) {
      this.turn[edge] = t
      this.shift[edge * 2] = x
      this.shift[edge * 2 + 1] = y
    }
  }

  // canFlip says whether the two triangles at an edge can be cut the other way.
  canFlip(e) {
    const other = this.across[e]
    if (other < 0 || this.line[e]) return false
    const [c, d] = [this.corners[back(e)], this.corners[back(other)]]
    return c !== d && !this.beside(c).includes(d)
  }

  // flip has the edge between two triangles go from the one corner across from it to the other.
  flip(e) {
    const { corners, across } = this
    const other = across[e]
    const [n, l, n2, l2] = [next(e), back(e), next(other), back(other)]
    const [a, b, c, d] = [corners[e], corners[n], corners[l], corners[l2]]
    // e: a b c, other: b a d. They become d b c and c a d, with e from d to b.
    const [bc, ca, ad, db] = [across[n], across[l], across[n2], across[l2]]
    const lines = [n, l, n2, l2].map((edge) => this.line[edge])
    corners[e] = c
    corners[n] = d
    corners[l] = b
    corners[other] = d
    corners[n2] = c
    corners[l2] = a
    // e: c to d, n: d to b, l: b to c; other: d to c, n2: c to a, l2: a to d.
    this.tie(n, db)
    this.tie(l, bc)
    this.tie(n2, ca)
    this.tie(l2, ad)
    ;[l, n2, l2, n].forEach((edge, k) => (this.line[edge] = lines[k]))
    this.at[a] = this.first(l2)
    this.at[b] = this.first(l)
    this.at[c] = this.first(e)
    this.at[d] = this.first(other)
  }

  // settled is the same surface without gaps, and which of its points each of the old ones is now.
  settled() {
    const to = new Int32Array(this.count).fill(-1)
    let count = 0
    for (let i = 0; i < this.count; i++) if (this.at[i] >= 0) to[i] = count++
    const place = new Int32Array(this.faces).fill(-1)
    let faces = 0
    for (let f = 0; f < this.faces; f++) if (this.corners[f * 3] >= 0) place[f] = faces++
    const out = Object.create(Triangles.prototype)
    Object.assign(out, { count, faces, broken: 0, now: 0, round: new Int32Array(64), stamp: new Int32Array(count), points: new Float64Array(count * 3), at: new Int32Array(count), corners: new Int32Array(faces * 3), across: new Int32Array(faces * 3), line: new Int32Array(faces * 3), on: null, turn: null, shift: null })
    const edge = (e) => (e < 0 ? -1 : place[faceOf(e)] * 3 + (e % 3))
    for (let i = 0; i < this.count; i++) {
      if (to[i] < 0) continue
      for (let k = 0; k < 3; k++) out.points[to[i] * 3 + k] = this.points[i * 3 + k]
      out.at[to[i]] = edge(this.at[i])
    }
    for (let f = 0; f < this.faces; f++) {
      if (place[f] < 0) continue
      for (let k = 0; k < 3; k++) {
        const [e, o] = [f * 3 + k, place[f] * 3 + k]
        out.corners[o] = to[this.corners[e]]
        out.across[o] = edge(this.across[e])
        out.line[o] = this.line[e]
      }
    }
    return { out, to }
  }
}

// turned is a pair of numbers after some quarter turns, counter-clockwise.
export function turned(t, x, y) {
  switch (t & 3) {
    case 1:
      return [-y || 0, x]
    case 2:
      return [-x || 0, -y || 0]
    case 3:
      return [y, -x || 0]
    default:
      return [x, y]
  }
}
