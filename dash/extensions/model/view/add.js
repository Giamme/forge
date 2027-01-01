// add.js: what can be put into a model: the shapes with a picture of each, lights, a camera, an empty group, a file. A
// new thing stands where the view looks, beside what is there (spot.js), as large as fits the view, in the group that is
// picked.
import { html, nothing, render } from '../~kit/html.js'
import { insert, need, ordered, resized, withLook } from '../doc/edit.js'
import { READY } from '../doc/looks.js'
import { LIGHTS, find, freshName, kindOf, namesOf } from '../doc/scene.js'
import { take } from '../doc/take.js'
import { SHAPES } from '../geo/shapes.js'
import { inverse, moved, round, rounded } from '../geo/vec.js'
import { signOf } from './signs.js'
import { newSize, standing } from './spot.js'

// What a new shape is where it is not what its kind is at first.
const FIRST = {
  cone: { shape: 'cylinder', top: 0 },
  extrude: { path: 'M0 0.5L0.147 0.202L0.476 0.155L0.238 -0.077L0.294 -0.405L0 -0.25L-0.294 -0.405L-0.238 -0.077L-0.476 0.155L-0.147 0.202Z', depth: 0.2, bevel: 0.02 },
  box: { bevel: 0.03 },
  text: { text: 'Text' },
  sweep: { points: [[-0.5, 0, 0], [0.5, 0, 0], [0.5, 0, -0.5]], size: [0.18, 0.18], wall: 0.03 },
}
export const KINDS = ['box', 'cylinder', 'cone', 'sphere', 'capsule', 'torus', 'icosphere', 'plane', 'lathe', 'extrude', 'tube', 'sweep', 'loft', 'text', 'mesh']
export const labelOf = (kind) => (kind === 'cone' ? 'Cone' : SHAPES[kind].label)
const plain = (kind) => ({ shape: kind, ...FIRST[kind] })

// placeFor is where something new goes: the group that is picked, and a place in it.
function placeFor(studio, at) {
  const { scene, objects } = studio
  const one = objects.length === 1 ? objects[0] : null
  const group = one && kindOf(one) !== 'shape' && one.children ? one : (one && find(scene, one.name).path.at(-1)) || null
  const back = group && inverse(studio.stage.world.matrixOf(group.name) ?? [])
  return { into: group?.name ?? null, position: rounded(back ? moved(back, at) : at, 5) }
}

// add puts something new into the model.
export function add(studio, value, { title = 'Add' } = {}) {
  let { scene } = studio.doc
  const size = newSize(studio)
  const name = freshName(namesOf(scene), value.name)
  const { lift, ...raw } = value
  let object = { ...raw, name }
  let at = studio.stage.middle()
  if (object.shape) {
    object = { ...object, ...resized(object, [size, size, size]) }
    for (const key of ['bevel', 'depth']) if (object[key]) object[key] = Math.round(object[key] * size * 1e5) / 1e5
    at = standing(studio, object)
  } else at = [at[0], at[1] + lift * size, at[2]]
  const { into, position } = placeFor(studio, at)
  if (position.some(Boolean)) object.position = position
  if (object.material && READY[object.material] && !scene.materials[object.material]) scene = withLook(scene, object.material, READY[object.material])
  if (into) need(scene, into)
  studio.stage.stay() // it is as large as fits the view
  studio.commit(insert(scene, [ordered(object)], { into }), `${title} ${name}`, { pick: [name] })
  studio.stage.meet([name])
  return name
}

export const addShape = (studio, kind, how) => add(studio, { ...plain(kind), name: labelOf(kind) }, how)
// PEOPLE are the parts of a person that the menu has. One with a head comes with eyes, and all of them are as large as people are.
export const PEOPLE = { head: 'Head', figure: 'Figure', hand: 'Hand' }
const WIDE = { head: 0.15, figure: 0.6, hand: 0.12 } // metres from its middle to what stands beside it
export function addPerson(studio, part) {
  const label = PEOPLE[part]
  const objects = [{ name: label, shape: 'person', part }, ...(part === 'hand' ? [] : [{ name: `Eyes of ${label.toLowerCase()}`, shape: 'eyes', of: label }])]
  // Beside all that is there, on the ground.
  const { max } = studio.stage.world.boxOf(studio.scene.objects.map((one) => one.name))
  const { into, position } = placeFor(studio, [Number.isFinite(max[0]) ? round(max[0] + WIDE[part], 3) : 0, 0, 0])
  if (position.some(Boolean)) objects[0].position = position
  const made = take(studio.doc.scene, { objects }, { where: { into }, strict: true })
  const [name] = made.objects.map((one) => one.name)
  studio.commit(made.scene, `Add ${name}`, { pick: [name] })
  studio.stage.fit([name]) // it has a size of its own, whatever the view shows
  return name
}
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
  // on: { file(), project(anchor), parts() }: what is done to choose a file, something that the project has, or a part of the shelf.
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
    this.at = anchor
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
          ${Object.entries(PEOPLE).map(([part, label]) => key(label, part === 'hand' ? 'shape-hand' : 'shape-person', () => addPerson(studio, part)))}
          ${Object.entries(LIGHTS).map(([light, { label }]) => key(label, signOf({ light }), () => addLight(studio, light)))}
          ${key('Camera', 'camera', () => addCamera(studio))}
          ${key('Empty group', 'folder', () => addGroup(studio))}
          ${key('Ready part', 'part', () => this.on.parts())}
          ${key('File or drawing', 'folder-input', () => this.on.file())}
          ${this.has() ? key('From the project', 'package-open', () => this.on.project(this.at)) : nothing}
        </div>`,
      this.pop,
    )
  }

  // has says whether the project has something to bring in.
  has() {
    const { library, doc } = this.studio
    return library.others.length > 0 || library.models.some((one) => one.path !== doc.folder)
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
