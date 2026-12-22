// make-icons.js: drawings from the icon set: found by what they are called and what they stand for, in the style of the
// folder that they go to or in one's own, one or many at a time.
import { html, live, nothing } from '../~kit/html.js'
import { findIcons, icons, LICENCE } from '../~kit/lucide.js'
import { Drawing } from '../doc/drawing.js'
import { said } from '../doc/family.js'
import { linesFor, shownAs, styleOf, writtenAs } from '../doc/icon.js'
import { nameOf, spelling } from '../doc/library.js'
import { shows, TEXTS } from './colors.js'
import { add } from './files.js'
import { both, inSizes, some } from './looks.js'
import { exportMenu } from './menu.js'
import { Marks, SIZES, Wall } from './wall.js'
import { Where } from './where.js'

const ENDS = [
  { value: 'round', title: 'Round' },
  { value: 'butt', title: 'Flat' },
  { value: 'square', title: 'Square' },
]
const CORNERS = [
  { value: 'round', title: 'Round' },
  { value: 'miter', title: 'Sharp' },
  { value: 'bevel', title: 'Cut' },
]
const [USUAL, REST] = ['The ones most screens use', 'All the others']

export class FromIcons {
  constructor(studio, { pack }) {
    this.studio = studio
    this.pack = pack
    this.where = new Where(studio)
    this.all = null // name -> [what it is also called, its drawing]
    this.find = ''
    this.own = {} // what a person said of the style; the rest is as the folder's
    this.names = new Map() // an icon -> the name that a person gave it
    this.marks = new Marks(() => studio.draw())
    this.wall = new Wall(document.getElementById('make'), this.marks, {
      items: () => this.items,
      size: () => studio.iconSize,
      look: ({ id }) => this.look(id),
      open: () => this.put(false),
      menu: (at, item) => studio.bridge.menu(at, this.menu(item)),
      groupOf: ({ group }) => group,
      head: (group, n) => html`<div><b>${group}</b><small>${n}</small></div>`,
      empty: () => html`<fd-empty heading=${`No icon is called “${this.find}”`} description="Say what it stands for, or what it shows."></fd-empty>
        <div class="ways"><button type="button" class="fd-key" @click=${() => studio.make('words', this.find)}><fd-icon name="sparkles" size="14"></fd-icon>Have it drawn</button></div>`,
    })
  }

  async begin(find) {
    if (find !== undefined) this.seek(find)
    this.all ??= await icons()
    this.studio.now('all')
    document.querySelector('#make fd-search input')?.focus()
  }

  // ---- what there is

  get items() {
    const { all, find } = this
    if (this.found?.find !== find) {
      const first = findIcons(all, find)
      const rest = find.trim() ? [] : [...all.keys()].filter((name) => !first.includes(name)).sort()
      const group = find.trim() ? () => null : (name) => (first.includes(name) ? USUAL : REST)
      this.found = { find, items: [...first, ...rest].map((id) => ({ id, name: id, group: group(id) })) }
    }
    return this.found.items
  }

  get style() {
    const as = styleOf(this.where.set)
    const style = { ...as, ...this.own }
    // Lines that nobody said how wide they are grow with the icon.
    if (this.own.width && !this.own.lines && this.own.width !== as.width) style.lines = Number(linesFor(style))
    return style
  }

  get marked() {
    return [...this.marks.marked]
  }

  drawingOf = (name) => this.all.get(name)[1]
  textOf = (name) => writtenAs(this.drawingOf(name), this.style, LICENCE)

  set(fields) {
    this.own = { ...this.own, ...fields }
    this.studio.draw()
  }

  seek(words) {
    this.find = words
    this.studio.draw()
    this.wall.top()
  }

  // ---- what becomes of them

  put = (open) =>
    this.studio.attempt(async () => {
      const { studio, marked, where, names } = this
      if (!marked.length) return
      studio.must()
      await add(studio, marked.map((name) => ({ name: names.get(name) ?? name, text: this.textOf(name) })), { folder: where.folder, open, stay: true })
    })

  copy = () =>
    this.studio.attempt(async () => {
      await this.studio.bridge.ui.copy({ text: this.marked.map((name) => this.textOf(name).trim()).join('\n') })
      this.studio.say('Copied')
    })

