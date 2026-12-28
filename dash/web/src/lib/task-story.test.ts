// @vitest-environment node
// What a task's page tells first: which task, what happened to it, its tries and the ways on.
import { describe, expect, it } from 'vitest'
import { awaiting, beingSplit, execution, partTask, runDetail, splitOver, splitTask, task } from '@/test/runs'
import type { RunSplit, Task, TaskDetail, TrailEntry } from './forge'
import { lastReview, ownWord, repairWords, stepLook, storyOf, taskToShow, triesOf, waysOn } from './task-story'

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

  it('is the part of one that was split, until all of its parts are in', () => {
    const cart = (...states: string[]) => splitTask(states.map((status, i) => partTask(`part-${i}`, { status })), { status: 'RUNNING' })
    expect(of(task({ id: 'done' }), cart('MERGED', 'RUNNING'))).toBe('cart/part-1')
    expect(of(cart('RUNNING', 'NEEDS_INPUT'))).toBe('cart/part-1')
    expect(of(cart('MERGED', 'MERGED'))).toBe('cart')
  })

  it('stays the one that you had split, from the planner to its first part at work', () => {
    const shown = (cart: Task, split: Partial<RunSplit>, ...more: Task[]) => taskToShow(runDetail({ tasks: [task({ id: 'done' }), ...more, cart], split: splitOver(split) }))?.id ?? null
    expect(shown(beingSplit(), {})).toBe('cart')
    // A question comes first; work that goes on beside it does not.
    expect(shown(beingSplit(), {}, task({ id: 'works', status: 'RUNNING' }))).toBe('cart')
    expect(shown(beingSplit(), {}, task({ id: 'asks', status: 'NEEDS_INPUT' }))).toBe('asks')
    const parts = (status: string) => splitTask([partTask('cart-code', { status }), partTask('cart-tests')], { status: status === 'PENDING' ? 'BLOCKED' : 'RUNNING' })
    expect(shown(parts('PENDING'), {})).toBe('cart')
    expect(shown(parts('PENDING'), { state: 'split', parts: 2 })).toBe('cart')
    expect(shown(parts('RUNNING'), { state: 'split', parts: 2 })).toBe('cart/cart-code')
    // Without parts it is a task like the others.
    expect(shown(task({ id: 'cart', status: 'PENDING', attempt: null, attempts_total: 0 }), { state: 'whole' })).toBeNull()
  })
})

describe('what happened to a task', () => {
  it('is told in a sentence, with the last words of what broke', () => {
    expect(storyOf(task({ status: 'ERROR', stopped: { why: 'error', said: 'segmentation fault' } }), NOW)).toEqual({ text: 'It stopped with an error.', words: 'segmentation fault' })
    expect(storyOf(task({ status: 'FAIL', attempts_total: 3, stopped: { why: 'same', said: 'The rounding is right as it is' } }), NOW).text).toBe(
      'It changed nothing new on the last of its 3 tries. Its model said: “The rounding is right as it is.”',
    )
    expect(storyOf(task({ status: 'FAIL', attempts_total: 1, attempt: 1, stopped: { why: 'empty' } }), NOW).text).toBe('It ended without changing anything. Its work may be in the code already.')
    expect(storyOf(task({ status: 'FAIL', attempts_total: 1, attempt: 1, stopped: { why: 'empty', said: 'I can do it in two ways.', asks: 'Round each line, or once?' } }), NOW).text).toBe(
      'It ended without changing anything. Its model said: “I can do it in two ways.” It asked: “Round each line, or once?”',
    )
    expect(storyOf(task({ status: 'CONFLICT', stopped: { why: 'conflict', files: ['a.py'] } }), NOW).text).toBe('It is ready, but work merged before it changed the same lines. In a.py.')
    expect(storyOf(task({ status: 'MERGED', attempt: 1, attempts_total: 1 }), NOW).text).toBe('It passed its review and is merged.')
    expect(storyOf(task({ status: 'MERGED', attempt: 3, attempts_total: 3 }), NOW).text).toBe('It passed its review on try 3, and is merged.')
    expect(storyOf(task({ status: 'MERGED', accepted: true }), NOW).text).toBe('It is merged as it was, over what its review found.')
    expect(storyOf(task({ status: 'MERGED', accepted: true, unchanged: true }), NOW).text).toBe('It had nothing to change, and was taken as done.')
    const kept = { actor: 'ui', at: 1, chars: 10, text: 'round once,\nat the end' }
    expect(storyOf(task({ status: 'MERGED', attempt: 1, attempts_total: 1, steer_waiting: [kept] }), NOW).text).toBe(
      'It passed its review and is merged. It never read what was kept for its next try: “round once, at the end.”',
    )
    expect(storyOf(task({ status: 'MERGED', attempt: 1, attempts_total: 1, steer_waiting: [kept, kept] }), NOW).text).toContain('It never read the 2 messages kept for its next try.')
  })

  it('names what it waits for, and what it does now', () => {
    const all = [task({ id: 'cart', status: 'FAIL' }), task({ id: 'coupons', status: 'PENDING' })]
    expect(storyOf(task({ id: 'orders', status: 'BLOCKED', deps: ['cart', 'coupons'] }), NOW, all).text).toBe('It waits for cart and coupons. cart stopped.')
    expect(storyOf(task({ status: 'PENDING', waiting: { kind: 'overlap', on: ['cart'] } }), NOW, all).text).toBe('It waits for cart, for they change the same files.')
    expect(storyOf(awaiting('orders', 'cart'), NOW, all).text).toBe('It waits for cart to change shop/cart.py.')
    expect(storyOf(awaiting('orders', 'cart', 'shop/cart.py', { waiting: { kind: 'owner', on: ['cart'], stopped: ['cart'] } }), NOW, all).text).toBe('It waits for cart to change shop/cart.py. cart stopped.')
    expect(storyOf(task({ status: 'PENDING', waiting: { kind: 'slot', running: 4, max_parallel: 4 } }), NOW).text).toBe('Waits for room: 4 of 4 at work.')
    const call = { kind: 'command', command: 'pytest -q', tool: null, started: NOW - 5, check: 'test' }
    const now = { role: 'dwarf', execution: 'e', attempt: 1, phase: 'model', phase_started: NOW, started: NOW, last_output_at: NOW - 600, call }
    expect(storyOf(task({ status: 'RUNNING', now }), NOW)).toEqual({ text: 'Runs the tests (5s). Its log is quiet for 10 min.', words: 'pytest -q' })
  })
})

