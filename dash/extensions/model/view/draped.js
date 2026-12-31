// draped.js: a light mesh as it lies on its sculpt: its edges and faces are straight, and go through what is round. Drawn over the
// sculpt they follow its surface, so that all of them are seen wherever that looks at the eye, however large the faces are. The
// corners stay where they are. What was worked out of an edge or a face is kept until one of its corners moves.
import { triangles } from '../geo/body.js'
import { netOf } from '../geo/net.js'
import { add, distance, dot, mul, sub, unit } from '../geo/vec.js'

const LINES = [[1500, 6], [6000, 4], [15_000, 2]] // up to so many edges, in how many pieces each is drawn
const FIELDS = [[200, 6], [1500, 3], [6000, 2]] // and up to so many faces, in how many rows
const FINE = 6 // of what is just being laid
const finely = (steps, many) => steps.find(([most]) => many <= most)?.[1] ?? 1

export class Draped {
  // beneath is the sculpt (beneath.js).
  constructor(beneath) {
    this.beneath = beneath
    this.key = null
  }

  // take has it be about a mesh, whose points are at some places now. Of a large one that is new not all is worked out at once: until
  // that much time is over, and the rest is straight for the moment. left says that there is such a rest.
  take(of, points, { most = Infinity } = {}) {
    const { beneath } = this
    if (this.of !== of || this.key !== beneath.key) Object.assign(this, { of, key: beneath.key, edges: [], faces: [], corners: [], net: netOf(of) })
    Object.assign(this, { points, left: false, until: performance.now() + most })
    this.pieces = finely(LINES, this.net.edges.length)
    this.rows = finely(FIELDS, of.faces.length)
  }

  at = (i) => [this.points[i * 3], this.points[i * 3 + 1], this.points[i * 3 + 2]]

  // lifted is a corner with how it lies on the sculpt: { p, off, looks }, off being how far beside it. i is which point of the mesh
  // it is, if it is one.
  lifted(p, look, i = null) {
    let near = i === null ? null : this.corners[i]
    if (!near || !same(near.p, p)) {
      near = { p, ...this.beneath.ground.near(p) }
      if (i !== null) this.corners[i] = near
    }
    return { p, off: sub(p, near.at), look, looks: dot(near.looks, look) > 0 ? near.looks : look }
  }

  // isLate says that no more is to be worked out for now.
  get isLate() {
    if (performance.now() < this.until) return false
    return (this.left = true)
  }

  // between is a place on the way between corners, as much of each as parts say, on the surface that both lie on.
  between(corners, parts) {
    const sum = (what) => corners.reduce((out, one, i) => add(out, mul(one[what], parts[i])), [0, 0, 0])
    const p = sum('p')
    const look = sum('look')
    const near = this.beneath.ground.near(p, corners.reduce((most, one) => Math.max(most, distance(one.p, p)), 0))
    // In a thin wall the other side may be nearer.
    if (dot(near.looks, look) <= 0) return { p, looks: look }
    return { p: add(near.at, sum('off')), looks: near.looks }
  }

  lookOf = (faces) => unit(faces.reduce((sum, f) => add(sum, this.net.looks[f]), [0, 0, 0]))

  // line is an edge as lines of six numbers, and where the surface looks at the ends of each: { list, looks }.
  line(e) {
    const { a, b, faces } = this.net.edges[e]
    const [from, to] = [this.at(a), this.at(b)]
    const kept = this.edges[e]
    if (kept?.pieces === this.pieces && same(kept.from, from) && same(kept.to, to)) return kept
    const look = this.lookOf(faces)
    if (this.pieces === 1 || this.isLate) return { list: [...from, ...to], looks: [...look, ...look] }
    return (this.edges[e] = { from, to, pieces: this.pieces, ...this.laid([from, to], look, this.pieces, [a, b]) })
  }

