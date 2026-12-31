// cut.js: what cuts the faces of a body in more of them and leaves its form as it is: across a ring of faces, along a plane,
// each face in four, from point to point, in triangles. The faces beside a cut get the new points into their outline, so that
// nothing comes open.
import { cut, pointOf, triangles } from '../body.js'
import { capped, crossesItself, spanOf } from '../cap.js'
import { AROUND, BARE, Draft, NEW, fail, lookOf, middleOf, plain, rimsOf, someEdges, someFaces, somePoints, square } from '../draft.js'
import { farFrom, netOf, ringOf } from '../net.js'
import { wayOf } from '../select.js'
import { say } from '../told.js'
import { boxOf, clamp, cross, dot, sub } from '../vec.js'

const mixed = (a, b, t) => a.map((n, k) => n + (b[k] - n) * t)

// Cuts are the new points on the edges of a body, of a draft.
class Cuts {
  constructor(draft) {
    this.draft = draft
    this.net = netOf(draft.of)
    this.on = new Map() // edge -> [{ t, id }]: t from its lower point to its higher one
  }

  // cut puts a point on an edge, a part t of the way from the point `from` to its other one.
  cut(e, from, t) {
    const { a, b } = this.net.edges[e]
    const { points } = this.draft.of
    const at = from === a ? t : 1 - t
    const id = this.draft.point(mixed(pointOf(points, a), pointOf(points, b), at), [a, 1 - at, b, at])
    if (!this.on.has(e)) this.on.set(e, [])
    const list = this.on.get(e)
    list.push({ t: at, id })
    list.sort((one, two) => one.t - two.t)
    return id
  }

  // side gives the new points on a side of a face, in the order in which the face has them, each { id, uv }.
  side(f, i) {
    const { of } = this.draft
    const face = of.faces[f]
    const list = this.on.get(this.net.sides(f)[i])
    if (!list) return []
    const next = (i + 1) % face.length
    const up = face[i] < face[next]
    const out = list.map(({ t, id }) => ({ id, uv: of.uvs ? mixed(uvOf(of, f, i), uvOf(of, f, next), up ? t : 1 - t) : [0, 0] }))
    return up ? out : out.reverse()
  }

  // ring is the outline of a face with the new points in it, each { id, uv, corner }: corner is its place in the face as it was.
  ring(f) {
    return this.draft.of.faces[f].flatMap((id, i) => [{ id, uv: uvOf(this.draft.of, f, i), corner: i }, ...this.side(f, i)])
  }

  touches = (f) => this.net.sides(f).some((e) => this.on.has(e))

  // keep puts a face in as it was, but for new points on its sides.
  keep(f, is = 0) {
    if (this.touches(f)) put(this.draft, this.ring(f), f, is)
    else this.draft.keep(f, is)
  }
}

const uvOf = (of, f, i) => (of.uvs ? [of.uvs[f][i * 2], of.uvs[f][i * 2 + 1]] : [0, 0])
const put = (draft, ring, f, is) => draft.face(ring.map(({ id }) => id), ring.flatMap(({ uv }) => uv), f, is)

// ---- a loop --------------------------------------------------------------------------------------------------

