// run.js: a run of a workflow: why it failed and since when, its jobs on a line of time, what it noted on lines and
// what it left behind; the log of its jobs; and the file it ran from.
import { html, nothing } from '../~kit/html.js'
import { placesOf } from '../hub/goals.js'
import { branchOf, passed, share, sinceOf, usual } from '../hub/past.js'
import { EVENTS, nameOf, neverBegan, spanOf } from '../hub/shapes.js'
import { titleOf } from '../hub/ties.js'
import { AGAIN, stepIn } from '../hub/why.js'
import { about, ago, exactly, inBytes, lasted, listed, on, plural, short, upper } from '../hub/words.js'
import { bare, commit, counted, fill, headRow, icon, key, lamp, part, pill, tool, wait, when } from './bits.js'
import { fileView } from './file.js'
import { legend, timeLine } from './line.js'
import { glass } from './log.js'
import { logTab } from './logs.js'

export const TABS = [['sum', 'Summary'], ['log', 'Log'], ['file', 'Workflow file']]
const GOOD_FOR = 90 // days that GitHub keeps a log as a rule

export function runPane(page) {
  const { desk } = page
  const { run, newest, entry } = desk.shownRun()
  if (!run) return html`${headRow(page, html`<b>${newest ? `${nameOf(newest)}, attempt ${desk.shown.attempt}` : `Run ${desk.shown.id}`}</b>`)}<div class="alone">${part(page, entry, () => nothing, { title: 'The run could not be read' })}</div>`
  const jobs = desk.jobs(run)
  return html`${headRow(page, html`<button type="button" class="words" @click=${() => page.open({ kind: 'flow', id: run.flow })}>${run.name}</button><span>#${run.n}</span>${attempts(page, run, newest)}`, keys(page, run, newest))}
    ${top(page, run)}
    <div class="tabs" role="tablist" aria-label="What of the run to show" @keydown=${(event) => page.alongTabs(event, TABS)}>${TABS.map(([id, title]) => html`<button type="button" role="tab" id=${`tab-${id}`} aria-selected=${desk.tab === id} tabindex=${desk.tab === id ? 0 : -1} @click=${() => page.tab(id)}>${title}</button>`)}</div>
    ${desk.tab === 'log' ? logTab(page, run, jobs) : desk.tab === 'file' ? html`<div class="alone" id="reading" tabindex="0">${fileView(page, { path: run.path, ref: run.sha, says: html`as it was at ${commit(run.sha)}` })}</div>` : summary(page, run, newest, jobs)}`
}

function attempts(page, run, newest) {
  if (newest.attempt < 2) return nothing
  const all = Array.from({ length: newest.attempt }, (_, i) => newest.attempt - i)
  return html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" aria-haspopup="menu" @click=${(event) => page.forge.menu(event.currentTarget, all.map((n) => ({ title: `Attempt ${n}`, checked: n === run.attempt, run: () => page.attempt(n) })))}>attempt ${run.attempt} of ${newest.attempt}${icon('chevron-down', 13)}</button>`
}

function keys(page, run, newest) {
  const { desk } = page
  const may = !desk.readOnly && desk.repo.writes
  const live_ = newest.state.live
  return html`${live_ ? html`${tool(desk.followed[run.id] ? 'bell-off' : 'bell', desk.followed[run.id] ? 'Do not tell me when it ends' : 'Tell me when it ends', () => page.follow(newest), { on: !!desk.followed[run.id], size: 14 })}${key('Cancel', () => page.act('cancel', { run: run.id }, `${nameOf(run)} is being cancelled`), { icon: 'circle-x', disabled: !may })}` : key('Run again', (event) => page.againMenu(event.currentTarget, newest), { icon: 'rotate-ccw', menu: true, disabled: !may })}
    ${tool('external-link', 'Open it on GitHub', () => page.visit(run.url), { size: 14 })}
    ${tool('ellipsis', 'More', (event) => page.runMenu(event.currentTarget, newest), { menu: true })}`
}

