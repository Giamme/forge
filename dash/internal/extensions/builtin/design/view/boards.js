// boards.js: the project's boards, each with a picture of its first frame: to open one, make one, copy one or
// take one away. The project's design system stands before them, as its colours. It fills the page while no board is open,
// and what is there to say when there is none.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { Board, FOLDER, placeOf } from '../doc/board.js'
import { beginAt, copyBoard, dropBoard, looksOf, newBoard, newSample } from '../doc/begin.js'
import { shownIn } from '../doc/modes.js'
import { named } from '../doc/sizes.js'
import { pointOf, points } from '../doc/starters.js'
import { resolve, tokensOf } from '../doc/tokens.js'
import { bytesIn } from './files.js'
import './preview.js'
import { ownLook } from './look.js'
import { NAME } from '../doc/system.js'
import { Shelf } from './shelf.js'
import { startsRow } from './starts.js'
import { begin, hasSystem } from './system.js'

const SIZES = ['phone', 'tablet', 'laptop', 'desktop', 'slide'].map(named)
const COLOURS = 12 // of the design system that its card shows
const SAID = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' })
function ago(at) {
  const by = (at - Date.now()) / 1000
  for (const [unit, size] of [['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3600], ['minute', 60]]) if (Math.abs(by) >= size) return SAID.format(Math.round(by / size), unit)
  return 'just now'
}

// looksLike is what a new board has its look from where it uses no design system: the project, or else another board.
function looksLike(said, look, boards) {
  const others = look.isOn ? [] : boards.filter((one) => !one.broken && !one.system)
  return html`${look.row()}${others.length
    ? html`<fd-field label="Its colours and type"><select @change=${(event) => (said.like = event.target.value)}><option value="">A fresh set</option>${others.map((one) => html`<option value=${one.name} ?selected=${one.name === said.like}>The ones of ${one.title}</option>`)}</select></fd-field>`
    : nothing}`
}

// beginsSay tells the Designer what a new board has on it.
function beginsSay({ size }, point) {
  if (point) return `It begins with frames from a starting point, ${point.title}: they are yours to change into what this board is about.`
  const { width, height } = named(size)
  return `Its first frame, home, is ${width} × ${height}.`
}

export class Boards {
  // open(name) opens a board, tab(name) does so in a tab of its own, and book(name) opens the page of all that it has (book.js).
  // bring({title, about}) asks for the screens of the project's app (from-app.js).
  constructor(studio, el, { open, tab, book, bring = () => {} }) {
    this.studio = studio
    this.el = el
    this.go = open
    this.tab = tab
    this.book = book
    this.bring = bring
    this.find = ''
    this.shelf = new Shelf((name) => Board.peek(studio.own, name), () => studio.draw())
    this.gone = null // the board taken away last: {title, back}
    this.left = null // the board that stood in the page's place when it was drawn last
  }

  draw() {
    const { studio, left } = this
    const shows = !studio.board && !studio.opening
    this.left = studio.board?.name ?? null
    render(shows ? this.page() : nothing, this.el)
    // Who comes back from a board goes on at its card.
    if (shows && left && document.hasFocus()) [...this.el.querySelectorAll('.open')].find(({ dataset: { board } }) => board === left)?.focus()
  }

  page() {
    const { studio } = this
    const { project, boards, readOnly } = studio
    if (!project || project.missing) return nothing
    // The tab of one board, while that is not there. As it was held here, it can be put back.
    if (studio.alone) return studio.alone.page(false, studio.lost ? html`<button type="button" class="fd-key" data-variant="primary" ?disabled=${readOnly} @click=${() => this.restore()}>Put it back</button>` : nothing)
    if (!boards) return nothing
    const make = (variant) => html`<button type="button" class="fd-key" data-variant=${variant ?? nothing} ?disabled=${readOnly} @click=${() => this.ask()}><fd-icon name="plus" size="14"></fd-icon>New board</button>`
    // Of a project that has an app, its screens are where most people begin. What it has nobody can tell from here.
    const bring = (variant) => html`<button type="button" class="fd-key" data-variant=${variant ?? nothing} ?disabled=${readOnly} @click=${() => this.bring()}><fd-icon name="app-window" size="14"></fd-icon>Bring in your app</button>`
    const start = html`<button type="button" class="fd-key" data-variant="ghost" ?disabled=${readOnly} @click=${() => this.start()}><fd-icon name="blocks" size="14"></fd-icon>Start a design system</button>`
    if (!boards.length && !this.gone && !studio.lost) {
      return html`<div class="first">
        <div class="drawing" aria-hidden="true"><i></i><i></i><i></i></div>
        <h1>Draw what ${project.name} should be</h1>
        <p>A board holds the screens of a flow side by side. Each is a plain HTML page in ${FOLDER}: your AI reads and changes it too, and git can keep it like your code.</p>
        <div class="ways">${bring('primary')}${make(null)}<button type="button" class="fd-key" ?disabled=${readOnly} @click=${() => studio.attempt(() => studio.bridge.chat.open({ chat: 'designer' }))}><fd-icon name="sparkles" size="14"></fd-icon>Talk it over with the Designer</button>${start}</div>
        <p class="fd-caption">New to it? <button type="button" class="fd-key" data-size="small" ?disabled=${readOnly} @click=${() => this.sample()}>Look around in a sample board</button></p>
      </div>`
    }
    const list = boards.filter((one) => `${one.title} ${one.about}`.toLowerCase().includes(this.find.toLowerCase()))
    return html`<div class="home">
      <header>
        <h1>Boards</h1>
        <span class="fd-spacer"></span>
        ${boards.some((one) => one.system) ? nothing : start}
        ${boards.length > 6 ? html`<fd-search placeholder="Find a board" @input=${({ detail }) => ((this.find = detail.value), this.draw())}></fd-search>` : nothing}
        ${bring(null)}
        ${make('primary')}
      </header>
      ${this.gone ? html`<p class="gone">${this.gone.title} is deleted. <button type="button" class="fd-key" data-size="small" @click=${() => this.back()}>Put it back</button></p>` : nothing}
      ${studio.lost ? html`<p class="gone">The folder of ${studio.lost.board.title} is gone: it was deleted, or another branch is checked out. <button type="button" class="fd-key" data-size="small" ?disabled=${readOnly} @click=${() => this.restore()}>Put it back</button></p>` : nothing}
      <div class="cards">${repeat(list, (one) => one.name, (one) => this.card(one))}</div>
      ${list.length || !this.find ? nothing : html`<fd-empty heading="No board is called that"></fd-empty>`}
    </div>`
  }

  card(one) {
    const peek = this.shelf.get(one)
    const frame = peek?.start
    // As with a link, the middle button and Ctrl open it in a tab of its own. The wheel does not begin to scroll there.
    return html`<article class="board" @contextmenu=${(event) => (event.preventDefault(), this.menu(event, one))}>
      <button
        type="button"
        class="open"
        data-board=${one.name}
        aria-label=${`Open ${one.title}`}
        ?disabled=${!!one.broken}
        @click=${(event) => (event.ctrlKey || event.metaKey ? this.tab : one.system ? this.book : this.go)(one.name)}
        @mousedown=${(event) => event.button === 1 && event.preventDefault()}
        @auxclick=${(event) => event.button === 1 && this.tab(one.name)}
      >
        ${one.system && peek ? this.colours(peek) : frame ? html`<design-view style="aspect-ratio: ${frame.width} / ${frame.height}" .what=${{ board: peek, file: frame.file, width: frame.width, height: frame.height, ...shownIn(frame, { scheme: this.studio.scheme }) }}></design-view>` : html`<span class="none"><fd-icon name=${one.broken ? 'warning' : one.system ? 'blocks' : 'frame'} size="22"></fd-icon></span>`}
      </button>
      <footer>
        <div><b>${one.title}</b><small>${one.broken ? `board.json does not read: ${one.broken}` : `${one.system ? `${one.title === NAME ? '' : `${NAME} · `}${one.components === 1 ? 'one component' : `${one.components} components`}` : one.frames === 1 ? 'one frame' : `${one.frames} frames`} · ${ago(one.modified)}`}</small></div>
        <button type="button" class="fd-tool" aria-label=${`More about ${one.title}`} @click=${(event) => this.menu(event.currentTarget, one)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </footer>
    </article>`
  }

  // colours are those of the design system, as it says them.
  colours(system) {
    const tokens = tokensOf(system)
    const all = tokens.list.filter(({ kind }) => kind === 'color').slice(0, COLOURS)
    return all.length ? html`<span class="colours">${all.map(({ name, value }) => html`<i style="background: ${resolve(tokens, value, this.studio.scheme)}" data-name=${name}></i>`)}</span>` : html`<span class="none"><fd-icon name="blocks" size="22"></fd-icon></span>`
  }

  // start begins the project's design system and opens it.
  start = () => this.studio.attempt(() => begin(this.studio, async (name) => {
    await this.studio.list()
    await this.book(name)
  }))
  show = async (name) => {
    await this.studio.list()
    await this.go(name)
  }

  // sample makes the board to look around in, and opens it.
  sample = (title) => this.studio.attempt(async () => this.show(await newSample(this.studio.own, title)))

  // make makes a board as the form of a new one says, and answers its name.
  async make({ title, about, size, like: from, system }, point, look) {
    const { own } = this.studio
    const { width, height } = named(size)
    const like = !system && !look.isOn && from && (await Board.peek(own, from))
    const looks = like ? await looksOf(like, bytesIn(like)) : {}
    // The project's look comes once the board is there, and the screens of a starting point after that.
    const isLate = !system && !like
    const isLast = isLate && !!point
    const name = await newBoard(own, { title: title.trim(), about: about.trim(), system, ...looks, frame: isLast ? null : { title: 'Home', width, height }, point: isLast ? null : point })
    if (isLate) await look.take(name)
    if (isLast) await beginAt(own, name, point)
    return name
  }

  menu(at, one) {
    const { readOnly, bridge } = this.studio
    const run = (work) => () => this.studio.attempt(work)
    bridge.menu(at, [
      { title: 'Open', icon: 'folder-open', disabled: !!one.broken, run: () => (one.system ? this.book : this.go)(one.name) },
      { title: 'Open in a new tab', icon: 'panel-top', disabled: !!one.broken, run: () => this.tab(one.name) },
      one.system ? { title: 'Open the canvas', icon: 'pen-tool', disabled: !!one.broken, run: () => this.go(one.name) } : { title: 'Its tokens and components as a page', icon: 'book-open', disabled: !!one.broken, run: () => this.book(one.name) },
      { title: 'Rename', icon: 'pencil', disabled: readOnly || !!one.broken, run: run(() => this.rename(one)) },
      !one.system && { title: 'Copy it', icon: 'copy-plus', disabled: readOnly || !!one.broken, run: run(() => this.copy(one)) },
      { title: 'Copy where it is', icon: 'link', run: () => this.studio.canvas.oncopy(placeOf(one.name)) },
      ...(one.system ? [] : [null, { title: 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: run(() => this.drop(one)) }]),
    ].filter((entry) => entry !== false))
  }

  // rename gives a board another name. Its folder keeps the one it has: links and runs name that.
  async rename(one) {
    const { studio } = this
    const { value } = await studio.bridge.ui.prompt({ title: `Rename ${one.title}`, text: `Its folder stays ${placeOf(one.name)}.`, label: 'Its name', value: one.title, confirm: 'Rename' })
    const title = value?.trim().slice(0, 80)
    if (!title || title === one.title) return
    const work = (draft) => draft.set(null, { name: title })
    if (studio.board?.name === one.name) await studio.act(`Rename the board to ${title}`, work)?.saved
    else await (await Board.peek(studio.own, one.name)).change(`Rename the board to ${title}`, 'You', work)
    await studio.list()
  }

  async copy(one) {
    const { bridge, own, boards } = this.studio
    const { value: title } = await bridge.ui.prompt({ title: `Copy ${one.title}`, label: 'Its name', value: `${one.title} copy`, confirm: 'Copy it' })
    if (!title?.trim()) return
    const from = new Board(own, one.name)
    await copyBoard(own, one.name, title.trim(), bytesIn(from))
    if (boards) await this.studio.list()
  }

  async drop(one) {
    const { studio } = this
    this.gone = { title: one.title, back: await dropBoard(studio.own, one.name) }
    if (studio.board?.name === one.name) studio.close()
    await studio.list()
  }

  restore = () => this.studio.attempt(() => this.putBack(this.studio.lost.board))

  // putBack writes the board whose folder is gone as it was held here, and opens it.
  async putBack(board) {
    const { studio } = this
    const lost = await board.putBack()
    studio.lost = null
    await studio.list()
    await this.go(board.name)
    if (lost.length) await studio.bridge.ui.toast({ title: `${board.title} is back without ${lost.length === 1 ? lost[0] : `${lost.length} pictures and fonts`}`, lamp: 'amber' })
  }

  back() {
    const { back } = this.gone
    this.studio.attempt(async () => {
      await back()
      this.gone = null
      await this.studio.list()
    })
  }

  // ask is the form of a new board. The app's list of commands asks for it too, whatever is shown here.
  ask() {
    const { studio } = this
    if (studio.readOnly) return studio.fail(new Error('The app runs read-only: nothing can be changed'))
    if (document.querySelector('dialog.ask')) return undefined
    const system = hasSystem(studio)
    const said = { title: '', about: '', size: 'laptop', like: '', system, start: '' }
    let starts = []
    const look = ownLook(studio, () => dialog.isConnected && show())
    const dialog = Object.assign(document.createElement('dialog'), { className: 'ask' })
    dialog.setAttribute('aria-label', 'New board')
    const make = (draws) => (event) => {
      event.preventDefault()
      if (!said.title.trim() || dialog.busy) return
      dialog.busy = true
      studio.attempt(async () => {
        try {
          const title = said.title.trim()
          if (said.start === 'sample' || said.start === 'app') {
            dialog.close()
            dialog.remove() // the next one looks whether a dialog is there
            return said.start === 'app' ? this.bring({ title, about: said.about.trim() }) : this.sample(title)
          }
          const point = said.start ? await pointOf(said.start) : null
          const name = await this.make(said, point, look)
          dialog.close()
          studio.tab = 'layers'
          await this.go(name)
          if (draws) await studio.bridge.chat.send({ chat: 'designer', text: `Design the board ${name}, "${title}". ${said.about.trim()}\n${beginsSay(said, point)} Start with the screens that tell the story, and say what you left out.` })
        } finally {
          dialog.busy = false
        }
      })
    }
    const show = () => {
      const isApp = said.start === 'app'
      const isSample = said.start === 'sample'
      const hasLook = isApp || isSample // of its own
      render(
        html`<form method="dialog" @submit=${make(false)} @keydown=${(event) => event.key === 'Enter' && (event.ctrlKey || event.metaKey) && (event.preventDefault(), event.currentTarget.requestSubmit())}>
          <header><h2>New board</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
          <fd-field label="Its name"><input required maxlength="80" placeholder="Checkout" .value=${live(said.title)} @input=${(event) => ((said.title = event.target.value), show())} /></fd-field>
          <fd-field label="What it should be" help="Who it is for, what they do on it, how it should feel. Your AI reads this first."><textarea rows="4" maxlength="2000" .value=${live(said.about)} @input=${(event) => ((said.about = event.target.value), show())}></textarea></fd-field>
          ${startsRow(said, starts, show)}
          ${said.start ? nothing : html`<div class="sizes" role="radiogroup" aria-label="The first frame">
            ${SIZES.map((size) => html`<label><input type="radio" name="size" value=${size.id} ?checked=${size.id === said.size} @change=${() => ((said.size = size.id), show())} /><span class="shape" style="aspect-ratio: ${size.width} / ${size.height}; ${size.width > size.height ? 'width: 46px' : 'height: 40px'}"></span><b>${size.title}</b><small>${size.width} × ${size.height}</small></label>`)}
          </div>`}
          ${system && !hasLook ? html`<fd-switch label="Uses the project’s design system" ?checked=${live(said.system)} @change=${({ detail }) => ((said.system = detail.value), show())}></fd-switch>` : nothing}
          ${said.system || hasLook ? nothing : looksLike(said, look, studio.boards)}
          <footer>
            <button type="submit" class="fd-key" data-variant="primary" ?disabled=${!said.title.trim()}>${isApp ? 'Go on' : 'Make the board'}</button>
            <button type="button" class="fd-key" ?disabled=${hasLook || !said.title.trim() || !said.about.trim()} data-tip="It starts from what you wrote" @click=${make(true)}><fd-icon name="sparkles" size="14"></fd-icon>Have the Designer draw it</button>
          </footer>
        </form>`,
        dialog,
      )
    }
    show()
    points().then((all) => ((starts = all), show()), () => {}) // without them it begins with an empty frame
    dialog.addEventListener('close', () => dialog.remove())
    document.body.append(dialog)
    dialog.showModal()
    return dialog.querySelector('input').focus()
  }
}
