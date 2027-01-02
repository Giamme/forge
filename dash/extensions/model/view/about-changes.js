// about-changes.js: all that is done to a body after its shape is made, as a list in the pane of what is picked: each change
// a line that opens, with a control for every field, put earlier or later, or taken away. The strokes of a brush are one
// line, however many they are.
import { html, nothing } from '../~kit/html.js'
import { filled } from '../doc/fields.js'
import { lacksOf, repictured } from '../doc/lacks.js'
import { CHANGES, GROUPS } from '../geo/change.js'
import { BRUSHES, STROKE } from '../geo/brush.js'
import { round } from '../geo/vec.js'
import { control, labelOf, row } from './fields.js'
import { LABELS } from './sculpting.js'
import { bodies, folder, lines, saysChoice, summaryOf, tidy } from './wide-fields.js'

const cap = (words) => words[0].toUpperCase() + words.slice(1)
// These wait for a place that somebody points at, and are tools of the mesh.
const POINTED = { loopcut: 'loopcut', knife: 'knife', bridge: 'bridge' }

// strokesSay counts strokes by their brush: "42 strokes: 30 draw, 12 smooth".
export function strokesSay(strokes) {
  const many = new Map()
  for (const { brush } of strokes) many.set(brush, (many.get(brush) ?? 0) + 1)
  const by = [...many].sort((a, b) => b[1] - a[1])
  return `${strokes.length} stroke${strokes.length === 1 ? '' : 's'}: ${by.slice(0, 4).map(([brush, n]) => (by.length === 1 ? (LABELS[brush] ?? brush).toLowerCase() : `${n} ${(LABELS[brush] ?? brush).toLowerCase()}`)).join(', ')}${by.length > 4 ? ' and others' : ''}`
}

// ofChange says whether an error is one that a change has: it begins with its kind then.
export const ofChange = (error) => Boolean(error && CHANGES[error.split(': ').find((part) => CHANGES[part])])

export class AboutChanges {
  constructor(studio) {
    this.studio = studio
    this.open = new Map() // which of them somebody has opened or closed, by whose it is and its number
  }

