// laying.js: faces that a hand lays on a sculpt, one by one: a quad by its four corners or by pulling an open edge out, a strip by a
// drag, a band round a limb or an eye, a field of faces between four sides. Corners go to points of the mesh that are near, and
// what would be laid is seen before one lets go. Each is a piece in the change `lay` (geo/ops/lay.js) of the light body, laid on
// the page first: so what cannot be laid is said at once, and what can is there at once, while the file gets it.
import { nothing } from '../~kit/html.js'
import { filled } from '../doc/fields.js'
import { body as noBody, pointOf } from '../geo/body.js'
import { CHANGES, step } from '../geo/change.js'
import { longOf } from '../geo/flow.js'
import { onto, pieceOn } from '../geo/lay.js'
import { netOf, other } from '../geo/net.js'
import { rimsOf } from '../geo/draft.js'
import { add, distance, dot, mix, mul, sub, unit } from '../geo/vec.js'
import { Group } from '../vendor/three.js'
import { FACES } from './flowing.js'
import { INKS, Pen } from './pen.js'
import { asPlace, evened, fewOf, halved } from './tracing.js'

const NEAR = 14 // px that a corner goes to a point of the mesh from, or an edge is taken from
const CLOSE = 14 // px that a strip closes from, and that something goes to the middle from
const JOINS = 2.5 // times its width: how far beyond the rim of another one a band about a place begins at that rim

// LAID are the pieces of a change `lay` by the field that says one, and PIECES what each tool lays.
export const LAID = { quad: 'Face', strip: 'Row', ring: 'Band', patch: 'Field' }
export const PIECES = { quad: 'a quad', strip: 'a strip', ring: 'a ring', round: 'a band', patch: 'a field of faces' }

// doneTo is a body after one more change over a sculpt, as the file will have it: an Error says what keeps it from being done.
export const doneTo = (of, { kind, ...said }, others) => step(of, { kind, ...filled(CHANGES[kind].fields, said) }, { others })

const rims = new WeakMap() // a body -> what of it is open

// rimOf is what of a body has faces on one side only: { points, edges, at }, at being the open edges at each of those points.
export function rimOf(of) {
  if (!rims.has(of)) {
    const { edges } = netOf(of)
    const at = new Map()
    const open = edges.map((_, e) => e).filter((e) => edges[e].faces.length === 1)
    for (const e of open) for (const i of [edges[e].a, edges[e].b]) at.has(i) ? at.get(i).push(e) : at.set(i, [e])
    rims.set(of, { points: [...at.keys()], edges: open, at })
  }
  return rims.get(of)
}

// chainOf is the shortest way along open edges from one point to another, as points; null where there is none.
export function chainOf(of, from, to) {
  const { at } = rimOf(of)
  const { edges } = netOf(of)
  const came = new Map([[from, -1]])
  let now = [from]
  while (now.length && !came.has(to)) {
    const next = []
    for (const i of now) for (const e of at.get(i) ?? []) {
      const j = other(edges[e], i)
      if (came.has(j)) continue
      came.set(j, i)
      next.push(j)
    }
    now = next
  }
  if (!came.has(to) || from === to) return null
  const out = []
  for (let i = to; i !== -1; i = came.get(i)) out.unshift(i)
  return out
}

export class Laying extends Pen {
  constructor(mesh) {
    super(mesh)
    this.corners = [] // of a quad or a field that is begun: [{ at, i }], i being the point of the mesh that one is, or -1
    this.sides = [] // of a field: the line that was drawn from each corner to the next, or null
    this.trial = null // what a press or a release would lay: { piece, made, wrong }
    this.meant = null // where the pointer has gone since that was worked out: { x, y, hit }
    this.pulled = null // the open edge under the pointer that a drag pulls out
    this.still = new Group()
    this.live = new Group()
    this.group.add(this.still, this.live)
  }

  get pen() {
    return this.own.lays
  }

  // of is the mesh as it is now, with what was just laid; an empty one where there is none.
  get of() {
    return this.mesh.of ?? (this.none ??= noBody())
  }

  // open says that something is begun, which Escape lets go of first.
  get open() {
    return this.corners.length > 0
  }

