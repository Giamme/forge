// @vitest-environment node
// Splitting a task into parts: which tasks forge takes for it, what is said while a planner reads one, and what came of it.
import { describe, expect, it } from 'vitest'
import { beingSplit, execution, partTask, runDetail, splitOver, splitTask, task } from '@/test/runs'
import type { RunDetail, Task } from './forge'
import { withParts } from './parts'
import { atWorkOn, maySplit, splitOf, splittingNow, splittingText, whyNoParts } from './splits'

const NOW = 1_765_901_000

describe('a task that a planner can split', () => {
  const failed = (over: Partial<Task> = {}) => task({ id: 'cart', status: 'FAIL', merged_at: null, ...over })
  const may = (one: Task, over: Partial<RunDetail> = {}) => maySplit(runDetail({ tasks: [one], ...over }), one)

  it('is one that stopped by itself, or that waits for a decision', () => {
    expect(['NEEDS_DECISION', 'FAIL', 'TIMEOUT', 'UNKNOWN'].map((status) => may(failed({ status })))).toEqual([true, true, true, true])
    expect(['MERGED', 'RUNNING', 'PENDING', 'NEEDS_INPUT', 'CONFLICT', 'ERROR', 'INFRA', 'SPLITTING'].filter((status) => may(failed({ status })))).toEqual([])
  })

  it('is none that had nothing to change, that a person or a script does, or that has parts already', () => {
    expect(may(failed({ stopped: { why: 'empty', said: null } }))).toBe(false)
    expect(may(failed({ dwarf: 'external' }))).toBe(false)
    expect(may(failed({ dwarf: 'script' }))).toBe(false)
    expect(may(splitTask([partTask('cart-code')], { status: 'FAIL' }))).toBe(false)
  })

  it('is one of a run by a plan, as deep and as many as the run may have them', () => {
    expect(may(failed(), { kind: 'solo' })).toBe(false)
    expect(may(failed(), { removed: { name: 'Fractal', since: '0.23', note: 'gone' } })).toBe(false)
    const [, part, partOfPart] = withParts([splitTask([splitTask([partTask('money', { status: 'FAIL' })], { id: 'cart-code', status: 'FAIL', decomposition: undefined })])])
    expect(part.id).toBe('cart/cart-code')
    expect(may(part)).toBe(true)
    expect(partOfPart).toBeUndefined()
    expect(may(task({ id: 'cart/cart-code/money', status: 'FAIL' }))).toBe(false)
    const limits = (over: object, subtasks = 0) => ({ decomposition: { limits: { depth: 2, children: 6, nodes: 24, frozen: true, ...over }, split: 1, subtasks, statuses: [] } })
    expect(may(task({ id: 'cart/cart-code/money', status: 'FAIL' }), limits({ depth: 3 }))).toBe(true)
    expect(may(failed(), limits({ depth: 0 }))).toBe(false)
    expect(may(failed(), limits({}, 22))).toBe(true)
    expect(may(failed(), limits({}, 23))).toBe(false)
  })
})

describe('a task that a planner reads', () => {
  it('has its clock, or what its parts wait for', () => {
    const at = { planner: 'opus:high', at: NOW - 75, waits: null }
    expect(splittingNow(at, NOW)).toBe('1m15s')
    expect(splittingText(at, NOW)).toBe('The planner reads it, to split it into parts (1m15s).')
    // A run that splits by itself, and has not written down since when.
    expect(splittingNow({ ...at, at: null }, NOW)).toBeUndefined()
    expect(splittingText({ ...at, at: null }, NOW)).toBe('The planner reads it, to split it into parts.')
    expect(splittingNow({ ...at, waits: 'verify' }, NOW)).toBe('its parts wait for the checks')
    expect(splittingText({ ...at, waits: 'verify' }, NOW)).toBe('Its parts are ready, and wait for the checks.')
    expect(splittingText({ ...at, waits: 'integrate' }, NOW)).toBe('Its parts are ready, and wait for the run to be taken in.')
    expect(splittingText({ ...at, waits: 'new-command' }, NOW)).toBe('Its parts are ready, and wait for what forge does on the run now.')
  })

  it('is one of a run at a time that you asked for', () => {
    expect(atWorkOn(runDetail({ split: splitOver() }))).toBe('cart')
    expect(atWorkOn(runDetail({ split: splitOver({ state: 'whole' }) }))).toBeNull()
    expect(atWorkOn(runDetail())).toBeNull()
  })
})

describe('what came of a split', () => {
  const cart = (over: Partial<Task> = {}) => task({ id: 'cart', status: 'NEEDS_DECISION', executions: [], ...over })
  const whole = splitOver({ state: 'whole', text: 'Its pieces all change the same function.' })

  it('stays with the task it was asked for, until the task goes on', () => {
    expect(splitOf({ split: whole }, cart())).toBe(whole)
    expect(splitOf({ split: whole }, cart({ id: 'orders' }))).toBeNull()
    expect(splitOf({}, cart())).toBeNull()
    expect(splitOf({ split: whole }, cart({ executions: [execution({ started: whole.at - 60 })] }))).toBe(whole)
    expect(splitOf({ split: whole }, cart({ executions: [execution({ started: whole.at + 60 })] }))).toBeNull()
  })

  it('says nothing beside the parts themselves, nor while a planner reads it', () => {
    expect(splitOf({ split: splitOver() }, beingSplit())).toBeNull()
    expect(splitOf({ split: splitOver({ state: 'split', parts: 2 }) }, cart())).toBeNull()
    // Asked again, by the run itself: that one is told by its clock.
    expect(splitOf({ split: whole }, beingSplit())).toBeNull()
  })

  it('is why there are no parts, with what helps', () => {
    const failure = { text: "Claude's usage limit is reached.", cause: 'usage_limit', harness: 'claude', reset_at: NOW + 3600 }
    expect(whyNoParts(splitOver({ state: 'failed', text: failure.text, failure }), NOW)).toMatchObject({
      text: 'cart was not split into parts.',
      passes: true,
      why: expect.stringMatching(/^Claude's usage limit is reached\. It lifts at \S+, in 1h00m\. Another planner can do it\.$/),
    })
    const broke = { text: 'Claude stopped with an error.', cause: 'error', harness: 'claude', words: 'Error: out of memory' }
    expect(whyNoParts(splitOver({ state: 'failed', text: broke.text, failure: broke }), NOW)).toMatchObject({ passes: false, why: 'Claude stopped with an error.', words: 'Error: out of memory' })
    const noPlan = { text: 'The planner answered, but wrote no plan.', cause: 'no_plan', said: 'I need to know more.' }
    expect(whyNoParts(splitOver({ state: 'failed', failure: noPlan }), NOW)).toMatchObject({ why: 'The planner answered, but wrote no plan. Another planner may see how to divide it.', said: 'I need to know more.' })
  })

  it('is no failure of the planner when the task went on, or when it was ended', () => {
    expect(whyNoParts(splitOver({ state: 'refused', text: 'cart went on in the meantime.' }), NOW)).toEqual({ text: 'cart was not split into parts.', passes: true, why: 'cart went on in the meantime.', words: undefined })
    expect(whyNoParts(splitOver({ state: 'stopped' }), NOW)).toEqual({ text: 'The planner was cut off before it split cart.', passes: true })
    // forge itself broke: its last words say why.
    expect(whyNoParts(splitOver({ state: 'failed', text: 'forge could not split it.', words: 'No space left on device' }), NOW)).toEqual({
      text: 'cart was not split into parts.',
      passes: false,
      why: 'forge could not split it.',
      words: 'No space left on device',
    })
  })
})
