// fit.js: makes the mesh of a surface (surface.js) finer or coarser in one place while brushes work on it. Long edges are
// cut in halves, short ones drawn together, and edges turned until the triangles are as even as they get; a closed body
// stays closed. What a face says of its look and its tags keeps its border, a sharp edge and an open rim keep their line,
// and a seam of the uvs stays one.
//
// With surface.twins, a list for each axis that says which point mirrors which, all is done on every side at once, so that
// a body that is the same on both sides stays so to the last bit. No triangle then goes across the middle.
import { FRESH, NEW } from './select.js'
import { RAD } from './vec.js'

const LONG = 4 / 3 // of the length that is wanted: an edge longer than that is cut
const SHORT = 1 / 2 // and one shorter than that is drawn together
const SHARP = Math.cos(50 * RAD) // an edge that turns by more keeps its place
const PASSES = 24
const STAYS = 0.005 // of its length: how far a surface may move where a long edge is turned

// fit works round some points until each edge is about as long as want(a, b) says: 0 leaves an edge as it is, and least is
// the shortest that it says. coarser says which edges may go: those between points for which it is true. `place(i)` is told of each point that is new, and stands
// it where it has to be. It gives the points that it has touched.
// skins are the places of the points with their normals, where there is more than one of each: the ground and what it is now.
export function fit(surface, seeds, want, { least = 0, coarser = null, place = surface.place, most = Infinity, skins = null } = {}) {
  const work = new Work(surface, place, skins)
  work.short = least * 2
  const all = new Set()
  let list = seeds.filter((i) => !surface.gone[i])
  for (let pass = 0; pass < PASSES; pass++) {
    for (const axis of work.axes) {
      const cut = work.seam(axis, list)
      for (const i of cut) all.add(i)
      if (cut.size) list = [...new Set([...list, ...cut])]
    }
    const long = work.edges(list, (a, b, far) => {
      if (far <= least * LONG) return 0
      const to = want(a, b)
      return to > 0 && far > to * LONG ? far : 0
    })
    if (!long.length) break
    const touched = new Set()
    for (const { a, b } of long) {
      if (surface.whole > most) return { points: all, full: true }
      work.split(a, b, touched)
    }
    work.even(touched)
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

export class Work {
  constructor(surface, place, skins) {
    this.on = surface
    this.place = place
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
    const { points } = this.on
    for (let k = 0; k < 3; k++) {
      const [a, b] = [points[i * 3 + k], points[j * 3 + k]].map((n) => Math.round((this.on.twins?.has(k) ? Math.abs(n) : n) / this.tiny))
      if (a !== b) return a < b
    }
    return i < j
  }

  // edges are those round some points for which much(a, b, far) is above 0, the greatest first.
  edges(list, much) {
    const { on } = this
    const out = []
    const known = new Set()
    const look = (a, b) => {
      const p = on.points
      const n = much(a, b, Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]))
      if (!(n > 0)) return
      const key = a < b ? a * 0x4000000 + b : b * 0x4000000 + a
      if (known.has(key)) return
      known.add(key)
      const [low, high] = this.lower(a, b) ? [a, b] : [b, a]
      out.push({ a: low, b: high, much: Number(n.toPrecision(7)) })
    }
    for (const i of list) {
      if (on.gone[i]) continue
      for (let c = on.head[i]; c >= 0; c = on.next[c]) {
        look(i, on.corners[on.after(c)])
        if (on.rim[i]) look(on.corners[on.before(c)], i)
      }
    }
    return out.sort((x, y) => y.much - x.much || (x.a !== y.a ? (this.lower(x.a, y.a) ? -1 : 1) : x.b === y.b ? 0 : this.lower(x.b, y.b) ? -1 : 1))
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

  // pair has new points know which mirrors which, and stand so to the last bit.
  pair(came) {
    const { on, axes } = this
    axes.forEach((axis, n) => came.forEach((i, g) => i >= 0 && (on.twins.get(axis)[i] = came[g ^ (1 << n)])))
    const [first] = came
    if (!axes.length || first < 0) return
    for (const data of this.skins.flatMap((skin) => skin.map((at) => at()))) {
      axes.forEach((axis, n) => came[1 << n] === first && (data[first * 3 + axis] = 0))
      came.forEach((i, g) => {
        if (g && i >= 0 && i !== first) for (let k = 0; k < 3; k++) data[i * 3 + k] = (g >> axes.indexOf(k)) & 1 && axes.includes(k) ? -data[first * 3 + k] : data[first * 3 + k]
      })
    }
  }

  // ---- cutting

  split(a, b, touched) {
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
        return this.halve(p, q, touched)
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

  // cutRound cuts all faces round some points in triangles: only those can be drawn together.
  cutRound(points, touched) {
    const { on } = this
    for (const i of points) {
      const faces = new Set()
      for (let c = on.head[i]; c >= 0; c = on.next[c]) if (on.sides[on.owner[c]] > 3) faces.add(on.owner[c])
      for (const f of faces) this.cutFace(f, touched)
    }
  }

  // halve cuts an edge between two triangles, or at a rim, in its middle.
  halve(a, b, touched) {
    const { on } = this
    const sides = [on.edgeAt(a, b), on.edgeAt(b, a)]
    const m = on.addPoint(a, b, 0.5)
    on.rim[m] = sides.some((c) => c < 0) ? 1 : 0
    this.curve(m, a, b, sides)
    this.place(m)
    for (const c of sides) {
      if (c < 0) continue
      const [d, e] = [on.after(c), on.before(c)]
      const [y, z] = [on.corners[d], on.corners[e]]
      const middle = on.uvs && [0, 1].map((k) => (on.uvs[c * 2 + k] + on.uvs[d * 2 + k]) / 2)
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
    on.cut = true
    on.changed?.push(on.owner[c])
  }

  // curve moves a new point from the middle of its edge to where the round skin goes that the normals of its ends tell of,
  // so that a coarse ball that is made finer does not stay a stone with flat sides. What is flat stays flat, up to a sharp
  // edge.
  curve(m, a, b, sides) {
    const { on } = this
    if (on.of.crease === 0 || sides.some((c) => c < 0)) return
    const faces = sides.map((c) => on.owner[c])
    for (const [at, looks] of this.skins) {
      const [p, n] = [at(), looks()]
      const [one, two] = faces.map((f) => unit(on.areaOf(f, p)))
      if (dot(one, two) < SHARP) continue
      const middle = unit([0, 1, 2].map((k) => one[k] + two[k]))
      const [u, v] = [this.lookOf(a, p, n, middle), this.lookOf(b, p, n, middle)]
      let [up, down] = [0, 0]
      for (let k = 0; k < 3; k++) {
        const along = p[b * 3 + k] - p[a * 3 + k]
        up += along * u[k]
        down += along * v[k]
      }
      const now = unit([0, 1, 2].map((k) => u[k] + v[k]))
      for (let k = 0; k < 3; k++) {
        p[m * 3 + k] += (down * v[k] - up * u[k]) / 8
        n[m * 3 + k] = now[k]
      }
    }
  }

  // lookOf is the normal of a point as faces that look one way have it: at a sharp edge that is of those alone that lie on
  // the same side of it.
  lookOf(i, p, n, middle) {
    const { on } = this
    const sum = [0, 0, 0]
    let all = true
    for (let c = on.head[i]; c >= 0; c = on.next[c]) {
      const area = on.areaOf(on.owner[c], p)
      if (dot(unit(area), middle) > SHARP) {
        const [y, z] = [on.corners[on.after(c)] * 3, on.corners[on.before(c)] * 3]
        const [d, e] = [y, z].map((j) => [0, 1, 2].map((k) => p[j + k] - p[i * 3 + k]))
        // By how wide it is there, so that it does not matter in how many triangles a face was cut.
        const much = Math.acos(Math.min(1, Math.max(-1, dot(unit(d), unit(e))))) * Math.sqrt(dot(area, area))
        for (let k = 0; k < 3; k++) sum[k] += area[k] * much
      } else if (dot(area, area) > 0) all = false
    }
    return all ? [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]] : unit(sum)
  }

  // ---- turning edges

  // even turns the edges round some points while that makes their triangles more even.
  even(touched) {
    for (let pass = 0; pass < 6; pass++) {
      const list = this.edges(touched, (a, b) => this.bad(a, b))
      let turned = 0
      for (const { a, b } of list) {
        if (!(this.bad(a, b) > 0)) continue
        const images = this.images(a, b)
        if (images.some((one) => one && !(this.bad(...one) > 0))) continue
        this.together(a, b, (p, q) => (this.bad(p, q) > 0 ? this.turn(p, q, touched) : -1))
        turned++
      }
      if (!turned) return
    }
  }

  // bad is above 0 for an edge that is better turned: when the two corners across from it are wider than half a round.
  bad(a, b) {
    const { on } = this
    const [c, d] = [on.edgeAt(a, b), on.edgeAt(b, a)]
    if (c < 0 || d < 0 || on.sides[on.owner[c]] !== 3 || on.sides[on.owner[d]] !== 3 || this.border(c, d)) return 0
    if (this.axes.some((axis) => on.twin(axis, a) === a && on.twin(axis, b) === b)) return 0
    const [y, z] = [on.corners[on.before(c)], on.corners[on.before(d)]]
    if (y === z) return 0
    const p = on.points
    const wide = cot(p, a, y, b) + cot(p, b, z, a)
    if (wide > -1e-4 || on.edgeAt(y, z) >= 0 || on.edgeAt(z, y) >= 0) return 0
    const [one, two] = [normal(p, a, b, y), normal(p, b, a, z)]
    if (dot(one, two) < SHARP) return 0
    // A turn cuts across what is round there. Where the mesh is as fine as it gets that is nothing; a long edge is turned
    // only where the surface stays.
    const up = [0, 1, 2].map((k) => one[k] + two[k])
    const off = Math.abs([0, 1, 2].reduce((sum, k) => sum + (p[a * 3 + k] + p[b * 3 + k] - p[y * 3 + k] - p[z * 3 + k]) * up[k], 0)) / 4
    const far = Math.sqrt(far2(p, a, b))
    if (far > this.short && off > STAYS * far) return 0
    const [three, four] = [normal(p, a, z, y), normal(p, z, b, y)]
    if (dot(three, four) < SHARP || Math.min(dot(one, three), dot(one, four), dot(two, three), dot(two, four)) < 0.3) return 0
    return Math.min(-wide, 1e6)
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
      if (d < 0 || this.border(c, d) || dot(unit(on.areaOf(on.owner[c], on.points)), unit(on.areaOf(on.owner[d], on.points))) < SHARP) out.push(n)
      const back = on.before(c)
      if (on.edgeAt(i, on.corners[back]) < 0) out.push(on.corners[back])
    }
    return out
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
          const was = unit(on.areaOf(f, on.points))
          const now = normalAt(at, on.points, y, z)
          if (now[3] < 1e-14 || dot(was, now) < 0.5) return -1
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
    for (const { wide, data } of on.layers.values()) for (let k = 0; k < wide; k++) data[b * wide + k] = data[a * wide + k] * (1 - to) + data[b * wide + k] * to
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
const PASSING = [NEW, FRESH, 'around', 'around!']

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

const far2 = (p, a, b) => (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = ([x, y, z]) => {
  const size = Math.hypot(x, y, z) || 1
  return [x / size, y / size, z / size]
}

// cot is how wide a corner is, at b between a and c, as its cotangent.
function cot(p, a, b, c) {
  const [ux, uy, uz] = [p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]]
  const [vx, vy, vz] = [p[c * 3] - p[b * 3], p[c * 3 + 1] - p[b * 3 + 1], p[c * 3 + 2] - p[b * 3 + 2]]
  return (ux * vx + uy * vy + uz * vz) / Math.max(Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), 1e-30)
}

const normal = (p, a, b, c) => normalAt([p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], p, b, c)

// normalAt is the normal of a triangle from a place to two points, and after it twice its area.
function normalAt([x, y, z], p, b, c) {
  const [ux, uy, uz] = [p[b * 3] - x, p[b * 3 + 1] - y, p[b * 3 + 2] - z]
  const [vx, vy, vz] = [p[c * 3] - x, p[c * 3 + 1] - y, p[c * 3 + 2] - z]
  const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  const size = Math.hypot(nx, ny, nz)
  return [nx / (size || 1), ny / (size || 1), nz / (size || 1), size]
}
