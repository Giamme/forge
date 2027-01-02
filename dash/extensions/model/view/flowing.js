// flowing.js: the edge flow of a light mesh in a hand: lines that its edges are to follow are drawn on the sculpt, by a drag, as a
// ring round a limb by one press, or as rings round an eye by a drag from its middle outward; and where its faces are to be
// smaller. Each is picked, changed and taken away again. All of it are the fields `lines` and `dense` of the change `flow`
// (geo/ops/flow.js): once a hand lets go they are written down as one step, and the mesh follows as soon as it is made.
import { nothing, svg } from '../~kit/html.js'
import { change } from '../doc/edit.js'
import { filled } from '../doc/fields.js'
import { formOf, sculptOf, withLight } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { CHANGES } from '../geo/change.js'
import { longOf } from '../geo/flow.js'
import { through } from '../geo/path.js'
import { byNumbers, wayOf } from '../geo/select.js'
import { distance, moved } from '../geo/vec.js'
import { Group } from '../vendor/three.js'
import { circleOn } from './beneath.js'
import { INKS, Pen } from './pen.js'
import { tidied } from './sculpting.js'
import { asMade, asPlace, besideLine, evened, fewOf, halved, onSide, planeOf, sidesOf } from './tracing.js'

export const FACES = 3000 // of a light mesh when nobody says it
const NEAR = 9 // px that a line or a dot of it is taken from
const CLOSE = 14 // px that the end of a line goes to its beginning from, or to the middle
const KNOB = 5.5

// flowAt is which change of a body makes its mesh along lines, over a sculpt; -1 where none does.
export const flowAt = ({ modifiers = [] }) => modifiers.findIndex(({ kind, over }) => kind === 'flow' && over)
export const flowOf = (object) => object?.modifiers?.[flowAt(object)] ?? null

const isEmpty = ({ shape, points, modifiers }) => shape === 'mesh' && !points?.length && !modifiers?.length

// canFlow says whether the mesh of a light body can follow lines: it has its form from its sculpt, or has none yet.
export const canFlow = (object) => Boolean(object) && (Boolean(formOf(object)) || isEmpty(object))

// facesMeant is how many faces the mesh of a light body has, or gets with its first line: as many as it was asked for in whichever way
// it was made. It is null where the length of an edge says it.
export function facesMeant(object) {
  const own = flowOf(object)
  if (own) return own.faces ?? (own.edge ? null : FACES)
  const { kind, ...said } = object?.modifiers?.find(({ kind: one, over }) => over && CHANGES[one].fields.triangles) ?? {}
  return kind ? Math.round(filled(CHANGES[kind].fields, said).triangles / 2) : FACES
}

// said leaves out what says nothing: null, and a list with nothing in it.
const said = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined && !(Array.isArray(value) && !value.length)))

// itself says why a light body follows no lines, and what to do.
const itself = (name) => `${name} has its form by itself, so it follows no lines: lay faces on it, or begin another light mesh that does`

// withFlow is a scene in which a light body has other lines, or another number of faces. One that was made in another way is
// made along lines from then on: with about as many faces, and with begins, which are what is said of it then besides.
export function withFlow(scene, name, fields, begins = {}) {
  const { object } = find(scene, name)
  const at = flowAt(object)
  if (at >= 0) return change(scene, name, { modifiers: object.modifiers.with(at, said({ ...object.modifiers[at], ...fields })) })
  const over = sculptOf(scene, object)
  if (isEmpty(object)) return change(scene, name, { modifiers: [said({ kind: 'flow', over, faces: FACES, ...begins, ...fields })] })
  if (!formOf(object)) throw new Error(itself(name))
  return withLight(scene, over, { name, flow: said({ faces: facesMeant(object), ...begins, ...fields }) }).scene
}

// kindOf is what a line is: a path, a ring, rings about a place, or sharp edges.
export const kindOf = (line) => ['path', 'ring', 'round', 'sharp'].find((key) => line[key] !== undefined && line[key] !== null)
export const LINES = { path: 'Line', ring: 'Ring', round: 'Rings', sharp: 'Sharp edges' }

