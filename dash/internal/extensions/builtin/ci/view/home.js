// home.js: what shows before anything is picked: how the main branch stands, what waits for somebody, what runs now,
// what is broken and why, and how each workflow has gone of late.
import { html, nothing } from '../~kit/html.js'
import { branchOf, failed, passed, rateOf, share, usual } from '../hub/past.js'
import { nameOf, spanOf } from '../hub/shapes.js'
import { about, ago, listed } from '../hub/words.js'
import { bare, fill, headRow, icon, key, lamp, tool, wait, when } from './bits.js'
import { bars } from './chart.js'

const MOST = 5

export function homePane(page) {
  const { desk } = page
  const { repo } = desk
  if (!repo) return nothing
  const read = desk.at || desk.runs.length
  const waiting = desk.runs.filter(({ state }) => state.word === 'waiting for approval' || state.word === 'waiting to be let in')
  const going = desk.runs.filter((run) => run.state.live && !waiting.includes(run))
  const broken = desk.branches.filter(({ bad, main, gone }) => bad.length && !main && !gone)
  return html`${headRow(page, html`<b>${repo.slug}</b><span class="about">GitHub Actions</span>`, tool('external-link', 'Open it on GitHub', () => page.visit(`${repo.url}/actions`), { size: 14 }))}
  <div class="home">
    ${read ? mainStands(page) : wait([40, 62])}
    <div class="grid">
      <div>
        ${waiting.length ? section('Waits for somebody', waiting.length, waiting.slice(0, MOST).map((run) => waitingRow(page, run))) : nothing}
        ${going.length ? section('Runs now', going.length, going.slice(0, MOST + 1).map((run) => goingRow(page, run))) : nothing}
        ${section('Broken branches', broken.length, !read ? wait([70, 50, 62]) : broken.length ? broken.slice(0, page.on('home all') ? undefined : MOST).map((branch, i) => brokenRow(page, branch, i < MOST)) : html`<p class="quiet">${icon('circle-check', 16)}No other branch is broken.</p>`, broken.length > MOST ? [page.on('home all') ? 'Show fewer' : `Show all ${broken.length}`, () => page.flag('home all', !page.on('home all'))] : null)}
      </div>
      <div>${section('Workflows', 0, desk.flows ? desk.flows.filter(({ on }) => on).map((flow) => flowRow(page, flow)) : wait([64, 48, 70]))}
        <p class="ends">${key('What they keep between runs', () => page.open({ kind: 'caches' }), { variant: 'ghost', icon: 'database' })}</p></div>
    </div>
  </div>`
}

const section = (title, n, body, more = null) => html`<section><h2>${title}${n ? html`<span class="n">${n}</span>` : nothing}</h2>${body}${more ? html`<button type="button" class="words more" @click=${more[1]}>${more[0]}</button>` : nothing}</section>`

// ---- the main branch

// mainStands is the line that says whether the main branch is well, with its workflows below it.
function mainStands(page) {
  const { desk } = page
  const { base } = desk.repo
  const main = desk.branch(base)
  if (!main?.last.length) return html`<section class="stand"><header>${bare(null)}<div><h1>Nothing ran on ${base} yet</h1><p>Its workflows show here once they have begun.</p></div></header></section>`
  const { bad, live, last } = main
  const newest = main.runs[0]
  const names = (runs) => listed(runs.map(({ name }) => name))
  const well = last.filter(passed).length
  const [title, text] = bad.length
    ? [`${names(bad)} ${bad.length > 1 ? 'fail' : 'fails'} on ${base}`, `It began ${ago(Math.min(...bad.map((run) => firstOf(main.runs, run).made)))}.${well ? ` ${well === 1 ? 'One other passes' : `${well} others pass`}.` : ''}`]
    : live.length
      ? [`${base} is being checked`, `${names(live)} ${live.length > 1 ? 'are' : 'is'} not done yet.`]
      : [`${base} passes`, `${last.length > 1 ? `All ${last.length} workflows` : last[0].name} passed, the last ${ago(newest.made)}.`]
  return html`<section class="stand" data-state=${bad.length ? 'red' : live.length ? 'amber' : 'green'}>
    <header><button type="button" class="stand-title" @click=${() => page.open({ kind: 'branch', name: base })}>${bare(bad.length ? bad[0].state : live.length ? live[0].state : last.find(passed)?.state)}<span><b role="heading" aria-level="1">${title}</b><span>${text}</span></span></button></header>
    ${bad.length ? html`<div class="stand-why">${bad.slice(0, 3).map((run) => wrongRow(page, run))}</div>` : nothing}
    <div class="cells">${inTurn(last).map((run) => html`<button type="button" class="cell" @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}>${lamp(run.state)}<b>${run.name}</b><span>${run.state.live ? run.state.word : html`${when(run.made)}${run.to ? ` · ${about(spanOf(run))}` : ''}`}</span></button>`)}</div>
  </section>`
}

