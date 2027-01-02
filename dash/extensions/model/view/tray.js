// tray.js: the tools of the way of working that is on (ways.js), in a strip over the view: which brush, how wide and how
// strongly, and behind one more key all else that it can be told. What stands in the way of a brush is said below, with
// the key that mends it.
import { html, live, nothing, render } from '../~kit/html.js'
import { FALLOFFS, BRUSHES, KEEPERS } from '../geo/brush.js'
import { PATTERNS } from '../geo/pattern.js'
import { PAINTS } from '../paint/fields.js'
import { FONTS } from '../paint/type.js'
import { stemOf } from '../doc/library.js'
import { choice, number, row } from './fields.js'
import { openFlow } from './flow-start.js'
import { facesOf, madeOf, setFaces, short } from './about-flow.js'
import { signFor } from './menu.js'
import { PARTS } from './meshing.js'
import { DRAWS, GOES_THROUGH, READY_LABELS, SCOPES, TOOLS, WORKS } from './paint-tools.js'
import { LABELS, LEVELS, MASK } from './sculpting.js'
import { nameOfStencil, nameOfTip, tipOf } from './tips.js'
import { wayCommand } from './way-commands.js'
import { WAYS } from './ways.js'

const cap = (words) => words[0].toUpperCase() + words.slice(1)
// What is done to a mesh most, and the rest of it: a narrow strip has that behind one key.
const FIRST = ['extrude', 'inset', 'bevel', 'loopcut', 'knife', 'slide', 'relax', 'bridge', 'fill']
const RARE = ['merge', 'divide', 'split', 'flip', 'thicken', 'mirror-mesh', 'boolean', 'dress', 'name']
const PRESSED = ['decal', 'label'] // these have colours of their own
const WIDE = [4, 400] // px that a brush reaches, from its middle

