// columns.js: the columns a frame is laid out on: drawn over it, edges for things to line up with, and their part of the
// right pane.
import { html, live, nothing } from '../~kit/html.js'
import { columnsOf, gridFor, gridOf, setGrid } from '../doc/grid.js'

const THIN = 1.5 // px of the screen under which columns are only a haze, and do not show

// columns draws those of some frames, one strip for each frame.
export function columns(canvas, frames) {
  const { zoom } = canvas.stage.at
  return frames.map((frame) => {
    const all = columnsOf(frame)
    if (!all.length || all[0].width * zoom < THIN) return nothing
    const [{ x, width }] = all
    const spot = canvas.screen({ x: frame.x + x, y: frame.y, width: all.at(-1).x + width - x, height: frame.height })
    const step = all.length > 1 ? all[1].x - x : width
    return html`<i class="columns" style="transform: translate(${spot.x}px, ${spot.y}px); width: ${spot.width}px; height: ${spot.height}px; --wide: ${width * zoom}px; --step: ${step * zoom}px"></i>`
  })
}

// edges are both sides of each column as boxes on the board; none while the columns do not show.
export const edges = (studio, frame) =>
  studio.grids ? columnsOf(frame).flatMap(({ x, width }) => [x, x + width].map((at) => ({ x: frame.x + at, y: frame.y, width: 0, height: frame.height }))) : []

// begin gives some frames columns, those that their width usually has, and shows them.
export function begin(studio, frames) {
  studio.grids = true
  return studio.act('Lay it out on columns', (draft) => frames.forEach((frame) => setGrid(draft, frame.id, gridOf(frame) ?? gridFor(frame))))
}

// toggle shows or hides the columns. On a board that has none yet, the frame at hand gets some.
export function toggle(studio) {
  const { board, picked, readOnly, bridge } = studio
  if (board.frames.some(gridOf)) {
    studio.grids = !studio.grids
    return studio.draw()
  }
  const mine = board.frames.filter((frame) => picked.some((one) => one.frame === frame.id))
  if (mine.length && !readOnly) return begin(studio, mine)
  return bridge.ui.toast({ title: 'No frame has columns yet', description: readOnly ? undefined : 'Pick a frame first, and it gets some.' })
}

// part is the part of the right pane for the columns of some frames.
export function part({ studio, part: section, key }, frames) {
  const grids = frames.map(gridOf)
  if (!grids.some(Boolean)) return section('Columns', () => nothing, { keys: key('Lay it out on columns', 'plus', () => begin(studio, frames), { keys: 'Shift G' }) })
  const same = (name) => (grids.every((grid) => grid?.[name] === grids[0]?.[name]) ? (grids[0]?.[name] ?? null) : undefined)
  const ids = frames.map((frame) => frame.id)
  const set = (name, to, going) =>
    studio.adjust('Set the columns', (draft) => draft.data.frames.filter((frame) => ids.includes(frame.id)).forEach((frame) => setGrid(draft, frame.id, { ...(gridOf(frame) ?? gridFor(frame)), [name]: to ?? undefined })), { live: going, join: `columns ${name} ${ids}` })
  const field = (name, label, tip, { most, icon, least = 0, unit = 'px', empty = null } = {}) => {
    const value = same(name)
    return html`<fd-number label=${label ?? nothing} icon=${icon ?? nothing} tip=${tip} unit=${unit} min=${least} max=${most} ?clearable=${!!empty} placeholder=${value === undefined ? 'Mixed' : (empty ?? nothing)} ?disabled=${studio.readOnly} .value=${live(value ?? null)}
      @input=${({ detail }) => set(name, detail.value, true)} @change=${({ detail }) => set(name, detail.value)}></fd-number>`
  }
  return section(
    'Columns',
    () => html`<div class="fd-props">
      ${field('columns', null, 'How many', { icon: 'columns-3', least: 1, most: 24, unit: '' })}${field('gap', 'G', 'The gap between them', { most: 400 })}
      ${field('margin', 'M', 'The margin at the sides', { most: 4000 })}${field('width', 'W', 'The width they take together at most', { least: 16, most: 20000, empty: 'All of it' })}
    </div>`,
    {
      keys: html`${key('Show columns', studio.grids ? 'eye' : 'eye-off', () => toggle(studio), { on: studio.grids, keys: 'Shift G' })}${key('Take the columns away', 'minus', () => studio.act('Take the columns away', (draft) => frames.forEach((frame) => setGrid(draft, frame.id, null))))}`,
    },
  )
}
