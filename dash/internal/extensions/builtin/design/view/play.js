// play.js: the prototype: the board's pages as a browser shows them, with their links, forms and scripts, in a
// window of each frame's size. A page runs here in a sandbox, and nowhere else in Design. It tells where it is
// (the app has it do so, docs/extensions.md): Play follows it from frame to frame, and says where a link goes
// that leaves the board. A link that says how it goes (doc/motion.js) the page leaves to Play: the next frame comes in a window of
// its own over the one that shows, and moves in, or stays there as a dialog, a sheet or a menu. What such a page says is as little
// to be trusted as the page.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { isHome } from '../doc/framing.js'
import { shownIn, wearing } from '../doc/modes.js'
import { goingOf, placed } from '../doc/motion.js'
import { named, SCREENS } from '../doc/sizes.js'
import { tokensOf } from '../doc/tokens.js'
import { frameOf } from './frame.js'

const LATE = 500 // ms that a page has to say where it is, once it has loaded
const SOON = 2000 // ms: a page lost within that, time after time, leaves by itself
const MOST = 3 // times
const STAYS = 6000 // ms that a line over the page stays
const LOADS = 1500 // ms that a page may take to load before it comes in all the same

// SLIDES are where a page comes from, in parts of its own size.
const SLIDES = { 'slide-left': [1, 0], 'slide-right': [-1, 0], 'slide-up': [0, 1] }
const isStill = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// moving has an element come in, or go, and is over once it has.
function moving(el, { way, time, ease }, { goes = false, by = 1 } = {}) {
  const [x, y] = SLIDES[way] ?? [0, 0]
  const away = SLIDES[way] ? { translate: `${x * by * el.offsetWidth * el.scaled}px ${y * by * el.offsetHeight * el.scaled}px` } : { opacity: 0 }
  if (!el.animate || !time || isStill()) return Promise.resolve()
  return el.animate(goes ? [{}, away] : [away, {}], { duration: time, easing: ease, fill: 'both' }).finished.catch(() => {})
}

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
    this.over = [] // the frames that lie over it, the last on top: {n, id, file, title, address, size, going, shown}
    this.trail = [] // the frames it came through: {id, file, width, height, scroll, going}
    this.leaving = null // the window that is on its way out while the next comes in: {turn, address, title}
    this.coming = null // what the next one does once it has loaded: {going, scroll, goes}
    new ResizeObserver(() => this.draw()).observe(el)
    el.addEventListener('keydown', (event) => this.press(event))
    window.addEventListener('message', ({ source, data }) => {
      const layer = this.over.find((one) => source && source === this.windowOf(`over ${one.n}`)?.contentWindow)
      if (this.at && (layer || source === this.window)) this.hear(data ?? {}, layer ?? null)
    })
  }

  windowOf = (name) => this.el.querySelector(`iframe[data-is="${name}"]`)
  get window() {
    return this.windowOf(`page ${this.turn}`)?.contentWindow
  }

  // screens are what it goes through: components are parts of them.
  get screens() {
    return this.board.frames.filter((frame) => !isHome(frame))
  }

  open(frame = this.studio.board.start) {
    if (!frame) return
    const first = !this.at
    if (first) Object.assign(this, { board: this.studio.board, began: frame.id })
    this.at = { id: frame.id, file: frame.file, width: frame.width, height: frame.height }
    this.trail = []
    this.over = []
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
    this.at = this.board = this.leaving = this.coming = null
    this.over = []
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
  lookOf = ({ id }) => shownIn(id && this.board.frame(id), this.studio)
  wearsOf = (one) => wearing(tokensOf(this.board), this.lookOf(one))
  get look() {
    return this.lookOf(this.at)
  }
  get wears() {
    return this.wearsOf(this.at)
  }
  addressOf = (one) => this.board.address(one.file).replace('~project/', `~project-${this.lookOf(one).scheme}/`)

  // load has the page loaded anew.
  load() {
    this.scheme = this.look.scheme
    clearTimeout(this.waits)
    this.waits = 0
    this.heard = false // whether it said where it is, since it last loaded
    this.lost = 0 // how many times in a row it was lost as soon as it showed
    this.since = performance.now()
    this.turn += 1
    this.leaving = this.coming = null
    this.from = this.behind()
    this.address = this.addressOf(this.at)
  }

  // behind is all that the page shows from, as it is on the disk: once any of it is another, it is loaded anew.
  behind() {
    const { board } = this
    const shown = [this.at, ...this.over]
    const files = shown.map(({ file }) => file)
    const texts = [...board.disk].filter(([path]) => files.includes(path) || path.endsWith('.css')).map(([, text]) => text)
    return [JSON.stringify(shown.map((one) => [this.lookOf(one), this.wearsOf(one)])), ...texts, ...board.assets.map(({ path, size, modified }) => `${path} ${size} ${modified}`)]
  }

  step(by) {
    const list = this.screens
    const now = list.findIndex((frame) => frame.id === this.at.id)
    const next = list[now + by]
    if (now >= 0 && next) this.open(next)
  }

  again() {
    this.over = []
    this.load()
    this.draw()
  }

  // ---- what the page says

  // hear takes it, layer being the one that says it of those that lie over the page.
  hear(data, layer = null) {
    const { forge, path, href } = data
    const from = layer ? this.windowOf(`over ${layer.n}`).contentWindow : this.window
    if (forge === 'page') {
      // In one that lies over the page every link is Play's to follow: it may lead the page on.
      from.postMessage({ forge: 'moves', all: !!layer }, '*')
      if (layer) this.arriveOver(layer, String(path))
      else this.arrive(String(path))
    }
    if (forge === 'away') this.say(`That link leaves the board: ${String(href).slice(0, 300)}`)
    if (forge === 'press') from.postMessage({ forge: 'links' }, '*')
    if (forge === 'escape') this.over.length ? this.shut() : this.close()
    if (forge === 'go') this.go(goingOf(data), goingOf({ scroll: data.from }).scroll)
  }

  // ---- how a link goes

  // go follows a link that says how it goes. was is how far the page was scrolled.
  go(going, was) {
    const { board, at } = this
    if (going.back) return this.over.length ? this.shut() : this.goBack()
    const here = `${board.place}/`
    const file = going.path.startsWith(here) ? going.path.slice(here.length) : null
    if (!file || board.text(file) === null) return this.say('That leads to a page the board does not have.')
    if (this.over.length && !going.opens && file === at.file) return this.shut(0)
    const frame = frameOf(board, file, at.width)
    const to = { id: frame?.id ?? null, file, width: frame?.width ?? at.width, height: frame?.height ?? at.height }
    if (going.opens) return this.lay(to, going)
    this.trail.push({ ...at, scroll: was, going })
    return this.move(to, going, { scroll: going.scroll })
  }

  // goBack shows the screen before, which goes the other way round.
  goBack() {
    const last = this.trail.pop()
    if (!last) return this.say('There is no screen before this one.')
    const { scroll, going, ...to } = last
    return this.move(to, going.way === 'alike' ? { ...going, way: 'fade' } : going, { scroll, goes: true })
  }

  // move shows a frame in the place of the one that shows. goes says that this one goes the way it came, and the other is under it.
  move(to, going, { scroll = null, goes = false }) {
    const leaving = going.way && !isStill() ? { turn: this.turn, address: this.address, title: this.titleOf(this.at), wears: this.wears } : null
    this.at = to
    this.over = []
    this.tell(null)
    this.load()
    this.coming = { going, scroll, goes }
    this.leaving = going.way === 'alike' ? null : leaving
    this.isBack = goes // whether that one is over the other, to go from there
    const { turn } = this
    if (going.way) setTimeout(() => this.comes(turn), LOADS)
    this.draw()
  }

  // comes has a page that has loaded move in, and the one before out.
  async comes(turn) {
    const { coming, window } = this
    if (!coming || turn !== this.turn) return
    this.coming = null
    const { going, scroll, goes } = coming
    if (scroll) window.postMessage({ forge: 'scroll', ...scroll }, '*')
    if (going.way === 'alike' && !isStill()) window.postMessage({ forge: 'from', boxes: going.boxes, time: going.time, ease: going.ease }, '*')
    this.draw()
    const [next, last] = [this.windowOf(`page ${turn}`), this.leaving && this.windowOf(`page ${this.leaving.turn}`)]
    if (last) {
      const { width, height } = this.size ?? this.at
      for (const el of [next, last]) el.scaled = this.scaleOf(width, height)
      await (goes ? Promise.all([moving(last, going, { goes: true }), going.way === 'fade' ? null : moving(next, going, { by: -0.25 })]) : Promise.all([moving(next, going), going.way === 'fade' ? null : moving(last, going, { goes: true, by: -0.25 })]))
    }
    if (turn !== this.turn || !this.at) return
    this.leaving = null
    this.draw()
  }

  // lay has a frame open over what shows, and shut closes those from the nth on: the last alone, where nobody says.
  lay({ id, file, width, height }, going) {
    const way = going.way && going.way !== 'alike' ? going.way : { sheet: 'slide-left' }[going.opens] ?? 'fade'
    const n = (this.laid = (this.laid ?? 0) + 1)
    this.over.push({ n, id, file, width, height, going: { ...going, way }, address: this.addressOf({ id, file }), shown: false })
    this.from = this.behind()
    setTimeout(() => this.shows(n), LOADS)
    this.draw()
  }

  shows(n) {
    const layer = this.over.find((one) => one.n === n)
    if (!layer || layer.shown) return
    layer.shown = true
    this.draw()
    const el = this.windowOf(`over ${n}`)
    el.scaled = this.scaleNow
    moving(el, layer.going)
    el.focus()
  }

  async shut(from = this.over.length - 1) {
    const going = this.over.slice(from).filter((one) => !one.goes)
    for (const one of going) one.goes = true
    this.draw()
    await Promise.all(going.map((one) => {
      const el = this.windowOf(`over ${one.n}`)
      el.scaled = this.scaleNow
      return one.shown ? moving(el, one.going, { goes: true }) : null
    }))
    if (!this.at) return
    this.over = this.over.filter((one) => !going.includes(one))
    this.from = this.behind()
    this.draw()
    this.windowOf(this.over.length ? `over ${this.over.at(-1).n}` : `page ${this.turn}`)?.focus()
  }

  // arriveOver is told which page shows over the others: a script of it may have gone on by itself.
  arriveOver(layer, path) {
    const here = `${this.board.place}/`
    const file = path.startsWith(here) ? path.slice(here.length) : null
    if (file && this.board.text(file) !== null) layer.file = file
    else {
      this.over = this.over.filter((one) => one !== layer)
      this.say('That leads to a page the board does not have.')
    }
    this.from = this.behind()
  }

  // ---- where it is

  // arrive takes the page that shows now: a frame's, in its size, or another one in the board's folder.
  arrive(path) {
    const { at, board } = this
    const here = `${board.place}/`
    if (!path.startsWith(here)) return this.back()
    if (this.waits) clearTimeout(this.waits)
    else this.heard = true
    this.waits = 0
    const file = path.slice(here.length)
    if (file === at.file) return undefined
    const frame = frameOf(board, file, at.width)
    this.trail.push({ ...at, scroll: null, going: goingOf() })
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
    this.comes(this.turn)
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
    const work = event.key === 'Escape' ? () => (this.over.length ? this.shut() : this.close()) : plain && steps[event.key.length === 1 ? event.key.toLowerCase() : event.key]
    if (!work) return
    event.stopPropagation()
    event.preventDefault()
    work()
  }

  scaleOf(width, height) {
    const room = { width: this.el.clientWidth - 48, height: this.el.clientHeight - 44 - 48 }
    return this.fits ? Math.min(1, room.width / width, room.height / height) : 1
  }
  get scaleNow() {
    const { width, height } = this.size ?? this.at
    return this.scaleOf(width, height)
  }
  titleOf = ({ id, file }) => `The prototype: ${this.board.frame(id)?.title || file}`

  // anew has the frames that lie over the page load again with it.
  anew() {
    const { over } = this
    this.load()
    this.over = over.filter((one) => !one.goes).map((one) => ({ ...one, n: (this.laid += 1), address: this.addressOf(one) }))
  }

  // layer is a frame that lies over the page, and what is beside it, which closes it.
  layer(one, port, scale) {
    const spot = placed({ ...one.going, width: one.width, height: one.height }, port)
    return html`<div class="layer" data-opens=${one.going.opens} ?data-shown=${one.shown} ?data-goes=${one.goes}>
      <button type="button" aria-label=${`Close ${this.titleOf(one)}`} tabindex="-1" @click=${() => this.shut()}></button>
      <iframe data-is=${`over ${one.n}`} title=${this.titleOf(one)} sandbox="allow-scripts allow-forms" name=${`wears ${JSON.stringify(this.wearsOf(one))}`} src=${one.address} style="left: ${spot.x * scale}px; top: ${spot.y * scale}px; width: ${spot.width}px; height: ${spot.height}px; transform: scale(${scale})" @load=${() => this.shows(one.n)}></iframe>
    </div>`
  }

  // windows are the page that shows, over it or under it the one that is on its way out, and what lies over them.
  windows({ width, height, scale }) {
    const { leaving, coming, over } = this
    const page = { turn: this.turn, address: this.address, title: this.titleOf(this.at), wears: this.wears }
    const under = this.isBack ? [page, leaving] : [leaving, page]
    return html`${repeat(under.filter(Boolean), ({ turn }) => turn, (one) => html`<iframe
        data-is=${`page ${one.turn}`} title=${one.title} sandbox="allow-scripts allow-forms" name=${`wears ${JSON.stringify(one.wears)}`} src=${one.address} ?inert=${one === leaving || over.some(({ goes }) => !goes)}
        style="width: ${width}px; height: ${height}px; transform: scale(${scale})${one === page && coming?.going.way ? '; opacity: 0' : ''}" @load=${() => one.turn === this.turn && this.loaded()}></iframe>`)}
      ${repeat(over, ({ n }) => n, (one) => this.layer(one, { width, height }, scale))}`
  }

  draw() {
    const { at, board } = this
    if (!at) return undefined
    if (board !== this.studio.board) return this.close()
    const now = this.behind()
    if (now.length !== this.from.length || now.some((one, i) => one !== this.from[i])) this.anew()
    this.el.setAttribute('data-open', '')
    const { width, height } = this.size ?? at
    const scale = this.scaleOf(width, height)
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
              : this.windows({ width, height, scale })}
          </div>
          <p class="strip" role="status" ?hidden=${!this.said}><span>${this.said ?? nothing}</span></p>
        </div>`,
      this.el,
    )
  }
}
