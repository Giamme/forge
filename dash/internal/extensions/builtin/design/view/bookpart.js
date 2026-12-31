// bookpart.js: a component on the page of a design system: a copy to try, with what can be set of it, all of its variants and how each
// looks under the pointer, with the focus, pressed and off, what it is for and when not to use it, the code it stands for, where
// its copies are and what they say otherwise. All of it is drawn from the files as they are now.
import { html, nothing, repeat } from '../~kit/html.js'
import { isShared, SHARED } from '../doc/board.js'
import { copiesOf, fileOf } from '../doc/components.js'
import { differencesOf } from '../doc/differs.js'
import { refOf } from '../doc/edit.js'
import { AS } from '../doc/frameworks.js'
import { calledGuise } from '../doc/guise.js'
import { propertiesOf } from '../doc/properties.js'
import { SAYS, statesOf } from '../doc/states.js'
import { guisesOf } from '../doc/variants.js'
import { properties, saidOf } from './about.js'
import { duplicate, edit, merging, rename, systemEntry } from './copies.js'
import { Example } from './example.js'
import { codeOf } from './export.js'
import { form } from './filling.js'
import { anotherPart } from './places.js'
import { sized } from './tiles.js'

const TALL = { example: 440, wall: 240 } // px that a picture is high at most
const LINES = 12 // of a copy's HTML shown before somebody asks for all
const OTHERWISE = /^(style|class|added)$/ // what a copy says of its look, and not of what it is about
const FEW = 8 // copies listed that differ
const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

export function partPage(book, one) {
  const { studio } = book
  const { board, readOnly } = studio
  const { name } = one
  const said = saidOf(studio, name)
  const { now } = said
  const run = (work) => () => studio.attempt(work)
  const canPut = !!book.from?.name && board.isSystem && !readOnly
  return html`<div class="head">
      <h2>${name}</h2>${one.system ? html`<small class="fd-caption">Design system</small>` : nothing}
      <span class="fd-spacer"></span>
      ${canPut ? html`<button type="button" class="fd-key" data-size="small" data-variant="primary" @click=${run(() => book.put(name))}><fd-icon name="plus" size="14"></fd-icon>Put on the board</button>` : nothing}
      <button type="button" class="fd-key" data-size="small" ?disabled=${readOnly} @click=${run(() => edit(studio, name))}><fd-icon name="pen-tool" size="14"></fd-icon>Open on the canvas</button>
      <button type="button" class="fd-tool" aria-label=${`More about ${name}`} aria-haspopup="menu" @click=${(event) => more(book, one, event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
    </div>
    ${now.status === 'outdated' ? html`<p class="told" data-lamp="amber"><b>Outdated.</b> ${now.instead ? html`Use <button type="button" class="link" @click=${() => book.show(`component ${now.instead}`)}>${now.instead}</button> instead.` : 'What to use instead is not said.'}</p>` : nothing}
    ${said.words('about')}
    ${example(book, one)}
    ${wall(book, one)}
    <section class="cols"><div><h3>When to use it</h3>${said.words('use', { rows: 3 })}</div><div><h3>When not to</h3>${said.words('avoid', { rows: 3 })}</div></section>
    <section class="cols"><div><h3>How ready it is</h3><div class="choose">${said.status}</div>${slots(studio, name)}</div><div><h3>What copies can set</h3>${properties(studio, name)}</div></section>
    ${code(book, said)}
    <section class="cols used"><div>${book.places.part('component', one)}${another(book, one)}</div><div>${otherwise(book, one)}</div></section>`
}

function more(book, one, at) {
  const { studio } = book
  const { readOnly, bridge } = studio
  const to = systemEntry(studio, one)
  const run = (work) => () => studio.attempt(work)
  bridge.menu(at, [
    { title: 'Rename', icon: 'text-cursor-input', disabled: readOnly, run: run(() => follow(book, one, () => rename(studio, one.name))) },
    { title: 'Duplicate', icon: 'copy', disabled: readOnly, run: run(() => duplicate(studio, one.name)) },
    ...(to ? [null, to] : []),
  ])
}
// follow has the page go on with a component that gets another name.
async function follow(book, one, work) {
  const before = new Set(book.components.map(({ name }) => name))
  await work()
  const now = book.components.find(({ name }) => !before.has(name))
  if (now && !book.components.some(({ name }) => name === one.name)) book.show(`component ${now.name}`)
}

