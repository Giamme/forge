// The runs around a run, from the run list and the plans being made.
import { expect, it } from 'vitest'
import { runSummary } from '@/test/runs'
import { chainOf } from './chain'
import type { Plan } from './plans'

const done = { counts: { MERGED: 2 }, task_count: 2 }
const link = (key: string) => ({ key, run_id: null, path: `/plans/${key}` })
const planning = (key: string, from: string, state: Plan['state'] = 'planning'): Plan => ({
  key,
  app: true,
  plan_dir: `/plans/${key}`,
  state,
  goal: 'Receipts',
  follows: { key: from, plan_dir: `/plans/${from}`, goal: 'Carts', stage: 2 },
})

it('names the run before it and the newest after it', () => {
  const first = runSummary({ key: 'a', goal: 'Carts', ...done, landed: { branch: 'main', at: 1 } })
  const second = runSummary({ key: 'b', goal: 'Orders', ...done, after: link('a'), created: 10 })
  const third = runSummary({ key: 'c', goal: 'Refunds', counts: { PENDING: 1 }, task_count: 1, approval: 'waiting', after: link('a'), created: 20 })
  const runs = [third, second, first]
  expect(chainOf(first, runs, [])).toEqual({ before: null, then: { key: 'c', title: 'Refunds', state: 'planned', landed: false } })
  expect(chainOf(second, runs, [])).toEqual({ before: { key: 'a', title: 'Carts', state: 'finished', landed: true }, then: null })
  // What was merged on a server is not in the user's own branch yet: taking in what goes on from it brings it too.
  expect(chainOf(second, [runSummary({ ...first, landed: { branch: 'origin/main', at: null, remote: true } }), second], []).before?.landed).toBe(false)
  // One whose planning failed goes on from nothing.
  expect(chainOf(first, [{ ...third, approval: 'failed' }, second, first], []).then?.key).toBe('b')
  // A run that is gone has no page to name.
  expect(chainOf(second, [second], [])).toEqual({ before: null, then: null })
})

it('has a plan from the moment it is asked for, which the run list has not', () => {
  const first = runSummary({ key: 'a', ...done })
  expect(chainOf(first, [first], [planning('p', 'x'), planning('q', 'a')]).then).toEqual({ key: 'q', title: 'Receipts', state: 'planning', landed: false })
  expect(chainOf(first, [first], [planning('q', 'a', 'failed')]).then).toBeNull()
})
