// picker.js: picks one of many, a branch, a job or a workflow: a small panel beside a key, with a field that finds and
// a list.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { icon } from './bits.js'

const MOST = 80 // rows that stand in the list at once
const PAUSE = 250 // ms after a letter before GitHub is asked

export class Picker {
  constructor(el) {
    Object.assign(this, { el, ask: null, words: '', at: 0, asking: null, unasked: false })
    el.addEventListener('close', () => {
      // A panel that was opened from the app's menu has nowhere to give the keys back to. Its field, hidden by now,
      // still has them for a moment.
      const { activeElement: here, body } = document
      if (document.hasFocus() && (here === body || el.contains(here))) this.ask?.anchor.focus()
      this.ask = null
    })
  }

  // open shows it beside an element. options are [{id, words, shows}], picked is the one that is taken now; done is
  // given the id of the other that the person takes. find(words) answers more options for what is typed, where there are
  // more than those. late says that the options are still being read: see renew.
  open(anchor, { title, options, picked = null, empty = 'There is nothing to pick', align = 'end', find = null, late = false, done }) {
    clearTimeout(this.timer)
    Object.assign(this, { ask: { anchor, align, title, options, picked, empty, find, late, done }, words: '', at: 0, asking: null, unasked: false })
    this.draw()
    this.el.open(anchor, { align })
    this.el.querySelector('input')?.focus()
  }

  // renew gives it the options that were late, {options, empty}. What was typed meanwhile stays.
  renew(known) {
    const { ask } = this
    if (!ask?.late) return
    Object.assign(ask, { late: false, ...known })
    this.draw()
    this.el.open(ask.anchor, { align: ask.align }) // it has another height now
  }

  // fit are the options with all the words that are typed.
  get fit() {
    const wanted = this.words.toLowerCase().split(/\s+/).filter(Boolean)
    return this.ask.options.filter(({ words }) => wanted.every((one) => words.toLowerCase().includes(one)))
  }

  type(words) {
    Object.assign(this, { words, at: 0, asking: null, unasked: false })
    clearTimeout(this.timer)
    if (this.ask.find && words.trim()) this.timer = setTimeout(() => this.look(words.trim()), PAUSE)
    this.draw()
  }

  // look asks GitHub for more of what is typed. An answer to other words comes too late.
  async look(words) {
    const { ask } = this
    if (!ask) return
    this.asking = words
    this.draw()
    const [more, unasked] = await ask.find(words).then((found) => [found, false], () => [[], true])
    if (this.ask !== ask || this.asking !== words) return
    const had = new Set(ask.options.map(({ id }) => id))
    ask.options = [...ask.options, ...more.filter(({ id }) => !had.has(id))]
    Object.assign(this, { asking: null, unasked })
    this.draw()
  }

  take(one) {
    if (!one) return
    const { picked, done } = this.ask
    this.el.close()
    if (one.id !== picked) done(one.id)
  }

  pressed(event) {
    if (event.isComposing) return
    const shown = this.fit.slice(0, MOST)
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
    if (step) this.at = Math.max(0, Math.min(shown.length - 1, this.at + step))
    else if (event.key === 'Enter') this.take(shown[this.at])
    else return
    event.preventDefault()
    if (this.ask) this.draw()
    this.el.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' })
  }

  draw() {
    const { title, options, empty, picked, late } = this.ask
    const { fit, unasked } = this
    const asking = this.asking || late
    const shown = fit.slice(0, MOST)
    const list = `${this.el.id}-options`
    const note = asking ? 'Looking on GitHub' : unasked ? 'GitHub could not be asked for more' : fit.length > MOST ? `And ${(fit.length - MOST).toLocaleString('en')} more: type to find them` : null
    render(
      html`<h2>${title}</h2>
        <fd-search placeholder="Find" label=${`Find: ${title}`} .value=${live(this.words)} @input=${({ detail }) => this.type(detail.value)} @keydown=${(event) => this.pressed(event)}></fd-search>
        ${shown.length ? html`<div class="options fd-scroll" role="listbox" id=${list} aria-label=${title}>${repeat(shown, ({ id }) => id, (one, i) => html`<div role="option" id=${`${list}-${i}`} aria-selected=${one.id === picked} ?data-at=${i === this.at} @click=${() => this.take(one)}><span class="tick">${one.id === picked ? icon('check', 14) : nothing}</span>${one.shows}</div>`)}</div>` : asking || unasked ? nothing : html`<p class="fd-caption">${options.length ? 'Nothing has these words.' : empty}</p>`}
        ${note ? html`<p class="fd-caption" role="status">${note}</p>` : nothing}`,
      this.el,
    )
    // The keyboard stays in the field: who hears the page is told which row Enter would take.
    const field = this.el.querySelector('input')
    for (const [name, id] of [['aria-controls', list], ['aria-activedescendant', `${list}-${this.at}`]]) {
      if (shown.length) field.setAttribute(name, id)
      else field.removeAttribute(name)
    }
  }
}