// lineSay tells a line in a few words.
export const lineSay = (line) => ({ path: () => `${line.closed ? 'closed, ' : ''}through ${line.path.length} places`, ring: () => 'all the way round', round: () => `${line.rings ?? 2} about a place`, sharp: () => `from ${line.sharp}° on` })[kindOf(line)]()

export class Flowing extends Pen {
  constructor(mesh) {
    super(mesh)
    this.chosen = null // which line is picked: { list: 'lines' or 'dense', i, signs, held }, held once somebody pressed it
    this.over_ = null // and which the pointer is on
    this.knob = null // the dot of it that the pointer is on
    this.trial = null // what is being drawn or changed: { list, one, i }, i being -1 for a new one
    this.known = new Map() // what is said of a line -> how it lies on the sculpt
    this.still = new Group()
    this.live = new Group()
    this.group.add(this.still, this.live)
  }

  get pen() {
    return this.own.pen
  }

  get change() {
    return flowOf(this.object)
  }

  get can() {
    return canFlow(this.object)
  }

  // open says that something is picked, which Escape lets go of first.
  get open() {
    return this.chosen
  }

  // isMirrored says of the line that is picked that the mirror closes it: both of its ends lie in the middle.
  get isMirrored() {
    const { one, axes } = this
    return Boolean(one?.path) && !one.closed && axes.some((k) => [one.path[0], one.path.at(-1)].every((p) => p[k] === 0))
  }

  // begun says that something is half done, which an undo takes back before all else.
  get begun() {
    return Boolean(this.drag)
  }

  // edge is about how long an edge of the mesh is.
  get edge() {
    const { change: own, mesh, beneath } = this
    return own?.edge ?? Math.sqrt(beneath.area / (own?.faces ?? mesh.of?.faces.length ?? FACES))
  }

  // lineOf is what the file says of a line, or null where it is gone.
  lineOf = (which) => (which && this.change?.[which.list]?.[which.i]) ?? null

  // one is the line that is picked, as it is said.
  get one() {
    return this.lineOf(this.chosen)
  }

  // lyingOf is how a line lies on the sculpt: [{ points, closed }], empty where it cannot be drawn there. With a mirror it is what
  // lies on the side that is made.
  lyingOf(list, one) {
    if (this.lain !== this.beneath.key) Object.assign(this, { lain: this.beneath.key, known: new Map() })
    const key = `${this.axes} ${list} ${JSON.stringify(one)}`
    if (!this.known.has(key)) {
      if (this.known.size > 400) this.known.clear()
      this.known.set(key, asMade(this.lay(list, one), this.axes, Boolean(one.path)))
    }
    return this.known.get(key)
  }

  lay(list, one) {
    const { ground } = this.beneath
    // A large place goes over edges and round corners, where no one ring lies about its middle.
    const about = (at, radius) => {
      try {
        return [ground.round(at, radius)]
      } catch {
        const all = [...ground.linesAbout(at, radius)]
        const { at: middle, looks } = ground.near(at)
        return all.length ? all : [{ points: circleOn(ground, middle, looks, radius), closed: true }]
      }
    }
    try {
      if (list === 'dense') return [1, 0.55].flatMap((part) => about(one.at, one.radius * part))
      if (one.path) return [ground.path(one.path, { closed: Boolean(one.closed), step: this.edge / 5 })]
      if (one.ring) return [ground.ring(one.ring, one.way ? wayOf(one.way) : null)]
      if (one.round) return Array.from({ length: one.rings ?? 2 }, (_, k) => ground.round(one.round, (one.radius * (k + 1)) / (one.rings ?? 2)))
    } catch (error) {
      this.wrongs = error.message
    }
    return []
  }

  // all are the lines and the places with smaller faces, as they are now: [{ list, i, one }].
  get all() {
    const { change: own, trial } = this
    const of = (list) => (own?.[list] ?? []).map((one, i) => ({ list, i, one: trial?.list === list && trial.i === i ? trial.one : one }))
    return [...of('dense'), ...of('lines')]
  }

  // ---- drawn

