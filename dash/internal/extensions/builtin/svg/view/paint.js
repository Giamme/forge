// paint.js: how what is picked is painted: its fill, its line, a gradient's stops. Each value is written where the
// drawing says it now: on the shape, or on the group that says it for all in it.
import { html, live, nothing, typing } from '../~kit/html.js'
import { colorsOf, paint as dye, recolor } from '../doc/colors.js'
import { read, write } from '../doc/color.js'
import { angleOf, begin, gradientOf, idIn, setAngle, setKind, setStops, stopAt, stopsOf, usersOf } from '../doc/gradient.js'
import { drawnKids, isGroup, isShape, kindOf, targetOf } from '../doc/measure.js'
import { dress, stylesOf } from '../doc/style.js'
import { plain } from '../geo/number.js'
import { colorList, shows, TEXTS } from './colors.js'

const ENDS = [{ value: 'butt', title: 'Flat ends' }, { value: 'round', title: 'Round ends' }, { value: 'square', title: 'Square ends' }]
const CORNERS = [{ value: 'miter', title: 'Sharp corners' }, { value: 'round', title: 'Round corners' }, { value: 'bevel', title: 'Cut corners' }]
const NAMES = { fill: 'Fill', stroke: 'Line' }

// leaves are the shapes and texts that elements draw.
export const leaves = (nodes) => nodes.flatMap((node) => (isGroup(node) ? leaves(drawnKids(node)) : isShape(node) || /^(text|use)$/.test(kindOf(node)) ? [node] : []))

// takes says that what a copy (a <use>) shows has a property from it: its original leaves it open somewhere.
const takes = (drawing, copy, name, seen = new Set()) => {
  const target = targetOf(drawing, copy)
  if (!target || seen.has(copy)) return false
  const styles = stylesOf(drawing)
  const open = (node) => {
    if (styles.said(node, name)) return false
    if (kindOf(node) === 'use') return takes(drawing, node, name, seen.add(copy))
    return isShape(node) || kindOf(node) === 'text' || drawnKids(node).some(open)
  }
  return open(target)
}

// over is the outermost of some elements that an element stands in, or is itself; null for none.
const over = (node, some) => {
  let found = null
  for (let up = node; up; up = up.parent) if (some.has(up)) found = up
  return found
}

export class Paint {
  constructor(inspector) {
    this.inspector = inspector
    this.studio = inspector.studio
  }

  // stop is which stop of a gradient is picked, here and on the canvas (ramp.js).
  get stop() {
    return this.studio.stop
  }
  set stop(at) {
    this.studio.stop = at
  }

  // start is called before the controls are drawn: they read what is picked from here on.
  start(drawing, nodes) {
    Object.assign(this, { drawing, nodes, leaves: leaves(nodes), styles: stylesOf(drawing, this.studio.under.now) })
  }

  // of lists those of them on which a property shows: a copy whose original says its own paint has none to give it.
  of(name) {
    return this.leaves.filter((leaf) => kindOf(leaf) !== 'use' || takes(this.drawing, leaf, name))
  }

  // places are the elements that a value is written on: who says it among what is picked, or what is picked itself.
  places(name) {
    const own = new Set(this.nodes)
    const out = new Set()
    for (const leaf of this.of(name)) {
      const by = this.styles.from(leaf, name)?.node
      out.add(by && over(by, own) ? by : over(leaf, own))
    }
    return [...out].map((node) => node.key)
  }

  // value is what all of it has, null when it differs.
  value(name) {
    const all = new Set(this.of(name).map((leaf) => this.styles.get(leaf, name)))
    return all.size === 1 ? [...all][0] : null
  }

  // color is a paint with the opacity that is said beside it.
  color(name) {
    const all = new Set(this.of(name).map((leaf) => {
      const value = this.styles.get(leaf, name)
      const seen = this.styles.number(leaf, `${name}-opacity`)
      const rgba = seen < 1 && this.styles.from(leaf, `${name}-opacity`) && read(value)
      return rgba ? `${write(rgba)} / ${seen}` : value
    }))
    if (all.size !== 1) return null
    const [value, seen] = [...all][0].split(' / ')
    if (seen === undefined) return value
    const [r, g, b] = read(value)
    return `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(' ')} / ${plain(Number(seen) * 100)}%)`
  }

