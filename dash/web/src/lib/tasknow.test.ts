// @vitest-environment node
// The Tasks panel's State column: what a running task's agent does, what a task that does not run waits for, and how
// one ended that stopped.
import { describe, expect, it } from 'vitest'
import { awaiting, beingSplit, execution, partTask, splitTask, task } from '@/test/runs'
import type { Task, TaskWaiting } from './forge'
import { triesOn } from './parts'
import { countGroups, doingSince, nowRank, nowText, partsNow, taskGroup, taskTime } from './tasknow'

const NOW = 1_765_901_000

const running = (now: NonNullable<Parameters<typeof task>[0]>['now']) => task({ status: 'RUNNING', now, verdict: null })
const waits = (waiting: TaskWaiting) => task({ status: 'PENDING', waiting, verdict: null })

describe('countGroups', () => {
  it('counts the states there are, and is red only where something broke', () => {
    const of = (...statuses: string[]) => countGroups(statuses.map((status) => task({ status, now: null }))).map(({ word, lamp, n }) => [word, lamp, n])
    expect(of('MERGED', 'INTERRUPTED', 'INTERRUPTED', 'PENDING')).toEqual([['Stopped', 'hollow-amber', 2], ['Waiting', 'off', 1], ['Done', 'green', 1]])
    expect(of('INTERRUPTED', 'FAIL')).toEqual([['Stopped', 'red', 2]])
    // What stopped a run is not among the tasks that wait for it.
    expect(of('UNKNOWN', 'PENDING')).toEqual([['Stopped', 'hollow-amber', 1], ['Waiting', 'off', 1]])
    expect(countGroups([task({ status: 'MERGED' })], ['you']).map(({ id, n }) => [id, n])).toEqual([['you', 0], ['done', 1]])
  })
})

