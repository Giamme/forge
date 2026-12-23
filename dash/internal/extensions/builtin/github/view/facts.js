// facts.js: what is known of a pull request or an issue beside its conversation: who, labels, milestone, what
// belongs to it, and forge's runs that worked on it. Each can be changed where it stands.
import { html, nothing } from '../~kit/html.js'
import { runsOfIssue, runsOfPull, runState } from '../hub/ties.js'
import { due } from '../hub/words.js'
import { icon, key, label, mark, tool, who } from './bits.js'

const VERDICT = { approved: ['green', 'approved'], changes: ['red', 'asked for changes'], comment: ['off', 'commented'], dismissed: ['off', 'was set aside'], pending: ['amber', 'is writing'] }

export function factsPane(page, item) {
  const { desk } = page
  const may = desk.repo.helps && !desk.readOnly
  const noun = item.kind
  const number = String(item.number)
  const change = (action, title) => ({ added, removed }) => page.act(action, { noun, number, add: added.join(','), remove: removed.join(',') }, title)
  const pen = (title, press) => (may ? tool('pencil', title, press, { size: 13 }) : nothing)
  return html`<aside class="facts" aria-label="What is known of it">
    ${noun === 'pr' ? part('Reviewers', reviewers(page, item), pen('Ask for a review', (event) => pickPeople(page, event.currentTarget, { title: 'Ask for a review', picked: item.asked, without: item.author, done: ({ added, removed }) => page.act('pr-reviewers', { number, add: added.join(','), remove: removed.join(',') }, 'The reviewers are changed') }))) : nothing}
    ${part('Assigned to', item.people.length ? few(page, item, 'people', item.people, FEW, (login) => html`<div class="fact">${who(login, { name: true, small: true })}</div>`) : html`<p class="fd-caption">Nobody${may ? html`. ${key('Assign to me', () => page.act('assignees', { noun, number, add: '@me', remove: '' }, `#${number} is yours`), { variant: 'ghost' })}` : nothing}</p>`, pen('Assign to somebody', (event) => pickPeople(page, event.currentTarget, { title: 'Assigned to', picked: item.people, done: change('assignees', 'The assignees are changed') })))}
    ${part('Labels', item.labels.length ? html`<div class="labels">${few(page, item, 'labels', item.labels, 2 * FEW, label)}</div>` : html`<p class="fd-caption">None</p>`, pen('Change the labels', (event) => pickLabels(page, event.currentTarget, { picked: item.labels.map(({ name }) => name), done: change('labels', 'The labels are changed') })))}
    ${part('Milestone', item.milestone ? html`<button type="button" class="fact" @click=${() => page.open({ kind: 'milestone', number: item.milestone.number })}>${icon('milestone', 14)}<span>${item.milestone.title}</span></button>` : html`<p class="fd-caption">None</p>`, pen('Change the milestone', (event) => pickMilestone(page, event.currentTarget, { picked: item.milestone?.title, done: (title) => (title ? page.act('milestone-set', { noun, number, milestone: title }, `It is in ${title}`) : page.act('milestone-none', { noun, number }, 'It is in no milestone')) })))}
    ${noun === 'pr' ? closes(page, item) : pulls(page, item)}
    ${runs(page, item)}
  </aside>`
}

const FEW = 5 // of the people in a part; the others show at a press

// few are the first of what belongs to it, and a key that shows the others.
function few(page, item, name, all, most, draw) {
  const id = `every ${name} ${item.kind} ${item.number}`
  if (all.length <= most + 1 || page.on(id)) return all.map(draw)
  return html`${all.slice(0, most).map(draw)}<button type="button" class="words more" @click=${() => page.flag(id, true)}>and ${all.length - most} more</button>`
}

const part = (title, body, pen = nothing) => html`<section><h3>${title}<span class="fd-spacer"></span>${pen}</h3>${body}</section>`

function reviewers(page, pull) {
  const all = new Map(pull.asked.map((login) => [login, null]))
  for (const { who: login, state } of pull.verdicts) if (!all.has(login)) all.set(login, state)
  if (!all.size) return html`<p class="fd-caption">Nobody was asked.</p>`
  return few(page, pull, 'reviewers', [...all], FEW, ([login, state]) => {
    const [lamp, word] = VERDICT[state] ?? ['hollow-amber', 'was asked']
    return html`<div class="fact">${who(login, { name: true, small: true })}<span class="fd-spacer"></span><fd-lamp state=${lamp} label=${word} title=${word}></fd-lamp></div>`
  })
}

const link = (page, kind, number, known) => html`<button type="button" class="fact" title=${known?.title ?? nothing} @click=${() => page.openNumber(number, kind)}>${known?.state ? mark({ kind, ...known }, 14) : icon(kind === 'pr' ? 'git-pull-request' : 'circle-dot', 14)}<span>#${number} ${known?.title ?? ''}</span></button>`
// One of another repository opens on GitHub.
const linkAway = (page, one) => html`<button type="button" class="fact" title=${`${one.title}\nOpens on GitHub`} @click=${() => page.visit(one.url)}>${icon('external-link', 14)}<span>${one.away}#${one.number} ${one.title}</span></button>`

function closes(page, pull) {
  const away = pull.closesAway ?? []
  if (!pull.closes.length && !away.length) return nothing
  const own = pull.closes.map((number) => {
    const known = page.desk.item({ kind: 'issue', number })
    return link(page, 'issue', number, known && pull.state === 'merged' ? { ...known, state: 'closed' } : known)
  })
  return part(pull.state === 'merged' ? 'Closed' : 'Closes', [...own, ...away.map((one) => linkAway(page, one))])
}

const pulls = (page, issue) => (issue.pulls.length ? part('Pull requests', issue.pulls.map((one) => (one.away ? linkAway(page, one) : link(page, 'pr', one.number, page.desk.item({ kind: 'pr', number: one.number }) ?? one)))) : nothing)

function runs(page, item) {
  const { desk } = page
  const own = item.kind === 'pr' ? runsOfPull(item, desk.runs, desk.repo.base) : runsOfIssue(item, desk.runs)
  if (!own.length && item.kind === 'pr') return nothing
  const start = item.kind === 'issue' && item.state === 'open' && !desk.readOnly ? tool('rocket', 'Start a run on it', () => page.startRun(item), { size: 13 }) : nothing
  return part('Runs', own.length ? own.slice(0, 6).map((run) => {
    const state = runState(run)
    return html`<button type="button" class="fact" title=${state.title} @click=${() => page.showRun(run)}><fd-lamp state=${state.lamp}></fd-lamp><span>${state.title}</span><em>${state.done}/${state.all}</em></button>`
  }) : html`<p class="fd-caption">No run worked on it yet.</p>`, start)
}

// ---- picking

const person = ({ login, name }) => ({ id: login, words: `${login} ${name}`, shows: html`${who(login, { small: true })}<b>${login}</b><span>${name}</span>` })
const paper = ({ name, color, about }) => ({ id: name, words: `${name} ${about ?? ''}`, shows: html`${label({ name, color })}<span>${about ?? ''}</span>` })
const stone = ({ title, due: day }) => ({ id: title, words: title, shows: html`${icon('milestone', 14)}<b>${title}</b><span>${due(day)}</span>` })

// from opens the picker with what is known, and gives it the rest once it is read.
function from(page, anchor, of, ask) {
  const { desk, picker } = page
  picker.open(anchor, { ...ask, options: desk.choices ? of(desk.choices) : [], empty: desk.choices ? ask.empty : 'Reading from GitHub' })
  if (!desk.choices) {
    desk.choose().then((choices) => {
      if (picker.ask) picker.ask.empty = ask.empty
      picker.offer(of(choices))
    }, (error) => desk.fail(error))
  }
}

export const pickPeople = (page, anchor, { title, picked, without, done }) => from(page, anchor, ({ people }) => people.filter(({ login }) => login !== without).map(person), { title, picked, many: true, empty: 'Nobody can be picked here', done })
export const pickLabels = (page, anchor, { picked, done }) => from(page, anchor, ({ labels }) => labels.map(paper), { title: 'Labels', picked, many: true, empty: 'The repository has no labels', done })
export const pickMilestone = (page, anchor, { picked, done }) => from(page, anchor, ({ milestones }) => milestones.map(stone), { title: 'Milestone', picked: picked ? [picked] : [], empty: 'There is no open milestone', done })
