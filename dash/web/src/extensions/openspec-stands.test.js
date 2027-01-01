// Where each change stands on its way, by its files, forge's runs and git, and what a run is asked for: the OpenSpec
// extension's desk/, with no page.
import { describe, expect, it } from 'vitest'
import { goalOf, goalOfTests } from '../../../extensions/openspec/desk/goal.js'
import { standOf as runStands, workedOf } from '../../../extensions/openspec/desk/runs.js'
import { isWhole, sizeOf, standOf, stepsOf } from '../../../extensions/openspec/desk/stands.js'
import { changeIn, Ties } from '../../../extensions/openspec/desk/ties.js'
import { ago, dateIn, fewOf, lasted, today } from '../../../extensions/openspec/desk/words.js'
import { changeOf, deltasOf } from '../../../extensions/openspec/read/change.js'
import { CHANGES, changeFiles } from '../../e2e/fixtures/openspec/shop.mjs'
import { finderOf, pathsIn } from '../lib/checkout'
import { fakeBridge } from './fake-bridge.js'

const NOW = Date.parse('2027-01-01T12:00:00Z')
const ROOT = '/home/ada/shop'
const codes = (done = 0) => changeOf('add-discount-codes', new Map(Object.entries(changeFiles(CHANGES['add-discount-codes'], done))))
const gift = changeOf('add-gift-cards', new Map(Object.entries(changeFiles(CHANGES['add-gift-cards']))))

// run is one of forge's as the app lists it: a plan with two tasks that are in, unless more says otherwise.
let n = 0
const run = (more = {}) => ({ key: `r${++n}`, kind: 'plan', run_id: `2027-${n}`, repo_root: ROOT, goal: 'Add discount codes', created: NOW / 1000 - 3600 + n, updated: NOW / 1000 - 600, task_count: 2, counts: { MERGED: 2 }, task_statuses: [{ id: 'a', status: 'MERGED' }, { id: 'b', status: 'MERGED' }], ...more })
const working = () => run({ counts: { MERGED: 1, RUNNING: 1 }, worked: 100, at_work: { command: 'run', at: NOW / 1000 - 1000 } })
const landed = (more) => run({ landed: { branch: 'main', at: NOW / 1000 - 7200, ...more } })

describe('a run', () => {
  it('stands as the app says it does', () => {
    const stands = (more) => runStands(run(more))
    expect(stands()).toBe('finished')
    expect(stands({ counts: { MERGED: 1, RUNNING: 1 } })).toBe('running')
    expect(stands({ counts: { MERGED: 1, NEEDS_DECISION: 1 } })).toBe('needs-you')
    expect(stands({ counts: { PENDING: 2 }, approval: 'waiting' })).toBe('planned')
    expect(stands({ counts: { PENDING: 2 }, approval: 'failed' })).toBe('failed')
    expect(stands({ counts: { PENDING: 2 } })).toBe('stopped')
    expect(stands({ counts: {}, task_count: 0 })).toBe('planned')
    expect(stands({ counts: { MERGED: 1, FAIL: 1 } })).toBe('failed')
    expect(stands({ counts: { MERGED: 1, PENDING: 1 } })).toBe('stopped')
    expect(stands({ verification_status: 'FAIL' })).toBe('failed')
    expect(stands({ verification_status: 'RUNNING' })).toBe('running')
    expect(stands({ final_review: 'FAIL' })).toBe('failed')
    expect(stands({ final_review: { verdict: 'FAIL' }, final_review_outdated: true })).toBe('finished')
    expect(stands({ final_review: 'FAIL', landed: { branch: 'main' } })).toBe('finished')
  })

  it('has worked as long as its commands ran, and not in between', () => {
    expect(workedOf(working(), NOW)).toBe(1100)
    expect(workedOf(run({ worked: 90 }), NOW)).toBe(90)
    expect(workedOf(run({ approval: 'waiting' }), NOW)).toBe(null)
  })
})

