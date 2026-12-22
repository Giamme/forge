// @vitest-environment node
// The Tasks panel's State column (E5): what a running task's agent does, and why a task that does not run
// waits, in forge-ui's words.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { execution, task } from '@/test/runs'
import type { Task, TaskWaiting } from './forge'
import { nowRank, nowText, taskGroup, taskTime } from './tasknow'

const NOW = 1_765_901_000

const running = (now: NonNullable<Parameters<typeof task>[0]>['now']) => task({ status: 'RUNNING', now, verdict: null })
const waits = (waiting: TaskWaiting) => task({ status: 'PENDING', waiting, verdict: null })

describe('nowText', () => {
  it('says what the agent of a running task runs, and for how long', () => {
    const call = { kind: 'exec', command: 'pytest -q tests/test_tokens.py\n  --maxfail 1', tool: null, started: NOW - 75, check: 'test' }
    expect(nowText(running({ role: 'dwarf', execution: 'e', attempt: 1, phase: 'work', phase_started: NOW - 300, started: NOW - 400, call }), NOW)).toEqual({
      text: 'Dwarf is running a test',
      detail: 'pytest -q tests/test_tokens.py · 1m15s',
      quiet: undefined,
      tone: 'live',
    })
    const tool = { kind: 'tool', command: null, tool: 'Edit', started: null, check: null }
    expect(nowText(running({ role: 'qa', execution: 'e', attempt: 1, phase: null, phase_started: null, started: NOW, call: tool }), NOW).text).toBe('Reviewer is using Edit')
  })

  it('says which phase an agent is in between calls, and flags a log quiet past five minutes', () => {
    const base = { role: 'dwarf', execution: 'e', attempt: 1, phase: 'review', phase_started: NOW - 61, started: NOW - 900 }
    expect(nowText(running(base), NOW)).toEqual({ text: 'Dwarf · review', detail: 'for 1m01s', quiet: undefined, tone: 'live' })
    expect(nowText(running({ ...base, last_output_at: NOW - 299 }), NOW).quiet).toBeUndefined()
    expect(nowText(running({ ...base, last_output_at: NOW - 420 }), NOW).quiet).toBe('log quiet 7 min')
    expect(nowText(running({ ...base, last_output_at: NOW - 69_000 }), NOW).quiet).toBe('log quiet 19h10m')
    expect(nowText(running({ ...base, phase: null, phase_started: null }), NOW).text).toBe('Dwarf is thinking or writing')
  })

  it('names the tasks a task waits on, and which of them stopped', () => {
    expect(nowText(waits({ kind: 'deps', on: ['a', 'b'], stopped: ['b'] }), NOW)).toEqual({
      text: 'Waits on',
      tasks: [
        { id: 'a', stopped: false },
        { id: 'b', stopped: true },
      ],
      tone: 'wait',
    })
    expect(nowText(waits({ kind: 'overlap', on: ['c'] }), NOW).text).toBe('Shares files with')
  })

  it("says why the scheduler holds a task: slots, drain, stop, brief questions, its next turn", () => {
    expect(nowText(waits({ kind: 'slot', running: 4, max_parallel: 4 }), NOW).text).toBe('No free slot: 4 of 4 running')
    expect(nowText(waits({ kind: 'drained' }), NOW)).toMatchObject({ text: 'Drained: nothing new starts until the run resumes', tone: 'stop' })
    expect(nowText(waits({ kind: 'stopping', mode: 'now' }), NOW).text).toBe('The run is stopping now')
    expect(nowText(waits({ kind: 'stopping', mode: 'drain' }), NOW).text).toBe('The run stops once its running tasks end')
    expect(nowText(waits({ kind: 'brief', questions: ['q1', 'q2'] }), NOW).text).toBe('Waits for your answer to q1, q2')
    expect(nowText(waits({ kind: 'brief', questions: [] }), NOW).text).toBe('Waits for its brief questions to be written')
    expect(nowText(waits({ kind: 'next' }), NOW).text).toBe("Starts at the scheduler's next turn")
    expect(nowText(waits({ kind: 'stale', command: 'forge handoff resume' }), NOW)).toEqual({
      text: 'Stopped: no live scheduler',
      detail: 'forge handoff resume',
      tone: 'stop',
    })
    expect(nowText(waits({ kind: 'escalation', attempts: 3, model: 'sonnet:high' }), NOW).text).toBe('Stopped by the retry policy after 3 attempts on sonnet:high')
    expect(nowText(waits({ kind: 'escalation', attempts: 1 }), NOW).text).toBe('Stopped by the retry policy after 1 attempt')
  })

  it('says what a provider pause holds, when it lifts, and when it needs you', () => {
    const pause: TaskWaiting = { kind: 'infra', scope: 'model:sonnet', model: 'sonnet:high', harness: 'claude', class: 'rate_limit', until: NOW + 130 }
    expect(nowText(waits(pause), NOW)).toEqual({ text: 'Paused: model sonnet:high on claude · rate limited', detail: 'resumes in 2m10s', tone: 'stop' })
    expect(nowText(waits({ ...pause, until: NOW - 1 }), NOW).detail).toBe('resuming')
    expect(nowText(waits({ ...pause, exhausted: true }), NOW).detail).toBeUndefined()
    expect(nowText(waits({ ...pause, needs_you: true, hint: 'log in to claude' }), NOW).detail).toBe('needs you: log in to claude')
    expect(nowText(waits({ kind: 'infra', scope: 'all', class: 'network' }), NOW).text).toBe('Paused: every model · network down')
    expect(nowText(waits({ kind: 'infra', scope: 'harness:codex', class: null }), NOW).text).toBe('Paused: harness codex')
  })

  it('asks for the answer or decision a task waits for, and gives its status otherwise', () => {
    expect(nowText(task({ status: 'NEEDS_INPUT', needs_input: '\nWhich token lifetime?\nMore.' }), NOW)).toEqual({
      text: 'Needs your answer',
      detail: 'Which token lifetime?',
      tone: 'wait',
    })
    expect(nowText(task({ status: 'NEEDS_DECISION', decision: { reasons: ['Two designs fit'], text: null } }), NOW).detail).toBe('Two designs fit')
    expect(nowText(task(), NOW)).toEqual({ text: 'merged', tone: 'done' })
  })

  it("uses forge-ui's own words for the reasons a task waits", () => {
    const view = readFileSync(fileURLToPath(new URL('../../../../ui/forge_ui/static/checksview.js', import.meta.url)), 'utf8')
    const cases: TaskWaiting[] = [
      { kind: 'drained' },
      { kind: 'stopping', mode: 'now' },
      { kind: 'stopping', mode: 'drain' },
      { kind: 'brief', questions: [] },
      { kind: 'next' },
      { kind: 'stale' },
    ]
    for (const waiting of cases) {
      const text = nowText(waits(waiting), NOW).text
      expect(view, text).toContain(text[0].toLowerCase() + text.slice(1))
    }
    for (const words of ['waits on', 'shares files with', 'no free slot: ', 'waits for your answer to ', 'stopped by the retry policy', 'resumes in ', 'needs you: ']) {
      expect(view).toContain(words)
    }
  })
})

describe('the Now column order and the time column', () => {
  it("puts running tasks first, then what starts soonest, as forge-ui does", () => {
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

  it("counts a task's time from its first step to its last, or to now while it runs", () => {
    const steps = [execution({ id: 'a', started: NOW - 900, ended: NOW - 600 }), execution({ id: 'b', started: NOW - 500, ended: NOW - 100 })]
    expect(taskTime(task({ executions: steps }), NOW)).toBe(800)
    expect(taskTime(task({ status: 'RUNNING', executions: [execution({ started: NOW - 30, ended: null })] }), NOW)).toBe(30)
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
