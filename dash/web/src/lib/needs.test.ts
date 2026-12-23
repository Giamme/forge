import { describe, expect, it } from 'vitest'
import { runSummary } from '@/test/runs'
import { needsOf, waitsOnYou } from './needs'

const now = 1_765_900_600
const waiting = (status: string) => ({ id: status, status, difficulty: 'easy', title: status, accepted: false })

describe('what waits for you', () => {
  it('counts every task that waits, by kind, and the plans at their approval', () => {
    const runs = [
      runSummary({ task_statuses: [waiting('NEEDS_INPUT'), waiting('NEEDS_INPUT'), waiting('RUNNING')] }),
      runSummary({ task_statuses: [waiting('NEEDS_DECISION'), waiting('EXTERNAL')] }),
      runSummary({ approval: 'waiting', updated: now - 60, counts: { PENDING: 2 }, task_statuses: [] }),
    ]
    expect(needsOf(runs, now)).toEqual({ question: 2, decision: 1, step: 1, plan: 1 })
  })

  it('tells one kind from another', () => {
    expect(waitsOnYou('NEEDS_INPUT')).toBe(true)
    expect(waitsOnYou('NEEDS_INPUT', 'decision')).toBe(false)
    expect(waitsOnYou('RUNNING')).toBe(false)
  })
})
