// resync.js: "Bring in again": the screens of a board as their app has them by now. forge takes them once more, and what changed
// there goes to the board (doc/resync.js). Where a person has changed the same thing on the board it asks, one after the other.
import { html, live, nothing, render } from '../~kit/html.js'
import { unique } from '../doc/board.js'
import { againOf, bringAgain, compareAgain } from '../doc/resync.js'
import { addressIn, captureAt, capturesOf, dropCapture, fieldsOf, startsIn, STARTS, take, Trouble } from './captures.js'
import './preview.js'

const large = (words) => words[0].toUpperCase() + words.slice(1)
const many = (n, one, more = `${one}s`) => `${n === 1 ? 'one' : n} ${n === 1 ? one : more}`

// seenWith is a board as it would be with a draft, for a picture of that.
const seenWith = (board, draft) => Object.create(board, { over: { value: draft, writable: true } })
const KINDS = { words: 'What it says', shape: 'How it is drawn', gone: 'It is gone in the app' }
const calledChange = ({ kind, name }) => KINDS[kind] ?? (name === 'class' ? 'Its classes' : name ? `Its ${name}` : 'How it looks')

export class Again {
  constructor(studio, { done = () => {} } = {}) {
    this.studio = studio
    this.done = done
  }

  // open begins for some frames, by their ids, or for all that came from an app.
  open = (ids = null) =>
    this.studio.attempt(async () => {
      const { studio } = this
      const { board } = studio
      if (!board || document.querySelector('dialog.ask')) return
      if (studio.readOnly) throw new Error('The app runs read-only: nothing can be changed')
      const { pages, run } = await againOf(board, ids)
      if (!pages.length) throw new Error(ids?.length === 1 ? 'How this frame was in the app is not there any more, so nothing can be held against it. Bring the screen in as a new frame' : 'None of these frames came from an app')
      Object.assign(this, { board, ids, pages, run, step: 'where', trouble: null, words: true, theirs: new Set(), at: 0, address: (run.url ?? pages[0].from).replace(/^https?:\/\//, ''), starts: run.starts || false, signs: false })
      this.dialog = Object.assign(document.createElement('dialog'), { className: 'ask from-app again' })
      this.dialog.setAttribute('aria-label', 'Bring in again')
      this.dialog.addEventListener('close', (event) => event.target === this.dialog && this.shut())
      document.body.append(this.dialog)
      this.show()
      this.dialog.showModal()
      this.dialog.querySelector('footer button')?.focus()
    })

  shut() {
    this.dialog.remove()
    this.dialog = null
    if (this.name && this.step !== 'taking') dropCapture(this.studio.own, this.name)
    this.name = this.step === 'taking' ? this.name : null
  }

  show() {
    if (!this.dialog) return
    this.dialog.dataset.step = this.step
    const step = { where: () => this.where(), taking: () => this.taking(), choose: () => this.choose(), sum: () => this.sum(), trouble: () => this.wrong() }[this.step]
    render(html`<form method="dialog" @submit=${(event) => event.preventDefault()}>
      <header><h2>Bring in again</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => this.dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      ${step()}
    </form>`, this.dialog)
  }

  to(step) {
    this.step = step
    this.show()
    if (this.dialog && !this.dialog.contains(document.activeElement)) this.dialog.querySelector('[data-first], footer button')?.focus()
  }

  async attempt(work) {
    try {
      await work()
    } catch (error) {
      if (!this.dialog) return this.studio.fail(error)
      this.trouble = error instanceof Trouble ? error : new Trouble('That did not work', error.message)
      this.to('trouble')
    }
    return undefined
  }

  where() {
    const { pages } = this
    const set = (fields) => (Object.assign(this, fields), this.show())
    return html`
      <p class="lead">${pages.length === 1 ? html`<b>${pages[0].frames[0].title}</b>, as your app has it now.` : `${many(pages.length, 'screen')}, as your app has them now.`}</p>
      <p class="fd-caption">What you changed on the board stays. Where the app changed the same thing, you choose.</p>
      <fd-field label="Where it runs"><input name="address" type="text" inputmode="url" autocomplete="off" spellcheck="false" ?disabled=${this.starts} .value=${live(this.starts ? '' : this.address)} @input=${(event) => set({ address: event.target.value })} /></fd-field>
      <fd-switch label="Start it for me" ?checked=${live(!!this.starts)} @change=${({ detail }) => set({ starts: detail.value && 'copy' })}></fd-switch>
      ${this.starts ? html`<div class="row"><span>Start it in</span><fd-segmented label="Where forge starts it" .options=${STARTS} .value=${live(this.starts)} @change=${({ detail }) => set({ starts: detail.value })}></fd-segmented></div><p class="fd-caption">${startsIn(this.starts)}</p>` : nothing}
      <fd-switch label="I have to sign in first" ?checked=${live(this.signs)} @change=${({ detail }) => set({ signs: detail.value })}></fd-switch>
      <footer><button type="button" class="fd-key" data-variant="primary" ?disabled=${!this.starts && !addressIn(this.address)} @click=${() => this.take()}>Look at the app</button></footer>`
  }

  taking = () => html`<p class="lead at-work" role="status"><fd-lamp state="amber" decorative></fd-lamp>${this.n && this.pages.length > 1 ? `${this.n} of ${this.pages.length} screens so far.` : this.n ? 'The screen is here. One moment.' : this.isOn && !this.signs ? 'forge is looking at the first screen.' : this.signs ? 'Say yes to the command. Then sign in, and press “Take this screen” on each.' : 'Say yes to the command. Then forge looks at each screen.'}</p>`

  take = (more = {}) =>
    this.attempt(async () => {
      const { studio, pages, run, dialog, board } = this
      Object.assign(this, more, { n: 0, isOn: false })
      const here = (await capturesOf(studio.own)).map(({ name }) => name)
      const name = (this.name = unique('again', (one) => here.includes(one)))
      const url = this.starts ? 'http://localhost' : addressIn(this.address)
      const widths = [...new Set(pages.flatMap((page) => page.widths))].sort((a, b) => b - a).slice(0, 8)
      this.to('taking')
      const look = this.signs ? 'visible' : (run.look ?? null)
      const told = await take(studio.own, fieldsOf({ name, url, routes: [...new Set(pages.filter(({ state }) => !state).map(({ route }) => route).filter(Boolean))], widths, schemes: (run.schemes ?? 'light').split(','), keeps: run.replaces === false, starts: this.starts, look }), (about) => {
        this.n = about?.screens.length ?? 0
        this.isOn = true
        this.show()
      })
      if (!told) return void (this.dialog === dialog && this.to('where'))
      if (this.dialog !== dialog || studio.board !== board) return void dropCapture(studio.own, name)
      this.source = await captureAt(studio.own, name)
      this.how = { url, starts: this.starts || undefined, look: this.signs ? 'signed-in' : run.look }
      this.at = 0
      await this.weigh()
      this.to(this.found.conflicts.length ? 'choose' : 'sum')
    })

  // weigh says what it would be, with the app's or the person's word on each conflict.
  async weigh() {
    const { board, ids, words, source } = this
    this.found = await compareAgain(board, source, { frames: ids, words, how: this.how })
    this.app = this.found.conflicts.length ? await compareAgain(board, source, { frames: ids, words, how: this.how, theirs: new Set(this.found.conflicts.map(({ id }) => id)) }) : this.found
    for (const id of this.theirs) if (!this.found.conflicts.some((one) => one.id === id)) this.theirs.delete(id)
  }

  // choose shows one conflict: as the board has it, and as the app does.
  choose() {
    const { board, studio, theirs, at } = this
    const { conflicts } = this.found
    const one = conflicts[at]
    const frame = board.frame(one.frame)
    const picture = (of) => ({ board: of, file: frame.file, width: frame.width, height: frame.height, scheme: studio.scheme, ...(one.key && of.page(frame.file)?.node(one.key) && { key: one.key }) })
    const side = (title, isTheirs, of, said) => html`<label class="side" data-on=${theirs.has(one.id) === isTheirs || nothing}>
      <design-view .what=${picture(of)} aria-hidden="true"></design-view>
      <span><input type="radio" name="side" ?data-first=${!isTheirs} .checked=${live(theirs.has(one.id) === isTheirs)} @change=${() => (isTheirs ? theirs.add(one.id) : theirs.delete(one.id), this.show())} /><b>${title}</b></span>
      <code>${said === null || said === true ? (isTheirs && one.kind === 'gone' ? 'Take it away' : 'Nothing') : String(said).slice(0, 240)}</code>
    </label>`
    const all = (isTheirs) => () => (conflicts.forEach(({ id }) => (isTheirs ? theirs.add(id) : theirs.delete(id))), this.to('sum'))
    return html`
      <div class="row"><p class="lead"><b>${one.called}</b> on ${frame.title}. ${calledChange(one)}, changed on both sides.</p><span class="fd-spacer"></span><small class="fd-caption">${at + 1} of ${conflicts.length}</small></div>
      <div class="sides" role="radiogroup" aria-label=${`Which one of ${one.called} it is`}>${side('Yours', false, board, one.mine)}${side('The app’s', true, seenWith(board, this.app.draft), one.theirs)}</div>
      <footer>
        <button type="button" class="fd-key" data-variant="primary" @click=${() => (at + 1 < conflicts.length ? this.show((this.at += 1)) : this.to('sum'))}>${at + 1 < conflicts.length ? 'Next' : 'Go on'}</button>
        ${at ? html`<button type="button" class="fd-key" @click=${() => this.show((this.at -= 1))}>Back</button>` : nothing}
        <span class="fd-spacer"></span>
        ${conflicts.length > 1 ? html`<button type="button" class="fd-key" data-variant="ghost" @click=${all(false)}>All of mine</button><button type="button" class="fd-key" data-variant="ghost" @click=${all(true)}>All of the app’s</button>` : nothing}
      </footer>`
  }

  // sum says what will be done.
  sum() {
    const { found, theirs, words } = this
    const { n, conflicts, missing, lost, pages } = found
    const all = n + theirs.size
    const kept = conflicts.length - theirs.size
    const turn = async (value) => {
      this.words = value
      await this.attempt(async () => (await this.weigh(), this.show()))
    }
    return html`
      <p class="lead" role="status">${all ? `${large(many(all, 'change'))} of the app ${all === 1 ? 'goes' : 'go'} to ${many(pages.filter(({ isSame }) => !isSame).length || 1, 'screen')}.` : 'Nothing in the app has changed that the board does not have.'}</p>
      ${conflicts.length ? html`<p class="fd-caption">${kept ? `${large(many(kept, 'change'))} of yours ${kept === 1 ? 'stays' : 'stay'} against the app’s.` : ''} <button type="button" class="more" @click=${() => ((this.at = 0), this.to('choose'))}>Look at ${conflicts.length === 1 ? 'it' : 'them'} again</button></p>` : nothing}
      ${lost.length ? html`<p class="fd-caption">New in the app, with no place here any more: ${lost.map(({ called }) => called).slice(0, 5).join(', ')}.</p>` : nothing}
      ${missing.length ? html`<p class="fd-caption">Not shown this time: ${missing.map(({ frames, state }) => `${frames[0].title}${state ? ' (it shows after something is pressed: take it in the window)' : ''}`).join(', ')}.</p>` : nothing}
      <fd-switch label="Its words too" data-tip="Off, and only how things look and stand comes from the app" ?checked=${live(words)} @change=${({ detail }) => turn(detail.value)}></fd-switch>
      <footer><button type="button" class="fd-key" data-variant="primary" data-first ?disabled=${!pages.length} @click=${() => this.make()}>${all ? 'Bring them in' : 'Take note of it'}</button><button type="button" class="fd-key" @click=${() => this.dialog.close()}>Leave it</button></footer>`
  }

  make = () =>
    this.attempt(async () => {
      const { studio, board, ids, words, theirs, source, how } = this
      const made = await bringAgain(board, source, { frames: ids, words, theirs, how })
      this.dialog?.close()
      if (studio.board === board) studio.pick(made.pages.flatMap(({ frames, n }) => (n ? frames : [])).map((frame) => ({ frame })), { show: true })
      studio.draw()
      studio.bridge.ui.toast({ title: made.n ? `${many(made.n, 'change')} came from the app` : 'The board is as the app has it', lamp: 'green' }).catch(() => {})
      this.done()
    })

  wrong() {
    const { trouble } = this
    const key = { start: ['Start it for me', () => this.take({ starts: 'copy' })], here: ['Start it in the project', () => this.take({ starts: 'here' })], 'sign-in': ['Open a window to sign in', () => this.take({ signs: true })], again: ['Try again', () => this.take()] }[trouble.does]
    return html`
      <div class="trouble" role="alert"><fd-lamp state="red" decorative></fd-lamp><div><h3>${trouble.title}</h3><p>${trouble.message}</p></div></div>
      <footer>${key ? html`<button type="button" class="fd-key" data-variant="primary" data-first @click=${key[1]}>${key[0]}</button>` : nothing}<button type="button" class="fd-key" @click=${() => this.to('where')}>Back</button></footer>`
  }
}
