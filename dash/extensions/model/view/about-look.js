// about-look.js: what a material is like, in the pane of what is picked: of the objects that are, or the one that was
// picked among the materials.
import { html, nothing } from '../~kit/html.js'
import { made, paint, relook, removeLook, renameLook, usersOf } from '../doc/edit.js'
import { filled } from '../doc/fields.js'
import { folderOf } from '../doc/library.js'
import { EVEN, MATERIAL, PLAIN } from '../doc/looks.js'
import { find, freshName } from '../doc/scene.js'
import { elsewhere } from './elsewhere.js'
import { control, labelOf, row } from './fields.js'
import { Layers } from './layers.js'

const FIRST = ['color', 'metalness', 'roughness']
const MORE = { Glow: ['emissive', 'emissiveIntensity'], 'Glass and see-through': ['transmission', 'opacity', 'ior', 'thickness'], Coat: ['clearcoat', 'sheen'], 'Back and holes': ['doubleSided', 'cutout'] }

const LAID = ['scale', 'tile', 'occlusion'] // of one that has a texture of layers
const OFFERED = 30 // materials of the scene that a menu has at the most

export class AboutLook {
  constructor(studio, balls) {
    this.studio = studio
    this.balls = balls
    this.layers = new Layers(studio)
    this.shown = new Map() // which groups of fields a person has opened or closed
  }

  // ball is a material as a small picture, or a spot of its colour: until that is drawn, and for as long as it is not wanted.
  ball = (look, size = 22, wanted = true) => {
    const picture = wanted ? this.balls.of(look) : null
    return picture ? html`<img class="ball" src=${picture} width=${size} height=${size} alt="" draggable="false" />` : html`<i class="ball" style=${`width: ${size}px; height: ${size}px; background: ${look.color ?? PLAIN.color}`}></i>`
  }

  // ---- of the picked objects

  // whose is the name of the material that an object has in a scene: its own, or the one of the group it lies in.
  whose(object, scene = this.studio.scene) {
    if (object.material) return { name: object.material, from: null }
    const over = find(scene, object.name)?.path.findLast((one) => one.material)
    return { name: over?.material ?? null, from: over?.name ?? null }
  }

  ofObjects(objects) {
    const { studio } = this
    const { scene, readOnly } = studio
    const names = objects.map((one) => one.name)
    const all = objects.map((one) => this.whose(one))
    const [{ name, from }] = all
    const mixed = all.some((one) => one.name !== name)
    const look = name && scene.materials[name]
    // A group without one has nothing to change: its parts have theirs. Nor has what stands for a 3D file: the file has.
    const holds = objects.every((one) => one.children)
    const brings = objects.every((one) => one.shape === 'file')
    const shown = mixed || ((holds || brings) && !look) ? null : (look ?? PLAIN)
    // What is changed where there is no material of its own makes one. That goes by the model as it is kept: the one that
    // shows has it already while a hand is on a control.
    const set = (fields, now) => {
      const kept = studio.doc.scene
      const { name, from } = this.whose(find(kept, names[0]).object, kept)
      const look = name && kept.materials[name]
      if (look && !from) return studio.edit(`Material ${name}`, (one) => relook(one, name, fields), { live: now })
      const own = Object.fromEntries(Object.entries({ ...look, ...fields }).filter(([, value]) => value !== null))
      const called = freshName(new Set(Object.keys(kept.materials)), names.length === 1 ? `${names[0]} material` : 'Material')
      return studio.edit(`Material of ${studio.called(names)}`, (one) => paint(one, names, { ...own, name: called }), { live: now })
    }
    const others = look ? usersOf(scene, name).filter((one) => !names.includes(one)).length : 0
    const alone = () => studio.attempt(() => {
      const called = freshName(new Set(Object.keys(scene.materials)), name)
      studio.commit(paint(studio.doc.scene, names, { ...look, name: called }), `A material of its own for ${studio.called(names)}`)
    })
    return html`<section class="fd-section"><h3>Material</h3>
      <button type="button" class="pick-look" aria-haspopup="menu" ?disabled=${readOnly} @click=${(event) => studio.bridge.menu(event.currentTarget, this.menu(names, name, brings))}>
        ${mixed || !shown ? html`<i class="ball mixed"></i>` : this.ball(shown)}<span>${mixed ? 'Several' : (name ?? (holds ? 'As its parts have' : brings ? 'As in the file' : 'None'))}${from ? html`<small>from ${from}</small>` : nothing}</span><fd-icon name="chevron-down" size="13"></fd-icon>
      </button>
      ${shown ? this.fields(shown, set, `${names}`, look ? name : names[0]) : brings && !mixed && names.length === 1 ? this.brought(objects[0]) : nothing}
      ${others && !readOnly ? html`<p class="fd-caption with-key">On ${others} more <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${alone}>Give ${names.length === 1 ? 'this' : 'these'} an own one</button></p>` : nothing}
    </section>`
  }

