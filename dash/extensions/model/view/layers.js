// layers.js: the layers of a texture as a list, those of a material as well as the paint on one object: the uppermost first,
// each a line that opens, hidden or taken away, put higher or lower, with a control for every field.
import { html, nothing } from '../~kit/html.js'
import { LAYER, PAINTED, PAINTS } from '../paint/fields.js'
import { LAYERS } from '../paint/patterns.js'
import { TEXTURED } from '../paint/ready.js'
import { strokesIn } from './painting.js'
import { folder, lines, saysChoice } from './wide-fields.js'

const FIRST = ['color', 'color2', 'opacity', 'roughness', 'metalness', 'height']
const PLACED = { stroke: 'brush', decal: 'decal', text: 'text' } // these are put on by hand
const cap = (words) => words[0].toUpperCase() + words.slice(1)

// layerSays tells in short what a layer is and where.
export function layerSays(layer) {
  const strokes = strokesIn(layer)
  if (strokes) return `${strokes.length} stroke${strokes.length === 1 ? '' : 's'}`
  const masks = [layer.mask ?? []].flat()
  return [layer.text ?? layer.file?.slice(layer.file.lastIndexOf('/') + 1), layer.select && saysChoice(layer.select).toLowerCase(), masks.length && `by ${[...new Set(masks.map(({ by }) => by))].slice(0, 3).join(', ')}`].filter(Boolean).join(', ')
}

export class Layers {
  constructor(studio) {
    this.studio = studio
    this.open = new Set() // the lines that somebody has opened
    this.was = new Map() // how much a layer covered before it was hidden
  }

  // page is the list. of says whose they are, own whether they are paint on one object, and set(list, title, live) writes others.
  page({ of, list, set, own = false }) {
    const { studio } = this
    const { readOnly } = studio
    const add = (event) => studio.bridge.menu(event.currentTarget, this.menu({ of, list, set, own }))
    if (readOnly && !list.length) return nothing
    return html`<div class="layers">
      ${list.map((_, i) => list.length - 1 - i).map((i) => this.line(list[i], i, { of, list, set, own, readOnly }))}
      ${readOnly ? nothing : html`<button type="button" class="fd-key add-line" data-size="small" aria-haspopup="menu" @click=${add}><fd-icon name="plus" size="13"></fd-icon>${own ? 'Add paint' : 'Add a layer'}</button>`}
    </div>`
  }

  line(layer, i, { of, list, set, own, readOnly }) {
    const { studio } = this
    const { label, fields } = PAINTS[layer.kind]
    const id = `${of}\n${i}`
    const open = this.open.has(id)
    const hidden = layer.opacity === 0
    const turn = () => {
      if (open) this.open.delete(id)
      else this.open.add(id)
      studio.draw('panes')
    }
    const put = (next, title, now) => studio.attempt(() => set(next, title, now))
    const hide = () => {
      const { opacity, ...rest } = layer
      if (!hidden) this.was.set(id, opacity)
      const before = this.was.get(id)
      put(list.with(i, hidden ? { ...rest, ...(before === undefined ? {} : { opacity: before }) } : { ...layer, opacity: 0 }), `${hidden ? 'Show' : 'Hide'} ${label.toLowerCase()}`)
    }
    const move = (by) => () => put(list.with(i, list[i + by]).with(i + by, layer), 'Order of the layers')
    const all = { ...fields, ...(own ? PAINTED : LAYER) }
    const change = (next, now) => put(list.with(i, { kind: layer.kind, ...next }), label, now)
    const about = { of: id, disabled: readOnly, studio, keep: ['kind'] }
    const rest = Object.keys(LAYER).filter((key) => !FIRST.includes(key) && key !== 'mask')
    return html`<div class="step" ?data-hidden=${hidden}><div class="step-head"><i class="tint" style=${layer.color ? `background:${layer.color}` : nothing} ?data-none=${!layer.color}></i>${folder(label, open, turn, layerSays(layer))}${readOnly
        ? nothing
        : html`${i < list.length - 1 ? html`<button type="button" class="fd-tool" aria-label=${`${label}: higher`} data-tip="Higher" @click=${move(1)}><fd-icon name="chevron-up" size="14"></fd-icon></button>` : nothing}${i ? html`<button type="button" class="fd-tool" aria-label=${`${label}: lower`} data-tip="Lower" @click=${move(-1)}><fd-icon name="chevron-down" size="14"></fd-icon></button>` : nothing}<button type="button" class="fd-tool" aria-pressed=${hidden} aria-label=${`Hide ${label.toLowerCase()}`} data-tip=${hidden ? 'Show it' : 'Hide it'} @click=${hide}><fd-icon name=${hidden ? 'eye-off' : 'eye'} size="14"></fd-icon></button><button type="button" class="fd-tool" aria-label=${`Take ${label.toLowerCase()} away`} data-tip="Take it away" @click=${() => put(list.toSpliced(i, 1), `Without ${label.toLowerCase()}`)}><fd-icon name="x" size="14"></fd-icon></button>`}</div>
      ${!open
        ? nothing
        : html`${lines(all, layer, change, { ...about, only: [...FIRST, ...Object.keys(fields).filter((key) => key !== 'points')] })}
          ${layer.kind === 'stroke' ? html`<p class="fd-caption">Along ${layer.points.length} place${layer.points.length === 1 ? '' : 's'}.</p>` : nothing}
          <details class="more" ?open=${Boolean(layer.mask || layer.select)}><summary>Where it is</summary>${lines(all, layer, change, { ...about, only: ['mask', ...(own ? ['select'] : [])] })}</details>
          <details class="more"><summary>More</summary>${lines(all, layer, change, { ...about, only: rest })}</details>`}
    </div>`
  }

  // menu offers every kind there is, what a ready texture is made of, and for one object what is put on by hand.
  menu({ of, list, set, own }) {
    const { studio } = this
    const add = (layers, title) => studio.attempt(() => {
      this.open.add(`${of}\n${list.length + layers.length - 1}`)
      return set([...list, ...layers], title)
    })
    const kinds = Object.entries(LAYERS).map(([kind, { label }]) => ({ title: label ?? cap(kind), run: () => (kind === 'picture' ? this.picture(add) : add([{ kind }], label ?? kind)) }))
    const hand = own ? Object.entries(PLACED).map(([kind, tool]) => ({ title: PAINTS[kind].label, run: () => studio.attempt(() => (studio.ways.go('paint'), studio.ways.change({ tool }))) })) : []
    return [
      ...hand,
      ...(hand.length ? [null] : []),
      { title: 'A pattern', items: kinds },
      ...Object.entries(TEXTURED.groups).map(([group, names]) => ({ title: group.replace(/^Textured: /, 'As '), items: names.map((name) => ({ title: name, run: () => add(TEXTURED.looks[name].layers ?? [], name) })) })),
    ]
  }

  async picture(add) {
    const { studio } = this
    await studio.findImages()
    if (!studio.images.length) throw new Error('There is no .png, .jpg or .webp in the project: drop one on the page first')
    return studio.bridge.menu({ x: innerWidth - 320, y: 200 }, studio.images.slice(0, 60).map((file) => ({ title: file, run: () => add([{ kind: 'picture', file }], 'A picture') })))
  }
}
