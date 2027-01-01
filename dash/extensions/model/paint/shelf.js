// shelf.js: what one can reach for in any model: smart materials and smart masks, each with a name, a line about it, a few
// parameters and some tags, the tips and stencils of brushes, and parts: an object, or a group, with its materials. They stand in three places: `project` is the folder models/shelf of the project, which goes along
// with it; `mine` is this extension's own store, for all projects of one person; and `ready` are those that Model brings,
// which nobody changes. A thing that is used is written out in the scene with its name in `from`, so a model needs no shelf.
//
//   const shelf = new SmartShelf(forge, steps)            steps are those of the project (doc/steps.js)
//   await shelf.load()                                    reads what is there; again after the files or the store changed
//   shelf.list('material')                                [{ id, kind, name, about, tags, place, thing, parameters, wrong }]
//   materialFrom(one), layerFrom(one), maskFrom(one)      what a scene gets of it
//   await shelf.save('material', { name, about, tags, thing }, { place: 'mine', by })
//
// save, remove and rename are steps that undo takes back: in the project's own list, or in mine.
import { one as textOf } from '../doc/format.js'
import { readStrictly } from '../doc/fields.js'
import { MATERIAL, readyFor } from '../doc/looks.js'
import { SHELF, slugOf } from '../doc/library.js'
import { saidIn } from '../doc/refs.js'
import { EMPTY, find, walk } from '../doc/scene.js'
import { FOLDER } from '../doc/steps.js'
import { take } from '../doc/take.js'
import { Steps } from '../~kit/steps.js'
import { MASKS, patterned } from './masks.js'
import { MASK } from './fields.js'
import { SHELVED } from './shelved.js'
import { parametersOf, settled, turned } from './smart.js'
import { TIP } from './tips.js'

const MOST = 200_000 // characters of one thing
const GONE = 10 // things that were taken out of mine and can still come back
export const PLACES = { project: 'This project', mine: 'Mine, for all projects', ready: 'Ready' }

// KINDS says of each what its file calls it, the folder that it lies in, and how it is read: a value that is no such thing is
// an Error that says what it takes.
export const KINDS = {
  material: { label: 'Smart materials', folder: 'materials', read: readMaterial },
  mask: { label: 'Smart masks', folder: 'masks', read: readMask },
  tip: { label: 'Brush tips', folder: 'tips', read: readTip },
  stencil: { label: 'Stencils', folder: 'stencils', read: readStencil },
  part: { label: 'Parts', folder: 'parts', read: readPart },
}

function readMaterial(value) {
  const { from: _, ...look } = readStrictly(MATERIAL, value)
  return settled(look, MATERIAL)
}

// A mask is one { by, … }, a list of them, or { masks, parameters }.
function readMask(value) {
  const whole = Array.isArray(value) || value?.by !== undefined && value.by !== 'group' ? { masks: value } : value
  const { by: _, how: __, from: ___, name: ____, invert, ...rest } = whole ?? {}
  const { masks, parameters } = readStrictly({ masks: { kind: 'kinds', by: 'by', table: MASKS, common: MASK, of: null, most: 16, needed: true, about: 'the masks that it is made of' }, parameters: MASKS.group.fields.parameters }, rest)
  return settled({ by: 'group', ...(invert ? { invert: true } : {}), ...(parameters ? { parameters } : {}), masks })
}

function readTip(value) {
  const { from: _, ...tip } = readStrictly({ tip: { kind: 'fields', fields: TIP, short: 'form' } }, { tip: value }).tip
  if (!Object.keys(tip).length) throw new Error(`a tip says something of { ${Object.keys(TIP).filter((key) => key !== 'from').join(', ')} }`)
  return tip
}
function readStencil(value) {
  return readStrictly({ stencil: patterned('a pattern', { needed: true }) }, { stencil: value }).stencil
}

// A part is { object, materials }, the object as a scene has it and the materials that it names.
function readPart(value) {
  const { object, materials = {}, ...more } = value ?? {}
  if (!object || typeof object !== 'object' || Object.keys(more).length) throw new Error('a part is { "object": an object or a group as a scene has it, "materials": those that it names }')
  const { look: _, looksOf: __, high: ___, position: ____, ...own } = object
  const { scene } = take(EMPTY, { objects: [own], materials }, { strict: true })
  return { object: scene.objects[0], materials: scene.materials }
}

const wordsIn = (text, most) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most)

