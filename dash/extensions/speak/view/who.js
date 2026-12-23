// who.js: who says some lines, and with which voice: what opens at a speaker's name.
import { html, render } from '../~kit/html.js'
import { block, call, giveVoice, people, sayBy, someone } from '../doc/cast.js'
import { itemOf } from '../doc/edit.js'
import { voiceOfName } from '../doc/script.js'
import { sampleOf, VOICES } from '../engine/voices.js'
import { sign } from './sign.js'
import { many } from './words.js'

const HEARD = 160 // characters of a line that a voice says to be judged by

export class Who {
  constructor(studio) {
    this.studio = studio
    this.el = Object.assign(document.createElement('fd-popover'), { className: 'pop who-pop', role: 'dialog', ariaLabel: 'Who speaks' })
    this.el.addEventListener('close', () => {
      this.ids = null
      studio.tape.stop()
    })
    document.body.append(this.el)
  }

  // open is for the lines around one that the same person says, or for some that are picked.
  open(anchor, ids) {
    this.ids = ids.length > 1 ? ids : block(this.studio.script, ids[0])
    this.draw()
    this.el.open(anchor)
    this.el.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true })
  }

  get item() {
    const item = this.ids && this.studio.script && itemOf(this.studio.script, this.ids[0])
    return item?.kind === 'line' ? item : null
  }

  draw() {
    if (!this.ids) return
    const { studio, item } = this
    if (!item) return void this.el.close()
    const { script } = studio
    const voice = voiceOfName(script, item.who)
    render(
      html`<section>
          <h3>Who says ${this.ids.length > 1 ? `these ${many(this.ids.length, 'line')}` : 'this line'}</h3>
          <div class="people">
            <div role="radiogroup" aria-label="Who speaks" @keydown=${this.arrows}>${people(script).map((name) => html`<button type="button" class="person" role="radio" aria-checked=${name === item.who} tabindex=${name === item.who ? 0 : -1} @click=${() => this.by(name)}>${sign(voiceOfName(script, name), 12)}${name}</button>`)}</div>
            <button type="button" class="person" @click=${() => this.by(someone(script))}><fd-icon name="user-plus" size="14"></fd-icon>Somebody else</button>
          </div>
        </section>
        <section>
          <label class="called"><h3>Name</h3><input class="fd-input" .value=${item.who} maxlength="40" spellcheck="false" autocomplete="off" @change=${this.rename} @keydown=${this.enter}></label>
          <h3>Voice</h3>
          <div class="choices" role="radiogroup" aria-label="Voice" @keydown=${this.arrows}>${VOICES.map((one) => this.choice(one, one === voice))}</div>
        </section>`,
      this.el,
    )
  }

  choice(one, on) {
    const { tape, speaker } = this.studio
    const plays = tape.id === one.id || (speaker.runs && speaker.now.line.id === `try-${one.id}`)
    return html`<div class="choice" ?data-on=${on}>
      <button type="button" class="fd-tool" tabindex="-1" aria-label=${`Hear ${one.name}`} @click=${() => this.hear(one, plays)}><fd-icon name=${plays ? 'pause' : 'play'} size="14"></fd-icon></button>
      <button type="button" class="take" role="radio" aria-checked=${on} tabindex=${on ? 0 : -1} @click=${() => this.voice(one)}>${sign(one, 16)}<b>${one.name}</b><small>${one.about}</small></button>
    </div>`
  }

  // hear has a voice say the line itself, or its own sample where the voices are not here yet.
  hear(one, plays) {
    const { studio, item } = this
    studio.tape.stop()
    studio.speaker.stop()
    if (plays) return studio.draw()
    const text = item.text.trim()
    if (!text || !studio.model.ready) return studio.tape.play(one.id, sampleOf(one))
    // Its first sentences are enough.
    const some = text.length > HEARD ? text.slice(0, Math.max(text.lastIndexOf('. ', HEARD) + 1, text.lastIndexOf(' ', HEARD))) : text
    return studio.speaker.play([{ id: `try-${one.id}`, voice: one.id, text: some, pause: 0 }])
  }

  voice(one) {
    const { who } = this.item
    this.studio.edit(`${who} gets ${one.name}’s voice`, (script) => void giveVoice(script, who, one), { join: `voice ${this.ids[0]}` })
    this.studio.now()
    this.hear(one, false)
  }

  by(name) {
    const { ids } = this
    this.studio.edit(`${name} says ${ids.length > 1 ? 'some lines' : 'a line'}`, (script) => sayBy(script, ids, name))
    this.studio.now()
  }

  rename = ({ target }) => {
    const { who } = this.item
    this.studio.attempt(() => this.studio.edit(`Call ${who} ${target.value.trim()}`, (script) => void call(script, who, target.value)))
    target.value = this.item.who
    this.studio.now()
  }

  enter = (event) => {
    if (event.key === 'Enter') event.target.blur()
  }

  // arrows takes the next one of the people, or of the voices.
  arrows = (event) => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    const all = [...event.currentTarget.querySelectorAll('[role="radio"]')]
    const next = all[(all.findIndex((one) => one.ariaChecked === 'true') + by + all.length) % all.length]
    next.click()
    next.focus()
  }
}
