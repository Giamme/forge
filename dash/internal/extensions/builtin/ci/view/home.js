// home.js: what shows before anything is picked: how the main branch stands, what waits for somebody, what runs now,
// what is broken and why, and how each workflow has gone of late.
import { html, nothing } from '../~kit/html.js'
import { calledOf, passed, rateOf, share, usual, waitingOf, waitsForYes, whereOf } from '../hub/past.js'
import { byNeed, nameOf, spanOf } from '../hub/shapes.js'
import { about, ago, fewOf, listed, plural } from '../hub/words.js'
import { bare, fill, headRow, icon, key, lamp, tool, unread, wait, when } from './bits.js'
import { bars } from './chart.js'

const MOST = 5 // rows of a part that show at once
const WRONG = 3 // workflows that fail on the main branch, with why
const WELL = 16 // workflows beside them that are named
const FLOWS = 12 // workflows, where there are many

export function homePane(page) {
  const { desk } = page
  const { repo } = desk
  if (!repo) return html`${headRow(page, html`<b>${desk.project?.name ?? 'CI'}</b>`)}<div class="home"><section class="stand">${wait([40, 62], 'Reading the repository')}</section><div class="grid"><div>${section('Broken branches', 0, wait([70, 50, 62]))}</div><div>${section('Workflows', 0, wait([64, 48, 70]))}</div></div></div>`
  const read = desk.at || desk.runs.length
  const waiting = waitingOf(desk.runs)
  const going = mineFirst(desk.runs.filter((run) => run.state.live && !waitsForYes(run)), (run) => isMine(desk, run))
  const broken = mineFirst(desk.branches.filter(({ bad, main, gone }) => bad.length && !main && !gone), ({ head, runs }) => [head?.by, head?.pull?.by].includes(desk.me) || runs.some((run) => isMine(desk, run)))
  return html`${headRow(page, html`<b>${repo.slug}</b><span class="about">${desk.bound?.says ?? 'GitHub Actions'}</span>`, tool('external-link', 'Open it on GitHub', () => page.visit(`${repo.url}/actions`), { keys: 'O', size: 14 }))}
  <div class="home" tabindex="0" role="region" aria-label="Overview">
    ${read && !desk.unsure ? mainStands(page) : html`<section class="stand">${wait([40, 62])}</section>`}
    <div class="grid">
      <div>
        ${waiting.length ? some(page, 'waits', 'Waits for somebody', waiting, (one) => waitingRow(page, one)) : nothing}
        ${going.length ? some(page, 'going', 'Runs now', going, (run) => goingRow(page, run)) : nothing}
        ${!read ? section('Broken branches', 0, wait([70, 50, 62])) : broken.length ? some(page, 'broken', 'Broken branches', broken, (branch, i) => brokenRow(page, branch, i < MOST)) : section('Broken branches', 0, html`<p class="quiet">${icon('circle-check', 16)}No other branch is broken.</p>`)}
      </div>
      <div>${workflows(page)}
        <p class="ends">${key('What they keep between runs', () => page.open({ kind: 'caches' }), { variant: 'ghost', icon: 'database' })}</p></div>
    </div>
  </div>`
}

const isMine = ({ me }, run) => !!me && (run.by === me || run.again === me)
const mineFirst = (all, mine) => [...all.filter(mine), ...all.filter((one) => !mine(one))]

const section = (title, n, body, more = null) => html`<section><h2>${title}${n ? html`<span class="n">${n.toLocaleString('en')}</span>` : nothing}</h2>${body}${more ? html`<button type="button" class="words more" @click=${more[1]}>${more[0]}</button>` : nothing}</section>`

// some is a part with its first rows, and a key for the others.
function some(page, id, title, all, row, most = MOST) {
  const whole = page.on(`home ${id}`)
  const fold = all.length > most + 1
  return section(title, all.length, (fold && !whole ? all.slice(0, most) : all).map(row), fold ? [whole ? 'Show fewer' : `Show all ${all.length.toLocaleString('en')}`, (event) => page.unfold(event, `home ${id}`, !whole)] : null)
}

// ---- the main branch

