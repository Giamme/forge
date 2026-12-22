// make-picture.js: a picture drawn again as an SVG: by the tracer, whose settings show at once, or by the person's AI. The
// picture and the drawing lie over each other, and what is made of it goes to one of the project's folders.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { colorsOf, recolor } from '../doc/colors.js'
import { Draft, Drawing } from '../doc/drawing.js'
import { isShape, viewOf } from '../doc/measure.js'
import { NORMAL } from '../trace/trace.js'
import { colorList, shows, TEXTS } from './colors.js'
import './compare.js'
import { add, isPicture } from './files.js'
import { both } from './looks.js'
import { addressOfCopy, forget, kindOf, pixelsOf, read, squareOf } from './pixels.js'
import { unlike } from './picture.js'
import { Tracing } from './tracing.js'
import { Where } from './where.js'
import { YOU } from './studio.js'
import { bytes, sizeWords } from './words.js'

const KINDS = [
  { value: 'drawing', title: 'Logo or illustration', said: 'a drawing' },
  { value: 'ink', title: 'One colour', said: 'one colour' },
  { value: 'lines', title: 'Lines, as strokes', said: 'lines' },
  { value: 'photo', title: 'Photo', said: 'a photo' },
  { value: 'pixels', title: 'Pixel art', said: 'pixel art' },
]
const MODES = [
  { value: 'before', title: 'Picture', keys: '1' },
  { value: 'wipe', title: 'Both', keys: '2' },
  { value: 'after', title: 'Drawing', keys: '3' },
  { value: 'lines', title: 'Outlines', keys: '4' },
]
const GROUNDS = [
  { value: 'auto', title: 'As it seems best' },
  { value: 'keep', title: 'Keep it' },
  { value: 'around', title: 'Cut it away around the drawing' },
  { value: 'all', title: 'Take its colour out everywhere' },
]
const LAYERS = [
  { value: 'stacked', title: 'Stacked' },
  { value: 'cut', title: 'Side by side' },
]
const INKS = [
  { value: 'auto', title: 'Auto' },
  { value: 'dark', title: 'Dark' },
  { value: 'light', title: 'Light' },
]
// What a kind can be told, in this order.
const TOLD = {
  drawing: ['colors', 'detail', 'smooth', 'corners', 'gradients', 'ground', 'layers'],
  photo: ['colors', 'detail', 'smooth', 'corners', 'layers'],
  ink: ['level', 'light', 'paint', 'detail', 'smooth', 'corners'],
  lines: ['level', 'light', 'paint', 'smooth', 'corners'],
  pixels: ['cell', 'colors'],
}
const stem = (name) => name.replace(/\.\w+$/, '')
const DIALS = {
  detail: { title: 'Detail', tip: 'How small a part may be' },
  smooth: { title: 'Smooth', tip: 'How much an edge is evened out' },
  corners: { title: 'Corners', tip: 'How readily a bend is a corner' },
  level: { title: 'Ink', tip: 'How readily something is ink' },
}

export class FromPicture {
  constructor(studio) {
    this.studio = studio
    this.where = new Where(studio)
    this.settings = { ...NORMAL }
    this.mode = 'wipe'
    this.zoom = 1
    this.tracing = new Tracing(
      () => studio.bridge.worker('./trace/worker.js', { name: 'tracer' }),
      (stage, share) => {
        if (this.busy) Object.assign(this.busy, { stage, share })
        studio.draw()
      },
    )
    this.clear()
  }

  clear() {
    this.tracing.stop()
    if (this.picture) forget(this.picture)
    this.picture = null
    this.name = ''
    this.result = null // what was made of it: {text, engine, kind, …} as trace.js says it
    this.seen = null // its text with the colours a person gave it, over the picture
    this.text = null // the same as it goes into the project
    this.swaps = new Map() // a colour that it has -> the one it gets
    this.busy = null // {stage, share}
    this.wrong = null
  }