function top(page, run) {
  const { desk } = page
  const ms = run.state.lamp === 'amber' ? usual(desk.ofFlow(run.flow)) : null
  const parted = share(run, ms)
  const left = ms ? ms - (Date.now() - run.from) : null
  return html`<div class="top">
    <h1>${run.title}</h1>
    <div class="top-line">
      ${pill(run.state)}
      <button type="button" class="branch" data-tip="Show the branch" @click=${() => page.open({ kind: 'branch', name: branchOf(run) })}>${branchOf(run)}</button>
      <button type="button" class="sha" data-tip="Copy its number" @click=${() => page.copy(run.sha)}>${short(run.sha)}</button>
      <span><b>${run.who}</b>, ${when(run.made)}${run.attempt > 1 ? html`, tried again ${when(run.from)}` : nothing}</span>
      ${run.to ? html`<span title=${`${exactly(run.from)} to ${exactly(run.to)}`}>took ${lasted(spanOf(run))}</span>` : nothing}
      ${parted === null ? (run.state.lamp === 'amber' ? html`<span>for ${about(spanOf(run))}</span>` : nothing) : html`${fill(parted, `${Math.round(parted * 100)}% of its usual time`)}<span>${left > 10_000 ? `about ${about(left)} left` : `longer than the usual ${about(ms)}`}</span>`}
    </div>
  </div>`
}

// ---- the summary

function summary(page, run, newest, jobs) {
  const all = jobs.value ?? []
  const bad = all.filter(({ state }) => state.bad)
  const refused = bad.length > 0 && bad.every((job) => neverBegan(job) && page.desk.why(job).value?.refused)
  return html`<div class="reading" id="reading" tabindex="0">
    <div class="column">
      ${run.attempt < newest.attempt ? html`<p class="notice">${bare(newest.state)}<span>This is attempt ${run.attempt}. Attempt ${newest.attempt} ${newest.state.live ? 'is' : 'has'} ${newest.state.word}.</span><span class="fd-spacer"></span>${key('Show it', () => page.attempt(newest.attempt))}</p>` : nothing}
      ${gates(page, run)}
      ${run.state.bad || bad.length ? failures(page, run, bad, jobs) : nothing}
      ${refused ? nothing : history(page, run)}
      <section class="part"><h2>Jobs${counted(all.length)}</h2>${part(page, jobs, (own) => (own.length ? html`${timeLine(page, run, own, { usual: page.usualJobs(run) })}${legend}` : html`<p class="quiet">It has no jobs${run.state.live ? ' yet' : ''}.</p>`), { title: 'Its jobs could not be read' })}</section>
      ${notes(page, run, all, bad.filter((job) => !neverBegan(job)))}
      ${artifacts(page, run)}
    </div>
    ${facts(page, run, all)}
  </div>`
}

// gates are the environments that hold it until somebody says yes, and the run of a newcomer that waits to begin.
function gates(page, run) {
  const { desk } = page
  const may = !desk.readOnly && desk.repo.writes
  if (run.held) return html`<div class="card gate"><header>${lamp(run.state)}<div><h3>It waits to be let in</h3><p>${run.by} is new to this repository. Look at what the change does first: its workflows run as soon as somebody says yes.</p></div></header><footer>${key('Let it in', () => page.letIn(run), { icon: 'check', disabled: !may })}</footer></div>`
  if (run.state.word !== 'waiting for approval') return nothing
  const entry = desk.waits(run)
  return part(page, entry, (all) => all.map((gate) => html`<div class="card gate"><header>${lamp(run.state)}<div><h3>It waits before it goes to ${gate.name}</h3><p>${gate.until && gate.until > Date.now() ? `It goes on ${on(gate.until)}, ${exactly(gate.until).slice(-5)}, on its own once that time is past. ` : ''}${gate.who.length ? `${upper(listed(gate.who.map((who) => (who === desk.me ? 'you' : who))))} may say yes.` : ''}</p></div></header>
    ${gate.may ? html`<footer>${key('Approve', () => page.answer(run, [gate], true), { icon: 'check', variant: 'primary', disabled: desk.readOnly })}${key('Refuse', () => page.answer(run, [gate], false), { icon: 'x', disabled: desk.readOnly })}</footer>` : nothing}</div>`), { title: 'What it waits for could not be read', lines: [60, 44] })
}

