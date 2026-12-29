// run.js: a run of a workflow: why it failed and since when, its jobs on a line of time, what it noted on lines and
// what it left behind; the log of its jobs; and the file it ran from.
import { html, nothing } from '../~kit/html.js'
import { placesOf } from '../hub/goals.js'
import { branchOf, passed, share, usual, whereOf } from '../hub/past.js'
import { brokeAt, EVENTS, nameOf, neverBegan, queueOf, spanOf } from '../hub/shapes.js'
import { titleOf } from '../hub/ties.js'
import { AGAIN, stepIn } from '../hub/why.js'
import { about, ago, exactly, fewOf, inBytes, lasted, listed, on, plural, short, took, upper } from '../hub/words.js'
import { bare, commit, counted, fill, headRow, icon, key, lamp, part, pill, tool, wait, when } from './bits.js'
import { faultRows, fileView } from './file.js'
import { timeLine } from './line.js'
import { missing } from './state.js'
import { glass } from './log.js'
import { logTab } from './logs.js'

export const TABS = [['sum', 'Summary'], ['log', 'Log'], ['file', 'Workflow file']]
const GOOD_FOR = 90 // days that GitHub keeps a log as a rule
const LONG = 5 * 60_000 // ms after which it is worth a word that no machine took a job
const FEW = 8 // notes, files and the like that show at once
const FINDS = 6 // things that went wrong in one job that show at once

export function runPane(page) {
  const { desk } = page
  const { run, newest, entry } = desk.shownRun()
  if (!run) {
    const name = headRow(page, html`<b>${newest ? `${nameOf(newest)}, attempt ${desk.shown.attempt}` : `Run ${desk.shown.id}`}</b>`)
    if (entry.trouble?.kind === 'gone') return html`${name}${missing(page, 'There is no such run here', 'It was deleted, or its number is not quite right.', () => desk.tryAgain(entry))}`
    return html`${name}<div class="alone">${part(page, entry, () => nothing, { title: 'The run could not be read' })}</div>`
  }
  const jobs = desk.jobs(run)
  return html`${headRow(page, html`<button type="button" class="words" data-tip="Show the workflow" @click=${() => page.open({ kind: 'flow', id: run.flow })}>${run.name}</button><span>#${run.n}</span>${attempts(page, run, newest)}`, keys(page, run, newest))}
    ${top(page, run)}
    <div class="tabs fd-no-scrollbar" role="tablist" aria-label="What of the run to show" @keydown=${(event) => page.alongTabs(event, TABS)}>${TABS.map(([id, title]) => html`<button type="button" role="tab" id=${`tab-${id}`} aria-selected=${desk.tab === id} tabindex=${desk.tab === id ? 0 : -1} @click=${() => page.tab(id)}>${title}</button>`)}</div>
    ${desk.tab === 'log' ? logTab(page, run, jobs) : desk.tab === 'file' ? html`<div class="alone" id="reading" tabindex="0" role="tabpanel" aria-labelledby="tab-file">${fileView(page, { path: run.path, ref: run.sha, says: html`as it was at ${commit(run.sha)}` })}</div>` : summary(page, run, newest, jobs)}`
}

function attempts(page, run, newest) {
  if (newest.attempt < 2) return nothing
  const all = Array.from({ length: newest.attempt }, (_, i) => newest.attempt - i)
  return html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" aria-haspopup="menu" @click=${(event) => page.menu(event.currentTarget, all.map((n) => ({ title: `Attempt ${n}`, checked: n === run.attempt, run: () => page.attempt(run, n) })))}>attempt ${run.attempt} of ${newest.attempt}${icon('chevron-down', 13)}</button>`
}