  get compare() {
    return document.querySelector('#make svg-compare')
  }

  // begin takes a picture: a File, one of the project's, or one that was kept with what was made of it.
  async begin(from, { settings, result = null } = {}) {
    if (!from) return
    const picture = await read(from)
    this.clear()
    Object.assign(this, { picture, name: stem(picture.name), result })
    if (settings) this.settings = { ...NORMAL, ...settings }
    if (result) this.finish()
    else await this.trace()
    this.studio.draw()
  }

  get kind() {
    const { settings, picture } = this
    return settings.kind === 'auto' ? kindOf(picture) : settings.kind
  }

  // ---- what is made of it

  async trace() {
    const { studio, picture, kind, settings } = this
    this.busy ??= { stage: 'Looking at its colours', share: 0 }
    this.wrong = null
    studio.draw()
    try {
      const done = await this.tracing.trace(pixelsOf(picture, kind), { ...settings, kind })
      if (!done || picture !== this.picture) return // a newer order took its place
      this.result = { ...done, engine: 'tracer', settings }
      this.finish()
    } catch (error) {
      this.wrong = error.message
    }
    this.busy = null
    studio.draw()
  }

  // finish makes the drawing what the person said besides: its colours, and what it is where it goes.
  finish() {
    const { result, swaps, where } = this
    const draft = new Draft(new Drawing(result.text))
    for (const [from, to] of swaps) {
      const color = colorsOf(draft.drawing).find((one) => one.key === from)
      if (color) draft.do((change) => recolor(change, color, to))
    }
    this.seen = draft.drawing.text
    where.apart = result.kind === 'photo'
    this.text = where.fit(this.seen)
    if (result.off === undefined && ['drawing', 'photo', 'pixels'].includes(result.kind)) this.measure(result)
    this.studio.draw()
  }

  // measure sees how much of the picture the drawing does not show as it is.
  async measure(result) {
    result.off = null
    result.off = await unlike(result.text, pixelsOf(this.picture, 'photo'), result.gone).catch(() => null)
    this.studio.draw()
  }

  set(name, value) {
    if (this.settings[name] === value) return
    this.settings = { ...this.settings, [name]: value }
    this.trace()
  }

  // ---- what becomes of it

  put = (open) =>
    this.studio.attempt(async () => {
      const { studio, name, text, where } = this
      await add(studio, [{ name: name || 'drawing', text }], { folder: where.folder, title: `Draw ${name || 'a picture'} as an SVG`, open })
    })

  keep = () =>
    this.studio.attempt(async () => {
      const { studio, name, text, picture, result } = this
      studio.must()
      await studio.takes.add({ text, title: name || 'drawing', engine: result.engine, by: YOU, from: picture.path ?? picture.name, settings: result.settings, ...(picture.path ? {} : { picture: await addressOfCopy(picture) }) })
      studio.say('Kept', 'It waits under Results.')
      studio.draw()
    })

  // press is a key: whether it did something.
  press(keys) {
    const mode = MODES.find((one) => one.keys === keys)
    const { studio, compare } = this
    if (!compare) return false
    const { stage } = compare
    const run = {
      'Ctrl =': stage.zoomIn,
      'Ctrl +': stage.zoomIn,
      'Ctrl -': stage.zoomOut,
      'Shift 1': () => compare.fit(),
      'Ctrl 0': () => compare.fit(),
      'Shift 0': () => stage.zoomTo(1),
      'Ctrl Enter': () => this.text && !studio.locked && this.put(false),
    }[keys]
    if (!mode && !run) return false
    if (mode) this.mode = mode.value
    else run()
    studio.draw()
    return true
  }

  // ---- the settings

