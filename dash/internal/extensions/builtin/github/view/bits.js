// bits.js: the small things that show all over the page: a person, a label, a time, a state, a lamp.
import { html, nothing } from '../~kit/html.js'
import { ago, exactly, initials, plural, short, tone } from '../hub/words.js'

export const icon = (name, size = 15) => html`<fd-icon name=${name} size=${size}></fd-icon>`

// who is a person as a disc with their initials; with name, the name stands beside it.
export const who = (login, { name = false, small = false } = {}) => html`<span class="who" ?data-small=${small} title=${name ? nothing : login}><i data-tone=${tone(login)} aria-hidden="true">${initials(login)}</i>${name ? html`<b>${login}</b>` : html`<span class="unseen">${login}</span>`}</span>`

// people are several of them, laid over each other.
export const people = (logins, most = 3) => (logins.length ? html`<span class="people" title=${logins.join(', ')}>${logins.slice(0, most).map((login) => who(login, { small: true }))}${logins.length > most ? html`<em>+${logins.length - most}</em>` : nothing}</span>` : nothing)

// titled is a title that somebody wrote: it runs the way its own letters do, and one of blanks alone says so.
export const titled = (title) => html`<b dir="auto">${title.trim() || html`<i>No title</i>`}</b>`
// news marks what something happened to since the person looked at it.
export const news = () => html`<span class="news" title="Something happened to it since you looked">new</span>`
export const label = ({ name, color }) => html`<span class="label"><i style=${`background:#${color}`}></i>${name}</span>`

export const when = (iso, words = ago(iso)) => (iso ? html`<time datetime=${iso} title=${exactly(iso)}>${words}</time>` : nothing)

const STATES = {
  pr: { open: ['git-pull-request', 'Open'], draft: ['git-pull-request-draft', 'Draft'], merged: ['git-merge', 'Merged'], closed: ['git-pull-request-closed', 'Closed'] },
  issue: { open: ['circle-dot', 'Open'], closed: ['circle-check', 'Done'], dropped: ['circle-slash', 'Not planned'] },
  milestone: { open: ['milestone', 'Open'], closed: ['milestone', 'Done'] },
}
export const stateOf = ({ kind, state }) => {
  const [name, word] = STATES[kind][state] ?? STATES[kind].open
  return { icon: name, word }
}
export const mark = (item, size = 15) => html`<span class="mark" data-state=${item.state} title=${stateOf(item).word}>${icon(stateOf(item).icon, size)}</span>`
export const pill = (item) => html`<span class="pill" data-state=${item.state}>${icon(stateOf(item).icon, 13)}${stateOf(item).word}</span>`

const CHECKS = { green: 'Checks passed', amber: 'Checks are running', 'hollow-amber': 'A check has not reported yet', red: 'A check failed' }
export const checksLamp = (lamp) => (CHECKS[lamp] ? html`<fd-lamp state=${lamp} label=${CHECKS[lamp]} title=${CHECKS[lamp]}></fd-lamp>` : nothing)

export const delta = (plus, minus) => (plus || minus ? html`<span class="delta"><ins>+${plus.toLocaleString('en')}</ins><del>−${minus.toLocaleString('en')}</del></span>` : nothing)

export const commit = (sha) => html`<code class="sha">${short(sha)}</code>`

// tool is a square key with an icon; key, one with words.
export const tool = (name, title, press, { keys, on, disabled = false, size = 15 } = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys ?? nothing} aria-pressed=${on ?? nothing} ?disabled=${disabled} @click=${press}>${icon(name, size)}</button>`
export const key = (title, press, { icon: name, variant, small = true, disabled = false, tip, menu = false, keys, id } = {}) =>
  html`<button type="button" class="fd-key" id=${id ?? nothing} data-variant=${variant ?? nothing} data-size=${small ? 'small' : nothing} ?disabled=${disabled} data-tip=${tip ?? nothing} data-keys=${keys ?? nothing} aria-haspopup=${menu ? 'menu' : nothing} @click=${press}>${name ? icon(name, 14) : nothing}${title}${menu ? icon('chevron-down', 13) : nothing}</button>`

// headRow is the line along the top of the reading pane, beside the key that puts the list away: the way back,
// what this is, and the keys for it.
export const headRow = (page, what, keys = nothing) => html`<div class="head-row">${page.desk.shown ? tool('arrow-left', 'Back', () => page.back(), { keys: 'Alt Left' }) : nothing}<div class="what">${what}</div><div class="keys">${keys}</div></div>`

// wait is what stands where something is being read: grey lines of a few widths.
export const wait = (lines = [60, 90, 75, 40], words = 'Reading from GitHub') => html`<div class="wait" role="status" aria-busy="true" aria-label=${words}>${lines.map((width) => html`<i style=${`width:${width}%`}></i>`)}</div>`

// trouble says in the page what went wrong with one part of it, and offers to try again.
export const trouble = (what, { title = 'This could not be read', again } = {}) => html`<div class="trouble" role="alert">${icon('alert', 15)}<p><b>${what.whole ? what.message : title}.</b> ${what.whole ? what.help : what.detail}</p>${again ? key('Try again', again, { icon: 'refresh-cw' }) : nothing}</div>`
// unread is the same on the page, whose strip may say already why nothing of GitHub can be read. Then one line is enough.
export const unread = (page, what, options) => (what.whole && page.desk.trouble?.whole ? html`<p class="unread">Not read yet. It shows once gh can read GitHub again.</p>` : trouble(what, options))

export const counted = (n) => (n ? html`<span class="n">${n.toLocaleString('en')}</span>` : nothing)
export const files = (n) => plural(n, 'file')