function keys(page, run, newest) {
  const { desk } = page
  const followed = !!desk.followed[run.id]
  return html`${newest.state.live
    ? html`${tool(followed ? 'bell-off' : 'bell', followed ? 'Do not tell me when it ends' : 'Tell me when it ends', () => page.follow(newest), { on: followed, size: 14 })}${desk.may ? key('Cancel', () => page.act('cancel', { run: run.id }, `${nameOf(run)} is being cancelled`), { icon: 'circle-x' }) : nothing}`
    : newest.held || !desk.may ? nothing : key('Run again', (event) => page.againMenu(event.currentTarget, newest), { icon: 'rotate-ccw', menu: true })}
    ${tool('external-link', 'Open it on GitHub', () => page.visit(run.url), { keys: 'O', size: 14 })}
    ${tool('ellipsis', 'More', (event) => page.runMenu(event.currentTarget, newest), { menu: true })}`
}

function top(page, run) {
  const { desk } = page
  const going = run.state.lamp === 'amber'
  const ms = going ? usual(desk.ofFlow(run.flow)) : null
  const parted = share(run, ms)
  const left = ms ? ms - (Date.now() - run.from) : null
  const span = run.to ? took(spanOf(run)) : ''
  return html`<div class="top">
    <h1>${run.title}</h1>
    <div class="top-line">
      ${pill(run.state)}
      ${run.branch ? html`<button type="button" class="branch" data-plain=${queueOf(run.branch) ? '' : nothing} data-tip="Show the branch" @click=${() => page.open({ kind: 'branch', name: branchOf(run) })}>${whereOf(run)}</button>` : nothing}
      <button type="button" class="sha" data-tip="Copy its number" @click=${() => page.copy(run.sha)}>${short(run.sha)}</button>
      <span><b>${run.who}</b>, ${when(run.made)}${run.attempt > 1 ? html`, tried again ${when(run.from)}` : nothing}</span>
      ${span ? html`<span title=${`${exactly(run.from)} to ${exactly(run.to)}`}>took ${span}</span>` : nothing}
      ${parted === null ? (going ? html`<span>for ${about(spanOf(run))}</span>` : nothing) : html`${fill(parted, `${Math.round(parted * 100)}% of its usual time`)}<span>${left > 10_000 ? `about ${about(left)} left` : `longer than the usual ${about(ms)}`}</span>`}
    </div>
  </div>`
}

// ---- the summary

function summary(page, run, newest, jobs) {
  const all = jobs.value ?? []
  const bad = all.filter(({ state }) => state.bad)
  const refused = bad.length > 0 && bad.every((job) => neverBegan(job) && page.desk.why(job).value?.refused)
  return html`<div class="reading" id="reading" tabindex="0" role="tabpanel" aria-labelledby="tab-sum">
    <div class="column">
      ${run.attempt < newest.attempt ? html`<p class="notice">${bare(newest.state)}<span>This is attempt ${run.attempt}. Attempt ${newest.attempt} ${newest.state.live ? 'is' : 'has'} ${newest.state.word}.</span>${key('Show it', () => page.attempt(run, newest.attempt))}</p>` : nothing}
      ${gates(page, run)}
      ${idle(run, all)}
      ${run.state.bad || bad.length ? failures(page, run, bad, jobs) : nothing}
      ${refused ? nothing : history(page, run)}
      ${jobs.value && !all.length && !run.state.live ? nothing : html`<section class="part"><h2>Jobs${counted(all.length)}</h2>${part(page, jobs, (own) => (own.length ? timeLine(page, run, own, { usual: page.usualJobs(run) }) : html`<p class="quiet">It has no jobs yet.</p>`), { title: 'Its jobs could not be read' })}</section>`}
      ${notes(page, run, newest, all)}
      ${artifacts(page, run)}
    </div>
    ${facts(page, run, all)}
  </div>`
}

// ---- what holds it

