// gallery.js: the project's drawings on a wall, the results that are no files yet, and the project's pictures: found,
// sorted, marked and opened.
import { html, live, nothing, render } from '../~kit/html.js'
import { said } from '../doc/family.js'
import { chooser } from './bring.js'
import { betterFor } from './ground.js'
import './look.js'
import { SIZES, Wall } from './wall.js'

export const FILTERS = [
  { id: 'problems', title: 'With something wrong', icon: 'warning', test: ({ problems }) => problems.some((one) => one.lamp !== 'info') },
  { id: 'apart', title: 'Unlike the others of its folder', icon: 'puzzle', test: (facts, entry, library) => library.stray(entry) },
  { id: 'text', title: 'In the colour of the text', icon: 'type', test: ({ traits }) => traits?.paint === 'currentcolor' },
  { id: 'many', title: 'In many colours', icon: 'palette', test: ({ traits }) => traits?.paint === 'many' },
  { id: 'lines', title: 'Drawn with lines', icon: 'spline', test: ({ traits }) => traits && traits.lines !== 'none' },
  { id: 'moves', title: 'That move', icon: 'play', test: ({ traits }) => !!traits?.moves },
]
export const SORTS = [
  { id: 'folder', title: 'By folder' },
  { id: 'name', title: 'By name' },
  { id: 'new', title: 'The newest first' },
  { id: 'large', title: 'The largest first' },
]
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })

