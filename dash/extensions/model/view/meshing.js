// meshing.js: the mesh of a body in a hand: its points, edges and faces lie drawn over it, are pointed at and picked, and
// what is picked is moved, pulled out, cut and closed. Each of these becomes one change at the end of what is done to the
// body, with a choice of what it is about that a person can read (choosing.js).
import { nothing, svg } from '../~kit/html.js'
import { change } from '../doc/edit.js'
import { alike } from '../doc/fields.js'
import { sculptOf } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { axesOf } from '../geo/across.js'
import { areaVector, body as noBody, pointOf, triangles } from '../geo/body.js'
import { CHANGES } from '../geo/change.js'
import { bodyIn } from '../geo/build.js'
import { netOf, ringOf } from '../geo/net.js'
import { pointsOf } from '../geo/select.js'
import { add, aimed, cross, dot, moved, mul, normalMatrix, rounded, sub, unit } from '../geo/vec.js'
import { Group } from '../vendor/three.js'
import { Beneath, shows } from './beneath.js'
import { Draped } from './draped.js'
import { choiceFor, goesOn, groupsOf, hanging, idsOf, looped, middleOf, others, pointsIn, same, shrunk, spread, turnedInto } from './choosing.js'
import { flippedChoice } from './covering.js'
import { Flowing, canFlow, flowOf } from './flowing.js'
import { onPlane } from './gesture.js'
import { Laying } from './laying.js'
import { Amount, Shift } from './pulling.js'
import { freed, linesOf, litOf } from './shown.js'
import { asSide, bothSides } from './staying.js'

// Of a light body over a sculpt: part is what one does to it, a key of PARTS, or null for what suits it; pen and lays are the
// tools of the first two; both says whether the same is done on the other side, or null for what suits; stays whether points
// stay on the sculpt when they are moved; odd has points marked that have not four edges.
export const USUAL = { kind: 'faces', soft: null, steps: 1, cuts: 1, part: null, pen: 'line', rings: 2, times: 2, lays: 'quad', width: null, count: null, along: null, across: null, both: null, stays: true, odd: false }
export const PARTS = {
  flow: { title: 'Edge flow', about: 'Draw lines on the sculpt that the edges are to follow' },
  lay: { title: 'Lay faces', about: 'Lay faces on the sculpt by hand' },
  edit: { title: 'Points', about: 'Move its points, and all else that goes with a mesh' },
}
export const KINDS = { points: 'point', edges: 'edge', faces: 'face' }

const SLACK = 4 // px a press may wander and still be a click
const NEAR = 14 // px that a point or an edge is taken from
const FINE = 40_000 // edges that are drawn all at once
const DOTS = 8_000 // points
const SPELL = 30 // ms that each picture has for how the mesh lies on its sculpt
const LOOKED = 4_000 // that a box looks at one by one, whether something stands before them
const INKS = { edge: '#10161c', picked: '#ff9d2e', pointed: '#ffd9a0', cut: '#ffc14d', under: '#ffffff' }
export const ODD = { fewer: '#1673e6', more: '#d0279b' } // points with fewer edges than four, and with more

// oddIn are the points of a mesh that have not four edges, as measure.js counts them: [[point, edges]]. With rims it is those at open
// rims that have more than three, as the corners of a hole have: they are told of apart.
export function oddIn(of, { rims = false } = {}) {
  const net = netOf(of)
  const isRim = (own) => own.some((e) => net.edges[e].faces.length === 1)
  return Array.from({ length: of.points.length / 3 }, (_, i) => [i, net.at(i)]).filter(([, own]) => own.length && isRim(own) === rims && (rims ? own.length > 3 : own.length !== 4)).map(([i, own]) => [i, own.length])
}

export class Meshing {
  constructor(ways) {
    this.ways = ways
    this.studio = ways.studio
    this.picked = new Set()
    this.hints = [] // how somebody picked that in one go (choosing.js)
    this.of = null // the body
    this.key = null // and what that was made of
    this.after = 'none' // what is picked once the next one is there: the 'same', what is 'new', or 'none'
    this.at = null // what the pointer is on: { id, hit }
    this.tool = null // 'loopcut' or 'knife', while one waits for its places
    this.boxing = false // whether the next drag picks with a box
    this.stale = true
    this.group = new Group()
    this.group.matrixAutoUpdate = false
    this.stage.world.three.add(this.group)
    this.beneath = new Beneath(this.studio, this.held) // the sculpt that it lies over, if there is one
    this.draped = new Draped(this.beneath) // and how it lies on that, where both show
    this.pen = null // the hand that stands in for this one: on the lines (flowing.js) or for faces that are laid (laying.js)
    this.changed()
  }

  // sculpt is the name of that sculpt, or null. A form of a body only moves the points that it has.
  get sculpt() {
    const { scene } = this.studio.doc
    if (this.looked?.scene !== scene) this.looked = { scene, name: this.held.form === null ? sculptOf(scene, this.held.object) : null }
    return this.looked.name
  }

  // part is what one does to a light body now: a key of PARTS.
  get part() {
    if (!this.sculpt) return 'edit'
    const { object } = this.held
    return this.own.part ?? (flowOf(object) ? 'flow' : !object.modifiers?.length || object.modifiers.some(({ kind }) => kind === 'lay') ? 'lay' : 'edit')
  }

  // changed is told that the tools are set in another way: another one is in the hand then.
  changed() {
    const { part } = this
    this.was = part
    const next = { flow: Flowing, lay: Laying }[part] ?? null
    if (next && !(this.pen instanceof next)) this.takes(new next(this))
    else if (!next && this.pen) this.takes(null)
    else this.pen?.again()
  }

  takes(pen) {
    this.pen?.leave()
    this.pen = pen
    Object.assign(this, { picked: new Set(), hints: [], at: null, tool: null, line: null, boxing: false, pressed: null, stale: true })
    this.stage.wake()
  }

