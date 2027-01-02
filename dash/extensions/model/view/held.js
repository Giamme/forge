// held.js: the one body that somebody works on in the view (ways.js): what its surface is in numbers, where a line of sight
// meets each of its copies, and the drawn mesh that goes along with a brush. It is made ready bit by bit while the page has
// nothing else to do, and made anew where the model says something else of it than what a hand did here: after an undo, or
// what an AI did.
import { filled } from '../doc/fields.js'
import { MATERIAL } from '../doc/looks.js'
import { find } from '../doc/scene.js'
import { begin, bodyOf, cancel } from '../geo/brush.js'
import { bodyIn, saidOf } from '../geo/build.js'
import { asNew, step } from '../geo/change.js'
import { formOf } from '../geo/riding.js'
import { isAspect } from '../paint/coats.js'
import { STILL, add, aimed, boxOf, boxSize, determinant, distance, inverse, matrixOf, moved, mul, product, unit } from '../geo/vec.js'
import { SHEETS } from './flat.js'
import { around } from './gesture.js'
import { Live } from './live.js'
import { idle } from './soon.js'
import { veilOf } from './shown.js'
import { Touch } from './touch.js'

const MASK = 'mask' // the mark that keeps brushes off

export class Held {
  // form is the name of a form of it that is worked on, in place of the body at rest.
  constructor(studio, name, form = null) {
    Object.assign(this, { studio, name, form })
    this.key = null // of what the numbers here are, as the builder tells one body from another
    this.awaited = null // the key of what the drawn mesh shows already, though the numbers here are not there yet
    this.raw = null // what the builder made of it
    this.state = null // the surface (geo/surface.js)
    this.solid = null // the same as a body, once somebody asks for that (body)
    this.touch = null
    this.coming = null // the next of all that, as far as it is made: { key, raw, steps }
    this.live = null // the drawn mesh, while the builder's is not the one that a hand left
    this.made = null // what that was made of
    this.dirty = false // whether a hand has changed it since
    this.veiled = false // whether it shows where the mask is
    this.plain = null // of what size all is left out that is smaller, where the view shows the form alone,
    this.shows = null // and that as it is drawn now
    this.stroke = null // the brush that is down
    this.gone = false
  }

  get stage() {
    return this.studio.stage
  }

  // object is the body's object as the model has it.
  get object() {
    return find(this.studio.doc.scene, this.name)?.object ?? null
  }

  // long is how long the body is from corner to corner, in its own metres.
  get long() {
    const { mesh } = this.raw ?? this.now().made
    if (this.measured?.mesh !== mesh) this.measured = { mesh, long: Math.hypot(...boxSize(boxOf(mesh.positions))) || 1 }
    return this.measured.long
  }

  // body is what lies in the hand now, with its faces as lists (geo/body.js): the mesh works on that. After a stroke it is made of
  // the surface that the brush has left, and only when somebody asks: of a million faces it takes a while.
  get body() {
    if (this.state) this.solid ??= asNew(bodyOf(this.state))
    return this.solid
  }

  // now is what the builder says of it: { made, key }. The key is null while nobody can say it.
  now() {
    const { builder, doc } = this.studio
    const made = builder.of(this.object, doc.scene)
    return { made, key: made.waiting ? (builder.wanted.get(this.name) ?? null) : made.key }
  }

  // ready says whether a hand can work on it. With now it is made so at once, as far as that can be. What was there before
  // stays until the next is whole.
  ready(now = false) {
    if (this.stroke) return true
    if (this.studio.doc.over) return Boolean(this.key) // something is tried out: the builder is at that
    const { made, key } = this.now()
    if (key && key === this.key) {
      if (this.awaited) this.recalled()
      return true
    }
    if (made.waiting || !made.mesh.index.length) return false
    if (this.coming?.key !== key) {
      const next = { key, raw: made }
      next.steps = [
        () => (next.body = this.bodyOf(made)),
        () => (next.state = begin(next.body)),
        () => (next.touch = new Touch(next.state)),
      ]
      this.coming = next
    }
    const { steps } = this.coming
    if (now) while (steps.length) steps.shift()()
    if (!steps.length) this.take()
    else this.later()
    return !steps.length
  }

  later() {
    if (this.waits) return
    this.waits = true
    idle(() => {
      this.waits = false
      if (this.gone || !this.coming) return
      if (this.now().key === this.coming.key) this.coming.steps.shift()?.()
      else this.coming = null
      if (this.coming?.steps.length) return this.later()
      this.stage.update() // it is taken as the view comes to be drawn
      return this.studio.draw('panes')
    })
  }