// readThing reads what a file of the shelf says, or what somebody wants to put there: { name, about, tags, thing }.
export function readThing(kind, value) {
  const name = wordsIn(value.name, 60)
  if (!slugOf(name)) throw new Error('it needs a name with a letter or a number in it')
  return { name, about: wordsIn(value.about, 200), tags: (Array.isArray(value.tags) ? value.tags : []).map((tag) => wordsIn(tag, 30).toLowerCase()).filter(Boolean).slice(0, 12), thing: KINDS[kind].read(value.thing) }
}

const entryOf = (kind, place, { name, about, tags, thing }) => ({ id: `${place}/${KINDS[kind].folder}/${slugOf(name)}`, kind, place, name, about, tags, thing, parameters: kind === 'part' ? [] : kind === 'material' ? parametersOf(thing, MATERIAL) : kind === 'mask' ? parametersOf(thing) : [] })

// ---- what a scene gets of a thing

// worn is a thing with some of its parameters turned: { "Wear": 0.7 }.
const worn = ({ kind, thing }, values) => (kind === 'material' ? turned(thing, values, MATERIAL) : turned(thing, values))

// materialFrom is a smart material as a material of a scene.
export const materialFrom = (one, values = {}) => ({ from: one.name, ...worn(one, values) })

// layerFrom is one as a group of layers, to lie on another material or in the paint of one object: { layer, lost }. What the
// material itself is becomes its lowest layer, Base; lost are the fields that no layer can say, such as clearcoat.
export function layerFrom(one, values = {}) {
  const { layers = [], parameters, scale, emissive, color, roughness, metalness, ...rest } = worn(one, values)
  const plain = { color: color ?? MATERIAL.color.of, roughness: roughness ?? MATERIAL.roughness.of, metalness: metalness ?? 0, ...(emissive && emissive !== '#000000' ? { glow: emissive } : {}) }
  const onBase = (target) => (typeof target === 'string' ? moved(target) : { ...target, at: moved(target.at) })
  const moved = (at) => (at.includes('/') ? at : at === 'emissive' ? 'Base/glow' : `Base/${at}`)
  const can = (target) => ['color', 'roughness', 'metalness', 'emissive'].includes(typeof target === 'string' ? target : target.at) || (typeof target === 'string' ? target : target.at).includes('/')
  const turns = Object.entries(parameters ?? {}).map(([name, { sets, ...more }]) => [name, { ...more, sets: [sets].flat().filter(can).map(onBase) }]).filter(([, { sets }]) => sets.length)
  const lost = Object.keys(rest).filter((key) => !['size', 'occlusion', 'from'].includes(key))
  return {
    layer: { kind: 'group', name: one.name, from: one.name, ...(scale && scale !== 1 ? { scale } : {}), ...(turns.length ? { parameters: Object.fromEntries(turns.map(([name, { sets, ...more }]) => [name, { ...more, sets: sets.length === 1 ? sets[0] : sets }])) } : {}), layers: [{ kind: 'fill', name: 'Base', ...plain }, ...layers] },
    lost,
  }
}

// maskFrom is a smart mask as a mask of a layer.
export const maskFrom = (one, values = {}) => {
  const { by, ...rest } = worn(one, values)
  return { by, name: one.name, from: one.name, ...rest }
}

// tipFrom and stencilFrom are what a stroke, and a layer of strokes, take of one.
export const tipFrom = (one) => ({ ...one.thing, from: one.name })
export const stencilFrom = (one) => one.thing

// partOf is an object of a scene as a part: with the materials that it names, and without where it and its copies stand.
export function partOf(scene, name) {
  const { mirror: _, repeat, ...object } = find(scene, name).object
  const own = { ...object, ...(repeat && ![repeat].flat().some(({ places }) => places) ? { repeat } : {}) }
  const looks = new Set()
  walk({ objects: [own] }, (one) => saidIn(one, 'material').forEach((look) => looks.add(look)))
  return { object: own, materials: Object.fromEntries([...looks].filter((look) => scene.materials[look]).map((look) => [look, scene.materials[look]])) }
}

// partIn puts one into a scene, where `where` says (insert in doc/edit.js): what take gives.
export const partIn = (scene, { thing: { object, materials } }, how) => take(scene, { objects: [object], materials }, how)

// ---- where they are