  // set writes a value of a property on all of it, or takes it away.
  set(name, value, title, how) {
    const keys = this.places(name)
    this.studio.edit(title, (draft) => draft.do((change, drawing) => keys.forEach((key) => dress(change, drawing.get(key), name, value))), how)
  }

  swatches() {
    this.known = this.known?.drawing === this.drawing ? this.known : { drawing: this.drawing, list: [TEXTS, ...colorsOf(this.drawing).filter((one) => one.key !== 'currentcolor').slice(0, 14).map((one) => ({ value: one.key, title: one.value }))] }
    return this.known.list
  }

  // ---- fill and line

  // one is the section of a fill or a line.
  one(name) {
    const { inspector, studio } = this
    if (!this.of(name).length) return nothing
    const value = this.color(name)
    const gradient = value && gradientOf(this.drawing, value)
    const other = value && !gradient && idIn(value)
    const what = NAMES[name].toLowerCase()
    const kind = gradient ? kindOf(gradient).replace('Gradient', '') : null
    const placing = gradient && studio.tool === 'gradient' && studio.canvas.ramp.here()?.name === name
    const put = (to) => () => this.set(name, to, `${NAMES[name]} of ${studio.called()}`)
    const menu = [
      { title: 'None', checked: value === 'none', run: put('none') },
      { title: 'The colour of the text', checked: /^currentcolor$/i.test(value ?? ''), run: put('currentColor') },
      { title: 'Straight gradient', checked: kind === 'linear', run: () => this.gradient(name, gradient, 'linear') },
      { title: 'Round gradient', checked: kind === 'radial', run: () => this.gradient(name, gradient, 'radial') },
      null,
      { title: 'As what holds it', disabled: !this.leaves.some((leaf) => this.styles.said(leaf, name)), run: put(null) },
    ]
    const color = html`<div class="fd-line fd-wide">
      ${gradient || other
        ? html`<span class="named fd-grow">${gradient ? (kind === 'linear' ? 'Straight gradient' : 'Round gradient') : `#${other}`}</span>
            ${gradient ? html`<button type="button" class="fd-tool" aria-label="Place it on the drawing" data-tip="Place it on the drawing" data-keys="G" aria-pressed=${placing} ?disabled=${studio.readOnly} @click=${() => this.byHand(placing ? null : name)}><fd-icon name="git-commit-horizontal" size="16"></fd-icon></button>` : nothing}`
        : html`<fd-color
            class="fd-grow"
            label=${`The ${what}`}
            clearable
            placeholder=${value === null ? 'Mixed' : nothing}
            ?disabled=${studio.readOnly}
            .resolve=${shows}
            .swatches=${this.swatches()}
            .value=${live(value === null || value === 'none' ? null : value)}
            @input=${({ detail }) => detail.value && this.dye(name, detail.value, true)}
            @change=${({ detail }) => this.dye(name, detail.value ?? 'none')}
          ></fd-color>`}
      <button type="button" class="fd-tool" aria-label=${`What the ${what} is`} data-tip="Gradient, none, the text’s" aria-haspopup="menu" ?disabled=${studio.readOnly} @click=${(event) => studio.bridge.menu(event.currentTarget, menu.map((one) => one && { ...one, run: () => studio.attempt(one.run) }))}><fd-icon name="blend" size="15"></fd-icon></button>
    </div>`
    const drawn = value !== 'none'
    return inspector.part(NAMES[name], () => html`<div class="fd-props">
      ${color}
      ${gradient ? this.stops(gradient, name) : nothing}
      ${name === 'stroke' && drawn ? this.line() : nothing}
    </div>`)
  }

  dye(name, value, moving = false) {
    const keys = this.places(name)
    this.studio.attempt(() => this.studio.edit(`${NAMES[name]} of ${this.studio.called()}`, (draft) => draft.do((change, drawing) => keys.forEach((key) => dye(change, drawing.get(key), name, value))), { live: moving }))
  }