// ---- how it looks

// example is a copy with the form of all that can be set of it.
function example(book, one) {
  const { studio } = book
  if (book.example?.name !== one.name) book.example = new Example(studio, one.name)
  const { example: it } = book
  it.read()
  const { item } = it
  if (!item) return nothing
  const fields = form(it, one.name, [item], { opened: (id) => book.open.has(id), turn: (id) => (book.open.delete(id) || book.open.add(id), studio.draw()), about: `example ${one.name}` }, { leaves: ['slot', 'picture'] })
  return html`<section class="example" ?data-bare=${fields === nothing}>
    <figure><design-view .what=${{ board: it.board, file: item.file, ...sized(studio, one), height: 600, scheme: studio.scheme, modes: studio.modes, key: item.key, copy: true, tall: TALL.example }}></design-view></figure>
    ${fields === nothing ? nothing : html`<div class="try"><h3>Try it<span class="fd-spacer"></span>${it.isSet ? html`<button type="button" class="fd-tool" aria-label="As it was" data-tip="As it was" @click=${() => it.clear()}><fd-icon name="rotate-ccw" size="14"></fd-icon></button>` : nothing}</h3>${fields}</div>`}
  </section>`
}

// wall is each variant as it is, and in each state that some rule of the component is for.
function wall(book, one) {
  const { studio } = book
  const { board, scheme, modes } = studio
  const guises = [null, ...guisesOf(board, one.name)]
  const states = [null, ...statesOf(board, one.name)]
  if (guises.length === 1 && states.length === 1) return nothing
  const { width, wider } = sized(studio, one)
  const picture = (guise, state) => {
    const title = [guise ? calledGuise(guise) : 'Default', state && SAYS[state.state]].filter(Boolean).join(', ')
    return html`<figure><design-view .what=${{ board, file: one.file, width, wider, height: 600, scheme, modes, key: one.node.key, guise: guise && { name: one.name, ...guise }, state, tall: TALL.wall }}></design-view><figcaption>${title}</figcaption></figure>`
  }
  return html`<section><h3>${[guises.length > 1 && count(guises.length - 1, 'variant'), states.length > 1 && count(states.length - 1, 'state')].filter(Boolean).join(' and ')}</h3>
    <div class="variants-by" ?data-states=${states.length > 1} style="--across: ${states.length}">${guises.flatMap((guise) => states.map((state) => picture(guise, state)))}</div>
  </section>`
}

function slots(studio, name) {
  const list = propertiesOf(studio.board, name).filter(({ slot }) => slot !== undefined)
  if (!list.length) return nothing
  return html`<h3>${list.length === 1 ? 'A slot' : `${list.length} slots`}</h3><ul class="owns">${list.map(({ label, slot, about }) => html`<li><fd-icon name="square-dashed" size="14"></fd-icon><span class="says"><b>${label}</b><small>${about || `Copies put into it what they like: data-slot="${slot}"`}</small></span></li>`)}</ul>`
}

// ---- its code