  work() {
    if (!this.beneath.ground) return
    this.standing()
    if (this.stale) this.paint()
    if (this.fresh) this.sketch()
  }

  colourOf({ list, i }) {
    const isIt = (one) => one?.list === list && one.i === i
    return isIt(this.chosen) ? INKS.picked : list === 'dense' ? INKS.dense : INKS.line
  }

  paint() {
    this.stale = false
    const lines = this.all.filter(({ list, i }) => !(this.trial?.list === list && this.trial.i === i)).flatMap((each) => this.shapeOf(each))
    this.lies(this.still, { lines })
    this.fresh = true
  }

  // shapeOf is one of them on every side, the sides that a mirror makes a little weaker.
  shapeOf({ list, i, one }, colour = this.colourOf({ list, i })) {
    const wide = list === 'dense' ? 1.75 : 3
    return this.lyingOf(list, one).flatMap(({ points, closed }) => [
      { points, closed, colour, wide },
      ...sidesOf(this.axes).map((signs) => ({ points: points.map((p) => onSide(p, signs)), closed, colour, alpha: 0.6, wide: wide * 0.8 })),
    ])
  }

  // sketch draws what the pointer is at: a line that is just being drawn, one that is being changed, the ring that a press would
  // make, or the line under the pointer.
  sketch() {
    this.fresh = false
    const { drag, trial, over_, at } = this
    const under = this.lineOf(over_) // it may have been taken back just now
    const lines = []
    const dots = []
    if (drag?.raw && drag.wandered && this.pen === 'line' && !trial) {
      for (const points of [drag.raw, ...this.others(drag.raw)]) lines.push({ points, closed: false, colour: INKS.trial, wide: 3 })
    } else if (trial) lines.push(...this.shapeOf({ ...trial }, INKS.trial))
    else if (under) lines.push(...this.shapeOf({ ...over_, one: under }, INKS.pointed))
    else if (this.guess && at) lines.push(...this.shapeOf({ list: 'lines', i: -1, one: this.guess }, INKS.trial))
    else if (at && !drag && this.pen === 'line') for (const p of [at.at, ...this.others([at.at]).flat()]) dots.push({ at: p, colour: INKS.trial, wide: 6 })
    this.lies(this.live, { lines, dots })
  }

  // ---- where the pointer is

  // find is the line that a place of the sculpt lies on, no further away than `reach`: { list, i, signs, far }, or null.
  find(at, reach) {
    let best = null
    for (const signs of [[1, 1, 1], ...sidesOf(this.axes)]) {
      const p = onSide(at, signs)
      for (const { list, i, one } of this.all) {
        for (const line of this.lyingOf(list, one)) {
          if (!isWithin(line, p, reach)) continue
          const { far } = besideLine(p, line.points, line.closed)
          if (far < reach && far < (best?.far ?? Infinity)) best = { list, i, signs, far }
        }
      }
    }
    return best
  }

  under = (hit) => (hit ? this.find(hit.at, this.pixel(hit) * NEAR) : null)

  // middleOf is the place that rings, or smaller faces, lie about: that of the surface, or the middle of a hole itself.
  middleOf({ round, at, radius }) {
    const { ground } = this.beneath
    try {
      if (round && ground.holeAt(round, radius)) return round
    } catch {
      return round // no ring lies there yet, as it is smaller than the hole
    }
    return ground.near(round ?? at).at
  }

  // knobs are the dots of the line that is picked: [{ id, at }].
  get knobs() {
    const { chosen, trial } = this
    if (!chosen?.held) return []
    const one = trial?.i === chosen.i && trial.list === chosen.list ? trial.one : this.one
    if (!one) return []
    const at = (p) => onSide(this.beneath.ground.near(p).at, chosen.signs)
    if (one.path) return one.path.map((p, id) => ({ id, at: at(p) }))
    if (one.ring) return [{ id: 'ring', at: at(one.ring) }]
    const place = one.round ?? one.at
    const middle = this.middleOf(one)
    const [rim] = this.lyingOf(chosen.list, one).toSorted((a, b) => longOf(b) - longOf(a))
    return [{ id: chosen.list === 'dense' ? 'at' : 'round', at: middle === place ? onSide(place, chosen.signs) : at(place) }, ...(rim ? [{ id: 'radius', at: onSide(rim.points[0], chosen.signs) }] : [])]
  }

