// texturing.js: what somebody works on of the texture of one body, and what they do with it: which layer is picked in the
// tree, whether the brush goes on the layer or on its mask, and every way to change the order, the names and the masks.
// The lists themselves are paint/stack.js; each thing done here is one step to undo.
//
// A body has several stacks of layers, one over the other: the paint on this body alone, and those of its materials, which
// other bodies may have as well. A place is { look, path }: look is the name of the material, or null for the paint, and
// path is null where the material itself is meant.
import { change, relayered, relook } from '../doc/edit.js'
import { alike } from '../doc/fields.js'
import { saidIn } from '../doc/refs.js'
import { find } from '../doc/scene.js'
import { LAYER, readLayer } from '../paint/fields.js'
import { LAYERS } from '../paint/patterns.js'
import { STROKES } from '../paint/strokes.js'
import { followed } from '../paint/smart.js'
import { alongWith, at, change as reworked, drop, duplicate, group, hide, move, belowOf, named, pathOf, put, rename, rowsOf, saidOf, titleOf, ungroup } from '../paint/stack.js'
import { looksAs } from './paint-tools.js'

const samePlace = (one, other) => one.look === other.look && `${one.path}` === `${other.path}`
export const listOf = (value) => [value ?? []].flat()

export class Texturing {
  constructor(studio) {
    this.studio = studio
    this.places = [] // those that are picked, the one that was last at the end: { look, path, layer }
    this.masks = false // whether the brush goes on the mask of what is picked
    this.folded = new Set() // the ids of groups and materials that are closed
    this.of = null // the body whose places these are
    this.join = null // what is one step with what comes under the same name
  }

  get held() {
    return this.studio.ways.held
  }

  // object is the body with what shows of it, also while a hand is on a control.
  get object() {
    return (this.held && find(this.studio.scene, this.held.name)?.object) ?? null
  }

  // ---- what there is

  // looks are the names of the materials that the body has, that of all of it first.
  get looks() {
    const { materials } = this.studio.scene
    return [...new Set([this.held.over, ...saidIn(this.object, 'material')])].filter((name) => materials[name])
  }

  get stacks() {
    if (!this.object) return []
    const { materials } = this.studio.scene
    return [{ look: null, list: this.object.paint?.layers ?? [] }, ...this.looks.map((look) => ({ look, list: materials[look].layers ?? [] }))]
  }

  listOf(look) {
    return this.stacks.find((one) => one.look === look)?.list ?? []
  }

  // idOf is what the tree calls a place, and placeOf the other way round.
  idOf({ look, path }) {
    const stack = look === null ? 'paint' : `look${this.looks.indexOf(look)}`
    return path ? `${stack}/${path.join('.')}` : stack
  }

  placeOf(id) {
    const [stack, path] = id.split('/')
    return { look: stack === 'paint' ? null : this.looks[Number(stack.slice(4))], path: path ? path.split('.').map(Number) : null }
  }

  layerAt({ look, path }) {
    return path ? (at(this.listOf(look), path) ?? null) : null
  }

  // one is the place that is picked, the last of several, and layer what lies there: null where that is a material, or where
  // nothing is.
  get one() {
    return this.places.at(-1) ?? null
  }

  get layer() {
    return this.one ? this.layerAt(this.one) : null
  }

  // follow finds again what is picked after the model has changed, also by somebody else or by an undo: where it was, or
  // where what looks just like it is now.
  follow() {
    if (!this.held?.object) return
    if (this.of !== this.held.name) Object.assign(this, { of: this.held.name, places: [], masks: false })
    const stacks = new Map(this.stacks.map(({ look, list }) => [look, list]))
    this.places = this.places.flatMap((one) => {
      const list = stacks.get(one.look)
      if (!list) return []
      if (!one.path) return [one]
      const now = at(list, one.path)
      if (now === one.layer || (now && alike(now, one.layer))) return [{ ...one, layer: now }]
      const rows = rowsOf(list)
      const same = rows.find(({ layer }) => alike(layer, one.layer)) ?? (one.layer.name && rows.find(({ layer }) => layer.name === one.layer.name))
      if (same) return [{ look: one.look, path: same.path, layer: same.layer }]
      return now?.kind === one.layer.kind ? [{ ...one, layer: now }] : []
    })
    if (!this.layer) this.masks = false
  }