// ---- why it failed

function failures(page, run, bad, jobs) {
  if (!jobs.value) return jobs.trouble ? nothing : html`<div class="card">${wait([48, 72, 60], 'Reading why it failed')}</div>`
  if (!bad.length) return run.state.word === 'could not start' ? unstarted(page, run) : nothing
  const { groups, rest } = page.reasons(run, bad)
  return html`<section class="whys" aria-label="Why it failed">${groups.map((group) => reason(page, run, group))}
    ${rest.length ? html`<p class="notice"><span>${plural(rest.length, 'more job')} failed: ${listed(rest.slice(0, 4).map(({ name }) => name))}${rest.length > 4 ? ' and others' : ''}.</span><span class="fd-spacer"></span>${key('Read why', () => page.flag(`whys ${run.id}`, true))}</p>` : nothing}
  </section>`
}

const unstarted = (page, run) => html`<div class="card"><header>${lamp(run.state)}<div><h3>GitHub could not begin it</h3><p>As a rule the workflow file has a mistake then. GitHub names it on its own page of the run.</p></div></header><footer>${key('Read the file', () => page.tab('file'), { icon: 'file-code' })}${key('Open it on GitHub', () => page.visit(run.url), { icon: 'external-link' })}</footer></div>`

// reason is one cause and the jobs that failed of it.
function reason(page, run, { jobs, title, why, log, trouble: wrong, entry }) {
  const { desk } = page
  const [job] = jobs
  const cause = jobs.map(({ id }) => desk.causes[id]).find(Boolean)
  const id = `reason ${job.id}`
  const at = Math.min(page.found.get(job.id) ?? 0, (why?.finds?.length ?? 1) - 1)
  const find = why?.finds?.[at]
  const several = why?.finds?.length > 1
  const go = (place) => page.toCode(run, place)
  const where = html`${listed(jobs.map(({ name }) => name))}${why?.step ? html` in <b>${stepIn(jobs, why)}</b>` : nothing}`
  if (why?.unbegun) return unbegun(page, run, { jobs, title, why, where, id })
  return html`<article class="card" aria-labelledby=${id}>
    <header>${lamp(job.state)}<div><h3 id=${id}>${title ?? `${job.name} ${job.state.word}`}</h3><p>${where}</p></div></header>
    ${why
      ? why.none
        ? html`<p class="says">The log has nothing of ${why.step ? `the step ${stepIn(jobs, why)}` : 'a step that failed'}.</p>`
        : html`${several ? html`<ol class="finds">${why.finds.map((one, i) => html`<li><button type="button" class="find-row" aria-pressed=${i === at} @click=${() => page.showFind(job, i)}><b>${one.title}</b>${one.says ? html`<span>${one.says}</span>` : nothing}</button>${place(go, one)}</li>`)}</ol>${why.n > why.finds.length ? html`<p class="fd-caption">and ${why.n - why.finds.length} more, in the log</p>` : nothing}` : nothing}
          ${several ? (find ? glass(log.lines, find.at, find.to, { go }) : nothing) : html`${glass(log.lines, why.from, why.to, { go })}${placesOf(why).length ? html`<p class="places">${why.finds.slice(0, 1).map((one) => place(go, one))}</p>` : nothing}`}
          ${why.again ? html`<p class="says">${AGAIN[why.again]}</p>` : nothing}`
      : wrong
        ? wrong.kind === 'gone'
          ? html`<p class="says">GitHub no longer has its log. It keeps them for ${GOOD_FOR} days as a rule.</p>`
          : html`<div class="trouble" role="alert"><div><b>Its log could not be read</b><p>${wrong.whole ? wrong.message : wrong.detail}</p></div>${key('Try again', () => desk.tryAgain(entry), { icon: 'refresh-cw' })}</div>`
        : wait([88, 70, 80], 'Reading its log')}
    ${cause ? found(page, job, cause) : nothing}
    <footer>
      ${key('Mend it in a run', () => page.mend(run, jobs), { icon: 'rocket', variant: 'primary', disabled: desk.readOnly || !(why || wrong) })}
      ${key('Ask why', () => page.askWhy(run, job, jobs), { icon: 'bot' })}
      ${key('Show in the log', () => page.toLog(run, job, { step: why?.step?.number, line: find ? find.at + 1 : why?.from + 1 || undefined }), { icon: 'text-search' })}
      ${elsewhere(page, run)}
    </footer>
  </article>`
}

