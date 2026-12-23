// list.js: the pane at the left: the branches with how they stand, the runs as they came, or the workflows.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { calledOf, commitsOf, GROUPS, groupOf, saysOf, whereOf } from '../hub/past.js'
import { queueOf, spanOf } from '../hub/shapes.js'
import { about, ago, dayOf, plural, upper } from '../hub/words.js'
import { counted, icon, key, lamp, tool, unread, wait, when } from './bits.js'

export const TITLES = { branches: 'Branches', runs: 'Runs', flows: 'Workflows' }
const HINTS = { branches: 'Find a branch', runs: 'Find a run', flows: 'Find a workflow' }
export const ONLY = { bad: 'Failed', live: 'Running', waits: 'Waiting', good: 'Passed' }
const FOLDED = { 'branches none': true, 'branches gone': true } // unless the person opened them

export function listPane(page) {
  const { desk } = page
  const { section } = desk
  const words = page.words[section]
  return html`${head(page)}
    <div class="sections"><fd-segmented label="What to list" .options=${Object.entries(TITLES).map(([value, title], i) => ({ value, title, keys: String(i + 1) }))} .value=${live(section)} @change=${({ detail }) => page.show(detail.value)}></fd-segmented></div>
    <div class="find">
      <fd-search id="find" label=${HINTS[section]} placeholder=${HINTS[section]} .value=${live(words)} @input=${({ detail }) => page.type(detail.value)} @keydown=${(event) => page.finding(event)}></fd-search>
      ${section === 'flows' ? nothing : tool('funnel', 'Narrow the list', (event) => narrow(page, event.currentTarget), { on: !!page.only || page.mine, size: 14, menu: true })}
    </div>
    ${chips(page)}
    ${rows(page)}`
}

function head(page) {
  const { desk } = page
  const { repo } = desk
  return html`<div class="fd-pane-head">
    <button type="button" class="repo" aria-haspopup="menu" @click=${(event) => page.repoMenu(event.currentTarget)}>${icon('workflow', 14)}<b>${repo ? repo.name : desk.project?.name ?? 'CI'}</b>${icon('chevrons-up-down', 13)}</button>
    ${desk.bound ? html`<span class="pill" title=${desk.bound.says}>${desk.bound.word}</span>` : nothing}
    <span class="fd-spacer"></span>
    ${desk.busy ? html`<span class="turning" role="status" aria-label="Reading from GitHub">${icon('refresh-cw', 14)}</span>` : tool('refresh-cw', desk.at ? `Refresh (read ${ago(desk.at) === 'now' ? 'just now' : ago(desk.at)})` : 'Refresh', () => desk.refresh(), { keys: 'R', size: 14, disabled: !desk.project })}
    ${repo && !desk.may ? nothing : tool('play', 'Start a workflow', (event) => page.startMenu(event.currentTarget), { size: 14, menu: true, disabled: !repo })}
  </div>`
}

function narrow(page, at) {
  page.forge.menu(at, [
    ...Object.entries(ONLY).map(([id, title]) => ({ title, checked: page.only === id, run: () => page.narrow({ only: page.only === id ? null : id }) })),
    null,
    { title: 'Mine', icon: 'user', checked: page.mine, disabled: !page.desk.me, run: () => page.narrow({ mine: !page.mine }) },
    page.only || page.mine ? null : false,
    page.only || page.mine ? { title: 'Show all again', icon: 'x', run: () => page.narrow({ only: null, mine: false }) } : false,
  ])
}

function chips(page) {
  if (page.desk.section === 'flows' || (!page.only && !page.mine)) return nothing
  const chip = (title, part) => html`<button type="button" class="chip" aria-label=${`Without ${title.toLowerCase()}`} @click=${() => page.narrow(part)}>${title}${icon('x', 12)}</button>`
  return html`<div class="chips">${page.only ? chip(ONLY[page.only], { only: null }) : nothing}${page.mine ? chip('Mine', { mine: false }) : nothing}</div>`
}

// ---- what is listed

const kindOf = (state) => (state?.bad ? 'bad' : state?.lamp === 'amber' ? 'live' : state?.lamp === 'hollow-amber' ? 'waits' : state?.lamp === 'green' ? 'good' : 'none')

