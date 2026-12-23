// thing.js: what is known of what is in a file, for the pane on the right: of a function, a class or a type its call,
// what it is for, what it uses and what uses it, by their own names; of a file what is in it. The other end need not be
// open on the map: a press goes there, and opens it.
import { html, nothing } from '../~kit/html.js'
import { doorsOf } from '../map/found.js'
import { nameOfThing, thingLabel } from '../map/names.js'
import { iconOfThing, THINGS } from '../map/sorts.js'
import { linesOf } from '../map/things.js'
import { baseOf } from '../read/resolve.js'
import { DOORS as COMES } from '../read/walk.js'
import { reached, reachKey } from './reached.js'
import { address, broken, coded, number, partKey, plural, sizes, talkKey } from './words.js'

const DOORS = [
  ['route', 'globe'],
  ['page', 'app-window'],
  ['command', 'terminal'],
  ['rpc', 'radio-tower'],
  ['take', 'inbox'],
  ['table', 'database'],
]
const VERBS = { READ: 'reads', WRITE: 'writes' }
// What runs can be followed (map/found.js).
const WAYS = new Set(['function', 'method', 'component', 'class', 'route', 'page', 'command', 'rpc', 'take', 'start', 'test'])
const doorOf = ({ path, thing }) => ({ id: `function ${path}#${thing.id}`, kind: 'function', text: nameOfThing(thing), path, line: thing.line, at: { path, id: thing.id, lines: null } })

// followKey shows where an address, a page or a command leads: one that is written in a file at that place.
export function followKey(studio, { path, kind, text }) {
  const door = COMES.has(kind) && !studio.home && doorsOf(studio.atlas).find((one) => one.path === path && one.kind === kind && one.text === text)
  return door ? html`<button type="button" class="fd-tool follow" aria-label=${`Follow ${text}`} data-tip="Follow it through the code" @click=${() => studio.attempt(() => studio.trail(door))}><fd-icon name="route" size="13"></fd-icon></button>` : nothing
}

// thingKey is what is in a file as a key: a press goes to it on the map. {path, id, thing, name, was} as map/ties.js has
// it, thing being null for a file as a whole, and name what was asked of it where that is not known.
//   note: a word after its name; line: a line that is worth a key of its own, {path, line}; tail: another key there;
//   deep: it stands in the row over it
export function thingKey(studio, { path, id = '', thing = null, name = '', was = '' }, { note, line, tail = nothing, deep = false, label = false } = {}) {
  const { atlas } = studio
  const file = atlas.at(atlas.nowAt(path))
  const own = file !== null && atlas.get(`${file}#${id}`) ? `${file}#${id}` : file
  const title = thing ? (label ? thingLabel({ name: thing.name, thing }) : nameOfThing(thing)) : name || baseOf(path)
  return html`<div class="to" ?data-deep=${deep}><button
      type="button"
      class="use"
      data-was=${was || nothing}
      ?data-on=${studio.picked.includes(own)}
      title=${thing ? `${title}\n${path}:${thing.line}` : path}
      @click=${() => studio.attempt(() => studio.into(path, { id }))}
      @pointerenter=${() => own !== null && studio.point(own)}
      @pointerleave=${() => studio.point(null)}
    ><fd-icon name=${thing ? iconOfThing(thing) : 'file-code'} size="14"></fd-icon>${coded(thing?.kind, title)}${note ? html`<small>${note}</small>` : nothing}</button>${line
      ? html`<button type="button" class="at" title=${`Read ${line.path}:${line.line}`} @click=${() => studio.peek(line)}>:${line.line}</button>`
      : nothing}${tail}</div>`
}

// where says which file the other end is in, when it is another one, or what was asked instead of it.
const where = ({ path, through, thing, name, was }, here) => (was === 'gone' || was === 'new' ? was : through ? `as ${through}` : path === here || (!thing && !name) ? '' : baseOf(path))

