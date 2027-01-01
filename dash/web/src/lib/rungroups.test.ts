import { describe, expect, it } from 'vitest'
import { inTwo, runSummary } from '@/test/runs'
import { dayWords, groupOf, groupOrder } from './rungroups'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()

describe('the groups of the runs table', () => {
  const run = runSummary({ repo_root: '/src/site', repo: '/src/site', counts: { MERGED: 2 }, updated: at(2026, 12, 14) / 1000 })

  it('groups by repository, state, or the day a run last changed', () => {
    expect(groupOf(run, 'repo')).toBe('site')
    expect(groupOf(run, 'state')).toBe('finished')
    expect(groupOf(run, 'day')).toBe('2026-12-14')
    expect(groupOf(run, 'none')).toBe('')
    expect(groupOf(runSummary(inTwo()), 'repo')).toBe('web + api')
  })

  it('orders states by what needs a look first, and days newest first', () => {
    const older = runSummary({ updated: at(2026, 12, 2) / 1000 })
    const undated = runSummary({ updated: undefined as never })
    expect(groupOrder([run], 'state')?.slice(0, 2)).toEqual(['running', 'needs-you'])
    expect(groupOrder([older, undated, run], 'day')).toEqual(['2026-12-14', '2026-12-02', ''])
    expect(groupOrder([run], 'repo')).toBeUndefined()
  })

  it('words a day as a person does', () => {
    const now = at(2026, 12, 14, 0)
    expect(dayWords('2026-12-14', now)).toBe('Today')
    expect(dayWords('2026-12-13', now)).toBe('Yesterday')
    expect(dayWords('2026-12-01', now)).toMatch(/Tuesday/)
    expect(dayWords('2025-12-01', now)).toMatch(/2025/)
    expect(dayWords('', now)).toBe('No date')
  })
})
