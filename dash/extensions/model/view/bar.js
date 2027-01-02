// bar.js: the tools over the view: what the hand does, what can be added, how it snaps, how the model is drawn and from
// where.
import { html, live, nothing, render } from '../~kit/html.js'
import { SEEN, seenOf } from '../doc/pair.js'
import { command } from './commands.js'
import { nearestView, VIEWS } from './eye.js'
import { pairsHere, show } from './pairing.js'
import { mapsMenu, modesMenu, viewsMenu, waysMenu } from './menu.js'
import { TOOLS } from './studio.js'
import { WAYS } from './ways.js'
import { MODES, SINGLES } from './world.js'

const SIGNS = { material: 'circle-dot', clay: 'circle', lines: 'box', wire: 'shape-icosphere', mesh: 'shape-mesh', relief: 'sun', flat: 'palette', normals: 'axis-3d', uv: 'grid-3x3', depth: 'layers', silhouette: 'eye' }

// MAP_SIGNS are those of the maps of a texture that show alone (SINGLES in world.js).
export const MAP_SIGNS = { colour: 'palette', roughness: 'grid-2x2', metalness: 'circle-dot', height: 'map-height', normal: 'axis-3d', occlusion: 'moon', glow: 'sun', alpha: 'square-dashed', edges: 'box', hollows: 'circle-dashed' }
const SIDES = [
  { value: 'body', title: 'The body alone', icon: 'box' },
  { value: 'both', title: 'The body and its flat texture', icon: 'columns-2' },
  { value: 'flat', title: 'Its flat texture alone', icon: 'layout-grid' },
]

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
    const { studio } = this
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
        : html`${this.ways()}${studio.ways?.on && studio.ways.way !== 'mesh' ? nothing : this.tools(turned)}`}
      <span class="fd-spacer"></span>
      ${studio.ways?.way === 'paint' ? this.sides() : studio.ways?.way === 'mesh' && studio.ways.hand?.sculpt ? this.seen() : nothing}
      <button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${`Drawn as ${MODES[mode].label}`} data-tip="How it is drawn" data-keys="Z" @click=${(event) => menu(event.currentTarget, modesMenu(studio, MODES))}><fd-icon name=${SIGNS[mode]} size="16"></fd-icon><fd-icon name="chevron-down" size="11"></fd-icon></button>
      <button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${where} data-tip=${where} @click=${(event) => menu(event.currentTarget, viewsMenu(studio))}><fd-icon name=${stage.through ? 'video' : 'scan-eye'} size="16"></fd-icon><span ?data-long=${from.length > 8}>${from}</span><fd-icon name="chevron-down" size="11"></fd-icon></button>`
  }

  // ways is the switch between the ways to work: beside one another, or where the bar is narrow behind one key.
  ways() {
    const { studio } = this
    const { ways } = studio
    if (!ways) return nothing
    const now = WAYS[ways.way]
    const go = (way) => studio.attempt(() => ways.go(way)).then(() => studio.draw())
    return html`<fd-segmented class="ways" label="How you work on it" .options=${Object.entries(WAYS).map(([value, { title, icon, keys }]) => ({ value, title, icon, keys }))} .value=${live(ways.way)} @change=${({ detail }) => go(detail.value)}></fd-segmented>
      <button type="button" class="fd-tool wide ways-key" aria-haspopup="menu" aria-label=${`How you work on it: ${now.title}`} data-tip="How you work on it" @click=${(event) => studio.bridge.menu(event.currentTarget, waysMenu(studio))}><fd-icon name=${now.icon} size="16"></fd-icon><fd-icon name="chevron-down" size="11"></fd-icon></button>`
  }

  // seen is which shows of a light mesh and its sculpt.
  seen() {
    const { studio } = this
    const pairs = pairsHere(studio)
    if (!pairs.length) return nothing
    return html`<fd-segmented class="seen" label="Which of the two shows" .options=${Object.entries(SEEN).map(([value, { label, about }]) => ({ value, title: label, tip: about }))} .value=${live(seenOf(studio.scene, pairs))} @change=${({ detail }) => studio.attempt(() => show(studio, detail.value, pairs))}></fd-segmented><hr />`
  }

  // sides is what shows of a body that is painted: which map of its texture, and the body, its flat texture or both.
  sides() {
    const { studio } = this
    const { ways } = studio
    const { sides } = ways.set.paint
    const map = SINGLES[studio.map]
    return html`<button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${`${map?.label ?? 'All maps'}: which map of the texture shows`} data-tip="Which map of the texture shows" @click=${(event) => studio.bridge.menu(event.currentTarget, mapsMenu(studio, SINGLES))}><fd-icon name=${MAP_SIGNS[studio.map] ?? 'layers'} size="16"></fd-icon><span>${map?.label ?? 'All maps'}</span><fd-icon name="chevron-down" size="11"></fd-icon></button>
      <fd-segmented class="sides" label="What to see of it" .options=${SIDES} .value=${live(sides)} @change=${({ detail }) => ways.change({ sides: detail.value })}></fd-segmented>
      <hr />`
  }

  tools(turned) {
    const { studio, on } = this
    const whole = !studio.ways?.on
    return html`<div class="fd-tools" role="group" aria-label="What the hand does">
        ${Object.entries(TOOLS).map(([id, { title, icon, keys }]) => html`<button type="button" class="fd-tool" aria-pressed=${studio.tool === id} aria-label=${title} data-tip=${title} data-keys=${keys} @click=${() => ((studio.tool = id), studio.gesture?.cancel(), studio.draw())}><fd-icon name=${icon} size="16"></fd-icon></button>`)}
      </div>
      ${whole ? html`<button type="button" class="fd-key add-key" data-size="small" aria-haspopup="dialog" aria-expanded=${on.opened()} data-tip="Add to the model" data-keys="Shift A" @click=${(event) => on.add(event.currentTarget)}><fd-icon name="plus" size="14"></fd-icon>Add</button>` : nothing}
      <hr />
      ${turned('snaps')}${turned('own', studio.own ? 'Along its own sides' : 'Along the scene')}`
  }

  // from says how the view stands, where that has a name.
  from() {
    const { stage } = this.studio
    if (stage.through) return stage.through
    const name = nearestView(stage.eye.state)
    return name && name !== 'corner' ? VIEWS[name].label.replace(/^From (the )?/, '').replace(/^./, (c) => c.toUpperCase()) : ''
  }
}
