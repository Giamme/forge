// stock.js: what lies on the shelf, for the pane that shows it (shelf-pane.js), and what happens when somebody takes some of
// it: a press, or a drop on a body, on a layer or between two of them. An entry is { kind, place, group, name, about, tags }
// with `one`, the thing as paint/shelf.js has it; that of a material has `look` as well, a mask by a plain rule has only
// `thing`, and a ready part (geo/parts.js) has `part`, its name there. place is project, mine, ready, or model for the materials of the open one.
import { readOnto, setOnto } from '../ai/onto.js'
import { change, paint } from '../doc/edit.js'
import { alike } from '../doc/fields.js'
import { GROUPS, MATERIAL, READY } from '../doc/looks.js'
import { FOLDER } from '../doc/steps.js'
import { SHELF, stemOf } from '../doc/library.js'
import { find, freshName, readLook, walk } from '../doc/scene.js'
import { take } from '../doc/take.js'
import { PARTS } from '../geo/parts.js'
import { MASKS } from '../paint/masks.js'
import { LAYERS } from '../paint/patterns.js'
import { SmartShelf, layerFrom, maskFrom, materialFrom, partIn, partOf } from '../paint/shelf.js'
import { followed } from '../paint/smart.js'
import { titleOf } from '../paint/stack.js'
import { adopt, give } from './about-look.js'
import { DRAWS, GOES_THROUGH } from './paint-tools.js'
import { standing } from './spot.js'
import { stencilsFor, tipOf, tipsFor } from './tips.js'

const RULES = Object.entries(MASKS).filter(([by, { fields }]) => by !== 'group' && !Object.values(fields).some((field) => field.needed))
const BY_RULE = RULES.map(([by, { label, about }]) => ({ kind: 'masks', place: 'ready', group: 'By a rule', name: label, about, thing: { by } }))
const GROUP_OF = new Map(Object.entries(GROUPS).flatMap(([group, names]) => names.map((name) => [name, group])))
const PLAIN = Object.entries(GROUPS).flatMap(([group, names]) => names.map((name) => ({ kind: 'materials', place: 'ready', group, name, look: READY[name], one: { kind: 'material', name, thing: READY[name] } })))
const KIND = { materials: 'material', masks: 'mask', tips: 'tip', stencils: 'stencil', parts: 'part' }
const READY_PARTS = Object.entries(PARTS).map(([part, { group, about, tags = [] }]) => ({ kind: 'parts', place: 'ready', group, name: part[0].toUpperCase() + part.slice(1), about, tags, part }))
const METAL = 'steel' // what a ready part is made of, where none in the model says another
const HOLDS = { project: 'the project’s shelf', mine: 'your own shelf' }

export class Stock {
  constructor(studio) {
    this.studio = studio
    this.smart = new SmartShelf()
    this.did = null // what was done to the shelf last, which can be taken back: { said, back }
  }

  get works() {
    return this.studio.texturing
  }

  // open has the shelf be that of a project. What is wrong with it is said once, and the ready ones are there anyway.
  open(bridge, steps) {
    this.smart = new SmartShelf(bridge, steps)
    this.did = null
    return this.load()
  }

  async load() {
    const { smart, studio } = this
    if (!smart.bridge) return
    await smart.load()
    if (smart === this.smart) studio.draw('panes')
  }

  // heard is told by the app which files of the project are others now: none of them named means that it cannot say.
  heard(paths) {
    if (!paths.length || paths.some((path) => path.startsWith(`${FOLDER}/${SHELF}`) || path === FOLDER)) return this.load()
  }

  // list has all of a kind, the project's first, then a person's own, then the ready ones.
  list(kind) {
    const all = this.smart.list(KIND[kind] ?? kind).map((one) => ({ kind, id: one.id, place: one.place, name: one.name, about: one.about, tags: one.tags, wrong: one.wrong, one, group: kind === 'materials' || kind === 'masks' ? (GROUP_OF.get(one.name) ?? 'Smart') : 'Ready', ...(kind === 'materials' && one.thing ? { look: one.thing } : {}) }))
    if (kind === 'masks') return [...all, ...BY_RULE]
    if (kind === 'parts') return [...all, ...READY_PARTS]
    if (kind === 'tips' || kind === 'stencils') {
      // What the shelf has by a name of its own is not there once more by its form.
      const names = new Set(all.map(({ name }) => name.toLowerCase()))
      return [...all, ...(kind === 'tips' ? tipsFor : stencilsFor)(this.studio.photos).filter(({ name }) => !names.has(name.toLowerCase()))]
    }
    if (kind !== 'materials') return all
    // The ready ones with layers are among those of Model's shelf; the plain ones are not.
    const smart = new Set(all.filter(({ place }) => place === 'ready').map(({ name }) => name))
    return [...all.filter(({ place, name }) => place !== 'ready' || !GROUP_OF.has(name)), ...PLAIN.map((one) => (smart.has(one.name) ? all.find(({ place, name }) => place === 'ready' && name === one.name) : one))]
  }

