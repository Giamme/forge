// model.js: the voices' model as the page has it: whether it is on this computer, and what a person can do until it is.
import { html, nothing } from '../~kit/html.js'
import { MODEL } from '../engine/about.js'
import { bytes } from './words.js'

export class Model {
  constructor(studio) {
    this.studio = studio
    this.file = null // what the app says of it: {state, title, license, home, hosts, size, have, rate, problem}
  }

  async load() {
    this.took((await this.studio.bridge.models.list()).models)
  }

  took(models) {
    const before = this.ready
    this.file = models.find(({ id }) => id === MODEL) ?? null
    if (this.ready && !before) this.studio.want()
    this.studio.draw()
  }

  get ready() {
    return this.file?.state === 'ready'
  }

  get = () => this.studio.attempt(() => this.studio.bridge.models.get({ model: MODEL }))
  pause = () => this.studio.attempt(() => this.studio.bridge.models.pause({ model: MODEL }))

  // getting is what stands in place of a play key until the voices are here: one line and one key. It is nothing once they
  // are.
  getting() {
    const { file, ready, studio, get, pause } = this
    if (!file || ready) return nothing
    const share = file.size ? file.have / file.size : 0
    const some = `${bytes(file.have)} of ${bytes(file.size)}`
    const key = (title, icon, run, primary = true) => html`<button type="button" class="fd-key" data-variant=${primary ? 'primary' : 'ghost'} ?disabled=${studio.locked} @click=${run}><fd-icon name=${icon} size="14"></fd-icon>${title}</button>`
    const coming = (words) => html`<fd-progress value=${share} label="How much of the voices is here"></fd-progress><p>${words}</p>${key('Pause', 'pause', pause, false)}`
    const states = {
      missing: () => html`<p>The voices are a small model that runs on this computer. Nothing you write is sent anywhere.</p>${key(`Get the voices, ${bytes(file.size)}`, 'download', get)}`,
      waiting: () => coming(`${some}. Another model arrives first.`),
      getting: () => coming(`${some}${file.rate ? `, ${bytes(file.rate)} a second` : ''}`),
      paused: () => html`<fd-progress value=${share} label="How much of the voices is here"></fd-progress><p>${some}</p>${key('Go on', 'play', get)}`,
      failed: () => html`<p role="alert"><fd-lamp state="red" label="It failed"></fd-lamp>${file.problem || 'The voices did not arrive.'}</p>${key('Try again', 'rotate-cw', get)}`,
    }
    return html`<div class="getting">${(states[file.state] ?? states.missing)()}</div>`
  }
}
