// paints.js: what a box is painted with, in the right pane: the gradients and pictures over its colour, the first in
// front, and its shadows and blurs. Each has a row, and a press on it opens beside the pane what can be said of that one.
import { rgba } from '../~kit/controls.js'
import { html, live, nothing, render, repeat, typing } from '../~kit/html.js'
import '../~kit/ramp.js'
import { inCss } from '../doc/addresses.js'
import { FIRST, split } from '../doc/css.js'
import { addressOf, within } from '../doc/edit.js'
import { PICTURE } from '../doc/library.js'
import * as paint from '../doc/paint.js'
import { namesIn, valueIn } from '../doc/tokens.js'
import { aliasOf, UNITS } from './fields.js'
import { focus } from './finer.js'
import { askFiles, takeIn } from './files.js'
import { seen } from './ground.js'
import { Library } from './library.js'
import { keepPictures } from './pictures.js'

const KINDS = [
  { value: 'linear', title: 'Linear' },
  { value: 'radial', title: 'Radial' },
  { value: 'conic', title: 'Conic' },
]
const FITS = [
  { value: 'cover', title: 'Cover' },
  { value: 'contain', title: 'Contain' },
  { value: 'stretch', title: 'Stretch' },
  { value: 'tile', title: 'Tile' },
]
const NINE = [0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => [x, y]))
const spotName = ([x, y]) => `${['Top', 'Middle', 'Bottom'][y * 2]} ${['left', 'centre', 'right'][x * 2]}`
const SHADOWS = [
  { title: 'Small shadow', text: '0 1px 2px rgba(0, 0, 0, 0.12)' },
  { title: 'Medium shadow', text: '0 4px 12px rgba(0, 0, 0, 0.14)' },
  { title: 'Large shadow', text: '0 16px 40px rgba(0, 0, 0, 0.2)' },
  { title: 'Inner shadow', text: 'inset 0 1px 3px rgba(0, 0, 0, 0.25)' },
]
const BLURS = { filter: 'Blur', 'backdrop-filter': 'Blur behind it' }
const LETTERS = '-webkit-text-fill-color' // see-through letters show what is behind them, and keep their colour for later
const FEW = 12 // tokens in a menu