describe('nowText', () => {
  const agent = { role: 'dwarf', execution: 'e', attempt: 1, phase: 'model', phase_started: NOW - 61, started: NOW - 900 }

  it('says what the agent of a running task does, and for how long', () => {
    const call = { kind: 'exec', command: 'pytest -q tests/test_tokens.py\n  --maxfail 1', tool: null, started: NOW - 75, check: 'test' }
    expect(nowText(running({ ...agent, call }), NOW)).toEqual({
      text: 'Runs the tests',
      code: 'pytest -q tests/test_tokens.py',
      detail: '1m15s',
      quiet: undefined,
      tone: 'live',
    })
    const does = (command: string | null, check: string | null, tool: string | null = null) =>
      nowText(running({ ...agent, call: { kind: 'x', command, check, tool, started: null } }), NOW).text
    expect(does('ls', null)).toBe('Runs a command')
    expect(does('tsc', 'typecheck')).toBe('Checks the types')
    expect(does(null, null, 'Edit')).toBe('Edits a file')
    expect(does(null, null, 'Read')).toBe('Reads the code')
    expect(does(null, null, 'WebFetch')).toBe('Uses WebFetch')
  })

  it('says of a review that it is one, and of a merge that it settles a conflict', () => {
    const call = { kind: 'tool', command: null, tool: 'Grep', started: null, check: null }
    const test = { kind: 'exec', command: 'pytest -q', tool: null, started: NOW - 75, check: 'test' }
    expect(nowText(running({ ...agent, role: 'qa', call: test }), NOW)).toMatchObject({ text: 'In review', code: 'pytest -q', detail: 'runs the tests · 1m15s' })
    expect(nowText(running({ ...agent, role: 'qa', call }), NOW)).toMatchObject({ text: 'In review', detail: 'reads the code' })
    expect(nowText(running({ ...agent, purpose: 'merge' }), NOW)).toMatchObject({ text: 'Settles a conflict', detail: '1m01s' })
    expect(nowText(running({ ...agent, role: 'qa', purpose: 'merge' }), NOW).text).toBe('In review')
  })

  it('says what forge does around the work, and flags a log quiet past five minutes', () => {
    expect(nowText(running(agent), NOW)).toEqual({ text: 'Thinks', detail: '1m01s', quiet: undefined, tone: 'live' })
    expect(nowText(running({ ...agent, role: 'task', phase: 'preparation' }), NOW).text).toBe('Gets ready')
    expect(nowText(running({ ...agent, role: 'task', phase: 'verification' }), NOW).text).toBe('Runs the checks')
    expect(nowText(running({ ...agent, phase: null, phase_started: null }), NOW)).toMatchObject({ text: 'Thinks', detail: undefined })
    expect(nowText(running({ ...agent, last_output_at: NOW - 299 }), NOW).quiet).toBeUndefined()
    expect(nowText(running({ ...agent, last_output_at: NOW - 420 }), NOW)).toMatchObject({ text: 'Thinks', detail: undefined }) // once is enough
    expect(nowText(running({ ...agent, last_output_at: NOW - 420 }), NOW).quiet).toBe('quiet for 7 min')
    expect(nowText(running({ ...agent, last_output_at: NOW - 69_000 }), NOW).quiet).toBe('quiet for 19h10m')
    // So it is with a command that has said nothing since it began, but not with one that fell silent on the way.
    const tests = (began: number) => ({ kind: 'exec', command: 'pytest -q', tool: null, started: NOW - began, check: 'test' })
    expect(nowText(running({ ...agent, role: 'qa', call: tests(420), last_output_at: NOW - 418 }), NOW)).toMatchObject({ detail: 'runs the tests', quiet: 'quiet for 6 min' })
    expect(nowText(running({ ...agent, call: tests(3000), last_output_at: NOW - 420 }), NOW)).toMatchObject({ detail: '50m00s', quiet: 'quiet for 7 min' })
  })

  it('counts the time an agent thinks from the last thing that came of it, not from when it began to work', () => {
    const long = { ...agent, phase_started: NOW - 900 }
    expect(nowText(running({ ...long, last_output_at: NOW - 4 }), NOW)).toMatchObject({ text: 'Thinks', detail: '4s' })
    expect(nowText(running({ ...long, role: 'qa', last_output_at: NOW - 4 }), NOW)).toMatchObject({ text: 'In review', detail: 'thinks · 4s' })
    expect(nowText(running({ ...agent, phase_started: NOW - 3, last_output_at: NOW - 70 }), NOW).detail).toBe('3s') // the log of the try before
    // What it runs has a start of its own, or none that is known, and forge's own steps count from theirs.
    const call = (started: number | null) => ({ kind: 'tool', command: null, tool: 'Read', started, check: null })
    expect(nowText(running({ ...long, last_output_at: NOW - 4, call: call(NOW - 2) }), NOW).detail).toBe('2s')
    expect(doingSince({ ...long, last_output_at: NOW - 4, call: call(null) })).toBeNull()
    expect(nowText(running({ ...long, phase: 'verification', last_output_at: NOW - 4 }), NOW)).toMatchObject({ text: 'Runs the checks', detail: '15m00s' })
  })

  it('names the tasks a task waits for, and which of them stopped', () => {
    expect(nowText(waits({ kind: 'deps', on: ['a', 'b'], stopped: ['b'] }), NOW)).toEqual({
      text: 'Waits for',
      tasks: [
        { id: 'a', stopped: false },
        { id: 'b', stopped: true },
      ],
      tone: 'wait',
    })
    expect(nowText(waits({ kind: 'overlap', on: ['c'] }), NOW)).toMatchObject({ text: 'Waits for', tasks: [{ id: 'c' }], detail: 'they change the same files' })
    expect(nowText(awaiting('a', 'c', 'shop/tax.py'), NOW)).toEqual({ text: 'Waits for', tasks: [{ id: 'c', stopped: false }], detail: 'to change shop/tax.py', tone: 'wait' })
    expect(taskGroup(awaiting('a', 'c'))).toBe('waiting') // for no person
    // In a run that stopped nothing says why: what it needs first does.
    const all = [task({ id: 'a' }), task({ id: 'b', status: 'FAIL' }), task({ id: 'c', status: 'BLOCKED' })]
    expect(nowText(task({ id: 'd', status: 'BLOCKED', deps: ['a', 'b', 'c'] }), NOW, all).tasks).toEqual([
      { id: 'b', stopped: true },
      { id: 'c', stopped: false },
    ])
    expect(nowText(task({ id: 'd', status: 'PENDING', deps: ['a'], attempt: null, attempts_total: 0 }), NOW, all)).toEqual({ text: 'Not started', tone: 'wait' })
    // Tried once and about to start again.
    expect(nowText(task({ id: 'd', status: 'PENDING', deps: ['a'], attempts_total: 1 }), NOW, all)).toEqual({ text: 'Waits for its next try', tone: 'wait' })
  })

  it('says why a task is held: room, the run, its questions, its turn', () => {
    expect(nowText(waits({ kind: 'slot', running: 4, max_parallel: 4 }), NOW)).toMatchObject({ text: 'Waits for room', detail: '4 of 4 at work' })
    expect(nowText(waits({ kind: 'drained' }), NOW)).toEqual({ text: 'Held', detail: 'nothing new starts until the run goes on', tone: 'stop' })
    expect(nowText(waits({ kind: 'stopping', mode: 'now' }), NOW).detail).toBe('the run is stopping')
    expect(nowText(waits({ kind: 'brief', questions: ['q1', 'q2'] }), NOW).text).toBe('Waits for your answer to q1, q2')
    expect(nowText(waits({ kind: 'brief', questions: [] }), NOW).text).toBe('Waits for its questions')
    expect(nowText(waits({ kind: 'next' }), NOW).text).toBe('Starts next')
    expect(nowText(waits({ kind: 'stale', command: 'forge handoff resume' }), NOW)).toEqual({ text: 'Waits for the run to go on', tone: 'stop' })
    expect(nowText(waits({ kind: 'escalation', attempts: 3, model: 'sonnet:high' }), NOW)).toEqual({ text: 'Stopped after 3 tries', detail: 'sonnet:high', tone: 'stop' })
    expect(nowText(waits({ kind: 'escalation', attempts: 1 }), NOW).text).toBe('Stopped after 1 try')
  })

  it('says what a provider holds, when it goes on, and when it needs you', () => {
    const pause: TaskWaiting = { kind: 'infra', scope: 'model:sonnet', model: 'sonnet:high', harness: 'claude', class: 'rate_limit', until: NOW + 130 }
    expect(nowText(waits(pause), NOW)).toEqual({ text: 'Paused', detail: 'sonnet:high on claude rate limited · goes on in 2m10s', tone: 'stop' })
    expect(nowText(waits({ ...pause, until: NOW - 1 }), NOW).detail).toContain('goes on now')
    expect(nowText(waits({ ...pause, exhausted: true }), NOW).detail).toBe('sonnet:high on claude rate limited')
    expect(nowText(waits({ ...pause, needs_you: true, hint: 'log in to claude' }), NOW).detail).toContain('needs you: log in to claude')
    const limit: TaskWaiting = { kind: 'infra', scope: 'harness:claude', harness: 'claude', class: 'usage_limit', needs_you: true, exhausted: true, hint: "wait for the reset, or add another harness to this tier's pool" }
    expect(nowText(waits({ ...limit, reset_at: NOW + 3 * 86400 + 60 }), NOW).detail).toMatch(/ · lifts in 3d00h$/)
    expect(nowText(waits(limit), NOW).detail).toMatch(/ · needs you$/)
    expect(nowText(waits({ kind: 'infra', scope: 'all', class: 'network' }), NOW).detail).toBe('every model network down')
    expect(nowText(waits({ kind: 'infra', scope: 'harness:codex', class: null }), NOW).detail).toBe('codex')
  })

  it('asks what a task asks, in its own words', () => {
    expect(nowText(task({ status: 'NEEDS_INPUT', needs_input: 'The implementer asked:\nWhich token lifetime?\nMore.' }), NOW)).toEqual({
      text: 'Needs your answer',
      detail: 'Which token lifetime?',
      tone: 'wait',
    })
    expect(nowText(task({ id: 'cart', status: 'NEEDS_DECISION', attempts_total: 8, attempt_cap: 8, decision: { reasons: ['cap'], text: null } }), NOW).detail).toBe('used all of its 8 tries')
    // The retry policy stopped it, and left it to the person.
    const left = { ...waits({ kind: 'escalation', attempts: 2, model: 'opus:high' }), id: 'cart', status: 'NEEDS_DECISION', decision: { reasons: ['split'], text: null } }
    expect(nowText(left, NOW)).toEqual({ text: 'Needs your decision', detail: 'keeps failing, and no stronger model is left to try', tone: 'wait' })
    expect(nowText(task({ status: 'EXTERNAL' }), NOW).text).toBe('Waits for you')
  })

  it('says how a task ended, and why when it stopped', () => {
    expect(nowText(task(), NOW)).toEqual({ text: 'Merged', tone: 'done' })
    expect(nowText(task({ status: 'FAIL', stopped: { why: 'same' }, attempts_total: 3 }), NOW)).toEqual({ text: 'Failed', detail: 'changed nothing new on the last of its 3 tries', tone: 'done' })
    expect(nowText(task({ status: 'FAIL', stopped: { why: 'empty' }, attempts_total: 3 }), NOW)).toEqual({ text: 'Changed nothing', detail: 'after 3 tries', tone: 'done' })
    expect(nowText(task({ status: 'FAIL', stopped: { why: 'empty' }, attempts_total: 1, attempt: 1 }), NOW)).toEqual({ text: 'Changed nothing', detail: undefined, tone: 'done' })
    expect(nowText(task({ status: 'FAIL', trail: [], attempts_total: 1 }), NOW)).toMatchObject({ text: 'Failed', detail: 'its review' })
    expect(nowText(task({ status: 'ERROR' }), NOW)).toMatchObject({ text: 'Stopped', detail: 'with an error' })
    expect(nowText(task({ status: 'CONFLICT', stopped: { why: 'conflict', files: ['a.py', 'b.py', 'c.py'] } }), NOW)).toMatchObject({ text: 'Merge conflict', detail: 'in a.py and 2 more' })
  })
})

