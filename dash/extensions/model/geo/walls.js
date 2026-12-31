// walls.js: builds the walls of a print (stamp.js). A picture that goes up steeply does so within an edge or two of a mesh that lies
// evenly over it: each triangle then goes from the foot to the crest, and each begins and ends somewhere else, so that the wall is
// ragged from top to bottom. Here edges are cut where the picture bends, so that there are points along the crest and along the foot,
// and between those where it comes to one of some heights, the same ones all over the print: so a wall is built of rows.
//
//   walled(state, list, print, { off, row, skins, place, most })
//     list       the points about which it looks
//     print      { sides, isFine(a, b, g), far(i, g), between(a, b, t, g) }: for each side of a mirror whether there is much in the picture
//                between two points, how far a point goes, and how far one would that lies a part t of the way from one to another
//     off        how far the picture may be from an edge, in metres,
//     row        and how far apart two rows are
//   gives the points that it has touched, as fit does
import { Work } from './fit.js'

const PASSES = 12
export const STEEP = 1.5 // times as far up as along: what goes up more than that is a wall
const NEAR = 0.3 // of a row: a point that is no further from it stands in it
const LOOKS = 5 // parts of an edge: between them it is asked how far the picture is from it
const CUTS = 7 // times that the place of a cut is told more exactly
const CLOSE = 0.25 // of `off`: points that are so near to one another on the ground get none between them
const LEAST = 0.1 // of `off`: how far a cut is from both ends of its edge at the least

export function walled(state, list, print, { off, row, skins, place, most }) {
  const work = new Walls(state, print, { off, row, skins, place })
  const all = new Set(list)
  for (const rule of [work.bends, work.rows]) {
    work.holds = rule.holds
    list = [...all]
    for (let pass = 0; pass < PASSES; pass++) {
      const found = work.edges(list, rule.much)
      if (!found.length) break
      const touched = new Set()
      for (const { a, b } of found) {
        if (state.whole > most) return { points: all, full: true }
        if (state.gone[a] || state.gone[b] || !(rule.much(a, b, work.long(a, b)) > 0)) continue
        if (work.turns(a, b, touched, rule.stands)) continue
        const part = rule.part(a, b)
        if (!work.isTaken(a, b, part)) work.split(a, b, touched, part)
      }
      if (!touched.size) break
      work.even(touched)
      for (const i of touched) all.add(i)
      list = [...touched]
    }
  }
  return { points: all, full: false }
}

class Walls extends Work {
  constructor(state, print, { off, row, skins, place }) {
    super(state, place, skins)
    Object.assign(this, { print, off, row, side: 0, part: 0.5 })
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
    const { on } = this
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (c < 0 || d < 0 || on.sides[on.owner[c]] !== 3 || on.sides[on.owner[d]] !== 3) return false
    const [y, z] = [on.corners[on.before(c)], on.corners[on.before(d)]]
    if (y === z || !stands(a, b, y, z) || on.edgeAt(y, z) >= 0 || on.edgeAt(z, y) >= 0 || this.border(c, d)) return false
    if (this.axes.length || !this.isWhole(this.skins[1][0](), a, b, y, z)) return false
    this.turn(a, b, touched)
    return true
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
  // keeps by which side of a mirror that is, and where.
  leaves(a, b, far) {
    const { print } = this
    let out = 0
    if (this.along(a, b) < this.off * CLOSE) return 0
    for (let g = 0; g < print.sides; g++) {
      if (!print.isFine(a, b, g)) continue
      const [one, two] = [print.far(a, g), print.far(b, g)]
      const flat = Math.sqrt(Math.max(0, 1 - ((one - two) / far) ** 2))
      for (let n = 1; n < LOOKS; n++) {
        const by = Math.abs(print.between(a, b, n / LOOKS, g) - one - ((two - one) * n) / LOOKS) * flat
        if (by <= out) continue
        out = by
        this.side = g
        this.at = n / LOOKS
      }
    }
    return out
  }

  // bend is the part of an edge where it is furthest from the picture.
  bend(a, b) {
    const { print } = this
    this.leaves(a, b, this.long(a, b))
    const { side: g, at } = this
    const [one, two] = [print.far(a, g), print.far(b, g)]
    const by = (t) => Math.abs(print.between(a, b, t, g) - one - (two - one) * t)
    let [from, end] = [at - 1 / LOOKS, at + 1 / LOOKS]
    for (let n = 0; n < CUTS; n++) {
      const third = (end - from) / 3
      if (by(from + third) < by(end - third)) from += third
      else end -= third
    }
    return this.inside((from + end) / 2, a, b)
  }

  // ---- rows

  get rows() {
    return {
      much: (a, b, far) => (this.rowIn(a, b) === null ? 0 : far),
      holds: (a, b, y, z) => {
        const g = this.steepest(y, z)
        if (g < 0) return this.bends.holds(a, b, y, z)
        const [one, two, low, high] = [a, b, y, z].map((i) => this.print.far(i, g))
        return (Math.abs(one - two) > this.row * NEAR || (low - one) * (high - one) >= 0) && this.bends.holds(a, b, y, z)
      },
      stands: (a, b, y, z) => {
        const to = this.rowIn(a, b)
        return [y, z].every((i) => Math.abs(this.print.far(i, this.side) - to) < this.row * NEAR)
      },
      part: (a, b) => this.reach(a, b, this.rowIn(a, b)),
    }
  }

  // steepest is by which side of a mirror an edge goes up a wall, or -1 for one that does not.
  steepest(a, b) {
    const { print } = this
    let [out, most] = [-1, 0]
    for (let g = 0; g < print.sides; g++) {
      const up = Math.abs(print.far(a, g) - print.far(b, g))
      if (up > most) [out, most] = [g, up]
    }
    if (out < 0) return -1
    const flat = this.along(a, b)
    return most > flat * STEEP && flat > this.off * CLOSE ? out : -1
  }

  // rowIn is the height of a row that lies between the ends of an edge, or null: of several that which is the half of the most, so
  // that all edges of a wall are cut in the same order.
  rowIn(a, b) {
    const { print, row } = this
    const g = this.steepest(a, b)
    if (g < 0) return null
    this.side = g
    const [one, two] = [print.far(a, g) / row, print.far(b, g) / row]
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
    const { print, side: g } = this
    const isUp = print.far(b, g) > print.far(a, g)
    let [from, end] = [0, 1]
    for (let n = 0; n < CUTS; n++) {
      const middle = (from + end) / 2
      if (print.between(a, b, middle, g) < to === isUp) from = middle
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
