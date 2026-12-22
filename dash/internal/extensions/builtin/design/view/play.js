// play.js: the prototype: the board's pages as a browser shows them, with their links and their scripts, each
// in a window of its own size. A page runs here in a sandbox, and nowhere else in Design.
import { html, keyed, live, nothing, render } from '../~kit/html.js'
import { PRESETS } from './commands.js'

export class Play {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.at = null // {file, width, height, turn}
    this.sized = 'fit'
    new ResizeObserver(() => this.at && this.draw()).observe(el)
    el.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      this.close()
    })
  }

  open(frame = this.studio.board.start) {
    if (!frame) return
    this.at = { id: frame.id, file: frame.file, width: frame.width, height: frame.height, turn: 0 }
    this.draw()
    this.el.querySelector('[data-close]')?.focus()
  }

  close() {
    this.at = null
    if (document.fullscreenElement) document.exitFullscreen()
    render(nothing, this.el)
    this.el.removeAttribute('data-open')
    this.studio.canvas.el.focus({ preventScroll: true })
    this.studio.draw()
  }

  draw() {
    const { at, studio } = this
    if (!at || !studio.board) return
    this.el.setAttribute('data-open', '')
    const { board, scheme } = studio
    const room = { width: this.el.clientWidth - 48, height: this.el.clientHeight - 44 - 48 }
    const scale = this.sized === 'fit' ? Math.min(1, room.width / at.width, room.height / at.height) : 1
    const frames = board.frames.filter((frame) => !frame.file.startsWith('components/'))
    const key = (title, icon, run, { on = null, keys } = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys ?? nothing} aria-pressed=${on === null ? nothing : on} @click=${run}><fd-icon name=${icon} size="16"></fd-icon></button>`
    render(
      html`<div class="fd-bar">
          <button type="button" class="fd-key" data-size="small" data-close @click=${() => this.close()}><fd-icon name="arrow-left" size="14"></fd-icon>Back to the board</button>
          <div class="fd-middle">
            <fd-select label="The frame" .options=${frames.map((frame) => ({ value: frame.id, title: frame.title || frame.id }))} .value=${live(at.id)} @change=${({ detail }) => this.open(board.frame(detail.value))}></fd-select>
            <fd-select label="The size" placeholder=${`${at.width} × ${at.height}`} .options=${PRESETS.map((p, i) => ({ value: String(i), title: `${p.title}, ${p.width} × ${p.height}` }))} .value=${live(String(PRESETS.findIndex((p) => p.width === at.width && p.height === at.height)).replace('-1', ''))} @change=${({ detail }) => { Object.assign(at, { width: PRESETS[Number(detail.value)].width, height: PRESETS[Number(detail.value)].height }); this.draw() }}></fd-select>
          </div>
          <span class="fd-spacer"></span>
          ${key('Start again', 'rotate-ccw', () => ((at.turn += 1), this.draw()))}
          ${key(this.sized === 'fit' ? 'Real size' : 'Fit it in', this.sized === 'fit' ? 'maximize' : 'minimize', () => ((this.sized = this.sized === 'fit' ? 'real' : 'fit'), this.draw()))}
          ${document.fullscreenEnabled ? key('Full screen', 'fullscreen', () => (document.fullscreenElement ? document.exitFullscreen() : this.el.requestFullscreen()), { on: !!document.fullscreenElement }) : nothing}
        </div>
        <div class="window">
          <div style="width: ${at.width * scale}px; height: ${at.height * scale}px">
            ${keyed(at.turn, html`<iframe title=${`The prototype: ${board.frame(at.id)?.title ?? at.id}`} sandbox="allow-scripts" src=${board.address(at.file).replace('~project/', `~project-${scheme}/`)} style="width: ${at.width}px; height: ${at.height}px; transform: scale(${scale})"></iframe>`)}
          </div>
        </div>`,
      this.el,
    )
  }
}
