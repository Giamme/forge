// from-app.js: "Bring in your app": the screens of an app that runs, as a board. It asks where the app runs and what is wanted,
// has forge take the screens (captures.js), shows them to choose from, and makes frames of them (doc/landing.js): a new board,
// or more frames on the one that is open. What goes wrong stands where the person is, with what to do next.
import { html, live, nothing, render } from '../~kit/html.js'
import { slug, unique } from '../doc/board.js'
import { routeOf } from '../doc/calling.js'
import { readAbout } from '../doc/capture.js'
import { bringNew, bringOn } from '../doc/landing.js'
import { addressIn, captureAt, capturesOf, dropCapture, fieldsOf, startsIn, STARTS, take, Trouble } from './captures.js'
import { hasSystem } from './system.js'

// Where the servers of most tools listen.
const LIKELY = ['localhost:3000', 'localhost:5173', 'localhost:4200', 'localhost:8080']
const WIDTHS = [
  { width: 1440, title: 'Desktop', icon: 'monitor' },
  { width: 834, title: 'Tablet', icon: 'tablet' },
  { width: 390, title: 'Phone', icon: 'smartphone' },
]
const SCHEMES = [{ value: 'light', title: 'Light' }, { value: 'dark', title: 'Dark' }, { value: 'light,dark', title: 'Both' }]
const KEPT = { key: 'capture', scope: 'project' } // what was asked the last time

