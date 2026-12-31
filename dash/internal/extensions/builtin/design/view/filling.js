// filling.js: the part of the pane that sets what a copy of a component says: a form of its texts, icons, pictures, variants and
// slots (doc/properties.js), and under it what it says otherwise than its component, each thing to give up or to give to that
// (doc/differs.js).
import { html, live, nothing, repeat, typing } from '../~kit/html.js'
import { besideOf } from '../doc/copy.js'
import { differencesOf, giveUp, matchTo } from '../doc/differs.js'
import { calledValue } from '../doc/guise.js'
import { copiesOf } from '../doc/home.js'
import { propertiesOf, saidOf, setProperty } from '../doc/properties.js'
import { swapPicture } from './pictures.js'

const lower = (words) => words[0].toLowerCase() + words.slice(1)
const FEW = 8 // things that nobody named and that show at once
const LONG = 44 // letters that a line has room for
const ICONS = { text: 'type', switch: 'toggle-left', choice: 'diamond', icon: 'shapes', picture: 'image', slot: 'square-dashed' }
export const iconFor = ({ kind }) => ICONS[kind] ?? 'type'

// form lists what can be set of the copies picked, for all of them at once, but for the kinds that leaves names.
export function form(studio, name, items, inspector, { leaves = [] } = {}) {
  const { board, readOnly } = studio
  const besides = items.map(({ file, key }) => besideOf(board, file, key))
  if (besides.includes(null)) return nothing
  const all = propertiesOf(board, name).flatMap((property) => {
    const said = besides.map((beside) => saidOf(beside, property))
    if (said.includes(null) || leaves.includes(property.kind) || (property.kind === 'slot' && items.length > 1)) return []
    return [{ property, nodes: said.map(({ node }) => node), now: said.every(({ value }) => value === said[0].value) ? said[0].value : undefined }]
  })
  if (!all.length) return nothing
  const first = all.filter(({ property }) => property.isSaid || property.isVariant || property.kind === 'slot')
  const others = all.filter((one) => !first.includes(one))
  const isOpen = inspector.opened('filling') || others.length <= FEW
  const shown = isOpen ? all : all.filter((one) => first.includes(one) || others.indexOf(one) < FEW)
  const set = (property, title, to) => studio.attempt(() => studio.act(title, (draft) => items.forEach(({ file, key }) => setProperty(draft, file, key, property, to))))
  const row = ({ property, nodes, now }) => {
    const { kind, label, about } = property
    const tip = about || nothing
    const wrap = (control) => html`<label data-tip=${tip}><span>${label}</span>${control}</label>`
    const line = (control) => html`<div class="line" data-tip=${tip}><span>${label}</span>${control}</div>`
    if (kind === 'choice') return wrap(choice(property, now, readOnly, (to, called) => set(property, `${label}: ${called}`, to)))
    if (kind === 'switch') return html`<fd-switch label=${label} data-tip=${tip} ?checked=${live(!!now)} ?disabled=${readOnly} @change=${({ detail }) => set(property, `${label} ${detail.value ? 'on' : 'off'}`, detail.value)}></fd-switch>`
    const item = { ...items[0], key: nodes[0].key, node: nodes[0] }
    if (kind === 'slot') return line(html`<button type="button" class="swaps" ?disabled=${readOnly} aria-label=${`${label}: pick it`} @click=${() => studio.pick([{ frame: item.frame.id, key: item.key }], { show: true })}><b>${now ? `${now} ${now === 1 ? 'thing' : 'things'}` : 'Put something here'}</b></button>`)
    if (kind === 'icon') {
      const called = now === undefined ? 'Mixed' : (now ?? 'Its own drawing')
      return line(html`<button type="button" class="swaps" aria-haspopup="dialog" ?disabled=${readOnly} aria-label=${`${label}, ${called}: another icon`} @click=${(event) => studio.canvas.onswap(event.currentTarget, items.map((one, i) => ({ ...one, key: nodes[i].key, node: nodes[i] })))}><b>${called}</b><fd-icon name="chevron-down" size="12"></fd-icon></button>`)
    }
    if (kind === 'picture') return line(html`<button type="button" class="swaps" ?disabled=${readOnly || items.length > 1} aria-label=${`${label}: another picture`} @click=${() => swapPicture(studio, item)}><b>${now === undefined ? 'Mixed' : now.split('/').at(-1) || 'None'}</b></button>`)
    const say = (event) => event.target.value !== (now ?? '') && set(property, `Set ${lower(label)}`, event.target.value)
    const at = typing(now ?? '', `${inspector.about} ${label}`)
    const hint = now === undefined ? 'Mixed' : nothing
    if (/\n/.test(now ?? '') || (now ?? '').length > LONG) return wrap(html`<textarea class="fd-input" data-size="small" rows="2" placeholder=${hint} ?readonly=${readOnly} .value=${at} @change=${say}></textarea>`)
    return wrap(html`<input class="fd-input" data-size="small" autocomplete="off" placeholder=${hint} ?readonly=${readOnly} .value=${at} @change=${say} />`)
  }
  return html`<div class="choose">
    ${repeat(shown, ({ property }) => property.label, row)}
    ${others.length > FEW ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" aria-expanded=${isOpen} @click=${() => inspector.turn('filling')}>${isOpen ? 'Fewer' : `${others.length - FEW} more`}</button>` : nothing}
  </div>`
}

// choice is the list of a property's values. One that no rule of the component knows is said as it is written.
function choice({ label, values, first }, now, readOnly, set) {
  const all = typeof now === 'string' && !values.includes(now) ? [...values, now] : values
  const options = [...(first === null ? [{ value: 'none', title: 'Default' }] : []), ...all.map((to) => ({ value: `is ${to}`, title: `${calledValue(to)}${values.includes(to) ? '' : ', which there is not'}` }))]
  return html`<fd-select label=${label} ?disabled=${readOnly} .options=${options} .value=${live(now === undefined ? '' : now === null ? 'none' : `is ${now}`)} @change=${({ detail }) => (detail.value === 'none' ? set(null, 'default') : set(detail.value.slice(3), lower(calledValue(detail.value.slice(3)))))}></fd-select>`
}

// What a copy says of its own is found anew only when something of it changed: a drag draws the pane for each step.
let last = null
function ownOf(studio, name, { file, key, view, page }) {
  const { board } = studio
  const at = [board, file, key, page, view, view?.sheets, ...copiesFrom(board, name)]
  if (!last || last.at.length !== at.length || last.at.some((one, i) => one !== at[i])) last = { at, list: differencesOf(board, file, key, view) }
  return last.list
}
const copiesFrom = (board, name) => [name, ...[...board.texts.keys()].filter((path) => /components\.(css|json)$/.test(path) || path.endsWith(`components/${name}.html`)).map((path) => board.text(path))]

// owns lists what a copy says otherwise than its component.
export function owns(studio, name, one, inspector) {
  const list = ownOf(studio, name, one)
  if (!list.length) return nothing
  const { board, readOnly } = studio
  const { file, key } = one
  const n = copiesOf(board, name).length
  const act = (title, work, id) => studio.attempt(() => studio.act(title, (draft) => work(draft, file, key, id, one.view)))
  const said = ({ mine, its }) => (mine === '' ? `Nothing, not ${its}` : its === null || its === '' ? mine : mine === null ? `Not ${its}` : `${mine}, not ${its}`)
  return inspector.part(
    `Its own (${list.length})`,
    () => html`<ul class="owns">
      ${repeat(list, ({ id }) => id, (it) => html`<li>
        <span class="says"><b>${it.title}</b><small title=${said(it)}>${said(it)}</small></span>
        <button type="button" class="fd-tool" aria-label=${`Reset ${lower(it.title)}`} data-tip=${it.sort === 'added' ? 'Take it out' : 'Say what the component does'} ?disabled=${readOnly} @click=${() => act(`Reset ${lower(it.title)} of ${name}`, giveUp, it.id)}><fd-icon name="rotate-ccw" size="14"></fd-icon></button>
        <button type="button" class="fd-tool" aria-label=${`Change the component to match: ${lower(it.title)}`} data-tip=${it.canMatch ? `Change the component to match${n > 1 ? `: all ${n} copies follow` : ''}` : 'The component has no place for it'} ?disabled=${readOnly || !it.canMatch} @click=${() => act(`Change ${name} to match: ${lower(it.title)}`, matchTo, it.id)}><fd-icon name="component" size="14"></fd-icon></button>
      </li>`)}
    </ul>`,
    { shut: 'own' },
  )
}