describe('which change a run is about', () => {
  it('is said by its goal, whoever wrote it', () => {
    expect(changeIn('Build openspec/changes/add-codes now.')).toBe('add-codes')
    expect(changeIn('Read openspec\\changes\\add-codes\\proposal.md and go on.')).toBe('add-codes')
    expect(changeIn('After openspec/changes/archive/2026-12-03-old came openspec/changes/new-one.')).toBe('new-one')
    expect(['openspec/changes/archive/2026-12-03-old', 'openspec/changes/', 'Fix the cart', undefined].map((goal) => changeIn(goal))).toEqual(['', '', '', ''])
    expect(changeIn(goalOf(codes()))).toBe('add-discount-codes')
  })

  it('is said by the name of a change that is there, and by no part of another word', () => {
    const names = ['search', 'add-codes', 'keep-cart']
    expect(changeIn('/opsx:apply add-codes', names)).toBe('add-codes')
    expect(changeIn('Build “keep-cart”.', names)).toBe('keep-cart')
    expect(changeIn('Build openspec/changes/new-one, after add-codes.', names)).toBe('new-one')
    for (const goal of ['add-codes-later', 're-add-codes', 'openspec/changes/archive/2026-12-03-add-codes', 'src/add-codes.ts', 'Make the search quicker']) expect([goal, changeIn(goal, names)]).toEqual([goal, ''])
  })

  it('is looked up once, and is what the run before it was about when it says nothing', async () => {
    const [first, second, other, elsewhere] = [run(), run({ goal: 'Go on' }), run({ goal: 'Mend the cart' }), run({ repo_root: '/home/ada/other' })]
    second.after = { key: first.key }
    const asked = []
    const { bridge } = fakeBridge()
    const requests = { [first.key]: goalOf(codes()), [second.key]: 'Go on\n\nwith the rest', [other.key]: 'Mend the cart' }
    bridge.runs = { get: async ({ run: key }) => (asked.push(key), { request: requests[key] }) }
    const ties = new Ties()
    ties.take([first, second, other, elsewhere], ROOT)
    await ties.look(bridge, { names: [], titles: ['Add discount codes'] })
    expect(ties.runsOf('add-discount-codes').map(({ key }) => key)).toEqual([second.key, first.key])
    expect(ties.nameOf(other)).toBe('')
    expect(asked).toHaveLength(3)
    // The next page that opens asks nothing again.
    const later = new Ties()
    later.take([first, second, other], ROOT)
    await later.read(bridge)
    await later.look(bridge, { names: [], titles: [] })
    expect(asked).toHaveLength(3)
    expect(later.runsOf('add-discount-codes')).toHaveLength(2)
  })

  it('is asked for one run alone where a page is about that, and for those that it goes on from', async () => {
    const [first, second, other] = [run(), run({ goal: 'Go on' }), run({ goal: 'Mend the cart' })]
    second.after = { key: first.key }
    const asked = []
    const { bridge } = fakeBridge()
    bridge.runs = { get: async ({ run: key }) => (asked.push(key), { request: key === first.key ? goalOf(codes()) : 'Go on' }) }
    const ties = new Ties()
    ties.take([first, second, other], ROOT)
    await ties.lookAt(bridge, second, [])
    expect([asked, ties.nameOf(second), ties.nameOf(other)]).toEqual([[second.key, first.key], 'add-discount-codes', undefined])
    await ties.lookAt(bridge, second, [])
    expect(asked).toHaveLength(2)
  })

  it('is asked first of those that sound like a change, and of no more than some', async () => {
    const all = Array.from({ length: 12 }, (_, i) => run({ goal: i === 0 ? 'Add discount codes' : `Another ${i}` }))
    const asked = []
    const { bridge } = fakeBridge()
    bridge.runs = { get: async ({ run: key }) => (asked.push(key), { request: '' }) }
    const ties = new Ties()
    ties.take(all, ROOT)
    await ties.look(bridge, { names: [], titles: ['Add discount codes'] }, { most: 5 })
    expect(asked).toHaveLength(5)
    expect(asked[0]).toBe(all[0].key)
  })

  it('says when those that sound like a change are known, and keeps what it found on the way', async () => {
    const { bridge } = fakeBridge()
    const all = Array.from({ length: 90 }, (_, i) => run({ goal: i % 9 ? 'Mend the footer' : 'Add discount codes' }))
    const asked = []
    bridge.runs = { get: async ({ run: key }) => (asked.push(key), { run: { request: 'Build openspec/changes/add-discount-codes' } }) }
    const ties = new Ties()
    ties.take(all, ROOT)
    const first = []
    const kept = []
    const update = bridge.store.update.bind(bridge.store)
    bridge.store.update = async (...one) => {
      const value = await update(...one)
      kept.push(Object.keys((await bridge.store.get({ key: 'ties', scope: 'project' })).value).length)
      return value
    }
    await ties.look(bridge, { names: [], titles: ['Add discount codes'] }, { sure: () => first.push(...asked) })
    expect(first.toSorted()).toEqual(all.filter(({ goal }) => goal === 'Add discount codes').map(({ key }) => key).toSorted())
    expect([asked.length, kept.length > 2, kept.at(-1)]).toEqual([90, true, 90])
  })
})

