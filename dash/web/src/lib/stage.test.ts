// The stage of a run (Z12) from its state alone.
import { describe, expect, it } from 'vitest'
import { partsIn } from '@/test/runs'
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
    expect(stageOf(run({ task_count: 3, counts: { PENDING: 3 }, at_work: { command: 'run', at: 1 } }))).toEqual({ stage: 'work', note: '0/3', alert: false })
    // It was stopped, and can go on: nothing of it broke.
    expect(stageOf(run({ task_count: 3, counts: { MERGED: 1, INTERRUPTED: 1, PENDING: 1 } }))).toEqual({ stage: 'work', note: '1/3', alert: false })
    // A question stops one task: the bar is red once nothing works beside it.
    expect(stageOf(run({ task_count: 3, counts: { MERGED: 1, NEEDS_INPUT: 1, RUNNING: 1 } })).alert).toBe(false)
    expect(stageOf(run({ task_count: 3, counts: { MERGED: 2, NEEDS_INPUT: 1 } })).alert).toBe(true)
    expect(stageOf(run({ task_count: 3, counts: { MERGED: 2, FAIL: 1 } }))).toEqual({ stage: 'work', note: '2/3', alert: true })
  })

  it('is an alert when a part of a task broke, or asks with nothing at work beside it', () => {
    const split = (parts: Record<string, string>, over = {}) => {
      const task_statuses = [{ id: 'cart', status: 'BLOCKED', difficulty: null, title: 'cart', accepted: false }]
      return stageOf(run({ task_count: 3, counts: { MERGED: 2, BLOCKED: 1 }, task_statuses, decomposition: partsIn(parts), ...over }))
    }
    expect(split({ 'cart/cart-code': 'FAIL' })).toEqual({ stage: 'work', note: '2/3', alert: true })
    expect(split({ 'cart/cart-code': 'NEEDS_INPUT' }).alert).toBe(true)
    expect(split({ 'cart/cart-code': 'NEEDS_INPUT' }, { counts: { MERGED: 1, BLOCKED: 1, RUNNING: 1 } }).alert).toBe(false)
    expect(split({ 'cart/cart-code': 'MERGED', 'cart/cart-tests': 'PENDING' }).alert).toBe(false)
  })

  it('counts the tasks it is told of when task_count is behind', () => {
    expect(stageOf(run({ task_count: 2, counts: { MERGED: 2, RUNNING: 1 } })).note).toBe('2/3')
  })

  it('is Review once every task is done, until forge took the work into a branch', () => {
    const done = { task_count: 2, counts: { MERGED: 1, NOCHANGES: 1 } }
    expect(stageOf(run(done))).toEqual({ stage: 'review', note: 'to review', alert: false })
    expect(stageOf(run({ ...done, verification_status: 'RUNNING' }))).toEqual({ stage: 'review', note: 'checking', alert: false })
    expect(stageOf(run({ ...done, verification_status: 'FAIL' }))).toEqual({ stage: 'review', note: 'checks fail', alert: true })
    expect(stageOf(run({ ...done, verification_status: 'INTERRUPTED' }))).toEqual({ stage: 'review', note: 'checks stopped', alert: false })
    expect(stageOf(run({ ...done, final_review: 'FAIL' }))).toEqual({ stage: 'review', note: 'failed', alert: true })
    expect(stageOf(run({ ...done, final_review: 'UNKNOWN' }))).toEqual({ stage: 'review', note: 'no clear verdict', alert: false })
    expect(stageOf(run({ ...done, final_review: 'ACCEPTED' }))).toEqual({ stage: 'shipped', note: 'to take in', alert: false })
    expect(stageOf(run({ ...done, verification_status: 'PASS', final_review: 'PASS' }))).toEqual({ stage: 'shipped', note: 'to take in', alert: false })
    expect(stageOf(run({ ...done, verification_status: 'PASS', landed: { branch: 'main', at: 1 } }))).toEqual({ stage: 'shipped', alert: false })
  })

  it('goes on while another run does from its work, whatever its checks said, until that is in a branch', () => {
    const followed = { task_count: 1, counts: { MERGED: 1 }, verification_status: 'FAIL', followed_by: [{ key: 'k2', run_id: null }] }
    expect(stageOf(run(followed))).toEqual({ stage: 'review', note: 'goes on', alert: false })
    expect(stageOf(run({ ...followed, landed: { branch: 'main', at: 1 } }))).toEqual({ stage: 'shipped', alert: false })
    expect(stageOf(run({ ...followed, followed_by: [] })).alert).toBe(true)
  })

  it('is Shipped, with what stood in the way, once a try to take it in came to nothing', () => {
    const tried = (state: string, over = {}) => stageOf(run({ task_count: 1, counts: { MERGED: 1 }, verification_status: 'PASS', not_taken: { branch: 'main', state, at: 1 }, ...over }), 3)
    expect(['conflict', 'refused', 'checks'].map((state) => tried(state))).toEqual(['conflicts', 'git refused', 'checks fail'].map((note) => ({ stage: 'shipped', note, alert: true })))
    expect(tried('moved')).toEqual({ stage: 'shipped', note: 'to take in again', alert: false })
    expect(tried('review')).toEqual({ stage: 'review', note: 'not reviewed', alert: false }) // its review never took place
    expect(tried('review', { final_review: 'FAIL' })).toEqual({ stage: 'review', note: 'failed', alert: true })
    expect(tried('checks', { landed: { branch: 'main', at: 2 } })).toEqual({ stage: 'shipped', alert: false })
  })

  it('says which command works on the whole of a run that is done', () => {
    const at = (command: string) => stageOf(run({ task_count: 1, counts: { MERGED: 1 }, landed: { branch: 'main', at: 1 }, at_work: { command, at: 1 } })).note
    expect(['run', 'verify', 'review', 'integrate'].map(at)).toEqual(['checking', 'checking', 'under review', 'taking it in'])
  })

  it('says of a run that changed nothing that there is nothing to review or to take in', () => {
    const done = { task_count: 1, counts: { NOCHANGES: 1 } }
    const nothing = { stage: 'review', note: 'changed nothing', alert: false }
    expect(stageOf(run(done), 0)).toEqual(nothing)
    expect(stageOf(run({ ...done, final_review: 'PASS' }), 0)).toEqual(nothing)
    expect(stageOf(run({ ...done, final_review: 'PASS', final_review_outdated: true }), 0)).toEqual(nothing)
    // What stands in the way comes first, and a change of one file is one.
    expect(stageOf(run({ ...done, verification_status: 'FAIL' }), 0).note).toBe('checks fail')
    expect(stageOf(run({ ...done, final_review: 'FAIL' }), 0).note).toBe('failed')
    expect(stageOf(run(done), 1).note).toBe('to review')
  })

  it('is Review again when work merged after the final review', () => {
    const done = { task_count: 2, counts: { MERGED: 2 }, verification_status: 'PASS' }
    expect(stageOf(run({ ...done, final_review: 'PASS', final_review_outdated: true }))).toEqual({ stage: 'review', note: 'review outdated', alert: false })
    expect(stageOf(run({ ...done, final_review: 'FAIL', final_review_outdated: true }))).toEqual({ stage: 'review', note: 'review outdated', alert: false })
    expect(stageOf(run({ ...done, final_review: 'PASS', final_review_outdated: false }))).toEqual({ stage: 'shipped', note: 'to take in', alert: false })
  })
})
