// play.js: the prototype: the board's pages as a browser shows them, with their links, forms and scripts, in a
// window of each frame's size. A page runs here in a sandbox, and nowhere else in Design. It tells where it is
// (the app has it do so, docs/extensions.md): Play follows it from frame to frame, and says where a link goes
// that leaves the board. What such a page says is as little to be trusted as the page.
import { html, keyed, live, nothing, render } from '../~kit/html.js'
import { FOLDER } from '../doc/board.js'
import { shownIn, wearing } from '../doc/modes.js'
import { named, SCREENS } from '../doc/sizes.js'
import { tokensOf } from '../doc/tokens.js'
import { frameOf } from './frame.js'

const LATE = 500 // ms that a page has to say where it is, once it has loaded
const SOON = 2000 // ms: a page lost within that, time after time, leaves by itself
const MOST = 3 // times
const STAYS = 6000 // ms that a line over the page stays

export class Play {
  constructor(studio, el, under) {
    this.studio = studio
    this.el = el
    this.under = under // what it covers
    this.at = null // {id, file, width, height}: the frame that shows; id is null for a page that no frame has
    this.board = null // the board it is on
    this.size = null // a size for every frame, in place of each one's own
    this.fits = true
    this.turn = 0 // another one loads the page anew
    this.said = null // a line over the page
    new ResizeObserver(() => this.draw()).observe(el)
    el.addEventListener('keydown', (event) => this.press(event))
    window.addEventListener('message', ({ source, data }) => this.at && source === this.window && this.hear(data ?? {}))
  }

  get window() {
    return this.el.querySelector('iframe')?.contentWindow
  }

  // screens are what it goes through: components are parts of them.
  get screens() {
    return this.board.frames.filter((frame) => !frame.file.startsWith('components/'))
  }

  open(frame = this.studio.board.start) {
    if (!frame) return
    const first = !this.at
    if (first) Object.assign(this, { board: this.studio.board, began: frame.id })
    this.at = { id: frame.id, file: frame.file, width: frame.width, height: frame.height }
    this.tell(null)
    this.load()
    this.draw()
    if (first) {
      this.under.inert = true
      this.el.querySelector('[data-close]')?.focus()
      this.studio.draw()
    }
  }

  // close goes back to the board, to the frame that showed if a link led there.
  close() {
    const { studio, board, at, began } = this
    if (!at) return
    this.at = this.board = null
    this.tell(null)
    clearTimeout(this.waits)
    if (document.fullscreenElement) document.exitFullscreen()
    render(nothing, this.el)
    this.el.removeAttribute('data-open')
    this.under.inert = false
    if (board === studio.board) {
      if (at.id && at.id !== began) studio.pick([{ frame: at.id, key: null }], { show: true })
      studio.canvas.el.focus({ preventScroll: true })
    }
    studio.draw()
  }

  // look is what the page shows in: the scheme, and the modes that its frame shows or the canvas is switched to. wears is what
  // its root wears for that, for a script of the product sets it, which is not there.
  get look() {
    return shownIn(this.at.id && this.board.frame(this.at.id), this.studio)
  }
  get wears() {
    return wearing(tokensOf(this.board), this.look)
  }

  // load has the page loaded anew.
  load() {
    const { board } = this
    const { scheme } = this.look
    this.scheme = scheme
    clearTimeout(this.waits)
    this.waits = 0
    this.heard = false // whether it said where it is, since it last loaded
    this.lost = 0 // how many times in a row it was lost as soon as it showed
    this.since = performance.now()
    this.turn += 1
    this.from = this.behind()
    this.address = board.address(this.at.file).replace('~project/', `~project-${scheme}/`)
  }

  // behind is all that the page shows from, as it is on the disk: once any of it is another, it is loaded anew.
  behind() {
    const { board } = this
    const texts = [...board.disk].filter(([path]) => path === this.at.file || path.endsWith('.css')).map(([, text]) => text)
    return [JSON.stringify([this.look, this.wears]), ...texts, ...board.assets.map(({ path, size, modified }) => `${path} ${size} ${modified}`)]
  }

  step(by) {
    const list = this.screens
    const now = list.findIndex((frame) => frame.id === this.at.id)
    const next = list[now + by]
    if (now >= 0 && next) this.open(next)
  }

  again() {
    this.load()
    this.draw()
  }

  // ---- what the page says

  hear({ forge, path, href }) {
    if (forge === 'page') this.arrive(String(path))
    if (forge === 'away') this.say(`That link leaves the board: ${String(href).slice(0, 300)}`)
    if (forge === 'press') this.window.postMessage({ forge: 'links' }, '*')
    if (forge === 'escape') this.close()
  }

  // arrive takes the page that shows now: a frame's, in its size, or another one in the board's folder.
  arrive(path) {
    const { at, board } = this
    const here = `${FOLDER}/${board.name}/`
    if (!path.startsWith(here)) return this.back()
    if (this.waits) clearTimeout(this.waits)
    else this.heard = true
    this.waits = 0
    const file = path.slice(here.length)
    if (file === at.file) return undefined
    const frame = frameOf(board, file, at.width)
    this.at = { id: frame?.id ?? null, file, width: frame?.width ?? at.width, height: frame?.height ?? at.height }
    // A frame that shows in the dark whatever the canvas does has an address of its own there.
    if (this.look.scheme !== this.scheme) this.load()
    else this.window?.postMessage({ forge: 'wear', words: this.wears }, '*')
    this.from = this.behind()
    this.tell(null)
    return this.draw()
  }

