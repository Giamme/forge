// pieces.js: CI in the app's own pages: on a run and on a project, how its checks stand and why one failed; over the text
// box of a message, the failed checks that can go with it.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { Readers } from '../ai/reader.js'
import { troubleIn } from '../hub/gh.js'
import { carried, goalOf, questionOf } from '../hub/goals.js'
import { checksOf, mainOf } from '../hub/marks.js'
import { branchesOf, branchOf, calledOf, saysOf, share, usual, whereOf } from '../hub/past.js'
import { nameOf, spanOf, workOn } from '../hub/shapes.js'
import { about, clip, took, upper } from '../hub/words.js'
import { bare, commit, fill, icon, key, lamp, tool, trouble, wait, when } from './bits.js'

const [CALM, LIVELY] = [60_000, 15_000] // ms after which what shows is read again, the second while a check runs
const DEEP = 4 // failed jobs of a run whose logs are read
const FEW = 8 // failed runs of the list whose reason is read by itself
const MOST = 8 // things a message takes
const ROOM = 7600 // characters of a message for all that is attached

const app = document.getElementById('app')
const hello = await forge.hello
const readers = new Readers()
const slot = hello.piece?.slot
const inSection = slot === 'run.sections' || slot === 'project.sections'
const picks = hello.piece?.kind === 'provider'
let context = hello.context ?? {}
let wrong = null // a Trouble: why nothing could be read
const reasons = new Map() // `run attempt` -> {groups}, or a promise of it

const tell = (error) => error.kind !== 'cancelled' && forge.ui.toast({ title: clip(error.message, 200), lamp: 'red' }).catch(() => {})
const open = (about_) => forge.ui.open({ panel: 'ci', context: about_ }).catch(tell)

// reasonsOf reads why a run failed, once for each of its attempts: [{jobs, title, why, log}].
function reasonsOf(reader, run) {
  const id = `${run.id} ${run.attempt}`
  if (!reasons.has(id)) {
    const read = reader.jobs(run).then((jobs) => reader.reasons(run, jobs.filter(({ state }) => state.bad).slice(0, DEEP)))
    reasons.set(id, { read })
    read.then((groups) => (reasons.set(id, { read, groups }), draw()), () => reasons.delete(id))
  }
  return reasons.get(id).read
}
const reasonIn = (run) => reasons.get(`${run.id} ${run.attempt}`)?.groups?.[0] ?? null
const titleOf = (run) => {
  const group = reasonIn(run)
  return group && (group.title ?? `${group.jobs[0].name} ${group.jobs[0].state.word}`)
}

// ---- on a run and on a project: how its checks stand

let checks = null
let usually = new Map() // workflow -> ms that it takes as a rule
let at = 0
let round = 0 // the newest reading counts: an earlier one may be about another run, or from before a change

async function readChecks() {
  const mine = ++round
  const now = {}
  try {
    const reader = await readers.of(forge)
    now.checks = slot === 'run.sections' ? (await checksOf(reader, [context]))[0] : await mainOf(reader)
    if (!now.checks) await reader.repo() // says why, where nothing could be read
    const { runs } = await reader.runs({ age: CALM })
    now.usually = new Map((now.checks?.live ?? []).map(({ flow }) => [flow, usual(runs.filter((run) => run.flow === flow))]))
    for (const run of now.checks?.bad.slice(0, 3) ?? []) reasonsOf(reader, run).catch(() => {})
  } catch (error) {
    now.wrong = troubleIn(error)
  }
  if (mine !== round) return
  wrong = now.wrong ?? null
  if (!wrong) ({ checks, usually } = now)
  at = Date.now()
  draw()
}

// again reads anew what may have changed.
function again() {
  readers.forget()
  return read()
}

// mend begins a run of forge with the failure as its goal.
async function mend(run, { jobs, why, log }) {
  try {
    const reader = await readers.of(forge)
    const [{ between }, causes] = await Promise.all([reader.since(run), reader.causes()])
    const cause = jobs.map(({ id }) => causes[id]).find(Boolean)
    await forge.ui.startRun({ goal: goalOf(run, jobs, why, log?.lines, { cause, since: between, url: jobs[0].url }), ...workOn(run, checks) })
  } catch (error) {
    tell(error)
  }
}
const ask = (run, { jobs, why, log }) => forge.chat.open({ chat: 'mechanic', text: questionOf(run, jobs, why, log?.lines) }).catch(tell)
// A failure without a log is not one of the code: somebody refused to let a job in, or no machine took it.
const toLog = (run, { jobs: [job], why }) => open({ run: run.id, job: job.id, ...(why?.step && { step: why.step.number }), ...(why && !why.none && { line: why.from + 1 }) })