  left() {
    const { picture } = this
    if (!picture) return html`<p class="fd-caption about">The tracer turns logos, icons, sketches and pixel art into shapes that stay sharp at any size, on this computer and at once.</p>`
    return html`<div class="from">
        <span class="ground" data-checker data-ground="light"><img src=${picture.address} alt="" /></span>
        <div><b title=${picture.path ?? picture.name}>${picture.name}</b><small>${sizeWords(picture)}, ${bytes(picture.size)}</small></div>
        <button type="button" class="fd-tool" aria-label="Take another picture" data-tip="Take another picture" @click=${() => (this.clear(), this.studio.draw())}><fd-icon name="replace" size="15"></fd-icon></button>
      </div>
      ${this.told()}`
  }

  told() {
    const { settings, kind } = this
    const auto = { value: 'auto', title: `By itself: ${KINDS.find((one) => one.value === kindOf(this.picture)).said}` }
    const other = Object.keys(NORMAL).some((name) => settings[name] !== NORMAL[name])
    return html`<section class="fd-section">
      <h3>The tracer<span class="fd-spacer"></span>${other ? html`<button type="button" class="more" @click=${() => ((this.settings = { ...NORMAL }), this.trace())}>As at first</button>` : nothing}</h3>
      <div class="rows-of">
        <fd-select label="What the picture is" .options=${[auto, ...KINDS]} .value=${live(settings.kind)} @change=${({ detail }) => this.set('kind', detail.value)}></fd-select>
        ${TOLD[kind].map((name) => this.setting(name))}
      </div>
    </section>`
  }

  setting(name) {
    const { settings, kind } = this
    const value = settings[name]
    if (DIALS[name]) {
      const { title, tip } = DIALS[name]
      const say = ({ detail }) => this.set(name, detail.value / 100)
      return html`<div class="dial" data-tip=${tip}><span aria-hidden="true">${title}</span><fd-slider label=${`${title}: ${tip.toLowerCase()}`} min="0" max="100" step="5" .value=${live(Math.round(value * 100))} @input=${say} @change=${say}></fd-slider></div>`
    }
    if (name === 'colors') return html`<fd-number label="Colours" tip="How many colours it may have" placeholder=${kind === 'photo' ? '24' : 'All it has'} min="1" max="64" digits="0" clearable .value=${live(value || null)} @change=${({ detail }) => this.set('colors', detail.value ?? 0)}></fd-number>`
    if (name === 'cell') return html`<fd-number label="Square" tip="How many pixels wide a square is" placeholder=${`${squareOf(this.picture)}`} unit="px" min="1" max="512" digits="1" clearable .value=${live(value || null)} @change=${({ detail }) => this.set('cell', detail.value ?? 0)}></fd-number>`
    if (name === 'gradients') return html`<fd-switch label="Gradients, where a colour changes evenly" ?checked=${live(value)} @change=${({ detail }) => this.set('gradients', detail.value)}></fd-switch>`
    if (name === 'ground') return html`<label class="dial"><span>Ground</span><fd-select label="What becomes of its background" .options=${GROUNDS} .value=${live(value)} @change=${({ detail }) => this.set('ground', detail.value)}></fd-select></label>`
    if (name === 'layers') return html`<label class="dial" data-tip="Stacked, they lie on each other and leave no gaps. Side by side nothing lies beneath something else, as a cutter needs it."><span>Shapes</span><fd-segmented label="How the shapes lie" .options=${LAYERS} .value=${live(value)} @change=${({ detail }) => this.set('layers', detail.value)}></fd-segmented></label>`
    if (name === 'light') return html`<label class="dial" data-tip="Which part of the picture is the ink"><span>It is</span><fd-segmented label="Which part of the picture is the ink" .options=${INKS} .value=${live(value === null ? 'auto' : value ? 'light' : 'dark')} @change=${({ detail }) => this.set('light', { auto: null, dark: false, light: true }[detail.value])}></fd-segmented></label>`
    return html`<fd-color label="The colour of the ink" placeholder="Its own colour" clearable .resolve=${shows} .swatches=${[TEXTS]} .value=${live(value)} @change=${({ detail }) => this.set('paint', detail.value)}></fd-color>`
  }