  line() {
    const { inspector } = this
    const width = this.value('stroke-width')
    const numbers = this.of('stroke-width').map((leaf) => this.styles.number(leaf, 'stroke-width'))
    const title = `Line of ${this.studio.called()}`
    const pick = (name, options) => html`<fd-select label=${options[0].title.split(' ')[1]} ?disabled=${this.studio.readOnly} .options=${options} .value=${live(this.value(name) ?? '')} @change=${({ detail }) => this.studio.attempt(() => this.set(name, detail.value, title))}></fd-select>`
    const dashes = this.value('stroke-dasharray')
    return html`
      ${inspector.number({ label: 'Width', tip: 'How wide the line is', value: width === null ? null : numbers[0], min: 0, step: Math.max(...numbers) < 4 ? 0.25 : 1, title, write: (draft, v) => this.places('stroke-width').forEach((key) => draft.do((change, drawing) => dress(change, drawing.get(key), 'stroke-width', plain(v, 3)))) })}
      <label class="text" data-tip="How long its dashes and the gaps are: 4 2"><span>Dash</span><input ?readonly=${this.studio.readOnly} placeholder=${dashes === null ? 'Mixed' : 'None'} .value=${typing(dashes === null || dashes === 'none' ? '' : dashes, inspector.about)} @change=${({ target }) => this.studio.attempt(() => this.dash(target, title))} /></label>
      ${pick('stroke-linecap', ENDS)}${pick('stroke-linejoin', CORNERS)}`
  }

  dash(input, title) {
    const said = input.value.trim()
    if (said && !/^\d*\.?\d+(?:[\s,]+\d*\.?\d+)*$/.test(said)) {
      this.studio.draw()
      throw new Error('Dashes are numbers: 4 2 is a dash of 4 and a gap of 2')
    }
    return this.set('stroke-dasharray', said || null, title)
  }

  // ---- gradients

  gradient(name, had, kind) {
    const title = `${NAMES[name]} of ${this.studio.called()}`
    if (had) return this.studio.edit(title, (draft) => setKind(draft, had.key, kind))
    const keys = this.places(name)
    this.stop = 0
    this.studio.canvas.ramp.name = name
    return this.studio.edit(title, (draft) => begin(draft, keys, name, kind))
  }

  // byHand has the gradient of a fill or a line lie over the drawing, to be pulled there; null puts that away.
  byHand(name) {
    const { studio } = this
    if (name) studio.canvas.ramp.name = name
    studio.use(name ? 'gradient' : 'select')
  }

