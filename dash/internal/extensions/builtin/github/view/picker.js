// picker.js: picks labels, people, a milestone, a branch: a small panel beside a key, with a field that finds and a
// list. What was picked is applied in one go, so that the app asks once; what changes nothing on GitHub, as the list's
// filters, is applied with each pick.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { icon } from './bits.js'

const MOST = 80 // rows that stand in the list at once
const PAUSE = 250 // ms after a letter before GitHub is asked

export class Picker {
  constructor(el) {
    Object.assign(this, { el, ask: null, words: '', at: 0, picked: new Set(), found: new Set(), asking: null, unasked: false })
    el.addEventListener('close', () => {
      clearTimeout(this.timer)
      // A panel that was opened from the app's menu has nowhere to give the keys back to. Its field, hidden by now,
      // still has them for a moment.
      const { activeElement: here, body } = document
      if (document.hasFocus() && (here === body || el.contains(here))) this.ask?.anchor.focus()
      this.ask = null
    })
  }

  // open shows it beside an element. options are [{id, words, shows, alone}]; with many, several can be picked, except
  // beside one that stands alone (no label at all), and done is given what came and what went; without, done is given the
  // one, or null when it was taken away.
  // find(words) answers more options for what is typed, where there are more than those; own(words) makes one of the
  // words themselves. each has done told of every pick at once, with all that is picked. offer() answers options, empty
  // and find as they are now, for what is still being read (see renew), and wrong: why it could not be.
  // wide gives rows with much to say more room.
  open(anchor, { title, offer = null, options, picked = [], many = false, each = false, empty = 'There is nothing to pick', align = 'start', wide = false, find = null, own = null, done }) {
    clearTimeout(this.timer)
    this.el.toggleAttribute('data-wide', wide)
    Object.assign(this, { ask: { anchor, align, title, offer, options, before: new Set(picked), many, each, empty, find, own, done, ...offer?.() }, words: '', at: 0, picked: new Set(picked), found: new Set(), asking: null, unasked: false })
    this.draw()
    this.el.open(anchor, { align })
    this.el.querySelector('input')?.focus()
  }

  // renew has it show what is known by now, with what somebody typed there meanwhile.
  renew() {
    const { ask } = this
    if (!ask?.offer) return
    Object.assign(ask, ask.offer())
    this.type(this.words)
    this.el.open(ask.anchor, { align: ask.align }) // it has another height now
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
    clearTimeout(this.timer)
    Object.assign(this, { words, at: 0, asking: null, unasked: false })
    if (this.ask.find && words.trim()) this.timer = setTimeout(() => this.look(words.trim()), PAUSE)
    this.draw()
  }

  // look asks GitHub for more of what is typed. An answer to other words comes too late.
  async look(words) {
    const { ask } = this
    this.asking = words
    this.draw()
    const [more, unasked] = await ask.find(words).then((found) => [found, false], () => [[], true])
    if (this.ask !== ask || this.asking !== words) return
    const had = new Set(ask.options.map(({ id }) => id))
    ask.options = [...ask.options, ...more.filter(({ id }) => !had.has(id))]
    Object.assign(this, { asking: null, unasked, found: new Set(more.map(({ id }) => id)) })
    this.draw()
  }

  take(one) {
    if (!one) return
    const { options, many, each, done } = this.ask
    if (!many) {
      const { picked } = this
      this.el.close()
      done(picked.has(one.id) ? null : one.id)
      return
    }
    if (!this.picked.delete(one.id)) {
      const alone = new Set(options.filter((other) => other.alone).map(({ id }) => id))
      if (one.alone) this.picked.clear()
      else for (const id of alone) this.picked.delete(id)
      this.picked.add(one.id)
    }
    this.draw()
    if (each) done({ picked: [...this.picked] })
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
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && this.ask.many) this.ask.each ? this.el.close() : this.apply()
    else if (event.key === 'Enter') this.take(shown[this.at])
    else return
    event.preventDefault()
    if (this.ask) this.draw()
    this.el.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' })
  }

  draw() {
    const { title, options, many, each, empty, before, wrong } = this.ask
    const { fit, picked, asking, unasked } = this
    const shown = fit.slice(0, MOST)
    const changed = many && (picked.size !== before.size || [...picked].some((id) => !before.has(id)))
    const list = `${this.el.id}-options`
    const note = asking ? 'Looking on GitHub' : wrong ? wrong : unasked ? 'GitHub could not be asked for more' : fit.length > MOST ? `And ${fit.length - MOST} more: type to find them` : null
    render(
      html`<h2>${title}</h2>
        <fd-search placeholder="Find" label=${`Find: ${title}`} .value=${live(this.words)} @input=${({ detail }) => this.type(detail.value)} @keydown=${(event) => this.pressed(event)}></fd-search>
        ${shown.length ? html`<div class="options fd-scroll" role="listbox" id=${list} aria-label=${title} aria-multiselectable=${many}>${repeat(shown, (one) => one.id, (one, i) => html`<div role="option" id=${`${list}-${i}`} aria-selected=${picked.has(one.id)} ?data-at=${i === this.at} @click=${() => this.take(one)}><span class="tick">${picked.has(one.id) ? icon('check', 14) : nothing}</span>${one.shows}</div>`)}</div>` : asking || wrong || unasked ? nothing : html`<p class="fd-caption">${options.length ? 'Nothing has these words.' : empty}</p>`}
        ${note ? html`<p class="fd-caption" role="status">${note}</p>` : nothing}
        ${many && !each ? html`<footer><span class="fd-caption">${picked.size ? `${picked.size} picked` : 'None picked'}</span><span class="fd-spacer"></span><button type="button" class="fd-key" data-variant="primary" data-size="small" ?disabled=${!changed} @click=${() => this.apply()}>Apply</button></footer>` : nothing}`,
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
