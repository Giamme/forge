// stock.js: what lies on the shelf, for the pane that shows it (shelf-pane.js), and what happens when somebody takes some of it:
// a press, or a drop on a body, on a layer or between two of them. An entry is { kind, place, group, name, about, tags, look }
// for a material, with thing in place of look for a mask, a tip and a stencil; place is ready, project, mine, or model for the
// materials of the open one.
import { paint } from '../doc/edit.js'
import { GROUPS, READY } from '../doc/looks.js'
import { freshName } from '../doc/scene.js'
import { MASKS } from '../paint/masks.js'
import { adopt, give } from './about-look.js'

const RULES = Object.entries(MASKS).filter(([by, { fields }]) => by !== 'group' && by !== 'strokes' && !Object.values(fields).some((field) => field.needed))
const READY_ONES = {
  materials: Object.entries(GROUPS).flatMap(([group, names]) => names.map((name) => ({ kind: 'materials', place: 'ready', group, name, look: READY[name] }))),
  masks: RULES.map(([by, { label, about }]) => ({ kind: 'masks', place: 'ready', group: 'By a rule', name: label, about, thing: { by } })),
  tips: [],
  stencils: [],
}

export class Stock {
  constructor(studio) {
    this.studio = studio
  }

  get works() {
    return this.studio.texturing
  }

  list(kind) {
    return READY_ONES[kind]
  }

  picture() {
    return null
  }

  // ---- taking some of it

  // use gives one to what is picked: a material to the bodies, a mask to the layer, a tip or a stencil to the brush, which
  // lets go of it again when it has it.
  use(entry) {
    const { studio, works } = this
    const { kind, place, name, thing } = entry
    if (kind === 'materials') {
      if (studio.picked.length) return this.give(entry, studio.picked)
      if (place !== 'model') return adopt(studio, place === 'ready' ? name : entry)
      studio.look = studio.look === name ? null : name
      return studio.draw()
    }
    if (kind === 'masks') {
      if (!works.layer) throw new Error('Pick the layer first that the mask is for')
      return works.addMask(works.one, thing, `Mask ${works.called}: ${name}`)
    }
    const field = kind === 'tips' ? 'tip' : 'stencil'
    const has = studio.ways.set.paint[field]?.name === name
    return studio.ways.change({ [field]: has ? null : { ...thing, name } })
  }

  give({ place, name, look }, names) {
    const { studio } = this
    if (place === 'ready' || place === 'model') return give(studio, name, names)
    return studio.edit(`${name} on ${studio.called(names)}`, (scene) => paint(scene, names, { ...look, name: freshName(new Set(Object.keys(scene.materials)), name) }))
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
    if (entry.kind === 'masks') {
      const place = works.placeOf(to)
      return works.addMask(place, entry.thing, `Mask: ${entry.name}`)
    }
    const { look, path } = works.placeOf(to)
    // On the row of a material the other one takes its place; between layers it is a group of its own.
    if (look !== null && !path && where === 'into') return this.give(entry, [works.held.name])
    return this.layer(entry, works.goalOf(to, where))
  }

  // layer puts a material on as a group of layers, over what lies beneath.
  layer({ name, look }, goal) {
    const { color, roughness, metalness, layers = [] } = look
    const base = { kind: 'fill', name: 'Base', ...(color ? { color } : {}), ...(roughness === undefined ? {} : { roughness }), ...(metalness === undefined ? {} : { metalness }) }
    const { works } = this
    works.add([{ kind: 'group', name, layers: [base, ...layers] }], `${name} as layers`, goal)
    // It is one thing until somebody wants to look into it.
    works.folded.add(works.idOf(works.one))
  }

  // ---- keeping something

  // keeps says what of what is picked could go on the shelf as one of a kind: { title, run }, or null.
  keeps() {
    return null
  }
}
