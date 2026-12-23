// checks.js: the checks of a pull request, those that failed first, each with the end of its log and what to do
// about it.
import { html, nothing } from '../~kit/html.js'
import { toldIn } from '../hub/read.js'
import { ago, lasted, on, plural, short } from '../hub/words.js'
import { icon, key, tool, trouble, wait, when, who } from './bits.js'

const RANK = { red: 0, amber: 1, green: 2, off: 3 }
const SHOWN = 40 // lines of a log

export function checksPane(page, pull) {
  const { checks, lacks } = pull
  if (lacks.checks) return trouble(lacks.checks, { title: 'The checks could not be read', again: () => page.desk.load(pull, { again: true }) })
  if (!checks) return wait([50, 70, 62], 'Reading the checks')
  if (!checks.length) return html`<fd-empty heading="No checks ran on it" description="Checks come from the repository’s workflows, or from services that watch it."></fd-empty>`
  const groups = new Map()
  for (const check of [...checks].sort((a, b) => RANK[a.lamp] - RANK[b.lamp])) groups.set(check.group, [...(groups.get(check.group) ?? []), check])
  const n = (lamp) => checks.filter((check) => check.lamp === lamp).length
  const parts = [[n('red'), 'failed'], [n('amber'), n('amber') === 1 ? 'runs' : 'run'], [n('green'), 'passed'], [n('off'), 'left out']].filter(([count]) => count)
  return html`<div class="checks">
    <p class="sum" role="status">${parts.map(([count, word], i) => html`${i ? ', ' : ''}<b>${count}</b> ${word}`)} of ${plural(checks.length, 'check')}</p>
    ${[...groups].map(([name, own]) => html`<section class="fd-section"><h3>${name}<span class="fd-spacer"></span>${own[0].run && page.others.ci ? tool('workflow', 'Open the run in CI', () => page.inCI(own[0]), { size: 14 }) : nothing}</h3>${own.map((check) => row(page, pull, check))}</section>`)}
  </div>`
}

function row(page, pull, check) {
  const id = `log ${check.job}`
  const failed = check.lamp === 'red'
  const open = check.job && (page.flags.has(id) ? page.flags.get(id) : failed)
  const time = check.from && (check.to ? lasted(check.from, check.to) : check.lamp === 'amber' && `for ${lasted(check.from, new Date().toISOString())}`)
  return html`<div class="check" ?data-open=${open && failed}>
    <div class="check-row">
      ${check.job && failed ? html`<button type="button" class="fold" aria-expanded=${open} aria-label=${open ? `Fold the log of ${check.name}` : `Show the log of ${check.name}`} @click=${() => page.flag(id, !open)}>${icon(open ? 'chevron-down' : 'chevron-right', 14)}</button>` : html`<span class="fold"></span>`}
      <fd-lamp state=${check.lamp} label=${check.word}></fd-lamp><b>${check.name}</b><span>${check.word}</span>${check.needed ? html`<fd-badge title="Nothing is merged before it has passed">required</fd-badge>` : nothing}<span class="fd-spacer"></span><span>${time || ''}</span>
      ${check.job && page.others.ci ? tool('workflow', 'Open the job in CI', () => page.inCI(check), { size: 14 }) : nothing}
      ${check.url ? tool('external-link', check.job ? 'Open it on GitHub' : 'Open it', () => page.visit(check.url), { size: 14 }) : nothing}
    </div>
    ${open && failed ? logOf(page, pull, check) : nothing}
  </div>`
}

function logOf(page, pull, check) {
  const log = page.logOf(check)
  if (log.trouble) return trouble(log.trouble, { title: 'The log could not be read', again: () => page.logOf(check, true) })
  if (!log.lines) return wait([70, 58, 80], 'Reading the log')
  return html`<div class="log">
    ${log.step ? html`<p class="fd-caption">It failed in <b>${log.step}</b></p>` : nothing}
    <pre tabindex="0" aria-label=${`What ${check.name} wrote when it failed`}>${toldIn(log.lines, SHOWN).map((line) => html`<span ?data-bad=${/^Error: |\b(error|failed|FAIL|✗|×)\b/i.test(line)}>${line || ' '}</span>`)}</pre>
    <div class="keys">
      ${key('Ask why it failed', () => page.askWhy(pull, check, log), { icon: 'bot' })}
      ${key('Start a run that mends it', () => page.mend(pull, check, log), { icon: 'rocket', disabled: page.desk.readOnly })}
      ${key('Copy the log', () => page.copy(log.lines.join('\n')), { icon: 'copy', variant: 'ghost' })}
    </div>
  </div>`
}

const dayOf = (iso) => (Date.now() - Date.parse(iso) < 24 * 3600_000 ? 'In the last day' : /days ago$/.test(ago(iso)) ? `${ago(iso)}, ${on(iso)}` : on(iso))

export function commitsPane(page, pull) {
  const days = new Map()
  for (const one of [...pull.commits].reverse()) days.set(one.at?.slice(0, 10), [...(days.get(one.at?.slice(0, 10)) ?? []), one])
  const before = pull.sum - pull.commits.length
  return html`<div class="commits">${before > 0 ? html`<p class="fd-caption">These are the last ${pull.commits.length} of ${pull.sum}. ${key('See all on GitHub', () => page.visit(`${pull.url}/commits`), { variant: 'ghost' })}</p>` : nothing}${[...days.values()].map((own) => html`<section><h3>${dayOf(own[0].at)}</h3>${own.map((one) => html`<div class="commit">
    ${who(one.who)}
    <div><button type="button" class="words" title="See what it changes" @click=${() => page.commit(one.sha)}>${one.title}</button>${one.text ? html`<pre>${one.text}</pre>` : nothing}<span class="fd-caption">${one.who} · ${when(one.at)}</span></div>
    <button type="button" class="sha" title="Copy its number" @click=${() => page.copy(one.sha)}>${short(one.sha)}</button>
    ${tool('external-link', 'Open it on GitHub', () => page.visit(`${page.desk.repo.url}/commit/${one.sha}`), { size: 14 })}
  </div>`)}</section>`)}</div>`
}
