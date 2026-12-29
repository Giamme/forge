// materials.js: the pane of materials: those of the scene and the ready ones, each as a ball. A press gives one to what
// is picked, or opens one of the scene's own; a ball can also be dragged onto a thing in the view.
import { html, nothing, render } from '../~kit/html.js'
import { usersOf } from '../doc/edit.js'
import { GROUPS, READY } from '../doc/looks.js'
import { adopt, give } from './about-look.js'

export const CARRIED = 'application/x-forge-material'

export class Materials {
  // ball(look, size) draws one.
  constructor(studio, el, ball) {
    this.studio = studio
    this.el = el
    this.ball = ball
  }

  draw() {
    const { studio } = this
    const { scene, readOnly, picked } = studio
    const own = Object.entries(scene.materials)
    const bodies = picked.length > 0
    const press = (name) => () => {
      if (bodies && !readOnly) return studio.attempt(() => give(studio, name, picked))
      studio.look = studio.look === name ? null : name
      return studio.draw()
    }
    render(
      html`<div class="fd-scroll">
        <section class="fd-section balls first-section"><h3><span>In this model</span><span class="fd-spacer"></span>${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="New material" data-tip="New material" @click=${() => studio.attempt(() => (studio.pick([]), adopt(studio)))}><fd-icon name="plus" size="15"></fd-icon></button>`}</h3>
          ${own.length ? html`<div class="grid">${own.map(([name, look]) => this.one(name, look, { press: press(name), on: studio.look === name, quiet: !usersOf(scene, name).length }))}</div>` : html`<p class="fd-caption">None yet. Pick an object and press one below, or drag one onto it.</p>`}
        </section>
        ${readOnly
          ? nothing
          : Object.entries(GROUPS).map(([title, names]) => html`<section class="fd-section balls"><h3>${title}</h3><div class="grid">${names.map((name) => this.one(name, READY[name], { press: () => studio.attempt(() => (bodies ? give(studio, name, picked) : adopt(studio, name))) }))}</div></section>`)}
      </div>`,
      this.el,
    )
  }

  one(name, look, { press, on = false, quiet = false }) {
    const drag = (event) => {
      event.dataTransfer.setData(CARRIED, name)
      event.dataTransfer.effectAllowed = 'copy'
      const picture = event.currentTarget.querySelector('.ball')
      event.dataTransfer.setDragImage(picture, picture.clientWidth / 2, picture.clientHeight / 2)
    }
    return html`<button type="button" class="look" aria-pressed=${on} ?data-quiet=${quiet} draggable=${!this.studio.readOnly} @dragstart=${drag} @click=${press} data-tip=${quiet ? `${name}: on nothing` : nothing}>${this.ball(look, 44)}<span>${name}</span></button>`
  }
}

// takeMaterials has the view take a ball that is dropped on a thing.
export function takeMaterials(studio) {
  const { stage } = studio
  const { el } = stage
  const at = (event) => {
    const { left, top } = el.getBoundingClientRect()
    return stage.hit(event.clientX - left, event.clientY - top)
  }
  el.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes(CARRIED) || !studio.doc || studio.readOnly) return
    event.preventDefault()
    event.stopPropagation()
    const name = at(event)?.name ?? null
    event.dataTransfer.dropEffect = name ? 'copy' : 'none'
    if (studio.over === name) return
    studio.over = name
    stage.changed('picked')
  })
  el.addEventListener('drop', (event) => {
    const material = event.dataTransfer.getData(CARRIED)
    if (!material || !studio.doc || studio.readOnly) return
    event.preventDefault()
    event.stopPropagation()
    const hit = at(event)
    if (hit) studio.attempt(() => give(studio, material, studio.picked.includes(hit.name) ? studio.picked : [hit.name]))
  })
}