  // brought lists the materials that a file brings.
  brought(object) {
    const { builder, scene } = this.studio
    const looks = Object.entries(builder.of(object, scene).looks ?? {})
    return html`<ul class="brought">${looks.slice(0, 24).map(([name, look]) => html`<li>${this.ball(look, 18)}<span>${name}</span></li>`)}</ul>${looks.length > 24 ? html`<p class="quiet">And ${looks.length - 24} more</p>` : nothing}`
  }

  // menu offers the materials of the scene, and the plain ones that are ready. A menu of the app has a hundred entries at most, and there are
  // more of them than that: those with a texture are known by how they look anyway, which the pane of materials shows.
  menu(names, now, brings) {
    const { studio } = this
    const give = (value, title) => () => studio.attempt(() => studio.edit(`${title} on ${studio.called(names)}`, (scene) => paint(scene, names, value)))
    const own = Object.keys(studio.scene.materials)
    return [
      { title: brings ? 'As in the file' : 'None, as its group', checked: !now, run: give(null, 'No material') },
      { title: 'All of them, with pictures', icon: 'layout-grid', run: () => studio.shows('materials') },
      ...(own.length ? [null, ...own.slice(0, OFFERED).map((name) => ({ title: name, checked: name === now, run: give(name, name) }))] : []),
      null,
      ...Object.entries(EVEN).map(([title, list]) => ({ title, items: list.map((name) => ({ title: name, run: give(name, name) })) })),
    ]
  }

  // fields are the controls of a look, which is called so. set(fields, live) changes it.
  fields(look, set, of, called) {
    const { readOnly } = this.studio
    const has = filled(MATERIAL, look)
    const line = (key) => row(labelOf(key), control(MATERIAL[key], { name: key, value: has[key], disabled: readOnly, of, set: (value, now) => set({ [key]: value }, now) }), MATERIAL[key].about)
    // What it says of a group is shown at once; the rest waits until it is wanted.
    const open = (title, keys) => this.shown.get(title) ?? keys.some((key) => look[key] !== undefined && key !== 'emissiveIntensity')
    const turn = (title, keys) => (event) => {
      event.preventDefault()
      this.shown.set(title, !open(title, keys))
      this.studio.draw()
    }
    if (this.of !== of) for (const [title, is] of this.shown) if (!is) this.shown.delete(title)
    this.of = of
    return html`${FIRST.map(line)}
      ${this.studio.readOnly && !look.layers?.length ? nothing : html`<details class="more" ?open=${open('Texture', ['layers', ...LAID])}><summary @click=${turn('Texture', ['layers', ...LAID])}>Texture</summary>
        ${this.studio.ways?.way === 'paint' ? nothing : this.layers.page({ of: `look ${called}`, list: look.layers ?? [], set: (layers, _, now) => set({ layers: layers.length ? layers : null }, now) })}
        ${look.layers?.length ? LAID.map(line) : nothing}</details>`}
      ${Object.entries(MORE).map(([title, keys]) => html`<details class="more" ?open=${open(title, keys)}><summary @click=${turn(title, keys)}>${title}</summary>${keys.map(line)}</details>`)}
      ${this.picture(has.map, set, called)}`
  }