// mainStands is the line that says whether the main branch is well, with what fails below it, and the workflows that do not.
function mainStands(page) {
  const { desk } = page
  const { base } = desk.repo
  const main = desk.branch(base)
  if (!main?.last.length) return html`<section class="stand"><header>${bare(null)}<div><h1>Nothing ran on ${base} ${desk.deeper ? 'of late' : 'yet'}</h1><p>Its workflows show here once they have begun.</p></div></header></section>`
  const { live, last } = main
  const bad = [...main.bad].sort((a, b) => b.made - a.made)
  const others = byNeed(last.filter((run) => !bad.includes(run)))
  const well = last.filter(passed).length
  const unsaid = last.filter((run) => !passed(run) && !run.state.bad && !run.state.live) // cancelled, or left out
  const whole = page.on('home wrong') || bad.length <= WRONG + 1
  const names = (runs) => (runs.length > 2 ? plural(runs.length, 'workflow') : listed(runs.map(({ name }) => name)))
  const [title, text] = bad.length
    ? [`${names(bad)} ${bad.length > 1 ? 'fail' : 'fails'} on ${base}`, [bad.length < 3 && `It began ${since(page, bad)}.`, well && (well === 1 ? 'One other passes.' : `${well} others pass.`)].filter(Boolean).join(' ')]
    : live.length
      ? [`${base} is being checked`, `${names(live)} ${live.length > 1 ? 'are' : 'is'} not done yet.`]
      : well
        ? [`${base} passes`, `${well < last.length ? `${well} of ${last.length} workflows` : last.length > 1 ? `All ${well} workflows` : last[0].name} passed, the last ${ago(Math.max(...last.filter(passed).map(({ made }) => made)))}.${unsaid.length > 1 ? ` The other ${unsaid.length} have no result.` : unsaid.length ? ` ${unsaid[0].name} has no result.` : ''}`]
        : [`${base} has no result`, `${names(last)} ended without one.`]
  return html`<section class="stand">
    <header><button type="button" class="stand-title" @click=${() => page.open({ kind: 'branch', name: base })}>${bare(bad.length ? bad[0].state : live.length ? live[0].state : last.find(passed)?.state)}<span><b role="heading" aria-level="1">${title}</b><span>${text}</span></span></button></header>
    ${bad.length ? html`<div class="stand-why">${(whole ? bad : bad.slice(0, WRONG)).map((run, i) => wrongRow(page, run, { top: i === 0 }))}${whole ? nothing : html`<button type="button" class="words more" @click=${(event) => page.unfold(event, 'home wrong')}>Show the other ${bad.length - WRONG}</button>`}</div>` : nothing}
    ${others.length ? html`<div class="cells">${others.slice(0, others.length > WELL + 1 ? WELL : undefined).map((run) => html`<button type="button" class="cell" data-tip=${`${run.state.word === 'passed' && run.to ? `passed in ${about(spanOf(run))}` : run.state.word}, ${ago(run.made)}`} @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}>${lamp(run.state)}<b>${run.name}</b></button>`)}${others.length > WELL + 1 ? html`<button type="button" class="cell" @click=${() => page.open({ kind: 'branch', name: base })}>and ${others.length - WELL} more</button>` : nothing}</div>` : nothing}
  </section>`
}

// since says when the first of some failures began. As long as nobody knows how far back it goes, it says at least.
function since(page, bad) {
  const all = bad.map((run) => ({ run, ...page.desk.story(run) }))
  const { run, first, whole } = all.sort((a, b) => (a.first ?? a.run).made - (b.first ?? b.run).made)[0]
  return `${ago((first ?? run).made)}${whole ? '' : ' or earlier'}`
}

// wrongRow says why a workflow fails on the main branch, with what can be done about it.
function wrongRow(page, run, { top }) {
  const { desk } = page
  const reason = page.reason(run)
  const jobs = desk.jobs(run).value?.filter(({ state }) => state.bad) ?? []
  const { first, whole, n } = desk.story(run)
  return html`<div class="todo">${lamp(run.state)}<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: run.id })}><b>${reason?.title ?? `${run.name} ${run.state.word}`}</b><span>${nameOf(run)}${jobs.length ? ` · ${fewOf(jobs.map(({ name }) => name), 1)}` : ''} · ${when(run.made)}${n > 1 ? ` · ${n.toLocaleString('en')}${whole ? '' : ' or more'} times since ${ago(first.made)}` : ''}</span></button>
    ${reason && !reason.unbegun ? html`${key('Ask why', () => page.askWhy(run, reason.job, jobs), { icon: 'bot', variant: 'ghost' })}${desk.readOnly ? nothing : key('Mend it in a run', () => page.mend(run, jobs), { icon: 'rocket', variant: top ? 'primary' : 'ghost', disabled: !desk.why(reason.job).value })}` : nothing}</div>`
}

// ---- what waits, runs or is broken

