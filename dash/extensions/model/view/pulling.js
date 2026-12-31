// pulling.js: a hand that moves, turns and sizes what is picked of a mesh, one that slides it along its edges, and one that gives
// a change its one number: how far something is pulled out, how wide an edge is cut off. All go on as the gestures of whole objects do (gesture.js): on
// a handle or after a key, held to a direction, told a number. They become one change at the end of what is done to the body.
import { filled } from '../doc/fields.js'
import { pointOf } from '../geo/body.js'
import { CHANGES, step } from '../geo/change.js'
import { netOf } from '../geo/net.js'
import { pointsOf } from '../geo/select.js'
import { STILL, add, aimed, anglesOf, between, distance, dot, mul, round, rounded, spin, sub, times, turnAbout, turnOf, unit } from '../geo/vec.js'
import { AXES, Gesture, metres, onLine } from './gesture.js'

// middleOf is the middle that a change turns and sizes about: of the points that are wholly meant.
export function middleOf(points, own) {
  const list = [...own.keys()].filter((i) => own[i] > 0.999)
  const out = [0, 0, 0]
  for (const i of list) for (let k = 0; k < 3; k++) out[k] += points[i * 3 + k] / list.length
  return out
}

// movedBy says where the change `move` takes a point that is meant so much: the same sums as geo/ops/shift.js has them.
export function movedBy({ by = [0, 0, 0], turn = null, size = [1, 1, 1] }, centre) {
  const spun = turn ? turnOf(turn) : null
  return (p, much) => {
    let v = times(sub(p, centre), size.map((n) => 1 + (n - 1) * much))
    if (spun) v = spin(much > 0.999999 ? spun : between(STILL, spun, much), v)
    return add(add(centre, v), mul(by, much))
  }
}

export class Shift extends Gesture {
  take(at) {
    const { studio } = this
    const { hand, held } = studio.ways
    const { pivot, sides } = hand.handles(this.kind)
    const { of } = hand
    Object.assign(this, { hand, held, pivot, sides, grab: at ?? pivot, long: null, names: [held.name], spot: hand.copy })
    this.select = hand.choice({ soft: hand.own.soft, points: true })
    this.meant = pointsOf(of, this.select)
    this.ids = [...this.meant.keys()].filter((i) => this.meant[i] > 0)
    this.centre = middleOf(of.points, this.meant)
    // Where it stays on a sculpt, or the same is done on the other side, whom that is about is found once.
    this.whom = hand.stays || hand.axes.length ? hand.whom({ soft: this.isSoft ? hand.own.soft : null }) : null
    if (this.whom) {
      const all = this.whom.parts.map(({ select }) => pointsOf(of, select))
      this.ids = [...this.meant.keys()].filter((i) => all.some((meant) => meant[i] > 0))
    }
    studio.doc.hand = true
  }

  // isSoft says whether what lies round what is picked goes along where somebody wants that.
  get isSoft() {
    return true
  }

  // tried shows what some changes make of the body, just as the file will have it.
  tried(changes) {
    const { hand, held, ids } = this
    const others = hand.stays ? hand.beneath.others : {}
    const body = changes.reduce((out, { kind, ...said }) => step(out, { kind, ...filled(CHANGES[kind].fields, said) }, { others }), hand.of)
    held.moves(ids, (_, __, i) => pointOf(body.points, i), this.meant)
    this.changes = changes
  }

  // each is where a gesture says what becomes of the things: here it is one change.
  each() {
    const { kind, by, spot, axes, centre } = this
    const { back } = spot
    let fields
    if (kind === 'move') fields = { by: rounded(aimed(back, by), 5) }
    else if (kind === 'turn') fields = { turn: rounded(anglesOf(turnAbout(unit(aimed(back, this.axis)), by * spot.hand)), 2) }
    else fields = { size: axes?.length === 1 ? [0, 1, 2].map((i) => (i === axes[0] ? round(by, 4) : 1)) : round(by, 4) }
    this.fields = fields
    if (this.whom) return this.tried(this.hand.saying(this.said(fields), this.whom)), this.base
    this.held.moves(this.ids, movedBy({ ...fields, size: typeof fields.size === 'number' ? [fields.size, fields.size, fields.size] : fields.size }, centre), this.meant)
    return this.base
  }

