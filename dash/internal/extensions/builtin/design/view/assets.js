// assets.js: what can be put on a page: the board's components, drawn as they look; parts that most screens
// are made of; the board's pictures and typefaces; and icons. A click puts one where the next thing goes, a
// drag where it is let go.
import { html, nothing, render, repeat } from '../~kit/html.js'
import { componentsOf, copiesOf, dropComponent, fits, markupOf } from '../doc/components.js'
import { isUsed } from '../doc/edit.js'
import { linkSheet, SHEET } from '../doc/links.js'
import { add } from './adding.js'
import { command } from './commands.js'
import { edit, pickCopies, rename, sizesOf } from './copies.js'
import { askFiles } from './files.js'
import { bringFonts, fontRows, FONTS } from './fonts.js'
import { bring } from './gestures.js'
import { iconOf } from '../doc/icons.js'
import { findIcons, icons } from '../~kit/lucide.js'
import { partsOf } from './parts.js'
import { Library } from './library.js'
import { bringPictures, pictureOf } from './pictures.js'
import './preview.js'

const PICTURE = /\.(png|jpe?g|webp|gif|svg|avif)$/i
const MOST = 240 // icons shown at once
const AGAIN = 10_000 // ms after which icons that did not load are asked for again

export class Assets {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.find = ''
    this.library = null // the icons, once they are read
    this.asks = false // whether they are being read
    this.theirs = new Library(studio) // the project's own pictures and typefaces
    this.widths = new Map() // a component's name -> its text, and how wide its picture is drawn
  }

  draw() {
    const { studio } = this
    if (!this.library && !this.asks) {
      this.asks = true
      icons().then(
        (all) => {
          this.library = all
          if (studio.tab === 'assets') studio.draw()
        },
        (error) => {
          setTimeout(() => (this.asks = false), AGAIN)
          studio.fail(error)
        },
      )
    }
    const { board, scheme, readOnly } = studio
    const says = (...words) => !this.find || words.some((word) => word.toLowerCase().includes(this.find.toLowerCase()))
    const components = componentsOf(board).filter((one) => says(one.name))
    const parts = partsOf(studio.tokens).filter((part) => says(part.title))
    const pictures = board.assets.filter(({ path }) => PICTURE.test(path) && !path.startsWith('.') && says(path))
    const fonts = fontRows(studio, says)
    const drawings = this.library ? findIcons(this.library, this.find) : []
    const theirs = this.theirs.pictures(says, { take: (event, thing) => this.take(event, thing), put: (thing) => this.put(thing) })
    const faces = this.theirs.fonts(says)
    const part = (title, body, keys = nothing) => html`<section class="fd-section"><h3>${title}<span class="fd-spacer"></span>${keys}</h3>${body}</section>`
    render(
      html`<div class="find"><fd-search placeholder="Find something to put in" @input=${({ detail }) => ((this.find = detail.value), studio.draw())}></fd-search></div>
        <div class="fd-scroll">
          ${components.length || !this.find
            ? part(
                'Components',
                components.length
                  ? html`<div class="gallery wide">${repeat(components, (one) => one.name, (one) => this.component(one, scheme))}</div>`
                  : html`<p class="fd-caption">Pick something you use more than once and make it a component: its copies follow it when it changes.</p>`,
                html`<button type="button" class="fd-tool" aria-label="Make a component of what is picked" data-tip="Make a component of what is picked" data-keys="Ctrl Alt K" ?disabled=${!command('component').when(studio)} @click=${() => studio.attempt(() => command('component').run(studio))}><fd-icon name="diamond-plus" size="15"></fd-icon></button>`,
              )
            : nothing}
          ${parts.length
            ? part('Parts', html`<div class="parts">${parts.map((one) => html`<button type="button" class="part" ?disabled=${readOnly} @pointerdown=${(event) => this.take(event, one)} @click=${(event) => event.detail === 0 && this.put(one)}><fd-icon name=${one.icon} size="17"></fd-icon><span>${one.title}</span></button>`)}</div>`)
            : nothing}
          ${pictures.length || !this.find
            ? part(
                'Pictures',
                pictures.length
                  ? html`<div class="gallery small">${repeat(pictures, (one) => one.path, (one) => this.picture(one))}</div>`
                  : html`<p class="fd-caption">Drop pictures on the canvas, or add them here. They are kept in the board’s folder.</p>`,
                html`<button type="button" class="fd-tool" aria-label="Add pictures" data-tip="Add pictures" ?disabled=${readOnly} @click=${() => askFiles('image/*', (files) => studio.attempt(() => bringPictures(studio, files)))}><fd-icon name="image-plus" size="15"></fd-icon></button>`,
              )
            : nothing}
          ${theirs ? part('From the project', theirs) : nothing}
          ${fonts || faces || !this.find
            ? part(
                'Fonts',
                fonts || faces ? html`${fonts}${faces}` : html`<p class="fd-caption">Drop font files on the canvas, or add them here: every page can then use them.</p>`,
                html`<button type="button" class="fd-tool" aria-label="Add fonts" data-tip="Add fonts: woff2, woff, ttf or otf" ?disabled=${readOnly} @click=${() => askFiles(FONTS, (files) => studio.attempt(() => bringFonts(studio, files)))}><fd-icon name="plus" size="15"></fd-icon></button>`,
              )
            : nothing}
          ${drawings.length
            ? part(
                'Icons',
                html`<div class="icons">${repeat(drawings.slice(0, MOST), (name) => name, (name) => this.icon(name))}</div>
                  <p class="fd-caption">${this.find ? (drawings.length > MOST ? `${drawings.length - MOST} more fit.` : nothing) : `${this.library.size} in all: find one by what it shows.`}</p>`,
              )
            : nothing}
          ${this.library && this.find && !components.length && !parts.length && !pictures.length && !theirs && !fonts && !faces && !drawings.length ? html`<fd-empty heading="Nothing is called that" description="Draw it on the canvas, or ask the Designer for it."></fd-empty>` : nothing}
        </div>`,
      this.el,
    )
  }

  component(one, scheme) {
    const { studio } = this
    const { board } = studio
    const n = copiesOf(board, one.name).length
    const thing = { title: one.name, html: markupOf(one), dress: (draft, file) => linkSheet(draft, file, SHEET), fits: (file) => fits(board, one.name, file) }
    return html`<button type="button" class="fd-card" aria-label=${`${one.name}, ${n} on the board`} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.menu(event, one, thing))}>
      <design-view .what=${{ board, file: one.file, width: this.widthOf(one), height: 600, scheme, key: one.node.key }}></design-view>
      <span class="fd-caption"><b>${one.name}</b>${n ? html`<small>${n}</small>` : nothing}</span>
    </button>`
  }

  // widthOf is how wide a component is drawn for its picture: as wide as where it stands on the board, and where it
  // stands at several sizes, the one that a tile (5 to 3) shows largest.
  widthOf({ name, page }) {
    if (this.widths.get(name)?.text !== page.text) {
      const room = ({ width, height }) => Math.max(width / 5, height / 3)
      const sizes = sizesOf(this.studio, name)
      this.widths.set(name, { text: page.text, width: sizes.length ? sizes.reduce((a, b) => (room(b) < room(a) ? b : a)).width : 390 })
    }
    return this.widths.get(name).width
  }

  menu(event, one, thing) {
    const { studio } = this
    const { readOnly, bridge } = studio
    const run = (work) => () => studio.attempt(work)
    bridge.menu(event, [
      { title: 'Put one on the page', icon: 'plus', disabled: readOnly, run: () => this.put(thing) },
      { title: 'Edit the component', icon: 'pencil', disabled: readOnly, run: run(() => edit(studio, one.name)) },
      { title: 'Rename', icon: 'text-cursor-input', disabled: readOnly, run: run(() => rename(studio, one.name)) },
      { title: 'Pick its copies', icon: 'square-mouse-pointer', run: run(() => pickCopies(studio, one.name)) },
      null,
      { title: 'Delete the component', icon: 'trash', danger: true, disabled: readOnly, run: run(() => studio.act(`Delete the component ${one.name}`, (draft) => dropComponent(draft, one.name))) },
    ])
  }

  picture(one) {
    const { board } = this.studio
    const name = one.path.split('/').at(-1)
    const thing = pictureOf(this.studio, one.path)
    return html`<button type="button" class="fd-card" aria-label=${name} data-tip=${name} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.pictureMenu(event, one, thing))}><img src=${board.address(one.path)} alt="" draggable="false" /></button>`
  }

  pictureMenu(event, one, thing) {
    const { studio } = this
    const { board, bridge, readOnly } = studio
    bridge.menu(event, [
      { title: 'Put it on the page', icon: 'plus', disabled: readOnly, run: () => this.put(thing) },
      ...studio.elsewhere.entries(one.path),
      null,
      { title: isUsed(board, one.path) ? 'Delete, though the board shows it' : 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: () => studio.attempt(() => studio.act(`Delete ${thing.title}`, (draft) => draft.gone.push(one.path))) },
    ])
  }

  icon(name) {
    const drawing = this.library.get(name)[1]
    const thing = { title: `the icon ${name}`, html: iconOf(name, drawing) }
    return html`<button type="button" aria-label=${name} data-tip=${name} ?disabled=${this.studio.readOnly} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)}><svg viewBox="0 0 24 24" .innerHTML=${drawing}></svg></button>`
  }

  // take follows a press on a thing: a drag brings it to the canvas, a click puts it where the next goes.
  take(event, thing) {
    if (event.button !== 0 || this.studio.readOnly) return
    bring(this.studio.canvas, event, thing, () => this.put(thing))
  }

  put(thing) {
    const { studio } = this
    return studio.attempt(async () => {
      await (thing.late ? thing.late() : add(studio, thing))
      if (studio.picked[0]) studio.canvas.show(studio.picked[0])
    })
  }
}