// waitingRow is what waits for a yes: the runs that a newcomer's commit would begin, or one that goes into an environment.
function waitingRow(page, { runs, older }) {
  const { desk } = page
  const [run] = runs
  const gates = run.held ? null : desk.waits(run).value
  const mine = gates?.filter(({ may }) => may) ?? []
  const says = run.held
    ? `${run.by} is new here: ${runs.length > 1 ? `${runs.length} workflows wait` : `${nameOf(run)} waits`} to be let in`
    : `${nameOf(run)} · ${gates?.length ? `waits for ${fewOf(gates.map(({ name }) => name))}${mine.length ? '' : `, which ${fewOf([...new Set(gates.flatMap(({ who }) => who))]) || 'somebody else'} may approve`}` : run.state.word}`
  const may = run.held ? desk.may : !desk.readOnly && mine.length > 0
  return html`<div class="todo">${lamp(run.state)}<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: run.id })}><b>${run.title}</b><span>${says}${older ? ` · ${older === 1 ? 'an older one waits' : `${older} older ones wait`} too` : ''}</span></button>
    ${may ? (run.held ? key(runs.length > 1 ? `Let all ${runs.length} in` : 'Let it in', () => page.letIn(runs), { icon: 'check', variant: 'ghost' }) : key('Approve', () => page.answer(run, mine, true), { icon: 'check', variant: 'ghost' })) : nothing}</div>`
}

function goingRow(page, run) {
  const ms = usual(page.desk.ofFlow(run.flow))
  const part = share(run, ms)
  const left = ms && run.from ? ms - (Date.now() - run.from) : null
  const says = run.state.lamp !== 'amber' ? `${run.state.word} for ${about(Date.now() - (run.from ?? run.made))}` : left === null ? `for ${about(spanOf(run))}` : left > 10_000 ? `about ${about(left)} left` : 'longer than usual'
  return html`<button type="button" class="todo" @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}>${lamp(run.state)}<span class="words"><b>${run.title}</b><span>${nameOf(run)} · ${whereOf(run)} · ${says}</span></span>${part === null || run.state.lamp !== 'amber' ? nothing : fill(part, `${Math.round(part * 100)}% of its usual time`)}</button>`
}

// brokenRow names a branch that fails, and what is wrong: that is read from the log for the first few.
function brokenRow(page, branch, deep) {
  const [run, ...more] = branch.bad
  const reason = deep ? page.reason(run) : null
  return html`<div class="todo">${lamp(run.state)}<button type="button" class="words" title=${branch.name} @click=${() => page.open({ kind: 'run', id: run.id })}><b><span class="mono">${calledOf(branch.name)}</span></b><span>${nameOf(run)} · ${reason?.title ?? run.state.word}${more.length ? ` · ${plural(more.length, 'more workflow')}` : ''} · ${when(run.made)}</span></button>
    ${reason?.job ? tool('bot', 'Ask why it failed', () => page.askWhy(run, reason.job), { size: 14 }) : nothing}</div>`
}

// ---- the workflows

// workflows are those that are on. Where there are many, those that ran last come first.
function workflows(page) {
  const { desk } = page
  if (!desk.flows) return section('Workflows', 0, desk.noFlows ? unread(page, desk.noFlows, { title: 'They could not be read', again: () => desk.refresh() }) : wait([64, 48, 70]))
  const on = desk.flows.filter((flow) => flow.on)
  const lastOf = ({ id }) => desk.ofFlow(id)[0]?.made ?? 0
  return some(page, 'flows', 'Workflows', on.length > FLOWS + 1 ? [...on].sort((a, b) => lastOf(b) - lastOf(a)) : on, (flow) => flowRow(page, flow), FLOWS)
}

function flowRow(page, flow) {
  const { desk } = page
  const runs = desk.ofFlow(flow.id)
  const { good, all, again } = rateOf(runs)
  const ms = usual(runs)
  const says = [all && `${Math.round((good / all) * 100)}% of ${all} passed`, ms && about(ms), again && `${again} tried twice`].filter(Boolean)
  return html`<div class="todo flow"><button type="button" class="words" @click=${() => page.open({ kind: 'flow', id: flow.id })} @contextmenu=${(event) => page.flowMenu(event, flow)}><b>${flow.name}</b>${says.length ? html`<span class="said">${says.map((one, i) => html`<i>${i ? '· ' : ''}${one}</i> `)}</span>` : html`<span>${runs[0]?.state.word || 'did not run of late'}</span>`}</button>${runs.length > 1 ? bars(page, runs.slice(0, 24), { small: true, ms }) : nothing}</div>`
}
