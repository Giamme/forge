// over.js: what lies over the map: where one is, what is going on, what the colours mean, the tools, and the few words
// about the thing under the pointer.
import { html, live, nothing } from '../~kit/html.js'
import { LANGUAGES } from '../read/languages.js'
import { aboutOf, labelOf, titleOf } from '../map/names.js'
import { THINGS } from '../map/sorts.js'
import { command } from './commands.js'
import { HEIGHTS } from './heights.js'
import { entryOf } from './menu.js'
import { factsOf } from './paint.js'
import { tale } from './flows.js'
import { pictureOf } from './pictures.js'
import { LENSES } from './spot.js'
import { plural } from './words.js'

// wayOf is the folders one is in, each a key that goes there.
export function wayOf(studio) {
  const { map } = studio
  if (!studio.atlas) return nothing
  const { atlas } = studio.scene
  const chain = atlas.chain(map.here)
  // Of a long way the first and the last two are named.
  const shown = chain.length > 4 ? [chain[0], null, ...chain.slice(-2)] : chain
  return html`<ol>${shown.map(
    (id, i) => html`<li>${id === null
      ? html`<button type="button" aria-label="The folders between" @click=${(event) => studio.forge.menu(event.currentTarget, chain.slice(1, -2).map((one) => ({ title: labelOf(atlas, one), icon: pictureOf(atlas, one), run: () => studio.map.fit(one) })))}>…</button>`
      : html`<button type="button" title=${atlas.get(id).group ? nothing : id || studio.project.root} aria-current=${i === shown.length - 1 ? 'location' : nothing} @click=${() => studio.map.fit(id)}>${labelOf(atlas, id)}</button>`}</li>`,
  )}</ol>`
}

// strip says what is going on: work, a flow that is being recorded, a comparison, or what an AI shows.
export function strip(studio, { flows, theirs }) {
  const { work, record, compare, trailing } = studio
  if (work) {
    return html`<div class="strip" role="status"><fd-icon class="turning" name="loader" size="14"></fd-icon><span>${work.text}</span><fd-progress .value=${work.share} label=${work.text}></fd-progress></div>`
  }
  if (trailing) return html`<div class="strip" role="status"><fd-icon class="turning" name="loader" size="14"></fd-icon><span>Following the code</span></div>`
  if (record) {
    return html`<div class="strip" role="status"><fd-icon name="route" size="14"></fd-icon><span>${record.last === null ? 'Press the part where the flow begins' : record.steps.length ? plural(record.steps.length, 'step') : `From ${titleOf(studio.atlas, record.last)}. Press where it goes next`}</span>
      <button type="button" class="fd-tool" aria-label="Take the last step back" data-tip="Take the last step back" ?disabled=${record.last === null} @click=${() => flows.undo()}><fd-icon name="undo" size="14"></fd-icon></button>
      <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => { studio.record = null; studio.draw() }}>Cancel</button>
      <button type="button" class="fd-key" data-size="small" ?disabled=${!record.steps.length} @click=${() => studio.attempt(() => flows.done())}>Done</button></div>`
  }
  const said = [tale(studio, flows), theirs.line()]
  if (!compare || studio.film.on) return said
  return html`<div class="strip compare" role="group" aria-label="The comparison">
    <fd-segmented label="Which version to show" .options=${[{ value: 'before', title: 'Before' }, { value: 'both', title: 'Both' }, { value: 'after', title: 'After' }]} .value=${live(compare.show)} @change=${({ detail }) => { compare.show = detail.value; studio.draw() }}></fd-segmented>
    <button type="button" class="fd-tool" aria-pressed=${compare.only} aria-label=${command('only').title} data-tip=${command('only').title} data-keys="O" @click=${() => command('only').run(studio)}><fd-icon name="funnel" size="14"></fd-icon></button>
    <button type="button" class="fd-tool" aria-pressed=${!!compare.reach} aria-label=${command('reach').title} data-tip=${command('reach').title} data-keys="W" @click=${() => studio.reach('')}><fd-icon name="radar" size="14"></fd-icon></button>
    ${studio.canLeave ? html`<button type="button" class="fd-tool" aria-label=${studio.home ? 'Back to what the run does' : 'Leave the comparison'} data-tip=${studio.home ? 'Back to what the run does' : 'Leave the comparison'} @click=${() => studio.leaveCompare()}><fd-icon name="x" size="14"></fd-icon></button>` : nothing}
  </div>${said}`
}

