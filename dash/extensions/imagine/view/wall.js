// wall.js: the pictures, in rows that fill the width: what is being drawn on top, then what was made, day by day, or the
// project's own with what each of them weighs. The keys of a picture lie over the one that the pointer or the arrows are
// at: a list to pick from holds no keys itself.
import { html, nothing, render, repeat } from '../~kit/html.js'
import { titleOf } from '../library/names.js'
import { HEAVY } from '../pictures/project.js'
import { became } from './changed.js'
import { beside, rowsOf } from './rows.js'
import { firstDrawing, firstPictures } from './start.js'
import { bytes, dayOf, lasts, many, pixels } from './words.js'

const HIGH = 224 // pixels that a row has at most
const GAP = 8
const SORTS = [
  { value: 'new', title: 'Newest' },
  { value: 'heavy', title: 'Heaviest' },
  { value: 'name', title: 'By name' },
]

export class Wall {
  // on: {menu(event, items), keep(anchor, items), lighter(anchor, items), draft(sample)}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
    this.over = null // the key of the picture that the pointer is at
    this.byKeys = false // whether the arrows went there last
    this.groups = []
    this.seen = null // what was measured, to be done once
    this.width = 0
    // Those that a run changed are read out of git once they are near enough to be seen.
    this.near = new IntersectionObserver((cells) => {
      const keys = cells.filter(({ isIntersecting }) => isIntersecting).map(({ target }) => target.dataset.key)
      const some = keys.map((key) => studio.item(key)?.change).filter(Boolean)
      if (some.length) studio.attempt(() => studio.changed.look(some))
    }, { rootMargin: '400px' })
    this.asked = new WeakMap() // a cell -> what it was looked for with: the picture as the run had it then
    new ResizeObserver(() => {
      const { clientWidth } = this.el
      if (!clientWidth || clientWidth === this.width) return
      this.width = clientWidth
      this.studio.draw()
    }).observe(this.el)
  }

  get list() {
    return this.el.querySelector('.wall')
  }

  draw() {
    const { studio } = this
    const { place, items, find, files, loaded } = studio
    if (!loaded || !this.el.clientWidth) return
    const all = place === 'files' || place === 'run' // each with its name, and all as one group
    const { paddingLeft, paddingRight } = getComputedStyle(this.el)
    const width = this.el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
    this.lay(items, width, all)
    // The newest day stands in the line over the wall, where the other places have their name.
    this.heading = place === 'made' ? (this.groups[0]?.day ?? studio.called) : studio.called
    const nothingHere = !items.length && !(place === 'made' && studio.orders.length)
    render(
      html`${place === 'made' ? repeat(studio.orders, ({ id }) => id, (order) => this.order(order, width)) : nothing}
        ${nothingHere && !find ? this.first() : items.length || find ? this.head(items) : nothing}
        ${nothingHere && find ? html`<fd-empty heading="Nothing by these words"></fd-empty>` : nothing}
        ${items.length ? html`<div class="walls" @pointerover=${this.enters} @pointerleave=${this.leaves}>
              <div class="wall" role="listbox" aria-label=${studio.called} aria-multiselectable="true" tabindex="0" aria-activedescendant=${studio.at ? idOf(studio.at) : nothing} @keydown=${this.keys} @focus=${this.enter} @click=${this.press} @contextmenu=${this.menu}>
                ${this.groups.map(({ day, rows }) => html`<div class="days" role="group" aria-label=${day ?? studio.called}>${day && day !== this.heading ? html`<h3 aria-hidden="true">${day}</h3>` : nothing}${rows.map((row) => this.row(row, all))}</div>`)}
              </div>
              ${this.keysOver()}
            </div>` : nothing}`,
      this.el,
    )
    this.place()
    if (place === 'files') this.measure(items, files)
    if (place === 'run') this.nears()
  }

  // nears asks of each cell whether it is near, and once more when the run has another picture there.
  nears() {
    for (const cell of this.el.querySelectorAll('.cell')) {
      const { change } = this.studio.item(cell.dataset.key)
      if (this.asked.get(cell) === change) continue
      this.asked.set(cell, change)
      this.near.unobserve(cell)
      this.near.observe(cell)
    }
  }

  // head is the line over the pictures: what they are, words to look for, and what can be done with those that are picked.
  head(items) {
    const { studio } = this
    const { place, picked, chosen, find, sort, heavy } = studio
    if (picked.size && place === 'run') {
      return html`<header class="bar" role="toolbar" aria-label="What is picked"><h2>${many(picked.size, 'picture')} picked</h2><span class="fd-spacer"></span>${this.none()}</header>`
    }
    if (picked.size) {
      const files = chosen.every((item) => item.file)
      const starred = !files && chosen.every(({ picture }) => picture.star)
      return html`<header class="bar" role="toolbar" aria-label="What is picked"><h2>${many(picked.size, 'picture')} picked</h2><span class="fd-spacer"></span>
        ${files ? html`<button type="button" class="fd-key" ?disabled=${studio.locked || !chosen.some(canLighten)} @click=${({ currentTarget }) => this.on.lighter(currentTarget, chosen)}><fd-icon name="feather" size="14"></fd-icon>Make lighter</button>` : nothing}
        ${files ? nothing : html`<button type="button" class="fd-tool" aria-label=${starred ? 'Take the star away' : 'Star them'} data-tip=${starred ? 'Take the star away' : 'Star them'} aria-pressed=${String(starred)} ?disabled=${studio.locked} @click=${() => studio.star(chosen)}><fd-icon name="star" size="16"></fd-icon></button>
            ${studio.files ? html`<button type="button" class="fd-key" ?disabled=${studio.locked} @click=${({ currentTarget }) => this.on.keep(currentTarget, chosen)}><fd-icon name="folder-input" size="14"></fd-icon>Keep in ${studio.project.name}</button>` : nothing}`}
        <button type="button" class="fd-tool" aria-label="Delete them" data-tip="Delete them" ?disabled=${studio.locked} @click=${() => studio.remove(chosen)}><fd-icon name="trash" size="16"></fd-icon></button>
        ${this.none()}
      </header>`
    }
    const weight = items.reduce((sum, { size }) => sum + size, 0)
    return html`<header class="bar"><h2>${this.heading}</h2><small>${items.length && place === 'files' ? `${many(items.length, 'picture')}, ${bytes(weight)}` : ''}</small><span class="fd-spacer"></span>
      ${heavy && items.length ? html`<button type="button" class="fd-key" data-variant="ghost" ?disabled=${studio.locked || !items.some(canLighten)} @click=${({ currentTarget }) => this.on.lighter(currentTarget, items)}><fd-icon name="feather" size="14"></fd-icon>Make all lighter</button>` : nothing}
      ${place === 'run' ? html`<button type="button" class="fd-tool" aria-label="Show the run" data-tip="Show the run" @click=${() => studio.attempt(() => this.run())}><fd-icon name="route" size="16"></fd-icon></button>` : nothing}
      ${place === 'files' ? html`<fd-select label="In which order" .options=${SORTS} .value=${sort} @change=${({ detail }) => ((studio.sort = detail.value), studio.draw())}></fd-select>` : nothing}
      ${items.length > 11 || find ? html`<fd-search placeholder=${place === 'files' || place === 'run' ? 'Find by name' : 'Find by words'} .value=${find} @input=${({ detail }) => ((studio.find = detail.value), studio.draw())}></fd-search>` : nothing}
    </header>`
  }

  none = () => html`<button type="button" class="fd-tool" aria-label="Pick none" data-tip="Pick none" data-keys="Escape" @click=${() => (this.studio.picked.clear(), this.studio.draw())}><fd-icon name="x" size="16"></fd-icon></button>`

  // run goes to the run's own page in the app.
  async run() {
    const { bridge, changed } = this.studio
    await bridge.selection.pick({ run: changed.run })
    await bridge.ui.open({ panel: 'selected-run' })
  }

  // first is what stands where nothing is yet.
  first() {
    const { studio } = this
    const { place, project } = studio
    if (place === 'made') return firstDrawing(this.on.draft)
    if (place === 'files') return firstPictures(studio)
    if (place === 'run') {
      return studio.changed.list
        ? html`${this.head([])}<fd-empty heading="It changed no picture" description="Every picture that a run makes, changes or takes away shows here, before and after."></fd-empty>`
        : html`<p class="fd-reading">Looking up what the run changed</p>`
    }
    return place === 'starred'
      ? html`<fd-empty heading="No stars yet" description="A star marks a picture that you want to find again."></fd-empty>`
      : html`<fd-empty heading=${`Nothing kept in ${project?.name ?? 'a project'} yet`} description="What you keep becomes a file of the project, in the shape and the weight that it needs."></fd-empty>`
  }

  // lay puts the pictures in rows, by the day they were made on.
  lay(items, width, all) {
    const said = JSON.stringify([width, items.map(({ key, width: w, height: h, shape, day }) => [key, w, h, shape, day && dayOf(day)])])
    if (said === this.seen) {
      // The same pictures in the same places: what is known of them may be another all the same.
      const now = new Map(items.map((item) => [item.key, item]))
      for (const { rows } of this.groups) for (const row of rows) for (const cell of row.items) cell.item = now.get(cell.item.key)
      return
    }
    this.seen = said
    const days = new Map()
    for (const item of items) {
      const day = all ? null : dayOf(item.day)
      if (!days.has(day)) days.set(day, [])
      days.get(day).push(item)
    }
    this.groups = [...days].map(([day, some]) => ({ day, rows: rowsOf(some, { width, high: HIGH, gap: GAP }) }))
  }

  row({ height, items }, all) {
    return html`<div class="row" role="presentation" style=${`height: ${height + (all ? 40 : 0)}px`}>${repeat(items, ({ item }) => item.key, (cell) => this.cell(cell, height, all))}</div>`
  }

  cell({ item, width }, height, all) {
    const { studio } = this
    const { key, title, picture, file, size, change } = item
    const picked = studio.picked.has(key)
    const looks = change ? (change.how === 'changed' ? [change.before, change.after] : [change.after ?? change.before]) : [item]
    const fact = change ? became(studio.changed, change) : file ? `${file.width ? `${pixels(file)}, ` : ''}${bytes(size)}` : ''
    return html`<div class="cell" id=${idOf(key)} role="option" data-key=${key} aria-selected=${String(picked)} aria-label=${said(item, fact)} ?data-at=${studio.at === key} style=${`width: ${width}px`}>
      <span class="picture" style=${`height: ${height}px`} ?data-pair=${looks.length > 1}>${looks.map((look) => this.look(look))}${picture?.star ? html`<fd-icon class="star" name="star" size="14"></fd-icon>` : nothing}${picked ? html`<fd-icon class="tick" name="check" size="14"></fd-icon>` : nothing}</span>
      ${all ? html`<span class="name">${title}</span> <span class="fact" ?data-heavy=${file?.size >= HEAVY}>${fact}</span>` : nothing}
    </div>`
  }

  // look is one picture of a cell. One that a run changed may not have been read yet, or there may be nothing to see of it.
  look(one) {
    const { small, wrong, width, height } = one ?? {}
    const wide = width ? `flex-grow: ${width / height}` : nothing // of a pair, by its own shape
    if (small) return html`<img src=${small} alt="" loading="lazy" decoding="async" draggable="false" style=${wide}>`
    return html`<span class="none">${wrong ? html`<fd-icon name="image-off" size="16"></fd-icon>` : nothing}</span>`
  }

  // keysOver are the keys of the picture that the pointer or the arrows are at. They stand beside the list and are put
  // over the picture by place().
  keysOver() {
    const { studio } = this
    const item = studio.item(this.over ?? (this.byKeys ? studio.at : null))
    const { picture, file } = item ?? {}
    const key = (icon, title, run, on = null) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} aria-pressed=${on === null ? nothing : String(on)} ?disabled=${studio.locked} @click=${run}><fd-icon name=${icon} size="16"></fd-icon></button>`
    return html`<div class="over" ?hidden=${!item}>${item
      ? html`${picture ? html`<p>${titleOf(item.drawing.words, 160)}</p>` : nothing}<div class="fd-float fd-tools">
          ${picture ? key('star', picture.star ? 'Take the star away' : 'Star it', () => studio.star([item]), !!picture.star) : nothing}
          ${picture && studio.files ? key('folder-input', `Keep in ${studio.project.name}`, ({ currentTarget }) => this.on.keep(currentTarget, [item])) : nothing}
          ${file && canLighten(item) ? key('feather', 'Make lighter', ({ currentTarget }) => this.on.lighter(currentTarget, [item])) : nothing}
          <button type="button" class="fd-tool" aria-label="More" data-tip="More" @click=${(event) => this.on.menu(event, [item])}><fd-icon name="ellipsis" size="16"></fd-icon></button>
        </div>`
      : nothing}</div>`
  }

  place() {
    const over = this.el.querySelector('.over:not([hidden])')
    if (!over) return
    const cell = document.getElementById(idOf(this.over ?? this.studio.at))
    if (!cell) return void (over.hidden = true)
    const [box, of] = [cell.querySelector('.picture').getBoundingClientRect(), over.offsetParent.getBoundingClientRect()]
    Object.assign(over.style, { left: `${box.left - of.left}px`, top: `${box.top - of.top}px`, width: `${box.width}px`, height: `${box.height}px` })
  }

  // order is what is being drawn, or waits: its words, how far it is, and a place for each of its pictures.
  order(order, width) {
    const { studio } = this
    const { id, words, count, stage, n, step = 0, steps = 0, read = 0, by, began, engine } = order
    if (stage === 'left') return this.left(order)
    const waits = stage === 'waits'
    const pace = studio.library.pace[engine]
    const reads = stage === 'reads'
    const takes = pace && (pace.draws * order.width * order.height * (count - n + 1 - (steps ? step / steps : 0))) / 1e6 + (reads && pace.reads ? pace.reads * (1 - read) : 0)
    const how = waits ? 'Waits for its turn' : reads ? 'Reading the model' : count > 1 ? `Drawing ${n} of ${count}` : 'Drawing'
    const [row] = rowsOf(Array.from({ length: count }, (_, i) => ({ key: i + 1, width: order.width, height: order.height })), { width, high: HIGH, gap: GAP })
    const became = studio.becoming.get(id)
    return html`<section class="order" aria-label=${`Drawing ${titleOf(words)}`}>
      <header class="bar"><fd-lamp state=${waits ? 'off' : 'amber'} label=${waits ? 'Waits' : 'At work'}></fd-lamp><h2>${titleOf(words, 80)}</h2><small role="status">${how}${by === 'You' ? '' : `, for ${by}`}${!waits && takes > 1 ? `, about ${lasts(takes)} left` : ''}</small><span class="fd-spacer"></span><button type="button" class="fd-key" data-variant="ghost" data-size="small" @click=${() => studio.stop(id)}><fd-icon name="square" size="12"></fd-icon>Stop</button></header>
      <div class="row" style=${`height: ${row.height}px`}>${row.items.map(({ item: { key }, width: wide }) => {
        const made = studio.library.find(`${id}-${key}`)
        const now = key === n && !waits
        const src = made ? `~own/${made.picture.small}` : now && became?.n === key ? became.src : null
        return html`<div class="tile" ?data-now=${now && !made} style=${`width: ${wide}px`}>${src ? html`<img src=${src} alt="" ?data-becomes=${!made}>` : nothing}${now && !made ? html`<fd-progress value=${steps ? step / steps : nothing} label="How far it is"></fd-progress>` : nothing}</div>`
      })}</div>
      ${began && Date.now() - began > 60_000 && !steps && !waits ? html`<p class="fd-caption">At it for ${lasts((Date.now() - began) / 1000)}.</p>` : nothing}
    </section>`
  }

  // left is an order whose window went away before it was done. The pictures that it has are on the wall with the others.
  left({ id, words, count, n }) {
    const { studio } = this
    const key = (title, icon, run, variant = nothing) => html`<button type="button" class="fd-key" data-variant=${variant} data-size="small" ?disabled=${studio.locked} @click=${run}><fd-icon name=${icon} size="12"></fd-icon>${title}</button>`
    return html`<section class="order" aria-label=${`Not done: ${titleOf(words)}`}>
      <header class="bar"><fd-lamp state="hollow-amber" label="Waits for you"></fd-lamp><h2>${titleOf(words, 80)}</h2><small role="status">${n > 1 ? `${n - 1} of ${count} drawn` : 'Not drawn yet'}. The window that drew went away.</small><span class="fd-spacer"></span>${key('Forget', 'x', () => studio.stop(id), 'ghost')}${key('Go on', 'play', () => studio.goOn(id))}</header>
    </section>`
  }

  // ---- the pointer and the keys

  enters = ({ target }) => {
    if (target.closest('.over')) return
    const key = target.closest('.cell')?.dataset.key ?? null
    if (key === this.over && !this.byKeys) return
    this.over = key
    this.byKeys = false
    this.studio.draw()
  }

  leaves = () => {
    if (!this.over) return
    this.over = null
    this.studio.draw()
  }

  enter = () => {
    const { studio } = this
    if (!this.list.matches(':focus-visible')) return
    studio.at = studio.item(studio.at) && studio.items.some(({ key }) => key === studio.at) ? studio.at : (studio.items[0]?.key ?? null)
    this.byKeys = true
    studio.draw()
  }

  press = (event) => {
    const { studio } = this
    const key = event.target.closest('.cell')?.dataset.key
    if (!key) return
    if (event.shiftKey) studio.pick(key, 'to')
    else if (event.ctrlKey || event.metaKey || studio.picked.size) studio.pick(key, 'toggle')
    else studio.open(key)
  }

  menu = (event) => {
    const { studio } = this
    // The menu key of a keyboard means the one that the arrows are at.
    const cell = event.target.closest('.cell') ?? (event.button || !studio.at ? null : document.getElementById(idOf(studio.at)))
    if (!cell) return
    event.preventDefault()
    const { key } = cell.dataset
    if (studio.picked.size && !studio.picked.has(key)) studio.pick(key)
    this.on.menu(event, studio.picked.size ? studio.chosen : [studio.item(key)], event.target.closest('.cell') ? undefined : cell)
  }

  keys = (event) => {
    const { studio } = this
    const { key, shiftKey } = event
    const at = studio.at ?? studio.items[0]?.key
    if (/^(Arrow|Home$|End$)/.test(key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const next = beside(this.groups, at, key)
      if (shiftKey) {
        studio.picked.add(at)
        studio.picked.add(next)
      }
      studio.at = next
      Object.assign(this, { over: null, byKeys: true })
      studio.now()
      document.getElementById(idOf(next))?.scrollIntoView({ block: 'nearest' })
    } else if (key === 'Enter') studio.open(at)
    else if (key === ' ') studio.pick(at, 'toggle')
    else return
    event.preventDefault()
  }

  // measure finds out how many pixels the files on the wall have, once for each: their shapes make the rows.
  measure(items, files) {
    if (this.measuring || !items.some(({ file }) => file.width === undefined)) return
    this.measuring = true
    this.studio.attempt(async () => {
      try {
        await files.measure(items.map(({ file }) => file))
      } finally {
        this.measuring = false
        this.studio.draw()
      }
    })
  }
}

export const canLighten = ({ file }) => !!file && /^(png|jpg|webp)$/.test(file.kind) && !file.moves
const idOf = (key) => `at-${key.replace(/[^\w-]/g, (one) => `_${one.codePointAt(0).toString(36)}`)}`
const said = ({ title, picture }, fact) => [title, fact, picture?.star ? 'starred' : null].filter(Boolean).join(', ')