export const loopcut = {
  label: 'Loop cut',
  about: 'cuts a band of four-cornered faces across, all round the body: rows to pull, move and bend. Two of them near an edge keep it crisp under subdivide. With more than one the bands between them are "new", those beside them "around"',
  fields: {
    near: { kind: 'point', place: true, of: null, needed: true, about: 'a place on or near one of the edges that are cut across: to cut a pillar in rings, a place on one of its upright edges' },
    count: { kind: 'count', of: 1, min: 1, max: 64, about: 'how many cuts' },
    here: { kind: 'flag', of: false, about: 'has a single cut go through that very place, in place of the middle' },
    slide: { kind: 'factor', of: 0, min: -0.98, max: 0.98, about: 'moves them along: towards 1 to the end of the edge that is nearer to the place, towards -1 to the other' },
    spread: { kind: 'part', of: null, about: 'with more than one: how much of the edge lies between the first and the last, 0.9 has them near both ends; when left out they are even' },
  },
  make: (of, { near, count, here, slide, spread }) => {
    const net = netOf(of)
    if (!net.edges.length) fail('it has no edges')
    let start = 0
    let least = Infinity
    net.edges.forEach((edge, e) => {
      const d = farFrom(of.points, edge, near)
      if (d < least - 1e-9) [start, least] = [e, d]
    })
    const { edges, faces } = ringOf(of, start)
    if (!faces.length) fail(`the edge nearest to that place, between ${sayEdge(of, net, start)}, has no four-cornered face beside it to cut across: choose another place, or take knife`)
    if (here && count > 1) fail('here is for one cut: say spread or slide for more')
    const { a, b } = net.edges[start]
    const [from, to] = [pointOf(of.points, a), pointOf(of.points, b)]
    const way = sub(to, from)
    const at = clamp(dot(sub(near, from), way) / dot(way, way), 0, 1)
    if (here && (at < 0.002 || at > 0.998)) fail(`that place is at the end of the edge between ${sayEdge(of, net, start)}: there is nothing to cut`)
    if (slide && Math.abs(at - 0.5) < 0.01) fail('that place is in the middle of the edge, so slide does not know which end it goes to: put it nearer to one')
    // Told from the end that slide goes to.
    let list = here ? [at] : Array.from({ length: count }, (_, k) => (spread === null || count === 1 ? (k + 1) / (count + 1) : 0.5 + spread * (k / (count - 1) - 0.5)))
    if (list.at(-1) > 0.9999 || (count > 1 && list[1] - list[0] < 1e-4)) fail('spread has to be above 0 and below 1')
    const sign = at > 0.5 ? 1 : -1
    const by = slide * sign
    list = list.map((t) => (by > 0 ? t + by * (1 - list.at(-1)) : t + by * list[0]))
    say({ faces: faces.length, edges: edges.length })

    const draft = new Draft(of)
    const cuts = new Cuts(draft)
    // Which end of each edge is the one that the first has at its beginning.
    let begins = new Map([[start, a]])
    const across = (f, e, next) => {
      const face = of.faces[f]
      const i = net.sides(f).indexOf(e)
      begins.set(next, face[i] === begins.get(e) ? face[(i + 3) % 4] : face[(i + 2) % 4])
    }
    const first = edges.indexOf(start)
    for (let k = first; k < edges.length - 1; k++) across(faces[k], edges[k], edges[k + 1])
    for (let k = first; k > 0; k--) across(faces[k - 1], edges[k], edges[k - 1])
    for (const e of edges) for (const t of list) cuts.cut(e, begins.get(e), t)
    const own = new Map(faces.map((f, k) => [f, edges[k]]))
    of.faces.forEach((_, f) => {
      if (!own.has(f)) return cuts.keep(f)
      const i = net.sides(f).indexOf(own.get(f))
      const corner = (k) => ({ id: of.faces[f][(i + k) % 4], uv: uvOf(of, f, (i + k) % 4) })
      const side = (k) => cuts.side(f, (i + k) % 4)
      const [low, high] = [[corner(0), ...side(0), corner(1)], [corner(3), ...side(2).reverse(), corner(2)]]
      for (let k = 0; k < low.length - 1; k++) {
        const ring = [low[k], low[k + 1], ...(k === low.length - 2 ? side(1) : []), high[k + 1], high[k], ...(k === 0 ? side(3) : [])]
        put(draft, ring, f, count === 1 || (k > 0 && k < count) ? NEW : AROUND)
      }
    })
    return draft.done()
  },
}

const sayEdge = (of, net, e) => [net.edges[e].a, net.edges[e].b].map((i) => `[${pointOf(of.points, i).map(plain).join(', ')}]`).join(' and ')

// ---- a plane -------------------------------------------------------------------------------------------------

export const knife = {
  label: 'Knife',
  about: 'cuts straight through along a plane, and takes one side away when it is told to. The face that closes the cut is "new"; without one the faces that were cut are',
  fields: {
    at: { kind: 'point', place: true, of: [0, 0, 0], about: 'a place that the plane goes through' },
    way: { kind: 'way', of: 'up', about: 'which way the plane looks: up is a level cut' },
    keep: { kind: 'choice', of: 'both', from: ['both', 'ahead', 'behind'], about: 'what stays: all of it, only what lies ahead of the plane, where it looks, or only what lies behind it' },
    close: { kind: 'flag', of: true, about: 'closes the hole where a side was taken away' },
    select: { kind: 'select', of: null, about: 'cuts only these faces; when left out all' },
  },
  make: (of, { at, way, keep, close, select }) => {
    if (select && keep !== 'both') fail('select cuts some faces only, so no side can be taken away: leave out select or keep')
    const { body, met } = parted(of, at, wayOf(way), { keep, close, only: select ? new Set(someFaces(of, select)) : null })
    say({ faces: met })
    return body
  },
}

// How near to a plane a point lies on it, against the size of the body.
export const NEAR = 1e-6