  // axes are the numbers of those across whose middle a hand does the same on the other side: as its lines have it, or where
  // the sculpt is about the same on both sides.
  get axes() {
    const { both } = this.own
    if (!this.sculpt) return []
    const flow = flowOf(this.held.object)
    const said = axesOf(flow?.mirror)
    if (this.part === 'flow' && flow) return said
    if (both === false) return []
    if (said.length || both) return said.length ? said : [0]
    return !flow && this.beneath.ground && this.beneath.isEven(0) ? [0] : []
  }

  // stays says whether what is moved stays on the sculpt.
  get stays() {
    return Boolean(this.sculpt) && this.own.stays && this.beneath.ready()
  }

  get stage() {
    return this.studio.stage
  }

  get held() {
    return this.ways.held
  }

  get own() {
    return this.ways.set.mesh
  }

  get kind() {
    return this.own.kind
  }

  // copy is where the body stands on which the hand is, or its first one.
  get copy() {
    const all = this.held.copies()
    return all[Math.min(this.which ?? 0, all.length - 1)] ?? null
  }

  get called() {
    const { size } = this.picked
    return `${size.toLocaleString('en')} ${KINDS[this.kind]}${size === 1 ? '' : 's'}`
  }

  // hint says what one does next, to a light mesh over its sculpt.
  get hint() {
    const { picked, sculpt, stays } = this
    if (!this.beneath.ground) return this.beneath.wrong ? `${sculpt} has no surface to work on: ${this.beneath.wrong}` : `${sculpt} is just being got ready to work on: one moment.`
    if (this.pen) return this.pen.hint
    if (!this.isSeen) return 'Only the sculpt shows now. Choose Light or Both to work on the points of the light mesh.'
    if (!picked.size) return `Press a point, an edge or a face to pick it, then drag it${stays ? ': it stays on the sculpt' : ''}. With Alt a whole loop is picked.`
    if (this.isOpen) return `E pulls the next row of faces out of ${picked.size === 1 ? 'this open edge' : 'these open edges'}${stays ? ', over the sculpt' : ''}. With Alt the whole rim is picked. Or drag what is picked, Shift G slides it, Shift E evens it out.`
    return `Drag what is picked${stays ? ' over the sculpt' : ''}. Shift G slides it along its edges, Shift E evens it out, X deletes it.`
  }

  // stroke says that something is under way which nothing may come between.
  get stroke() {
    return this.pressed || this.pen?.drag
  }

  // open says that something is begun or picked that Escape lets go of first.
  get open() {
    return this.tool || this.pen?.open
  }

  // begun says that a pen has something half done: a line that is just drawn, or corners of a face. drops lets go of that.
  get begun() {
    return Boolean(this.pen?.begun)
  }

  drops() {
    if (this.pen.drag) this.pen.release(true)
    else this.pen.stop()
  }

  // isSeen says whether the light mesh shows, and not its sculpt alone.
  get isSeen() {
    return shows(this.studio.doc.scene, this.held.name)
  }

  // near is how deep in the sculpt its mesh is still seen, where both show in one place.
  get near() {
    return this.stage.world.over.get(this.held.name) ?? 0
  }

  // ---- the body

  // renew takes the body as it is now, with what is picked of it from then on.
  renew() {
    const { held } = this
    const none = this.pen && this.nothing()
    if (none ? none === this.key : !held.state || !held.body || held.key === this.key) return
    const was = this.of
    this.of = none ? noBody() : held.body
    this.key = none ?? held.key
    const isAlike = was && was.faces.length === this.of.faces.length && was.points.length === this.of.points.length
    if (this.after === 'new') {
      const made = idsOf(this.of, 'faces', { tag: 'new' })
      if (made.size) Object.assign(this.own, { kind: 'faces' })
      Object.assign(this, { picked: made, hints: [] })
    } else if (this.after === 'rim') {
      // The rim that new faces end at, from which the next ones go on.
      const net = netOf(this.of)
      const made = idsOf(this.of, 'faces', { tag: 'new' })
      const isNew = (i) => net.around(i).every((f) => made.has(f))
      Object.assign(this, { picked: new Set([...turnedInto(this.of, 'faces', 'edges', made)].filter((e) => net.edges[e].faces.length === 1 && isNew(net.edges[e].a) && isNew(net.edges[e].b))), hints: [] })
    } else if (this.after !== 'same' && !isAlike) Object.assign(this, { picked: new Set(), hints: [] })
    this.after = 'none'
    this.at = null
    this.ahead = null
    this.marked = null
    this.stale = true
    this.pen?.renewed()
    this.studio.draw('panes')
  }

  // nothing is the key of a body in which nothing is laid yet; null of any other. held.js has no numbers of such a one.
  nothing() {
    const { made, key } = this.held.now()
    return key && !made.waiting && !made.error && !made.mesh.index.length ? key : null
  }

  // goesAhead is told what comes of a change that is written down already: it is worked on while that is made.
  goesAhead(body) {
    Object.assign(this, { of: body, ahead: this.studio.doc.scene, stale: true })
  }

  // marks shows a place of the sculpt until the mesh is another.
  marks(at) {
    this.marked = at
    this.again()
  }

  // settled goes back to what is there, where the change was taken back before it was made.
  settled() {
    const { held } = this
    if (!this.ahead || this.studio.doc.scene === this.ahead || held.now().key !== this.key) return
    Object.assign(this, { of: this.nothing() ? noBody() : held.body, ahead: null, stale: true })
    this.pen?.renewed()
  }

