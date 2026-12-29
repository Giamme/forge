// Times as the panels say them: short ones to the second or the minute, long ones in days.
import { describe, expect, it, vi } from 'vitest'
import { ago, agoSaid, between, clock, duration, hourOf, span, waited } from './time'

const HOUR = 3600
const DAY = 86400

describe('duration and span', () => {
  it('say a short time as before', () => {
    expect([45, 461, 3720].map(duration)).toEqual(['45s', '7m41s', '1h02m'])
    expect([45, 461, 5460].map(span)).toEqual(['45s', '7m', '1h31m'])
  })

  it('say a long one in days, from two of them on', () => {
    expect(span(48 * HOUR - 60)).toBe('47h59m')
    expect(span(48 * HOUR)).toBe('2d00h')
    expect(span(169 * HOUR + 35 * 60)).toBe('7d01h')
    expect(duration(3 * DAY + 4 * HOUR + 59 * 60)).toBe('3d04h')
    expect(span(40 * DAY + 5 * HOUR)).toBe('40d')
  })

  it('say that there is none', () => {
    expect([null, undefined, Number.NaN].map((s) => span(s))).toEqual(['—', '—', '—'])
    expect(duration(-3)).toBe('0s')
  })
})

describe('clock and hourOf', () => {
  const at = new Date(2026, 11, 23, 8, 4, 5).getTime() / 1000
  it('say the hour one way, with the date for another day', () => {
    expect([hourOf(at), hourOf(at, true)]).toEqual(['08:04', '08:04:05'])
    expect(clock(at, at * 1000)).toBe('08:04')
    expect(clock(at, (at + DAY) * 1000)).toMatch(/23.* 08:04$/)
  })
})

describe('waited', () => {
  it('counts by the minute, as the lists that show it do', () => {
    expect([2, 59, 60, 3 * HOUR + 120].map(waited)).toEqual(['now', 'now', '1m', '3h02m'])
  })
})

describe('ago', () => {
  it('goes from now to days', () => {
    expect([0, 40_000, 12 * 60_000, 3 * HOUR * 1000, 5 * DAY * 1000].map(ago)).toEqual(['now', 'now', '12 min ago', '3 h ago', '5 d ago'])
  })
  it('reads in a sentence', () => {
    expect([40_000, 60_000].map((ms) => `Read ${agoSaid(ms)}.`)).toEqual(['Read just now.', 'Read 1 min ago.'])
  })
})

describe('clock', () => {
  const at = (...when: [number, number, number, number, number]) => new Date(...when).getTime()
  const now = at(2026, 11, 23, 14, 0)

  it('says the time of day, and the date when it is another day', () => {
    expect(clock(at(2026, 11, 23, 9, 5) / 1000, now)).toBe('09:05')
    expect(clock(at(2026, 11, 2, 18, 40) / 1000, now)).toBe('2 Dec 18:40')
    expect(clock(null, now)).toBe('—')
  })

  it('says a stretch by its ends, with a day where the hours alone would mislead', () => {
    const to = (from: number, until: number | null) => between(from / 1000, until && until / 1000, now)
    expect(to(at(2026, 11, 23, 8, 1), at(2026, 11, 23, 8, 2))).toBe('08:01 to 08:02')
    expect(to(at(2026, 11, 22, 8, 1), at(2026, 11, 22, 8, 2))).toBe('22 Dec 08:01 to 08:02')
    expect(to(at(2026, 11, 22, 8, 3), at(2026, 11, 23, 10, 11))).toBe('22 Dec 08:03 to 23 Dec 10:11')
    expect(to(at(2026, 11, 23, 8, 1), at(2026, 11, 23, 8, 1) + 29_000)).toBe('08:01') // not 08:01 to 08:01
    expect(to(at(2026, 11, 22, 8, 1), at(2026, 11, 22, 8, 1) + 29_000)).toBe('22 Dec 08:01')
    expect(to(at(2026, 11, 23, 8, 1), null)).toBe('08:01 to now')
  })

  it('makes no formatter for each date: a list writes hundreds', () => {
    const slow = vi.spyOn(Date.prototype, 'toLocaleDateString')
    const made = vi.spyOn(Intl, 'DateTimeFormat')
    clock(at(2026, 11, 2, 18, 40) / 1000, now)
    expect(slow.mock.calls.length + made.mock.calls.length).toBe(0)
    vi.restoreAllMocks()
  })
})