  // take has the next be what is there.
  take() {
    const { key, raw, body, state, touch } = this.coming
    this.bare()
    Object.assign(this, { key, raw, solid: body, state, touch, coming: null, awaited: null })
    if (this.form !== null) this.wear()
    this.veil()
    this.plainly()
    this.stage.update()
  }

  // drop lets go of all that was made of it.
  drop() {
    this.bare()
    Object.assign(this, { key: null, awaited: null, raw: null, state: null, solid: null, touch: null, coming: null })
  }

  // bodyOf is the body itself, or as a form has it.
  bodyOf(made) {
    const body = bodyIn(made)
    const { form, object } = this
    if (form === null) return body
    const delta = made.forms?.[form]?.positions
    if (!delta || !made.mesh.from) return saidOf(object.forms?.[form]?.modifiers).reduce((of, one) => step(of, one, { form: true }), body)
    const points = Float64Array.from(body.points)
    made.mesh.from.forEach((i, c) => {
      for (let k = 0; k < 3; k++) points[i * 3 + k] = body.points[i * 3 + k] + delta[c * 3 + k]
    })
    return { ...body, points }
  }

  // ---- where it stands

  // copies are where it stands in the scene now, each copy of its object: { matrix, back, size }.
  copies() {
    const shift = this.raw?.shift ?? [0, 0, 0]
    const out = []
    for (const { mesh } of this.stage.world.nodes.get(this.name) ?? []) {
      if (!mesh) continue
      const own = mesh.matrixWorld.elements
      const matrix = shift.some((n) => n) ? product(Array.from(own), matrixOf(shift, STILL, [1, 1, 1])) : Array.from(own)
      const back = inverse(matrix)
      const large = determinant(matrix)
      if (back) out.push({ matrix, back, size: Math.cbrt(Math.abs(large)), hand: Math.sign(large) }) // hand is -1 in a mirror
    }
    return out
  }

  // meet is what lies under a place of the view: { at, looks, face, corners, copy, place }, or null. at is told in the body's
  // own place, and place in the scene. only is the copy that it has to be on.
  meet(x, y, only = null) {
    if (!this.touch) return null
    const { from, to } = this.stage.ray(x, y)
    let best = null
    for (const copy of only ? [only] : this.copies()) {
      const hit = this.touch.meet(moved(copy.back, from), unit(aimed(copy.back, to)))
      if (!hit) continue
      const place = moved(copy.matrix, hit.at)
      const deep = distance(place, from)
      if (!best || deep < best.deep) best = { ...hit, copy, place, deep }
    }
    return best
  }

  // circle is one about a place of the surface that lies on it: [{ at, looks }], in the body's own place.
  circle({ at, looks }, radius, many = 48) {
    const [u, v] = around(looks)
    return Array.from({ length: many }, (_, i) => {
      const a = (i / many) * 2 * Math.PI
      const place = add(at, add(mul(u, Math.cos(a) * radius), mul(v, Math.sin(a) * radius)))
      return this.touch.near(place, radius * 1.01) ?? { at: place, looks }
    })
  }

  // ring is the same as places of the view.
  ring(hit, radius, many) {
    return this.circle(hit, radius, many).map(({ at }) => this.stage.spot(moved(hit.copy.matrix, at))).filter(Boolean)
  }

  // ---- the drawn mesh

  // wear has the view show what is done here, from now on until the builder has the same.
  wear() {
    if (this.live) return this.live
    this.made = this.shown()
    this.live = new Live(this.state, this.made)
    this.dirty = false
    // The builder has the body at rest: a form of it is only drawn from here.
    if (this.form !== null) this.live.follow({ points: Array.from({ length: this.state.count }, (_, i) => i), faces: null })
    this.stage.update() // which takes the mesh from here (before, after), also while a brush is down
    return this.live
  }

  // shown is what the view shows of it now: with its texture, where it has one.
  shown() {
    const { builder, doc } = this.studio
    const { object } = this
    const made = builder.of(object, doc.scene)
    return (this.stage.world.mode === 'material' && builder.coats?.of(object, made, this.over, doc.scene)) || made
  }

