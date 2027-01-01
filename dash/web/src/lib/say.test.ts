// What a person can say to a task, by how it stands, and what each asks for.
import { describe, expect, it } from 'vitest'
import { awaiting, beingSplit, execution, partTask, runDetail, splitTask, task } from '@/test/runs'
import type { Execution, Task } from './forge'
import { answerAsk, retryAsk, sayAsk, sayLine } from './say'

const running = (harness: string, over: Partial<Execution> = {}) =>
  execution({ id: 'tests-dwarf-2', attempt: 2, state: 'running', ended: null, model: { spec: 'x', alias: 'x', harness, model: null, effort: null, clamped: null }, ...over })
const whole = execution({ id: 'tests-2', role: 'task', attempt: 2, state: 'running', ended: null, model: null }) // the try itself, around its dwarf and its reviewer
const line = (over: Partial<Task>, kind: 'plan' | 'solo' = 'plan') => sayLine({ kind }, task({ id: 'tests', status: 'RUNNING', verdict: null, ...over }))

describe('the line under a session', () => {
  it('talks to a dwarf at work when it takes messages', () => {
    expect(line({ steer_live: 2, executions: [running('claude')] })).toEqual({ kind: 'now', hint: 'Tell tests something while it works', action: 'Send' })
  })

  it('keeps a message for the next try otherwise, and says why', () => {
    expect(line({ executions: [whole, running('codex')] })).toMatchObject({ kind: 'next', action: 'Keep it', why: 'codex takes no words while it works: tests reads this on its next try.' })
    expect(line({ executions: [whole, running('claude', { role: 'qa' })] })?.why).toBe('tests is in review: it reads this on its next try, if there is one.')
    expect(line({ executions: [whole, running('claude')] })?.why).toBe('tests reads it on its next try.')
    expect(line({ status: 'PENDING', executions: [] })).toMatchObject({ kind: 'start', hint: 'Tell tests something before it starts', why: 'tests reads it when it starts.' })
    expect(line({ status: 'PENDING', executions: [execution()] })?.kind).toBe('next') // its run stopped between two tries
  })

  it('tries one that stopped again, answers one that asked, and shows the form for a decision', () => {
    expect(line({ status: 'FAIL' })).toMatchObject({ kind: 'retry', hint: 'Tell tests what to do differently', action: 'Try again' })
    expect(line({ status: 'CONFLICT' })?.kind).toBe('retry')
    expect(line({ status: 'NEEDS_INPUT' })).toMatchObject({ kind: 'answer', action: 'Send' })
    expect(line({ status: 'NEEDS_DECISION' })).toMatchObject({ kind: 'see', action: 'Decide' })
    expect(sayLine(runDetail(), awaiting('cart', 'prices'))).toEqual({ kind: 'see', hint: 'cart waits for the work of prices.', action: 'Decide now' })
    expect(line({ status: 'EXTERNAL' })).toMatchObject({ kind: 'see', action: 'See it' })
  })

  it('is not there for a task that is done, nor for a run without a plan', () => {
    expect(line({ status: 'MERGED' })).toBeNull()
    expect(line({ status: 'PASS' })).toBeNull()
    expect(line({}, 'solo')).toBeNull()
  })

  it('is not there for one that was split while its parts are worked on: each of them has its own', () => {
    const cart = (status: string) => splitTask([partTask('cart-code', { status })], { status: 'RUNNING' })
    expect(sayLine({ kind: 'plan' }, cart('RUNNING'))).toBeNull()
    expect(sayLine({ kind: 'plan' }, cart('MERGED'))).toMatchObject({ kind: 'next' })
  })
})

describe('the line of a task that a planner reads', () => {
  it('is not there: it goes on as parts, or comes back as it was', () => {
    expect(sayLine({ kind: 'plan' }, beingSplit())).toBeNull()
  })
})

describe('what it asks for', () => {
  const live = runDetail({ at_work: { command: 'run', at: 1 } })
  const still = runDetail({ at_work: undefined, scheduler: null, tasks: [task(), task({ id: 'tests', status: 'FAIL' })] })

  it('sends a message now, or keeps it when that is chosen in the dialog', () => {
    const now = sayAsk(live, { id: 'tests' }, { kind: 'now', hint: '', action: 'Send' }, 'keep 403')
    expect(now).toMatchObject({ title: 'Tell tests this now?', action: 'Send', request: { kind: 'control.steer', run: 'k1', task: 'tests', text: 'keep 403', now: true } })
    expect(now.choice?.apply(now.request, true)).toEqual({ kind: 'control.steer', run: 'k1', task: 'tests', text: 'keep 403' })
    const next = sayAsk(live, { id: 'tests' }, { kind: 'next', hint: '', action: 'Keep it', why: 'tests reads it on its next try.' }, 'keep 403')
    expect(next).toMatchObject({ title: "Keep this for tests's next try?", text: 'tests reads it on its next try. It starts nothing by itself.', request: { kind: 'control.steer', run: 'k1', task: 'tests', text: 'keep 403' } })
  })

  it('tries again with the words and the model that were given, and goes on with a run that stopped', () => {
    expect(retryAsk(still, { id: 'tests' })).toMatchObject({
      title: 'Try tests again?',
      text: 'It goes on from its own work so far, with what its last review found, and the run goes on.',
      request: { kind: 'control.retry', run: 'k1', task: 'tests', go_on: true },
    })
    const both = retryAsk(still, { id: 'tests' }, { dwarf: 'opus:high', text: 'Round once.' })
    expect(both.title).toBe('Try tests again with opus:high?')
    expect(both.text).toContain('Its dwarf reads what you wrote first')
    expect(both.request).toEqual({ kind: 'control.retry', run: 'k1', task: 'tests', dwarf: 'opus:high', text: 'Round once.', go_on: true })
    // A run at work takes it itself; should it end first, it goes on again, unless it was told to stop.
    const { text, request } = retryAsk(live, { id: 'tests' })
    expect(text).toMatch(/ as soon as the run has room for it\. If the run ends before that, it goes on again\.$/)
    expect(request).toEqual({ kind: 'control.retry', run: 'k1', task: 'tests', go_on: true })
    const stopping = { ...live, scheduler: { live: true, drained: false, stopping: 'after', max_parallel: 3, pauses: [] } }
    expect(retryAsk(stopping, { id: 'tests' })).toMatchObject({ text: expect.stringMatching(/room for it\.$/), request: { kind: 'control.retry', run: 'k1', task: 'tests' } })
    expect(retryAsk(stopping, { id: 'tests' }).request).not.toHaveProperty('go_on')
  })

  it('is about a part by its path, and says what another try of it does', () => {
    const stopped = runDetail({ scheduler: null, tasks: [splitTask([partTask('cart-code', { status: 'FAIL', attempts_total: 2 }), partTask('cart-tests', { status: 'CONFLICT' })])] })
    expect(retryAsk(stopped, { id: 'cart/cart-code' })).toMatchObject({
      title: 'Try cart/cart-code again?',
      text: 'It goes on from its own work so far, with what its last review found, and the run goes on.',
      request: { kind: 'control.retry', run: 'k1', task: 'cart/cart-code', go_on: true },
    })
    expect(retryAsk(stopped, { id: 'cart/cart-tests' }).text).toMatch(/^forge puts its work together with what merged since\./)
  })

  it('answers what was asked', () => {
    expect(answerAsk(still, { id: 'tests' }, 'In cents.')).toMatchObject({ title: 'Send this answer to tests?', request: { kind: 'control.answer', task: 'tests', text: 'In cents.', go_on: true } })
  })
})
