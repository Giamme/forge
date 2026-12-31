// assets.js: what can be put on a page: the board's components, drawn as they look; parts that most screens
// are made of; the board's pictures and typefaces; and icons. A click puts one where the next thing goes, a
// drag where it is let go.
import { html, nothing, render, repeat } from '../~kit/html.js'
import { isShared } from '../doc/board.js'
import { componentsOf, copiesOf, dropComponent, fits, markupOf } from '../doc/components.js'
import { contractOf } from '../doc/contract.js'
import { insertHtml, isUsed } from '../doc/edit.js'
import { homeOf } from '../doc/home.js'
import { linkSheet } from '../doc/links.js'
import { add } from './adding.js'
import { command } from './commands.js'
import { create, duplicate, edit, merging, pickCopies, rename, systemEntry } from './copies.js'
import { askFiles } from './files.js'
import { bringFonts, fontRows, FONTS } from './fonts.js'
import { bring } from './gestures.js'
import { seen } from './ground.js'
import { iconOf } from '../doc/icons.js'
import { findIcons, icons } from '../~kit/lucide.js'
import { partsOf, thingOf } from './parts.js'
import { Library } from './library.js'
import { bringPictures, pictureOf } from './pictures.js'
import { among, drawn, looks, stop } from './tiles.js'

const PICTURE = /\.(png|jpe?g|webp|gif|svg|avif)$/i
const isDot = (path) => /(^|\/)\.(?!\.\/)/.test(path) // a file or a folder that the app lists nowhere
const MOST = 240 // icons shown at once
const AGAIN = 10_000 // ms after which icons that did not load are asked for again

// copyOf is a copy of a component as a thing to put on a page (gestures.js).
export const copyOf = (board, one) => ({
  title: one.name,
  html: markupOf(one),
  unpack: (draft, file, parent, index) => insertHtml(draft, file, parent, index, markupOf(one, file, draft)),
  dress: (draft, file) => linkSheet(draft, file, homeOf(one.file)),
  fits: (file) => fits(board, one.name, file),
})

