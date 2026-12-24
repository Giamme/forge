// several.js: keeping pictures in the project, or making its own lighter, from the wall: for one picture or for many at
// once, all in the same way.
import { html, render } from '../~kit/html.js'
import { gains } from '../pictures/fit.js'
import { keep, lighten } from './files.js'
import { Making } from './making.js'
import { bytes, many } from './words.js'

const WIDE = 1600 // pixels: more than that no page shows

export class Several {
  constructor(studio) {
    this.studio = studio
    this.making = null
    this.el = Object.assign(document.createElement('fd-popover'), { className: 'pop several-pop', role: 'dialog' })
    this.el.addEventListener('close', () => {
      this.making?.close()
      this.making = null
    })
    document.body.append(this.el)
  }

  // open asks how: goal is keep or lighter.
  open(anchor, items, goal) {
    this.el.close()
    this.goal = goal
    this.making = new Making(this.studio, items, { how: goal === 'lighter' ? { width: items.some(({ width }) => width > WIDE) ? WIDE : null, quality: 0.8 } : {}, changed: () => this.draw() })
    this.draw()
    this.el.ariaLabel = this.title
    this.el.open(anchor, { side: 'bottom', align: anchor instanceof Element ? 'end' : 'start' })
    this.el.querySelector('button')?.focus()
  }

  get title() {
    const { items } = this.making
    const what = items.length > 1 ? many(items.length, 'picture') : 'it'
    return this.goal === 'keep' ? `Keep ${what} in ${this.studio.project.name}` : `Make ${what} lighter`
  }

  draw() {
    const { making, goal, studio } = this
    if (!making) return
    const { items, done } = making
    const { there, after, before } = making.sum
    const off = studio.locked || !there || this.busy
    const folder = studio.files.goes
    render(
      html`<h3>${this.title}</h3>
        ${making.fields()}
        ${items.length > 1 ? html`<ul class="parts">${items.map((item) => this.part(item, done.get(item.key)))}</ul>` : ''}
        ${making.says({ instead: goal === 'lighter' })}
        ${goal === 'keep'
          ? html`<div class="row"><span class="to" title=${folder}>In ${folder || 'the project’s own folder'}</span><button type="button" class="fd-key" data-variant="primary" ?disabled=${off} @click=${() => this.write(() => keep(studio, making))}>Keep</button></div>`
          : html`<div class="row end"><button type="button" class="fd-key" ?disabled=${off} @click=${() => this.write(() => lighten(studio, making, { replace: false }))}>Write beside</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${off || after >= before} @click=${() => this.write(() => lighten(studio, making, { replace: true }))}>Replace</button></div>`}`,
      this.el,
    )
  }

  part({ title, small, size }, made) {
    const less = made?.file && gains(made.file.size, size)
    return html`<li><img src=${small} alt="" loading="lazy"><b>${title}</b><small ?data-old=${this.goal === 'lighter' && !!made && !less}>${made?.wrong ?? (made?.file ? (this.goal === 'keep' || less ? bytes(made.file.size) : 'stays') : '…')}</small></li>`
  }

  async write(work) {
    const { studio, making } = this
    this.busy = true
    this.draw()
    await studio.attempt(async () => {
      studio.must()
      await work()
      studio.picked.clear()
      if (this.making === making) this.el.close()
    })
    this.busy = false
    this.draw()
    studio.draw()
  }
}