// Ready ones, read once: what is wrong with one is a mistake in Model itself, which a test finds.
let known = null
const readyOnes = () => (known ??= Object.entries(SHELVED).flatMap(([kind, all]) => Object.entries(all).map(([name, { about = '', tags = [], thing }]) => entryOf(kind, 'ready', readThing(kind, { name, about, tags, thing })))))

export class SmartShelf {
  constructor(bridge = null, steps = null) {
    this.bridge = bridge
    this.steps = steps
    this.own = [] // of the project and of mine
    this.mine = new Steps(filesIn(this), { at: (path) => ({ path }) })
  }

  async load() {
    const [project, mine] = await Promise.all([this.inProject(), this.inMine()])
    this.own = [...project, ...mine]
    return this
  }

  async inProject() {
    let entries = []
    try {
      ;({ entries } = await this.bridge.files.list({ folder: FOLDER, path: SHELF, deep: true }))
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
    }
    const files = entries.filter(({ dir, path }) => !dir && kindIn(path.slice(SHELF.length + 1)))
    return Promise.all(files.map(async ({ path }) => this.entry('project', path.slice(SHELF.length + 1), async () => (await this.bridge.files.read({ folder: FOLDER, path })).text)))
  }

  async inMine() {
    const { keys } = await this.bridge.store.keys({ scope: 'global', prefix: KEY })
    return Promise.all(keys.map((key) => key.slice(KEY.length)).filter(kindIn).map((path) => this.entry('mine', path, async () => (await this.bridge.store.get({ key: KEY + path, scope: 'global' })).value)))
  }

  // entry reads one, by its path in its place: materials/old-brass.json. One that says nothing is there with why.
  async entry(place, path, read) {
    const kind = kindIn(path)
    const slug = path.slice(path.indexOf('/') + 1, -5)
    const id = `${place}/${path.slice(0, -5)}`
    try {
      const said = JSON.parse(await read())
      return { ...entryOf(kind, place, readThing(kind, { ...said, thing: said[kind] })), id }
    } catch (error) {
      return { id, kind, place, name: slug, about: '', tags: [], thing: null, parameters: [], wrong: `it does not read: ${error.message}` }
    }
  }

  // list has all of them, or those of one kind: the project's first, then mine, then the ready ones.
  list(kind = null) {
    const all = [...this.own.toSorted((a, b) => (a.place === b.place ? (a.name < b.name ? -1 : 1) : a.place === 'project' ? -1 : 1)), ...readyOnes()]
    return kind ? all.filter((one) => one.kind === kind) : all
  }

