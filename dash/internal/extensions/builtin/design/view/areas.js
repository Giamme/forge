// areas.js: the sections of a board on the canvas (doc/leaves.js): a quiet ground under some frames with its name over it. One is
// picked by its ground or its name, goes with what is in it, and is drawn, sized and named as a frame is.
import { html, repeat } from '../~kit/html.js'
import { touch, union } from '../~kit/snap.js'
import { copyFrames } from '../doc/edit.js'
import { addSection, dropSection, framesIn, nextTitle, roomAround, setSection } from '../doc/leaves.js'

const HUES = 5 // the grounds take turns, so that two beside each other are told apart
const AFAR = 0.3 // a zoom from which on the names of sections are what a board is read by
export const AREA = { width: 1600, height: 1000 } // px of one that is put down with a press
const count = (n, one, more) => (n === 1 ? one : `${n} ${more}`)

const itemOf = ({ id }) => ({ frame: null, key: null, section: id })
const css = ({ x, y, width, height }) => `transform: translate(${x}px, ${y}px); width: ${width}px; height: ${height}px`

// grounds draws the sections in sight, under the frames. A larger one lies under those in it.
export function grounds(canvas) {
  const { studio, stage } = canvas
  const seen = stage.seen()
  const all = studio.areas.map((one, i) => ({ one, hue: i % HUES })).filter(({ one }) => touch(one, seen))
  return repeat(all.sort((a, b) => b.one.width * b.one.height - a.one.width * a.one.height), ({ one }) => one.id, ({ one, hue }) => html`<div class="area" data-hue=${hue} style=${css(canvas.screen(one))}></div>`)
}

// names draws the names of the sections over them, each to take, to pick by and to change.
export function names(canvas) {
  const { studio, stage } = canvas
  const seen = stage.seen()
  const afar = stage.at.zoom < AFAR
  return repeat(studio.areas.filter((one) => touch({ ...one, y: one.y - 40 / stage.at.zoom, height: one.height + 40 / stage.at.zoom }, seen)), ({ id }) => id, (one) => {
    const { x, y, width } = canvas.screen(one)
    const item = itemOf(one)
    const on = studio.isPicked(item)
    if (canvas.renaming === `section ${one.id}`) return renaming(canvas, one, { x, y })
    // From near, the name goes along while something of its section shows.
    return html`<div class="label section" ?data-on=${on} ?data-over=${studio.over?.section === one.id} ?data-afar=${afar} style="transform: translate(${x}px, ${y - 26}px); max-width: ${on ? 'none' : `${Math.max(width, 72)}px`}">
      <button type="button" aria-pressed=${on} aria-label=${`Section ${one.title}`} @pointerdown=${(event) => canvas.pressArea(event, one)} @click=${(event) => event.detail === 0 && studio.pick([item], { show: true })} @pointerenter=${() => canvas.over(item)} @pointerleave=${() => canvas.over(null)}><span>${one.title}</span></button>
    </div>`
  })
}

function renaming(canvas, one, { x, y }) {
  const { studio } = canvas
  const end = (keep) => (event) => {
    if (canvas.renaming !== `section ${one.id}`) return
    canvas.renaming = null
    const title = event.target.value.trim()
    if (keep && title && title !== one.title) studio.attempt(() => rename(studio, one, title))
    studio.draw()
    canvas.el.focus({ preventScroll: true })
  }
  return html`<div class="label section" style="transform: translate(${x}px, ${y - 26}px)">
    <input aria-label="The section's name" maxlength="80" .value=${one.title} style="width: ${Math.max(140, one.title.length * 8)}px" @blur=${end(true)} @keydown=${(event) => {
      event.stopPropagation()
      if (event.key === 'Enter') end(true)(event)
      if (event.key === 'Escape') end(false)(event)
    }} />
  </div>`
}

export const rename = (studio, { id, title }, to) => studio.act(`Rename the section ${title} to ${to}`, (draft) => setSection(draft, id, { title: to }))

// ---- what a person does with them

// put makes a section, and has its name typed.
export function put(studio, box, title = 'Draw a section') {
  studio.tool = 'move'
  const done = studio.act(title, (draft) => addSection(draft, box), { pick: (id) => [{ section: id }] })
  if (done) studio.canvas.rename(`section ${studio.picked[0].section}`)
  return done
}

// round puts one round the frames that are picked, with room at their sides.
export const round = (studio) => put(studio, roomAround([...studio.standing, ...studio.sections]), `Put a section round ${count(studio.standing.length, studio.standing[0].title || studio.standing[0].id, 'frames')}`)

// remove deletes sections with the frames in them; loosen takes only the line round them away.
export function remove(studio) {
  const { sections, standing, frames } = studio
  const n = standing.length
  const [one] = sections
  return studio.act(`Delete ${count(sections.length, `the section ${one.title}`, 'sections')}${n ? ` and ${count(n, 'a frame', 'frames')}` : ''}`, (draft) => {
    sections.forEach(({ id }) => dropSection(draft, id, { inside: true }))
    frames.forEach(({ id }) => draft.dropFrame(id))
  }, { pick: () => [] })
}
export function loosen(studio) {
  const { sections, standing } = studio
  return studio.act(`Take ${count(sections.length, `the section ${sections[0].title}`, 'sections')} away`, (draft) => sections.forEach(({ id }) => dropSection(draft, id)), { pick: () => standing.map(({ id }) => ({ frame: id })) })
}

// copies puts a copy of what is picked, sections with the frames in them and frames, so far away, or free beside it, and answers
// what to pick.
export function copies(studio, draft, by = null) {
  const { sections, standing, frames, board } = studio
  const inside = new Set(sections.flatMap((one) => framesIn(board, one).map(({ id }) => id)))
  const all = union([...sections, ...standing])
  const far = by ?? { x: all.width + 120, y: 0 }
  const made = copyFrames(draft, standing.map(({ id }) => id))
  standing.forEach((frame, i) => draft.set(made[i], { x: Math.round(frame.x + far.x), y: Math.round(frame.y + far.y) }))
  const areas = sections.map(({ title, x, y, width, height, note, page = null }) => addSection(draft, { title: nextTitle(draft, title), x: x + far.x, y: y + far.y, width, height, note, page }))
  return [...areas.map((section) => ({ section })), ...made.filter((_, i) => !inside.has(standing[i].id) && frames.length).map((frame) => ({ frame }))]
}