  work() {
    this.renew()
    this.settled()
    this.tries()
    if (this.part !== this.was) this.changed()
    if (this.sculpt) {
      this.beneath.ready()
      this.pen?.work()
    }
    if (this.seen !== this.near) Object.assign(this, { seen: this.near, stale: true })
    const tried = this.triedIn(this.studio.doc.over)
    if (tried !== this.tried) Object.assign(this, { tried, stale: true })
    if (this.stale) this.paint()
    const { copy } = this
    this.group.visible = Boolean(this.of) && (!this.studio.doc.over || Boolean(tried)) && (!this.sculpt || this.isSeen)
    if (copy) this.group.matrix.fromArray(copy.matrix)
    this.group.updateMatrixWorld(true)
  }

  // drawn is told that the view shows the scene now: how the two bodies lie over one another is known only then. The edges that the
  // view draws over a sculpt itself are left to this hand.
  drawn(meshes = []) {
    if (!this.sculpt) return
    if (this.seen !== this.near) this.stage.wake()
    const { over } = this.studio.doc
    this.leaves(meshes, !this.near || Boolean(over && !this.triedIn(over)) || !this.of || netOf(this.of).edges.length > FINE)
  }

  // triedIn is the body as something that is tried out would make it, where both bodies show; null while that is made.
  triedIn(scene) {
    if (!scene || !this.near || !this.beneath.ground) return null
    const made = this.studio.builder.of(find(scene, this.held.name).object, scene)
    return made.waiting || made.error || !made.mesh.index.length ? null : bodyIn(made)
  }

  leaves(meshes, on) {
    for (const mesh of meshes) for (const one of mesh.children) if (one.userData.over?.groups) one.visible = on
  }

  // paint draws the mesh over the body, what is picked of it, and what the pointer is on.
  paint() {
    this.stale = false
    for (const one of this.group.children.slice()) freed(one)
    const { held, near, tried } = this
    const of = tried ?? this.of
    if (!of) return
    const [kind, picked] = tried ? ['faces', idsOf(of, 'faces', { tag: 'new' })] : [this.kind, this.picked]
    const points = held.live && !tried ? held.state.points : of.points
    const net = netOf(of)
    const place = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
    // On a sculpt they go along its surface, and only what of that looks at the eye is seen.
    const draped = near && this.beneath.ground ? this.draped : null
    draped?.take(of, points, { most: held.live ? Infinity : SPELL })
    const lines = (list) => (draped ? draped.lines(list) : { list: Float32Array.from(list.flatMap((e) => [...place(net.edges[e].a), ...place(net.edges[e].b)])) })
    const moving = held.live && !tried && net.edges.length > 5000
    const groups = []
    if (net.edges.length <= FINE && !moving) {
      const [closed, open] = [[], []]
      net.edges.forEach(({ faces }, e) => (faces.length === 1 ? open : closed).push(e))
      // On a sculpt a pale line under each keeps it clear on what is dark.
      const inner = lines(closed)
      if (near) groups.push({ ...inner, colour: INKS.under, alpha: 0.34, wide: 3 })
      groups.push({ ...inner, colour: INKS.edge, alpha: 0.82, wide: 1.25 }, { ...lines(open), colour: '#e0162b', wide: near ? 3.5 : 2.5 })
    }
    if (kind === 'edges') groups.push({ ...lines([...picked]), colour: INKS.picked, wide: 3.5 })
    if (kind === 'faces' && picked.size < FINE) groups.push({ ...lines([...turnedInto(of, 'faces', 'edges', picked)]), colour: INKS.picked, wide: 2 })
    if (groups.some(({ list }) => list.length)) this.group.add(linesOf(groups, { fades: true, near, pieces: draped?.pieces }))
    if (!tried) this.overlay(place, moving)
    if (kind === 'points' && !this.pen) {
      const all = of.points.length / 3
      const dots = (list, colour, wide) => ({ ...this.dots(list, place), colour, wide })
      const own = [...(all <= DOTS && !moving ? [dots(Array.from({ length: all }, (_, i) => i).filter((i) => !picked.has(i)), INKS.edge, 5)] : []), dots([...picked], INKS.picked, 8)]
      if (own.some(({ list }) => list.length)) this.group.add(linesOf(own, { near: near * 1.2 }))
    }
    if (kind === 'faces' && picked.size) this.group.add(this.lit(picked, INKS.picked, 0.42, place))
    const { left } = this.draped
    this.draped.until = Infinity // what the pointer is on is always worked out
    this.point_()
    if (!draped || !left) return
    // The rest of it comes with the next picture.
    this.stale = true
    this.stage.wake()
  }

  // overlay draws what is told of the mesh besides: what is covered, while faces are laid; the points that have not four edges,
  // where somebody wants to see them; and the place that the pane or a message speaks of.
  overlay(place, moving) {
    const { of, near, marked, group } = this
    if (this.part === 'lay' && of.faces.length) group.add(this.lit(of.faces.keys(), INKS.under, 0.2, place))
    const odd = this.own.odd && !moving ? oddIn(of) : []
    if (odd.length) {
      const some = (test, colour, wide) => ({ ...this.dots(odd.filter(([, many]) => test(many)).map(([i]) => i), place), colour, wide })
      group.add(linesOf([some(() => true, INKS.under, 14), some((many) => many < 4, ODD.fewer, 11), some((many) => many > 4, ODD.more, 11)], { near: near * 1.5 }))
    }
    if (!marked) return
    const list = [...marked, ...marked]
    const mark = linesOf([{ list, colour: INKS.under, wide: 14 }, { list, colour: INKS.picked, wide: 9 }])
    // Whatever stands before it: whoever asked for the place wants to see where it is.
    mark.material.depthTest = false
    group.add(Object.assign(mark, { renderOrder: 6 }))
  }

  // dots are some of its points for linesOf. Over its sculpt those of a side that looks away are not seen.
  dots(ids, place) {
    if (this.near && this.beneath.ground) return this.draped.dots(ids)
    return { list: Float32Array.from(ids.flatMap((i) => [...place(i), ...place(i)])) }
  }

