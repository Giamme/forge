// add.js: what can be put into a model: the shapes with a picture of each, lights, a camera, an empty group, a file. A
// new thing stands on the ground where the view looks, as large as fits the view, in the group that is picked.
import { html, nothing, render } from '../~kit/html.js'
import { insert, need, resized, withLook } from '../doc/edit.js'
import { READY } from '../doc/looks.js'
import { LIGHTS, find, freshName, kindOf, namesOf } from '../doc/scene.js'
import { Builder } from '../geo/build.js'
import { SHAPES } from '../geo/shapes.js'
import { inverse, moved, rounded } from '../geo/vec.js'
import { signOf } from './signs.js'

// What a new shape is where it is not what its kind is at first.
const FIRST = {
  cone: { shape: 'cylinder', top: 0 },
  extrude: { path: 'M0 0.5L0.147 0.202L0.476 0.155L0.238 -0.077L0.294 -0.405L0 -0.25L-0.294 -0.405L-0.238 -0.077L-0.476 0.155L-0.147 0.202Z', depth: 0.2, bevel: 0.02 },
  box: { bevel: 0.03 },
}
export const KINDS = ['box', 'cylinder', 'cone', 'sphere', 'capsule', 'torus', 'icosphere', 'plane', 'lathe', 'extrude', 'tube', 'mesh']
export const labelOf = (kind) => (kind === 'cone' ? 'Cone' : SHAPES[kind].label)
const plain = (kind) => ({ shape: kind, ...FIRST[kind] })

// fitting is a round number of times that a new thing is larger or smaller for what the view shows.
const fitting = (studio) => {
  const wide = studio.stage.eye.state.far / 3
  const ten = 10 ** Math.floor(Math.log10(wide))
  return [5, 2, 1].map((n) => n * ten).find((n) => n <= wide * 1.3) ?? ten
}

// placeFor is where something new goes: the group that is picked, and a place in it.
function placeFor(studio, at) {
  const { scene, objects } = studio
  const one = objects.length === 1 ? objects[0] : null
  const group = one && kindOf(one) !== 'shape' && one.children ? one : (one && find(scene, one.name).path.at(-1)) || null
  const back = group && inverse(studio.stage.world.matrixOf(group.name) ?? [])
  return { into: group?.name ?? null, position: rounded(back ? moved(back, at) : at, 5) }
}

const builder = new Builder()

// add puts something new into the model. at is its place on the ground; without one it is where the view looks.
export function add(studio, value, { at = studio.stage.middle(), title = 'Add' } = {}) {
  let { scene } = studio.doc
  const size = fitting(studio)
  const name = freshName(namesOf(scene), value.name)
  let object = { ...value, name }
  let lift = 0
  if (object.shape) {
    object = { ...object, ...resized(object, [size, size, size]) }
    for (const key of ['bevel', 'depth']) if (object[key]) object[key] = Math.round(object[key] * size * 1e5) / 1e5
    lift = -(builder.of(object).box?.min[1] ?? 0) * (Array.isArray(object.scale) ? object.scale[1] : 1)
  } else if (object.light || object.camera) lift = object.lift * size
  delete object.lift
  const { into, position } = placeFor(studio, [at[0], at[1] + lift, at[2]])
  if (position.some(Boolean)) object.position = position
  if (object.material && READY[object.material] && !scene.materials[object.material]) scene = withLook(scene, object.material, READY[object.material])
  if (into) need(scene, into)
  studio.stage.fresh = false // it is as large as fits the view: that stays where the person has it
  studio.commit(insert(scene, [object], { into }), `${title} ${name}`, { pick: [name] })
  return name
}

export const addShape = (studio, kind, how) => add(studio, { ...plain(kind), name: labelOf(kind) }, how)
export const addLight = (studio, light, how) => add(studio, { light, name: LIGHTS[light].label, lift: light === 'sun' ? 1.5 : 1, ...(light === 'sun' ? { rotation: [35, 0, 25], intensity: 2 } : {}) }, how)
export function addCamera(studio) {
  // It sees what the view shows now.
  const { stage } = studio
  const { target, turn, lift, far, fov } = stage.eye.state
  const m = stage.eye.camera.matrixWorld.elements
  const eye = [m[12], m[13], m[14]]
  const name = freshName(namesOf(studio.doc.scene), 'Camera')
  studio.commit(insert(studio.doc.scene, [{ name, camera: true, ...(fov === 35 ? {} : { fov }), position: rounded(eye, 4), rotation: rounded([-lift, turn, 0], 2) }]), `Add ${name}`, { pick: [name] })
  return { target, far }
}
export function addGroup(studio) {
  const { scene } = studio.doc
  const name = freshName(namesOf(scene), 'Group')
  const { into, position } = placeFor(studio, studio.stage.middle())
  studio.commit(insert(scene, [{ name, ...(position.some(Boolean) ? { position } : {}), children: [] }], { into }), `Add ${name}`, { pick: [name] })
}

export class Add {
  // on: { file(), then(name) }: what is done to choose a file.
  constructor(studio, balls, on) {
    this.studio = studio
    this.balls = balls
    this.on = on
    this.pop = document.createElement('fd-popover')
    this.pop.className = 'add'
    document.body.append(this.pop)
    this.pop.addEventListener('close', () => {
      this.studio.draw()
      if (this.back) this.studio.stage.focus()
    })
  }

  get opened() {
    return this.pop.opened
  }

  open(anchor, side = 'bottom') {
    this.back = true
    this.draw()
    this.pop.open(anchor, { side })
    this.studio.draw()
    this.pop.querySelector('button')?.focus()
  }

  // draw shows the shapes; it is called again when their pictures are there.
  draw() {
    const { studio, balls } = this
    const does = (work) => () => {
      this.pop.close()
      studio.attempt(work)
    }
    const key = (title, icon, work) => html`<button type="button" class="line" @click=${does(work)}><fd-icon name=${icon} size="16"></fd-icon><span>${title}</span></button>`
    render(
      html`<div class="shapes" role="group" aria-label="Shapes" @keydown=${(event) => this.walk(event)}>
          ${KINDS.map((kind) => {
            const picture = balls.shape(plain(kind).shape, FIRST[kind] ? (({ shape: _, ...rest }) => rest)(plain(kind)) : {})
            return html`<button type="button" @click=${does(() => addShape(studio, kind))}>${picture ? html`<img src=${picture} alt="" draggable="false" />` : html`<i><fd-icon name=${signOf(plain(kind))} size="22"></fd-icon></i>`}<span>${labelOf(kind)}</span></button>`
          })}
        </div>
        <div class="lines">
          ${Object.entries(LIGHTS).map(([light, { label }]) => key(label, signOf({ light }), () => addLight(studio, light)))}
          ${key('Camera', 'camera', () => addCamera(studio))}
          ${key('Empty group', 'folder', () => addGroup(studio))}
          ${this.on.file ? key('File or drawing', 'folder-input', () => this.on.file()) : nothing}
        </div>`,
      this.pop,
    )
  }

  // The arrows go through the shapes as they stand.
  walk(event) {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[event.key]
    if (!by) return
    const all = [...event.currentTarget.children]
    const to = all[all.indexOf(document.activeElement) + by]
    if (!to) return
    event.preventDefault()
    to.focus()
  }
}
