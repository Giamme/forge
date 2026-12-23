// player.js: the bar under a script: play and pause, where in the whole it is, how fast, and the key that makes files of it.
import { html, nothing, render } from '../~kit/html.js'
import { RATES } from './speaker.js'
import { bytes, clock } from './words.js'
import './wave.js'

const PARTS = 50 // of a second in a shape, as level.js cuts it
const LEAP = 5 // seconds that an arrow goes

export class Player {
  // on: {save(anchor)}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
  }

  draw() {
    const { studio } = this
    render(studio.script && (studio.heard.length || studio.saving) ? this.bar() : nothing, this.el)
    this.el.hidden = !this.el.firstElementChild
    this.tick()
  }

  bar() {
    const { studio } = this
    const { speaker, saving, made, model } = studio
    if (!model.ready) return html`<div class="player" data-wants>${model.getting()}</div>`
    const { runs } = speaker
    return html`<div class="player">
      <div class="fd-tools">
        <button type="button" class="fd-tool" aria-label="The line before" data-tip="The line before" @click=${() => studio.step(-1)}><fd-icon name="skip-back" size="16"></fd-icon></button>
        <button type="button" class="fd-key main" data-variant="primary" aria-label=${runs ? 'Pause' : 'Play'} data-tip=${runs ? 'Pause' : 'Play'} data-keys="Ctrl Enter" @click=${() => studio.toggle()}><fd-icon name=${runs ? 'pause' : 'play'} size="16"></fd-icon></button>
        <button type="button" class="fd-tool" aria-label="The next line" data-tip="The next line" @click=${() => studio.step(1)}><fd-icon name="skip-forward" size="16"></fd-icon></button>
      </div>
      <span class="time now"></span>
      <speak-wave class="whole" .shape=${this.shape()} role="slider" tabindex="0" aria-label="Where it is" aria-valuemin="0" aria-valuemax=${Math.round(this.length)} aria-valuenow=${Math.round(studio.where)} aria-valuetext=${`${clock(studio.where)} of ${clock(this.length)}`} @seek=${({ detail }) => studio.seek(detail.at * this.length)} @keydown=${this.keys}></speak-wave>
      <span class="time">${clock(this.length)}</span>
      <button type="button" class="fd-tool rate" data-tip="How fast you hear it" aria-label=${`How fast you hear it: ${speaker.rate} times`} aria-haspopup="menu" @click=${this.rates}>${speaker.rate}×</button>
      ${made ? html`<span class="made" role="status"><fd-icon name="check" size="14"></fd-icon><span>${made.name}, ${bytes(made.size)}</span></span>` : nothing}
      ${studio.doc ? (saving ? this.saving(saving) : html`<button type="button" class="fd-key" ?disabled=${studio.readOnly} @click=${(event) => this.on.save(event.currentTarget)}><fd-icon name="download" size="14"></fd-icon>Save</button>`) : nothing}
    </div>`
  }

  saving = ({ share, stop }) => html`<div class="saving"><fd-progress value=${share} label="How much of the sound is made"></fd-progress><button type="button" class="fd-key" data-variant="ghost" @click=${stop}>Stop</button></div>`

  rates = (event) => {
    const { speaker } = this.studio
    this.studio.bridge.menu(event, RATES.map((rate) => ({ title: `${rate}×`, checked: speaker.rate === rate, run: () => speaker.speed(rate) })))
  }

  keys = (event) => {
    const { studio } = this
    const to = { ArrowLeft: studio.where - LEAP, ArrowDown: studio.where - LEAP, ArrowRight: studio.where + LEAP, ArrowUp: studio.where + LEAP, Home: 0, End: this.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    studio.seek(Math.max(0, Math.min(this.length - 0.1, to)))
  }

  // shape is how the whole sounds: each line's own, flat where nothing is made yet, and silence between them.
  shape() {
    const { timeline } = this.studio
    const end = timeline.at(-1)
    this.length = end ? end.from + end.seconds : 0
    const known = timeline.map(({ id, sound, seconds }) => `${id}${sound?.shape.length ?? 0}/${seconds.toFixed(1)}`).join()
    if (known !== this.known) {
      this.known = known
      this.whole = timeline.flatMap(({ sound, seconds, pause }) => {
        const all = Array(Math.round((seconds + pause) * PARTS)).fill(0)
        sound?.shape.forEach((n, i) => (all[i] = n))
        return all
      })
    }
    return this.whole
  }

  // tick is what changes with every frame while something is heard. The time belongs to it alone: the template leaves it empty.
  tick() {
    const wave = this.el.querySelector('speak-wave')
    if (!wave) return
    const { where } = this.studio
    wave.share = this.length ? Math.min(1, where / this.length) : 0
    const now = this.el.querySelector('.now')
    const said = clock(where)
    if (now.textContent !== said) now.textContent = said
  }
}