  // laid is a line from place to place in so many pieces, on a surface that looks that way there.
  laid([from, to], look, pieces, ids = []) {
    const ends = [from, to].map((p, n) => this.lifted(p, look, ids[n]))
    const way = [{ p: from, looks: ends[0].looks }, ...Array.from({ length: pieces - 1 }, (_, k) => this.between(ends, [1 - (k + 1) / pieces, (k + 1) / pieces])), { p: to, looks: ends[1].looks }]
    const [list, looks] = [[], []]
    for (let k = 1; k < way.length; k++) {
      list.push(...way[k - 1].p, ...way[k].p)
      looks.push(...way[k - 1].looks, ...way[k].looks)
    }
    return { list, looks }
  }

  // along is a line from place to place that stays on the surface between them.
  along = (points, closed = false) => {
    const out = [points[0]]
    points.forEach((from, i) => {
      const to = points[i + 1] ?? (closed ? points[0] : null)
      if (!to) return
      const { list } = this.laid([from, to], this.lookAt([from, to]), FINE)
      for (let k = 3; k < list.length; k += 6) out.push(list.slice(k, k + 3))
    })
    return closed ? out.slice(0, -1) : out
  }

  // over is a face of these corners as triangles, which is none of the mesh yet.
  over = (corners) => this.spread(corners, this.lookAt(corners), FINE)

  // lookAt is where the surface looks between some places.
  lookAt = (places) => this.beneath.ground.near(places.reduce(add, [0, 0, 0]).map((n) => n / places.length)).looks

  // lines are some edges for linesOf (shown.js).
  lines(ids) {
    const all = Array.from(ids, (e) => this.line(e))
    return { list: joined(all, 'list'), looks: joined(all, 'looks') }
  }

  // dots are some points for it.
  dots(ids) {
    const all = Array.from(ids, (i) => ({ p: [...this.at(i), ...this.at(i)], look: this.lookOf(this.net.around(i)) }))
    return { list: Float32Array.from(all.flatMap(({ p }) => p)), looks: Float32Array.from(all.flatMap(({ look }) => [...look, ...look])) }
  }

  // field is a face as triangles, nine numbers each.
  field(f, rows = this.rows) {
    const face = this.of.faces[f]
    const at = face.map(this.at)
    const kept = this.faces[f]
    if (kept?.rows === rows && kept.at.every((p, k) => same(p, at[k]))) return kept.places
    if (rows === 1 || this.isLate) return triangles(at.flat(), at.map((_, i) => i)).flatMap((i) => at[i])
    const places = this.spread(at, this.net.looks[f], rows, face)
    this.faces[f] = { at, rows, places }
    return places
  }

  // spread is a face of these corners in so many rows, on a surface that looks that way there.
  spread(at, look, rows, ids = []) {
    const all = at.map((p, n) => this.lifted(p, look, ids[n]))
    const cut = at.length === 4 ? null : triangles(at.flat(), at.map((_, i) => i))
    const fours = cut ? Array.from({ length: cut.length / 3 }, (_, t) => cut.slice(t * 3, t * 3 + 3).map((i) => all[i])) : [all]
    const out = []
    for (const corners of fours) {
      const last = corners[3] ?? corners[2] // a triangle is one of which two are in one place
      const grid = Array.from({ length: (rows + 1) ** 2 }, (_, n) => {
        const [s, t] = [(n % (rows + 1)) / rows, Math.floor(n / (rows + 1)) / rows]
        return this.between([corners[0], corners[1], corners[2], last], [(1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t]).p
      })
      for (let j = 0; j < rows; j++) for (let i = 0; i < rows; i++) {
        const [a, b, c, d] = [j * (rows + 1) + i, j * (rows + 1) + i + 1, (j + 1) * (rows + 1) + i + 1, (j + 1) * (rows + 1) + i].map((n) => grid[n])
        out.push(...a, ...b, ...c, ...a, ...c, ...d)
      }
    }
    return out
  }
}

const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2]
function joined(all, key) {
  const out = new Float32Array(all.reduce((sum, one) => sum + one[key].length, 0))
  let n = 0
  for (const one of all) out.set(one[key], n), (n += one[key].length)
  return out
}
