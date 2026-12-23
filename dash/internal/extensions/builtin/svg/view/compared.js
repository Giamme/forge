// compared.js: two looks at one thing over each other (compare.js) on the page that has three panes, with the bar that says
// which of them shows and on what ground, and the keys for it.
import { html, live } from '../~kit/html.js'
import './compare.js'

export class Compared {
  // modes: [{value, title}], one a key each from 1 on; mode is the one at first
  constructor(studio, modes, mode) {
    this.studio = studio
    this.modes = modes.map((one, i) => ({ ...one, keys: `${i + 1}` }))
    this.mode = mode
    this.zoom = 1
    this.lost = null // the ground, light or dark, that what is shown can hardly be seen on
    this.stays = false // it is to be shown there all the same
  }

  // ground is what it lies on: the one that all drawings are on, or the other where it could hardly be seen there.
  get ground() {
    const { studio, lost, stays } = this
    return lost !== studio.ground || stays ? studio.ground : lost === 'dark' ? 'light' : 'dark'
  }

  // turn puts it on the other ground, which is that of all drawings where it is seen on this one.
  turn() {
    const { studio, lost } = this
    if (lost === studio.ground) this.stays = !this.stays
    else {
      studio.turn()
      this.stays = lost === studio.ground
    }
    studio.draw()
  }

  get el() {
    return document.querySelector('#make svg-compare')
  }

  // press does what a key is for, and says whether it was for this.
  press(keys) {
    const { el, studio } = this
    if (!el) return false
    const mode = this.modes.find((one) => one.keys === keys)
    const run = {
      'Ctrl =': el.stage.zoomIn,
      'Ctrl +': el.stage.zoomIn,
      'Ctrl -': el.stage.zoomOut,
      'Shift 1': () => el.fit(),
      'Ctrl 0': () => el.fit(),
      'Shift 0': () => el.stage.zoomTo(1),
    }[keys]
    if (!mode && !run) return false
    if (mode) this.mode = mode.value
    else run()
    studio.draw()
    return true
  }

  // view draws what (compare.js says what that is). only is the look that shows whatever is chosen, alone says why there
  // is no other, and over is what stands above it.
  view(what, { only = null, alone = null, grows = false, over = '' } = {}) {
    const { studio, modes, mode, zoom, ground } = this
    return html`<svg-compare
        data-ground=${ground}
        ?data-checker=${studio.checker}
        .mode=${only ?? (grows && mode === 'wipe' ? 'grows' : mode)}
        .what=${what}
        @zoom=${({ detail }) => ((this.zoom = detail.zoom), studio.draw())}
      ></svg-compare>
      <div class="high">${over}</div>
      <div class="low"><div class="fd-float" role="toolbar" aria-label="What to see">
        ${alone ? html`<span class="fine">${alone}</span>` : html`<fd-segmented label="What to see" .options=${modes} .value=${live(only ?? mode)} ?disabled=${!!only} @change=${({ detail }) => ((this.mode = detail.value), studio.draw())}></fd-segmented>`}
        <i class="split"></i>
        <button type="button" class="fd-tool" aria-pressed=${studio.checker} aria-label="Show where it is see-through" data-tip="Show where it is see-through" data-keys="Shift C" @click=${() => studio.check()}><fd-icon name="eye" size="16"></fd-icon></button>
        <button type="button" class="fd-tool" aria-pressed=${ground === 'dark'} aria-label="On a dark ground" data-tip=${ground === 'dark' ? 'On light' : 'On dark'} data-keys="D" @click=${() => this.turn()}><fd-icon name=${ground === 'dark' ? 'moon' : 'sun'} size="16"></fd-icon></button>
        <button type="button" class="fd-key zoom" data-variant="ghost" aria-haspopup="menu" aria-label=${`Zoom, now ${Math.round(zoom * 100)} %`} @click=${(event) => this.zooms(event.currentTarget)}>${Math.round(zoom * 100)} %</button>
      </div></div>`
  }

  zooms(at) {
    const { el, studio } = this
    studio.bridge.menu(at, [
      { title: 'Zoom in', icon: 'zoom-in', keys: 'Ctrl =', run: el.stage.zoomIn },
      { title: 'Zoom out', icon: 'zoom-out', keys: 'Ctrl -', run: el.stage.zoomOut },
      { title: 'All of it', icon: 'maximize', keys: 'Shift 1', run: () => el.fit() },
      { title: 'Its own size', icon: 'scan', keys: 'Shift 0', run: () => el.stage.zoomTo(1) },
    ])
  }
}
