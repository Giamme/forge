// New run's steps (Z13): which step shows, and which are done, from the address and the plan.
import { describe, expect, it } from 'vitest'
import { stepStates } from './new-run-steps'

describe('stepStates', () => {
  it('shows Describe for a new goal, with nothing done', () => {
    expect(stepStates('describe', 1)).toEqual(['now', 'next', 'next'])
    expect(stepStates('chat', 1)).toEqual(['now', 'next', 'next'])
  })

  it('shows Plan while forge plans, Describe done', () => {
    expect(stepStates('plan', 2)).toEqual(['done', 'now', 'next'])
  })

  it('shows Approve once the plan waits, Describe and Plan done', () => {
    expect(stepStates('plan', 3)).toEqual(['done', 'done', 'now'])
  })

  it('goes back to Describe and keeps the steps the plan is past', () => {
    expect(stepStates('describe', 3)).toEqual(['now', 'done', 'next'])
    expect(stepStates('describe', 2)).toEqual(['now', 'next', 'next'])
  })

  it('has every step done once the run started', () => {
    expect(stepStates('plan', 4)).toEqual(['done', 'done', 'now'])
    expect(stepStates('describe', 4)).toEqual(['now', 'done', 'done'])
  })
})
