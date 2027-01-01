// What comes next on a run of one task, whose change lies in the user's own files, and where it is on its way.
import { describe, expect, it } from 'vitest'
import { soloRun } from '@/test/runs'
import type { Execution, FindingsSummary, RunLanding } from './forge'
import { nextOf } from './next'
import { SOLO_STAGES, soloStage } from './solo'

const NOW = 1_765_901_000
const CHANGE = { files: 2, added: 70, removed: 0 }
const FILES = { total: 2, paths: ['shop/prices.py', 'tests/test_prices.py'] }
const left = (over: Partial<RunLanding> = {}): RunLanding => ({ run: 'k1', gone: false, branch: 'main', has: false, dirty: FILES, others: 0, alone: true, change: CHANGE, ...over })
const committed = left({ has: true, dirty: { total: 0, paths: [] } })
const thrownAway = left({ dirty: { total: 0, paths: [] } })
const nothing = left({ dirty: { total: 0, paths: [] }, change: { files: 0, added: 0, removed: 0 } })
// What an older forge kept of a run that was cut short: not what it had changed.
const unknown = left({ has: null, dirty: null, others: null, alone: null, change: null })

const CUT: Partial<Execution> = { state: 'orphaned', exit_code: null, ended: null }
const AT_WORK: Partial<Execution> = { state: 'running', exit_code: null, ended: null }
const cutAt = { dwarf: [CUT], reviewer: [{}, CUT] }
const found = (confirmed: number, worst: FindingsSummary['worst'] = 'P1'): FindingsSummary => ({ P0: 0, P1: confirmed, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed, worst: confirmed ? worst : null })

const nextOn = (status: string, landing: RunLanding | null, over?: Parameters<typeof soloRun>[1]) => nextOf(soloRun(status, over), NOW, landing)!
const COMMIT = { do: 'commit' }
const CHANGES = { do: 'see', tab: 'changes', label: 'See the changes' }
const FINDINGS = { do: 'see', tab: 'changes', label: 'See its findings', findings: true }

