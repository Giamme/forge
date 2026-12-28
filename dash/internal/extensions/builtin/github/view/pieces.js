// pieces.js: GitHub in the app's own pages: on a run, its pull request and what that waits for; over the text box of
// a message, the issues and pull requests that can go with it.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { Readers } from '../ai/reader.js'
import { Behind, pullLine } from '../hub/behind.js'
import { carried } from '../hub/carry.js'
import { awayOf, fits, only, parseQuery, toSearch } from '../hub/filter.js'
import { Gh, troubleIn } from '../hub/gh.js'
import { pullsOfRuns } from '../hub/marks.js'
import { held, stageOf, unsettled, wayInto, whyOf } from '../hub/next.js'
import { clip, listed, plural } from '../hub/words.js'
import { checksLamp, icon, key, label, mark, pill, tool, trouble, wait, when, who } from './bits.js'

const EVERY = 60_000 // ms after which a section that shows is read again
const MOST = 8 // things a message takes
const ROOM = 7_600 // characters of a message for all that is attached

const app = document.getElementById('app')
const gh = new Gh(forge)
const hello = await forge.hello
const readers = new Readers()
const onRun = hello.piece?.slot === 'run.sections'
const picks = hello.piece?.kind === 'provider'
let context = hello.context ?? {}
let wrong = null // a Trouble: why nothing could be read

// The app takes so much of a notice, and shows nothing of a longer one.
const notice = ({ title, description }) => forge.ui.toast({ title: clip(title, 200), ...(description && { description: clip(description, 400) }), lamp: 'red' }).catch(() => {})
const tell = (error) => error.kind !== 'cancelled' && notice({ title: error.message })
const open = (about) => forge.ui.open({ panel: 'github', context: about }).catch(tell)

// ---- on a run: its pull request

let pull = null
let me = null
let repo = null
let at = 0
let round = 0 // the newest reading counts: an earlier one may be about another run, or from before a change
const behind = new Behind(() => draw(), (one) => !document.hidden && one.number === pull?.number)

async function readRun() {
  const mine = ++round
  const now = {}
  try {
    const reader = await readers.of(forge)
    now.repo = await reader.repo()
    const [found] = await pullsOfRuns(reader, [context])
    now.me = await reader.me()
    const [whole, checks] = found ? await Promise.all([reader.pull(found.number), reader.checks(found.number).catch(() => null)]) : []
    now.pull = found && { ...found, ...whole, checks }
  } catch (error) {
    now.wrong = troubleIn(error)
  }
  if (mine !== round) return
  wrong = now.wrong ?? null
  if (!wrong) ({ repo, me, pull } = now)
  at = Date.now()
  draw()
}

async function merge() {
  try {
    await gh.change('pr-merge', { number: String(pull.number), how: wayInto(pull, repo), sha: pull.sha })
  } catch (error) {
    notice(troubleIn(error).told('It was not merged'))
  }
}

const bring = (own) => forge.terminal.open({ line: pullLine(own), title: clip(`Bring ${own.name} up to date`, 80) }).catch(tell)

// again reads anew what may have changed.
function again() {
  readers.forget()
  return read()
}