  // point_ draws what the pointer is on, over all else.
  point_() {
    const { of, at, group, tool, near } = this
    if (this.shown) freed(this.shown)
    this.shown = null
    if (!of) return
    const net = netOf(of)
    const place = (i) => [of.points[i * 3], of.points[i * 3 + 1], of.points[i * 3 + 2]]
    if (tool === 'loopcut') {
      const list = at ? this.cut(at) : []
      if (list.length) this.shown = linesOf([{ list: Float32Array.from(list.flat(2)), colour: INKS.cut, wide: 3 }], { near: near * 1.2 })
    } else if (at && !tool && !this.pressed && !this.held.live) {
      if (at.kind === 'faces') this.shown = this.lit([at.id], INKS.pointed, 0.4, place)
      else {
        const isEdge = at.kind === 'edges'
        const { a, b } = isEdge ? net.edges[at.id] : { a: at.id, b: at.id }
        const list = isEdge && near && this.beneath.ground ? this.draped.lines([at.id]).list : Float32Array.from([...place(a), ...place(b)])
        this.shown = linesOf([{ list, colour: INKS.pointed, wide: isEdge ? 4 : 10 }], { near: near * 1.2 })
      }
    }
    if (!this.shown) return
    this.shown.renderOrder = 4
    group.add(this.shown)
  }

  lit(ids, colour, strong, place) {
    const places = []
    if (this.near && this.beneath.ground) {
      const own = this.tried ?? this.of
      if (this.draped.of !== own) this.draped.take(own, own.points)
      for (const f of ids) for (const n of this.draped.field(f)) places.push(n)
      return litOf(places, new Array(places.length / 3).fill(strong), colour, this.near)
    }
    for (const f of ids) for (const i of triangles(this.held.live ? this.held.state.points : this.of.points, this.of.faces[f])) places.push(...place(this.of.faces[f][i]))
    return litOf(places, new Array(places.length / 3).fill(strong), colour, this.near)
  }

  leave() {
    this.pen?.leave()
    this.beneath.gone = true
    const { of, kind, picked, held } = this
    this.stage.hands.box = null
    // Who goes on to paint may fill what they had picked.
    this.ways.chosen = of && picked.size && kind === 'faces' ? { name: held.name, key: this.key, choice: choiceFor(of, kind, picked, this.hints), many: picked.size } : null
    for (const one of this.group.children.slice()) freed(one)
    this.group.removeFromParent()
    this.leaves((this.stage.world.nodes.get(held.name) ?? []).flatMap(({ mesh }) => (mesh ? [mesh] : [])), true)
    this.held?.unmove?.()
  }

  // again has the overlay drawn anew.
  again() {
    this.stale = true
    this.stage.wake()
    this.studio.draw('panes')
  }

  // ---- what is picked

  pick(ids, { add: more = false, hint = null } = {}) {
    const next = new Set(more ? this.picked : [])
    // Of what is picked already, pressed once more with Shift, all goes.
    const gone = more && [...ids].every((id) => this.picked.has(id))
    for (const id of ids) gone ? next.delete(id) : next.add(id)
    this.picked = next
    this.hints = hint && !more ? [hint] : []
    this.again()
  }

  as(kind) {
    if (kind === this.kind) return
    const { of, picked } = this
    if (of) this.picked = turnedInto(of, this.kind, kind, picked)
    this.hints = []
    this.at = null
    this.ways.change({ kind })
    this.again()
  }

  all() {
    this.pick(others(this.of, this.kind, new Set()))
  }

  turnRound() {
    this.pick(others(this.of, this.kind, this.picked))
  }

  more(by) {
    this.pick((by > 0 ? spread : shrunk)(this.of, this.kind, this.picked))
  }

  // whom are the choices that a change of what is picked is about: { parts: [{ select, side }], all }, a part being what lies on
  // its side of the middle, what is the same on the other one, or what lies in it (staying.js), and all the choice of them all.
  whom({ soft = null } = {}) {
    const { picked, hints, axes } = this
    const said = (ids) => ({ ...this.pointed(ids, ids === picked ? hints : []), ...(soft ? { soft } : {}) })
    const sides = this.sides()
    const parts = sides.map(({ ids, side }) => ({ side, select: said(ids) }))
    // What is on the other side is told as the mirror of what is on this one, so that both mean the same also later on.
    const [own, other] = parts
    if (other?.side === -1) {
      const { soft: _, ...plain } = own.select
      const flipped = flippedChoice(plain, axes[0])
      const meant = flipped && pointsOf(this.of, flipped)
      const was = pointsOf(this.of, other.select.soft ? { ...other.select, soft: undefined } : other.select)
      if (meant?.every((n, i) => n > 0 === was[i] > 0)) other.select = { ...flipped, ...(soft ? { soft } : {}) }
    }
    return { parts, all: sides.length > 1 ? said(new Set(sides.flatMap(({ ids }) => [...ids]))) : parts[0].select }
  }

  // pointed is a choice for a change that is about points, as a move: a face is told by the place that it is nearest to, and
  // what is nearest there of the points is one of them alone.
  pointed(ids, hints = []) {
    const { of, kind } = this
    const said = this.choiceOf(kind, ids, hints)
    if (kind === 'points') return said
    const own = new Set(pointsIn(of, kind, ids))
    const meant = pointsOf(of, said)
    return meant.every((n, i) => n > 0 === own.has(i)) ? said : this.choiceOf('points', own)
  }

  // sides is what is picked, and the same on the other side of the middle where that is wanted.
  sides() {
    const { of, kind, picked, axes } = this
    if (!picked.size) this.choice()
    return axes.length ? bothSides(of, kind, picked, axes[0]) : [{ ids: picked, side: 1 }]
  }

