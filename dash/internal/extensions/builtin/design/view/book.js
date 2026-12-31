// book.js: the page of a design system: all that it has in one place, to look at and to tend, or what a board has for a look of its
// own. A list at the side leads to each kind of token, each component and what is to be seen to; what is there is drawn as it is
// and changed where it stands. It lies over the canvas, on the same board: whatever it changes is a step of that, or of another board
// that uses the design system, and is taken back here.
import { chord, isTyping, undoes } from '../~kit/controls.js'
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { isShared } from '../doc/board.js'
import { componentOf, componentsOf, fileOf } from '../doc/components.js'
import { contractOf } from '../doc/contract.js'
import { pairsOf } from '../doc/grounds.js'
import { looksIn } from '../doc/switching.js'
import { copiesIn } from '../doc/uses.js'
import { add } from './adding.js'
import { copyOf } from './assets.js'
import { healthPage, saysHealth } from './bookhealth.js'
import { partPage } from './bookpart.js'
import { startPage } from './bookstart.js'
import { FIRSTS, tokenPage, wordsFor } from './booktokens.js'
import { bringTokens, giveTokens } from './bring.js'
import { create } from './copies.js'
import { sizeParts } from './framing.js'
import { lamp } from './findings.js'
import { saveLeaflet } from './leaflet.js'
import { placesFor } from './places.js'
import { Survey } from './survey.js'
import { askMode, modeRow } from './switches.js'
import { TokenSheet } from './token.js'
import { isPart, KINDS, saysIt } from './values.js'
import { inBar } from './versions.js'

const FOUND = 40 // tokens listed that some words find
const partId = (name) => `component ${name}`
const partIn = (id) => /^component (.+)$/.exec(id)?.[1] ?? null
const isOwn = (_, file) => !isShared(file)

export class Book {
  // el is where it is drawn, and under what it covers. pane says what the check finds on the open board (pane.js). back(from) goes where the person came from, and kept(at) is told where they are.
  constructor(studio, el, under, { pane, back = () => {}, kept = () => {} } = {}) {
    Object.assign(this, { studio, el, under, pane, back, kept })
    this.at = null // what shows: start, a kind of token, component <name> or health
    this.from = null // the board that the person came from, {name, title}, or the page of all boards ({name: null})
    this.find = ''
    this.isListed = false // whether the list shows over the page, where there is no room beside it (design.css)
    this.open = new Set() // the parts of it that somebody opened
    this.sheet = new TokenSheet(studio, { sets: true })
    this.places = placesFor(studio)
    this.instead = null // what is chosen to stand in the place of a component: {name, to}
    this.example = null // the copy to try things on, of the component that shows (example.js)
    this.turned = 0 // how the board was when it was opened (turns)
    this.survey = new Survey({ isWanted: () => !!this.at && !studio.board?.over, came: () => studio.draw() })
  }

  // ---- there or not

  // show opens it, or goes on to another page of it. from is where the person came from.
  show(at = null, { from } = {}) {
    const { studio } = this
    const isFirst = !this.at
    if (from !== undefined) this.from = from
    this.at = at ?? this.at ?? 'start'
    this.isListed = false
    this.find = ''
    if (isFirst) {
      this.turned = studio.board.turns
      studio.covered = true
      studio.pick([])
      this.under.inert = true
    }
    this.kept(this.at)
    this.fresh()
    const leaf = this.el.querySelector('.leaf')
    if (leaf) leaf.scrollTop = 0
    if (isFirst) this.el.querySelector('nav [aria-current]')?.focus({ preventScroll: true })
  }

  // close goes to the canvas under it.
  close() {
    const { studio } = this
    if (!this.at) return
    this.at = this.example = this.from = null
    this.find = ''
    this.sheet.popover?.close()
    this.sheet.name = null
    this.survey.clear()
    studio.covered = false
    this.under.inert = false
    render(nothing, this.el)
    this.el.removeAttribute('data-open')
    this.kept(null)
    if (!studio.board) return
    if (studio.board.turns !== this.turned) sizeParts(studio, studio.board)
    studio.draw()
    studio.canvas.el.focus({ preventScroll: true })
  }

  // ---- what there is

  // boards are those that it asks: the open one, and with the design system the others that use it.
  get boards() {
    const { studio } = this
    return [studio.board, ...studio.users.all]
  }
  get looks() {
    return looksIn(this.studio.tokens)
  }
  get components() {
    return componentsOf(this.studio.board)
  }