  picture(map, set, called) {
    const { studio } = this
    if (typeof map === 'object' && map) return row('Picture', html`<span class="quiet">from its file</span>`)
    const put = (path) => () => studio.attempt(() => set({ map: path }, false))
    const pick = async ({ currentTarget: at }) => {
      const [ways] = await Promise.all([elsewhere(studio, called, map), studio.attempt(() => studio.findImages())])
      const images = studio.photos.slice(0, 60).map((path) => ({ title: path, icon: 'file-image', checked: path === map, run: put(path) }))
      return studio.bridge.menu(at, [{ title: 'None', checked: !map, run: put(null) }, null, ...(images.length ? images : [{ title: 'No .png, .jpg or .webp in the project', disabled: true }]), ...ways])
    }
    const why = studio.pictures.wrong.get(map)
    return html`${row('Picture', html`<button type="button" class="fd-key wide-key plain-key" data-size="small" aria-haspopup="menu" ?disabled=${studio.readOnly} @click=${pick}><span>${map ? map.slice(map.lastIndexOf('/') + 1) : 'None'}</span></button>`, map ? `${MATERIAL.map.about}: ${folderOf(map)}` : MATERIAL.map.about)}
      ${why ? html`<p class="wrong">${why}</p>` : nothing}`
  }

  // ---- the one that is picked among the materials

  page(name) {
    const { studio } = this
    const { scene, readOnly } = studio
    const look = scene.materials[name]
    const users = usersOf(scene, name)
    const { picked } = studio
    return html`<section class="fd-section preview" aria-label="How it looks">${this.ball(look, 132)}</section>
      <section class="fd-section" aria-label="What it is like">${this.fields(look, (fields, now) => studio.edit(`Material ${name}`, (one) => relook(one, name, fields), { live: now }), name, name)}</section>
      <section class="fd-section last">
        <p class="fd-caption">${users.length ? `On ${users.length === 1 ? users[0] : `${users.length} objects`}` : 'On nothing'}</p>
        <div class="keys">
          ${readOnly || !picked.length ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => studio.edit(`${name} on ${studio.called()}`, (one) => paint(one, picked, name)))}>Give it to ${studio.called()}</button>`}
          ${users.length ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.pick(users)}>Pick ${users.length === 1 ? 'it' : 'them'}</button>` : nothing}
          ${readOnly ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => this.remove(name))}>Delete</button>`}
        </div>
      </section>`
  }

  remove(name) {
    const { studio } = this
    const next = removeLook(studio.doc.scene, name)
    studio.look = null
    studio.commit(next, `Delete the material ${name}`)
  }

  rename(name, to) {
    const { studio } = this
    const next = renameLook(studio.doc.scene, name, to)
    studio.look = to.replace(/\s+/g, ' ').trim().slice(0, 60)
    studio.commit(next, `Rename ${name} to ${studio.look}`)
  }
}

// give puts a material on objects: one of the scene, or a ready one.
export const give = (studio, name, names) => studio.edit(`${name} on ${studio.called(names)}`, (scene) => paint(scene, names, name))

// adopt puts a ready material by its name, one written out, or a new one among those of the scene, and picks it.
export function adopt(studio, value = null) {
  const { scene } = studio.doc
  if (scene.materials[value]) return (studio.look = value), studio.draw()
  const to = made(scene, value ?? { color: '#7f97c9', name: freshName(new Set(Object.keys(scene.materials)), 'Material') })
  const label = to.name
  studio.look = label
  studio.commit(to.scene, `New material: ${label}`)
}
