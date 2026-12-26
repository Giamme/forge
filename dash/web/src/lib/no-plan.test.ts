import { describe, expect, it } from 'vitest'
import type { CallFailure } from './failure'
import { noPlan } from './no-plan'

const now = 1_798_000_000
const failed = (failure: CallFailure) => noPlan({ state: 'failed', failure }, now)

describe('why there is no plan', () => {
  it('is forge’s sentence, and what helps against it', () => {
    expect(failed({ text: 'Claude answered without a plan.', cause: 'no_plan', said: 'Which one?' })).toMatchObject({
      text: 'Claude answered without a plan.',
      why: 'Say more in the goal, or have it done as one task: in Plan settings, Make a plan, Never.',
      said: 'Which one?',
      passes: false,
    })
    expect(failed({ text: 'Grok is not installed.', cause: 'not_installed' }).why).toBe('Another planner can do it: pick one in Plan settings.')
    expect(failed({ text: 'Claude is not signed in.', cause: 'auth', harness: 'claude', hint: 'log in to claude again' })).toMatchObject({ why: 'Log in to Claude again. Another planner can do it: pick one in Plan settings.', account: 'claude' })
    expect(failed({ text: 'Claude is not installed.', cause: 'not_installed', harness: 'claude' })).not.toHaveProperty('account')
    expect(failed({ text: 'Claude stopped with an error.', words: 'No reply', log: 'No reply' })).toEqual({ text: 'Claude stopped with an error.', passes: false, why: undefined, words: 'No reply', said: undefined, log: undefined })
  })

  it('has every cause of its own answered', () => {
    for (const cause of ['no_plan', 'refused', 'sent_back', 'unassigned', 'no_planner', 'not_git', 'not_yours', 'no_commit', 'timeout', 'not_installed', 'unknown_model']) expect(failed({ text: 'x', cause }).why, cause).toBeTruthy()
  })

  it('passes by itself where a provider’s limit stopped it', () => {
    const limit = { text: 'Claude’s usage limit is reached.', cause: 'usage_limit', harness: 'claude' }
    expect(failed({ ...limit, reset_at: now + 600, hint: "wait for the reset, or add another harness to this tier's pool" })).toMatchObject({ passes: true, why: expect.stringMatching(/^It lifts at .*, in 10m\. Another planner/) })
    expect(failed({ ...limit, reset_at: now - 1 }).why).toBe('It has lifted since.')
  })

  it('is said of a planning that was cut off, and of a plan that cannot be read', () => {
    expect(noPlan({ state: 'stopped', failure: { text: 'The planning was cut off: its process is gone.', code: null, hint: 'the computer went to sleep' } }, now).why).toBe('The computer went to sleep.')
    expect(noPlan({ state: 'unknown', error: 'no such file' }, now)).toEqual({ text: 'forge cannot read this plan.', passes: false, words: 'no such file' })
    // An older forge says no more than that it failed.
    expect(noPlan({ state: 'failed' }, now).text).toBe('The planning ended without a plan.')
  })
})