  // loaded is told of whatever the browser loaded: a page says where it is before that. When none does, a link
  // led to a page that is not there, or a script of the page left the board.
  loaded() {
    if (!this.heard) this.waits = setTimeout(() => this.back(), LATE)
    this.heard = false
  }

  // back shows the page again: what came in its place is no page of the board.
  back() {
    const lost = performance.now() - this.since < SOON ? this.lost + 1 : 1
    this.load()
    this.lost = lost
    this.say(lost < MOST ? 'That leads to a page the board does not have.' : null)
  }

  say(text) {
    this.tell(text)
    this.draw()
  }

  // tell has a line stand over the page for a while; null takes it away.
  tell(text) {
    clearTimeout(this.telling)
    this.said = text
    if (text) this.telling = setTimeout(() => this.say(null), STAYS)
  }

  // ---- drawing it

  press(event) {
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('select')
    const steps = { ArrowLeft: () => this.step(-1), ArrowRight: () => this.step(1), r: () => this.again() }
    const work = event.key === 'Escape' ? () => this.close() : plain && steps[event.key.length === 1 ? event.key.toLowerCase() : event.key]
    if (!work) return
    event.stopPropagation()
    event.preventDefault()
    work()
  }

  draw() {
    const { at, board } = this
    if (!at) return undefined
    if (board !== this.studio.board) return this.close()
    const now = this.behind()
    if (now.length !== this.from.length || now.some((one, i) => one !== this.from[i])) this.load()
    this.el.setAttribute('data-open', '')
    const { width, height } = this.size ?? at
    const room = { width: this.el.clientWidth - 48, height: this.el.clientHeight - 44 - 48 }
    const scale = this.fits ? Math.min(1, room.width / width, room.height / height) : 1
    const gone = board.text(at.file) === null ? ['This page is not there', `${at.file} is not in the board’s folder.`] : this.lost >= MOST && ['This page leaves the board', 'A script on it goes somewhere else as soon as the page shows.']
    const { screens } = this
    const n = screens.findIndex((frame) => frame.id === at.id)
    const key = (title, icon, run, { on = null, keys, off = false } = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys ?? nothing} aria-pressed=${on === null ? nothing : on} ?disabled=${off} @click=${run}><fd-icon name=${icon} size="16"></fd-icon></button>`
    const sizes = [{ value: '', title: `As drawn, ${at.width} × ${at.height}` }, ...SCREENS.map((size) => ({ value: size.id, title: `${size.title}, ${size.width} × ${size.height}` }))]
    return render(
      html`<div class="fd-bar">
          <button type="button" class="fd-key" data-size="small" data-close aria-label="Back to the board" data-tip="Back to the board" @click=${() => this.close()}><fd-icon name="arrow-left" size="14"></fd-icon><span>Back to the board</span></button>
          <div class="fd-middle">
            ${key('The frame before', 'chevron-left', () => this.step(-1), { keys: '←', off: n < 1 })}
            <fd-select label="The frame" placeholder=${at.file} .options=${screens.map((frame) => ({ value: frame.id, title: frame.title || frame.id }))} .value=${live(at.id ?? '')} @change=${({ detail }) => this.open(board.frame(detail.value))}></fd-select>
            ${key('The next frame', 'chevron-right', () => this.step(1), { keys: '→', off: n < 0 || n === screens.length - 1 })}
            <fd-select label="The size" .options=${sizes} .value=${live(this.size?.id ?? '')} @change=${({ detail }) => ((this.size = named(detail.value) ?? null), this.draw())}></fd-select>
          </div>
          <span class="fd-spacer"></span>
          ${key('Start again', 'rotate-ccw', () => this.again(), { keys: 'R' })}
          ${key(this.fits ? 'Real size' : 'Fit it in', this.fits ? 'maximize' : 'minimize', () => ((this.fits = !this.fits), this.draw()))}
          ${document.fullscreenEnabled ? key('Full screen', 'fullscreen', () => (document.fullscreenElement ? document.exitFullscreen() : this.el.requestFullscreen()), { on: !!document.fullscreenElement }) : nothing}
        </div>
        <div class="window">
          <div style="width: ${width * scale}px; height: ${height * scale}px">
            ${gone
              ? html`<fd-empty heading=${gone[0]} description=${gone[1]}></fd-empty>`
              : keyed(this.turn, html`<iframe title=${`The prototype: ${board.frame(at.id)?.title || at.file}`} sandbox="allow-scripts allow-forms" name=${`wears ${JSON.stringify(this.wears)}`} src=${this.address} style="width: ${width}px; height: ${height}px; transform: scale(${scale})" @load=${() => this.loaded()}></iframe>`)}
          </div>
          <p class="strip" role="status" ?hidden=${!this.said}><span>${this.said ?? nothing}</span></p>
        </div>`,
      this.el,
    )
  }
}