  // uses is how often each token is used over all of them, and copies how many each component has, by its name.
  get uses() {
    return this.studio.users.uses()
  }
  copies({ file }) {
    const all = this.survey.once('copies', this.boards, ([first, ...others]) => {
      const found = copiesIn(first)
      for (const board of others) {
        for (const [of, n] of copiesIn(board, (path) => !isShared(path))) {
          const here = first.isSystem ? of.replace(/^\.\.\/\.\.\/system\//, '') : of
          if (isShared(of)) found.set(here, (found.get(here) ?? 0) + n)
        }
      }
      return found
    })
    return all.get(file) ?? 0
  }
  // pairs are the colours that stand on each other there, [] until they are found out.
  get pairs() {
    return this.survey.soon('pairs', this.boards, (boards) => pairsOf(boards, (board, file) => board === boards[0] || isOwn(board, file))) ?? []
  }

  // entries is the list at the side, in its parts: [{title, list: [{id, title, n, ...}]}].
  get entries() {
    const { studio } = this
    const { tokens } = studio
    const kinds = KINDS.flatMap(({ id, title }) => {
      const n = tokens.list.filter((token) => token.kind === id && !isPart(tokens, token)).length
      return n || FIRSTS.test(id) ? [{ id, title, n }] : []
    })
    const parts = this.components.map((one) => ({ id: partId(one.name), title: one.name, n: this.copies(one), status: contractOf(studio.board, one.name).status, about: contractOf(studio.board, one.name).about }))
    return [
      { title: null, list: [{ id: 'start', title: 'At a glance' }] },
      { title: 'Tokens', list: kinds },
      { title: 'Components', list: parts },
      { title: null, list: [{ id: 'health', title: 'Health' }] },
    ]
  }

  // ---- drawing it

  // fresh has it drawn at once, for something on it to be gone to.
  fresh() {
    this.studio.draw()
    this.studio.now()
  }

  draw() {
    const { studio, at } = this
    if (!at) return
    const { board } = studio
    if (!board) {
      this.close()
      return
    }
    // What was shown may be gone, or be called otherwise.
    const all = this.entries
    if (!all.some(({ list }) => list.some(({ id }) => id === at))) this.at = 'start'
    if (this.example && partId(this.example.name) !== this.at) this.example = null
    this.el.setAttribute('data-open', '')
    this.el.setAttribute('aria-label', `${board.title}: tokens and components`)
    render(html`${this.bar()}<div class="pages" ?data-listed=${this.isListed}>${this.side(all)}<div class="leaf" role="group" aria-label=${this.called} tabindex="-1">${this.leaf()}</div></div>`, this.el)
    this.sheet.draw()
    this.example?.swap.draw()
  }

  // called is what shows, as the list has it.
  get called() {
    const { at } = this
    return partIn(at) ?? { start: 'At a glance', health: 'Health' }[at] ?? KINDS.find(({ id }) => id === at)?.title ?? ''
  }

  // says is what shows, for the Designer to read with the person's next message.
  says() {
    const { studio, at } = this
    const name = partIn(at)
    if (name) return { title: name, icon: 'component', text: `They look at the page of its component ${name} (${fileOf(name)}).` }
    const title = this.called
    return { title, icon: 'book-open', text: `They look at the page of all that it has, at: ${title}.${studio.scheme === 'dark' ? ' It shows in the dark.' : ''}` }
  }

  leaf() {
    const { at } = this
    const name = partIn(at)
    if (name) return partPage(this, this.components.find((one) => one.name === name))
    return at === 'start' ? startPage(this) : at === 'health' ? healthPage(this) : tokenPage(this, KINDS.find(({ id }) => id === at))
  }

  bar() {
    const { studio, from } = this
    const { board, scheme } = studio
    const back = from ? (from.name ? `Back to ${from.title}` : 'All boards') : 'Back to the canvas'
    return html`<div class="fd-bar">
      <button type="button" class="fd-key" data-size="small" data-back data-tip=${back} aria-label=${back} @click=${() => this.leave()}><fd-icon name="arrow-left" size="14"></fd-icon><span>${back}</span></button>
      <button type="button" class="fd-tool" data-list aria-label="What there is" data-tip="What there is" aria-expanded=${this.isListed} @click=${() => ((this.isListed = !this.isListed), this.fresh(), this.isListed && this.search())}><fd-icon name="panel-left" size="16"></fd-icon></button>
      <h1>${board.title}</h1>
      ${inBar(studio)}
      <span class="fd-spacer"></span>
      <fd-segmented label="What is drawn shows in" .options=${[{ value: 'light', title: 'Light', icon: 'sun' }, { value: 'dark', title: 'Dark', icon: 'moon' }]} .value=${live(scheme)} @change=${({ detail }) => ((studio.scheme = detail.value), studio.draw())}></fd-segmented>
      <button type="button" class="fd-key" data-size="small" data-save aria-label="Save as a page" data-tip="Save as a page: one file, for somebody without forge" @click=${() => studio.attempt(() => saveLeaflet(studio, wordsFor(this)))}><fd-icon name="download" size="14"></fd-icon><span>Save as a page</span></button>
      <button type="button" class="fd-tool" aria-label="More" data-tip="More" aria-haspopup="menu" @click=${(event) => this.more(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
    </div>`
  }

  more(at) {
    const { studio } = this
    const { readOnly, tokens, bridge } = studio
    const run = (work) => () => studio.attempt(work)
    bridge.menu(at, [
      { title: 'New component', icon: 'plus', disabled: readOnly, run: run(() => create(studio)) },
      { title: 'New mode', icon: 'layers-2', disabled: readOnly || !tokens.list.length, run: run(() => askMode(studio)) },
      null,
      { title: 'Bring in tokens', icon: 'download', disabled: readOnly, run: run(() => bringTokens(studio)) },
      { title: 'Copy or save the tokens as', icon: 'share-2', disabled: !tokens.list.length, run: run(() => giveTokens(studio)) },
      null,
      { title: 'Open the canvas', icon: 'pen-tool', run: () => this.close() },
    ])
  }

  // side is the list, with a field to find anything, and under it what the drawn things show in.
  side(all) {
    const { studio, find } = this
    const { groups } = studio.tokens
    const words = find.trim().toLowerCase()
    const tokens = words ? studio.tokens.list.filter((token) => saysIt(token, words)) : []
    const shown = all.map(({ title, list }) => ({ title, list: words ? list.filter((one) => `${one.title} ${one.about ?? ''}`.toLowerCase().includes(words)) : list })).filter(({ list }) => list.length)
    return html`<aside class="contents" @keydown=${(event) => this.walk(event)}>
      <fd-search placeholder="Find anything" .value=${live(find)} @input=${({ detail }) => ((this.find = detail.value), studio.draw())} @change=${() => this.enter()}></fd-search>
      <nav aria-label="What there is">
        ${shown.map(({ title, list }) => html`${title ? html`<h2>${title}</h2>` : nothing}${repeat(list, ({ id }) => id, (one) => this.entry(one))}`)}
        ${tokens.length ? html`<h2>${tokens.length === 1 ? 'One token' : `${tokens.length} tokens`}</h2>${repeat(tokens.slice(0, FOUND), ({ name }) => name, (token) => html`<button type="button" class="entry" tabindex="-1" data-name=${token.name} @click=${() => this.goToToken(token.name)}><span>${token.name.slice(2)}</span></button>`)}` : nothing}
        ${words && !shown.length && !tokens.length ? html`<p class="fd-caption">Nothing says that.</p>` : nothing}
      </nav>
      ${groups.length ? html`<div class="modes">${groups.map((group) => modeRow(studio, group))}</div>` : nothing}
    </aside>`
  }

  entry({ id, title, n = 0, status = null }) {
    const isOn = id === this.at
    const health = id === 'health' ? saysHealth(this) : null
    return html`<button type="button" class="entry" data-id=${id} aria-current=${isOn ? 'page' : nothing} tabindex=${isOn ? '0' : '-1'} ?data-outdated=${status === 'outdated'} @click=${() => this.show(id)}>
      <span>${title}</span>${health ? lamp(health) : status === 'draft' ? html`<small>draft</small>` : n ? html`<small aria-label=${partIn(id) ? `${n} ${n === 1 ? 'copy' : 'copies'}` : `${n} in all`}>${n}</small>` : nothing}
    </button>`
  }

  // ---- going about in it

  // leave goes back to where the person came from, or to the canvas.
  leave() {
    const { from } = this
    this.close()
    if (from) this.back(from)
  }

  // put goes to the board that the person came from, and puts a copy of a component there.
  async put(name) {
    const { studio, from } = this
    this.close()
    await this.back(from)
    const one = componentOf(studio.board, name)
    if (studio.board?.name !== from.name || !one) return
    await add(studio, copyOf(studio.board, one))
    if (studio.picked[0]) studio.canvas.show(studio.picked[0])
  }

  goToToken(name) {
    const { studio } = this
    const token = studio.tokens.list.find((one) => one.name === name)
    if (!token) return
    const whole = token.of ? studio.tokens.list.find((one) => one.name === token.of) : token
    this.show(whole.kind)
    const card = this.el.querySelector(`[data-token="${whole.name}"]`)
    card?.scrollIntoView({ block: 'center' })
    card?.focus({ preventScroll: true })
    if (card) this.sheet.open(card, whole.name)
  }

  get stops() {
    return [...this.el.querySelectorAll('.entry')]
  }

  // enter takes the first that was found.
  enter() {
    this.fresh()
    if (this.find) this.stops[0]?.click()
  }

  // walk goes through the list with the arrows: what is come to shows.
  walk(event) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    const end = { Home: 0, End: -1 }[event.key]
    const isIn = isTyping(event.target)
    if (event.ctrlKey || event.metaKey || event.altKey || (by === undefined && end === undefined) || (isIn && by !== 1) || event.target.closest('.modes')) return
    const { stops } = this
    const i = stops.indexOf(event.target.closest('.entry'))
    const next = end === undefined ? stops[isIn ? 0 : i + by] : stops.at(end)
    event.preventDefault()
    if (!next) return by < 0 ? this.search() : undefined
    this.come(next)
    return undefined
  }
  // come shows what an entry stands for, and keeps the keys on it. A token that was found opens only with Enter.
  come(entry) {
    const { id } = entry.dataset
    if (id && !this.find) this.show(id)
    const now = id ? this.stops.find(({ dataset }) => dataset.id === id) : entry
    now?.focus({ preventScroll: true })
    now?.scrollIntoView({ block: 'nearest' })
  }
  search() {
    this.el.querySelector('.contents input')?.focus()
  }