  // saying is such a change as it is written down: one for each of those, or one for all where they do the same. It stays on the
  // sculpt where that is wanted.
  saying({ kind, ...said }, { parts, all } = this.whom()) {
    const on = this.stays ? { on: this.sculpt } : {}
    const own = parts.map(({ side }) => asSide(said, side, this.axes[0]))
    if (own.every((one) => alike(one, own[0]))) return own[0] ? [{ kind, select: all, ...own[0], ...on }] : []
    return own.flatMap((one, i) => (one ? [{ kind, select: parts[i].select, ...one, ...on }] : []))
  }

  // both is the choice of what is picked together with what is the same on the other side. as has it be of another kind: ids(set)
  // says which of that kind go with some of what is picked.
  both(as = this.kind, ids = (picked) => picked) {
    const { of, picked, axes, hints } = this
    const sides = this.sides()
    const all = sides.length > 1 ? new Set(sides.flatMap((one) => [...one.ids])) : picked
    const meant = ids(all)
    const said = this.choiceOf(as, meant, as === this.kind && all.size === picked.size ? hints : [])
    if (!this.sculpt || sides[1]?.side !== -1 || meant.size <= 4 || !(said.any || said.faces || said.points)) return said
    // The other side as the mirror of this one, so that what is alike stays so also when the mesh is made anew.
    const [own, , middle] = sides.map((one) => this.choiceOf(as, ids(one.ids)))
    const flipped = flippedChoice(own, axes[0])
    const any = flipped && [own, flipped, ...(middle ? [middle] : [])].flatMap((one) => one.any ?? [one])
    return any && same(idsOf(of, as, { any }), meant) ? { any } : said
  }

  // choiceOf is a choice for some of its faces, edges or points: of a light mesh, which is made anew with its sculpt and its lines, by
  // where they lie.
  choiceOf(kind, ids, hints = []) {
    return choiceFor(this.of, kind, ids, hints, { places: Boolean(this.sculpt) })
  }

  // flows says whether the mesh can follow lines at all.
  get flows() {
    return canFlow(this.held.object)
  }

  // choice is what is picked as a change says it. soft has what lies round it go along; points is for a change that is about them.
  choice({ soft = null, points = false } = {}) {
    const { kind, picked } = this
    if (!picked.size) throw new Error(`Pick ${KINDS[kind] === 'edge' ? 'an edge' : `a ${KINDS[kind]}`} first`)
    const said = points ? this.pointed(picked, this.hints) : this.choiceOf(kind, picked, this.hints)
    return soft ? { ...said, soft } : said
  }

  // handles is where those of what is picked stand and how they lie, in the scene: { pivot, sides, looks }, or null.
  handles(kind = this.studio.tool) {
    const { of, picked, copy, studio, held } = this
    if (this.pen || !of || !picked.size || !copy) return null
    const ids = pointsIn(of, this.kind, picked)
    const points = held.live ? held.state.points : of.points
    const middle = [0, 0, 0]
    for (const i of ids) for (let k = 0; k < 3; k++) middle[k] += points[i * 3 + k] / ids.length
    const own = studio.own || kind === 'size'
    const sides = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((side) => (own ? unit(aimed(copy.matrix, side)) : side)) // prettier-ignore
    return { pivot: moved(copy.matrix, middle), sides, looks: this.looks(), several: false }
  }

  // places are those of its points in the scene, one number after the other.
  places() {
    const { of, kind, picked, copy } = this
    return of && copy ? pointsIn(of, kind, picked).flatMap((i) => moved(copy.matrix, [of.points[i * 3], of.points[i * 3 + 1], of.points[i * 3 + 2]])) : []
  }

  // looks is where what is picked looks on the whole, in the scene.
  looks() {
    const { of, kind, picked, copy } = this
    const net = netOf(of)
    const faces = kind === 'faces' ? [...picked] : [...new Set([...picked].flatMap((id) => (kind === 'edges' ? net.edges[id].faces : net.around(id))))]
    const sum = faces.reduce((all, f) => add(all, areaVector(of.points, of.faces[f])), [0, 0, 0])
    const m = normalMatrix(copy.matrix)
    const way = [0, 1, 2].map((r) => m[r] * sum[0] + m[r + 3] * sum[1] + m[r + 6] * sum[2])
    return unit(mul(way, copy.hand || 1), [0, 1, 0])
  }

  // ---- where the pointer is

  // find is what of the mesh lies at a place of the view: { kind, id, hit }, or null.
  find(x, y, kind = this.kind) {
    const { of, held } = this
    if (!of) return null
    let hit = held.meet(x, y)
    // A point at the very edge of a body is met from a little beside it too.
    if (!hit && kind !== 'faces') for (const [dx, dy] of [[6, 0], [-6, 0], [0, 6], [0, -6], [9, 9], [-9, -9], [9, -9], [-9, 9]]) if ((hit = held.meet(x + dx, y + dy))) break
    if (!hit) return null
    if (kind === 'faces') return { kind, id: hit.face, hit }
    const face = of.faces[hit.face]
    const spots = face.map((i) => this.stage.spot(moved(hit.copy.matrix, [of.points[i * 3], of.points[i * 3 + 1], of.points[i * 3 + 2]])) ?? [Infinity, Infinity])
    if (kind === 'points') {
      const n = least(spots.map((spot) => Math.hypot(spot[0] - x, spot[1] - y)))
      return Math.hypot(spots[n][0] - x, spots[n][1] - y) <= NEAR * 2 ? { kind, id: face[n], hit } : null
    }
    const n = least(spots.map((spot, i) => beside([x, y], spot, spots[(i + 1) % spots.length])))
    return { kind, id: netOf(of).sides(hit.face)[n], hit }
  }

