// bar.js: the tools, under the canvas; and over it a line that says what the one at hand does, or why nothing can be
// changed.
import { html, nothing, render } from '../~kit/html.js'
import { command, TOOLS } from './commands.js'
import { LOOKS } from './studio.js'

const SPLITS = new Set(['pen', 'rect', 'scale']) // the tools that a new group begins with
const ZOOMS = ['zoom-in', 'zoom-out', 'zoom-fit', 'zoom-picked', 'zoom-real', null, 'grid', 'keylines', 'snaps', 'checker', 'ground', null, 'help']

export class Bar {
  constructor(studio, float, strip) {
    this.studio = studio
    this.float = float
    this.strip = strip
  }

  draw() {
    const { studio } = this
    const { doc, tool, readOnly } = studio
    if (studio.place !== 'edit' || !doc) {
      render(nothing, this.float)
      render(nothing, this.strip)
      return
    }
    const { zoom } = studio.canvas.stage.at
    const near = zoom < 100 ? Math.round(zoom * 100) : Math.round(zoom / 10) * 1000 // per cent
    render(
      html`<div class="fd-float" role="toolbar" aria-label="Tools">
        ${TOOLS.filter((one) => !readOnly || LOOKS.includes(one.id)).map(
          (one) => html`${SPLITS.has(one.id) ? html`<i class="split"></i>` : nothing}<button type="button" class="fd-tool" aria-label=${one.title} data-tip=${one.title} data-keys=${one.keys} aria-pressed=${tool === one.id} @click=${() => studio.attempt(() => studio.use(one.id))}><fd-icon name=${one.icon} size="17"></fd-icon></button>`,
        )}
        <i class="split"></i>
        <button type="button" class="fd-key zoom" data-variant="ghost" aria-haspopup="menu" aria-label=${`Zoom, now ${near} %, and what shows`} @click=${(event) => studio.bridge.menu(event.currentTarget, ZOOMS.map((id) => id && entry(studio, id)))}>${near} %</button>
      </div>`,
      this.float,
    )
    render(this.said(), this.strip)
  }

  said() {
    const { studio } = this
    const { doc, tool, editing, locked, unwritten } = studio
    const { problem } = doc.drawing
    if (unwritten) return owed(unwritten)
    if (problem) return html`<div class="strip"><fd-lamp state="red" decorative></fd-lamp><span>The file does not read: ${problem.say}</span><button type="button" class="fd-key" data-size="small" @click=${() => studio.openCode({ from: problem.at, to: problem.at })}>Show where</button></div>`
    if (locked) return html`<div class="strip"><fd-icon name="lock" size="13"></fd-icon><span>The app runs read-only: look, and change nothing</span></div>`
    if (editing) return html`<div class="strip"><span><kbd>Enter</kbd> or <kbd>Esc</kbd> is done, <kbd>Shift</kbd> <kbd>Enter</kbd> another line</span></div>`
    if (studio.theirs?.told) return studio.theirs.line()
    const about = TOOLS.find((one) => one.id === tool)?.about
    return about ? html`<div class="strip"><span>${about}</span><button type="button" class="fd-tool" aria-label="Done" data-tip="Done" data-keys="Esc" @click=${() => studio.use('select')}><fd-icon name="x" size="14"></fd-icon></button></div>` : nothing
  }
}

// owed is the line that says why a file did not get what was changed.
export const owed = (why) => html`<div class="strip"><fd-lamp state="red" label="It failed"></fd-lamp><span>${why.message}. The change is kept here, and tried again.</span></div>`

// entry is a command as a line of a menu.
export function entry(studio, id) {
  const { title, icon, keys, when, check, run, danger } = command(id)
  return { title, icon, keys: keys?.replace('Delete', 'Del').replace('Escape', 'Esc'), danger, disabled: !when(studio), ...(check ? { checked: !!check(studio) } : {}), run: () => studio.attempt(() => run(studio)) }
}
