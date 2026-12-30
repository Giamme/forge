// bar.js: the tools over the view: what the hand does, what can be added, how it snaps, how the model is drawn and from
// where.
import { html, nothing, render } from '../~kit/html.js'
import { command } from './commands.js'
import { nearestView, VIEWS } from './eye.js'
import { modesMenu, viewsMenu } from './menu.js'
import { TOOLS } from './studio.js'
import { MODES } from './world.js'

const SIGNS = { material: 'circle-dot', clay: 'circle', lines: 'box', wire: 'shape-icosphere', mesh: 'shape-mesh', relief: 'sun', flat: 'palette', normals: 'axis-3d', uv: 'grid-3x3', depth: 'layers', silhouette: 'eye' }

export class Bar {
  // on: { add(anchor) }
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
  }

  draw() {
    render(this.studio.doc && !this.studio.doc.problem ? this.page() : nothing, this.el)
  }

  page() {
    const { studio, on } = this
    const { stage, readOnly, mode } = studio
    const { menu } = studio.bridge
    const from = this.from()
    const where = ['From where you look', from].filter(Boolean).join(': ')
    const turned = (id, title) => {
      const one = command(id)
      return html`<button type="button" class="fd-tool" aria-pressed=${!!one.check(studio)} aria-label=${title ?? one.title} data-tip=${title ?? one.title} data-keys=${one.keys} @click=${() => studio.attempt(() => one.run(studio))}><fd-icon name=${one.icon} size="16"></fd-icon></button>`
    }
    return html`${readOnly
        ? studio.doc.fixed
          ? studio.doc.strip(studio)
          : nothing
        : html`<div class="fd-tools" role="group" aria-label="What the hand does">
              ${Object.entries(TOOLS).map(([id, { title, icon, keys }]) => html`<button type="button" class="fd-tool" aria-pressed=${studio.tool === id} aria-label=${title} data-tip=${title} data-keys=${keys} @click=${() => ((studio.tool = id), studio.gesture?.cancel(), studio.draw())}><fd-icon name=${icon} size="16"></fd-icon></button>`)}
            </div>
            <button type="button" class="fd-key add-key" data-size="small" aria-haspopup="dialog" aria-expanded=${on.opened()} data-tip="Add to the model" data-keys="Shift A" @click=${(event) => on.add(event.currentTarget)}><fd-icon name="plus" size="14"></fd-icon>Add</button>
            <hr />
            ${turned('snaps')}${turned('own', studio.own ? 'Along its own sides' : 'Along the scene')}`}
      <span class="fd-spacer"></span>
      <button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${`Drawn as ${MODES[mode].label}`} data-tip="How it is drawn" data-keys="Z" @click=${(event) => menu(event.currentTarget, modesMenu(studio, MODES))}><fd-icon name=${SIGNS[mode]} size="16"></fd-icon><fd-icon name="chevron-down" size="11"></fd-icon></button>
      <button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${where} data-tip=${where} @click=${(event) => menu(event.currentTarget, viewsMenu(studio))}><fd-icon name=${stage.through ? 'video' : 'scan-eye'} size="16"></fd-icon><span ?data-long=${from.length > 8}>${from}</span><fd-icon name="chevron-down" size="11"></fd-icon></button>`
  }

  // from says how the view stands, where that has a name.
  from() {
    const { stage } = this.studio
    if (stage.through) return stage.through
    const name = nearestView(stage.eye.state)
    return name && name !== 'corner' ? VIEWS[name].label.replace(/^From (the )?/, '').replace(/^./, (c) => c.toUpperCase()) : ''
  }
}
