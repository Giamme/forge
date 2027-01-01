// fit.js: makes the mesh of a surface (surface.js) finer or coarser in one place while brushes work on it. Long edges are
// cut in halves, short ones drawn together, and edges turned until the triangles are as even as they get; a closed body
// stays closed. What a face says of its look and its tags keeps its border, a sharp edge and an open rim keep their line,
// and a seam of the uvs stays one.
//
// With surface.twins, a list for each axis that says which point mirrors which, all is done on every side at once, so that
// a body that is the same on both sides stays so to the last bit. No triangle then goes across the middle.
import { looped } from './loops.js'
import { FRESH, NEW } from './select.js'
import { RAD, between2, dot } from './vec.js'

const LONG = 4 / 3 // of the length that is wanted: an edge longer than that is cut
const SHORT = 1 / 2 // and one shorter than that is drawn together
const SHARP = Math.cos(50 * RAD) // an edge that turns by more keeps its place
const PASSES = 24
const BIT = 48 // edges that are cut before it stops for a moment
const FLAT = 0.05 // of both: how large each of two faces is at the least, on the ground, once the edge between them is turned
const STAYS = 0.005 // of its length: how far a surface may move where a long edge is turned
const NARROW = 6 // times as long as the wider one of its faces is wide: an edge between two splinters
const OFF = 0.1 // of its edges: how far a new point may be from where it is seen in the mirror

// fit works round some points until each edge is about as long as want(a, b) says: 0 leaves an edge as it is, and least is
// the shortest that it says. coarser says which edges may go: those between points for which it is true.
// `place(i)` is told of each point that is new, and stands it where it has to be. It gives the points that it has touched.
// skins are the places of the points with their normals, where there is more than one of each: the ground and what it is now.
export const fit = (...args) => ran(fitting(...args))

// fitting is the same bit by bit, for a hand that does not wait for it: it stops every now and then, and goes on when it is asked for
// more. ran has such work done at once, and gives what comes of it.
export function* fitting(surface, seeds, want, { least = 0, coarser = null, place = surface.place, most = Infinity, skins = null } = {}) {
  const work = new Work(surface, place, skins)
  work.short = least * 2
  const all = new Set()
  for (const i of looped(work, seeds, want)) all.add(i)
  work.open([...new Set([...seeds, ...all])], want, all)
  let list = [...new Set([...seeds, ...all])].filter((i) => !surface.gone[i])
  for (let pass = 0; pass < PASSES; pass++) {
    for (const axis of work.axes) {
      const cut = work.seam(axis, list)
      for (const i of cut) all.add(i)
      if (cut.size) list = [...new Set([...list, ...cut])]
    }
    const long = work.edges(list, (a, b, far) => {
      if (far <= least * LONG) return 0
      const to = want(a, b, far)
      return to > 0 && far > to * LONG ? far : 0
    })
    if (!long.length) break
    yield
    const touched = new Set()
    let n = 0
    for (const { a, b, much } of long) {
      if (surface.whole > most) return { points: all, full: true }
      // A splinter that is halved along each of its sides is four that are as narrow for their length, and so on for as long as it goes. Where
      // its long sides have their points the edge between them goes across instead, from the one to the other. Of wider ones that would save
      // little, and their points would stand in rows no longer: then the light on a rounded edge is uneven.
      if (!(work.narrow(a, b) > NARROW && work.turned(a, b, touched, want(a, b, much)))) work.split(a, b, touched)
      if (++n % BIT === 0) yield
    }
    yield* work.evening(touched)
    for (const i of touched) all.add(i)
    list = [...touched]
  }
  if (coarser) {
    for (let pass = 0; pass < PASSES; pass++) {
      const short = work.edges(pass ? list : [...new Set([...seeds, ...all])], (a, b, far) => ((!least || far < least * SHORT) && coarser(a) && coarser(b) && far < want(a, b) * SHORT ? 1 / (far + 1e-12) : 0))
      if (!short.length) break
      const touched = new Set()
      if (!pass) for (const { a, b } of short) for (const one of work.images(a, b)) if (one) work.cutRound(one, touched)
      for (const { a, b } of short) if (work.join(a, b, touched, (p, q, far) => far > want(p, q) * LONG)) work.done++
      if (!touched.size) break
      work.even(touched)
      for (const i of touched) all.add(i)
      list = [...touched]
    }
  }
  const points = new Set()
  for (const i of all) if (!surface.gone[i]) points.add(i)
  return { points, full: false }
}