export class Assets {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.find = ''
    this.library = null // the icons, once they are read
    this.asks = false // whether they are being read
    this.theirs = new Library(studio) // the project's own pictures and typefaces
    el.addEventListener('keydown', among)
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
    const { board, readOnly } = studio
    const says = (...words) => !this.find || words.some((word) => word.toLowerCase().includes(this.find.toLowerCase()))
    const all = componentsOf(board).filter((one) => says(one.name))
    const [components, shared] = [all.filter((one) => !one.system), all.filter((one) => one.system)]
    const parts = partsOf(studio.tokens).filter((part) => says(part.title))
    const pictures = board.assets.filter(({ path }) => PICTURE.test(path) && !isDot(path) && says(path))
    const fonts = fontRows(studio, says)
    const drawings = this.library ? findIcons(this.library, this.find) : []
    const theirs = this.theirs.pictures(says, { take: (event, thing) => this.take(event, thing), put: (thing) => this.put(thing) })
    const faces = this.theirs.fonts(says)
    const part = (title, body, keys = nothing) => html`<section class="fd-section"><h3>${title}<span class="fd-spacer"></span>${keys}</h3>${body}</section>`
    render(
      html`<div class="find"><fd-search placeholder="Find something to put in" @input=${({ detail }) => ((this.find = detail.value), studio.draw())} @change=${() => this.enter()}></fd-search></div>
        <div class="fd-scroll">
          ${shared.length ? part('Design system', html`<div class="gallery wide">${repeat(shared, (one) => one.name, (one, i) => this.component(one, i))}</div>`) : nothing}
          ${components.length || !this.find
            ? part(
                board.system ? 'This board’s components' : 'Components',
                components.length
                  ? html`<div class="gallery wide">${repeat(components, (one) => one.name, (one, i) => this.component(one, i))}</div>`
                  : html`<p class="fd-caption">Pick something you use more than once and make it a component: its copies follow it when it changes.</p>`,
                html`<button type="button" class="fd-tool" aria-label="New component" data-tip="New component, from nothing" ?disabled=${readOnly} @click=${() => studio.attempt(() => create(studio))}><fd-icon name="plus" size="15"></fd-icon></button><button type="button" class="fd-tool" aria-label="Make a component of what is picked" data-tip="Make a component of what is picked" data-keys="Ctrl Alt K" ?disabled=${!command('component').when(studio)} @click=${() => studio.attempt(() => command('component').run(studio))}><fd-icon name="diamond-plus" size="15"></fd-icon></button>`,
              )
            : nothing}
          ${parts.length
            ? part('Parts', html`<div class="parts">${parts.map((one, i) => html`<button type="button" class="part" data-tile tabindex=${stop(i)} ?disabled=${readOnly} @pointerdown=${(event) => this.take(event, thingOf(board, one))} @click=${(event) => event.detail === 0 && this.put(thingOf(board, one))} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.partMenu(event, one))}><fd-icon name=${one.icon} size="17"></fd-icon><span>${one.title}</span></button>`)}</div>`)
            : nothing}
          ${pictures.length || !this.find
            ? part(
                'Pictures',
                pictures.length
                  ? html`<div class="gallery small">${repeat(pictures, (one) => one.path, (one, i) => this.picture(one, i))}</div>`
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
                html`<div class="icons">${repeat(drawings.slice(0, MOST), (name) => name, (name, i) => this.icon(name, i))}</div>
                  <p class="fd-caption">${this.find ? (drawings.length > MOST ? `${drawings.length - MOST} more fit.` : nothing) : `${this.library.size} in all: find one by what it shows.`}</p>`,
              )
            : nothing}
          ${this.library && this.find && !all.length && !parts.length && !pictures.length && !theirs && !fonts && !faces && !drawings.length ? html`<fd-empty heading="Nothing is called that" description="Draw it on the canvas, or ask the Designer for it."></fd-empty>` : nothing}
        </div>`,
      this.el,
    )
    const first = this.find && !readOnly ? this.el.querySelector('[data-tile]') : null
    for (const tile of this.el.querySelectorAll('[data-first]')) if (tile !== first) tile.removeAttribute('data-first')
    first?.setAttribute('data-first', '')
  }

  // enter puts in the first of what was found, and the keys are those of the canvas again.
  enter() {
    this.studio.now()
    const first = this.el.querySelector('[data-first]')
    if (!first) return
    first.click()
    this.studio.canvas.el.focus({ preventScroll: true })
  }

  component(one, i) {
    const { studio } = this
    const { board } = studio
    const n = copiesOf(board, one.name).length
    const { about, status } = contractOf(board, one.name)
    const isOut = status === 'outdated'
    const thing = copyOf(board, one)
    return html`<button type="button" class="fd-card" data-tile tabindex=${stop(i)} ?data-outdated=${isOut} aria-label=${`${one.name}, ${n} on the board${isOut ? ', outdated' : ''}`} data-tip=${about || nothing} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.menu(event, one, thing))}>
      ${looks(studio, one)}
      <span class="fd-caption"><b>${one.name}</b>${isOut ? html`<small>outdated</small>` : status === 'draft' ? html`<small>draft</small>` : n ? html`<small>${n}</small>` : nothing}</span>
    </button>`
  }

  partMenu(event, one) {
    const { studio } = this
    const disabled = studio.readOnly
    const thing = thingOf(studio.board, one)
    studio.bridge.menu(event, [
      { title: 'Put one on the page', icon: 'plus', disabled, run: () => this.put(thing) },
      ...(one.own ? [{ title: 'Put in a loose one', icon: 'unlink', disabled, run: () => this.put(one) }] : []),
    ])
  }

  menu(event, one, thing) {
    const { studio } = this
    const { readOnly, bridge } = studio
    const run = (work) => () => studio.attempt(work)
    const to = systemEntry(studio, one)
    bridge.menu(event, [
      { title: 'Put one on the page', icon: 'plus', disabled: readOnly, run: () => this.put(thing) },
      { title: 'Edit the component', icon: 'pencil', disabled: readOnly, run: run(() => edit(studio, one.name)) },
      { title: 'Rename', icon: 'text-cursor-input', disabled: readOnly, run: run(() => rename(studio, one.name)) },
      { title: 'Duplicate', icon: 'copy', disabled: readOnly, run: run(() => duplicate(studio, one.name)) },
      { title: 'Pick its copies', icon: 'square-mouse-pointer', run: run(() => pickCopies(studio, one.name)) },
      merging(studio, one.name),
      ...(to ? [null, to] : []),
      null,
      { title: one.system ? 'Delete it for every board' : 'Delete the component', icon: 'trash', danger: true, disabled: readOnly, run: run(() => studio.act(`Delete the component ${one.name}`, (draft) => dropComponent(draft, one.name))) },
    ])
  }

  picture(one, i) {
    const { board } = this.studio
    const name = one.path.split('/').at(-1)
    const thing = pictureOf(this.studio, one.path)
    return html`<button type="button" class="fd-card" data-tile tabindex=${stop(i)} aria-label=${name} data-tip=${name} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.pictureMenu(event, one, thing))}><img src=${board.address(one.path)} crossorigin="anonymous" alt="" draggable="false" @load=${seen} /></button>`
  }

  pictureMenu(event, one, thing) {
    const { studio } = this
    const { board, bridge, readOnly } = studio
    bridge.menu(event, [
      { title: 'Put it on the page', icon: 'plus', disabled: readOnly, run: () => this.put(thing) },
      ...studio.elsewhere.entries(one.path),
      null,
      { title: isShared(one.path) ? 'Delete it for every board' : isUsed(board, one.path) ? 'Delete, though the board shows it' : 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: () => studio.attempt(() => studio.act(`Delete ${thing.title}`, (draft) => draft.gone.push(one.path))) },
    ])
  }

  icon(name, i) {
    const drawing = this.library.get(name)[1]
    const thing = { title: `the icon ${name}`, html: iconOf(name, drawing) }
    return html`<button type="button" data-tile tabindex=${stop(i)} aria-label=${name} data-tip=${name} ?disabled=${this.studio.readOnly} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)}>${drawn(drawing)}</button>`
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
