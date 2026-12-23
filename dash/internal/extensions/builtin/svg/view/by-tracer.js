// by-tracer.js: a picture drawn again by the tracer: at once, and anew with every setting.
import { html, live, nothing } from '../~kit/html.js'
import { NORMAL } from '../trace/trace.js'
import { shows, TEXTS } from './colors.js'
import { unlike } from './picture.js'
import { kindOf, pixelsOf, squareOf } from './pixels.js'
import { Tracing } from './tracing.js'

const KINDS = [
  { value: 'drawing', title: 'Logo or illustration', said: 'a drawing' },
  { value: 'ink', title: 'One colour', said: 'one colour' },
  { value: 'lines', title: 'Lines, as strokes', said: 'lines' },
  { value: 'photo', title: 'Photo', said: 'a photo' },
  { value: 'pixels', title: 'Pixel art', said: 'pixel art' },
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
const DIALS = {
  detail: { title: 'Detail', tip: 'How small a part may be' },
  smooth: { title: 'Smooth', tip: 'How much an edge is evened out' },
  corners: { title: 'Corners', tip: 'How readily a bend is a corner' },
  level: { title: 'Ink', tip: 'How readily something is ink' },
}

export class ByTracer {
  // page is the page that has the picture (make-picture.js).
  constructor(page) {
    this.page = page
    this.settings = { ...NORMAL }
    this.swaps = new Map() // a colour that the drawing has -> the one it gets
    const { studio } = page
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
    this.result = null // what it made: {text, engine, kind, off (the share of the picture that looks another), …}
    this.swaps.clear()
    this.busy = null // {stage, share}
    this.wrong = null
  }

  // begin takes the page's picture; take is a result that it made of that before, whose settings go on.
  begin(take) {
    if (take?.engine === 'tracer') this.settings = { ...NORMAL, ...take.settings }
    return this.trace()
  }

  get kind() {
    const { settings, page } = this
    return settings.kind === 'auto' ? kindOf(page.picture) : settings.kind
  }

  async trace() {
    const { page, kind, settings } = this
    const { picture } = page
    this.busy ??= { stage: 'Looking at its colours', share: 0 }
    this.wrong = null
    page.studio.draw()
    try {
      const done = await this.tracing.trace(pixelsOf(picture, kind), { ...settings, kind })
      if (!done || picture !== page.picture) return // a newer order took its place
      this.result = { ...done, engine: 'tracer', settings }
      page.finish()
      if (['drawing', 'photo', 'pixels'].includes(kind)) this.measure(this.result)
    } catch (error) {
      this.wrong = error.message
    }
    this.busy = null
    page.studio.draw()
  }

  // measure sees how much of the picture the drawing does not show as it is.
  async measure(result) {
    const { picture, studio } = this.page
    result.off = await unlike(result.text, pixelsOf(picture, 'photo'), result.gone).catch(() => null)
    studio.draw()
  }

  set(name, value) {
    if (this.settings[name] === value) return
    this.settings = { ...this.settings, [name]: value }
    this.trace()
  }

  // ---- what one tells it

  left() {
    const { settings, kind, page } = this
    const auto = { value: 'auto', title: `By itself: ${KINDS.find((one) => one.value === kindOf(page.picture)).said}` }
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
    const { settings, kind, page } = this
    const value = settings[name]
    if (DIALS[name]) {
      const { title, tip } = DIALS[name]
      const say = ({ detail }) => this.set(name, detail.value / 100)
      return html`<div class="dial" data-tip=${tip}><span aria-hidden="true">${title}</span><fd-slider label=${`${title}: ${tip.toLowerCase()}`} min="0" max="100" step="5" .value=${live(Math.round(value * 100))} @input=${say} @change=${say}></fd-slider></div>`
    }
    if (name === 'colors') return html`<fd-number label="Colours" tip="How many colours it may have" placeholder=${kind === 'photo' ? '24' : 'All it has'} min="1" max="64" digits="0" clearable .value=${live(value || null)} @change=${({ detail }) => this.set('colors', detail.value ?? 0)}></fd-number>`
    if (name === 'cell') return html`<fd-number label="Square" tip="How many pixels wide a square is" placeholder=${`${squareOf(page.picture)}`} unit="px" min="1" max="512" digits="1" clearable .value=${live(value || null)} @change=${({ detail }) => this.set('cell', detail.value ?? 0)}></fd-number>`
    if (name === 'gradients') return html`<fd-switch label="Gradients, where a colour changes evenly" ?checked=${live(value)} @change=${({ detail }) => this.set('gradients', detail.value)}></fd-switch>`
    if (name === 'ground') return html`<label class="dial"><span>Ground</span><fd-select label="What becomes of its background" .options=${GROUNDS} .value=${live(value)} @change=${({ detail }) => this.set('ground', detail.value)}></fd-select></label>`
    if (name === 'layers') return html`<label class="dial" data-tip="Stacked, they lie on each other and leave no gaps. Side by side nothing lies beneath something else, as a cutter needs it."><span>Shapes</span><fd-segmented label="How the shapes lie" .options=${LAYERS} .value=${live(value)} @change=${({ detail }) => this.set('layers', detail.value)}></fd-segmented></label>`
    if (name === 'light') return html`<label class="dial" data-tip="Which part of the picture is the ink"><span>It is</span><fd-segmented label="Which part of the picture is the ink" .options=${INKS} .value=${live(value === null ? 'auto' : value ? 'light' : 'dark')} @change=${({ detail }) => this.set('light', { auto: null, dark: false, light: true }[detail.value])}></fd-segmented></label>`
    return html`<fd-color label="The colour of the ink" placeholder="Its own colour" clearable .resolve=${shows} .swatches=${[TEXTS]} .value=${live(value)} @change=${({ detail }) => this.set('paint', detail.value)}></fd-color>`
  }

  // strip says over the picture how far it is.
  strip() {
    const { busy, wrong, result } = this
    if (wrong) return html`<div class="strip" role="alert"><fd-lamp state="red" decorative></fd-lamp><span>${wrong}</span></div>`
    if (!busy && result && !result.shapes) return html`<div class="strip" role="status"><fd-lamp state="hollow-amber" decorative></fd-lamp><span>It found nothing to draw in this picture</span></div>`
    return busy ? html`<div class="strip" data-late role="status"><fd-progress value=${busy.share || nothing} label="How far it is"></fd-progress><span>${busy.stage}</span></div>` : nothing
  }

  // facts are what is worth saying of the drawing besides what every drawing has.
  facts() {
    const { off } = this.result
    return off || off === 0 ? html`<dt>Differs in</dt><dd>${off < 0.0005 ? 'nothing one sees' : `${(off * 100).toFixed(off < 0.1 ? 1 : 0)} % of the picture`}</dd>` : nothing
  }
}
