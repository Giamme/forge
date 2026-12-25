// ask.js: what should be on the picture, in words, and beside them how it is drawn, its shape, how many of it, and what
// draws it. It stands above everything that was made.
import { html, nothing, render } from '../~kit/html.js'
import { memoryFor } from '../engine/about.js'
import { sampleOf } from '../looks/looks.js'
import { LEAST, MOST, ratioOf, SHAPES, shapeById, sized } from '../pictures/shapes.js'
import { outline } from './outline.js'
import { lasts } from './words.js'

const COUNTS = [1, 2, 3, 4].map((value) => ({ value, title: String(value) }))
const LONG = 1200 // characters; the model reads about 500 words

export class Ask {
  // on: {by(anchor), better()}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
    this.looks = this.pop('looks-pop', 'How it is drawn')
    this.shapes = this.pop('shapes-pop', 'The shape of the picture')
    this.fresh = null // the look that somebody writes: {title, words}
  }

  pop(name, label) {
    const el = Object.assign(document.createElement('fd-popover'), { className: `pop ${name}`, role: 'dialog', ariaLabel: label })
    document.body.append(el)
    el.addEventListener('close', () => {
      this.fresh = null
      this.draw()
    })
    return el
  }

  get words() {
    return this.el.querySelector('textarea')
  }

  focus() {
    this.words?.focus()
  }

  draw() {
    const { studio } = this
    const { draft, engine, takes, model } = studio
    const look = studio.looks.find(draft.look)
    const shape = shapeById(draft.shape)
    const can = !!engine && !studio.locked
    render(
      html`<section class="say" aria-label="What should be on the picture">
        <div class="grows" data-words=${`${draft.words} `}><textarea rows="1" maxlength=${LONG} placeholder="What should be on the picture?" aria-label="What should be on the picture" .value=${draft.words} @input=${this.wrote} @keydown=${this.keys}></textarea></div>
        <div class="keys">
          <button type="button" class="pill" aria-haspopup="dialog" aria-expanded=${this.looks.opened} data-tip="How it is drawn" @click=${(event) => this.open(this.looks, event)}>${look ? html`${sample(look)}${look.title}` : html`<fd-icon name="palette" size="16"></fd-icon>Look`}</button>
          <button type="button" class="pill" aria-haspopup="dialog" aria-expanded=${this.shapes.opened} data-tip="Its shape" @click=${(event) => this.open(this.shapes, event)}>${outline(draft)}${shape?.title ?? `${draft.width} × ${draft.height}`}</button>
          <fd-segmented label="How many pictures" data-tip="How many pictures" .options=${COUNTS} .value=${draft.count} @change=${({ detail }) => this.set({ count: detail.value })}></fd-segmented>
          ${draft.seed === null ? nothing : html`<button type="button" class="pill" aria-label=${`Seed ${draft.seed}, which keeps the picture as it was where the words are the same. Let it go`} data-tip="Keeps the picture as it was where the words are the same. Press to let it go." @click=${() => this.set({ seed: null })}>Seed ${draft.seed}<fd-icon name="x" size="14"></fd-icon></button>`}
          <span class="end">
            ${draft.words.trim() ? html`<button type="button" class="fd-tool" aria-label="Have the Art director write it out" data-tip="Have the Art director write it out" ?disabled=${studio.locked} @click=${this.on.better}><fd-icon name="sparkles" size="16"></fd-icon></button>` : nothing}
            ${this.by()}
            ${can || model.ready || !studio.stands ? html`<button type="button" class="fd-key" data-variant="primary" ?disabled=${!can || !draft.words.trim()} data-tip=${takes ? `Takes about ${lasts(takes)}` : 'Draw it'} data-keys="Enter" @click=${this.go}>Draw</button>` : nothing}
          </span>
        </div>
        ${this.why()}
      </section>`,
      this.el,
    )
    if (this.looks.opened) this.drawLooks()
    if (this.shapes.opened) this.drawShapes()
  }

  // by is what draws: a lamp and its name, which opens the choice. Nothing has a name while none was picked or can draw.
  by() {
    const { studio } = this
    const { stands, engine, draft } = studio
    if (!stands) return nothing
    const name = { bonsai: 'Bonsai', comfyui: 'ComfyUI' }[engine ?? draft.engine]
    const state = engine ? 'Ready' : 'Not ready'
    return html`<button type="button" class="pill" aria-haspopup="dialog" data-tip="What draws it" @click=${({ currentTarget }) => this.on.by(currentTarget)}><fd-lamp ?decorative=${!name} state=${engine ? 'green' : 'off'} label=${state}></fd-lamp>${name ?? state}</button>`
  }

  // why says what is missing until something can draw.
  why() {
    const { studio } = this
    const { stands, engine, model } = studio
    if (!stands || engine) return nothing
    if (model.ready) return html`<p class="wrong">${stands[studio.draft.engine] ?? stands.bonsai}</p>`
    // Where the window has no graphics card, the model would be of no use.
    if (/cannot run here/.test(stands.bonsai ?? '')) return html`<p class="fd-caption">${stands.bonsai} ComfyUI draws for Imagine too, while it runs on this computer.</p>`
    return html`${model.getting()}<p class="fd-caption">ComfyUI draws for Imagine too, while it runs on this computer.</p>`
  }

  set(fields) {
    Object.assign(this.studio.draft, fields)
    this.studio.draw()
  }

  wrote = ({ target }) => this.set({ words: target.value })

  keys = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    this.go()
  }

  go = () => {
    const { studio } = this
    if (studio.engine && studio.draft.words.trim()) studio.attempt(() => studio.order())
  }

  open(el, { currentTarget }) {
    if (el.opened) return el.close()
    if (el === this.looks) this.drawLooks()
    else this.drawShapes()
    el.open(currentTarget, { side: 'bottom', align: 'start' })
    el.querySelector('[aria-checked="true"]')?.focus()
    this.draw()
    return undefined
  }

  // ---- how it is drawn

  drawLooks() {
    const { studio, fresh } = this
    const says = (name) => ({ target }) => ((fresh[name] = target.value), this.drawLooks())
    const { looks, draft, project } = studio
    const card = (id, title, inside, own = false) => html`<button type="button" class="look" role="radio" aria-checked=${String((draft.look ?? null) === id)} tabindex=${(draft.look ?? null) === id ? 0 : -1} title=${own ? looks.find(id).words : nothing} @click=${() => this.wear(id)} @contextmenu=${own ? (event) => this.ownMenu(event, id) : nothing}>${inside}<span>${title}</span></button>`
    render(
      fresh
        ? html`<form @submit=${this.keep}>
            <h3>${fresh.id ? 'Change the look' : 'New look'}</h3>
            <fd-field label="Name"><input .value=${fresh.title} maxlength="40" autocomplete="off" @input=${says('title')}></fd-field>
            <fd-field label="How it is drawn" help="Goes behind the words of every picture drawn in it."><textarea class="fd-input" rows="3" maxlength="300" .value=${fresh.words} @input=${says('words')}></textarea></fd-field>
            <div class="row"><button type="button" class="fd-key" data-variant="ghost" @click=${() => ((this.fresh = null), this.drawLooks())}>Back</button><button type="submit" class="fd-key" data-variant="primary" ?disabled=${!fresh.title.trim() || !fresh.words.trim()}>Save the look</button></div>
          </form>`
        : html`<div class="looks" role="radiogroup" aria-label="How it is drawn" @keydown=${this.arrows}>
              ${card(null, 'No look', html`<i class="blank"></i>`)}
              ${looks.own.map((one) => card(one.id, one.title, html`<i class="blank">${one.title.slice(0, 1).toUpperCase()}</i>`, true))}
              ${looks.all.filter((one) => !looks.own.includes(one)).map((one) => card(one.id, one.title, sample(one)))}
            </div>
            <div class="row foot">
              ${project ? html`<fd-switch label=${`In all of ${project.name}`} .value=${!!draft.look && looks.here === draft.look} ?disabled=${!draft.look || studio.locked} @change=${({ detail }) => studio.attempt(() => looks.use(detail.value ? draft.look : null)).then(() => this.draw())}></fd-switch>` : nothing}
              <span class="fd-spacer"></span>
              <button type="button" class="fd-key" data-variant="ghost" ?disabled=${studio.locked} @click=${() => this.write({ title: '', words: '' })}><fd-icon name="plus" size="14"></fd-icon>New look</button>
            </div>`,
      this.looks,
    )
  }

  wear(id) {
    this.set({ look: id })
    this.looks.close()
    this.focus()
  }

  write(look) {
    this.fresh = { ...look }
    this.drawLooks()
    this.looks.querySelector('input').focus()
  }

  keep = (event) => {
    event.preventDefault()
    const { studio, fresh } = this
    studio.attempt(async () => {
      studio.must()
      const look = await studio.looks.save(fresh)
      this.set({ look: look.id })
      this.looks.close()
    })
  }

  ownMenu(event, id) {
    const { studio } = this
    const look = studio.looks.find(id)
    studio.attempt(() =>
      studio.bridge.menu(event, [
        { title: 'Change', icon: 'pencil', disabled: studio.locked, run: () => this.write(look) },
        {
          title: 'Delete',
          icon: 'trash',
          danger: true,
          disabled: studio.locked,
          run: () =>
            studio.attempt(async () => {
              await studio.looks.remove(id)
              if (studio.draft.look === id) studio.draft.look = null
              this.draw()
            }),
        },
      ]),
    )
  }

  // ---- its shape

  drawShapes() {
    const { draft } = this.studio
    const exact = (side) => ({ detail }) => this.set({ shape: null, ...sized({ ...draft, [side]: detail.value }) })
    render(
      html`<div class="shapes" role="radiogroup" aria-label="The shape of the picture" @keydown=${this.arrows}>
          ${SHAPES.map((one) => html`<button type="button" class="shape" role="radio" aria-checked=${String(draft.shape === one.id)} tabindex=${draft.shape === one.id ? 0 : -1} @click=${() => (this.studio.shaped(one.id), this.shapes.close(), this.focus())}>${outline(one, 20)}<b>${one.title}</b><span>${one.for}</span><small>${ratioOf(one)}</small></button>`)}
        </div>
        <div class="row foot"><span>Exact size</span><span class="exact"><fd-number label="W" min=${LEAST} max=${MOST} step="16" .value=${draft.width} @change=${exact('width')}></fd-number><fd-number label="H" min=${LEAST} max=${MOST} step="16" .value=${draft.height} @change=${exact('height')}></fd-number></span></div>
        ${this.heavy()}`,
      this.shapes,
    )
  }

  // heavy says what a picture needs that is larger than any of the shapes, while Imagine's own model draws it.
  heavy() {
    const { draft, engine, model } = this.studio
    if (engine !== 'bonsai' || draft.width * draft.height <= 1.1e6) return nothing
    return html`<p class="fd-caption">So large, it needs about ${Math.round(memoryFor(draft, model.device))} GB of the graphics card’s memory.</p>`
  }

  // arrows go from one choice to the next, as in every group of them.
  arrows = (event) => {
    const all = [...event.currentTarget.querySelectorAll('[role="radio"]')]
    const at = all.indexOf(document.activeElement)
    if (at < 0) return
    const across = event.currentTarget.classList.contains('looks') ? Math.round(event.currentTarget.clientWidth / all[0].offsetWidth) : 1
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[event.key]
    if (!by || !all[at + by]) return
    event.preventDefault()
    all[at + by].focus()
  }
}

export const sample = (look) => (/^own-/.test(look.id) ? html`<i class="blank">${look.title.slice(0, 1).toUpperCase()}</i>` : html`<img src=${sampleOf(look)} alt="" loading="lazy">`)