  // page is the list. of says whose changes they are, list are those, and set(list, title, live) writes others.
  page({ of, title, list, set, object, form = false }) {
    const { studio } = this
    const { readOnly } = studio
    if (readOnly && !list.length) return nothing
    const made = form ? null : studio.builder.of(object, studio.scene)
    const { error } = made ?? {}
    return html`<section class="fd-section done-to" ?data-bare=${!list.length}><h3><span>${title}</span><span class="fd-spacer"></span>${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Add a change" data-tip="Add a change" aria-haspopup="menu" @click=${(event) => this.menu(event.currentTarget, { list, set, object, form })}><fd-icon name="plus" size="15"></fd-icon></button>`}</h3>
      ${ofChange(error) ? html`<p class="wrong">${error.replace(`${object.name}: `, '')}</p>` : nothing}
      ${lacksOf(object, made).map(({ file, say }) => html`<p class="wrong">${say}.</p>${readOnly ? nothing : html`<button type="button" class="fd-key wide-key" data-size="small" aria-haspopup="menu" @click=${({ currentTarget }) => studio.attempt(() => this.other(currentTarget, object, file))}><fd-icon name="image" size="13"></fd-icon>Take another picture</button>`}`)}
      ${list.map((one, i) => this.line(one, i, { of, list, set, readOnly }))}
    </section>`
  }

  // other is the choice of a picture that takes the place of one that is gone, wherever that was pressed in.
  async other(anchor, { name }, file) {
    const { studio } = this
    await studio.findImages()
    const all = studio.photos.filter((path) => path !== file).slice(0, 60)
    if (!all.length) throw new Error('There is no other .png, .jpg or .webp in the project: drop one on the page first')
    return studio.bridge.menu(anchor, all.map((path) => ({ title: path, run: () => studio.attempt(() => studio.edit(`Another picture on ${name}`, (scene) => repictured(scene, name, file, path))) })))
  }

  line(one, i, { of, list, set, readOnly }) {
    const { studio } = this
    const { label, fields, about } = CHANGES[one.kind]
    const key = `${of}\n${i}`
    const open = this.open.get(key) ?? this.opens(one, i, list)
    const turn = () => {
      this.open.set(key, !open)
      studio.draw('panes')
    }
    const move = (by) => () => studio.attempt(() => set(list.with(i, list[i + by]).with(i + by, one), 'Order'))
    const what = label.toLowerCase()
    const says = one.kind === 'sculpt' ? strokesSay(one.strokes) : [summaryOf(one), one.select && saysChoice(one.select).toLowerCase()].filter(Boolean).join(', ')
    return html`<div class="step"><div class="step-head">${folder(label, open, turn, says)}${readOnly
      ? nothing
      : html`${i ? html`<button type="button" class="fd-tool" aria-label=${`${label}: before the one above`} data-tip="Do it earlier" @click=${move(-1)}><fd-icon name="chevron-up" size="14"></fd-icon></button>` : nothing}${i < list.length - 1 ? html`<button type="button" class="fd-tool" aria-label=${`${label}: after the one below`} data-tip="Do it later" @click=${move(1)}><fd-icon name="chevron-down" size="14"></fd-icon></button>` : nothing}<button type="button" class="fd-tool" aria-label=${`Take ${what} away`} data-tip="Take it away" @click=${() => studio.attempt(() => set(list.toSpliced(i, 1), `Without ${what}`))}><fd-icon name="x" size="14"></fd-icon></button>`}</div>
      ${!open
        ? nothing
        : html`${one.kind === 'sculpt'
            ? this.strokes(one, (next, title, now) => set(next ? list.with(i, next) : list.toSpliced(i, 1), title, now), { of: `${of} ${i}`, readOnly })
            : lines(fields, one, (next, now) => set(list.with(i, { kind: one.kind, ...next }), label, now), { of: key, disabled: readOnly, studio, keep: ['kind'], means: CHANGES[one.kind].means })}
          <p class="fd-caption">${cap(about.split('. ')[0])}.</p>`}
    </div>`
  }

  // opens says whether a change is open by itself. The last one is: it is what somebody has just done, and wants to correct. Whoever
  // works over a sculpt has the lines of its mesh above (about-flow.js).
  opens = ({ kind }, i, { length }) => i === length - 1 && length < 40 && !(this.studio.ways?.hand?.sculpt && ['flow', 'lay'].includes(kind))

  // strokes are one line, the last of them with its numbers, and a key that takes it back.
  strokes({ strokes, ...rest }, put, { of, readOnly }) {
    const last = strokes.at(-1)
    const has = filled(STROKE, last)
    const several = Array.isArray(last.radius)
    const set = (field) => (value, now) => put({ ...rest, strokes: strokes.with(-1, { brush: last.brush, ...tidy(STROKE, { ...last, [field]: value }) }) }, `The last stroke: ${labelOf(field).toLowerCase()}`, now)
    const shown = [...(several ? [] : ['radius']), 'strength', ...(BRUSHES[last.brush].falloff ? ['falloff'] : []), ...['file', 'keep'].filter((field) => last[field] !== undefined), ...(typeof last.turn === 'number' ? ['turn'] : []), ...(last.angle === undefined ? [] : ['angle']), ...(last.by ? ['by'] : [])]
    return html`<p class="fd-caption">The last of them: ${(LABELS[last.brush] ?? last.brush).toLowerCase()}${last.path ? ' along a line' : ''}${several ? `, up to ${round(Math.max(...last.radius), 3)} m wide` : ''}.</p>
      ${shown.map((field) => row(labelOf(field), control(STROKE[field], { name: field, value: has[field], disabled: readOnly, of, set: set(field) }), STROKE[field].about))}
      ${readOnly ? nothing : html`<button type="button" class="fd-key wide-key" data-size="small" @click=${() => this.studio.attempt(() => put(strokes.length > 1 ? { ...rest, strokes: strokes.slice(0, -1) } : null, 'Take the last stroke back'))}><fd-icon name="undo" size="13"></fd-icon>Take the last one back</button>`}`
  }

  // ---- one more

  menu(anchor, { list, set, object, form }) {
    const { studio } = this
    const one = (kind) => ({ title: CHANGES[kind].label, run: () => studio.attempt(() => this.add(kind, anchor, { list, set, object })) })
    // A form only moves the points that the body has.
    const fits = (kind) => !form || ['whole', 'sculpt'].includes(CHANGES[kind].group) || kind === 'move' || kind === 'relax' || kind === 'level'
    return studio.bridge.menu(anchor, Object.entries(GROUPS).flatMap(([group, title]) => {
      const kinds = Object.keys(CHANGES).filter((kind) => CHANGES[kind].group === group && fits(kind))
      return !kinds.length ? [] : kinds.length === 1 ? kinds.map(one) : [{ title, items: kinds.map(one) }]
    }))
  }

  add(kind, anchor, { list, set, object }) {
    const { studio } = this
    const { fields, label } = CHANGES[kind]
    const { ways } = studio
    if (kind === 'sculpt') return ways.go('sculpt', { form: ways.held?.form ?? null })
    // What has to be told where to work is told by pointing.
    if (POINTED[kind] || fields.select?.needed) {
      const picked = ways.way === 'mesh' && ways.hand.picked.size
      if (ways.way !== 'mesh') ways.go('mesh')
      if (POINTED[kind] && kind !== 'bridge') return ways.hand.use(POINTED[kind])
      if (!picked || kind === 'bridge') return ways.says(kind === 'bridge' ? 'Pick two ends, then press Bridge' : `Pick what ${label.toLowerCase()} is about first, then add it again`)
      return set([...list, { kind, select: ways.hand.both(), ...fresh(kind, studio, object) }], label)
    }
    const other = Object.entries(fields).find(([, field]) => field.needed && field.kind === 'object')?.[0]
    if (other) {
      const all = bodies(studio.scene, object.name)
      if (!all.length) throw new Error(`${label} needs another body in the model`)
      return studio.bridge.menu(anchor, all.slice(0, 60).map((name) => ({ title: name, run: () => studio.attempt(() => set([...list, { kind, [other]: name }], label)) })))
    }
    return set([...list, { kind, ...fresh(kind, studio, object) }], label)
  }
}

// fresh are numbers for a new change that fit the size of the body.
export function fresh(kind, studio, object) {
  const { box } = studio.builder.of(object, studio.scene)
  const wide = [0, 1, 2].map((i) => box.max[i] - box.min[i])
  const size = Number.isFinite(wide[0]) ? Math.max(...wide) : 1
  const part = (n) => Number((size * n).toPrecision(2)) || 0.001
  const middle = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2)
  const low = Number.isFinite(box.min[1]) ? box.min[1] : 0
  const of = {
    noise: () => ({ amount: part(0.05), size: part(0.3) }),
    displace: () => ({ height: part(0.02), size: part(0.2), within: true }),
    lattice: () => ({ moves: [{ part: 'top', by: [part(0.1), 0, 0] }] }),
    follow: () => ({ path: [0, 0.5, 1].map((t) => [round(middle[0] + Math.sin(t * Math.PI) * size * 0.2, 3), round(low + wide[1] * t, 3), round(middle[2], 3)]) }),
    finer: () => ({ edge: part(0.05) }),
    solidify: () => ({ by: part(0.03) }),
    extrude: () => ({ by: part(0.2) }),
    inset: () => ({ by: part(0.05) }),
    bevel: () => ({ width: part(0.03) }),
    move: () => ({ out: part(0.05), limit: 2 }),
    slide: () => ({ to: 'up' }),
    wrap: () => ({ offset: part(0.002) }),
  }
  return of[kind]?.() ?? {}
}
