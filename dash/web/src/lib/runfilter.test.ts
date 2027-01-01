// The run filters of Every run (E2): which runs match by state, repository, kind, model, age and final
// review, and the order and words of the run lists.
import { describe, expect, it } from 'vitest'
import { inTwo, runSummary } from '@/test/runs'
import { waitsForApproval, type RunSummary } from './forge'
import { filtering, isRunFilter, matches, namesOf, NO_FILTER, type RunFilter } from './runfilter'
import { orderRuns, runAge, runTag, runTitle, takenIn, tookOf } from './runview'

const NOW = Date.UTC(2026, 11, 16, 15, 0, 0) // ms
const at = (hoursAgo: number) => Math.floor((NOW - hoursAgo * 3_600_000) / 1000)
const filter = (change: Partial<RunFilter>): RunFilter => ({ ...NO_FILTER, ...change })

const working = runSummary({ key: 'w', created: at(1), updated: at(0.01) })
const waiting = runSummary({ key: 'n', counts: { MERGED: 1, NEEDS_INPUT: 1 }, created: at(30), updated: at(29) })
const passed = runSummary({
  key: 'p',
  repo: '/src/web',
  repo_root: '/src/web',
  counts: { MERGED: 2 },
  final_review: 'PASS',
  models: ['sol:high'],
  kind: 'solo',
  created: at(24 * 10),
  updated: at(24 * 10 - 1),
})
const failed = runSummary({ key: 'f', counts: { MERGED: 1, FAIL: 1 }, final_review: 'FAIL', created: at(24 * 40), updated: at(24 * 40) })

describe('matches', () => {
  it('lets every run through with no filter', () => {
    expect(filtering(NO_FILTER)).toBe(false)
    for (const run of [working, waiting, passed, failed]) expect(matches(run, NO_FILTER, NOW)).toBe(true)
  })

  it('leaves out the states and repositories that are unticked', () => {
    const f = filter({ hiddenStates: ['running', 'failed'] })
    expect(filtering(f)).toBe(true)
    expect([working, waiting, passed, failed].filter((run) => matches(run, f, NOW)).map((run) => run.key)).toEqual(['n', 'p'])
    expect(matches(passed, filter({ hiddenRepos: ['web'] }), NOW)).toBe(false)
    expect(matches(working, filter({ hiddenRepos: ['web'] }), NOW)).toBe(true)
  })

  it('leaves a run in several repositories out once all of these are', () => {
    const both = runSummary({ ...inTwo(), key: 'both', created: at(1), updated: at(1) })
    expect(namesOf(both)).toEqual(['web', 'api'])
    expect([['web'], ['api'], ['web', 'api']].map((hiddenRepos) => matches(both, filter({ hiddenRepos }), NOW))).toEqual([true, true, false])
  })

  it('keeps to one kind, one model, a start date and a final review verdict', () => {
    expect(matches(passed, filter({ kind: 'solo' }), NOW)).toBe(true)
    expect(matches(working, filter({ kind: 'solo' }), NOW)).toBe(false)
    expect(matches(passed, filter({ model: 'sol:high' }), NOW)).toBe(true)
    expect(matches(working, filter({ model: 'sol:high' }), NOW)).toBe(false)
    expect(matches(working, filter({ age: '7d' }), NOW)).toBe(true)
    expect(matches(passed, filter({ age: '7d' }), NOW)).toBe(false)
    expect(matches(passed, filter({ age: '30d' }), NOW)).toBe(true)
    expect(matches(failed, filter({ age: '30d' }), NOW)).toBe(false)
    expect(matches(passed, filter({ review: 'pass' }), NOW)).toBe(true)
    expect(matches({ ...passed, final_review: 'ACCEPTED' }, filter({ review: 'pass' }), NOW)).toBe(true)
    expect(matches(failed, filter({ review: 'pass' }), NOW)).toBe(false)
    expect(matches(failed, filter({ review: 'fail' }), NOW)).toBe(true)
    expect(matches(working, filter({ review: 'none' }), NOW)).toBe(true)
    expect(matches(passed, filter({ review: 'none' }), NOW)).toBe(false)
  })

  it('counts today from midnight, in the local time', () => {
    const midnight = new Date(NOW)
    midnight.setHours(0, 0, 0, 0)
    const early = runSummary({ created: Math.floor(midnight.getTime() / 1000) + 60 })
    const yesterday = runSummary({ created: Math.floor(midnight.getTime() / 1000) - 60 })
    expect(matches(early, filter({ age: 'today' }), NOW)).toBe(true)
    expect(matches(yesterday, filter({ age: 'today' }), NOW)).toBe(false)
  })

  it('takes a saved filter only when it is whole', () => {
    expect(isRunFilter(NO_FILTER)).toBe(true)
    expect(isRunFilter(filter({ hiddenStates: ['failed'], model: 'sol:high' }))).toBe(true)
    expect(isRunFilter({ ...NO_FILTER, age: 'forever' })).toBe(false)
    expect(isRunFilter({ hiddenStates: [] })).toBe(false)
    expect(isRunFilter(null)).toBe(false)
  })
})

