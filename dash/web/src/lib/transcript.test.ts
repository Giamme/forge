// What the Session panel prints of a transcript, and which step it shows.
import { describe, expect, it } from 'vitest'
import { execution, task } from '@/test/runs'
import type { Transcript, TranscriptEvent } from './forge'
import { currentStep, eventLines, reviewsToRead, sessionSteps, SHOWN_EVENTS, stepOption, taskToRead, transcriptLines } from './transcript'

const lines = (event: TranscriptEvent, role = 'dwarf') => eventLines(event, 0, role).map(({ label, text, tone, labelTone }) => ({ label, text, tone, labelTone }))

function transcript(events: TranscriptEvent[], over: Partial<Transcript> = {}): Transcript {
  return { execution: 'tests-dwarf-2', role: 'dwarf', state: 'running', attempt: 2, spec: 'sonnet:high', harness: 'claude', source: 'log', events, truncated: false, warnings: [], ...over }
}

describe('transcript lines', () => {
  it('prints each kind of event as a terminal session reads', () => {
    expect(lines({ kind: 'prompt', text: '\n# Task tests\nWrite the tests.' })).toEqual([{ label: 'prompt', text: '# Task tests', tone: 'dim', labelTone: 'dim' }])
    expect(lines({ kind: 'message', text: 'Changing it to 401.' })).toEqual([{ label: 'dwarf', text: 'Changing it to 401.', tone: 'ink', labelTone: 'amber' }])
    expect(lines({ kind: 'message', text: 'Looks right.' }, 'qa')[0].label).toBe('qa')
    expect(lines({ kind: 'steer', text: 'keep 403 for a missing header' })).toEqual([
      { label: 'you', text: 'keep 403 for a missing header', tone: 'strong', labelTone: 'strong' },
    ])
    expect(lines({ kind: 'reasoning', text: 'The middleware answers 403.' })[0]).toMatchObject({ label: 'thinks', tone: 'dim' })
    expect(lines({ kind: 'edit', files: ['tests/auth/test_middleware.py'] })[0]).toMatchObject({ label: 'edit', text: 'tests/auth/test_middleware.py' })
    expect(lines({ kind: 'tool', tool: 'WebFetch', input: 'https://example.com\nmore' })[0]).toMatchObject({ label: 'tool', text: 'WebFetch https://example.com' })
    expect(lines({ kind: 'error', text: 'rate limited' })[0]).toMatchObject({ label: 'error', tone: 'red', labelTone: 'red' })
    expect(lines({ kind: 'gap', count: 120 })[0]).toMatchObject({ label: '…', text: '120 events left out' })
    expect(lines({ kind: 'text', text: 'Traceback', stream: 'stderr' })[0]).toMatchObject({ tone: 'red' })
    // A result that repeats the last message is not printed twice; nor are empty messages.
    expect(lines({ kind: 'result', text: 'Done.', same: true })).toEqual([])
    expect(lines({ kind: 'result', text: 'Done.' })[0]).toMatchObject({ label: 'result' })
    expect(lines({ kind: 'message', text: '' })).toEqual([])
  })

  it('says what a tool was called on, its paths from the folder it worked in', () => {
    const tool = (event: Partial<TranscriptEvent>) => eventLines({ kind: 'tool', ...event }, 0, 'dwarf', ['/w/tree'])[0].text
    expect(tool({ tool: 'Read', target: '/w/tree/src/a.py' })).toBe('Read src/a.py')
    expect(tool({ tool: 'Read', target: '/w/tree/src/a.py', input: '{\n "offset": 40,\n "limit": 20\n}' })).toBe('Read src/a.py offset 40, limit 20')
    expect(tool({ tool: 'Grep', target: '/w/tree/src', input: '{\n "pattern": "columnState"\n}' })).toBe('Grep columnState in src')
    expect(tool({ tool: 'Glob', target: 'cmd/*.go' })).toBe('Glob cmd/*.go')
    // A list or an object is no word: the Conversation panel shows it.
    expect(tool({ tool: 'TodoWrite', input: '{\n "todos": [\n  {"id": 1}\n ]\n}' })).toBe('TodoWrite')
    // An input cut in the middle is no JSON any more: its first line shows.
    expect(tool({ tool: 'Send', input: '{"text": "abc' })).toBe('Send {"text": "abc')
    expect(eventLines({ kind: 'edit', files: ['/w/tree/src/a.py', '/elsewhere/b.py'] }, 0, 'dwarf', ['/w/tree'])[0].text).toBe('src/a.py, /elsewhere/b.py')
  })

  it("prints a command with the end of its output, and how it ended unless it passed", () => {
    const output = Array.from({ length: 15 }, (_, i) => `line ${i + 1}`).join('\n')
    const failed = lines({ kind: 'command', command: 'pytest tests/auth -q', output, exit: 1 })
    expect(failed.map((l) => l.label)).toEqual(['run', '', ''])
    expect(failed[0]).toMatchObject({ text: 'pytest tests/auth -q', tone: 'strong' })
    expect(failed[1].text.split('\n')[0]).toBe('… 3 lines above')
    expect(failed[1].text.split('\n').slice(-1)[0]).toBe('line 15')
    expect(failed[2]).toMatchObject({ text: 'exit 1', tone: 'red' })
    expect(lines({ kind: 'command', command: 'ls', output: 'a\nb\n', exit: 0 }).map((l) => l.text)).toEqual(['ls', 'a\nb'])
    expect(lines({ kind: 'command', command: 'make test', running: true }).map((l) => l.text)).toEqual(['make test', 'running…'])
  })

  it('keeps the newest events and counts the earlier ones', () => {
    const events = Array.from({ length: SHOWN_EVENTS + 5 }, (_, i) => ({ kind: 'message', text: `m${i}` }))
    const { lines: shown, earlier } = transcriptLines(transcript(events))
    expect(earlier).toBe(5)
    expect(shown).toHaveLength(SHOWN_EVENTS)
    expect(shown[0]).toMatchObject({ key: '5', text: 'm5' })
    expect(new Set(shown.map((l) => l.key)).size).toBe(shown.length)
  })
})

