// What comes next on a run: the sentence, the reason and the key, from its state alone.
import { describe, expect, it } from 'vitest'
import { awaiting, beingSplit, execution, finalReview, finding, inTwo, partTask, runDetail, splitOver, splitTask, task } from '@/test/runs'
import { actLabel, askOfAct } from './acts'
import type { Chain, Link } from './chain'
import type { PlanGroup, RunDetail, RunLanding, RunSplit, Task, TaskInfra } from './forge'
import type { Note } from './looks'
import { driverOf, heldBy, nextOf, whatHolds } from './next'
import { lastWord } from './stops'

const NOW = 1_765_901_000

// run is one that nothing works on, with these tasks.
function run(tasks: Task[], over: Partial<RunDetail> = {}): RunDetail {
  const counts: Record<string, number> = {}
  for (const { status } of tasks) counts[status] = (counts[status] ?? 0) + 1
  return runDetail({ tasks, counts, task_count: tasks.length, ...over })
}
const merged = (id: string, over: Partial<Task> = {}) => task({ id, status: 'MERGED', ...over })
const review = (attempt: number, verdict = 'FAIL') => ({ attempt, dwarf: null, verdict, findings: null, worst: null, reason: '', executions: [] })
const failed = (id: string, over: Partial<Task> = {}) => task({ id, status: 'FAIL', merged_at: null, attempt: 2, attempts_total: 2, trail: [review(1), review(2)], ...over })
const blocked = (id: string, deps: string[]) => task({ id, status: 'BLOCKED', deps, merged_at: null })
const pending = (id: string, tries = 0) => task({ id, status: 'PENDING', merged_at: null, attempt: tries || null, attempts_total: tries, executions: [] })
const landing = (over: Partial<RunLanding> = {}): RunLanding => ({ run: 'k1', gone: false, branch: 'main', has: false, dirty: null, change: { files: 12, added: 340, removed: 25 }, ...over })
const LIVE = { live: true, drained: false, stopping: null, max_parallel: 4, pauses: [] }