  // ---- taking some of it

  // use gives one to what is picked: a material to the bodies, and where none is picked to the model; a mask to the layer.
  use(entry) {
    const { studio, works } = this
    const { kind, place, name } = entry
    this.sound(entry)
    if (kind === 'materials') {
      if (studio.picked.length) return this.give(entry, studio.picked)
      if (place !== 'model') return adopt(studio, this.valueOf(entry))
      studio.look = studio.look === name ? null : name
      return studio.draw()
    }
    if (kind === 'parts') return this.part(entry)
    if (studio.ways.way === 'sculpt' && kind !== 'masks') {
      const file = this.pictureOf(entry)
      if (!file) throw new Error(`${name} is no picture: a brush that sculpts presses in only those`)
      return studio.ways.change(kind === 'tips' ? { brush: 'stamp', file } : { brush: 'pattern', tile: file })
    }
    if (kind === 'tips') return this.brush({ tip: tipOf(this.partOf(entry)) })
    if (kind === 'stencils') return this.brush({ stencil: this.has(entry) ? null : this.partOf(entry) })
    if (!works.layer) throw new Error('Pick the layer first that the mask is for')
    return works.addMask(works.one, this.maskOf(entry), `Mask ${works.called}: ${name}`)
  }

  sound({ name, wrong }) {
    if (wrong) throw new Error(`${name} on the shelf cannot be used: ${wrong}`)
  }

  // partOf is a tip or a stencil as the brush takes it. A tip says what on the shelf it is; a stencil has no place for that.
  partOf = ({ kind, thing, one }) => (one ? { ...one.thing, ...(kind === 'tips' ? { from: one.name } : {}) } : thing)

  // pictureOf is the picture that a tip or a stencil is, which a brush can press into a body; null for one that is none.
  pictureOf = (entry) => this.partOf(entry)?.file ?? null

  // has says of a tip or a stencil whether the brush has it.
  has(entry) {
    const { way, set } = this.studio.ways
    if (way === 'sculpt') return set.sculpt.brush === (entry.kind === 'tips' ? 'stamp' : 'pattern') && this.pictureOf(entry) === set.sculpt[entry.kind === 'tips' ? 'file' : 'tile']
    const { tip, stencil } = this.studio.ways.set.paint
    return entry.kind === 'tips' ? alike(tip ?? null, tipOf(this.partOf(entry))) : Boolean(stencil) && alike(stencil, this.partOf(entry))
  }

  // brush gives the hand something: the tool that it has goes on with that, and one that can do nothing with it makes way for
  // the brush. A tip is for all that draws a line, a stencil for all that brings paint.
  brush(fields) {
    const { ways } = this.studio
    const { tool } = ways.set.paint
    const fits = 'tip' in fields ? DRAWS.includes(tool) : GOES_THROUGH.includes(tool)
    return ways.change({ ...fields, ...(fits ? {} : { tool: 'brush' }) })
  }

  maskOf = ({ thing, one }) => thing ?? maskFrom(one)

  // valueOf is a material as the scene takes it: one that it has or that is ready by its name, one of the shelf written out,
  // under a name that is free, unless the scene has the very same already: both as they are read, with their fields in one order.
  valueOf({ place, name, one }) {
    if (place === 'model' || !one.id) return name
    const { materials } = this.studio.doc.scene
    const look = materialFrom(one)
    const read = readLook(look, () => {})
    const same = Object.keys(materials).find((own) => alike(materials[own], read))
    return same ?? { ...look, name: freshName(new Set(Object.keys(materials)), name) }
  }

  give(entry, names) {
    const { studio } = this
    this.sound(entry)
    const value = this.valueOf(entry)
    if (typeof value === 'string') return give(studio, value, names)
    return studio.edit(`${entry.name} on ${studio.called(names)}`, (scene) => paint(scene, names, value))
  }

