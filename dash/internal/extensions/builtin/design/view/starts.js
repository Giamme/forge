// starts.js: the starting points to choose from, for a board that is there. The form of a new board (boards.js) has them too.
import { html } from '../~kit/html.js'
import { addPoint, pointOf, points } from '../doc/starters.js'
import { openSheet } from './sheet.js'

export const screens = ({ frames }) => `${frames.length} frames${frames.some(({ width }) => width < 500) && frames.some(({ width }) => width > 500) ? ', wide and phone' : ''}`

// openStarts asks which, and puts its frames on the board, right of the one that is picked, or of them all.
export function openStarts(studio) {
  return studio.attempt(async () => {
    const all = await points()
    let id = all[0].id
    const sheet = openSheet(studio, {
      title: 'Frames from a starting point',
      wide: true,
      body: () => html`<div class="starts" role="radiogroup" aria-label="The starting point">
          ${all.map((one) => html`<label><input type="radio" name="start" value=${one.id} ?checked=${one.id === id} @change=${() => ((id = one.id), sheet.draw())} /><b>${one.title}</b><span>${one.about}</span><small>${screens(one)}</small></label>`)}
        </div>
        <p class="fd-caption">They take on the board’s colours and type. A token that it does not have yet comes with them.</p>`,
      foot: () => html`<button type="submit" class="fd-key" data-variant="primary">Add them</button>`,
      done: async () => {
        const point = await pointOf(id)
        const beside = studio.board.frame(studio.picked.at(-1)?.frame)
        await studio.act(`Add ${point.title.replace(/^./, (letter) => letter.toLowerCase())}`, (draft) => addPoint(draft, point, { beside }), { pick: (ids) => ids.map((frame) => ({ frame })) })
        studio.canvas.show(studio.picked[0])
      },
    })
  })
}
