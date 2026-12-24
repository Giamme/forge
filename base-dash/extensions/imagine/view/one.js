// one.js: one picture, as large as there is room: to look at closely, to go on to the next, to see beside it what it was
// or what another came to, and to say which part of it is wanted.
import { html, nothing, render } from '../~kit/html.js'
import { stage } from '../~kit/stage.js'
import { ALONE } from './changed.js'

const STEP = 0.02 // of a picture's side, that an arrow moves the part of it that is wanted
const BETWEEN = 24 // pixels between two pictures side by side, as the page's styles have it
const NONE = { width: 480, height: 300 } // the place of a picture that there is nothing to see of

export class One {
  // on: {menu(event, items)}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
    this.key = null
    this.split = 0.5 // where the line stands between two pictures, from 0 to 1
    this.against = null // the key of the picture that this one is held against
    this.box = null // what there is to see, in dots
    el.innerHTML = '<header class="bar"></header><div class="view" tabindex="-1"><div class="world"></div></div><div class="strip"></div><p class="hold"></p>'
    ;[this.head, this.view, this.strip, this.hold] = el.children
    this.world = this.view.firstElementChild
    this.stage = stage(this.view, this.world, { least: 0.05, most: 16, wheel: 'zoom', padding: 24, changed: () => this.bar() })
    this.view.addEventListener('dblclick', (event) => event.target.closest('button') || this.whole())
    this.view.addEventListener('pointerdown', (event) => event.button === 0 && !event.target.closest('button, .crop') && this.stage.drag(event))
    this.view.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      const { item } = this
      if (item) on.menu(event, [item], event.button ? undefined : this.view)
    })
  }

  get item() {
    return this.studio.item(this.studio.one)
  }

  draw() {
    const { studio, item } = this
    if (!item) return
    if (this.key !== item.key) {
      Object.assign(this, { key: item.key, split: 0.5, against: null })
      this.sized = null
    }
    if (item.change) return this.ofChange(item)
    const { making } = studio
    const made = making?.items[0].key === item.key ? making.done.get(item.key) : null
    // A lighter file is held against the picture itself, a brother of it when one is asked for.
    const other = this.against ? studio.item(this.against) : null
    const after = other ? { src: other.src, title: `Picture ${other.picture.n}` } : made?.url && making.goal === 'lighter' ? { src: made.url, title: 'After' } : null
    const box = item.width ? { x: 0, y: 0, width: item.width, height: item.height } : null
    const crop = !after && making?.how.shape && making.items[0].key === item.key && box ? making.box(item) : null
    render(
      html`<div class=${item.file ? 'paper fd-checker' : 'paper'} style=${box ? `width: ${box.width}px; height: ${box.height}px` : ''}>
        <img src=${item.src} alt=${item.title} draggable="false" @load=${this.loaded}>
        ${after ? this.over(after.src) : nothing}
        ${crop ? html`<button type="button" class="crop" aria-label="The part that is kept. The arrows move it." style=${place(crop, item)} @pointerdown=${this.carry} @keydown=${this.carries}></button>` : nothing}
      </div>`,
      this.world,
    )
    this.hold.hidden = !after
    if (after) render(html`<span>${other ? `Picture ${item.picture.n}` : 'Before'}</span><span>${after.title}</span>`, this.hold)
    this.fits(item.key, box)
    this.bar()
    this.brothers(item)
  }

  // over is another picture over the one that is there, from the line between them on.
  over = (src) => html`<img class="after" src=${src} alt="" draggable="false" style=${`clip-path: inset(0 0 0 ${this.split * 100}%)`}>
    <button type="button" class="line" role="slider" aria-label="Where the two pictures meet" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(this.split * 100)} style=${`left: ${this.split * 100}%`} @pointerdown=${this.slide} @keydown=${this.slides}><i></i></button>`

  // ofChange draws what a run changed: one over the other where both have the same shape, else side by side, as high as each
  // other.
  ofChange(item) {
    const { studio } = this
    const { change, was, is, beside, key, width, height } = item
    if (!change.read) studio.attempt(() => studio.changed.look([change]))
    const known = change.before !== undefined
    const sides = (was ? [was, is] : [is]).map((side) => ({ ...NONE, ...side }))
    const over = was?.src && is.src && !beside
    const high = over ? height : Math.max(...sides.map((side) => side.height))
    const wide = over ? [width] : sides.map((side) => Math.round((high * side.width) / side.height))
    const paper = ({ src, wrong }, i, on = nothing) =>
      html`<div class=${wrong ? 'paper none' : 'paper fd-checker'} style=${`width: ${wide[i]}px; height: ${high}px`}>${wrong ? html`<p>${wrong}</p>` : html`<img src=${src} alt=${item.title} draggable="false">`}${on}</div>`
    render(!known ? nothing : over ? paper(was, 0, this.over(is.src)) : html`<div class="both">${sides.map((side, i) => paper(side, i))}</div>`, this.world)
    this.hold.hidden = !known
    render((was ? ['Before', 'After'] : [ALONE[change.how]]).map((words) => html`<span>${words}</span>`), this.hold)
    this.fits(key, known ? { x: 0, y: 0, width: wide.reduce((sum, one) => sum + one, BETWEEN * (wide.length - 1)), height: high } : null)
    this.bar()
    this.brothers(item)
  }

  // fits shows all of a picture once it is known how large it is.
  fits(key, box) {
    this.box = box
    if (!box || this.sized === `${key} ${box.width}`) return
    this.sized = `${key} ${box.width}`
    requestAnimationFrame(() => this.whole(false))
  }

  // loaded learns the size of a picture that nobody has measured yet.
  loaded = ({ target }) => {
    const { item } = this
    if (!item?.file || item.width) return
    Object.assign(this.studio.files.find(item.key) ?? {}, { width: target.naturalWidth, height: target.naturalHeight })
    this.studio.draw()
  }

  // whole shows all of it, never larger than it is.
  whole(smooth = true) {
    const { box } = this
    if (box) this.stage.fit(box, { smooth, most: Math.max(1, Math.min(4, 480 / box.width)) })
  }

  bar() {
    const { studio, item } = this
    if (!item) return
    const keys = studio.items.map(({ key }) => key)
    const at = keys.indexOf(item.key)
    const { zoom } = this.stage.at
    this.view.style.setProperty('--zoom', zoom)
    this.view.toggleAttribute('data-dots', zoom >= 3) // so close, the dots themselves are what one looks at
    const tool = (icon, title, run, { keys: says, off = false } = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${says ?? nothing} ?disabled=${off} @click=${run}><fd-icon name=${icon} size="16"></fd-icon></button>`
    render(
      html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" data-tip="Back to all" data-keys="Escape" @click=${() => studio.close()}><fd-icon name="arrow-left" size="16"></fd-icon><span>${studio.called}</span></button>
        <small>${at >= 0 && keys.length > 1 ? `${at + 1} of ${keys.length}` : ''}</small>
        <span class="fd-spacer"></span>
        <div class="fd-tools">
          ${tool('chevron-left', 'The one before', () => studio.step(-1), { keys: 'ArrowLeft', off: at <= 0 })}
          ${tool('chevron-right', 'The next one', () => studio.step(1), { keys: 'ArrowRight', off: at < 0 || at === keys.length - 1 })}
          <hr>
          ${tool('zoom-out', 'Smaller', () => this.stage.zoomOut(), { keys: '-' })}
          <button type="button" class="fd-key zoom" data-variant="ghost" data-size="small" data-tip="All of it" data-keys="0" @click=${() => this.whole()}>${Math.round(zoom * 100)} %</button>
          ${tool('zoom-in', 'Larger', () => this.stage.zoomIn(), { keys: '+' })}
        </div>`,
      this.head,
    )
  }

  // brothers are the pictures that were drawn with this one, from the same words.
  brothers({ drawing, key }) {
    const { studio } = this
    const some = drawing ? studio.library.pictures.filter((one) => one.drawing.id === drawing.id) : []
    this.strip.hidden = some.length < 2
    render(
      some.length < 2
        ? nothing
        : html`<div class="fd-tools" role="group" aria-label="Drawn from the same words">${some.map(({ ref, picture }) => html`<button type="button" class="brother" aria-pressed=${String(ref === key || ref === this.against)} aria-label=${`Picture ${picture.n}`} data-tip=${`Picture ${picture.n}`} @click=${() => (this.against && ref !== key ? this.beside(ref) : studio.open(ref))}><img src=${`~own/${picture.small}`} alt=""></button>`)}</div>
            <button type="button" class="fd-key" data-variant="ghost" data-size="small" aria-pressed=${String(!!this.against)} @click=${() => this.beside(this.against ? null : some.find(({ ref }) => ref !== key).ref)}><fd-icon name="columns-2" size="14"></fd-icon>${this.against ? 'Only one' : 'Compare'}</button>`,
      this.strip,
    )
  }

  // beside holds the picture against another of its words, or lets that go.
  beside(key) {
    this.against = key
    this.split = 0.5
    this.draw()
  }

  // ---- the line between two pictures, and the part that is wanted

  slide = (event) => {
    this.drag(event, ({ x }) => (this.split = Math.min(1, Math.max(0, x))))
  }

  slides = (event) => {
    const by = { ArrowLeft: -0.02, ArrowRight: 0.02, Home: -1, End: 1 }[event.key]
    if (!by) return
    event.preventDefault()
    event.stopPropagation()
    this.split = Math.min(1, Math.max(0, this.split + by))
    this.draw()
  }

  carry = (event) => {
    const { making } = this.studio
    const from = this.at(event)
    const at = { ...making.how.at }
    this.drag(event, ({ x, y }) => this.moved({ x: at.x + x - from.x, y: at.y + y - from.y }))
  }

  carries = (event) => {
    const [x, y] = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key] ?? []
    if (x === undefined) return
    event.preventDefault()
    event.stopPropagation()
    const { at } = this.studio.making.how
    this.moved({ x: at.x + x, y: at.y + y })
  }

  // moved keeps the point about which the part lies where the part still fits in the picture.
  moved(at) {
    const { item, studio } = this
    const box = studio.making.box(item)
    const near = (value, side) => Math.min(1 - side / 2, Math.max(side / 2, value))
    studio.making.set({ at: { x: near(at.x, box.width / item.width), y: near(at.y, box.height / item.height) } })
  }

  // at is where on the picture the pointer is, from 0 to 1 both ways.
  at({ clientX, clientY }) {
    const { left, top, width, height } = this.world.querySelector('.paper').getBoundingClientRect()
    return { x: (clientX - left) / width, y: (clientY - top) / height }
  }

  drag(event, to) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const { currentTarget: el } = event
    el.focus({ preventScroll: true })
    el.setPointerCapture(event.pointerId)
    const move = (one) => {
      to(this.at(one))
      this.draw()
    }
    const up = () => el.removeEventListener('pointermove', move)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up, { once: true })
    el.addEventListener('pointercancel', up, { once: true })
  }

  // press does what a key says while one picture is open, and answers whether it did.
  press(keys) {
    const { studio } = this
    const does = {
      ArrowLeft: () => studio.step(-1),
      ArrowRight: () => studio.step(1),
      Escape: () => (this.against ? this.beside(null) : studio.close()),
      0: () => this.whole(),
      1: () => this.stage.zoomTo(1),
      '+': () => this.stage.zoomIn(),
      '=': () => this.stage.zoomIn(),
      '-': () => this.stage.zoomOut(),
    }[keys]
    does?.()
    return !!does
  }
}

const share = (part, all) => `${(part / all) * 100}%`
const place = ({ x, y, width, height }, all) => `left: ${share(x, all.width)}; top: ${share(y, all.height)}; width: ${share(width, all.width)}; height: ${share(height, all.height)}`