  stops(node, name) {
    const { studio, drawing } = this
    const list = stopsOf(drawing, node)
    const at = Math.min(this.stop, list.length - 1)
    const title = 'Change a gradient'
    const say = (stops, how) => studio.attempt(() => studio.edit(title, (draft) => setStops(draft, node.key, stops), how))
    const shape = this.of(name).find((leaf) => gradientOf(drawing, this.styles.get(leaf, name)) === node)
    const pull = (event, i) => {
      this.stop = i
      studio.draw()
      if (studio.readOnly) return
      const bar = event.currentTarget.parentElement
      const box = bar.getBoundingClientRect()
      const listening = new AbortController()
      let next = null
      event.currentTarget.setPointerCapture(event.pointerId)
      const on = (type, work) => bar.addEventListener(type, work, { signal: listening.signal })
      on('pointermove', (e) => {
        const to = Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * 100) / 100
        if (to === (next ?? list)[i].at) return
        next = list.map((one, k) => (k === i ? { ...one, at: to } : one))
        say(next, { live: true })
      })
      on('pointerup', () => {
        listening.abort()
        if (!next) return
        this.stop = [...next].sort((a, b) => a.at - b.at).indexOf(next[i])
        say(next)
      })
      on('pointercancel', () => (listening.abort(), studio.doc.show(null), studio.draw()))
    }
    const add = (event) => {
      if (event.target !== event.currentTarget || studio.readOnly) return
      const box = event.currentTarget.getBoundingClientRect()
      const to = Math.round(((event.clientX - box.left) / box.width) * 100) / 100
      const next = [...list, stopAt(list, to)]
      this.stop = [...next].sort((a, b) => a.at - b.at).indexOf(next.at(-1))
      say(next)
    }
    const one = list[at]
    const users = usersOf(drawing, node)
    const sorted = [...list].sort((a, b) => a.at - b.at)
    return html`<div class="fd-wide gradient">
        <div class="ramp" data-tip="Press for another stop" style=${`--ramp: linear-gradient(90deg, ${sorted.map((s) => `${css(s)} ${s.at * 100}%`).join(', ') || 'transparent, transparent'})`} @pointerdown=${add}>
          ${list.map((stop, i) => html`<button type="button" aria-label=${`Stop at ${Math.round(stop.at * 100)} %`} aria-pressed=${i === at} style=${`left: ${stop.at * 100}%; --shows: ${css(stop)}`} @pointerdown=${(event) => pull(event, i)} @keydown=${(event) => {
            const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[event.key]
            const gone = /^(Delete|Backspace)$/.test(event.key) && list.length > 1
            if (!by && !gone) return
            event.preventDefault()
            event.stopPropagation()
            say(gone ? list.filter((_, k) => k !== i) : list.map((s, k) => (k === i ? { ...s, at: Math.min(1, Math.max(0, Math.round((s.at + by) * 100) / 100)) } : s)))
          }} @focus=${() => this.stop !== i && ((this.stop = i), studio.draw())}></button>`)}
        </div>
        ${one
          ? html`<div class="fd-line">
              <fd-color class="fd-grow" label="The colour of this stop" ?disabled=${studio.readOnly} .resolve=${shows} .swatches=${this.swatches()} .value=${live(one.opacity < 1 ? css(one) : one.color)}
                @input=${({ detail }) => detail.value && say(list.map((s, k) => (k === at ? { ...s, ...parted(detail.value) } : s)), { live: true })}
                @change=${({ detail }) => detail.value && say(list.map((s, k) => (k === at ? { ...s, ...parted(detail.value) } : s)))}></fd-color>
              <button type="button" class="fd-tool" aria-label="Take this stop away" data-tip="Take this stop away" ?disabled=${studio.readOnly || list.length < 2} @click=${() => say(list.filter((_, k) => k !== at))}><fd-icon name="minus" size="15"></fd-icon></button>
              <button type="button" class="fd-tool" aria-label="Turn it round" data-tip="Turn it round" ?disabled=${studio.readOnly} @click=${() => say(list.map((s) => ({ ...s, at: 1 - s.at })))}><fd-icon name="arrow-right-left" size="15"></fd-icon></button>
            </div>`
          : nothing}
        ${users > 1 ? html`<p class="fd-caption">It paints ${users} shapes: a change shows in them all.</p>` : nothing}
      </div>
      ${kindOf(node) === 'linearGradient'
        ? this.inspector.number({ label: 'Angle', tip: 'Where it goes to: 0 is right, 90 down', unit: '°', value: angleOf(drawing, node, shape), step: 15, title, write: (draft, v) => setAngle(draft, node.key, ((v % 360) + 360) % 360, shape.key) })
        : nothing}`
  }

  // ---- the colours of several things at once

  colors() {
    const { studio } = this
    if (this.value('fill') !== null && this.value('stroke') !== null && this.nodes.length === 1 && !isGroup(this.nodes[0])) return nothing
    const own = new Set(this.nodes)
    const list = colorsOf(this.drawing)
      .map((color) => ({ ...color, uses: color.uses.filter(({ node }) => over(node, own)) }))
      .filter((color) => color.uses.length)
    if (!list.length || (list.length < 2 && this.value('fill') !== null && this.value('stroke') !== null)) return nothing
    for (const color of list) color.note = `${color.uses.length}×`
    const set = (color, to, moving) => studio.attempt(() => studio.edit(`Colour of ${studio.called()}`, (draft) => {
      const now = colorsOf(draft.drawing).find((one) => one.key === color.key)
      const own = new Set(draft.nodes(this.nodes.map((node) => node.key)))
      const uses = now?.uses.filter(({ node }) => over(node, own))
      if (uses?.length) draft.do((change) => recolor(change, { ...now, uses }, to))
    }, { live: moving }))
    return this.inspector.part(this.nodes.length > 1 ? 'Their colours' : 'Its colours', () => colorList(list, { readOnly: studio.readOnly, write: set, most: 12, more: () => {} }))
  }
}

// css is the colour of a stop as a page shows it.
export const css = (stop) => {
  const [r, g, b, a] = read(shows(stop.color)) ?? [0, 0, 0, 1]
  return `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(' ')} / ${a * stop.opacity})`
}

// parted is a colour as a stop says it: the colour, and how much of it shows.
const parted = (value) => {
  const rgba = read(value)
  return rgba ? { color: write(rgba), opacity: rgba[3] } : { color: value, opacity: 1 }
}
