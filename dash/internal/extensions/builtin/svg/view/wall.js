// wall.js: things to pick from as tiles on a wall: the project's drawings, the icons of a set, what an AI drew. Only the
// rows in view are in the page, so that thousands scroll as a few do. A person marks them and walks through them as
// through files, with the mouse and with the keys.
import { createRef, html, nothing, ref, render, repeat } from '../~kit/html.js'

const [GAP, EDGE, TOP, HEAD] = [8, 12, 24, 38] // px; the first head stands closer to the top
const NAME = [0, 24, 36] // px under a tile for its name, by its lines
const LETTER = 6 // px, about
export const SIZES = { least: 40, most: 240, named: 64 } // how large a tile may be, and from when on its name shows

// Marks are what is marked on a wall, where no other part of the page keeps that.
export class Marks {
  constructor(changed) {
    this.changed = changed
    this.marked = new Set()
    this.lead = null // the one of them that keys go on from
    this.reveal = null // one to bring into view
  }

  mark(ids, lead = [...ids].at(-1) ?? null) {
    this.marked = new Set(ids)
    this.lead = lead
    this.changed()
  }
}

export class Wall {
  // marks is a Marks, or has what one has. on says what is on the wall:
  //   items()         the things: each an object with an id and a name
  //   size()          how large a tile is, in px
  //   look(item)      {ground, name, label, carry, on}: what shows of a thing, on its ground and as its name; what it is
  //                   called for a screen reader; what is done as it is dragged away; and light or dark, where its ground
  //                   is not the wall's
  //   open(item)      what a press on it twice does
  //   tab(item)       has it open in a tab of its own, where the things here can: a press of the middle button, as on a link
  //   press(item)     what a single press does, where that is not to mark it
  //   menu(at, item)  opens its menu, or the wall's own where item is null
  //   groupOf(item)   what it stands under, or null; a group's things have to be together
  //   head(group, n)  the line over a group
  //   empty()         what shows where there is nothing
  constructor(host, marks, on) {
    this.host = host
    this.marks = marks
    this.on = on
    this.at = createRef() // its own element, while it is in the page: other walls can take turns in the host
    this.rows = []
    this.shown = []
    host.addEventListener('scroll', () => this.lay(), true)
    new ResizeObserver(() => this.lay()).observe(host)
  }

  get el() {
    return this.at.value ?? null
  }

  // list is what has the keys.
  get list() {
    return this.el?.firstElementChild ?? null
  }

  // view is the wall itself, for its place in a page. What is on it is drawn by lay(), once the page is. The lines over
  // the groups can have keys of their own, so they are beside the list: that holds nothing but its options.
  view({ label, ground, checker }) {
    return html`<div ${ref(this.at)} class="wall" data-ground=${ground} data-checker=${checker || nothing} @pointerdown=${(event) => this.free(event)} @contextmenu=${(event) => this.menu(event)}>
      <div class="rows" tabindex="0" role="listbox" aria-multiselectable="true" aria-label=${label} @keydown=${(event) => this.press(event)}></div>
      <div class="heads"></div>
    </div>`
  }