// parted is a body cut along a plane: { body, met }, met says how many faces were cut.
export function parted(of, at, way, { keep = 'both', close = true, only = null } = {}) {
  const net = netOf(of)
  const box = boxOf(of.points)
  const size = Math.max(...box.max.map((n, k) => n - box.min[k]), 1e-9)
  const count = of.points.length / 3
  const off = Float64Array.from({ length: count }, (_, i) => {
    const d = dot(sub(pointOf(of.points, i), at), way)
    return Math.abs(d) < size * NEAR ? 0 : d
  })
  const draft = new Draft(of)
  const cuts = new Cuts(draft)
  net.edges.forEach(({ a, b, faces }, e) => {
    if (off[a] * off[b] < 0 && (!only || faces.some((f) => only.has(f)))) cuts.cut(e, a, off[a] / (off[a] - off[b]))
  })
  const sideOf = (ring) => ring.reduce((side, { id }) => side || (id < count ? Math.sign(off[id]) : 0), 0)
  let met = 0
  const stays = (ring, f) => {
    if (keep === 'both') return true
    // One that lies in the plane goes with the side that it bounds.
    const side = sideOf(ring) || -Math.sign(dot(net.looks[f], way))
    return keep === 'ahead' ? side > 0 : side < 0
  }
  of.faces.forEach((face, f) => {
    const whole = !cuts.touches(f) && !(face.some((i) => off[i] > 0) && face.some((i) => off[i] < 0))
    if (whole || (only && !only.has(f))) {
      const ring = cuts.ring(f)
      if (stays(ring, f)) put(draft, ring, f)
      return
    }
    draft.look = net.looks[f]
    const parts = split(cuts.ring(f), (id) => (id < count ? off[id] : 0), cross(net.looks[f], way), draft)
    if (parts.length > 1) met++
    for (const ring of parts) if (stays(ring, f)) put(draft, ring, f, keep === 'both' && parts.length > 1 ? NEW : 0)
  })
  if (keep === 'both' && !met) fail(missesSay(off))
  if (keep !== 'both' && !off.some((d) => (keep === 'ahead' ? d < 0 : d > 0))) fail(missesSay(off))
  if (keep !== 'both' && !draft.faces.length) fail(`nothing of it lies ${keep} of that plane`)
  if (keep === 'both' || !close) return { body: draft.done(), met }
  // The rims that are new and lie in the plane.
  const open = { ...of, points: draft.points, faces: draft.faces, uvs: null }
  const now = netOf(open)
  const inPlane = (i) => i >= count || off[i] === 0
  const was = (a, b) => a < count && b < count && net.edge(a, b) !== undefined && net.edges[net.edge(a, b)].faces.length === 1
  const rims = rimsOf(open, now.edges.flatMap(({ a, b, faces }, e) => (faces.length === 1 && inPlane(a) && inPlane(b) && !was(a, b) ? [e] : [])))
  const lines = rims.filter((rim) => rim.closed).map((rim) => rim.points)
  const look = keep === 'ahead' ? way.map((n) => -n) : way
  const [x, y] = square(look)
  const [low, wide] = spanOf(lines.flat().map((i) => [dot(draft.at(i), x), dot(draft.at(i), y)]))
  for (const { corners } of capped(draft.points, lines, look)) {
    const [i, j] = [corners[0], corners[1]]
    const beside = now.edge(i, j)
    const f = beside === undefined ? 0 : now.edges[beside].faces[0]
    draft.face(corners, corners.flatMap((c) => [(dot(draft.at(c), x) - low[0]) / wide, (dot(draft.at(c), y) - low[1]) / wide]), draft.from[f], NEW | BARE)
  }
  return { body: draft.done(), met }
}

const missesSay = (off) => `the plane does not go through it: all of it lies ${off.some((d) => d > 0) ? 'ahead of' : 'behind'} the plane, ${plain(off.reduce((least, d) => Math.min(least, Math.abs(d)), Infinity))} away at the nearest`

