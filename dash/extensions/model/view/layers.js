// layers.js: the layers of a texture as a list, those of a material as well as the paint on one object: the uppermost first,
// each a line that opens, hidden or taken away, put higher or lower, with a control for every field.
import { html, nothing } from '../~kit/html.js'
import { READY } from '../doc/looks.js'
import { LAYER, PAINTED, PAINTS } from '../paint/fields.js'
import { LAYERS } from '../paint/patterns.js'
import { TEXTURED } from '../paint/ready.js'
import { belowOf } from '../paint/stack.js'
import { folder, lines, saysChoice } from './wide-fields.js'

const FIRST = ['color', 'color2', 'opacity', 'roughness', 'metalness', 'height']
const PLACED = { stroke: 'brush', decal: 'decal', text: 'text', label: 'label' } // these are put on by hand
const KEPT = ['name', 'hidden', 'from', 'parameters', 'strokes', 'layers', 'points'] // these have a place of their own in the page
const HANDS = ['points', 'strokes', 'layers', 'from', 'parameters', 'name']
const cap = (words) => words[0].toUpperCase() + words.slice(1)

// layerSays tells in short what a layer is and where.
export function layerSays(layer) {
  const masks = [layer.mask ?? []].flat()
  const strokes = layer.strokes?.length ?? (layer.kind === 'stroke' ? 1 : null)
  return [strokes === null ? null : `${strokes} stroke${strokes === 1 ? '' : 's'}`, layer.text ?? layer.file?.slice(layer.file.lastIndexOf('/') + 1), layer.select && saysChoice(layer.select).toLowerCase(), masks.length && `by ${[...new Set(masks.map(({ by, name }) => (by === 'strokes' ? 'hand' : by === 'group' ? (name ?? 'several') : by)))].slice(0, 3).join(', ')}`].filter(Boolean).join(', ')
}

// fieldsOfLayer are the controls of all that a layer says: first what is told most. own is whether it is paint on one body, and
// put(next, live) writes another in its place. With masks they are among them; without names fields that stand elsewhere.
export function fieldsOfLayer(layer, { own, of, disabled, studio, put, masks = false, without = [], layers }) {
  const { fields } = PAINTS[layer.kind]
  const all = { ...fields, ...(own ? PAINTED : LAYER) }
  for (const key of [...(PAINTS[layer.kind].without ?? []), ...without]) delete all[key]
  const change = (next, now) => put({ kind: layer.kind, ...next }, now)
  const about = { of, disabled, studio, layers, keep: ['kind', ...KEPT.filter((key) => layer[key] !== undefined)] }
  const has = (keys) => keys.filter((key) => all[key])
  const rest = Object.keys(LAYER).filter((key) => !FIRST.includes(key) && key !== 'mask' && !(key in fields))
  return html`${lines(all, layer, change, { ...about, only: [...has(FIRST), ...Object.keys(fields).filter((key) => !HANDS.includes(key))] })}
    ${layer.kind === 'stroke' ? html`<p class="fd-caption">Along ${layer.points.length} place${layer.points.length === 1 ? '' : 's'}.</p>` : nothing}
    ${masks ? html`<details class="more" ?open=${Boolean(layer.mask || layer.select)}><summary>Where it is</summary>${lines(all, layer, change, { ...about, only: has(['mask', 'select']) })}</details>` : own && all.select ? html`<details class="more" ?open=${Boolean(layer.select)}><summary>On which faces</summary>${lines(all, layer, change, { ...about, only: ['select'] })}</details>` : nothing}
    ${has(rest).length ? html`<details class="more"><summary>More</summary>${lines(all, layer, change, { ...about, only: has(rest) })}</details>` : nothing}`
}