  // press is a key of the page, wherever the focus is.
  press(event) {
    const { studio } = this
    const keys = chord(event)
    if (event.defaultPrevented) return
    const does = (work) => (event.preventDefault(), work())
    if (undoes(event)) return does(() => event.repeat || studio.attempt(() => this.turn(keys === 'Ctrl Z')))
    if (keys === 'Ctrl F') return does(() => this.search())
    // What is open over it, a sheet or a menu, takes the keys first.
    if (isTyping(event.target) || document.querySelector('dialog[open]') || [...document.querySelectorAll('fd-popover')].some((one) => one.opened)) return
    if (keys === '/') return does(() => this.search())
    if (keys === 'Escape') return does(() => (this.isListed ? ((this.isListed = false), studio.draw()) : this.leave()))
    if (keys === 'Shift D') return does(() => ((studio.scheme = studio.scheme === 'dark' ? 'light' : 'dark'), studio.draw()))
    const by = { 'Alt ArrowUp': -1, 'Alt ArrowDown': 1 }[keys]
    if (!by || this.find) return
    const ids = this.entries.flatMap(({ list }) => list.map(({ id }) => id))
    const next = ids[ids.indexOf(this.at) + by]
    does(() => next && this.show(next))
  }

  // ---- taking back

  // nextTurn says whose step is taken back next, or done again: 'here' for the open board's, 'there' for what was done from here on
  // others (users.js), and null for none.
  nextTurn(back) {
    const { board, users } = this.studio
    const last = back ? users.done.at(-1) : users.undone.at(-1)
    // As with one list of steps, something new ends what could have been done again.
    const own = back ? board.undoes : board.redoes?.id === users.passed ? null : board.redoes
    const far = !back && last && board.undoes?.when > last.when ? null : last
    if (!far) return own ? 'here' : null
    if (far.own) return own?.id === far.own ? 'both' : own ? 'here' : null
    if (!own) return 'there'
    return back === far.when >= own.when ? 'there' : 'here'
  }
  async turn(back = true) {
    const { studio } = this
    const who = this.nextTurn(back)
    if (!who || studio.readOnly) return
    if (who !== 'there') await studio.undo(back)
    if (who !== 'here') await studio.users.turn(back)
  }
}
