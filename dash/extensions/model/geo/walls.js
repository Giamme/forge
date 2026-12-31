// walls.js: builds the walls of a print (stamp.js). A picture that goes up steeply does so within an edge or two of a mesh that lies
// evenly over it: each triangle then goes from the foot to the crest, and each begins and ends somewhere else, so that the wall is
// ragged from top to bottom. Here edges are cut where the picture bends, so that there are points along the crest and along the foot,
// and between those where it comes to one of some heights, the same ones all over the print: so a wall is built of rows. On the flat
// side of a crest and of a foot comes a hem at last, a row of points that are all as far from it: light goes over from the wall to what
// is flat within the triangles that touch both, and where those reach in unevenly an edge has teeth.
//
//   walling(state, list, print, { off, row, hem, skins, place, most })       bit by bit, as fitting in fit.js does it
//     list       the points about which it looks
//     print      { isFine(a, b), far(i), between(a, b, t) }: whether there is much in the picture between two points, how far a point goes, and
//                how far one would that lies a part t of the way from one to another
//     off        how far the picture may be from an edge, in metres,
//     row        how far apart two rows are,
//     hem        and how wide a hem is
//   gives the points that it has touched, as fit does
import { Work } from './fit.js'
import { between2, cross, dot, length } from './vec.js'

const PASSES = 12
const BIT = 64 // edges that are looked at before it stops for a moment
export const STEEP = 1.5 // times as far up as along: what goes up more than that is a wall
const NEAR = 0.3 // of a row: a point that is no further from it stands in it
const EVEN = 0.2 // of `off`: what differs by no more is as high
const LOOKS = 5 // parts of an edge: between them it is asked how far the picture is from it
const CUTS = 7 // times that the place of a cut is told more exactly
const CLOSE = 0.1 // of a hem: points that are so near to one another on the ground get none between them
const LEAST = 0.04 // of a hem: how far a cut is from both ends of its edge at the least
const DRAWN = 0.75 // of a hem: a point that is no further from where the picture bends goes there itself
const [NARROW, BROAD] = [0.8, 1.25] // of a hem: how near to an edge a point may be in it, and how far away
const SLIDES = 0.6 // of the way to the point beside it: how far one goes at the most, as two are never to be in one place
const MEETS = 0.5 // of a hem: where another point is so near to a cut in it, at a corner, that one is the hem there
const [WALL, FLAT] = [0.8, 0.94] // how far a face looks where the ground does, as a cosine, that is part of a wall, and one that is flat

export function* walling(state, list, print, { off, row, hem, skins, place, most }) {
  const work = new Walls(state, print, { off, row, hem, skins, place })
  const all = new Set(list)
  for (const rule of [work.bends, work.rows]) {
    work.holds = rule.holds
    list = [...all]
    for (let pass = 0; pass < PASSES; pass++) {
      const found = work.edges(list, rule.much)
      if (!found.length) break
      yield
      const touched = new Set()
      let n = 0
      for (const { a, b } of found) {
        if (++n % BIT === 0) yield
        if (state.whole > most) return { points: all, full: true }
        if (state.gone[a] || state.gone[b] || !(rule.much(a, b, work.long(a, b)) > 0)) continue
        if (work.turns(a, b, touched, rule.stands)) continue
        const part = rule.part(a, b)
        if (rule.draws && work.draws(a, b, part, touched)) continue
        if (!work.isTaken(a, b, part)) work.split(a, b, touched, part)
      }
      if (!touched.size) break
      yield* work.evening(touched)
      for (const i of touched) all.add(i)
      list = [...touched]
    }
  }
  work.holds = work.keepsHem
  for (let pass = 0; pass < PASSES; pass++) {
    if (state.whole > most) return { points: all, full: true }
    const touched = yield* work.hem([...all])
    if (!touched.size) break
    yield* work.evening(touched)
    for (const i of touched) all.add(i)
  }
  return { points: all, full: false }
}

class Walls extends Work {
  constructor(state, print, { off, row, hem, skins, place }) {
    super(state, place, skins)
    Object.assign(this, { print, off, row, at: 0.5, wide: hem })
    this.bent = new Set() // points that stand where the picture bends
  }

  long(a, b) {
    return Math.sqrt(between2(this.on.points, a, b))
  }

  // along is how far apart two points are on the ground.
  along(a, b) {
    return Math.sqrt(between2(this.skins[1][0](), a, b))
  }

  // turns has an edge go the other way through its two faces where the points across from it already stand as they should, and
  // answers whether it did: that needs no other point.
  turns(a, b, touched, stands) {
    const images = this.images(a, b)
    if (images.some((one) => !one || !this.canTurn(...one, stands))) return false
    this.together(a, b, (p, q) => this.turn(p, q, touched))
    return true
  }