export class Layers {
  constructor(studio) {
    this.studio = studio
    this.open = new Set() // the lines that somebody has opened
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
    const { label } = PAINTS[layer.kind]
    const id = `${of}\n${i}`
    const open = this.open.has(id)
    const { hidden = false } = layer
    const turn = () => {
      if (open) this.open.delete(id)
      else this.open.add(id)
      studio.draw('panes')
    }
    const put = (next, title, now) => studio.attempt(() => set(next, title, now))
    const hide = () => {
      const { hidden: _, ...shown } = layer
      put(list.with(i, hidden ? shown : { ...shown, hidden: true }), `${hidden ? 'Show' : 'Hide'} ${label.toLowerCase()}`)
    }
    const move = (by) => () => put(list.with(i, list[i + by]).with(i + by, layer), 'Order of the layers')
    return html`<div class="step" ?data-hidden=${hidden}><div class="step-head"><i class="tint" style=${layer.color ? `background:${layer.color}` : nothing} ?data-none=${!layer.color}></i>${folder(label, open, turn, layerSays(layer))}${readOnly
        ? nothing
        : html`${i < list.length - 1 ? html`<button type="button" class="fd-tool" aria-label=${`${label}: higher`} data-tip="Higher" @click=${move(1)}><fd-icon name="chevron-up" size="14"></fd-icon></button>` : nothing}${i ? html`<button type="button" class="fd-tool" aria-label=${`${label}: lower`} data-tip="Lower" @click=${move(-1)}><fd-icon name="chevron-down" size="14"></fd-icon></button>` : nothing}<button type="button" class="fd-tool" aria-pressed=${hidden} aria-label=${`Hide ${label.toLowerCase()}`} data-tip=${hidden ? 'Show it' : 'Hide it'} @click=${hide}><fd-icon name=${hidden ? 'eye-off' : 'eye'} size="14"></fd-icon></button><button type="button" class="fd-tool" aria-label=${`Take ${label.toLowerCase()} away`} data-tip="Take it away" @click=${() => put(list.toSpliced(i, 1), `Without ${label.toLowerCase()}`)}><fd-icon name="x" size="14"></fd-icon></button>`}</div>
      ${!open
        ? nothing
        : fieldsOfLayer(layer, { own, of: id, disabled: readOnly, studio, masks: true, layers: belowOf(list, [i]).map((row) => row.layer.name).filter(Boolean), put: (next, now) => put(list.with(i, next), label, now) })}
    </div>`
  }

  // menu offers every kind there is, what a ready texture is made of, and for one object what is put on by hand.
  menu({ of, list, set, own }) {
    const { studio } = this
    const add = (layers, title) => studio.attempt(() => {
      this.open.add(`${of}\n${list.length + layers.length - 1}`)
      return set([...list, ...layers], title)
    })
    const kinds = Object.entries(LAYERS).map(([kind, { label }]) => ({ title: label ?? cap(kind), run: () => (kind === 'picture' ? studio.attempt(() => pictureFor(studio, add)) : add([{ kind }], label ?? kind)) }))
    const hand = own ? Object.entries(PLACED).map(([kind, tool]) => ({ title: PAINTS[kind].label, run: () => studio.attempt(() => (studio.ways.go('paint'), studio.ways.change({ tool }))) })) : []
    return [
      ...hand,
      ...(hand.length ? [null] : []),
      { title: 'A pattern', items: kinds },
      ...Object.entries(TEXTURED.groups).map(([group, names]) => ({ title: group.replace(/^Textured: /, 'As '), items: names.map((name) => ({ title: name, run: () => add(READY[name].layers ?? [], name) })) })),
    ]
  }

}

// pictureFor has somebody choose one of the project's pictures, and gives add the layer that shows it.
export async function pictureFor(studio, add) {
  await studio.findImages()
  if (!studio.images.length) throw new Error('There is no .png, .jpg, .webp or .svg in the project: drop one on the page first')
  return studio.bridge.menu({ x: innerWidth - 320, y: 200 }, studio.images.slice(0, 60).map((file) => ({ title: file, run: () => studio.attempt(() => add([{ kind: 'picture', file }], 'A picture')) })))
}