// gates are the environments that hold it until somebody says yes, and the run of a newcomer that waits to begin.
function gates(page, run) {
  const { desk } = page
  if (run.held) {
    const all = page.heldWith(run)
    return html`<section class="gate"><h2>${lamp(run.state)}It waits to be let in</h2><p>${run.by} is new to this repository. Look at what the change does first: its workflows run as soon as somebody says yes.</p>
      <footer>${desk.may ? key(all.length > 1 ? `Let all ${all.length} in` : 'Let it in', () => page.letIn(all), { icon: 'check', variant: 'primary' }) : nothing}${desk.may && all.length > 1 ? key('Only this one', () => page.letIn([run])) : nothing}${key('See the change', () => page.toChange(run), { icon: 'git-commit-horizontal' })}</footer></section>`
  }
  if (run.state.word !== 'waiting for approval') return nothing
  return part(page, desk.waits(run), (all) => {
    if (!all.length) return nothing
    const own = desk.readOnly ? [] : all.filter((gate) => gate.may)
    const sayNo = (some) => () => page.answer(run, some, false)
    const sayYes = (some) => () => page.answer(run, some, true)
    if (all.length === 1) {
      return html`<section class="gate"><h2>${lamp(run.state)}It waits before it goes to ${all[0].name}</h2><p>${gateSays(desk, all[0])}</p>
        ${own.length ? html`<footer>${key('Approve', sayYes(own), { icon: 'check', variant: 'primary' })}${key('Refuse', sayNo(own), { icon: 'x' })}</footer>` : nothing}</section>`
    }
    return html`<section class="gate"><h2>${lamp(run.state)}It waits for ${plural(all.length, 'environment')}</h2>
      <ul class="gate-rows">${all.map((gate) => html`<li><b>${gate.name}</b><span>${gateSays(desk, gate)}</span>${own.includes(gate) ? html`${key('Approve', sayYes([gate]), { variant: 'ghost' })}${key('Refuse', sayNo([gate]), { variant: 'ghost' })}` : nothing}</li>`)}</ul>
      ${own.length > 1 ? html`<footer>${key(own.length === 2 ? 'Approve both' : `Approve all ${own.length}`, sayYes(own), { icon: 'check', variant: 'primary' })}</footer>` : nothing}</section>`
  }, { title: 'What it waits for could not be read', lines: [60, 44] })
}

const gateSays = (desk, { who, until }) => [until && until > Date.now() && `It goes on ${on(until)}, ${exactly(until).slice(-5)}, on its own once that time is past.`, who.length && `${upper(listed(who.map((one) => (one === desk.me ? 'you' : one))))} may say yes.`].filter(Boolean).join(' ')

// idle says which jobs no machine took for a while, and what they ask for: as a rule none of that name is there.
function idle(run, all) {
  const late = run.state.live ? all.filter(({ state, made }) => state.word === 'waiting for a machine' && made && Date.now() - made > LONG) : []
  if (!late.length) return nothing
  const asked = [...new Set(late.map(({ machine }) => machine).filter(Boolean))]
  return html`<p class="notice">${bare(late[0].state)}<span>No machine took <b>${fewOf(late.map(({ name }) => name))}</b> for ${about(Date.now() - Math.min(...late.map(({ made }) => made)))}.${asked.length ? html` ${late.length > 1 ? 'They ask' : 'It asks'} for ${asked.length > 1 ? 'some' : 'one'} called ${asked.slice(0, 3).map((name, i) => html`${i ? ', ' : ''}<b class="mono">${name}</b>`)}.` : nothing}</span></p>`
}

// ---- why it failed

function failures(page, run, bad, jobs) {
  if (!jobs.value) return jobs.trouble ? nothing : html`<section class="whys">${wait([48, 72, 60], 'Reading why it failed')}</section>`
  if (!bad.length) return run.state.word === 'could not start' ? unstarted(page, run) : nothing
  const { groups, reading, rest } = page.reasons(run, bad)
  return html`<section class="whys" aria-label="Why it failed">${groups.map((group, i) => reason(page, run, group, { first: i === 0 }))}
    ${reading.length ? html`<div class="why">${groups.length ? html`<p>Reading the log of ${fewOf(reading.map(({ name }) => name))}</p>` : nothing}${wait(groups.length ? [70, 48] : [48, 88, 70, 80], 'Reading why it failed')}</div>` : nothing}
    ${rest.length ? html`<p class="notice"><span>${plural(rest.length, 'more job')} failed: ${fewOf(rest.map(({ name }) => name))}.</span>${key('Read why', () => page.flag(`whys ${run.id}`, true))}</p>` : nothing}
  </section>`
}

