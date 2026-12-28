// words.js: times, counts and names as the page says them.

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
// whole names all of some things, at the start of a sentence: The check, Both checks, All 5 checks. partly names some of
// them: 2 checks of 5.
export const whole = (n, one, many = `${one}s`) => (n === 1 ? `The ${one}` : n === 2 ? `Both ${many}` : `All ${plural(n, one, many)}`)
export const partly = (n, all, one) => (n === all ? whole(n, one) : `${plural(n, one)} of ${all.toLocaleString('en')}`)
// few is a count with few signs, for a key: 950, 1.3k, 21k.
export const few = (n) => (n < 1000 ? String(n) : n < 9950 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1).replace('.0', '')}m`)
export const short = (sha) => (sha ?? '').slice(0, 7)
export const firstLine = (text) => (text ?? '').trim().split('\n')[0]
// clip cuts a text that is longer than most. An emoji takes the room of two letters, and is not cut in half.
export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : text)
// cutTo cuts a text of GitHub's to the room there is, and says so where it ends.
const CUT = '\n… (cut here: the rest is on GitHub)'
export const cutTo = (text, room) => (text.length > room ? `${text.slice(0, room - CUT.length).replace(/[\uD800-\uDBFF]$/, '')}${CUT}` : text)
// inOne puts names into one value of gh, with commas between them: one that holds a comma itself stands in quotes.
export const inOne = (names) => names.map((name) => (/[",]/.test(name) ? `"${name.replaceAll('"', '""')}"` : name)).join(',')
export const listed = (names) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const day = (options) => new Intl.DateTimeFormat('en-GB', options)
const NEAR = day({ day: 'numeric', month: 'short' })
const FAR = day({ day: 'numeric', month: 'short', year: 'numeric' })
const FULL = day({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

// ago is how long something is past: now, 5 min ago, 3 h ago, 4 days ago, 3 Nov, 3 Nov 2025.
export function ago(iso, now = Date.now()) {
  const at = Date.parse(iso ?? '')
  if (Number.isNaN(at)) return ''
  const past = now - at
  if (past < MINUTE) return 'now'
  if (past < HOUR) return `${Math.floor(past / MINUTE)} min ago`
  if (past < DAY) return `${Math.floor(past / HOUR)} h ago`
  if (past < 14 * DAY) return plural(Math.floor(past / DAY), 'day').concat(' ago')
  return on(iso, now)
}

// on is a day: 3 Nov, or with its year when that is another one.
export function on(iso, now = Date.now()) {
  const at = new Date(iso)
  return (at.getFullYear() === new Date(now).getFullYear() ? NEAR : FAR).format(at)
}
export const exactly = (iso) => (iso ? FULL.format(new Date(iso)) : '')

// due is when a milestone is to be done, a day of GitHub's calendar: today, in 5 days, 3 days late, 3 Nov.
export function due(iso, now = Date.now()) {
  if (!iso) return ''
  const days = Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(new Date(now).toISOString().slice(0, 10))) / DAY)
  if (!days) return 'due today'
  if (days < 0) return `${plural(-days, 'day')} late`
  return days < 15 ? `due in ${plural(days, 'day')}` : `due ${on(iso, now)}`
}

// lasted is how long something took: 8 s, 2 min 5 s, 1 h 4 min.
export function lasted(from, to) {
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  if (Number.isNaN(s)) return ''
  if (s < 60) return `${s} s`
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`
  const min = Math.round((s % 3600) / 60)
  return `${Math.floor(s / 3600)} h${min ? ` ${min} min` : ''}`
}

// initials are what a person's disc shows: ada-lovelace is AL, bob is BO, dependabot[bot] is DE.
export function initials(login) {
  const parts = (login ?? '?').replace(/\[bot\]$/, '').split(/[-_.\s/]+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
}

// tone is one of n tones for a name, the same each time.
export function tone(name, n = 6) {
  let sum = 0
  for (const c of name ?? '') sum = (sum * 31 + c.codePointAt(0)) % 9973
  return (sum % n) + 1
}

// inBytes says how large a file is: "12 KB".
export const inBytes = (n) => (n < 1000 ? plural(n, 'byte') : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)} KB` : `${(n / 1e6).toFixed(1)} MB`)