describe('what comes next on a run', () => {
  it('is nothing while its work goes on, nor on a run its owner looks after', () => {
    expect(nextOf(runDetail({ at_work: { command: 'run', at: NOW }, scheduler: LIVE }), NOW)).toBeNull()
    expect(nextOf(run([failed('a')], { parent: { key: 'p', task: 't', run_id: null, path: '/p' } }), NOW)).toBeNull()
    expect(nextOf(run([failed('a')], { removed: { name: 'Fractal', since: '0.23', note: 'gone' } }), NOW)).toBeNull()
    expect(nextOf(run([]), NOW)).toBeNull()
  })

  it('is the approval of a plan, or the plan whose planning failed', () => {
    const pending = [task({ id: 'a', status: 'PENDING', merged_at: null })]
    expect(nextOf(run(pending, { approval: 'waiting' }), NOW)).toMatchObject({ lamp: 'hollow-red', text: 'The plan waits for your approval.', act: { do: 'plan', label: 'Review plan' } })
    expect(nextOf(run(pending, { approval: 'failed' }), NOW)).toMatchObject({ lamp: 'red', text: 'The planning failed.', act: { do: 'plan' } })
  })

  it('is the question of a task, with what waits for it, also while others work', () => {
    const tasks = [task({ id: 'cart', status: 'NEEDS_INPUT' }), task({ id: 'orders', status: 'RUNNING' }), blocked('receipt', ['cart']), blocked('mail', ['receipt'])]
    expect(nextOf(run(tasks), NOW)).toEqual({ lamp: 'hollow-red', text: 'cart has a question.', why: 'receipt and mail wait for it.', ask: 'cart', also: [] })
    const two = nextOf(run([task({ id: 'cart', status: 'NEEDS_DECISION' }), task({ id: 'stripe', status: 'EXTERNAL' })]), NOW)
    expect(two).toMatchObject({ text: 'cart waits for your decision.', why: '1 more task waits for you after it.', ask: 'cart' })
  })

  it('says what a failed review found, and tries again', () => {
    const findings: Task['findings'] = { P0: 0, P1: 1, P2: 1, P3: 0, unlabelled: 0, plausible: 0, confirmed: 2, worst: 'P1' }
    const next = nextOf(run([merged('models'), failed('cart', { findings }), blocked('orders', ['cart'])]), NOW)
    expect(next).toMatchObject({
      lamp: 'red',
      text: 'cart failed its review twice.',
      why: 'The reviewer confirmed 2 findings, the worst P1. orders waits for it.',
      act: { do: 'go-on', retry: ['cart'] },
      also: [{ do: 'task', task: 'cart' }],
    })
  })

  it('says each way a task breaks in words of its own', () => {
    const text = (over: Partial<Task>) => nextOf(run([failed('cart', over)]), NOW)?.text
    expect(text({ stopped: { why: 'same' }, attempts_total: 3 })).toBe('cart changed nothing new on the last of its 3 tries.')
    expect(text({ stopped: { why: 'empty' }, attempts_total: 3 })).toBe('cart ended without changing anything, after 3 tries.')
    expect(text({ stopped: { why: 'empty' }, attempts_total: 1, attempt: 1 })).toBe('cart ended without changing anything.')
    expect(text({ trail: [review(1, 'UNKNOWN'), review(2)] })).toBe('cart failed its review.')
    expect(text({ trail: [review(1), review(2), review(3)] })).toBe('cart failed its review 3 times.')
    expect(text({ status: 'TIMEOUT' })).toBe('cart ran out of time.')
    expect(text({ status: 'UNKNOWN' })).toBe('cart got a review with no clear verdict.')
    expect(text({ status: 'INVALIDATED' })).toBe('cart changed after its review and needs a new one.')
    // Red is for work that somebody found wanting.
    const lamp = (...states: string[]) => nextOf(run(states.map((status, i) => failed(`t${i}`, { status }))), NOW)?.lamp
    expect([lamp('UNKNOWN'), lamp('INVALIDATED', 'UNKNOWN'), lamp('UNKNOWN', 'FAIL')]).toEqual(['hollow-amber', 'hollow-amber', 'red'])
    expect(nextOf(run([failed('cart', { status: 'ERROR', stopped: { why: 'error', said: 'Error: segmentation fault' } })]), NOW)).toMatchObject({
      text: 'cart stopped with an error.',
      words: 'Error: segmentation fault',
    })
    expect(nextOf(run([failed('cart', { status: 'CONFLICT', stopped: { why: 'conflict', files: ['a.py', 'b.py', 'c.py', 'd.py'] } })]), NOW)).toMatchObject({
      text: 'cart is ready, but work merged before it changed the same lines.',
      why: 'In a.py, b.py and 2 more.',
    })
    expect(nextOf(run([failed('cart', { status: 'CONFLICT', stopped: { why: 'conflict', files: [], said: 'fatal: No space left on device' } })]), NOW)).toMatchObject({
      text: 'cart is ready, but git could not merge it.',
      words: 'fatal: No space left on device',
    })
  })

  it('has what its model said of a try that changed nothing, and takes such a task as done too', () => {
    const empty = (id: string, said: string | null = null) => failed(id, { stopped: { why: 'empty', said }, attempts_total: 1, attempt: 1, trail: [review(1)] })
    expect(nextOf(run([empty('cart', 'The cart has a total already'), blocked('orders', ['cart'])]), NOW)).toEqual({
      lamp: 'red',
      text: 'cart ended without changing anything.',
      why: 'Its model said: “The cart has a total already.” orders waits for it.',
      words: undefined,
      act: { do: 'go-on', retry: ['cart'] },
      also: [
        { do: 'as-done', tasks: ['cart'] },
        { do: 'task', task: 'cart' },
      ],
    })
    expect(nextOf(run([empty('cart')]), NOW)?.why).toBe('Its work may be in the code already.')
    // Several, in one sentence, also when one of them had more tries.
    const both = nextOf(run([empty('a', 'Nothing to do.'), { ...empty('b'), attempts_total: 3 }]), NOW)
    expect(both).toMatchObject({ text: 'a and b ended without changing anything.', why: 'Their work may be in the code already.', also: [{ do: 'as-done', tasks: ['a', 'b'] }] })
    // One with work of its own is no part of that.
    expect(nextOf(run([empty('a'), failed('b', { stopped: { why: 'same', said: 'I kept it.' } })]), NOW)).toMatchObject({
      text: 'a ended without changing anything, and b changed nothing new on the last of its 2 tries.',
      also: [],
    })
  })

  it('says once what several tasks share, and tries them all again', () => {
    const same = nextOf(run([failed('a'), failed('b'), blocked('c', ['a']), blocked('d', ['b'])]), NOW)
    expect(same).toMatchObject({ text: 'a and b failed their review twice.', why: 'c and d wait for them.', act: { do: 'go-on', retry: ['a', 'b'] }, also: [] })
    const both = (over: Partial<Task>) => nextOf(run([failed('a', over), failed('b', over)]), NOW)
    expect(both({ status: 'TIMEOUT' })?.text).toBe('a and b ran out of time.')
    expect(both({ status: 'INVALIDATED' })?.text).toBe('a and b changed after their review and need a new one.')
    expect(both({ stopped: { why: 'same' }, attempts_total: 3 })?.text).toBe('a and b changed nothing new on their last try.')
    expect(both({ status: 'CONFLICT', stopped: { why: 'conflict', files: ['cart.py'] } })).toMatchObject({
      text: 'a and b are ready, but work merged before them changed the same lines.',
      why: 'In cart.py.',
    })
    expect(nextOf(run([failed('a'), failed('b', { status: 'ERROR' })]), NOW)?.text).toBe('a failed its review twice, and b stopped with an error.')
    expect(nextOf(run([failed('a'), failed('b', { status: 'ERROR' }), failed('c'), failed('d')]), NOW)?.text).toBe('a, b and 2 more did not get through.')
  })

  it('offers a try also while the rest of the run works', () => {
    const next = nextOf(run([failed('a'), task({ id: 'b', status: 'RUNNING' })], { at_work: { command: 'run', at: NOW } }), NOW)
    expect(next).toMatchObject({ why: 'The rest of the run goes on.', act: { do: 'go-on', retry: ['a'] } })
    // One waits for its change in a file of it.
    expect(nextOf(run([failed('a'), merged('b'), awaiting('c', 'a')], { at_work: { command: 'run', at: NOW } }), NOW)?.why).toBe('c waits for it.')
    // With nothing left but what waits for it, there is no rest.
    expect(nextOf(run([failed('a'), merged('b'), blocked('c', ['a'])], { at_work: { command: 'run', at: NOW } }), NOW)?.why).toBe('c waits for it.')
    // The retry itself is at work: nothing to press.
    expect(nextOf(run([failed('a')], { at_work: { command: 'retry', at: NOW - 1 } }), NOW)).toEqual({ lamp: 'amber', text: 'A task is being made ready for another try.', since: NOW - 1, also: [] })
  })

  it('is the decision of one review for several tasks, once nothing of it broke', () => {
    const waits = (id: string) => task({ id, status: 'IMPLEMENTED', merged_at: null })
    const group = (over: Partial<PlanGroup>): PlanGroup => ({ id: 'w1', title: 'The cart', goal: null, members: ['prices', 'cart'], review: 'group', merged: false, ...over })
    const of = (over: Partial<PlanGroup>, runs: Partial<RunDetail> = {}) => nextOf(run([waits('prices'), waits('cart')], { groups: [group(over)], ...runs }), NOW)
    const asks = [finding({ location: 'src/shop/__init__.py:4', summary: '- [P1][CONFIRMED] src/shop/__init__.py:4 — a total is rounded twice' })]
    expect(of({ status: 'NEEDS_DECISION', decision: 'reasons: ambiguous', asks })).toMatchObject({
      lamp: 'hollow-red',
      text: 'The review of “The cart” waits for your decision.',
      words: 'src/shop/__init__.py:4: a total is rounded twice',
      act: { do: 'settle', group: 'w1' },
      also: [{ do: 'alone', group: 'w1' }],
    })
    // Too large, or in each other's way: each of them can still have a review of its own.
    const large = { status: 'NEEDS_DECISION', decision: 'reasons: oversized', asks: [] }
    expect(of(large)).toMatchObject({ text: '“The cart” is too much for one review.', why: 'Each of its tasks can have a review of its own.', act: { do: 'alone', group: 'w1' } })
    expect(of({ status: 'CONFLICT' })).toMatchObject({
      lamp: 'red',
      text: 'The tasks of “The cart” changed the same lines, so one review cannot read them together.',
      act: { do: 'alone', group: 'w1' },
    })
    // forge sets that up only while nothing works on the run.
    const busy = { at_work: { command: 'run', at: NOW }, scheduler: LIVE }
    expect(of({ status: 'CONFLICT' }, busy)).toMatchObject({ why: 'The rest of the run goes on first.', act: undefined, also: [] })
    expect(of(large, busy)).toMatchObject({ why: 'The rest of the run goes on first.', act: undefined })
    expect(of({ status: 'NEEDS_DECISION', decision: 'reasons: ambiguous', asks }, busy)).toMatchObject({ act: { do: 'settle' }, also: [] })
    // A review that broke off is done again, once the run has stopped.
    expect(of({ status: 'UNKNOWN' })).toMatchObject({ text: 'The review of “The cart” has no clear verdict.', act: { do: 'settle', group: 'w1' } })
    expect(of({ status: 'ERROR', said: 'claude: command not found' })).toMatchObject({ text: 'The review of “The cart” stopped with an error.', words: 'claude: command not found' })
    expect(of({ status: 'ERROR' }, { at_work: { command: 'run', at: NOW }, scheduler: LIVE })?.act).toBeUndefined()
    // What forge goes on with by itself is nothing to say, nor is a group that is in.
    for (const status of ['REVIEWING', 'PASS', 'WAITING', 'INFRA']) expect(of({ status })?.text).toBe('The run stopped with 2 of 2 tasks to go.')
    expect(of({ status: 'ERROR', merged: true })?.text).toBe('The run stopped with 2 of 2 tasks to go.')
    expect(nextOf(run([waits('prices'), failed('cart')], { groups: [group({ status: 'NEEDS_DECISION', decision: 'reasons: ambiguous', asks })] }), NOW)?.text).toBe('cart failed its review twice.')
  })

  it('says which provider stopped it, and when its limit lifts', () => {
    const limited = (over: Partial<NonNullable<Task['infra']>>) =>
      nextOf(run([merged('a'), task({ id: 'b', status: 'INFRA', infra: { cause: 'usage_limit', harness: 'claude', model: 'claude-opus', reset_at: null, detail: null, needs_you: false, hint: null, ...over } })]), NOW)
    expect(limited({ reset_at: NOW + 4320 })?.text).toBe("Claude's usage limit is reached.")
    expect(limited({ reset_at: NOW + 4320 })?.why).toMatch(/^1 task of 2 is left\. It lifts at .*, in 1h12m\. A run that goes on waits for it\.$/)
    expect(limited({ reset_at: NOW - 60 })).toMatchObject({ lamp: 'hollow-amber', text: "Claude's usage limit stopped the run. It has lifted since.", why: '1 task of 2 is left.', act: { do: 'go-on', retry: [] } })
    expect(limited({ cause: 'network', harness: null, model: null })?.text).toBe('The network failed on the way to the provider.')
    // One that ends in days, or nobody knows when, is not waited for: forge's advice is about its own pools of models.
    const long = { needs_you: true, hint: "wait for the reset, or add another harness to this tier's pool" }
    expect(limited({ ...long, reset_at: NOW + 3 * 86400 })).toMatchObject({ lamp: 'hollow-red', why: expect.stringMatching(/^It lifts at .*, in 3d00h\. Go on then, or give its tasks another model\. 1 task of 2 is left\.$/), act: { do: 'go-on', retry: [] } })
    expect(limited(long)?.why).toBe('Go on once it has lifted, or give its tasks another model. 1 task of 2 is left.')
    expect(limited({ ...long, stage: 'dwarf' })?.why).toBe('Go on once it has lifted, or give its tasks another model. 1 task of 2 is left.')
    // A review keeps its model.
    expect(limited({ ...long, stage: 'qa' })?.why).toBe('Go on once it has lifted: the work is done, and waits for its review. 1 task of 2 is left.')
    expect(limited({ ...long, reset_at: NOW - 60 })).toMatchObject({ text: "Claude's usage limit stopped the run. It has lifted since.", why: '1 task of 2 is left.' })
  })

  it('signs you in to a harness that lost its account, and goes on after it', () => {
    const lost = (harness: string) =>
      nextOf(run([merged('a'), task({ id: 'b', status: 'INFRA', infra: { cause: 'auth', harness, model: null, reset_at: null, detail: null, needs_you: true, hint: `log in to ${harness} again` } })]), NOW)
    const next = lost('claude')
    expect(next).toMatchObject({ lamp: 'hollow-red', text: 'Claude is not signed in.', why: '1 task of 2 is left.', act: { do: 'sign-in', harness: 'claude' }, also: [{ do: 'go-on', retry: [] }] })
    expect(actLabel(next!.act!, run([]))).toBe('Sign in to Claude')
    // Grok has no command for it that the app knows.
    expect(lost('grok')).toMatchObject({ why: 'Log in to Grok again. 1 task of 2 is left.', act: { do: 'go-on', retry: [] } })
  })

  it('says so when the run ended before its first task, or its process is gone', () => {
    const tasks = [pending('a'), pending('b')]
    const said = 'plan ok\nforge-parallel.sh: the repository has changes that are not committed\nsee run.log'
    expect(nextOf(run(tasks, { launch: { command: 'run', at: NOW - 60, ended: NOW - 59, exit: 3, said } }), NOW)).toMatchObject({
      lamp: 'red',
      text: 'The run ended before its first task.',
      words: 'The repository has changes that are not committed',
      act: { do: 'go-on', retry: [] },
    })
    const gone = nextOf(run([merged('a'), task({ id: 'b', status: 'INTERRUPTED' }), blocked('c', ['b'])], { launch: { command: 'run', at: NOW - 60, ended: null, exit: null, said: null } }), NOW)
    expect(gone).toMatchObject({ lamp: 'hollow-amber', text: 'The run stopped with 2 of 3 tasks to go.', why: expect.stringContaining('Its process is gone') })
    expect(nextOf(run([merged('a'), blocked('b', ['a'])]), NOW)?.why).toBeUndefined()
  })

  it('says which tasks stand ready for another try, since the run that asked for them has ended', () => {
    const launch = { command: 'run', at: NOW - 60, ended: NOW - 40, exit: 5, said: 'forge: needs you: prices NEEDS_INPUT (a question to answer)' }
    const text = (tasks: Task[], over: Partial<NonNullable<RunDetail['launch']>> = {}) => nextOf(run(tasks, { launch: { ...launch, ...over } }), NOW)
    expect(text([pending('prices', 1)])).toEqual({ lamp: 'hollow-amber', text: 'prices is ready for another try.', why: 'Nothing works on the run.', act: { do: 'go-on', retry: [] }, also: [] })
    expect(text([merged('a'), pending('cart', 1), pending('prices', 2), pending('docs')])).toMatchObject({ text: 'cart and prices are ready for another try.', why: 'Nothing works on the run. 3 tasks of 4 are left.' })
    // What forge refused since, or you ended, says more.
    expect(text([pending('prices', 1)], { exit: 3, said: 'forge: the repository is not there any more.' })).toMatchObject({ lamp: 'red', text: 'The run could not go on.', words: 'The repository is not there any more.' })
    expect(text([pending('prices', 1)], { exit: 130 })?.text).toBe('The run stopped before its task was done.')
    expect(text([merged('a'), pending('prices', 1)], { exit: 130 })?.text).toBe('The run stopped with 1 of 2 tasks to go.')
    expect(text([pending('prices', 1)], { exit: null, ended: null })?.why).toContain('Its process is gone')
  })

  it('says why forge would not go on with a run that had begun', () => {
    const tasks = [merged('a'), pending('b')]
    const launch = { command: 'resume', at: NOW - 60, ended: NOW - 59, exit: 3, said: "forge: the repository '/src/shop' is not there any more." }
    expect(nextOf(run(tasks, { launch }), NOW)).toMatchObject({ lamp: 'red', text: 'The run could not go on.', words: "The repository '/src/shop' is not there any more.", act: { do: 'go-on', retry: [] } })
    // One that did its work and left something is no refusal.
    expect(nextOf(run(tasks, { launch: { ...launch, exit: 5 } }), NOW)).toMatchObject({ lamp: 'hollow-amber', text: 'The run stopped with 1 of 2 tasks to go.' })
  })

  it('says what holds up a live run', () => {
    const waiting = [merged('a'), task({ id: 'b', status: 'PENDING', merged_at: null })]
    const live = (scheduler: Partial<NonNullable<RunDetail['scheduler']>>, tasks = waiting) => nextOf(run(tasks, { at_work: { command: 'run', at: NOW }, scheduler: { ...LIVE, ...scheduler } }), NOW)
    const pause = { scope: 'harness:claude', class: 'usage_limit', harness: 'claude', model: null, until: NOW + 60, exhausted: false, reset_at: NOW + 3600, needs_you: false, hint: null }
    expect(live({ pauses: [pause] })).toMatchObject({ lamp: 'hollow-amber', text: "Claude's usage limit is reached.", why: expect.stringMatching(/, in 1h00m\. The run goes on by itself then\.$/) })
    expect(live({ pauses: [{ ...pause, until: null, reset_at: null, needs_you: true, class: 'auth', hint: 'log in to claude again' }] })).toMatchObject({ lamp: 'hollow-red', text: 'Claude is not signed in.', why: undefined, act: { do: 'sign-in', harness: 'claude' } })
    // With a task at work, the table says who waits.
    expect(live({ pauses: [pause] }, [task({ id: 'a', status: 'RUNNING' }), ...waiting])).toBeNull()
    expect(live({ drained: true })).toMatchObject({ text: 'Nothing new starts until you let the run go on.', act: { do: 'carry-on' } })
    expect(live({ stopping: 'now', drained: true })?.text).toBe('The run is stopping.')
    expect(live({}, [merged('a')])).toMatchObject({ text: 'The checks run on the whole run.', why: 'Every task is in.' })
  })

  it('says that a run stopped when what was started for it never came', () => {
    const tasks = [merged('models'), task({ id: 'cart', status: 'PENDING', merged_at: null })]
    const launch = { command: 'resume', at: NOW - 60, ended: null, exit: null, said: null }
    expect(nextOf(run(tasks, { launch, at_work: { command: 'run', at: NOW - 2 } }), NOW)).toBeNull()
    expect(nextOf(run(tasks, { launch }), NOW)).toMatchObject({ text: 'The run stopped with 1 of 2 tasks to go.', why: expect.stringContaining('Its process is gone') })
  })

  it('says that a run gets ready where that takes longer than a moment, and stops it there', () => {
    const before = [merged('models'), task({ id: 'cart', status: 'PENDING', merged_at: null, executions: [] })]
    const ready = (seconds: number, tasks = before, scheduler = { ...LIVE, live: false }) => nextOf(run(tasks, { at_work: { command: 'run', at: NOW - seconds }, scheduler }), NOW)
    expect(ready(2)).toBeNull()
    expect(ready(40)).toEqual({ lamp: 'amber', text: 'The run is getting ready.', why: 'forge makes its copy of the repository and sets it up. The tasks start after that.', since: NOW - 40, also: [{ do: 'stop-work' }] })
    expect(ready(40, before, LIVE)).toBeNull()
    // One that ends had a task at work since it was started.
    expect(ready(40, [merged('models'), task({ id: 'cart', status: 'INTERRUPTED', merged_at: null, executions: [execution({ started: NOW - 30 })] })])).toBeNull()
    // Told to stop there: that is no failure of the run.
    const launch = { command: 'run', at: NOW - 60, ended: NOW - 20, exit: 130, said: 'Terminated' }
    expect(nextOf(run([task({ id: 'cart', status: 'PENDING', merged_at: null })], { launch }), NOW)).toMatchObject({ lamp: 'hollow-amber', text: 'The run stopped before its task was done.', act: { do: 'go-on', retry: [] } })
  })

  it('names the command that works on the whole run, and stops one that takes long', () => {
    const next = (command: string) => nextOf(run([merged('a')], { at_work: { command, at: NOW - 5 } }), NOW)
    expect(next('integrate')).toEqual({ lamp: 'amber', text: 'The run is being taken into your branch.', why: 'The checks run on both together first.', since: NOW - 5, also: [{ do: 'stop-work' }] })
    for (const command of ['verify', 'review']) expect(next(command)?.also).toEqual([{ do: 'stop-work' }])
    expect(next('accept')?.also).toEqual([])
  })

  it('says that a run is at its checks, whatever became of its tasks', () => {
    const verification = { ...runDetail().verification!, state: 'running', live: { started: NOW - 90, step: null, last_line: null, last_output_at: null, idle_s: null, log: null } } as RunDetail['verification']
    const checks = (tasks: Task[], over: Partial<RunDetail> = {}) => nextOf(run(tasks, { at_work: { command: 'run', at: NOW - 900 }, scheduler: { ...LIVE, live: false }, verification_status: null, verification, ...over }), NOW)
    expect(checks([merged('a')])).toEqual({ lamp: 'amber', text: 'The checks run on the whole run.', why: 'Every task is in.', since: NOW - 90, also: [{ do: 'stop-work' }] })
    expect(checks([merged('a'), task({ id: 'b', status: 'PENDING', merged_at: null })])?.text).toBe('The checks run on what is in.')
    expect(checks([merged('a'), failed('b'), blocked('c', ['b'])])).toMatchObject({
      text: 'b failed its review twice.',
      why: 'c waits for it. The checks run on the rest now.',
      act: { do: 'go-on', retry: ['b'] },
      also: [{ do: 'task', task: 'b' }, { do: 'stop-work' }],
    })
    // The checks of an earlier time say nothing about a run whose tasks are at work.
    expect(checks([merged('a'), failed('b')], { scheduler: LIVE })?.also).toEqual([{ do: 'task', task: 'b' }])
  })

  it('says what was stopped, and offers it again', () => {
    const at = NOW - 100
    const cut = (command: string, exit: number, over: Partial<RunDetail> = {}, where = landing()) =>
      nextOf(run([merged('a')], { verification_status: 'PASS', launch: { command, at, ended: at + 1, exit, said: 'one test' }, ...over }), NOW, where)
    const see = { do: 'see', tab: 'changes', label: 'See the changes' }
    expect(cut('verify', 143, { verification_status: null })).toEqual({
      lamp: 'hollow-amber',
      text: 'The checks were stopped before they were done.',
      tried: at,
      act: { do: 'checks' },
      held: false,
      also: [{ do: 'take-in' }, see],
    })
    expect(cut('review', 143)).toMatchObject({ text: 'The final review was stopped before it was done.', act: { do: 'review' } })
    expect(cut('integrate', 137)).toMatchObject({ text: 'Taking the run in was stopped, and your branch is as it was.', act: { do: 'take-in' }, also: [see] })
    // The run itself, stopped at its checks.
    expect(cut('run', 130, { verification_status: 'INTERRUPTED' })).toMatchObject({ text: 'The checks were stopped before they were done.', act: { do: 'checks' } })
    const dirty = landing({ dirty: { total: 1, paths: ['README.md'] } })
    expect(cut('verify', 143, {}, dirty)).toMatchObject({ act: { do: 'checks' }, held: false, also: [see] })
    expect(cut('integrate', 143, {}, dirty)).toMatchObject({ act: { do: 'take-in' }, held: true, why: expect.stringContaining('Commit or stash') })
    // A later try says more.
    expect(cut('review', 143, { final_review: { verdict: 'PASS', published: true, at: NOW - 5 } as RunDetail['final_review'] })?.text).toBe('The task is in. The checks and the final review pass.')
  })

  it('shows how its pages look, once forge took pictures of them', () => {
    const screens = { images: 3, taking: null, at: NOW - 50 }
    const does = (tasks: Task[], over: Partial<RunDetail> = {}, where = landing()) => nextOf(run(tasks, { verification_status: 'PASS', ...over }), NOW, where)?.also.map((one) => one.do)
    const pictured = [merged('a'), merged('b', { screens })]
    expect(does(pictured)).toEqual(['review', 'see', 'look', 'follow-up'])
    expect(does([merged('a'), merged('b', { screens: { ...screens, images: 0 } })])).toEqual(['review', 'see', 'follow-up'])
    // Beside what its review found, and what broke, and once it is in the branch.
    expect(does(pictured, { final_review: { verdict: 'FAIL', published: true, findings: { confirmed: 1, worst: 'P0' } } as RunDetail['final_review'] })).toEqual(['see', 'take-in'])
    expect(does(pictured, { final_review: { verdict: 'ACCEPTED', published: true, findings: { confirmed: 1, worst: 'P3' } } as RunDetail['final_review'] })).toEqual(['see', 'look', 'follow-up'])
    expect(does(pictured, { launch: { command: 'review', at: NOW - 9, ended: NOW - 8, exit: 143, said: null } })).toEqual(['take-in', 'see', 'look'])
    expect(does(pictured, {}, landing({ has: true }))).toEqual(['see', 'look'])
  })

  it('says what stands out on its pages before it is taken in', () => {
    const note = { text: 'A click on "Pay" does not reach it.', screens: [], before: false }
    const tasks = [merged('a'), merged('b', { screens: { images: 1, taking: null, at: NOW - 50, notes: [note.text] } })]
    const says = (over: Partial<RunDetail> = {}, where = landing(), notes: Note[] = [note]) => nextOf(run(tasks, { verification_status: 'PASS', ...over }), NOW, where, undefined, notes)
    const one = 'One thing stands out on its pages: A click on "Pay" does not reach it.'
    expect(says()).toMatchObject({ lamp: 'green', text: 'Both tasks are in and the checks pass.', why: `${one} 12 files, 340 lines added and 25 removed.`, act: { do: 'take-in' }, held: false })
    expect(says({}, landing(), [{ ...note, before: true }])?.why).toBe('12 files, 340 lines added and 25 removed.')
    // Beside what stands in the way, and where its final review could not tell.
    expect(says({}, landing({ dirty: { total: 1, paths: ['README.md'] } }))).toMatchObject({ held: true, why: expect.stringMatching(/^One thing stands out on its pages: .* Commit or stash/) })
    expect(says({ final_review: { verdict: 'UNKNOWN', published: true } as RunDetail['final_review'] })?.why).toContain(one)
    // What its review refused comes first, and what is in is in.
    expect(says({ final_review: { verdict: 'FAIL', published: true, findings: { confirmed: 1, worst: 'P0' } } as RunDetail['final_review'] })?.why ?? '').not.toContain('stands out')
    expect(says({}, landing({ has: true }))?.why ?? '').not.toContain('stands out')
  })

  it('says that nobody saw its pages before it is taken in', () => {
    const unseen = { reason: 'its pages need a server', offer: 'npm run dev' }
    const tasks = [merged('a'), merged('b', { screens: { images: 0, taking: null, at: NOW - 50, unseen } })]
    const says = (over: Partial<RunDetail> = {}, where = landing()) => nextOf(run(tasks, { verification_status: 'PASS', ...over }), NOW, where)
    expect(says()).toMatchObject({ lamp: 'green', why: 'Nobody saw the pages that b changed. 12 files, 340 lines added and 25 removed.', act: { do: 'take-in' } })
    expect(says({}, landing({ has: true }))?.why ?? '').not.toContain('Nobody')
  })

  it('takes a finished run in, once its checks pass', () => {
    const done = (over: Partial<RunDetail> = {}, where: RunLanding | null = landing()) => nextOf(run([merged('a'), merged('b')], { verification_status: 'PASS', ...over }), NOW, where)
    expect(done()).toEqual({
      lamp: 'green',
      text: 'Both tasks are in and the checks pass.',
      why: '12 files, 340 lines added and 25 removed.',
      act: { do: 'take-in' },
      held: false,
      also: [{ do: 'review' }, { do: 'see', tab: 'changes', label: 'See the changes' }, { do: 'follow-up' }],
    })
    // What a task's own review left to you is said before the run is taken in, unless a final review sums it all up.
    const asks = { ...merged('b'), trail: [], findings: { P0: 0, P1: 0, P2: 0, P3: 0, unlabelled: 0, plausible: 0, decision: 1, confirmed: 0, worst: null } }
    expect(done({ tasks: [merged('a'), asks] })?.why).toBe('1 finding is left for you to decide, in b. 12 files, 340 lines added and 25 removed.')
    const passed = { verdict: 'PASS', published: true } as RunDetail['final_review']
    expect(done({ tasks: [merged('a'), asks], final_review: passed })?.why).toBe('12 files, 340 lines added and 25 removed.')
    expect(done({ final_review: passed })?.text).toBe('Both tasks are in. The checks and the final review pass.')
    expect(done({ final_review: passed })?.also).toEqual([{ do: 'see', tab: 'changes', label: 'See the changes' }, { do: 'follow-up' }])
    expect(done({ verification_status: null })).toMatchObject({ text: 'Both tasks are in.', why: expect.stringContaining('The run has no checks of its own.') })
    expect(done({ verification_status: 'FAIL' })).toMatchObject({
      lamp: 'red',
      text: 'Both tasks are in, but the checks fail.',
      act: { do: 'fix', of: 'checks' },
      also: [{ do: 'see', tab: 'verification' }, { do: 'checks' }],
    })
    expect(done({ final_review: { verdict: 'FAIL', published: true, findings: { confirmed: 1, worst: 'P0' } } as RunDetail['final_review'] })).toMatchObject({
      text: 'The final review asks for changes.',
      why: 'It confirmed 1 finding, a P0.',
      act: { do: 'fix', of: 'review' },
      also: [{ do: 'see', tab: 'changes', findings: true }, { do: 'take-in' }],
    })
    // forge lets it in: what was found is too small to hold it back, and is there to be read.
    expect(done({ final_review: { verdict: 'ACCEPTED', published: true, findings: { confirmed: 1, plausible: 0, decision: 1, worst: 'P3' } } as RunDetail['final_review'] })).toMatchObject({
      lamp: 'green',
      text: 'Both tasks are in. The checks and the final review pass.',
      why: expect.stringMatching(/^Its reviewer confirmed 1 finding, a P3, and leaves 1 for you to decide\./),
      act: { do: 'take-in' },
      also: [{ do: 'see', tab: 'changes', findings: true }, { do: 'follow-up' }],
    })
    // A review that settles nothing says nothing against the work either.
    const unclear = { lamp: 'hollow-amber', why: 'Both tasks are in and the checks pass.', act: { do: 'review' }, also: [{ do: 'take-in' }, { do: 'see', tab: 'changes' }] }
    const rare = { P0: 0, P1: 1, P2: 0, P3: 0, unlabelled: 0, plausible: 0, decision: 0, confirmed: 1, worst: 'P1' as const }
    expect(done({ final_review: finalReview({ verdict: 'ACCEPTED', findings: rare }) })).toMatchObject({
      text: 'Both tasks are in. The checks and the final review pass.',
      why: expect.stringMatching(/^Its reviewer confirmed 1 finding, a P1\. The P1 takes something that hardly ever happens, so the review passes all the same\./),
    })
    expect(done({ final_review: { verdict: 'UNKNOWN', published: true } as RunDetail['final_review'] })).toMatchObject({ text: 'The final review has no clear verdict.', ...unclear })
    expect(done({ final_review: { verdict: 'INVALIDATED', published: true } as RunDetail['final_review'] })).toMatchObject({ text: 'The final review does not count: files changed while it read them.', ...unclear })
    // The branch has it already: forge took it in, or somebody merged it.
    expect(done({}, landing({ has: true, branch: 'dev' }))).toMatchObject({ lamp: 'green', text: 'Both tasks are in dev.', also: [{ do: 'see' }] })
    expect(done({}, landing({ has: true }))?.act).toBeUndefined()
  })

  it('says that it is in the moment forge took it in, before git is asked again', () => {
    const taken = (ago: number, where: RunLanding | null | undefined = landing()) => nextOf(run([merged('a'), merged('b')], { verification_status: 'PASS', landed: { branch: 'dev', at: NOW - ago } }), NOW, where)
    expect(taken(1)).toMatchObject({ lamp: 'green', text: 'Both tasks are in dev.' })
    expect(taken(1)?.act).toBeUndefined()
    // The clock of the page is a few seconds behind the file's.
    expect(taken(-3)?.text).toBe('Both tasks are in dev.')
    // What git says counts from then on: the branch was put back since.
    expect(taken(60)).toMatchObject({ text: 'Both tasks are in and the checks pass.', act: { do: 'take-in' } })
    expect(taken(60, landing({ has: true, branch: 'main' }))?.text).toBe('Both tasks are in main.')
    expect(taken(60, null)?.text).toBe('Both tasks are in dev.')
  })

  it('says that it is on the server alone, and brings your branch up to date with that instead of merging it again', () => {
    const remote = { branch: 'origin/main', behind: 30, ahead: 0 }
    const done = (where: RunLanding | null, over: Partial<RunDetail> = {}, chain?: Chain) => nextOf(run([merged('a'), merged('b')], { verification_status: 'PASS', ...over }), NOW, where, chain)
    expect(done(landing({ remote }))).toEqual({
      lamp: 'green',
      text: 'Both tasks are in origin/main.',
      why: 'Your own main does not have them yet.',
      act: { do: 'catch-up' },
      also: [{ do: 'see', tab: 'changes', label: 'See the changes' }],
    })
    expect(nextOf(run([merged('a')], { verification_status: 'PASS' }), NOW, landing({ remote }))).toMatchObject({ text: "The run's work is in origin/main.", why: 'Your own main does not have it yet.' })
    // Your own branch counts for more, and files that are not committed or lines that both changed say nothing here.
    expect(done(landing({ remote, has: true }))).toMatchObject({ text: 'Both tasks are in main.' })
    expect(done(landing({ remote, dirty: { total: 1, paths: ['README.md'] } }))?.act).toEqual({ do: 'catch-up' })
    // Of a run whose branch is gone the list still knows it.
    expect(done(null, { landed: { branch: 'origin/main', at: null, remote: true } })).toMatchObject({ text: 'Both tasks are in origin/main.', why: 'Your own branch does not have them yet.' })
    expect(done(null, { landed: { branch: 'origin/main', at: null, remote: true } })?.act).toBeUndefined()
    // The next stage, or the run that goes on from it, stays within reach.
    const later = { stages: [{ title: 'Orders from a cart.', goal: '' }], stage: null }
    expect(done(landing({ remote }), { later })).toMatchObject({ why: expect.stringContaining('Next: Orders from a cart.'), act: { do: 'catch-up' }, also: [{ do: 'next-stage' }, { do: 'see' }] })
    const then = { key: 'k2', title: 'Refunds in parts', state: 'finished', landed: false } as const
    expect(done(landing({ remote }), {}, { before: null, then })?.also?.map((one) => one.do)).toEqual(['run', 'see'])
    expect(done(landing({ remote }), {}, { before: null, then: { ...then, landed: true } })?.also?.map((one) => one.do)).toEqual(['see'])
  })

  it('has nothing to take in when the run changed nothing', () => {
    const none = landing({ change: { files: 0, added: 0, removed: 0 } })
    const done = (over: Partial<RunDetail> = {}) => nextOf(run([merged('a'), merged('b')], { verification_status: 'PASS', ...over }), NOW, none)
    expect(done()).toEqual({ lamp: 'green', text: 'Both tasks are in.', why: 'The run changed nothing, so there is nothing to take in.', act: undefined, also: [{ do: 'follow-up' }] })
    const later = { stages: [{ title: 'Orders from a cart.', goal: '' }], stage: null }
    expect(done({ later })).toMatchObject({ why: expect.stringContaining('Next: Orders from a cart.'), act: { do: 'next-stage' }, also: [] })
    expect(done({ verification_status: 'FAIL' })?.act).toEqual({ do: 'fix', of: 'checks' })
  })

  it('names the run that goes on from it, wherever that one stands, and leads there', () => {
    const chain = (state: Link['state'], over: Partial<Link> = {}): Chain => ({ before: null, then: { key: 'k2', title: 'Refunds in parts', state, landed: false, ...over } })
    const done = (state: Link['state'], over: Partial<RunDetail> = {}, where: RunLanding | null = landing()) =>
      nextOf(run([merged('a'), merged('b')], { verification_status: 'PASS', ...over }), NOW, where, chain(state))
    const see = { do: 'see', tab: 'changes', label: 'See the changes' }
    expect(done('running')).toEqual({
      lamp: 'amber',
      text: 'Both tasks are in.',
      why: '“Refunds in parts” goes on from here: it is at work.',
      act: { do: 'run', run: 'k2', label: 'Open that run' },
      also: [{ do: 'take-in' }, see],
    })
    expect(done('planning')).toMatchObject({ lamp: 'amber', act: { do: 'plan', run: 'k2', label: 'See its planning' } })
    expect(done('planned')).toMatchObject({ lamp: 'hollow-red', why: expect.stringContaining('its plan waits for your approval'), act: { do: 'plan', run: 'k2', label: 'Review its plan' } })
    expect(done('needs-you')).toMatchObject({ lamp: 'hollow-red', why: expect.stringContaining('and needs you') })
    // The last of them brings all: this one is not taken in on its own any more.
    expect(done('finished')).toMatchObject({ lamp: 'green', why: '“Refunds in parts” went on from here and is done. Taking it in brings this run too.', also: [see] })
    // What was wrong with this run is said, and is not to be fixed twice, unless the fix came to nothing.
    const wrong = { verification_status: 'FAIL' }
    expect(done('running', wrong)).toMatchObject({ lamp: 'amber', text: 'Both tasks are in, but the checks fail.', also: [see] })
    expect(done('failed', wrong)).toMatchObject({ lamp: 'red', also: [{ do: 'fix', of: 'checks' }, see] })
    expect(done('stopped', { final_review: { verdict: 'FAIL', published: true } as RunDetail['final_review'] })).toMatchObject({
      text: 'Both tasks are in, and the final review asks for changes.',
      also: [{ do: 'fix', of: 'review' }, see],
    })
    const apart = { integration: { base: null, accepted: null, integrations: [{ name: 'integrate-1', at: NOW, ended: NOW, state: 'checks', branch: 'main', commit: null, conflicts: [] }] } }
    expect(done('running', apart)).toMatchObject({ text: 'Both tasks are in, but the checks fail on main and this run together.', also: [see] })
    expect(done('failed', apart)?.also).toEqual([{ do: 'fix', of: 'together' }, see])
    // In your branch already, with more on the way.
    expect(done('running', {}, landing({ has: true }))).toMatchObject({ lamp: 'amber', text: 'Both tasks are in main.', act: { do: 'run' }, also: [see] })
    expect(nextOf(run([merged('a')], { landed: { branch: 'main', at: NOW } }), NOW, undefined, chain('finished', { landed: true }))).toEqual({ lamp: 'green', text: "The run's work is in main.", why: undefined, also: [see] })
  })

  it('says that a run brings the one it goes on from', () => {
    const before = { key: 'k0', title: 'The tests fail at the end', state: 'finished', landed: false } as const
    const why = (landed: boolean) => nextOf(run([merged('a')], { verification_status: 'PASS' }), NOW, landing({ change: null }), { before: { ...before, landed }, then: null })?.why
    expect(why(false)).toBe('Taking it in brings “The tests fail at the end” too.')
    expect(why(true)).toBeUndefined()
  })

  it('plans the next stage while its goal has one, before anything else', () => {
    const later = { stages: [{ title: 'Orders from a cart.', goal: '' }, { title: 'Receipts', goal: '' }], stage: null }
    const done = (over: Partial<RunDetail> = {}, where: RunLanding | null = landing({ change: null })) => nextOf(run([merged('a'), merged('b')], { verification_status: 'PASS', later, ...over }), NOW, where)
    expect(done()).toMatchObject({
      text: 'Both tasks are in and the checks pass.',
      why: 'This is stage 1 of 3 of its goal. Next: Orders from a cart.',
      act: { do: 'next-stage' },
      held: false,
      also: [{ do: 'take-in' }, { do: 'review' }, { do: 'see' }],
    })
    expect(done({ later: { stages: later.stages.slice(1), stage: 2 } })?.why).toBe('This is stage 2 of 3 of its goal. Next: Receipts.')
    // What keeps it out of the user's branch does not hold up the next stage, which goes on from the run's own work.
    expect(done({}, landing({ change: null, dirty: { total: 1, paths: ['README.md'] } }))).toMatchObject({ act: { do: 'next-stage' }, held: false, also: [{ do: 'review' }, { do: 'see' }] })
    expect(done({}, landing({ has: true, change: null }))).toMatchObject({ text: 'Both tasks are in main.', why: expect.stringContaining('Next: Orders'), act: { do: 'next-stage' } })
    // The last stage is a run as any other.
    expect(done({ later: { stages: [], stage: 3 } })).toMatchObject({ act: { do: 'take-in' }, also: [{ do: 'review' }, { do: 'see' }, { do: 'follow-up' }] })
    // Checks that fail come first.
    expect(done({ verification_status: 'FAIL' })?.act).toEqual({ do: 'fix', of: 'checks' })
  })

  it('says what to do before the run can be taken in', () => {
    const done = (where: RunLanding) => nextOf(run([merged('a')], { verification_status: 'PASS' }), NOW, where)
    expect(done(landing({ dirty: { total: 1, paths: ['README.md'] } }))).toMatchObject({ held: true, why: expect.stringContaining('Commit or stash your own changes first: README.md.') })
    expect(heldBy(landing({ dirty: { total: 12, paths: ['a', 'b', 'c', 'd'] } }))).toBe('Commit or stash your own changes first: a, b and 10 more.')
    // New files, which a stash would leave where they are, are only ever told of where the run brings some of those names.
    expect(heldBy(landing({ dirty: { total: 1, paths: ['notes.md'], new: true } }))).toBe('A new file of yours is in the way, for the run brings one of that name: notes.md. Commit, move or remove yours first.')
    expect(heldBy(landing({ dirty: { total: 12, paths: ['a', 'b', 'c', 'd'], new: true } }))).toBe('New files of yours are in the way, for the run brings some of the same names: a, b and 10 more. Commit, move or remove yours first.')
    expect(heldBy(landing({ branch: null }))).toContain('on no branch')
    expect(done(landing({ gone: true, branch: null, change: null }))?.act).toBeUndefined()
    expect(heldBy(landing())).toBeNull()
  })

  it('says what could not even begin, in forge\'s own words', () => {
    const at = NOW - 100
    const tried = (command: string, exit: number | null, said: string | null, over: Partial<RunDetail> = {}, where = landing()) =>
      nextOf(run([merged('a')], { verification_status: 'PASS', launch: { command, at, ended: at + 1, exit, said }, ...over }), NOW, where)
    const refused = 'forge run: review_harness.sh: no reviewer is set up on this computer'
    expect(tried('review', 2, refused)).toEqual({
      lamp: 'red',
      text: 'The final review could not start.',
      tried: at,
      words: expect.stringContaining('no reviewer is set up on this computer'),
      act: { do: 'review' },
      also: [{ do: 'take-in' }, { do: 'see', tab: 'changes', label: 'See the changes' }],
    })
    expect(tried('verify', 1, 'x')).toMatchObject({ text: 'The checks could not start.', act: { do: 'checks' } })
    expect(tried('integrate', 3, 'x')).toMatchObject({ text: 'forge could not take the run in.', act: { do: 'take-in' }, also: [{ do: 'see' }] })
    // One that did its work has an answer of its own, whatever it is.
    for (const exit of [0, 5, 6]) expect(tried('review', exit, 'x')?.text).toBe('The task is in and the checks pass.')
    // One that was ended from outside left no word.
    expect(tried('review', null, null, { launch: { command: 'review', at, ended: null, exit: null, said: null } })).toMatchObject({ text: 'The final review could not start.', why: expect.stringContaining('Its process is gone') })
    // One that wrote down how it went did begin, whatever its exit code.
    const moved = { base: null, accepted: null, integrations: [{ name: 'integrate-1', at, ended: at + 5, state: 'moved', branch: 'main', commit: null, conflicts: [] }] }
    expect(tried('integrate', 3, 'branch or working tree changed during verification', { integration: moved })).toMatchObject({ text: 'main moved on while the checks ran, so the run is not in it yet.' })
    // What holds it now, or a later try, says more.
    expect(tried('integrate', 3, 'x', {}, landing({ dirty: { total: 1, paths: ['README.md'] } }))).toMatchObject({ text: 'The task is in and the checks pass.', held: true })
    expect(tried('review', 2, 'x', { final_review: { verdict: 'PASS', published: true, at: NOW - 5 } as RunDetail['final_review'] })?.text).toBe('The task is in. The checks and the final review pass.')
  })

  it('says how the last try to take it in ended, until more work merged', () => {
    const tried = (state: string, over: Partial<NonNullable<RunDetail['integration']>['integrations'][number]> = {}, at = NOW, more: Partial<RunDetail> = {}) =>
      nextOf(
        run([task({ id: 'a', status: 'MERGED', merged_at: NOW - 500 })], {
          verification_status: 'PASS',
          integration: { base: null, accepted: null, integrations: [{ name: 'integrate-1', at, ended: at + 5, state, branch: 'main', commit: null, conflicts: [], ...over }] },
          ...more,
        }),
        NOW,
        landing(),
      )
    expect(tried('conflict', { conflicts: ['src/cart.py'] })).toMatchObject({ lamp: 'red', text: 'main and this run changed the same lines.', why: expect.stringContaining('In src/cart.py.'), tried: NOW, act: { do: 'by-hand' }, also: [{ do: 'take-in' }, { do: 'see' }] })
    const fails = (known: boolean) => ({ name: 'test_total', suite: null, file: null, message: null, excerpt: null, known, log_line: null, lane: 'unit' })
    expect(tried('checks', { checks: { status: 'FAIL', command: null, state: 'done', mode: 'lanes', failing: [fails(false), fails(true)] } })).toMatchObject({
      text: 'The checks fail on main and this run together.',
      why: '1 test fails. Nothing changed in main.',
      act: { do: 'fix', of: 'together' },
      also: [{ do: 'see', tab: 'verification', label: 'See what failed' }, { do: 'take-in' }],
    })
    expect(tried('checks')?.why).toBe('Nothing changed in main.')
    expect(tried('refused', { said: 'gpg: signing failed: No secret key' })).toMatchObject({
      lamp: 'red',
      text: 'git could not merge this run into main.',
      words: 'gpg: signing failed: No secret key',
      why: 'Nothing changed in main. You can merge it by hand: a terminal opens with the line typed for you.',
      act: { do: 'by-hand' },
      also: [{ do: 'take-in' }, { do: 'see' }],
    })
    const reviewed = (verdict: string | null, at = NOW) => tried('review', {}, NOW, { final_review: { verdict, published: true, at } as RunDetail['final_review'] })
    expect(reviewed('FAIL')).toMatchObject({ lamp: 'red', text: 'The final review asks for changes.', act: { do: 'fix', of: 'review' }, also: [{ do: 'see', tab: 'changes', findings: true }, { do: 'take-in' }] })
    expect(reviewed('UNKNOWN')).toMatchObject({ lamp: 'hollow-amber', text: 'The final review has no clear verdict.', act: { do: 'take-in' } })
    // Its reviewer could not start, whatever an earlier review said; or a later one passes.
    for (const none of [tried('review'), reviewed(null), reviewed('PASS', NOW - 60)]) expect(none).toMatchObject({ lamp: 'hollow-amber', text: 'The final review did not take place.', why: 'Nothing changed in main.', act: { do: 'take-in' } })
    expect(reviewed('PASS', NOW + 60)?.text).toBe('The task is in. The checks and the final review pass.')
    expect(tried('moved')).toMatchObject({ lamp: 'hollow-amber', text: 'main moved on while the checks ran, so the run is not in it yet.' })
    expect(tried('merged')?.text).toBe('The task is in and the checks pass.')
    expect(tried('conflict', {}, NOW - 600)?.text).toBe('The task is in and the checks pass.')
  })

  it('says what stopped the final review, with the key that helps, until another took place', () => {
    const LIMIT: TaskInfra = { cause: 'usage_limit', harness: 'claude', model: null, reset_at: NOW + 4320, detail: null, needs_you: false, hint: null }
    const AUTH: TaskInfra = { ...LIMIT, cause: 'auth', reset_at: null, needs_you: true, hint: 'log in to claude again' }
    const SEE = { do: 'see', tab: 'changes', label: 'See the changes' }
    const review = (infra: TaskInfra | null, at = NOW, verdict: string | null = null) => ({ final_review: { verdict, published: true, at, infra: infra ?? undefined } as RunDetail['final_review'] })
    const kept = (state: string, at: number) => ({ integration: { base: null, accepted: null, integrations: [{ name: 'integrate-1', at, ended: at + 5, state, branch: 'main', commit: null, conflicts: [] }] } })
    const next = (over: Partial<RunDetail>, now = NOW) => nextOf(run([task({ id: 'a', status: 'MERGED', merged_at: NOW - 500 })], { verification_status: 'PASS', ...over }), now, landing())

    // By itself, and at a try to take the run in.
    expect(next(review(AUTH))).toEqual({
      lamp: 'hollow-red',
      text: 'Claude is not signed in.',
      why: 'The final review did not take place.',
      tried: NOW,
      act: { do: 'sign-in', harness: 'claude' },
      also: [{ do: 'review' }, { do: 'take-in' }, SEE],
    })
    expect(next({ ...review(AUTH), ...kept('review', NOW) })).toMatchObject({
      why: 'The final review did not take place, and nothing changed in main.',
      act: { do: 'sign-in' },
      also: [{ do: 'take-in' }, SEE],
    })
    const limited = { ...review(LIMIT), ...kept('review', NOW) }
    expect(next(limited)).toMatchObject({ lamp: 'hollow-amber', text: "Claude's usage limit is reached.", why: expect.stringMatching(/^It lifts at .* in 1h12m\. The final review did not take place, and nothing changed in main\.$/), act: { do: 'take-in' }, also: [SEE] })
    expect(next(limited, NOW + 5000)).toMatchObject({ text: "Claude's usage limit stopped the final review. It has lifted since.", why: 'The final review did not take place, and nothing changed in main.' })
    // The command that ended with it says no more; what came after it does, and so does work that merged since.
    const launch = { command: 'review', at: NOW, ended: NOW + 5, exit: 8, said: 'forge: claude: not logged in' }
    expect(next({ ...review(AUTH), launch })?.text).toBe('Claude is not signed in.')
    expect(next({ ...review(AUTH), ...kept('checks', NOW + 60) })?.text).toBe('The checks fail on main and this run together.')
    expect(next({ ...review(null, NOW + 60, 'PASS'), ...kept('review', NOW) })?.text).toBe('The task is in. The checks and the final review pass.')
    expect(next(review(AUTH, NOW - 600))?.text).toBe('The task is in and the checks pass.')
  })
})