  // told is what of a texture somebody has before them, for the AI's tools and the chat: { object, look, layer, name, mask },
  // look being the material whose layer it is, or null for the paint on the object, and layer its number as the tools say it.
  get told() {
    const { studio, one, layer } = this
    if (studio.ways?.way !== 'paint' || !this.held?.object) return null
    const { name: object } = this.held
    if (!one) return { object }
    return { object, look: one.look, ...(layer ? { layer: saidOf(one.path), name: titleOf(layer), mask: this.masks } : {}) }
  }

  // show picks what told says of somebody else, and has it be seen in the tree, whatever is closed there.
  show({ look = null, layer = null, mask = false }) {
    const list = this.listOf(look)
    if (!layer || !list.length) return this.pick(look ? [{ look, path: null }] : [])
    let path
    try {
      path = pathOf(list, layer)
    } catch {
      return this.pick([]) // somebody took it away meanwhile
    }
    for (let deep = look === null ? 1 : 0; deep < path.length; deep++) this.folded.delete(this.idOf({ look, path: deep ? path.slice(0, deep) : null }))
    return this.pick([{ look, path }], { masks: mask })
  }

  pick(places, { masks = false } = {}) {
    if (this.held?.object) this.of = this.held.name // follow takes them for those of the body before, else
    this.places = places.map((one) => ({ look: one.look, path: one.path, layer: this.layerAt(one) }))
    this.masks = masks && Boolean(this.layer)
    this.studio.ways.hand?.picks?.()
    this.studio.tellPicked()
    this.studio.draw()
  }

  // ---- changing it

  // as has all that work writes be one step with what was written under the same name just before.
  as(join, work) {
    const { doc } = this.studio
    // However long the hand took for this part of it.
    if (doc.last?.join === join) doc.last.when = Date.now()
    this.join = join
    try {
      return work()
    } finally {
      this.join = null
    }
  }

  // write makes another list of one stack: work(list) gives { layers, paths }, and what lies at those paths is picked then.
  // names says which layers are called otherwise from then on.
  write(look, title, work, { live = false, masks = this.masks, names } = {}) {
    const { studio } = this
    let done
    studio.edit(title, (scene) => {
      done = work(this.listIn(scene, look))
      return this.withList(scene, look, done.layers, names)
    }, { live, join: this.join })
    if (!live && done.paths) this.pick(done.paths.map((path) => ({ look, path })), { masks })
    return done
  }

  // each does the same to all places that are picked, a stack at a time.
  each(title, work, how) {
    for (const look of new Set(this.places.filter((one) => one.path).map((one) => one.look))) {
      const paths = this.places.filter((one) => one.look === look && one.path).map((one) => one.path)
      this.write(look, title, (list) => work(list, paths), how)
    }
  }

  get called() {
    const { length } = this.places
    return length === 1 ? (this.layer ? titleOf(this.layer) : this.one.look) : `${length} layers`
  }

  // change says some fields of a layer anew, null being as it is when left out.
  change(place, fields, title, live = false) {
    return this.write(place.look, title, (list) => reworked(list, place.path, fields), { live })
  }

  // exchange puts another layer in the place of one.
  exchange(place, layer, title, live = false) {
    const { kind: _, ...was } = this.layerAt(place)
    return this.change(place, { ...Object.fromEntries(Object.keys(was).map((key) => [key, null])), ...layer }, title, live)
  }