function stands() {
  if (!checks) return wrong ? trouble(wrong, { again: readChecks }) : at ? html`<p class="quiet">Nothing ran on its branch.</p>` : wait([52, 70, 44], 'Reading the checks')
  const { name, last, bad, newest } = checks
  const ofMain = slot === 'project.sections'
  const [run] = bad
  const group = run && reasonIn(run)
  return html`<article class="checks">
    <header><button type="button" class="words" @click=${() => open({ branch: name })}>${icon('git-branch', 14)}<b class="mono">${name}</b></button>${ofMain ? html`<span>${upper(saysOf(checks))}</span>` : html`${commit(newest.sha)}<span>${newest.said || newest.title}</span>`}</header>
    <ul>${repeat(last, ({ flow }) => flow, checkRow)}</ul>
    <footer>${group && !group.why?.unbegun ? html`${hello.read_only ? nothing : key(bad.length > 1 ? `Mend ${run.name} in a run` : 'Mend it in a run', () => mend(run, group), { icon: 'rocket', variant: 'primary' })}${key('Ask why', () => ask(run, group), { icon: 'bot' })}<span class="fd-spacer"></span>${tool('text-search', 'Show it in the log', () => toLog(run, group), { size: 14 })}` : html`${key('Open them', () => open({ branch: name }), { icon: 'workflow' })}<span class="fd-spacer"></span>`}${tool('external-link', 'Open it on GitHub', () => forge.ui.openUrl({ url: (run ?? newest).url }).catch(tell), { size: 14 })}</footer>
  </article>`
}

function checkRow(run) {
  const { state } = run
  const part = share(run, usually.get(run.flow))
  const why = state.bad && titleOf(run)
  const says = why || state.word
  return html`<li><button type="button" class="check-row" ?data-why=${why} @click=${() => open({ run: run.id })}>${lamp(state)}<b>${run.name}</b><span class="says" title=${says}>${says}</span>${part === null ? nothing : fill(part, `${Math.round(part * 100)}% of its usual time`)}<span class="took">${run.to ? took(spanOf(run)) : state.lamp === 'amber' ? `for ${about(spanOf(run))}` : ''}</span>${when(run.made)}</button></li>`
}

// ---- for a message: the checks that failed. As a panel of its own, a press opens one in CI.

let failed = null // {here, rows: [run]}
let find = ''
const chosen = new Map() // run's number -> the run
let busy = false

async function readFailed() {
  const mine = ++round
  const now = {}
  try {
    const reader = await readers.of(forge)
    const [repo, { runs }, local] = await Promise.all([reader.repo(), reader.latest(), reader.local()])
    const { heads } = await reader.heads([local?.here, ...runs.filter(({ state, fork }) => state.bad && !fork).map(({ branch }) => branch)])
    const branches = branchesOf(runs, heads, { main: repo.base, here: local?.here })
    now.failed = { here: local?.here ?? null, rows: branches.filter(({ gone }) => !gone).flatMap(({ bad }) => bad).sort((a, b) => b.made - a.made) }
    for (const run of now.failed.rows.slice(0, FEW)) reasonsOf(reader, run).catch(() => {})
  } catch (error) {
    now.wrong = troubleIn(error)
  }
  if (mine !== round) return
  wrong = now.wrong ?? null
  failed = now.failed ?? failed
  at = Date.now()
  draw()
}

// attach puts what was chosen on the message, each with why it failed, as far as there is room.
async function attach(runs) {
  if (busy) return
  busy = true
  draw()
  try {
    const reader = await readers.of(forge)
    const items = []
    let left = ROOM
    for (const [i, run] of runs.entries()) {
      const text = carried(run, await reasonsOf(reader, run), Math.floor(left / (runs.length - i)))
      left -= text.length
      items.push({ id: run.id, title: `${nameOf(run)} on ${whereOf(run)}`.slice(0, 120), icon: 'workflow', text })
    }
    await forge.pieces.pick({ items })
  } catch (error) {
    tell(troubleIn(error))
  }
  busy = false
  draw()
}

