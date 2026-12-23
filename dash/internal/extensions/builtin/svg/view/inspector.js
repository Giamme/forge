// inspector.js: the pane at the right of the canvas: what is picked as values to change, its place and size, its paint,
// its words, its points; with nothing picked it is the drawing itself (whole.js). A value shows on the canvas while it
// moves, and is one step once it is let go.
import { html, live, nothing, render, repeat, typing } from '../~kit/html.js'
import { boxOfAll, move, reshape, resize, topmost, turn } from '../doc/edit.js'
import { shownBy } from '../doc/held.js'
import { fontOf, insideOf, isShape, kindOf, targetOf, viewOf } from '../doc/measure.js'
import { iconOf, kindName, nameOf } from '../doc/names.js'
import { dress, stylesOf } from '../doc/style.js'
import { attr, decode, escaped } from '../doc/xml.js'
import { parts } from '../geo/matrix.js'
import { digitsFor, plain } from '../geo/number.js'
import { isWrapper } from './canvas.js'
import { command } from './commands.js'
import { frameOf } from './frame.js'
import { Paint } from './paint.js'
import { linesOf, partsOf, setLines } from './text.js'
import { Whole } from './whole.js'

const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'].map((value) => ({ value, title: value[0].toUpperCase() + value.slice(1).replace('-', ' ') }))
const WEIGHTS = [['100', 'Thin'], ['200', 'Extra light'], ['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']].map(([value, title]) => ({ value, title }))
const SIDES = [{ value: 'start', title: 'It begins there', icon: 'text-align-start' }, { value: 'middle', title: 'Its middle is there', icon: 'text-align-center' }, { value: 'end', title: 'It ends there', icon: 'text-align-end' }]
const FONTS = ['system-ui, sans-serif', 'Georgia, serif', 'ui-monospace, monospace', 'Arial, sans-serif', 'Verdana, sans-serif', 'Times New Roman, serif', 'Courier New, monospace']
const ALIGNS = ['left', 'center', 'right', 'top', 'middle', 'low']
const JOINS = ['union', 'subtract', 'intersect', 'exclude']

