// logs.js: the tab with the log: the jobs of the run beside the log of one of them, with what finds, folds and picks
// lines in it.
import { html, live, nothing } from '../~kit/html.js'
import { nameOf, spanOf } from '../hub/shapes.js'
import { lasted, plural } from '../hub/words.js'
import { icon, key, lamp, tool, trouble, wait } from './bits.js'
import './log.js'

export function logTab(page, run, jobs) {
  if (!jobs.value) return html`<div class="alone">${jobs.trouble ? trouble(jobs.trouble, { title: 'Its jobs could not be read', again: () => page.desk.tryAgain(jobs) }) : wait()}</div>`
  if (!jobs.value.length) return html`<div class="alone"><p class="quiet">It has no jobs, so there is no log.</p></div>`
  const job = page.jobOf(jobs.value)
  return html`<div class="logs" id="reading">
    <nav class="jobs fd-scroll" aria-label="The jobs">${groupsOf(jobs.value).map(({ name, jobs: own }) => (own.length > 1 ? html`<div role="group" aria-label=${name}><h3>${name}</h3>${own.map((one) => jobKey(page, run, one, one === job, true))}</div>` : jobKey(page, run, own[0], own[0] === job)))}</nav>
    <section class="log-pane" aria-label=${`The log of ${job.name}`}>${one(page, run, job)}</section>
  </div>`
}

const groupsOf = (jobs) => [...Map.groupBy(jobs, ({ group }) => group)].map(([name, own]) => ({ name, jobs: own }))

const jobKey = (page, run, job, on, inGroup) => html`<button type="button" class="job" aria-current=${on ? 'true' : nothing} @click=${() => page.toLog(run, job)} @contextmenu=${(event) => page.jobMenu(event, run, job)}>${lamp(job.state)}<span>${inGroup ? job.leaf || job.name : job.name}</span><span class="took">${job.from && !job.kept ? lasted(spanOf(job)) : ''}</span></button>`

function one(page, run, job) {
  const { entry, given, waits } = page.logOf(job)
  return html`${tools(page, run, job, given)}
    ${given?.cut ? html`<p class="notice">${icon('info', 14)}<span>The log is longer than the app takes at once, so its end is missing here. What the failed steps wrote is whole.</span></p>` : nothing}
    ${given ? html`<ci-log aria-label=${`The log of ${job.name}`} .given=${given} @found=${({ detail }) => page.hits(job, detail)} @picked=${({ detail }) => page.picked(job, detail)}></ci-log>${bar(page, run, job, given)}` : nothing}
    ${waits ? html`<fd-empty heading=${waits[0]} description=${waits[1]}></fd-empty>` : nothing}
    ${!given && entry?.trouble ? gone(page, run, entry) : !given && !waits ? html`<div class="log-wait">${wait([34, 62, 78, 58, 70, 44, 66], 'Reading the log')}</div>` : nothing}`
}

function gone(page, run, entry) {
  if (entry.trouble.kind !== 'gone') return trouble(entry.trouble, { title: 'The log could not be read', again: () => page.desk.tryAgain(entry) })
  return html`<fd-empty heading="GitHub no longer has this log" description="It keeps the logs of a run for 90 days as a rule. Running it again makes a new one."></fd-empty>`
}

// tools are the keys over the log: which job, what to look for in it, and how it shows.
function tools(page, run, job, given) {
  const { kept, log } = page
  const { n = 0, at = 0 } = log.found ?? {}
  const words = log.words
  return html`<div class="log-tools">
    <button type="button" class="fd-key job-pick" data-size="small" aria-haspopup="listbox" @click=${(event) => page.pickJob(event.currentTarget, run)}>${lamp(job.state)}<span>${job.name}</span>${icon('chevron-down', 13)}</button>
    <fd-search id="find-in-log" label="Find in the log" placeholder="Find in the log" .value=${live(words)} @input=${({ detail }) => page.seek(detail.value)} @keydown=${(event) => page.seeking(event)}></fd-search>
    <span class="log-count" role="status">${words ? (n ? `${at} of ${n.toLocaleString('en')}` : 'nothing') : ''}</span>
    ${words ? html`${tool('chevron-up', 'The one before', () => page.nextHit(-1), { keys: 'Shift Enter', size: 14, disabled: !n })}${tool('chevron-down', 'The next one', () => page.nextHit(1), { keys: 'Enter', size: 14, disabled: !n })}` : nothing}
    <span class="fd-spacer"></span>
    ${tool('clock', 'Show the time of each line', () => page.keep({ times: !kept.times }), { on: !!kept.times, size: 14 })}
    ${tool('wrap-text', 'Break long lines', () => page.keep({ wrap: !kept.wrap }), { on: kept.wrap !== false, size: 14 })}
    ${tool('chevrons-down-up', 'Fold all steps, or open them', () => page.foldAll(), { size: 14, disabled: !given })}
    ${tool('ellipsis', 'More for this log', (event) => page.logMenu(event.currentTarget, run, job, given), { menu: true, size: 15 })}
  </div>`
}

// bar shows what can be done with the lines that are picked.
function bar(page, run, job, given) {
  const { picked } = page.log
  if (!picked) return nothing
  const { from, to } = picked
  return html`<div class="log-bar" role="toolbar" aria-label="The picked lines">
    <b>${from === to ? `Line ${from + 1}` : `${plural(to - from + 1, 'line')}, ${from + 1} to ${to + 1}`}</b>
    <span class="fd-spacer"></span>
    ${key('Copy', () => page.copyLines(), { icon: 'copy', variant: 'ghost' })}
    ${key(from === to ? 'Ask about it' : 'Ask about them', () => page.askAbout(run, job), { icon: 'bot' })}
    ${given.live ? nothing : tool('external-link', `Open ${nameOf(run)} at this step on GitHub`, () => page.visit(page.stepAt(run, job, from)), { size: 14 })}
    ${tool('x', 'Let go of them', () => page.pickNone(), { keys: 'Esc', size: 14 })}
  </div>`
}