  // lay puts the things into rows as wide as the wall, and draws those in view.
  lay() {
    const { el, marks, on } = this
    const width = el ? el.clientWidth - 2 * EDGE : 0
    if (width <= 0) return
    const size = on.size()
    const per = Math.max(1, Math.floor((width + GAP) / (size + GAP)))
    const wide = (width - GAP * (per - 1)) / per
    const items = (this.shown = on.items())
    // Names get a second line where one would cut many of them short.
    this.letters = size >= SIZES.named ? Math.floor(wide / LETTER) : 0
    this.lines = !this.letters ? 0 : items.filter(({ name }) => name.length > this.letters).length > items.length / 20 ? 2 : 1
    el.dataset.lines = this.lines
    const tall = Math.round(wide) + NAME[this.lines]
    const groupOf = on.groupOf ?? (() => null)
    const rows = []
    let y = EDGE
    const put = (row, height) => {
      rows.push({ ...row, y, height })
      y += height + GAP
    }
    for (let i = 0; i < items.length; ) {
      const group = groupOf(items[i])
      let end = i
      while (end < items.length && groupOf(items[end]) === group) end++
      if (group !== null) put({ id: `/${group}`, group, n: end - i }, rows.length ? HEAD : TOP)
      for (; i < end; i += per) put({ id: items[i].id, row: items.slice(i, Math.min(end, i + per)) }, tall)
      i = end
    }
    Object.assign(this, { rows, per, tall, long: y + EDGE - GAP })
    const { list } = this
    list.style.height = `${this.long}px`
    list.hidden = !items.length
    if (marks.reveal) {
      const at = rows.find((row) => row.row?.some((item) => item.id === marks.reveal))
      if (at) this.bring(at)
      marks.reveal = null
    }
    const [top, bottom] = [el.scrollTop - 300, el.scrollTop + el.clientHeight + 300]
    const inView = rows.filter((row) => row.y < bottom && row.y + row.height > top)
    const drawn = (some, draw) => repeat(some, (row) => row.id, draw)
    render(drawn(inView.filter((row) => row.row), (row) => this.row(row)), list)
    render(items.length ? drawn(inView.filter((row) => !row.row), (row) => this.head(row)) : on.empty(), el.lastElementChild)
    const lead = marks.marked.has(marks.lead) && document.getElementById(idOf(marks.lead))
    if (lead) list.setAttribute('aria-activedescendant', lead.id)
    else list.removeAttribute('aria-activedescendant')
  }

  bring({ y, height }) {
    const { el } = this
    if (y < el.scrollTop + EDGE) el.scrollTop = y - EDGE
    else if (y + height > el.scrollTop + el.clientHeight - EDGE) el.scrollTop = y + height - el.clientHeight + EDGE
  }

  // hold keeps what is in the wall's middle there while change makes the tiles larger or smaller.
  hold(change) {
    const { el } = this
    const middle = el && el.scrollTop + el.clientHeight / 2
    const at = this.rows.find((row) => row.row && row.y + row.height > middle)?.row[0].id
    change()
    this.lay()
    const row = at && this.rows.find((one) => one.row?.some((item) => item.id === at))
    if (row) el.scrollTop = row.y + row.height / 2 - el.clientHeight / 2
  }

  top() {
    if (this.el) this.el.scrollTop = 0
  }

  // ---- drawing it

  head = ({ group, n, y, height }) => html`<div class="head" style=${`top: ${y}px; height: ${height}px`}>${this.on.head(group, n)}</div>`

  row({ row, y, height }) {
    return html`<div class="row" role="presentation" style=${`top: ${y}px; height: ${height}px; grid-template-columns: repeat(${this.per}, minmax(0, 1fr))`}>${repeat(row, (item) => item.id, (item) => this.tile(item))}</div>`
  }

  tile(item) {
    const { lead, marked } = this.marks
    const { ground, name, label, carry, theirs, on } = this.on.look(item)
    return html`<div
      class="tile"
      id=${idOf(item.id)}
      role="option"
      aria-selected=${marked.has(item.id)}
      aria-label=${label}
      data-lead=${lead === item.id || nothing}
      ?data-theirs=${theirs}
      data-tip=${item.name.length > this.letters * this.lines ? label : nothing}
      draggable=${!!carry}
      @pointerdown=${(event) => this.down(event, item)}
      @click=${(event) => this.click(event, item)}
      @mousedown=${(event) => event.button === 1 && this.on.tab && event.preventDefault()}
      @auxclick=${(event) => event.button === 1 && this.on.tab?.(item)}
      @dblclick=${() => !this.on.press && this.on.open(item)}
      @dragstart=${(event) => carry && this.carry(event, carry)}
    >
      <span class="ground" data-ground=${on ?? nothing}>${ground}</span>
      ${this.lines ? html`<span class="name">${name}</span>` : nothing}
    </div>`
  }