export function thingPane(pane, id) {
  const { studio } = pane
  const { atlas, compare } = studio
  const part = atlas.get(id)
  const { thing, path, was } = part
  const ties = studio.ties(id)
  const side = was === 'gone' ? 'before' : 'after'
  const [one] = THINGS[thing.kind] ?? THINGS.function
  const alone = thing.kind === 'start' || thing.kind === 'markup' || thing.kind === 'text'
  const { sign } = thing
  const doors = (thing.offers ?? []).filter(([, kind]) => DOORS.some(([door]) => door === kind))
  const settings = (thing.offers ?? []).filter(([, kind]) => kind === 'setting')
  const list = (title, name, all, draw, more) => (all.length ? pane.section(title, html`<div class="tos">${pane.some(`${name} ${id}`, all, draw, 10)}</div>`, { count: all.length, ...more }) : nothing)
  const { tables = new Map() } = (was === 'gone' ? atlas.before : atlas.after).wires
  const users = ties.used
  return html`
    <header class="who">
      <span class="picture"><fd-icon name=${iconOfThing(thing)} size="18"></fd-icon></span>
      <b class="name" title=${nameOfThing(thing)}>${thingLabel(part)}</b>
      <button type="button" class="where" title="Copy where it is" @click=${() => studio.copy(`${path}:${thing.line}`)}>${broken(`${path}:${thing.line}`)}</button>
    </header>
    <div class="pad">
      ${sign ? html`<p class="sign mono-code">${thing.name}${/^[(<]/.test(sign) ? '' : ' '}${sign}</p>` : nothing}
      ${thing.about ? html`<p class="said">${thing.about}</p>` : nothing}
      ${doors.length ? html`<ul class="doors">${doors.map(([line, kind, text]) => html`<li><button type="button" class="line" title=${`${path}:${line}`} @click=${() => studio.peek({ path, line, side })}><fd-icon name=${DOORS.find(([door]) => door === kind)[1]} size="13"></fd-icon>${address(text)}</button></li>`)}</ul>` : nothing}
      <p class="facts">
        ${alone ? nothing : html`<span>${thing.of ? `${one} of ${thing.of.split('.').pop()}` : one}</span>`}
        <span>${plural(part.lines, 'line')}</span>
        ${ties.tests ? html`<span>used in ${plural(ties.tests, 'test')}</span>` : nothing}
      </p>
      ${compare ? html`<p class="counts">${was ? html`<b data-was=${was}>${was}</b>${was === 'changed' ? html`<span>${sizes(part)}</span>` : nothing}` : html`<span class="fd-caption">Nothing in it changed.</span>`}</p>` : nothing}
      <div class="keys">
        <button type="button" class="fd-key" data-size="small" @click=${() => studio.read(id)}><fd-icon name=${was === 'changed' ? 'file-diff' : 'file-code'} size="14"></fd-icon>${was === 'changed' ? 'See what changed' : 'Read it'}</button>
        ${studio.home || was === 'gone' || !WAYS.has(thing.kind) ? nothing : html`<button type="button" class="fd-key" data-size="small" data-tip="Where it goes from here, step by step" @click=${() => studio.attempt(() => studio.trail(doorOf(part)))}><fd-icon name="route" size="14"></fd-icon>Follow it</button>`}
        ${was === 'gone' || !WAYS.has(thing.kind) ? nothing : reachKey(studio, id)}
        ${talkKey(studio, 'Explain it', `Explain \`${thing.of ? `${thing.of}.` : ''}${thing.name}\` in \`${path}:${thing.line}\` to me: what it does, step by step, and what to know before changing it.`)}
      </div>
    </div>
    ${reached(pane, studio.felts.get(id))}
    ${part.parts.length ? list('In it', 'in', part.parts.map((child) => atlas.get(child)), (child) => thingKey(studio, { path, id: child.thing.id, thing: child.thing, was: child.was === 'changed' ? '' : child.was }, { label: true, note: child.was || String(child.lines) })) : nothing}
    ${list('Uses', 'uses', ties.uses, (use) => thingKey(studio, use, { note: where(use, path), line: { path, line: use.line, side: use.was === 'gone' ? 'before' : side } }))}
    ${list('Data', 'data', ties.tables, ({ table, verbs, line, was: news }) => dataKey(studio, tables.get(table), { verbs, news, line: { path, line, side } }))}
    ${list('Talks to', 'systems', ties.systems.filter((one) => atlas.get(`system:${one.id}`)), ({ id: system, line }) => partKey(studio, `system:${system}`, { note: `:${line}`, on: () => studio.pickRoad(id, `system:${system}`) }))}
    ${list('Reads settings', 'settings', settings, ([line, , text]) => html`<button type="button" class="use" @click=${() => studio.peek({ path, line, side })}><fd-icon name="settings" size="14"></fd-icon><span>${text}</span><small>:${line}</small></button>`)}
    ${users === null && studio.step
      ? nothing
      : users === null
      ? html`<div class="fd-section"><h3>Used by<span class="fd-spacer"></span><small>looking</small></h3></div>`
      : users.length
        ? list('Used by', 'used', users, (use) => thingKey(studio, use, { note: where(use, path), line: { path: use.path, line: use.line, side: use.was === 'gone' ? 'before' : side } }))
        : html`<div class="fd-section"><h3>Used by<span class="fd-spacer"></span><small>${doors.length ? 'who asks for it' : ties.tests ? 'tests only' : alone ? 'whoever takes the file' : 'nothing by its name'}</small></h3></div>`}
    ${ties.left ? html`<p class="fd-caption pad">${plural(ties.left, 'more file')} use what is in this file. These were not looked into.</p>` : nothing}
    ${list('Made after', 'bases', ties.bases.filter((base) => base.path), (base) => thingKey(studio, base, { note: where(base, path) }))}
    ${list('Made after it', 'made', ties.made, (made) => thingKey(studio, made, { note: where(made, path) }))}`
}

// dataKey is a table: who reads or writes it, and a press goes to where it is made.
function dataKey(studio, table, { verbs, news, line }) {
  if (!table) return nothing
  const [made] = table.at
  return html`<div class="to"><button type="button" class="use" data-was=${news || nothing} ?disabled=${!made} title=${made ? `Made in ${made[0]}:${made[1]}` : ''} @click=${() => studio.attempt(() => studio.into(made[0], { line: made[1] }))}><fd-icon name="database" size="14"></fd-icon><span>${table.name}</span><small>${verbs.map((verb) => VERBS[verb] ?? verb.toLowerCase()).join(', ')}</small></button><button type="button" class="at" title=${`Read ${line.path}:${line.line}`} @click=${() => studio.peek(line)}>:${line.line}</button></div>`
}

// insideList is what is in a file, for its pane: the methods of a class stand under it. In a comparison only makes it
// those that changed.
export function insideList(studio, path, { only = false } = {}) {
  const all = studio.inside(path)
  if (!all) return []
  return inOrder(all.filter((one) => !only || one.was)).map(({ id, thing, was, deep, more, less, methods }) => thingKey(studio, { path, id, thing, was: was === 'changed' ? '' : was }, { deep: deep > 0 || only, label: !only, ...(!only && was !== 'gone' && { tail: followKey(studio, { path, kind: thing.kind, text: thing.name }) }), note: was === 'changed' ? sizes({ more, less }) : was || (methods ? plural(methods, 'method') : number(long(thing))) }))
}
const long = (thing) => linesOf(thing).length

// inOrder has them as one reads the file. Of a file with very much in it the largest come first, and a class only says how
// many methods it has: none of them would be found among hundreds.
const MANY = 40
function inOrder(all) {
  const under = new Map()
  for (const one of all) under.get(one.over)?.push(one) ?? under.set(one.over, [one])
  const known = new Set(all.map(({ id }) => id))
  const tops = all.filter(({ over }) => !known.has(over))
  if (all.length > MANY) return tops.sort((a, b) => long(b.thing) - long(a.thing)).map((one) => ({ ...one, methods: under.get(one.id)?.length ?? 0 }))
  const walk = (one) => [one, ...(under.get(one.id) ?? []).flatMap(walk)]
  return tops.flatMap(walk)
}
