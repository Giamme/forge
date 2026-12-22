// theirs.js: what an AI does while the page is open (background.js says it on the bus): it shows a part, a road or a
// comparison, or writes on the map. A line over the map tells it, and the map goes along, unless the person has a hand
// on it.
import { html, nothing } from '../~kit/html.js'

const STAYS = 12_000
const SHORT = 4000
const HANDS = 4000 // ms after a person last touched the map in which it is theirs

export class Theirs {
  // go has the page show what a context names, as when it is opened for it, fits whether this page is the one for it, and
  // seen tells the AI that it was taken in (all in main.js).
  constructor(studio, { go, fits, seen }) {
    Object.assign(this, { studio, go, fits, seen })
    this.told = null
    this.touched = -Infinity
    for (const type of ['pointerdown', 'wheel', 'keydown']) studio.map.el.addEventListener(type, () => (this.touched = performance.now()), { capture: true, passive: true })
  }

  // take is told of what an AI did: {project, by, title, where}, where being what to go to, or null. It goes there by
  // itself, or leaves a key for it while a hand is on the map. With ask the AI waits to hear that a page took it in;
  // without a title that is all it wants to know.
  async take({ project, by, title, where = null, ask = '' }) {
    const { studio } = this
    if (project !== studio.project?.id || !studio.desk) return
    const fits = !where || this.fits(where)
    if (ask && !fits) return
    if (ask) this.seen(ask)
    if (!title) return
    if (await studio.desk.book.read()) studio.use()
    const goes = where && fits && performance.now() - this.touched > HANDS
    this.told = { by, title, where: goes || !fits ? null : where }
    if (goes) await this.go(where)
    studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), STAYS)
  }

  // say tells in the same place what the person's own undo and redo did.
  say(title, icon) {
    this.told = { title, icon, where: null }
    this.studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), SHORT)
  }
  done() {
    clearTimeout(this.timer)
    this.told = null
    this.studio.draw()
  }

  line() {
    const { told, studio } = this
    if (!told) return nothing
    return html`<div class="strip" role="status">
      <fd-icon name=${told.icon ?? 'sparkles'} size="14"></fd-icon><span>${told.by ? html`<b>${told.by}</b> ` : nothing}${told.title}</span>
      ${told.where ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.attempt(() => this.go(told.where))}>Show it</button>` : nothing}
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }
}