describe('where a change stands', () => {
  const at = (change, more = {}) => standOf(change, { now: NOW, branch: 'main', ...more })
  const short = (stand) => [stand.at, stand.group, stand.word, stand.next, stand.key]

  it('is said by its files while no run is about it', () => {
    expect(short(at(gift))).toEqual(['write', 'written', 'Being written', 'no tasks yet', 'write'])
    expect(at(gift).says).toBe('Still to come: its tasks.')
    expect(at(changeOf('new', new Map())).says).toBe('Still to come: a proposal, what it does to the specs and its tasks.')
    expect(short(at(codes()))).toEqual(['build', 'ready', 'Ready to build', '', 'build'])
    expect(at(codes()).says).toBe('3 requirements in 2 specs, 7 tasks.')
    expect(short(at(codes(3)))).toEqual(['build', 'built', 'Begun', '3 of 7', 'build'])
    expect(short(at(codes(7)))).toEqual(['archive', 'waits', 'Done', 'to archive', 'archive'])
    expect(short(at(codes(), { faults: [{ level: 'error' }, { level: 'warning' }] }))).toEqual(['check', 'written', 'To mend', '1 fault', 'mend'])
    expect(short(at(codes(), { faults: [{ level: 'blocks' }] }))).toEqual(['build', 'ready', 'Ready to build', '', 'build'])
  })

  it('is said by its Writer while that asks, or is at work on it, until a run takes it up', () => {
    const asks = { asks: [{ questions: [{ question: 'How many codes may an order have?' }] }], works: false }
    const works = { asks: [], works: true }
    expect(short(at(gift, { writer: asks }))).toEqual(['write', 'waits', 'Being written', 'asks you', 'reply'])
    expect(at(gift, { writer: asks }).says).toBe('The proposal and 1 requirement are there.')
    expect(short(at(gift, { writer: works }))).toEqual(['write', 'written', 'Being written', 'at work', 'talk'])
    expect(at(gift, { writer: works }).says).toBe('The proposal and 1 requirement are there. Still to come: its tasks.')
    expect(short(at(codes(), { writer: asks }))).toEqual(['check', 'waits', 'Being written', 'asks you', 'reply'])
    expect(at(codes(), { writer: asks }).says).toBe('The Writer needs an answer of yours to go on.')
    expect(at(codes(), { writer: works, faults: [{ level: 'error' }] }).says).toBe('The Writer is at work on it.')
    expect(at(changeOf('new', new Map()), { writer: works }).says).toBe('Nothing is written in it yet. Still to come: a proposal, what it does to the specs and its tasks.')
    expect(short(at(codes(), { writer: { asks: [], works: false } }))[2]).toBe('Ready to build')
    expect(short(at(codes(), { writer: asks, runs: [working()] }))[2]).toBe('Being built')
  })

  it('is said by the run that is at work, or waits for somebody', () => {
    expect(short(at(codes(), { runs: [working()] }))).toEqual(['build', 'built', 'Being built', '18m20s', 'follow'])
    expect(short(at(codes(), { runs: [run({ counts: { PENDING: 2 }, approval: 'waiting' })] }))).toEqual(['build', 'waits', 'Plan waiting', 'to approve', 'plan'])
    expect(short(at(codes(), { runs: [run({ counts: { NEEDS_INPUT: 1, MERGED: 1 } })] }))).toEqual(['build', 'waits', 'Needs you', 'to answer', 'answer'])
    expect(short(at(codes(), { runs: [run({ counts: { MERGED: 1, FAIL: 1 } })] }))).toEqual(['build', 'waits', 'Failed', 'failed', 'see'])
    expect(short(at(codes(), { runs: [run()] }))).toEqual(['take', 'waits', 'Built', 'to take in', 'take'])
  })

  it('is said by the newest one, unless the work of an older one is in already', () => {
    const [failed, good] = [run({ counts: { MERGED: 1, FAIL: 1 } }), run()]
    expect(short(at(codes(), { runs: [good, failed] }))[2]).toBe('Built')
    expect(short(at(codes(), { runs: [failed, good] }))[2]).toBe('Failed')
    expect(short(at(codes(), { runs: [failed, landed()] }))[2]).toBe('In main')
    expect(short(at(codes(), { runs: [working(), landed()] }))[2]).toBe('Being built')
  })

  it('is to be archived once the work is in the branch that is checked out', () => {
    const one = at(codes(7), { runs: [landed()] })
    expect(short(one)).toEqual(['archive', 'waits', 'In main', 'to archive', 'archive'])
    expect(one.says).toBe('Its work came into main 2 h ago. The specs do not say so yet.')
    expect(at(codes(5), { runs: [landed()] }).says).toContain('2 of its 7 tasks are not ticked.')
    expect(short(at(codes(7), { runs: [landed()], branch: 'fix/cart' }))).toEqual(['archive', 'waits', 'In main', 'to archive', 'switch'])
    expect(short(at(codes(7), { runs: [landed({ branch: 'origin/main', remote: true })] }))).toEqual(['take', 'waits', 'On the server', 'to pull', 'pull'])
  })

  it('has five steps, and says at which it is', () => {
    expect(stepsOf(at(codes())).map(({ id, is, note }) => [id, is, note])).toEqual([['write', 'done', ''], ['check', 'done', ''], ['build', 'now', 'to start'], ['take', 'todo', ''], ['archive', 'todo', '']])
    expect([isWhole(codes()), isWhole(gift), isWhole({ ...codes(), lacks: [{ file: 'plan.md' }] })]).toEqual([true, false, false])
    expect(sizeOf(gift)).toBe('1 requirement in 1 spec')
  })
})