  rename(id, name) {
    const place = this.placeOf(id)
    const { name: was } = this.layerAt(place)
    const names = {}
    const work = (list) => {
      const done = rename(list, place.path, name)
      const now = at(done.layers, place.path).name
      if (was && now) names[was] = now
      return done
    }
    return this.write(place.look, `Rename ${titleOf(this.layerAt(place))}`, work, { names })
  }

  hide(id) {
    const place = this.placeOf(id)
    const layer = this.layerAt(place)
    this.write(place.look, `${layer.hidden ? 'Show' : 'Hide'} ${titleOf(layer)}`, (list) => ({ ...hide(list, place.path, !layer.hidden), paths: null }))
  }

  drop() {
    this.each(`Without ${this.called}`, (list, paths) => {
      const { layers } = drop(list, paths)
      // The one below it is picked then, so that another press takes that one.
      const [first] = paths
      const next = first.with(-1, Math.max(0, first.at(-1) - 1))
      return { layers, paths: at(layers, next) ? [next] : [] }
    }, { masks: false })
  }

  duplicate() {
    this.each(`Copy ${this.called}`, duplicate)
  }

  group() {
    this.each(`Group ${this.called}`, group, { masks: false })
  }

  ungroup() {
    this.each(`Out of ${this.called}`, ungroup, { masks: false })
  }

  // raise puts what is picked one place higher in its list, or lower.
  raise(by) {
    this.each(`${by > 0 ? 'Higher' : 'Lower'}: ${this.called}`, (list, paths) => {
      const sorted = paths.toSorted((a, b) => a.at(-1) - b.at(-1))
      const end = by > 0 ? sorted.at(-1) : sorted[0]
      const to = end.at(-1) + (by > 0 ? 2 : -1)
      const above = end.length > 1 ? at(list, end.slice(0, -1)).layers : list
      if (to < 0 || to > above.length) return { layers: list, paths }
      return move(list, paths, end.with(-1, to))
    })
  }

  // moveTo is a drop in the tree: ids of rows, before, after or into another one. The tree has the uppermost first, so before
  // one is over it.
  moveTo({ ids, to, where }) {
    const places = ids.map((id) => this.placeOf(id)).filter((one) => one.path)
    const goal = this.goalOf(to, where)
    if (!places.length || !goal) return
    const { look } = goal
    const same = places.filter((one) => one.look === look)
    const others = places.filter((one) => one.look !== look)
    if (!others.length) return void this.write(look, `Order of the layers`, (list) => move(list, same.map((one) => one.path), goal.path))
    this.across(others, goal)
  }

  // goalOf is the path that something comes to which is dropped at a row.
  goalOf(to, where) {
    const { look, path } = this.placeOf(to)
    const list = this.listOf(look)
    if (!path) return look !== null && where === 'before' ? { look: null, path: [0] } : { look, path: [list.length] }
    if (where === 'into') return { look, path: [...path, at(list, path).layers.length] }
    return { look, path: where === 'before' ? path.with(-1, path.at(-1) + 1) : path }
  }

  // across takes layers from one stack to another. A material is for any body, so what has a place on this one stays here.
  across(places, goal) {
    const { studio } = this
    const [{ look: from }] = places
    const paths = places.filter((one) => one.look === from).map((one) => one.path)
    const { gone } = drop(this.listOf(from), paths)
    if (goal.look !== null) for (const layer of gone) this.fits(layer)
    const { name } = this.held
    studio.edit(`${gone.length === 1 ? titleOf(gone[0]) : `${gone.length} layers`} to ${goal.look ?? name}`, (scene) => {
      const without = this.withList(scene, from, drop(this.listIn(scene, from), paths).layers)
      return this.withList(without, goal.look, put(this.listIn(without, goal.look), gone, { into: goal.path.length > 1 ? goal.path.slice(0, -1) : null, at: goal.path.at(-1) }).layers)
    })
    this.pick(gone.map((_, i) => ({ look: goal.look, path: goal.path.with(-1, goal.path.at(-1) + i) })))
  }

