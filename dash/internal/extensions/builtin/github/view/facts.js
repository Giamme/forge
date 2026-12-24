// facts.js: what is known of a pull request or an issue beside its conversation: who, labels, milestone, what
// belongs to it, and forge's runs that worked on it. Each can be changed where it stands, or by a key.
import { html, nothing } from '../~kit/html.js'
import { runsOfIssue, runsOfPull, runState } from '../hub/ties.js'
import { troubleIn } from '../hub/gh.js'
import { due, inOne } from '../hub/words.js'
import { icon, key, label, mark, tool, who } from './bits.js'

const VERDICT = { approved: ['green', 'approved'], changes: ['red', 'asked for changes'], comment: ['off', 'commented'], dismissed: ['off', 'was set aside'], pending: ['hollow-amber', 'is writing'] }

// PENS are what can be changed of it, each with its key and the picker for it.
const PENS = {
  reviewers: { title: 'Ask for a review', keys: 'Q', pick: (page, item, at) => pickPeople(page, at, { title: 'Ask for a review', picked: item.asked, without: item.author, done: (picked) => askThem(page, item, picked) }) },
  people: { title: 'Assign to somebody', keys: 'A', pick: (page, item, at) => pickPeople(page, at, { title: 'Assigned to', picked: item.people, done: changed(page, item, 'assignees', 'The assignees are changed') }) },
  labels: { title: 'Change the labels', keys: 'L', pick: (page, item, at) => pickLabels(page, at, { picked: item.labels.map(({ name }) => name), done: changed(page, item, 'labels', 'The labels are changed') }) },
  milestone: { title: 'Change the milestone', keys: 'M', pick: (page, item, at) => pickMilestone(page, at, { picked: item.milestone?.title, done: (title) => (title ? page.act('milestone-set', { number: String(item.number), milestone: title }, `It is in ${title}`) : page.act('milestone-none', { number: String(item.number) }, 'It is in no milestone')) }) },
}
const changed = (page, { number }, action, title) => ({ added, removed }) => page.act(action, { number: String(number), add: inOne(added), remove: inOne(removed) }, title)

// askThem asks some for a review, and others no longer, which are two calls. GitHub wants the teams among them apart.
async function askThem(page, { number, teams = [] }, { added, removed }) {
  const { host, slug: repo } = page.desk.repo
  for (const [method, names] of [['POST', added], ['DELETE', removed]].filter(([, those]) => those.length)) {
    const those = names.filter((name) => teams.includes(name))
    const people = JSON.stringify({ reviewers: names.filter((name) => !those.includes(name)), ...(those.length && { team_reviewers: those }) })
    if ((await page.act('pr-reviewers', { host, repo, number: String(number), method, people }, 'The reviewers are changed')) === null) return
  }
}

const mayChange = ({ desk }) => desk.repo.helps && !desk.readOnly

// change opens the picker for one of them, where the person may change it: beside its pen, or beside another element
// while that pen is out of sight.
export function change(page, item, what, other) {
  if (!mayChange(page) || (what === 'reviewers' && item.kind !== 'pr')) return
  const pen = document.querySelector(`.facts [data-keys="${PENS[what].keys}"]`)
  const [own, room] = [pen, pen?.closest('.reading')].map((el) => el?.getBoundingClientRect())
  const seen = own?.height > 0 && own.top >= room.top && own.bottom <= room.bottom
  PENS[what].pick(page, item, seen ? pen : other)
}