  point(at) {
    if (this.pen) return this.pen.point(at)
    if (this.pressed) return
    const now = at && this.find(at.x, at.y, this.tool === 'loopcut' ? 'edges' : this.kind)
    if (this.tool === 'knife' && at) this.line = { ...this.line, to: at }
    const same = now?.id === this.at?.id && now?.kind === this.at?.kind && this.tool !== 'loopcut'
    this.at = now
    if (same) return
    this.point_()
    this.stage.wake()
  }

  // ---- the pointer

  press({ x, y }, event) {
    const { held, tool } = this
    if (this.pen) return this.pen.press({ x, y }, event)
    if (event.target.closest('[data-handle]')) return false
    if (tool === 'knife') return this.knifed({ x, y })
    if (!held.ready(true)) return Boolean(held.meet(x, y))
    this.renew()
    const at = this.find(x, y)
    if (!at && !this.boxing) return false
    if (at) this.which = held.copies().findIndex(({ matrix }) => matrix.every((n, i) => Math.abs(n - at.hit.copy.matrix[i]) < 1e-9))
    this.pressed = { from: { x, y }, last: { x, y }, at, shift: event.shiftKey, alt: event.altKey, wandered: false, does: null }
    return true
  }

  move(x, y) {
    const { pressed, stage, studio } = this
    if (this.pen) return this.pen.move(x, y)
    if (!pressed) return
    const { from, last } = pressed
    if (!pressed.wandered && Math.hypot(x - from.x, y - from.y) < SLACK) return
    if (!pressed.wandered) this.wanders(pressed)
    if (pressed.does === 'turn') stage.turn(x - last.x, y - last.y)
    else if (pressed.does === 'move') studio.gesture?.to(x, y, { free: this.ways.keys.ctrl })
    else {
      stage.hands.box = { from, to: { x, y } }
      stage.over.draw()
    }
    pressed.last = { x, y }
  }

  // wanders says what a press does that has become a drag.
  wanders(pressed) {
    const { stage, studio } = this
    const { from, alt, at } = pressed
    const on = at && !this.tool && !alt && !this.boxing && this.picked.has(this.find(from.x, from.y)?.id)
    Object.assign(pressed, { wandered: true, does: alt ? 'turn' : on ? 'move' : 'box' })
    if (on) studio.gesture = new Shift(stage, studio, 'move', from, { at: at.hit.place })
    this.boxing = false
  }

  release(lost) {
    const { pressed, stage, studio } = this
    if (this.pen) return this.pen.release(lost)
    if (!pressed) return
    this.pressed = null
    const { box } = stage.hands
    stage.hands.box = null
    if (pressed.does === 'move') {
      if (lost) studio.gesture?.cancel()
      else studio.gesture?.end()
    } else if (!lost && pressed.does === 'box' && box) this.boxed(box, pressed.shift)
    else if (!lost && !pressed.wandered) this.clicked(pressed)
    stage.over.draw()
  }

  // clicked picks what the pointer is on; with Alt the loop that it is of.
  clicked({ from, at, shift, alt }) {
    if (this.tool === 'loopcut') return this.cuts(at)
    if (!at) return undefined
    if (alt) {
      const edge = this.find(from.x, from.y, 'edges')
      if (!edge) return undefined
      const { ids, hint } = looped(this.of, this.kind, edge.id)
      return this.pick(ids.size ? ids : [at.id], { add: shift, hint })
    }
    return this.pick([at.id], { add: shift })
  }

  // click is one beside the body: nothing of it is picked then.
  click(shift) {
    if (this.pen) return this.pen.click()
    if (this.tool) return this.stop()
    if (!shift && this.picked.size) this.pick([])
    return undefined
  }

  // twice picks all that hangs together with what was pressed twice.
  twice({ x, y }, shift) {
    const at = !this.tool && !this.pen && this.find(x, y)
    if (!at) return
    const { ids, hint } = hanging(this.of, this.kind, at.id)
    this.pick(ids, { add: shift && !this.picked.has(at.id), hint })
  }

  // boxed picks what lies in a box on the screen and can be seen.
  boxed({ from, to }, more) {
    const { of, kind, copy, held, stage } = this
    if (!of || !copy) return
    const [left, right] = [from.x, to.x].sort((a, b) => a - b)
    const [top, foot] = [from.y, to.y].sort((a, b) => a - b)
    const net = netOf(of)
    const eye = moved(copy.back, stage.ray((left + right) / 2, (top + foot) / 2).from)
    const flat = stage.eye.state.flat ? unit(aimed(copy.back, stage.axes()[2])) : null
    const faces = (f, p) => dot(net.looks[f], flat ?? sub(eye, p)) > 0
    const count = { faces: of.faces.length, edges: net.edges.length, points: of.points.length / 3 }[kind]
    const out = []
    for (let id = 0; id < count; id++) {
      const middle = middleOf(of, kind, id)
      const spot = stage.spot(moved(copy.matrix, middle))
      if (!spot || spot[0] < left || spot[0] > right || spot[1] < top || spot[1] > foot) continue
      const own = kind === 'faces' ? [id] : kind === 'edges' ? net.edges[id].faces : net.around(id)
      if (own.length && !own.some((f) => faces(f, middle))) continue
      out.push({ id, middle })
    }
    // Something of the body itself may stand before it.
    const seen = out.length > LOOKED ? out : out.filter(({ middle }) => {
      const way = flat ? mul(flat, -1) : unit(sub(middle, eye))
      const start = flat ? add(middle, mul(flat, 1e4)) : eye
      const hit = held.touch.meet(start, way)
      const far = Math.hypot(...sub(middle, start))
      return !hit || hit.far > far - Math.max(1e-6, far * 2e-4)
    }) // prettier-ignore
    this.pick(seen.map(({ id }) => id), { add: more })
  }

