// gallery.js: the project's drawings as a wall, the results that are no files yet, and the project's pictures: found,
// sorted, marked and opened. Only the rows in view are in the page, so that thousands scroll as a few do.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { said } from '../doc/family.js'
import './look.js'

export const FILTERS = [
  { id: 'problems', title: 'With something wrong', icon: 'warning', test: ({ problems }) => problems.some((one) => one.lamp !== 'info') },
  { id: 'apart', title: 'Unlike the others of its folder', icon: 'puzzle', test: (facts, entry, apart) => apart(entry, facts) },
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
const [GAP, EDGE, TOP, HEAD, NAME] = [8, 12, 24, 38, 24] // px; the first folder's name stands closer to the top
export const SIZES = { least: 40, most: 240, named: 64 }
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })

export class Gallery {
  // on: {menu(at, item), trace(entry), work(take), make(way, words)}
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
    this.rows = []
    el.addEventListener('scroll', () => this.studio.draw('wall'), true)
    new ResizeObserver(() => this.studio.draw('wall')).observe(el)
  }

  get wall() {
    return this.el.querySelector('.wall')
  }

  draw() {
    const { studio } = this
    render(studio.place === 'gallery' ? this.page() : nothing, this.el)
    if (studio.place === 'gallery' && studio.loaded) this.lay()
  }

  // ---- what there is to see

  apart = (entry, { traits }) => {
    const set = this.studio.library.set(entry.folder)
    return !!set && !!traits && Object.entries(set.shared).some(([name, { value }]) => traits[name] !== undefined && traits[name] !== value)
  }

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
      return !!facts && test(facts, entry, this.apart)
    })
    const order = { folder: (a, b) => (a.folder === b.folder ? byName(a, b) : a.folder < b.folder ? -1 : 1), name: byName, new: (a, b) => b.modified - a.modified || byName(a, b), large: (a, b) => b.size - a.size || byName(a, b) }[sort]
    return list.sort(order).map((entry) => ({ id: entry.path, name: entry.name, kind: 'drawing', entry }))
  }

  // lay puts the items into rows as wide as the wall, and draws those in view.
  lay() {
    const { studio, wall } = this
    if (!wall) return
    const width = wall.clientWidth - 2 * EDGE
    if (width <= 0) return
    const { size } = studio
    this.named = size >= SIZES.named
    const per = Math.max(1, Math.floor((width + GAP) / (size + GAP)))
    const tall = Math.round((width - GAP * (per - 1)) / per) + (this.named ? NAME : 0)
    const items = (this.shown = this.items)
    const rows = []
    let y = EDGE
    const put = (row, height) => {
      rows.push({ ...row, y, height })
      y += height + GAP
    }
    const heads = studio.sort === 'folder' && studio.shelf.kind === 'all'
    let folder = null
    for (let i = 0; i < items.length; ) {
      if (heads && items[i].entry.folder !== folder) {
        folder = items[i].entry.folder
        put({ id: `/${folder}`, folder, n: items.filter((one) => one.entry.folder === folder).length }, rows.length ? HEAD : TOP)
      }
      const row = []
      while (i < items.length && row.length < per && (!heads || items[i].entry.folder === folder)) row.push(items[i++])
      put({ id: row[0].id, row }, tall)
    }
    Object.assign(this, { rows, per, tall, long: y + EDGE - GAP })
    if (studio.reveal) {
      const at = rows.find((row) => row.row?.some((item) => item.id === studio.reveal))
      if (at) this.bring(at)
      studio.reveal = null
    }
    const [top, bottom] = [wall.scrollTop - 300, wall.scrollTop + wall.clientHeight + 300]
    render(this.inView(rows.filter((row) => row.y < bottom && row.y + row.height > top)), wall.firstElementChild)
    wall.firstElementChild.style.height = `${this.long}px`
  }

  bring({ y, height }) {
    const { wall } = this
    wall.firstElementChild.style.height = `${this.long}px`
    if (y < wall.scrollTop + EDGE) wall.scrollTop = y - EDGE
    else if (y + height > wall.scrollTop + wall.clientHeight - EDGE) wall.scrollTop = y + height - wall.clientHeight + EDGE
  }

  // ---- drawing it

  page() {
    const { studio } = this
    const { project, library, shelf, loaded } = studio
    if (project === undefined) return nothing
    if (!project) return html`<fd-empty heading="Pick a project" description="Its drawings show here: every SVG in its files, whichever folder it is in."></fd-empty>`
    if (project.missing) return html`<fd-empty heading="Its folder is not there" description=${`${project.root} cannot be found. Mend its folder in Projects.`}></fd-empty>`
    if (!loaded) return nothing
    const n = shelf.kind === 'takes' ? studio.takes.list.length : shelf.kind === 'pictures' ? library.pictures.length : shelf.kind === 'folder' ? library.entries.filter((one) => one.folder === shelf.path).length : library.entries.length
    if (!n) return this.none()
    return html`${this.bar(n)}
      <div class="wall" tabindex="0" role="listbox" aria-multiselectable="true" aria-label=${this.title} aria-activedescendant=${studio.lead && studio.marked.has(studio.lead) ? idOf(studio.lead) : nothing} data-ground=${studio.ground} data-checker=${studio.checker || nothing} @keydown=${(event) => this.press(event)} @pointerdown=${(event) => this.free(event)} @contextmenu=${(event) => this.menu(event)}>
        <div class="rows"></div>
      </div>
      ${library.truncated && shelf.kind === 'all' ? html`<p class="foot">The project has more drawings than can be listed: these are the first ${library.entries.length}.</p>` : nothing}`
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
      <div class="what"><h1 title=${this.title}>${shelf.kind === 'folder' ? this.title.split('/').at(-1) : this.title}</h1><small>${n}${set ? html`<span> · ${set}</span>` : nothing}</small></div>
      <fd-search placeholder=${shelf.kind === 'takes' ? 'Find a result' : shelf.kind === 'pictures' ? 'Find a picture' : 'Find a drawing'} .value=${live(find)} @input=${({ detail }) => this.look(detail.value)}></fd-search>
      ${files
        ? html`<button type="button" class="fd-tool" aria-pressed=${!!only} aria-label=${only ? `Only those ${only.title.toLowerCase()}` : 'Show only some'} data-tip=${only ? `Only: ${only.title.toLowerCase()}` : 'Show only some'} aria-haspopup="menu" @click=${(event) => this.filters(event.currentTarget)}><fd-icon name="funnel" size="16"></fd-icon></button>
            <button type="button" class="fd-tool" aria-label="Their order" data-tip="Their order" aria-haspopup="menu" @click=${(event) => studio.bridge.menu(event.currentTarget, SORTS.map((one) => ({ title: one.title, checked: one.id === sort, run: () => ((studio.sort = one.id), studio.draw()) })))}><fd-icon name="arrow-up-down" size="16"></fd-icon></button>`
        : nothing}
      ${shelf.kind === 'pictures'
        ? nothing
        : html`<button type="button" class="fd-tool" aria-pressed=${ground === 'dark'} aria-label="On a dark ground" data-tip=${ground === 'dark' ? 'On light' : 'On dark'} data-keys="D" @click=${() => this.turn()}><fd-icon name=${ground === 'dark' ? 'moon' : 'sun'} size="16"></fd-icon></button>`}
      <fd-slider class="size" label="How large they show" min=${SIZES.least} max=${SIZES.most} step="4" .value=${live(size)} @input=${({ detail }) => detail && this.scale(detail.value)}></fd-slider>
    </header>`
  }

  turn() {
    this.studio.ground = this.studio.ground === 'dark' ? 'light' : 'dark'
    this.studio.draw()
  }

  // scale sizes the wall, and what was in its middle stays there.
  scale(size) {
    const { studio, wall } = this
    const middle = wall && wall.scrollTop + wall.clientHeight / 2
    const at = this.rows.find((row) => row.row && row.y + row.height > middle)?.row[0].id
    studio.size = Math.min(SIZES.most, Math.max(SIZES.least, size))
    studio.now()
    this.lay()
    const row = at && this.rows.find((one) => one.row?.some((item) => item.id === at))
    if (row) wall.scrollTop = row.y + row.height / 2 - wall.clientHeight / 2
    studio.draw()
  }

  look(words) {
    this.studio.find = words
    this.studio.draw()
    if (this.wall) this.wall.scrollTop = 0
  }

  filters(at) {
    const { studio } = this
    studio.bridge.menu(at, [...FILTERS.map((one) => ({ title: one.title, icon: one.icon, checked: studio.filter === one.id, run: () => ((studio.filter = studio.filter === one.id ? null : one.id), studio.draw()) })), null, { title: 'Show all', disabled: !studio.filter, run: () => ((studio.filter = null), studio.draw()) }])
  }

  inView(rows) {
    if (!this.shown.length) {
      const { studio } = this
      const { find, filter, shelf } = studio
      const looking = filter && studio.looking
      return html`<fd-empty heading=${find ? `Nothing here is called “${find}”` : looking ? 'Looking them over' : 'None of them'} description=${find && shelf.kind === 'folder' ? 'It may be in another folder.' : ''}></fd-empty>
        <div class="ways">
          ${find && shelf.kind !== 'all' && shelf.kind !== 'takes' && shelf.kind !== 'pictures' ? html`<button type="button" class="fd-key" @click=${() => ((studio.shelf = { kind: 'all' }), studio.draw())}>Look in all folders</button>` : nothing}
          ${find && !studio.readOnly && shelf.kind !== 'pictures' ? html`<button type="button" class="fd-key" @click=${() => this.on.make('icons', find)}><fd-icon name="shapes" size="14"></fd-icon>Look among 1,900 icons</button><button type="button" class="fd-key" @click=${() => this.on.make('words', find)}><fd-icon name="sparkles" size="14"></fd-icon>Have it drawn</button>` : nothing}
          ${filter ? html`<button type="button" class="fd-key" @click=${() => ((studio.filter = null), studio.draw())}>Show all</button>` : nothing}
        </div>`
    }
    return repeat(rows, (row) => row.id, (row) => (row.row ? this.row(row) : this.head(row)))
  }

  head({ folder, n, y, height }) {
    const { studio } = this
    const set = studio.library.set(folder)
    return html`<div class="head" role="presentation" style=${`top: ${y}px; height: ${height}px`}>
      <button type="button" tabindex="-1" @click=${() => ((studio.shelf = { kind: 'folder', path: folder }), studio.draw())}><b>${folder || 'The project’s own folder'}</b><small>${n}${set ? ` · ${said(set)}` : ''}</small></button>
    </div>`
  }

  row({ row, y, height }) {
    return html`<div class="row" role="presentation" style=${`top: ${y}px; height: ${height}px; grid-template-columns: repeat(${this.per}, minmax(0, 1fr))`}>${repeat(row, (item) => item.id, (item) => this.tile(item))}</div>`
  }

  tile(item) {
    const { studio } = this
    const { library, marked, ground } = studio
    const facts = item.kind === 'drawing' ? library.known(item.entry) : null
    const lamp = facts?.problems.some((one) => one.lamp === 'fail') ? 'red' : facts?.problems.some((one) => one.lamp === 'warn') ? 'amber' : null
    const wrong = lamp && facts.problems.filter((one) => one.lamp !== 'info')
    return html`<div
      class="tile"
      id=${idOf(item.id)}
      role="option"
      aria-selected=${marked.has(item.id)}
      aria-label=${`${item.name}${wrong ? `, ${wrong.length === 1 ? 'one problem' : `${wrong.length} problems`}` : ''}`}
      data-lead=${studio.lead === item.id || nothing}
      data-tip=${this.named ? nothing : item.name}
      draggable=${item.kind === 'drawing'}
      @pointerdown=${(event) => this.down(event, item)}
      @click=${(event) => this.click(event, item)}
      @dblclick=${() => this.open(item)}
      @dragstart=${(event) => this.carry(event, item)}
    >
      <span class="ground">
        ${item.kind === 'picture' ? html`<img src=${`${item.entry.href}?v=${item.entry.modified}`} alt="" loading="lazy" draggable="false" />` : html`<svg-look .what=${item.kind === 'take' ? { text: item.take.text, scheme: ground } : { library, entry: item.entry, scheme: ground }}></svg-look>`}
        ${lamp ? html`<fd-lamp state=${lamp} data-tip=${wrong[0].say}></fd-lamp>` : nothing}
        ${item.kind === 'take' ? html`<fd-icon class="by" name=${BY[item.take.engine]?.icon ?? 'sparkles'} size="12"></fd-icon>` : nothing}
      </span>
      ${this.named ? html`<span class="name">${item.kind === 'take' && item.take.kept ? html`<fd-icon name="check" size="11"></fd-icon>` : nothing}${item.name}</span>` : nothing}
    </div>`
  }

  // none is what there is to say where nothing is.
  none() {
    const { studio } = this
    const { shelf, project, readOnly } = studio
    if (shelf.kind === 'takes') return html`<div class="first"><fd-icon name="sparkles" size="28"></fd-icon><h1>No results yet</h1><p>What the tracer, the small model or your AI draws waits here until you put it into the project.</p>${this.ways(['picture', 'words'])}</div>`
    if (shelf.kind === 'pictures') return html`<fd-empty heading="No pictures in this project" description="A PNG, JPEG or WebP in its files shows here, to draw it again as an SVG."></fd-empty>`
    if (shelf.kind === 'folder') return html`<div class="first"><h1>Nothing in ${shelf.path || 'the project’s own folder'}</h1>${this.ways(['words', 'picture', 'icons', 'empty'])}</div>`
    return html`<div class="first">
      <div class="drawing" aria-hidden="true">${['shapes', 'pen-tool', 'image', 'smile', 'star'].map((name) => html`<i><fd-icon name=${name} size="22"></fd-icon></i>`)}</div>
      <h1>The drawings of ${project.name}</h1>
      <p>Icons, logos and illustrations as SVG, in one place: drawn from a picture or from words, mended, sized and coloured as one set, and kept as plain files that your AI and git read.</p>
      ${this.ways(['words', 'picture', 'icons', 'empty'])}
      ${readOnly ? html`<p>The app runs read-only: nothing can be added.</p>` : nothing}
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

  // down marks at once, but leaves many marked for a drag of them all; click then marks the one.
  down(event, item) {
    if (event.button !== 0 && event.button !== 2) return
    const { studio } = this
    this.wall.focus({ preventScroll: true })
    if (event.button === 2) return
    if (event.shiftKey) this.range(item.id)
    else if (event.ctrlKey || event.metaKey) {
      const next = new Set(studio.marked)
      if (!next.delete(item.id)) next.add(item.id)
      studio.mark(next, item.id)
    } else if (!studio.marked.has(item.id)) studio.mark([item.id])
  }

  click(event, item) {
    if (event.shiftKey || event.ctrlKey || event.metaKey) return
    if (this.studio.marked.size > 1) this.studio.mark([item.id])
  }

  // free lets go of what is marked, by a press where no drawing is.
  free(event) {
    if (event.button === 0 && !event.target.closest('.tile, .head > button') && event.offsetX < this.wall.clientWidth) this.studio.mark([])
  }

  range(id, from = this.anchor ?? this.studio.lead) {
    const ids = this.shown.map((item) => item.id)
    const [a, b] = [ids.indexOf(from), ids.indexOf(id)]
    if (a < 0) return this.studio.mark([id])
    this.anchor = from
    this.studio.mark(ids.slice(Math.min(a, b), Math.max(a, b) + 1), id)
    this.anchor = from
    return undefined
  }

  carry(event, item) {
    const paths = this.studio.marked.has(item.id) ? this.studio.entries.map((entry) => entry.path) : [item.id]
    event.dataTransfer.setData(CARRIED, JSON.stringify(paths))
    event.dataTransfer.effectAllowed = 'copyMove'
    const look = event.currentTarget.querySelector('.ground')
    if (look) event.dataTransfer.setDragImage(look, look.clientWidth / 2, look.clientHeight / 2)
  }

  menu(event) {
    event.preventDefault()
    const el = event.target.closest?.('.tile')
    const item = el ? this.shown.find((one) => idOf(one.id) === el.id) : this.shown.find((one) => one.id === this.studio.lead)
    if (el && item && !this.studio.marked.has(item.id)) this.studio.mark([item.id])
    // From the keyboard it opens beside what is marked.
    const at = event.button === 2 || event.clientX ? event : (document.getElementById(idOf(this.studio.lead ?? '')) ?? this.wall)
    this.on.menu(at, el || !event.clientX ? item : null)
  }

  press(event) {
    const { studio, shown } = this
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -this.per, ArrowDown: this.per }[event.key]
    const now = shown.findIndex((item) => item.id === studio.lead)
    if (event.key === 'Enter' && now >= 0) this.open(shown[now])
    else if (by !== undefined || event.key === 'Home' || event.key === 'End') {
      if (event.ctrlKey || event.metaKey || event.altKey || !shown.length) return
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : now < 0 ? 0 : Math.abs(by) > 1 ? this.next(now, by) : Math.min(shown.length - 1, Math.max(0, now + by))
      if (event.shiftKey && now >= 0) this.range(shown[to].id, this.anchor ?? shown[now].id)
      else {
        this.anchor = null
        studio.mark([shown[to].id])
      }
      studio.reveal = shown[to].id
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  // next is the drawing over or under one: folders begin a row of their own.
  next(now, by) {
    const rows = this.rows.filter((row) => row.row)
    const { id } = this.shown[now]
    const r = rows.findIndex((row) => row.row.some((item) => item.id === id))
    const c = rows[r].row.findIndex((item) => item.id === id)
    const to = rows[Math.min(rows.length - 1, Math.max(0, r + Math.sign(by)))].row
    return this.shown.indexOf(to[Math.min(to.length - 1, c)])
  }
}

export const CARRIED = 'application/x-forge-drawings'
export const BY = {
  tracer: { title: 'the tracer', icon: 'spline' },
  model: { title: 'the small model', icon: 'cpu' },
  ai: { title: 'your AI', icon: 'sparkles' },
  hand: { title: 'you', icon: 'pencil' },
}
// The ways to a new drawing.
export const WAYS = {
  words: { title: 'From words', icon: 'sparkles' },
  picture: { title: 'From a picture', icon: 'image' },
  icons: { title: 'From the icon set', icon: 'shapes' },
  empty: { title: 'An empty one', icon: 'square-pen' },
  paste: { title: 'From the clipboard', icon: 'clipboard-paste' },
}

const idOf = (id) => `tile-${id.replace(/[^\w-]/g, (c) => `_${c.codePointAt(0).toString(36)}`)}`