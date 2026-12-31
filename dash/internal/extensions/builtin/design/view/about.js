// about.js: the parts of the pane that say what a component is for, on its own page: when to use it and when not, whether it is
// ready, what its copies can set and how that is called, and the code it stands for. It all stands in components.json
// (doc/contract.js). For something in a component there is whether its copies fill it in, or may hide it.
import { html, live, nothing, repeat, typing } from '../~kit/html.js'
import { componentsOf } from '../doc/components.js'
import { contractOf, MOST, setContract } from '../doc/contract.js'
import { componentOf } from '../doc/home.js'
import { elements, takes, value } from '../doc/markup.js'
import { namedIn, propertiesOf, setProperties } from '../doc/properties.js'
import { SLOT, setSlot, slotsOf } from '../doc/slots.js'
import { slug, unique } from '../doc/board.js'
import { merging } from './copies.js'
import { iconFor } from './filling.js'
import { anotherPart, placesFor } from './places.js'

const lower = (words) => words[0].toLowerCase() + words.slice(1)
const STATUS = [
  { value: '', title: 'Not said' },
  { value: 'draft', title: 'Draft' },
  { value: 'ready', title: 'Ready' },
  { value: 'outdated', title: 'Outdated' },
]

// saidOf are the fields of what is said of a component as a whole, each where it is to stand: words(field) is one of about, use and
// avoid, status with what to use instead, code the three of the code it stands for.
export function saidOf(studio, name) {
  const { board, readOnly } = studio
  const now = contractOf(board, name)
  const say = (title, fields) => studio.attempt(() => studio.act(title, (draft) => setContract(draft, name, fields)))
  const words = (field, { rows = 2 } = {}) => html`<textarea class="note fd-words" rows=${rows} maxlength=${MOST[field]} aria-label=${WORDS[field][0]} placeholder=${WORDS[field][1]} ?readonly=${readOnly} .value=${typing(now[field], `${name} ${field}`)} @change=${(event) => say(`Say of ${name}: ${lower(WORDS[field][0])}`, { [field]: event.target.value.trim() || null })}></textarea>`
  const code = (field, label, hint) => html`<fd-field class="fd-wide" label=${label}><input spellcheck="false" maxlength=${MOST[field]} placeholder=${hint} ?readonly=${readOnly} .value=${typing(now.source[field] ?? '', `${name} source ${field}`)} @change=${(event) => say(`Say the code of ${name}`, { source: { [field]: event.target.value.trim() || null } })} /></fd-field>`
  const others = componentsOf(board).filter((one) => one.name !== name)
  return {
    now,
    words,
    status: html`<label><span>Status</span><fd-select label="Status" ?disabled=${readOnly} .options=${STATUS} .value=${live(now.status ?? '')} @change=${({ detail }) => say(detail.value ? `${name} is ${detail.value}` : `Say no status of ${name}`, { status: detail.value || null })}></fd-select></label>
      ${now.status === 'outdated' ? html`<label><span>Instead</span><fd-select label="What to use instead" ?disabled=${readOnly} .options=${[{ value: '', title: 'Nothing said' }, ...others.map((one) => ({ value: one.name, title: one.name }))]} .value=${live(now.instead)} @change=${({ detail }) => say(`Say what to use instead of ${name}`, { instead: detail.value || null })}></fd-select></label>` : nothing}`,
    code: html`<div class="fd-props">${code('file', 'File', 'src/ui/Button.tsx')}${code('export', 'Export', 'Button')}${code('import', 'Import', "import { Button } from '@/ui'")}</div>`,
  }
}
const WORDS = {
  about: ['What it is for', 'A line for who uses it, and for your AI'],
  use: ['When to use it', 'Where it fits: the one thing to do on a page'],
  avoid: ['When not to use it', 'Where another one fits better'],
}

// aboutParts are they in the pane, on the component's own page.
export function aboutParts(studio, name, inspector) {
  const { words, status, code } = saidOf(studio, name)
  return html`
    ${inspector.part('What it is for', () => html`${words('about')}<div class="choose">${status}</div>`)}
    ${inspector.part('When to use it', () => html`${words('use')}${words('avoid')}`, { shut: 'use' })}
    ${inspector.part('What copies can set', () => properties(studio, name))}
    ${inspector.part('Where it is used', () => used(studio, name), { shut: 'used' })}
    ${inspector.part('Its code', () => code, { shut: 'source' })}`
}

// used are its copies over all boards of the project, and another one in its place.
function used(studio, name) {
  const { items = [] } = studio.readOnly ? {} : merging(studio, name)
  return html`<div class="used">${placesFor(studio).part('component', componentOf(studio.board, name))}
    ${items.length ? anotherPart(studio, { kin: items.map(({ title }) => ({ value: title, title })), chosen: studio.instead?.name === name ? studio.instead.to : '', choose: (to) => ((studio.instead = { name, to }), studio.draw()), replace: (to) => items.find(({ title }) => title === to)?.run() }) : nothing}
    <button type="button" class="fd-key" data-size="small" @click=${() => studio.onbook(studio.board.name, `component ${name}`)}><fd-icon name="book-open" size="13"></fd-icon>See it as a page</button></div>`
}