// split parts an outline along a plane: off(id) is how far a corner is from it, and look where the outline looks. Where it goes
// through the plane more than twice, the places where it does lie on one line, and each two of them after another have the
// face between them. What touches the plane with a corner or a side as well is cut in triangles first.
function split(ring, off, along, draft) {
  const n = ring.length
  const signs = ring.map(({ id }) => Math.sign(off(id)))
  if (!signs.includes(1) || !signs.includes(-1)) return [ring]
  const overs = signs.flatMap((s, i) => (s === 0 && signs[(i + 1) % n] * signs[(i + n - 1) % n] < 0 ? [i] : []))
  if (overs.length > 1 && overs.length === signs.filter((s) => s === 0).length) {
    const sorted = overs.map((i) => ({ i, at: dot(draft.at(ring[i].id), along) })).sort((one, two) => one.at - two.at)
    const over = new Map()
    for (let k = 0; k + 1 < sorted.length; k += 2) over.set(sorted[k].i, sorted[k + 1].i).set(sorted[k + 1].i, sorted[k].i)
    const seen = new Set()
    const out = []
    signs.forEach((s, first) => {
      if (!s || seen.has(first)) return
      const part = []
      let i = first
      do {
        part.push(ring[i])
        if (signs[i]) seen.add(i)
        else {
          i = over.get(i)
          part.push(ring[i])
        }
        i = (i + 1) % n
      } while (i !== first && part.length <= n * 2)
      out.push({ s, part })
    })
    if (overs.length === 2 || out.every(({ part }) => dot(lookOf(part.map(({ id }) => draft.at(id))), draft.look) > 0)) return out.map(({ part }) => part)
  }
  const three = cut({ points: draft.points, faces: [ring.map(({ id }) => id)], uvs: [ring.flatMap(({ uv }) => uv)] })
  const made = new Map() // the new points on the sides that two triangles share
  return three.faces.flatMap((face, t) => {
    const corners = face.flatMap((id, i) => {
      const next = (i + 1) % 3
      const [uv, to] = [three.uvs[t].slice(i * 2, i * 2 + 2), three.uvs[t].slice(next * 2, next * 2 + 2)]
      const [d, e] = [off(id), off(face[next])]
      if (d * e >= 0) return [{ id, uv, s: Math.sign(d) }]
      const [a, b] = [Math.min(id, face[next]), Math.max(id, face[next])]
      const key = `${a} ${b}`
      const k = off(a) / (off(a) - off(b))
      if (!made.has(key)) made.set(key, draft.point(mixed(draft.at(a), draft.at(b), k), [a, 1 - k, b, k]))
      return [{ id, uv, s: Math.sign(d) }, { id: made.get(key), uv: mixed(uv, to, d / (d - e)), s: 0 }]
    })
    return [1, -1].flatMap((side) => {
      const part = corners.filter(({ s }) => s === 0 || s === side)
      return part.length > 2 && part.some(({ s }) => s === side) ? [part] : []
    })
  })
}

// ---- finer, point to point, triangles ------------------------------------------------------------------------

export const divide = {
  label: 'Divide',
  about: 'cuts faces in smaller ones and keeps their form: detail where it is needed, for a brush, a limb or a dent. The small ones are "new"',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces' },
    times: { kind: 'count', of: 1, min: 1, max: 6, about: 'how often: each time every face becomes as many as it has corners' },
  },
  make: (of, { select, times }) => {
    let own = new Set(someFaces(of, select))
    let out = of
    for (let k = 0; k < times; k++) {
      const net = netOf(out)
      const draft = new Draft(out)
      const cuts = new Cuts(draft)
      const done = new Set()
      for (const f of own) for (const e of net.sides(f)) if (!done.has(e)) (done.add(e), cuts.cut(e, net.edges[e].a, 0.5))
      const next = new Set()
      const now = out
      const middled = (ring, f) => {
        const corners = ring.filter((_, i) => i % 2 === 0)
        const n = corners.length
        const middle = draft.point(middleOf(draft.points, corners.map(({ id }) => id)), corners.flatMap(({ id }) => [id, 1 / n]))
        const uv = [0, 1].map((a) => corners.reduce((sum, one) => sum + one.uv[a] / n, 0))
        for (let i = 0; i < n; i++) {
          next.add(draft.faces.length)
          put(draft, [ring[i * 2], ring[i * 2 + 1], { id: middle, uv }, ring[(i * 2 + n * 2 - 1) % (n * 2)]], f, k === times - 1 ? NEW : 0)
        }
      }
      now.faces.forEach((face, f) => {
        if (!own.has(f)) return cuts.keep(f)
        const ring = cuts.ring(f)
        const middle = middleOf(now.points, face)
        const good = face.length < 4 || face.every((i, k) => dot(lookOf([pointOf(now.points, i), pointOf(now.points, face[(k + 1) % face.length]), middle]), net.looks[f]) > 0)
        if (good) return middled(ring, f)
        // The middle of a face with a dent may lie beside it: such a one is parted in triangles first.
        const t = triangles(now.points, face)
        const inner = new Map()
        for (let i = 0; i < t.length; i += 3) {
          middled([0, 1, 2].flatMap((a) => {
            const [from, to] = [t[i + a], t[i + ((a + 1) % 3)]]
            if ((from + 1) % face.length === to) return [ring[from * 2], ring[from * 2 + 1]]
            const key = `${Math.min(from, to)} ${Math.max(from, to)}`
            const [one, two] = [ring[from * 2], ring[to * 2]]
            if (!inner.has(key)) inner.set(key, draft.point(mixed(draft.at(one.id), draft.at(two.id), 0.5), [one.id, 0.5, two.id, 0.5]))
            return [one, { id: inner.get(key), uv: mixed(one.uv, two.uv, 0.5) }]
          }), f)
        }
      })
      out = draft.done()
      own = next
    }
    return out
  },
}

