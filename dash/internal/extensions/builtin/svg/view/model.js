// model.js: the small model as the studio's page has it: whether this window can run it, whether it is on this computer,
// and what it is at. It works on the page that runs unseen (model/door.js says what goes back and forth).
import { html, nothing } from '../~kit/html.js'
import { MODEL, whyNot } from '../model/about.js'
import { bytes } from './words.js'

const percent = (share) => `${Math.floor(share * 100)} %`

export class Model {
  constructor(studio) {
    this.studio = studio
    this.file = null // what the app says of it: {state, title, license, home, hosts, size, have, rate, problem}
    this.why = null // why it cannot run here
    this.card = '' // the graphics card's name
    this.now = null // what it is at, as model/room.js says it
    this.asked = new Map() // what this page had drawn: an id -> {done, wrong}
  }

  async load() {
    const { bridge } = this.studio
    const [device, { models }] = await Promise.all([bridge.models.device(), bridge.models.list()])
    this.why = whyNot(device)
    this.card = device.name ?? ''
    this.took(models)
    this.say('model.tell', null)
  }

  took(models) {
    this.file = models.find((one) => one.id === MODEL) ?? null
    this.studio.draw()
  }

  say(topic, data) {
    this.studio.bridge.bus.send({ topic, data, here: true }).catch(() => {}) // the panel is closing
  }

  // heard is told what the page that runs unseen says.
  async heard(topic, data) {
    if (topic === 'model.now') this.now = data
    if (topic === 'model.done') {
      const { takes } = this.studio
      const { done, wrong } = this.asked.get(data.id) ?? {}
      this.asked.delete(data.id)
      if (data.wrong) wrong?.(new Error(data.wrong))
      else {
        if (data.take) await takes?.load()
        done?.((data.take && takes?.get(data.take)) || null)
      }
    }
    this.studio.draw()
  }

  get ready() {
    return !this.why && this.file?.state === 'ready'
  }

  // draw has a picture drawn, and answers the result once it is kept, or null when there is none. take is what is known
  // of that before.
  draw({ id, picture, take, freedom }) {
    this.say('model.draw', { id, picture, take, freedom, project: this.studio.project.id })
    return new Promise((done, wrong) => this.asked.set(id, { done, wrong }))
  }

  stop = () => this.now && this.say('model.stop', { id: this.now.id })
  get = () => this.studio.attempt(() => this.studio.bridge.models.get({ model: MODEL }))
  pause = () => this.studio.attempt(() => this.studio.bridge.models.pause({ model: MODEL }))

  // stands is how it stands, in a word: {lamp, state, busy (from 0 to 1, where it is on its way)}.
  get stands() {
    const { file, why, now } = this
    if (!file) return { lamp: 'off', state: 'Not there' }
    const share = file.size ? file.have / file.size : 0
    if (why) return { lamp: 'off', state: 'Not in this window' }
    if (now) return { lamp: 'amber', state: now.stage === 'reads' ? `Being read, ${percent(now.share ?? 0)}` : `Draws ${now.name}` }
    return {
      missing: { lamp: 'off', state: `${bytes(file.size)} to get` },
      waiting: { lamp: 'amber', state: 'Waits its turn', busy: share },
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
    if (file.state === 'failed') return html`<ul class="problems" role="alert"><li><fd-lamp state="red"></fd-lamp><div><p>${file.problem}</p></div></li></ul><div class="keys">${key('Try again', 'rotate-cw', get, true)}</div>`
    return nothing
  }

  // about is who made it and what it may be used for.
  about() {
    const { file, studio } = this
    if (!file) return nothing
    return html`<p class="fd-caption">${file.title}, ${file.license} licence. <button type="button" class="more" @click=${() => studio.attempt(() => studio.bridge.ui.openUrl({ url: file.home }))}>About it</button></p>`
  }
}