function code(book, { now, code: fields }) {
  const { studio, example: it } = book
  const text = it?.html ?? ''
  const lines = text.split('\n')
  const isAll = book.open.has('html')
  const block = (title, words, body) => html`<div class="code"><div><h3>${title}</h3><button type="button" class="fd-tool" aria-label=${`Copy: ${title}`} data-tip="Copy" @click=${() => studio.canvas.oncopy(words)}><fd-icon name="copy" size="14"></fd-icon></button></div>${body}</div>`
  return html`<section>
    ${now.source.import ? block('Import', now.source.import, html`<pre tabindex="0" aria-label="The import">${now.source.import}</pre>`) : nothing}
    ${text ? block(it.isSet ? 'HTML of this copy' : 'HTML of a copy', text, html`<pre tabindex="0" aria-label="The HTML of a copy">${isAll ? text : lines.slice(0, LINES).join('\n')}</pre>${lines.length > LINES ? html`<button type="button" class="more" aria-expanded=${isAll} @click=${() => (book.open.delete('html') || book.open.add('html'), studio.draw())}>${isAll ? 'Less' : `${lines.length - LINES} more lines`}</button>` : nothing}`) : nothing}
    ${text ? html`<div class="as-code">${Object.entries(AS).map(([as, title]) => html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => studio.canvas.oncopy(codeOf({ board: it.board, file: it.item.file, key: it.item.key, width: 1280, height: 600, scheme: studio.scheme, modes: studio.modes }, as)))}>Copy it as ${title}</button>`)}</div>` : nothing}
    <h3>The code it stands for</h3>${fields}
  </section>`
}

// ---- its copies

function another(book, one) {
  const { studio } = book
  if (studio.readOnly) return nothing
  const { items = [], disabled } = merging(studio, one.name)
  if (disabled) return nothing
  const to = book.instead?.name === one.name ? book.instead.to : ''
  return anotherPart(studio, {
    kin: items.map(({ title }) => ({ value: title, title })),
    chosen: to,
    choose: (chosen) => ((book.instead = { name: one.name, to: chosen }), studio.draw()),
    replace: () => items.find(({ title }) => title === to)?.run(),
  })
}

// differing finds the copies on some boards that look otherwise than the component by what they say themselves: [{board, frame, key, says}].
function* differing(boards, name, isTheirs) {
  const found = []
  for (const [i, board] of boards.entries()) {
    const of = i && isTheirs ? SHARED + fileOf(name) : undefined
    if (i && (!isTheirs || board.text(fileOf(name)) !== null)) continue
    for (const { file, key } of copiesOf(board, name, of)) {
      if (i && isShared(file)) continue
      yield null
      const says = differencesOf(board, file, key).filter(({ sort }) => OTHERWISE.test(sort))
      if (says.length) found.push({ board, file, key, says })
    }
  }
  return found
}

function otherwise(book, { name, system }) {
  const { studio, boards } = book
  const isTheirs = studio.board.isSystem || system
  const found = book.survey.soon(`differs ${name}`, boards, (all) => differing(all, name, isTheirs))
  if (!found) return html`<h3>What copies say otherwise</h3><p class="fd-reading">Comparing them</p>`
  const isAll = book.open.has('differs')
  const row = ({ board, file, key, says }) => {
    const frame = board.frames.find((one) => one.file === file)
    const page = board.page(file)
    const go = () => (board === studio.board ? (frame ? studio.pick([{ frame: frame.id, key }], { show: true }) : undefined) : studio.ongo(board.name, { file, element: refOf(page, page.node(key)) }))
    const words = says.map(({ title, mine, its }) => (mine === null || mine === 'Added' ? title : `${title} ${mine}${its ? `, not ${its}` : ''}`)).join('; ')
    return html`<button type="button" class="row tall" @click=${() => studio.attempt(go)}><span><b>${[boards.length > 1 && board.title, frame?.title || frame?.id || file].filter(Boolean).join(', ')}</b><small>${words}</small></span></button>`
  }
  return html`<h3>${found.length ? `${count(found.length, 'copy', 'copies')} ${found.length === 1 ? 'looks' : 'look'} otherwise` : 'No copy looks otherwise'}</h3>
    ${found.length ? html`<div class="places">${repeat(found.slice(0, isAll ? 100 : FEW), ({ board, file, key }) => `${board.name} ${file} ${key}`, row)}</div>` : nothing}
    ${found.length > FEW ? html`<button type="button" class="more" aria-expanded=${isAll} @click=${() => (book.open.delete('differs') || book.open.add('differs'), studio.draw())}>${isAll ? 'Fewer' : `${found.length - FEW} more`}</button>` : nothing}`
}
