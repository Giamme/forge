// list.js: the pane at the left: the open changes by what waits for whom, the specs, or what was archived.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { calledBy, deltasOf } from '../read/change.js'
import { GROUPS, unnamedStand } from '../desk/stands.js'
import { plural } from '../desk/words.js'
import { blocks, counted, icon, key, lamp, link, onDay, tool, trouble, wait } from './bits.js'
import { first } from './writing.js'

export const SECTIONS = { changes: 'Changes', specs: 'Specs', archive: 'Archive' }
const HINTS = { changes: 'Find a change or a requirement', specs: 'Find a spec or a requirement', archive: 'Find an archived change' }
// What somebody is asked for comes before what they can do at any time.
const FIRST = ['reply', 'answer', 'plan', 'see', 'ready', 'send', 'take', 'pull', 'switch', 'archive']

export function listPane(page) {
  const { section } = page
  const options = Object.entries(SECTIONS).map(([value, title], i) => ({ value, title, note: page.counts[value]?.toLocaleString('en'), keys: String(i + 1) }))
  return html`<div class="fd-pane-head">
      <button type="button" class="project" aria-haspopup="menu" @click=${(event) => page.projectMenu(event.currentTarget)}>${icon('folder', 14)}<b>${page.desk.project?.name ?? 'OpenSpec'}</b>${icon('chevrons-up-down', 13)}</button>
      <span class="fd-spacer"></span>
      ${tool('refresh-cw', 'Read it again', () => page.refresh(), { keys: 'R', size: 14 })}
      ${page.readOnly ? nothing : tool('plus', 'New change', () => page.create(), { keys: 'W' })}
    </div>
    <div class="sections"><fd-segmented label="What to list" .options=${options} .value=${live(section)} @change=${({ detail }) => page.show(detail.value)}></fd-segmented></div>
    <div class="find"><fd-search id="find" label=${HINTS[section]} placeholder=${HINTS[section]} .value=${live(page.words[section])} @input=${({ detail }) => page.type(detail.value)} @keydown=${(event) => page.finding(event)}></fd-search></div>
    ${rows(page)}
    ${foot(page)}`
}

// ---- what is listed

const has = (text, words) => text.toLowerCase().includes(words)
// hitIn is the requirement by which something was found that is called another way: {name, scenario}.
function hitIn(requirements, words) {
  for (const { name, scenarios } of requirements) {
    if (has(name, words)) return { name }
    const own = scenarios.find((one) => has(one.name, words))
    if (own) return { name, scenario: own.name }
  }
  return null
}

const rankOf = ({ key: does }) => FIRST.indexOf(does) + 1 || FIRST.length
const begunOf = ({ run }) => run?.created ?? 0
// ranked puts changes, [{change, stand}], in the order in which they ask for the person.
export const ranked = (items) => items.sort((a, b) => rankOf(a.stand) - rankOf(b.stand) || begunOf(b.stand) - begunOf(a.stand) || b.change.at - a.change.at || (a.change.name < b.change.name ? -1 : 1))

function changesOf(page, words) {
  const { desk } = page
  const items = [...desk.changes.values()].flatMap((change) => {
    const isCalled = !words || has(change.title, words) || has(change.name, words) || change.specs.some(({ spec }) => has(spec, words))
    const hit = isCalled ? null : hitIn(deltasOf(change), words)
    return isCalled || hit ? [{ id: `change-${change.name}`, one: { kind: 'change', name: change.name }, change, stand: desk.stand(change), hit }] : []
  })
  // What somebody asked for and that has no name yet stands where its change will. The one before them is always there.
  const { shown } = page
  const unnamed = desk.writer.open
  if (shown?.kind === 'begun' && !unnamed.some(({ talk }) => talk === shown.talk)) unnamed.unshift(desk.writer.unnamed(shown))
  const open = unnamed.filter((talk) => !words || has(talk.words, words)).map((talk) => ({ id: `begun-${talk.talk}`, one: { kind: 'begun', talk: talk.talk, words: talk.words }, talk, stand: unnamedStand(talk) }))
  return GROUPS.map(([id, title]) => ({
    id,
    title,
    items: [...open.filter(({ stand }) => stand.group === id), ...ranked(items.filter(({ stand }) => stand.group === id))],
  }))
}