// unbegun is a job that no machine took: somebody refused to let it in, or GitHub could not begin it.
const unbegun = (page, run, { jobs, title, why, where, id }) => html`<article class="card" aria-labelledby=${id}>
  <header>${lamp(jobs[0].state)}<div><h3 id=${id}>${title}</h3><p>${where}</p></div></header>
  ${why.says ? html`<blockquote class="says">${why.says}</blockquote>` : html`<p class="says">${why.refused ? 'They gave no reason.' : 'No machine took it, and GitHub says no more.'}</p>`}
  ${why.refused ? nothing : html`<footer>${key('Ask why', () => page.askWhy(run, jobs[0], jobs), { icon: 'bot' })}${key('Open it on GitHub', () => page.visit(run.url), { icon: 'external-link' })}</footer>`}
</article>`

const place = (go, { path, line }) => (path ? html`<button type="button" class="place-key" data-tip="Open it on GitHub, as it was then" @click=${() => go({ path, line })}>${path.split('/').at(-1)}${line ? `:${line}` : ''}</button>` : nothing)

const SURE = { likely: ', likely so', 'a guess': ', as a guess' }
// found is what somebody's AI wrote down about the job.
const found = (page, job, { cause, sure, goal, flaky, by, at }) => html`<div class="cause">
  ${icon('bot', 15)}<div><fd-markdown .text=${cause}></fd-markdown>${goal ? html`<details><summary>How a run would mend it</summary><fd-markdown .text=${goal}></fd-markdown></details>` : nothing}<p class="fd-caption">${by || 'An AI'}, ${ago(at) === 'now' ? 'just now' : ago(at)}${SURE[sure] ?? ''}${flaky ? '. It says that this comes and goes' : ''}.</p></div>
  ${tool('x', 'Take it away', () => page.dropCause(job), { size: 13 })}
</div>`

// elsewhere says when the project is on another branch than the one that failed: a run begins from where it is.
function elsewhere(page, run) {
  const { local } = page.desk
  if (!local?.here || run.fork || local.here === run.branch) return nothing
  return html`<span class="elsewhere"><span class="fd-caption">Your project is on ${local.here}.</span>${page.canSwitch(run.branch) ? key(`Switch to ${run.branch.length > 28 ? 'its branch' : run.branch}`, () => page.switchTo(run.branch), { variant: 'ghost', icon: 'terminal' }) : nothing}</span>`
}

// ---- since when

