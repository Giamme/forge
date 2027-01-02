// shelf-pane.js: the pane of what a texture is made with: materials, those of the model, of the project's shelf, of a
// person's own and the ready ones, parts that go onto a body where one lets go of them, and while somebody paints also masks, tips of brushes and stencils. A press gives one to
// what is picked; it can also be dragged onto a body, a layer or a mask. What is kept where is stock.js.
import { html, live, nothing, render } from '../~kit/html.js'
import { usersOf } from '../doc/edit.js'
import { adopt } from './about-look.js'
import { dragged } from './carrying.js'
import { signFor } from './menu.js'

// KINDS are what lies on the shelf. for says when it is of use: a material always, all else to a hand that paints.
export const KINDS = {
  materials: { title: 'Materials', icon: 'circle-dot', one: 'material' },
  masks: { title: 'Masks', icon: 'brush-mask', one: 'mask' },
  tips: { title: 'Tips', icon: 'paintbrush', one: 'tip' },
  stencils: { title: 'Stencils', icon: 'square-dashed', one: 'stencil' },
}
// Who builds takes parts, too.
const BUILT = { materials: KINDS.materials, parts: { title: 'Parts', icon: 'part', one: 'part' } }
// To a brush that sculpts, tips and stencils are what it presses in: those of them that are pictures.
const PRESSED = {
  materials: KINDS.materials,
  tips: { title: 'Stamps', icon: 'brush-stamp', one: 'stamp' },
  stencils: { title: 'Patterns', icon: 'brush-pattern', one: 'pattern' },
}
const PLACES = { project: 'On the project’s shelf', mine: 'On my own shelf' }
const MANY = 24 // things from which on there is a field to look for one

export class ShelfPane {
  // ball(look, size, wanted) draws a material, or only its colour. shots has the pictures of all else (balls.js), each an address, or null until it is
  // there.
  constructor(studio, el, ball, shots) {
    this.studio = studio
    this.el = el
    this.ball = ball
    this.shots = shots
    this.kind = 'materials'
    this.find = ''
    // Only the groups that somebody has come to get their pictures: a hundred textures take a slow computer half a minute.
    this.seen = new Set()
    this.watch = new IntersectionObserver((entries) => {
      const more = entries.filter(({ target, isIntersecting, boundingClientRect: { height } }) => isIntersecting && height > 0 && !this.seen.has(target.dataset.group))
      for (const { target } of more) this.seen.add(target.dataset.group)
      if (more.length) studio.draw('panes')
    })
  }

  // kinds are those that are of use now.
  get kinds() {
    return { paint: KINDS, sculpt: PRESSED }[this.studio.ways?.way] ?? BUILT
  }

  get paints() {
    return this.studio.ways?.way === 'paint'
  }

