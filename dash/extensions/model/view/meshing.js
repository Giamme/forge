// meshing.js: the mesh of a body in a hand: its points, edges and faces lie drawn over it, are pointed at and picked, and
// what is picked is moved, pulled out, cut and closed. Each of these becomes one change at the end of what is done to the
// body, with a choice of what it is about that a person can read (choosing.js).
import { nothing, svg } from '../~kit/html.js'
import { change } from '../doc/edit.js'
import { find } from '../doc/scene.js'
import { areaVector, triangles } from '../geo/body.js'
import { CHANGES } from '../geo/change.js'
import { netOf, ringOf } from '../geo/net.js'
import { add, aimed, cross, dot, moved, mul, normalMatrix, rounded, sub, unit } from '../geo/vec.js'
import { Group } from '../vendor/three.js'
import { choiceFor, goesOn, hanging, idsOf, looped, middleOf, others, pointsIn, shrunk, spread, turnedInto } from './choosing.js'
import { onPlane } from './gesture.js'
import { Amount, Shift } from './pulling.js'
import { freed, linesOf, litOf } from './shown.js'

export const USUAL = { kind: 'faces', soft: null, steps: 1, cuts: 1 }
export const KINDS = { points: 'point', edges: 'edge', faces: 'face' }

const SLACK = 4 // px a press may wander and still be a click
const NEAR = 14 // px that a point or an edge is taken from
const FINE = 40_000 // edges that are drawn all at once
const DOTS = 8_000 // points
const LOOKED = 4_000 // that a box looks at one by one, whether something stands before them
const INKS = { edge: '#10161c', picked: '#ff9d2e', pointed: '#ffd9a0', cut: '#ffc14d' }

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

  // stroke says that something is under way which nothing may come between.
  get stroke() {
    return this.pressed
  }

  // ---- the body

  // renew takes the body as it is now, with what is picked of it from then on.
  renew() {
    const { held } = this
    if (!held.state || !held.body || held.key === this.key) return
    const was = this.of
    this.of = held.body
    this.key = held.key
    const alike = was && was.faces.length === this.of.faces.length && was.points.length === this.of.points.length
    if (this.after === 'new') {
      const made = idsOf(this.of, 'faces', { tag: 'new' })
      if (made.size) Object.assign(this.own, { kind: 'faces' })
      Object.assign(this, { picked: made, hints: [] })
    } else if (this.after !== 'same' && !alike) Object.assign(this, { picked: new Set(), hints: [] })
    this.after = 'none'
    this.at = null
    this.stale = true
    this.studio.draw('panes')
  }

  work() {
    this.renew()
    this.tries()
    if (this.stale) this.paint()
    this.group.visible = Boolean(this.of) && !this.studio.doc.over
    const { copy } = this
    if (copy) this.group.matrix.fromArray(copy.matrix)
    this.group.updateMatrixWorld(true)
  }

  // paint draws the mesh over the body, what is picked of it, and what the pointer is on.
  paint() {
    this.stale = false
    for (const one of this.group.children.slice()) freed(one)
    const { of, kind, picked, held } = this
    if (!of) return
    const points = held.live ? held.state.points : of.points
    const net = netOf(of)
    const place = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
    const lines = (list) => Float32Array.from(list.flatMap((e) => [...place(net.edges[e].a), ...place(net.edges[e].b)]))
    const moving = held.live && net.edges.length > 5000
    const groups = []
    if (net.edges.length <= FINE && !moving) {
      const [closed, open] = [[], []]
      net.edges.forEach(({ faces }, e) => (faces.length === 1 ? open : closed).push(e))
      groups.push({ list: lines(closed), colour: INKS.edge, alpha: 0.82, wide: 1.25 }, { list: lines(open), colour: '#e0162b', wide: 2.5 })
    }
    if (kind === 'edges') groups.push({ list: lines([...picked]), colour: INKS.picked, wide: 3.5 })
    if (kind === 'faces' && picked.size < FINE) groups.push({ list: lines([...turnedInto(of, 'faces', 'edges', picked)]), colour: INKS.picked, wide: 2 })
    if (groups.some(({ list }) => list.length)) this.group.add(linesOf(groups, { fades: true }))
    if (kind === 'points') {
      const all = of.points.length / 3
      const dots = (list, colour, wide) => ({ list: Float32Array.from(list.flatMap((i) => [...place(i), ...place(i)])), colour, wide })
      const own = [...(all <= DOTS && !moving ? [dots(Array.from({ length: all }, (_, i) => i).filter((i) => !picked.has(i)), INKS.edge, 5)] : []), dots([...picked], INKS.picked, 8)]
      if (own.some(({ list }) => list.length)) this.group.add(linesOf(own))
    }
    if (kind === 'faces' && picked.size) this.group.add(this.lit(picked, INKS.picked, 0.42, place))
    this.point_()
  }

  // point_ draws what the pointer is on, over all else.
  point_() {
    const { of, at, group, tool } = this
    if (this.shown) freed(this.shown)
    this.shown = null
    if (!of) return
    const net = netOf(of)
    const place = (i) => [of.points[i * 3], of.points[i * 3 + 1], of.points[i * 3 + 2]]
    if (tool === 'loopcut') {
      const list = at ? this.cut(at) : []
      if (list.length) this.shown = linesOf([{ list: Float32Array.from(list.flat(2)), colour: INKS.cut, wide: 3 }])
    } else if (at && !tool && !this.pressed && !this.held.live) {
      if (at.kind === 'faces') this.shown = this.lit([at.id], INKS.pointed, 0.4, place)
      else {
        const { a, b } = at.kind === 'edges' ? net.edges[at.id] : { a: at.id, b: at.id }
        this.shown = linesOf([{ list: Float32Array.from([...place(a), ...place(b)]), colour: INKS.pointed, wide: at.kind === 'edges' ? 4 : 10 }])
      }
    }
    if (!this.shown) return
    this.shown.renderOrder = 4
    group.add(this.shown)
  }

  lit(ids, colour, strong, place) {
    const places = []
    for (const f of ids) for (const i of triangles(this.held.live ? this.held.state.points : this.of.points, this.of.faces[f])) places.push(...place(this.of.faces[f][i]))
    return litOf(places, new Array(places.length / 3).fill(strong), colour)
  }

  leave() {
    const { of, kind, picked, held } = this
    this.stage.hands.box = null
    // Who goes on to paint may fill what they had picked.
    this.ways.chosen = of && picked.size && kind === 'faces' ? { name: held.name, key: this.key, choice: choiceFor(of, kind, picked, this.hints), many: picked.size } : null
    for (const one of this.group.children.slice()) freed(one)
    this.group.removeFromParent()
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

  // choice is what is picked as a change says it. soft has what lies round it go along.
  choice({ soft = null } = {}) {
    const { of, kind, picked } = this
    if (!picked.size) throw new Error(`Pick ${KINDS[kind] === 'edge' ? 'an edge' : `a ${KINDS[kind]}`} first`)
    const said = choiceFor(of, kind, picked, this.hints)
    return soft ? { ...said, soft } : said
  }

  // handles is where those of what is picked stand and how they lie, in the scene: { pivot, sides, looks }, or null.
  handles(kind = this.studio.tool) {
    const { of, picked, copy, studio, held } = this
    if (!of || !picked.size || !copy) return null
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
    if (!pressed) return
    const { from, last, alt, at } = pressed
    if (!pressed.wandered) {
      if (Math.hypot(x - from.x, y - from.y) < SLACK) return
      pressed.wandered = true
      const on = at && !this.tool && !alt && !this.boxing && this.picked.has(this.find(from.x, from.y)?.id)
      pressed.does = alt ? 'turn' : on ? 'move' : 'box'
      if (on) studio.gesture = new Shift(stage, studio, 'move', from, { at: at.hit.place })
      this.boxing = false
    }
    if (pressed.does === 'turn') stage.turn(x - last.x, y - last.y)
    else if (pressed.does === 'move') studio.gesture?.to(x, y, { free: this.ways.keys.ctrl })
    else {
      stage.hands.box = { from, to: { x, y } }
      stage.over.draw()
    }
    pressed.last = { x, y }
  }

  release(lost) {
    const { pressed, stage, studio } = this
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
    if (this.tool) return this.stop()
    if (!shift && this.picked.size) this.pick([])
    return undefined
  }

  // twice picks all that hangs together with what was pressed twice.
  twice({ x, y }, shift) {
    const at = !this.tool && this.find(x, y)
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
    const { studio, stage } = this
    if (!this.of || !this.held.ready(true)) return
    if (what !== 'solidify') this.choice()
    studio.gesture?.cancel()
    studio.gesture = new Amount(stage, studio, what, stage.hands.at ?? { x: stage.width / 2, y: stage.height / 2 }, { waits })
    studio.draw('view')
  }

  // gesture is one that moves, turns or sizes what is picked.
  gesture(kind, at, how) {
    return new Shift(this.stage, this.studio, kind, at, how)
  }

  // over is the line of the knife, over the view.
  over() {
    const { line } = this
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

  // with is the model with one more change of the body, or of the form that is worked on.
  with(said) {
    const { studio, held } = this
    const { name, form, object } = held
    return change(studio.doc.scene, name, form === null ? { modifiers: goesOn(object.modifiers, said) } : { forms: { ...object.forms, [form]: { ...object.forms[form], modifiers: goesOn(object.forms[form].modifiers, said) } } })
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
  async apply(title, said, { after = 'none' } = {}) {
    const { studio, held, stage } = this
    const { doc } = studio
    Object.assign(this, { trying: false, wanted: undefined, good: null })
    const scene = this.with(said)
    doc.show(scene)
    stage.update()
    studio.draw('view')
    const made = await this.made(scene)
    if (doc !== studio.doc || doc.over !== scene) return
    if (made.error) {
      doc.show(null)
      stage.update()
      throw new Error(sayOf(made.error, held.name))
    }
    this.after = after
    studio.commit(scene, title)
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