export function factsPane(page, item) {
  const may = mayChange(page)
  const noun = item.kind
  const number = String(item.number)
  const own = (what, title, body) => part(title, body, may ? tool('pencil', PENS[what].title, (event) => PENS[what].pick(page, item, event.currentTarget), { keys: PENS[what].keys, size: 13 }) : nothing)
  return html`<aside class="facts" aria-label="What is known of it">
    ${noun === 'pr' ? own('reviewers', 'Reviewers', reviewers(page, item)) : nothing}
    ${own('people', 'Assigned to', item.people.length ? few(page, item, 'people', item.people, FEW, (login) => html`<div class="fact">${who(login, { name: true, small: true })}</div>`) : html`<p class="fd-caption">Nobody${may ? html` ${key('Assign to me', () => page.act('assignees', { number, add: '@me', remove: '' }, `#${number} is yours`), { variant: 'ghost' })}` : nothing}</p>`)}
    ${own('labels', 'Labels', item.labels.length ? html`<div class="labels">${few(page, item, 'labels', item.labels, 2 * FEW, label)}</div>` : html`<p class="fd-caption">None</p>`)}
    ${own('milestone', 'Milestone', item.milestone ? html`<button type="button" class="fact" @click=${() => page.open({ kind: 'milestone', number: item.milestone.number })}>${icon('milestone', 14)}<span>${item.milestone.title}</span></button>` : html`<p class="fd-caption">None</p>`)}
    ${noun === 'pr' ? closes(page, item) : pulls(page, item)}
    ${runs(page, item)}
  </aside>`
}

const FEW = 5 // of the people in a part; the others show at a press

// few are the first of what belongs to it, and a key that shows the others.
function few(page, item, name, all, most, draw) {
  const id = `every ${name} ${item.kind} ${item.number}`
  if (all.length <= most + 1 || page.on(id)) return all.map(draw)
  return html`${all.slice(0, most).map(draw)}<button type="button" class="words more" @click=${(event) => page.unfold(event, id)}>and ${all.length - most} more</button>`
}

const part = (title, body, pen = nothing) => html`<section><h3>${title}</h3>${pen}<div>${body}</div></section>`

function reviewers(page, pull) {
  const all = new Map(pull.asked.map((login) => [login, null]))
  for (const { who: login, state } of pull.verdicts) if (!all.has(login)) all.set(login, state)
  if (!all.size) return html`<p class="fd-caption">Nobody was asked.</p>`
  return few(page, pull, 'reviewers', [...all], FEW, ([login, state]) => {
    const [lamp, word] = VERDICT[state] ?? ['hollow-amber', 'was asked']
    return html`<div class="fact">${who(login, { name: true, small: true })}<fd-lamp state=${lamp} label=${word} title=${word}></fd-lamp></div>`
  })
}

const link = (page, kind, number, known) => html`<button type="button" class="fact" title=${known?.title ?? nothing} @click=${() => page.openNumber(number, kind)}>${known?.state ? mark({ kind, ...known }, 14) : icon(kind === 'pr' ? 'git-pull-request' : 'circle-dot', 14)}<span>#${number} <bdi>${known?.title ?? ''}</bdi></span></button>`
// One of another repository opens on GitHub.
const linkAway = (page, one) => html`<button type="button" class="fact" title=${`${one.title}\nOpens on GitHub`} @click=${() => page.visit(one.url)}>${icon('external-link', 14)}<span>${one.away}#${one.number} <bdi>${one.title}</bdi></span></button>`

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

// from opens the picker with what is known of one sort (labels, people, milestones), and gives it the rest once it is
// read. Where the repository has more than were read, GitHub looks for what is typed.
function from(page, anchor, sort, of, ask) {
  const { desk, picker } = page
  const { first = [], empty, ...rest } = ask
  const options = (choices) => choices[sort].flatMap(of)
  let wrong = null
  const offer = () => {
    const { choices } = desk
    if (!choices) return { options: first, empty: 'Reading from GitHub', wrong }
    return { options: [...first, ...options(choices)], empty, find: choices.more[sort] ? async (words) => options(await desk.findChoices(words)) : null }
  }
  picker.open(anchor, { ...rest, offer })
  if (desk.choices) return
  const failed = (error) => (wrong = `The ${sort} could not be read: ${troubleIn(error).message}`)
  desk.choose().catch(failed).then(() => picker.renew())
}

export const pickPeople = (page, anchor, { title, picked, without, ...ask }) => from(page, anchor, 'people', (one) => (one.login === without ? [] : [person(one)]), { title, picked, many: true, empty: 'Nobody can be picked here', ...ask })
export const pickLabels = (page, anchor, { picked, ...ask }) => from(page, anchor, 'labels', (one) => [paper(one)], { title: 'Labels', picked, many: true, empty: 'The repository has no labels', ...ask })
export const pickMilestone = (page, anchor, { picked, ...ask }) => from(page, anchor, 'milestones', (one) => [stone(one)], { title: 'Milestone', picked: picked ? [picked] : [], empty: 'There is no open milestone', ...ask })

// pickTerms picks what the list is narrowed by: the values of one of the search's keys. authors are those of the rows
// that were read, who need not be among the people of the repository. The id of none is that nobody or nothing is there.
export const NONE = ' none'
export function pickTerms(page, anchor, key, { picked, authors = [], me, done }) {
  const none = (words) => ({ id: NONE, words, alone: true, shows: html`<b>${words}</b>` })
  const mine = me ? [{ id: '@me', words: `me ${me}`, shows: html`${who(me, { small: true })}<b>Me</b><span>${me}</span>` }] : []
  const typed = (login) => ({ id: login, words: login, shows: html`${who(login, { small: true })}<b>${login}</b>` })
  const ask = { picked, align: 'end', done }
  if (key === 'label') return pickLabels(page, anchor, { ...ask, each: true, title: 'With these labels', first: [none('No label')] })
  if (key === 'milestone') return pickMilestone(page, anchor, { ...ask, picked: picked[0], title: 'In this milestone', first: [none('No milestone')] })
  const others = authors.filter((login) => !page.desk.choices?.people.some((one) => one.login === login)).map(typed)
  return pickPeople(page, anchor, { ...ask, title: key === 'author' ? 'Opened by' : 'Assigned to', without: me, many: false, own: typed, first: [...mine, ...(key === 'assignee' ? [none('Nobody')] : others)] })
}