  menu(item) {
    const { studio, marked } = this
    if (!item) return [{ title: 'All drawings', icon: 'layout-grid', run: () => studio.go('gallery') }]
    const n = marked.length
    return [
      { title: n > 1 ? `Add ${n} to the project` : 'Add to the project', icon: 'folder-input', keys: 'Enter', disabled: studio.locked, run: () => this.put(false) },
      { title: 'Edit it', icon: 'square-pen', disabled: studio.locked || n > 1, run: () => this.put(true) },
      null,
      { title: n > 1 ? 'Copy their SVG' : 'Copy the SVG', icon: 'copy', run: this.copy },
    ]
  }

  // press is a key: whether it did something.
  press(keys) {
    const run = {
      '/': () => document.querySelector('#make fd-search input')?.focus(),
      Escape: () => this.marks.mark([]),
      'Ctrl A': () => this.find.trim() && this.wall.all(),
      'Ctrl Enter': () => !this.studio.locked && this.put(false),
    }[keys]
    run?.()
    return !!run
  }

  // ---- how they look, and where they go

  left() {
    const { studio, where, own, style } = this
    const { set } = where
    const draw = () => studio.draw()
    const say = (name) => ({ detail }) => this.set({ [name]: detail.value })
    return html`<section class="fd-section">
        <h3>How they look<span class="fd-spacer"></span>${Object.keys(own).length ? html`<button type="button" class="more" @click=${() => ((this.own = {}), draw())}>${set ? 'As those there' : 'As at first'}</button>` : nothing}</h3>
        <div class="rows-of">
          <div class="fd-props">
            <fd-number label="Size" tip="How large they are" unit="px" min="8" max="512" digits="0" .value=${live(style.width)} @change=${({ detail }) => this.set({ width: detail.value, height: detail.value })}></fd-number>
            <fd-number label="Lines" tip="How wide their lines are" unit="px" min="0.25" max=${Math.max(1, style.width / 6)} step="0.25" digits="2" .value=${live(style.lines)} @change=${say('lines')} @input=${say('lines')}></fd-number>
          </div>
          <label class="dial"><span>Ends</span><fd-segmented label="How their lines end" .options=${ENDS} .value=${live(style.ends)} @change=${say('ends')}></fd-segmented></label>
          <label class="dial"><span>Corners</span><fd-segmented label="The corners of their lines" .options=${CORNERS} .value=${live(style.corners)} @change=${say('corners')}></fd-segmented></label>
          <fd-color label="Colour" .resolve=${shows} .swatches=${[TEXTS]} .value=${live(style.paint)} @input=${say('paint')} @change=${say('paint')}></fd-color>
        </div>
      </section>
      <section class="fd-section">
        <h3>Where they go</h3>
        <div class="rows-of">${where.folders(draw)}${set === undefined ? nothing : html`<p class="fd-caption">${set ? `They come as those there are: ${said(set)}.` : 'There is no set of icons in it yet that they could be like.'}</p>`}</div>
      </section>`
  }

  // ---- the wall

  middle() {
    const { studio, all, find } = this
    if (!all) return nothing
    const { ground } = studio
    return html`<header class="bar">
        <div class="what"><h1>Icons</h1><small>${this.items.length}${find ? '' : ' · Lucide'}</small></div>
        <fd-search placeholder="Find an icon" .value=${live(find)} @input=${({ detail }) => this.seek(detail.value)} @keydown=${(event) => this.into(event)}></fd-search>
        <button type="button" class="fd-tool" aria-pressed=${ground === 'dark'} aria-label="On a dark ground" data-tip=${ground === 'dark' ? 'On light' : 'On dark'} data-keys="D" @click=${() => studio.turn()}><fd-icon name=${ground === 'dark' ? 'moon' : 'sun'} size="16"></fd-icon></button>
        <fd-slider class="size" label="How large they show" min=${SIZES.least} max=${SIZES.most} step="4" .value=${live(studio.iconSize)} @input=${({ detail }) => detail && this.scale(detail.value)}></fd-slider>
      </header>
      ${this.wall.view({ label: 'Icons', ground, checker: studio.checker })}`
  }

  // drawn is called once the page is: only then the wall knows how wide it is.
  drawn() {
    if (!this.all) return
    this.there = null
    this.wall.lay()
  }

  scale(size) {
    this.wall.hold(() => (this.studio.iconSize = size))
    this.studio.draw()
  }

  // into goes from the words to the first icon that fits them.
  into(event) {
    if (event.key !== 'Enter' && event.key !== 'ArrowDown') return
    const [first] = this.items
    event.preventDefault()
    if (!first) return
    this.wall.el.focus({ preventScroll: true })
    this.marks.reveal = first.id
    this.marks.mark([first.id])
  }

