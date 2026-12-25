// item.js: the reading pane: a pull request, an issue or a milestone, with its head and what is under it.
import { html, live, nothing } from '../~kit/html.js'
import { asks, held, silent } from '../hub/next.js'
import { due, plural } from '../hub/words.js'
import { checksLamp, counted, delta, headRow, icon, key, label, mark, people, pill, tool, trouble, unread, wait, when } from './bits.js'
import { changesPane } from './changes.js'
import { checksPane, commitsPane } from './checks.js'
import { factsPane } from './facts.js'
import { formPane } from './forms.js'
import { homePane } from './home.js'
import { prose } from './prose.js'
import { missing } from './state.js'
import { talkPane } from './talk.js'

export function readingPane(page) {
  const { desk } = page
  const { shown } = desk
  if (!shown) return homePane(page)
  if (shown.form) return formPane(page, shown)
  const item = desk.item(shown)
  const state = desk.stateOf(shown)
  if (state.trouble?.kind === 'gone' && !state.whole) {
    const [name, title, away] = shown.kind === 'milestone' ? ['A milestone', 'There is no such milestone here', ''] : [`#${shown.number}`, `There is no #${shown.number} here`, 'moved to another repository, ']
    return html`${headRow(page, name)}${missing(page, title, `It was deleted, ${away}or its number is not quite right.`, () => desk.load(shown, { again: true }))}`
  }
  if (!item) {
    return html`${headRow(page, shown.kind === 'milestone' ? 'A milestone' : `#${shown.number}`)}<div class="alone">${state.trouble ? unread(page, state.trouble, { title: shown.kind === 'milestone' ? 'The milestone could not be read' : `#${shown.number} could not be read`, again: () => desk.load(shown, { again: true }) }) : wait([56, 34, 90, 82, 60])}</div>`
  }
  if (shown.kind === 'milestone') return milestonePane(page, item, state)
  const tabs = shown.kind === 'pr' ? tabsOf(page, item) : null
  const tab = tabs?.some(({ id }) => id === desk.tab) ? desk.tab : 'talk'
  return html`${head(page, item)}
    ${tabs ? tablist(page, tabs, tab) : nothing}
    ${state.trouble && !desk.trouble ? trouble(state.trouble, { title: state.whole ? 'It could not be read again' : `#${shown.number} could not be read`, again: () => desk.load(shown, { again: true }) }) : nothing}
    ${tab === 'changes' ? changesPane(page, item) : html`<div class="reading" id="reading" tabindex="0" role=${tabs ? 'tabpanel' : 'region'} aria-labelledby=${tabs ? `tab-${tab}` : nothing} aria-label=${tabs ? nothing : 'What it says'}>
      <div class="column">${!state.whole ? (!state.trouble ? wait([92, 84, 70, 40], 'Reading it') : desk.trouble ? unread(page, state.trouble) : nothing) : tab === 'talk' ? talkPane(page, item) : tab === 'checks' ? checksPane(page, item) : commitsPane(page, item)}</div>
      ${tab === 'talk' ? factsPane(page, item) : nothing}
    </div>`}`
}

// ---- the head

function head(page, item) {
  const { desk } = page
  const may = (item.can?.write || item.mine) && !desk.locked
  const naming = page.naming?.number === item.number && page.naming.kind === item.kind ? page.naming : null
  return html`${headRow(page, html`${mark(item)}<button type="button" class="words" data-tip="Copy the link" @click=${() => page.copy(item.url)}>#${item.number}</button>`, html`${item.kind === 'pr' ? pullKeys(page, item) : issueKeys(page, item)}${page.hasMap(item) ? tool('waypoints', 'What it does to the architecture', () => page.onMap(item), { size: 14 }) : nothing}${tool('external-link', 'Open it on GitHub', () => page.visit(item.url), { size: 14 })}${tool('ellipsis', 'More', (event) => page.itemMenu(event.currentTarget, item), { size: 16 })}`)}
  <header class="top">
    ${naming ? html`<input class="name" dir="auto" aria-label="Its title" .value=${live(naming.text)} @input=${(event) => (page.naming.text = event.target.value)} @keydown=${(event) => named(event, page, item)} @blur=${() => page.name(null)} />` : html`<h1 dir="auto" @dblclick=${() => may && page.name(item)}>${item.title.trim() || html`<i>No title</i>`}</h1>`}
    <div class="top-line">${pill(item)}${item.kind === 'pr' ? way(page, item) : html`<span><b>${item.author}</b> opened it ${when(item.created)}</span>`}${item.auto ? html`<span class="pill">${icon('git-merge', 13)}Merges by itself</span>` : nothing}${item.pinned ? html`<span title="Pinned">${icon('pin', 13)}</span>` : nothing}${item.locked ? html`<span title="Its conversation is locked">${icon('lock', 13)}</span>` : nothing}</div>
  </header>`
}

function named(event, page, item) {
  if (event.key === 'Escape') page.name(null)
  if (event.key !== 'Enter' || event.isComposing) return
  const title = page.naming.text.trim()
  page.name(null)
  if (title && title !== item.title) page.act('title', { number: String(item.number), title }, 'The title is changed')
}

const branch = (page, name) => html`<button type="button" class="branch" title=${`Copy ${name}`} @click=${() => page.copy(name)}>${name}</button>`

function way(page, pull) {
  const n = pull.commits ? plural(pull.sum, 'commit') : 'its commits'
  const words = pull.state === 'merged' ? html`<b>${pull.mergedBy ?? pull.author}</b> merged ${n} into` : pull.state === 'closed' ? html`<b>${pull.author}</b> wanted to put ${n} into` : html`<b>${pull.author}</b> wants to put ${n} into`
  return html`<span>${words} ${branch(page, pull.base)} from ${pull.fork && pull.from ? html`${pull.from}:` : nothing}${branch(page, pull.head)}</span><span class="row-by">${when(pull.at)}</span>`
}

function pullKeys(page, pull) {
  const { desk } = page
  const { lines = [], review } = desk.draftOf(pull)
  const n = lines.length + (review?.text?.trim() ? 1 : 0)
  const ended = pull.state !== 'open' && pull.state !== 'draft'
  if (desk.locked || (ended && !n)) return nothing
  const asked = !ended && asks(pull, desk.me)
  return html`${key(html`Review${counted(n)}`, (event) => page.openReview(event.currentTarget), { id: 'review-key', icon: 'eye', variant: asked || n ? 'primary' : undefined })}
    ${desk.repo.writes && pull.state === 'open' ? key('Merge', () => page.toMerge(pull), { icon: 'git-merge', variant: !asked && !n && !held(pull) && pull.lamp !== 'red' && pull.lamp !== 'amber' && !pull.conflict && pull.decision !== 'changes' && pull.decision !== 'review' ? 'primary' : undefined }) : nothing}`
}

function issueKeys(page, issue) {
  const { desk } = page
  if (desk.readOnly || issue.state !== 'open') return nothing
  return key('Start a run', () => page.startRun(issue), { icon: 'rocket', variant: 'primary' })
}

// ---- the tabs

function tabsOf(page, pull) {
  const quiet = silent(pull).length
  return [
    { id: 'talk', title: 'Conversation', n: pull.talks },
    { id: 'changes', title: 'Changes', n: pull.files, extra: pull.plus + pull.minus ? delta(pull.plus, pull.minus) : nothing },
    { id: 'checks', title: 'Checks', n: pull.checks && pull.checks.length + quiet, extra: checksLamp(quiet && pull.lamp !== 'red' && pull.lamp !== 'amber' ? 'hollow-amber' : pull.lamp) },
    { id: 'commits', title: 'Commits', n: pull.sum },
  ]
}

const tablist = (page, tabs, current) => html`<div class="tabs fd-no-scrollbar" role="tablist" aria-label="Of the pull request" @keydown=${(event) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
  if (!step) return
  event.preventDefault()
  const at = tabs.findIndex(({ id }) => id === current)
  page.tab(tabs[(at + step + tabs.length) % tabs.length].id, { focus: true })
}}>${tabs.map(({ id, title, n, extra }) => html`<button type="button" role="tab" id=${`tab-${id}`} aria-selected=${id === current} tabindex=${id === current ? 0 : -1} @click=${() => page.tab(id)}>${title}${counted(n)}${extra ?? nothing}</button>`)}</div>`

// ---- a milestone

function milestonePane(page, stone, state) {
  const { desk } = page
  const all = stone.open + stone.done
  const [things, shut] = [[...(stone.issues ?? []), ...(stone.pulls ?? [])], (one) => one.state !== 'open' && one.state !== 'draft']
  const sorted = [...things.filter((one) => !shut(one)), ...things.filter(shut)]
  const may = desk.repo.writes && !desk.readOnly
  const where = { host: desk.repo.host, repo: desk.repo.slug, number: String(stone.number) }
  const turn = (to) => page.act('milestone-edit', { ...where, milestone: JSON.stringify({ state: to }) }, to === 'closed' ? `${stone.title} is done` : `${stone.title} is open again`)
  return html`${headRow(page, html`${mark(stone)}Milestone`, html`${may ? html`${key('Edit', () => page.open({ form: 'milestone', number: stone.number }), { icon: 'pencil' })}${stone.state === 'open' ? key('Close', () => turn('closed'), { icon: 'check', variant: stone.open ? undefined : 'primary' }) : key('Reopen', () => turn('open'))}` : nothing}${tool('external-link', 'Open it on GitHub', () => page.visit(stone.url), { size: 14 })}${tool('ellipsis', 'More', (event) => page.itemMenu(event.currentTarget, stone), { size: 16 })}`)}
    <header class="top">
      <h1 dir="auto">${stone.title}</h1>
      <div class="top-line">${pill(stone)}<span class="bar" role="img" aria-label=${`${stone.done} of ${all} done`}><i style=${`width:${all ? (stone.done / all) * 100 : 0}%`}></i></span><span><b>${stone.done}</b> of ${all} done</span>${stone.due && stone.state === 'open' ? html`<span ?data-late=${/late$/.test(due(stone.due))}>${icon('calendar', 13)} ${due(stone.due)}</span>` : nothing}</div>
    </header>
    <div class="reading" id="reading" tabindex="0" role="region" aria-label="What is in it"><div class="column">
      ${stone.about?.trim() ? prose(page, stone.about) : nothing}
      ${state.trouble ? unread(page, state.trouble, { again: () => desk.load(desk.shown, { again: true }) }) : !state.whole ? wait([60, 72, 48, 66], 'Reading what is in it') : sorted.length ? html`<div class="things">${sorted.map((one) => html`<button type="button" class="todo" ?data-done=${shut(one)} @click=${() => page.open(one)}>${mark(one)}<span class="words"><b>${one.title}</b><span>#${one.number} · ${one.author} · ${when(one.at)}</span></span><span class="labels">${one.labels.slice(0, 3).map(label)}</span>${one.kind === 'pr' ? checksLamp(shut(one) ? 'off' : one.lamp) : people(one.people, 2)}</button>`)}</div>` : html`<fd-empty heading="Nothing is in it yet" description="Put issues and pull requests in it, from the pane beside each."></fd-empty>`}
      ${stone.more > 0 ? html`<p class="fd-caption">And ${stone.more} more. ${key('See them on GitHub', () => page.visit(stone.url), { variant: 'ghost' })}</p>` : nothing}
    </div></div>`
}
