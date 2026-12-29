// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { beingSplit, partsIn, partTask, runSummary, splitTask } from '@/test/runs'
import type { RunSummary } from './forge'
import { countAtWork, hasBroken, inTheWay, look, mayWork, reviewLook, runLook, runState, runWaitingWord, standingsOf, STATUS, statusesOf, stripOf, taskLook, verdictOn } from './status'

// forge-ui's own vocabulary: its run model's sets, and the words its reader writes.
function forgeUiWords(): string[] {
  const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
  const model = read('../../../../ui/forge_ui/static/runmodel.js')
  const reader = read('../../../../ui/forge_ui/reader.py')
  const words = new Set<string>()
  for (const name of ['DONE', 'BAD', 'WAITING']) {
    const set = model.match(new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`))
    expect(set, `runmodel.js has no ${name} set`).not.toBeNull()
    for (const word of set![1].matchAll(/'([A-Z_]+)'/g)) words.add(word[1])
  }
  for (const word of model.matchAll(/SENT_BACK = new Map\(\[([\s\S]*?)\]\)\);/g)) {
    for (const w of word[1].matchAll(/\['([A-Z_]+)'/g)) words.add(w[1])
  }
  for (const name of ['_STOPPED = \\(', '_WAITING_STATUS = frozenset\\(\\(']) {
    const tuple = reader.match(new RegExp(`${name}([^)]*)\\)`))
    expect(tuple, `reader.py has no ${name}`).not.toBeNull()
    for (const word of tuple![1].matchAll(/'([A-Z_]+)'/g)) words.add(word[1])
  }
  for (const word of reader.matchAll(/'(PENDING|RUNNING|MERGED)'/g)) words.add(word[1])
  return [...words]
}

describe('status words', () => {
  it('give every status forge-ui knows a lamp and a word', () => {
    const words = forgeUiWords()
    expect(words).toEqual(expect.arrayContaining(['MERGED', 'FAIL', 'NEEDS_INPUT', 'PENDING', 'RUNNING', 'BOUNCED']))
    for (const word of words) {
      expect(STATUS[word], word).toBeDefined()
      expect(STATUS[word].word.length, word).toBeGreaterThan(0)
    }
  })

  it('keep an unknown word readable, and say accepted once merged', () => {
    expect(look('NEW_THING')).toEqual({ lamp: 'off', word: 'new thing' })
    expect(look(null)).toEqual(STATUS.PENDING)
    expect(taskLook({ status: 'MERGED', accepted: true })).toEqual(STATUS.ACCEPTED)
    expect(taskLook({ status: 'MERGED', accepted: true, unchanged: true })).toEqual(STATUS.NOCHANGES)
    expect(taskLook({ status: 'FAIL', accepted: true })).toEqual(STATUS.FAIL)
  })

  it('say of a final review its verdict, or how it stands without one', () => {
    const words = (verdict: string | null, state: string) => reviewLook({ verdict, state }).word
    expect([words('PASS', 'done'), words('FAIL', 'done'), words(null, 'running'), words(null, 'orphaned')]).toEqual(['passed', 'asks for changes', 'at work', 'cut off'])
    expect([reviewLook({ verdict: null, state: 'orphaned' }).lamp, words(null, 'infra')]).toEqual(['hollow-amber', 'stopped by the provider'])
    expect([words('UNKNOWN', 'done'), words('INVALIDATED', 'done')]).toEqual(['no clear verdict', 'does not count'])
    expect(reviewLook({ verdict: 'ACCEPTED', state: 'done' })).toEqual({ lamp: 'hollow-green', word: 'passed with findings' })
  })

  it('take a review for what forge took it for, which its reviewer did not always say', () => {
    const reviewed = (verdict: string | null, ...ends: string[]) =>
      verdictOn({ trail: [{ attempt: 1, dwarf: null, verdict, findings: null, worst: null, reason: 'first', executions: [] }], attempts: ends.map((status) => ({ attempt: 1, status, infra: null })) }, 1)
    expect([reviewed('PASS', 'PASS'), reviewed('FAIL', 'FAIL'), reviewed(null, 'INFRA')]).toEqual(['PASS', 'FAIL', null])
    // It confirmed only what is too small to hold the work back, or passed work with a finding that is not, or tests that fail.
    expect([reviewed('FAIL', 'PASS'), reviewed('PASS', 'FAIL')]).toEqual(['ACCEPTED', 'FAIL'])
    // Reviewed twice, and taken in by a person over what the review found.
    expect([reviewed('FAIL', 'UNKNOWN', 'PASS'), reviewed('FAIL', 'FAIL', 'MERGED')]).toEqual(['ACCEPTED', 'FAIL'])
    // A forge that does not say how the tries ended.
    expect(verdictOn({ trail: [{ attempt: 1, dwarf: null, verdict: 'FAIL', findings: null, worst: null, reason: 'first', executions: [] }] }, 1)).toBe('FAIL')
  })

  it('name a run by what it most needs', () => {
    const state = (counts: Record<string, number>, verification_status: string | null = null, over: Partial<RunSummary> = {}) =>
      runState(runSummary({ counts, task_count: Object.values(counts).reduce((a, b) => a + b, 0), verification_status, ...over }))
    expect(state({ RUNNING: 1, NEEDS_INPUT: 1 })).toBe('running')
    expect(state({ MERGED: 3 }, 'RUNNING')).toBe('running')
    expect(state({ MERGED: 1, NEEDS_DECISION: 1 })).toBe('needs-you')
    expect(state({ PENDING: 4 }, null, { approval: 'waiting' })).toBe('planned')
    expect(state({})).toBe('planned')
    expect(state({ MERGED: 1, FAIL: 1 })).toBe('failed')
    // A task that is blocked waits for the one that failed; on its own it says nothing went wrong.
    expect(state({ FAIL: 1, BLOCKED: 2 })).toBe('failed')
    expect(state({ MERGED: 1, BLOCKED: 2 })).toBe('stopped')
    expect(state({ MERGED: 1, INFRA: 1 })).toBe('stopped')
    expect(STATUS.BLOCKED.lamp).toBe('off')
    expect(state({ MERGED: 2, NOCHANGES: 1 })).toBe('finished')
    expect(state({ MERGED: 1, INTERRUPTED: 1 })).toBe('stopped')
    expect(state({ MERGED: 1, PENDING: 1 })).toBe('stopped')
    expect(stripOf(runSummary())).toEqual(['green', 'amber'])
  })

  it('says of finished work that it did not get into the branch it was wanted in, until it does', () => {
    const look = (state: string, over: Partial<RunSummary> = {}) => {
      const { lamp, word } = runLook(runSummary({ counts: { MERGED: 2 }, task_count: 2, verification_status: 'PASS', not_taken: { branch: 'main', state, at: 1 }, ...over }))
      return `${lamp} | ${word}`
    }
    for (const state of ['conflict', 'refused', 'checks']) expect(look(state)).toBe('red | Not in main')
    // Nothing is wrong with it: the branch moved on meanwhile, or its review never took place.
    for (const state of ['moved', 'review']) expect(look(state)).toBe('hollow-amber | Not in main')
    expect(look('checks', { not_taken: { branch: null, state: 'checks', at: 1 } })).toBe('red | Not in your branch')
    // What the review said is the run's own state, and one that passes since is over it.
    expect(look('review', { final_review: 'FAIL' })).toBe('red | Failed')
    expect(look('review', { final_review: 'UNKNOWN' })).toBe('hollow-amber | Stopped')
    expect(look('review', { final_review: 'PASS' })).toBe('green | Finished')
    expect(look('checks', { verification_status: 'FAIL' })).toBe('red | Failed')
    // It is in, or something is done about it.
    expect(look('checks', { landed: { branch: 'main', at: 2 } })).toBe('green | Finished')
    expect(look('checks', { followed_by: [{ key: 'k2', run_id: null }] })).toBe('green | Finished')
    expect(look('checks', { at_work: { command: 'integrate', at: 2 } })).toBe('amber | Running')
    expect(look('a later forge knows more')).toBe('green | Finished')
  })

  it('tells a run that is on its way from one that only looks like it', () => {
    const state = (over: Partial<RunSummary>) => runState(runSummary({ verification_status: null, ...over }))
    const waits = { counts: { MERGED: 1, PENDING: 1 }, task_count: 2 }
    // Every task of it waits out a limit, and forge works on it all the same.
    expect(state({ ...waits, at_work: { command: 'run', at: 1 } })).toBe('running')
    expect(state(waits)).toBe('stopped')
    // Nothing of it ran: at its approval it is a plan, else it ended at once, or its planning failed.
    const planned = { counts: { PENDING: 3 }, task_count: 3 }
    expect(state({ ...planned, approval: 'waiting' })).toBe('planned')
    expect(state({ ...planned, approval: 'failed' })).toBe('failed')
    expect(state(planned)).toBe('stopped')
    // A run whose tasks are all in is finished only when its checks and its review do not say otherwise.
    const done = { counts: { MERGED: 2 }, task_count: 2 }
    expect(state({ ...done, verification_status: 'FAIL' })).toBe('failed')
    expect(state({ ...done, final_review: 'FAIL', final_review_outdated: false })).toBe('failed')
    expect(state({ ...done, final_review: 'FAIL', final_review_outdated: true })).toBe('finished')
    // One that forge let pass with what it found holds nothing up; one that settles nothing waits to be made again.
    expect(state({ ...done, final_review: 'ACCEPTED' })).toBe('finished')
    expect([state({ ...done, final_review: 'UNKNOWN' }), state({ ...done, final_review: 'INVALIDATED' })]).toEqual(['stopped', 'stopped'])
    expect(state({ ...done, final_review: 'UNKNOWN', final_review_outdated: true })).toBe('finished')
    // What was wrong with it is done with once its work is in a branch, or another run took it up.
    expect(state({ ...done, verification_status: 'FAIL', landed: { branch: 'main', at: 1 } })).toBe('finished')
    expect(state({ ...done, verification_status: 'FAIL', followed_by: [{ key: 'k2', run_id: null }] })).toBe('finished')
    expect(state({ ...done, verification_status: 'PASS', final_review: 'PASS' })).toBe('finished')
  })

  it('has something to follow in a run that works or may go on, which one of a single task never does', () => {
    const cut = { counts: { INTERRUPTED: 1 }, task_count: 1 }
    expect(mayWork(runSummary(cut))).toBe(true)
    expect(mayWork(runSummary({ ...cut, kind: 'solo' }))).toBe(false)
    expect(mayWork(runSummary({ counts: { RUNNING: 1 }, task_count: 1, kind: 'solo' }))).toBe(true)
    expect(mayWork(runSummary({ counts: { MERGED: 1 }, task_count: 1 }))).toBe(false)
  })
})

describe('a task that was split', () => {
  const of = (statuses: string[], status = 'BLOCKED') => taskLook(splitTask(statuses.map((one, i) => partTask(`part-${i}`, { status: one })), { status }))

  it('stands as its part that asks, else as one that broke, else as one that was stopped', () => {
    expect(of(['MERGED', 'NEEDS_INPUT'])).toEqual(STATUS.NEEDS_INPUT)
    expect(of(['FAIL', 'NEEDS_DECISION'])).toEqual(STATUS.NEEDS_DECISION)
    expect(of(['INFRA', 'FAIL'])).toEqual(STATUS.FAIL)
    expect(of(['PENDING', 'INFRA'])).toEqual(STATUS.INFRA)
    expect(of(['INTERRUPTED', 'MERGED'], 'INTERRUPTED')).toEqual(STATUS.INTERRUPTED)
    expect(of(['MERGED', 'PENDING'])).toEqual(STATUS.BLOCKED)
    expect(of(['AWAITING', 'MERGED'])).toEqual(STATUS.BLOCKED) // it waits for another part
    // At work or in, it says so itself, whatever became of a part.
    expect(of(['RUNNING', 'NEEDS_INPUT'], 'RUNNING')).toEqual(STATUS.RUNNING)
    expect(of(['FAIL', 'MERGED'], 'MERGED')).toEqual(STATUS.MERGED)
    // A part that was split again stands as its own parts do.
    expect(taskLook(splitTask([splitTask([partTask('add', { status: 'ERROR' })], { id: 'cart-code' })]))).toEqual(STATUS.ERROR)
  })

  it('is at work while a planner reads one of its parts, unless another needs you', () => {
    expect(of(['SPLITTING', 'MERGED'])).toEqual(STATUS.RUNNING)
    expect(of(['INTERRUPTED', 'SPLITTING'], 'INTERRUPTED')).toEqual(STATUS.RUNNING)
    expect(of(['SPLITTING', 'NEEDS_INPUT'])).toEqual(STATUS.NEEDS_INPUT)
    expect(of(['FAIL', 'SPLITTING'])).toEqual(STATUS.FAIL)
    // The task itself while it is read: at work too, in words of its own.
    expect(taskLook(beingSplit())).toEqual({ lamp: 'amber', word: 'being split' })
  })

  const one = (id: string, status: string) => ({ id, status, difficulty: null, title: `The ${id}`, accepted: false })
  const run = (cart: string, parts: Record<string, string>, over: Partial<RunSummary> = {}) =>
    runSummary({ task_statuses: [one('cart', cart), one('orders', 'MERGED')], counts: { [cart]: 1, MERGED: cart === 'MERGED' ? 2 : 1 }, task_count: 2, decomposition: partsIn(parts), ...over })
  const said = (tasks: { id: string; status: string }[]) => tasks.map(({ id, status }) => `${id} ${status}`)

  it('has its parts after it in the run list, until it is in', () => {
    const asks = run('BLOCKED', { 'cart/cart-code': 'BLOCKED', 'cart/cart-code/add': 'NEEDS_INPUT', 'cart/cart-tests': 'MERGED' })
    expect(said(statusesOf(asks))).toEqual(['cart BLOCKED', 'cart/cart-code BLOCKED', 'cart/cart-code/add NEEDS_INPUT', 'cart/cart-tests MERGED', 'orders MERGED'])
    expect(said(standingsOf(asks))).toEqual(['cart NEEDS_INPUT', 'cart/cart-code NEEDS_INPUT', 'cart/cart-code/add NEEDS_INPUT', 'cart/cart-tests MERGED', 'orders MERGED'])
    expect(stripOf(asks)).toEqual(['hollow-red', 'green'])
    // What became of the parts is over then, at each level.
    const over = run('MERGED', { 'cart/cart-code': 'FAIL', 'cart/cart-code/add': 'FAIL' })
    expect(said(statusesOf(over))).toEqual(['cart MERGED', 'orders MERGED'])
    expect(said(statusesOf(run('BLOCKED', { 'cart/cart-code': 'MERGED', 'cart/cart-code/add': 'FAIL' })))).toEqual(['cart BLOCKED', 'cart/cart-code MERGED', 'orders MERGED'])
    // A run with none of them keeps the list it has.
    const plain = runSummary()
    expect(statusesOf(plain)).toBe(plain.task_statuses)
    expect(standingsOf(plain)).toBe(plain.task_statuses)
  })

  it('has its run ask, or have failed, when a part does', () => {
    const asks = run('BLOCKED', { 'cart/cart-code': 'NEEDS_INPUT', 'cart/cart-tests': 'FAIL' })
    expect([runState(asks), runWaitingWord(asks), hasBroken(asks)]).toEqual(['needs-you', 'Needs input', true])
    const broke = run('BLOCKED', { 'cart/cart-code': 'FAIL', 'cart/cart-tests': 'MERGED' })
    expect([runState(broke), runWaitingWord(broke), hasBroken(broke)]).toEqual(['failed', null, true])
    const stops = run('BLOCKED', { 'cart/cart-code': 'INFRA', 'cart/cart-tests': 'PENDING' })
    expect([runState(stops), hasBroken(stops)]).toEqual(['stopped', false])
    expect(runState(run('MERGED', { 'cart/cart-code': 'FAIL' }))).toBe('finished')
    expect(runState(run('RUNNING', { 'cart/cart-code': 'NEEDS_INPUT' }))).toBe('running')
    // A planner reads a part, and nothing else works on the run.
    const reads = run('BLOCKED', { 'cart/cart-code': 'SPLITTING', 'cart/cart-tests': 'MERGED' }, { at_work: { command: 'split', at: 1 } })
    expect([runState(reads), runWaitingWord(reads), hasBroken(reads), stripOf(reads)]).toEqual(['running', null, false, ['amber', 'green']])
  })

  it('is counted at work by its parts, and as one again once they are all in', () => {
    const at = (cart: string, parts: Record<string, string>, more = {}) => {
      const task_statuses = [{ id: 'cart', status: cart, difficulty: null, title: 'cart', accepted: false }]
      return countAtWork(runSummary({ task_count: 1, counts: { [cart]: 1, ...more }, task_statuses, decomposition: partsIn(parts) }))
    }
    expect(at('RUNNING', { 'cart/cart-code': 'RUNNING', 'cart/cart-tests': 'RUNNING' })).toBe(2)
    expect(at('RUNNING', { 'cart/cart-code': 'MERGED', 'cart/cart-tests': 'PENDING' })).toBe(0)
    expect(at('RUNNING', { 'cart/cart-code': 'RUNNING', 'cart/cart-code/lines': 'RUNNING', 'cart/cart-code/rules': 'PENDING' })).toBe(1)
    expect(at('RUNNING', { 'cart/cart-code': 'MERGED', 'cart/cart-tests': 'MERGED' })).toBe(1)
    expect(at('MERGED', { 'cart/cart-code': 'MERGED' }, { RUNNING: 2 })).toBe(2)
  })
})

describe('what is in the way', () => {
  it('is first what asks, then what broke, then what was stopped', () => {
    const of = (...statuses: string[]) => inTheWay(statuses.map((status) => ({ status }))).map(({ status }) => status)
    expect(of('INTERRUPTED', 'MERGED', 'FAIL', 'RUNNING', 'NEEDS_INPUT', 'PENDING', 'ERROR', 'INFRA', 'EXTERNAL')).toEqual(['NEEDS_INPUT', 'EXTERNAL', 'FAIL', 'ERROR', 'INTERRUPTED', 'INFRA'])
    expect(of('MERGED', 'RUNNING', 'BLOCKED', 'PENDING')).toEqual([])
  })
})