export class Inspector {
  // on: {more(at), rename(name)} are for the drawing's file
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
    this.open = new Set() // the sections that are opened
    this.even = false // whether a size keeps its shape
    this.paint = new Paint(this)
    this.whole = new Whole(this)
  }

  draw() {
    const { studio } = this
    const { doc } = studio
    const drawing = doc.shown
    this.drawing = drawing
    const { long } = this
    this.digits = digitsFor(long)
    this.step = studio.step
    const nodes = studio.picked.map((key) => drawing.get(key)).filter(Boolean)
    render(nodes.length ? this.element(nodes) : this.whole.draw(), this.el)
  }

  get long() {
    const { width, height } = viewOf(this.drawing)
    return Math.max(width, height)
  }

  // ---- what every section is made of

  part = (title, body, { keys = nothing, shut = null } = {}) =>
    shut
      ? html`<details class="fd-section" ?open=${live(this.open.has(shut))} @toggle=${({ target }) => target.open !== this.open.has(shut) && (target.open ? this.open.add(shut) : this.open.delete(shut), this.studio.draw())}>
          <summary>${title}<span class="fd-spacer"></span><fd-icon name=${this.open.has(shut) ? 'chevron-down' : 'chevron-right'} size="14"></fd-icon></summary>
          ${this.open.has(shut) ? body() : nothing}
        </details>`
      : html`<section class="fd-section"><h3>${title}<span class="fd-spacer"></span>${keys}</h3>${body()}</section>`

  key = (title, icon, run, { on = null, off = false, keys = '' } = {}) =>
    html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys || nothing} aria-pressed=${on === null ? nothing : on} ?disabled=${off} @click=${() => this.studio.attempt(run)}><fd-icon name=${icon} size="15"></fd-icon></button>`

  does = (id) => {
    const { title, icon, keys, when, check, run } = command(id)
    return this.key(title, icon, () => run(this.studio), { off: !when(this.studio), on: check ? !!check(this.studio) : null, keys })
  }

  // number is a field for a number: write does it to a draft.
  number({ label, icon, tip, value, unit, min, max, step = this.step, digits = Math.max(2, this.digits), title, write, off = false }) {
    const { studio } = this
    const say = (moving) => ({ detail }) => detail.value !== null && studio.attempt(() => studio.edit(title, (draft) => write(draft, detail.value), { live: moving }))
    return html`<fd-number
      label=${label ?? nothing}
      icon=${icon ?? nothing}
      tip=${tip}
      unit=${unit ?? nothing}
      min=${min ?? nothing}
      max=${max ?? nothing}
      step=${step}
      digits=${digits}
      placeholder=${value === null ? 'Mixed' : nothing}
      ?disabled=${off || studio.readOnly}
      .value=${live(value === null ? null : Number(plain(value, digits)))}
      @input=${say(true)}
      @change=${say(false)}
    ></fd-number>`
  }

  // about says what is picked: what somebody types is about that (typing).
  get about() {
    const { doc, picked } = this.studio
    return [doc.path, ...picked].join(' ')
  }

  // commits has Enter keep what a field says, also where that would be another line: Shift with it makes one.
  commits = (event) => {
    if (event.key === 'Enter' && !(event.shiftKey && event.target.tagName === 'TEXTAREA')) {
      event.preventDefault()
      event.target.blur()
    }
    event.stopPropagation()
  }

  // ---- elements

  element(nodes) {
    const { studio, paint, drawing } = this
    const one = nodes.length === 1 ? nodes[0] : null
    const points = studio.tool === 'points' && one && isShape(one)
    paint.start(drawing, nodes)
    const words = nodes.every((node) => kindOf(node) === 'text')
    return html`
      <div class="fd-pane-head">
        <fd-icon name=${one ? iconOf(one) : 'layers'} size="15"></fd-icon>
        ${one ? this.name(one) : html`<h2>${studio.called()}</h2>`}
        <button type="button" class="fd-tool" aria-label="More" data-tip="More" aria-haspopup="menu" @click=${(event) => studio.canvas.onmenu(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${one ? this.crumbs(one) : nothing}
        ${points ? this.points() : this.place(nodes, one)}
        ${one ? this.copies(one) : nothing}
        ${paint.leaves.filter(isShape).length > 1 && nodes.length > 1 ? this.part('Together', () => html`<div class="fd-tools wide">${JOINS.map(this.does)}</div>`) : nothing}
        ${words ? this.text(nodes, one) : nothing}
        ${paint.leaves.length ? html`${paint.one('fill')}${paint.one('stroke')}` : nothing}
        ${paint.colors()}
        ${this.look(nodes)}
        ${one && !points ? this.path(one) : nothing}
        ${one ? this.attributes(one) : nothing}
      </div>`
  }

  name(node) {
    const { studio } = this
    const own = attr(node, 'id')
    return html`<input
      class="title"
      aria-label="Its name"
      title=${`<${node.name}>`}
      placeholder=${kindName(node)}
      ?readonly=${studio.readOnly}
      .value=${typing(own, this.about)}
      @change=${({ target }) => studio.attempt(() => studio.rename(node.key, target.value))}
    />`
  }

  // crumbs are the groups that what is picked stands in.
  crumbs(node) {
    const { studio, drawing } = this
    const list = []
    for (let up = node.parent; up?.kind === 'element' && up !== drawing.root; up = up.parent) if (!isWrapper(up)) list.unshift(up)
    if (!list.length) return nothing
    return html`<nav class="crumbs" aria-label="What it stands in">${list.map((up) => html`<button type="button" @click=${() => studio.pick([up.key])} @pointerenter=${() => studio.look(up.key)} @pointerleave=${() => studio.look(null)}>${nameOf(up)}</button><fd-icon name="chevron-right" size="11"></fd-icon>`)}<span>${nameOf(node)}</span></nav>`
  }

  place(nodes, one) {
    const { studio, drawing } = this
    const box = boxOfAll(drawing, nodes)
    if (!box) return nothing
    const keys = nodes.map((node) => node.key)
    const frame = frameOf(drawing, nodes)
    // One that is turned is sized along its own sides.
    const own = frame?.turned ? frame.box : box
    const around = one && kindOf(one) !== 'text' ? parts(insideOf(drawing, one)).rotate : 0
    const called = studio.called()
    const size = (side, value) => (draft) => {
      const other = side === 'width' ? 'height' : 'width'
      const to = { ...own, [side]: value, ...(this.even && own[side] ? { [other]: (own[other] * value) / own[side] } : {}) }
      return frame?.turned ? reshape(draft, keys[0], own, to) : resize(draft, keys, own, to)
    }
    const at = (axis) => this.number({ label: axis.toUpperCase(), tip: axis === 'x' ? 'From the left' : 'From the top', value: box[axis], title: `Move ${called}`, write: (draft, v) => move(draft, keys, axis === 'x' ? v - box.x : 0, axis === 'y' ? v - box.y : 0) })
    const side = (name, label, tip) => this.number({ label, tip, value: own[name], min: own[name] ? 0.01 : 0, off: !own[name], title: `Resize ${called}`, write: (draft, v) => size(name, v)(draft) })
    const rect = one && kindOf(one) === 'rect'
    return html`<section class="fd-section">
      <div class="fd-tools wide">${ALIGNS.map(this.does)}${topmost(nodes).length > 2 ? html`${this.does('spread-x')}${this.does('spread-y')}` : nothing}</div>
      <div class="fd-props">
        ${at('x')}${at('y')}
        ${side('width', 'W', 'Width')}${side('height', 'H', 'Height')}
        ${this.number({ icon: 'rotate-cw', tip: 'Turned by', unit: '°', value: around, step: 15, digits: 1, title: `Turn ${called}`, write: (draft, v) => turn(draft, keys, v - around, frame && one ? middle(frame) : null) })}
        ${rect
          ? this.number({ icon: 'square-round-corner', tip: 'Its corners', value: parseFloat(attr(one, 'rx') ?? attr(one, 'ry') ?? '0') || 0, min: 0, title: `Round ${called}`, write: (draft, v) => draft.do((change, now) => (change.set(now.get(one.key), 'rx', v ? plain(v, 3) : null), change.set(now.get(one.key), 'ry', null))) })
          : nothing}
        <div class="fd-tools">
          ${this.key('Keep its shape', this.even ? 'lock' : 'lock-open', () => ((this.even = !this.even), studio.draw()), { on: this.even })}
          ${this.does('flip-x')}${this.does('flip-y')}
        </div>
      </div>
    </section>`
  }

  // ---- one that shows another, or is shown again

  copies(node) {
    const { drawing } = this
    if (kindOf(node) === 'use') {
      const target = targetOf(drawing, node)
      return target ? this.part(`A copy of ${nameOf(target)}`, () => this.acts(['original', 'detach'])) : this.part('A copy', () => html`<p class="fd-caption">What it shows is not in this drawing.</p>`)
    }
    const all = shownBy(drawing).get(node)?.length
    return all ? this.part(all === 1 ? 'A copy follows it' : `${all} copies follow it`, () => this.acts(['copies'])) : nothing
  }

  // acts are the commands that can be done now, each with its words.
  acts = (ids) =>
    html`<div class="acts">${ids.filter((id) => command(id).when(this.studio)).map((id) => {
      const { title, icon, run } = command(id)
      return html`<button type="button" class="fd-key" data-size="small" @click=${() => this.studio.attempt(() => run(this.studio))}><fd-icon name=${icon} size="13"></fd-icon>${title}</button>`
    })}</div>`

  // ---- how it lies over the rest

  look(nodes) {
    const { studio, drawing } = this
    const styles = stylesOf(drawing, studio.ground)
    const all = (name) => {
      const list = new Set(nodes.map((node) => styles.get(node, name)))
      return list.size === 1 ? [...list][0] : null
    }
    const seen = nodes.map((node) => (styles.said(node, 'opacity') ? styles.number(node, 'opacity') : 1))
    const title = `Look of ${studio.called()}`
    const same = seen.every((one) => one === seen[0])
    return this.part('Look', () => html`<div class="fd-props">
      ${this.number({ icon: 'blend', tip: 'How much of it shows', unit: '%', min: 0, max: 100, step: 5, digits: 0, value: same ? seen[0] * 100 : null, title, write: (draft, v) => dresses(nodes, 'opacity', v >= 100 ? null : plain(v / 100, 2))(draft) })}
      <fd-select label="How it mixes with what is under it" ?disabled=${studio.readOnly} .options=${BLENDS} .value=${live(all('mix-blend-mode') || 'normal')} @change=${({ detail }) => studio.attempt(() => studio.edit(title, dresses(nodes, 'mix-blend-mode', detail.value === 'normal' ? null : detail.value)))}></fd-select>
    </div>`)
  }

  // ---- a path

  path(node) {
    if (!isShape(node) || this.studio.readOnly) return nothing
    const ids = ['points', 'path', 'simplify', 'apart']
    return ids.some((id) => command(id).when(this.studio)) ? html`<section class="fd-section">${this.acts(ids)}</section>` : nothing
  }

  points() {
    const { studio } = this
    const { points } = studio.canvas
    const picked = points.places()
    const one = picked.length === 1 ? picked[0] : null
    const { smooth } = points
    const some = picked.length > 0
    return this.part(some ? `${picked.length === 1 ? 'A point' : `${picked.length} points`}` : 'Points', () => html`
      ${one
        ? html`<div class="fd-props">
            ${['x', 'y'].map((axis) => html`<fd-number label=${axis.toUpperCase()} tip=${axis === 'x' ? 'From the left' : 'From the top'} step=${this.step} digits=${Math.max(2, this.digits)} ?disabled=${studio.readOnly} .value=${live(Number(plain(one[axis], Math.max(2, this.digits))))} @change=${({ detail }) => studio.attempt(() => points.to({ [axis]: detail.value }))}></fd-number>`)}
          </div>`
        : nothing}
      <div class="fd-line">
        <fd-segmented class="fd-grow" label="How the line goes through it" ?disabled=${!some || studio.readOnly} .options=${[{ value: 'corner', title: 'Corner' }, { value: 'smooth', title: 'Smooth' }]} .value=${live(!some || smooth === null ? '' : smooth ? 'smooth' : 'corner')} @change=${({ detail }) => studio.attempt(() => (detail.value === 'smooth' ? points.round() : points.corner()))}></fd-segmented>
      </div>
      <div class="acts">
        ${this.act('Pick all', () => points.all())}
        ${points.open ? this.act('Close it', () => points.close(), !studio.readOnly) : nothing}
        ${this.act('Cut here', () => points.cut(), some && !studio.readOnly)}
        ${this.act('Delete', () => points.remove(), some && !studio.readOnly)}
        ${command('simplify').when(studio) ? this.act('Fewer points', () => command('simplify').run(studio)) : nothing}
      </div>
      ${some ? nothing : html`<p class="fd-caption">Press a point to pick it, a side to add one. Press a point twice to make it smooth or a corner.</p>`}`,
      { keys: html`<button type="button" class="more" @click=${() => studio.use('select')}>Done</button>` })
  }

  act = (title, run, may = true) => html`<button type="button" class="fd-key" data-size="small" ?disabled=${!may} @click=${() => this.studio.attempt(run)}>${title}</button>`

  // ---- words

  text(nodes, one) {
    const { studio, drawing } = this
    const styles = stylesOf(drawing, studio.ground)
    const title = `Words of ${studio.called()}`
    const same = (read) => {
      const all = new Set(nodes.map(read))
      return all.size === 1 ? [...all][0] : null
    }
    const set = (name, value) => studio.attempt(() => studio.edit(title, dresses(nodes, name, value)))
    const size = same((node) => fontOf(drawing, node).size)
    const lines = one && linesOf(one)
    const family = same((node) => styles.get(node, 'font-family'))
    const weight = same((node) => String({ normal: 400, bold: 700 }[styles.get(node, 'font-weight')] ?? styles.get(node, 'font-weight')))
    return this.part('Words', () => html`
      ${one && lines
        ? html`<textarea class="source" rows=${Math.min(8, lines.length)} aria-label="Its words" ?readonly=${studio.readOnly} .value=${typing(lines.join('\n'), this.about)} @keydown=${this.commits} @change=${({ target }) => studio.attempt(() => studio.edit(title, (draft) => setLines(draft, one.key, target.value.split('\n'))))}></textarea>`
        : one
          ? html`<div class="colors">${partsOf(one).map((part) => html`<label class="text"><span>${part === one ? 'Text' : nameOf(part)}</span><input ?readonly=${studio.readOnly} .value=${typing(ownWords(part), part.key)} @change=${({ target }) => studio.attempt(() => studio.edit(title, (draft) => sayIn(draft, part.key, target.value)))} /></label>`)}</div>`
          : nothing}
      <div class="fd-props">
        <label class="text fd-wide"><span>Font</span><input list="fonts" autocomplete="off" ?readonly=${studio.readOnly} placeholder=${family === null ? 'Mixed' : 'The browser’s own'} .value=${typing(family, this.about)} @change=${({ target }) => set('font-family', target.value.trim() || null)} /></label>
        ${this.number({ label: 'Size', tip: 'How large the letters are', value: size, min: 0.1, step: this.long <= 64 ? 0.5 : 1, title, write: (draft, v) => dresses(nodes, 'font-size', plain(v, 3))(draft) })}
        <fd-select label="How bold" ?disabled=${studio.readOnly} .options=${WEIGHTS} .value=${live(weight ?? '')} @change=${({ detail }) => set('font-weight', detail.value === '400' ? null : detail.value)}></fd-select>
        <fd-segmented label="Which part of it stands at its place" ?disabled=${studio.readOnly} .options=${SIDES} .value=${live(same((node) => styles.get(node, 'text-anchor') || 'start') ?? '')} @change=${({ detail }) => set('text-anchor', detail.value === 'start' ? null : detail.value)}></fd-segmented>
        ${this.number({ label: 'Apart', tip: 'More room between the letters', value: same((node) => fontOf(drawing, node).spacing), step: 0.1, title, write: (draft, v) => dresses(nodes, 'letter-spacing', v ? plain(v, 3) : null)(draft) })}
      </div>
      <datalist id="fonts">${[...new Set([...[...drawing.elements.values()].map((node) => attr(node, 'font-family')).filter(Boolean), ...FONTS])].map((name) => html`<option value=${name}></option>`)}</datalist>`)
  }

  // ---- all that the file says of it

  attributes(node) {
    const { studio } = this
    const set = (name, value) => studio.attempt(() => studio.edit(`Change ${name}`, (draft) => draft.do((change, now) => change.set(now.get(node.key), name, value === null ? null : value))))
    const add = (event) => {
      const [name, ...rest] = event.target.value.split('=')
      const said = name.trim()
      event.target.value = ''
      if (!said) return undefined
      if (!/^[\p{L}_:][\p{L}\p{N}_:.-]*$/u.test(said)) return studio.fail(new Error('Write it as name=value'))
      return set(said, rest.join('=').trim().replace(/^(["'])(.*)\1$/, '$2'))
    }
    return this.part('In the file', () => html`<div class="colors">
      ${repeat(node.attrs, (a) => a.name, (a) => html`<div class="fd-line"><label class="text fd-grow"><span title=${a.name}>${a.name}</span><input ?readonly=${studio.readOnly} spellcheck="false" .value=${typing(decode(a.value), `${this.about} ${a.name}`)} @change=${({ target }) => set(a.name, target.value)} /></label>${studio.readOnly ? nothing : this.key(`Take ${a.name} away`, 'minus', () => set(a.name, null))}</div>`)}
      ${studio.readOnly ? nothing : html`<label class="text"><span>New</span><input spellcheck="false" placeholder="name=value" @keydown=${this.commits} @change=${add} /></label>`}
      <button type="button" class="more" @click=${() => studio.openCode(node)}>Show it in the code</button>
    </div>`, { shut: 'file' })
  }
}

// dresses is the change that gives all of them a value of a property, or takes it away.
const dresses = (nodes, name, value) => (draft) => draft.do((change, now) => nodes.forEach((node) => dress(change, now.get(node.key), name, value)))

const middle = ({ box, m }) => [m[0] * (box.x + box.width / 2) + m[2] * (box.y + box.height / 2) + m[4], m[1] * (box.x + box.width / 2) + m[3] * (box.y + box.height / 2) + m[5]]

// ownWords are the words that an element says itself, not those of the ones in it.
const own = (node) => node.kids.filter((kid) => kid.kind === 'text' || kid.kind === 'cdata')
const ownWords = (node) => own(node).map((kid) => kid.text).join('').replace(/\s+/g, ' ').trim()

// sayIn puts other words where an element says its own.
const sayIn = (draft, key, words) =>
  draft.do((change, drawing) => {
    const [first, ...rest] = own(drawing.get(key)).filter((kid) => kid.text.trim())
    if (!first) return
    change.swap(first.from, first.to, escaped(words))
    for (const kid of rest) change.swap(kid.from, kid.to, '')
  })
