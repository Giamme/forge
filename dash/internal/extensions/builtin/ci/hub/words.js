// words.js: times, counts and names as the page says them.

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
export const short = (sha) => (sha ?? '').slice(0, 7)
export const firstLine = (text) => (text ?? '').trim().split('\n')[0]
// clip cuts a text that is longer than most. An emoji takes the room of two letters, and is not cut in half.
export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : text)
export const listed = (names) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
// fewOf names the first few of many: "a, b, c and 10 more".
export const fewOf = (names, most = 3) => (names.length > most + 1 ? `${names.slice(0, most).join(', ')} and ${(names.length - most).toLocaleString('en')} more` : listed(names))
export const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1)

export const MINUTE = 60_000
const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
const day = (options) => new Intl.DateTimeFormat('en-GB', options)
const NEAR = day({ day: 'numeric', month: 'short' })
const FAR = day({ day: 'numeric', month: 'short', year: 'numeric' })
const FULL = day({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const CLOCK = day({ hour: '2-digit', minute: '2-digit', second: '2-digit' })

// ago is how long something is past: now, 5 min ago, 3 h ago, 4 days ago, 3 Nov, 3 Nov 2025. It takes a time in ms.
export function ago(at, now = Date.now()) {
  if (!at) return ''
  const past = now - at
  if (past < MINUTE) return 'now'
  if (past < HOUR) return `${Math.floor(past / MINUTE)} min ago`
  if (past < DAY) return `${Math.floor(past / HOUR)} h ago`
  if (past < 14 * DAY) return `${plural(Math.floor(past / DAY), 'day')} ago`
  return on(at, now)
}
export const on = (at, now = Date.now()) => (new Date(at).getFullYear() === new Date(now).getFullYear() ? NEAR : FAR).format(new Date(at))
// dayOf names the day of something by the clock of the person. A day can have 23 hours, or 25.
const midnight = (at) => new Date(at).setHours(0, 0, 0, 0)
export function dayOf(at, now = Date.now()) {
  const past = Math.round((midnight(now) - midnight(at)) / DAY)
  return past <= 0 ? 'Today' : past === 1 ? 'Yesterday' : on(at, now)
}
export const exactly = (at) => (at ? FULL.format(new Date(at)) : '')
export const clock = (at) => CLOCK.format(new Date(at))

// lasted is how long something took, in ms: 8 s, 2 min 5 s, 1 h 4 min, 3 days 2 h.
export function lasted(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (Number.isNaN(s)) return ''
  const two = (all, size, word, small) => [word(Math.floor(all / size)), all % size && `${all % size} ${small}`].filter(Boolean).join(' ')
  if (s < 60) return `${s} s`
  if (s < 3600) return two(s, 60, (n) => `${n} min`, 's')
  const min = Math.round(s / 60)
  return min < 48 * 60 ? two(min, 60, (n) => `${n} h`, 'min') : two(Math.round(min / 60), 24, (n) => plural(n, 'day'), 'h')
}
// about is the same where only the size matters: 8 s, 2 min, 1 h 4 min.
export const about = (ms) => lasted(ms < 90_000 ? ms : Math.round(ms / MINUTE) * MINUTE)
// took is the same for what may have taken no time at all, of which there is nothing to say.
export const took = (ms) => (ms < 1000 ? '' : lasted(ms))

// into is how far into a job something was: 0:07, 12:40, 1:02:03.
export function into(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n) => String(n).padStart(2, '0')
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

// inBytes says how large a file is: "12 KB".
export const inBytes = (n) => (n < 1000 ? plural(n, 'byte') : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`)