// inTurn puts what failed first, then what goes on or waits, then the rest.
const TURN = ['red', 'amber', 'hollow-amber', 'green', 'off']
const inTurn = (runs) => [...runs].sort((a, b) => TURN.indexOf(a.state.lamp) - TURN.indexOf(b.state.lamp))

// wrongRow says why a workflow fails on the main branch, with what can be done about it.
function wrongRow(page, run) {
  const { desk } = page
  const reason = page.reason(run)
  const jobs = desk.jobs(run).value?.filter(({ state }) => state.bad) ?? []
  return html`<div class="todo">${lamp(run.state)}<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: run.id })}><b>${reason?.title ?? `${run.name} ${run.state.word}`}</b><span>${nameOf(run)}${reason ? ` · ${reason.job.name}` : ''} · ${when(run.made)}</span></button>
    ${reason && !reason.unbegun ? html`${key('Ask why', () => page.askWhy(run, reason.job, jobs), { icon: 'bot' })}${key('Mend it in a run', () => page.mend(run, jobs), { icon: 'rocket', disabled: desk.readOnly || !desk.why(reason.job).value })}` : nothing}</div>`
}

// firstOf is the first run of a row of failures that a run ends.
function firstOf(runs, run) {
  let first = run
  for (const one of runs) {
    if (one.flow !== run.flow || one.made >= run.made) continue
    if (passed(one)) break
    if (failed(one)) first = one
  }
  return first
}

// ---- what waits, runs or is broken

function waitingRow(page, run) {
  const held = run.held
  const gates = held ? null : page.desk.waits(run).value
  const mine = gates?.filter(({ may }) => may) ?? []
  const may = !page.desk.readOnly && (held ? page.desk.repo.writes : mine.length > 0)
  const says = held ? `${run.by} is new here: somebody has to let it begin` : gates ? `waits for ${listed(gates.map(({ name }) => name))}${mine.length ? '' : `, which ${listed(gates.flatMap(({ who }) => who)) || 'somebody else'} may approve`}` : run.state.word
  return html`<div class="todo">${lamp(run.state)}<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: run.id })}><b>${run.title}</b><span>${nameOf(run)} · ${says}</span></button>
    ${may ? (held ? key('Let it in', () => page.letIn(run), { icon: 'check' }) : key('Approve', () => page.answer(run, mine, true), { icon: 'check', variant: 'primary' })) : nothing}</div>`
}

function goingRow(page, run) {
  const ms = usual(page.desk.ofFlow(run.flow))
  const part = share(run, ms)
  const left = ms && run.from ? ms - (Date.now() - run.from) : null
  const says = run.state.lamp !== 'amber' ? run.state.word : left === null ? `for ${about(spanOf(run))}` : left > 10_000 ? `about ${about(left)} left` : 'longer than usual'
  return html`<button type="button" class="todo" @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}>${lamp(run.state)}<span class="words"><b>${run.title}</b><span>${nameOf(run)} · ${branchOf(run)} · ${says}</span></span>${part === null || run.state.lamp !== 'amber' ? nothing : fill(part, `${Math.round(part * 100)}% of its usual time`)}</button>`
}

// brokenRow names a branch that fails, and what is wrong: that is read from the log for the first few.
function brokenRow(page, branch, deep) {
  const [run] = branch.bad
  const reason = deep ? page.reason(run) : null
  return html`<div class="todo">${lamp(run.state)}<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: run.id })}><b><span class="mono">${branch.name}</span></b><span>${run.name} #${run.n} · ${reason?.title ?? 'failed'} · ${when(run.made)}</span></button>
    ${reason?.job ? tool('bot', 'Ask why it failed', () => page.askWhy(run, reason.job), { size: 14 }) : nothing}</div>`
}

// ---- the workflows

function flowRow(page, flow) {
  const { desk } = page
  const runs = desk.ofFlow(flow.id)
  const { good, all, again } = rateOf(runs)
  const ms = usual(runs)
  const says = [all && `${Math.round((good / all) * 100)}% of ${all} passed`, ms && about(ms), again && `${again} tried twice`].filter(Boolean).join(' · ')
  return html`<div class="todo flow"><button type="button" class="words" @click=${() => page.open({ kind: 'flow', id: flow.id })}><b>${flow.name}</b><span>${says || 'did not run of late'}</span></button>${runs.length > 1 ? bars(page, runs.slice(0, 24), { small: true, ms }) : nothing}</div>`
}