describe('a task that is being split', () => {
  const at = (over: object = {}) => beingSplit('cart', { splitting: { planner: 'opus:high', at: NOW - 75, waits: null, ...over } })

  it('has the clock of its planner, then what its parts wait for', () => {
    expect(nowText(at(), NOW)).toEqual({ text: 'Being split', detail: '1m15s', tone: 'live' })
    expect(nowText(at({ at: null }), NOW).detail).toBeUndefined()
    expect(nowText(at({ waits: 'verify' }), NOW).detail).toBe('its parts wait for the checks')
  })

  it('counts among the tasks at work, and stands with them', () => {
    expect(nowRank(at())).toBe(0)
    expect(taskGroup(at())).toBe('work')
  })
})

describe('a task that was split', () => {
  const works = { role: 'task', execution: 'e', attempt: 1, phase: 'dispatch', phase_started: NOW - 60, started: NOW - 60 }
  const live = (...parts: Task[]) => nowText(splitTask(parts, { status: 'RUNNING', now: works }), NOW)
  const ended = (...parts: Task[]) => nowText(splitTask(parts), NOW)
  const [code, tests] = ['cart-code', 'cart-tests'].map((id) => (status: string, over: Partial<Task> = {}) => partTask(id, { status, ...over }))
  const failed: Partial<Task> = { attempts_total: 2, trail: [1, 2].map((attempt) => ({ attempt, dwarf: null, verdict: 'FAIL', findings: null, worst: null, reason: '', executions: [] })) }

  it('says how many of its parts are done, and which are at work', () => {
    expect(live(code('RUNNING'), tests('PENDING'))).toEqual({ text: '0 of 2 parts done', detail: 'cart-code at work', tone: 'live' })
    expect(live(code('RUNNING'), tests('RUNNING')).detail).toBe('cart-code and cart-tests at work')
    expect(live(code('MERGED'), tests('RUNNING'))).toMatchObject({ text: '1 of 2 parts done', detail: 'cart-tests at work' })
    expect(live(code('PENDING'), tests('PENDING'))).toEqual({ text: '0 of 2 parts done', detail: undefined, tone: 'live' })
  })

  it('says which part asks or broke, also while another works', () => {
    const asks = code('NEEDS_INPUT', { needs_input: 'The implementer asked:\nKeep the items sorted?' })
    expect(live(asks, tests('RUNNING'))).toEqual({ text: '0 of 2 parts done', detail: 'cart-code has a question', tone: 'live' })
    expect(ended(asks, tests('MERGED'))).toEqual({ text: 'Needs your answer', detail: 'cart-code: Keep the items sorted?', tone: 'wait' })
    // The words of forge's own begin small, and go on after the name.
    expect(ended(code('NEEDS_DECISION', { attempts_total: 8, attempt_cap: 8, decision: { reasons: ['cap'], text: null } }), tests('MERGED')).detail).toBe('cart-code used all of its 8 tries')
    expect(ended(code('FAIL', failed), tests('MERGED'))).toEqual({ text: 'Stopped', detail: 'cart-code failed its review twice', tone: 'done' })
    // What asks comes before what broke.
    expect(ended(code('FAIL', failed), tests('NEEDS_INPUT')).text).toBe('Needs your answer')
  })

  it('says which part was cut off, or what a provider holds', () => {
    expect(ended(code('MERGED'), tests('INTERRUPTED'))).toEqual({ text: '1 of 2 parts done', detail: 'cart-tests was cut off', tone: 'wait' })
    expect(ended(code('INFRA'), tests('PENDING'))).toEqual({ text: '0 of 2 parts done', detail: 'cart-code was stopped by the provider', tone: 'wait' })
    const waiting: TaskWaiting = { kind: 'infra', scope: 'model:sonnet', model: 'sonnet:high', harness: 'claude', class: 'rate_limit', until: NOW + 130 }
    expect(live(code('INFRA', { waiting }), tests('MERGED'))).toEqual({ text: '1 of 2 parts done', detail: 'cart-code is paused: sonnet:high on claude rate limited · goes on in 2m10s', tone: 'live' })
    // With another at work, that one is said.
    expect(live(code('INFRA', { waiting }), tests('RUNNING')).detail).toBe('cart-tests at work')
    // One that was split again is named by its own part.
    expect(ended(splitTask([partTask('add', { status: 'INTERRUPTED' })], { id: 'cart-code', status: 'INTERRUPTED' }), tests('MERGED')).detail).toBe('add was cut off')
  })

  it('says which part is split in turn, beside those at work', () => {
    const cut = beingSplit('cart-code', { splitting: { planner: null, at: NOW - 5, waits: null } })
    expect(ended(cut, tests('PENDING'))).toEqual({ text: '0 of 2 parts done', detail: 'cart-code being split', tone: 'live' })
    expect(live(cut, tests('RUNNING')).detail).toBe('cart-tests at work, cart-code being split')
    expect(ended(cut, tests('NEEDS_INPUT', { needs_input: 'The implementer asked:\nKeep the items sorted?' })).text).toBe('Needs your answer')
    expect(taskGroup(splitTask([cut, tests('MERGED')]))).toBe('work')
  })

  it('is any task before its first part begins, and once all of them are in', () => {
    const before = splitTask([code('PENDING'), tests('PENDING')], { status: 'PENDING', deps: ['prices'], waiting: { kind: 'deps', on: ['prices'] } })
    expect(nowText(before, NOW)).toMatchObject({ text: 'Waits for', tasks: [{ id: 'prices' }] })
    expect(nowText({ ...before, waiting: null }, NOW).text).toBe('Not started')
    const [both, reads] = [[code('MERGED'), tests('MERGED')], { ...works, role: 'qa', phase: 'model' }]
    expect(live(...both)).toEqual({ text: 'Puts its parts together', tone: 'live' })
    expect(nowText(splitTask(both, { status: 'RUNNING', now: reads }), NOW).text).toBe('In review')
    // The run ended between the two.
    expect(ended(...both)).toEqual({ text: '2 of 2 parts done', detail: undefined, tone: 'wait' })
    expect(partsNow(splitTask(both, { status: 'MERGED' }))).toBeNull()
    expect(partsNow(splitTask(both, { status: 'FAIL' }))).toBeNull()
    expect(partsNow(task({ status: 'RUNNING' }))).toBeNull()
  })

  it('is told by its parts at once where it was tried as one before, and counts those tries alone', () => {
    const tried = splitTask([code('PENDING'), tests('PENDING')], { status: 'PENDING', attempt: 3, attempts_total: 3, waiting: { kind: 'next' } })
    expect(nowText(tried, NOW)).toEqual({ text: '0 of 2 parts done', detail: undefined, tone: 'wait' })
    // The next try is the work on all of them together: it has not begun while one is left.
    expect(triesOn({ ...tried, status: 'RUNNING', attempt: 4 })).toBe(3)
    expect(triesOn(splitTask([code('MERGED'), tests('MERGED')], { status: 'RUNNING', attempt: 4, attempts_total: 3 }))).toBe(4)
    expect(triesOn(task({ status: 'RUNNING', attempt: 2, attempts_total: 1 }))).toBe(2)
  })

  it('is in the group of what its parts have it stand for', () => {
    expect([taskGroup(splitTask([code('NEEDS_INPUT')])), taskGroup(splitTask([code('FAIL')])), taskGroup(splitTask([code('PENDING')]))]).toEqual(['you', 'stopped', 'waiting'])
  })
})