  // ---- the picture and the drawing

  middle() {
    const { studio, picture, seen, busy, wrong, mode, zoom } = this
    if (!picture) return this.pick()
    return html`<svg-compare
        data-ground=${studio.ground}
        ?data-checker=${studio.checker}
        .mode=${seen ? mode : 'before'}
        .what=${{ name: picture.address, before: picture.address, after: seen && { text: seen }, width: picture.width, height: picture.height }}
        @zoom=${({ detail }) => ((this.zoom = detail.zoom), studio.draw())}
      ></svg-compare>
      <div class="high">
        ${busy ? html`<div class="strip" data-late role="status"><fd-progress value=${busy.share || nothing} label="How far it is"></fd-progress><span>${busy.stage}</span></div>` : nothing}
        ${wrong ? html`<div class="strip" role="alert"><fd-lamp state="red"></fd-lamp><span>${wrong}</span></div>` : nothing}
      </div>
      <div class="low"><div class="fd-float" role="toolbar" aria-label="What to see">
        <fd-segmented label="What to see" .options=${MODES} .value=${live(mode)} ?disabled=${!seen} @change=${({ detail }) => ((this.mode = detail.value), studio.draw())}></fd-segmented>
        <i class="split"></i>
        <button type="button" class="fd-tool" aria-pressed=${studio.checker} aria-label="Show where it is see-through" data-tip="Show where it is see-through" data-keys="Shift C" @click=${() => studio.check()}><fd-icon name="eye" size="16"></fd-icon></button>
        <button type="button" class="fd-tool" aria-pressed=${studio.ground === 'dark'} aria-label="On a dark ground" data-tip=${studio.ground === 'dark' ? 'On light' : 'On dark'} data-keys="D" @click=${() => studio.turn()}><fd-icon name=${studio.ground === 'dark' ? 'moon' : 'sun'} size="16"></fd-icon></button>
        <button type="button" class="fd-key zoom" data-variant="ghost" aria-haspopup="menu" aria-label="Zoom" @click=${(event) => this.zooms(event.currentTarget)}>${Math.round(zoom * 100)} %</button>
      </div></div>`
  }

  zooms(at) {
    const { compare, studio } = this
    const { stage } = compare
    studio.bridge.menu(at, [
      { title: 'Zoom in', icon: 'zoom-in', keys: 'Ctrl =', run: stage.zoomIn },
      { title: 'Zoom out', icon: 'zoom-out', keys: 'Ctrl -', run: stage.zoomOut },
      { title: 'All of it', icon: 'maximize', keys: 'Shift 1', run: () => compare.fit() },
      { title: 'Its own size', icon: 'scan', keys: 'Shift 0', run: () => stage.zoomTo(1) },
    ])
  }

  // pick asks which picture.
  pick() {
    const { studio } = this
    const { pictures } = studio.library
    const chosen = ({ target }) => {
      const [file] = [...target.files].filter(isPicture)
      target.value = ''
      if (file) studio.attempt(() => this.begin(file))
    }
    return html`<div class="picking"><div>
      <label class="zone">
        <fd-icon name="image-plus" size="26"></fd-icon>
        <h1>Which picture?</h1>
        <p>Let go of one here, or paste it: a PNG, JPEG, WebP, GIF or AVIF.</p>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" @change=${chosen} />
        <span class="fd-key" data-variant="primary">Choose a file</span>
      </label>
      ${pictures.length
        ? html`<h2>In the project</h2>
            <div class="thumbs">${repeat(pictures.slice(0, 60), (one) => one.path, (one) => html`<button type="button" data-tip=${one.path} aria-label=${one.path} @click=${() => studio.attempt(() => this.begin(one))}><span class="ground" data-checker data-ground="light"><img src=${`${one.href}?v=${one.modified}`} alt="" loading="lazy" /></span><small>${one.path.split('/').at(-1)}</small></button>`)}</div>
            ${pictures.length > 60 ? html`<button type="button" class="more" @click=${() => ((studio.shelf = { kind: 'pictures' }), studio.go('gallery'))}>All ${pictures.length}</button>` : nothing}`
        : nothing}
    </div></div>`
  }