export class Tray {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.pop = document.createElement('fd-popover')
    this.pop.className = 'way-more'
    el.after(this.pop)
    this.pop.addEventListener('close', () => studio.draw('panes'))
  }

  get ways() {
    return this.studio.ways
  }

  get own() {
    return this.ways.set[this.ways.way]
  }

  set = (fields) => this.ways.change(fields)

  draw() {
    const { ways, el, pop } = this
    const on = this.studio.place === 'edit' && ways.on && Boolean(ways.hand)
    el.hidden = !on
    if (!on) {
      if (pop.opened) pop.close()
      return render(nothing, el)
    }
    el.setAttribute('aria-label', `Tools to ${WAYS[ways.way].title.toLowerCase()}`)
    render(html`<div class="strip-tools">${this[ways.way]()}</div>${this.wrong()}`, el)
    if (pop.opened) this.fill()
    return undefined
  }

  // act is a command as a key of the strip.
  act = (id, name = '') => {
    const { studio } = this
    const one = wayCommand(id)
    return html`<button type="button" class=${`fd-tool ${name}`} aria-pressed=${one.check ? !!one.check(studio) : nothing} aria-haspopup=${one.menu ? 'menu' : nothing} aria-label=${one.title} data-tip=${one.title} data-keys=${one.keys ?? nothing} ?disabled=${!one.when(studio)} @click=${(event) => studio.attempt(() => one.run(studio, event.currentTarget))}><fd-icon name=${one.icon} size="17"></fd-icon></button>`
  }

  // others are those of the mesh that have no room in a narrow strip.
  others(anchor) {
    const { studio } = this
    return studio.bridge.menu(anchor, RARE.map(wayCommand).map((one) => ({ title: one.title, icon: signFor(one.icon), keys: one.keys, disabled: !one.when(studio), run: () => studio.attempt(() => one.run(studio, anchor)) })))
  }

  // more is the key that opens the rest of what a tool can be told.
  more(title) {
    return html`<button type="button" class="fd-tool" aria-haspopup="dialog" aria-expanded=${!!this.pop.opened} aria-label=${title} data-tip=${title} @click=${(event) => this.open(event.currentTarget)}><fd-icon name="sliders-horizontal" size="16"></fd-icon></button>`
  }

  open(anchor) {
    if (this.pop.opened) return this.pop.close()
    this.fill()
    this.pop.open(anchor, { side: 'bottom', align: 'end' })
    return this.studio.draw('panes')
  }

  fill() {
    const about = `${this.ways.way}More`
    render(html`<div class="more-tools">${this[about]?.() ?? nothing}</div>`, this.pop)
  }

  // wide is how far a brush reaches, told in the scene's metres where the body is now. What is typed is the radius from then on, wherever
  // the brush comes down and however near one looks; the slider and the keys have it be so large in the view again.
  wide(withSlider = false) {
    const { ways, own, studio } = this
    const pixel = studio.stage.pixel(ways.middle())
    const value = own.wide ?? Number((own.size * pixel).toPrecision(2))
    const field = number({ label: withSlider ? null : 'Radius', tip: 'How far the brush reaches', unit: 'm', value, digits: 5, min: 0.00001, step: 10 ** Math.floor(Math.log10(value || 1) - 0.5), set: (n) => n > 0 && this.set({ wide: n }) })
    if (!withSlider) return field
    // As much more at each place of the slider: a small brush is set as finely as a wide one.
    const long = Math.log(WIDE[1] / WIDE[0])
    const at = Math.round((Math.log(Math.min(WIDE[1], Math.max(WIDE[0], ways.reach(pixel) / pixel)) / WIDE[0]) / long) * 100)
    const go = ({ detail }) => this.set({ size: WIDE[0] * Math.exp((detail.value / 100) * long) })
    return html`<div class="part"><fd-slider label="Radius" .value=${live(at)} @input=${go} @change=${go}></fd-slider>${field}</div>`
  }

  strong(name, { max = 2, label = 'Strength', slider = false } = {}) {
    const value = this.own[name]
    const field = number({ label: slider ? null : label, tip: label, value, min: 0.01, max: 4, step: 0.05, digits: 2, set: (n) => n > 0 && this.set({ [name]: n }) })
    if (!slider) return field
    const go = ({ detail }) => this.set({ [name]: Math.max(0.01, detail.value) })
    return html`<div class="part"><fd-slider label=${label} min="0" max=${max} step="0.01" .value=${live(value)} @input=${go} @change=${go}></fd-slider>${field}</div>`
  }

  mirrors() {
    const { mirror } = this.own
    return html`<div class="fd-tools axes" role="group" aria-label="The same on the other side">${['x', 'y', 'z'].map((axis) => {
      const on = mirror.includes(axis)
      const title = { x: 'Left and right', y: 'Above and below', z: 'Front and back' }[axis]
      return html`<button type="button" class="fd-tool" aria-pressed=${on} aria-label=${`${title}, across the middle of its ${axis.toUpperCase()}`} data-tip=${title} @click=${() => this.set({ mirror: on ? mirror.filter((one) => one !== axis) : [...mirror, axis].sort() })}>${axis.toUpperCase()}</button>`
    })}</div>`
  }

  // ---- mesh

  // light is the strip for a light body over its sculpt: what one does to it, and the tools of that.
  light() {
    const { act, set } = this
    const { hand } = this.ways
    const { part, pen } = hand
    const options = Object.entries(PARTS).map(([value, { title, about }]) => ({ value, title, tip: about }))
    const parts = html`<fd-segmented class="parts" label="What you do to the light mesh" .options=${options} .value=${live(part)} @change=${({ detail }) => set({ part: detail.value })}></fd-segmented>`
    if (part === 'edit') return html`${parts}${this.points()}`
    const tools = { flow: ['flow-line', 'flow-ring', 'flow-round', 'flow-dense', 'flow-pick'], lay: ['lay-quad', 'lay-strip', 'lay-ring', 'lay-round', 'lay-patch'] }
    return html`${parts}<div class="fd-tools brushes" role="group" aria-label=${PARTS[part].about}>${tools[part].map((id) => act(id))}</div>
      <div class="fd-tools amounts" role="group" aria-label="How it works">${part === 'flow' ? this.flowing(pen) : this.laying(pen)}${act('both-sides')}${act('odd')}${this.status(hand)}</div>`
  }

  // flowing are the numbers of the lines: how many faces, and what the line that is picked, or the next one, says besides.
  flowing(pen) {
    const { own, set, studio } = this
    const { one, chosen } = pen
    const rings = one?.round ? (one.rings ?? 2) : own.pen === 'round' ? own.rings : null
    const times = chosen?.list === 'dense' ? (one?.times ?? 2) : own.pen === 'dense' ? own.times : null
    const says = (field, isIt) => (n) => n && (set({ [field]: n }), isIt && studio.attempt(() => pen.sets({ [field]: n })))
    return html`${number({ label: 'Faces', tip: 'About how many faces the light mesh has', value: facesOf(this.ways.hand), min: 8, max: 62_500, step: 100, digits: 0, placeholder: 'by the edge', disabled: !this.ways.hand.flows, set: (n, now) => n && !now && studio.attempt(() => setFaces(this.ways.hand, n)) })}
      ${rings === null ? nothing : number({ label: 'Rings', tip: 'How many rings lie about the place', value: rings, min: 1, max: 12, digits: 0, set: (n, now) => !now && says('rings', Boolean(one?.round))(n) })}
      ${times === null ? nothing : number({ label: 'Smaller', tip: 'How many times as small faces are there', unit: '×', value: times, min: 1, max: 6, step: 0.5, digits: 1, set: (n, now) => !now && says('times', chosen?.list === 'dense')(n) })}
      ${one?.path ? html`<button type="button" class="fd-key" data-size="small" aria-pressed=${Boolean(one.closed) || pen.isMirrored} ?disabled=${pen.isMirrored} data-tip=${pen.isMirrored ? 'The mirror closes it: both of its ends lie in the middle' : 'It goes on from its end to its beginning'} @click=${() => studio.attempt(() => pen.sets({ closed: one.closed ? null : true }))}><fd-icon name="refresh-cw" size="13"></fd-icon>Closed</button>` : nothing}
      ${chosen ? html`<button type="button" class="fd-tool" aria-label="Take it away" data-tip="Take it away" data-keys="Delete" @click=${() => studio.attempt(() => pen.drop())}><fd-icon name="trash" size="16"></fd-icon></button>` : nothing}`
  }

  // laying are those of what is laid: how wide a strip is, and how many faces a field has.
  laying(pen) {
    const { own, set } = this
    const { ground } = this.ways.hand.beneath
    const many = (field, label, tip) => number({ label, tip, value: own[field], min: 1, max: 500, digits: 0, clearable: true, placeholder: 'automatic', set: (n) => set({ [field]: n || null }) })
    if (own.lays === 'patch') return html`${many('along', 'Along', 'How many faces lie along its first side')}${many('across', 'Across', 'How many lie along its second side')}`
    if (own.lays === 'quad') return nothing
    return html`${number({ label: 'Wide', tip: 'How wide a row of faces is', unit: 'm', value: own.width, clearable: true, placeholder: ground ? `${pen.wide}` : 'as the mesh', min: 0.00001, step: 0.001, digits: 5, set: (n) => set({ width: n || null }) })}${many('count', 'Faces', own.lays === 'strip' ? 'How many faces lie along it' : 'How many faces go round it. A band that begins at the rim of another one has as many as that')}`
  }

  // status says that the mesh is just being made, or how many faces it has.
  status(hand) {
    const { waits } = madeOf(hand)
    const many = hand.of?.faces.length ?? 0
    return html`<output class="many" ?data-waits=${waits} aria-live="polite">${waits ? 'Making the mesh…' : hand.beneath.ground ? `${many.toLocaleString('en')} face${many === 1 ? '' : 's'}` : 'Getting the sculpt ready…'}</output>`
  }

  mesh() {
    return this.ways.hand.sculpt ? this.light() : this.points()
  }

  points() {
    const { own, act } = this
    const { hand } = this.ways
    const { size } = hand.picked
    const cuts = own.cuts
    return html`<div class="fd-tools" role="group" aria-label="What to pick">${['points', 'edges', 'faces', 'pick-box'].map((id) => act(id))}</div>
      <div class="fd-tools brushes" role="group" aria-label="What to do with it">${FIRST.map((id) => act(id))}${RARE.map((id) => act(id, 'rare'))}${act('remove')}<button type="button" class="fd-tool others" aria-haspopup="menu" aria-label="More of these" data-tip="More of these" @click=${(event) => this.others(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button></div>
      <div class="fd-tools amounts" role="group" aria-label="How it works">
        ${hand.tool === 'loopcut' ? number({ label: 'Cuts', tip: 'How many cuts beside one another', value: cuts, min: 1, max: 64, digits: 0, set: (n) => n && this.set({ cuts: Math.round(n) }) }) : number({ label: 'Soft', tip: 'How far round it things go along when it is moved', unit: 'm', value: own.soft, clearable: true, placeholder: 'none', digits: 4, min: 0, step: 0.01, set: (n) => this.set({ soft: n || null }) })}
        <output class="many">${hand.tool === 'loopcut' ? 'Press an edge' : hand.tool === 'knife' ? 'Press two places' : size ? hand.called : 'Nothing picked'}</output>
        ${hand.sculpt ? html`${act('stays')}${act('both-sides')}${act('odd')}${madeOf(hand).waits ? this.status(hand) : nothing}` : nothing}
      </div>`
  }

  // ---- sculpt

  sculpt() {
    const { own } = this
    return html`<div class="fd-tools brushes" role="group" aria-label="Brushes">
        ${Object.entries(LABELS).map(([brush, label]) => html`<button type="button" class="fd-tool" aria-pressed=${own.brush === brush} aria-label=${label} data-tip=${label} data-keys=${brush === MASK ? 'M' : nothing} @click=${() => this.set({ brush })}><fd-icon name=${`brush-${brush}`} size="18"></fd-icon></button>`)}
      </div>
      <div class="fd-tools amounts" role="group" aria-label="How it works">${this.wide()}${own.brush === MASK || BRUSHES[own.brush].holds || BRUSHES[own.brush].moves ? nothing : this.strong('strength')}${this.act('less')}${this.act('mirrored')}${own.brush === 'stamp' ? this.stamped() : nothing}${this.level()}${this.more('More about the brush')}</div>`
  }

  // stamped is the key that says which picture is pressed in, and opens the choice of it.
  stamped() {
    const { studio, own } = this
    // The pictures are looked up once more: one that somebody has just made is what they want to stamp with.
    const open = async ({ currentTarget }) => {
      await studio.findImages().catch(() => {})
      return studio.bridge.menu(currentTarget, [
        ...this.pictures().slice(0, 60).map(({ value, title }) => ({ title, checked: value === own.file, run: () => this.set({ file: value }) })),
        null,
        { title: 'Ask for a picture…', icon: 'sparkles', run: () => studio.ask('Make a picture of heights to stamp with, a .png of 16 bits with light for high: ') },
      ])
    }
    return html`<button type="button" class="fd-key tip-key" data-size="small" aria-haspopup="menu" aria-label=${own.file ? `Picture to stamp: ${stemOf(own.file)}` : 'Choose a picture to stamp'} data-tip="What it presses in" @click=${open}><fd-icon name="image" size="13"></fd-icon><span>${own.file ? stemOf(own.file) : 'Choose a picture'}</span></button>`
  }

  // pictures are those that can be pressed in: what of the shelf is one, and those of the project.
  pictures() {
    const { studio } = this
    const { stock, images } = studio
    const kept = ['tips', 'stencils'].flatMap((kind) => stock.list(kind)).filter((entry) => entry.one && stock.pictureOf(entry)).map((entry) => ({ value: stock.pictureOf(entry), title: entry.name }))
    const known = new Set(kept.map(({ value }) => value))
    return [...kept, ...(images ?? []).filter((path) => !known.has(path)).slice(0, 400).map((value) => ({ value, title: value }))]
  }

  // level is the key that says what the brush works on, wherever that counts, and opens the choice of it: else somebody would wonder why
  // the skin does not give way.
  level() {
    const { own, set, studio } = this
    if (!KEEPERS.includes(own.brush)) return nothing
    const last = LEVELS.length - 1
    const titleOf = (level) => (level < last ? LEVELS[level].title : 'All of it')
    const open = ({ currentTarget }) => studio.bridge.menu(currentTarget, LEVELS.map((_, level) => ({ title: level < last ? titleOf(level) : 'All of it, down to the fine detail', checked: level === own.level, run: () => set({ level }) })))
    return html`${own.level < last ? this.act('form-alone') : nothing}<button type="button" class="fd-key tip-key" data-size="small" aria-haspopup="menu" aria-label=${`What the brush works on: ${titleOf(own.level).toLowerCase()}`} data-tip="What the brush works on: of the larger forms alone, the fine detail rides on top" @click=${open}><fd-icon name="layers" size="13"></fd-icon><span>${titleOf(own.level)}</span></button>`
  }

  // levels is what the brush works on, from the large forms to the fine detail, in steps.
  levels() {
    const { own, set, ways } = this
    const { keep } = ways.hand
    const last = LEVELS.length - 1
    const go = ({ detail }) => detail.value !== own.level && set({ level: Math.round(detail.value) })
    const says = keep === null ? 'All of it, down to the finest detail.' : `${LEVELS[own.level].title}: what is smaller than ${Number((keep * (ways.held.copies()[0]?.size ?? 1)).toPrecision(2))} m stays on it as high as it is, and is drawn out only where the form is.`
    return html`${row('Works on', html`<fd-slider label="What the brush works on, from large forms to fine detail" min="0" max=${last} step="1" .value=${live(own.level)} @input=${go} @change=${go}></fd-slider>`, 'What is finer than that rides on top')}
      <p class="fd-caption level-ends"><span>${LEVELS[0].title}</span><span>${LEVELS[last].title}</span></p><p class="fd-caption" role="status">${says}</p>
      ${row('Hide detail', html`<fd-switch bare label="Hide the fine detail" ?disabled=${keep === null} .value=${live(own.bare && keep !== null)} @change=${({ detail }) => set({ bare: detail.value })}></fd-switch>`, 'Hides what rides on the form while you work on that')}`
  }

  // stampMore is how a picture is pressed in, and how prints follow one another.
  stampMore() {
    const { own, set } = this
    const { brush } = own
    const flag = (name, label, about) => row(label, html`<fd-switch bare label=${label} .value=${live(own[name])} @change=${({ detail }) => set({ [name]: detail.value })}></fd-switch>`, about)
    const amount = (name, label, about, more = {}) => row(label, number({ tip: label, value: own[name], clearable: true, digits: 2, step: 0.05, min: 0, set: (n) => set({ [name]: n ?? (name === 'spacing' ? null : 0) }), ...more }), about)
    const ground = row('Stays flat', choice({ label: 'The grey that stays flat', value: String(own.ground ?? ''), options: [{ value: '', title: 'Automatic' }, { value: '0', title: 'Black' }, { value: '0.5', title: 'Grey' }, { value: '1', title: 'White' }], set: (value) => set({ ground: value === '' ? null : Number(value) }) }), 'The grey of the picture that neither goes out nor in')
    const turned = row('Turned', number({ tip: 'Turned', unit: '°', value: own.turned, min: -360, max: 360, step: 5, digits: 0, set: (n) => set({ turned: n ?? 0 }) }), 'How it is turned where it lies')
    if (brush === 'pattern') return html`${turned}${ground}`
    return html`${row('Picture', choice({ label: 'Picture', placeholder: 'Choose a picture', value: own.file ?? '', options: this.pictures(), set: (file) => set({ file }) }), 'Light goes out, dark stays or goes in. Best is a .png of 16 bits')}
      ${turned}${ground}${flag('round', 'Cut round', 'Cuts the print off in a circle, for a picture that goes to its rim')}
      ${flag('along', 'In a row', 'One print after the other along the drag. Else a drag turns one print and sizes it')}
      ${own.along ? html`${amount('spacing', 'Spacing', 'How far one is from the next, as a part of the radius', { min: 0.02, max: 50, placeholder: 'side by side' })}${flag('follow', 'Follows', 'What is up in the picture goes the way of the drag')}${amount('scatter', 'Scatter', 'How far beside the line they land', { max: 20 })}${amount('vary', 'Differ', 'How much they differ from one another in size, turn and height', { max: 1 })}` : nothing}`
  }

  sculptMore() {
    const { own, set, studio, ways } = this
    const about = BRUSHES[own.brush]
    const { brush } = own
    const line = (id) => {
      const one = wayCommand(id)
      return html`<button type="button" class="fd-key" data-size="small" ?disabled=${!one.when(studio)} @click=${() => studio.attempt(() => one.run(studio))}><fd-icon name=${one.icon} size="14"></fd-icon>${one.title}</button>`
    }
    return html`<h3>${LABELS[brush]}</h3><p>${brush === MASK ? 'Keeps the brushes off where it was painted. Reversed it takes that away again.' : `${cap(about.about)}.`}</p>
      ${row('Radius', this.wide(true), 'How far it reaches from its middle')}
      ${about && !about.holds && !about.moves ? row('Strength', this.strong('strength', { slider: true, max: about.most ?? 2 }), 'How much it does') : nothing}
      ${brush === MASK || KEEPERS.includes(brush) ? this.levels() : nothing}
      ${brush === 'stamp' ? this.stampMore() : nothing}
      ${about?.falloff ? row('Fades out', choice({ label: 'Fades out', value: own.falloff ?? about.falloff, options: Object.keys(FALLOFFS).map((value) => ({ value, title: value === about.falloff ? `${cap(value)}, as usual` : cap(value) })), set: (value) => set({ falloff: value === about.falloff ? null : value }) }), 'How it gets less toward its rim') : nothing}
      ${row('Mirror', this.mirrors(), 'Does the same on the other side of the middle')}
      ${about && brush !== 'smooth' && !(ways.hand.keep && KEEPERS.includes(brush)) ? row('Detail', number({ tip: 'How fine it makes the mesh', unit: 'm', value: own.detail, clearable: true, placeholder: about.finer ? 'as it needs' : 'as it is', digits: 5, min: 0, step: 0.001, set: (n) => set({ detail: n }) }), 'Makes the mesh under the brush as fine as this') : nothing}
      ${brush === 'pattern' ? html`${row('Pattern', choice({ label: 'Pattern', value: own.tile ? `picture ${own.tile}` : own.pattern, options: [...Object.keys(PATTERNS).map((value) => ({ value, title: cap(value) })), ...this.pictures().map(({ value, title }) => ({ value: `picture ${value}`, title }))], set: (value) => set(value.startsWith('picture ') ? { tile: value.slice(8) } : { pattern: value, tile: null }) }), 'One that is ready, or a picture of the project again and again')}${own.tile ? this.stampMore() : nothing}${row('Its size', number({ tip: 'How wide one of it is', unit: 'm', value: own.grain, clearable: true, placeholder: 'by the brush', digits: 5, min: 0.0001, step: 0.005, set: (grain) => set({ grain: grain || null }) }))}` : nothing}
      <div class="lines-of">${['mask-invert', 'mask-soften', 'mask-clear', 'refine'].map(line)}</div>`
  }

  // ---- paint

  paint() {
    const { own, set, act, studio } = this
    const { chosen, held } = this.ways
    const { masks } = studio.texturing
    const wide = html`${this.wide()}${act('mirrored')}`
    const brush = () => html`${this.wide()}${number({ label: 'Soft', tip: 'How much of the brush fades out', value: own.soft, min: 0, max: 1, step: 0.05, digits: 2, set: (soft) => set({ soft: soft ?? 0 }) })}${number({ label: 'Strength', tip: 'How much one stroke covers', value: own.strength, min: 0.01, max: 1, step: 0.05, digits: 2, set: (n) => n > 0 && set({ strength: n }) })}${this.tip()}${act('mirrored')}${own.tool === 'clone' ? html`<button type="button" class="fd-key" data-size="small" aria-pressed=${!own.from} data-tip="Press the place that it shall take from" @click=${() => set({ from: null })}><fd-icon name="crosshair" size="13"></fd-icon>${own.from ? 'Another source' : 'Press its source'}</button>` : nothing}`
    const parts = {
      brush,
      erase: brush,
      ...Object.fromEntries(Object.keys(WORKS).map((tool) => [tool, brush])),
      fill: () => html`${choice({ label: 'What to fill', value: own.scope, options: Object.entries(SCOPES).filter(([scope]) => scope !== 'picked' || chosen?.name === held.name).map(([value, title]) => ({ value, title: value === 'picked' ? `Picked in Mesh (${chosen.many})` : title })), set: (scope) => set({ scope }) })}${this.stencil()}`,
      decal: () => html`${choice({ label: 'Picture', placeholder: 'Choose a picture', value: own.file, options: (studio.images ?? []).slice(0, 400).map((value) => ({ value, title: value })), set: (file) => set({ file }) })}${wide}`,
      text: () => html`<input class="fd-input words" data-size="small" type="text" aria-label="The words" placeholder="The words" .value=${live(own.text)} @input=${(event) => set({ text: event.target.value })} />${choice({ label: 'Its letters', value: own.font, options: Object.keys(FONTS).map((value) => ({ value, title: cap(value) })), set: (font) => set({ font }) })}${wide}${this.stencil()}`,
      label: () => html`${choice({ label: 'What the label begins as', value: own.label, options: Object.entries(READY_LABELS).map(([value, { title }]) => ({ value, title })), set: (label) => set({ label }) })}${wide}`,
    }
    return html`<div class="fd-tools" role="group" aria-label="What to paint with">${['paint-brush', 'paint-erase', ...Object.keys(WORKS).filter((tool) => tool in PAINTS).map((tool) => `paint-${tool}`), 'paint-fill', 'paint-decal', 'paint-text', 'paint-label'].map((id) => act(id))}</div>
      ${PRESSED.includes(own.tool) || own.tool === 'erase' || own.tool in WORKS ? nothing : masks ? html`<p class="strip-of"><fd-icon name="brush-mask" size="14"></fd-icon><span>Its mask</span></p>` : html`<fd-color label="Colour" .value=${live(own.color)} .swatches=${this.colours()} @input=${({ detail }) => detail.value && set({ color: detail.value.slice(0, 7) })} @change=${({ detail }) => detail.value && set({ color: detail.value.slice(0, 7) })}></fd-color>`}
      <div class="fd-tools amounts" role="group" aria-label="How it works">${parts[own.tool]()}${this.more('More about the paint')}</div>`
  }

  // tip is the key that says what the brush leaves, and opens the choice of it.
  tip() {
    const { studio, own } = this
    const { stock } = studio
    const name = nameOfTip(own.tip)
    const open = async ({ currentTarget }) => {
      await studio.findImages().catch(() => {})
      return studio.bridge.menu(currentTarget, [
        ...stock.list('tips').slice(0, 40).map((entry) => ({ title: entry.name, checked: stock.has(entry), run: () => studio.attempt(() => stock.use(entry)) })),
        null,
        { title: 'Ask for a tip…', icon: 'sparkles', run: () => studio.ask('Make a brush tip for the shelf: ') },
      ])
    }
    return html`<button type="button" class="fd-key tip-key" data-size="small" aria-haspopup="menu" aria-label=${`Tip of the brush: ${name}`} data-tip="What the brush leaves" @click=${open}><fd-icon name="paintbrush" size="13"></fd-icon><span>${name}</span></button>${this.stencil()}`
  }

  // stencil says what the paint goes through, wherever that counts: else somebody would wonder why it has holes.
  stencil() {
    const { own, studio } = this
    if (!own.stencil || studio.texturing.masks || !GOES_THROUGH.includes(own.tool)) return nothing
    return html`<button type="button" class="fd-key tip-key" data-size="small" aria-label=${`Painting through ${nameOfStencil(own.stencil)}: take the stencil away`} data-tip="Take the stencil away" @click=${() => this.set({ stencil: null })}><fd-icon name="square-dashed" size="13"></fd-icon><span>${nameOfStencil(own.stencil)}</span><fd-icon name="x" size="12"></fd-icon></button>`
  }

  // tipMore is how the tip is printed along the line, and what the paint goes through.
  tipMore() {
    const { own, set, studio } = this
    const { tip, stencil } = own
    const says = (fields) => set({ tip: tipOf({ ...tip, ...fields }) })
    const amount = (key, label, about, more) => row(label, number({ tip: label, value: tip?.[key] ?? more.of ?? null, clearable: true, digits: 2, set: (n) => says({ [key]: n }), ...more }), about)
    const patterns = studio.stock.list('stencils')
    const now = patterns.find((entry) => studio.stock.has(entry))
    return html`${amount('spacing', 'Spacing', 'How far one print is from the next, as a part of the radius', { min: 0.02, max: 20, step: 0.05, placeholder: 'as it suits' })}
      ${amount('scatter', 'Scatter', 'How far beside the line prints land', { of: 0, min: 0, max: 20, step: 0.05 })}
      ${amount('vary', 'Vary', 'How much prints differ in size, turn and strength', { of: 0, min: 0, max: 1, step: 0.05 })}
      ${amount('turn', 'Turn', 'Turns each print', { of: 0, min: -360, max: 360, step: 5, digits: 0, unit: '°' })}
      ${own.tool === 'brush' && !studio.texturing.masks ? row('Stencil', choice({ label: 'Stencil', placeholder: 'none', value: now?.name ?? (stencil ? nameOfStencil(stencil) : ''), options: [{ value: '', title: 'None' }, ...(stencil && !now ? [{ value: nameOfStencil(stencil), title: nameOfStencil(stencil) }] : []), ...patterns.map(({ name }) => ({ value: name, title: name }))], set: (name) => (name ? studio.attempt(() => studio.stock.brush({ stencil: studio.stock.partOf(patterns.find((one) => one.name === name)) })) : set({ stencil: null })) }), 'A pattern that the paint goes through, fixed on the body') : nothing}
      ${own.tool === 'blur' || own.tool === 'sharpen' ? row('Reaches', number({ tip: 'How far around it looks', unit: 'm', value: this.ways.hand.look.width, min: 0.00001, step: 0.001, digits: 5, set: (n) => n > 0 && set({ width: { ...own.width, [own.tool]: n } }) }), 'How wide what is made softer or crisper is') : nothing}
      ${stencil && own.tool === 'brush' && 'scale' in stencil ? row('Its size', number({ tip: 'How large the stencil is', unit: 'm', value: stencil.scale, min: 0.0001, step: 0.01, digits: 4, set: (n) => n > 0 && set({ stencil: { ...stencil, scale: n } }) })) : nothing}`
  }

  // colours are those that the model has already.
  colours() {
    const { scene } = this.studio
    const all = [...Object.values(scene.materials).map((look) => look.color), ...(this.ways.held.object?.paint?.layers ?? []).map((layer) => layer.color)]
    return [...new Set(all.filter((one) => /^#[0-9a-f]{6}$/i.test(one ?? '')))].slice(0, 24).map((value) => ({ value, title: value }))
  }

  paintMore() {
    const { own, set } = this
    const amount = (name, label, about, more = {}) => row(label, number({ tip: label, value: own[name], clearable: true, placeholder: 'as beneath', min: 0, max: 1, step: 0.05, digits: 3, set: (n) => set({ [name]: n }), ...more }), about)
    return html`<h3>${TOOLS[own.tool]}</h3>
      <p>${{ brush: 'Drag over the body or its flat texture. Strokes of one look are one layer; Shift draws a straight line from the last one.', erase: 'Takes strokes out of the layer that is picked; of any other layer it leaves less, by a mask.', smudge: 'Drag to pull all that lies beneath along with the brush, as a finger does wet paint.', blur: 'Drag where all that lies beneath shall be softer.', sharpen: 'Drag where all that lies beneath shall be crisper.', clone: 'Press where to take it from first; then drag where it shall be as well.', fill: 'Press the body where it shall be filled.', decal: 'Press where the middle of the picture shall be, or drop one from outside on the body.', text: 'Press where the middle of the words shall be. The radius is how tall a capital is.', label: 'Press where the middle of the label shall be. It is twice the radius wide. What stands on it is then written in its layer.' }[own.tool]}</p>
      ${own.tool === 'fill' ? nothing : row('Radius', this.wide(true), 'How far it reaches from its middle')}
      ${DRAWS.includes(own.tool) ? this.tipMore() : nothing}
      ${row('Covers', html`<div class="part"><fd-slider label="How much it covers" min="0.01" max="1" step="0.01" .value=${live(own.opacity)} @input=${({ detail }) => set({ opacity: detail.value })} @change=${({ detail }) => set({ opacity: detail.value })}></fd-slider>${number({ tip: 'How much it covers', value: own.opacity, min: 0.01, max: 1, step: 0.05, digits: 2, set: (n) => n && set({ opacity: n }) })}</div>`, 'How much of what is beneath it hides')}
      ${PRESSED.includes(own.tool) || own.tool === 'erase' || own.tool in WORKS || this.studio.texturing.masks ? nothing : html`${amount('roughness', 'Roughness', '0 is as smooth as a mirror, 1 as rough as chalk')}${amount('metalness', 'Metal', '1 is bare metal')}${amount('height', 'Height', 'How far it stands out, or below 0 goes in', { unit: 'm', min: -1, step: 0.001, digits: 4, placeholder: 'flat' })}`}
      ${own.tool === 'fill' ? nothing : row('Mirror', this.mirrors(), 'Does the same on the other side of the middle')}`
  }

  // ---- what stands in the way

  wrong() {
    const { ways, studio } = this
    const { hand, held } = ways
    if (hand?.coarse) {
      const { faces } = hand.coarse
      return html`<p class="strip-says" role="status"><fd-icon name="grid-3x3" size="14"></fd-icon><span>The mesh is too coarse here for a brush of this width.</span>
        ${held.form === null ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => hand.refine())}>Give it ${faces.toLocaleString('en')} faces</button>` : nothing}
        <button type="button" class="fd-tool" aria-label="Close" @click=${() => ((hand.coarse = null), studio.draw('panes'))}><fd-icon name="x" size="14"></fd-icon></button></p>`
    }
    if (ways.told) return html`<p class="strip-says" role="status"><span>${ways.told}</span></p>`
    if (ways.front) return html`<p class="strip-says" role="status"><span>${ways.front} lies in front here. The brush goes through it, to ${held.name}.</span></p>`
    if (hand?.bares) return html`<p class="strip-says quiet-says"><span>Only the form shows, in clay, and what is smaller than ${short(hand.keep * (held.copies()[0]?.size ?? 1))} is hidden. It is all still there, and rides on what you shape.</span></p>`
    // Over a sculpt a line says what comes next, for whoever does it for the first time.
    if (hand?.sculpt) return html`<p class="strip-says quiet-says"><fd-icon name="lightbulb" size="14"></fd-icon><span>${hand.hint}</span>${hand.part === 'flow' && !hand.flows ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => openFlow(studio, { another: true }))}>Begin another one</button>` : nothing}</p>`
    return nothing
  }
}