  // ---- a loop cut and the knife, which wait for their places

  use(tool) {
    this.tool = this.tool === tool ? null : tool
    this.line = null
    this.at = null
    this.again()
  }

  stop() {
    if (this.pen) return this.pen.stop()
    this.tool = null
    this.line = null
    this.boxing = false
    this.point_()
    this.stage.wake()
    this.studio.draw('panes')
  }

  // cut are the lines that a loop cut across the edge under the pointer would make.
  cut({ id }) {
    const { of } = this
    const { edges, faces } = ringOf(of, id)
    if (!faces.length) return []
    const net = netOf(of)
    // Each edge is told from the side on which the first one begins.
    const starts = [net.edges[edges[0]].a]
    for (let k = 0; k < faces.length && k + 1 < edges.length; k++) {
      const face = of.faces[faces[k]]
      const { a, b } = net.edges[edges[k + 1]]
      const i = face.indexOf(starts[k])
      starts.push(face[(i + 1) % 4] === a || face[(i + 3) % 4] === a ? a : b)
    }
    const at = (k, t) => {
      const { a, b } = net.edges[edges[k]]
      const [from, to] = [starts[k], starts[k] === a ? b : a]
      return [0, 1, 2].map((n) => of.points[from * 3 + n] + (of.points[to * 3 + n] - of.points[from * 3 + n]) * t)
    }
    const { cuts } = this.own
    const round = edges.length === faces.length
    return Array.from({ length: cuts }, (_, c) => (c + 1) / (cuts + 1)).flatMap((t) => Array.from({ length: faces.length }, (_, k) => [at(k, t), at(round && k === faces.length - 1 ? 0 : Math.min(k + 1, edges.length - 1), t)]))
  }

  async cuts(at) {
    if (!at || at.kind !== 'edges') at = this.at
    if (!at) return
    const near = rounded(middleOf(this.of, 'edges', at.id), 3)
    const { cuts } = this.own
    this.stop()
    await this.studio.attempt(() => this.apply(`Loop cut in ${this.held.name}`, { kind: 'loopcut', near, ...(cuts > 1 ? { count: cuts } : {}) }, { after: cuts > 1 ? 'new' : 'none' }))
  }

  // knifed takes the two places that a straight cut goes through.
  knifed({ x, y }) {
    const { line, stage, held } = this
    if (!line?.from) {
      this.line = { from: { x, y }, to: { x, y } }
      stage.over.draw()
      return true
    }
    const { from } = line
    if (Math.hypot(x - from.x, y - from.y) < 3) return true
    const { copy } = this
    const [one, two] = [stage.ray(from.x, from.y), stage.ray(x, y)]
    const flat = stage.eye.state.flat
    const across = flat ? cross(stage.axes()[2], sub(two.from, one.from)) : cross(one.to, two.to)
    const hit = held.meet((from.x + x) / 2, (from.y + y) / 2) ?? held.meet(from.x, from.y) ?? held.meet(x, y)
    const at = moved(copy.back, hit?.place ?? onPlane(one, stage.world.middleOf(held.name), stage.axes()[2]) ?? one.from)
    // What looks a way is turned as normals are.
    const m = copy.matrix
    const way = unit([0, 4, 8].map((o) => m[o] * across[0] + m[o + 1] * across[1] + m[o + 2] * across[2]))
    this.stop()
    const select = this.picked.size && this.kind === 'faces' ? { select: this.choice() } : {}
    this.studio.attempt(() => this.apply(`Cut ${held.name}`, { kind: 'knife', at: rounded(at, 4), way: rounded(way, 4), ...select }, { after: 'none' }))
    return true
  }

  // ---- what is done to it

  // begin has a change follow the pointer that takes one number.
  begin(what, { waits = false } = {}) {
    if (this.of && what !== 'solidify') this.choice()
    const how = what === 'extrude' && this.isOpen ? 'edges' : what
    this.follows((at) => new Amount(this.stage, this.studio, how, at, { waits }))
  }

  // isOpen says whether what is picked are open edges alone, from which new faces go on.
  get isOpen() {
    const { of, kind, picked } = this
    return kind === 'edges' && picked.size > 0 && [...picked].every((e) => netOf(of).edges[e].faces.length === 1)
  }

  // goesOnward says which way the surface goes on from the edges that are picked, where they are several rims from the one nearest to
  // a place of the view: { way, turns, pivot }, way being that in the scene, or null where they go all round something, turns 1
  // where it goes on outward there, and -1 inward, and pivot their middle.
  goesOnward(at) {
    const { of, kind, picked, copy, stage } = this
    if (kind !== 'edges') return null
    const net = netOf(of)
    const placeOf = (group) => moved(copy.matrix, [...group].reduce((sum, e) => add(sum, middleOf(of, 'edges', e)), [0, 0, 0]).map((n) => n / group.size))
    const [{ group, pivot }] = groupsOf(of, 'edges', picked).map((one) => ({ group: one, pivot: placeOf(one) })).map((one) => ({ ...one, spot: stage.spot(one.pivot) ?? [Infinity, Infinity] })).toSorted((a, b) => Math.hypot(a.spot[0] - at.x, a.spot[1] - at.y) - Math.hypot(b.spot[0] - at.x, b.spot[1] - at.y))
    const outs = [...group].flatMap((e) => {
      const { a, b, faces } = net.edges[e]
      const [from, to] = [a, b].map((i) => pointOf(of.points, i))
      const middle = mul(add(from, to), 0.5)
      const out = unit(cross(sub(to, from), net.looks[faces[0]]), [0, 0, 0])
      return [{ middle, out: dot(out, sub(net.middles[faces[0]], middle)) > 0 ? mul(out, -1) : out }]
    })
    const sum = outs.reduce((all, { out }) => add(all, out), [0, 0, 0])
    if (Math.hypot(...sum) > outs.length * 0.35) return { way: unit(aimed(copy.matrix, sum)), turns: 1, pivot }
    const centre = outs.reduce((all, { middle }) => add(all, middle), [0, 0, 0]).map((n) => n / outs.length)
    return { way: null, turns: outs.reduce((all, { middle, out }) => all + dot(out, sub(middle, centre)), 0) < 0 ? -1 : 1, pivot }
  }