function ofRun() {
  if (!pull) return wrong ? trouble(wrong, { again: readRun }) : wait([64, 42], 'Reading the pull request')
  const live = pull.state === 'open' || pull.state === 'draft'
  const checks = pull.checks ?? []
  const bad = checks.filter(({ lamp }) => lamp === 'red' || lamp === 'amber')
  const passed = checks.filter(({ lamp }) => lamp === 'green').length
  const asked = pull.asked.filter((login) => !pull.verdicts.some((one) => one.who === login))
  const said = { approved: ['green', 'approved'], changes: ['red', 'asked for changes'] }
  const ready = live && pull.state === 'open' && stageOf(pull, me) === 'ready' && !held(pull) && repo.writes && !hello.read_only
  const own = behind.branch(gh, pull)
  return html`<article class="pull">
    <header>${mark(pull)}<button type="button" class="words" @click=${() => open({ pr: pull.number })}>${pull.title}</button><span>#${pull.number}</span></header>
    <p>${pill(pull)}${live ? html`<span>${listed(whyOf(pull, me))}</span>` : html`<span>${pull.mergedBy ?? pull.author} ${when(pull.merged ?? pull.closed)}</span>`}</p>
    ${live && checks.length ? html`<ul>${bad.slice(0, 4).map((one) => html`<li><button type="button" class="words" @click=${() => open({ pr: pull.number, tab: 'checks' })}><fd-lamp state=${one.lamp} label=${one.word}></fd-lamp>${one.name}<span>${one.word}</span></button></li>`)}${passed ? html`<li><span class="line"><fd-lamp state="green" decorative></fd-lamp>${bad.length ? `${passed} more passed` : `${plural(passed, 'check')} passed`}</span></li>` : nothing}</ul>` : nothing}
    ${live && (pull.verdicts.length || asked.length) ? html`<div class="people">${pull.verdicts.map(({ who: login, state }) => html`<span>${who(login, { small: true })}${said[state] ? html`<fd-lamp state=${said[state][0]} label=${`${login} ${said[state][1]}`} title=${`${login} ${said[state][1]}`}></fd-lamp>` : nothing}</span>`)}${asked.map((login) => html`<span>${who(login, { small: true })}<fd-lamp state="hollow-amber" label=${`${login} was asked`} title=${`${login} was asked for a review`}></fd-lamp></span>`)}</div>` : nothing}
    ${own ? html`<ul><li><span class="line"><fd-lamp state="hollow-amber" decorative></fd-lamp>Your own ${own.name} does not have it yet</span></li></ul>` : nothing}
    <footer>${key('Open it', () => open({ pr: pull.number }), { icon: 'git-pull-request' })}${own && pullLine(own) && !hello.read_only ? key(`Bring ${clip(own.name, 40)} up to date`, () => bring(own), { variant: 'primary', tip: 'Opens a terminal with the line typed: read it, and press Enter' }) : nothing}${ready ? key('Merge', merge, { icon: 'git-merge', variant: 'primary' }) : nothing}<span class="fd-spacer"></span>${tool('external-link', 'Open it on GitHub', () => forge.ui.openUrl({ url: pull.url }).catch(tell), { size: 14 })}</footer>
  </article>`
}

// ---- for a message: the issues and the pull requests. As a panel of its own, a press opens one in GitHub.

const lists = { issue: null, pr: null }
let kind = 'issue'
let find = ''
let found = null // {find, kind, items}: what GitHub's own search answered
const chosen = new Map() // number -> its row
let busy = false

async function readLists() {
  try {
    const reader = await readers.of(forge)
    repo = await reader.repo()
    if (!repo.issues) kind = 'pr'
    ;[lists.pr, lists.issue] = await Promise.all([reader.list('pr'), repo.issues ? reader.list('issue') : { items: [], total: 0 }])
    me = lists.pr.me
    wrong = null
  } catch (error) {
    wrong = troubleIn(error)
  }
  draw()
}

async function search() {
  const query = parseQuery(find)
  if (!find.trim() || busy || awayOf(query, repo?.slug)) return
  busy = true
  draw()
  try {
    const asked = { find, kind }
    const reader = await readers.of(forge)
    const { items } = only(query) === null ? await reader.find(toSearch(query, { slug: repo.slug, kind, state: null })) : { items: [await reader.whole(query.number)] }
    found = { ...asked, items }
  } catch (error) {
    tell(troubleIn(error))
  }
  busy = false
  draw()
}

// attach puts what was chosen on the message, each with its description and what was said, as far as there is room.
async function attach(ones) {
  if (busy) return
  busy = true
  draw()
  try {
    const reader = await readers.of(forge)
    const items = []
    let left = ROOM
    for (const [i, one] of ones.entries()) {
      const text = carried(await reader.whole(one.number, one.kind), Math.floor(left / (ones.length - i)))
      left -= text.length
      items.push({ id: String(one.number), title: clip(`#${one.number} ${one.title}`, 120), icon: one.kind === 'pr' ? 'git-pull-request' : 'circle-dot', text })
    }
    await forge.pieces.pick({ items })
  } catch (error) {
    tell(troubleIn(error))
  }
  busy = false
  draw()
}

function press(event, one) {
  if (!picks) return open({ [one.kind]: one.number })
  return chosen.size || event.ctrlKey || event.metaKey || event.shiftKey ? toggle(one) : attach([one])
}
function toggle(one) {
  if (!chosen.delete(one.number) && chosen.size < MOST) chosen.set(one.number, one)
  draw()
}

