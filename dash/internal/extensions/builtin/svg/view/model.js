// model.js: the small model as the studio's page has it: whether it can run here, whether it is on this computer, and what
// it is at. It works on the page that runs unseen, maybe in another window of the app (model/door.js says how that is asked).
import { Background } from '../~kit/background.js'
import { html, nothing } from '../~kit/html.js'
import { MODEL, whyNot } from '../model/about.js'
import { OWN, placeOf } from '../model/notes.js'
import { bytes } from './words.js'

const percent = (share) => `${Math.floor(share * 100)} %`
const OTHER = 'That is so in the window of the app that was opened first, which has the model. Close that one, and this one goes on.'

export class Model {
  constructor(studio) {
    this.studio = studio
    this.file = null // what the app says of it: {state, title, license, home, hosts, size, have, rate, problem}
    this.known = false // whether the page that runs unseen has said how it stands there
    this.why = null // why it cannot run
    this.card = '' // the graphics card's name
    this.now = null // what it is at, as model/room.js says it
    const told = ({ now }) => (Object.assign(this, { now }), studio.draw())
    this.background = new Background(studio.bridge, { told, opened: () => studio.attempt(() => this.ask()) })
  }

  async load() {
    const { models } = await this.studio.bridge.models.list()
    this.took(models)
    await this.ask()
  }

  // ask has the page that runs unseen say whether it can run the model, and what it is at.
  async ask() {
    const [{ why, card, now }, device] = await Promise.all([this.background.ask('stands'), this.studio.bridge.models.device()])
    Object.assign(this, { known: true, why: why && !whyNot(device) ? `${why} ${OTHER}` : why, card, now })
    this.studio.draw()
  }

  took(models) {
    this.file = models.find((one) => one.id === MODEL) ?? null
    this.studio.draw()
  }

  get ready() {
    return this.known && !this.why && this.file?.state === 'ready'
  }

  // draw has a picture, a Blob, drawn, and answers the result once it is kept, or null when there is none. take is what is
  // known of that before.
  async draw({ id, picture, take, freedom }) {
    const { bridge, project } = this.studio
    const path = placeOf(id, picture)
    await bridge.files.put({ folder: OWN, path, data: picture })
    return this.drawn({ id, picture: path, take, freedom, project: project.id })
  }

  // goOn has it go on with a drawing that is not done, by the result's `rest`.
  goOn = ({ id, freedom }) => this.drawn({ id, freedom })

  async drawn(asked) {
    const made = await this.background.ask('draw', asked)
    if (!made) return null
    const { takes } = this.studio
    await takes?.load()
    return takes?.get(made) ?? null
  }

  // stop ends a drawing of this page: what is there by then is the drawing.
  stop = (id) => this.background.ask('stop', { id })
  get = () => this.studio.attempt(() => this.studio.bridge.models.get({ model: MODEL }))
  pause = () => this.studio.attempt(() => this.studio.bridge.models.pause({ model: MODEL }))

  // stands is how it stands, in a word: {lamp, state, busy (from 0 to 1, where it is on its way)}.
  get stands() {
    const { file, why, now } = this
    if (!file) return { lamp: 'off', state: 'Not there' }
    const share = file.size ? file.have / file.size : 0
    if (why) return { lamp: 'off', state: 'It cannot run here' }
    if (file.state === 'ready' && !this.known) return { lamp: 'off', state: 'Starting' }
    if (now) return { lamp: 'amber', state: now.stage === 'reads' ? `Being read, ${percent(now.share ?? 0)}` : `Draws ${now.name}` }
    return {
      missing: { lamp: 'off', state: `${bytes(file.size)} to get` },
      waiting: { lamp: 'off', state: 'Waits its turn', busy: share },
      getting: { lamp: 'amber', state: `On its way, ${percent(share)}`, busy: share },
      paused: { lamp: 'off', state: `Paused at ${percent(share)}`, busy: share },
      failed: { lamp: 'red', state: 'Did not arrive' },
      ready: { lamp: 'green', state: 'Ready' },
    }[file.state]
  }

  // getting is what a person sees of it and can do until it is ready: nothing once it is.
  getting() {
    const { file, why, studio, get, pause } = this
    if (!file) return nothing
    const share = file.size ? file.have / file.size : 0
    const key = (title, icon, run, primary = false) => html`<button type="button" class="fd-key" data-variant=${primary ? 'primary' : nothing} ?disabled=${studio.locked} @click=${run}><fd-icon name=${icon} size="14"></fd-icon>${title}</button>`
    const how = (words) => html`<fd-progress value=${share} label="How much of it is here"></fd-progress><p class="fd-caption">${words}</p>`
    const some = `${bytes(file.have)} of ${bytes(file.size)}`
    if (why) return html`<p class="fd-caption">${why} The tracer and your AI draw pictures here too.</p>`
    if (file.state === 'missing') {
      return html`<div class="keys">${key(`Get it, ${bytes(file.size)}`, 'download', get, true)}</div>
        <p class="fd-caption">From ${file.hosts.join(' and ')}, once. The app asks before.</p>`
    }
    if (file.state === 'waiting') return html`${how(`${some}. It waits for another model to arrive.`)}<div class="keys">${key('Pause', 'pause', pause)}</div>`
    if (file.state === 'getting') return html`${how(`${some}${file.rate ? `, ${bytes(file.rate)} a second` : ''}`)}<div class="keys">${key('Pause', 'pause', pause)}</div>`
    if (file.state === 'paused') return html`${how(some)}<div class="keys">${key('Go on', 'play', get, true)}</div>`
    if (file.state === 'failed') return html`<ul class="problems" role="alert"><li><fd-lamp state="red" decorative></fd-lamp><div><p>${file.problem}</p></div></li></ul><div class="keys">${key('Try again', 'rotate-cw', get, true)}</div>`
    return nothing
  }

  // about is who made it and what it may be used for.
  about() {
    const { file, studio } = this
    if (!file) return nothing
    return html`<p class="fd-caption">${file.title}, ${file.license} licence. <button type="button" class="more" @click=${() => studio.attempt(() => studio.bridge.ui.openUrl({ url: file.home }))}>About it</button></p>`
  }
}
