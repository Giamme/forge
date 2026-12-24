// flow.js: a workflow: when it runs, how it has gone of late and how long it took, what its jobs wait for, which of them
// come and go, its runs, and its file.
import { html, nothing, repeat, svg } from '../~kit/html.js'
import { cronNext } from '../hub/flows.js'
import { rateOf, share, usual, whereOf } from '../hub/past.js'
import { nameOf, spanOf } from '../hub/shapes.js'
import { about, exactly, fewOf, plural, took } from '../hub/words.js'
import { counted, fill, headRow, icon, key, lamp, tool, unread, wait, when } from './bits.js'
import { further } from './branch.js'
import { bars } from './chart.js'
import { faultRows, fileView } from './file.js'
import { missing } from './state.js'

export const TABS = [['sum', 'Runs'], ['file', 'File']]
const MOST = 40 // runs on the chart
const ROWS = 25 // runs that show at once
const EVENT_ICONS = { push: 'git-commit-horizontal', pull_request: 'git-pull-request', pull_request_target: 'git-pull-request', schedule: 'clock', workflow_dispatch: 'play', workflow_run: 'workflow', workflow_call: 'workflow', release: 'tag' }

export function flowPane(page, id) {
  const { desk } = page
  const flow = desk.flow(id)
  if (!flow) return unlisted(page, id)
  const file = flow.own && !flow.gone ? desk.file(flow.path, desk.repo.base) : null
  const cannot = !flow.on ? 'It is turned off' : file?.value && !file.value.inputs ? 'Its file does not let it be started by hand' : null
  return html`${headRow(page, html`${icon('workflow', 14)}<b>Workflow</b>`, html`
      ${desk.may && !flow.gone ? key('Start', (event) => page.startMenu(event.currentTarget, flow), { icon: 'play', disabled: !!cannot, tip: cannot ?? undefined }) : nothing}
      ${tool('external-link', 'Open it on GitHub', () => page.visit(flowUrl(desk, flow)), { size: 14 })}
      ${tool('ellipsis', 'More', (event) => page.flowMenu(event.currentTarget, flow), { menu: true })}`)}
    <div class="top"><h1>${flow.name}</h1><div class="top-line"><span class="mono">${flow.path}</span>${flow.on ? nothing : flow.gone ? html`<span class="pill">${icon('trash', 13)}Its file is gone</span>` : html`<span class="pill">${icon('circle-pause', 13)}${flow.idle ? 'Turned off by GitHub, as nothing happened for 60 days' : 'Turned off'}</span>${desk.may ? key('Turn it on', () => page.act('enable', { workflow: flow.id }, `${flow.name} is on again`), { icon: 'play' }) : nothing}`}</div></div>
    <div class="tabs fd-no-scrollbar" role="tablist" aria-label="What of the workflow to show" @keydown=${(event) => page.alongTabs(event, TABS)}>${TABS.map(([one, title]) => html`<button type="button" role="tab" id=${`tab-${one}`} aria-selected=${desk.tab === one} tabindex=${desk.tab === one ? 0 : -1} @click=${() => page.tab(one)}>${title}</button>`)}</div>
    <div class="alone" id="reading" tabindex="0" role="tabpanel" aria-labelledby=${`tab-${desk.tab}`}>${desk.tab === 'file' ? fileView(page, { path: flow.path, ref: desk.repo.base, says: html`on ${desk.repo.base}`, mark: page.mark }) : goes(page, flow, file)}</div>`
}

