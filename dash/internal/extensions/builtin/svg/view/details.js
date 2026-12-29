// details.js: the pane at the right of the gallery: the drawing that is marked, on light and on dark and as large as it
// will be used, with what it says of itself, what is wrong with it and what it can become; many marked as one set; or,
// with nothing marked, the folder.
import { createRef, html, keyed, live, nothing, ref, render, typing } from '../~kit/html.js'
import { colorsOf } from '../doc/colors.js'
import { sprite } from '../doc/export.js'
import { Drawing } from '../doc/drawing.js'
import { folderOf, nameOf } from '../doc/library.js'
import { isShape, viewOf } from '../doc/measure.js'
import { colorList } from './colors.js'
import { add, copyFor, drop, keep, openTake, tidyAll } from './files.js'
import { chooser } from './bring.js'
import { BY, WAYS } from './gallery.js'
import { betterFor } from './ground.js'
import { both, grave, inSizes, some } from './looks.js'
import { exportMenu, homeMenu } from './menu.js'
import { YOU } from './studio.js'
import { tidied } from './tidied.js'
import { bytes, sizeWords } from './words.js'

const SPARE = { least: 100, share: 0.05 } // characters of a file that a tidy-up is worth it for
const WORDS = { size: 'Size', lines: 'Lines', ends: 'Line ends', corners: 'Corners', paint: 'Colour', butt: 'flat', miter: 'sharp', bevel: 'cut', currentcolor: 'that of the text', none: 'none' }

