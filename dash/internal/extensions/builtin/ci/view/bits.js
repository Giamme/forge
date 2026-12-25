// bits.js: the small things that show all over the page: a lamp, a time, a commit, a key, a bar, what waits and what
// went wrong.
import { html, nothing } from '../~kit/html.js'
import { ago, exactly, short, upper } from '../hub/words.js'

export const icon = (name, size = 15) => html`<fd-icon name=${name} size=${size}></fd-icon>`
export const lamp = (state, word = state?.word ?? 'no checks') => html`<fd-lamp state=${state?.lamp ?? 'off'} label=${word} title=${upper(word)}></fd-lamp>`
export const bare = (state) => html`<fd-lamp state=${state?.lamp ?? 'off'} decorative></fd-lamp>`
export const pill = (state) => html`<span class="pill">${bare(state)}${upper(state.word)}</span>`

export const when = (at, words = ago(at)) => (at ? html`<time datetime=${new Date(at).toISOString()} title=${exactly(at)}>${words}</time>` : nothing)
export const commit = (sha) => html`<code class="sha">${short(sha)}</code>`
export const counted = (n) => (n ? html`<span class="n">${n.toLocaleString('en')}</span>` : nothing)

// tool is a square key with an icon; key, one with words.
export const tool = (name, title, press, { keys, on, disabled = false, size = 15, menu = false } = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys ?? nothing} aria-pressed=${on ?? nothing} aria-haspopup=${menu ? 'menu' : nothing} ?disabled=${disabled} @click=${press}>${icon(name, size)}</button>`
export const key = (title, press, { icon: name, variant, small = true, disabled = false, tip, menu = false, keys, id } = {}) =>
  html`<button type="button" class="fd-key" id=${id ?? nothing} data-variant=${variant ?? nothing} data-size=${small ? 'small' : nothing} ?disabled=${disabled} data-tip=${tip ?? nothing} data-keys=${keys ?? nothing} aria-haspopup=${menu ? 'menu' : nothing} @click=${press}>${name ? icon(name, 14) : nothing}${title}${menu ? icon('chevron-down', 13) : nothing}</button>`

// headRow is the line along the top of the reading pane, beside the key that puts the list away: the way back,
// what this is, and the keys for it.
export const headRow = (page, what, keys = nothing) => html`<div class="head-row">${page.desk.shown ? tool('arrow-left', 'Back', () => page.back(), { keys: 'Alt Left' }) : nothing}<div class="what">${what}</div><div class="keys">${keys}</div></div>`

// fill is a bar that says how far something is, part from 0 to 1.
export const fill = (part, label) => html`<span class="bar" role="img" aria-label=${label}><i style=${`width:${(part * 100).toFixed(1)}%`}></i></span>`

// wait is what stands where something is being read: grey lines of a few widths.
export const wait = (lines = [60, 90, 75, 40], words = 'Reading from GitHub') => html`<div class="wait" role="status" aria-busy="true" aria-label=${words}>${lines.map((width) => html`<i style=${`width:${width}%`}></i>`)}</div>`

// trouble says in the page what went wrong with one part of it, and offers to try again.
export const trouble = (what, { title = 'This could not be read', again } = {}) => html`<div class="trouble" role="alert">${icon('alert', 15)}<p><b>${what.whole ? what.message : title}.</b> ${what.whole ? what.help : what.detail}</p>${again ? key('Try again', again, { icon: 'refresh-cw' }) : nothing}</div>`
// unread is the same on the page, whose strip may say already why nothing of GitHub can be read. Then one line is enough.
export const unread = (page, what, options) => (what.whole && page.desk.trouble?.whole ? html`<p class="unread">Not read yet. It shows once gh can read GitHub again.</p>` : trouble(what, options))
// part draws what was read of one thing, or that it is being read, or why it was not.
export const part = (page, entry, draw, { title, lines = [70, 52, 64], words } = {}) => (entry.value ? draw(entry.value) : entry.trouble ? unread(page, entry.trouble, { title, again: () => page.desk.tryAgain(entry) }) : wait(lines, words))
