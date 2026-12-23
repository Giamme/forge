// @vitest-environment node
// What a task's page tells first: which task, what happened to it, its tries and the ways on.
import { describe, expect, it } from 'vitest'
import { execution, runDetail, task } from '@/test/runs'
import type { Task, TaskDetail, TrailEntry } from './forge'
import { lastReview, storyOf, taskToShow, triesOf, waysOn } from './task-story'

const NOW = 1_765_901_000
const trail = (attempt: number, verdict: string | null, over: Partial<TrailEntry> = {}): TrailEntry => ({ attempt, dwarf: 'sonnet:medium', verdict, findings: null, worst: null, reason: 'first', executions: [], ...over })
const step = (role: string, attempt: number, from: number, over: Partial<Task['executions'][number]> = {}) =>
  execution({ id: `${role}-${attempt}`, role, attempt, started: NOW - from, ended: NOW - from + 10, state: 'done', exit_code: 0, verdict: null, ...over })

describe('the task a run is about', () => {
  const of = (...tasks: Task[]) => taskToShow(runDetail({ tasks }))?.id ?? null

  it('is the one that asks, then the one that broke, then the one at work, then the one that starts again', () => {
    const [done, works, broke, asks] = [task({ id: 'done' }), task({ id: 'works', status: 'RUNNING' }), task({ id: 'broke', status: 'ERROR' }), task({ id: 'asks', status: 'NEEDS_DECISION' })]
    expect(of(done, works, broke, asks)).toBe('asks')
    expect(of(done, works, broke)).toBe('broke')
    expect(of(done, works)).toBe('works')
    expect(of(done, task({ id: 'again', status: 'PENDING', attempts_total: 1 }))).toBe('again')
    expect(of(done, task({ id: 'waits', status: 'PENDING', attempt: null, attempts_total: 0 }))).toBeNull()
  })
})

describe('what happened to a task', () => {
  it('is told in a sentence, with the last words of what broke', () => {
    expect(storyOf(task({ status: 'ERROR', stopped: { why: 'error', said: 'segmentation fault' } }), NOW)).toEqual({ text: 'It stopped with an error.', words: 'segmentation fault' })
    expect(storyOf(task({ status: 'FAIL', attempts_total: 3, stopped: { why: 'same', said: 'The rounding is right as it is' } }), NOW).text).toBe(
      'It changed nothing new on the last of its 3 tries. Its model said: “The rounding is right as it is.”',
    )
    expect(storyOf(task({ status: 'FAIL', attempts_total: 1, attempt: 1, stopped: { why: 'empty' } }), NOW).text).toBe('It ended without changing anything. Its work may be in the code already.')
    expect(storyOf(task({ status: 'CONFLICT', stopped: { why: 'conflict', files: ['a.py'] } }), NOW).text).toBe('It is ready, but work merged before it changed the same lines. In a.py.')
    expect(storyOf(task({ status: 'MERGED', attempt: 1, attempts_total: 1 }), NOW).text).toBe('It passed its review and is merged.')
    expect(storyOf(task({ status: 'MERGED', attempt: 3, attempts_total: 3 }), NOW).text).toBe('It passed its review on try 3, and is merged.')
    expect(storyOf(task({ status: 'MERGED', accepted: true }), NOW).text).toBe('It is merged as it was, over what its review found.')
    expect(storyOf(task({ status: 'MERGED', accepted: true, unchanged: true }), NOW).text).toBe('It had nothing to change, and was taken as done.')
    const kept = { actor: 'ui', at: 1, chars: 10, text: 'round once,\nat the end' }
    expect(storyOf(task({ status: 'MERGED', attempt: 1, attempts_total: 1, steer_waiting: [kept] }), NOW).text).toBe(
      'It passed its review and is merged. It never read what was kept for its next try: “round once, at the end”.',
    )
    expect(storyOf(task({ status: 'MERGED', attempt: 1, attempts_total: 1, steer_waiting: [kept, kept] }), NOW).text).toContain('It never read the 2 messages kept for its next try.')
  })

  it('names what it waits for, and what it does now', () => {
    const all = [task({ id: 'cart', status: 'FAIL' }), task({ id: 'coupons', status: 'PENDING' })]
    expect(storyOf(task({ id: 'orders', status: 'BLOCKED', deps: ['cart', 'coupons'] }), NOW, all).text).toBe('It waits for cart and coupons. cart stopped.')
    expect(storyOf(task({ status: 'PENDING', waiting: { kind: 'overlap', on: ['cart'] } }), NOW, all).text).toBe('It waits for cart, for they change the same files.')
    expect(storyOf(task({ status: 'PENDING', waiting: { kind: 'slot', running: 4, max_parallel: 4 } }), NOW).text).toBe('Waits for room: 4 of 4 at work.')
    const call = { kind: 'command', command: 'pytest -q', tool: null, started: NOW - 5, check: 'test' }
    const now = { role: 'dwarf', execution: 'e', attempt: 1, phase: 'model', phase_started: NOW, started: NOW, last_output_at: NOW - 600, call }
    expect(storyOf(task({ status: 'RUNNING', now }), NOW)).toEqual({ text: 'Runs the tests (5s). Its log is quiet for 10 min.', words: 'pytest -q' })
  })
})