  canTurn(a, b, stands) {
    const { on, axes } = this
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (c < 0 || d < 0 || on.sides[on.owner[c]] !== 3 || on.sides[on.owner[d]] !== 3) return false
    const [y, z] = [on.corners[on.before(c)], on.corners[on.before(d)]]
    if (y === z || !stands(a, b, y, z) || on.edgeAt(y, z) >= 0 || on.edgeAt(z, y) >= 0 || this.border(c, d)) return false
    // The middle of a body that mirrors itself stays an edge.
    if (axes.some((axis) => on.twin(axis, a) === a && on.twin(axis, b) === b)) return false
    return this.isWhole(this.skins[1][0](), a, b, y, z)
  }

  // isTaken says whether a point beside an edge stands where that is to be cut, or as near to it as a part of a hem: of two edges side by
  // side that both come to one place only the first is.
  isTaken(a, b, t, close = CLOSE) {
    const { head, next, owner, first, sides, corners } = this.on
    const at = this.skins[1][0]()
    const [x, y, z] = [0, 1, 2].map((k) => at[a * 3 + k] * (1 - t) + at[b * 3 + k] * t)
    const least = (this.wide * close) ** 2
    for (const own of [a, b]) {
      for (let c = head[own]; c >= 0; c = next[c]) {
        const f = owner[c]
        for (let d = first[f], end = d + sides[f]; d < end; d++) {
          const i = corners[d]
          if (i !== a && i !== b && (at[i * 3] - x) ** 2 + (at[i * 3 + 1] - y) ** 2 + (at[i * 3 + 2] - z) ** 2 < least) return true
        }
      }
    }
    return false
  }

  // ---- where the picture bends

  get bends() {
    return {
      much: (a, b, far) => {
        const by = this.leaves(a, b, far)
        return by > this.off ? by : 0
      },
      holds: (_a, _b, y, z) => this.leaves(y, z, this.long(y, z)) <= this.off,
      stands: (_a, _b, y, z) => this.leaves(y, z, this.long(y, z)) <= this.off,
      part: (a, b) => this.bend(a, b),
      draws: true,
    }
  }

  // leaves is how far the picture is from an edge at the most: square to it, as one that goes up steeply is near to all beside it. It
  // keeps where that is.
  leaves(a, b, far) {
    const { print } = this
    if (this.along(a, b) < this.wide * CLOSE || !print.isFine(a, b)) return 0
    const [one, two] = [print.far(a), print.far(b)]
    // What is as high at both ends and between them lies on a plateau: that is most of what there is beside a wall.
    if (Math.abs(one - two) < this.off * EVEN && Math.abs(print.between(a, b, 0.5) - one) < this.off * EVEN) return 0
    let out = 0
    for (let n = 1; n < LOOKS; n++) {
      const by = Math.abs(print.between(a, b, n / LOOKS) - one - ((two - one) * n) / LOOKS)
      if (by <= out) continue
      out = by
      this.at = n / LOOKS
    }
    return out * Math.sqrt(Math.max(0, 1 - ((one - two) / far) ** 2))
  }

  // bend is the part of an edge where it is furthest from the picture.
  bend(a, b) {
    const { print } = this
    this.leaves(a, b, this.long(a, b))
    const [one, two] = [print.far(a), print.far(b)]
    const by = (t) => Math.abs(print.between(a, b, t) - one - (two - one) * t)
    let [from, end] = [this.at - 1 / LOOKS, this.at + 1 / LOOKS]
    for (let n = 0; n < CUTS; n++) {
      const third = (end - from) / 3
      if (by(from + third) < by(end - third)) from += third
      else end -= third
    }
    return this.inside((from + end) / 2, a, b)
  }

  // draws has one end of an edge go where the picture bends between them, if it is near: a cut there would leave a splinter. It answers
  // whether there is a point there now.
  draws(a, b, t, touched) {
    const long = this.along(a, b)
    for (const [i, to, part] of t < 0.5 ? [[a, b, t], [b, a, 1 - t]] : [[b, a, 1 - t], [a, b, t]]) {
      if (part * long > this.wide * DRAWN || this.bent.has(i) || !this.isFree(i)) continue
      const images = this.images(i, to)
      if (images.some((one) => one && !this.canSlide(...one, part))) continue
      this.pair(this.together(i, to, (p, q) => (this.bent.add(p), this.drawTo(p, q, part, touched))))
      return true
    }
    return false
  }

  // isFree says whether a point may leave its place: it is on no rim, no border and not in the middle of a body that mirrors itself.
  isFree(i) {
    return !this.on.rim[i] && !this.axes.some((axis) => this.on.twin(axis, i) === i) && !this.borders(i)
  }

  borders(i) {
    const { on } = this
    for (let c = on.head[i]; c >= 0; c = on.next[c]) {
      const d = on.edgeAt(on.corners[on.after(c)], i)
      if (d < 0 || this.border(c, d)) return true
    }
    return false
  }