function press(event, run) {
  if (!picks) return open({ run: run.id })
  return chosen.size || event.ctrlKey || event.metaKey || event.shiftKey ? toggle(run) : attach([run])
}
function toggle(run) {
  if (!chosen.delete(run.id) && chosen.size < MOST) chosen.set(run.id, run)
  draw()
}

const row = (run) => html`<li class="pick" ?data-on=${chosen.has(run.id)}>
  <button type="button" class="face" ?disabled=${busy} @click=${(event) => press(event, run)} @keydown=${(event) => event.key === ' ' && picks && (event.preventDefault(), toggle(run))}>${bare(run.state)}<b>${titleOf(run) ?? `${run.name} ${run.state.word}`}</b><span class="facts"><span>${nameOf(run)}</span><span class="mono">${calledOf(branchOf(run))}</span>${when(run.made)}</span></button>
  ${picks ? html`<button type="button" class="check" role="checkbox" tabindex="-1" aria-checked=${chosen.has(run.id)} aria-label=${`Attach ${nameOf(run)} with others`} @click=${() => toggle(run)}>${icon('check', 12)}</button>` : nothing}
</li>`

// walk goes through the rows with the arrow keys, from the field above them too.
function walk(event) {
  const rows = [...app.querySelectorAll('.face')]
  const from = rows.indexOf(document.activeElement)
  const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: from < 0 ? null : 0, End: from < 0 ? null : rows.length - 1 }[event.key]
  if (to === undefined || to === null || (from < 0 && event.key !== 'ArrowDown')) return
  event.preventDefault()
  if (to < 0) app.querySelector('fd-search input')?.focus()
  else rows[Math.min(to, rows.length - 1)]?.focus()
}

function toPick() {
  if (wrong && !failed) return html`<div class="lacks"><fd-empty heading=${wrong.message} description=${wrong.help || wrong.detail}></fd-empty>${wrong.kind === 'unpicked' ? nothing : key('Try again', again, { icon: 'refresh-cw' })}</div>`
  if (!failed) return html`<div class="fd-scroll">${wait([80, 62, 74, 58, 70], 'Reading the checks')}</div>`
  if (!failed.rows.length) return html`<fd-empty heading="No check fails now" description="A check that fails shows here with why, to go with a message."></fd-empty>`
  const words = find.trim().toLowerCase()
  const items = failed.rows.filter((run) => !words || [run.name, whereOf(run), run.title, titleOf(run) ?? '', `#${run.n}`].some((text) => text.toLowerCase().includes(words)))
  const own = items.filter((run) => branchOf(run) === failed.here)
  const rest = items.filter((run) => branchOf(run) !== failed.here)
  const group = (title, all) => (all.length ? html`${own.length && rest.length ? html`<h2>${title}</h2>` : nothing}<ul>${repeat(all, ({ id }) => id, row)}</ul>` : nothing)
  return html`<div class="find" @keydown=${walk}><fd-search placeholder="Find by a branch, a workflow or a word" .value=${find} @input=${({ detail }) => ((find = detail.value), draw())}></fd-search></div>
    <div class="fd-scroll" @keydown=${walk}>
      ${group('On your branch', own)}${group('On the others', rest)}
      ${items.length ? nothing : html`<fd-empty heading="Nothing here fits"></fd-empty>`}
    </div>
    ${chosen.size ? html`<footer>${key('Clear', () => (chosen.clear(), draw()), { variant: 'ghost', small: false })}${key(`Attach ${chosen.size === 1 ? 'one' : chosen.size}`, () => attach([...chosen.values()]), { variant: 'primary', small: false, disabled: busy })}</footer>` : nothing}`
}

// ---- the page

function draw() {
  render(inSection ? stands() : toPick(), app)
}

const read = inSection ? readChecks : readFailed
document.body.classList.toggle('fd-app', !inSection)
forge.on('context.changed', (now) => {
  context = now.context
  ;[checks, at] = [null, 0]
  draw()
  return read()
})
forge.on('project.changed', () => slot === 'run.sections' || read())
forge.on('action.ended', again) // in CI's own page, or an AI's
if (inSection) setInterval(() => document.hidden || Date.now() - at < (checks?.live.length ? LIVELY : CALM) || read(), 5000)
draw()
await read()
