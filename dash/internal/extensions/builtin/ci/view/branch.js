// branch.js: one branch: the checks of its newest commit with what is wrong with them, and how the commits before it
// went.
import { html, nothing } from '../~kit/html.js'
import { calledOf, commitsOf, share, usual } from '../hub/past.js'
import { queueOf, spanOf } from '../hub/shapes.js'
import { titleOf } from '../hub/ties.js'
import { about, plural, short, took } from '../hub/words.js'
import { commit as commitNo, fill, headRow, icon, key, lamp, pill, tool, unread, wait, when } from './bits.js'

export function branchPane(page, name) {
  const { desk } = page
  const branch = desk.branch(name)
  // GitHub picks runs out by the name of their branch alone, whoever's it is: of a fork's it cannot say how many there are.
  const [fork, there] = name.includes(':') ? name.split(':') : [null, name]
  const past = desk.past('branch', there)
  const queue = queueOf(name)
  const pull = branch?.head?.pull ?? (queue && { number: queue.pull, title: 'Show the pull request' })
  const own = page.ownRun(name)
  const [first, ...rest] = commitsOf(branch?.runs ?? [])
  const by = (branch?.head?.sha === first?.sha && branch?.head?.by) || first?.by
  const title = queue ? `Pull request #${queue.pull} in the merge queue` : pull?.title || branch?.head?.title || first?.title || name
  // GitHub has a newer commit that nothing ran on, or not yet.
  const ahead = branch?.head?.sha && first && branch.head.sha !== first.sha && !branch.main ? branch.head : null
  return html`${headRow(page, html`${icon('git-branch', 14)}<b class=${queue ? '' : 'mono'} title=${name}>${calledOf(name)}</b>`, html`
      ${pull && page.github ? key(`#${pull.number}`, () => page.inGitHub(pull.number), { icon: 'git-pull-request', tip: pull.title }) : nothing}
      ${tool('external-link', 'Open it on GitHub', () => page.visit(`${desk.repo.url}/actions?query=${encodeURIComponent(`branch:${name}`)}`), { size: 14 })}
      ${tool('ellipsis', 'More', (event) => page.branchMenu(event.currentTarget, name), { menu: true })}`)}
    <div class="top">
      <h1>${title}</h1>
      <div class="top-line">
        ${branch?.state ? pill(branch.state) : nothing}
        ${first?.title === title ? html`<button type="button" class="sha" data-tip="Copy its number" @click=${() => page.copy(first.sha)}>${short(first.sha)}</button><span>${by ? html`<b>${by}</b>, ` : nothing}${when(first.at)}</span>` : nothing}
        ${branch?.main ? html`<span>the main branch</span>` : nothing}${branch?.here ? html`<span class="here">${icon('map-pin', 13)}your project is on it</span>` : nothing}
        ${queue ? html`<span>tried on top of <span class="mono">${queue.base}</span> before it is merged</span>` : branch?.gone && desk.heads.knows(name) ? html`<span>GitHub has no branch of this name now</span>` : nothing}
        ${page.began === name ? html`<span>the branch this run began on</span>` : nothing}
        ${own ? html`<span>the work of forge’s run <button type="button" class="words" @click=${() => page.showRun(own)}>${titleOf(own)}</button></span>` : nothing}
      </div>
    </div>
    <div class="alone" id="reading" tabindex="0" role="region" aria-label="Its runs">
      ${ahead ? html`<p class="notice">${icon('git-commit-horizontal', 15)}<span>Nothing ran yet on its newest commit, ${commitNo(ahead.sha)} ${ahead.title}.</span></p>` : nothing}
      ${first ? (first.title === title ? html`<section class="commit" data-open aria-label="Its newest commit">${runsOf(page, first)}</section>` : commitBlock(page, first, { open: true })) : past.busy ? wait([60, 80, 44]) : past.trouble ? unread(page, past.trouble, { title: 'Its runs could not be read', again: () => desk.tryAgain(past) }) : html`<fd-empty heading="Nothing ran on this branch" description="Workflows run on it once their triggers fit: a push, a pull request, or a start by hand."></fd-empty>`}
      ${rest.length ? html`<h2>Before that</h2><div class="commits">${rest.map((one) => commitBlock(page, one))}</div>` : nothing}
      ${first || past.value ? further(page, past, fork ? null : branch?.runs.length ?? 0, () => desk.past('branch', there, { more: true })) : nothing}
    </div>`
}

// further is the key that reads the runs before those that were read. It says how many of all these are (n), unless
// nobody knows that.
export function further(page, past, n, more) {
  if (past.value?.from === -Infinity) return nothing
  if (past.trouble) return unread(page, past.trouble, { title: 'No more could be read', again: more })
  if (!past.value) return nothing
  return html`<div class="foot">${n === null ? nothing : html`<span class="fd-caption">${n.toLocaleString('en')} of ${plural(past.value.total, 'run')}</span>`}${key(past.busy ? 'Reading' : 'Read further back', more, { variant: 'ghost', disabled: past.busy })}</div>`
}

function commitBlock(page, one, { open = false } = {}) {
  const id = `commit ${one.sha}`
  const shown = page.flags.has(id) ? page.on(id) : open
  return html`<section class="commit" ?data-open=${shown}>
    <header>
      <button type="button" class="fold" aria-expanded=${shown} aria-label=${`${shown ? 'Fold' : 'Show'} the runs of ${one.title}`} @click=${() => page.flag(id, !shown)}>${icon(shown ? 'chevron-down' : 'chevron-right', 14)}</button>
      ${shown ? nothing : html`<span class="lamps">${one.runs.map((run) => html`<button type="button" class="dot" aria-label=${`${run.name} ${run.state.word}`} data-tip=${`${run.name} ${run.state.word}`} @click=${() => page.open({ kind: 'run', id: run.id })}>${lamp(run.state)}</button>`)}</span>`}
      <b>${one.title}</b><span class="fd-spacer"></span><span class="row-by">${one.by ? html`${one.by} · ` : nothing}${when(one.at)}</span>
      <button type="button" class="sha" title="Copy its number" @click=${() => page.copy(one.sha)}>${short(one.sha)}</button>
    </header>
    ${shown ? runsOf(page, one) : nothing}
  </section>`
}

const runsOf = (page, one) => html`${one.runs.map((run) => runLine(page, run))}${one.more ? html`<p class="fd-caption">and ${plural(one.more, 'earlier run')} on the same commit</p>` : nothing}`

// runLine is a run with what is wrong with it, how far it is, or how long it took.
export function runLine(page, run) {
  const reason = run.state.bad ? page.reason(run) : null
  const ms = run.state.lamp === 'amber' ? usual(page.desk.ofFlow(run.flow)) : null
  const part = share(run, ms)
  return html`<div class="line-run">
    ${lamp(run.state)}
    <button type="button" class="words" @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}><b>${run.name}</b><span>${reason ? reason.title : `#${run.n} · ${run.state.word}`}${run.attempt > 1 ? ` · attempt ${run.attempt}` : ''}</span></button>
    ${part === null ? nothing : fill(part, `${Math.round(part * 100)}% of its usual time`)}
    <span class="took">${run.to ? took(spanOf(run)) : run.state.lamp === 'amber' ? `for ${about(spanOf(run))}` : ''}</span>
    ${reason?.job ? tool('bot', 'Ask why it failed', () => page.askWhy(run, reason.job), { size: 14 }) : nothing}
    ${tool('ellipsis', `More for ${run.name}`, (event) => page.runMenu(event.currentTarget, run), { menu: true, size: 14 })}
  </div>`
}