  // ---- rows

  get rows() {
    const { far } = this.print
    return {
      much: (a, b, long) => (this.rowIn(a, b) === null ? 0 : long),
      // An edge along a row is not turned to go up across it.
      holds: (a, b, y, z) => (!this.isWall(y, z) || Math.abs(far(a) - far(b)) > this.row * NEAR || (far(y) - far(a)) * (far(z) - far(a)) >= 0) && this.bends.holds(a, b, y, z),
      stands: (a, b, y, z) => {
        const to = this.rowIn(a, b)
        return [y, z].every((i) => Math.abs(far(i) - to) < this.row * NEAR)
      },
      part: (a, b) => this.reach(a, b, this.rowIn(a, b)),
    }
  }

  // isWall says whether an edge goes up a wall.
  isWall(a, b) {
    const flat = this.along(a, b)
    return flat > this.wide * CLOSE && Math.abs(this.print.far(a) - this.print.far(b)) > flat * STEEP
  }

  // rowIn is the height of a row that lies between the ends of an edge, or null: of several that which is the half of the most, so
  // that all edges of a wall are cut in the same order.
  rowIn(a, b) {
    if (!this.isWall(a, b)) return null
    const { print, row } = this
    const [one, two] = [print.far(a) / row, print.far(b) / row]
    const [from, end] = [Math.ceil(Math.min(one, two) + NEAR), Math.floor(Math.max(one, two) - NEAR)]
    if (from > end) return null
    for (let size = 2 ** Math.ceil(Math.log2(Math.max(Math.abs(from), Math.abs(end), 1))); size > 1; size /= 2) {
      const at = Math.ceil(from / size) * size
      if (at <= end) return at * row
    }
    return from * row
  }

  // reach is how far from a to b the picture comes to a height.
  reach(a, b, to) {
    const { print } = this
    const isUp = print.far(b) > print.far(a)
    let [from, end] = [0, 1]
    for (let n = 0; n < CUTS; n++) {
      const middle = (from + end) / 2
      if (print.between(a, b, middle) < to === isUp) from = middle
      else end = middle
    }
    return this.inside((from + end) / 2, a, b)
  }

  // ---- hems

  // hem has what lies beside a crest and a foot stand as far from it as a hem is wide: points that are nearer go there, and an edge that
  // goes further is cut there. It answers which points it has touched.
  *hem(list) {
    const { on } = this
    const touched = new Set()
    this.known = new Int8Array(on.sides.length)
    this.seams = new Map() // of each point on a crest or a foot, those beside it that are on it as well
    let n = 0
    for (const i of list) {
      if (++n % (BIT * 8) === 0) yield
      if (on.gone[i]) continue
      const beside = this.seamAt(i)
      if (beside.length) this.seams.set(i, beside)
    }
    const near = new Set([...this.seams.keys()].flatMap((i) => this.around(i)))
    for (const i of [...near].sort((a, b) => this.order(a, b))) {
      if (++n % BIT === 0) yield
      this.slide(i, touched)
    }
    this.known.fill(0)
    yield
    for (const { a, b } of this.edges([...this.seams.keys()], (a, b, far) => (this.goesIn(a, b) || this.goesIn(b, a) ? far : 0))) {
      if (++n % BIT === 0) yield
      const isFirst = this.goesIn(a, b)
      if (!isFirst && !this.goesIn(b, a)) continue
      const t = Math.min(this.seams.has(a) && this.seams.has(b) ? 0.5 : 1, this.wide / (isFirst ? this.offSeam(a, b) : this.offSeam(b, a)))
      const part = isFirst ? t : 1 - t
      if (!this.isTaken(a, b, part, MEETS)) this.split(a, b, touched, part)
    }
    return touched
  }

  // sideOf says what a face is part of: -1 of a wall, 1 of what is flat, or -2 of what goes over from one to the other.
  sideOf(f) {
    const { on, known } = this
    if (f < known.length && known[f]) return known[f]
    const [now, was] = [on.areaOf(f, on.points), on.areaOf(f, this.skins[1][0]())]
    const by = dot(now, was) / Math.max(length(now) * length(was), 1e-300)
    const side = by < WALL ? -1 : by > FLAT ? 1 : -2
    if (f < known.length) known[f] = side
    return side
  }

  // sidesOf are what the faces at an edge are part of.
  sidesOf(a, b) {
    const { on } = this
    return [on.edgeAt(a, b), on.edgeAt(b, a)].map((c) => (c < 0 ? 0 : this.sideOf(on.owner[c])))
  }