// unstarted is a run that GitHub could not begin: there is a mistake in its workflow file, which often can be named.
function unstarted(page, run) {
  const { desk } = page
  const entry = desk.file(run.path, run.sha)
  const faults = entry.value?.faults ?? []
  if (entry.busy && !entry.value) return html`<section class="whys">${wait([48, 72, 60], 'Reading its file')}</section>`
  return html`<section class="whys" aria-label="Why it failed"><article class="why">
    <h3>${lamp(run.state)}GitHub could not begin it</h3>
    <p>${faults.length ? html`${faults.length > 1 ? plural(faults.length, 'mistake') : 'There is a mistake'} in <span class="mono">${run.path}</span>` : 'As a rule there is a mistake in the workflow file then. GitHub names it on its own page of the run.'}</p>
    ${faults.length ? faultRows(page, faults, (line) => page.toFault(line)) : nothing}
    <footer>
      ${desk.readOnly ? nothing : key('Mend it in a run', () => page.mendFile(run), { icon: 'rocket', variant: 'primary', keys: 'M' })}
      ${key('Ask why', () => page.askFile(run), { icon: 'bot', keys: 'A' })}
      ${key('Read the file', () => page.toFault(faults[0]?.line), { icon: 'file-code' })}
      ${faults.length ? nothing : key('Open it on GitHub', () => page.visit(run.url), { icon: 'external-link' })}
    </footer>
  </article></section>`
}

// reason is one cause and the jobs that failed of it. The first has the keys that count.
function reason(page, run, { jobs, title, why, log, trouble: wrong, entry }, { first }) {
  const { desk } = page
  const [job] = jobs
  const broke = brokeAt(job)
  const cause = jobs.map(({ id }) => desk.causes[id]).find(Boolean)
  const id = `reason-${job.id}`
  const finds = why?.finds ?? []
  const all = page.on(`finds ${job.id}`) || finds.length <= FINDS + 1
  const at = Math.min(page.found.get(job.id) ?? 0, Math.max(0, finds.length - 1))
  const find = finds[at]
  const several = finds.length > 1
  const go = (place) => page.toCode(run, place)
  const names = fewOf(jobs.map(({ name }) => name))
  const where = why?.step || broke ? html`${names} in <b>${why?.step ? stepIn(jobs, why) : broke.name}</b>` : title ? names : nothing
  if (why?.unbegun) return unbegun(page, run, { jobs, title, why, id, first, where })
  return html`<article class="why" aria-labelledby=${id}>
    <h3 id=${id}>${lamp(job.state)}${title ?? (broke ? `${broke.name} ${broke.state.word}` : `${job.name} ${job.state.word}`)}</h3>
    <p>${where}</p>
    ${why
      ? why.none
        ? html`<p class="says">The log has nothing of ${why.step ? `the step ${stepIn(jobs, why)}` : 'a step that failed'}.</p>`
        : html`${several ? html`<ol class="finds">${(all ? finds : finds.slice(0, FINDS)).map((one, i) => html`<li><button type="button" class="find-row" aria-pressed=${i === at} @click=${() => page.showFind(job, i)}><b>${one.title}</b>${one.says ? html`<span>${one.says}</span>` : nothing}</button>${place(go, one)}</li>`)}</ol>
            ${all ? (why.n > finds.length ? html`<p class="fd-caption">and ${(why.n - finds.length).toLocaleString('en')} more, in the log</p>` : nothing) : key(`Show the other ${(finds.length - FINDS).toLocaleString('en')}`, (event) => page.unfold(event, `finds ${job.id}`), { variant: 'ghost' })}` : nothing}
          ${several ? glass(log.lines, find.at, find.to, { go }) : glass(log.lines, why.from, why.to, { go })}
          ${why.again || (!several && placesOf(why).length) ? html`<p class="places">${several ? nothing : place(go, finds[0])}<span>${AGAIN[why.again] ?? ''}</span></p>` : nothing}`
      : wrong.kind === 'gone'
        ? html`<p class="says">GitHub no longer has its log. It keeps them for ${GOOD_FOR} days as a rule.</p>`
        : html`<p class="says" role="alert">${wrong.whole && desk.trouble ? 'Its log was not read yet. It shows once gh can read GitHub again.' : html`Its log could not be read: ${wrong.whole ? wrong.message : wrong.detail} ${key('Try again', () => desk.tryAgain(entry), { icon: 'refresh-cw', variant: 'ghost' })}`}</p>`}
    ${cause ? found(page, job, cause) : nothing}
    <footer>
      ${desk.readOnly ? nothing : key('Mend it in a run', () => page.mend(run, jobs), { icon: 'rocket', variant: first ? 'primary' : undefined, keys: first ? 'M' : undefined })}
      ${key('Ask why', () => page.askWhy(run, job, jobs), { icon: 'bot', keys: first ? 'A' : undefined })}
      ${wrong?.kind === 'gone' ? nothing : key('Show in the log', () => page.toLog(run, job, { step: why?.step?.number, line: find ? find.at + 1 : why?.from + 1 || undefined }), { icon: 'text-search' })}
      ${first ? elsewhere(page, run) : nothing}
    </footer>
  </article>`
}

