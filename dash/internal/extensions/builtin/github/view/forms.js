// forms.js: a new issue, a new pull request, a milestone. What is typed is kept until it is sent.
import { html, live, nothing } from '../~kit/html.js'
import { empty } from '../hub/draft.js'
import { between as readBetween } from '../hub/read.js'
import { branchesFor, titleOf, workOf } from '../hub/ties.js'
import { ago, clip, inOne, plural } from '../hub/words.js'
import { commit, delta, headRow, icon, key, label, mark, wait, who } from './bits.js'
import { pickLabels, pickMilestone, pickPeople } from './facts.js'
import { writer } from './write.js'

const FORMS = { issue: issueForm, pull: pullForm, milestone: milestoneForm }
export const formPane = (page, shown) => FORMS[shown.form](page, shown)

const frame = (page, title, body, foot) => html`${headRow(page, html`<b>${title}</b>`)}
  <div class="reading"><form class="column form" @submit=${(event) => event.preventDefault()}>${body}<footer>${page.desk.locked ? html`<p class="fd-caption">${page.desk.locked}</p>` : foot}</footer></form></div>`

const written = (by) => (by ? html`<p class="notice">${icon('bot', 14)}<span>Written by ${by}. Read it before you send it.</span></p>` : nothing)

// ---- a new issue

const COMMON = new Set('about after again also before being could does doing done each from have into just like make more most need only other over same should show some such than that their them then there these they this those through under until very want what when where which while will with without would'.split(' '))
const wordsOf = (text) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((word) => !COMMON.has(word)).map((word) => word.replace(/(ing|ed|es|s)$/, '')))

// alike are the issues that share words with a title: one of them may be the same.
export function alike(title, issues) {
  const own = wordsOf(title)
  if (!own.size) return []
  const shared = (one) => [...wordsOf(one.title)].filter((word) => own.has(word)).length
  return issues.map((one) => ({ one, n: shared(one) })).filter(({ n }) => n >= Math.min(2, own.size)).sort((a, b) => b.n - a.n).slice(0, 3).map(({ one }) => one)
}

function issueForm(page) {
  const { desk } = page
  desk.offer()
  const draft = desk.drafts.get('issue')
  const { title = '', body = '', labels = [], people = [], milestone = null, by } = draft
  const set = (part) => {
    desk.drafts.set('issue', part)
    page.draw()
  }
  const forms = desk.choices?.issueForms ?? []
  const colour = (name) => desk.choices?.labels.find((one) => one.name === name)?.color ?? '888888'
  const same = alike(title, desk.lists.issue.open?.items ?? [])
  const send = async () => {
    if (!title.trim()) return
    const mark = draft.mark ? `${body.trim()}\n\n${draft.mark}` : body
    const plain = !labels.length && !people.length && !milestone
    const wrote = await page.act(plain ? 'issue-create' : 'issue-open', { title: title.trim(), body: mark, ...(!plain && { labels: inOne(labels), assignees: people.join(','), milestone: milestone ?? '' }) }, null)
    if (wrote !== null) await page.made('issue', wrote, draft)
  }
  return frame(page, 'New issue', html`
    ${written(by)}
    <input class="title" id="title" aria-label="Title" placeholder="What is it about?" maxlength="256" .value=${live(title)} @input=${(event) => set({ title: event.target.value })} />
    ${same.length ? html`<div class="alike"><p class="fd-caption">These may be about the same:</p>${same.map((one) => html`<button type="button" class="fact" @click=${() => page.open(one)}>${mark(one, 14)}<span>#${one.number} ${one.title}</span></button>`)}</div>` : nothing}
    ${forms.length ? html`<div class="chips"><span class="fd-caption">Begin with</span>${forms.map((one) => html`<button type="button" class="chip" title=${one.about} @click=${() => set({ body: body.trim() ? `${body.trim()}\n\n${one.body}` : one.body, title: title || one.title })}>${one.name}</button>`)}</div>` : nothing}
    ${writer(page, { id: 'body', value: body, label: 'Description', placeholder: 'What did you do, what happened, what did you expect?', typed: (next) => set({ body: next, by: null }), send, note: draft.finding ? html`<span class="fd-caption">${icon('shield-check', 13)} From a finding of forge, which will know it again.</span>` : nothing })}
    <div class="choices">
      ${choice('labels', 'Labels', labels.length ? labels.map((name) => label({ name, color: colour(name) })) : null, (event) => pickLabels(page, event.currentTarget, { picked: labels, done: ({ picked }) => set({ labels: picked }) }))}
      ${choice('people', 'Assigned to', people.length ? people.map((login) => who(login, { name: true, small: true })) : null, (event) => pickPeople(page, event.currentTarget, { title: 'Assigned to', picked: people, done: ({ picked }) => set({ people: picked }) }))}
      ${choice('milestone', 'Milestone', milestone, (event) => pickMilestone(page, event.currentTarget, { picked: milestone, done: (picked) => set({ milestone: picked }) }))}
    </div>`,
  html`${key('Discard', () => page.discard('issue'), { variant: 'ghost', small: false, disabled: empty(draft) })}<span class="fd-spacer"></span>${key('Open the issue', send, { variant: 'primary', small: false, disabled: !title.trim(), keys: 'Ctrl Enter' })}`)
}