describe('what comes next on a run in several repositories', () => {
  type Part = NonNullable<RunLanding['repos']>[number]
  const part = (name: string, over: Partial<Part> = {}): Part => ({ name, gone: false, branch: 'main', has: false, dirty: null, change: null, ...over })
  const into = (web: Partial<Part> = {}, api: Partial<Part> = {}, over: Partial<RunLanding> = {}) => landing({ repos: [part('web', web), part('api', api)], ...over })
  const checked = (status: string) => ({ verification: { status } }) as object
  const done = (where: RunLanding | null, over: Partial<RunDetail> = {}, repos = inTwo().repos) =>
    nextOf(run([merged('page'), merged('codes')], { ...inTwo(), repos, verification_status: 'PASS', ...over }), NOW, where)

  it('takes it into each with one key', () => {
    const next = done(into())
    expect(next).toMatchObject({ lamp: 'green', text: 'Both tasks are in and the checks pass.', act: { do: 'take-in' } })
    const both = run([merged('page')], { ...inTwo(), verification_status: 'PASS' })
    expect(actLabel(next!.act!, both, into())).toBe('Take it into web and api')
    expect(askOfAct({ do: 'take-in' }, both, into())).toMatchObject({
      title: 'Take this run into web and api?',
      text: 'forge merges it with a copy of main of web and api. It runs the checks of each on the result. Either all of them move, or none does.',
      request: { kind: 'run.integrate', plan: 'k1' },
    })
  })

  it('says before it does so which has no checks, began elsewhere, or has a hook that does not run', () => {
    const two = inTwo(checked('PASS'), { ...checked('UNVERIFIED'), branch: 'develop' })
    const both = run([merged('page')], { ...two, verification_status: 'UNVERIFIED' })
    expect(done(into(), { verification_status: 'UNVERIFIED' }, two.repos)).toMatchObject({ text: 'Both tasks are in and the checks pass.', why: expect.stringContaining('api has no checks of its own.') })
    expect(askOfAct({ do: 'take-in' }, both, into({ hooks: ['pre-commit'] }))?.text).toBe(
      'forge merges it with a copy of main of web and api. It runs the checks of web on the result; api has none. Either all of them move, or none does. api was on develop when the run started; main is the one checked out now. The pre-commit hook of web does not run on it.',
    )
  })

  it('says in which of them its own checks fail', () => {
    const { repos } = inTwo(checked('PASS'), checked('FAIL'))
    expect(done(into(), { verification_status: 'FAIL' }, repos)).toMatchObject({ lamp: 'red', text: 'Both tasks are in, but the checks of api fail.', act: { do: 'fix', of: 'checks' } })
    expect(done(into(), { verification_status: 'FAIL' }, inTwo(checked('FAIL'), checked('FAIL')).repos)?.text).toBe('Both tasks are in, but the checks of web and api fail.')
  })

  it('says where its parts are, and which of them the user has already', () => {
    const all = into({ has: true }, { has: true, branch: 'develop' }, { has: true })
    expect(done(all)?.text).toBe('Both tasks are in main of web and develop of api.')
    expect(done(into({ has: true }))).toMatchObject({ act: { do: 'take-in' }, why: expect.stringContaining('web has its part already.') })
  })

  it('brings one branch up to date where the server alone has the work, or each', () => {
    const remote = { branch: 'origin/main', behind: 3, ahead: 0 }
    const both = into({ remote }, { remote }, { remote })
    expect(done(both)).toMatchObject({ text: 'Both tasks are in origin/main of web and api.', why: 'Your own branches do not have them yet.', act: { do: 'catch-up' } })
    expect(actLabel({ do: 'catch-up' }, runDetail(inTwo()), both)).toBe('Bring your branches up to date')
    const one = into({ has: true }, { remote }, { remote })
    expect(done(one)).toMatchObject({ text: 'Both tasks are in main of web and origin/main of api.', why: 'Your own main of api does not have them yet.' })
    expect(actLabel({ do: 'catch-up' }, runDetail(inTwo()), one)).toBe('Bring main up to date')
  })

  it('says what stood in the way in which of them, and that none has any of it', () => {
    const tried = (state: string, over: object = {}, where = into()) =>
      done(where, {
        integration: {
          base: null,
          accepted: null,
          integrations: [
            {
              name: 'integrate-1', at: NOW, ended: NOW, state, branch: 'main', commit: null, conflicts: [], repo: 'api',
              repos: [{ name: 'web', state: 'held', branch: 'main', commit: null, conflicts: [] }, { name: 'api', state, branch: 'main', commit: null, conflicts: [] }],
              ...over,
            },
          ],
        },
      })
    expect(tried('conflict', { conflicts: ['api/codes.py'] })).toMatchObject({ text: 'main of api and this run changed the same lines.', why: 'In api/codes.py. Nothing changed in your branches. Bring the two together by hand: a terminal opens with the line typed for you.' })
    expect(tried('checks')).toMatchObject({ text: 'The checks fail on main of api and this run together.', why: 'Nothing changed in your branches.' })
    expect(tried('moved')?.text).toBe('main of api moved on while the checks ran, so the run is not in your branches yet.')
    // Once the user merged it there by hand, nothing stands in the way any more: the other one gets its part with the same key.
    const byHand = into({}, { has: true })
    const both = run([merged('page')], { ...inTwo(), verification_status: 'PASS' })
    expect(tried('conflict', { conflicts: ['api/codes.py'] }, byHand)).toMatchObject({ lamp: 'green', text: 'Both tasks are in and the checks pass.', why: '12 files, 340 lines added and 25 removed. api has its part already.', act: { do: 'take-in' } })
    expect(actLabel({ do: 'take-in' }, both, byHand)).toBe('Take it into web')
    expect(askOfAct({ do: 'take-in' }, both, byHand)).toMatchObject({
      title: 'Take this run into web?',
      text: 'forge merges it with a copy of main of web. It runs the checks of web on the result. main of web moves only when all of that went well. api has its part already.',
    })
    expect(tried('conflict', {}, into({ has: true }))?.text).toBe('main of api and this run changed the same lines.')
  })

  it('names the one that holds it up', () => {
    expect(heldBy(into({}, { gone: true }, { gone: true }))).toBe('api is not where it was.')
    expect(heldBy(into({ branch: null }, { branch: null }, { branch: null }))).toBe('web and api are on no branch. Switch each to the one the work should go into.')
    expect(heldBy(into({}, {}, { dirty: { total: 1, paths: ['api/codes.py'] } }))).toBe('Commit or stash your own changes first: api/codes.py.')
    expect(heldBy(into({ has: true, branch: null }))).toBeNull() // nothing goes into that one any more
    expect(heldBy(into())).toBeNull()
  })
})

