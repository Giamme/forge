// The stage of a run (Z12) from its state alone.
import { describe, expect, it } from 'vitest'
import { stageOf } from './stage'

const run = (over: Partial<Parameters<typeof stageOf>[0]> = {}): Parameters<typeof stageOf>[0] => ({
  goal: 'Add auth',
  counts: {},
  task_count: 0,
  verification_status: null,
  approval: undefined,
  final_review: null,
  final_review_outdated: null,
  ...over,
})

describe('stageOf', () => {
  it('is Goal with no goal and no task, Plan while the planner works', () => {
    expect(stageOf(run({ goal: null }))).toEqual({ stage: 'goal', alert: false })
    expect(stageOf(run({ goal: '  ' }))).toEqual({ stage: 'goal', alert: false })
    expect(stageOf(run())).toEqual({ stage: 'plan', note: 'planning', alert: false })
  })

  it('is Approval while the plan waits for the user', () => {
    expect(stageOf(run({ task_count: 6, counts: { PENDING: 6 }, approval: 'waiting' }))).toEqual({ stage: 'approval', note: 'waits for you', alert: false })
  })

  it('is Work with how many tasks are done, an alert when one stopped', () => {
    expect(stageOf(run({ task_count: 8, counts: { MERGED: 4, PASS: 1, RUNNING: 2, PENDING: 1 } }))).toEqual({ stage: 'work', note: '5/8', alert: false })
    expect(stageOf(run({ task_count: 3, counts: { PENDING: 3 } }))).toEqual({ stage: 'work', note: '0/3', alert: false })
    expect(stageOf(run({ task_count: 3, counts: { MERGED: 1, NEEDS_INPUT: 1, RUNNING: 1 } })).alert).toBe(true)
    expect(stageOf(run({ task_count: 3, counts: { MERGED: 2, FAIL: 1 } }))).toEqual({ stage: 'work', note: '2/3', alert: true })
  })

  it('counts the tasks it is told of when task_count is behind', () => {
    expect(stageOf(run({ task_count: 2, counts: { MERGED: 2, RUNNING: 1 } })).note).toBe('2/3')
  })

  it('is Review once every task is done, until the final review passes', () => {
    const done = { task_count: 2, counts: { MERGED: 1, NOCHANGES: 1 } }
    expect(stageOf(run(done))).toEqual({ stage: 'review', note: 'to review', alert: false })
    expect(stageOf(run({ ...done, verification_status: 'RUNNING' }))).toEqual({ stage: 'review', note: 'verifying', alert: false })
    expect(stageOf(run({ ...done, verification_status: 'FAIL' }))).toEqual({ stage: 'review', note: 'verification failed', alert: true })
    expect(stageOf(run({ ...done, final_review: 'FAIL' }))).toEqual({ stage: 'review', note: 'fail', alert: true })
    expect(stageOf(run({ ...done, verification_status: 'PASS', final_review: 'PASS' }))).toEqual({ stage: 'shipped', alert: false })
  })

  it('is Review again when work merged after the final review', () => {
    const done = { task_count: 2, counts: { MERGED: 2 }, verification_status: 'PASS' }
    expect(stageOf(run({ ...done, final_review: 'PASS', final_review_outdated: true }))).toEqual({ stage: 'review', note: 'review outdated', alert: false })
    expect(stageOf(run({ ...done, final_review: 'FAIL', final_review_outdated: true }))).toEqual({ stage: 'review', note: 'review outdated', alert: false })
    expect(stageOf(run({ ...done, final_review: 'PASS', final_review_outdated: false }))).toEqual({ stage: 'shipped', alert: false })
  })
})