  draw() {
    const { studio, paints, kinds } = this
    const kind = kinds[this.kind] ? this.kind : 'materials'
    const { stock, readOnly } = studio
    const all = stock.list(kind).filter((entry) => paints || kinds === BUILT || kind === 'materials' || stock.pictureOf(entry))
    const wanted = this.find.trim().toLowerCase()
    const found = wanted ? all.filter(({ name, about = '', tags = [], group = '' }) => [name, about, group, ...tags].join(' ').toLowerCase().includes(wanted)) : all
    const groups = new Map()
    for (const one of found) {
      const title = PLACES[one.place] ?? one.group ?? 'Ready'
      if (!groups.has(title)) groups.set(title, [])
      groups.get(title).push(one)
    }
    const { one, title } = kinds[kind]
    render(
      html`${kinds ? html`<div class="shelf-kinds"><fd-segmented label="What lies on the shelf" .options=${Object.entries(kinds).map(([value, { title, icon }]) => ({ value, title, icon }))} .value=${live(kind)} @change=${({ detail }) => ((this.kind = detail.value), studio.draw('panes'))}></fd-segmented><b>${title}</b></div>` : nothing}
        ${all.length >= MANY || this.find ? html`<div class="find"><fd-search placeholder=${`Find a ${one}`} .value=${this.find} @input=${({ detail }) => ((this.find = detail.value), studio.draw('panes'))}></fd-search></div>` : nothing}
        <div class="fd-scroll">
          ${kind === 'materials' && !wanted ? this.own() : nothing}
          ${readOnly ? nothing : [...groups].map(([title, list]) => html`<section class="fd-section balls" data-group=${`${kind} ${title}`}><h3>${title}</h3><div class="grid">${list.map((entry) => this.entry(entry, { wanted: this.seen.has(`${kind} ${title}`) }))}</div></section>`)}
          ${found.length || readOnly ? nothing : html`<p class="fd-caption shelf-none">${wanted ? `No ${one} is called that. Ask your AI to make it.` : `No ${one} yet.`}</p>`}
        </div>
        ${readOnly || (kinds === BUILT && kind === 'materials') ? nothing : this.foot(kind)}`,
      this.el,
    )
    // Asked anew each time: while the pane has no height yet all of them are in one place.
    this.watch.disconnect()
    for (const one of this.el.querySelectorAll('[data-group]')) if (!this.seen.has(one.dataset.group)) this.watch.observe(one)
  }