const choice = (id, title, value, press) => html`<div><span class="fd-caption" id=${`of-${id}`}>${title}</span><button type="button" class="pick" id=${`pick-${id}`} aria-labelledby=${`of-${id} pick-${id}`} aria-haspopup="dialog" @click=${press}>${value ?? html`<span class="fd-caption">None</span>`}${icon('chevrons-up-down', 13)}</button></div>`

// ---- a new pull request

const WHERE = { here: 'only on this computer', behind: 'GitHub has an older one' }

function pullForm(page) {
  const { desk } = page
  const { repo } = desk
  const draft = desk.drafts.get('pull')
  const { branch = '', base = repo.base, title = '', body = '', asDraft = false, by } = draft
  const set = (part) => {
    desk.drafts.set('pull', part)
    page.draw()
  }
  desk.offer()
  const known = page.branches()
  const pulls = desk.lists.pr.open?.items ?? []
  const every = () => branchesFor({ ...page.known, base, pulls })
  const own = every().find(({ name }) => name === branch)
  const reading = !!branch && (known.busy || page.seek(branch))
  const between = own && !reading ? page.between.get(`pull ${base} ${branch} ${own.state}`) ?? compare(page, base, own, known.local) : null
  const has = !own && !reading && branch && pulls.find(({ head }) => head === branch)
  // take puts in what the form still lacks. While the branches stand open, more may be typed, or written by an AI. The
  // last commit of a run's branch is only the merge of one of its tasks: the run says what all of it does.
  const take = (name) => {
    const { title = '', body = '' } = desk.drafts.get('pull')
    const one = every().find((other) => other.name === name)
    const run = desk.runs.find((own) => workOf(own) === name)
    const form = desk.choices?.pullForms[0]?.body ?? ''
    set({ branch: name, title: title || (run && titleOf(run)) || one?.title || words(name), body: body || form })
  }
  const send = async () => {
    if (!title.trim() || !own || own.state === 'here') return
    const wrote = await page.act('pr-open', { branch, base, title: title.trim(), body, draft: String(asDraft) }, null)
    if (wrote !== null) await page.made('pull', wrote, draft)
  }
  const push = async () => {
    const wrote = await page.act('branch-push', { remote: 'origin', branch }, `${branch} is on GitHub`)
    if (wrote !== null) page.branches(true)
  }
  const option = (one) => ({ id: one.name, words: `${one.name} ${one.title}`, shows: html`${icon('git-branch', 14)}<b>${one.name}</b><span>${WHERE[one.state] ?? ago(one.at)}</span>` })
  // offer is what the picker has of them by now.
  const offer = (all, empty) => () => ({ options: all().map(option), empty: page.known.busy ? 'Reading the branches' : empty, find: page.finds(option) })
  return frame(page, 'New pull request', html`
    ${written(by)}
    <div class="choices" data-way>
      ${choice('head', 'Put this branch', branch || html`<span class="fd-caption">Pick a branch</span>`, (event) => page.picker.open(event.currentTarget, { title: 'The branch with the work', offer: offer(every, 'Every branch has a pull request already'), picked: [branch], done: (name) => name && take(name) }))}
      <span>${icon('arrow-right', 15)}</span>
      ${choice('base', 'Into', base, (event) => page.picker.open(event.currentTarget, { title: 'Where it goes', offer: offer(() => page.known.remote ?? [], 'GitHub has no branches'), picked: [base], done: (name) => name && set({ base: name }) }))}
    </div>
    ${known.trouble ? html`<p class="notice">${icon('alert', 14)} <span>${known.trouble}</span>${key('Try again', () => page.branches(true))}</p>` : nothing}
    ${has ? html`<p class="notice">${icon('git-pull-request', 14)} <span><b>${branch}</b> has a pull request already.</span>${key(`Open #${has.number}`, () => page.open(has))}</p>` : nothing}
    ${branch && !own && !has && !reading && !known.trouble ? html`<p class="notice">${icon('alert', 14)} <span>${branch === base ? 'A branch cannot go into itself: pick another one.' : html`Neither GitHub nor this computer has a branch <b>${branch}</b>.`}</span></p>` : nothing}
    ${own && !reading && (own.state === 'here' || own.state === 'behind') ? html`<p class="notice">${icon('cloud-upload', 14)} <span><b>${branch}</b> ${own.state === 'here' ? `is only on this computer.${desk.locked ? '' : ' Put it on GitHub first.'}` : 'has commits that GitHub does not have yet.'}</span>${desk.locked ? nothing : key('Push', push, { icon: 'upload' })}</p>` : nothing}
    ${reading ? wait([50, 38], 'Reading the branches') : between ? preview(page, between, base) : nothing}
    <input class="title" id="title" aria-label="Title" placeholder="What does it do?" maxlength="256" .value=${live(title)} @input=${(event) => set({ title: event.target.value })} />
    ${writer(page, { id: 'body', value: body, label: 'Description', placeholder: 'What does it do, and why? "Closes #12" closes an issue with it.', typed: (next) => set({ body: next, by: null }), send })}`,
  html`<label class="tickbox"><input type="checkbox" .checked=${live(asDraft)} @change=${(event) => set({ asDraft: event.target.checked })} />As a draft</label><span class="fd-spacer"></span>${key('Discard', () => page.discard('pull'), { variant: 'ghost', small: false, disabled: empty(draft) })}${key('Open the pull request', send, { variant: 'primary', small: false, disabled: !title.trim() || !own || own.state === 'here', keys: 'Ctrl Enter' })}`)
}

