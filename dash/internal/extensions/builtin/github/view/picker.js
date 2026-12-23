// picker.js: picks labels, people, a milestone, a branch: a small panel beside a key, with a field that finds and a
// list. What was picked is applied in one go, so that the app asks once.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { icon } from './bits.js'

const MOST = 80 // rows that stand in the list at once
const PAUSE = 250 // ms after a letter before GitHub is asked

export class Picker {
  constructor(el) {
    Object.assign(this, { el, ask: null, words: '', at: 0, picked: new Set(), found: new Set(), asking: null })
    el.addEventListener('close', () => (this.ask = null))
  }

  // open shows it beside an element. options are [{id, words, shows}]; with many, several can be picked, and
  // done is given what came and what went; without, done is given the one, or null when it was taken away.
  // find(words) answers more options for what is typed, where there are more than those; own(words) makes one of the
  // words themselves.
  open(anchor, { title, options, picked = [], many = false, empty = 'There is nothing to pick', align = 'end', find = null, own = null, done }) {
    clearTimeout(this.timer)
    Object.assign(this, { ask: { anchor, align, title, options, before: new Set(picked), many, empty, find, own, done }, words: '', at: 0, picked: new Set(picked), found: new Set(), asking: null })
    this.draw()
    this.el.open(anchor, { align })
    this.el.querySelector('input')?.focus()
  }

  // offer gives it options that came later, and what else is known by then: find, empty.
  offer(options, more = {}) {
    if (!this.ask) return
    Object.assign(this.ask, { options, ...more })
    this.draw()
    this.el.open(this.ask.anchor, { align: this.ask.align }) // it has another height now
  }

  // fit are the options with the words that are typed, those that were picked before first.
  get fit() {
    const { before, own } = this.ask
    const there = new Set(this.ask.options.map(({ id }) => id))
    // One that was picked may stand further down than what was read.
    const options = [...[...before].filter((id) => id && !there.has(id)).map((id) => ({ id, words: id, shows: html`<b>${id}</b>` })), ...this.ask.options]
    const typed = this.words.trim()
    const wanted = typed.toLowerCase()
    const has = options.filter(({ id, words }) => words.toLowerCase().includes(wanted) || this.found.has(id))
    const sorted = [...has.filter(({ id }) => before.has(id)), ...has.filter(({ id }) => !before.has(id))]
    return own && typed && !options.some(({ id }) => id?.toLowerCase() === wanted) ? [...sorted, own(typed)] : sorted
  }
  get shown() {
    return this.fit.slice(0, MOST)
  }

  type(words) {
    Object.assign(this, { words, at: 0 })
    clearTimeout(this.timer)
    this.asking = null
    if (this.ask.find && words.trim()) this.timer = setTimeout(() => this.look(words.trim()), PAUSE)
    this.draw()
  }

  // look asks GitHub for more of what is typed. An answer to other words comes too late.
  async look(words) {
    const { ask } = this
    this.asking = words
    this.draw()
    const more = await ask.find(words).catch(() => [])
    if (this.ask !== ask || this.asking !== words) return
    const had = new Set(ask.options.map(({ id }) => id))
    ask.options = [...ask.options, ...more.filter(({ id }) => !had.has(id))]
    Object.assign(this, { asking: null, found: new Set(more.map(({ id }) => id)) })
    this.draw()
  }

  take(one) {
    if (!one) return
    const { many, done } = this.ask
    if (!many) {
      const { picked } = this
      this.el.close()
      done(picked.has(one.id) ? null : one.id)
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
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
    if (event.isComposing) return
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
    const { fit, picked, asking } = this
    const shown = fit.slice(0, MOST)
    const changed = many && (picked.size !== before.size || [...picked].some((id) => !before.has(id)))
    const note = asking ? 'Looking on GitHub' : fit.length > MOST ? `And ${fit.length - MOST} more: type to find them` : null
    render(
      html`<h2>${title}</h2>
        <fd-search placeholder="Find" label=${`Find: ${title}`} .value=${live(this.words)} @input=${({ detail }) => this.type(detail.value)} @keydown=${(event) => this.pressed(event)}></fd-search>
        ${shown.length ? html`<div class="options fd-scroll" role="listbox" aria-label=${title} aria-multiselectable=${many}>${repeat(shown, (one) => one.id, (one, i) => html`<div role="option" aria-selected=${picked.has(one.id)} ?data-at=${i === this.at} @click=${() => this.take(one)}><span class="tick">${picked.has(one.id) ? icon('check', 14) : nothing}</span>${one.shows}</div>`)}</div>` : asking ? nothing : html`<p class="fd-caption">${options.length ? 'Nothing has these words.' : empty}</p>`}
        ${note ? html`<p class="fd-caption" role="status">${note}</p>` : nothing}
        ${many ? html`<footer><span class="fd-caption">${picked.size ? `${picked.size} picked` : 'None picked'}</span><span class="fd-spacer"></span><button type="button" class="fd-key" data-variant="primary" data-size="small" ?disabled=${!changed} @click=${() => this.apply()}>Apply</button></footer>` : nothing}`,
      this.el,
    )
  }
}
