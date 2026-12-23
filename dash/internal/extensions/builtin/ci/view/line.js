// line.js: the jobs of a run on one line of time: how long each waited, ran, and in which step it was or broke.
import { html, nothing } from '../~kit/html.js'
import { brokeAt, spanOf } from '../hub/shapes.js'
import { about, into, lasted } from '../hub/words.js'
import { icon, lamp } from './bits.js'
import { grid } from './chart.js'

const tipOf = (step, now) => `${step.name}\n${step.state.word}${step.from ? `, ${lasted(spanOf(step, now))}` : ''}`

// usual are the times the jobs took in a run that passed: Map(name -> ms).
export function timeLine(page, run, jobs, { usual = new Map() } = {}) {
  const now = Date.now()
  const ran = jobs.filter(({ from, kept }) => from && !kept)
  const start = Math.min(run.from, ...ran.map(({ from }) => from))
  const live = jobs.some(({ state }) => state.live)
  const expected = live ? jobs.map((job) => (job.from && !job.to && !job.kept && usual.has(job.name) ? job.from + usual.get(job.name) : 0)) : []
  const end = Math.max(start + 1000, ...ran.map(({ to }) => to ?? now), ...expected)
  const at = (ms) => ((ms - start) / (end - start)) * 100
  return html`<div class="gantt" role="list" aria-label="The jobs, by when they ran">
    <div class="axis" aria-hidden="true"><span></span><div>${grid(end - start, 5).map((ms) => html`<span style=${`left:${at(start + ms)}%`}>${into(ms)}</span>`)}</div><span></span></div>
    ${jobs.map((job) => row(page, run, job, { at, start, now, usual: usual.get(job.name) ?? null }))}
  </div>`
}

function row(page, run, job, { at, start, now, usual }) {
  const { state, from, to, kept } = job
  const broke = brokeAt(job)
  const span = from ? lasted(spanOf(job, now)) : ''
  const says = [state.word, broke && `in ${broke.name}`, span, kept && 'kept from an earlier attempt', usual && state.word === 'passed' && spanOf(job) > usual * 1.5 && spanOf(job) - usual > 20_000 && `as a rule ${about(usual)}`].filter(Boolean).join(', ')
  return html`<div class="gantt-row" role="listitem" ?data-kept=${kept}>
    <button type="button" class="gantt-name" aria-label=${`${job.name}: ${says}. Show its log`} @click=${() => page.toLog(run, job)} @contextmenu=${(event) => page.jobMenu(event, run, job)}>${lamp(state)}<span>${job.name}</span></button>
    <div class="track" @contextmenu=${(event) => page.jobMenu(event, run, job)}>
      ${kept || !from ? html`<span class="gantt-says">${kept ? 'kept from an earlier attempt' : state.live || state.word === 'left out' ? state.word : `${state.word} before it began`}</span>` : html`
        ${from - start > 1500 ? html`<i class="waited" style=${`left:0;width:${at(from)}%`} data-tip=${`Waited ${lasted(from - Math.max(start, Math.min(job.made ?? start, from)))} for a machine or for other jobs`}></i>` : nothing}
        ${usual && !to && from + usual > now ? html`<i class="ahead" style=${`left:${at(now)}%;width:${at(from + usual) - at(now)}%`} data-tip=${`As a rule it takes ${about(usual)}`}></i>` : nothing}
        <span class="ran" data-lamp=${state.lamp} style=${`left:${at(from)}%;width:max(3px, ${at(to ?? now) - at(from)}%)`}>${steps(page, run, job, now)}</span>`}
    </div>
    <span class="took">${kept ? '' : span}</span>
  </div>`
}

// steps cuts the bar of a job where one step ended and the next began.
function steps(page, run, job, now) {
  const own = job.steps.filter(({ from, skipped }) => from && !skipped)
  if (!own.length) return html`<i style="flex-grow:1" data-lamp=${job.state.lamp}></i>`
  return own.map((step) => html`<i style=${`flex-grow:${Math.max(0.001, spanOf(step, now) / 1000)}`} data-lamp=${step.state.lamp} data-tip=${tipOf(step, now)} @click=${() => page.toLog(run, job, { step: step.number })}></i>`)
}

export const legend = html`<p class="fd-caption gantt-legend">${icon('info', 13)}A bar is a job, cut into its steps. Press a part to read what it wrote.</p>`