  // seamAt are the points beside one that are on the same crest or foot: what is flat ends there, and a wall is no further than a face away.
  seamAt(i) {
    const { on } = this
    const out = []
    for (let c = on.head[i]; c >= 0; c = on.next[c]) {
      const b = on.corners[on.after(c)]
      const [one, two] = this.sidesOf(i, b)
      if (one * two < 0 && (this.isAtWall(i) || this.isAtWall(b))) out.push(b)
    }
    return out
  }

  isAtWall(i) {
    const { on } = this
    for (let c = on.head[i]; c >= 0; c = on.next[c]) if (this.sideOf(on.owner[c]) === -1) return true
    return false
  }

  // offSeam is how far a point is on the ground from the edges at one of a crest or a foot.
  offSeam(a, b, at = this.skins[1][0]()) {
    let out = Infinity
    const v = [0, 1, 2].map((k) => at[b * 3 + k] - at[a * 3 + k])
    for (const n of this.seams.get(a)) {
      const r = [0, 1, 2].map((k) => at[n * 3 + k] - at[a * 3 + k])
      const t = Math.max(0, dot(v, r) / Math.max(dot(r, r), 1e-300))
      out = Math.min(out, length(v.map((x, k) => x - r[k] * t)))
    }
    return out
  }

  // goesIn says whether an edge goes from a crest or a foot further into what is flat than a hem does.
  goesIn(a, b) {
    return this.seams.has(a) && this.offSeam(a, b) > this.wide * BROAD && this.sidesOf(a, b).every((side) => side === 1)
  }

  keepsHem = (a, b, y, z) => {
    if (!this.rows.holds(a, b, y, z) || this.seams.get(a)?.includes(b)) return false
    return ![[y, z], [z, y]].some(([i, j]) => this.seams.has(i) && this.offSeam(i, j) > this.wide * BROAD)
  }

  // slide has a point that is nearer to a crest or a foot than a hem is wide go away from it, along that of its edges that leads there.
  slide(b, touched) {
    const { on, seams, wide } = this
    if (on.gone[b] || seams.has(b)) return
    const around = this.around(b)
    const from = around.filter((i) => seams.has(i))
    for (let c = on.head[b]; c >= 0; c = on.next[c]) if (this.sideOf(on.owner[c]) !== 1) return
    const off = (i) => Math.min(...from.map((a) => (i === a ? 0 : this.offSeam(a, i))))
    const near = off(b)
    if (near >= wide * NARROW || !this.isFree(b)) return
    let [best, most] = [-1, wide]
    for (const c of around) {
      const far = seams.has(c) ? 0 : off(c)
      if (far > most * (1 + 1e-9)) [best, most] = [c, far]
    }
    if (best < 0) return
    const t = Math.min(SLIDES, (wide - near) / (most - near))
    const images = this.images(b, best)
    if (images.some((one) => one && !this.canSlide(...one, t))) return
    this.pair(this.together(b, best, (p, q) => this.drawTo(p, q, t, touched)))
  }

  // canSlide says whether no face would lie the other way round on the ground, or be a splinter.
  canSlide(p, q, t) {
    const { on } = this
    const at = this.skins[1][0]()
    const to = [0, 1, 2].map((k) => at[p * 3 + k] * (1 - t) + at[q * 3 + k] * t)
    for (let c = on.head[p]; c >= 0; c = on.next[c]) {
      if (on.sides[on.owner[c]] !== 3) return false
      const [y, z] = [on.corners[on.after(c)], on.corners[on.before(c)]]
      if (y === q || z === q) continue
      const [u, v] = [y, z].map((i) => [0, 1, 2].map((k) => at[i * 3 + k] - to[k]))
      const was = on.areaOf(on.owner[c], at)
      if (dot(cross(u, v), was) < dot(was, was) * 0.1) return false
    }
    return true
  }

  drawTo(p, q, t, touched) {
    const { on } = this
    for (const { wide, data } of [{ wide: 3, data: on.points }, { wide: 3, data: on.normals }, ...on.layers.values()]) for (let k = 0; k < wide; k++) data[p * wide + k] += (data[q * wide + k] - data[p * wide + k]) * t
    if (on.uvs) {
      const c = [on.edgeAt(p, q), on.edgeAt(q, p)].find((one) => one >= 0)
      const isFrom = on.corners[c] === p
      const [own, other] = [on.uvAt(isFrom ? c : on.after(c)), on.uvAt(isFrom ? on.after(c) : c)]
      for (let e = on.head[p]; e >= 0; e = on.next[e]) for (let k = 0; k < 2; k++) on.uvs[e * 2 + k] += (other[k] - own[k]) * t
    }
    this.place(p)
    touched.add(p)
    for (const i of this.around(p)) touched.add(i)
    return p
  }

  // inside keeps a cut away from the ends of its edge: two points never come to lie in one place.
  inside(t, a, b) {
    const least = Math.min(0.5, (this.wide * LEAST) / this.along(a, b))
    return Math.min(1 - least, Math.max(least, t))
  }
}
