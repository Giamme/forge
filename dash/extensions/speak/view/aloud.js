// aloud.js: the page for what Forge says aloud while somebody looks elsewhere.
import { html, render } from '../~kit/html.js'
import { keepAloud, NOTHING, readAloud, SAYS } from '../aloud/settings.js'
import { sampleOf, voiceById, VOICES } from '../engine/voices.js'
import { sign } from './sign.js'

export class Aloud {
  constructor(studio, el) {
    Object.assign(this, { studio, el })
    this.now = NOTHING
  }

  async load() {
    this.now = await readAloud(this.studio.bridge.store)
    this.studio.draw()
  }

  set(change) {
    this.now = { ...this.now, ...change }
    this.studio.draw()
    return this.studio.attempt(() => keepAloud(this.studio.bridge.store, this.now))
  }

  draw() {
    const { now, studio } = this
    render(
      html`<div class="sheet">
        <h1>Announcements</h1>
        <p class="lead">What Forge says aloud, for when you look elsewhere. It is heard while the app is open, also when Speak is not.</p>
        <div class="says">
          ${SAYS.map(({ id, title, example }) => html`<div class="say-row">
            <fd-switch label=${title} .value=${now[id]} @change=${({ detail }) => this.set({ [id]: detail.value })}></fd-switch>
            <p>“${example}”</p>
            <button type="button" class="fd-tool" aria-label=${`Hear an example: ${title}`} data-tip="Hear it" ?disabled=${!studio.model.ready} @click=${() => this.hear(example)}><fd-icon name="play" size="14"></fd-icon></button>
          </div>`)}
        </div>
        <div class="with"><span>${sign(voiceById(now.voice), 16)}Voice</span><fd-select label="Voice" .options=${VOICES.map(({ id, name, about }) => ({ value: id, title: `${name}: ${about.toLowerCase()}` }))} .value=${now.voice} @change=${this.voice}></fd-select></div>
        ${studio.model.getting()}
      </div>`,
      this.el,
    )
  }

  voice = async ({ detail }) => {
    await this.set({ voice: detail.value })
    const one = voiceById(detail.value)
    if (this.studio.model.ready) this.hear(SAYS[0].example)
    else this.studio.tape.play(one.id, sampleOf(one))
  }

  hear(text) {
    this.studio.tape.stop()
    this.studio.speaker.play([{ id: 'try', voice: this.now.voice, text, pause: 0 }])
  }
}