// legend says what the colours on the map mean now.
export function legend(studio, look) {
  const { compare, atlas } = studio
  if (!atlas) return nothing
  const chip = (colour, title, shape = '') => html`<li><i data-shape=${shape || nothing} style=${`--c: ${colour}`}></i>${title}</li>`
  const rows = []
  const { colours } = studio.map
  if (studio.film.shown) rows.push(chip(colours.newLine, 'new'), chip(colours.goneLine, 'gone'))
  else if (compare) rows.push(chip(colours.newLine, 'new'), chip(colours.goneLine, 'gone'), chip(colours.amber, 'changed inside', 'dot'))
  if (look.lit && look.lit.dims && (look.lit.uses.size || look.lit.used.size) && studio.picked.length === 1) rows.push(chip(colours.uses, 'what it uses', 'line'), chip(colours.used, 'what uses it', 'line'))
  const paler = (colour, share) => `color-mix(in srgb, ${colour} ${share * 100}%, var(--fd-module))`
  if (look.lens) for (const one of look.lens.legend) rows.push(one.ramp ? html`<li>${one.ramp.map((share) => html`<i style=${`--c: ${paler(one.colour, share)}`}></i>`)}${one.title}</li>` : one.colour ? chip(one.share ? paler(one.colour, one.share) : one.colour, one.title ?? LANGUAGES[one.language]?.title ?? one.language) : html`<li>${one.title}</li>`)
  if (look.mode === 'health') {
    const found = new Set(look.marks.values())
    for (const [level, colour, title] of [['high', colours.red, 'mend first'], ['mid', colours.amber, 'worth a look'], ['low', colours.muted, 'good to know']]) if (found.has(level)) rows.push(chip(colour, title, 'dot'))
  }
  const tall = studio.view.solid && (studio.radius ? 'the higher, the nearer to it' : studio.film.shown ? 'the higher, the more lines' : compare ? 'the higher, the more changed' : HEIGHTS.find((one) => one.value === studio.view.height)?.legend)
  if (tall) rows.push(chip(colours.muted, tall, 'tall'))
  return rows.length ? html`<ul>${rows}</ul>` : nothing
}