describe('what comes next on a run with a task that was split', () => {
  const of = (parts: Task[], over: Partial<RunDetail> = {}, cart: Partial<Task> = {}) => nextOf(run([merged('prices'), splitTask(parts, cart), blocked('orders', ['cart'])], over), NOW)
  const pause = { scope: 'harness:claude', class: 'usage_limit', harness: 'claude', model: null, until: NOW + 60, exhausted: false, reset_at: NOW + 3600, needs_you: false, hint: null }

  it('is the question of a part, by its path, with what waits for it', () => {
    const asks = partTask('cart-code', { status: 'NEEDS_INPUT' })
    // That the task it is a part of waits for it goes without saying.
    expect(of([asks, partTask('cart-tests', { status: 'MERGED' })])).toEqual({ lamp: 'hollow-red', text: 'cart/cart-code has a question.', why: 'orders waits for it.', ask: 'cart/cart-code', also: [] })
    expect(of([asks, partTask('cart-tests', { status: 'BLOCKED', deps: ['cart-code'] })])?.why).toBe('cart/cart-tests and orders wait for it.')
  })

  it('is another try of a part that broke, also while the rest works', () => {
    const broke = failed('cart-code')
    expect(of([broke, partTask('cart-tests', { status: 'MERGED' })])).toMatchObject({
      lamp: 'red',
      text: 'cart/cart-code failed its review twice.',
      act: { do: 'go-on', retry: ['cart/cart-code'] },
      also: [{ do: 'task', task: 'cart/cart-code' }],
    })
    const works = { at_work: { command: 'run', at: NOW } }
    expect(of([broke, partTask('cart-tests', { status: 'RUNNING' })], works, { status: 'RUNNING' })?.why).toBe('orders waits for it. The rest of the run goes on.')
    expect(of([broke, partTask('cart-tests', { status: 'MERGED' })], works, { status: 'RUNNING' })?.why).toBe('orders waits for it.')
    // Once the task is in, what became of its parts is over.
    expect(nextOf(run([merged('prices'), splitTask([broke], { status: 'MERGED' })]), NOW)?.text).not.toContain('cart-code')
  })

  it('says which provider stopped a part, or holds one up', () => {
    const infra = { cause: 'usage_limit', harness: 'claude', model: 'claude-opus', reset_at: NOW + 4320, detail: null, needs_you: false, hint: null }
    expect(of([partTask('cart-code', { status: 'INFRA', infra }), partTask('cart-tests')])).toMatchObject({ lamp: 'hollow-amber', text: "Claude's usage limit is reached.", why: expect.stringMatching(/^2 tasks of 3 are left\. It lifts at /) })
    // The parts have a scheduler of their own, and its pauses.
    const held = (parts: Task[]) => {
      const cart = splitTask(parts, { status: 'RUNNING' })
      const decomposition = { ...cart.decomposition!, scheduler: { ...LIVE, pauses: [pause] } }
      return nextOf(run([merged('prices'), { ...cart, decomposition }], { at_work: { command: 'run', at: NOW }, scheduler: LIVE }), NOW)
    }
    expect(held([partTask('cart-code'), partTask('cart-tests', { status: 'MERGED' })])).toMatchObject({ lamp: 'hollow-amber', text: "Claude's usage limit is reached." })
    expect(held([partTask('cart-code'), partTask('cart-tests', { status: 'RUNNING' })])).toBeNull()
  })

  it('has words for each way a part stands in the way', () => {
    const words = (over: Partial<Task>) => whatHolds(partTask('cart-code', over))
    expect([words({ status: 'NEEDS_INPUT' }), words({ status: 'NEEDS_DECISION' }), words({ status: 'EXTERNAL' })]).toEqual(['has a question', 'waits for your decision', 'is a step outside forge'])
    expect([words({ status: 'INTERRUPTED' }), words({ status: 'INFRA' }), words({ status: 'TIMEOUT' })]).toEqual(['was cut off', 'was stopped by the provider', 'ran out of time'])
  })
})