  knobAt(x, y) {
    const stand = this.beneath.stands()[0]
    if (!stand) return null
    const spots = this.knobs.map((one) => ({ ...one, spot: this.stage.spot(moved(stand.matrix, one.at)) })).filter(({ spot, at }) => spot && this.beneath.sees(at, stand))
    const [near] = spots.map((one) => ({ ...one, far: Math.hypot(one.spot[0] - x, one.spot[1] - y) })).sort((a, b) => a.far - b.far)
    return near?.far <= NEAR ? near : null
  }

  point(at) {
    if (this.drag) return
    const had = this.at || this.over_ || this.knob
    this.at = at && this.can ? this.beneath.meet(at.x, at.y) : null
    this.knob = at && this.at ? this.knobAt(at.x, at.y) : null
    this.over_ = this.knob ? null : this.under(this.at)
    clearTimeout(this.rests)
    this.guess = null
    // The way that a ring goes round is looked for once the pointer rests.
    if (this.at && !this.over_ && !this.knob && this.pen === 'ring') this.rests = setTimeout(() => this.ringed(), 40)
    if (this.at || had) {
      this.fresh = true
      this.stage.wake()
    }
  }

  ringed() {
    if (!this.at || this.drag || this.pen !== 'ring' || this.mesh.pen !== this) return
    this.guess = this.ringAt(this.at)
    this.fresh = true
    this.stage.wake()
  }

  // ringAt is the ring that a press makes: { ring, way }, without a way where the shortest is right.
  ringAt(hit) {
    const { at } = this.home(this.onMiddle(hit.at, this.pixel(hit) * 4))
    const way = this.wayRound(at)
    return { ring: asPlace(at, this.edge), ...(way ? { way } : {}) }
  }

  // ---- the pointer

  press({ x, y }, event) {
    const { beneath } = this
    if (!beneath.ready(true)) return this.says('the sculpt is just being made: one moment'), true
    const hit = beneath.meet(x, y)
    this.at = hit
    if (!hit) return this.leaves(), false
    if (!this.can) return this.says(itself(this.mesh.held.name)), true
    const [knob, on] = [this.knobAt(x, y), this.under(hit)]
    if (this.pen === 'pick' && !knob && !on) return false // the view turns
    this.guess = null
    this.drag = { from: { x, y }, last: { x, y }, first: hit, hit, knob, on, alt: event.altKey, wandered: false, raw: [hit.at] }
    return true
  }

  move(x, y) {
    const { drag } = this
    if (!drag || !this.wandered(x, y)) return
    if (drag.alt) return this.turns(x, y)
    if (drag.knob) this.pulls(x, y)
    else if (this.bends) this.bent(x, y)
    else this[{ line: 'traced', ring: 'leaned', round: 'widened', dense: 'widened', pick: 'turns' }[this.pen]](x, y)
    this.fresh = true
    this.stage.wake()
  }

  // bends says whether the drag began on the very line that is picked: it takes that along.
  get bends() {
    const { drag, chosen } = this
    return Boolean(drag.bend) || Boolean(chosen?.held && drag.on && drag.on.list === chosen.list && drag.on.i === chosen.i && this.one.path)
  }

  // bent puts one more place into the line where it was taken.
  bent(x, y) {
    const { drag, chosen } = this
    if (!drag.bend) {
      const { path, closed = false } = this.one
      const p = onSide(drag.first.at, drag.on.signs)
      const { i } = besideLine(p, through(path, { closed, parts: path.length > 2 || closed ? 6 : 1 }), closed)
      const parts = path.length > 2 || closed ? 6 : 1
      const at = closed && i === 0 ? path.length : Math.floor((i - 1) / parts) + 1
      drag.bend = { ...this.one, path: path.toSpliced(at, 0, p) }
      drag.knob = { id: at }
      this.chosen = { ...chosen, signs: drag.on.signs }
    }
    this.pulls(x, y, drag.bend)
  }