describe('the tries of a task', () => {
  it('are told the newest first: how each ended, its time and the sessions to read', () => {
    const found = { P0: 0, P1: 1, P2: 1, P3: 0, unlabelled: 0, plausible: 0, confirmed: 2, worst: 'P1' as const }
    const tried = triesOf(
      task({
        status: 'FAIL',
        attempts_total: 3,
        stopped: { why: 'empty' },
        trail: [trail(1, 'FAIL', { findings: found }), trail(2, null), trail(3, null, { dwarf: 'opus:high' })],
        executions: [step('dwarf', 1, 900), step('qa', 1, 880), step('dwarf', 2, 700, { timed_out: true, exit_code: 124 }), step('dwarf', 3, 500)],
      }),
      NOW,
    )
    expect(tried.map((t) => [t.n, t.spec, t.lamp, t.words, t.findings, t.time])).toEqual([
      [3, 'opus:high', 'red', 'changed nothing', 0, 10],
      [2, 'sonnet:medium', 'red', 'ran out of time', 0, 10],
      [1, 'sonnet:medium', 'red', 'failed its review', 2, 20],
    ])
    expect([tried[2].dwarf, tried[2].qa, tried[0].qa]).toEqual(['dwarf-1', 'qa-1', null])
  })

  it('say of one that changed nothing whether there was anything of it before', () => {
    const last = (over: Partial<Task>) => triesOf(task({ status: 'FAIL', trail: [trail(2, null)], executions: [step('dwarf', 2, 90)], ...over }), NOW)[0]
    expect(last({ stopped: { why: 'empty' } })).toMatchObject({ lamp: 'red', words: 'changed nothing' })
    expect(last({ stopped: { why: 'same' } })).toMatchObject({ lamp: 'red', words: 'changed nothing new' })
    // Taken as done, it is no fault any more.
    expect(last({ status: 'MERGED', accepted: true, unchanged: true })).toMatchObject({ lamp: 'off', words: 'changed nothing' })
  })

  it('say what the one at work does, and what stopped one that has no verdict', () => {
    const one = (over: Partial<Task>, ...steps: Task['executions']) => triesOf(task({ trail: [trail(1, null)], executions: steps, ...over }), NOW)[0]
    expect(one({ status: 'RUNNING' }, step('dwarf', 1, 90, { state: 'running', ended: null }))).toMatchObject({ lamp: 'amber', words: 'is at work', time: 90 })
    expect(one({ status: 'RUNNING' }, step('dwarf', 1, 90), step('qa', 1, 20, { state: 'running', ended: null })).words).toBe('is in review')
    expect(one({ status: 'INFRA' }, step('dwarf', 1, 90, { infra_class: 'usage_limit', exit_code: 1 }))).toMatchObject({ lamp: 'hollow-amber', words: 'was stopped by the provider' })
    expect(one({ status: 'NEEDS_INPUT' }, step('dwarf', 1, 90))).toMatchObject({ lamp: 'hollow-red', words: 'asked a question' })
    expect(one({ status: 'NEEDS_DECISION', attempts: [{ attempt: 1, status: 'FAIL', infra: null }] }, step('dwarf', 1, 90))).toMatchObject({ lamp: 'red', words: 'changed nothing' })
    expect(one({ status: 'INTERRUPTED' }, step('dwarf', 1, 90, { state: 'orphaned', ended: null, exit_code: null })).words).toBe('was cut off')
  })

  it('say how an earlier one ended, as forge wrote it down', () => {
    const ended = (status: string) =>
      triesOf(task({ status: 'RUNNING', trail: [trail(1, null)], attempts: [{ attempt: 1, status, infra: null }], executions: [step('dwarf', 1, 90), step('dwarf', 2, 20, { state: 'running', ended: null })] }), NOW)[1]
    // Its question has its answer, so it asks for nothing.
    expect(ended('NEEDS_INPUT')).toMatchObject({ n: 1, lamp: 'off', words: 'asked a question' })
    expect(ended('BOUNCED').words).toBe('was sent back before a review')
    expect(ended('INCOMPLETE').words).toBe('left it unfinished')
    expect(ended('FAIL').words).toBe('changed nothing')
  })

  it('has the merge of a conflict as a line of its own', () => {
    const merge = (over: Partial<Task>) =>
      triesOf(task({ trail: [trail(1, 'PASS')], executions: [step('dwarf', 1, 900), step('dwarf', 1, 100, { id: 'fix', purpose: 'merge' }), step('qa', 1, 80, { id: 'read', purpose: 'merge' })], ...over }), NOW)
    expect(merge({}).map((t) => [t.key, t.words, t.time])).toEqual([
      ['merge', 'settled a conflict', 20],
      ['1', 'passed its review', 10],
    ])
    expect(merge({})[0]).toMatchObject({ n: null, dwarf: 'fix', qa: 'read' })
    expect(merge({ status: 'CONFLICT' })[0]).toMatchObject({ lamp: 'red', words: 'could not settle the conflict' })
  })
})