describe('the run lists', () => {
  it('puts the runs at work first, then those waiting on you, then the rest by when they changed', () => {
    const planned = runSummary({ key: 'pl', counts: { PENDING: 3 }, updated: at(48) })
    expect(orderRuns([failed, passed, waiting, planned, working], 'all', '', NOW).map((r) => r.key)).toEqual(['w', 'n', 'pl', 'p', 'f'])
  })

  it('keeps Active to runs at work, waiting, planned or changed in the last day', () => {
    const recent = runSummary({ key: 'r', counts: { MERGED: 2 }, updated: at(2) })
    expect(orderRuns([failed, passed, recent, waiting, working], 'active', '', NOW).map((r) => r.key)).toEqual(['w', 'n', 'r'])
  })

  it('finds runs by the words of their goal, repository or id', () => {
    const list = [working, passed]
    expect(orderRuns(list, 'all', 'web', NOW).map((r) => r.key)).toEqual(['p'])
    expect(orderRuns(list, 'all', 'AUTH middleware', NOW).map((r) => r.key)).toEqual(['w', 'p'])
    expect(orderRuns(list, 'all', 'auth nothing', NOW)).toEqual([])
  })

  it('names a run by its goal, else its id, and tags what it waits for or how its review went', () => {
    expect(runTitle({ goal: '  ', run_id: '20261216-1', key: 'k' })).toBe('20261216-1')
    expect(runTitle({ goal: null, run_id: null, key: 'k' })).toBe('k')
    expect(runTag(waiting)).toEqual({ text: 'Needs input', alert: true })
    expect(runTag(passed)).toEqual({ text: 'Reviewed', alert: false })
    expect(runTag({ ...failed, counts: { MERGED: 2 } })).toEqual({ text: 'Review failed', alert: true })
    expect(runTag({ ...passed, final_review_outdated: true })).toEqual({ text: 'Review outdated', alert: false })
    expect(runTag({ ...passed, final_review: 'ACCEPTED' })).toEqual({ text: 'Reviewed', alert: false })
    expect(runTag({ ...passed, final_review: 'UNKNOWN' })).toEqual({ text: 'No clear verdict', alert: false })
    expect(runTag(working)).toBeNull()
    // A plan nothing ran needs you at its approval table; one that started, or whose planning failed, did not get on.
    const planned = { counts: { PENDING: 2 }, task_count: 2 }
    expect(runTag(runSummary({ ...planned, approval: 'waiting' }))).toEqual({ text: 'Plan waiting', alert: true })
    expect(runTag(runSummary({ ...planned, approval: 'failed' }))).toEqual({ text: 'No plan', alert: true })
    expect(runTag(runSummary(planned))).toEqual({ text: '0 of 2', alert: false })
    // Of a single task the lamp says all there is.
    expect(runTag(runSummary({ kind: 'solo', counts: { FAIL: 1 }, task_count: 1 }))).toBeNull()
    // A run that stopped part done says how far it is, whatever its checks said of that part.
    expect(runTag(runSummary({ counts: { MERGED: 2, FAIL: 1 }, task_count: 3, verification_status: 'PASS' }))).toEqual({ text: '2 of 3', alert: false })
    expect(runTag(runSummary({ counts: { MERGED: 2 }, verification_status: 'FAIL' }))).toEqual({ text: 'Checks fail', alert: true })
    const landed = { branch: 'main', at: 1 }
    expect(runTag(runSummary({ counts: { MERGED: 2 }, final_review: 'PASS', landed }))).toEqual({ text: 'In main', alert: false })
    const kept = (state: string) => runTag(runSummary({ counts: { MERGED: 2 }, final_review: 'PASS', not_taken: { branch: 'main', state, at: 1 } }))
    expect(['checks', 'moved'].map(kept)).toEqual([{ text: 'Not in main', alert: true }, { text: 'Not in main', alert: false }])
    // One that went on after it was taken in has work that is not there.
    const words = (counts: Record<string, number>, where?: RunSummary['landed']) => takenIn(runSummary({ counts, landed: where }))
    expect([words({ MERGED: 2 }, landed), words({ MERGED: 1, FAIL: 1 }, landed), words({ MERGED: 1, PENDING: 1 }, landed)]).toEqual(['In main', null, null])
    expect([words({ MERGED: 2 }, { ...landed, branch: null }), words({ MERGED: 2 })]).toEqual(['Taken in', null])
    expect(runAge(working, true, NOW)).toBe('1h00m')
    // Its plan waited an hour for a yes, which is not work; what it worked before it stopped once is.
    const again = { ...working, at_work: { command: 'run', at: NOW / 1000 - 42 } }
    expect(runAge(again, true, NOW)).toBe('42s')
    expect(runAge({ ...again, worked: 60 }, true, NOW)).toBe('1m42s')
    expect(runAge(passed, false, NOW)).toBe('9 d ago')
  })

  it('names each repository of a run in several, and the branch that they share', () => {
    const both = (web: object, api: object, over: Partial<RunSummary> = {}) => runSummary({ ...inTwo(web, api), key: 'both', ...over })
    const [web, api] = [{ branch: 'main', at: 1 }, { branch: 'develop', at: 1 }]
    // As a whole it is in none by name: which it is in each says its repository.
    const landed = { branch: null, at: 1 }
    expect(takenIn(both({ landed: web }, { landed: web }, { landed }))).toBe('In main')
    expect(takenIn(both({ landed: web }, { landed: api }, { landed }))).toBe('Taken in')
    expect(takenIn(both({ landed: web }, { changed: false }, { landed }))).toBe('In main')
    expect(takenIn(both({ landed: web }, {}))).toBeNull()
    const not = (branches: Record<string, string>) => runTag(both({}, {}, { not_taken: { branch: 'main', state: 'conflict', at: 1, repo: 'web', branches } }))?.text
    expect([not({ web: 'main', api: 'main' }), not({ web: 'main', api: 'develop' })]).toEqual(['Not in main', 'Not in your branches'])
    const list = [both({}, { branch: 'cards' }), runSummary({ key: 'shop', repo: '/src/shop', repo_root: '/src/shop', repo_branch: 'main' })]
    for (const words of ['web', 'api', 'cards', 'web + api']) expect(orderRuns(list, 'all', words, NOW).map((r) => r.key)).toEqual(['both'])
  })

  it('tells how long forge worked on a run, not how long ago it began', () => {
    // It ran two minutes, and was taken in the day after.
    const run = runSummary({ counts: { MERGED: 2 }, created: at(30), updated: at(1) })
    expect(tookOf({ ...run, worked: 120 }, NOW / 1000)).toBe(120)
    expect(tookOf({ ...run, worked: 0 }, NOW / 1000)).toBe(0)
    expect(tookOf(run, NOW / 1000)).toBe(29 * 3600) // in a terminal: all that is known
    expect(tookOf({ ...run, created: null }, NOW / 1000)).toBeNull()
  })

  it('counts a plan at its approval table as waiting for you for a week', () => {
    const now = NOW / 1000
    expect(waitsForApproval({ approval: 'waiting', updated: now - 6 * 86_400, created: null }, now)).toBe(true)
    expect(waitsForApproval({ approval: 'waiting', updated: now - 8 * 86_400, created: null }, now)).toBe(false)
    expect(waitsForApproval({ approval: 'waiting', updated: null, created: null }, now)).toBe(true)
    expect(waitsForApproval({ updated: now, created: now }, now)).toBe(false)
  })
})