export class Gallery {
  // on: {menu(at, item), trace(entry), work(take), make(way, words), taken(files)}: what is done with a thing, and where new
  // ones begin
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
    this.wall = new Wall(el, studio, {
      items: () => this.items,
      size: () => studio.size,
      look: (item) => this.look(item),
      open: (item) => this.open(item),
      tab: (item) => (item.kind === 'drawing' ? this.on.tab(item.entry.path) : this.open(item)),
      menu: on.menu,
      groupOf: ({ entry }) => (studio.sort === 'folder' && studio.shelf.kind === 'all' ? entry.folder : null),
      head: (folder, n) => this.head(folder, n),
      empty: () => this.empty(),
    })
  }

  draw() {
    const { studio } = this
    render(studio.place === 'gallery' ? this.page() : nothing, this.el)
    if (studio.place === 'gallery' && studio.loaded) this.wall.lay()
  }

  // ---- what there is to see

  // items are what the shelf holds: {id, name, kind: drawing | take | picture, and the entry or the take}.
  get items() {
    const { library, takes, shelf, filter, sort } = this.studio
    const words = this.studio.find.toLowerCase().split(/\s+/).filter(Boolean)
    const found = (text) => words.every((word) => text.toLowerCase().includes(word))
    if (shelf.kind === 'takes') return takes.list.filter((take) => found(`${take.title} ${take.about ?? ''}`)).map((take) => ({ id: take.id, name: take.title, kind: 'take', take }))
    if (shelf.kind === 'pictures') return library.pictures.filter((one) => found(one.path)).map((entry) => ({ id: entry.path, name: entry.path.split('/').at(-1), kind: 'picture', entry }))
    const test = FILTERS.find((one) => one.id === filter)?.test
    const list = library.entries.filter((entry) => {
      if (shelf.kind === 'folder' && entry.folder !== shelf.path) return false
      if (!found(shelf.kind === 'folder' ? entry.name : entry.path)) return false
      if (!test) return true
      const facts = library.known(entry)
      return !!facts && test(facts, entry, library)
    })
    const order = { folder: (a, b) => (a.folder === b.folder ? byName(a, b) : a.folder < b.folder ? -1 : 1), name: byName, new: (a, b) => b.modified - a.modified || byName(a, b), large: (a, b) => b.size - a.size || byName(a, b) }[sort]
    return list.sort(order).map((entry) => ({ id: entry.path, name: entry.name, kind: 'drawing', entry }))
  }

  // ---- drawing it

  page() {
    const { studio } = this
    const { project, library, shelf, loaded } = studio
    if (project === undefined) return nothing
    if (!project) return html`<fd-empty heading="Pick a project" description="Its drawings show here: every SVG in its files, whichever folder it is in."></fd-empty>`
    if (project.missing) return html`<fd-empty heading="Its folder is not there" description=${`${project.root} cannot be found. Mend its folder in Projects.`}></fd-empty>`
    if (!loaded) return nothing
    if (studio.tab) return studio.tab.page()
    const n = shelf.kind === 'takes' ? studio.takes.list.length || studio.several?.all : shelf.kind === 'pictures' ? library.pictures.length : shelf.kind === 'folder' ? library.entries.filter((one) => one.folder === shelf.path).length : library.entries.length
    const foot = library.missing && (shelf.kind === 'all' || (library.late && shelf.kind !== 'takes')) ? html`<p class="foot">${library.missing}</p>` : nothing
    if (!n) return html`${this.none()}${foot}`
    return html`${this.bar(n)}
      ${this.wall.view({ label: this.title, ground: studio.ground, checker: studio.checker })}
      ${foot}`
  }

  get title() {
    const { shelf } = this.studio
    return shelf.kind === 'takes' ? 'Results' : shelf.kind === 'pictures' ? 'Pictures' : shelf.kind === 'folder' ? shelf.path || 'The project’s own folder' : 'All drawings'
  }

  bar(n) {
    const { studio } = this
    const { shelf, find, filter, sort, ground, size } = studio
    const files = shelf.kind === 'all' || shelf.kind === 'folder'
    const set = shelf.kind === 'folder' ? said(studio.library.set(shelf.path)) : ''
    const only = FILTERS.find((one) => one.id === filter)
    return html`<header class="bar">
      <div class="what"><h1 title=${this.title}>${shelf.kind === 'folder' ? this.title.split('/').at(-1) : this.title}</h1><small>${shelf.kind === 'takes' ? studio.takes.list.length : n}${set ? html`<span> · ${set}</span>` : nothing}</small></div>
      ${shelf.kind === 'takes' && studio.several?.all ? this.atWork(studio.several) : nothing}
      <fd-search placeholder=${shelf.kind === 'takes' ? 'Find a result' : shelf.kind === 'pictures' ? 'Find a picture' : 'Find a drawing'} .value=${live(find)} @input=${({ detail }) => this.seek(detail.value)}></fd-search>
      ${files
        ? html`<button type="button" class="fd-tool" aria-pressed=${!!only} aria-label=${only ? `Only those ${only.title.toLowerCase()}` : 'Show only some'} data-tip=${only ? `Only: ${only.title.toLowerCase()}` : 'Show only some'} aria-haspopup="menu" @click=${(event) => this.filters(event.currentTarget)}><fd-icon name="funnel" size="16"></fd-icon></button>
            <button type="button" class="fd-tool" aria-label="Their order" data-tip="Their order" aria-haspopup="menu" @click=${(event) => studio.bridge.menu(event.currentTarget, SORTS.map((one) => ({ title: one.title, checked: one.id === sort, run: () => ((studio.sort = one.id), studio.draw()) })))}><fd-icon name="arrow-up-down" size="16"></fd-icon></button>`
        : nothing}
      ${shelf.kind === 'pictures'
        ? nothing
        : html`<button type="button" class="fd-tool" aria-pressed=${ground === 'dark'} aria-label="On a dark ground" data-tip=${ground === 'dark' ? 'On light' : 'On dark'} data-keys="D" @click=${() => studio.turn()}><fd-icon name=${ground === 'dark' ? 'moon' : 'sun'} size="16"></fd-icon></button>`}
      <fd-slider class="size" label="How large they show" min=${SIZES.least} max=${SIZES.most} step="4" .value=${live(size)} @input=${({ detail }) => detail && this.scale(detail.value)}></fd-slider>
    </header>`
  }

  // atWork says how far the pictures are that are drawn one after another.
  atWork = (several) => html`<div class="works" role="status"><fd-progress value=${several.done / several.all || nothing} label="How far it is"></fd-progress><small>${Math.min(several.done + 1, several.all)} of ${several.all}</small><button type="button" class="more" @click=${() => several.stop()}>Stop</button></div>`

  // scale sizes the tiles, and what was in the wall's middle stays there.
  scale(size) {
    const { studio, wall } = this
    wall.hold(() => (studio.size = Math.min(SIZES.most, Math.max(SIZES.least, size))))
    studio.draw()
  }

  seek(words) {
    this.studio.find = words
    this.studio.draw()
    this.wall.top()
  }

  filters(at) {
    const { studio } = this
    studio.bridge.menu(at, [...FILTERS.map((one) => ({ title: one.title, icon: one.icon, checked: studio.filter === one.id, run: () => ((studio.filter = studio.filter === one.id ? null : one.id), studio.draw()) })), null, { title: 'Show all', disabled: !studio.filter, run: () => ((studio.filter = null), studio.draw()) }])
  }

  // empty is what stands on the wall when nothing was found.
  empty() {
    const { studio } = this
    const { find, filter, shelf } = studio
    const looking = filter && studio.looking
    return html`<fd-empty heading=${find ? `Nothing here is called “${find}”` : looking ? 'Looking them over' : 'None of them'} description=${find && shelf.kind === 'folder' ? 'It may be in another folder.' : ''}></fd-empty>
      <div class="ways">
        ${find && shelf.kind === 'folder' ? html`<button type="button" class="fd-key" @click=${() => ((studio.shelf = { kind: 'all' }), studio.draw())}>Look in all folders</button>` : nothing}
        ${find && !studio.readOnly && shelf.kind !== 'pictures' ? html`<button type="button" class="fd-key" @click=${() => this.on.make('icons', find)}><fd-icon name="shapes" size="14"></fd-icon>Look in the icon set</button><button type="button" class="fd-key" @click=${() => this.on.make('words', find)}><fd-icon name="sparkles" size="14"></fd-icon>Have it drawn</button>` : nothing}
        ${filter ? html`<button type="button" class="fd-key" @click=${() => ((studio.filter = null), studio.draw())}>Show all</button>` : nothing}
      </div>`
  }

  head(folder, n) {
    const { studio } = this
    const set = studio.library.set(folder)
    return html`<button type="button" tabindex="-1" @click=${() => ((studio.shelf = { kind: 'folder', path: folder }), studio.draw())}><b>${folder || 'The project’s own folder'}</b><small>${n}${set ? ` · ${said(set)}` : ''}</small></button>`
  }

  look(item) {
    const { library } = this.studio
    const facts = item.kind === 'drawing' ? library.known(item.entry) : null
    // One that is lost in part on the ground of all lies on the other: here one looks for a drawing.
    const on = item.kind === 'take' ? betterFor(item.take) : (facts?.better ?? null)
    const scheme = on ?? this.studio.ground
    const wrong = facts?.problems.filter((one) => one.lamp !== 'info') ?? []
    const theirs = !!this.studio.theirs?.has(item.id)
    return {
      on,
      theirs,
      ground: html`${item.kind === 'picture' ? html`<img src=${`${item.entry.href}?v=${item.entry.modified}`} alt="" loading="lazy" draggable="false" />` : html`<svg-look .what=${item.kind === 'take' ? { text: item.take.text, scheme } : { library, entry: item.entry, scheme }}></svg-look>`}
        ${wrong.length ? html`<fd-lamp state=${wrong.some((one) => one.lamp === 'fail') ? 'red' : 'hollow-amber'} decorative data-tip=${wrong[0].say}></fd-lamp>` : nothing}
        ${item.kind === 'take' || theirs ? html`<fd-icon class="by" name=${BY[item.take?.engine]?.icon ?? 'sparkles'} size="12"></fd-icon>` : nothing}`,
      name: html`${item.kind === 'take' && this.studio.fileOf(item.take) ? html`<fd-icon name="check" size="11"></fd-icon>` : nothing}${item.name}`,
      label: `${item.name}${wrong.length ? `, ${wrong.length === 1 ? 'one problem' : `${wrong.length} problems`}` : ''}${theirs ? `, just changed by ${this.studio.theirs.told.by}` : ''}`,
      carry: item.kind === 'drawing' ? (data) => this.carry(data, item) : null,
    }
  }

  // none is what there is to say where nothing is.
  none() {
    const { studio } = this
    const { shelf, project, readOnly } = studio
    if (shelf.kind === 'takes') return html`<div class="first"><fd-icon name="sparkles" size="28"></fd-icon><h1>No results yet</h1><p>What the tracer, the small model or your AI draws waits here until you put it into the project.</p>${this.ways(['picture', 'words'])}</div>`
    if (shelf.kind === 'pictures') return html`<fd-empty heading=${this.studio.library.late ? 'No pictures found' : 'No pictures in this project'} description="A PNG, JPEG or WebP in its files shows here, to draw it again as an SVG."></fd-empty>`
    if (shelf.kind === 'folder') return html`<div class="first"><h1>Nothing in ${shelf.path || 'the project’s own folder'}</h1>${this.ways(['words', 'picture', 'icons', 'empty'])}<div class="ways">${chooser(studio, this.on.taken)}</div></div>`
    return html`<div class="first">
      <div class="drawing" aria-hidden="true">${['shapes', 'pen-tool', 'image', 'smile', 'star'].map((name) => html`<i><fd-icon name=${name} size="22"></fd-icon></i>`)}</div>
      <h1>The drawings of ${project.name}</h1>
      <p>Icons, logos and illustrations as SVG, in one place: drawn from a picture or from words, mended, sized and coloured as one set, and kept as plain files that your AI and git read.</p>
      ${this.ways(['words', 'picture', 'icons', 'empty'])}
      ${readOnly ? html`<p>The app runs read-only: nothing can be added.</p>` : html`<div class="ways">${chooser(studio, this.on.taken)}</div>`}
    </div>`
  }

  ways = (list) => html`<div class="ways">${list.map((id, i) => {
    const { title, icon } = WAYS[id]
    return html`<button type="button" class="fd-key" data-variant=${i ? nothing : 'primary'} ?disabled=${this.studio.readOnly} @click=${() => this.on.make(id)}><fd-icon name=${icon} size="14"></fd-icon>${title}</button>`
  })}</div>`

  // ---- a person's hand

  open(item) {
    if (item.kind === 'picture') this.on.trace(item.entry)
    else if (item.kind === 'take') this.on.work(item.take)
    else this.studio.attempt(() => this.studio.open(item.entry.path))
  }

  carry(data, item) {
    const { marked, entries } = this.studio
    data.setData(CARRIED, JSON.stringify(marked.has(item.id) ? entries.map((entry) => entry.path) : [item.id]))
    data.effectAllowed = 'move' // one that may do two things never ends in WebKit on Linux
  }
}

export const CARRIED = 'application/x-forge-drawings'
export const BY = {
  tracer: { title: 'the tracer', icon: 'spline' },
  model: { title: 'the small model', icon: 'cpu' },
  ai: { title: 'your AI', icon: 'sparkles' },
  hand: { title: 'you', icon: 'pencil' },
  run: { title: 'a run', icon: 'route' },
}
// The ways to a new drawing.
export const WAYS = {
  words: { title: 'From words', icon: 'sparkles' },
  picture: { title: 'From a picture', icon: 'image' },
  icons: { title: 'From the icon set', icon: 'shapes' },
  empty: { title: 'An empty one', icon: 'square-pen' },
  paste: { title: 'From the clipboard', icon: 'clipboard-paste', paste: true },
}
