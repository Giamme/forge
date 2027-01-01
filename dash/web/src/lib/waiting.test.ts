// What waits for the person now (the bell's "Needs you"): the same tasks and plans as Home counts, and the terminals,
// whether a note told of them or not.
import { describe, expect, it } from 'vitest'
import { inTwo, partsIn, runSummary } from '@/test/runs'
import type { RunSummary } from './forge'
import { inAll, needsOf } from './needs'
import type { Note } from './notifications'
import type { Plan } from './plans'
import type { TerminalInfo } from './terminals'
import { waitingNow } from './waiting'

const NOW = Date.parse('2026-12-23T05:00:00Z')
const ago = (minutes: number) => NOW - minutes * 60_000

const status = (id: string, value: string, title = `Do ${id}`) => ({ id, status: value, difficulty: 'easy', title, accepted: false })

const run = (key: string, over: Partial<RunSummary> = {}): RunSummary => {
  const task_statuses = over.task_statuses ?? []
  const counts: Record<string, number> = {}
  for (const task of task_statuses) counts[task.status] = (counts[task.status] ?? 0) + 1
  return runSummary({ key, goal: `Goal of ${key}`, repo: '/src/shop', repo_root: '/src/shop', created: ago(600) / 1000, updated: ago(60) / 1000, counts, task_count: task_statuses.length, ...over, task_statuses })
}

const plan = (key: string, over: Partial<Plan> = {}): Plan => ({ key, plan_dir: `/plans/${key}`, goal: `Goal of ${key}`, repo: '/src/shop', state: 'failed', ...over }) as Plan

const note = (id: string, over: Partial<Note>): Note => ({ id, kind: 'needs-you', title: id, lamp: 'hollow-red', at: ago(5), read: false, waiting: true, ...over })

const terminal = (id: string, over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  title: 'claude · shop · opus',
  command: ['claude'],
  dir: '/src/shop',
  harness: 'claude',
  opener: 'you',
  cols: 80,
  rows: 24,
  pid: 1,
  started: new Date(ago(300)).toISOString(),
  running: true,
  attached: 0,
  ...over,
})

const lines = (notes: Note[]) => notes.map(({ title, meta }) => `${title} | ${meta ?? ''}`)

