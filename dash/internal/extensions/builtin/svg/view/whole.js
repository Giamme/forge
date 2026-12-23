// whole.js: the open drawing as a file: how large it is, what stands around it, its colours, what is wrong with it, what
// it carries for nothing, and what it can become.
import { html, nothing, typing } from '../~kit/html.js'
import { titleOf, setTitle } from '../doc/check.js'
import { colorsOf, recolor } from '../doc/colors.js'
import { boxOfAll, move, rescale, setView } from '../doc/edit.js'
import { folderOf, nameOf } from '../doc/library.js'
import { drawnKids, isShape, viewOf } from '../doc/measure.js'
import { plain } from '../geo/number.js'
import { colorList } from './colors.js'
import { copyFor } from './files.js'
import { Later } from './later.js'
import { tidied } from './tidied.js'
import { bytes } from './words.js'

const LAMPS = { fail: 'red', warn: 'amber', info: 'hollow-route' }
const SIZES = [16, 20, 24, 32, 48, 64, 96, 128, 256, 512]
const WORTH = { least: 100, share: 0.05 } // characters that a tidy-up takes out from which it is offered: either is enough
const SHOWS = ['grid', 'keylines', 'snaps', 'checker', 'ground']

export class Whole {
  constructor(inspector) {
    const { studio } = inspector
    this.inspector = inspector
    this.studio = studio
    this.found = new Later((drawing, { path }) => studio.aside.look(drawing.text, nameOf(path), { only: true }), () => studio.draw(), 150)
    this.smaller = new Later((drawing) => tidied(studio.aside, drawing), () => studio.draw(), 700)
  }

  draw() {
    const { studio, inspector } = this
    const { doc, readOnly } = studio
    const { drawing } = doc
    const entry = studio.library.entry(doc.path)
    if (!drawing.root) return nothing
    const bare = !drawnKids(drawing.root).length // nothing is drawn yet: there is nothing to look at, and nothing wrong
    return html`<div class="fd-pane-head">
        <input class="title" aria-label="Its name" title=${doc.path} ?readonly=${readOnly} .value=${typing(nameOf(doc.path), doc.path)} @change=${({ target }) => studio.attempt(() => inspector.on.rename(target.value.trim()))} />
        <button type="button" class="fd-tool" aria-label="More" data-tip="More" aria-haspopup="menu" @click=${(event) => inspector.on.more(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${bare ? nothing : this.reals(drawing)}
        ${this.size(doc.shown)}
        ${inspector.part('On the canvas', () => html`<div class="fd-tools wide">${SHOWS.map(inspector.does)}${this.animated(drawing) ? inspector.key('Let it move', 'play', () => ((studio.moves = !studio.moves), studio.draw()), { on: studio.moves }) : nothing}</div>`)}
        ${this.colors(drawing)}
        ${entry && !bare ? this.problems(entry, doc) : nothing}
        ${bare ? nothing : this.tidy(doc)}
        ${this.title(drawing)}
        ${this.facts(drawing)}
      </div>`
  }

  animated = (drawing) => /<(animate|animateTransform|animateMotion|set)[\s>]|@keyframes/.test(drawing.text)

  // reals are the drawing in the sizes it will be seen in, on both grounds.
  reals(drawing) {
    const { size } = viewOf(drawing)
    const sizes = Math.max(size.width, size.height) <= 128 ? [16, 20, 24, 32, 48] : [32, 64, 96]
    return ['light', 'dark'].map((scheme) => html`<div class="reals ground" data-ground=${scheme}>
      ${sizes.map((to) => html`<figure><svg-look style=${`width: ${to}px; height: ${to}px`} .what=${{ text: drawing.text, scheme }}></svg-look><figcaption>${to}</figcaption></figure>`)}
    </div>`)
  }

  // ---- how large it is

  size(drawing) {
    const { inspector, studio } = this
    const view = viewOf(drawing)
    // The middle of what is drawn stays where it is.
    const part = drawnKids(drawing.root).length ? 0.5 : 0
    const to = (side, v) => (draft) => setView(draft, side === 'width' ? { ...view, x: view.x - (v - view.width) * part, width: v } : { ...view, y: view.y - (v - view.height) * part, height: v })
    const field = (side, label, tip) => inspector.number({ label, tip, value: view[side], min: 1, step: 1, title: 'Resize the canvas', write: (draft, v) => to(side, v)(draft) })
    const kids = drawnKids(drawing.root)
    const act = (title, icon, name, work, off = !kids.length) => html`<button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly || off} data-tip=${title} @click=${() => studio.attempt(() => studio.edit(title, work))}><fd-icon name=${icon} size="13"></fd-icon>${name}</button>`
    const drawn = () => boxOfAll(drawing, drawnKids(drawing.root), { ink: true })
    return inspector.part('Canvas', () => html`
      <div class="fd-props">
        ${field('width', 'W', 'How wide the canvas is')}${field('height', 'H', 'How high the canvas is')}
      </div>
      <div class="acts">
        <button type="button" class="fd-key" data-size="small" aria-haspopup="menu" ?disabled=${studio.readOnly} data-tip="Make all of it larger or smaller, lines and all" @click=${(event) => this.scale(event.currentTarget, view)}><fd-icon name="scaling" size="13"></fd-icon>Scale to</button>
        ${act('Cut the canvas to what is drawn', 'crop', 'Cut', (draft) => {
          const box = drawn()
          if (box) setView(draft, { x: box.x, y: box.y, width: Math.max(box.width, 1e-3), height: Math.max(box.height, 1e-3) })
        })}
        ${act('Make what is drawn as large as the canvas', 'expand', 'Fill', (draft) => rescale(draft, { width: view.width, height: view.height }, { tight: true }))}
        ${act('Put what is drawn in the middle', 'crosshair', 'Centre', (draft) => {
          const box = drawn()
          if (box) move(draft, kids.map((kid) => kid.key), view.x + (view.width - box.width) / 2 - box.x, view.y + (view.height - box.height) / 2 - box.y)
        })}
      </div>`)
  }