  // ---- a person's hand

  // down marks at once, but leaves many marked for a drag of them all; click then marks the one.
  down(event, item) {
    if (event.button !== 0 && event.button !== 2) return
    const { marks } = this
    this.list.focus({ preventScroll: true })
    if (event.button === 2) return
    if (event.shiftKey) return void this.range(item.id)
    this.anchor = null
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(marks.marked)
      if (!next.delete(item.id)) next.add(item.id)
      marks.mark(next, item.id)
    } else if (!this.on.press && !marks.marked.has(item.id)) marks.mark([item.id])
  }

  click(event, item) {
    if (event.shiftKey || event.ctrlKey || event.metaKey) return
    if (this.on.press) this.on.press(item)
    else if (this.marks.marked.size > 1 || this.marks.lead !== item.id) this.marks.mark([item.id])
  }

  // free lets go of what is marked, by a press where nothing is.
  free(event) {
    if (event.button === 0 && !event.target.closest('.tile, .head button') && event.offsetX < this.el.clientWidth) this.marks.mark([])
  }

  all() {
    this.marks.mark(this.on.items().map((item) => item.id))
  }

  range(id, from = this.anchor ?? this.marks.lead) {
    const ids = this.shown.map((item) => item.id)
    const [a, b] = [ids.indexOf(from), ids.indexOf(id)]
    if (a < 0) return this.marks.mark([id])
    this.marks.mark(ids.slice(Math.min(a, b), Math.max(a, b) + 1), id)
    this.anchor = from
    return undefined
  }

  carry(event, carry) {
    carry(event.dataTransfer)
    const look = event.currentTarget.querySelector('.ground')
    if (look) event.dataTransfer.setDragImage(look, look.clientWidth / 2, look.clientHeight / 2)
  }

  menu(event) {
    event.preventDefault()
    const { marks, shown } = this
    const tile = event.target.closest?.('.tile')
    const item = tile ? shown.find((one) => idOf(one.id) === tile.id) : shown.find((one) => one.id === marks.lead)
    if (tile && item && !marks.marked.has(item.id)) marks.mark([item.id])
    // From the keyboard it opens beside what is marked.
    const at = event.button === 2 || event.clientX ? event : (document.getElementById(idOf(marks.lead ?? '')) ?? this.el)
    this.on.menu(at, tile || !event.clientX ? (item ?? null) : null)
  }

  press(event) {
    const { marks, shown } = this
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -this.per, ArrowDown: this.per }[event.key]
    const now = shown.findIndex((item) => item.id === marks.lead)
    if (event.key === 'Enter' && now >= 0) (((event.ctrlKey || event.metaKey) && this.on.tab) || this.on.open)(shown[now])
    else if (by !== undefined || event.key === 'Home' || event.key === 'End') {
      if (event.ctrlKey || event.metaKey || event.altKey || !shown.length) return
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : now < 0 ? 0 : Math.abs(by) > 1 ? this.next(now, by) : Math.min(shown.length - 1, Math.max(0, now + by))
      marks.reveal = shown[to].id
      if (event.shiftKey && now >= 0) this.range(shown[to].id, this.anchor ?? shown[now].id)
      else {
        this.anchor = null
        marks.mark([shown[to].id])
      }
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  // next is what stands over or under a thing: every group begins a row of its own.
  next(now, by) {
    const rows = this.rows.filter((row) => row.row)
    const { id } = this.shown[now]
    const r = rows.findIndex((row) => row.row.some((item) => item.id === id))
    const c = rows[r].row.findIndex((item) => item.id === id)
    const to = rows[Math.min(rows.length - 1, Math.max(0, r + Math.sign(by)))].row
    return this.shown.indexOf(to[Math.min(to.length - 1, c)])
  }
}

const idOf = (id) => `tile-${id.replace(/[^\w-]/g, (c) => `_${c.codePointAt(0).toString(36)}`)}`
