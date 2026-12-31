// starts.js: the starting points to choose from, for a board that is there. The form of a new board (boards.js) has them too.
import { html, nothing } from '../~kit/html.js'
import { addPoint, lower, pointOf, points, SAMPLE } from '../doc/starters.js'
import { openSheet } from './sheet.js'

const screens = ({ frames }) => `${frames.length} frames${frames.some(({ width }) => width < 500) && frames.some(({ width }) => width > 500) ? ', wide and phone' : ''}`

// startsRow is the line of the form of a new board that says what it begins with: said.start is that, an id, 'sample', 'app' for the
// screens of the project's own app (from-app.js), or nothing.
export function startsRow(said, all, draw) {
  const point = all.find(({ id }) => id === said.start)
  const help = said.start === 'app' ? 'As they are now, taken from the app while it runs. The next step asks where.' : said.start === 'sample' ? SAMPLE.about : point ? `${point.about}. ${screens(point)}` : nothing
  return html`<fd-field label="It begins with" help=${help}><select @change=${(event) => ((said.start = event.target.value), draw())}>
    <option value="">An empty frame</option>
    <option value="app">The screens of your app</option>
    ${all.map((one) => html`<option value=${one.id}>${one.title}</option>`)}
    <option value="sample">${SAMPLE.title}, a sample to look around in</option>
  </select></fd-field>`
}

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
        await studio.act(`Add ${lower(point.title)}`, (draft) => addPoint(draft, point, { beside }), { pick: (ids) => ids.map((frame) => ({ frame })) })
        studio.canvas.show(studio.picked[0])
      },
    })
  })
}