  // ---- what came of it

  right() {
    const { studio, picture, text, result, name, where, seen } = this
    if (!picture) return nothing
    const head = html`<div class="fd-pane-head"><input class="title" aria-label="Its name" ?readonly=${studio.locked} .value=${live(name)} @keydown=${(event) => this.key(event)} @change=${({ target }) => ((this.name = target.value.trim() || stem(picture.name)), studio.draw())} /></div>`
    if (!text) return html`${head}<div class="fd-scroll"><p class="fd-caption about">${this.busy ? 'What is made of it shows here.' : 'Nothing could be made of it.'}</p></div>`
    const drawing = new Drawing(text)
    const shapes = [...drawing.elements.values()].filter(isShape).length
    const colors = colorsOf(new Drawing(seen))
    const size = new Blob([text]).size
    const write = (color, to, moving) => {
      const [from] = [...this.swaps].find(([, now]) => now.toLowerCase() === color.key) ?? [color.key]
      if (!moving) this.swaps.set(from, to)
      this.finish()
    }
    return html`${head}
      <div class="fd-scroll">
        ${both((scheme) => ({ text, scheme }))}
        <div class="keys">
          <button type="button" class="fd-key" data-variant="primary" data-tip=${`Put it into ${where.folder || 'the project’s own folder'}`} data-keys="Ctrl Enter" ?disabled=${studio.locked} @click=${() => this.put(false)}><fd-icon name="folder-input" size="14"></fd-icon>Add to project</button>
          <button type="button" class="fd-key" data-tip="Put it into the project and open it" ?disabled=${studio.locked} @click=${() => this.put(true)}><fd-icon name="square-pen" size="14"></fd-icon>Edit it</button>
        </div>
        ${where.view(() => this.finish(), seen ? { own: `As the picture is, ${sizeWords(viewOf(new Drawing(seen)))}` } : {})}
        <section class="fd-section"><dl class="facts">
          <dt>File</dt><dd>${bytes(size)}<small>the picture: ${bytes(picture.size)}</small></dd>
          <dt>Shapes</dt><dd>${shapes}</dd>
          ${result.off || result.off === 0 ? html`<dt>Differs in</dt><dd>${result.off < 0.0005 ? 'nothing one sees' : `${(result.off * 100).toFixed(result.off < 0.1 ? 1 : 0)} % of the picture`}</dd>` : nothing}
        </dl></section>
        ${colors.length
          ? html`<section class="fd-section"><h3>${colors.length === 1 ? 'Colour' : 'Colours'}<span class="fd-spacer"></span>${this.swaps.size ? html`<button type="button" class="more" @click=${() => (this.swaps.clear(), this.finish())}>As drawn</button>` : nothing}</h3>
              ${colorList(colors.map((color) => ({ ...color, note: `${color.count}×` })), { readOnly: studio.locked, write, most: this.all ? 200 : 8, more: () => ((this.all = true), studio.draw()) })}</section>`
          : nothing}
        <div class="keys">
          <button type="button" class="fd-key" data-size="small" ?disabled=${studio.locked} @click=${this.keep}><fd-icon name="bookmark" size="13"></fd-icon>Keep for later</button>
          <button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(async () => (await studio.bridge.ui.copy({ text: text.trim() }), studio.say('Copied')))}><fd-icon name="copy" size="13"></fd-icon>Copy the SVG</button>
        </div>
      </div>`
  }

  key(event) {
    if (event.key === 'Escape') event.target.value = this.name
    else if (event.key !== 'Enter') return
    event.target.blur()
    event.preventDefault()
    event.stopPropagation()
  }
}