  // sheet is a map of its texture as numbers, or the one colour that it is all over: { made, data, size, byte } or { made,
  // plain }, made being what it is made of with that. map is one of SINGLES (world.js). It is null while it is made.
  sheet(map) {
    const { builder, doc, coats } = this.studio
    const { object } = this
    const made = builder.of(object, doc.scene)
    if (made.waiting) return null
    if (isAspect(map)) {
      const seen = coats.aspect(object, made, this.over, doc.scene, map)
      const sheet = seen?.worn[0].look.baked?.colour
      return sheet ? { made: seen, data: sheet.data, size: sheet.size, byte: null } : null
    }
    const worn = coats.of(object, made, this.over, doc.scene)
    const [key, byte = null] = SHEETS[map]
    const sheet = worn.worn?.find(({ look }) => look.baked?.[key])?.look.baked[key]
    if (sheet) return { made: worn, data: sheet.data, size: sheet.size, byte }
    const look = filled(MATERIAL, worn.worn?.[0].look ?? doc.scene.materials[this.over] ?? {})
    const grey = (n) => `rgb(${[n, n, n].map((one) => Math.round(one * 255)).join(' ')})`
    return { made: worn, plain: { colour: look.color, roughness: grey(look.roughness), metalness: grey(look.metalness), normal: '#8080ff', occlusion: grey(1), glow: look.emissive ?? '#000000', alpha: grey(look.opacity) }[map] }
  }

  // over is the material that it has of the group it lies in.
  get over() {
    return this.object.material ?? find(this.studio.doc.scene, this.name)?.path.findLast((one) => one.material)?.material
  }

  // bare has the view show what the builder has.
  bare() {
    const { live, made } = this
    if (!live) return
    for (const { mesh, copy } of this.stage.world.nodes.get(this.name) ?? []) {
      if (!mesh || !live.owns(mesh.geometry)) continue
      mesh.geometry = this.stage.world.form(made, copy)
      for (const one of mesh.children.slice()) {
        if (one.userData.veil) mesh.remove(one)
        else one.visible = true
      }
    }
    live.dispose()
    this.live = null
    this.made = null
    this.shows = null
  }

  // before is told that the view is about to show the scene: it may only take the builder's mesh in place of the one here
  // where that is the same, with its texture.
  before(world) {
    world.holds = null
    this.ready()
    // While paint waits for its texture, the one before it stays, with the new paint over it.
    if (!this.live && this.keeps && this.was) {
      if (!this.painted()) world.holds = { name: this.name, made: this.was }
      return
    }
    if (!this.live || this.studio.doc.over) return
    if (!this.stroke) {
      const { made, key } = this.now()
      if (key !== this.key && key !== this.awaited) return this.bare() // the model says something else
      if (this.form === null && !made.waiting && key === this.key && this.exchanges(world, made)) {
        this.raw = made
        this.bare()
        this.veil()
        if (!this.live) return
      }
    }
    // The form alone is in clay: its texture would lie on it torn, and it would be taken for the model itself, with its rims drawn in.
    world.holds = { name: this.name, made: this.made, isClay: this.shows !== null }
  }

  // exchanges says whether what the builder has can take the place of what is drawn here: with its texture, once that is
  // there. What shows a mask is drawn from here also then.
  exchanges(world, made) {
    if (this.shows !== null) return false
    const shown = this.shown()
    if (shown !== made && shown.key === made.key && world.mode === 'material' && !this.studio.coats.wrongs.get(this.name)) return false
    return !this.veiled || this.dirty || shown !== this.made
  }

  // painted says whether the texture of what is painted now is there, in its full size, or cannot be.
  painted() {
    const { builder, doc, coats } = this.studio
    const { object } = this
    const made = builder.of(object, doc.scene)
    if (made.waiting) return false
    if (coats.of(object, made, this.over, doc.scene) === made) return true
    const plan = coats.plan(object, made, this.over, doc.scene)
    return !plan || coats.known.has(plan.key)
  }

  // paints is told that paint is about to be put on: what the view shows until then stays until it is there.
  paints(on) {
    if (on && !this.keeps) this.was = this.shown()
    this.keeps = on
  }

  // after is told that it does: the copies have the mesh from here. Lines over it would be those of before.
  after(world) {
    const { live } = this
    if (!live || world.holds?.name !== this.name) return
    for (const { mesh } of world.nodes.get(this.name) ?? []) {
      if (!mesh || mesh.geometry === live.form) continue
      live.takes(mesh.geometry)
      live.flush()
      mesh.geometry = live.form
      for (const one of mesh.children) one.visible = false
      if (!this.veiled) continue
      const old = mesh.children.find((one) => one.userData.veil)
      if (old) Object.assign(old, { geometry: live.form, visible: true })
      else mesh.add(Object.assign(veilOf(live.form), { userData: { over: {}, veil: true } }))
    }
  }