const ADDRESS = /([\w.-]+\/[\w.-]+)\/actions\/(?:runs\/(\d{1,20})(?:\/attempts\/(\d+))?(?:\/job\/(\d+))?(?:#step:(\d+):(\d+))?|workflows\/([\w.%-]+))/
const NUMBER = /^#?(\d{8,20})$/ // of a run, as GitHub counts them all
// plainly is a part of an address as it is meant, or as it stands where that is only half typed.
const plainly = (part) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}
// linkIn reads what somebody pasted, the address of a run, of a job in it or of a workflow, or the number of a run:
// {to} for goTo of main.js, or {other}, the repository that an address is about when that is not this one.
export function linkIn(words, { slug }) {
  const [, own, run, attempt, job, step, line, workflow] = ADDRESS.exec(words) ?? []
  if (own && own.toLowerCase() !== slug.toLowerCase()) return { other: own }
  if (workflow) return { to: { workflow: plainly(workflow) } }
  const id = run ?? NUMBER.exec(words.trim())?.[1]
  return id ? { to: { run: id, ...(attempt && { attempt }), ...(job && { job }), ...(step && { step, line }) } } : null
}

// offerOf is a row for what was typed and is not in the list: a link, or in the list of runs the name of a branch.
function offerOf(page) {
  const { desk } = page
  const words = page.words[desk.section].trim()
  if (!words || !desk.repo) return null
  const { to } = linkIn(words, desk.repo) ?? {}
  if (to?.workflow) return { id: 'offer', one: { kind: 'flow', id: to.workflow }, to, offer: ['workflow', `Open the workflow ${to.workflow}`] }
  if (to) return { id: 'offer', one: { kind: 'run', id: to.run }, to, offer: ['arrow-right', `Open the run ${to.run}`, to.job && `at its job ${to.job}`] }
  if (desk.section !== 'runs' || !desk.heads?.get(words)) return null
  return { id: 'offer', one: { kind: 'branch', name: words }, offer: ['git-branch', `Show the branch ${words}`, 'with all that ran on it'] }
}

const titlesOf = ({ head: own, runs }) => [own?.pull?.title, own?.title, runs[0]?.title]

// listOf is what the list shows: [{id, title, lamp, items: [{id, one, …}]}].
export function listOf(page) {
  const { desk } = page
  const { section, me } = desk
  const words = page.words[section].trim().toLowerCase()
  const has = (...texts) => !words || texts.some((text) => text?.toLowerCase().includes(words))
  const offer = offerOf(page)
  const offered = offer ? [{ id: 'offer', title: '', items: [offer] }] : []
  if (section === 'flows') {
    const items = (desk.flows ?? []).filter(({ name, file }) => has(name, file)).map((flow) => ({ id: `flow-${flow.id}`, one: { kind: 'flow', id: flow.id }, flow }))
    const groups = [['on', '', ({ on: is }) => is], ['off', 'Turned off', ({ on: is, gone }) => !is && !gone], ['gone', 'Their file is gone', ({ gone }) => gone]]
    return [...offered, ...groups.map(([id, title, fits]) => ({ id, title, items: items.filter(({ flow }) => fits(flow)) })).filter(({ items: own }) => own.length)]
  }
  if (section === 'runs') {
    // Runs that are known past a gap would look like the next ones. Where somebody looks for words they are welcome.
    const from = words ? -Infinity : reachOf(page).from
    const items = desk.runs.filter((run) => run.made >= from && (!page.only || kindOf(run.state) === page.only) && (!page.mine || run.by === me || run.again === me) && has(run.title, run.name, whereOf(run), run.sha, `#${run.n}`))
    const days = Map.groupBy(items, ({ made }) => dayOf(made))
    return [...offered, ...[...days].map(([title, own]) => ({ id: title, title, items: own.map((run) => ({ id: `run-${run.id}`, one: { kind: 'run', id: run.id }, run })) }))]
  }
  const mine = ({ head: own, runs }) => own?.by === me || own?.pull?.by === me || runs.some(({ by }) => by === me)
  const items = desk.branches.filter((branch) => (!page.only || kindOf(branch.state) === page.only) && (!page.mine || mine(branch)) && has(branch.name, calledOf(branch.name), ...titlesOf(branch)))
  return [...offered, ...GROUPS.map(([id, title]) => {
    const own = items.filter((branch) => groupOf(branch) === id)
    return { id, title, items: (id === 'first' ? own.sort((a, b) => b.main - a.main) : own).map((branch) => ({ id: `branch-${branch.name}`, one: { kind: 'branch', name: branch.name }, branch })) }
  }).filter(({ items: own }) => own.length)]
}

// reachOf is how far back the runs in the list go: {entry, from, total}. Those that are narrowed to a kind GitHub picks
// out itself.
function reachOf(page, how) {
  const { desk, only, mine } = page
  if (desk.section === 'runs' && (only || mine)) return desk.narrowed(only, mine, how)
  return { entry: how?.more ? desk.past('all', null, how) : (desk.known.get('past all') ?? null), from: desk.since('all'), total: desk.far.get('all')?.total ?? 0 }
}

export const foldedOf = (page, section, { id, title }) => !!title && !page.words[section].trim() && !page.only && (page.kept.folded[`${section} ${id}`] ?? !!FOLDED[`${section} ${id}`])

function rows(page) {
  const { desk } = page
  const { section } = desk
  const read = { branches: desk.heads || desk.at || desk.runs.length, runs: desk.at || desk.runs.length, flows: desk.flows }[section]
  if (!read) {
    const wrong = desk.trouble ?? (section === 'flows' && desk.noFlows)
    if (wrong) return unread(page, wrong, { title: 'The list could not be read', again: () => desk.refresh() })
    return html`<div class="fd-scroll">${[0, 1, 2, 3, 4, 5].map((i) => html`<div class="row" data-wait>${wait([78 - i * 6, 44 + ((i * 13) % 20)], 'Reading the list')}</div>`)}</div>`
  }
  const groups = listOf(page)
  const all = groups.filter((group) => !foldedOf(page, section, group)).flatMap(({ items }) => items)
  const active = all.find(({ one }) => page.isAt(one))
  return html`<div class="fd-scroll">
    ${groups.length ? html`<div class="rows" id="rows" role="listbox" tabindex="0" aria-label=${TITLES[section]} aria-activedescendant=${active ? `row-${active.id}` : nothing} @keydown=${(event) => page.move(event)}>
      ${repeat(groups, ({ id }) => id, (group) => {
        const shut = foldedOf(page, section, group)
        return html`<div role="group" aria-label=${group.title || TITLES[section]}>
          ${group.title ? html`<div class="group" role="presentation" ?data-shut=${shut} @click=${() => page.fold(`${section} ${group.id}`, !shut)}>${icon(shut ? 'chevron-right' : 'chevron-down', 13)}<b>${group.title}</b>${counted(group.items.length)}</div>` : nothing}
          ${shut ? nothing : repeat(group.items, ({ id }) => id, (item) => row(page, item))}
        </div>`
      })}
    </div>` : none(page)}
    ${foot(page)}
  </div>`
}

function row(page, item) {
  const draw = item.offer ? offerRow(item.offer) : item.branch ? branchRow(page, item.branch) : item.run ? runRow(page, item.run) : flowRow(page, item.flow)
  return html`<div class="row" id=${`row-${item.id}`} role="option" aria-selected=${page.isAt(item.one)} @click=${() => page.take(item)} @contextmenu=${(event) => !item.offer && page.menuOf(event, item)}>${draw}</div>`
}

const offerRow = ([name, title, more]) => html`<span class="mark">${icon(name, 13)}</span><div class="row-title"><b>${title}</b></div>${more ? html`<div class="row-meta"><span class="row-by">${more}</span></div>` : nothing}`

// dots are the last few of something, the oldest first, as small blocks.
export function dots(states, what) {
  const n = (test) => states.filter(test).length
  const words = [[n(({ bad }) => bad), 'failed'], [n(({ lamp: own }) => own === 'green'), 'passed']].filter(([count]) => count).map(([count, word]) => `${count} ${word}`)
  return html`<span class="dots" role="img" aria-label=${`The last ${plural(states.length, what)}${words.length ? `: ${words.join(', ')}` : ''}`}>${states.map((state) => html`<i data-state=${state.lamp}></i>`)}</span>`
}

function branchRow(page, branch) {
  const past = commitsOf(branch.runs).slice(0, 8).reverse()
  // Found by the words of its newest commit, it shows these.
  const words = page.words.branches.trim().toLowerCase()
  const title = !words || calledOf(branch.name).toLowerCase().includes(words) ? null : titlesOf(branch).find((one) => one?.toLowerCase().includes(words))
  const says = title ?? (branch.last.length || !page.desk.deeper ? saysOf(branch) : 'no checks of late')
  return html`${lamp(branch.state)}
    <div class="row-title"><b class=${queueOf(branch.name) ? '' : 'mono'} title=${branch.name}>${calledOf(branch.name)}</b>${branch.here ? html`<span class="here" title="The branch your project is on">${icon('map-pin', 12)}</span>` : nothing}<span class="row-by">${when(branch.at)}</span></div>
    <div class="row-meta"><span class="row-by">${says}</span>${branch.head?.pull ? html`<span class="row-by">#${branch.head.pull.number}</span>` : nothing}${past.length > 1 ? dots(past.map(({ state }) => state), 'commit') : nothing}</div>`
}

function runRow(page, run) {
  const now = Date.now()
  return html`${lamp(run.state)}
    <div class="row-title"><b>${run.title}</b><span class="row-by">${when(run.made)}</span></div>
    <div class="row-meta"><span class="row-by">${run.name} #${run.n} · ${whereOf(run)}</span>${run.from && (run.to || run.state.lamp === 'amber') ? html`<span class="took">${about(spanOf(run, now))}</span>` : nothing}</div>`
}

function flowRow(page, flow) {
  const { desk } = page
  const runs = desk.ofFlow(flow.id)
  const own = runs.filter(({ branch, fork }) => branch === desk.repo.base && !fork)
  const [newest] = own.length ? own : runs
  return html`${flow.on ? lamp(newest?.state) : html`<span class="mark" title=${flow.gone ? 'Its file is gone' : 'Turned off'}>${icon(flow.gone ? 'trash' : 'circle-pause', 13)}</span>`}
    <div class="row-title"><b>${flow.name}</b><span class="row-by">${newest ? when(newest.made) : ''}</span></div>
    <div class="row-meta"><span class="row-by">${newest ? `${upper(newest.state.word)} on ${whereOf(newest)}` : flow.file}</span>${runs.length > 1 ? dots(runs.slice(0, 10).reverse().map(({ state }) => state), 'run') : nothing}</div>`
}

function none(page) {
  const { desk } = page
  const { section } = desk
  const words = page.words[section].trim()
  if (words || page.only || page.mine) {
    if (sought(page)?.busy || reachOf(page).entry?.busy) return nothing // the foot says that GitHub is asked
    const { other } = (words && linkIn(words, desk.repo)) || {}
    return html`<div class="none"><fd-empty heading=${other ? 'That is another repository' : 'Nothing here fits'} description=${other ? `The link is about ${other}.` : ''}></fd-empty>${key('Show all again', () => page.narrow({ only: null, mine: false, words: '' }), { icon: 'x' })}</div>`
  }
  if (section === 'flows') return html`<fd-empty heading="No workflows yet" description="A workflow is a file in .github/workflows. The Mechanic can write the first one with you."></fd-empty>`
  return html`<fd-empty heading=${section === 'runs' ? 'Nothing ran yet' : 'No branches'} description="Runs show here once a workflow has begun."></fd-empty>`
}

// sought is what GitHub is asked for the words over the list of branches, where that lacks some.
const sought = ({ desk, sought: words }) => (desk.section === 'branches' && words ? desk.seek(words) : null)

// foot says under the list how much of all there is it looked through, and has more read.
function foot(page) {
  const { desk } = page
  const { section } = desk
  const words = page.words[section].trim()
  const looks = !!words || !!page.only || page.mine
  if (section === 'flows' || (section === 'branches' && !looks) || (words && desk.repo && linkIn(words, desk.repo))) return nothing
  const { entry, from, total } = reachOf(page)
  const busy = !!entry?.busy || !!sought(page)?.busy
  const wrong = entry?.trouble ?? sought(page)?.trouble
  const more = () => reachOf(page, { more: true })
  if (wrong && !busy) return unread(page, wrong, { title: 'GitHub’s answer could not be read', again: entry?.trouble ? more : () => desk.tryAgain(sought(page)) })
  if (busy) return html`<p class="foot" role="status"><span class="turning">${icon('refresh-cw', 13)}</span><span class="fd-caption">${section === 'branches' ? 'Looking on GitHub' : 'Asking GitHub'}</span></p>`
  if (from === -Infinity) return nothing
  const n = desk.runs.filter(({ made }) => made >= from).length
  const says = section === 'branches' ? `From the last ${plural(n, 'run')}` : words ? `Looked through ${n.toLocaleString('en')} of ${plural(total, 'run')}` : page.only || page.mine ? `${plural(total, 'run')} in all` : `${n.toLocaleString('en')} of ${plural(total, 'run')}`
  return html`<div class="foot"><span class="fd-caption">${says}</span>${key('Read further back', more, { variant: 'ghost' })}</div>`
}
