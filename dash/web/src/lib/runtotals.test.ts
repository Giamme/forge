// What a run adds up to.
import { describe, expect, it } from 'vitest'
import { runDetail, task } from '@/test/runs'
import type { FindingsSummary, RunDetail } from './forge'
import { totalsOf } from './runtotals'

const found = (over: Partial<FindingsSummary>): FindingsSummary => ({ P0: 0, P1: 0, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed: 0, worst: null, ...over })
const reviewed = (findings: FindingsSummary, over: Partial<RunDetail> = {}) =>
  totalsOf(
    runDetail({
      tasks: [task({ id: 'cart', status: 'MERGED', findings: found({ P3: 1, confirmed: 1, worst: 'P3' }), trail: [] }), task({ id: 'orders', status: 'MERGED', findings: null, trail: [] })],
      final_review: { verdict: 'FAIL', published: true, findings } as RunDetail['final_review'],
      ...over,
    }),
    0,
  )

describe('what a run adds up to', () => {
  it('counts what the final review confirmed with what the reviews of its tasks did', () => {
    const totals = reviewed(found({ P1: 2, plausible: 3, confirmed: 2, worst: 'P1' }))
    expect(totals.findings).toEqual([0, 2, 0, 1])
    expect(totals.found).toBe(3)
  })

  it('leaves out a final review that later work made outdated, and one that forge has not published', () => {
    const findings = found({ P1: 2, confirmed: 2, worst: 'P1' })
    expect(reviewed(findings, { final_review_outdated: true }).found).toBe(1)
    expect(reviewed(findings, { final_review: { verdict: null, published: false, findings } as RunDetail['final_review'] }).found).toBe(1)
    expect(reviewed(findings, { final_review: null }).found).toBe(1)
  })
})