describe('the order of the states and the time column', () => {
  it('puts running tasks first, then what starts soonest', () => {
    const order = [
      waits({ kind: 'stale' }),
      task(),
      waits({ kind: 'deps', on: ['a'] }),
      running({ role: 'dwarf', execution: null, attempt: 1, phase: null, phase_started: null, started: NOW }),
      waits({ kind: 'next' }),
      waits({ kind: 'infra', scope: 'all' }),
    ]
      .map((t) => nowRank(t))
      .sort((a, b) => a - b)
    expect(order).toEqual([0, 1, 3, 4, 6, 8])
  })

  it("counts the time agents worked on a task, and not the hours between two tries", () => {
    const steps = [
      execution({ id: 'task-1', started: NOW - 9000, ended: NOW - 8700 }),
      execution({ id: 'dwarf-1', started: NOW - 8990, ended: NOW - 8800 }), // inside the one above
      execution({ id: 'qa-1', started: NOW - 8750, ended: NOW - 8600 }), // half of it
      execution({ id: 'task-2', started: NOW - 500, ended: NOW - 400 }),
    ]
    expect(taskTime(task({ executions: steps }), NOW)).toBe(500)
    expect(taskTime(task({ status: 'RUNNING', executions: [...steps, execution({ id: 'x', state: 'running', started: NOW - 30, ended: null })] }), NOW)).toBe(530)
    // One that was ended from outside kept no time of its end.
    expect(taskTime(task({ executions: [execution({ state: 'orphaned', started: NOW - 3000, ended: null })] }), NOW)).toBe(0)
    expect(taskTime(task({ executions: [] }), NOW)).toBeNull()
  })
})

describe('taskGroup', () => {
  const of = (over: Partial<Task>) => taskGroup(task({ now: null, waiting: null, ...over }))

  it('puts a task under one word: at work, needs you, stopped, waiting or done', () => {
    expect(of({ status: 'RUNNING' })).toBe('work')
    expect(of({ status: 'NEEDS_INPUT' })).toBe('you')
    expect(of({ status: 'FAIL' })).toBe('stopped')
    expect(of({ status: 'INFRA' })).toBe('stopped')
    expect(of({ status: 'PENDING', waiting: { kind: 'escalation' } })).toBe('stopped')
    expect(of({ status: 'PENDING', waiting: { kind: 'deps', on: ['a'] } })).toBe('waiting')
    expect(of({ status: 'PENDING', waiting: { kind: 'drained' } })).toBe('waiting')
    expect(of({ status: 'MERGED' })).toBe('done')
    expect(of({ status: 'NOCHANGES' })).toBe('done')
  })
})