const round = (n, digits = 0) => Number(n.toFixed(digits))
const lower = (words) => words[0].toLowerCase() + words.slice(1)
const nameOf = (address) => {
  const [name] = address.split('/').at(-1).split(/[?#]/)
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

export class Paints {
  constructor(inspector) {
    this.inspector = inspector
    this.at = null // the row that is open: {name, i}, name being the property its list stands in
    this.about = '' // what was picked when it was opened
    this.stop = 0 // which colour of a gradient is picked
    this.texted = false // whether what is picked is a text
    this.library = new Library(inspector.studio) // the project's own pictures
  }

  get studio() {
    return this.inspector.studio
  }
  get fields() {
    return this.inspector.fields
  }

  // ---- the lists

  // list is what the things picked are painted with, as doc/paint.js reads it; null when they have not the same.
  list(name) {
    const { fields } = this
    const now = fields.look(name === 'background' ? 'background-image' : name)
    if (now.mixed) return null
    if (name === 'background') {
      const of = (part) => {
        const one = fields.look(`background-${part}`)
        return now.said === null ? one.shown : one.said
      }
      return paint.readLayers(of, (word) => fields.shows(word))
    }
    // The shadow of a text comes from what it stands in, too, and is said there.
    // One that is put together of words that only a class library knows is what it comes to, without those that show nothing.
    const isPut = !!now.said && namesIn(now.said).some((token) => !this.studio.tokens.list.some((one) => one.name === token))
    if (isPut && name.endsWith('-shadow')) return paint.readShadows(now.shown).filter(({ shadow }) => shadow && (rgba(shadow.color)?.[3] ?? 1) > 0)
    const text = now.said ?? (name === 'text-shadow' ? null : now.shown)
    if (name in BLURS) {
      const blur = paint.readBlur(isPut ? now.shown : text)
      return blur === null ? [] : [{ text, blur }]
    }
    return paint.readShadows(text)
  }

  // values are the properties that say a list.
  values(name, list) {
    const { fields } = this
    if (name in BLURS) return { [name]: paint.writeBlur(fields.look(name).said, list[0]?.blur ?? null) ?? fields.gone(name, 'none') }
    if (name !== 'background') return { [name]: paint.writeShadows(list) ?? fields.gone(name, 'none') }
    const values = paint.writeLayers(list)
    for (const [one, value] of Object.entries(values)) values[one] = value ?? fields.gone(one, FIRST[one] ?? 'normal')
    const letters = list.some((layer) => layer.clip === 'text')
    if (letters || fields.look(LETTERS).said === 'transparent') values[LETTERS] = letters ? 'transparent' : fields.gone(LETTERS, 'currentcolor')
    // Below a page that is lower than its window, a gradient or a picture would begin again.
    return list.length ? { ...values, ...this.inspector.tall() } : values
  }

  // write says a list anew. moving is while a control moves: it shows then, and is kept once. added are files that came
  // into the board's folder for it.
  write(name, title, list, { moving = false, added = [] } = {}) {
    const { studio, fields } = this
    const values = this.values(name, list)
    if (!added.length) return fields.set(title, values, moving)
    return studio.adjust(title, (draft, items) => {
      draft.assets.push(...added)
      studio.dress(draft, values, items)
    })
  }

  // add puts one in front of the others, and opens it.
  add(name, title, ...ones) {
    this.write(name, title, [...ones, ...(this.list(name) ?? [])])
    this.studio.now()
    this.open(name, 0)
  }

  drop(name, i) {
    const list = this.list(name)
    this.write(name, `Take away: ${lower(list ? this.words(name, list[i]).title : 'what is not the same')}`, list ? list.toSpliced(i, 1) : [])
  }

  // ---- what stands in the pane

  // fill is the section of what fills a box: its layers, its colour, and how much of what is behind it shows.
  fill({ drawings = false, texted = false }) {
    const { fields, inspector } = this
    this.texted = texted
    const colors = drawings
      ? html`${fields.color('color', { label: 'Drawing colour', clears: false })}${fields.number(['stroke-width'], { icon: 'line-squiggle', tip: 'Line width', step: 0.25, min: 0, title: 'Set the line width' })}`
      : fields.color('background-color', { label: 'Fill colour' })
    return inspector.part(
      'Fill',
      () => html`${drawings ? nothing : this.rows('background')}
        <div class="fd-props">
          ${colors}
          ${fields.number(['opacity'], { icon: 'blend', tip: 'Opacity', unit: '%', min: 0, max: 100, from: (shown) => parseFloat(shown) * 100, to: (n) => String(round(n / 100, 2)), clears: null, title: 'Set the opacity' })}
        </div>`,
      { keys: drawings ? nothing : this.plus('Add a gradient or a picture', (at) => this.offerFill(at)) },
    )
  }

  effects({ texted = false }) {
    const names = ['box-shadow', ...(texted ? ['text-shadow'] : []), 'filter', 'backdrop-filter']
    return this.inspector.part('Shadow and blur', () => html`${names.map((name) => this.rows(name))}`, { keys: this.plus('Add a shadow or a blur', (at) => this.offerEffect(at, texted)) })
  }

  plus = (title, offer) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} ?disabled=${this.studio.readOnly} @click=${(event) => offer(event.currentTarget)}><fd-icon name="plus" size="15"></fd-icon></button>`

  minus = (title, run) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip="Take it away" ?disabled=${this.studio.readOnly} @click=${run}><fd-icon name="minus" size="15"></fd-icon></button>`

  rows(name) {
    const list = this.list(name)
    if (!list) return html`<div class="paint"><span class="paint-open"><i class="paint-swatch"></i><span>Mixed</span></span>${this.minus('Take them away from each', () => this.drop(name))}</div>`
    return list.map((one, i) => {
      const { title, detail = '', swatch } = this.words(name, one)
      const open = this.at?.name === name && this.at.i === i && this.at.gallery !== 'new'
      return html`<div class="paint" ?data-open=${open}>
        <button type="button" class="paint-open" data-paint=${`${name} ${i}`} aria-haspopup="dialog" aria-expanded=${open}
          @pointerdown=${() => (this.shut = open)} @click=${(event) => (this.shut && event.detail ? (this.shut = false) : this.open(name, i, { focus: !event.detail }))}
          @keydown=${(event) => {
            if (!/^(Delete|Backspace)$/.test(event.key) || this.studio.readOnly) return
            event.preventDefault()
            event.stopPropagation()
            this.drop(name, i)
          }}>${swatch}<span>${title}</span>${detail ? html`<small>${detail}</small>` : nothing}</button>
        ${this.minus(`Take away: ${lower(title)}`, () => this.drop(name, i))}
      </div>`
    })
  }

  // words are what a row says of one.
  words(name, { text, gradient, address, shadow, blur }) {
    const chip = (style) => html`<i class="paint-swatch"><i style=${style}></i></i>`
    const token = aliasOf(text)
    if (name in BLURS) return { title: BLURS[name], detail: typeof blur === 'number' ? `${round(blur, 2)} px` : blur, swatch: html`<fd-icon name=${name === 'filter' ? 'droplet' : 'droplets'} size="14"></fd-icon>` }
    if (name === 'background') {
      const title = token ? token.slice(2) : gradient ? `${KINDS.find(({ value }) => value === gradient.kind).title} gradient` : address === null ? text : /^data:/i.test(address) ? 'A picture' : nameOf(address)
      return { title, swatch: chip(`background: ${this.loads(text)} center / cover`) }
    }
    const title = token ? token.slice(2) : name === 'text-shadow' ? 'Shadow of the text' : shadow?.inset ? 'Inner shadow' : shadow ? 'Drop shadow' : text
    const [{ shadow: first } = {}] = shadow ? [{ shadow }] : paint.readShadows(this.fields.shows(text))
    return { title, detail: shadow ? [shadow.x, shadow.y, shadow.blur].map((n) => (typeof n === 'number' ? round(n, 1) : n)).join(' ') : '', swatch: chip(`background: ${first ? this.ink(first.color) : 'none'}`) }
  }

  // loads is a value as this page shows it: with what its tokens stand for, and its addresses from here.
  loads(text) {
    const [{ file }] = this.fields.items
    const { board } = this.studio
    return inCss(this.fields.shows(text), (address) => {
      const path = within(file, address)
      return path === null ? address : board.address(path)
    })
  }

  ink = (color) => this.fields.shows(/^currentcolor$/i.test(color) ? this.fields.look('color').shown : color)

  // ---- what there is to add

  offerFill(at) {
    const { studio, fields } = this
    const tokens = fields.tokens(['gradient']).slice(0, FEW)
    studio.bridge.menu(at, [
      { title: 'Gradient', icon: 'blend', run: () => this.add('background', 'Add a gradient', this.first()) },
      { title: 'Picture', icon: 'image', run: () => this.open('background', 0, { gallery: 'new', anchor: at.closest('.fd-section') }) },
      ...(tokens.length ? [null] : []),
      ...tokens.map(({ name }) => ({ title: name.slice(2), icon: 'diamond', run: () => this.add('background', `Fill it with ${name.slice(2)}`, paint.layerOf(`var(${name})`)) })),
    ])
  }

  // first is what a gradient begins as: a shade over what fills the box. In an empty one it goes from the board's strongest
  // colour to nothing, and in the letters of a text to their own colour.
  first() {
    const { fields } = this
    const [r, g, b, a] = rgba(fields.look('background-color').shown) ?? [0, 0, 0, 0]
    if (a || this.list('background')?.length) return paint.layerOf(a && r * 0.3 + g * 0.6 + b * 0.1 < 90 ? 'linear-gradient(180deg, #ffffff40, #ffffff00)' : 'linear-gradient(180deg, #00000000, #00000040)')
    const token = fields.tokens(['color']).find(({ name }) => /accent|brand|primary/.test(name))
    const strong = token?.use ?? '#2f5fd0'
    return this.texted ? { ...paint.layerOf(`linear-gradient(90deg, ${strong}, currentcolor)`), clip: 'text' } : paint.layerOf(`linear-gradient(180deg, ${strong}, transparent)`)
  }

  offerEffect(at, texted) {
    const { studio, fields } = this
    const tokens = fields.tokens(['shadow']).slice(0, FEW)
    const blurs = Object.keys(BLURS).filter((name) => !this.list(name)?.length)
    studio.bridge.menu(at, [
      ...SHADOWS.map(({ title, text }) => ({ title, icon: 'square-stack', run: () => this.add('box-shadow', `Add a ${lower(title)}`, paint.shadowOf(text)) })),
      ...(texted ? [{ title: 'Shadow of the text', icon: 'type', run: () => this.add('text-shadow', 'Add a shadow to the text', paint.shadowOf('0 1px 2px rgba(0, 0, 0, 0.3)')) }] : []),
      ...(blurs.length ? [null] : []),
      ...blurs.map((name) => ({ title: BLURS[name], icon: name === 'filter' ? 'droplet' : 'droplets', run: () => this.add(name, name === 'filter' ? 'Blur it' : 'Blur what is behind it', { blur: name === 'filter' ? 4 : 12 }) })),
      ...(tokens.length ? [null] : []),
      ...tokens.map(({ name }) => ({ title: name.slice(2), icon: 'diamond', run: () => this.add('box-shadow', `Give it ${name.slice(2)}`, paint.shadowOf(`var(${name})`)) })),
    ])
  }

  // ---- what is open beside the pane

  get popover() {
    if (!this.panel) {
      this.panel = Object.assign(document.createElement('fd-popover'), { className: 'paint-editor' })
      this.panel.setAttribute('role', 'dialog')
      this.panel.addEventListener('close', () => {
        if (!this.at) return
        this.at = null
        this.studio.draw()
      })
      document.body.append(this.panel)
    }
    return this.panel
  }

  // open shows one of a list; gallery, the pictures to choose from: for that one, or 'new' for one in front of them all.
  open(name, i, { gallery = null, anchor = null, focus = false } = {}) {
    this.at = { name, i, gallery, anchor }
    this.about = this.inspector.about
    this.stop = 0
    this.draw()
    if (!this.at) return
    this.place()
    if (focus) this.popover.querySelector('button:not(:disabled), input:not(:disabled)')?.focus()
    this.studio.draw()
  }

  place() {
    const { name, i, anchor } = this.at
    this.popover.open(anchor ?? this.inspector.el.querySelector(`[data-paint="${name} ${i}"]`) ?? this.inspector.el, { side: 'left', gap: 14 })
    this.high = this.popover.offsetHeight
  }

  close() {
    this.at = null
    this.panel?.close()
    this.studio.draw()
  }

  // draw is called whenever the pane is drawn: what is open follows, and goes when what it is about is gone.
  draw() {
    const { at } = this
    if (!at) return
    const { popover } = this
    const list = this.inspector.about === this.about ? (this.list(at.name) ?? []) : null
    if (!list || (!at.gallery && !list[at.i])) return this.close()
    render(this.editor(at, list), popover)
    popover.setAttribute('aria-label', at.gallery ? 'A picture' : this.words(at.name, list[at.i]).title)
    if (popover.opened && popover.offsetHeight !== this.high) this.place()
  }

  editor({ name, i, gallery }, list) {
    if (gallery) return this.gallery()
    const one = list[i]
    const { title } = this.words(name, one)
    const move = (to) => {
      this.at.i = to
      this.write(name, `Move ${lower(title)} ${to < i ? 'forward' : 'back'}`, list.toSpliced(i, 1).toSpliced(to, 0, one))
    }
    const { key } = this.inspector
    const body = aliasOf(one.text) ? this.token : one.gradient ? this.gradient : one.address ? this.picture : one.shadow ? this.shadow : name in BLURS ? this.blur : this.raw
    return html`<header>
        <b>${title}</b>
        ${list.length > 1 ? html`${key('Bring it forward', 'arrow-up', () => move(i - 1), { off: !i })}${key('Send it back', 'arrow-down', () => move(i + 1), { off: i === list.length - 1 })}` : nothing}
      </header>
      ${body.call(this, name, list, i)}`
  }

  // number is a field of a number that is no style of its own, but a part of one.
  number = ({ label = nothing, icon = nothing, tip, unit = nothing, units = nothing, min = nothing, max = nothing, step = nothing, digits = nothing, value }, say) => html`<fd-number
    label=${label} icon=${icon} tip=${tip} unit=${unit} units=${units} min=${min} max=${max} step=${step} digits=${digits} ?disabled=${this.studio.readOnly}
    .value=${live(value)} @input=${({ detail }) => say(detail.value, true)} @change=${({ detail }) => say(detail.value, false)}></fd-number>`

  color = (label, value, say, wide = true) => html`<fd-color class=${wide ? 'fd-wide' : ''} label=${label} ?disabled=${this.studio.readOnly} .resolve=${this.ink} .swatches=${this.fields.swatches()}
    .value=${live(value)} @input=${({ detail }) => detail.value && say(detail.value, true)} @change=${({ detail }) => detail.value && say(detail.value, false)}></fd-color>`

  // ---- a gradient

  gradient(name, list, i) {
    const { studio, fields, inspector } = this
    const layer = list[i]
    const { gradient } = layer
    const { stops } = gradient
    const at = Math.min(this.stop, stops.length - 1)
    const one = stops[at]
    const say = (next, moving = false) => this.write(name, 'Change a gradient', list.with(i, { ...layer, text: paint.writeGradient(next) }), { moving })
    // Which colour is picked follows it when it goes past another.
    const place = (next, moving) => {
      this.stop = paint.inOrder(next).indexOf(next[at])
      say({ ...gradient, stops: paint.placed(next) }, moving)
    }
    const pull = ({ detail: { value, at: k, back } }, moving) => {
      this.stop = paint.inOrder(value).indexOf(value[k])
      if (back) studio.preview(null)
      else say({ ...gradient, stops: paint.placed(value) }, moving)
    }
    const [{ view, key }] = fields.items
    const angle = round(paint.angleOf(gradient, view.box(key) ?? undefined), 1)
    const middle = paint.middleOf(gradient)
    const { kind } = gradient
    return html`
      <div class="line">
        <fd-segmented class="fd-grow" label="Kind of gradient" .options=${KINDS} ?disabled=${studio.readOnly} .value=${live(kind)} @change=${({ detail }) => say(paint.madeInto(gradient, detail.value))}></fd-segmented>
        ${inspector.key('Turn its colours round', 'arrow-right-left', () => ((this.stop = stops.length - 1 - at), say({ ...gradient, stops: paint.placed(stops.map((stop) => ({ ...stop, at: 1 - stop.at })).reverse()) })))}
      </div>
      <fd-ramp label="Colours of the gradient" ?disabled=${studio.readOnly} .resolve=${this.ink} .space=${gradient.space} .stops=${stops} .at=${live(at)}
        @pick=${({ detail }) => ((this.stop = detail.value), studio.draw())} @input=${(event) => pull(event, true)} @change=${(event) => pull(event, false)}></fd-ramp>
      <div class="stop">
        ${this.color('Colour there', one.color, (color, moving) => say({ ...gradient, stops: stops.with(at, { ...one, color }) }, moving), false)}
        ${this.number({ tip: 'Where it is on the way', unit: '%', digits: 0, value: round(one.at * 100) }, (to, moving) => place(stops.with(at, { ...one, at: to / 100 }), moving))}
        ${inspector.key('Take this colour out', 'minus', () => ((this.stop = Math.max(0, at - 1)), say({ ...gradient, stops: paint.placed(stops.toSpliced(at, 1)) })), { off: stops.length < 3 })}
      </div>
      <div class="fd-props">
        ${kind === 'radial'
          ? html`<fd-segmented class="fd-wide" label="Its shape" .options=${[{ value: 'ellipse', title: 'As the box' }, { value: 'circle', title: 'Circle' }]} ?disabled=${studio.readOnly} .value=${live(paint.isCircle(gradient) ? 'circle' : 'ellipse')} @change=${({ detail }) => say(paint.rounded(gradient, detail.value === 'circle'))}></fd-segmented>`
          : html`${this.number({ icon: 'rotate-cw', tip: kind === 'linear' ? 'Which way it goes, from the top' : 'Where it begins, from the top', unit: '°', digits: 1, value: angle }, (to, moving) => say(paint.turned(gradient, to), moving))}
              <div class="fd-tools">${[['To the top', 'arrow-up', 0], ['To the right', 'arrow-right', 90], ['To the bottom', 'arrow-down', 180], ['To the left', 'arrow-left', 270]].map(([title, icon, to]) => inspector.key(title, icon, () => say(paint.turned(gradient, to)), { on: angle === to }))}</div>`}
        ${kind === 'linear' ? nothing : middle ? ['X', 'Y'].map((label, axis) => this.number({ label, tip: axis ? 'Its middle, from the top' : 'Its middle, from the left', unit: '%', digits: 1, value: round(middle[axis] * 100, 1) }, (to, moving) => say(paint.moved(gradient, middle.with(axis, to / 100)), moving))) : nothing}
        <fd-switch class="fd-wide" label="Again and again" ?checked=${live(gradient.repeats)} ?disabled=${studio.readOnly} @change=${({ detail }) => say({ ...gradient, repeats: detail.value })}></fd-switch>
        ${this.letters(name, list, i)}
      </div>`
  }

  // letters has a layer show only in the letters of a text.
  letters(name, list, i) {
    if (!this.texted) return nothing
    const on = list[i].clip === 'text'
    return html`<fd-switch class="fd-wide" label="Only in the letters" ?checked=${live(on)} ?disabled=${this.studio.readOnly} @change=${({ detail }) => this.write(name, 'Fill the letters', list.with(i, { ...list[i], clip: detail.value ? 'text' : FIRST['background-clip'] }))}></fd-switch>`
  }

  // ---- a picture

  picture(name, list, i) {
    const { studio } = this
    const layer = list[i]
    const say = (title, next, moving = false) => this.write(name, title, list.with(i, next), { moving })
    const fit = paint.fitOf(layer)
    const spot = paint.spotOf(layer)
    const tile = /^([\d.]+)px$/.exec(layer.size)?.[1]
    const another = () => this.open(name, i, { gallery: true })
    const [{ view, key }] = this.fields.items
    const box = view.box(key)
    // The part that shows is dragged on the picture itself, where there is one and it covers its box.
    const pad = fit === 'cover' && layer.address && box?.width ? focus(studio, { src: /url\("?([^")]+)/.exec(this.loads(layer.text))?.[1], box, text: layer.position, set: (to, moving) => say('Choose the part that shows', { ...layer, position: to ?? 'center' }, moving) }) : null
    return html`
      ${pad ?? html`<button type="button" class="paint-picture" aria-label="Take another picture" data-tip="Take another picture" ?disabled=${studio.readOnly} @click=${another}><i style=${`background: ${this.loads(layer.text)} center / contain no-repeat`}></i></button>`}
      <fd-segmented label="How it fits" .options=${FITS} ?disabled=${studio.readOnly} .value=${live(fit)} @change=${({ detail }) => say('Fit a picture', paint.fitted(layer, detail.value))}></fd-segmented>
      <div class="fd-props">
        <div class="matrix" data-way="none" role="group" aria-label="Where it stands">
          ${NINE.map((to) => html`<button type="button" class="spot" aria-label=${spotName(to)} aria-pressed=${!!spot && spot.every((n, k) => n === to[k])} ?disabled=${studio.readOnly} @click=${() => say('Place a picture', paint.stood(layer, to))}><i></i></button>`)}
        </div>
        ${fit === 'tile' ? this.number({ label: 'W', tip: 'How wide one of them is', unit: 'px', min: 1, value: tile ? Number(tile) : null }, (to, moving) => say('Size a picture', { ...layer, size: `${round(to, 1)}px` }, moving)) : html`<button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${another}>Take another</button>`}
        ${this.letters(name, list, i)}
      </div>`
  }

  // gallery are the pictures to choose from: the board's, the project's, and those of the computer.
  gallery() {
    const { studio } = this
    const { board } = studio
    const mine = board.assets.filter(({ path }) => PICTURE.test(path) && !/(^|\/)\.(?!\.\/)/.test(path))
    const theirs = this.library.now().pictures.slice(0, 60)
    const card = (title, href, get) => html`<button type="button" class="fd-card" aria-label=${nameOf(title)} data-tip=${title} @click=${() => this.bring(get)}><img src=${href} crossorigin="anonymous" alt="" loading="lazy" @load=${seen} /></button>`
    return html`<header><b>A picture</b></header>
      <div class="paint-gallery">
        ${mine.length ? html`<p class="fd-caption">On the board</p><div class="gallery small">${repeat(mine, ({ path }) => path, ({ path }) => card(path, board.address(path), () => ({ path })))}</div>` : nothing}
        ${theirs.length ? html`<p class="fd-caption">From the project</p><div class="gallery small">${repeat(theirs, ({ path }) => path, (one) => card(one.path, `${one.href}?v=${one.modified}`, async () => {
          const { names, added } = await takeIn(studio, [one], this.fields.items[0].file)
          return { path: names.get(one.path), added }
        }))}</div>` : nothing}
        ${mine.length || theirs.length ? nothing : html`<p class="fd-caption">Neither the board nor the project has a picture yet.</p>`}
      </div>
      <button type="button" class="fd-key" data-size="small" @click=${() => askFiles('image/*', (files) => this.bring(async () => {
        const [path] = await keepPictures(studio, files, this.fields.items[0].file)
        return { path, added: [path] }
      }), { multiple: false })}><fd-icon name="folder-open" size="13"></fd-icon>From your computer</button>`
  }

  // bring takes a picture: get answers {path, added}, once its file is in the board's folder.
  async bring(get) {
    const { studio, inspector, about, at } = this
    const { board } = studio
    await studio.attempt(async () => {
      const { path, added = [] } = await get()
      if (!path || studio.board !== board) return
      // Who has gone on to something else finds it among the assets.
      if (inspector.about !== about) return void (added.length && studio.act(`Add ${nameOf(path)}`, (draft) => draft.assets.push(...added)))
      const [{ file }] = this.fields.items
      const layer = paint.pictureLayer(addressOf(file, path))
      const list = this.list('background') ?? []
      const swaps = at.gallery !== 'new' && !!list[at.i]
      this.write('background', swaps ? 'Take another picture' : `Fill it with ${nameOf(path)}`, swaps ? list.with(at.i, { ...list[at.i], ...paint.layerOf(layer.text) }) : [layer, ...list], { added })
      studio.now()
      this.open('background', swaps ? at.i : 0)
    })
  }

  // ---- shadows and blurs

  shadow(name, list, i) {
    const { shadow } = list[i]
    const say = (change, moving = false) => this.write(name, 'Change a shadow', list.with(i, paint.shadowOf(paint.writeShadow({ ...shadow, ...change }))), { moving })
    const length = (key, label, tip, more = {}) => this.number({ label, tip, unit: 'px', units: UNITS.replace('% ', ''), value: typeof shadow[key] === 'number' ? round(shadow[key], 2) : shadow[key], ...more }, (to, moving) => say({ [key]: to }, moving))
    const box = name === 'box-shadow'
    return html`
      ${box ? html`<fd-segmented label="Where it falls" .options=${[{ value: 'drop', title: 'Under it' }, { value: 'inset', title: 'Inside' }]} ?disabled=${this.studio.readOnly} .value=${live(shadow.inset ? 'inset' : 'drop')} @change=${({ detail }) => say({ inset: detail.value === 'inset' })}></fd-segmented>` : nothing}
      <div class="fd-props">
        ${length('x', 'X', 'To the right')}${length('y', 'Y', 'Down')}
        ${length('blur', 'Blur', 'How soft its edge is', { min: 0 })}${box ? length('spread', 'Size', 'How much larger than the box it is') : nothing}
        ${this.color('Its colour', shadow.color, (color, moving) => say({ color }, moving))}
      </div>`
  }

  blur(name, list) {
    const [{ blur }] = list
    const say = (to, moving = false) => this.write(name, name === 'filter' ? 'Blur it' : 'Blur what is behind it', [{ blur: to }], { moving })
    return html`<div class="line">
        <fd-slider class="fd-grow" label=${BLURS[name]} min="0" max="40" ?disabled=${this.studio.readOnly} .value=${live(typeof blur === 'number' ? Math.min(40, blur) : 0)} @input=${({ detail }) => say(detail.value, true)} @change=${({ detail }) => say(detail.value)}></fd-slider>
        ${this.number({ tip: 'How far it blurs', unit: 'px', units: 'rem em', min: 0, value: blur }, say)}
      </div>
      ${name === 'filter' ? nothing : html`<p class="fd-caption">It shows where the fill lets something through.</p>`}`
  }

  // ---- a token, and what stays as it is written

  token(name, list, i) {
    const { studio, fields } = this
    const bound = aliasOf(list[i].text)
    const of = name === 'background' ? paint.layerOf : paint.shadowOf
    const token = studio.tokens.list.find((one) => one.name === bound)
    const free = () => this.write(name, `Keep ${bound.slice(2)} without the token`, list.toSpliced(i, 1, ...split(valueIn(token, studio.look)).map((text) => ({ ...list[i], ...of(text) }))))
    return html`<div class="choices">
        ${fields.tokens([name === 'background' ? 'gradient' : 'shadow']).map((one) => html`<button type="button" class="choice" aria-current=${one.name === bound} ?disabled=${studio.readOnly} @click=${() => this.write(name, `Give it ${one.name.slice(2)}`, list.with(i, { ...list[i], ...of(`var(${one.name})`) }))}><span>${one.name.slice(2)}</span></button>`)}
      </div>
      ${token ? html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" ?disabled=${studio.readOnly} @click=${free}><fd-icon name="unlink" size="13"></fd-icon>Keep it without the token</button>` : nothing}`
  }

  raw(name, list, i) {
    const { text } = list[i]
    const of = name === 'background' ? paint.layerOf : paint.shadowOf
    const say = (event) => {
      const to = event.target.value.trim()
      this.write(name, 'Change it as CSS', list.toSpliced(i, 1, ...(to ? split(to).map((one) => ({ ...list[i], ...of(one) })) : [])))
    }
    return html`<textarea class="source" rows="4" spellcheck="false" aria-label="As CSS says it" ?readonly=${this.studio.readOnly} .value=${typing(text, `${this.about} ${name} ${i}`)} @change=${say}></textarea>`
  }
}
