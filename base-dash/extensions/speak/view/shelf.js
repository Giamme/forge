// shelf.js: the pane at the left: the project's scripts, and where else there is to go.
import { html, nothing, render } from '../~kit/html.js'
import { length } from '../doc/script.js'
import { clock } from './words.js'

export class Shelf {
  // on: {fresh(), script(event, entry), home()}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
  }

  draw() {
    const { studio } = this
    render(studio.loaded ? this.pane() : nothing, this.el)
  }

  pane() {
    const { studio } = this
    const { scripts } = studio.library
    return html`<nav class="shelf" aria-label="Speak">${this.place('home', 'audio-lines', 'Say something', this.on.home)}</nav>
      <div class="fd-pane-head"><h2 id="scripts-title">Scripts</h2><button type="button" class="fd-tool" aria-label="New script" data-tip="New script" ?disabled=${studio.locked} @click=${this.on.fresh}><fd-icon name="plus" size="16"></fd-icon></button></div>
      <nav class="shelf fd-scroll" aria-labelledby="scripts-title">
        ${scripts.map((entry) => this.script(entry))}
        ${scripts.length ? nothing : html`<p class="fd-caption">None yet. A script is what one or several people say, line after line.</p>`}
      </nav>
      <nav class="shelf" aria-label="Of the project">
        ${this.place('words', 'book-a', 'Pronunciations')}
        ${this.place('aloud', 'megaphone', 'Announcements')}
      </nav>`
  }

  place(place, icon, title, run = () => this.studio.go(place)) {
    return html`<button type="button" class="entry" aria-current=${this.studio.place === place ? 'page' : 'false'} @click=${run}><fd-icon name=${icon} size="16"></fd-icon><b>${title}</b></button>`
  }

  script(entry) {
    const { studio } = this
    const { path, script } = entry
    const open = studio.doc?.path === path
    const now = open ? studio.doc.script : script
    const end = open ? studio.timeline.at(-1) : null
    return html`<button type="button" class="entry" aria-current=${open ? 'page' : 'false'} title=${`voice/${path}`} @click=${() => open || studio.attempt(() => studio.open(path))} @contextmenu=${(event) => this.on.script(event, entry)}>
      <b>${now.title || entry.title}</b><small>${clock(end ? end.from + end.seconds : length(now))}</small>
    </button>`
  }
}