  show() {
    this[this.kind]()
    this.scene = this.fields
    this.hand.moving()
    this.studio.draw('view')
  }

  // said is the move as a change says it. What goes along the middle turns about the same place as what does not.
  said(fields) {
    const isParted = this.whom.parts.length > 1 && this.whom.parts.some(({ side }) => side === 0)
    return { kind: 'move', ...fields, ...(isParted && !fields.by ? { about: rounded(this.centre, 5) } : {}) }
  }

  get still() {
    const { by, turn, size } = this.fields ?? {}
    return !(by?.some((n) => n) || turn?.some((n) => n) || (size !== undefined && [size].flat().some((n) => n !== 1)))
  }

  end() {
    const { studio, hand } = this
    if (this.still) return this.cancel()
    studio.gesture = null
    return studio.attempt(() => hand.write(this.title, this.whom ? this.changes : { kind: 'move', select: this.select, ...this.fields }, { after: 'same' }))
  }

  get title() {
    return `${{ move: 'Move', turn: 'Turn', size: 'Size' }[this.kind]} ${this.hand.called} of ${this.held.name}`
  }

  cancel() {
    const { studio, stage, held, hand } = this
    studio.gesture = null
    if (studio.doc) studio.doc.hand = false
    held.unmove()
    hand.stale = true
    stage.update()
    studio.draw()
  }
}

// Slide takes what is picked along the edges that lead away from it: which way the pointer goes says which, and how far it goes
// how much of them.
export class Slide extends Shift {
  constructor(stage, studio, at) {
    super(stage, studio, 'move', at)
    this.loose = true
  }

  take(at) {
    super.take(at)
    const { of } = this.hand
    this.whom ??= this.hand.whom()
    const net = netOf(of)
    const own = new Set(this.ids)
    const leads = this.ids.flatMap((i) => net.at(i)).map((e) => net.edges[e]).filter(({ a, b }) => own.has(a) !== own.has(b))
    if (!leads.length) throw new Error('No edge leads away from what is picked, so there is nothing to slide it along')
    this.edge = leads.reduce((sum, { a, b }) => sum + distance(pointOf(of.points, a), pointOf(of.points, b)), 0) / leads.length
  }

  get isSoft() {
    return false
  }

  hold() {}

  each() {
    const { stage, spot, x, y, from, typed, pivot, base } = this
    const [right, up] = stage.axes()
    const way = add(mul(right, x - from.x), mul(up, from.y - y))
    const far = (Math.hypot(x - from.x, y - from.y) * stage.pixel(pivot)) / spot.size
    if (far < this.edge * 0.01) return base
    const part = Math.min(0.98, Math.max(0.001, typed ?? round(far / this.edge, 3)))
    this.fields = { to: rounded(unit(aimed(spot.back, way)), 3), part }
    this.told = [`${Math.round(part * 100)} %`]
    try {
      this.tried(this.hand.saying({ kind: 'slide', ...this.fields }, this.whom))
    } catch {
      this.tried([])
      this.told = ['No edge leads that way']
    }
    return base
  }

  move() {
    this.each()
  }

  get still() {
    return !this.changes?.length
  }

  get title() {
    return `Slide ${this.hand.called} of ${this.held.name}`
  }
}

// AMOUNTS are the changes that a hand gives one number: how it is read of the pointer, and what is said with it. What is done with
// open edges is `edges`: a new row of faces goes on from them, over the sculpt where there is one.
export const AMOUNTS = {
  edges: { title: 'Extrude', kind: 'extrude', onward: true, fields: (n, { onward }) => ({ what: 'edges', by: n, ...onward() }), after: 'rim' },
  extrude: { title: 'Extrude', along: true, fields: (n) => ({ by: n }), after: 'new' },
  inset: { title: 'Inset', inwards: true, least: 0, fields: (n) => ({ by: n }), after: 'new' },
  bevel: { title: 'Bevel', least: 0, fields: (n, { own, kind }) => ({ width: n, ...(own.steps > 1 ? { steps: own.steps } : {}), ...(kind === 'points' ? { what: 'points' } : {}) }), after: 'new' },
  solidify: { title: 'Give thickness to', fields: (n) => ({ by: Math.abs(n), ...(n > 0 ? { side: 'out' } : {}) }), whole: true, after: 'new' },
}