export const connect = {
  label: 'Connect',
  about: 'cuts faces from point to point, or from the middle of one edge to that of the next: a new edge just where it is wanted. The faces that were cut are "new"',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which points, two or more of a face; or which edges' },
    what: { kind: 'choice', of: 'points', from: ['points', 'edges'], about: 'edges goes from the middle of each chosen edge to that of the next one of the same face' },
  },
  make: (of, { select, what }) => {
    const net = netOf(of)
    const draft = new Draft(of)
    const cuts = new Cuts(draft)
    let meant
    if (what === 'edges') {
      const made = new Set(someEdges(of, select).map((e) => cuts.cut(e, net.edges[e].a, 0.5)))
      meant = (id) => made.has(id)
    } else {
      const own = somePoints(of, select)
      meant = (id) => own[id] > 0.5
    }
    let met = 0
    // No two points get a second edge between them.
    const made = new Set()
    const taken = (a, b) => {
      const key = a < b ? `${a} ${b}` : `${b} ${a}`
      if (made.has(key) || net.edge(a, b) !== undefined) return true
      made.add(key)
      return false
    }
    of.faces.forEach((_, f) => {
      const ring = cuts.ring(f)
      const at = ring.flatMap(({ id }, i) => (meant(id) ? [i] : []))
      const parts = at.length > 1 ? chords(ring, at, net.looks[f], draft, taken) : [ring]
      if (parts.length > 1) met++
      for (const part of parts) put(draft, part, f, parts.length > 1 ? NEW : 0)
    })
    if (!met) fail(`no face has two of the ${what} that are chosen with room for an edge between them`)
    say({ cut: met })
    return draft.done()
  },
}

// chords cuts an outline from each of some corners to the next one of them, where that goes through its inside.
function chords(ring, at, look, draft, taken) {
  const n = ring.length
  const good = (part) => part.length > 2 && dot(lookOf(part.map(({ id }) => draft.at(id))), look) > 1e-12
  const out = []
  let rest = ring
  const pairs = at.length === 2 ? [[at[0], at[1]]] : at.map((i, k) => [i, at[(k + 1) % at.length]])
  for (const [i, j] of pairs) {
    if ((i + 1) % n === j || (j + 1) % n === i) continue
    const [a, b] = [rest.indexOf(ring[i]), rest.indexOf(ring[j])]
    const part = a < b ? rest.slice(a, b + 1) : [...rest.slice(a), ...rest.slice(0, b + 1)]
    const less = a < b ? [...rest.slice(b), ...rest.slice(0, a + 1)] : rest.slice(b, a + 1)
    if (!good(part) || !good(less) || !clear(part, draft, look) || !clear(less, draft, look) || taken(ring[i].id, ring[j].id)) continue
    out.push(part)
    rest = less
  }
  return [...out, rest]
}
const clear = (part, draft, look) => !crossesItself(part.map(({ id }) => draft.at(id)), look)

export const triangulate = {
  label: 'Triangles',
  about: 'cuts faces in triangles, for a game or a printer that takes no others, or for a low-poly look. It is seldom needed: what is drawn and exported is cut anyway',
  fields: { select: { kind: 'select', of: null, about: 'which faces; when left out all' } },
  make: (of, { select }) => {
    const own = select ? new Set(someFaces(of, select)) : null
    if (!own) say({ faces: of.faces.length })
    if (!own) return cut(of)
    const draft = new Draft(of)
    of.faces.forEach((face, f) => {
      if (!own.has(f) || face.length === 3) return draft.keep(f, own.has(f) ? NEW : 0)
      const three = cut({ points: of.points, faces: [face], uvs: of.uvs && [of.uvs[f]] })
      three.faces.forEach((one, i) => draft.face(one, three.uvs?.[i], f, NEW))
    })
    return draft.done()
  },
}
