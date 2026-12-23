// group.js: what the pane says of parts that stand together in a crowded folder (map/crowds.js), and of a road between two
// such groups, where one wants to know who of them uses whom.
import { html, nothing } from '../~kit/html.js'
import { summed } from '../map/atlas.js'
import { refOf, titleOf } from '../map/names.js'
import { linesOf, number, partKey, plural, sizes, talkKey, unreadOf } from './words.js'

const WHY = {
  '': (folder) => `They have more to do with each other than with the rest of ${folder}.`,
  all: (folder) => `Many of the other parts of ${folder} use them.`,
  alone: (folder) => `They have nothing to do with the other parts of ${folder}, or only use what many do.`,
}

// together asks what the parts of a group have to do with each other.
export const together = (atlas, id) => `On the map these stand together, as they have most to do with each other: ${refOf(atlas, id)}. What do they do between them, and which of them should one know first?`

export function groupPane(inspector, id) {
  const { studio } = inspector
  const { atlas, compare, scene } = studio
  const part = atlas.get(id)
  const folder = titleOf(atlas, part.over)
  const lines = linesOf(studio, part)
  return html`
    <header class="who"><span class="picture"><fd-icon name="group" size="18"></fd-icon></span><b class="name">${part.name}</b><small class="where words">${number(part.parts.length)} of the ${number(atlas.get(part.over).parts.length)} parts of ${folder}</small></header>
    <div class="pad">
      <p>${WHY[part.title](folder)}</p>
      <p class="facts"><span>${plural(part.files, 'file')}</span>${lines ? html`<span>${lines}</span>` : nothing}</p>
      ${inspector.languages(part)}
      ${unreadOf(studio, id)}
      ${compare ? inspector.counts(part) : nothing}
      <div class="keys">
        <button type="button" class="fd-key" data-size="small" @click=${() => studio.go(id)}><fd-icon name="maximize" size="14"></fd-icon>Look inside</button>
        ${talkKey(studio, 'Ask about them', together(atlas, id))}
      </div>
    </div>
    ${inspector.section('In it', inspector.some(`in ${id}`, part.first, (one) => partKey(studio, one, { note: noteOf(studio, atlas.get(one)) }), 12), { count: part.parts.length })}
    ${inspector.uses(id, 'from', 'Uses', scene.atlas)}
    ${inspector.uses(id, 'to', 'Used by', scene.atlas)}`
}
const noteOf = (studio, part) => (studio.compare ? (part.changed ? sizes(part) : '') : linesOf(studio, part))

// pairs are who of two groups uses whom: a list of roads, the widest first.
export function pairs(inspector, { from, to, links }) {
  const { studio } = inspector
  const { atlas } = studio
  const all = [...Map.groupBy(links, (link) => { const met = atlas.meet(link); return `${met.from}\n${met.to}` })].map(([pair, some]) => ({ pair: pair.split('\n'), ...summed(some) })).sort((a, b) => b.weight - a.weight)
  return inspector.section('Who uses whom', inspector.some(`pairs ${from} ${to}`, all, ({ pair: [a, b], weight }) => html`<button type="button" class="use" @click=${() => studio.pickRoad(a, b)}><fd-icon name="arrow-right" size="14"></fd-icon><span>${titleOf(atlas, a)} → ${titleOf(atlas, b)}</span><small>${number(weight)}</small></button>`, 14), { count: all.length })
}
