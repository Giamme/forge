// section.js: the right pane while sections are picked: what one is called and for, where it is, and what is in it.
import { html, live, nothing, typing } from '../~kit/html.js'
import { framesIn, LEAST, moveSection, setSection } from '../doc/leaves.js'
import { rename } from './areas.js'
import { command } from './commands.js'
import { frameIcon } from './layers.js'

const FAR = 200000 // px that a section may stand from the middle of the board

export function sectionPane(studio) {
  const { sections, readOnly, canvas, board, standing } = studio
  const one = sections.length === 1 ? sections[0] : null
  const more = html`<button type="button" class="fd-tool" aria-label="More" data-tip="More" @click=${(event) => canvas.onmenu(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>`
  if (!one) {
    return html`<div class="fd-pane-head"><fd-icon name="square-dashed" size="15"></fd-icon><h2>${sections.length} sections</h2>${more}</div>
      <div class="fd-scroll"><section class="fd-section"><p class="fd-caption">With ${standing.length === 1 ? 'one frame' : `${standing.length} frames`} in them.</p></section></div>`
  }
  const about = `section ${one.id}`
  const set = (name, tip, to, isLive = false) => {
    const work = (draft) => (/[xy]/.test(name) && name.length === 1 ? moveSection(draft, one.id, { x: 0, y: 0, [name]: to - one[name] }) : setSection(draft, one.id, { [name]: to }))
    return isLive ? studio.preview(work) : studio.attempt(() => studio.act(`Set the ${tip.toLowerCase()} of ${one.title}`, work, { join: `${about} ${name}` }))
  }
  const field = (name, label, tip) => html`<fd-number label=${label} tip=${tip} unit="px" min=${name.length > 1 ? LEAST : -FAR} max=${FAR} ?disabled=${readOnly} .value=${live(one[name])} @change=${({ detail }) => set(name, tip, detail.value)}></fd-number>`
  const inside = framesIn(board, one)
  return html`<div class="fd-pane-head">
      <fd-icon name="square-dashed" size="15"></fd-icon>
      <h2><input class="title" aria-label="The section's name" maxlength="80" ?readonly=${readOnly} .value=${typing(one.title, about)} @focus=${(event) => event.target.select()} @change=${(event) => event.target.value.trim() && studio.attempt(() => rename(studio, one, event.target.value.trim()))} /></h2>
      ${more}
    </div>
    <div class="fd-scroll">
      <section class="fd-section"><h3>Section</h3><div class="fd-props">${field('x', 'X', 'Place from the left')}${field('y', 'Y', 'Place from the top')}${field('width', 'W', 'Width')}${field('height', 'H', 'Height')}</div></section>
      <section class="fd-section"><h3>What is in it</h3>
        ${inside.length ? html`<div class="chips">${inside.slice(0, 40).map((frame) => html`<button type="button" class="chip" @click=${() => studio.pick([{ frame: frame.id }], { show: true })}><fd-icon name=${frameIcon(frame)} size="13"></fd-icon>${frame.title || frame.id}</button>`)}</div>` : html`<p class="fd-caption">No frame yet. One is in it once its middle is: drag it here.</p>`}
        ${readOnly ? nothing : html`<div class="ways"><button type="button" class="fd-key" data-size="small" data-keys=${command('ungroup').keys} @click=${() => studio.attempt(() => command('ungroup').run(studio))}>Take the section away, not the frames</button></div>`}
      </section>
      <section class="fd-section"><h3>What it is for</h3>
        <textarea class="note fd-words" rows="2" aria-label="What the section is for" placeholder="A line for who opens it next, and for your AI" ?readonly=${readOnly} maxlength="600" .value=${typing(one.note, about)} @change=${(event) => studio.attempt(() => studio.act('Say what the section is for', (draft) => setSection(draft, one.id, { note: event.target.value.trim() || undefined })))}></textarea>
      </section>
    </div>`
}