  fits(layer) {
    try {
      readLayer(layer, LAYERS, LAYER)
    } catch (error) {
      throw new Error(`${titleOf(layer)} has its place on this body alone, so it cannot go into a material that others may have as well`, { cause: error })
    }
  }

  listIn(scene, look) {
    return (look === null ? find(scene, this.held.name).object.paint?.layers : scene.materials[look].layers) ?? []
  }

  // withList is a scene with other layers in one of the stacks. What was painted on those of a material for one body goes
  // along with them.
  withList(scene, look, layers, names) {
    if (look !== null) return relook(relayered(scene, look, layers, names), look, { layers: layers.length ? layers : null })
    const { layers: _, ...rest } = find(scene, this.held.name).object.paint ?? {}
    return change(scene, this.held.name, { paint: layers.length ? { ...rest, layers: followed({ layers }, names).layers } : rest.masks ? rest : null })
  }

  // add puts layers over what is picked, or into it where that is an open group. goal says another place.
  add(layers, title, goal = this.above) {
    this.write(goal.look, title, (list) => put(list, layers, { into: goal.path.length > 1 ? goal.path.slice(0, -1) : null, at: goal.path.at(-1) }), { masks: false })
  }

  // above is where the next layer goes.
  get above() {
    const { one, layer } = this
    if (!one) return { look: null, path: [this.listOf(null).length] }
    if (!one.path) return { look: one.look, path: [this.listOf(one.look).length] }
    if (layer.kind === 'group' && !this.folded.has(this.idOf(one))) return { look: one.look, path: [...one.path, layer.layers.length] }
    return { look: one.look, path: one.path.with(-1, one.path.at(-1) + 1) }
  }

  // ---- the brush

  // goal is where the next stroke goes: { look, path, mask, fresh }. On the mask, where that is picked, and where something is
  // rubbed out of a layer that is no strokes; in the layer that is picked, or the uppermost one, where that looks as the
  // brush does; and else in a new layer over it.
  goal(look, erase, kind = 'strokes') {
    const { one, layer } = this
    if (layer && (this.masks || (erase && (one.look !== null || !layer.strokes)))) return { ...one, mask: true, fresh: false }
    const paint = this.listOf(null)
    const at = one?.look === null && layer ? one : paint.length && !one ? { look: null, path: [paint.length - 1], layer: paint.at(-1) } : null
    if (erase) {
      if (at?.layer.strokes) return { ...at, mask: false, fresh: false }
      throw new Error(paint.length ? 'Pick the layer first that you want to rub something out of' : 'There is no paint on it yet to rub out')
    }
    if (at?.layer.kind === kind && looksAs(at.layer, look) && at.layer.strokes.length < STROKES.most) return { ...at, mask: false, fresh: false }
    const above = one?.look === null ? this.above : { path: [paint.length] }
    return { look: null, path: above.path, mask: false, fresh: true, kind }
  }

  // wrote makes a step of a stroke that its pad writes down (paint/live.js): write gives the scene with it.
  wrote({ look, path, mask }, write, title) {
    this.studio.edit(title, write, { join: this.join })
    this.pick([{ look, path }], { masks: mask })
  }

  // stroke writes one down where the goal says, where there was no pad for it.
  stroke({ look, path, mask, fresh, kind }, how, stroke, title) {
    const place = { look, path }
    if (mask) return look === null ? this.strokeOnMask(place, stroke, title) : this.paintMasks(place, (one) => ({ ...one, strokes: [...one.strokes, stroke] }), title)
    if (fresh) return this.add([{ kind, ...how, strokes: [stroke] }], title, place)
    return this.write(null, title, (list) => reworked(list, path, { strokes: [...at(list, path).strokes, stroke] }))
  }

