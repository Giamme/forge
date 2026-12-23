// by.js: what draws: Imagine's own model, or ComfyUI with one of its ways. Whichever can is taken, until one is picked.
import { html, nothing, render } from '../~kit/html.js'
import { Comfy } from '../engine/comfy.js'

export class By {
  constructor(studio) {
    this.studio = studio
    this.comfy = new Comfy(studio.bridge)
    this.ways = null // how ComfyUI can draw: {ways: [{id, title, about, graph}], picked}, while it runs
    this.el = Object.assign(document.createElement('fd-popover'), { className: 'pop by-pop', role: 'dialog', ariaLabel: 'What draws it' })
    document.body.append(this.el)
  }

  open(anchor) {
    if (this.el.opened) return this.el.close()
    this.draw(true)
    this.el.open(anchor, { side: 'bottom', align: 'end' })
    // Somebody may have started ComfyUI since the page asked.
    this.studio.attempt(async () => {
      await this.studio.ask()
      this.ways = this.studio.stands.comfyui === null ? await this.comfy.ways() : null
      this.draw()
    })
    return undefined
  }

  draw(first = false) {
    if (!first && !this.el.opened) return
    const { studio, ways } = this
    const { draft, stands, model } = studio
    const { file } = model
    const why = (id) => (stands?.[id] ? stands[id].replace(/^Imagine’s own model cannot run here\. /, '') : null)
    const none = /cannot run here/.test(stands?.bonsai ?? '')
    render(
      html`<div role="radiogroup" aria-label="What draws it">
          ${this.choice(null, 'Whichever can', 'ComfyUI while it runs, else Imagine’s own model')}
          ${this.choice('bonsai', 'Imagine’s own model', file ? `${file.title}, ${file.license}` : '', stands?.bonsai === null)}
          ${none ? html`<p class="fd-caption">${why('bonsai')}</p>` : model.getting(draft.engine === 'comfyui' ? 'ghost' : 'primary')}
          ${this.choice('comfyui', 'ComfyUI', stands?.comfyui === null ? 'It runs on this computer' : (why('comfyui') ?? ''), stands?.comfyui === null)}
          ${ways?.ways.length ? html`<div class="row way"><span>Draws with</span><fd-select label="What ComfyUI draws with" .options=${ways.ways.map(({ id, title, about }) => ({ value: id, title, group: /^run-/.test(id) ? 'Workflows you ran' : about }))} .value=${ways.picked} ?disabled=${studio.locked} @change=${this.way}></fd-select></div>` : nothing}
        </div>`,
      this.el,
    )
  }

  choice(id, title, about, ready = null) {
    const on = this.studio.draft.engine === id
    return html`<button type="button" class="choice" role="radio" aria-checked=${String(on)} @click=${() => this.take(id)}>
      ${ready === null ? html`<fd-icon name="shuffle" size="16"></fd-icon>` : html`<fd-lamp state=${ready ? 'green' : 'off'} label=${ready ? 'Ready' : 'Not ready'}></fd-lamp>`}
      <span><b>${title}</b><small>${about}</small></span>
    </button>`
  }

  take(id) {
    this.studio.draft.engine = id
    this.studio.draw()
    this.draw()
  }

  way = ({ detail }) =>
    this.studio.attempt(async () => {
      const way = this.ways.ways.find(({ id }) => id === detail.value)
      await this.comfy.pick(way)
      this.ways.picked = way.id
      this.draw()
    })
}
