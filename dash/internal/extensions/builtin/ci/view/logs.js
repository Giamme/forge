// logs.js: the tab with the log: the jobs of the run beside the log of one of them, with what finds, folds and picks
// lines in it.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { byNeed, familiesOf, nameOf, spanOf } from '../hub/shapes.js'
import { inBytes, plural, took } from '../hub/words.js'
import { icon, key, lamp, tool, trouble, wait } from './bits.js'
import './log.js'

export function logTab(page, run, jobs) {
  if (!jobs.value) return html`<div class="alone">${jobs.trouble ? trouble(jobs.trouble, { title: 'Its jobs could not be read', again: () => page.desk.tryAgain(jobs) }) : wait()}</div>`
  if (!jobs.value.length) return html`<div class="alone"><p class="quiet">It has no jobs, so there is no log.</p></div>`
  const job = page.jobOf(jobs.value)
  return html`<div class="logs" id="reading">
    ${jobList(page, run, jobs.value, job)}
    <section class="log-pane" aria-label=${`The log of ${job.name}`}>${one(page, run, job)}</section>
  </div>`
}

const FOUND = 60 // jobs that show at once of those that have the words

// jobList are the jobs of the run, those of one kind under their name. Very many of them fold, and a field finds one.
function jobList(page, run, jobs, job) {
  const folds = page.folds(jobs)
  const words = folds ? page.log.jobs.trim().toLowerCase() : ''
  const row = (one, inFamily) => jobKey(page, run, one, one === job, inFamily)
  const found = words ? byNeed(jobs.filter(({ name }) => name.toLowerCase().includes(words))) : []
  return html`<nav class="jobs fd-scroll" aria-label="The jobs">
    ${folds ? html`<fd-search label="Find a job" placeholder="Find a job" .value=${live(page.log.jobs)} @input=${({ detail }) => page.findJob(detail.value)}></fd-search>` : nothing}
    ${words
      ? html`${repeat(found.slice(0, FOUND), ({ id }) => id, (one) => row(one))}${found.length > FOUND ? html`<p class="fd-caption">and ${(found.length - FOUND).toLocaleString('en')} more</p>` : found.length ? nothing : html`<p class="fd-caption">No job has these words.</p>`}`
      : familiesOf(jobs).map((one) => (one.jobs.length < 2 ? row(one.jobs[0]) : folds ? family(page, run, one, job, row) : html`<div role="group" aria-label=${one.name}><h3>${one.name}</h3>${one.jobs.map((own) => row(own, true))}</div>`))}
  </nav>`
}

function family(page, run, one, job, row) {
  const { name, jobs, bad, state } = one
  const { shut, shown, more } = page.family(run, one, job)
  return html`<div role="group" aria-label=${name}>
    <button type="button" class="job" data-family aria-expanded=${!shut} @click=${() => page.foldFamily(run, name, !shut)}>${icon(shut ? 'chevron-right' : 'chevron-down', 13)}${lamp(state)}<span>${name}</span><span class="took">${bad.length ? `${bad.length} of ${jobs.length}` : jobs.length}</span></button>
    ${repeat(shown, ({ id }) => id, (own) => row(own, 'many'))}
    ${more ? key(`Show the other ${more.toLocaleString('en')}`, () => page.wholeFamily(run, name), { variant: 'ghost' }) : nothing}
  </div>`
}

// A job in a family has the rest of its name. Among many that is long, and tells more than the time it took.
const jobKey = (page, run, job, on, inFamily) => html`<button type="button" class="job" title=${job.name} aria-current=${on ? 'true' : nothing} @click=${() => page.toLog(run, job)} @contextmenu=${(event) => page.jobMenu(event, run, job)}>${lamp(job.state)}<span>${(inFamily && job.leaf) || job.name}</span>${inFamily === 'many' ? nothing : html`<span class="took">${job.from && !job.kept ? took(spanOf(job)) : ''}</span>`}</button>`

function one(page, run, job) {
  const { entry, given, waits } = page.logOf(job)
  return html`${tools(page, run, job, given)}
    ${given?.missing && !given.missing.total ? html`<p class="notice">${icon('info', 14)}<span>The log is longer than what can be read here.${job.state.bad ? ' What the failed steps wrote is whole.' : ''}</span><span class="fd-spacer"></span>${key('Open all of it in the browser', () => page.visit(page.rawOf(run, job)), { icon: 'external-link' })}</p>` : nothing}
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
  const { total, from, to } = given?.missing ?? {}
  return html`<div class="log-tools">
    <button type="button" class="fd-key job-pick" data-size="small" aria-haspopup="listbox" @click=${(event) => page.pickJob(event.currentTarget, run)}>${lamp(job.state)}<span>${job.name}</span>${icon('chevron-down', 13)}</button>
    <fd-search id="find-in-log" label="Find in the log" placeholder="Find in the log" .value=${live(words)} @input=${({ detail }) => page.seek(detail.value)} @keydown=${(event) => page.seeking(event)}></fd-search>
    <span class="log-count" role="status">${words ? (n ? `${at.toLocaleString('en')} of ${n.toLocaleString('en')}` : 'nothing') : ''}</span>
    ${words ? html`${tool('chevron-up', 'The one before', () => page.nextHit(-1), { keys: 'Shift Enter', size: 14, disabled: !n })}${tool('chevron-down', 'The next one', () => page.nextHit(1), { keys: 'Enter', size: 14, disabled: !n })}` : nothing}
    <span class="fd-spacer"></span>
    ${total ? html`<span class="log-part" data-tip="The middle of it is not read yet. The log says where, with a key to read on.">${inBytes(total - (to - from))} of ${inBytes(total)}</span>` : nothing}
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
