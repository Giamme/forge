// layer-tree.js: the pane of a body's texture while somebody paints it: all its layers as a tree with small pictures, the
// paint on this body above those of its material, and below that all that the picked one says, or its masks. What is done
// with them is texturing.js.
import { html, live, nothing } from '../~kit/html.js'
import { MATERIAL } from '../doc/looks.js'
import { LAYER, PAINTED, PAINTS } from '../paint/fields.js'
import { MASKS, PLACED } from '../paint/masks.js'
import { parametersOf, letGo, withParameter } from '../paint/smart.js'
import { rowsOf, titleOf } from '../paint/stack.js'
import { choice, control, labelOf, number, row } from './fields.js'
import { fieldsOfLayer, layerSays, pictureFor } from './layers.js'
import { signFor } from './menu.js'
import { listOf } from './texturing.js'
import { needs } from './wide-fields.js'

const TALL = 40 // px of a row
const cap = (words) => words[0].toUpperCase() + words.slice(1)
const percent = (n) => `${Math.round(n * 100)} %`

export class LayerTree {
  // looks has the balls and the fields of a material (about-look.js).
  constructor(studio, looks) {
    this.studio = studio
    this.looks = looks
  }

  get works() {
    return this.studio.texturing
  }

  page() {
    const { works } = this
    if (!works.held?.object) return nothing
    works.follow()
    return html`${this.tree()}${this.picked()}`
  }

  // ---- the tree

  rows() {
    const { works, studio } = this
    const { readOnly } = studio
    const out = []
    const add = ({ look, list }, depth) => {
      const shut = new Set()
      for (const { path, layer, group, hidden, depth: deep } of rowsOf(list)) {
        if ([...path.keys()].some((n) => n && shut.has(path.slice(0, n).join('.')))) continue
        const place = { look, path }
        const id = works.idOf(place)
        const open = group ? !works.folded.has(id) : undefined
        if (open === false) shut.add(path.join('.'))
        const picked = works.one && works.one.look === look && `${works.one.path}` === `${path}`
        const masked = works.isMasked(place)
        out.push({
          id,
          depth: depth + deep,
          title: titleOf(layer),
          note: [layerSays(layer), layer.opacity === undefined || layer.opacity === 1 ? '' : percent(layer.opacity), layer.blend ?? ''].filter(Boolean).join(', '),
          icon: group ? 'folder' : undefined,
          open,
          takes: group,
          dim: hidden,
          pictures: [
            ...(group ? [] : [{ id: 'layer', src: this.shot(place, layer), title: `${titleOf(layer)}: the brush goes on it`, on: picked && !works.masks }]),
            ...(masked ? [{ id: 'mask', src: this.shot(place, layer, true), title: `Mask of ${titleOf(layer)}: the brush goes on that`, on: picked && works.masks }] : []),
          ],
          actions: readOnly ? [] : [{ id: 'hidden', icon: layer.hidden ? 'eye-off' : 'eye', title: layer.hidden ? 'Show it' : 'Hide it', on: !!layer.hidden }],
        })
      }
    }
    const [paint, ...looks] = works.stacks
    add(paint, 0)
    for (const { look, list } of looks) {
      const id = works.idOf({ look, path: null })
      const open = list.length ? !works.folded.has(id) : undefined
      out.push({ id, depth: 0, title: look, note: 'material', locked: true, open, takes: true, pictures: [{ id: 'ball', src: this.looks.balls.of(studio.scene.materials[look]), title: `The material ${look}` }] })
      if (open) add({ look, list }, 1)
    }
    return out
  }

  // shot is the small picture of a layer or of its mask: until the engine has drawn it, a square of its colour.
  shot(place, layer, mask = false) {
    const drawn = this.studio.shots.of(place, { mask })
    if (drawn || mask) return drawn ?? null
    const colour = layer.color ?? PAINTS[layer.kind]?.base?.color
    return colour ? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1H0Z" fill="${colour}"/></svg>`)}` : null
  }

