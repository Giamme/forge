// theirs.js: what an AI does while the page is open (background.js says it on the bus): it shows a part, a road or a
// comparison, or writes on the map. A line over the map tells it, and the map goes along, unless the person has a hand
// on it, or is in the middle of a word.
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
    if (await studio.desk.reread()) studio.use()
    const goes = where && fits && performance.now() - this.touched > HANDS && !studio.fields.writing
    // A presentation says beside the map whose it is.
    this.tell(goes && where.talk ? null : { by, title, where: goes || !fits ? null : where }, STAYS)
    if (goes) await this.go(where)
  }

  // tell writes the line, for some time or until it is closed.
  tell(told, ms) {
    this.told = told
    this.studio.draw()
    clearTimeout(this.timer)
    if (ms) this.timer = setTimeout(() => this.done(), ms)
  }

  // say tells something else in the same place: what the person's own undo did, for a moment, or what they came for and
  // did not find, which stays longer.
  say(title, icon, { stays = false } = {}) {
    this.tell({ title, icon, where: null }, stays ? STAYS : SHORT)
  }
  // offer tells something with a key that goes there, until the person takes it up or closes it.
  offer(title, where, icon) {
    this.tell({ title, icon, where })
  }
  // keep has something ready behind a key (hand.js), just so long.
  keep({ ready, key, icon, run }) {
    this.tell({ title: ready, icon, key, run })
  }
  done() {
    this.tell(null)
  }

  // follow goes there, now that the person says so. What an AI says of it is still worth reading then. A second press can
  // come before the key is gone, here and below.
  follow() {
    const { by, title, where } = this.told ?? {}
    if (!where) return undefined
    if (by && !where.talk) this.tell({ by, title, where: null }, STAYS)
    else this.done()
    return this.studio.attempt(() => this.go(where))
  }
  // hand gives what was ready.
  hand() {
    const { run } = this.told ?? {}
    if (!run) return undefined
    this.done()
    return this.studio.attempt(run)
  }

  line() {
    const { told } = this
    if (!told) return nothing
    const key = (title, run) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${run}>${title}</button>`
    return html`<div class="strip" role="status">
      <fd-icon name=${told.icon ?? 'sparkles'} size="14"></fd-icon><span>${told.by ? html`<b>${told.by}</b> ` : nothing}${told.title}</span>
      ${told.where ? key('Show it', () => this.follow()) : told.run ? key(told.key, () => this.hand()) : nothing}
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }
}
