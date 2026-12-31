// walls.js: builds the walls of a print (stamp.js). A picture that goes up steeply does so within an edge or two of a mesh that lies
// evenly over it: each triangle then goes from the foot to the crest, and each begins and ends somewhere else, so that the wall is
// ragged from top to bottom. Here edges are cut where the picture bends, so that there are points along the crest and along the foot,
// and between those where it comes to one of some heights, the same ones all over the print: so a wall is built of rows.
//
//   walling(state, list, print, { off, row, skins, place, most })       bit by bit, as fitting in fit.js does it
//     list       the points about which it looks
//     print      { isFine(a, b), far(i), between(a, b, t) }: whether there is much in the picture between two points, how far a point goes, and
//                how far one would that lies a part t of the way from one to another
//     off        how far the picture may be from an edge, in metres,
//     row        and how far apart two rows are
//   gives the points that it has touched, as fit does
import { Work } from './fit.js'

const PASSES = 12
const BIT = 64 // edges that are looked at before it stops for a moment
export const STEEP = 1.5 // times as far up as along: what goes up more than that is a wall
const NEAR = 0.3 // of a row: a point that is no further from it stands in it
const EVEN = 0.2 // of `off`: what differs by no more is as high
const LOOKS = 5 // parts of an edge: between them it is asked how far the picture is from it
const CUTS = 7 // times that the place of a cut is told more exactly
const CLOSE = 0.25 // of `off`: points that are so near to one another on the ground get none between them
const LEAST = 0.1 // of `off`: how far a cut is from both ends of its edge at the least

export function* walling(state, list, print, { off, row, skins, place, most }) {
  const work = new Walls(state, print, { off, row, skins, place })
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
        if (!work.isTaken(a, b, part)) work.split(a, b, touched, part)
      }
      if (!touched.size) break
      yield* work.evening(touched)
      for (const i of touched) all.add(i)
      list = [...touched]
    }
  }
  return { points: all, full: false }
}

class Walls extends Work {
  constructor(state, print, { off, row, skins, place }) {
    super(state, place, skins)
    Object.assign(this, { print, off, row, at: 0.5 })
  }

  long(a, b) {
    const { points: p } = this.on
    return Math.sqrt((p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2)
  }

  // along is how far apart two points are on the ground.
  along(a, b) {
    const at = this.skins[1][0]()
    return Math.sqrt((at[a * 3] - at[b * 3]) ** 2 + (at[a * 3 + 1] - at[b * 3 + 1]) ** 2 + (at[a * 3 + 2] - at[b * 3 + 2]) ** 2)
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

  // isTaken says whether one of the points across from an edge stands where that is to be cut: of two edges side by side that both come
  // to one place only the first is.
  isTaken(a, b, t) {
    const { on } = this
    const at = this.skins[1][0]()
    return [on.edgeAt(a, b), on.edgeAt(b, a)].some((c) => {
      if (c < 0) return false
      const i = on.corners[on.before(c)]
      let far = 0
      for (let k = 0; k < 3; k++) far += (at[a * 3 + k] * (1 - t) + at[b * 3 + k] * t - at[i * 3 + k]) ** 2
      return far < (this.off * CLOSE) ** 2
    })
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
    }
  }

  // leaves is how far the picture is from an edge at the most: square to it, as one that goes up steeply is near to all beside it. It
  // keeps where that is.
  leaves(a, b, far) {
    const { print } = this
    if (this.along(a, b) < this.off * CLOSE || !print.isFine(a, b)) return 0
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
    return flat > this.off * CLOSE && Math.abs(this.print.far(a) - this.print.far(b)) > flat * STEEP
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

  // inside keeps a cut away from the ends of its edge: two points never come to lie in one place.
  inside(t, a, b) {
    const least = Math.min(0.5, (this.off * LEAST) / this.along(a, b))
    return Math.min(1 - least, Math.max(least, t))
  }
}