  // part puts a part into the model. hit is the place on a body where somebody let go of it, { name, point }: there it stands on the surface
  // and goes along with that body; or { at }, a place on the ground. Without one it stands beside what is there.
  async part(entry, hit = null) {
    const { studio } = this
    const { builder, doc } = studio
    this.sound(entry)
    for (;;) {
      const { scene } = doc
      const { object, path } = hit?.name ? find(scene, hit.name) : { path: [] }
      const group = path.findLast((one) => one.children && !one.join)
      const where = group ? { where: { into: group.name } } : {}
      const made = entry.one ? partIn(scene, entry.one, where) : take(scene, { objects: [{ name: entry.name, shape: 'part', part: entry.part, material: metalIn(scene) }] }, { ...where, strict: true })
      const names = made.objects.map(({ name }) => name)
      await builder.ready(made.scene)
      if (doc !== studio.doc) return
      if (doc.scene !== scene) continue // it was changed meanwhile
      const next = object ? setOnto(made.scene, builder, names, readOnto({ object: object.name, at: [hit.point] }, entry.name)).scene : change(made.scene, names[0], { position: standing(studio, made.objects[0], hit) })
      studio.stage.stay()
      studio.commit(next, `Add ${names[0]}`, { pick: names })
      if (!hit) studio.stage.meet(names)
      return
    }
  }

  // onBody is a drop on a body: what is picked with it gets the material as well.
  onBody(entry, name) {
    const { studio } = this
    if (entry.kind === 'materials') return this.give(entry, studio.picked.includes(name) ? studio.picked : [name])
    if (studio.ways.held?.name !== name) throw new Error(`${name} is not the body that is painted: pick it first`)
    return this.use(entry)
  }

  // onRow is a drop on the tree of layers: { to, where } as the tree tells it.
  onRow(entry, { to, where }) {
    const { works } = this
    this.sound(entry)
    if (entry.kind === 'tips') return this.use(entry)
    if (entry.kind === 'masks') return works.addMask(works.placeOf(to), this.maskOf(entry), `Mask: ${entry.name}`)
    if (entry.kind === 'stencils') return this.through(works.placeOf(to), entry)
    const { look, path } = works.placeOf(to)
    // On the row of a material the other one takes its place; between layers it is a group of its own.
    if (look !== null && !path && where === 'into') return this.give(entry, [works.held.name])
    return this.layer(entry, works.goalOf(to, where))
  }

  // through has a layer show only through a stencil: strokes have a place for one, all else a mask by its pattern.
  through(place, entry) {
    const { works } = this
    const title = `${titleOf(works.layerAt(place))} through ${entry.name}`
    const pattern = this.partOf(entry)
    if (works.layerAt(place).kind === 'strokes') works.change(place, { stencil: pattern }, title)
    else works.addMask(place, { by: 'pattern', pattern }, title)
    works.pick([place])
  }

  // layer puts a material on as a group of layers, over what lies beneath.
  layer(entry, goal) {
    const { works, studio } = this
    const { name, look, one } = entry
    this.sound(entry)
    const { layer, lost } = layerFrom(one ?? { kind: 'material', name, thing: look })
    // Only what is on the shelf can be found there again.
    const { from: _, ...rest } = layer
    works.add([one?.id ? layer : rest], `${name} as layers`, goal)
    // It is one thing until somebody wants to look into it.
    works.folded.add(works.idOf(works.one))
    if (lost.length) studio.say(`${name} is on as layers`, `Layers cannot say its ${lost.join(', ')}: give it as the material for that.`, 'amber')
  }

  // ---- keeping something

  // keeps is what of what is picked could go on the shelf as one of a kind: { title, name, thing, less }, or null. less is
  // what stays behind.
  keeps(kind) {
    const { works, studio } = this
    if (kind === 'masks') {
      if (!works.held || !works.layer) return null
      const { own, byHand } = works.masksOf(works.one)
      const mask = own.filter(loose)
      if (!mask.length) return null
      const whole = mask.length === 1 && mask[0].by === 'group' ? mask[0] : null
      return { title: `the mask of ${works.called}`, name: whole?.name ?? `${works.called} mask`, thing: whole ? strip(whole) : mask, less: Boolean(byHand) || mask.length < own.length }
    }
    if (kind === 'tips' || kind === 'stencils') {
      if (studio.ways.way === 'sculpt') return this.pressed(kind)
      const { tip, stencil } = studio.ways.set.paint
      const { from, ...thing } = (kind === 'tips' ? tip : stencil) ?? {}
      return Object.keys(thing).length ? { title: `the ${kind === 'tips' ? 'tip' : 'stencil'} of the brush`, name: from ?? '', thing, less: false } : null
    }
    if (kind === 'parts') return studio.objects.length === 1 ? { title: studio.objects[0].name, name: studio.objects[0].name, thing: partOf(studio.doc.scene, studio.objects[0].name), less: false } : null
    if (kind !== 'materials') return null
    const { layer } = works.held ? works : {}
    if (layer?.kind === 'group') return this.asMaterial(layer.name ?? 'Layers', layer.parameters ? { parameters: layer.parameters } : {}, layer.layers, 'the group ')
    const { held } = works
    if (!held) return studio.look && studio.scene?.materials[studio.look] ? this.asMaterial(studio.look, studio.scene.materials[studio.look]) : null
    const { material, paint: own } = held.object
    const look = studio.scene.materials[material]
    if (!look && !own?.layers) return null
    // What lies on this body above its material belongs to how it looks. Its material row alone gives the material alone.
    const all = works.one && works.one.look !== null ? look?.layers : [...(look?.layers ?? []), ...(own?.layers ?? [])]
    return this.asMaterial(material ?? held.name, look ?? {}, all ?? [])
  }