  // pulls has a dot of the line that is picked follow the pointer.
  pulls(x, y, one = this.one) {
    const { drag, chosen } = this
    const hit = this.beneath.meet(x, y)
    if (!hit) return
    const { id } = drag.knob
    const p = this.onMiddle(onSide(hit.at, chosen.signs), id === 'radius' ? 0 : this.pixel(hit) * NEAR)
    const next = typeof id === 'number' ? { ...one, path: one.path.with(id, asPlace(p, this.edge)) } : id === 'radius' ? { ...one, radius: tidied(Math.max(distance(p, this.middleOf(one)), this.pixel(hit) * 3)) } : { ...one, [id]: asPlace(p, this.edge) }
    // A ring that finds its way itself keeps the one it has while it is moved, and looks for the best once it is let go.
    this.trial = { list: chosen.list, i: chosen.i, one: id === 'ring' && !one.way ? { ...next, way: (drag.way ??= planeOf(this.lyingOf('lines', one)[0])) } : next, said: next, isLoose: id === 'ring' && !one.way }
    if (this.trial.one !== this.shownAs) this.stale = true
    this.shownAs = this.trial.one
  }

  // leaned is a ring that goes the way in which one draws it.
  leaned(x, y) {
    const { drag } = this
    const hit = this.beneath.meet(x, y)
    if (!hit) return
    const way = Math.hypot(x - drag.from.x, y - drag.from.y) < 10 ? null : this.wayAcross(drag.first, hit.at)
    if (way) this.trial = { list: 'lines', i: -1, one: this.atHome({ ring: drag.first.at, way }).one }
  }

  // widened is rings about the place that was pressed, or a place with smaller faces, as wide as the pointer has gone from there.
  widened(x, y) {
    const { drag, own, pen } = this
    const hit = this.beneath.meet(x, y)
    if (!hit) return
    const middle = this.onMiddle(drag.first.at, this.pixel(hit) * CLOSE)
    const radius = tidied(distance(middle, hit.at))
    if (!(radius > this.pixel(hit) * 3)) return
    this.trial = pen === 'round' ? { list: 'lines', i: -1, one: this.atHome({ round: middle, radius, rings: own.rings }).one } : { list: 'dense', i: -1, one: this.atHome({ at: middle, radius, times: own.times }).one }
  }

  // atHome says a line on the side that a mirror makes itself: { one, signs }, signs being the side on which it was drawn.
  atHome(one) {
    const [key] = ['ring', 'round', 'at'].filter((name) => one[name])
    if (!key) {
      const middle = one.path.reduce((sum, p) => sum.map((n, k) => n + p[k]), [0, 0, 0])
      const { signs } = this.home(middle)
      return { one: { ...one, path: one.path.map((p) => asPlace(onSide(p, signs), this.edge)) }, signs }
    }
    const { at, signs } = this.home(one[key])
    return { one: { ...one, [key]: asPlace(at, this.edge), ...(one.way ? { way: onSide(one.way, signs) } : {}) }, signs }
  }

  release(lost) {
    const { drag, trial, pen } = this
    if (!drag) return
    this.drag = null
    this.trial = null
    this.shownAs = null
    this.stale = true
    this.stage.wake()
    if (lost || (drag.alt && drag.wandered)) return
    if (drag.knob && trial) return this.studio.attempt(() => this.changes(trial))
    if (!drag.wandered) return this.pressed(drag)
    if (pen === 'line') return this.studio.attempt(() => this.lined(drag))
    if (trial && this.lyingOf(trial.list, trial.one).length) return this.studio.attempt(() => this.adds(trial.list, trial.one, this.home(drag.first.at).signs))
    if (trial) return this.says(this.wrongs)
  }

