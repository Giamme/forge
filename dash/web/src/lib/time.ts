// Times as the panels say them. forge writes epoch seconds; durations read like forge-ui's (7m41s).
import { useEffect, useState } from 'react'

// long: hours and minutes, and from two days on days and hours: 1h02m, 47h59m, 7d01h, 40d. Nobody reads
// 169h35m as a week.
function long(s: number): string {
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
  const days = Math.floor(s / 86400)
  return days < 14 ? `${days}d${String(Math.floor((s % 86400) / 3600)).padStart(2, '0')}h` : `${days}d`
}

// duration: 45s, 7m41s, 1h02m, 3d04h.
export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—'
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`
  return long(s)
}

// span: a long duration to the minute, for a run's age: 45s, 54m, 1h31m, 3d04h.
export function span(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—'
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return long(s)
}

// waited: how long something has stood there: now, 54m, 1h31m, 3d04h. Lists count by the minute, so the first one is "now":
// seconds would stand still in them.
export function waited(seconds: number): string {
  return seconds < 60 ? 'now' : span(seconds)
}

// ago: how long ago, in the words a list uses: now, 12 min ago, 3 h ago, 5 d ago.
export function ago(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`
  return `${Math.floor(seconds / 86400)} d ago`
}

// agoSaid is ago inside a sentence, where a bare "now" would read as a thing to do: read just now, read 3 min ago.
export function agoSaid(ms: number): string {
  const words = ago(ms)
  return words === 'now' ? 'just now' : words
}

// hourOf is the local time of day of an epoch second, 10:17, or 10:17:05 where the seconds tell something.
export function hourOf(epoch: number, seconds = false): string {
  const when = new Date(epoch * 1000)
  return [when.getHours(), when.getMinutes(), ...(seconds ? [when.getSeconds()] : [])].map((n) => String(n).padStart(2, '0')).join(':')
}

// dated makes what writes a time as a date. The app's words are English and so are its dates, whatever language the browser
// is set to, and they are written one way, as its hours are: 22 Dec, 13:48. What is no time is an empty text.
// The formatter is kept: toLocaleDateString makes a new one for every date, which takes fifty times as long as to use it,
// and a list of runs writes hundreds.
export function dated(as: Intl.DateTimeFormatOptions): (at: number | string) => string {
  const format = new Intl.DateTimeFormat('en-GB', as)
  return (at) => {
    const when = new Date(at)
    return Number.isNaN(when.getTime()) ? '' : format.format(when)
  }
}

export const shortDay = dated({ day: 'numeric', month: 'short' }) // 22 Dec
export const weekDay = dated({ weekday: 'short', day: 'numeric', month: 'short' }) // Tue 22 Dec
export const moment = dated({ dateStyle: 'medium', timeStyle: 'medium' }) // 22 Dec 2026, 13:48:05, for a title

// clock: the local time of day of an epoch second, 10:17; with the date when it is not today.
export function clock(epoch: number | null | undefined, now = Date.now()): string {
  if (epoch === null || epoch === undefined) return '—'
  const when = new Date(epoch * 1000)
  const time = hourOf(epoch)
  const today = new Date(now)
  if (when.toDateString() === today.toDateString()) return time
  return `${shortDay(epoch * 1000)} ${time}`
}

// between is a stretch of time by its two ends: 08:01 to 08:02, 25 Dec 08:01 to 08:02 for another day, and each end with its
// day where it goes over one: 25 Dec 23:50 to 26 Dec 00:10. One within a minute is that minute, and one without an end goes
// on to now.
export function between(from: number, to: number | null, now = Date.now()): string {
  if (to === null) return `${clock(from, now)} to now`
  const day = (epoch: number) => new Date(epoch * 1000).toDateString()
  if (day(from) === day(to)) return hourOf(from) === hourOf(to) ? clock(from, now) : `${clock(from, now)} to ${hourOf(to)}`
  return [from, to].map((epoch) => `${shortDay(epoch * 1000)} ${hourOf(epoch)}`).join(' to ')
}

// useNow is the time, moving every `every` ms: for readouts that count up.
export function useNow(every = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}