describe('what happened to a task that nothing of its own stopped', () => {
  it('is why it was cut off, or what the provider said and when it goes on', () => {
    expect(storyOf(task({ status: 'INTERRUPTED' }), NOW).text).toBe('It was cut off, and is taken up again when the run goes on.')
    const infra = { cause: 'usage_limit', harness: 'claude', model: 'claude-opus', reset_at: NOW + 4320, detail: null, needs_you: false, hint: null }
    const stopped = (over: object) => storyOf(task({ status: 'INFRA', waiting: null, infra: { ...infra, ...over } }), NOW).text
    expect(stopped({})).toMatch(/^It was stopped by the provider\. Claude's usage limit is reached\. It lifts at .*, in 1h12m\.$/)
    expect(stopped({ reset_at: NOW - 60 })).toBe("It was stopped by the provider. Claude's usage limit stopped the run. It has lifted since.")
    expect(stopped({ needs_you: true, hint: "wait for the reset, or add another harness to this tier's pool" })).toMatch(/Claude's usage limit is reached\. It lifts at .*, in 1h12m\.$/)
    expect(stopped({ cause: 'auth', needs_you: true, hint: 'log in to claude again', reset_at: null })).toBe('It was stopped by the provider. Claude is not signed in. Log in to Claude again.')
    expect(storyOf(task({ status: 'INFRA', waiting: null }), NOW).text).toBe('It was stopped by the provider.')
  })
})

describe('what happened to the task of a run of one', () => {
  const says = (over: Parameters<typeof task>[0]) => storyOf(task({ merged_at: null, ...over }), NOW, [], true).text
  it('is not that forge merges it, or takes it up again', () => {
    expect(says({ status: 'PASS' })).toBe('It passed its review.')
    expect(says({ status: 'INTERRUPTED' })).toBe('It was cut off.')
    expect(says({ status: 'INVALIDATED', executions: [step('dwarf', 1, 90), step('qa', 1, 20)] })).toBe('Files changed while the review read them, so it does not count.')
    expect(says({ status: 'INVALIDATED', executions: [step('dwarf', 1, 90)] })).toBe('Files changed before the review began, so there was none.')
    expect(says({ status: 'NOCHANGES' })).toBe('It changed nothing.')
    expect(says({ status: 'NOCHANGES', stopped: { why: 'empty', said: 'There are two lists.', asks: 'Which one?' } })).toBe('It changed nothing. It said: “There are two lists.” It asked: “Which one?”')
  })
})

describe('what happens to a task that is being split', () => {
  it('is that a planner reads it, or that its parts wait', () => {
    const at = (over: object) => storyOf(beingSplit('cart', { splitting: { planner: null, at: NOW - 75, waits: null, ...over } }), NOW)
    expect(at({})).toEqual({ text: 'The planner reads it, to split it into parts (1m15s).' })
    expect(at({ waits: 'review' })).toEqual({ text: 'Its parts are ready, and wait for the final review.' })
    expect(waysOn(beingSplit())).toEqual([])
  })
})

describe('what happened to a task that was split', () => {
  const of = (parts: Task[], over: Partial<Task> = {}) => storyOf(splitTask(parts, over), NOW).text
  const part = (id: string, status: string, over: Partial<Task> = {}) => partTask(id, { status, ...over })
  const works = { role: 'task', execution: 'e', attempt: 1, phase: 'dispatch', phase_started: NOW, started: NOW }

  it('is how far its parts are, and which of them is in the way', () => {
    expect(of([part('cart-code', 'RUNNING'), part('cart-tests', 'PENDING')], { status: 'RUNNING', now: works })).toBe('It was split into 2 parts. cart-code is at work.')
    expect(of([part('a', 'MERGED'), part('b', 'RUNNING'), part('c', 'RUNNING')], { status: 'RUNNING', now: works })).toBe('It was split into 3 parts, and one of them is done. b and c are at work.')
    expect(of([part('a', 'MERGED'), part('b', 'MERGED'), part('c', 'NEEDS_INPUT')])).toBe('It was split into 3 parts, and 2 of them are done. c has a question.')
    expect(of([part('a', 'TIMEOUT'), part('b', 'INTERRUPTED'), part('c', 'NEEDS_INPUT'), part('d', 'INFRA')])).toBe('It was split into 4 parts. c has a question. a ran out of time. b was cut off.')
  })

  it('names the part that is split in turn, with those at work', () => {
    const cut = beingSplit('a')
    expect(of([cut, part('b', 'PENDING')])).toBe('It was split into 2 parts. a is being split in turn.')
    expect(of([cut, part('b', 'RUNNING')], { status: 'RUNNING', now: works })).toBe('It was split into 2 parts. b is at work. a is being split in turn.')
  })

  it('is that all of them are in, and what the review of the whole said', () => {
    const done = [part('a', 'MERGED'), part('b', 'MERGED')]
    const merged = { status: 'MERGED', attempt: 1, attempts_total: 1 }
    expect(of(done, merged)).toBe('It was split into 2 parts. Both are in, and the whole passed its review.')
    expect(of([...done, part('c', 'MERGED')], { ...merged, attempt: 2, attempts_total: 2 })).toBe('It was split into 3 parts. All are in, and the whole passed its review on try 2.')
    // One that a person took as it was says so, as any task does.
    expect(of(done, { ...merged, accepted: true })).toBe('It is merged as it was, over what its review found.')
  })

  it('names what a part waits for by its own name', () => {
    const [, tests] = [part('cart-code', 'FAIL'), partTask('cart-tests', { waiting: { kind: 'deps', on: ['cart/cart-code'], stopped: ['cart/cart-code'] } })]
    expect(storyOf(tests, NOW).text).toBe('It waits for cart-code. cart-code stopped.')
  })
})

describe('the tries of a task that was split', () => {
  const [code, tests] = [partTask('cart-code', { status: 'MERGED' }), partTask('cart-tests', { status: 'MERGED' })]
  const ran = step('task', 1, 900, { model: null, exit_code: 1 }) // what ran the plan of its parts
  const read = (attempt: number, verdict: string | null, over: object = {}) => step('qa', attempt, 100 - attempt, { id: `qa-${attempt}`, verdict, ...over })

  it('are none while its parts are worked on', () => {
    expect(triesOf(splitTask([code, partTask('cart-tests', { status: 'RUNNING' })], { status: 'RUNNING', trail: [trail(1, null)], executions: [ran] }), NOW)).toEqual([])
  })

  it('begin with the review of all of them together, which no dwarf had', () => {
    const [whole] = triesOf(splitTask([code, tests], { status: 'MERGED', trail: [trail(1, 'PASS')], executions: [ran, read(1, 'PASS')] }), NOW)
    expect(whole).toMatchObject({ n: 1, name: 'the whole', spec: null, lamp: 'green', words: 'passed its review', dwarf: null, qa: 'qa-1' })
    // Where that asks for changes, a dwarf has the next.
    const both = triesOf(splitTask([code, tests], { status: 'RUNNING', trail: [trail(1, 'FAIL'), trail(2, null)], executions: [ran, read(1, 'FAIL'), step('dwarf', 2, 50, { state: 'running', ended: null })] }), NOW)
    expect(both.map(({ name, words, spec }) => [name, words, spec])).toEqual([
      ['try 2', 'is at work', 'sonnet:medium'],
      ['the whole', 'failed its review', null],
    ])
  })

  it('were its own before it was split', () => {
    const before = triesOf(splitTask([code, partTask('cart-tests')], { trail: [trail(1, 'FAIL'), trail(2, null)], executions: [step('dwarf', 1, 900), read(1, 'FAIL'), step('task', 2, 500)] }), NOW)
    expect(before.map(({ n, name, dwarf }) => [n, name, dwarf])).toEqual([[1, 'try 1', 'dwarf-1']])
  })
})

describe('how a step of a task went', () => {
  it('is how its try ended for a dwarf, and its own verdict for a reviewer', () => {
    const failed = task({ status: 'FAIL', trail: [trail(1, 'FAIL')], executions: [step('dwarf', 1, 900), step('qa', 1, 880, { verdict: 'FAIL' })] })
    const [dwarf, qa] = failed.executions
    // It ended well, and its try did not.
    expect(stepLook(dwarf, failed)).toEqual({ state: 'red', label: 'failed its review' })
    expect(stepLook(qa, failed)).toEqual({ state: 'red', label: 'asks for changes' })
    expect(stepLook(dwarf, null)).toEqual({ state: 'green', label: 'done' })
  })

  it('is amber while it runs, and no failure where it was cut off', () => {
    const one = task({ status: 'RUNNING', trail: [trail(1, null)], executions: [step('dwarf', 1, 90, { state: 'running', ended: null })] })
    expect(stepLook(one.executions[0], one)).toEqual({ state: 'amber', label: 'at work' })
    expect(stepLook(step('qa', 1, 90, { state: 'orphaned', exit_code: null }), one)).toEqual({ state: 'hollow-amber', label: 'cut off' })
    expect(stepLook(step('qa', 1, 90, { timed_out: true, exit_code: 124 }), one)).toEqual({ state: 'red', label: 'out of time' })
    // A reviewer that came to its end without a word that forge can read as a verdict: nothing passed.
    for (const verdict of [null, 'UNKNOWN']) expect(stepLook(step('qa', 1, 90, { verdict }), one)).toEqual({ state: 'hollow-amber', label: 'no clear verdict' })
  })

  it('has the own word of its reviewer beside what forge took it for, when the two differ', () => {
    const word = (verdict: string | null, judged: string | null) => ownWord(step('qa', 1, 90, { verdict }), judged)
    expect([word('PASS', 'PASS'), word('FAIL', 'FAIL'), ownWord(step('dwarf', 1, 90), 'FAIL')]).toEqual([undefined, undefined, undefined])
    expect(word('FAIL', 'ACCEPTED')).toBe('It asked for changes, but for nothing that holds the work back.')
    expect(word('PASS', 'FAIL')).toBe('It passed the work, but lists something that holds it back.')
    // The first of two reviews, and one that checks another.
    expect([word(null, 'PASS'), word('FAIL', 'PASS'), word('PASS', null)]).toEqual(['It came to no clear verdict.', 'It asked for changes.', 'It passed the work.'])
  })

  it('has what its reviewer repaired itself, and why forge did not take that', () => {
    const review = (verdict: string, repair: Task['executions'][number]['repair']) => step('qa', 1, 90, { verdict, repair })
    const words = (one: Task['executions'][number], judged: string) => [repairWords(one), ownWord(one, judged)]
    const took = { taken: true, findings: 2, files: 1, lines: 14, why: null }
    expect(words(review('PASS', took), 'PASS')).toEqual(['It repaired 2 findings itself, in 14 lines.', undefined])
    expect(words(review('FAIL', { ...took, findings: 1, lines: 1 }), 'ACCEPTED')).toEqual([
      'It repaired a finding itself, in 1 line.',
      'It asked for changes, but for nothing that holds the work back.',
    ])
    // Its own word was that the work passes. What it repaired is why that did not count.
    const refused = { taken: false, findings: 2, files: null, lines: null, why: 'it changed 240 lines, over the limit of 200' }
    expect(words(review('PASS', refused), 'FAIL')).toEqual(['It repaired 2 findings itself, but forge did not take that: it changed 240 lines, over the limit of 200.', undefined])
    expect(words(step('qa', 1, 90, { verdict: 'PASS' }), 'PASS')).toEqual([undefined, undefined])
    expect(repairWords({ repair: { ...took, lines: 240, unread: true } })).toBe('It repaired 2 findings itself, in 240 lines. No other reviewer has read that yet.')
  })
})

describe('the tries of a task', () => {
  it('have what their reviewers repaired', () => {
    const repair = { taken: true, findings: 1, files: 1, lines: 3, why: null }
    const tried = triesOf(
      task({ status: 'MERGED', attempts_total: 2, trail: [trail(1, 'FAIL'), trail(2, 'PASS')], executions: [step('dwarf', 1, 900), step('qa', 1, 880), step('dwarf', 2, 700), step('qa', 2, 680, { repair })] }),
      NOW,
    )
    expect(tried.map((one) => [one.n, one.repair])).toEqual([[2, 'Its reviewer repaired a finding itself, in 3 lines.'], [1, undefined]])
  })

  it('keep that where a second review only read it', () => {
    const repair = { taken: true, findings: 1, files: 4, lines: 230, why: null, unread: false }
    const executions = [step('dwarf', 1, 900), step('qa', 1, 880, { repair, verdict: 'PASS' }), step('qa', 1, 700, { verdict: 'PASS' })]
    const [one] = triesOf(task({ status: 'MERGED', attempts_total: 2, trail: [trail(1, 'PASS'), trail(1, 'PASS')], executions }), NOW)
    expect([one.repair, one.words, one.qa]).toEqual(['Its reviewer repaired a finding itself, in 230 lines.', 'passed its review', executions[2].id])
  })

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
      [3, 'opus:high', 'red', 'changed nothing new', 0, 10],
      [2, 'sonnet:medium', 'red', 'ran out of time', 0, 10],
      [1, 'sonnet:medium', 'red', 'failed its review', 2, 20],
    ])
    expect([tried[2].dwarf, tried[2].qa, tried[0].qa]).toEqual(['dwarf-1', 'qa-1', null])
  })

  it('do not say of the last one that it passed when its review does not count any more', () => {
    const tried = triesOf(task({ status: 'INVALIDATED', trail: [trail(1, 'FAIL'), trail(2, 'PASS')], executions: [step('dwarf', 1, 90), step('qa', 1, 80), step('dwarf', 2, 40), step('qa', 2, 20)] }), NOW)
    expect(tried.map((t) => [t.lamp, t.words])).toEqual([['hollow-amber', 'has no review that counts'], ['red', 'failed its review']])
  })

  it('say of one what forge took its review for: too little found to hold it back, or too much to let it in', () => {
    const found = { P0: 0, P1: 0, P2: 0, P3: 1, unlabelled: 0, plausible: 0, confirmed: 1, worst: 'P3' as const }
    const ends = [{ attempt: 1, status: 'FAIL', infra: null }, { attempt: 2, status: 'PASS', infra: null }]
    const one = task({ status: 'MERGED', attempts: ends, trail: [trail(1, 'PASS'), trail(2, 'FAIL', { findings: found })], executions: [step('dwarf', 1, 90), step('qa', 1, 80, { verdict: 'PASS' }), step('dwarf', 2, 40), step('qa', 2, 20, { verdict: 'FAIL' })] })
    expect(triesOf(one, NOW).map((t) => [t.lamp, t.words, t.findings])).toEqual([['hollow-green', 'passed its review', 1], ['red', 'failed its review', 0]])
    expect(one.executions.filter((s) => s.role === 'qa').map((s) => stepLook(s, one))).toEqual([{ state: 'red', label: 'asks for changes' }, { state: 'hollow-green', label: 'passed with findings' }])
    const review = { kind: 'primary', execution: 'qa-2', attempt: 2, spec: null, verdict: 'FAIL', findings: [{}], tests: null }
    expect(lastReview({ reviews: [review] } as unknown as TaskDetail, one)?.title).toBe('What its review noted')
  })

  it('say of one that its reviewer said nothing clear of, until another review does', () => {
    const last = (over: Partial<Task>) =>
      triesOf(task({ status: 'UNKNOWN', attempts: [{ attempt: 1, status: 'UNKNOWN', infra: null }], trail: [trail(1, null)], executions: [step('dwarf', 1, 90), step('qa', 1, 80)], ...over }), NOW)[0]
    expect(last({})).toMatchObject({ lamp: 'hollow-amber', words: 'got no clear verdict' })
    expect(last({ status: 'PENDING' })).toMatchObject({ lamp: 'hollow-amber', words: 'got no clear verdict' })
    expect(last({ status: 'RUNNING', executions: [step('dwarf', 1, 90), step('qa', 1, 5, { state: 'running', ended: null })] }).words).toBe('is in review')
    expect(last({ status: 'MERGED', trail: [trail(1, 'PASS')] })).toMatchObject({ lamp: 'green', words: 'passed its review' })
  })

  it('say of one that changed nothing whether there was anything of it before', () => {
    const last = (over: Partial<Task>) => triesOf(task({ status: 'FAIL', trail: [trail(2, null)], executions: [step('dwarf', 2, 90)], ...over }), NOW)[0]
    expect(last({ stopped: { why: 'empty' } })).toMatchObject({ lamp: 'red', words: 'changed nothing' })
    expect(last({ stopped: { why: 'same' } })).toMatchObject({ lamp: 'red', words: 'changed nothing new' })
    // The one try of a run of one task: such a run has not failed.
    expect(last({ status: 'NOCHANGES', stopped: { why: 'empty' }, attempts: [{ attempt: 2, status: 'NOCHANGES', infra: null }] })).toMatchObject({ lamp: 'hollow-green', words: 'changed nothing' })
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

  it('say of one that a stop cut off between its dwarf and its review that it was cut off: forge has no word of it', () => {
    const tries = triesOf(
      task({ status: 'MERGED', trail: [trail(1, null), trail(2, 'PASS')], attempts: [{ attempt: 2, status: 'PASS', infra: null }], executions: [step('dwarf', 1, 90, { exit_code: 0 }), step('dwarf', 2, 40, { exit_code: 0 }), step('qa', 2, 20, { exit_code: 0 })] }),
      NOW,
    )
    expect(tries.map((t) => t.words)).toEqual(['passed its review', 'was cut off'])
  })

  it('say how one ended that was taken as it is', () => {
    const taken = (attempts: Task['attempts'], ...steps: Task['executions']) =>
      triesOf(task({ status: 'MERGED', accepted: true, trail: [trail(1, null)], attempts, executions: steps }), NOW)[0].words
    expect(taken([{ attempt: 1, status: 'TIMEOUT', infra: null }, { attempt: 1, status: 'ACCEPTED', infra: null }], step('dwarf', 1, 90))).toBe('ran out of time')
    expect(taken([{ attempt: 1, status: 'ACCEPTED', infra: null }], step('dwarf', 1, 90))).toBe('had no review')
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
    // One that asked instead of working, with nothing done or with the work that its review read: it may stand without an answer.
    expect(waysOn(task({ status: 'NEEDS_INPUT', stopped: { why: 'empty' } }))).toEqual(['as-done'])
    expect(waysOn(task({ status: 'NEEDS_INPUT', stopped: { why: 'same' } }))).toEqual(['accept'])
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
    const of = task({ status: 'FAIL' })
    expect(lastReview(detail(review(1, 'FAIL', 4), review(2, 'FAIL', 3), review(3, null, 0)), of)).toMatchObject({ title: 'What its last review found', review: { attempt: 2 } })
    expect(lastReview(detail(review(1, 'FAIL', 4), review(2, 'PASS', 1), review(2, 'FAIL', 5, 'shadow')), of)).toMatchObject({ title: 'What its review noted' })
    expect(lastReview(detail(review(1, 'FAIL', 4), review(2, 'PASS', 0)), of)).toBeNull()
    expect(lastReview(undefined, of)).toBeNull()
  })

  it('comes with the result of its try, and until then the one before it is the last', () => {
    const both = detail(review(1, 'FAIL', 4), review(2, 'FAIL', 3))
    const inReview = task({ status: 'RUNNING', attempt: 2, trail: [trail(1, 'FAIL'), trail(2, null)] })
    expect(lastReview(both, inReview)).toMatchObject({ review: { attempt: 1 } })
    expect(lastReview(detail(review(2, 'FAIL', 3)), inReview)).toBeNull()
    expect(lastReview(both, { ...inReview, trail: [trail(1, 'FAIL'), trail(2, 'FAIL')] })).toMatchObject({ review: { attempt: 2 } })
    expect(lastReview(both, { ...inReview, attempt: 3 })).toMatchObject({ review: { attempt: 2 } })
  })
})
