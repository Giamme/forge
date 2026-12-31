// inspector.js: the pane of what is picked: objects, a material, or the model itself.
import { html, nothing, render, typing } from '../~kit/html.js'
import { rename } from '../doc/edit.js'
import { wordsOf } from '../doc/library.js'
import { AboutLook } from './about-look.js'
import { AboutObject } from './about-object.js'
import { AboutScene } from './about-scene.js'
import { signOf } from './signs.js'

export class Inspector {
  // on: { more(anchor), rename(name) for the model }
  constructor(studio, el, balls, on) {
    this.studio = studio
    this.el = el
    this.on = on
    this.looks = new AboutLook(studio, balls)
    this.object = new AboutObject(studio, this.looks)
    this.scene = new AboutScene(studio)
  }

  draw() {
    const { studio } = this
    render(studio.doc && !studio.doc.problem ? this.page() : nothing, this.el)
    // Another thing is looked at from its top.
    const of = studio.look ?? `${studio.picked.join('|')} ${studio.ways?.way}`
    const pane = this.el.querySelector('.fd-scroll')
    if (pane && this.of !== of) pane.scrollTop = 0
    this.of = of
  }

  page() {
    const { studio } = this
    const { objects, look } = studio
    if (look && studio.scene.materials[look]) {
      return html`${this.head('palette', look, (to) => this.looks.rename(look, to), look)}<div class="fd-scroll">${this.looks.page(look)}</div>`
    }
    if (!objects.length && studio.doc.fixed) {
      const { icon, title, body } = studio.doc.pane(studio, html`${this.scene.wrong()}${this.scene.facts(studio.stage)}`, (one, size) => this.looks.ball(one, size))
      return html`<div class="fd-pane-head"><fd-icon name=${icon} size="15"></fd-icon><h2>${title}</h2>${this.more()}</div><div class="fd-scroll">${body}</div>`
    }
    if (!objects.length) return html`${this.head('box', wordsOf(studio.doc.name), (name) => this.on.rename(name), studio.doc.folder)}<div class="fd-scroll">${this.scene.page()}</div>`
    const one = objects.length === 1
    return html`${one
        ? this.head(signOf(objects[0]), objects[0].name, (to) => studio.commit(rename(studio.doc.scene, objects[0].name, to), `Rename ${objects[0].name}`, { pick: [to.replace(/\s+/g, ' ').trim().slice(0, 60)] }), objects[0].name)
        : html`<div class="fd-pane-head"><fd-icon name="layers" size="15"></fd-icon><h2>${objects.length} objects</h2>${this.more()}</div>`}
      <div class="fd-scroll">${this.object.page(objects)}</div>`
  }

  more = () => html`<button type="button" class="fd-tool" aria-label="More" data-tip="More" data-tip-side="left" aria-haspopup="menu" @click=${(event) => this.on.more(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>`

  head(icon, name, set, of) {
    const { studio } = this
    return html`<div class="fd-pane-head"><fd-icon name=${icon} size="15"></fd-icon>
      <input class="title" aria-label="Name" spellcheck="false" autocomplete="off" maxlength="60" ?readonly=${studio.readOnly} .value=${typing(name, of)} @change=${(event) => {
        const to = event.target.value.trim()
        if (!to || to === name) event.target.value = name
        else studio.attempt(() => set(to))
      }} />
      ${this.more()}
    </div>`
  }
}