  // pressed is a press that did not wander: it picks the line under it; else it makes a ring, or lets go of what is picked.
  pressed({ on, first, hit }) {
    if (on) {
      this.chosen = { ...on, held: true }
      return this.again()
    }
    if (this.pen === 'ring') {
      return this.studio.attempt(() => {
        const one = this.ringAt(hit)
        if (!this.lyingOf('lines', one).length) throw new Error('no ring goes all the way round there: press a place on a limb, or draw a line')
        this.adds('lines', one, this.home(first.at).signs)
      })
    }
    this.chosen = null
    if (this.pen === 'round' || this.pen === 'dense') this.says(this.pen === 'round' ? 'press the middle of it and drag outward, as far as the rings go' : 'press the middle of the place and drag outward, as far as it goes')
    return this.again()
  }

  // lined makes a line of what was drawn: few places, ended at the middle, at another line or where it began.
  lined({ raw, hit }) {
    const { edge, axes } = this
    const pixel = this.pixel(hit)
    const near = Math.max(edge * 0.12, pixel * 2)
    const long = longOf({ points: raw, closed: false })
    if (long < Math.max(edge * 0.8, pixel * 8)) throw new Error('that is shorter than a face: drag further, or have more faces')
    const gap = Math.min(Math.max(edge * 0.6, pixel * CLOSE), long / 4)
    let closed = distance(raw[0], raw.at(-1)) < gap
    let points = evened(closed ? raw.slice(0, -1) : raw, closed)
    for (const axis of axes) ({ points, closed } = halved(points, closed, axis, edge * 0.5))
    if (!closed) for (const i of [0, points.length - 1]) points[i] = this.ended(points[i], Math.max(pixel * CLOSE, edge * 0.4), pixel)
    const { one, signs } = this.atHome({ path: fewOf(points, { closed, near }), ...(closed ? { closed } : {}) })
    this.adds('lines', one, signs)
  }

  // ended is where the end of a line goes: to the middle, or to a line that is there, when it comes near to one.
  ended(p, near, pixel) {
    const middle = this.onMiddle(p, near)
    if (middle !== p) return middle
    const other = this.find(p, pixel * NEAR)
    return other ? onSide(besideLine(onSide(p, other.signs), this.lyingOf(other.list, this.change[other.list][other.i]).flatMap(({ points }) => points)).at, other.signs) : p
  }

  // ---- what is written

  write(title, fields) {
    const { mesh, studio } = this
    const { name } = mesh.held
    this.ways.told = null
    const later = this.change ? this.object.modifiers.slice(flowAt(this.object) + 1) : []
    studio.edit(title, (scene) => withFlow(scene, name, fields, this.mesh.mirrored))
    if (later.some(({ select }) => byNumbers(select))) this.says('some of what you did by hand tells faces by their numbers, and these are other faces now: look at it, and take it away in the pane where it is wrong. Lines come best first')
    else if (later.some(({ kind, select }) => kind === 'lay' || (select && !select.all))) this.says('what you moved, deleted or laid by hand stays where it was, and comes after the lines: where it no longer fits, edges are red. Take it away in the pane, or take this back; lines come best first')
    this.again()
  }

  // budgets writes that down once the mesh is made, with the budget in triangles that comes of it.
  budgets(title, fields, budgetOf) {
    const { mesh, studio } = this
    const { name } = mesh.held
    const next = withFlow(studio.doc.scene, name, fields, this.mesh.mirrored)
    return mesh.applies(title, next, { then: (made, scene) => change(scene, name, { budget: budgetOf(made) }) })
  }

  adds(list, one, signs) {
    const { name } = this.mesh.held
    const all = this.change?.[list] ?? []
    this.write({ path: `Draw a line on ${name}`, ring: `Ring round ${name}`, round: `Rings on ${name}` }[kindOf(one)] ?? `Smaller faces on ${name}`, { [list]: [...all, one] })
    this.chosen = { list, i: all.length, signs, held: false }
    this.again()
  }

  // changes puts what a hand changed in the place of what was there.
  changes({ list, i, one, said: own = one, isLoose = false }) {
    const way = isLoose ? this.wayRound(own.ring) : null
    if (way) return this.changes({ list, i, one: { ...own, way } })
    return this.write(`Change ${this.called({ list, i })}`, { [list]: this.change[list].with(i, own) })
  }