  // has says whether the folder has a drawing of an icon's name already.
  has(name) {
    const { studio, where, names } = this
    if (!this.there) {
      const list = studio.library.namesIn(where.folder)
      this.there = { ...spelling(list), names: new Set(list.map((one) => one.toLowerCase())) }
    }
    return this.there.names.has(this.there.write(names.get(name) ?? name).toLowerCase())
  }

  // becomes is what its file will be called.
  becomes = (name) => nameOf(this.studio.library.pathFor(this.where.folder, this.names.get(name) ?? name))

  look(name) {
    const has = this.has(name)
    return {
      ground: html`<svg-look .what=${{ text: shownAs(this.drawingOf(name), this.style), scheme: this.studio.ground }}></svg-look>${has ? html`<fd-icon class="there" name="check" size="12" data-tip=${`In ${this.where.folder || 'the project’s own folder'}`}></fd-icon>` : nothing}`,
      name,
      label: has ? `${name}, in the folder already` : name,
    }
  }

  // ---- what is marked

  right() {
    const { studio, all, marked, where } = this
    if (!all) return nothing
    const { ground, locked } = studio
    if (!marked.length) return html`<div class="fd-pane-head"><h2>Icons</h2></div><div class="fd-scroll"><p class="fd-caption about">Press one to see it, or press it twice to add it to the project. With Ctrl held you mark several.</p><p class="fd-caption about">They are Lucide’s, free to use, and every file says so.</p></div>`
    const keys = html`<button type="button" class="fd-key" data-variant="primary" data-tip=${`Put ${marked.length > 1 ? 'them' : 'it'} into ${where.folder || 'the project’s own folder'}`} data-keys="Enter" ?disabled=${locked} @click=${() => this.put(false)}><fd-icon name="folder-input" size="14"></fd-icon>${marked.length > 1 ? `Add ${marked.length}` : 'Add to project'}</button>`
    if (marked.length > 1) {
      return html`<div class="fd-pane-head"><h2>${marked.length} icons</h2></div>
        <div class="fd-scroll">
          ${some(marked, ground, (name) => ({ text: shownAs(this.drawingOf(name), this.style), scheme: ground }), 24)}
          <div class="keys">${keys}<button type="button" class="fd-key" @click=${this.copy}><fd-icon name="copy" size="14"></fd-icon>Copy them</button></div>
        </div>`
    }
    const [name] = marked
    const [also] = all.get(name)
    const called = this.names.get(name) ?? name
    const drawing = new Drawing(this.textOf(name))
    return html`<div class="fd-pane-head"><input class="title" aria-label="Its name" ?readonly=${locked} .value=${live(called)} @keydown=${(event) => this.key(event, called)} @change=${({ target }) => (this.names.set(name, target.value.trim() || name), studio.draw())} /></div>
      <div class="fd-scroll">
        ${both((scheme) => ({ text: drawing.text, scheme }))}
        ${inSizes(drawing, ground)}
        <div class="keys">
          ${keys}
          <button type="button" class="fd-key" data-tip="Put it into the project and open it" ?disabled=${locked} @click=${() => this.put(true)}><fd-icon name="square-pen" size="14"></fd-icon>Edit it</button>
        </div>
        ${this.has(name) ? html`<p class="fine"><fd-lamp state="hollow-route"></fd-lamp>${where.folder || 'The project’s own folder'} has one of that name: this one would be ${this.becomes(name)}</p>` : nothing}
        ${also ? html`<section class="fd-section"><h3>What it stands for</h3><p class="also">${also.split(', ').map((word) => html`<button type="button" class="more" @click=${() => this.seek(word)}>${word}</button> `)}</p></section>` : nothing}
        <div class="keys"><button type="button" class="fd-key" data-size="small" aria-haspopup="menu" @click=${(event) => studio.bridge.menu(event.currentTarget, exportMenu(studio, drawing, `${called}.svg`, { pack: this.pack }))}><fd-icon name="copy" size="13"></fd-icon>Copy as<fd-icon name="chevron-down" size="12"></fd-icon></button></div>
      </div>`
  }

  key(event, name) {
    if (event.key === 'Escape') event.target.value = name
    else if (event.key !== 'Enter') return
    event.target.blur()
    event.preventDefault()
    event.stopPropagation()
  }
}