export function ran(work) {
  for (;;) {
    const { done, value } = work.next()
    if (done) return value
  }
}

export class Work {
  constructor(surface, place, skins) {
    this.on = surface
    this.place = place
    this.holds = null // says whether an edge from a to b may be turned to go from y to z, where not all may
    this.skins = skins ?? [[() => surface.points, () => surface.normals]]
    this.done = 0
    this.short = 0
    this.axes = [...(surface.twins?.keys() ?? [])]
    this.tiny = Math.max(surface.edge, 1e-9) * 1e-5
    const { of } = surface
    // What a face says of itself, as a number: where that changes there is a border.
    this.kind = (surface.kinds ??= of.looks || of.tags ? kindsOf(of) : null)
  }

  // lower puts points in an order that says nothing of their numbers, and is the same on both sides of a mirror.
  lower = (i, j) => {
    const { on, tiny, axes } = this
    const { points } = on
    for (let k = 0; k < 3; k++) {
      let [a, b] = [points[i * 3 + k], points[j * 3 + k]]
      if (axes.length && axes.includes(k)) [a, b] = [Math.abs(a), Math.abs(b)]
      a = Math.round(a / tiny)
      b = Math.round(b / tiny)
      if (a !== b) return a < b
    }
    return i < j
  }

  order(i, j) {
    return i === j ? 0 : this.lower(i, j) ? -1 : 1
  }