  // pressed is the picture that a brush that sculpts presses in, as a tip or a stencil.
  pressed(kind) {
    const { [kind === 'tips' ? 'file' : 'tile']: file } = this.studio.ways.set.sculpt
    return file ? { title: 'the picture of the brush', name: stemOf(file), thing: kind === 'tips' ? { file } : { kind: 'picture', file }, less: false } : null
  }

  asMaterial(name, look, layers = look.layers ?? [], said = '') {
    const { less, layers: kept } = loosened(layers)
    const { from: _, layers: __, three: ___, name: ____, ...rest } = look
    if (!kept.length && !Object.keys(rest).length) return null
    // What turned a layer that stays behind goes with it.
    return { title: `${said}${name}`, name, thing: followed({ ...rest, ...(kept.length ? { layers: kept } : {}) }, {}, MATERIAL), less }
  }

  // save asks for a name, and puts what is kept on one of the two shelves.
  async save(kind, place, kept = this.keeps(kind)) {
    const { ui } = this.studio.bridge
    if (!kept) throw new Error('Pick first what you want to save')
    const { value: name } = await ui.prompt({ title: `Save ${kept.title}`, text: `It goes on ${HOLDS[place]}.${kept.less ? ' What was painted or rubbed out by hand belongs to this body, and stays behind.' : ''}`, label: 'Name', value: kept.name, confirm: 'Save' })
    if (name === null) return
    return this.put(kind, { name, thing: kept.thing }, place)
  }

  // put writes one there. One that has its name already is only written over when somebody says so.
  async put(kind, { name, about = '', tags = [], thing }, place) {
    const { smart, studio } = this
    const value = { name, about, tags, thing }
    const there = smart.list(KIND[kind]).find((one) => one.place === place && one.name.toLowerCase() === name.trim().toLowerCase())
    if (there) {
      const { confirmed } = await studio.bridge.ui.confirm({ title: `Write over ${there.name}?`, text: `There is one of that name on ${HOLDS[place]}. Models that use it stay as they are.`, confirm: 'Write over it' })
      if (!confirmed) return
      if (!about) Object.assign(value, { about: there.about, tags: there.tags })
    }
    const { one, step } = await smart.save(KIND[kind], value, { place, replace: Boolean(there) })
    this.tell(`${one.name} is on ${HOLDS[place]}`, place, step)
  }

  copy({ kind, place, one }) {
    this.sound(one)
    return this.put(kind, one, place === 'mine' ? 'project' : 'mine')
  }

  async remove({ id, place, name }) {
    const { step } = await this.smart.remove(id)
    this.tell(`${name} is off ${HOLDS[place]}`, place, step)
  }

  // tell has the pane say what was done, with a way back: the undo of the page is that of the open model.
  tell(said, place, step) {
    const { smart, studio } = this
    const back = async () => {
      if (place === 'mine') await smart.undo()
      else await studio.steps.undo(({ id }) => id === step.id)
      this.did = null
      await this.load()
    }
    this.did = { said, back }
    studio.draw('panes')
  }
}

// metalIn is what the ready parts of a scene are made of: another one is of the same.
function metalIn(scene) {
  let found = METAL
  walk(scene, (one) => void (one.shape === 'part' && one.material && (found = one.material)))
  return found
}

// loose says whether a mask could lie on any body.
const loose = (mask) => (mask.by === 'group' ? mask.masks.every(loose) : Boolean(MASKS[mask.by]))
const strip = ({ from: _, name: __, how: ___, ...rest }) => rest

// loosened are layers without what has its place on one body alone: { layers, less }, less being whether some was left out.
function loosened(layers) {
  let less = false
  const out = layers.flatMap((layer) => {
    if (!LAYERS[layer.kind] || layer.select) return (less = true), []
    const { mask, ...rest } = layer
    const kept = [mask ?? []].flat().filter((one) => loose(one) || !(less = true))
    const inner = layer.kind === 'group' ? loosened(layer.layers) : null
    if (inner?.less) less = true
    if (inner && !inner.layers.length) return []
    return [{ ...rest, ...(inner ? { layers: inner.layers } : {}), ...(kept.length ? { mask: kept.length === 1 && !Array.isArray(mask) ? kept[0] : kept } : {}) }]
  })
  return { layers: out, less }
}