  // sets changes some fields of the line that is picked.
  sets(fields) {
    const { list, i } = this.chosen
    this.changes({ list, i, one: said({ ...this.one, ...fields }) })
  }

  called = ({ list, i }) => `${list === 'dense' ? 'smaller faces' : 'line'} ${i + 1} of ${this.mesh.held.name}`

  drop(which = this.chosen) {
    if (!which) return
    const { list, i } = which
    const title = `Take ${this.called(which)} away`
    this.chosen = this.over_ = this.knob = null
    this.write(title, { [list]: this.change[list].toSpliced(i, 1) })
  }

  choose(list, i) {
    this.chosen = this.chosen?.list === list && this.chosen.i === i ? null : { list, i, signs: [1, 1, 1], held: true }
    this.again()
  }

  // stop lets go of what is picked.
  stop() {
    this.chosen = null
    this.again()
  }

  click() {
    if (this.chosen) this.stop()
  }

  // renewed is told that the body is another now: a line that is gone is picked no more.
  renewed() {
    if (this.chosen && !this.one) this.chosen = null
    this.over_ = this.knob = null
    this.stale = true
  }

  // ---- words, and what lies over the view

  get hint() {
    const { chosen, one, pen, change: own } = this
    if (this.can && !own) return `Its faces are taken from the sculpt as they are. ${{ line: 'Drag over the sculpt where edges are to run', ring: 'Press a neck, an arm or a leg for a ring round it', round: 'Press the middle of an eye or a mouth and drag outward', dense: 'Press where faces are to be smaller, and drag as far as that goes', pick: 'Take one of the pens' }[pen]}: then it gets faces with four corners that follow.`
    if (!this.can) return `${itself(this.mesh.held.name)}.`
    if (this.drag?.wandered && pen === 'line' && !this.drag.knob) return 'Let go where it ends. Where it began, it closes; at the middle, it goes on in the mirror.'
    if (chosen?.held && one) {
      const how = one.path ? 'Drag one of its dots, or the line itself, to change it.' : one.ring ? 'Drag its dot to move it.' : 'Drag its middle to move it, or its rim for its size.'
      const what = chosen.list === 'dense' ? 'A place with smaller faces is' : one.round ? `The rings of number ${chosen.i + 1} are` : `${LINES[kindOf(one)]} ${chosen.i + 1} is`
      return `${what} picked. ${how} Delete takes it away.`
    }
    const first = {
      line: 'Drag over the sculpt where edges are to run: along a brow, round the lips, down a back.',
      ring: 'Press a neck, an arm or a leg: a ring goes round it the shortest way. Drag across it to say the way yourself.',
      round: 'Press the middle of an eye or a mouth and drag outward.',
      dense: 'Press where faces are to be smaller, as at a face or a hand, and drag as far as that goes.',
      pick: 'Press a line to change it or to take it away.',
    }[pen]
    return own?.lines?.length || pen === 'pick' || !own ? first : `${first} The mesh follows.`
  }

  over() {
    const { chosen, knob, beneath, stage } = this
    if (!chosen?.held || !beneath.ground) return nothing
    const [stand] = beneath.stands()
    if (!stand) return nothing
    return this.knobs.map(({ id, at }) => {
      const spot = beneath.sees(at, stand) && stage.spot(moved(stand.matrix, at))
      return spot ? svg`<circle class="flow-knob" ?data-on=${knob?.id === id || this.drag?.knob?.id === id} cx=${spot[0]} cy=${spot[1]} r=${KNOB}/>` : nothing
    })
  }

  leave() {
    clearTimeout(this.rests)
    super.leave()
  }
}

// isWithin says as quickly as can be whether a place may lie near a line.
function isWithin(line, p, near) {
  if (!line.box) {
    const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    for (const q of line.points) for (let k = 0; k < 3; k++) (low[k] = Math.min(low[k], q[k])), (high[k] = Math.max(high[k], q[k]))
    line.box = [low, high]
  }
  const [low, high] = line.box
  return p.every((n, k) => n >= low[k] - near && n <= high[k] + near)
}