  // onward is what a new row of faces says besides how wide it is: that it stays on the sculpt, and is the same on both sides.
  onward = () => (this.stays ? { on: this.sculpt, ...this.mirrored } : { swell: true })

  // mirrored has a change do the same on the other side, to the last bit.
  get mirrored() {
    return this.axes.length ? { mirror: this.axes.map((k) => 'xyz'[k]) } : {}
  }

  // follows has a gesture go with the pointer, no button held.
  follows(make) {
    const { studio, stage } = this
    if (!this.of || !this.held.ready(true)) return
    studio.gesture?.cancel()
    studio.gesture = make(stage.hands.at ?? { x: stage.width / 2, y: stage.height / 2 })
    studio.draw('view')
  }

  // gesture is one that moves, turns or sizes what is picked.
  gesture(kind, at, how) {
    return new Shift(this.stage, this.studio, kind, at, how)
  }

  // over is the line of the knife, over the view.
  over() {
    const { line } = this
    if (this.pen) return this.pen.over()
    if (!line?.from || !line.to) return nothing
    const { from, to } = line
    const far = Math.hypot(to.x - from.x, to.y - from.y) || 1
    const [dx, dy] = [((to.x - from.x) / far) * 3000, ((to.y - from.y) / far) * 3000]
    return svg`<path class="knife far" d="M${from.x - dx} ${from.y - dy}L${from.x + dx} ${from.y + dy}"/><path class="knife" d="M${from.x} ${from.y}L${to.x} ${to.y}"/><circle class="knife-dot" cx=${from.x} cy=${from.y} r="3.500"/>`
  }

  // moving is told that what is picked stands elsewhere for the moment.
  moving() {
    this.stale = true
    this.stage.wake()
  }

  // with is the model with one more change of the body, or several, or of the form that is worked on.
  with(said) {
    const { studio, held } = this
    const { name, form, object } = held
    const after = (list) => [said].flat().reduce(goesOn, list ?? [])
    return change(studio.doc.scene, name, form === null ? { modifiers: after(object.modifiers) } : { forms: { ...object.forms, [form]: { ...object.forms[form], modifiers: after(object.forms[form].modifiers) } } })
  }

  // owns says whether something of the scene is what one works on here, though it is another object: the sculpt, or a part of it.
  owns(name) {
    const { sculpt } = this
    const found = sculpt && find(this.studio.doc.scene, name)
    return Boolean(found) && [found.object, ...found.path].some((one) => one.name === sculpt)
  }

  // preview shows what a change would make, as quickly as the bodies come: of several the last one asked for counts. null
  // shows it as it is.
  preview(said) {
    this.wanted = said
    this.trying = true
    this.tries()
    this.stage.wake()
  }

  tries() {
    const { studio, stage, held } = this
    const { builder, doc } = studio
    if (!this.trying || (this.wanted !== null && builder.waiting.size)) return
    if (doc.over && this.wanted !== null) {
      // What came of the last one: one that cannot be made leaves what was there.
      const { error } = builder.of(find(doc.over, held.name).object, doc.over)
      if (!error) this.good = doc.over
      else {
        if (studio.gesture) studio.gesture.told = [sayOf(error, held.name)]
        doc.show(this.good)
        stage.update()
      }
    }
    if (this.wanted === undefined) return
    const { wanted } = this
    this.wanted = undefined
    if (wanted === null) Object.assign(this, { trying: false, good: null })
    doc.show(wanted && this.with(wanted))
    stage.update()
  }

  // apply does a change once it is known that it can be done, as one step.
  apply(title, said, how) {
    return this.applies(title, this.with(said), how)
  }

  async applies(title, scene, { after = 'none', then = (_, next) => next } = {}) {
    const { studio, held, stage } = this
    const { doc } = studio
    Object.assign(this, { trying: false, wanted: undefined, good: null })
    doc.show(scene)
    stage.update()
    this.busy = scene // while that is made, which the strip says
    studio.draw()
    const made = await this.made(scene)
    if (this.busy === scene) this.busy = null
    if (doc !== studio.doc || doc.over !== scene) return
    if (made.error) {
      doc.show(null)
      stage.update()
      throw new Error(sayOf(made.error, held.name))
    }
    this.after = after
    studio.commit(then(made, scene), title)
    this.stale = true
  }

  async made(scene) {
    const { builder } = this.studio
    const { object } = find(scene, this.held.name)
    for (;;) {
      const made = builder.of(object, scene)
      if (!made.waiting || !builder.waiting.size) return made
      await Promise.all(builder.waiting.values())
    }
  }

  // write puts a change into the model that the view shows already.
  write(title, said, { after = 'same' } = {}) {
    const { studio, held } = this
    studio.doc.hand = false
    this.after = after
    studio.commit(this.with(said), title)
    held.awaits()
    this.stale = true
  }
}

const sayOf = (error, name) => {
  const said = error.replace(`${name}: `, '').replace(new RegExp(`^(${Object.keys(CHANGES).join('|')}): `), '')
  return said[0].toUpperCase() + said.slice(1)
}
const least = (list) => list.reduce((best, n, i) => (n < list[best] ? i : best), 0)
// beside is how far a place on the screen is from a line between two others.
function beside([x, y], [ax, ay], [bx, by]) {
  const long = (bx - ax) ** 2 + (by - ay) ** 2
  const t = long ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0
  return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y)
}
