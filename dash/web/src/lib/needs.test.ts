import { describe, expect, it } from 'vitest'
import { partsIn, runSummary } from '@/test/runs'
import { failedPlans, inAll, isAside, itemsOf, needsOf, stoppedOnYou, waitsOnYou } from './needs'
import type { Plan } from './plans'

const now = 1_765_900_600
const waiting = (status: string) => ({ id: status, status, difficulty: 'easy', title: status, accepted: false })

describe('what waits for you', () => {
  it('counts every task that waits, by kind, and the plans at their approval', () => {
    const runs = [
      runSummary({ task_statuses: [waiting('NEEDS_INPUT'), waiting('NEEDS_INPUT'), waiting('RUNNING')] }),
      runSummary({ task_statuses: [waiting('NEEDS_DECISION'), waiting('EXTERNAL')] }),
      runSummary({ approval: 'waiting', updated: now - 60, counts: { PENDING: 2 }, task_statuses: [] }),
      runSummary({ updated: now - 60, counts: { MERGED: 1, FAIL: 1 }, task_statuses: [] }),
    ]
    expect(needsOf(runs, now)).toEqual({ question: 2, decision: 1, step: 1, stopped: 1, plan: 1 })
    expect(inAll(needsOf(runs, now))).toBe(6)
  })

  it('counts what a part of a task asks, and has its run', () => {
    const run = (parts: Record<string, string>, status = 'BLOCKED') => runSummary({ updated: now - 60, counts: { [status]: 1 }, task_count: 1, task_statuses: [{ ...waiting(status), id: 'cart' }], decomposition: partsIn(parts) })
    const asks = run({ 'cart/cart-code': 'NEEDS_INPUT', 'cart/cart-tests': 'NEEDS_DECISION' })
    expect(needsOf([asks], now)).toEqual({ question: 1, decision: 1, step: 0, stopped: 0, plan: 0 })
    expect(itemsOf([asks], now, {}, []).waiting).toEqual([asks])
    expect(itemsOf([asks], now, {}, [], 'step').waiting).toEqual([])
    // One that broke stopped its run; once the task is in, that is over.
    expect(needsOf([run({ 'cart/cart-code': 'FAIL' })], now)).toMatchObject({ question: 0, stopped: 1 })
    expect(inAll(needsOf([run({ 'cart/cart-code': 'NEEDS_INPUT' }, 'MERGED')], now))).toBe(0)
  })

  it('has a run that stopped before its work was done, for three days, unless it was put aside', () => {
    const day = 86_400
    const stopped = runSummary({ updated: now - day, counts: { MERGED: 1, INTERRUPTED: 1 } })
    expect(stoppedOnYou(stopped, now)).toBe(true)
    expect(stoppedOnYou({ ...stopped, updated: now - 4 * day }, now)).toBe(false)
    expect(stoppedOnYou({ ...stopped, counts: { MERGED: 2 }, verification_status: 'FAIL' }, now)).toBe(true)
    // Its work is in a branch, or another run took it up.
    const wrong = { ...stopped, counts: { MERGED: 2 }, verification_status: 'FAIL' }
    expect(stoppedOnYou({ ...wrong, landed: { branch: 'main', at: 1 } }, now)).toBe(false)
    expect(stoppedOnYou({ ...wrong, followed_by: [{ key: 'k2', run_id: null }] }, now)).toBe(false)
    // At work, finished, asking, or not the user's to go on with.
    expect(stoppedOnYou({ ...stopped, at_work: { command: 'run', at: now } }, now)).toBe(false)
    expect(stoppedOnYou({ ...stopped, counts: { MERGED: 2 } }, now)).toBe(false)
    expect(stoppedOnYou({ ...stopped, counts: { FAIL: 1, NEEDS_INPUT: 1 } }, now)).toBe(false)
    expect(stoppedOnYou({ ...stopped, kind: 'solo' }, now)).toBe(false)
    expect(stoppedOnYou({ ...stopped, parent: { key: 'p', task: 't', run_id: null, path: '/p' } }, now)).toBe(false)
    // Put aside, it comes back once the run changes.
    const aside = { [stopped.key]: now - day }
    expect(stoppedOnYou(stopped, now, aside)).toBe(false)
    expect(needsOf([stopped], now, aside).stopped).toBe(0)
    expect(stoppedOnYou({ ...stopped, updated: now - day + 1 }, now, aside)).toBe(true)
    expect(isAside(aside)).toBe(true)
    expect([null, [], 'x', { k1: 'x' }].map(isAside)).toEqual([false, false, false, false])
  })

  it('has a goal that came to no plan, for three days, and once when the run list has it too', () => {
    const plan = (key: string, state: Plan['state'], days: number): Plan => ({ key, app: true, plan_dir: `/plans/${key}`, state, made: now - days * 86_400 })
    const failed = failedPlans([plan('a', 'failed', 0), plan('b', 'stopped', 2), plan('c', 'failed', 4), plan('d', 'planning', 0), plan('e', 'waiting', 0)], now)
    expect(failed.map((p) => p.key)).toEqual(['a', 'b'])
    expect(failedPlans(undefined, now)).toEqual([])
    const listed = runSummary({ key: 'a', approval: 'failed', updated: now - 60, counts: { PENDING: 2 }, task_statuses: [] })
    expect(needsOf([listed], now, {}, failed)).toMatchObject({ stopped: 0, plan: 2 })
    expect(needsOf([{ ...listed, key: 'other' }], now, {}, failed)).toMatchObject({ stopped: 1, plan: 2 })
  })

  it('tells one kind from another', () => {
    expect(waitsOnYou('NEEDS_INPUT')).toBe(true)
    expect(waitsOnYou('NEEDS_INPUT', 'decision')).toBe(false)
    expect(waitsOnYou('RUNNING')).toBe(false)
  })
})