function history(page, run) {
  const { desk } = page
  const all = desk.ofFlow(run.flow)
  if (!run.state.bad) return run.attempt > 1 && passed(run) ? html`<section class="part"><h2>Before that</h2><ul class="since"><li>${lamp({ lamp: 'red', word: 'failed' })}<span>It failed at first, and passed on attempt ${run.attempt} with the same code.</span>${key('Show attempt 1', () => page.attempt(1), { variant: 'ghost' })}</li></ul></section>` : nothing
  const { same, green, first, n, later, base } = sinceOf(run, all, desk.repo.base)
  if (!green && !same) desk.past('flow', run.flow) // further back than the newest runs of all go
  const link = (one, words = html`${when(one.made)}`) => html`<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: one.id })}>${words}</button>`
  const between = green && !run.fork ? desk.between(green.sha, run.sha) : null
  const rows = [
    later && html`<li>${lamp(later.state)}<span>It passes again since ${link(later)}: ${later.title}</span></li>`,
    same && html`<li>${lamp(same.state)}<span>The same commit passed ${link(same)}. So it comes and goes, or something outside the code changed.</span></li>`,
    green && green.sha !== run.sha && html`<li>${lamp(green.state)}<span>It last passed here ${link(green)}, at ${commit(green.sha)} ${green.said || green.title}</span></li>`,
    n > 1 && html`<li>${lamp(run.state)}<span>It failed ${n} times in a row${first ? html`, the first time ${link(first)}` : nothing}.</span></li>`,
    !green && !same && html`<li>${bare(null)}<span>It never passed on ${branchOf(run)}, as far back as was read.</span></li>`,
    base && html`<li>${lamp(base.state)}<span>On ${desk.repo.base} it ${passed(base) ? 'passes' : 'fails too'}, ${link(base)}.</span></li>`,
  ].filter(Boolean)
  return html`<section class="part"><h2>Since when</h2><ul class="since">${rows}</ul>${between?.value?.commits.length ? commits(page, run, between.value) : nothing}</section>`
}

// commits are what came after the last time it passed.
function commits(page, run, { n, commits: all, files }) {
  const id = `commits ${run.id}`
  const shown = page.flags.has(id) ? page.on(id) : all.length <= 5
  return html`<details class="between" ?open=${shown} @toggle=${({ currentTarget }) => currentTarget.open !== shown && page.flag(id, currentTarget.open)}>
    <summary>${icon('git-commit-horizontal', 14)}<b>${plural(n, 'commit')} since then</b><span>${plural(files.length, 'file')} changed</span></summary>
    <ul>${all.slice(0, 20).map((one) => html`<li>${commit(one.sha)}<button type="button" class="words" @click=${() => page.visit(`${page.desk.repo.url}/commit/${one.sha}`)}>${one.title}</button><span class="fd-spacer"></span><span class="row-by">${one.by}, ${when(one.at)}</span></li>`)}${n > 20 ? html`<li><span class="fd-caption">and ${n - 20} more</span></li>` : nothing}</ul>
  </details>`
}

// ---- what it noted and left behind

const NOTED = 4 // failed jobs whose notes are read at once

function notes(page, run, all, bad) {
  const { desk } = page
  const whole = page.on(`notes ${run.id}`)
  const of = whole ? all.filter(({ state }) => !state.live).slice(0, 20) : bad.slice(0, NOTED)
  const read = of.map((job) => [job, desk.notes(job)])
  const rows = read.flatMap(([job, { value }]) => (value ?? []).filter(({ text }) => !/^Process completed with exit code \d+\.?$/.test(text)).map((note) => ({ job, ...note })))
  if (!rows.length && !whole) return all.length && !bad.length && !run.state.live ? html`<p class="ends">${key('Look for notes of its jobs', () => page.flag(`notes ${run.id}`, true), { variant: 'ghost', icon: 'list' })}</p>` : nothing
  return html`<section class="part"><h2>Notes${counted(rows.length)}</h2>
    ${rows.length ? html`<ul class="notes">${rows.map(({ job, path, line, title, text, lamp: state }) => html`<li>${lamp({ lamp: state }, { red: 'error', amber: 'warning', off: 'note' }[state])}<div><p>${title ? html`<b>${title}</b> ` : nothing}${text.slice(0, 600)}</p><p class="fd-caption">${job.name}</p></div>${path ? place((at) => page.toCode(run, at), { path, line }) : nothing}</li>`)}</ul>` : read.some(([, { busy }]) => busy) ? wait([70, 54]) : html`<p class="quiet">None of its jobs noted anything.</p>`}
  </section>`
}