// tools are the keys at the foot of the map.
export function tools(studio) {
  const { view, atlas, compare } = studio
  if (!atlas) return nothing
  const tool = (id, more = {}) => {
    const { title, icon, keys, on, run } = command(id)
    return html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys} aria-pressed=${on ? !!on(studio) : nothing} ?disabled=${more.disabled} @click=${() => studio.attempt(() => run(studio))}><fd-icon name=${more.icon ?? icon} size="16"></fd-icon></button>`
  }
  const lens = LENSES.find((one) => one.value === view.lens) ?? LENSES[0]
  return html`<div class="fd-float" role="toolbar" aria-label="Tools of the map">
    ${tool('find')}
    <button type="button" class="fd-tool" aria-haspopup="menu" aria-label=${`Colours: ${lens.title}`} data-tip=${compare ? 'In a comparison the colours say what is new and gone' : 'What the colours say'} ?data-on=${!!view.lens && !compare} ?disabled=${!!compare} @click=${(event) => studio.forge.menu(event.currentTarget, LENSES.map((one) => ({ title: one.title, checked: one.value === view.lens, run: () => studio.set({ lens: one.value }) })))}><fd-icon name="palette" size="16"></fd-icon></button>
    ${tool('layers')}
    <button type="button" class="fd-tool" aria-haspopup="menu" aria-label="What the map shows" data-tip="What the map shows" ?data-on=${view.tests || view.packages} @click=${(event) => studio.forge.menu(event.currentTarget, [entryOf(studio, 'tests'), entryOf(studio, 'packages'), null, entryOf(studio, 'groups'), entryOf(studio, 'every'), entryOf(studio, 'minimap'), null, ...hidden(studio)])}><fd-icon name="eye" size="16"></fd-icon></button>
    <i class="split"></i>
    <button type="button" class="fd-tool threed" aria-label=${command('solid').title} data-tip=${view.solid ? 'Lay the map flat' : 'See it in 3D'} data-keys="D" aria-pressed=${view.solid} @click=${() => command('solid').run(studio)}>3D</button>
    ${view.solid ? html`<button type="button" class="fd-tool" aria-haspopup="menu" aria-label="How the map stands" data-tip="How the map stands" @click=${(event) => studio.forge.menu(event.currentTarget, stands(studio))}><fd-icon name="sliders-horizontal" size="16"></fd-icon></button>${tool('spin')}` : nothing}
    ${studio.home ? nothing : html`<i class="split"></i>${tool('grew')}`}
    <i class="split"></i>
    ${tool('zoom-out')}${tool('whole')}${tool('zoom-in')}
    <i class="split"></i>
    ${tool('help', { icon: 'help' })}
  </div>`
}

// stands is how the map stands up: what the height of a part says, and whether each layer has a floor of its own.
function stands(studio) {
  const { view, compare, scene } = studio
  return [
    ...(studio.film.shown ? [{ title: 'The height says how large each part was', disabled: true }] : compare ? [{ title: 'In a comparison the height says how much changed', disabled: true }] : HEIGHTS.map((one) => ({ title: one.title, checked: one.value === view.height, run: () => studio.set({ height: one.value }) }))),
    null,
    { title: 'Each layer on a floor of its own', checked: view.floors && scene.layers, disabled: !scene.layers, run: () => studio.set({ floors: !view.floors }) },
    { title: 'Look from where one did at first', icon: 'rotate-ccw', keys: '0', run: () => studio.whole() },
  ]
}

// hidden lists what was left off the map, to put it back.
function hidden(studio) {
  const all = studio.book.hidden
  if (!all.length) return [{ title: 'Nothing is left off the map', disabled: true }]
  return [{ title: `Left off the map: ${all.length}`, icon: 'eye-off', items: all.map((path) => ({ title: `Show ${path} again`, disabled: studio.readOnly, run: () => studio.attempt(() => studio.say('Show a part again', [[['hidden', path], undefined]])) })) }]
}

// tip is what the pointer's thing is, in a few words.
export function tip(studio, { part, roads }) {
  const { atlas, compare } = studio
  if (roads.length) {
    const news = compare ? { new: 'new', gone: 'gone' }[roads[0].was] : null
    if (roads.length === 1) {
      const [road] = roads
      const lines = road.links.reduce((sum, link) => sum + (link.after.length || link.before.length), 0)
      return html`<b>${titleOf(atlas, road.from)} → ${titleOf(atlas, road.to)}</b><small>${plural(lines, 'line')} in ${plural(new Set(road.links.map((link) => link.from)).size, 'file')}${road.soft ? ', types only' : road.kind === 'call' ? ', over its addresses' : road.kind === 'sent' ? ', by messages' : road.kind === 'said' ? ', written on the map' : ''}${news ? `, ${news}` : ''}</small>`
    }
    const to = new Set(roads.map((road) => road.to))
    const from = new Set(roads.map((road) => road.from))
    return html`<b>${to.size === 1 ? `${plural(from.size, 'part')} use ${titleOf(atlas, roads[0].to)}` : from.size === 1 ? `${titleOf(atlas, roads[0].from)} uses ${plural(to.size, 'part')}` : `${roads.length} roads`}</b><small>${roads.slice(0, 5).map((road) => titleOf(atlas, to.size === 1 ? road.from : road.to)).join(', ')}${roads.length > 5 ? ' …' : ''}</small>`
  }
  const one = part === null ? null : atlas.get(part)
  if (!one) return null
  const { text } = aboutOf(atlas, part)
  if (one.kind === 'thing') return html`<b>${titleOf(atlas, part)}</b>${text ? html`<span>${text.length > 180 ? `${text.slice(0, 180)}…` : text}</span>` : nothing}<small>${(THINGS[one.sort] ?? THINGS.function)[0]}, ${plural(one.lines, 'line')}${compare && one.was ? `, ${one.was}` : ''}</small>`
  return html`<b>${titleOf(atlas, part)}</b>${text ? html`<span>${text.length > 180 ? `${text.slice(0, 180)}…` : text}</span>` : nothing}<small>${one.kind === 'file' ? plural(one.lines, 'line') : one.outside ? (one.parts.length ? plural(one.parts.length, 'package') : 'outside the project') : factsOf(one, compare ? 'changes' : '')}</small>`
}