  tree() {
    const { studio, works } = this
    const { readOnly } = studio
    const rows = this.rows()
    const key = (id, title, icon, on, run, more = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${more.keys ?? nothing} aria-haspopup=${more.menu ? 'menu' : nothing} ?disabled=${!on} @click=${(event) => studio.attempt(() => run(event.currentTarget))}><fd-icon name=${icon} size="16"></fd-icon></button>`
    const layer = Boolean(works.layer)
    return html`<section class="fd-section stack" aria-label="Layers"><h3><span>Layers</span><span class="fd-spacer"></span>${readOnly
          ? nothing
          : html`<div class="fd-tools" role="group" aria-label="What to do with the layers">
              ${key('add', 'Add a layer', 'plus', true, (at) => studio.bridge.menu(at, this.menuToAdd()), { menu: true })}
              ${key('mask', 'Add a mask', 'brush-mask', layer, (at) => studio.bridge.menu(at, this.menuToMask()), { menu: true })}
              ${key('group', 'Put it into a group', 'folder-plus', layer, () => works.group(), { keys: 'Ctrl G' })}
              ${key('copy', 'Copy it', 'copy', layer, () => works.duplicate(), { keys: 'Ctrl D' })}
              ${key('drop', 'Take it away', 'trash', layer, () => works.drop(), { keys: 'Delete' })}
            </div>`}</h3>
      ${this.strip()}
      ${rows.length
        ? html`<fd-tree tall label="Layers of the texture, the uppermost first" style=${`height: ${Math.min(rows.length, 9.5) * TALL + 4}px`}
            ?renames=${!readOnly} ?moves=${!readOnly} .rows=${rows} .selected=${works.places.map((one) => works.idOf(one))}
            @select=${({ detail }) => this.pick(detail, rows)}
            @picture=${({ detail }) => this.pictured(detail)}
            @toggle=${({ detail: { id } }) => (works.folded.delete(id) || works.folded.add(id), studio.draw('panes'))}
            @rename=${({ detail }) => studio.attempt(() => works.rename(detail.id, detail.title))}
            @action=${({ detail }) => studio.attempt(() => works.hide(detail.id))}
            @move=${({ detail }) => studio.attempt(() => works.moveTo(detail))}
            @menu=${({ detail }) => studio.bridge.menu({ x: detail.x, y: detail.y }, this.menuOf())}></fd-tree>`
        : html`<p class="fd-caption">Nothing on it yet: paint, add a layer, or give it a material from the shelf.</p>`}
    </section>`
  }

  // strip is how what is picked goes with what lies beneath it.
  strip() {
    const { studio, works } = this
    const { one, layer } = works
    if (!layer) return nothing
    const { readOnly } = studio
    const set = (field) => ({ detail }) => studio.attempt(() => works.change(one, { [field]: detail.value }, `${labelOf(field)} of ${titleOf(layer)}`))
    const opacity = layer.opacity ?? 1
    const cover = (now) => ({ detail }) => studio.attempt(() => works.change(one, { opacity: detail.value === 1 ? null : detail.value }, `Opacity of ${titleOf(layer)}`, now))
    return html`<div class="stack-strip">${choice({ label: 'How it goes with what lies beneath', value: layer.blend ?? 'normal', disabled: readOnly, options: LAYER.blend.from.map((value) => ({ value, title: cap(value) })), set: (value) => set('blend')({ detail: { value: value === 'normal' ? null : value } }) })}
      <fd-slider label="Opacity" min="0" max="1" step="0.01" ?disabled=${readOnly} .value=${live(opacity)} @input=${cover(true)} @change=${cover(false)}></fd-slider>
      ${number({ tip: 'Opacity', value: opacity, min: 0, max: 1, step: 0.05, digits: 2, disabled: readOnly, set: (n, now) => cover(now)({ detail: { value: n ?? 1 } }) })}</div>`
  }

  pick({ id, add, range, from }, rows) {
    const { works } = this
    const ids = rows.map((one) => one.id)
    const was = works.places.map((one) => works.idOf(one))
    const [a, b] = [ids.indexOf(from), ids.indexOf(id)].sort((x, y) => x - y)
    const next = range && a >= 0 ? ids.slice(a, b + 1) : add ? (was.includes(id) ? was.filter((one) => one !== id) : [...was, id]) : [id]
    works.pick(next.map((one) => works.placeOf(one)))
  }

  pictured({ id, picture }) {
    const { works } = this
    works.pick([works.placeOf(id)], { masks: picture === 'mask' })
  }

  // ---- menus

  menuToAdd() {
    const { studio, works } = this
    const kinds = (list) => list.map(([kind, { label }]) => ({ title: label ?? cap(kind), run: () => studio.attempt(() => this.add(kind, label ?? cap(kind))) }))
    const hand = [['strokes', 'brush'], ['decal', 'decal'], ['text', 'text'], ['label', 'label']]
    const patterns = Object.entries(PAINTS).filter(([kind, { filter }]) => !filter && !['stroke', 'strokes', 'decal', 'text', 'label', 'group'].includes(kind))
    // What changes all that lies beneath; clone and smudge are for a hand alone.
    const filters = Object.entries(PAINTS).filter(([, { filter, fields }]) => filter && !fields.strokes?.needed)
    return [
      { title: 'Paint by hand', icon: signFor('paintbrush'), run: () => studio.attempt(() => (works.pick([]), studio.ways.change({ tool: 'brush' }))) },
      ...hand.slice(1).map(([kind, tool]) => ({ title: PAINTS[kind].label, icon: signFor({ text: 'type', label: 'tag' }[tool] ?? 'image'), run: () => studio.ways.change({ tool }) })),
      { title: 'A group', icon: signFor('folder'), run: () => studio.attempt(() => works.add([{ kind: 'group', layers: [] }], 'An empty group')) },
      null,
      { title: 'A pattern', items: kinds(patterns) },
      { title: 'Change what is beneath', items: kinds(filters) },
      null,
      { title: 'Ask for a material…', icon: 'sparkles', run: () => studio.ask('Make a smart material: ') },
    ]
  }

  async add(kind, title) {
    const { studio, works } = this
    if (kind === 'picture') return pictureFor(studio, (layers, called) => works.add(layers, called))
    return works.add([{ kind, ...needs(PAINTS[kind].fields) }], title)
  }

  // menuToMask is every way to say where a layer is: by hand, or by a rule.
  menuToMask() {
    const { studio, works } = this
    const { one } = works
    const table = one.look === null ? PLACED : MASKS
    const below = works.below(one)
    const add = (mask, title) => () => studio.attempt(() => works.addMask(one, mask, title))
    const byHand = (full) => () => studio.attempt(() => this.byHand(full))
    return [
      { title: 'Paint it by hand: nothing shows yet', icon: signFor('brush-mask'), run: byHand(false) },
      { title: 'Rub out by hand: all of it shows', icon: signFor('eraser'), run: byHand(true) },
      null,
      ...Object.entries(table).filter(([by, { fields }]) => !['strokes', 'stroke', 'group'].includes(by) && (by === 'pattern' || by === 'formula' || !Object.values(fields).some((field) => field.needed))).map(([by, { label, fields }]) => ({ title: `By ${label.toLowerCase()}`, run: add({ by, ...needs(fields) }, `Mask by ${label.toLowerCase()}`) })),
      ...(below.length ? [{ title: 'By another layer', items: below.slice(0, 40).map((other) => ({ title: other.title, run: () => studio.attempt(() => works.goBy(one, other)) })) }] : []),
      null,
      { title: 'Ask for a mask…', icon: 'sparkles', run: () => studio.ask(`Make a mask for the layer ${titleOf(works.layer)}: `) },
    ]
  }

  // byHand has the brush go on the mask of what is picked, which begins with nothing or with all of the layer.
  byHand(full) {
    const { studio, works } = this
    const { one } = works
    if (one.look === null) works.addMask(one, { by: 'strokes', ...(full ? { full } : {}), strokes: [] }, 'A mask to paint')
    else works.pick([one], { masks: true })
    studio.ways.change({ tool: full ? 'erase' : 'brush' })
  }

  menuOf() {
    const { studio, works } = this
    const { one, layer } = works
    if (!layer) return this.menuToAdd()
    const entry = (title, icon, run, more = {}) => ({ title, icon: signFor(icon), run: () => studio.attempt(run), ...more })
    return [
      entry('Rename', 'pencil', () => document.querySelector('.stack fd-tree')?.rename(works.idOf(one)), { keys: 'F2' }),
      entry(layer.hidden ? 'Show it' : 'Hide it', layer.hidden ? 'eye' : 'eye-off', () => works.hide(works.idOf(one))),
      entry('Copy it', 'copy', () => works.duplicate(), { keys: 'Ctrl D' }),
      entry('Higher', 'chevron-up', () => works.raise(1), { keys: 'Alt ArrowUp' }),
      entry('Lower', 'chevron-down', () => works.raise(-1), { keys: 'Alt ArrowDown' }),
      null,
      entry('Put it into a group', 'folder-plus', () => works.group(), { keys: 'Ctrl G' }),
      ...(layer.kind === 'group' ? [entry('Take the group apart', 'folder-open', () => works.ungroup(), { keys: 'Ctrl Shift G' })] : []),
      { title: 'Add a mask', icon: 'square-dashed', items: this.menuToMask() },
      null,
      entry('Take it away', 'trash', () => works.drop(), { keys: 'Delete', danger: true }),
    ]
  }

  // ---- what is picked

  picked() {
    const { studio, works } = this
    const { one, layer } = works
    if (works.places.length > 1) return html`<section class="fd-section"><p class="fd-caption">${works.places.length} layers are picked: group them, move them, or take them away.</p></section>`
    if (!one) return nothing
    if (!layer) {
      const look = studio.scene.materials[one.look]
      const set = (thing, title, now) => studio.edit(title, (scene) => ({ ...scene, materials: { ...scene.materials, [one.look]: thing } }), { live: now })
      return look?.parameters ? html`<section class="fd-section" aria-label=${`What one turns of ${one.look}`}>${this.turns(look, MATERIAL, set, one.look)}</section>` : nothing
    }
    const masked = works.isMasked(one)
    const which = [{ value: 'layer', title: 'The layer' }, { value: 'mask', title: 'Its mask' }]
    return html`<section class="fd-section of-layer" aria-label=${titleOf(layer)}><h3><span>${titleOf(layer)}</span><span class="fd-spacer"></span><fd-segmented label="What the brush goes on" .options=${which} .value=${live(works.masks ? 'mask' : 'layer')} @change=${({ detail }) => works.pick([one], { masks: detail.value === 'mask' })}></fd-segmented></h3>
      ${works.masks ? this.masks(one, layer, masked) : this.layer(one, layer)}
    </section>`
  }

  layer(place, layer) {
    const { studio, works } = this
    const put = (next, now) => studio.attempt(() => works.exchange(place, next, titleOf(layer), now))
    return html`${this.turns(layer, null, (thing, title, now) => works.exchange(place, thing, title, now), titleOf(layer))}
      ${fieldsOfLayer(layer, { own: place.look === null, of: `${works.held.name}\n${works.idOf(place)}`, disabled: studio.readOnly, studio, put, without: ['opacity', 'blend'] })}`
  }

  // turns are the few things that one turns of what is smart: a material, a group or a mask of the shelf.
  turns(thing, material, set, title) {
    const { studio } = this
    if (!thing?.parameters) return nothing
    const all = parametersOf(thing, material)
    return html`<div class="turns">${all.map(({ name, about, field, value, wrong }) => wrong
        ? html`<p class="wrong">${name}: ${wrong}</p>`
        : row(name, control({ ...field, of: field.of ?? value }, { name, value, disabled: studio.readOnly, of: `${title} ${name}`, studio, set: (next, now) => studio.attempt(() => set(withParameter(thing, name, next, material), `${name} of ${title}`, now)) }), about))}
      ${studio.readOnly ? nothing : html`<p class="fd-caption with-key">${thing.from ? `From the shelf: ${thing.from}` : 'It has names for what one turns'} <button type="button" class="fd-key" data-size="small" data-variant="ghost" data-tip="Its layers stay as they are, and nothing says any more what it came from" @click=${() => studio.attempt(() => set(letGo(thing), `${title} is its own`, false))}>Let go of it</button></p>`}</div>`
  }

  // masks are those of a layer, each with what it says; the last one on top.
  masks(place, layer) {
    const { studio, works } = this
    const { readOnly } = studio
    const { own, byHand } = works.masksOf(place)
    const field = (place.look === null ? PAINTED : LAYER).mask
    const set = (next, now) => studio.attempt(() => works.mask(place, listOf(next), `Mask of ${titleOf(layer)}`, now))
    return html`${own.map((mask, i) => this.turns(mask, null, (thing, title, now) => works.mask(place, own.with(i, thing), title, now), mask.name ?? 'Mask'))}
      ${own.length || byHand ? nothing : html`<p class="fd-caption">All of it shows. Rub some of it out, or add a mask: by hand, or by a rule such as edges.</p>`}
      ${own.length ? control(field, { name: 'mask', value: own, disabled: readOnly, of: `${works.held.name}\n${works.idOf(place)}`, studio, set, adds: () => this.menuToMask(), layers: works.below(place).map(({ name }) => name).filter(Boolean) }) : nothing}
      ${byHand ? html`<p class="fd-caption with-key">${byHand.strokes.length} stroke${byHand.strokes.length === 1 ? '' : 's'} by hand, on this body alone <button type="button" class="fd-key" data-size="small" data-variant="ghost" ?disabled=${readOnly} @click=${() => studio.attempt(() => works.paintMasks(place, () => null, `Without the painted mask of ${titleOf(layer)}`))}>Take it away</button></p>` : nothing}
      ${readOnly || own.length ? nothing : html`<button type="button" class="fd-key add-line" data-size="small" aria-haspopup="menu" @click=${(event) => studio.bridge.menu(event.currentTarget, this.menuToMask())}><fd-icon name="plus" size="13"></fd-icon>Add a mask</button>`}`
  }
}