function artifacts(page, run) {
  if (run.state.live && run.state.lamp !== 'amber') return nothing
  const entry = page.desk.artifacts(run)
  if (!entry.value?.length) return nothing
  return html`<section class="part"><h2>What it left behind${counted(entry.value.length)}</h2><ul class="files">${entry.value.map(({ name, size, gone, until, url }) => html`<li>${icon('package', 15)}<b>${name}</b><span>${inBytes(size)}</span><span class="fd-spacer"></span><span>${gone ? 'gone by now' : until ? `until ${on(until)}` : ''}</span>${gone ? nothing : tool('download', `Fetch ${name} in the browser`, () => page.visit(url), { size: 14 })}</li>`)}</ul></section>`
}

// ---- beside it

function facts(page, run, jobs) {
  const { desk } = page
  const own = page.ownRun(run.branch)
  const ms = usual(desk.ofFlow(run.flow))
  const machines = [...new Set(jobs.map(({ machine }) => machine).filter(Boolean))]
  const pull = desk.branch(branchOf(run))?.head?.pull
  const pulls = [...new Set([...run.pulls, pull?.number].filter(Boolean))]
  const waited = run.from && jobs.length ? Math.max(0, Math.min(...jobs.filter(({ from, kept }) => from && !kept).map(({ from }) => from)) - run.from) : 0
  return html`<aside class="facts">
    <section><h3>The commit</h3><p class="fact-text">${run.said || run.title}</p><button type="button" class="fact" @click=${() => page.visit(`${desk.repo.url}/commit/${run.sha}`)}>${icon('git-commit-horizontal', 14)}<span class="mono">${short(run.sha)}</span>${icon('external-link', 12)}</button></section>
    <section><h3>Began with</h3><div class="fact">${icon(run.event === 'schedule' ? 'clock' : run.event === 'workflow_dispatch' ? 'play' : 'zap', 14)}<span>${EVENTS[run.event] ?? run.event}</span></div>${run.event === 'schedule' ? nothing : html`<div class="fact">${icon('user', 14)}<span>${run.by}</span></div>`}${run.again ? html`<div class="fact">${icon('rotate-ccw', 14)}<span>again by ${run.again}</span></div>` : nothing}</section>
    <section><h3>Time</h3><div class="fact">${icon('clock', 14)}<span title=${exactly(run.from)}>${run.to ? lasted(spanOf(run)) : `for ${about(spanOf(run))}`}</span></div>${ms ? html`<div class="fact">${icon('history', 14)}<span>as a rule ${about(ms)}</span></div>` : nothing}${Number.isFinite(waited) && waited > 20_000 ? html`<div class="fact">${icon('hourglass', 14)}<span>waited ${lasted(waited)} for a machine</span></div>` : nothing}</section>
    ${pulls.length ? html`<section><h3>Pull request</h3>${pulls.slice(0, 3).map((n) => html`<button type="button" class="fact" title=${pull?.number === n ? pull.title : nothing} @click=${() => page.inGitHub(n)}>${icon('git-pull-request', 14)}<span>#${n}${pull?.number === n ? ` ${pull.title}` : ''}</span></button>`)}</section>` : nothing}
    ${own ? html`<section><h3>forge’s run</h3><button type="button" class="fact" @click=${() => page.showRun(own)}>${icon('rocket', 14)}<span>${titleOf(own)}</span></button></section>` : nothing}
    ${machines.length ? html`<section><h3>${machines.length > 1 ? 'Machines' : 'Machine'}</h3>${machines.slice(0, 4).map((name) => html`<div class="fact">${icon('server', 14)}<span title=${name}>${name}</span></div>`)}</section>` : nothing}
  </aside>`
}