describe('the steps of a task', () => {
  const dwarf1 = execution({ id: 'tests-dwarf-1', attempt: 1, started: 100 })
  const qa1 = execution({ id: 'tests-qa-1', role: 'qa', attempt: 1, started: 500, verdict: 'FAIL' })
  const shadow1 = execution({ id: 'tests-qa-1-shadow', role: 'qa', shadow: true, attempt: 1, started: 520, verdict: 'PASS' })
  const dwarf2 = execution({ id: 'tests-dwarf-2', attempt: 2, started: 900, state: 'running', ended: null, duration_s: null })
  const verify = execution({ id: 'tests-verify', role: 'verify', attempt: 2, started: 950 })

  it('lists its dwarfs and reviewers, newest first', () => {
    const steps = sessionSteps(task({ id: 'tests', executions: [dwarf1, qa1, shadow1, dwarf2, verify] }))
    expect(steps.map((s) => s.id)).toEqual(['tests-dwarf-2', 'tests-qa-1-shadow', 'tests-qa-1', 'tests-dwarf-1'])
    expect(steps.map(stepOption)).toEqual(['Try 2, at work', 'Second review of try 1, passed', 'Review of try 1, asks for changes', 'Try 1'])
    expect(stepOption(execution({ state: 'orphaned' }))).toBe('Try 1, cut off')
    expect(stepOption(execution({ exit_code: 2 }))).toBe('Try 1, stopped with an error')
    expect(stepOption(execution({ timed_out: true, exit_code: 124 }))).toBe('Try 1, out of time')
    expect(stepOption(execution({ purpose: 'merge', attempt: 1 }))).toBe('The merge')
    // What a stop ended did not fail: it was cut off.
    expect(stepOption(execution({ role: 'dwarf', attempt: 1, exit_code: 143 }))).toBe('Try 1, cut off')
    expect(stepOption(execution({ role: 'dwarf', attempt: 1, exit_code: 143, timed_out: true }))).toBe('Try 1, out of time')
    expect(stepOption(execution({ role: 'qa', purpose: 'merge', attempt: 1, verdict: 'PASS' }))).toBe('Review of the merge, passed')
  })

  it('shows the step at work now, else one running, else the newest', () => {
    const now = { role: 'qa', execution: 'tests-qa-1', attempt: 1, phase: null, phase_started: null, started: 500 }
    const at = (over: Parameters<typeof task>[0]) => {
      const t = task({ id: 'tests', ...over })
      return currentStep(t, sessionSteps(t))?.id
    }
    expect(at({ executions: [dwarf1, qa1, dwarf2], now })).toBe('tests-qa-1')
    expect(at({ executions: [dwarf1, qa1, dwarf2], now: null })).toBe('tests-dwarf-2')
    expect(at({ executions: [dwarf1, qa1], now: null })).toBe('tests-qa-1')
    expect(at({ executions: [], now: null })).toBeUndefined()
  })
})