describe('the goal of a run', () => {
  it('names the change, its papers and when it is done', () => {
    expect(goalOf(codes())).toBe(`Add discount codes

Build the OpenSpec change in openspec/changes/add-discount-codes: its proposal says why, its design how, its specs what has to be true afterwards, and its tasks the steps.

Tick each task in openspec/changes/add-discount-codes/tasks.md once it is done. If the work is split, only its last part edits that file, so that the others can run side by side. Write a test for every scenario, and give it the scenario’s name. Leave archiving the change to me.

Done when the tests pass and openspec validate add-discount-codes finds nothing wrong.`)
    expect(goalOf(codes(2), { command: false })).toContain('The ones that are ticked are done already.')
    expect(goalOf(codes(), { command: false })).toMatch(/Done when the tests pass\.$/)
  })

  it('has only what there is, and papers of a project’s own by their names', () => {
    const own = changeOf('one', new Map([['proposal.md', '## Why\nx'], ['plan.md', 'y']]))
    expect(goalOf(own)).toBe('One\n\nBuild the OpenSpec change in openspec/changes/one: its proposal says why. Read openspec/changes/one/plan.md too.\n\nLeave archiving the change to me.\n\nDone when the tests pass and openspec validate one finds nothing wrong.')
  })

  it('can be to write the tests that are not there', () => {
    const [valid] = deltasOf(codes())
    const late = { spec: 'discounts', requirement: valid.name, scenario: valid.scenarios[1] }
    const goal = goalOfTests(codes(), [late])
    expect(goal).toMatch(/^Test “Code too late”\n/)
    expect(goal).toContain('- Code too late (discounts, “Valid codes”): WHEN SPRING10 is entered the day after, THEN it is refused with “This code has expired”')
    expect(goalOfTests(codes(), [late, late])).toMatch(/^Write 2 tests that Add discount codes lacks\n/)
    expect(changeIn(goal)).toBe('add-discount-codes')
  })

  // New run looks for the files that a goal names, and says which of them nobody committed yet (lib/checkout.ts). Every change
  // has a proposal.md and a tasks.md.
  it('names no file of another change', () => {
    const late = { spec: 'discounts', requirement: 'Valid codes', scenario: deltasOf(codes())[0].scenarios[1] }
    const left = ['proposal.md', 'design.md', 'tasks.md', 'specs/discounts/spec.md'].map((path) => `openspec/changes/another/${path}`)
    for (const goal of [goalOf(codes()), goalOfTests(codes(), [late])]) expect(finderOf(left)(pathsIn(goal))).toEqual([])
    expect(finderOf([...left, 'openspec/changes/add-discount-codes/tasks.md'])(pathsIn(goalOf(codes())))).toEqual(['openspec/changes/add-discount-codes'])
  })
})

describe('words', () => {
  it('say when, how long and how many', () => {
    expect([20_000, 5 * 60_000, 3 * 3_600_000, 4 * 86_400_000, 40 * 86_400_000].map((past) => ago(NOW - past, NOW))).toEqual(['just now', '5 min ago', '3 h ago', '4 days ago', 'on 22 Nov 2026'])
    expect([45, 461, 3720, 273_600].map(lasted)).toEqual(['45s', '7m41s', '1h02m', '3d04h'])
    expect([fewOf(['a', 'b']), fewOf(['a', 'b', 'c', 'd']), fewOf(['a', 'b', 'c', 'd', 'e'])]).toEqual(['a and b', 'a, b, c and d', 'a, b, c and 2 more'])
    expect([new Date(dateIn('2026-12-31-add-codes')).getDate(), dateIn('add-codes')]).toEqual([31, 0])
    expect(today(new Date(2027, 0, 1, 0, 30).getTime())).toBe('2027-01-01')
  })
})