// words makes a title of a branch's name: fix/size-picker is Size picker.
const words = (branch) => {
  const text = branch.split('/').at(-1).replace(/[-_]+/g, ' ').trim()
  return text && text[0].toUpperCase() + text.slice(1)
}

function compare(page, base, one, local = []) {
  const { desk } = page
  const entry = { busy: true }
  page.between.set(`pull ${base} ${one.name} ${one.state}`, entry)
  desk.on(() => readBetween(desk.gh, desk.repo, { base, one, local }, { soon: true })).then((read) => Object.assign(entry, read), (error) => (entry.trouble = error.detail || error.message)).finally(() => {
    entry.busy = false
    page.draw()
  })
  return entry
}

function preview(page, { busy, trouble, commits, files, ahead, behind }, base) {
  if (busy) return wait([50, 38], 'Comparing the branches')
  if (trouble) return html`<p class="notice">${icon('alert', 14)}<span>The two could not be compared: ${trouble}</span></p>`
  if (!ahead) return html`<p class="notice">${icon('alert', 14)}<span>It has nothing that ${base} does not have.</span></p>`
  return html`<details class="between"><summary>${plural(ahead, 'commit')}, ${plural(files.length, 'file')} ${delta(files.reduce((n, f) => n + f.plus, 0), files.reduce((n, f) => n + f.minus, 0))}${behind ? html`<span class="fd-caption">${base} has ${plural(behind, 'commit')} it lacks</span>` : nothing}</summary>
    <ul>${commits.slice(-8).map((one) => html`<li>${commit(one.sha)}<span>${one.title}</span></li>`)}</ul>
    <ul>${files.slice(0, 12).map((one) => html`<li><code>${one.path}</code><span class="fd-spacer"></span>${delta(one.plus, one.minus)}</li>`)}${files.length > 12 ? html`<li class="fd-caption">and ${files.length - 12} more</li>` : nothing}</ul>
  </details>`
}

// ---- a milestone

function milestoneForm(page, shown) {
  const { desk } = page
  const stone = shown.number ? desk.item({ kind: 'milestone', number: shown.number }) : null
  const id = stone ? `milestone ${stone.number} form` : 'milestone'
  const draft = desk.drafts.get(id)
  const { title = stone?.title ?? '', day = stone?.due?.slice(0, 10) ?? '', body = stone?.about ?? '' } = draft
  const set = (part) => {
    desk.drafts.set(id, { title, day, body, ...desk.drafts.get(id), ...part })
    page.draw()
  }
  const send = async () => {
    if (!title.trim()) return
    const { host, slug } = desk.repo
    const own = JSON.stringify({ title: title.trim(), description: body.trim(), due_on: day ? `${day}T12:00:00Z` : null }, null, 2)
    const wrote = await page.act(stone ? 'milestone-edit' : 'milestone-new', { host, repo: slug, ...(stone && { number: String(stone.number) }), milestone: own }, stone ? 'The milestone is changed' : 'The milestone is there')
    if (wrote === null) return
    await desk.drafts.drop(id)
    const number = stone?.number ?? Number(/\/milestone\/(\d+)\s*$/.exec(wrote)?.[1])
    if (number) page.instead({ kind: 'milestone', number })
    else page.back()
  }
  return frame(page, stone ? `Edit ${clip(stone.title, 60)}` : 'New milestone', html`
    <input class="title" id="title" aria-label="Title" placeholder="What is to be reached?" maxlength="250" .value=${live(title)} @input=${(event) => set({ title: event.target.value })} />
    <div class="choices"><div><label class="fd-caption" for="day">Done by</label><input id="day" type="date" .value=${live(day)} @change=${(event) => set({ day: event.target.value })} /></div></div>
    ${writer(page, { id: 'body', value: body, label: 'What is in it', placeholder: 'What is in it, and what is not?', typed: (next) => set({ body: next }), send })}`,
  html`${key('Discard', () => page.discard(id), { variant: 'ghost', small: false, disabled: empty(draft) })}<span class="fd-spacer"></span>${key(stone ? 'Save' : 'Make the milestone', send, { variant: 'primary', small: false, disabled: !title.trim(), keys: 'Ctrl Enter' })}`)
}
