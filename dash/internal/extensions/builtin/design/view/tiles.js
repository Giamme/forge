// tiles.js: things to choose from as they look, in a grid: components and icons, among the assets (assets.js) and to put in
// the place of what is picked (swap.js). Tab goes to a grid, and the arrows from one tile to the next.
import { html } from '../~kit/html.js'
import { aloneIn, WIDER } from '../doc/framing.js'
import { sizesOf } from './copies.js'
import './preview.js'

const widths = new Map() // a component's name -> its text, and how wide its picture is drawn

// sized is how wide a component is drawn for its picture: as wide as where it stands on the board, and where it stands at
// several sizes, the one that a tile (5 to 3) shows largest. A page may say more about it there than it says by itself, as
// how a header fits on a phone, so the others are widths to try where it has no room.
export function sized(studio, { name, page, node }) {
  // Under another page the canvas may not be drawn yet: nobody waits for that here.
  if (studio.covered && widths.get(name)?.text !== page.text) return { width: Math.min(WIDER[0], aloneIn(studio.board, node)), wider: WIDER }
  if (widths.get(name)?.text !== page.text) {
    const room = ({ width, height }) => Math.max(width / 5, height / 3)
    const [seen, ...more] = sizesOf(studio, name).sort((a, b) => room(a) - room(b)).map(({ width }) => width)
    widths.set(name, { text: page.text, ...(seen ? { width: seen, wider: more } : { width: Math.min(WIDER[0], aloneIn(studio.board, node)), wider: WIDER }) })
  }
  const { width, wider } = widths.get(name)
  return { width, wider }
}

// looks is a component as it looks.
export const looks = (studio, one) => html`<design-view .what=${{ board: studio.board, file: one.file, ...sized(studio, one), height: 600, scheme: studio.scheme, modes: studio.modes, key: one.node.key }}></design-view>`

export const drawn = (drawing) => html`<svg viewBox="0 0 24 24" .innerHTML=${drawing}></svg>`

// The first tile of a grid is the one that Tab goes to.
export const stop = (i) => (i ? '-1' : '0')

// among goes with an arrow from the tile that has the focus to the one beside it, or into the first grid from the search
// field above. all are the tiles of a pane, in their order.
export function among(event) {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
  if (!by || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  const all = [...event.currentTarget.querySelectorAll('[data-tile]:not(:disabled)')]
  const at = all.indexOf(event.target.closest('[data-tile]'))
  let to = all[at + by]
  if (at < 0) to = event.key === 'ArrowDown' ? all[0] : null
  else if (/Up|Down/.test(event.key)) to = under(all, all[at], by) ?? (by < 0 ? event.currentTarget.querySelector('fd-search') : null)
  if (!to) return
  event.preventDefault()
  to.focus()
}

// under is the tile in the next row below one, or above it, that is nearest to it.
function under(all, tile, by) {
  const from = tile.getBoundingClientRect()
  const rows = all.map((el) => ({ el, rect: el.getBoundingClientRect() })).filter(({ rect }) => (by > 0 ? rect.top >= from.bottom - 1 : rect.bottom <= from.top + 1))
  const far = ({ rect }) => Math.abs(rect.top - from.top) * 1e4 + Math.abs(rect.x + rect.width / 2 - from.x - from.width / 2)
  return rows.length ? rows.reduce((a, b) => (far(b) < far(a) ? b : a)).el : null
}