// unlisted is a workflow that GitHub does not name any more, or that could not be read: its runs are still there.
function unlisted(page, id) {
  const { desk } = page
  const { flows, noFlows } = desk
  const [run] = desk.ofFlow(id)
  const name = headRow(page, html`${icon('workflow', 14)}<b>Workflow</b>`)
  if (!run && flows && !desk.past('flow', id).busy) return html`${name}${missing(page, 'This workflow is gone', 'GitHub does not list it any more, nor a run of it.')}`
  if (!run || (!flows && !noFlows)) return html`${name}<div class="alone">${!flows && noFlows ? unread(page, noFlows, { title: 'The workflow could not be read', again: () => desk.refresh() }) : wait()}</div>`
  return html`${name}
    <div class="top"><h1>${run.name}</h1><div class="top-line"><span class="mono">${run.path}</span>${flows ? html`<span class="pill">${icon('trash', 13)}Its file is gone</span>` : nothing}</div></div>
    <div class="alone" id="reading" tabindex="0" role="region" aria-label="Its runs">${goes(page, { id }, null)}</div>`
}

const flowUrl = ({ repo }, flow) => (flow.own ? `${repo.url}/actions/workflows/${flow.file}` : flow.url)

function goes(page, flow, file) {
  const { desk } = page
  const runs = desk.ofFlow(flow.id)
  const past = desk.past('flow', flow.id)
  const ms = usual(runs)
  const { good, all, again } = rateOf(runs)
  return html`
    ${runs.length > 1 ? html`<section class="part"><h2>How it has gone</h2>
      <p class="rate">${all ? html`<b>${Math.round((good / all) * 100)}%</b> of the last ${plural(all, 'run')} passed${again ? html`, ${again} of them only when tried again` : nothing}` : html`None of its last ${plural(runs.length, 'run')} has passed or failed`}${ms ? html`. As a rule it takes <b>${about(ms)}</b>` : nothing}.</p>
      ${bars(page, runs.slice(0, MOST), { ms })}</section>` : nothing}
    ${file?.value?.faults.length ? html`<section class="part"><h2>${lamp({ lamp: 'red', word: 'a mistake' })}${plural(file.value.faults.length, 'mistake')} in its file</h2>${faultRows(page, file.value.faults, (line) => page.toFault(line))}</section>` : nothing}
    ${comesAndGoes(page, flow)}
    ${file?.value?.on.length ? html`<section class="part"><h2>When it runs</h2><ul class="files">${file.value.on.map(({ event, title, cron, zone }) => html`<li>${icon(EVENT_ICONS[event] ?? 'zap', 15)}<span>${title}</span>${cron ? next(cron, zone) : nothing}</li>`)}</ul></section>` : nothing}
    ${file?.value?.jobs.length ? html`<section class="part"><h2>Its jobs${counted(file.value.jobs.length)}</h2>${graph(page, flow, file.value.jobs, runs)}</section>` : nothing}
    <section class="part"><h2>Runs${past.value ? counted(past.value.total) : nothing}</h2>
      ${runs.length ? html`<div class="run-rows" data-rows>${repeat(runs.slice(0, page.on(`runs ${flow.id}`) ? undefined : ROWS), ({ id }) => id, (run) => runRow(page, run, ms))}</div>` : past.busy ? wait([70, 54, 62]) : past.trouble ? unread(page, past.trouble, { title: 'Its runs could not be read', again: () => desk.tryAgain(past) }) : html`<p class="quiet">It has not run yet.</p>`}
      ${runs.length || past.value ? more(page, flow, runs, past) : nothing}</section>`
}

function next(cron, zone) {
  const at = cronNext(cron, Date.now(), zone)
  if (at === null) return html`<span class="row-by">that day never comes</span>`
  return at ? html`<span class="row-by" title="By your clock. GitHub begins some minutes later when it has much to do.">next ${exactly(at).replace(/ \d{4},/, ',')}</span>` : nothing
}

function more(page, flow, runs, past) {
  const id = `runs ${flow.id}`
  if (runs.length > ROWS && !page.on(id)) return html`<div class="foot" data-rest>${key(`Show the ${runs.length.toLocaleString('en')} that were read`, (event) => page.unfold(event, id), { variant: 'ghost' })}</div>`
  return further(page, past, runs.length, () => page.desk.past('flow', flow.id, { more: true }))
}