describe('what waits now', () => {
  it('has each task and plan that waits, as many as Home counts, with the words of the note that told of it', () => {
    const runs = [
      run('k1', { task_statuses: [status('T1', 'NEEDS_INPUT', 'Reconcile payouts'), status('T2', 'NEEDS_DECISION'), status('T3', 'RUNNING')] }),
      run('k2', { task_statuses: [status('T1', 'EXTERNAL', 'Rotate the key')] }),
      run('k3', { approval: 'waiting', updated: ago(41) / 1000, task_count: 6 }),
      run('k4', { approval: 'waiting', updated: ago(60 * 24 * 8) / 1000 }), // put aside
    ]
    const notes = [note('n2', { title: 'Which date decides the payout day?', meta: 'shop · Reconcile payouts', run: 'k1', task: 'T1' }), note('n1', { title: 'Asked before', run: 'k1', task: 'T2', waiting: false })]
    const waiting = waitingNow({ notes, runs, terminals: [], now: NOW })
    expect(lines(waiting)).toEqual([
      'Which date decides the payout day? | shop · Reconcile payouts',
      'Plan ready: Goal of k3 | 6 tasks · shop',
      'T2 waits for your decision | shop · Do T2',
      'Rotate the key waits on a person | shop · Goal of k2',
    ])
    expect(waiting).toHaveLength(inAll({ ...needsOf(runs, NOW / 1000), stopped: 0 }))
    expect(waiting.map((n) => n.lamp)).toEqual(Array(4).fill('hollow-red'))
    // Nobody knows since when a task waits that no note told of: it has no time.
    expect(waiting.map((n) => n.at)).toEqual([ago(5), ago(41), 0, 0])
    // Nor does a plan wait that the person took off the list.
    expect(waitingNow({ notes, runs, terminals: [], aside: { k3: ago(41) / 1000 }, now: NOW })).toHaveLength(3)
  })

  it('has a part of a task that waits, by its path', () => {
    const runs = [run('k1', { task_statuses: [status('cart', 'BLOCKED')], decomposition: partsIn({ 'cart/cart-code': 'NEEDS_INPUT', 'cart/cart-tests': 'MERGED' }) })]
    const waiting = waitingNow({ notes: [], runs, terminals: [], now: NOW })
    expect(lines(waiting)).toEqual(['cart/cart-code has a question | shop · The cart/cart-code'])
    expect(waiting[0]).toMatchObject({ run: 'k1', task: 'cart/cart-code' })
    const told = note('n1', { title: 'Keep the items sorted?', meta: 'shop · The module', run: 'k1', task: 'cart/cart-code' })
    expect(lines(waitingNow({ notes: [told], runs, terminals: [], now: NOW }))).toEqual(['Keep the items sorted? | shop · The module'])
  })

  it('has the runs that stopped and the goals that came to no plan, as many as Home counts, each with its own lamp', () => {
    const done = { task_statuses: [status('T1', 'MERGED'), status('T2', 'FAIL')] }
    const runs = [
      run('k1', { ...done, updated: ago(30) / 1000 }),
      run('k2', { task_statuses: [status('T1', 'MERGED'), status('T2', 'PENDING')], updated: ago(20) / 1000 }),
      run('k3', { ...done, updated: ago(60 * 24 * 9) / 1000 }), // too long ago
      run('k4', { ...done, updated: ago(70) / 1000 }), // taken off the list
      run('p1', { ...done, updated: ago(10) / 1000 }), // a planning that had tasks: it is listed as that
    ]
    const failed = [plan('p1', { made: ago(12) / 1000 }), plan('p2', { state: 'stopped', made: ago(50) / 1000 })]
    const aside = { k4: ago(70) / 1000 }
    const waiting = waitingNow({ notes: [], runs, terminals: [], failed, aside, now: NOW })
    expect(waiting.map(({ title, meta, lamp }) => `${lamp} | ${title} | ${meta}`)).toEqual([
      'red | No plan: Goal of p1 | shop',
      'hollow-amber | Stopped: Goal of k2 | shop · 1 of 2 done',
      'red | Failed: Goal of k1 | shop · 1 of 2 done',
      'hollow-amber | No plan: Goal of p2 | shop',
    ])
    expect(waiting).toHaveLength(inAll(needsOf(runs, NOW / 1000, aside, failed)))
    expect(waiting.every((n) => n.waiting)).toBe(true)
    // The notes that told of them say why.
    const notes = [
      note('n1', { kind: 'verification', title: 'The checks fail: Goal of k1', meta: 'shop · npm test', lamp: 'red', run: 'k1', waiting: undefined }),
      note('n2', { kind: 'plan-ready', title: 'No plan: Goal of p2', meta: 'shop · the usage limit is reached', lamp: 'red', run: 'p2', waiting: undefined }),
    ]
    expect(lines(waitingNow({ notes, runs, terminals: [], failed, aside, now: NOW }).filter(({ id }) => id.startsWith('n')))).toEqual(['The checks fail: Goal of k1 | shop · npm test', 'No plan: Goal of p2 | shop · the usage limit is reached'])
  })

  it('says why a run did not get into your branch, as the note on that try does', () => {
    const kept = (state: string) => {
      const [{ lamp, title, meta }] = waitingNow({ notes: [], runs: [run('k1', { task_statuses: [status('T1', 'MERGED')], not_taken: { branch: 'main', state, at: 1 } })], terminals: [], now: NOW })
      return `${lamp} | ${title} | ${meta}`
    }
    expect(['conflict', 'refused', 'checks', 'review', 'moved'].map(kept)).toEqual([
      'red | Not taken into main: Goal of k1 | shop · main and this run changed the same lines',
      'red | Not taken into main: Goal of k1 | shop · git could not merge it',
      'red | Not taken into main: Goal of k1 | shop · the checks fail on both together',
      'hollow-amber | Not taken into main: Goal of k1 | shop · the final review did not take place',
      'hollow-amber | Not taken into main: Goal of k1 | shop · main moved on while the checks ran',
    ])
  })

  it('names the repositories of a run in several, that of a task alone, and the one that stood in the way', () => {
    const two = inTwo()
    const both = (key: string, over: Partial<RunSummary>) => run(key, { ...two, ...over })
    const asks = both('k1', { task_statuses: [{ ...status('codes', 'NEEDS_INPUT'), repo: 'api' }] })
    const kept = (state: string, branches: Record<string, string>) => both(`k-${state}`, { task_statuses: [status('T1', 'MERGED')], not_taken: { branch: 'main', state, at: 1, repo: 'api', branches } })
    const all = { notes: [], terminals: [], now: NOW }
    expect(lines(waitingNow({ ...all, runs: [asks] }))[0]).toBe('codes has a question | api · Do codes')
    expect(lines(waitingNow({ ...all, runs: [both('k2', { approval: 'waiting', task_statuses: [status('T1', 'PENDING')] })] }))[0]).toMatch(/\| 1 task · web \+ api$/)
    const said = (state: string, branches: Record<string, string>) => lines(waitingNow({ ...all, runs: [kept(state, branches)] }))[0]
    const [same, other] = [{ web: 'main', api: 'main' }, { web: 'develop', api: 'main' }]
    expect(['conflict', 'refused', 'checks', 'moved'].map((state) => said(state, same))).toEqual([
      'Not taken into main: Goal of k-conflict | web + api · main of api and this run changed the same lines',
      'Not taken into main: Goal of k-refused | web + api · git could not merge it in api',
      'Not taken into main: Goal of k-checks | web + api · the checks of api fail on both together',
      'Not taken into main: Goal of k-moved | web + api · main of api moved on while the checks ran',
    ])
    expect(said('conflict', other)).toMatch(/^Not taken into your branches: /)
    const repos = [{ name: 'web', path: '/src/web' }, { name: 'api', path: '/src/api' }]
    expect(lines(waitingNow({ ...all, runs: [], failed: [plan('p1', { repos, made: NOW / 1000 - 60 })] }))[0]).toBe('No plan: Goal of p1 | web + api')
  })

  it('has the terminals that wait for the person, and not one they were in since', () => {
    const terminals = [
      terminal('a', { turn: 'asks', turn_since: new Date(ago(2)).toISOString(), said: 'Fix the login' }),
      terminal('b', { turn: 'you', unseen: true, name: 'api shell', turn_since: new Date(ago(9)).toISOString() }),
      terminal('c', { turn: 'you' }), // they were in it
      terminal('d', { turn: 'work' }),
      terminal('e', { turn: 'asks', running: false, exit_code: 1 }),
    ]
    const told = note('n7', { kind: 'terminal', title: 'claude asks you something', meta: 'shop · Fix the login', terminal: 'a', at: ago(2) })
    expect(lines(waitingNow({ notes: [told], runs: [], terminals, now: NOW }))).toEqual(['claude asks you something | shop · Fix the login', 'api shell waits for you | claude · opus · shop'])
    // The same words without the note.
    expect(lines(waitingNow({ notes: [], runs: [], terminals: [terminals[0]], now: NOW }))).toEqual(['claude asks you something | shop · Fix the login'])
  })

  it('goes by the notes while forge’s list of runs is not there', () => {
    const notes = [
      note('n3', { kind: 'plan-ready', run: 'k2' }),
      note('n2', { run: 'k1', task: 'T1' }),
      note('n1', { run: 'k1', task: 'T2', waiting: false }),
      note('n0', { kind: 'terminal', terminal: 'gone' }),
    ]
    expect(waitingNow({ notes, runs: undefined, terminals: [], now: NOW }).map((n) => n.id)).toEqual(['n3', 'n2'])
  })
})
