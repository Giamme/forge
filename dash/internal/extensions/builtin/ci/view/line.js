// line.js: the jobs of a run on one line of time: how long each waited, ran, and in which step it was or broke. Where a run
// has very many, those of one kind are one row that opens.
import { html, nothing, repeat } from '../~kit/html.js'
import { brokeAt, familiesOf, spanOf } from '../hub/shapes.js'
import { about, into, lasted, took } from '../hub/words.js'
import { icon, lamp } from './bits.js'
import { grid } from './chart.js'

const tipOf = (step, now) => [step.name, [step.state.word, step.from && took(spanOf(step, now))].filter(Boolean).join(', ')].join('\n')
const hasRun = ({ from, kept }) => from && !kept

// usual are the times the jobs took in a run that passed: Map(name -> ms).
export function timeLine(page, run, jobs, { usual = new Map() } = {}) {
  const now = Date.now()
  const ran = jobs.filter(hasRun)
  const start = Math.min(run.from, ...ran.map(({ from }) => from))
  const live = jobs.some(({ state }) => state.live)
  const expected = live ? jobs.map((job) => (job.from && !job.to && !job.kept && usual.has(job.name) ? job.from + usual.get(job.name) : 0)) : []
  const end = Math.max(start + 1000, ...ran.map(({ to }) => to ?? now), ...expected)
  const at = (ms) => ((ms - start) / (end - start)) * 100
  const how = { at, start, now, usual }
  const families = page.folds(jobs) ? familiesOf(jobs) : [{ jobs }]
  return html`<div class="gantt" role="list" aria-label="The jobs, by when they ran">
    ${ran.length ? html`<div class="axis" aria-hidden="true"><span></span><div>${grid(end - start, 5).map((ms) => html`<span style=${`left:${at(start + ms)}%`}>${into(ms)}</span>`)}</div><span></span></div>` : nothing}
    ${families.map((one) => (one.name && one.jobs.length > 1 ? family(page, run, one, how) : one.jobs.map((job) => row(page, run, job, how))))}
  </div>`
}

// family is the row of all jobs of one kind, from when the first began to when the last ended, and those of them that show.
function family(page, run, one, how) {
  const { name, jobs, bad, state } = one
  const { at, now } = how
  const { shut, shown, more } = page.family(run, one)
  const ran = jobs.filter(hasRun)
  const [from, to] = [Math.min(...ran.map((job) => job.from)), Math.max(...ran.map((job) => job.to ?? now))]
  const left = jobs.filter((job) => job.state.live).length
  const says = left ? `${bad.length ? `${bad.length} failed, ` : ''}${jobs.length - left} of ${jobs.length} ended` : bad.length ? `${bad.length} of ${jobs.length} failed` : `${jobs.length}`
  const lit = left ? 'amber' : state.lamp // the lamp says already that one failed: the bar says that the others go on
  return html`<div class="gantt-row" role="listitem" data-family>
      <button type="button" class="gantt-name" aria-expanded=${!shut} aria-label=${`${name}, ${says}`} @click=${() => page.foldFamily(run, name, !shut)}>${icon(shut ? 'chevron-right' : 'chevron-down', 13)}${lamp(state)}<span>${name}</span><span class="n">${says}</span></button>
      <div class="track">${ran.length ? html`<span class="ran" data-lamp=${lit} style=${`left:${at(from)}%;width:max(3px, ${at(to) - at(from)}%)`}><i style="flex-grow:1" data-lamp=${lit}></i></span>` : html`<span class="gantt-says">${state.word}</span>`}</div>
      <span class="took">${ran.length ? took(to - from) : ''}</span>
    </div>
    ${repeat(shown, ({ id }) => id, (job) => row(page, run, job, how, true))}
    ${more ? html`<div class="gantt-more" role="listitem" data-rest><button type="button" class="fd-key" data-variant="ghost" data-size="small" @click=${(event) => page.wholeFamily(event, run, name)}>Show the other ${more.toLocaleString('en')}</button></div>` : nothing}`
}

function row(page, run, job, { at, start, now, usual }, inFamily = false) {
  const { state, from, to, kept } = job
  const broke = brokeAt(job)
  const rule = usual.get(job.name) ?? null
  const span = from ? took(spanOf(job, now)) : ''
  const says = [state.word, broke && `in ${broke.name}`, span, kept && 'kept from an earlier attempt', rule && state.word === 'passed' && spanOf(job) > rule * 1.5 && spanOf(job) - rule > 20_000 && `as a rule ${about(rule)}`].filter(Boolean).join(', ')
  return html`<div class="gantt-row" role="listitem" ?data-kept=${kept} ?data-in=${inFamily}>
    <button type="button" class="gantt-name" title=${job.name} aria-label=${`${job.name}: ${says}. Show its log`} @click=${() => page.toLog(run, job)} @contextmenu=${(event) => page.jobMenu(event, run, job)}>${lamp(state)}<span>${(inFamily && job.leaf) || job.name}</span></button>
    <div class="track" @contextmenu=${(event) => page.jobMenu(event, run, job)}>
      ${kept || !from ? html`<span class="gantt-says">${kept ? 'kept from an earlier attempt' : state.live || state.word === 'left out' ? state.word : `${state.word} before it began`}</span>` : html`
        ${from - start > 1500 ? html`<i class="waited" style=${`left:0;width:${at(from)}%`} data-tip=${`Waited ${lasted(from - Math.max(start, Math.min(job.made ?? start, from)))} for a machine or for other jobs`}></i>` : nothing}
        ${rule && !to && from + rule > now ? html`<i class="ahead" style=${`left:${at(now)}%;width:${at(from + rule) - at(now)}%`} data-tip=${`As a rule it takes ${about(rule)}`}></i>` : nothing}
        <span class="ran" data-lamp=${state.lamp} style=${`left:${at(from)}%;width:max(3px, ${at(to ?? now) - at(from)}%)`}>${steps(page, run, job, now)}</span>`}
    </div>
    <span class="took">${kept ? '' : span}</span>
  </div>`
}

// steps cuts the bar of a job where one step ended and the next began. A press shows what that step wrote.
function steps(page, run, job, now) {
  const own = job.steps.filter(({ from, skipped }) => from && !skipped)
  if (!own.length) return html`<i style="flex-grow:1" data-lamp=${job.state.lamp}></i>`
  return own.map((step) => html`<i style=${`flex-grow:${Math.max(0.001, spanOf(step, now) / 1000)}`} data-lamp=${step.state.lamp} data-tip=${tipOf(step, now)} @click=${() => page.toLog(run, job, { step: step.number })}></i>`)
}
