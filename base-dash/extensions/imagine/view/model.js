// model.js: Imagine's own model as the page has it: whether it is on this computer, and what a person can do until it is.
import { html, nothing } from '../~kit/html.js'
import { MODEL, takes } from '../engine/about.js'
import { bytes } from './words.js'

export class Model {
  constructor(studio) {
    this.studio = studio
    this.file = null // what the app says of it: {state, title, license, home, hosts, size, have, rate, problem}
    this.device = {} // what this window can run it on, as forge.models.device() says
  }

  async load() {
    const { models } = this.studio.bridge
    this.device = await models.device()
    this.took((await models.list()).models)
  }

  took(models) {
    const before = this.file?.state
    this.file = models.find(({ id }) => id === MODEL) ?? null
    const { studio } = this
    if (before && before !== this.file?.state) studio.attempt(() => studio.ask()) // whether it can draw now
    studio.draw()
  }

  get ready() {
    return this.file?.state === 'ready'
  }

  get = () => this.studio.attempt(() => this.studio.bridge.models.get({ model: MODEL }))
  pause = () => this.studio.attempt(() => this.studio.bridge.models.pause({ model: MODEL }))

  key(title, icon, run, variant = 'ghost') {
    return html`<button type="button" class="fd-key" data-variant=${variant} ?disabled=${this.studio.locked} @click=${run}><fd-icon name=${icon} size="14"></fd-icon>${title}</button>`
  }

  // getting is what there is to do until the model is here: a line and one key. It is nothing once it is.
  getting(variant = 'primary') {
    const { file, get, pause } = this
    if (!file || this.ready) return nothing
    const share = file.size ? file.have / file.size : 0
    const some = `${bytes(file.have)} of ${bytes(file.size)}`
    const bar = html`<fd-progress value=${share} label="How much of the model is here"></fd-progress>`
    const states = {
      missing: () =>
        file.have
          ? html`<p>${some} are here.</p>${this.key('Go on', 'download', get, variant)}`
          : html`<p>Pictures are drawn on this computer, by a model that takes ${takes(this.device)} of the graphics card’s memory. Nothing you write is sent anywhere.</p>${this.key(`Get the model, ${bytes(file.size)}`, 'download', get, variant)}`,
      waiting: () => html`${bar}<p>${some}. Another model arrives first.</p>${this.key('Pause', 'pause', pause)}`,
      getting: () => html`${bar}<p>${some}${file.rate ? `, ${bytes(file.rate)} a second` : ''}</p>${this.key('Pause', 'pause', pause)}`,
      paused: () => html`${bar}<p>${some}</p>${this.key('Go on', 'play', get, variant)}`,
      failed: () => html`<p role="alert"><fd-lamp state="red" label="It failed"></fd-lamp>${file.problem || 'The model did not arrive.'}</p>${this.key('Try again', 'rotate-cw', get, variant)}`,
    }
    return html`<div class="getting">${(states[file.state] ?? states.missing)()}</div>`
  }
}