  // own are the materials of the open model.
  own() {
    const { studio } = this
    const { scene, readOnly, picked } = studio
    const own = Object.entries(scene.materials)
    return html`<section class="fd-section balls first-section"><h3><span>In this model</span><span class="fd-spacer"></span>${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="New material" data-tip="New material" @click=${() => studio.attempt(() => (studio.pick([]), adopt(studio)))}><fd-icon name="plus" size="15"></fd-icon></button>`}</h3>
      ${own.length ? html`<div class="grid">${own.map(([name, look]) => this.entry({ kind: 'materials', place: 'model', name, look }, { on: !picked.length && studio.look === name, quiet: !usersOf(scene, name).length }))}</div>` : html`<p class="fd-caption">None yet. Pick an object and press one below, or drag one onto it.</p>`}
    </section>`
  }

  entry(entry, { on = this.isOn(entry), quiet = false, wanted = true } = {}) {
    const { studio } = this
    const { name, about, kind, look, wrong } = entry
    const tip = wrong ? `${name}: ${wrong}` : quiet ? `${name}: on nothing` : about
    return html`<button type="button" class="look" aria-pressed=${on} ?data-quiet=${quiet} draggable=${!studio.readOnly} data-tip=${tip || nothing}
      @dragstart=${(event) => dragged.begin(event, entry)} @dragend=${() => dragged.end()} @click=${() => studio.attempt(() => studio.stock.use(entry))}
      @contextmenu=${(event) => (event.preventDefault(), studio.bridge.menu({ x: event.clientX, y: event.clientY }, this.menuOf(entry)))}>${wrong ? html`<i class="shelf-shot"><fd-icon name="alert" size="18"></fd-icon></i>` : kind === 'materials' && look ? this.ball(look, 44, wanted) : this.shot(entry, wanted)}<span>${name}</span></button>`
  }

  // isOn says of a tip and of a stencil that the brush has it.
  isOn(entry) {
    return (entry.kind === 'tips' || entry.kind === 'stencils') && this.kinds !== BUILT && this.studio.stock.has(entry)
  }

  shot(entry, wanted = true) {
    const { stock } = this.studio
    const src = wanted && { parts: () => this.shots.part(entry), masks: () => this.shots.mask(stock.maskOf(entry)), tips: () => (this.paints ? this.shots.tip(stock.partOf(entry)) : this.shots.stencil({ kind: 'picture', file: stock.pictureOf(entry), scale: 1 })), stencils: () => this.shots.stencil(stock.partOf(entry)) }[entry.kind]?.()
    return src ? html`<img class="shelf-shot" src=${src} width="44" height="44" alt="" draggable="false" />` : html`<i class="shelf-shot"><fd-icon name=${this.kinds[entry.kind].icon} size="18"></fd-icon></i>`
  }

  // menuOf is all that can be done with one.
  menuOf(entry) {
    const { studio } = this
    const { stock, texturing } = studio
    const run = (work) => () => studio.attempt(work)
    const kept = entry.place === 'project' || entry.place === 'mine'
    const uses = {
      parts: [{ title: 'Put it into the model', icon: signFor('part'), run: run(() => stock.use(entry)) }],
      materials: [
        { title: studio.picked.length ? `Give it to ${studio.called()}` : 'Take it into the model', icon: signFor('palette'), run: run(() => stock.use(entry)) },
        ...(this.paints ? [{ title: 'Put it on as layers', icon: signFor('layers'), run: run(() => stock.layer(entry, texturing.above)) }] : []),
      ],
      masks: [{ title: texturing?.layer ? `Mask ${texturing.called} with it` : 'Pick a layer to mask', icon: signFor('square-dashed'), disabled: !texturing?.layer, run: run(() => stock.use(entry)) }],
      tips: [{ title: this.paints ? 'Paint with it' : 'Stamp with it', icon: signFor('paintbrush'), run: run(() => stock.use(entry)) }],
      stencils: [{ title: this.paints ? 'Paint through it' : 'Lay it all over', icon: signFor('paintbrush'), run: run(() => stock.use(entry)) }],
    }[entry.kind]
    return [
      ...uses,
      ...(entry.place === 'model' ? [null, ...this.saves('materials', () => stock.asMaterial(entry.name, entry.look))] : []),
      ...(kept ? [null, { title: entry.place === 'mine' ? 'Put it on the project’s shelf' : 'Put it on my own shelf', icon: 'copy', run: run(() => stock.copy(entry)) }, { title: 'Take it off the shelf', icon: 'trash', danger: true, run: run(() => stock.remove(entry)) }] : []),
    ]
  }

  // saves are the two shelves that something can go on. of() says what.
  saves(kind, of) {
    const { studio } = this
    return [
      { title: 'Save to the project’s shelf…', icon: 'save', run: () => studio.attempt(() => studio.stock.save(kind, 'project', of())) },
      { title: 'Save to my own shelf…', icon: 'save', run: () => studio.attempt(() => studio.stock.save(kind, 'mine', of())) },
    ]
  }

  // foot is the way to something new: made by the AI, or kept from what is picked.
  foot(kind) {
    const { studio } = this
    const { texturing, stock } = studio
    const { one } = this.kinds[kind]
    const asks = !this.paints && kind !== 'materials' ? { tips: 'Make a picture of heights to stamp with, a .png of 16 bits with light for high: ', stencils: 'Make a picture of heights that goes on into itself, for a pattern, a .png of 16 bits with light for high: ' } : { materials: 'Make a smart material: ', masks: texturing.layer ? `Make a mask for the layer ${texturing.told.name}: ` : 'Make a smart mask for the shelf: ', tips: 'Make a brush tip for the shelf: ', stencils: 'Make a stencil for the shelf: ' }
    const can = stock.keeps(kind)
    const { did } = stock
    return html`<div class="shelf-foot">
      ${did ? html`<p class="fd-caption shelf-did" role="status"><span>${did.said}</span><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.attempt(did.back)}>Undo</button></p>` : nothing}
      <button type="button" class="fd-key" data-size="small" @click=${() => studio.ask(asks[kind])}><fd-icon name="sparkles" size="13"></fd-icon>Ask for a ${one}…</button>
      <button type="button" class="fd-key" data-size="small" data-variant="ghost" ?disabled=${!can} data-tip=${can ? `Save ${can.title} to the shelf` : `Pick what you want to save as a ${one}`} aria-haspopup="menu" @click=${({ currentTarget }) => studio.bridge.menu(currentTarget, this.saves(kind, () => stock.keeps(kind)))}><fd-icon name="save" size="13"></fd-icon>Save to the shelf</button>
    </div>`
  }
}