  // begun says that something is half done, which an undo takes back before all else.
  get begun() {
    return Boolean(this.drag) || this.open
  }

  // edge is about how long the edges of the mesh are, and wide how wide a strip or a band becomes.
  get edge() {
    const { of } = this
    if (this.measured?.of !== of) {
      const { edges } = netOf(of)
      const long = edges.reduce((sum, { a, b }) => sum + distance(pointOf(of.points, a), pointOf(of.points, b)), 0)
      this.measured = { of, edge: edges.length ? long / edges.length : Math.sqrt(this.beneath.area / FACES) }
    }
    return this.measured.edge
  }

  get wide() {
    return this.own.width ?? Number(this.edge.toPrecision(2))
  }

  // ---- what is near

  // corner is where one goes from under the pointer: to an open point that is near, to the middle, or to the surface.
  corner(hit, near = this.pixel(hit) * NEAR) {
    const { of } = this
    let best = null
    for (const i of rimOf(of).points) {
      const far = distance(pointOf(of.points, i), hit.at)
      if (far < Math.min(near, best?.far ?? Infinity)) best = { far, i }
    }
    if (best) return { at: pointOf(of.points, best.i), i: best.i }
    return { at: this.onMiddle(hit.at, near), i: -1 }
  }

  // edgeAt is the open edge under the pointer, or null.
  edgeAt(hit) {
    const { of } = this
    const { edges } = netOf(of)
    let best = null
    for (const e of rimOf(of).edges) {
      const [a, b] = [edges[e].a, edges[e].b].map((i) => pointOf(of.points, i))
      const middle = mix(a, b, 0.5)
      // Near its ends a corner is meant.
      const far = distance(middle, hit.at)
      if (far < Math.max(distance(a, b) * 0.32, this.pixel(hit) * 5) && far < (best?.far ?? Infinity)) best = { e, a: edges[e].a, b: edges[e].b, middle, long: distance(a, b), far }
    }
    return best
  }

  // ---- the piece that is meant

  // tried is a piece as it would lie there, with the same on the other side where that is wanted: { piece, made }, or { piece,
  // wrong } with why it cannot.
  tried(own) {
    const piece = { ...own, ...this.mesh.mirrored }
    try {
      const there = piece.patch ? rimOf(this.of).points.map((i) => pointOf(this.of.points, i)) : []
      return { piece, made: pieceOn(this.beneath.ground, piece, { there, near: piece.width ? piece.width * 0.25 : null }) }
    } catch (error) {
      return { piece, wrong: error.message }
    }
  }

  // pulledOut is the quad that an open edge makes with where the pointer took it.
  pulledOut({ a, b, middle }, hit) {
    const { of, beneath } = this
    const by = sub(hit.at, middle)
    const [one, two] = [a, b].map((i) => pointOf(of.points, i))
    const near = Math.min(this.pixel(hit) * NEAR, distance(one, two) * 0.45)
    const ends = [one, two].map((p) => {
      const place = onto(beneath.ground, add(p, by), hit.looks) ?? hit.at
      return this.corner({ ...hit, at: place }, near)
    })
    if (ends[0].i >= 0 && ends[0].i === ends[1].i) ends[1] = { at: onto(beneath.ground, add(two, by), hit.looks) ?? hit.at, i: -1 }
    return { quad: [one, two, ends[1].at, ends[0].at] }
  }

  // stripOf is a row of faces along what was drawn. From an open edge it goes on from there, as wide as that is.
  stripOf({ raw, edge, hit }) {
    const pixel = this.pixel(hit)
    const width = edge ? Number(edge.long.toPrecision(3)) : this.wide
    const long = longOf({ points: raw, closed: false })
    if (long < Math.max(width * 0.5, pixel * 6)) return null
    const gap = Math.min(Math.max(width * 0.6, pixel * CLOSE), long / 4)
    let closed = !edge && distance(raw[0], raw.at(-1)) < gap
    let points = evened(closed ? raw.slice(0, -1) : raw, closed)
    if (edge) points[0] = edge.middle
    for (const axis of this.axes) ({ points, closed } = halved(points, closed, axis, width * 0.5))
    if (!closed) {
      const end = this.edgeAt({ ...hit, at: points.at(-1) })
      if (end) points[points.length - 1] = end.middle
      for (const i of [0, points.length - 1]) points[i] = this.onMiddle(points[i], Math.max(pixel * 8, width * 0.4))
    }
    const strip = fewOf(points, { closed, near: Math.max(width * 0.1, pixel * 2) })
    return { strip, ...(closed ? { closed } : {}), width, ...this.many }
  }