  scale(at, view) {
    const { studio } = this
    const long = Math.max(view.width, view.height)
    studio.bridge.menu(at, SIZES.map((size) => ({
      title: `${size} × ${size}`,
      checked: long === size && view.width === view.height,
      run: () => studio.attempt(() => studio.edit(`Scale to ${size}`, (draft) => rescale(draft, { width: size, height: size }))),
    })))
  }

  // ---- its colours

  colors(drawing) {
    const { studio, inspector } = this
    const list = colorsOf(drawing).map((color) => ({ ...color, note: `${color.count}×` }))
    if (!list.length) return nothing
    const write = (color, to, moving) => studio.attempt(() => studio.edit(`Change ${color.value}`, (draft) => {
      const now = colorsOf(draft.drawing).find((one) => one.key === color.key)
      if (now) draft.do((change) => recolor(change, now, to))
    }, { live: moving }))
    const plainly = list.length === 1 && list[0].key !== 'currentcolor' && !studio.readOnly
    return inspector.part(list.length === 1 ? 'Colour' : 'Colours', () => colorList(list, { readOnly: studio.readOnly, write, most: this.all ? 200 : 8, more: () => ((this.all = true), studio.draw()) }), {
      keys: plainly ? html`<button type="button" class="more" data-tip="It is then black on light, white on dark, and as the words beside it" @click=${() => write(list[0], 'currentColor')}>Take that of the text</button>` : nothing,
    })
  }

  // ---- what is wrong with it, and what is in it for nothing

  problems(entry, doc) {
    const { studio, inspector } = this
    const found = this.found.of(doc)
    if (!found) return inspector.part('Checks', () => html`<p class="fd-caption">Looking it over</p>`)
    const list = studio.library.problems(entry, found.value)
    if (!list.length) return inspector.part('Checks', () => html`<p class="fine"><fd-lamp state="green"></fd-lamp>Nothing wrong with it</p>`)
    const mend = (one) => studio.attempt(() => studio.edit(one.title, (draft) => studio.acts.mended(draft, one.id, { name: entry.name, set: studio.library.set(entry.folder) })))
    const keys = [...found.drawing.elements.keys()]
    const seen = (one) => one.nodes.map((place) => keys[place]).filter((key) => studio.canvas.scene.el(key))
    return inspector.part('Checks', () => html`<ul class="problems">${list.map((one) => html`<li>
      <fd-lamp state=${LAMPS[one.lamp]}></fd-lamp>
      <div><p>${one.say}</p><div class="acts">
        ${one.title && !studio.readOnly ? html`<button type="button" class="fd-key" data-size="small" @click=${() => mend(one)}>${one.title}</button>` : nothing}
        ${one.ground && !studio.readOnly ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => copyFor(studio, entry, one.ground))}>Make one for it</button>` : nothing}
        ${seen(one).length ? html`<button type="button" class="more" @click=${() => studio.pick(seen(one))}>Show</button>` : one.at !== undefined ? html`<button type="button" class="more" @click=${() => studio.openCode({ from: one.at, to: one.at })}>Show</button>` : nothing}
      </div></div>
    </li>`)}</ul>`)
  }

  tidy(doc) {
    const { studio, inspector } = this
    if (doc.drawing.problem) return nothing
    const known = this.smaller.of(doc)
    if (!known) return nothing
    const { did, saved } = known.value
    // A few letters less in a file are nobody's work.
    if (saved <= 0 || (saved < WORTH.least && saved < known.drawing.text.length * WORTH.share)) return nothing
    const tidy = async () => {
      const { drawing } = doc
      const { drawing: next } = known.drawing === drawing ? known.value : await tidied(studio.aside, drawing)
      if (doc.drawing === drawing) await studio.commit(next, 'Tidy up')
    }
    return inspector.part('Tidy up', () => html`<ul class="plain">${did.map((one) => html`<li>${one.title}</li>`)}</ul>
      <button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${() => studio.attempt(tidy)}><fd-icon name="wand-sparkles" size="13"></fd-icon>Tidy it: it looks the same</button>`, {
      keys: html`<small class="n">${Math.max(1, Math.round((saved / known.drawing.text.length) * 100))} % smaller</small>`,
    })
  }

  title(drawing) {
    const { studio, inspector } = this
    return inspector.part('For who cannot see it', () => html`<label class="text"><span>Title</span><input placeholder="What it shows" ?readonly=${studio.readOnly} .value=${typing(titleOf(drawing), studio.doc.path)} @change=${({ target }) => studio.attempt(() => studio.edit('Write its title', (draft) => setTitle(draft, target.value.trim())))} /></label>`)
  }

  facts(drawing) {
    const { doc } = this.studio
    const shapes = [...drawing.elements.values()].filter(isShape).length
    const { size } = viewOf(drawing)
    return html`<section class="fd-section"><dl class="facts">
      <dt>Folder</dt><dd>${folderOf(doc.path) || 'The project’s own'}</dd>
      <dt>File</dt><dd>${bytes(new Blob([drawing.text]).size)}</dd>
      <dt>Shapes</dt><dd>${shapes}</dd>
      <dt>Shown</dt><dd>${plain(size.width)} × ${plain(size.height)}</dd>
    </dl></section>`
  }
}
