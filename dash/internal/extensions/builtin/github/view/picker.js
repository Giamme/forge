// picker.js: picks labels, people, a milestone, a branch: a small panel beside a key, with a field that finds and a
// list. What was picked is applied in one go, so that the app asks once.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { icon } from './bits.js'

export class Picker {
  constructor(el) {
    Object.assign(this, { el, ask: null, words: '', at: 0, picked: new Set() })
    el.addEventListener('close', () => (this.ask = null))
  }

  // open shows it beside an element. options are [{id, words, shows}]; with many, several can be picked, and
  // done is given what came and what went; without, done is given the one, or null when it was taken away.
  open(anchor, { title, options, picked = [], many = false, empty = 'There is nothing to pick', align = 'end', done }) {
    Object.assign(this, { ask: { title, options, before: new Set(picked), many, empty, done }, words: '', at: 0, picked: new Set(picked) })
    this.draw()
    this.el.open(anchor, { align })
    this.el.querySelector('input')?.focus()
  }

  // offer gives it options that came later.
  offer(options) {
    if (!this.ask) return
    this.ask.options = options
    this.draw()
  }

  get shown() {
    const wanted = this.words.trim().toLowerCase()
    return this.ask.options.filter(({ words }) => words.toLowerCase().includes(wanted)).slice(0, 80)
  }

  take(one) {
    if (!one) return
    const { many, done } = this.ask
    if (!many) {
      this.el.close()
      done(this.picked.has(one.id) ? null : one.id)
      return
    }
    if (!this.picked.delete(one.id)) this.picked.add(one.id)
    this.draw()
  }

  apply() {
    const { before, done } = this.ask
    const added = [...this.picked].filter((id) => !before.has(id))
    const removed = [...before].filter((id) => !this.picked.has(id))
    this.el.close()
    if (added.length || removed.length) done({ added, removed, picked: [...this.picked] })
  }

  pressed(event) {
    const { shown } = this
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) this.at = Math.max(0, Math.min(shown.length - 1, this.at + step))
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && this.ask.many) this.apply()
    else if (event.key === 'Enter') this.take(shown[this.at])
    else return
    event.preventDefault()
    if (this.ask) this.draw()
    this.el.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' })
  }

  draw() {
    const { title, options, many, empty, before } = this.ask
    const { shown, picked } = this
    const changed = many && (picked.size !== before.size || [...picked].some((id) => !before.has(id)))
    render(
      html`<h2>${title}</h2>
        <fd-search placeholder="Find" label=${`Find: ${title}`} .value=${live(this.words)} @input=${({ detail }) => {
          Object.assign(this, { words: detail.value, at: 0 })
          this.draw()
        }} @keydown=${(event) => this.pressed(event)}></fd-search>
        ${shown.length ? html`<div class="options fd-scroll" role="listbox" aria-label=${title} aria-multiselectable=${many}>${repeat(shown, (one) => one.id, (one, i) => html`<div role="option" aria-selected=${picked.has(one.id)} ?data-at=${i === this.at} @click=${() => this.take(one)}><span class="tick">${picked.has(one.id) ? icon('check', 14) : nothing}</span>${one.shows}</div>`)}</div>` : html`<p class="fd-caption">${options.length ? 'Nothing has these words.' : empty}</p>`}
        ${many ? html`<footer><span class="fd-caption">${picked.size ? `${picked.size} picked` : 'None picked'}</span><span class="fd-spacer"></span><button type="button" class="fd-key" data-variant="primary" data-size="small" ?disabled=${!changed} @click=${() => this.apply()}>Apply</button></footer>` : nothing}`,
      this.el,
    )
  }
}
