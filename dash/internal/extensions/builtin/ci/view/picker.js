// picker.js: picks one of many, a branch, a job or a workflow: a small panel beside a key, with a field that finds and
// a list.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { icon } from './bits.js'

export class Picker {
  constructor(el) {
    Object.assign(this, { el, ask: null, words: '', at: 0 })
    el.addEventListener('close', () => (this.ask = null))
  }

  // open shows it beside an element. options are [{id, words, shows}], picked is the one that is taken now; done is
  // given the id of the other that the person takes.
  open(anchor, { title, options, picked = null, empty = 'There is nothing to pick', align = 'end', done }) {
    Object.assign(this, { ask: { title, options, picked, empty, done }, words: '', at: 0 })
    this.draw()
    this.el.open(anchor, { align })
    this.el.querySelector('input')?.focus()
  }

  get shown() {
    const wanted = this.words.trim().toLowerCase()
    return this.ask.options.filter(({ words }) => words.toLowerCase().includes(wanted)).slice(0, 80)
  }

  take(one) {
    if (!one) return
    const { picked, done } = this.ask
    this.el.close()
    if (one.id !== picked) done(one.id)
  }

  pressed(event) {
    const { shown } = this
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) this.at = Math.max(0, Math.min(shown.length - 1, this.at + step))
    else if (event.key === 'Enter') this.take(shown[this.at])
    else return
    event.preventDefault()
    if (this.ask) this.draw()
    this.el.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' })
  }

  draw() {
    const { title, options, empty, picked } = this.ask
    const { shown } = this
    render(
      html`<h2>${title}</h2>
        <fd-search placeholder="Find" label=${`Find: ${title}`} .value=${live(this.words)} @input=${({ detail }) => {
          Object.assign(this, { words: detail.value, at: 0 })
          this.draw()
        }} @keydown=${(event) => this.pressed(event)}></fd-search>
        ${shown.length ? html`<div class="options fd-scroll" role="listbox" aria-label=${title}>${repeat(shown, ({ id }) => id, (one, i) => html`<div role="option" aria-selected=${one.id === picked} ?data-at=${i === this.at} @click=${() => this.take(one)}><span class="tick">${one.id === picked ? icon('check', 14) : nothing}</span>${one.shows}</div>`)}</div>` : html`<p class="fd-caption">${options.length ? 'Nothing has these words.' : empty}</p>`}`,
      this.el,
    )
  }
}