const large = (words) => words[0].toUpperCase() + words.slice(1)
const many = (n, one, more = `${one}s`) => `${n === 1 ? 'one' : n} ${n === 1 ? one : more}`
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
export const share = (match) => (typeof match === 'number' ? `${Math.floor(Math.min(1, match) * 100)}%` : '')
// likeness says how much of a screen is as in the app. One that is much less than whole is to be looked at before it is taken.
const ENOUGH = 0.95
const likeness = (match) => html`<small data-low=${match < ENOUGH || nothing} data-tip=${match < ENOUGH ? 'Of what the page shows, only so much is where it is in your app. Compare the two once it is on the board' : 'Of what the page shows, so much is where it is in your app'}>${match < ENOUGH ? html`<fd-lamp state="amber" decorative></fd-lamp>only ` : nothing}${share(match)}</small>`
const hostOf = (url) => url.replace(/^https?:\/\//, '')

const REPLACED = { names: ['name'], emails: ['email address', 'email addresses'], phones: ['telephone number'], amounts: ['amount'], ids: ['id'], keys: ['key'], pictures: ['picture of a person', 'pictures of people'], words: ['word'] }
// replacedIn says what of a capture is made up, null where nothing is.
export const replacedIn = (scrubbed = {}) => {
  const said = Object.entries(scrubbed).filter(([, n]) => n > 0).map(([kind, n]) => many(n, ...(REPLACED[kind] ?? [kind.replace(/s$/, '')])))
  return said.length ? listed(said) : null
}

export class FromApp {
  // go(name) opens a board, and often() asks what of it comes back often (often.js).
  constructor(studio, { go, often = () => {} }) {
    this.studio = studio
    this.go = go
    this.often = often
  }

  get isOpen() {
    return !!this.dialog?.open
  }

  // open asks. board is the one that gets the frames, null for a new one, of which title and about may be said already.
  async open(board = null, { title = '', about = '' } = {}) {
    const { studio } = this
    if (studio.readOnly) return studio.fail(new Error('The app runs read-only: nothing can be changed'))
    if (document.querySelector('dialog.ask')) return undefined
    this.board = board
    this.step = 'where'
    this.trouble = null
    this.there = []
    this.asked = { address: '', starts: false, signs: false, widths: [1440, 390], schemes: 'light', routes: '', replaces: true, into: 'board', title: title || (studio.project?.name ?? ''), about }
    this.dialog = Object.assign(document.createElement('dialog'), { className: 'ask from-app' })
    this.dialog.setAttribute('aria-label', 'Bring in your app')
    this.dialog.addEventListener('close', (event) => event.target === this.dialog && this.shut())
    document.body.append(this.dialog)
    this.show()
    this.dialog.showModal()
    this.dialog.querySelector('input[name="address"]')?.focus()
    const { dialog } = this
    const [last, there] = await Promise.all([studio.own.store.get(KEPT).then(({ value }) => value, () => null), capturesOf(studio.own).catch(() => [])])
    if (this.dialog !== dialog || this.step !== 'where') return undefined
    this.last = last ?? {}
    // What a person has typed meanwhile stays.
    if (last?.address && !this.asked.address) Object.assign(this.asked, { address: last.address, widths: last.widths ?? this.asked.widths, schemes: last.schemes ?? this.asked.schemes, starts: last.starts || false, replaces: last.replaces !== false })
    this.there = there
    this.show()
    return undefined
  }

  shut() {
    this.dialog.remove()
    this.dialog = null
  }

  show() {
    if (!this.dialog) return
    this.dialog.dataset.step = this.step
    const step = { where: () => this.where(), taking: () => this.taking(), pick: () => this.pick(), making: () => this.making(), trouble: () => this.wrong() }[this.step]
    render(
      html`<form method="dialog" @submit=${(event) => (event.preventDefault(), this.next())}>
        <header><h2>${this.board ? 'Bring in more screens' : 'Bring in your app'}</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => this.dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        ${step()}
      </form>`,
      this.dialog,
    )
  }

  to(step) {
    this.step = step
    this.show()
    // Where the thing that had the focus is gone, the first one of what came has it.
    if (this.dialog && !this.dialog.contains(document.activeElement)) this.dialog.querySelector(':is([data-first], footer button):not(:disabled)')?.focus()
  }

  next() {
    if (this.step === 'where') return this.ask()
    if (this.step === 'pick') return this.make()
    return undefined
  }

  // ---- where it runs

  where() {
    const { asked, there, studio } = this
    const set = (fields) => (Object.assign(asked, fields), this.show())
    const canShare = this.board ? this.board.system : true
    return html`
      ${there.slice(0, 4).map(({ name, about }) => html`<div class="there"><fd-icon name="images" size="15"></fd-icon><span>${large(many(about.screens.length, 'screen'))} of ${hostOf(about.from)} ${about.screens.length === 1 ? 'is' : 'are'} here already${there.length > 1 ? html`, in <b>${name}</b>` : ''}.</span><button type="button" class="fd-key" data-size="small" @click=${() => this.attempt(() => this.look(name, { isOld: true }))}>Look at ${about.screens.length === 1 ? 'it' : 'them'}</button></div>`)}
      <fd-field label="Where it runs" help=${asked.starts ? startsIn(asked.starts) : 'The address that you have it open at. It has to be running.'}>
        <input name="address" data-first type="text" inputmode="url" autocomplete="off" spellcheck="false" required ?disabled=${asked.starts} placeholder="localhost:3000" .value=${live(asked.starts ? '' : asked.address)} @input=${(event) => set({ address: event.target.value })} />
      </fd-field>
      <div class="chips">
        ${LIKELY.map((one) => html`<button type="button" class="chip" aria-pressed=${!asked.starts && asked.address === one} ?disabled=${asked.starts} @click=${() => set({ address: one })}>${one}</button>`)}
        <button type="button" class="chip" aria-pressed=${!!asked.starts} @click=${() => set({ starts: asked.starts ? false : 'copy' })}><fd-icon name="play" size="12"></fd-icon>Start it for me</button>
      </div>
      ${asked.starts ? html`<div class="row"><span>Start it in</span><fd-segmented label="Where forge starts it" .options=${STARTS} .value=${live(asked.starts)} @change=${({ detail }) => set({ starts: detail.value })}></fd-segmented></div>` : nothing}
      <fieldset class="widths"><legend>Widths</legend>
        ${WIDTHS.map(({ width, title, icon }) => html`<label class="chip" data-on=${asked.widths.includes(width) || nothing}><input type="checkbox" .checked=${live(asked.widths.includes(width))} @change=${(event) => set({ widths: WIDTHS.map((one) => one.width).filter((one) => (one === width ? event.target.checked : asked.widths.includes(one))) })} /><fd-icon name=${icon} size="13"></fd-icon>${title}<small>${width}</small></label>`)}
      </fieldset>
      <div class="row"><span id="from-app-scheme">Colours</span><fd-segmented label="Light, dark or both" .options=${SCHEMES} .value=${live(asked.schemes)} @change=${({ detail }) => set({ schemes: detail.value })}></fd-segmented></div>
      <fd-field label="Which screens" help="Nothing here, and it follows the links of your app, up to twenty screens."><input name="routes" type="text" autocomplete="off" spellcheck="false" placeholder="/, /orders, /settings" .value=${live(asked.routes)} @input=${(event) => (asked.routes = event.target.value)} /></fd-field>
      <fd-switch label="Replace personal data" data-tip="Names, addresses, amounts and people’s pictures become others of the same shape" ?checked=${live(asked.replaces)} @change=${({ detail }) => set({ replaces: detail.value })}></fd-switch>
      <fd-switch label="I have to sign in first" ?checked=${live(asked.signs)} @change=${({ detail }) => set({ signs: detail.value })}></fd-switch>
      ${asked.signs ? html`<p class="fd-caption">A browser window opens. Sign in there, go to each screen that you want and press “Take this screen”. Close the window when you have them all.</p>` : nothing}
      ${canShare ? html`<fd-switch label=${hasSystem(studio) ? 'Its colours and type go to the design system' : 'Its colours and type become the project’s design system'} data-tip="Every board of the project can use them then" ?checked=${live(asked.into === 'system')} @change=${({ detail }) => set({ into: detail.value ? 'system' : 'board' })}></fd-switch>` : nothing}
      <footer><button type="submit" class="fd-key" data-variant="primary" ?disabled=${(!asked.starts && !addressIn(asked.address)) || !asked.widths.length}>Take the screens</button><span class="fd-caption">The app shows you the command first.</span></footer>
    `
  }

  // attempt does some work, and shows in the dialog what goes wrong with it.
  async attempt(work) {
    try {
      return await work()
    } catch (error) {
      if (!this.dialog) return this.studio.fail(error)
      this.trouble = error instanceof Trouble ? error : new Trouble('That did not work', error.message)
      this.to('trouble')
      return undefined
    }
  }

  ask = (more = {}) =>
    this.attempt(async () => {
      const { studio, asked, dialog } = this
      Object.assign(asked, more)
      const url = asked.starts ? 'http://localhost' : addressIn(asked.address)
      if (!url || !asked.widths.length) return
      const here = (await capturesOf(studio.own)).map(({ name }) => name)
      const name = unique(slug(asked.title || studio.project.name, 40) || 'app', (one) => here.includes(one))
      const routes = asked.routes.split(/[\s,]+/).filter(Boolean).map((one) => (one.startsWith('/') ? one : `/${one}`))
      const look = asked.signs ? 'visible' : this.last?.signed === url ? 'signed-in' : null
      this.how = { url, starts: asked.starts || undefined, schemes: asked.schemes, widths: asked.widths, replaces: asked.replaces, look: look ?? undefined }
      this.so = { name, about: null, source: null }
      this.to('taking')
      const told = await take(studio.own, fieldsOf({ name, url, routes, widths: asked.widths, schemes: asked.schemes.split(','), keeps: !asked.replaces, starts: asked.starts, look }), async (about) => {
        const source = about && (await captureAt(studio.own, name))
        if (this.so?.name !== name || this.step !== 'taking') return
        this.so = { name, about, source, isOn: true }
        this.show()
      })
      if (!told) return void (this.dialog === dialog && this.to('where')) // the person said no
      this.last = { address: asked.address, starts: asked.starts, widths: asked.widths, schemes: asked.schemes, replaces: asked.replaces, signed: look ? url : this.last?.signed }
      studio.own.store.set({ ...KEPT, value: this.last }).catch(() => {})
      if (this.dialog === dialog) await this.look(name, { problems: told.problems })
    })

  // ---- while they come

  taking() {
    const { so, asked } = this
    const screens = so.about?.screens ?? []
    return html`
      <p class="lead" role="status"><fd-lamp state="amber" decorative></fd-lamp>${screens.length ? `${screens.length === 1 ? 'One screen' : `${screens.length} screens`} so far. The last one is ${screens.at(-1).title || screens.at(-1).route}.` : so.isOn && !asked.signs ? 'forge is looking at the first screen.' : asked.signs ? 'Say yes to the command. Then sign in, in the window that opens.' : asked.starts ? 'Say yes to the command. Then forge starts your app, which may take a minute.' : 'Say yes to the command. Then forge opens your app and looks at each screen.'}</p>
      ${screens.length ? html`<div class="shots" aria-hidden="true">${screens.slice(-6).map((screen) => html`<span class="shot"><img src=${so.source.href(screen.views[0].picture) ?? ''} alt="" loading="lazy" /></span>`)}</div>` : nothing}
      <footer><button type="button" class="fd-key" @click=${() => this.dialog.close()}>Close</button><span class="fd-caption">It goes on without this window. What came is here when you come back.</span></footer>
    `
  }

  // ---- which of them

  async look(name, { isOld = false, problems = null } = {}) {
    const source = await captureAt(this.studio.own, name)
    const about = await readAbout(source.read)
    if (!about.screens.length) throw new Trouble('No screen came', (problems ?? about.problems ?? [])[0] ?? 'The app showed nothing that could be taken.')
    this.so = { name, about, source, problems: problems ?? about.problems ?? [] }
    this.how ??= { url: about.from }
    this.wanted = new Set(about.screens.map(({ id }) => id))
    this.keeps = isOld
    this.to('pick')
  }

  pick() {
    const { so, wanted, studio, asked } = this
    const { screens, scrubbed, kept = [] } = so.about
    const turn = (id, on) => (on ? wanted.add(id) : wanted.delete(id), this.show())
    const replaced = replacedIn(scrubbed)
    const isAll = wanted.size === screens.length
    return html`
      <div class="row"><p class="lead">${many(screens.length, 'screen')} of ${hostOf(so.about.from)}</p><span class="fd-spacer"></span>
        <button type="button" class="fd-key" data-size="small" @click=${() => ((this.wanted = new Set(isAll ? [] : screens.map(({ id }) => id))), this.show())}>${isAll ? 'None' : 'All'}</button></div>
      <div class="screens">
        ${screens.map((screen, i) => html`<label class="screen">
          <span class="shot"><img src=${so.source.href(screen.views[0].picture) ?? ''} alt="" loading="lazy" /></span>
          <span class="said"><input type="checkbox" ?data-first=${i === 0} .checked=${live(wanted.has(screen.id))} @change=${(event) => turn(screen.id, event.target.checked)} /><span><b>${screen.state || screen.title || screen.route}</b><small>${routeOf(screen)}</small></span>${likeness(Math.min(...screen.views.map(({ match }) => match ?? 1)))}</span>
        </label>`)}
      </div>
      ${replaced ? html`<p class="fd-caption">Made up: ${replaced}.</p>` : nothing}
      ${kept.length ? html`<details class="kept"><summary>${many(kept.length, 'word')} that may be ${kept.length === 1 ? 'a name' : 'names'} ${kept.length === 1 ? 'stays' : 'stay'} as ${kept.length === 1 ? 'it is' : 'they are'}</summary><p class="fd-caption">${kept.join(', ')}</p></details>` : nothing}
      ${so.problems.length ? html`<details class="kept" open><summary>${many(so.problems.length, 'thing')} to know</summary><ul class="fd-caption">${so.problems.slice(0, 12).map((one) => html`<li>${one}</li>`)}</ul></details>` : nothing}
      ${this.board ? nothing : html`<fd-field label="The board’s name"><input required maxlength="80" .value=${live(asked.title)} @input=${(event) => ((asked.title = event.target.value), this.show())} /></fd-field>`}
      <footer>
        <button type="submit" class="fd-key" data-variant="primary" ?disabled=${!wanted.size || (!this.board && !asked.title.trim()) || studio.readOnly}>Bring in ${many(wanted.size, 'screen')}</button>
        <button type="button" class="fd-key" @click=${() => this.to('where')}>Take others</button>
        <span class="fd-spacer"></span>
        <fd-switch label="Keep what was taken" data-tip=${`In design/captures/${so.name}, to bring it in once more. git leaves it out`} ?checked=${live(this.keeps)} @change=${({ detail }) => (this.keeps = detail.value)}></fd-switch>
      </footer>
    `
  }

  making = () => html`<p class="lead" role="status"><fd-lamp state="amber" decorative></fd-lamp>Making ${many(this.wanted.size, 'page')} of ${this.wanted.size === 1 ? 'it' : 'them'}…</p>`

  make() {
    return this.attempt(async () => {
      const { studio, so, asked, board, keeps } = this
      const only = [...this.wanted]
      const how = { url: this.how.url, schemes: this.how.schemes, widths: this.how.widths, starts: this.how.starts, replaces: this.how.replaces, look: this.how.look === 'visible' ? 'signed-in' : this.how.look }
      this.to('making')
      await new Promise((done) => setTimeout(done, 30)) // for that to show
      const options = { only, how, into: asked.into }
      const made = board ? await bringOn(board, so.source, options) : await bringNew(studio.own, so.source, { ...options, title: asked.title.trim(), about: asked.about })
      if (!keeps) await dropCapture(studio.own, so.name)
      this.how = null
      this.dialog?.close()
      if (board) {
        if (studio.board === board) studio.pick(made.frames.map((frame) => ({ frame })), { show: true })
        studio.draw()
      } else await this.go(made.name)
      const words = [...made.left.map(({ title, why }) => `${title} did not come: ${why}`), ...made.notes]
      studio.bridge.ui.toast({ title: `${many(only.length, 'screen')} of your app ${only.length === 1 ? 'is' : 'are'} on the board`, description: words.join('. ').slice(0, 400) || undefined, lamp: made.left.length ? 'amber' : 'green' }).catch(() => {})
      this.often()
    })
  }

  // ---- what went wrong

  wrong() {
    const { trouble } = this
    const key = { start: ['Start it for me', () => this.ask({ starts: 'copy' })], here: ['Start it in the project', () => this.ask({ starts: 'here' })], 'sign-in': ['Open a window to sign in', () => this.ask({ signs: true })], again: ['Try again', () => (this.so?.source && this.wanted ? this.to('pick') : this.ask())] }[trouble.does]
    return html`
      <div class="trouble" role="alert"><fd-lamp state="red" decorative></fd-lamp><div><h3>${trouble.title}</h3><p>${trouble.message}</p></div></div>
      <footer>${key ? html`<button type="button" class="fd-key" data-variant="primary" data-first @click=${key[1]}>${key[0]}</button>` : nothing}<button type="button" class="fd-key" @click=${() => this.to('where')}>Back</button></footer>
    `
  }
}
