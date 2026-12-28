// checks.js: the checks of a pull request, those that failed first, each with what it wrote and what to do about it.
import { html, nothing } from '../~kit/html.js'
import { silent } from '../hub/next.js'
import { lasted, on, plural, short, whole } from '../hub/words.js'
import { icon, key, tool, unread, wait, when, who } from './bits.js'

const RANK = { red: 0, amber: 1, 'hollow-amber': 2, green: 3, off: 4 }
const SHOWN = 40 // lines of a log
const OPEN = 3 // logs that show without being asked for
const POINTS = /^[\s\d|]*[\^~]+\s*$/ // a line that points at a place in the one above it
// Checks of one kind that a workflow shows; of more the others are one line.
const FEW = { red: 12, amber: 6, 'hollow-amber': 6, green: 6, off: 3 }
const MORE = { red: 'that failed', amber: 'on their way', 'hollow-amber': 'that have not reported', green: 'that passed', off: 'that were left out' }
// The kinds beside each other in the line above them, and what it says where all of them are of one.
const KINDS = [
  ['red', 'failed', (n) => `${whole(n, 'check')} failed`],
  ['amber', 'running', (n) => `${whole(n, 'check')} still ${n === 1 ? 'runs' : 'run'}`],
  ['green', 'passed', (n) => `${whole(n, 'check')} passed`],
  ['off', 'left out', (n) => `${whole(n, 'check')} ${n === 1 ? 'was' : 'were'} left out`],
  ['hollow-amber', 'not reported yet', (n) => (n === 1 ? 'The check has not reported yet' : n === 2 ? 'Neither check has reported yet' : `None of the ${n} checks has reported yet`)],
]

export function checksPane(page, pull) {
  const { checks, lacks } = pull
  if (lacks.checks) return unread(page, lacks.checks, { title: 'The checks could not be read', again: () => page.desk.load(pull, { again: true }) })
  if (!checks) return wait([50, 70, 62], 'Reading the checks')
  const quiet = silent(pull)
  if (!checks.length && !quiet.length) return html`<fd-empty heading="No checks ran on it" description="Checks come from the repository’s workflows, or from services that watch it."></fd-empty>`
  const all = [...checks, ...quiet.map((name) => ({ name, group: 'Not reported yet', lamp: 'hollow-amber', word: `${pull.base} waits for it`, needed: true }))].sort((a, b) => RANK[a.lamp] - RANK[b.lamp] || !!b.needed - !!a.needed)
  const groups = Map.groupBy(all, ({ group }) => group)
  const kinds = KINDS.map(([lamp, word, every]) => ({ n: all.filter((check) => check.lamp === lamp).length, word, every })).filter(({ n }) => n)
  const seen = { first: firstOf(all), said: new Map() }
  return html`<div class="checks">
    <p class="sum" role="status">${kinds.length === 1 ? kinds[0].every(all.length) : html`${kinds.map(({ n, word }, i) => html`${i ? ', ' : ''}<b>${n}</b> ${word}`)} of ${plural(all.length, 'check')}`}</p>
    ${[...groups].map(([name, own]) => html`<section class="fd-section"><h3>${name}<span class="fd-spacer"></span>${own[0].run && page.others.ci ? tool('workflow', 'Open the run in CI', () => page.inCI(own[0]), { size: 14 }) : nothing}</h3>
      ${[...Map.groupBy(own, ({ lamp }) => lamp)].map(([lamp, kin]) => some(page, `every ${pull.number} ${name} ${lamp}`, kin, lamp, (check) => row(page, pull, check, seen)))}
    </section>`)}
  </div>`
}

// some are the first checks of a kind, and a line that shows the others.
function some(page, id, kin, lamp, draw) {
  if (kin.length <= FEW[lamp] + 2 || page.on(id)) return kin.map(draw)
  return html`${kin.slice(0, FEW[lamp]).map(draw)}<div class="check-row" data-rest><span class="fold"></span><button type="button" class="words more" @click=${(event) => page.unfold(event, id)}>and ${kin.length - FEW[lamp]} more ${MORE[lamp]}</button></div>`
}

// firstOf are the failed checks whose log shows by itself: one of each matrix first, for its jobs fail of one thing as a
// rule, and to read hundreds of logs would keep everything else waiting.
function firstOf(checks) {
  const failed = checks.filter(({ lamp, job }) => lamp === 'red' && job)
  const matrices = Map.groupBy(failed, ({ group, name }) => `${group} ${name.replace(/ \([^)]*\)$/, '')}`)
  return new Set([...new Set([...[...matrices.values()].map(([check]) => check), ...failed])].slice(0, OPEN))
}