const row = (one) => html`<li class="pick" ?data-on=${chosen.has(one.number)}>
  <button type="button" class="face" ?disabled=${busy} @click=${(event) => press(event, one)} @keydown=${(event) => event.key === ' ' && picks && (event.preventDefault(), toggle(one))}>${mark(one)}<b>${one.title}</b>${one.kind === 'pr' ? checksLamp(one.lamp) : nothing}<span class="facts"><span>#${one.number} · ${one.author} · ${when(one.at)}</span><span class="labels">${one.labels.slice(0, 3).map(label)}</span></span></button>
  ${picks ? html`<button type="button" class="check" role="checkbox" tabindex="-1" aria-checked=${chosen.has(one.number)} aria-label=${`Attach #${one.number} with others`} @click=${() => toggle(one)}>${icon('check', 12)}</button>` : nothing}
</li>`

// walk goes through the rows with the arrow keys, from the field above them too.
function walk(event) {
  const rows = [...app.querySelectorAll('.face')]
  const at = rows.indexOf(document.activeElement)
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: at < 0 ? null : 0, End: at < 0 ? null : rows.length - 1 }[event.key]
  if (to === undefined || to === null || (at < 0 && event.key !== 'ArrowDown')) return
  event.preventDefault()
  if (to < 0) app.querySelector('fd-search input')?.focus()
  else rows[Math.min(to, rows.length - 1)]?.focus()
}

function toPick() {
  if (wrong) return html`<div class="lacks"><fd-empty heading=${wrong.message} description=${wrong.help || wrong.detail}></fd-empty>${wrong.kind === 'unpicked' ? nothing : key('Try again', anew, { icon: 'refresh-cw' })}</div>`
  const list = lists[kind]
  if (!list) return html`<div class="fd-scroll">${wait([80, 62, 74, 58, 70], 'Reading the issues')}</div>`
  const query = parseQuery(find)
  const away = awayOf(query, repo.slug)
  const asked = found?.find === find && found.kind === kind
  const items = away ? [] : asked ? found.items : list.items.filter((one) => fits(one, query, me))
  const own = items.filter((one) => one.people.includes(me))
  const rest = items.filter((one) => !one.people.includes(me))
  const group = (title, all) => (all.length ? html`${title ? html`<h2>${title}</h2>` : nothing}<ul>${repeat(all, (one) => one.number, row)}</ul>` : nothing)
  return html`<div class="find" @keydown=${walk}>
      ${repo.issues ? html`<fd-segmented label="What to pick from" .options=${[{ value: 'issue', title: `Issues ${lists.issue.total}` }, { value: 'pr', title: `Pull requests ${lists.pr.total}` }]} .value=${kind} @change=${({ detail }) => ((kind = detail.value), draw())}></fd-segmented>` : nothing}
      <fd-search placeholder="Find by a word, a number, label:bug" .value=${find} @input=${({ detail }) => ((find = detail.value), draw())} @change=${search}></fd-search>
    </div>
    <div class="fd-scroll" @keydown=${walk}>
      ${group(own.length && rest.length ? 'Yours' : '', own)}${group(own.length && rest.length ? 'All others' : '', rest)}
      ${items.length ? nothing : html`<fd-empty heading=${away ? 'That is another repository' : find ? 'Nothing here fits' : `No open ${kind === 'pr' ? 'pull request' : 'issue'}`} description=${away ? `The address is about ${away}.` : asked ? 'GitHub found nothing either.' : ''}></fd-empty>`}
      ${find.trim() && !asked && !away ? html`<div class="more">${key('Ask GitHub’s own search', search, { icon: 'search', variant: 'ghost', disabled: busy, keys: 'Enter' })}</div>` : nothing}
    </div>
    ${chosen.size ? html`<footer>${key('Clear', () => (chosen.clear(), draw()), { variant: 'ghost', small: false })}${key(`Attach ${chosen.size === 1 ? 'one' : chosen.size}`, () => attach([...chosen.values()]), { variant: 'primary', small: false, disabled: busy })}</footer>` : nothing}`
}

// anew reads the lists after nothing could be read.
function anew() {
  wrong = null
  draw()
  return again()
}

// ---- the page

function draw() {
  render(onRun ? ofRun() : toPick(), app)
}

const read = onRun ? readRun : readLists
document.body.classList.toggle('fd-app', !onRun)
forge.on('context.changed', (now) => {
  context = now.context
  pull = null
  draw()
  return read()
})
forge.on('project.changed', () => onRun || read())
forge.on('action.ended', again) // here, in GitHub's own page, or an AI's
if (onRun) setInterval(() => document.hidden || Date.now() - at < (pull && unsettled(pull) ? 0 : EVERY) || read(), 15_000)
draw()
await read()