// properties lists what can be set of its copies, each to be called by another name, told about, and moved.
export function properties(studio, name) {
  const { board, bridge, readOnly } = studio
  const list = propertiesOf(board, name)
  if (!list.length) return html`<p class="fd-caption">Nothing yet: words, icons and pictures in it can be set, and so can variants and slots.</p>`
  const write = (title, next) => studio.attempt(() => studio.act(title, (draft) => setProperties(draft, name, next)))
  // Those above one that is named are named with it, for the order to hold.
  const put = (title, i, to) => write(title, list.map((one, n) => (n === i ? { ...one, isSaid: true, ...to } : one)))
  const move = (i, by) => {
    const next = [...list]
    next.splice(i + by, 0, ...next.splice(i, 1))
    const until = Math.max(i, i + by)
    write(`Move ${lower(list[i].label)}`, next.map((one, n) => (n <= until ? { ...one, isSaid: true } : one)))
  }
  const about = async (i) => {
    const { label, about: was } = list[i]
    const { value: text } = await bridge.ui.prompt({ title: `What ${label} is about`, label: 'In a line', value: was, confirm: 'Say it' })
    if (text !== null && board === studio.board) put(`Say what ${lower(label)} is about`, i, { about: text.slice(0, MOST.about) })
  }
  const menu = (event, i) => {
    const one = list[i]
    bridge.menu(event, [
      { title: 'Say what it is about', icon: 'text', disabled: readOnly || !!one.word, run: () => studio.attempt(() => about(i)) },
      { title: 'Move up', icon: 'arrow-up', disabled: readOnly || !i, run: () => move(i, -1) },
      { title: 'Move down', icon: 'arrow-down', disabled: readOnly || i === list.length - 1, run: () => move(i, 1) },
      null,
      { title: one.isGone || one.isShown ? 'Take it off the list' : 'Forget what is said of it', icon: 'trash', danger: true, disabled: readOnly || !one.isSaid, run: () => write(`Forget ${lower(one.label)}`, list.map((it, n) => (n === i ? { ...it, isSaid: false } : it))) },
    ])
  }
  return html`<ul class="owns">
    ${repeat(list, ({ label }) => label, (one, i) => html`<li>
      <fd-icon name=${iconFor(one)} size="14"></fd-icon>
      <span class="says"><input class="bare" maxlength="40" aria-label=${`Its name: ${one.label}`} ?readonly=${readOnly || !!one.word} .value=${typing(one.label, `${name} ${i}`)} @focus=${(event) => event.target.select()} @change=${(event) => (event.target.value.trim() && event.target.value.trim() !== one.label ? put(`Rename ${lower(one.label)}`, i, { label: event.target.value }) : studio.draw())} />${one.isGone ? html`<small>It is in the component no more</small>` : one.about ? html`<small title=${one.about}>${one.about}</small>` : nothing}</span>
      <button type="button" class="fd-tool" aria-label=${`More of ${lower(one.label)}`} data-tip="More" aria-haspopup="menu" @click=${(event) => menu(event, i)}><fd-icon name="ellipsis" size="14"></fd-icon></button>
    </li>`)}
  </ul>`
}

// innerPart is what is said of something in a component, item: whether its copies fill it in, and whether they may hide it.
export function innerPart(studio, name, { file, key, node, page }) {
  const { board, readOnly } = studio
  const one = componentOf(board, name)
  const isIn = (at) => at.parent && (at.parent === one.node || isIn(at.parent))
  if (!isIn(node) || node.svg || value(node, 'data-component') !== null) return nothing
  const slot = value(node, SLOT)
  const slots = slotsOf(one.node)
  const isInSlot = [...slots.values()].some((it) => it !== node && node.start > it.start && node.end <= it.end)
  const canFill = !isInSlot && node.tag !== 'svg' && (slot || takes(page.text, node))
  const list = propertiesOf(board, name)
  const shows = list.find((it) => it.isShown && it.node?.key === key)
  const called = () => namedIn(one, node) ?? (elements(node).length ? 'Part' : 'Text')
  const fill = (to) => studio.attempt(() => studio.act(to ? 'Let copies fill this in' : 'Let copies fill this in no more', (draft) => setSlot(draft, file, key, to)))
  const free = () => unique(namedIn(one, node) && !/^(box|div)/i.test(namedIn(one, node)) ? slug(namedIn(one, node)) : 'content', (it) => slots.has(it))
  const show = (on) =>
    studio.attempt(() =>
      studio.act(on ? 'Let copies hide this' : 'Let copies hide this no more', (draft) => {
        const all = propertiesOf(draft, name)
        const it = componentOf(draft, name).page.node(key)
        const label = unique(`Show ${lower(called())}`, (word) => all.some((other) => other.label === word))
        setProperties(draft, name, on ? [...all, { kind: 'switch', label, node: it, isShown: true, isSaid: true }] : all.filter((other) => !(other.isShown && other.node === it)))
      }),
    )
  return html`<div class="choose">
    ${canFill ? html`<fd-switch label="Let copies fill this in" ?checked=${live(!!slot)} ?disabled=${readOnly} @change=${({ detail }) => fill(detail.value ? free() : null)}></fd-switch>` : nothing}
    ${slot ? html`<label><span>Called</span><input class="fd-input" data-size="small" maxlength="40" autocomplete="off" ?readonly=${readOnly} .value=${typing(slot, `${name} ${key} slot`)} @change=${(event) => { const to = slug(event.target.value, 40); if (to && to !== slot && !slots.has(to)) fill(to); else studio.draw() }} /></label>` : nothing}
    ${slot || isInSlot ? nothing : html`<fd-switch label="Let copies hide this" ?checked=${live(!!shows)} ?disabled=${readOnly} @change=${({ detail }) => show(detail.value)}></fd-switch>`}
  </div>`
}
