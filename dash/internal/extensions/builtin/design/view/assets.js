// assets.js: what can be put on a page: the board's components, drawn as they look; parts that most screens
// are made of; the board's pictures and typefaces; and icons. A click puts one where the next thing goes, a
// drag where it is let go.
import { html, nothing, render, repeat } from '../~kit/html.js'
import { slug } from '../doc/board.js'
import { componentsOf, copiesOf, dropComponent, fits, markupOf } from '../doc/components.js'
import { isUsed, setAttribute } from '../doc/edit.js'
import { linkSheet, SHEET } from '../doc/links.js'
import { add, command, extensionOf } from './commands.js'
import { edit, pickCopies } from './copies.js'
import { askFiles, keepFiles } from './files.js'
import { bringFonts, fontRows, FONTS } from './fonts.js'
import { bring } from './gestures.js'
import { findIcons, iconHtml, icons } from '../~kit/lucide.js'
import { partsOf } from './parts.js'
import './preview.js'

const PICTURE = /\.(png|jpe?g|webp|gif|svg|avif)$/i
const MOST = 240 // icons shown at once

export class Assets {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.find = ''
    this.library = null
  }

  draw() {
    const { studio } = this
    if (!this.library) {
      icons().then(
        (all) => {
          this.library = all
          if (studio.tab === 'assets') studio.draw()
        },
        (error) => studio.fail(error),
      )
    }
    const { board, scheme, readOnly } = studio
    const says = (...words) => !this.find || words.some((word) => word.toLowerCase().includes(this.find.toLowerCase()))
    const components = componentsOf(board).filter((one) => says(one.name))
    const parts = partsOf(studio.tokens).filter((part) => says(part.title))
    const pictures = board.assets.filter(({ path }) => PICTURE.test(path) && !path.startsWith('.') && says(path))
    const fonts = fontRows(studio, says)
    const drawings = this.library ? findIcons(this.library, this.find) : []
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
          ${fonts || !this.find
            ? part(
                'Fonts',
                fonts ?? html`<p class="fd-caption">Drop font files on the canvas, or add them here: every page can then use them.</p>`,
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
          ${this.library && this.find && !components.length && !parts.length && !pictures.length && !fonts && !drawings.length ? html`<fd-empty heading="Nothing is called that" description="Draw it on the canvas, or ask the Designer for it."></fd-empty>` : nothing}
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
      <design-view .what=${{ board, file: one.file, width: 390, height: 600, scheme, key: one.node.key }}></design-view>
      <span class="fd-caption"><b>${one.name}</b>${n ? html`<small>${n}</small>` : nothing}</span>
    </button>`
  }

  menu(event, one, thing) {
    const { studio } = this
    const { readOnly, bridge } = studio
    const run = (work) => () => studio.attempt(work)
    bridge.menu(event, [
      { title: 'Put one on the page', icon: 'plus', disabled: readOnly, run: () => this.put(thing) },
      { title: 'Edit the component', icon: 'pencil', disabled: readOnly, run: run(() => edit(studio, one.name)) },
      { title: 'Pick its copies', icon: 'square-mouse-pointer', run: run(() => pickCopies(studio, one.name)) },
      null,
      { title: 'Delete the component', icon: 'trash', danger: true, disabled: readOnly, run: run(() => studio.act(`Delete the component ${one.name}`, (draft) => dropComponent(draft, one.name))) },
    ])
  }

  picture(one) {
    const { board } = this.studio
    const name = one.path.split('/').at(-1)
    const thing = { title: name, html: pictureHtml(one.path), fill: fillHtml(one.path) }
    return html`<button type="button" class="fd-card" aria-label=${name} data-tip=${name} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.pictureMenu(event, one, thing))}><img class="fd-checker" src=${board.address(one.path)} alt="" draggable="false" /></button>`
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
    const thing = { title: `the icon ${name}`, html: iconHtml(drawing) }
    return html`<button type="button" aria-label=${name} data-tip=${name} ?disabled=${this.studio.readOnly} @pointerdown=${(event) => this.take(event, thing)} @click=${(event) => event.detail === 0 && this.put(thing)}><svg viewBox="0 0 24 24" .innerHTML=${drawing}></svg></button>`
  }

  // take follows a press on a thing: a drag brings it to the canvas, a click puts it where the next goes.
  take(event, thing) {
    if (event.button !== 0 || this.studio.readOnly) return
    bring(this.studio.canvas, event, thing, () => this.put(thing))
  }

  put(thing) {
    const { studio } = this
    return studio.attempt(() => {
      add(studio, thing)
      studio.canvas.show(studio.picked[0])
    })
  }
}

// addressFrom is how a page of the board, one folder down, says where a picture is.
const addressFrom = (path) => `../${path.split('/').map(encodeURIComponent).join('/')}`
const pictureHtml = (path, { width, height } = {}) => `<img src="${addressFrom(path)}" alt=""${width ? ` width="${width}" height="${height}"` : ''} style="max-width: 100%; max-height: 100%${width ? '; height: auto' : ''}; object-fit: cover" />`
// fillHtml is one that fills the box it is let go in.
const fillHtml = (path) => `<img src="${addressFrom(path)}" alt="" style="display: block; width: 100%; height: 100%; object-fit: cover" />`

// keepPictures writes pictures into the board's folder and answers their paths.
const keepPictures = (studio, files) =>
  keepFiles(studio, files, (file) => {
    const ending = extensionOf(file) ?? /\.(\w+)$/.exec(file.name)?.[1].toLowerCase()
    return ending && `${slug(file.name.replace(/\.\w+$/, '')) || 'picture'}.${ending}`
  })

const adding = (paths) => (paths.length === 1 ? `Add ${paths[0].split('/').at(-1)}` : `Add ${paths.length} pictures`)

// bringPictures keeps picture files among the board's assets, on no page yet.
export async function bringPictures(studio, files) {
  const paths = await keepPictures(studio, files)
  if (paths.length) studio.act(adding(paths), (draft) => draft.assets.push(...paths))
}

// sizeOf is how large a picture of the board is, in CSS pixels; nothing when it does not say.
async function sizeOf(board, path) {
  const image = new Image()
  image.src = board.address(path)
  try {
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  } catch {
    return {}
  }
}

// placePictures keeps picture files and puts them on a page: at the pointer, or where the next thing goes.
export async function placePictures(studio, files, event = null) {
  const { board } = studio
  // Where the pointer was: the page may have moved on by the time they are written.
  const at = event && { clientX: event.clientX, clientY: event.clientY }
  const paths = await keepPictures(studio, files)
  const html = []
  for (const path of paths) html.push(pictureHtml(path, await sizeOf(board, path)))
  if (!html.length) return undefined
  const title = adding(paths)
  const fill = paths.length === 1 ? fillHtml(paths[0]) : null
  return add(studio, { title, html: html.join('\n'), fill, dress: (draft) => draft.assets.push(...paths) }, { title, event: at })
}

// swapPicture has a picture on a page show another file.
export function swapPicture(studio, one) {
  askFiles('image/*', (files) => studio.attempt(async () => {
    const [path] = await keepPictures(studio, files)
    if (path) studio.act(`Change ${studio.called(one)}`, (draft) => {
      draft.assets.push(path)
      setAttribute(draft, one.file, one.key, 'src', addressFrom(path))
    })
  }), { multiple: false })
}