describe('what comes next on a run of one task', () => {
  it('is nothing for you while it works, but to leave your files alone', () => {
    const at_work = { command: 'solo', at: NOW - 60 }
    const dwarf = nextOn('RUNNING', null, { at_work, steps: [AT_WORK] })
    expect(dwarf).toEqual({
      lamp: 'amber',
      text: 'Its dwarf works in your own files.',
      why: 'Leave them as they are until its review is done. What you change meanwhile counts as its work.',
      also: [{ do: 'stop-work' }],
    })
    expect(nextOn('RUNNING', null, { at_work, steps: [{}, AT_WORK] })).toMatchObject({ lamp: 'amber', text: 'Its reviewer reads the change.', also: [{ do: 'stop-work' }] })
    // A run of an older forge names nothing that a stop could end.
    expect(nextOn('RUNNING', null, { steps: [AT_WORK] }).also).toEqual([])
  })

  it('is to commit a change that passed its review', () => {
    expect(nextOn('PASS', left())).toEqual({
      lamp: 'green',
      text: 'The change passed its review. It is in your files, not committed yet.',
      why: '2 files, 70 lines added. A terminal opens with the line typed for you.',
      act: COMMIT,
      also: [CHANGES],
    })
    const nits = nextOn('PASS', left(), { task: { findings: found(1, 'P3') } })
    expect(nits.why).toBe('Its reviewer confirmed 1 finding, a P3. 2 files, 70 lines added. A terminal opens with the line typed for you.')
    expect(nits.also).toEqual([FINDINGS])
  })

  it('shows how its pages look, with what stands out on them', () => {
    const screens = { images: 1, taking: null, at: NOW, notes: ['The page is empty: it shows no text and no picture.'] }
    const note = { text: screens.notes[0], screens: [], before: false }
    const run = (status: string) => soloRun(status, { task: { screens, findings: found(1, 'P3') } })
    const passed = nextOf(run('PASS'), NOW, left(), undefined, [note, { ...note, text: 'A file did not load.' }])!
    expect(passed.why).toBe('Its reviewer confirmed 1 finding, a P3. 2 things stand out on its pages that did not before. 2 files, 70 lines added. A terminal opens with the line typed for you.')
    expect(passed.also).toEqual([FINDINGS, { do: 'look' }])
    // Before its pictures are read it says nothing of them, and the pictures are there all the same.
    expect(nextOf(run('PASS'), NOW, left())).toMatchObject({ why: expect.not.stringContaining('stand'), also: [FINDINGS, { do: 'look' }] })
  })

  it('says that nobody saw its pages', () => {
    const screens = { images: 0, taking: null, at: NOW, unseen: { reason: 'there is no browser', offer: null } }
    expect(nextOf(soloRun('PASS', { task: { id: 'a', screens } }), NOW, left())!.why).toBe('Nobody saw the pages that a changed. 2 files, 70 lines added. A terminal opens with the line typed for you.')
  })

  it('says what became of that change since', () => {
    const passed = (landing: RunLanding | null) => nextOn('PASS', landing)
    expect(passed(committed)).toMatchObject({ text: 'The change passed its review. It is in main.', act: CHANGES, also: [] })
    expect(passed({ ...committed, branch: null }).text).toBe('The change passed its review. It is committed.')
    expect(passed(left({ dirty: { total: 1, paths: ['shop/prices.py'] } }))).toMatchObject({ text: 'The change passed its review. 1 of its 2 files is not committed yet.', act: COMMIT })
    expect(passed(thrownAway)).toMatchObject({ text: 'The change passed its review. It is not in your files any more.', act: CHANGES })
    expect(passed(left({ gone: true, has: null, dirty: null }))).toMatchObject({ text: 'The change passed its review. Its repository is not where it was.', act: CHANGES })
    for (const landing of [null, unknown]) expect(passed(landing)).toMatchObject({ text: 'The change passed its review. forge left it in your files, and committed nothing.', act: CHANGES })
  })

  it('shows what a failed review found, and still lets you commit', () => {
    expect(nextOn('FAIL', left(), { task: { findings: found(2) } })).toEqual({
      lamp: 'red',
      text: 'The change failed its review.',
      why: 'The reviewer confirmed 2 findings, the worst P1. The change is in your files, not committed yet. 2 files, 70 lines added.',
      act: FINDINGS,
      also: [COMMIT],
    })
    expect(nextOn('FAIL', committed)).toMatchObject({ why: 'The change is in main. 2 files, 70 lines added.', also: [] })
  })

  it('has what a dwarf said that changed nothing', () => {
    const said = 'There are two of them.'
    const asks = 'Which module do you mean, prices or taxes?'
    expect(nextOn('NOCHANGES', nothing, { steps: [{}], task: { stopped: { why: 'empty', said, asks } } })).toEqual({
      lamp: 'hollow-green',
      text: 'Its dwarf ended without changing anything.',
      why: 'It said: “There are two of them.” It asked: “Which module do you mean, prices or taxes?”',
      act: { do: 'read', task: 'solo', step: 'dwarf-1', label: 'Read all it said' },
      also: [],
    })
    expect(nextOn('NOCHANGES', nothing, { steps: [{}], task: { stopped: { why: 'empty', said: `${said} ${asks}`, asks } } }).why).toBe(`It asked: “${asks}”`)
    expect(nextOn('NOCHANGES', nothing, { steps: [{}], task: { stopped: { why: 'empty', said: 'It is there already' } } }).why).toBe('It said: “It is there already.”')
    expect(nextOn('NOCHANGES', nothing, { steps: [{}] }).why).toBe('Its work may be in the code already.')
  })

  it('does not take a review for one that has no verdict, or read files that changed', () => {
    expect(nextOn('UNKNOWN', left())).toMatchObject({
      lamp: 'hollow-amber',
      text: 'The review has no clear verdict.',
      act: { do: 'read', step: 'qa-1', label: 'Read the review' },
      also: [CHANGES, COMMIT],
    })
    expect(nextOn('INVALIDATED', left())).toMatchObject({ text: 'Files changed while the review read them, so it does not count.', act: CHANGES, also: [COMMIT] })
    expect(nextOn('INVALIDATED', left(), { steps: [{}] }).text).toBe('Files changed before the review began, so there was none.')
    // A run of a forge that wrote down no word of how it ended.
    expect(nextOn('UNKNOWN', unknown, { steps: [CUT] })).toMatchObject({ text: 'forge did not write down how the run ended.', act: CHANGES })
  })

  it('says of a dwarf that was cut short that nobody has read what it left, and how to go on', () => {
    const AGAIN = 'To go on, start it again where you started it.'
    expect(nextOn('INTERRUPTED', left(), { steps: cutAt.dwarf })).toEqual({
      lamp: 'hollow-amber',
      text: 'Its dwarf was cut off.',
      why: `What it changed so far is in your files, and nobody has reviewed it: 2 files, 70 lines added. ${AGAIN}`,
      act: CHANGES,
      also: [],
    })
    const why = (landing: RunLanding | null) => nextOn('INTERRUPTED', landing, { steps: cutAt.dwarf }).why
    expect(why(nothing)).toBe(`It had changed nothing yet. ${AGAIN}`)
    expect(why(unknown)).toBe(`What it may have changed is in your files, and nobody has reviewed it. ${AGAIN}`)
    expect(why(thrownAway)).toBe(`What it had changed is not in your files any more. ${AGAIN}`)
    expect(why(committed)).toBe(`What it changed so far is in main, and nobody has reviewed it: 2 files, 70 lines added. ${AGAIN}`)
    expect(why({ ...unknown, gone: true })).toBe(`Its repository is not where it was. ${AGAIN}`)
    // With nothing changed there is nothing to see.
    expect(nextOn('INTERRUPTED', nothing, { steps: cutAt.dwarf }).act).toBeUndefined()
    expect(nextOn('INTERRUPTED', unknown, { steps: [] })).toEqual({ lamp: 'hollow-amber', text: 'The run was cut off before its work began.', why: AGAIN, act: undefined, also: [] })
  })

  it('has the whole change to commit when only its review was cut short', () => {
    expect(nextOn('INTERRUPTED', left(), { steps: cutAt.reviewer })).toEqual({
      lamp: 'hollow-amber',
      text: 'Its reviewer was cut off.',
      why: 'Nobody has reviewed the change. It is in your files, not committed yet. 2 files, 70 lines added.',
      act: CHANGES,
      also: [COMMIT],
    })
    expect(nextOn('INTERRUPTED', left(), { steps: [{}, {}] }).text).toBe('The run was cut off.')
  })

  it('says why it stopped, in the words of the provider or of what broke', () => {
    const infra = { cause: 'usage_limit', harness: 'claude', model: 'claude-sonnet-5-6', reset_at: null, detail: null, needs_you: false, hint: null }
    const STOPPED: Partial<Execution> = { exit_code: 8, infra_class: 'usage_limit' }
    expect(nextOn('INFRA', left(), { steps: [STOPPED], task: { infra } })).toMatchObject({ lamp: 'hollow-amber', text: 'Claude\'s usage limit is reached.' })
    expect(nextOn('INFRA', left(), { steps: [{}, STOPPED], task: { infra: { ...infra, reset_at: NOW + 3600 } } }).why).toMatch(/^It lifts at .+\. Nobody has reviewed the change\. It is in your files, not committed yet\./)
    const signIn = nextOn('INFRA', nothing, { steps: [STOPPED], task: { infra: { ...infra, cause: 'auth', needs_you: true, hint: 'sign in to the harness again' } } })
    expect(signIn).toMatchObject({ lamp: 'hollow-red', text: 'Claude is not signed in.', act: { do: 'sign-in', harness: 'claude' }, also: [] })
    expect(nextOn('INFRA', left()).text).toBe('The provider stopped the run.')
    expect(nextOn('TIMEOUT', left(), { steps: [{ exit_code: 124, timed_out: true }] })).toMatchObject({ lamp: 'red', text: 'Its dwarf ran out of time.', act: CHANGES })
    expect(nextOn('TIMEOUT', left()).text).toBe('Its reviewer ran out of time.')
  })

  it('has the last words of what broke, and its session to read', () => {
    const task = { stopped: { why: 'error', said: 'Error: segmentation fault' } } as const
    expect(nextOn('ERROR', left(), { steps: [{ exit_code: 1 }], task })).toMatchObject({
      lamp: 'red',
      text: 'Its dwarf stopped with an error.',
      words: 'Error: segmentation fault',
      act: CHANGES,
      also: [{ do: 'read', step: 'dwarf-1', label: 'See its session' }],
    })
    expect(nextOn('ERROR', nothing, { steps: [], task: { stopped: { why: 'error', said: 'forge does not know a model by that name.' } } })).toMatchObject({
      text: 'The run could not start.',
      words: 'forge does not know a model by that name.',
      also: [],
    })
    expect(nextOn('ERROR', left()).text).toBe('The run stopped with an error.')
  })

  it('has nothing to say of a word that a later forge may bring', () => {
    expect(nextOf(soloRun('PAUSED'), NOW, left())).toBeNull()
    expect(nextOf(soloRun('PASS', { tasks: [] }), NOW, left())).toBeNull()
  })
})