  // fieldOf is a field of faces between four corners: a side that was drawn goes as it was drawn, one between two points of the
  // mesh along its open edges, any other straight over the surface.
  fieldOf(corners) {
    const { of, own } = this
    const lines = corners.map((from, n) => {
      const to = corners[(n + 1) % 4]
      if (this.sides[n]) return { path: this.sides[n], many: null }
      const chain = from.i >= 0 && to.i >= 0 ? chainOf(of, from.i, to.i) : null
      const isShort = chain && longOf({ points: chain.map((i) => pointOf(of.points, i)), closed: false }) < distance(from.at, to.at) * 3
      return isShort ? { path: chain.map((i) => pointOf(of.points, i)), many: chain.length - 1 } : { path: [from.at, to.at], many: null }
    })
    const long = lines.map(({ path }) => longOf({ points: path, closed: false }))
    // As many faces as make them as large as the rest of the mesh, where nothing that is there says it.
    const many = (a, b, said) => said ?? (lines[a].many ?? lines[b].many ? null : Math.max(1, Math.round((long[a] + long[b]) / 2 / this.edge)))
    const [along, across] = [many(0, 2, own.along), many(1, 3, own.across)]
    return { patch: lines.map(({ path }) => path), ...(along ? { along } : {}), ...(across ? { across } : {}) }
  }

  // many is how many faces go along a row or a band, where somebody says it.
  get many() {
    const { count } = this.own
    return count ? { count } : {}
  }

  // bandAt is the band round a limb that a press lays.
  bandAt(hit) {
    const ring = this.onMiddle(hit.at, this.pixel(hit) * 4)
    const way = this.wayRound(ring)
    return { ring, ...(way ? { way } : {}), width: this.wide, ...this.many }
  }

  // bandAbout is what a drag from the middle of an eye outward to a place would lay: a band of its own, or one that begins at the
  // rim of another one round there, with the points of that.
  bandAbout(middle, hit) {
    const radius = Number(distance(middle, hit.at).toPrecision(3))
    if (!(radius > this.pixel(hit) * 4)) return null
    const width = this.own.width ?? Number(Math.min(this.edge, radius).toPrecision(2))
    const rim = this.rimAbout(middle, radius, width)
    if (!rim) return this.tried({ ring: middle, radius, width, ...this.many })
    const { beneath } = this
    const change = { kind: 'extrude', select: { rim: asPlace(rim.at, this.edge / 4) }, by: Number(Math.max(rim.gap, width * 0.3).toPrecision(2)), on: beneath.name, ...this.mesh.mirrored }
    try {
      const { of } = this
      const next = doneTo(of, change, beneath.others)
      const points = Array.from({ length: next.points.length / 3 }, (_, i) => pointOf(next.points, i))
      return { change, next, made: { points, faces: next.faces.slice(of.faces.length) }, many: rim.many }
    } catch (error) {
      return { change, wrong: error.message }
    }
  }