function row(page, pull, check, seen) {
  const id = `log ${check.job}`
  const failed = check.lamp === 'red'
  const open = failed && check.job && (page.flags.has(id) ? page.on(id) : seen.first.has(check) || page.logs.has(check.job))
  const time = check.from && (check.to ? lasted(check.from, check.to) : check.lamp === 'amber' && `for ${lasted(check.from, new Date().toISOString())}`)
  return html`<div class="check" ?data-open=${open}>
    <div class="check-row">
      ${check.job && failed ? html`<button type="button" class="fold" aria-expanded=${open} aria-label=${open ? `Fold the log of ${check.name}` : `Show the log of ${check.name}`} @click=${() => page.flag(id, !open)}>${icon(open ? 'chevron-down' : 'chevron-right', 14)}</button>` : html`<span class="fold"></span>`}
      <fd-lamp state=${check.lamp} label=${check.word}></fd-lamp><b>${check.name}</b><span>${check.word}</span>${check.needed ? html`<fd-badge title="Nothing is merged before it has passed">required</fd-badge>` : nothing}<span class="fd-spacer"></span><span>${time || ''}</span>
      ${check.job && page.others.ci ? tool('workflow', 'Open the job in CI', () => page.inCI(check), { size: 14 }) : nothing}
      ${check.url ? tool('external-link', check.job ? 'Open it on GitHub' : 'Open it', () => page.visit(check.url), { size: 14 }) : nothing}
    </div>
    ${open ? logOf(page, pull, check, seen.said) : nothing}
  </div>`
}

// logOf is what a check wrote that failed. said has what those above it say, by its gist: what failed of the same says so.
function logOf(page, pull, check, said) {
  const log = page.logOf(check)
  if (log.trouble?.kind === 'gone') return html`<div class="log"><p class="fd-caption">GitHub no longer has its log. It keeps them for 90 days as a rule.</p></div>`
  if (log.trouble) return html`<div class="log">${unread(page, log.trouble, { title: 'The log could not be read', again: () => page.logOf(check, true) })}</div>`
  if (!log.lines) return html`<div class="log">${wait([70, 58, 80], 'Reading the log')}</div>`
  if (!log.lines.length) return html`<div class="log"><p class="fd-caption">It wrote nothing.</p></div>`
  const own = `own ${check.job}`
  if (said.has(log.gist) && !page.on(own)) return html`<div class="log"><p class="fd-caption">It failed of the same as <b>${said.get(log.gist)}</b>. <button type="button" class="words" @click=${() => page.flag(own, true)}>Show its log</button></p></div>`
  if (log.gist) said.set(log.gist, said.get(log.gist) ?? check.name)
  return html`<div class="log">
    ${log.step ? html`<p class="fd-caption">It failed in <b>${log.step}</b></p>` : nothing}
    <pre tabindex="0" aria-label=${`What ${check.name} wrote when it failed`}>${log.told.slice(0, SHOWN).map((line) => html`<span ?data-bad=${/^Error: |\b(error|failed|FAIL|✗|×)\b/i.test(line)} ?data-points=${POINTS.test(line)}>${line || ' '}</span>`)}</pre>
    <div class="keys">
      ${key('Ask why it failed', () => page.askWhy(pull, check, log), { icon: 'bot' })}
      ${page.desk.readOnly ? nothing : key('Start a run that mends it', () => page.mend(pull, check, log), { icon: 'rocket' })}
      ${key('Copy the log', () => page.copy(log.lines.join('\n')), { icon: 'copy', variant: 'ghost' })}
    </div>
  </div>`
}

// dayOf names the day of something by the person's own clock.
const midnight = (at) => new Date(at).setHours(0, 0, 0, 0)
function dayOf(iso) {
  const past = Math.round((midnight(Date.now()) - midnight(iso)) / (24 * 3600_000)) // a day can have 23 hours, or 25
  return ['Today', 'Yesterday'][past] ?? (past > 0 && past < 14 ? `${past} days ago, ${on(iso)}` : on(iso))
}

export function commitsPane(page, pull) {
  const days = Map.groupBy([...pull.commits].reverse(), ({ at }) => dayOf(at))
  const before = pull.sum - pull.commits.length
  return html`<div class="commits">${before > 0 ? html`<p class="fd-caption">These are the last ${pull.commits.length} of ${pull.sum}. ${key('See all on GitHub', () => page.visit(`${pull.url}/commits`), { variant: 'ghost' })}</p>` : nothing}${[...days].map(([day, own]) => html`<section><h3>${day}</h3>${own.map((one) => html`<div class="commit">
    ${who(one.who)}
    <div><button type="button" class="words" title="See what it changes" @click=${() => page.commit(one.sha)}>${one.title}</button>${one.text ? html`<pre>${one.text}</pre>` : nothing}<span class="fd-caption">${one.who} · ${when(one.at)}</span></div>
    <button type="button" class="sha" title="Copy its number" @click=${() => page.copy(one.sha)}>${short(one.sha)}</button>
    ${tool('external-link', 'Open it on GitHub', () => page.visit(`${page.desk.repo.url}/commit/${one.sha}`), { size: 14 })}
  </div>`)}</section>`)}</div>`
}