describe('where a run of one task is', () => {
  const at = (status: string, steps?: Partial<Execution>[], landing: RunLanding | null = left()) => {
    const run = soloRun(status, { steps })
    return soloStage(run, run.tasks[0], landing)
  }

  it('has no plan and no approval on its way', () => {
    expect(SOLO_STAGES).toEqual(['goal', 'work', 'review', 'shipped'])
    expect(at('RUNNING', [AT_WORK])).toEqual({ stage: 'work', alert: false })
    expect(at('RUNNING', [{}, AT_WORK])).toEqual({ stage: 'review', note: 'under review', alert: false })
  })

  it('is at its end once the change is committed', () => {
    expect(at('PASS')).toEqual({ stage: 'shipped', note: 'to commit', alert: false })
    expect(at('PASS', undefined, committed)).toEqual({ stage: 'shipped', alert: false })
    expect(at('PASS', undefined, thrownAway).note).toBe('not in your files')
  })

  it('stays where it stopped', () => {
    expect(at('FAIL')).toEqual({ stage: 'review', note: 'failed', alert: true })
    expect(at('NOCHANGES', [{}], nothing)).toEqual({ stage: 'work', note: 'changed nothing', alert: false })
    expect(at('INVALIDATED')).toEqual({ stage: 'review', note: 'does not count', alert: false })
    expect(at('INVALIDATED', [{}])).toEqual({ stage: 'review', note: 'did not begin', alert: false })
    expect(at('UNKNOWN')).toEqual({ stage: 'review', note: 'no clear verdict', alert: false })
    expect(at('INTERRUPTED', cutAt.dwarf)).toEqual({ stage: 'work', note: 'cut off', alert: false })
    expect(at('INTERRUPTED', cutAt.reviewer)).toEqual({ stage: 'review', note: 'cut off', alert: false })
    expect(at('TIMEOUT')).toEqual({ stage: 'review', note: 'out of time', alert: true })
    expect(at('INFRA', [{}])).toEqual({ stage: 'work', note: 'stopped', alert: false })
  })

  it('is told by its status alone until the page has the whole run', () => {
    expect(soloStage(soloRun('FAIL'), undefined, undefined)).toEqual({ stage: 'review', note: 'failed', alert: true })
    expect(soloStage(soloRun('RUNNING'), undefined, undefined)).toEqual({ stage: 'work', alert: false })
  })
})