// unbegun is a job that no machine took: somebody refused to let it in, or GitHub could not begin it.
const unbegun = (page, run, { jobs, title, why, id, first, where }) => html`<article class="why" aria-labelledby=${id}>
  <h3 id=${id}>${lamp(jobs[0].state)}${title}</h3>
  ${where === nothing ? nothing : html`<p>${where}</p>`}
  ${why.says ? html`<blockquote class="says">${why.says}</blockquote>` : html`<p class="says">${why.refused ? 'They gave no reason.' : 'No machine took it, and GitHub says no more.'}</p>`}
  ${why.refused ? nothing : html`<footer>${key('Ask why', () => page.askWhy(run, jobs[0], jobs), { icon: 'bot', keys: first ? 'A' : undefined })}${key('Open it on GitHub', () => page.visit(run.url), { icon: 'external-link' })}</footer>`}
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
  if (!run.state.bad) return run.attempt > 1 && passed(run) ? html`<section class="part"><h2>Before that</h2><ul class="since"><li>${lamp({ lamp: 'red', word: 'failed' })}<span>It failed at first, and passed on attempt ${run.attempt} with the same code.</span>${key('Show attempt 1', () => page.attempt(run, 1), { variant: 'ghost' })}</li></ul></section>` : nothing
  const { same, green, first, n, whole, later, base, entry } = desk.story(run)
  const link = (one, words = html`${when(one.made)}`) => html`<button type="button" class="words" @click=${() => page.open({ kind: 'run', id: one.id })}>${words}</button>`
  const between = green && !run.fork ? desk.between(green.sha, run.sha) : null
  const rows = [
    later && html`<li>${lamp(later.state)}<span>It passes again since ${link(later)}: ${later.title}</span></li>`,
    same && html`<li>${lamp(same.state)}<span>The same commit passed ${link(same)}. So it comes and goes, or something outside the code changed.</span></li>`,
    green && green.sha !== run.sha && html`<li>${lamp(green.state)}<span>It last passed here ${link(green)}, at ${commit(green.sha)} ${green.said || green.title}</span></li>`,
    n > 1 && html`<li>${lamp(run.state)}<span>${whole ? html`It failed ${n.toLocaleString('en')} times in a row, the first time ${link(first)}.` : html`It failed all of the last ${n.toLocaleString('en')} times, since ${link(first)} at least.`}</span></li>`,
    !green && !same && whole && run.branch && html`<li>${bare(null)}<span>${n > 1 ? `It never passed on ${whereOf(run)}.` : `It ran on ${whereOf(run)} for the first time.`}</span></li>`,
    base && html`<li>${lamp(base.state)}<span>On ${desk.repo.base} it ${passed(base) ? 'passes' : 'fails too'}, ${link(base)}.</span></li>`,
  ].filter(Boolean)
  const reading = entry?.busy && !entry.value
  if (!rows.length && !reading) return nothing
  return html`<section class="part"><h2>Since when</h2><ul class="since">${rows}</ul>${reading ? wait([52], 'Reading the runs before it') : nothing}${between?.value?.commits.length ? commits(page, run, between.value) : nothing}</section>`
}

// commits are what came after the last time it passed.
function commits(page, run, { n, commits: all, files }) {
  const id = `commits ${run.id}`
  const shown = page.flags.has(id) ? page.on(id) : all.length <= 5
  return html`<details class="between" ?open=${shown} @toggle=${({ currentTarget }) => currentTarget.open !== shown && page.flag(id, currentTarget.open)}>
    <summary>${icon(shown ? 'chevron-down' : 'chevron-right', 14)}<b>${plural(n, 'commit')} since then</b><span>${plural(files.length, 'file')} changed</span></summary>
    <ul>${all.slice(0, 20).map((one) => html`<li>${commit(one.sha)}<button type="button" class="words" @click=${() => page.visit(`${page.desk.repo.url}/commit/${one.sha}`)}>${one.title}</button><span class="fd-spacer"></span><span class="row-by">${one.by}, ${when(one.at)}</span></li>`)}${n > 20 ? html`<li><span class="fd-caption">and ${(n - 20).toLocaleString('en')} more</span></li>` : nothing}</ul>
  </details>`
}

// ---- what it noted and left behind

const NOTED = { red: 'error', 'hollow-amber': 'warning', off: 'note' }

// notes are what its jobs noted on lines of the code. GitHub gives all of the newest attempt in one answer; for one
// before, each job is asked, so that waits until somebody wants it.
function notes(page, run, newest, all) {
  if (!all.length || run.state.live) return nothing
  const id = `notes ${run.id} ${run.attempt}`
  if (run.attempt < newest.attempt && !page.flags.has(id)) return html`<p class="ends">${key('Look for notes of its jobs', () => page.flag(id, false), { variant: 'ghost', icon: 'list' })}</p>`
  const entry = page.desk.notes(run, all)
  const { value } = entry
  if (!value && !entry.trouble) return page.flags.has(id) ? html`<section class="part"><h2>Notes</h2>${wait([70, 54])}</section>` : nothing
  if (value && !value.length) return page.flags.has(id) ? html`<p class="quiet">None of its jobs noted anything.</p>` : nothing
  const shown = value && (page.on(id) || value.length <= FEW + 1 ? value : value.slice(0, FEW))
  return html`<section class="part"><h2>Notes${counted(value?.length)}</h2>${part(page, entry, () => html`<ul class="notes">${shown.map(({ jobs, path, line, title, text, lamp: state }) => html`<li>${lamp({ lamp: state }, NOTED[state])}<div><p>${title ? html`<b>${title}</b> ` : nothing}${text.slice(0, 600)}</p><p class="fd-caption">${fewOf(jobs.map(({ name }) => name))}</p></div>${path ? place((at) => page.toCode(run, at), { path, line }) : nothing}</li>`)}</ul>
    ${shown.length < value.length ? key(`Show all ${value.length.toLocaleString('en')}`, (event) => page.unfold(event, id), { variant: 'ghost' }) : nothing}`, { title: 'Its notes could not be read' })}</section>`
}

function artifacts(page, run) {
  if (run.held || (run.state.live && run.state.lamp !== 'amber')) return nothing
  const { value } = page.desk.artifacts(run)
  if (!value?.length) return nothing
  const id = `files ${run.id}`
  const shown = page.on(id) || value.length <= FEW + 1 ? value : value.slice(0, FEW)
  return html`<section class="part"><h2>What it left behind${counted(value.length)}${value.length > 1 ? html`<span class="fd-caption">${inBytes(value.reduce((sum, { size }) => sum + size, 0))}</span>` : nothing}</h2>
    <ul class="files">${shown.map(({ name, size, gone, until, url }) => html`<li ?data-gone=${gone}>${icon('package', 15)}<b title=${name}>${name}</b><span class="size">${inBytes(size)}</span><span class="until">${gone ? 'gone by now' : until ? `until ${on(until)}` : ''}</span>${gone ? html`<span class="no-tool"></span>` : tool('download', `Fetch ${name} in the browser`, () => page.visit(url), { size: 14 })}</li>`)}</ul>
    ${shown.length < value.length ? key(`Show all ${value.length.toLocaleString('en')}`, (event) => page.unfold(event, id), { variant: 'ghost' }) : nothing}</section>`
}

// ---- beside it

const MACHINES = 4 // that are named

function facts(page, run, jobs) {
  const { desk } = page
  const own = page.ownRun(run.branch)
  const ms = usual(desk.ofFlow(run.flow))
  const machines = [...new Set(jobs.map(({ machine }) => machine).filter(Boolean))]
  const pull = desk.branch(branchOf(run))?.head?.pull
  const pulls = [...new Set([...run.pulls, pull?.number].filter(Boolean))]
  const began = Math.min(...jobs.filter(({ from, kept }) => from && !kept).map(({ from }) => from))
  const waited = run.from && Number.isFinite(began) ? began - run.from : 0
  const fact = (name, words, title) => html`<div class="fact">${icon(name, 14)}<span title=${title ?? nothing}>${words}</span></div>`
  const span = run.held ? '' : run.to ? took(spanOf(run)) : run.from ? `for ${about(spanOf(run))}` : ''
  return html`<aside class="facts">
    <section><h3>The commit</h3><div><p class="fact-text">${run.said || run.title}</p><button type="button" class="fact" @click=${() => page.visit(`${desk.repo.url}/commit/${run.sha}`)}>${icon('git-commit-horizontal', 14)}<span class="mono">${short(run.sha)}</span>${icon('external-link', 12)}</button></div></section>
    <section><h3>Began with</h3><div>${fact(run.event === 'schedule' ? 'clock' : run.event === 'workflow_dispatch' ? 'play' : 'zap', EVENTS[run.event] ?? run.event)}${run.event === 'schedule' || !run.by ? nothing : fact('user', run.by)}${run.again ? fact('rotate-ccw', `again by ${run.again}`) : nothing}</div></section>
    ${span || ms ? html`<section><h3>Time</h3><div>${span ? fact('clock', span, exactly(run.from)) : nothing}${ms ? fact('history', `as a rule ${about(ms)}`) : nothing}${waited > 20_000 ? fact('hourglass', `waited ${lasted(waited)} for a machine`) : nothing}</div></section>` : nothing}
    ${pulls.length ? html`<section><h3>${pulls.length > 1 ? 'Pull requests' : 'Pull request'}</h3><div>${pulls.slice(0, 3).map((n) => html`<button type="button" class="fact" title=${pull?.number === n ? pull.title : nothing} @click=${() => page.inGitHub(n)}>${icon('git-pull-request', 14)}<span>#${n}${pull?.number === n ? ` ${pull.title}` : ''}</span></button>`)}${pulls.length > 3 ? html`<p class="fd-caption">and ${pulls.length - 3} more</p>` : nothing}</div></section>` : nothing}
    ${own ? html`<section><h3>forge’s run</h3><div><button type="button" class="fact" @click=${() => page.showRun(own)}>${icon('rocket', 14)}<span>${titleOf(own)}</span></button></div></section>` : nothing}
    ${machines.length ? html`<section><h3>${machines.length > 1 ? 'Machines' : 'Machine'}</h3><div>${machines.slice(0, machines.length > MACHINES + 1 ? MACHINES : undefined).map((name) => fact('server', name, name))}${machines.length > MACHINES + 1 ? html`<p class="fd-caption">and ${machines.length - MACHINES} more</p>` : nothing}</div></section>` : nothing}
  </aside>`
}