describe('what comes next on a run with a task that is being split', () => {
  const waits = task({ id: 'orders', status: 'BLOCKED', deps: ['cart'], merged_at: null })
  const of = (tasks: Task[], over: Partial<RunDetail> = {}) => nextOf(run(tasks, { split: splitOver({ at: NOW - 30 }), at_work: { command: 'split', at: NOW - 30 }, ...over }), NOW)
  const stop = [{ do: 'stop-split' }]

  it('is the planner that reads it, with its clock and a key to stop it', () => {
    expect(of([merged('prices'), beingSplit(), waits])).toEqual({
      lamp: 'amber',
      text: 'The planner splits cart into parts.',
      why: 'It reads the code first. The run goes on by itself then.',
      since: NOW - 30,
      also: stop,
    })
    const beside = { at_work: { command: 'run', at: NOW - 900 }, scheduler: LIVE }
    expect(of([task({ id: 'prices', status: 'RUNNING' }), beingSplit(), waits], beside)).toMatchObject({ text: 'The planner splits cart into parts.', why: 'The rest of the run goes on beside it.', also: stop })
    // One that the run asks for by itself is its own affair: its row says so.
    expect(of([beingSplit()], { ...beside, split: undefined })).toBeNull()
  })

  it('comes after another task that needs you, and is said with it', () => {
    const asks = task({ id: 'prices', status: 'NEEDS_INPUT', merged_at: null })
    expect(of([asks, beingSplit(), waits])).toEqual({ lamp: 'hollow-red', text: 'prices has a question.', why: 'The planner splits cart into parts.', ask: 'prices', also: [] })
    expect(of([failed('prices'), beingSplit()])).toMatchObject({ text: 'prices failed its review twice.', why: expect.stringContaining('The planner splits cart into parts.'), act: { do: 'go-on', retry: ['prices'] } })
  })

  it('goes on with the parts, from their plan to the first of them at work', () => {
    const parts = [partTask('cart-code'), partTask('cart-tests')]
    const on = { lamp: 'amber', text: 'The run goes on with the parts of cart.', why: 'Each gets a model and a review of its own.', also: [] }
    const cut = splitTask(parts, { status: 'BLOCKED' })
    expect(of([merged('prices'), cut, waits])).toEqual(on)
    // forge hands them over as it makes a task ready for another try.
    expect(of([merged('prices'), cut, waits], { at_work: { command: 'retry', at: NOW - 1 } })).toEqual(on)
    expect(of([merged('prices'), cut, waits], { split: splitOver({ state: 'split', parts: 2 }), at_work: { command: 'run', at: NOW }, scheduler: LIVE })).toBeNull()
    // Another try that has nothing to do with a planner is said as ever.
    expect(of([failed('cart')], { split: splitOver({ state: 'whole' }), at_work: { command: 'retry', at: NOW } })?.text).toBe('A task is being made ready for another try.')
  })

  it('says why the run did not go on with them', () => {
    const cut = splitTask([partTask('cart-code'), partTask('cart-tests')], { status: 'BLOCKED' })
    const alone = (split: Partial<RunSplit>, launch?: RunDetail['launch']) => of([merged('prices'), cut, waits], { split: splitOver({ state: 'split', parts: 2, at: NOW - 90, ended: NOW - 30, ...split }), at_work: undefined, launch })
    const stood = { text: 'The run did not go on by itself.', words: 'Codex drives this run' }
    expect(alone(stood)).toEqual({
      lamp: 'hollow-amber',
      text: 'cart is in 2 parts, but its run did not go on.',
      why: '2 tasks of 3 are left.',
      words: 'Codex drives this run',
      act: { do: 'go-on', retry: [] },
      also: [],
    })
    // It went on since, and stopped for a reason of its own.
    expect(alone(stood, { command: 'resume', at: NOW - 20, ended: NOW - 5, exit: 130, said: 'Terminated' })?.text).toBe('The run stopped with 2 of 3 tasks to go.')
    expect(alone({})?.text).toBe('The run stopped with 2 of 3 tasks to go.')
  })

  it('is the decision again once the planner kept it whole', () => {
    const cart = task({ id: 'cart', status: 'NEEDS_DECISION', merged_at: null })
    expect(of([merged('prices'), cart, waits], { split: splitOver({ state: 'whole', text: 'It is one function.' }), at_work: undefined })).toMatchObject({ lamp: 'hollow-red', text: 'cart waits for your decision.', ask: 'cart' })
  })
})

describe('the words of a log', () => {
  it('are the last error of forge or git, else the last line', () => {
    expect(lastWord('one\nfatal: not a git repository\nsee the log')).toBe('Not a git repository')
    expect(lastWord('one\n\n  two  \n')).toBe('Two')
    expect(lastWord('')).toBeNull()
    expect(lastWord(null)).toBeNull()
  })
})

describe('who drives a run', () => {
  const handoff = (driver: NonNullable<RunDetail['handoff']>['driver']) => runDetail({ handoff: { driver, notes: [], notes_total: 0 } })
  it('is another session than this app, while it is there', () => {
    expect(driverOf(handoff({ harness: 'claude', session: 's', since: 1, last_seen: NOW, stale: false }))).toEqual({ harness: 'Claude', last_seen: NOW })
    expect(driverOf(handoff({ harness: 'claude', session: 's', since: 1, last_seen: 1, stale: true }))).toBeNull()
    expect(driverOf(handoff({ harness: 'forge-dash', session: null, since: 1, last_seen: NOW, stale: false }))).toBeNull()
    expect(driverOf(runDetail())).toBeNull()
  })
})
