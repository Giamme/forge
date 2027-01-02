// bits.js: the small things that show all over the pages: a lamp, a time, a key, the blocks of some tasks, what waits and
// what went wrong.
import { html, nothing } from '../~kit/html.js'
import { dayOf, exactly, upper } from '../desk/words.js'

export const icon = (name, size = 15) => html`<fd-icon name=${name} size=${size}></fd-icon>`
export const counted = (n) => (n ? html`<span class="n">${n.toLocaleString('en')}</span>` : nothing)

// A change that is being written has a ring: nothing waits, nothing works, and it is not ready either.
export const lamp = ({ lamp: state, word }) => (state ? html`<fd-lamp state=${state} label=${word} title=${upper(word)}></fd-lamp>` : html`<i class="ring" role="img" aria-label=${word} title=${upper(word)}></i>`)
export const bare = (state) => (state ? html`<fd-lamp state=${state} decorative></fd-lamp>` : html`<i class="ring"></i>`)
// pill is a state beside a name, in words.
export const pill = (state, words) => html`<span class="pill">${bare(state)}<span>${words}</span></span>`

export const when = (at, words = dayOf(at)) => (at ? html`<time datetime=${new Date(at).toISOString()} title=${exactly(at)}>${words}</time>` : nothing)
// onDay is a day that somebody wrote, as the archive has it: the hour of it is not known.
export const onDay = (at, words = dayOf(at)) => (at ? html`<time title=${new Date(at).toDateString()}>${words}</time>` : nothing)

// tool is a square key with an icon; key, one with words; link, words that lead to something.
export const tool = (name, title, press, { keys, on, disabled = false, size = 15, menu = false } = {}) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys ?? nothing} aria-pressed=${on ?? nothing} aria-haspopup=${menu ? 'menu' : nothing} ?disabled=${disabled} @click=${press}>${icon(name, size)}</button>`
export const key = (title, press, { icon: name, variant, small = true, disabled = false, tip, keys, id } = {}) =>
  html`<button type="button" class="fd-key" id=${id ?? nothing} data-variant=${variant ?? nothing} data-size=${small ? 'small' : nothing} ?disabled=${disabled} data-tip=${tip ?? nothing} data-keys=${keys ?? nothing} @click=${press}>${name ? icon(name, 14) : nothing}${title}</button>`
export const link = (title, press, { tip, mono = false } = {}) => html`<button type="button" class=${mono ? 'words mono' : 'words'} data-tip=${tip ?? nothing} @click=${press}>${title}</button>`

const BLOCKS = 16 // that show at most: of more tasks each stands for several

// blocks are the tasks of a change in a row: those that are ticked, the one that is at work, those to come.
export function blocks({ all, done }, at = false) {
  if (!all) return nothing
  const n = Math.min(all, BLOCKS)
  const full = done === all ? n : Math.min(n - 1, Math.round((done / all) * n))
  return html`<span class="blocks" role="img" aria-label=${`${done} of ${all} tasks done`}>${Array.from({ length: n }, (_, i) => html`<i data-is=${i < full ? 'done' : at && i === full ? 'at' : 'todo'}></i>`)}</span>`
}

// wait is what stands where something is being read: grey lines of a few widths.
export const wait = (lines = [60, 90, 75, 40], words = 'Reading') => html`<div class="wait" role="status" aria-busy="true" aria-label=${words}>${lines.map((width) => html`<i style=${`width:${width}%`}></i>`)}</div>`

// trouble says in the page what went wrong with one part of it, and offers to try again; notice says what somebody should
// know first.
export const trouble = (says, { title = 'This could not be read', again } = {}) => html`<div class="trouble" role="alert">${icon('alert')}<p><b>${title}.</b> ${says}</p>${again ? key('Try again', again, { icon: 'refresh-cw' }) : nothing}</div>`
export const notice = (state, says, keys = nothing) => html`<div class="notice" role="status">${bare(state)}<p>${says}</p>${keys}</div>`
