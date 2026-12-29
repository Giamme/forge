// home.js: the first page: say something and hear it at once, the ten voices, and the sounds and documents of the project.
import { html, nothing, render } from '../~kit/html.js'
import { folderOf } from '../doc/library.js'
import { sampleOf, voiceById, VOICES } from '../engine/voices.js'
import { sign } from './sign.js'
import { light, put, wordOf } from './text.js'
import { ago, bytes, clock } from './words.js'
import './wave.js'

const SOUNDS = 12 // shown at first
const DOCS = 4 // too
const MANY = 12 // documents from which on one looks for a name

export class Home {
  // on: {save(anchor), script(), sound(event, sound), listen(path), doc(event, doc)}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
    this.all = false // whether every sound shows
    this.sound = null // the one that was heard last, or that somebody came for
    this.docs = false // and every document
    this.find = '' // what those are called that show
  }

  draw() {
    const { studio } = this
    const { draft, model, speaker, sounds, saving } = studio
    const said = draft.text.trim() ? sounds.of(studio.draftLine) : null
    const { runs } = speaker
    const voice = voiceById(draft.voice)
    render(
      html`<div class="home">
        <section class="say" aria-label="Say something">
          <div class="words" role="textbox" aria-multiline="true" aria-label="What should be said" contenteditable="plaintext-only" data-hint="What should be said?" spellcheck="false" @input=${this.input} @keydown=${this.keys} @beforeinput=${this.before}></div>
          ${said?.wrong ? html`<p class="wrong"><fd-lamp state="red" label="It failed"></fd-lamp>${said.wrong}</p>` : nothing}
          ${said?.seconds ? html`<div class="sound"><speak-wave .shape=${said.shape} @seek=${({ detail }) => speaker.play(() => [studio.draftLine], { at: detail.at * said.seconds })}></speak-wave><span>${clock(said.seconds)}</span></div>` : nothing}
          <div class="keys">
            <span class="by">${sign(voice, 16)}${voice.name}</span>
            <span class="fd-spacer"></span>
            ${saving ? html`<fd-progress value=${saving.share} label="How much of the sound is made"></fd-progress><button type="button" class="fd-key" data-variant="ghost" @click=${saving.stop}>Stop</button>` : this.keeps()}
            ${model.ready ? html`<button type="button" class="fd-key" data-variant="primary" ?disabled=${!draft.text.trim()} data-keys="Enter" data-tip=${runs ? 'Pause' : 'Say it'} @click=${this.play}><fd-icon name=${runs ? 'pause' : 'play'} size="14"></fd-icon>${runs ? 'Pause' : 'Play'}</button>` : nothing}
          </div>
          ${model.getting()}
        </section>
        <section aria-labelledby="voices-title">
          <h2 id="voices-title">Voices</h2>
          <div class="voices" role="radiogroup" aria-label="Voices" @keydown=${this.arrows}>${VOICES.map((one) => this.voice(one))}</div>
          <p class="fd-caption">None of them is anybody’s voice: all ten are made up. They speak English.</p>
        </section>
        ${this.sounds()}
        ${this.documents()}
      </div>`,
      this.el,
    )
    const words = this.el.querySelector('.words')
    if (words !== document.activeElement || !draft.text) put(words, draft.text)
    this.tick()
  }

  keeps() {
    const { studio } = this
    if (!studio.draft.text.trim() || studio.locked || !studio.loaded) return nothing
    return html`<button type="button" class="fd-key" data-variant="ghost" @click=${this.on.script}>Make it a script</button>
      ${studio.model.ready ? html`<button type="button" class="fd-key" data-variant="ghost" @click=${(event) => this.on.save(event.currentTarget)}>Save</button>` : nothing}`
  }

  voice(one) {
    const { studio } = this
    const { draft, tape } = studio
    const on = draft.voice === one.id
    const plays = tape.id === one.id
    return html`<button type="button" class="voice" role="radio" aria-checked=${on} tabindex=${on ? 0 : -1} ?data-plays=${plays} @click=${() => this.pick(one)}>
      <span class="mark">${sign(one, 22)}<fd-icon name=${plays ? 'pause' : 'play'} size="16"></fd-icon></span>
      <span><b>${one.name}</b><small>${one.about}</small></span>
    </button>`
  }

  // pick chooses a voice and lets it be heard: what is written, or its own sample where the voices are not here or nothing
  // is written yet.
  pick(one) {
    const { studio } = this
    const { draft, speaker, tape } = studio
    if (tape.id === one.id) return tape.stop()
    draft.voice = one.id
    studio.keepSoon?.()
    if (draft.text.trim() && studio.model.ready) return studio.playDraft()
    speaker.stop()
    return tape.play(one.id, sampleOf(one))
  }

  arrows = (event) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    const { draft } = this.studio
    const i = VOICES.findIndex(({ id }) => id === draft.voice)
    this.pick(VOICES[(i + by + VOICES.length) % VOICES.length])
    this.studio.now()
    this.el.querySelector('.voice[aria-checked="true"]').focus()
  }

  sounds() {
    const { studio } = this
    const { sounds = [] } = studio.library ?? {}
    if (!sounds.length) return nothing
    const some = this.all ? sounds : sounds.slice(0, SOUNDS)
    return html`<section aria-labelledby="sounds-title">
      <h2 id="sounds-title">Sounds in the project</h2>
      <ul class="sounds">${some.map((one) => this.row(one))}</ul>
      ${sounds.length > some.length ? html`<button type="button" class="fd-key" data-variant="ghost" @click=${this.more}>All ${sounds.length} sounds</button>` : nothing}
    </section>`
  }

  more = () => {
    this.all = true
    this.studio.draw()
  }

  // show brings the project's sounds into view, or one of them, whose key has the keyboard then.
  show(path) {
    const i = this.studio.library.sounds.findIndex((one) => one.path === path)
    this.sound = path ?? this.sound
    if (!path || i >= SOUNDS) this.all = true
    this.draw()
    const title = this.el.querySelector('#sounds-title')
    const row = title?.nextElementSibling.children[i]
    row?.querySelector('button').focus({ preventScroll: true })
    ;(row ?? title)?.scrollIntoView({ block: row ? 'center' : 'start' })
  }

  row(one) {
    const { tape } = this.studio
    const plays = tape.id === one.path
    return html`<li ?data-on=${this.sound === one.path} @contextmenu=${(event) => this.on.sound(event, one)}>
      <button type="button" class="fd-tool" aria-label=${`${plays ? 'Stop' : 'Play'} ${one.name}`} @click=${() => this.hear(one)}><fd-icon name=${plays ? 'pause' : 'play'} size="14"></fd-icon></button>
      <b title=${one.path}>${one.name}</b><span class="folder">${folderOf(one.path)}</span><span>${bytes(one.size)}</span><span>${ago(one.modified)}</span>
      <button type="button" class="fd-tool more" aria-label=${`More for ${one.name}`} @click=${(event) => this.on.sound(event, one)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
    </li>`
  }

  documents() {
    const { docs = [] } = this.studio.library ?? {}
    if (!docs.length) return nothing
    const all = this.docs || docs.length <= DOCS + 1
    const find = this.find.trim().toLowerCase()
    const some = all ? docs.filter(({ path }) => path.toLowerCase().includes(find)) : docs.slice(0, DOCS)
    return html`<section aria-labelledby="docs-title">
      <h2 id="docs-title">Documents to listen to</h2>
      ${all && docs.length > MANY ? html`<fd-search placeholder="Find a document" .value=${this.find} @input=${this.look}></fd-search>` : nothing}
      <ul class="sounds">${some.map((one) => this.document(one))}</ul>
      ${some.length ? nothing : html`<p class="fd-caption">None of the ${docs.length} documents is called so.</p>`}
      ${all ? nothing : html`<button type="button" class="fd-key" data-variant="ghost" @click=${this.whole}>All ${docs.length} documents</button>`}
    </section>`
  }

  whole = () => {
    this.docs = true
    this.studio.draw()
  }

  look = ({ detail }) => {
    this.find = detail.value
    this.studio.draw()
  }

  document(one) {
    const { path, name, size, modified } = one
    return html`<li @contextmenu=${(event) => this.on.doc(event, one)}>
      <button type="button" class="fd-tool" aria-label=${`Listen to ${path}`} data-tip="Listen to it" @click=${() => this.on.listen(path)}><fd-icon name="book-open" size="14"></fd-icon></button>
      <b title=${path}>${name}</b><span class="folder">${folderOf(path)}</span><span>${bytes(size)}</span><span>${ago(modified)}</span>
      <button type="button" class="fd-tool more" aria-label=${`More for ${path}`} @click=${(event) => this.on.doc(event, one)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
    </li>`
  }

  hear({ path, href }) {
    this.sound = path
    this.studio.speaker.stop()
    this.studio.tape.toggle(path, href)
  }

  play = () => {
    const { speaker } = this.studio
    if (speaker.runs) speaker.pause()
    else if (speaker.state === 'paused') speaker.resume()
    else this.studio.playDraft()
  }

  // ---- writing

  input = (event) => {
    const { studio } = this
    // One row more than there is stands at the end, for the caret.
    studio.draft.text = event.target.textContent.replace(/\n$/, '')
    if (studio.speaker.state !== 'still') studio.speaker.stop()
    studio.keepSoon?.()
    studio.draw()
  }

  before = (event) => {
    if (event.inputType.startsWith('format')) event.preventDefault()
  }

  keys = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    if (this.studio.speaker.state === 'still') this.studio.playDraft()
    else this.play()
  }

  focus() {
    this.el.querySelector('.words')?.focus({ preventScroll: true })
  }

  // tick is what changes with every frame while something is heard.
  tick() {
    const { place, word } = this.studio.speaker
    const el = this.el.querySelector('.words')
    if (!el) return
    light('said', place && word ? [wordOf(el, word)] : [])
    const wave = this.el.querySelector('speak-wave')
    const seconds = wave && this.studio.sounds.of(this.studio.draftLine)?.seconds
    if (wave) wave.share = place && seconds ? Math.min(1, place.at / seconds) : 0
  }
}