  // find is the one that somebody means, by its id or its name; of two of one name the project's own. A material may also be one
  // of the ready ones without layers (doc/looks.js), which no list has: there is nothing to turn about them.
  find(said, kind = null) {
    const text = String(said).trim().toLowerCase()
    const all = this.list(kind)
    const found = all.find(({ id }) => id === text) ?? all.find(({ name }) => name.toLowerCase() === text) ?? all.find(({ id }) => id.slice(id.lastIndexOf('/') + 1) === slugOf(text))
    if (found?.wrong) throw new Error(`${found.name} on the shelf cannot be used: ${found.wrong}`)
    if (found) return found
    const ready = kind === null || kind === 'material' ? readyFor(text) : null
    if (ready) return all.find(({ name }) => name === ready.name) ?? entryOf('material', 'ready', { name: ready.name, about: '', tags: [], thing: ready.look })
    const words = text.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2)
    const near = all.filter(({ name, tags, about }) => words.some((word) => `${name} ${tags.join(' ')} ${about}`.toLowerCase().includes(word)))
    const some = near.length ? near : all
    const listed = some.slice(0, 24).map((one) => one.name).join(', ')
    throw new Error(`The shelf has no ${kind ?? 'thing'} called ${said}${listed ? `. ${near.length ? 'Near to that' : 'It has'}: ${listed}${some.length > 24 ? ` and ${some.length - 24} more` : ''}` : ''}`)
  }

  // save puts a thing there: { name, about, tags, thing }, as readThing takes it. One of that name in the same place is only
  // written over with replace. It answers the entry and the step.
  async save(kind, value, { place = 'project', replace = false, by = 'You' } = {}) {
    if (place !== 'project' && place !== 'mine') throw new Error('a thing goes to project or to mine: the ready ones stay as they are')
    const read = readThing(kind, value)
    const own = entryOf(kind, place, read)
    const path = pathOf(own)
    const text = textOf({ forge_shelf: 1, name: read.name, ...(read.about ? { about: read.about } : {}), ...(read.tags.length ? { tags: read.tags } : {}), [kind]: read.thing })
    if (text.length > MOST) throw new Error(`${read.name} says ${Math.round(text.length / 1000)} thousand characters, and ${MOST / 1000} is the most: ${kind === 'part' ? 'keep less of it, or what was formed by fewer strokes' : 'paint less of it by hand'}`)
    const step = await this.stepsOf(place).run({ title: `Keep ${read.name}`, by }, async (work) => {
      if (!(await work.has(path))) return work.create(path, text)
      if (!replace) throw new Error(`${read.name} is on the shelf already: say replace, or give this one another name`)
      return work.write(path, text)
    })
    await this.load()
    return { one: this.own.find(({ id }) => id === own.id), step }
  }

  async remove(id, { by = 'You' } = {}) {
    const one = this.owned(id)
    const step = await this.stepsOf(one.place).run({ title: `Take ${one.name} off the shelf`, by }, (work) => work.remove(pathOf(one)))
    await this.load()
    return { one, step }
  }

  // rename gives one another name, line or tags: { name, about, tags }, whatever is said of them.
  async rename(id, more, { by = 'You' } = {}) {
    const one = this.owned(id)
    if (one.wrong) throw new Error(`${one.name} ${one.wrong}`)
    const said = { name: one.name, about: one.about, tags: one.tags, thing: one.thing, ...more }
    if (slugOf(said.name) === slugOf(one.name)) return this.save(one.kind, said, { place: one.place, replace: true, by })
    const next = await this.save(one.kind, said, { place: one.place, by })
    await this.remove(id, { by })
    return next
  }

  owned(id) {
    const one = this.own.find((it) => it.id === id) ?? this.find(id)
    if (one.place === 'ready') throw new Error(`${one.name} is one of the ready ones, which stay as they are: save one of your own beside it`)
    return one
  }

  stepsOf(place) {
    if (place === 'project') return this.steps
    return this.mine
  }

  // undo takes back the last step in mine; what was done to the project's is among the steps of the project.
  async undo() {
    const done = await this.mine.undo()
    await this.load()
    return done?.step ?? null
  }

  async redo() {
    const done = await this.mine.redo()
    await this.load()
    return done?.step ?? null
  }
}

// kindIn is the kind of a thing by its path, materials/old-brass.json, or undefined for what is none.
const kindIn = (path) => (/^[a-z]+\/[^/]+\.json$/.test(path) ? Object.keys(KINDS).find((kind) => path.startsWith(`${KINDS[kind].folder}/`)) : undefined)
const pathOf = ({ id, place }) => `${place === 'project' ? `${FOLDER}/${SHELF}/` : ''}${id.slice(place.length + 1)}.json`

// ---- mine

const KEY = 'shelf/'
const TRASH = 'shelf gone/'

// filesIn has the store be files for the steps of the kit, so that undo in mine is what it is everywhere. A thing is kept as
// the text that its file would have.
function filesIn(shelf) {
  const store = () => shelf.bridge.store
  const place = (path) => ({ key: KEY + path, scope: 'global' })
  const list = { key: 'shelf steps', scope: 'global' }
  const read = async ({ path }) => {
    const { found, value, version } = await store().get(place(path))
    if (!found) throw Object.assign(new Error(`${path} is not on the shelf`), { kind: 'unavailable' })
    return { text: value, version }
  }
  return {
    store: { get: () => store().get(list), update: (_, change) => store().update(list, change) },
    files: {
      read,
      write: ({ path, text, version }) => store().set({ ...place(path), value: text, ...(version === undefined ? {} : { version }) }),
      async remove({ path }) {
        const { text } = await read({ path })
        const { keys } = await store().keys({ scope: 'global', prefix: TRASH })
        for (const key of keys.sort().slice(0, Math.max(0, keys.length + 1 - GONE))) await store().remove({ key, scope: 'global' })
        const trash = `${Date.now().toString(36)} ${path}`
        await store().set({ key: TRASH + trash, scope: 'global', value: text })
        await store().remove(place(path))
        return { trash }
      },
      async restore({ path, trash }) {
        const { found, value } = await store().get({ key: TRASH + trash, scope: 'global' })
        if (!found) throw Object.assign(new Error(`${path} is no longer in the trash`), { kind: 'unavailable' })
        await store().set({ ...place(path), value, version: '' })
        await store().remove({ key: TRASH + trash, scope: 'global' })
      },
    },
  }
}
