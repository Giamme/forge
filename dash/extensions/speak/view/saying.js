// saying.js: words that the project says its own way: a page with all of them, and what opens at one word.
import { html, nothing, render } from '../~kit/html.js'
import { lines, voiceOfName } from '../doc/script.js'
import { voiceById } from '../engine/voices.js'
import { YOU } from './studio.js'

const TRY = 'try'

// keyOf is the word that the project says its own way where a script has word, or null. A script may well have the word
// constructor, which every object knows something about.
const keyOf = (words, word) => [word, word.toLowerCase()].find((one) => Object.hasOwn(words, one)) ?? null

// saidAs keeps how a word is said, or forgets it where that is as it is written.
const saidAs = (studio, changes) =>
  studio.attempt(async () => {
    studio.must()
    await studio.library.sayAll(studio.steps, changes, YOU)
    studio.want()
    studio.draw()
  })

// hear says a word as it would be said.
function hear(studio, said, voice = studio.draft.voice) {
  studio.tape.stop()
  if (said.trim() && studio.model.ready) studio.speaker.play([{ id: TRY, voice, text: said, pause: 0 }])
}

export class Saying {
  constructor(studio, el) {
    Object.assign(this, { studio, el })
    this.guessed = null // a Set of the words, of all the scripts; null until they were looked through
  }

  draw() {
    const { studio } = this
    if (!studio.loaded) return render(nothing, this.el)
    const { words, unread } = studio.library
    const all = Object.entries(words)
    this.look()
    const guessed = [...(this.guessed ?? new Set())].filter((word) => keyOf(words, word) === null)
    return render(
      html`<div class="sheet">
        <h1>Pronunciations</h1>
        <p class="lead">Names and short forms that the voices would get wrong. Write them as they sound: everybody who works on this project hears them so.</p>
        ${unread ? html`<p class="wrong"><fd-lamp state="red" label="It failed"></fd-lamp>${unread}</p>` : nothing}
        <form class="saying new" @submit=${this.add}>
          <input class="fd-input" name="word" aria-label="As it is written" placeholder="Supabase" autocomplete="off" spellcheck="false" ?disabled=${studio.locked}>
          <fd-icon name="arrow-right" size="14"></fd-icon>
          <input class="fd-input" name="said" aria-label="As it is said" placeholder="super base" autocomplete="off" spellcheck="false" ?disabled=${studio.locked}>
          <button type="button" class="fd-tool" aria-label="Hear it" data-tip="Hear it" ?disabled=${!studio.model.ready} @click=${({ target }) => hear(studio, target.closest('form').said.value || target.closest('form').word.value)}><fd-icon name="play" size="14"></fd-icon></button>
          <button type="submit" class="fd-key" ?disabled=${studio.locked}>Add</button>
        </form>
        ${all.map(([word, said]) => this.row(word, said))}
        ${guessed.length ? html`<section><h2>Guessed in the scripts</h2><p class="lead">The voices know none of these. Hear one, and say it another way if it is wrong.</p><div class="guesses">${guessed.map((word) => html`<span class="guess"><button type="button" class="fd-tool" aria-label=${`Hear ${word}`} ?disabled=${!studio.model.ready} @click=${() => hear(studio, word)}><fd-icon name="play" size="13"></fd-icon></button><button type="button" class="word" data-tip="Say it another way" @click=${() => this.take(word)}>${word}</button></span>`)}</div></section>` : nothing}
      </div>`,
      this.el,
    )
  }

  row(word, said) {
    const { studio } = this
    return html`<div class="saying">
      <input class="fd-input" aria-label="As it is written" .value=${word} spellcheck="false" ?disabled=${studio.locked} @change=${({ target }) => this.rename(word, target, said)}>
      <fd-icon name="arrow-right" size="14"></fd-icon>
      <input class="fd-input" aria-label=${`How ${word} is said`} .value=${said} spellcheck="false" ?disabled=${studio.locked} @change=${({ target }) => saidAs(studio, { [word]: target.value.trim() || null })}>
      <button type="button" class="fd-tool" aria-label=${`Hear ${word}`} ?disabled=${!studio.model.ready} @click=${() => hear(studio, word)}><fd-icon name="play" size="14"></fd-icon></button>
      <button type="button" class="fd-tool" aria-label=${`Take ${word} away`} data-tip="Take it away" ?disabled=${studio.locked} @click=${() => saidAs(studio, { [word]: null })}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }

  rename(word, target, said) {
    const next = target.value.trim()
    if (next && next !== word) return saidAs(this.studio, { [word]: null, [next]: said })
    target.value = word
    return undefined
  }

  add = (event) => {
    event.preventDefault()
    const { word, said } = event.target
    if (!word.value.trim() || !said.value.trim()) return (word.value.trim() ? said : word).focus()
    saidAs(this.studio, { [word.value.trim()]: said.value.trim() })
    event.target.reset()
    return word.focus()
  }

  take(word) {
    const form = this.el.querySelector('form')
    form.word.value = word
    form.said.value = ''
    form.said.focus()
  }

  // look goes through the scripts for words that the voices only guess, once for what they say now.
  async look() {
    const { studio } = this
    if (!studio.model.ready) return
    const { scripts } = studio.library
    const now = scripts.map(({ path, modified }) => `${path} ${modified}`).join()
    if (this.looked === now) return
    this.looked = now
    const all = new Set()
    try {
      for (const { script } of scripts) {
        for (const item of lines(script)) {
          const { guessed } = await studio.engine.reads(item.text, voiceOfName(script, item.who).id, { words: {} })
          for (const word of guessed) all.add(word)
        }
      }
    } catch {
      return // the voices went away: the next time
    }
    if (this.looked !== now) return
    this.guessed = all
    studio.draw()
  }
}

// Another is what opens at a word of a script: how it is said.
export class Another {
  constructor(studio) {
    this.studio = studio
    this.el = Object.assign(document.createElement('fd-popover'), { className: 'pop another-pop', role: 'dialog', ariaLabel: 'Say it another way' })
    document.body.append(this.el)
  }

  open(at, word, who) {
    const { studio } = this
    const { words } = studio.library
    const known = keyOf(words, word)
    const before = known === null ? '' : words[known]
    const voice = (studio.script ? voiceOfName(studio.script, who) : voiceById(studio.draft.voice)).id
    render(
      html`<form @submit=${(event) => {
        event.preventDefault()
        const said = event.target.said.value.trim()
        this.el.close()
        if (said !== before) saidAs(studio, { [known ?? word]: said || null })
      }}>
        <fd-field label=${`Say “${word}” as`}><input name="said" .value=${before} placeholder=${word} autocomplete="off" spellcheck="false"></fd-field>
        <div class="row">
          <button type="button" class="fd-key" ?disabled=${!studio.model.ready} @click=${({ target }) => hear(studio, target.closest('form').said.value || word, voice)}><fd-icon name="play" size="14"></fd-icon>Hear it</button>
          <button type="submit" class="fd-key" data-variant="primary">Keep</button>
        </div>
        <p class="fd-caption">Everywhere in this project.</p>
      </form>`,
      this.el,
    )
    this.el.open(at)
    this.el.querySelector('input').select()
  }
}