describe('the ways on for a task that stopped', () => {
  it('are the ones forge takes', () => {
    expect(waysOn(task({ status: 'FAIL', attempts_total: 2 }))).toEqual(['retry', 'dwarf', 'accept'])
    expect(waysOn(task({ status: 'FAIL', stopped: { why: 'same' } }))).toEqual(['retry', 'dwarf', 'accept'])
    expect(waysOn(task({ status: 'FAIL', stopped: { why: 'empty' } }))).toEqual(['retry', 'dwarf', 'as-done'])
    expect(waysOn(task({ status: 'ERROR' }))).toEqual(['retry', 'dwarf'])
    expect(waysOn(task({ status: 'CONFLICT' }))).toEqual(['retry'])
    expect(waysOn(task({ status: 'PENDING', waiting: { kind: 'escalation' } }))).toEqual(['retry', 'dwarf'])
    // What a person has to decide has its own keys.
    expect(waysOn(task({ status: 'NEEDS_DECISION', waiting: { kind: 'escalation' } }))).toEqual([])
    for (const status of ['MERGED', 'RUNNING', 'PENDING', 'BLOCKED', 'NEEDS_INPUT', 'INFRA', 'INTERRUPTED']) expect(waysOn(task({ status, waiting: null }))).toEqual([])
  })
})

describe('what the last review found', () => {
  const finding = { severity: 'P1', status: 'CONFIRMED', location: 'a.py:4', line: 4, summary: 'x', facts: null, text: 'x' } as const
  const review = (attempt: number, verdict: string | null, n: number, kind = 'primary') => ({ kind, execution: `qa-${attempt}`, attempt, spec: null, verdict, state: 'done', findings: Array(n).fill(finding), tests: null })
  const detail = (...reviews: ReturnType<typeof review>[]) => ({ reviews }) as unknown as TaskDetail

  it('is the newest review with a verdict, whatever came after it', () => {
    expect(lastReview(detail(review(1, 'FAIL', 4), review(2, 'FAIL', 3), review(3, null, 0)))).toMatchObject({ title: 'What its last review found', review: { attempt: 2 } })
    expect(lastReview(detail(review(1, 'FAIL', 4), review(2, 'PASS', 1), review(2, 'FAIL', 5, 'shadow')))).toMatchObject({ title: 'What its review noted' })
    expect(lastReview(detail(review(1, 'FAIL', 4), review(2, 'PASS', 0)))).toBeNull()
    expect(lastReview(undefined)).toBeNull()
  })
})