  // rimAbout is the open rim that goes round a place, from which faces go on toward one that is so far from there: { at, gap, many },
  // gap being how far beyond it that is, and less than nothing where that is on the faces of the other one, by no more than a width.
  rimAbout(middle, radius, width) {
    const { of } = this
    const net = netOf(of)
    const { looks } = this.beneath.ground.near(middle)
    const x = unit(sub([1, 0, 0], mul(looks, looks[0])), unit(sub([0, 1, 0], mul(looks, looks[1]))))
    const y = [looks[1] * x[2] - looks[2] * x[1], looks[2] * x[0] - looks[0] * x[2], looks[0] * x[1] - looks[1] * x[0]]
    let best = null
    for (const { points, closed } of rimsOf(of)) {
      if (!closed) continue
      const places = points.map((i) => pointOf(of.points, i))
      const flat = places.map((p) => [dot(sub(p, middle), x), dot(sub(p, middle), y)])
      const turns = flat.reduce((sum, b, i) => {
        const a = flat[(i || flat.length) - 1]
        return sum + Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])
      }, 0)
      if (Math.abs(Math.abs(turns) - Math.PI * 2) > 0.5) continue
      const far = places.reduce((sum, p) => sum + distance(p, middle), 0) / places.length
      // Its faces lie within it where it goes on outward, and round it where there is a hole.
      const [f] = net.edges[net.edge(points[0], points[1])].faces
      const isOutward = distance(net.middles[f], middle) < distance(mix(places[0], places[1], 0.5), middle)
      const gap = isOutward ? radius - far : far - radius
      if (gap > -width && gap < width * JOINS && Math.abs(gap) < Math.abs(best?.gap ?? Infinity) && (isOutward || gap < far * 0.8)) best = { at: places[0], gap, many: points.length }
    }
    return best
  }

  // ---- drawn

  work() {
    if (!this.beneath.ground) return
    this.standing()
    if (this.stale) (this.stale = false), (this.fresh = true)
    if (this.meant) this.aim()
    if (this.fresh) this.sketch()
  }

  sketch() {
    this.fresh = false
    const { drag, corners, trial, pulled, at, of } = this
    const { along } = this.mesh.draped
    const [lines, dots, faces] = [[], [], []]
    const both = (points, how) => {
      for (const one of [points, ...this.others(points)]) lines.push({ points: one, ...how })
    }
    if (trial?.made) {
      const { made } = trial // on both sides, where the same lies there
      faces.push({ corners: made.faces.map((face) => face.map((i) => made.points[i])), colour: INKS.trial, strong: 0.5 })
      for (const face of made.faces) lines.push({ points: along(face.map((i) => made.points[i]), true), closed: true, colour: INKS.picked, wide: 2 })
    } else if (drag?.raw.length > 1 && drag.wandered && ['strip', 'patch'].includes(this.pen)) both(drag.raw, { closed: false, colour: INKS.trial, wide: 3 })
    if (corners.length && !trial?.made) {
      const now = at && !drag?.wandered ? [...corners.map((one) => one.at), this.corner(at).at] : corners.map((one) => one.at)
      now.slice(1).forEach((p, n) => both(this.sides[n] ?? along([now[n], p]), { closed: false, colour: INKS.trial, wide: 2.5 }))
    }
    for (const { at: p } of corners) dots.push({ at: p, colour: INKS.picked, wide: 9 })
    if (pulled && !trial) both(along([pulled.a, pulled.b].map((i) => pointOf(of.points, i))), { closed: false, colour: INKS.pointed, wide: 5 })
    else if (at && ['quad', 'patch'].includes(this.pen) && !(drag?.edge && drag.wandered)) {
      const { at: p, i } = this.corner(at)
      dots.push({ at: p, colour: i >= 0 ? INKS.picked : INKS.trial, wide: i >= 0 ? 11 : 7 })
    }
    this.lies(this.live, { lines, dots, faces, under: !trial?.made })
  }

  // ---- the pointer

  point(at) {
    if (this.drag) return
    this.at = at ? this.beneath.meet(at.x, at.y) : null
    this.pulled = this.at && !this.corners.length && ['quad', 'strip'].includes(this.pen) ? this.edgeAt(this.at) : null
    this.trial = null
    clearTimeout(this.rests)
    const { corners, pen } = this
    if (this.at && corners.length === 3) this.trial = this.whole([...corners, this.corner(this.at)])
    // The way that a ring goes round is looked for once the pointer rests.
    if (this.at && pen === 'ring') this.rests = setTimeout(() => {
      if (!this.at || this.drag || this.pen !== 'ring' || this.mesh.pen !== this) return
      this.trial = this.tried(this.bandAt(this.at))
      this.fresh = true
      this.stage.wake()
    }, 40) // prettier-ignore
    this.fresh = true
    this.stage.wake()
  }

  whole = (corners) => this.tried(this.pen === 'quad' ? { quad: corners.map((one) => one.at) } : this.fieldOf(corners))

  press({ x, y }, event) {
    const { beneath, pen } = this
    if (!beneath.ready(true)) return this.says('the sculpt is just being made: one moment'), true
    const hit = beneath.meet(x, y)
    this.at = hit
    if (!hit) return this.leaves(), false
    this.trial = null
    const edge = !this.corners.length && ['quad', 'strip'].includes(pen) ? this.edgeAt(hit) : null
    this.meant = null
    this.drag = { from: { x, y }, last: { x, y }, first: hit, hit, edge, alt: event.altKey, wandered: false, raw: [hit.at] }
    return true
  }

  move(x, y) {
    const { drag, beneath } = this
    if (!drag || !this.wandered(x, y)) return
    if (drag.alt) return this.turns(x, y)
    this.traced(x, y)
    const hit = beneath.meet(x, y)
    if (hit) Object.assign(this, { at: hit, meant: { x, y, hit } })
    this.fresh = true
    this.stage.wake()
  }

  // aim works out what would be laid with the pointer where it is: once a picture, however often it has moved since the last.
  aim() {
    const { drag, pen, meant } = this
    this.meant = null
    if (!drag) return
    const { x, y, hit } = meant
    if (pen === 'quad' && drag.edge) this.trial = this.tried(this.pulledOut(drag.edge, hit))
    else if (pen === 'strip') {
      const piece = this.stripOf(drag)
      this.trial = piece && this.tried(piece)
    } else if (pen === 'ring') {
      const way = Math.hypot(x - drag.from.x, y - drag.from.y) < 10 ? null : this.wayAcross(drag.first, hit.at, true)
      if (way) this.trial = this.tried({ ring: drag.first.at, way, width: this.wide, ...this.many })
    } else if (pen === 'round') this.trial = this.bandAbout(this.onMiddle(drag.first.at, this.pixel(hit) * CLOSE), hit)
  }

  release(lost) {
    if (this.meant) this.aim()
    const { drag, trial, pen } = this
    if (!drag) return
    this.drag = null
    this.trial = null
    this.pulled = null
    this.again()
    if (lost || (drag.alt && drag.wandered)) return
    if (pen === 'quad' && !(drag.edge && drag.wandered)) return this.sets(drag)
    if (pen === 'patch') return this.sets(drag)
    if (pen === 'ring' && !drag.wandered) return this.puts(this.tried(this.bandAt(drag.first)))
    if (trial) return this.puts(trial)
    if (drag.wandered) return this.says({ quad: 'pull it further out', strip: 'that is shorter than a face is wide: drag further, or say a smaller width', round: 'that is too small for a band: drag further outward', ring: 'press a limb, or drag across it' }[pen])
    return this.says({ strip: 'drag over the sculpt where the row of faces is to lie', round: 'press the middle of it and drag outward, as far as the band is to be' }[pen])
  }

  // sets puts one more corner where the pointer is, and lays the piece once there are four.
  sets(drag) {
    const hit = this.at ?? drag.hit
    const { corners, pen } = this
    const next = this.corner(hit)
    if (corners.some((one) => distance(one.at, next.at) < this.pixel(hit) * 3)) return this.says('there is a corner already: press another place')
    if (corners.length && pen === 'patch') {
      // A drag from the last corner draws the side that goes from there.
      const last = corners.at(-1)
      const isDrawn = drag.wandered && distance(drag.first.at, last.at) < this.pixel(hit) * NEAR * 1.5
      this.sides[corners.length - 1] = isDrawn ? [last.at, ...fewOf(evened(drag.raw, false), { near: this.edge * 0.1 }).slice(1, -1), next.at] : null
    }
    corners.push(next)
    this.ways.told = null
    if (corners.length < 4) return this.again()
    if (this.puts(this.whole(corners))) return this.stop()
    corners.pop()
    this.sides.length = Math.max(0, corners.length - 1)
    return this.again()
  }

  // ---- what is written

  // said is a piece as it is written down: its places as shortly as its faces need it. Those that are points of the mesh stay
  // so near to them that they become those.
  said(piece) {
    const size = Math.min(this.edge, piece.width ?? Infinity) / 4
    const go = (value) => (typeof value[0] === 'number' ? asPlace(value, size) : value.map(go))
    return Object.fromEntries(Object.entries(piece).map(([key, value]) => [key, ['quad', 'strip', 'ring', 'patch'].includes(key) ? go(value) : value]))
  }

  // puts puts what was tried into the mesh, as one step, and says whether it lies there.
  puts({ piece, change: own, next: known, wrong }) {
    if (wrong) return this.tells(wrong), false
    const { mesh, beneath, studio } = this
    this.ways.told = null
    mesh.marks(null)
    try {
      const change = own ?? { kind: 'lay', over: beneath.name, faces: [this.said(piece)] }
      const next = known ?? doneTo(this.of, change, beneath.others)
      studio.commit(mesh.with(change), `Lay ${PIECES[this.pen]} on ${mesh.held.name}`)
      mesh.goesAhead(next)
      this.again()
      return true
    } catch (error) {
      this.tells(error.message)
      return false
    }
  }

  // tells says why a piece cannot lie there. Where that is stands in the view for a person, not as three numbers.
  tells(message) {
    const [, place] = message.match(/ at \[([^\]]+)\]/) ?? []
    if (place) this.mesh.marks(place.split(',').map(Number))
    if (/what the mirror lays on the other side/.test(message)) return this.says('it would lie on what is laid on the other side of the middle, where the dot is: make it smaller, or keep further away from the middle')
    this.says(message.replace(/^(lay|extrude): /, '').replace(/piece \d+, \w+: /, '').replace(/,? at \[[^\]]+\]/, ', where the dot is'))
  }

  // back takes the last corner back.
  back() {
    this.corners.pop()
    this.sides.length = Math.max(0, this.corners.length - 1)
    this.trial = null
    this.again()
  }

  stop() {
    Object.assign(this, { corners: [], sides: [], trial: null })
    this.again()
  }

  // click is one beside the sculpt: what is begun stays as it is.
  click() {
    if (this.open) this.says(`that is beside ${this.beneath.name}: press a place on it. ${this.corners.length === 1 ? 'The corner that is set stays' : `The ${this.corners.length} corners that are set stay`}; Backspace takes the last one back, Escape all of them`)
  }

  // renewed is told that the body is another now: a corner that was one of its points is looked for anew.
  renewed() {
    this.corners = this.corners.map(({ at }) => {
      const i = rimOf(this.of).points.find((one) => distance(pointOf(this.of.points, one), at) < this.edge * 0.01)
      return { at, i: i ?? -1 }
    })
    this.pulled = null
    this.trial = null
    this.stale = true
  }

  // ---- words

  get hint() {
    const { corners, pen, of } = this
    const left = 4 - corners.length
    const full = of.faces.length > 0 && !rimOf(of).edges.length
    if (pen === 'quad' && corners.length) return `${left === 1 ? 'One more corner' : `${left} more corners`}. They go to open points that are near. Backspace takes the last one back.`
    if (pen === 'patch' && corners.length) return `${left === 1 ? 'One more corner' : `${left} more corners`}. Between two points of the mesh the field goes along its open edges; drag from the last corner to draw the side.`
    const first = {
      quad: 'Press four places for the corners of a face, or pull an open edge, which is red, outward.',
      strip: 'Drag a row of faces over the sculpt. From an open edge, which is red, it goes on from there.',
      ring: 'Press an arm, a leg or a neck for a band of faces round it. Drag across it to say the way yourself.',
      round: 'Press the middle of an eye or a mouth and drag outward for a band of faces round it. Near the rim of another one, which is red, it goes on from there.',
      patch: 'Press the four corners of a field that is to be filled with faces.',
    }[pen]
    return full ? `Faces are everywhere already. Under Points pick some and delete them, then lay others in the hole. ${first}` : first
  }

  over = () => nothing

  leave() {
    clearTimeout(this.rests)
    super.leave()
  }
}