describe('the task whose agent is read while none is picked', () => {
  const done = (id: string, ended: number) => task({ id, status: 'MERGED', executions: [execution({ id: `${id}-dwarf-1`, started: ended - 60, ended })] })
  const running = (id: string) => task({ id, status: 'RUNNING', executions: [execution({ id: `${id}-dwarf-1`, state: 'running', ended: null, duration_s: null })] })

  it('is the first at work in the order of the plan', () => {
    expect(taskToRead({ tasks: [done('one', 900), running('two'), running('three')] })?.id).toBe('two')
  })

  it('is the one whose agent ended last when nothing is at work', () => {
    expect(taskToRead({ tasks: [done('one', 900), done('two', 400), task({ id: 'three', status: 'PENDING', executions: [] })] })?.id).toBe('one')
  })

  it('is the one the run stopped on, as on the rest of its page, when it kept a session', () => {
    const failed = { ...done('two', 400), status: 'FAIL' }
    expect(taskToRead({ tasks: [done('one', 900), failed] })?.id).toBe('two')
    expect(taskToRead({ tasks: [done('one', 900), failed, { ...done('three', 300), status: 'NEEDS_INPUT' }] })?.id).toBe('three')
    expect(taskToRead({ tasks: [done('one', 900), { ...failed, executions: [] }] })?.id).toBe('one')
    // And stays on it in the seconds before its next try starts.
    expect(taskToRead({ tasks: [done('one', 900), { ...failed, status: 'PENDING', attempts_total: 1 }] })?.id).toBe('two')
  })

  it('is none before any agent ran', () => {
    expect(taskToRead({ tasks: [task({ id: 'one', status: 'PENDING', executions: [] })] })).toBeNull()
  })
})

describe('the final reviews that are read while no task is picked', () => {
  const merged = task({ id: 'one', status: 'MERGED', executions: [execution({ id: 'one-dwarf-1', started: 100, ended: 400 })] })
  const review = (over: object = {}) => ({
    name: 'final',
    source: 'log',
    at: 500,
    published: true,
    verdict: 'PASS',
    state: 'done',
    spec: 'opus:high',
    threshold: null,
    outdated: null,
    merged_since: [],
    findings: null,
    execution: 'final-1',
    started: 450,
    ended: 500,
    duration_s: 50,
    ...over,
  })

  it('come once the last thing done is one, the newest first', () => {
    const older = review({ name: 'first', execution: 'final-0', started: 410, ended: 420, verdict: 'FAIL' })
    const steps = reviewsToRead({ tasks: [merged], final_reviews: [older, review()] })
    expect(steps.map((step) => [step.id, step.model?.alias, stepOption(step)])).toEqual([
      ['final-1', 'opus', 'Review, passed'],
      ['final-0', 'opus', 'Review, asks for changes'],
    ])
    expect(reviewsToRead({ tasks: [merged], final_reviews: [review({ state: 'running', started: 200, ended: null, duration_s: null, verdict: null })] })[0].state).toBe('running')
  })

  it('stay behind a task that worked since, or works now, and behind one forge kept no session of', () => {
    expect(reviewsToRead({ tasks: [task({ ...merged, executions: [execution({ started: 100, ended: 900 })] })], final_reviews: [review()] })).toEqual([])
    expect(reviewsToRead({ tasks: [merged, task({ id: 'two', status: 'RUNNING' })], final_reviews: [review()] })).toEqual([])
    expect(reviewsToRead({ tasks: [merged], final_reviews: [review({ execution: null })] })).toEqual([])
  })
})
