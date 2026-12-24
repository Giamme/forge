// library.js: the project's own pictures and typefaces among the assets (doc/library.js). A press or a drag puts one on a
// page, and a copy of it into the board's folder.
import { html, nothing, repeat } from '../~kit/html.js'
import { FONT, faceOf } from '../doc/fonts.js'
import { libraryOf } from '../doc/library.js'
import { takeFonts } from './fonts.js'
import { seen } from './ground.js'
import { placeTheirs } from './pictures.js'
import { stop } from './tiles.js'

const FRESH = 10_000 // ms for which the list holds
const MOST = 90 // pictures shown at once
const nameOf = (path) => path.split('/').at(-1)

export class Library {
  constructor(studio) {
    this.studio = studio
    this.all = null // {pictures, fonts, truncated}, once the app said it
    this.of = null // the id of the project that has them
    this.asked = -Infinity
  }

  // now is the list as it was read last. It is read again when that is a while ago, and what shows is drawn anew once it
  // is another one.
  now() {
    const { studio } = this
    const { id } = studio.project ?? {}
    if (this.of !== id) Object.assign(this, { all: null, of: id, asked: -Infinity })
    if (id && performance.now() - this.asked > FRESH) {
      this.asked = performance.now()
      libraryOf(studio.own).then(
        (all) => {
          if (this.of !== id || JSON.stringify(all) === JSON.stringify(this.all)) return
          this.all = all
          studio.draw()
        },
        (error) => studio.fail(error),
      )
    }
    return this.all ?? { pictures: [], fonts: [], truncated: false }
  }

  // pictures are the cards of those that a search finds, null for none. take and put are what a press and a key do.
  pictures(says, { take, put }) {
    const found = this.now().pictures.filter(({ path }) => says(path))
    if (!found.length) return null
    const more = found.length - MOST
    return html`<div class="gallery small">${repeat(found.slice(0, MOST), ({ path }) => path, (one, i) => this.card(one, i, { take, put }))}</div>
      ${more > 0 ? html`<p class="fd-caption">${more} more: find one by its name or its folder.</p>` : nothing}`
  }

  card(one, i, { take, put }) {
    const { studio } = this
    const { path, href, modified } = one
    const thing = { title: nameOf(path), alone: true, late: (event) => placeTheirs(studio, [one], event) }
    const menu = (event) => {
      event.preventDefault()
      event.stopPropagation()
      studio.bridge.menu(event, [
        { title: 'Put it on the page', icon: 'plus', disabled: studio.readOnly, run: () => put(thing) },
        ...studio.elsewhere.entries(path, { own: false }),
        null,
        { title: 'Copy where it is', icon: 'link', run: () => studio.attempt(() => studio.bridge.ui.copy({ text: path })) },
      ])
    }
    return html`<button type="button" class="fd-card" data-tile tabindex=${stop(i)} aria-label=${nameOf(path)} data-tip=${path} @pointerdown=${(event) => take(event, thing)} @click=${(event) => event.detail === 0 && put(thing)} @contextmenu=${menu}><img src=${`${href}?v=${modified}`} crossorigin="anonymous" loading="lazy" alt="" draggable="false" @load=${seen} /></button>`
  }

  // fonts are rows of the typefaces that a search finds and the board does not have, null for none.
  fonts(says) {
    const { studio } = this
    const here = new Set(studio.board.assets.filter(({ path }) => FONT.test(path)).map(({ path }) => nameOf(path).toLowerCase()))
    const found = this.now().fonts.filter(({ path }) => says(path) && !here.has(nameOf(path).toLowerCase()))
    if (!found.length) return null
    const families = [...Map.groupBy(found, ({ path }) => faceOf(nameOf(path)).family)].slice(0, 24)
    return html`<div class="faces">
      ${repeat(families, ([family]) => family, ([family, files]) => html`<button type="button" class="face" data-tip=${`Put it on the board: ${files.map(({ path }) => path).slice(0, 4).join(', ')}`} ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => takeFonts(studio, files))}><span>${family}</span> <small>in the project</small></button>`)}
    </div>`
  }
}