export class Amount extends Gesture {
  // what is a name of AMOUNTS. waits has it begin where the pointer comes to the view: it was asked for by a key elsewhere.
  constructor(stage, studio, what, at, { waits = false } = {}) {
    super(stage, studio, 'move', at)
    this.what = what
    this.about = AMOUNTS[what]
    this.loose = true
    this.waits = waits
    if (this.about.onward) {
      this.on = this.hand.goesOnward(this)
      this.pivot = this.on.pivot
    }
    this.start = this.measure()
  }

  take() {
    const { studio } = this
    const { hand, held } = studio.ways
    const { pivot, sides, looks } = hand.handles('move')
    Object.assign(this, { hand, held, pivot, sides, looks, grab: pivot, names: [held.name], spot: hand.copy, long: null })
    this.axes = null
  }

  measure() {
    const { stage, x, y, pivot, about, spot } = this
    if (!about) return 0
    if (about.onward) {
      // From a rim that goes round, further out or in from its middle; from an edge, the way in which its surface goes on.
      const { way, turns } = this.on
      const straight = this.axes ? this.sides[this.axes[0]] : way
      if (!straight) return (turns * Math.hypot(x - (stage.spot(pivot)?.[0] ?? x), y - (stage.spot(pivot)?.[1] ?? y)) * stage.pixel(pivot)) / spot.size
      const [right, up] = stage.axes()
      const seen = [dot(straight, right), dot(straight, up)]
      const much = Math.hypot(...seen)
      return (((x * seen[0] - y * seen[1]) / Math.max(much, 0.2) / Math.max(much, 0.2)) * stage.pixel(pivot)) / spot.size
    }
    if (about.along) {
      const way = this.axes ? this.sides[this.axes[0]] : this.looks
      const far = onLine(stage.ray(x, y), pivot, way)
      // Where one looks straight along it, up is out.
      const [, , back] = stage.axes()
      return (far === null || Math.abs(dot(way, back)) > 0.985 ? -y * stage.pixel(pivot) : far) / spot.size
    }
    const at = stage.spot(pivot) ?? [x, y]
    return ((about.inwards ? -1 : 1) * Math.hypot(x - at[0], y - at[1]) * stage.pixel(pivot)) / spot.size
  }

  to(x, y, how) {
    if (this.waits) {
      Object.assign(this, { x, y, from: { x, y }, waits: false })
      this.start = this.measure()
      return
    }
    super.to(x, y, how)
  }

  hold(axis) {
    if (this.about.along || this.about.onward) super.hold(axis)
  }

  show() {
    const { about, spot, stage, studio, hand, typed, axes } = this
    let n = typed !== null ? typed / spot.size : this.measure() - this.start
    const step = stage.step / spot.size / 2
    if (typed === null && this.snaps) n = Math.round(n / step) * step
    // Over a sculpt it goes on, and not back over the faces that are there.
    const least = about.onward && hand.stays ? 0 : about.least
    if (least !== undefined) n = Math.max(least, n)
    n = round(n, 5)
    this.amount = n
    this.told = [metres(n * spot.size), ...(axes?.length === 1 ? [`along ${AXES[axes[0]]}`] : [])]
    this.scene = n ? this.base : null
    const { select } = this
    this.change = n && { kind: about.kind ?? this.what, ...(about.whole ? {} : { select }), ...about.fields(n, hand), ...(axes?.length === 1 && (about.along || about.onward) ? { along: rounded(unit(aimed(spot.back, this.sides[axes[0]])), 4) } : {}) }
    hand.preview(this.change || null)
    studio.draw('view')
  }

  get select() {
    return (this.chosen ??= this.about.onward && this.hand.axes.length ? this.hand.choice() : this.hand.both())
  }

  get title() {
    const { about, hand, held } = this
    return `${about.title} ${about.whole ? held.name : `${hand.called} of ${held.name}`}`
  }

  end() {
    const { studio, hand, change: said, about } = this
    if (!said) return this.cancel()
    studio.gesture = null
    return studio.attempt(() => hand.apply(this.title, said, { after: about.after }))
  }

  cancel() {
    const { studio, hand } = this
    studio.gesture = null
    hand.preview(null)
    studio.draw()
  }
}