  // flush hands to the card what has changed. Where the drawn mesh has no more room for that it is another one, which the copies have at
  // once: the one before it is gone, and nothing is to be seen of a mesh whose buffers are.
  flush() {
    const { live } = this
    if (!live.flush()) return
    for (const { mesh } of this.stage.world.nodes.get(this.name) ?? []) {
      if (!mesh || !live.owns(mesh.geometry)) continue
      mesh.geometry = live.form
      for (const one of mesh.children) if (one.userData.veil) one.geometry = live.form
    }
  }

  // plainly has the view show the form alone, without what is smaller than a size; null shows all of it again.
  plainly(size = this.plain) {
    this.plain = size
    const { state } = this
    if (!state || this.stroke || size === this.shows) return
    const live = this.wear()
    live.plain = size === null ? null : formOf(state, size).base
    this.shows = size
    live.follow({ points: Array.from({ length: state.count }, (_, i) => i), faces: null })
    this.flush()
    this.stage.update()
  }

  // ---- the mask

  // veil has the view show where the mask is, if somebody wants to see that and there is one.
  veil(on = this.wants) {
    this.wants = on
    const own = this.state?.layers.get(`mark ${MASK}`)?.data
    this.veiled = Boolean(on && own?.some((n) => n > 0))
    if (this.veiled) this.wear().masked(own)
  }

  // masks has a brush put more of it in the view about a place, or less.
  masks(place, radius, less) {
    if (!this.veiled) {
      this.veiled = true
      this.wear().masked(this.state.layers.get(`mark ${MASK}`)?.data ?? null)
    }
    if (place) this.live.mask(place, radius, less)
    this.stroke ??= MASK
  }

  // awaits is told that what shows here is in the model now, while the numbers of the body are not there yet.
  awaits() {
    this.stroke = null
    this.round = null
    this.awaited = this.now().key
  }

  unmask() {
    this.stroke = null
    this.bare()
    this.veil()
  }

  // ---- a stroke

  // begin is told that a brush is down, and dabbed what it did (geo/brush.js), once a picture.
  begin(stroke, worked) {
    const live = this.wear()
    this.worked = worked
    this.stroke = stroke
    if (live.plain && stroke.riding) live.plain = stroke.riding.skin
    const round = live.soften()
    if (round.length) live.follow({ points: round, faces: null })
  }

  dabbed(done) {
    if (!done.length) return
    this.dirty = true
    const points = done.length === 1 ? done[0].points : [...new Set(done.flatMap((one) => one.points))]
    const faces = done.some((one) => one.faces) ? [...new Set(done.flatMap((one) => one.faces ?? []))] : null
    this.live.follow({ points, faces })
    this.flush()
  }

  // end has the brush come up, and answers what came of it, as finish in geo/brush.js.
  end() {
    const { stroke } = this
    this.stroke = null
    const done = this.live.done(stroke)
    this.flush()
    this.touch.letGo(done.anew)
    return done
  }

  // take it back: what a brush did to other faces than there were cannot be, so then all is made ready anew.
  undo() {
    const { stroke, state, live, worked } = this
    if (!stroke) return
    this.stroke = null
    if (stroke.anew) return this.drop()
    const list = worked ? live.round(stroke.list) : Array.from({ length: state.count }, (_, i) => i)
    cancel(stroke)
    if (live.plain && stroke.riding) live.plain = stroke.riding.base
    state.worked = worked
    live.follow({ points: list, faces: null })
    this.flush()
    this.touch.letGo(false)
  }

  // moves shows some points elsewhere: to(place, much, i) says where. unmove puts them back.
  moves(ids, to, much) {
    const live = this.wear()
    const { state, body } = this
    this.stroke ??= 'move'
    for (const i of ids) {
      const at = to([body.points[i * 3], body.points[i * 3 + 1], body.points[i * 3 + 2]], much[i], i)
      for (let k = 0; k < 3; k++) state.points[i * 3 + k] = at[k]
    }
    this.round ??= live.round(ids)
    live.follow({ points: this.round, faces: null })
    this.flush()
    this.dirty = true
  }

  unmove() {
    this.stroke = null
    this.round = null
    if (!this.state) return
    if (this.solid) this.state.points.set(this.solid.points) // moves has asked for it before it moved any
    this.bare()
  }

  // recalled is told that what the model was just to have was taken back before the numbers of it were here: it is again as it was
  // before that, also what is drawn.
  recalled() {
    this.awaited = null
    this.unmove()
    this.veil()
    this.plainly()
  }

  // kept is told that what came of a stroke is in the model now: from then on the builder says so too.
  kept() {
    this.key = this.now().key
    this.awaited = null
    this.solid = null
  }

  dispose() {
    this.gone = true
    this.drop()
  }
}