  strokeOnMask(place, stroke, title) {
    const { own } = this.masksOf(place)
    const last = own.at(-1)
    if (last?.by === 'strokes' && last.strokes.length < STROKES.most) return this.mask(place, own.with(-1, { ...last, strokes: [...last.strokes, stroke] }), title)
    // What rubs out begins with all of it, where nothing else says how much there is.
    return this.mask(place, [...own, { by: 'strokes', ...(stroke.erase && !own.length ? { full: true } : {}), strokes: [stroke] }], title)
  }

  // addPaint puts a layer on this body over what is picked, or on top of all its paint. What is pressed on goes along with the
  // coat of the material, where that chips off.
  addPaint(layer, title) {
    this.add([alongWith(layer, this.studio.scene.materials[this.looks[0]]?.layers)], title, this.one?.look === null ? this.above : { look: null, path: [this.listOf(null).length] })
  }

  // ---- masks

  // masksOf are the masks of a layer, those of the text and, for a layer of a material, what was painted on it for this body.
  masksOf(place) {
    const layer = this.layerAt(place)
    const own = listOf(layer?.mask)
    const byHand = place.look === null || !layer?.name ? null : (this.object.paint?.masks ?? []).find((one) => one.layer === layer.name)
    return { own, byHand }
  }

  isMasked(place) {
    const { own, byHand } = this.masksOf(place)
    return own.length > 0 || Boolean(byHand)
  }

  mask(place, masks, title, live = false) {
    return this.write(place.look, title, (list) => reworked(list, place.path, { mask: masks.length ? masks : null }), { live, masks: true })
  }

  // addMask puts one more mask on a layer: over those before it, only where both are.
  addMask(place, mask, title) {
    this.mask(place, [...this.masksOf(place).own, mask], title)
  }

  // below are the layers that the mask of one can go by: [{ path, title }], the nearest first. Of paint on one body those of its
  // material are among them, and say which one (look).
  below({ look, path }) {
    const own = belowOf(this.listOf(look), path).map(({ path: at, layer }) => ({ look, path: at, name: layer.name ?? null, title: titleOf(layer) }))
    const under = look === null && this.held.over ? rowsOf(this.listOf(this.held.over)).map(({ path: at, layer }) => ({ look: this.held.over, path: at, name: layer.name ?? null, title: `${titleOf(layer)} of ${this.held.over}` })) : []
    return [...own, ...under]
  }

  // goBy gives a layer a mask that goes by where another one is, which gets a name by it where it has none.
  goBy(place, other) {
    this.studio.edit(`Mask by ${other.title}`, (scene) => {
      const { layers, name } = named(this.listIn(scene, other.look), other.path)
      const next = this.withList(scene, other.look, layers)
      const own = this.listIn(next, place.look)
      const mask = [...listOf(at(own, place.path).mask), { by: 'layer', name }]
      return this.withList(next, place.look, reworked(own, place.path, { mask }).layers)
    })
  }

  // paintMasks writes what was painted by hand on a layer of a material, for this body alone. The layer gets a name by it
  // where it has none.
  paintMasks(place, work, title) {
    const { studio } = this
    const { name } = this.held
    studio.edit(title, (scene) => {
      const { layers, name: called } = named(this.listIn(scene, place.look), place.path)
      const next = this.withList(scene, place.look, layers)
      const { paint } = find(next, name).object
      const was = paint?.masks ?? []
      const i = was.findIndex((one) => one.layer === called)
      const mask = work(i < 0 ? { layer: called, strokes: [] } : was[i])
      const masks = mask ? (i < 0 ? [...was, mask] : was.with(i, mask)) : was.toSpliced(i, 1)
      const { masks: _, ...rest } = paint ?? {}
      return change(next, name, { paint: masks.length ? { ...rest, masks } : rest.layers ? rest : null })
    }, { join: this.join })
  }

  has(place) {
    return this.places.some((one) => samePlace(one, place))
  }
}