export class Details {
  // on: {more(at, entries), trace(entry), work(take), again(take, words), taken(files)}
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
    this.smaller = new WeakMap() // a drawing -> what a tidy-up of it comes to: {saved, did}, null until it is known
    this.all = false // whether every colour shows
    this.wishes = new Map() // the id of a result -> what a person wrote that should be different and did not say yet
  }

  draw() {
    const { studio } = this
    if (!studio.loaded || studio.place !== 'gallery') return render(nothing, this.el)
    const { shelf, marked, takes, library, entries } = studio
    if (shelf.kind === 'takes') {
      const mine = takes.list.filter((take) => marked.has(take.id))
      return render(mine.length === 1 ? this.take(mine[0]) : mine.length ? this.someTakes(mine) : this.said('Results', 'What was drawn and is no file yet. Press one to see it, or press it twice to work on it.'), this.el)
    }
    if (shelf.kind === 'pictures') {
      const mine = library.pictures.filter((entry) => marked.has(entry.path))
      return render(mine.length === 1 ? this.picture(mine[0]) : mine.length ? this.somePictures(mine) : this.said('Pictures', 'The project’s own pictures. Press one twice to draw it again as an SVG: it stays sharp at any size then, and is often smaller.'), this.el)
    }
    return render(entries.length === 1 ? this.one(entries[0]) : entries.length ? this.some(entries) : this.folder(), this.el)
  }

  said = (title, words) => html`<div class="fd-pane-head"><h2>${title}</h2></div><div class="fd-scroll"><p class="fd-caption about">${words}</p></div>`

  // ---- one drawing

  one(entry) {
    const { studio } = this
    const { library, readOnly } = studio
    const { drawing } = library.one(entry)
    if (!drawing) library.drawing(entry).then(() => studio.draw(), () => {})
    const facts = library.known(entry)
    return html`<div class="fd-pane-head">
        <input class="title" aria-label="Its name" title=${entry.path} ?readonly=${readOnly} .value=${typing(entry.name, entry.path)} @change=${(event) => this.rename(entry, event.target)} />
        <button type="button" class="fd-tool" aria-label="More" data-tip="More" aria-haspopup="menu" @click=${(event) => this.on.more(event.currentTarget, [entry])}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${both((scheme) => ({ library, entry, scheme }))}
        ${drawing?.root && !drawing.problem ? inSizes(drawing, facts?.better ?? studio.ground) : nothing}
        <div class="keys">
          <button type="button" class="fd-key" data-variant="primary" @click=${() => studio.attempt(() => studio.open(entry.path))}><fd-icon name="square-pen" size="14"></fd-icon>${readOnly ? 'Open' : 'Edit'}</button>
          <button type="button" class="fd-key" aria-haspopup="menu" ?disabled=${!drawing?.root || !!drawing.problem} @click=${(event) => studio.bridge.menu(event.currentTarget, exportMenu(studio, drawing, entry.path))}><fd-icon name="copy" size="14"></fd-icon>Copy as<fd-icon name="chevron-down" size="12"></fd-icon></button>
        </div>
        ${drawing ? html`${this.facts(entry, drawing)}${this.colors([entry])}${facts ? this.problems(entry, library.problems(entry, facts)) : nothing}${this.tidy(entry, drawing)}` : nothing}
      </div>`
  }

  facts(entry, drawing) {
    const view = drawing.root ? viewOf(drawing) : null
    const shapes = [...drawing.elements.values()].filter(isShape).length
    const rows = [
      ['Folder', html`<button type="button" class="more" @click=${() => ((this.studio.shelf = { kind: 'folder', path: entry.folder }), (this.studio.reveal = entry.path), this.studio.draw())}>${entry.folder || 'The project’s own'}</button>`],
      ...(view ? [['Size', `${sizeWords(view)}${view.sized && (view.size.width !== view.width || view.size.height !== view.height) ? `, shown ${sizeWords(view.size)}` : ''}`]] : []),
      ['File', bytes(entry.size)],
      ...(view ? [['Shapes', shapes]] : []),
    ]
    return html`<section class="fd-section"><dl class="facts">${rows.map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl></section>`
  }

  // colors are those of some drawings, each to be changed in them all at once.
  colors(entries) {
    const { studio } = this
    const { library, readOnly } = studio
    const all = new Map()
    for (const entry of entries) {
      const { drawing } = library.one(entry)
      for (const { key, value, count } of drawing ? colorsOf(drawing) : []) {
        const one = all.get(key) ?? { key, value, count: 0, paths: [] }
        one.count += count
        one.paths.push(entry.path)
        all.set(key, one)
      }
    }
    const list = [...all.values()].sort((a, b) => b.paths.length - a.paths.length || b.count - a.count)
    if (!list.length) return nothing
    const plainly = list.length === 1 && list[0].key !== 'currentcolor'
    const write = (color, to, moving) => !moving && studio.attempt(() => studio.act((at) => studio.acts.recolorAll(at, color.paths, color.key, to, YOU)))
    for (const color of list) color.note = entries.length === 1 ? `${color.count}×` : color.paths.length === entries.length ? 'all' : `${color.paths.length}`
    return html`<section class="fd-section">
      <h3>${list.length === 1 ? 'Colour' : 'Colours'}<span class="fd-spacer"></span>${plainly && !readOnly ? html`<button type="button" class="more" data-tip="It is then black on light, white on dark, and as the words beside it" @click=${() => write(list[0], 'currentColor')}>Take that of the text</button>` : nothing}</h3>
      ${colorList(list, { readOnly, write, most: this.all ? 200 : 8, more: () => ((this.all = true), studio.draw()) })}
    </section>`
  }

  problems(entry, problems) {
    const { studio } = this
    if (!problems.length) return html`<section class="fd-section"><h3>Checks</h3><p class="fine"><fd-lamp state="green" decorative></fd-lamp>Nothing wrong with it</p></section>`
    const { readOnly } = studio
    const set = studio.library.set(entry.folder)
    const mend = (id) => studio.attempt(() => studio.act((at) => studio.acts.mend(at, [entry.path], id, YOU, { set })))
    const many = problems.filter((one) => one.title && one.lamp !== 'info')
    return html`<section class="fd-section">
      <h3>Checks<span class="fd-spacer"></span>${many.length > 1 && !readOnly ? html`<button type="button" class="more" @click=${() => mend(null)}>Mend all</button>` : nothing}</h3>
      <ul class="problems">${problems.map((one) => html`<li>${grave(one)}<div><p>${one.say}</p>${one.title && !readOnly ? html`<button type="button" class="fd-key" data-size="small" @click=${() => mend(one.id)}>${one.title}</button>` : nothing}${one.ground && !readOnly ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => copyFor(studio, entry, one.ground))}>Make one for it</button>` : nothing}</div></li>`)}</ul>
    </section>`
  }

  // tidy offers a smaller file that looks the same, once one is made and was looked at.
  tidy(entry, drawing) {
    const { studio, smaller } = this
    if (drawing.problem || !drawing.root) return nothing
    if (!smaller.has(drawing)) {
      smaller.set(drawing, null)
      tidied(studio.aside, drawing).then(
        ({ saved, did }) => (smaller.set(drawing, { saved, did }), studio.draw()),
        () => (smaller.set(drawing, { saved: 0, did: [] }), studio.draw()),
      )
    }
    const done = smaller.get(drawing)
    if (!done) return html`<section class="fd-section"><h3>Tidy up</h3><p class="fd-caption">Looking for what the file can do without</p></section>`
    if (done.saved <= 0) return html`<section class="fd-section"><h3>Tidy up</h3><p class="fine"><fd-lamp state="green" decorative></fd-lamp>Nothing to tidy up</p></section>`
    const share = Math.round((done.saved / drawing.text.length) * 100)
    return html`<section class="fd-section">
      <h3>Tidy up<span class="fd-spacer"></span><small class="n">${share} % smaller</small></h3>
      <ul class="plain">${done.did.map((one) => html`<li>${one.title}</li>`)}</ul>
      <button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => tidyAll(studio, [entry]))}><fd-icon name="wand-sparkles" size="13"></fd-icon>Tidy it: it looks the same</button>
    </section>`
  }

  // ---- many

  some(entries) {
    const { studio } = this
    const { library, readOnly } = studio
    for (const entry of entries.slice(0, 400)) if (!library.one(entry).drawing) library.drawing(entry).then(studio.drawSoon, () => {})
    const total = entries.reduce((sum, entry) => sum + entry.size, 0)
    const folders = new Set(entries.map((entry) => entry.folder))
    const broken = entries.filter((entry) => library.known(entry)?.problems.some((one) => one.lamp !== 'info' && one.title))
    return html`<div class="fd-pane-head"><h2>${entries.length} drawings</h2>
        <button type="button" class="fd-tool" aria-label="More" data-tip="More" aria-haspopup="menu" @click=${(event) => this.on.more(event.currentTarget, entries)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${some(entries, studio.ground, (entry) => ({ library, entry, scheme: studio.ground }))}
        <div class="keys">
          <button type="button" class="fd-key" ?disabled=${readOnly} @click=${() => studio.attempt(() => tidyAll(studio, entries))}><fd-icon name="wand-sparkles" size="14"></fd-icon>Tidy them</button>
          <button type="button" class="fd-key" aria-haspopup="menu" @click=${(event) => this.together(event.currentTarget, entries)}><fd-icon name="layers" size="14"></fd-icon>As one file<fd-icon name="chevron-down" size="12"></fd-icon></button>
        </div>
        <section class="fd-section"><dl class="facts"><dt>Together</dt><dd>${bytes(total)}</dd><dt>Folders</dt><dd>${folders.size === 1 ? [...folders][0] || 'The project’s own' : folders.size}</dd></dl></section>
        ${this.colors(entries.slice(0, 400))}
        ${broken.length && !readOnly
          ? html`<section class="fd-section"><h3>Checks</h3><ul class="problems"><li><fd-lamp state="hollow-amber" decorative></fd-lamp><div><p>${broken.length === 1 ? 'One of them has' : `${broken.length} of them have`} something wrong that can be mended.</p><button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => studio.act((at) => studio.acts.mend(at, broken.map((entry) => entry.path), null, YOU)))}>Mend them</button></div></li></ul></section>`
          : nothing}
      </div>`
  }

  together(at, entries) {
    const { studio } = this
    const make = async () => {
      const files = await Promise.all(entries.map(async (entry) => ({ path: entry.path, drawing: await studio.library.drawing(entry) })))
      return sprite(files.filter(({ drawing }) => drawing.root && !drawing.problem))
    }
    studio.bridge.menu(at, [
      { title: 'Copy one sprite of them', icon: 'copy', run: () => studio.attempt(async () => (await studio.bridge.ui.copy({ text: await make() }), studio.say('Copied', `Draw one with <use href="#${nameOf(entries[0].path)}"/>`))) },
      { title: 'Save a sprite in this folder', icon: 'save', disabled: studio.readOnly, run: () => studio.attempt(async () => add(studio, [{ name: 'sprite', text: await make() }], { folder: folderOf(entries[0].path), title: 'Make a sprite' })) },
    ])
  }

  // ---- the folder, or all of them

  folder() {
    const { studio } = this
    const { library, shelf } = studio
    const entries = shelf.kind === 'folder' ? library.entries.filter((entry) => entry.folder === shelf.path) : library.entries
    const set = shelf.kind === 'folder' ? library.set(shelf.path) : null
    const facts = entries.map((entry) => ({ entry, facts: library.known(entry) })).filter((one) => one.facts)
    const wrong = new Map()
    for (const { entry, facts: { problems } } of facts) {
      for (const { id, lamp, say, title } of problems) {
        if (lamp === 'info') continue
        const one = wrong.get(id) ?? { id, lamp, say, title, paths: [] }
        one.paths.push(entry.path)
        wrong.set(id, one)
      }
    }
    const list = [...wrong.values()].sort((a, b) => (a.lamp === b.lamp ? b.paths.length - a.paths.length : a.lamp === 'fail' ? -1 : 1))
    return html`<div class="fd-pane-head"><h2>${shelf.kind === 'folder' ? shelf.path.split('/').at(-1) || 'The project’s own folder' : 'The project’s drawings'}</h2></div>
      <div class="fd-scroll">
        <section class="fd-section"><dl class="facts">
          ${entries.length ? html`<dt>Drawings</dt><dd>${entries.length}</dd><dt>Together</dt><dd>${bytes(entries.reduce((sum, entry) => sum + entry.size, 0))}</dd>` : nothing}
          <dt>New ones</dt><dd><button type="button" class="more" aria-haspopup="menu" @click=${(event) => studio.bridge.menu(event.currentTarget, homeMenu(studio))}>go to ${studio.home || 'the project’s own folder'}</button></dd>
        </dl><div class="keys">${chooser(studio, this.on.taken)}</div></section>
        ${set ? this.family(entries, set) : nothing}
        ${entries.length ? html`<section class="fd-section">
          <h3>Checks</h3>
          ${facts.length < entries.length ? html`<fd-progress value=${facts.length / entries.length} label="Looking them over"></fd-progress>` : nothing}
          ${list.length
            ? html`<ul class="problems">${list.map((one) => html`<li>${grave(one)}<div><p>${one.say}</p><button type="button" class="more" @click=${() => studio.mark(one.paths)}>${one.paths.length === 1 ? nameOf(one.paths[0]) : `See the ${one.paths.length}`}</button></div></li>`)}</ul>`
            : facts.length === entries.length ? html`<p class="fine"><fd-lamp state="green" decorative></fd-lamp>Nothing wrong with them</p>` : nothing}
        </section>` : nothing}
        ${this.spare(facts)}
      </div>`
  }

  // spare is what a tidy-up would take out of all of them.
  spare(facts) {
    const { studio } = this
    const some = facts.filter(({ entry, facts: { spare } }) => spare >= SPARE.least && spare >= entry.size * SPARE.share)
    if (!some.length) return nothing
    const entries = some.map(({ entry }) => entry)
    const n = some.reduce((sum, { facts: { spare } }) => sum + spare, 0)
    return html`<section class="fd-section">
      <h3>Tidy up</h3>
      <p class="fd-caption">${some.length === 1 ? 'One of them holds' : `${some.length} of them hold`} ${bytes(n)} for nothing${some.length > 1 ? ', together' : ''}: what editors leave behind, numbers finer than anybody sees. <button type="button" class="more" @click=${() => studio.mark(entries.map((entry) => entry.path))}>See ${some.length === 1 ? 'it' : 'them'}</button></p>
      <button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => tidyAll(studio, entries))}><fd-icon name="wand-sparkles" size="13"></fd-icon>Tidy ${some.length === 1 ? 'it: it looks' : 'them: they look'} the same</button>
    </section>`
  }

  // family is what the drawings of a folder share, and which of them do not.
  family(entries, set) {
    const { studio } = this
    const { library } = studio
    const odd = (name, value) => entries.filter((entry) => {
      const own = library.known(entry)?.traits?.[name]
      return own !== undefined && own !== value
    })
    return html`<section class="fd-section">
      <h3>One set</h3>
      <dl class="facts">${Object.entries(set.shared).map(([name, { value, n }]) => {
        const others = odd(name, value)
        return html`<dt>${WORDS[name]}</dt><dd>${/^#/.test(value) ? html`<i class="dot" style=${`background: ${value}`}></i>` : nothing}${WORDS[value] ?? value}${others.length ? html`<button type="button" class="more" @click=${() => studio.mark(others.map((entry) => entry.path))}>${others.length === 1 ? 'all but one' : `all but ${others.length}`}</button>` : html`<small>all ${n}</small>`}</dd>`
      })}</dl>
    </section>`
  }

  // ---- results and pictures

  take(take) {
    const { studio, on } = this
    const file = studio.fileOf(take)
    const folder = take.folder ?? studio.home
    const { locked } = studio
    const drawing = new Drawing(take.text)
    const { wishes } = this
    const field = createRef()
    // The words go with the press: a second one asks nothing, and what is typed next stays.
    const again = () =>
      studio.attempt(async () => {
        const words = wishes.get(take.id) ?? ''
        if (!words.trim()) return field.value.focus()
        wishes.delete(take.id)
        studio.draw()
        try {
          await on.again(take, words.trim())
        } catch (error) {
          if (!wishes.has(take.id)) wishes.set(take.id, words)
          throw error
        }
        return undefined
      })
    return html`<div class="fd-pane-head">
        <input class="title" aria-label="Its name" ?readonly=${locked || !!file} .value=${typing(take.title, take.id)} @change=${({ target }) => this.call(take, target)} />
        <button type="button" class="fd-tool" aria-label="Throw it away" data-tip="Throw it away" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => drop(studio, [take]))}><fd-icon name="trash" size="16"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${both((scheme) => ({ text: take.text, scheme }))}
        ${drawing.problem ? nothing : inSizes(drawing, betterFor(take) ?? studio.ground)}
        <div class="keys">
          ${file
            ? html`<button type="button" class="fd-key" data-tip="Show it among the drawings" @click=${() => studio.show([take.kept])}><fd-icon name="check" size="14"></fd-icon>In the project</button>`
            : html`<button type="button" class="fd-key" data-variant="primary" data-tip=${`Put it into ${folder || 'the project’s own folder'}`} ?disabled=${locked} @click=${() => studio.attempt(() => keep(studio, [take]))}><fd-icon name="folder-input" size="14"></fd-icon>Add to project</button>`}
          <button type="button" class="fd-key" data-tip=${file ? 'Open it' : 'Put it into the project and open it'} ?disabled=${locked && !file} @click=${() => studio.attempt(() => openTake(studio, take))}><fd-icon name="square-pen" size="14"></fd-icon>Edit it</button>
        </div>
        <section class="fd-section">
          <h3>What should be different?</h3>
          ${keyed(take.id, html`<div class="rows-of"><textarea class="source" rows="2" maxlength="2000" aria-label="What should be different?" placeholder="Rounder, and with a thicker line" ?disabled=${locked} ${ref(field)} .value=${live(wishes.get(take.id) ?? '')} @input=${({ target }) => wishes.set(take.id, target.value)} @keydown=${(event) => event.key === 'Enter' && !event.shiftKey && !event.isComposing && (event.preventDefault(), again())}></textarea></div>`)}
          <div class="acts">
            <button type="button" class="fd-key" data-size="small" data-keys="Enter" data-tip=${studio.running ? 'The Illustrator is still answering' : 'By the Illustrator, in the chat'} ?disabled=${locked || studio.running} @click=${again}><fd-icon name="sparkles" size="13"></fd-icon>Have it drawn again</button>
            ${studio.pictureOf(take) ? html`<button type="button" class="fd-key" data-size="small" data-tip=${take.rest ? 'The small model can go on with it there' : 'Go on with the picture that it was drawn from'} @click=${() => on.work(take)}><fd-icon name="image" size="13"></fd-icon>To its picture</button>` : nothing}
          </div>
        </section>
        <section class="fd-section"><dl class="facts">
          <dt>Drawn by</dt><dd>${BY[take.engine]?.title ?? take.by}${take.why ? html`<small>not done</small>` : nothing}</dd>
          ${take.from ? html`<dt>From</dt><dd title=${take.from}>${take.from.split('/').at(-1)}</dd>` : nothing}
          <dt>${file ? 'File' : 'Would be'}</dt><dd class="path" title=${file?.path ?? studio.library.pathFor(folder, take.title)}>${file?.path ?? studio.library.pathFor(folder, take.title)}</dd>
          <dt>Size</dt><dd>${bytes(take.text.length)}</dd>
        </dl>${take.about ? html`<p class="fd-caption">${take.about}</p>` : nothing}</section>
      </div>`
  }

  // call gives a result the name that its file is going to have.
  call(take, input) {
    const { studio } = this
    const title = input.value.trim()
    if (!title || title === take.title) return studio.draw()
    return studio.attempt(async () => (await studio.takes.set(take.id, { title }), studio.draw()))
  }

  someTakes(list) {
    const { studio } = this
    const open = list.filter((take) => !studio.fileOf(take))
    return html`<div class="fd-pane-head"><h2>${list.length} results</h2></div>
      <div class="fd-scroll">${some(list, studio.ground, (take) => ({ text: take.text, scheme: studio.ground }))}
        <div class="keys">
          ${open.length ? html`<button type="button" class="fd-key" data-variant="primary" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => keep(studio, open))}><fd-icon name="folder-input" size="14"></fd-icon>Add ${open.length}</button>` : nothing}
          <button type="button" class="fd-key" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => drop(studio, list))}><fd-icon name="trash" size="14"></fd-icon>Throw away</button>
        </div></div>`
  }

  picture(entry) {
    return html`<div class="fd-pane-head"><h2 title=${entry.path}>${entry.path.split('/').at(-1)}</h2></div>
      <div class="fd-scroll">
        <div class="pair single"><div class="ground" data-checker data-ground="light"><img src=${`${entry.href}?v=${entry.modified}`} alt="" /></div></div>
        <div class="keys"><button type="button" class="fd-key" data-variant="primary" @click=${() => this.on.trace(entry)}><fd-icon name=${WAYS.picture.icon} size="14"></fd-icon>Draw it as an SVG</button></div>
        <section class="fd-section"><dl class="facts"><dt>Folder</dt><dd>${folderOf(entry.path) || 'The project’s own'}</dd><dt>File</dt><dd>${bytes(entry.size)}</dd></dl></section>
      </div>`
  }

  somePictures(list) {
    const { studio } = this
    return html`<div class="fd-pane-head"><h2>${list.length} pictures</h2></div>
      <div class="fd-scroll">
        <p class="fd-caption about">The tracer draws each of them again at once. What comes of it waits under Results.</p>
        <div class="keys"><button type="button" class="fd-key" data-variant="primary" ?disabled=${studio.readOnly || !!studio.several?.all} @click=${() => studio.attempt(() => studio.several.draw(list))}><fd-icon name=${WAYS.picture.icon} size="14"></fd-icon>Draw them as SVG</button></div>
        <section class="fd-section"><dl class="facts"><dt>Files</dt><dd>${bytes(list.reduce((sum, entry) => sum + entry.size, 0))}</dd></dl></section>
      </div>`
  }

  // ---- its name

  rename(entry, input) {
    const { studio } = this
    const name = input.value.trim()
    if (!name || name === entry.name) return studio.draw()
    return studio.attempt(async () => {
      try {
        await studio.act((at) => studio.acts.rename(at, entry.path, name, YOU), (to) => [to])
      } finally {
        studio.draw()
      }
    })
  }
}
