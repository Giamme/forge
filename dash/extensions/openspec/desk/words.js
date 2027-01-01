// words.js: counts, names and times as the page says them.

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
export const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1)
// lower has a sentence go on in the middle of another one. A name in capitals stays as it is.
export const lower = (text) => (/^\p{Lu}(?:\p{Ll}| \p{Ll})/u.test(text) && !/^I\b/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text)
export const firstLine = (text) => (text ?? '').trim().split('\n')[0]
// clip cuts a text that is longer than most. An emoji takes the room of two letters, and is not cut in half.
export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : text)
export const listed = (names) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
// fewOf names the first few of many: "a, b, c and 10 more".
export const fewOf = (names, most = 3) => (names.length > most + 1 ? `${names.slice(0, most).join(', ')} and ${(names.length - most).toLocaleString('en')} more` : listed(names))

const DONE = { added: 'new', modified: 'changed', removed: 'removed', renamed: 'renamed' }

// saysOf counts what a change does to a spec, in words: "2 new and 1 changed requirement".
export function saysOf(deltas) {
  const counts = Object.entries(DONE).map(([kind, word]) => [deltas.filter((one) => one.kind === kind).length, word]).filter(([count]) => count)
  if (!counts.length) return ''
  return `${listed(counts.map(([count, word]) => `${count} ${word}`))} ${counts.at(-1)[0] === 1 ? 'requirement' : 'requirements'}`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
const day = (options) => new Intl.DateTimeFormat('en-GB', options)
const NEAR = day({ day: 'numeric', month: 'short' })
const FAR = day({ day: 'numeric', month: 'short', year: 'numeric' })
const FULL = day({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export const on = (at, now = Date.now()) => (new Date(at).getFullYear() === new Date(now).getFullYear() ? NEAR : FAR).format(new Date(at))
export const exactly = (at) => (at ? FULL.format(new Date(at)) : '')

// ago is how long something is past, inside a sentence: just now, 5 min ago, 3 h ago, 4 days ago, on 3 Nov. In ms.
export function ago(at, now = Date.now()) {
  const past = now - at
  if (past < MINUTE) return 'just now'
  if (past < HOUR) return `${Math.floor(past / MINUTE)} min ago`
  if (past < DAY) return `${Math.floor(past / HOUR)} h ago`
  if (past < 14 * DAY) return `${plural(Math.floor(past / DAY), 'day')} ago`
  return `on ${on(at, now)}`
}

// dayOf names the day of something by the clock of the person. A day can have 23 hours, or 25.
const midnight = (at) => new Date(at).setHours(0, 0, 0, 0)
export function dayOf(at, now = Date.now()) {
  const past = Math.round((midnight(now) - midnight(at)) / DAY)
  return past <= 0 ? 'today' : past === 1 ? 'yesterday' : on(at, now)
}

// dateIn is the day that a folder of the archive begins with, 2026-12-31-add-codes, as a time here, or 0.
export function dateIn(folder) {
  const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)-/.exec(folder) ?? []
  return y ? new Date(Number(y), Number(m) - 1, Number(d), 12).getTime() : 0
}
// today is such a day, by the clock of this computer, as the command has it.
export function today(now = Date.now()) {
  const at = new Date(now)
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

// lasted is how long something took, in seconds, as the app's own lists have it: 45s, 7m41s, 1h02m, 3d04h.
export function lasted(seconds) {
  const s = Math.max(0, Math.round(seconds))
  const two = (n) => String(n).padStart(2, '0')
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m${two(s % 60)}s`
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h${two(Math.floor((s % 3600) / 60))}m`
  return `${Math.floor(s / 86400)}d${two(Math.floor((s % 86400) / 3600))}h`
}