function runRow(page, run, ms) {
  const parted = share(run, ms)
  return html`<button type="button" class="todo" @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}>${lamp(run.state)}<span class="words"><b>${run.title}</b><span>#${run.n} · ${whereOf(run)} · ${run.who}${run.attempt > 1 ? ` · attempt ${run.attempt}` : ''}</span></span>${parted === null ? nothing : fill(parted, `${Math.round(parted * 100)}% of its usual time`)}<span class="took">${run.to ? took(spanOf(run)) : ''}</span><span class="row-by">${when(run.made)}</span></button>`
}

// ---- jobs that fail and then pass with the same code

function comesAndGoes(page, flow) {
  const { value: found } = page.desk.flaky(flow.id)
  if (!found?.length) return nothing
  return html`<section class="part"><h2>Comes and goes</h2><p class="fd-caption">These jobs failed and then passed with the same code, so it is not the change they ran on.</p>
    ${found.slice(0, 5).map(({ name, runs }) => html`<div class="todo">${lamp({ lamp: 'hollow-red', word: 'comes and goes' })}<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: runs[0].id, attempt: 1 })}><b>${name}</b><span>${plural(runs.length, 'time')} of late, the last on ${nameOf(runs[0])}</span></button>
      ${tool('bot', 'Ask what makes it come and go', () => page.askFlaky(flow, name, runs), { size: 14 })}</div>`)}</section>`
}

// ---- what waits for what

const [WIDE, HIGH, GAP, ROW] = [168, 44, 46, 14]

// graph draws the jobs from left to right, with lines from each to those that wait for it.
function graph(page, flow, jobs, runs) {
  const columns = Object.values(Object.groupBy(jobs, ({ depth }) => depth))
  const at = new Map(columns.flatMap((own, x) => own.map((job, y) => [job.id, { x: x * (WIDE + GAP), y: y * (HIGH + ROW) }])))
  const width = columns.length * (WIDE + GAP) - GAP
  const height = Math.max(...columns.map(({ length }) => length)) * (HIGH + ROW) - ROW
  const lines = jobs.flatMap(({ id, needs }) => needs.filter((need) => at.has(need)).map((need) => {
    const [from, to] = [at.get(need), at.get(id)]
    const [x1, y1, x2, y2] = [from.x + WIDE, from.y + HIGH / 2, to.x, to.y + HIGH / 2]
    const half = (x2 - x1) / 2
    return `M${x1} ${y1}C${x1 + half} ${y1} ${x2 - half} ${y2} ${x2} ${y2}`
  }))
  const states = page.jobStates(flow, runs)
  const says = (job) => [job.size === null ? 'as many as its list has' : job.size > 1 ? `${job.size} at once` : '', job.uses ? 'another workflow' : '', job.gate ? `into ${job.gate}` : '', !job.size || job.size > 1 || job.uses || job.gate ? '' : job.machine].filter(Boolean).join(', ')
  return html`<div class="graph fd-scroll" tabindex="0" role="group" aria-label="The jobs and what they wait for"><div style=${`width:${width}px;height:${height}px`}>
    <svg width=${width} height=${height} aria-hidden="true">${lines.map((d) => svg`<path d=${d} />`)}</svg>
    ${jobs.map((job) => html`<button type="button" class="block" style=${`left:${at.get(job.id).x}px;top:${at.get(job.id).y}px`} aria-description=${`${job.needs.length ? `Waits for ${fewOf(job.needs, 6)}. ` : ''}Press to see it in the file.`} data-tip=${job.needs.length ? `Waits for ${fewOf(job.needs, 6)}` : nothing} @click=${() => page.toJobInFile(flow, job)}>${lamp(states(job), states(job)?.word ?? 'did not run of late')}<span><b>${job.name.replace(/\$\{\{.*?\}\}/g, '…')}</b><span>${says(job)}</span></span></button>`)}
  </div></div>`
}