  // edges are those round some points for which much(a, b, far) is above 0, the greatest first. Each is looked at once.
  edges(list, much) {
    const { on } = this
    const { points: p, corners, head, next, rim, gone, stamp } = on
    const mark = ++on.now
    const own = [...list].filter((i) => !gone[i] && stamp[i] !== mark && (stamp[i] = mark))
    const out = []
    const look = (a, b) => {
      // What differs by chance alone counts as the same, so that both sides of a mirror have one order.
      const n = Math.fround(much(a, b, long(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2])))
      if (!(n > 0)) return
      out.push(this.lower(a, b) ? { a, b, much: n } : { a: b, b: a, much: n })
    }
    for (const i of own) {
      for (let c = head[i]; c >= 0; c = next[c]) {
        const n = corners[on.after(c)]
        // The other end sees it too, unless it is a rim: that goes one way alone.
        if (n > i || stamp[n] !== mark || (rim[i] && rim[n] && on.edgeAt(n, i) < 0)) look(i, n)
        if (!rim[i]) continue
        const b = corners[on.before(c)]
        if (stamp[b] !== mark && on.edgeAt(i, b) < 0) look(b, i)
      }
    }
    return out.sort((x, y) => y.much - x.much || this.order(x.a, y.a) || this.order(x.b, y.b))
  }

  // images are an edge and those that mirror it, for each way of mirroring; null where there is none.
  images(a, b) {
    const out = [[a, b]]
    for (const axis of this.axes) {
      for (const one of out.slice()) {
        const [p, q] = one ? [this.on.twin(axis, one[0]), this.on.twin(axis, one[1])] : [-1, -1]
        out.push(p >= 0 && q >= 0 ? [p, q] : null)
      }
    }
    return out
  }

  // together does something to an edge and to all that mirror it, and has what came of them mirror one another as well.
  together(a, b, work) {
    const images = this.images(a, b)
    const came = []
    images.forEach((one, g) => {
      const same = one ? images.findIndex((other, h) => h < g && other && ((other[0] === one[0] && other[1] === one[1]) || (other[0] === one[1] && other[1] === one[0]))) : -1
      came.push(same >= 0 ? came[same] : one ? work(...one) : -1)
    })
    return came
  }

  // pair has new points know which mirrors which, and stand so to the last bit. One that came far from there is across from nothing: put
  // there it would lie beside its own edge, whose halves would be no shorter than it was.
  pair(came) {
    const { on, axes } = this
    const [first] = came
    if (axes.length && first >= 0) came = came.map((i, g) => (g && i >= 0 && i !== first && this.isOff(first, i, g) ? -1 : i))
    axes.forEach((axis, n) => came.forEach((i, g) => i >= 0 && (on.twins.get(axis)[i] = came[g ^ (1 << n)])))
    if (!axes.length || first < 0) return
    for (const data of this.skins.flatMap((skin) => skin.map((at) => at()))) {
      axes.forEach((axis, n) => came[1 << n] === first && (data[first * 3 + axis] = 0))
      came.forEach((i, g) => {
        if (g && i >= 0 && i !== first) for (let k = 0; k < 3; k++) data[i * 3 + k] = this.isOver(g, k) ? -data[first * 3 + k] : data[first * 3 + k]
      })
    }
  }

  // isOver says whether an image, by its number, is on the other side along k.
  isOver(g, k) {
    const n = this.axes.indexOf(k)
    return n >= 0 && ((g >> n) & 1) === 1
  }

  // isOff says whether a point is far from where another one is seen in the mirror, against how long its edges are.
  isOff(first, i, g) {
    const { on } = this
    const { points: p } = on
    let far = 0
    for (let k = 0; k < 3; k++) far += (p[i * 3 + k] - (this.isOver(g, k) ? -p[first * 3 + k] : p[first * 3 + k])) ** 2
    return far > (on.edgeNear(i) * OFF) ** 2
  }

  // ---- cutting

  // split puts a point on an edge, a part t of the way from a to b.
  split(a, b, touched, t = 0.5) {
    const { on } = this
    if (on.gone[a] || on.gone[b]) return
    const beside = (p, q) => [on.edgeAt(p, q), on.edgeAt(q, p)].filter((c) => c >= 0).map((c) => on.owner[c])
    // A face that goes across the middle is cut there first.
    for (const axis of this.axes) {
      const across = this.images(a, b).flatMap((one) => (one ? beside(...one) : [])).flatMap((f) => on.listOf(f)).filter((c) => on.twin(axis, on.corners[c]) === on.corners[on.after(c)])
      if (across.length) for (const i of this.seam(axis, across.map((c) => on.corners[c]))) touched.add(i)
    }
    this.pair(
      this.together(a, b, (p, q) => {
        const sides = beside(p, q)
        if (!sides.length) return -1
        for (const f of sides) if (on.sides[f] > 3) this.cutFace(f, touched)
        return this.halve(p, q, touched, t)
      }),
    )
  }

  cutFace(f, touched) {
    const { on } = this
    const lists = on.cornersOf(f, this.lower)
    const faces = lists.map((own) => [own.map((c) => on.corners[c]), on.uvs && own.map(on.uvAt)])
    on.dropFace(f)
    for (const [points, uvs] of faces) {
      on.addFace(points, uvs, f)
      for (const i of points) touched.add(i)
    }
  }

  // open cuts the large faces of many corners about some points: with short sides alone nobody would see that there is nothing in them.
  open(list, want, touched) {
    const { on } = this
    const faces = new Set()
    for (const i of list) if (!on.gone[i]) for (let c = on.head[i]; c >= 0; c = on.next[c]) if (on.sides[on.owner[c]] > 4) faces.add(on.owner[c])
    for (const f of faces) {
      const points = on.listOf(f).map((c) => on.corners[c])
      const isLarge = points.some((a, n) => {
        const b = points[(n + (points.length >> 1)) % points.length]
        const far = Math.sqrt(between2(on.points, a, b))
        return far > want(a, b, far) * LONG
      })
      if (isLarge) this.cutFace(f, touched)
    }
  }

  // cutRound cuts all faces round some points in triangles: only those can be drawn together.
  cutRound(points, touched) {
    const { on } = this
    for (const i of points) {
      const faces = new Set()
      for (let c = on.head[i]; c >= 0; c = on.next[c]) if (on.sides[on.owner[c]] > 3) faces.add(on.owner[c])
      for (const f of faces) this.cutFace(f, touched)
    }
  }

  // halve cuts an edge between two triangles, or at a rim, a part t of the way from a to b.
  halve(a, b, touched, t = 0.5) {
    const { on } = this
    const sides = [on.edgeAt(a, b), on.edgeAt(b, a)]
    const m = on.addPoint(a, b, t)
    on.rim[m] = sides.some((c) => c < 0) ? 1 : 0
    this.curve(m, a, b, sides, t)
    this.place(m)
    for (const c of sides) {
      if (c < 0) continue
      const [d, e] = [on.after(c), on.before(c)]
      const [y, z] = [on.corners[d], on.corners[e]]
      const far = c === sides[0] ? t : 1 - t
      const middle = on.uvs && [0, 1].map((k) => on.uvs[c * 2 + k] * (1 - far) + on.uvs[d * 2 + k] * far)
      on.addFace([m, y, z], on.uvs && [middle, on.uvAt(d), on.uvAt(e)], on.owner[c])
      this.swap(d, m, middle)
      touched.add(z)
    }
    for (const i of [a, b, m]) touched.add(i)
    return m
  }

  // swap has a corner be at another point.
  swap(c, i, uv) {
    const { on } = this
    on.unlink(c)
    on.link(c, i)
    if (uv) on.uvs.set(uv, c * 2)
    on.made[on.owner[c]] = 1
    on.others(on.owner[c])
  }

  // curve moves a new point from the middle of its edge to where the round skin goes that the normals of its ends tell of,
  // so that a coarse ball that is made finer does not stay a stone with flat sides. What is flat stays flat, up to a sharp
  // edge.
  curve(m, a, b, sides, t = 0.5) {
    const { on } = this
    if (on.of.crease === 0 || sides[0] < 0 || sides[1] < 0) return
    const [f, g] = [on.owner[sides[0]], on.owner[sides[1]]]
    for (const [at, looks] of this.skins) {
      const [p, n] = [at(), looks()]
      if (this.lies(p, a, b)) continue
      facing(on, f, p, ONE)
      facing(on, g, p, TWO)
      if (ONE[0] * TWO[0] + ONE[1] * TWO[1] + ONE[2] * TWO[2] < SHARP) continue
      for (let k = 0; k < 3; k++) MIDDLE[k] = ONE[k] + TWO[k]
      toUnit(MIDDLE)
      this.lookOf(a, p, n, MIDDLE, ONE)
      this.lookOf(b, p, n, MIDDLE, TWO)
      let [up, down] = [0, 0]
      for (let k = 0; k < 3; k++) {
        const along = p[b * 3 + k] - p[a * 3 + k]
        up += along * ONE[k]
        down += along * TWO[k]
      }
      for (let k = 0; k < 3; k++) MIDDLE[k] = ONE[k] + TWO[k]
      toUnit(MIDDLE)
      for (let k = 0; k < 3; k++) {
        p[m * 3 + k] += ((down * TWO[k] - up * ONE[k]) * t * (1 - t)) / 2
        n[m * 3 + k] = MIDDLE[k]
      }
    }
    if (this.lies(on.points, a, b)) this.lay(m)
  }

  // lay puts a point where the ground is, and has it look as that does.
  lay(m) {
    const { on } = this
    for (let i = m * 3, end = i + 3, [[, own], [ground, looks]] = this.skins; i < end; i++) {
      on.points[i] = ground()[i]
      own()[i] = looks()[i]
    }
  }

  // lies says whether an edge lies on the ground as it was, where these are not its points: what comes between its ends lies there too. A
  // mesh that is just being made finer looks a little elsewhere at each of its points, and flat places would not stay flat.
  lies(p, a, b) {
    if (this.skins.length < 2 || p !== this.on.points) return false
    const ground = this.skins[1][0]()
    for (let k = 0; k < 3; k++) if (p[a * 3 + k] !== ground[a * 3 + k] || p[b * 3 + k] !== ground[b * 3 + k]) return false
    return true
  }

  // lookOf writes the normal of a point into `out`, as faces that look one way have it: at a sharp edge that is of those alone that
  // lie on the same side of it.
  lookOf(i, p, n, middle, out) {
    const { on } = this
    const { corners, owner, next, head } = on
    const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]
    let [u, v, w] = [0, 0, 0]
    let all = true
    for (let c = head[i]; c >= 0; c = next[c]) {
      facing(on, owner[c], p, FACE)
      if (FACE[0] * middle[0] + FACE[1] * middle[1] + FACE[2] * middle[2] > SHARP) {
        const [q, r] = [corners[on.after(c)] * 3, corners[on.before(c)] * 3]
        let [dx, dy, dz] = [p[q] - x, p[q + 1] - y, p[q + 2] - z]
        let [ex, ey, ez] = [p[r] - x, p[r + 1] - y, p[r + 2] - z]
        const [d, e] = [long(dx, dy, dz) || 1, long(ex, ey, ez) || 1]
        ;[dx, dy, dz, ex, ey, ez] = [dx / d, dy / d, dz / d, ex / e, ey / e, ez / e]
        // By how wide it is there, so that it does not matter in how many triangles a face was cut.
        const much = Math.acos(Math.min(1, Math.max(-1, dx * ex + dy * ey + dz * ez))) * Math.sqrt(FACE[3] * FACE[3] + FACE[4] * FACE[4] + FACE[5] * FACE[5])
        u += FACE[3] * much
        v += FACE[4] * much
        w += FACE[5] * much
      } else if (FACE[3] !== 0 || FACE[4] !== 0 || FACE[5] !== 0) all = false
    }
    if (all) {
      out[0] = n[i * 3]
      out[1] = n[i * 3 + 1]
      out[2] = n[i * 3 + 2]
      return
    }
    out[0] = u
    out[1] = v
    out[2] = w
    toUnit(out)
  }

  // ---- turning edges

  // even turns the edges round some points while that makes their triangles more even.
  even(touched) {
    ran(this.evening(touched))
  }

  *evening(touched) {
    for (let pass = 0; pass < 6; pass++) {
      const list = this.edges(touched, (a, b) => this.bad(a, b))
      yield
      let turned = 0
      for (const { a, b } of list) if (this.turned(a, b, touched)) turned++
      if (!turned) return
    }
  }

  // narrow is how many times as long an edge is as the wider one of its two faces is wide.
  narrow(a, b) {
    const { on } = this
    const ends = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (ends.some((c) => c < 0)) return 0
    return between2(on.points, a, b) / Math.max(...ends.map((c) => on.wideAt(a, on.corners[on.before(c)], b)), 1e-30)
  }

  // turned has an edge go the other way where that is better, and answers whether it did. It may move the surface by no more than one that
  // is `most` long might.
  turned(a, b, touched, most = Infinity) {
    if (!(this.bad(a, b, most) > 0) || this.images(a, b).some((one) => one && !(this.bad(...one, most) > 0))) return false
    this.together(a, b, (p, q) => (this.bad(p, q, most) > 0 ? this.turn(p, q, touched) : -1))
    return true
  }

  // bad is above 0 for an edge that is better turned: when the two corners across from it are wider than half a round.
  bad(a, b, most = Infinity) {
    const { on, axes } = this
    const { corners, owner, sides, points: p } = on
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (c < 0 || d < 0 || sides[owner[c]] !== 3 || sides[owner[d]] !== 3) return 0
    const [y, z] = [corners[on.before(c)], corners[on.before(d)]]
    if (y === z) return 0
    const wide = cot(p, a, y, b) + cot(p, b, z, a)
    if (wide > -1e-4 || this.border(c, d) || on.edgeAt(y, z) >= 0 || on.edgeAt(z, y) >= 0) return 0
    if (axes.length && axes.some((axis) => on.twin(axis, a) === a && on.twin(axis, b) === b)) return 0
    turnedTo(p, a, b, y, ONE)
    turnedTo(p, b, a, z, TWO)
    if (dot(ONE, TWO) < SHARP) return 0
    if (!this.stays(p, a, b, y, z, most)) return 0
    turnedTo(p, a, z, y, THREE)
    turnedTo(p, z, b, y, FOUR)
    if (dot(THREE, FOUR) < SHARP || alike() < 0.3) return 0
    if (this.holds && !this.holds(a, b, y, z)) return 0
    if (this.skins.length > 1 && !this.isWhole(this.skins[1][0](), a, b, y, z)) return 0
    return Math.min(-wide, 1e6)
  }

  // stays says whether the surface stays where it is when an edge is turned. A turn cuts across what is round there: where the mesh is
  // as fine as it gets that is nothing, and a long edge is turned only where it is flat. ONE and TWO are how its two faces look.
  stays(p, a, b, y, z, most) {
    const far = Math.sqrt(between2(p, a, b))
    if (far <= this.short) return true
    let off = 0
    for (let k = 0; k < 3; k++) off += (p[a * 3 + k] + p[b * 3 + k] - p[y * 3 + k] - p[z * 3 + k]) * (ONE[k] + TWO[k])
    return Math.abs(off) / 4 <= STAYS * Math.min(far, most)
  }

  // isWhole says whether the two faces at an edge from a to b would lie side by side on the ground too, were it turned to go from y to z.
  // On a wall that stands on it steeply they may look well, and lie one over the other beneath.
  isWhole(p, a, b, y, z) {
    const both = turnedTo(p, a, b, y, ONE) + turnedTo(p, b, a, z, TWO)
    const least = both * FLAT
    return turnedTo(p, a, z, y, THREE) > least && turnedTo(p, z, b, y, FOUR) > least && alike() > 0
  }

  turn(a, b, touched) {
    const { on } = this
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    const [y, z] = [on.before(c), on.before(d)]
    const [atY, atZ] = [on.corners[y], on.corners[z]]
    const [uvY, uvZ] = [on.uvAt(y), on.uvAt(z)]
    this.swap(on.after(c), atZ, uvZ)
    this.swap(on.after(d), atY, uvY)
    for (const i of [a, b, atY, atZ]) touched.add(i)
    return -1
  }

  // border says whether the two faces at an edge, told by its corners on both sides, do not go together.
  border(c, d) {
    const { on, kind } = this
    const [f, g] = [on.owner[c], on.owner[d]]
    if (kind && kind[on.from[f]] !== kind[on.from[g]]) return true
    if (!on.uvs) return false
    const apart = (x, y) => Math.abs(on.uvs[x * 2] - on.uvs[y * 2]) + Math.abs(on.uvs[x * 2 + 1] - on.uvs[y * 2 + 1]) > 1e-6
    // At the pole of a ball each face has a uv of its own, and no seam goes from there.
    return apart(c, on.after(d)) && apart(on.after(c), d)
  }

  // ---- drawing together

  // lines are the edges at a point that keep their line.
  lines(i) {
    const { on } = this
    const out = []
    for (let c = on.head[i]; c >= 0; c = on.next[c]) {
      const n = on.corners[on.after(c)]
      const d = on.edgeAt(n, i)
      if (d < 0 || this.border(c, d) || this.sharp(c, d)) out.push(n)
      const back = on.before(c)
      if (on.edgeAt(i, on.corners[back]) < 0) out.push(on.corners[back])
    }
    return out
  }

  // sharp says whether the faces of two corners look apart.
  sharp(c, d) {
    const { on } = this
    facing(on, on.owner[c], on.points, ONE)
    facing(on, on.owner[d], on.points, TWO)
    return dot(ONE, TWO) < SHARP
  }

  // where is how far from a to b the point is that both become, or -1 when they have to stay two.
  where(a, b) {
    const { on } = this
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (c < 0 && d < 0) return -1
    for (const one of [c, d]) if (one >= 0 && on.sides[on.owner[one]] !== 3) return -1
    // What both have beside them is just what lies across from the edge.
    const near = new Set(this.around(a))
    if (this.around(b).filter((i) => near.has(i)).length !== (c < 0 || d < 0 ? 1 : 2)) return -1
    const [one, two] = [this.lines(a), this.lines(b)]
    const along = one.includes(b)
    let to = 0.5
    const keep = (n) => (to === 0.5 || to === n ? ((to = n), true) : false)
    if (one.length && two.length && !along) return -1
    if (one.length && (!two.length || one.length !== 2) && !keep(0)) return -1
    if (two.length && (!one.length || two.length !== 2) && !keep(1)) return -1
    for (const axis of this.axes) {
      const [p, q] = [on.twin(axis, a), on.twin(axis, b)]
      if (p === b) return -1
      if (p === a && q !== b && !keep(0)) return -1
      if (q === b && p !== a && !keep(1)) return -1
    }
    return to
  }

  around(i) {
    const { on } = this
    const out = []
    for (let c = on.head[i]; c >= 0; c = on.next[c]) {
      const f = on.owner[c]
      for (let d = on.first[f], end = d + on.sides[f]; d < end; d++) if (on.corners[d] !== i && !out.includes(on.corners[d])) out.push(on.corners[d])
    }
    return out
  }

  // join has an edge become a point, unless a face would turn over by it or an edge be tooLong(a, b, far).
  join(a, b, touched, tooLong) {
    const { on } = this
    if (on.gone[a] || on.gone[b]) return false
    const fine = (p, q) => {
      if (on.gone[p] || on.gone[q]) return -1
      const to = this.where(p, q)
      if (to < 0) return -1
      const at = [0, 1, 2].map((k) => on.points[p * 3 + k] * (1 - to) + on.points[q * 3 + k] * to)
      for (const [own, other] of [[p, q], [q, p]]) {
        for (let c = on.head[own]; c >= 0; c = on.next[c]) {
          const f = on.owner[c]
          if (on.sides[f] !== 3) return -1
          const [y, z] = [on.corners[on.after(c)], on.corners[on.before(c)]]
          if (y === other || z === other) continue
          const far = Math.hypot(at[0] - on.points[y * 3], at[1] - on.points[y * 3 + 1], at[2] - on.points[y * 3 + 2])
          if (tooLong(own, y, far)) return -1
          facing(on, f, on.points, ONE)
          if (turnedFrom(at[0], at[1], at[2], on.points, y, z, TWO) < 1e-14 || dot(ONE, TWO) < 0.5) return -1
        }
      }
      return to
    }
    const images = this.images(a, b)
    if (images.some((one) => one && fine(...one) < 0)) return false
    let came = 0
    this.together(a, b, (p, q) => {
      const to = fine(p, q)
      if (to < 0) return -1
      // The one that stays is the one whose place is kept.
      if (to < 0.5) this.draw(q, p, 1 - to, touched)
      else this.draw(p, q, to, touched)
      came++
      return -1
    })
    return came > 0
  }

  // draw puts a into b, a part `to` of the way from a to b.
  draw(a, b, to, touched) {
    const { on } = this
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    const seams = on.uvs ? [[c, c < 0 ? -1 : on.after(c)], [d < 0 ? -1 : on.after(d), d]].filter(([x]) => x >= 0).map(([x, y]) => [on.uvAt(x), on.uvAt(y)]) : []
    for (const one of [c, d]) if (one >= 0) on.dropFace(on.owner[one])
    const same = (x, y) => Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) < 1e-6
    const uvFor = (corner, side) => {
      if (!on.uvs) return null
      const own = on.uvAt(corner)
      const seam = seams.find((one) => same(one[side], own))
      return seam ? [0, 1].map((k) => seam[0][k] * (1 - to) + seam[1][k] * to) : own
    }
    if (on.uvs) for (let e = on.head[b]; e >= 0; e = on.next[e]) on.uvs.set(uvFor(e, 1), e * 2)
    const own = []
    for (let e = on.head[a]; e >= 0; e = on.next[e]) own.push(e)
    for (const e of own) this.swap(e, b, uvFor(e, 0))
    for (const data of [on.points, on.normals]) for (let k = 0; k < 3; k++) data[b * 3 + k] = data[a * 3 + k] * (1 - to) + data[b * 3 + k] * to
    on.unit(b)
    on.mixed(b, a, b, to)
    on.rim[b] |= on.rim[a]
    on.gone[a] = 1
    on.grid.drop(a)
    this.place(b)
    touched.add(b)
    for (const i of this.around(b)) touched.add(i)
  }

  // ---- the middle of a body that mirrors itself

  // seam has no face go across the middle: the edges that do are cut there, and then the faces.
  seam(axis, seeds) {
    const { on } = this
    const cross = this.edges(seeds, (a, b) => (on.twin(axis, a) === b ? 1 : 0))
    const out = new Set()
    if (!cross.length) return out
    const known = new Map()
    const keyOf = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`)
    const faces = new Set()
    for (const { a, b } of cross) {
      const sides = [on.edgeAt(a, b), on.edgeAt(b, a)]
      const m = on.addPoint(a, b, 0.5)
      on.rim[m] = sides.some((c) => c < 0) ? 1 : 0
      this.curve(m, a, b, sides)
      this.place(m)
      on.twins.get(axis)[m] = m
      known.set(keyOf(a, b), m)
      for (const c of sides) {
        if (c < 0) continue
        const f = on.owner[c]
        const own = on.listOf(f)
        const points = own.map((e) => on.corners[e])
        const uvs = on.uvs && own.map(on.uvAt)
        const at = own.indexOf(c) + 1
        points.splice(at, 0, m)
        uvs?.splice(at, 0, [0, 1].map((k) => (uvs[at - 1][k] + uvs[at % own.length][k]) / 2))
        faces.delete(f)
        on.dropFace(f)
        faces.add(on.addFace(points, uvs, f))
      }
      for (const i of [a, b, m]) out.add(i)
    }
    for (const [key, m] of known) {
      const [a, b] = key.split(' ').map(Number)
      for (const at of this.skins.flat()) at()[m * 3 + axis] = 0
      for (const other of this.axes) {
        if (other === axis) continue
        const [p, q] = [on.twin(other, a), on.twin(other, b)]
        on.twins.get(other)[m] = p >= 0 && q >= 0 ? (known.get(keyOf(p, q)) ?? -1) : -1
      }
    }
    for (const f of faces) {
      const own = on.listOf(f)
      const middle = own.flatMap((c, n) => (on.twin(axis, on.corners[c]) === on.corners[c] ? [n] : []))
      if (middle.length !== 2 || middle[1] - middle[0] < 2 || (middle[0] === 0 && middle[1] === own.length - 1)) continue
      const halves = [own.slice(middle[0], middle[1] + 1), [...own.slice(middle[1]), ...own.slice(0, middle[0] + 1)]].map((part) => [part.map((c) => on.corners[c]), on.uvs && part.map(on.uvAt)])
      on.dropFace(f)
      for (const [points, uvs] of halves) {
        on.addFace(points, uvs, f)
        for (const i of points) out.add(i)
      }
    }
    return out
  }
}

// The tags that only say what the last change made, or what lies round that ("around"): nothing that a face says of itself.
export const PASSING = [NEW, FRESH, 'around', 'around!']

// kindsOf gives the faces of one look and the same tags one number.
export function kindsOf({ faces, looks, tags }) {
  const known = new Map()
  return Int32Array.from(faces, (_, f) => {
    const own = tags?.[f]?.filter((tag) => !PASSING.includes(tag))
    const key = JSON.stringify([looks?.[f] ?? null, own?.length ? own : null])
    if (!known.has(key)) known.set(key, known.size)
    return known.get(key)
  })
}

const long = (x, y, z) => Math.sqrt(x * x + y * y + z * z) // which every browser reckons to the same last bit

// What is asked some hundred thousand times for one print is written into these, so that nothing has to be made for it.
const [ONE, TWO, THREE, FOUR, MIDDLE] = Array.from({ length: 5 }, () => new Float64Array(3))
const FACE = new Float64Array(6)

// alike is how much two faces still look the way of the two before them, at the least.
const alike = () => Math.min(dot(ONE, THREE), dot(ONE, FOUR), dot(TWO, THREE), dot(TWO, FOUR))

function toUnit(v) {
  const size = long(v[0], v[1], v[2]) || 1
  for (let k = 0; k < 3; k++) v[k] /= size
}

// facing writes where a face looks into `out`, and where there is room for it after that the same as long as twice its area.
function facing(on, f, p, out) {
  const from = on.first[f]
  let x
  let y
  let z
  if (on.sides[f] === 3) {
    const { corners } = on
    const [a, b, c] = [corners[from] * 3, corners[from + 1] * 3, corners[from + 2] * 3]
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    x = uy * vz - uz * vy
    y = uz * vx - ux * vz
    z = ux * vy - uy * vx
  } else [x, y, z] = on.areaOf(f, p)
  const size = long(x, y, z) || 1
  out[0] = x / size
  out[1] = y / size
  out[2] = z / size
  if (out.length < 6) return
  out[3] = x
  out[4] = y
  out[5] = z
}

// cot is how wide a corner is, at b between a and c, as its cotangent.
export function cot(p, a, b, c) {
  const [i, j, k] = [a * 3, b * 3, c * 3]
  const [ux, uy, uz] = [p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]]
  const [vx, vy, vz] = [p[k] - p[j], p[k + 1] - p[j + 1], p[k + 2] - p[j + 2]]
  return (ux * vx + uy * vy + uz * vz) / Math.max(long(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), 1e-30)
}

const turnedTo = (p, a, b, c, out) => turnedFrom(p[a * 3], p[a * 3 + 1], p[a * 3 + 2], p, b, c, out)

// turnedFrom writes where a triangle from a place to two points looks into `out`, and answers twice its area.
function turnedFrom(x, y, z, p, b, c, out) {
  const [i, j] = [b * 3, c * 3]
  const [ux, uy, uz] = [p[i] - x, p[i + 1] - y, p[i + 2] - z]
  const [vx, vy, vz] = [p[j] - x, p[j + 1] - y, p[j + 2] - z]
  const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  const size = long(nx, ny, nz)
  out[0] = nx / (size || 1)
  out[1] = ny / (size || 1)
  out[2] = nz / (size || 1)
  return size
}