function specsOf({ desk }, words) {
  const items = [...desk.specs.values()].flatMap((spec) => {
    const hit = !words || has(spec.id, words) ? null : hitIn(spec.requirements, words)
    return !words || has(spec.id, words) || hit ? [{ id: `spec-${spec.id}`, one: { kind: 'spec', id: spec.id }, spec, hit }] : []
  })
  return [{ id: 'specs', title: '', items }]
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' })
function oldsOf({ desk }, words) {
  const items = desk.past.filter(({ name, specs }) => !words || has(name, words) || has(calledBy(name), words) || specs.some((spec) => has(spec, words)))
  return [...Map.groupBy(items, ({ at }) => (at ? MONTH.format(at) : 'Without a day'))].map(([title, own]) => ({ id: title, title, items: own.map((old) => ({ id: `old-${old.folder}`, one: { kind: 'old', folder: old.folder }, old })) }))
}

// listOf is what the list shows: [{id, title, items: [{id, one, …}]}].
export function listOf(page) {
  const words = page.words[page.section].trim().toLowerCase()
  return { changes: changesOf, specs: specsOf, archive: oldsOf }[page.section](page, words).filter(({ items }) => items.length)
}

export const isShut = (page, { id, title }) => !!title && !page.words[page.section].trim() && !!page.kept.folded[`${page.section} ${id}`]

function rows(page) {
  const { desk, section } = page
  if (!desk.ready) return desk.trouble ? trouble(desk.trouble.message, { title: 'The list could not be read', again: () => page.refresh() }) : html`<div class="fd-scroll">${[0, 1, 2, 3, 4].map((i) => html`<div class="row" data-wait>${wait([78 - i * 7, 40 + ((i * 13) % 22)], 'Reading the list')}</div>`)}</div>`
  const groups = listOf(page)
  const all = groups.filter((group) => !isShut(page, group)).flatMap(({ items }) => items)
  const active = all.find(({ one }) => page.isShown(one))
  if (!groups.length) return html`<div class="fd-scroll">${none(page)}</div>`
  return html`<div class="fd-scroll"><div class="rows" id="rows" role="listbox" tabindex="0" aria-label=${SECTIONS[section]} aria-activedescendant=${active ? `row-${active.id}` : nothing} @keydown=${(event) => page.move(event)}>
    ${repeat(groups, ({ id }) => id, (group) => {
      const shut = isShut(page, group)
      return html`<div role="group" aria-label=${group.title || SECTIONS[section]}>
        ${group.title ? html`<div class="group" role="presentation" @click=${() => page.fold(`${section} ${group.id}`, !shut)}>${icon(shut ? 'chevron-right' : 'chevron-down', 13)}<b>${group.title}</b>${counted(group.items.length)}</div>` : nothing}
        ${shut ? nothing : repeat(group.items, ({ id }) => id, (item) => row(page, item))}
      </div>`
    })}
  </div></div>`
}

const row = (page, item) => html`<div class="row" id=${`row-${item.id}`} role="option" aria-selected=${page.isShown(item.one)} @click=${() => page.take(item)} @contextmenu=${(event) => page.menuOf(event, item)}>${item.change ? changeRow(page, item) : item.spec ? specRow(page, item) : item.old ? oldRow(item) : begunRow(item)}</div>`

const found = ({ name, scenario }) => html`<span class="row-by">${name}${scenario ? `: ${scenario}` : ''}</span>`

function changeRow({ desk }, { change, stand, hit }) {
  const count = desk.countOf(change)
  return html`${lamp(stand)}
    <div class="row-title"><b title=${change.name}>${change.title}</b><span class="row-end">${stand.next}</span></div>
    <div class="row-meta">${hit ? found(hit) : html`<span class="row-by">${change.specs.map(({ spec }) => spec).join(', ') || 'no spec yet'}</span>`}${blocks(count, stand.word === 'Being built')}</div>`
}

const begunRow = ({ talk: { words }, stand }) => html`${lamp(stand)}
  <div class="row-title"><b>${first(words)}</b><span class="row-end">${stand.next}</span></div>
  <div class="row-meta"><span class="row-by">no name yet</span></div>`

function specRow({ desk }, { spec, hit }) {
  const at = desk.changedAt(spec.id)
  const open = desk.openOn(spec.id).length
  return html`<span class="mark">${icon('book-open', 14)}</span>
    <div class="row-title"><b>${spec.id}</b><span class="row-end soft">${onDay(at)}</span></div>
    <div class="row-meta">${hit ? found(hit) : html`<span class="row-by">${plural(spec.requirements.length, 'requirement')}</span>`}${open ? html`<span class="touched"><i class="ring"></i>${plural(open, 'open change')}</span>` : nothing}</div>`
}

const oldRow = ({ old }) => html`<span class="mark">${icon('archive', 14)}</span>
  <div class="row-title"><b title=${old.folder}>${calledBy(old.name)}</b><span class="row-end soft">${onDay(old.at)}</span></div>
  <div class="row-meta"><span class="row-by">${old.specs.join(', ')}</span></div>`

const NONE = {
  changes: ['No open changes', 'A change says what will be different and why, before anybody writes code.'],
  specs: ['No specs yet', 'A spec says what the project does now. Archiving the first change writes the first one.'],
  archive: ['Nothing was archived yet', 'A change moves here once its work is in, and its requirements go into the specs.'],
}
function none(page) {
  if (page.words[page.section].trim()) return html`<div class="none"><fd-empty heading="Nothing here fits"></fd-empty>${key('Show all again', () => page.type(''), { icon: 'x' })}</div>`
  const [heading, says] = NONE[page.section]
  return html`<div class="none"><fd-empty heading=${heading} description=${says}></fd-empty></div>`
}

const foot = (page) =>
  page.section === 'changes' && page.desk.ready && !page.readOnly
    ? html`<div class="list-foot"><span>Or ask an agent ${link('in a terminal', () => page.openTerminals(), { tip: 'What it writes shows here as it comes' })}.</span>${key('New change', () => page.create(), { icon: 'plus', keys: 'W' })}</div>`
    : nothing
