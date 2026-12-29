// How runs ended: the words of a review and a verification, and the count of each day.
import { describe, expect, it } from 'vitest'
import { runSummary, soloRun, task } from '@/test/runs'
import { allSaid, bySeverity, countWords, endedByDay, endingOf, foundIn, foundWords, leftToYou, reviewOf, said, sizeOf, sumOf, verificationOf, withoutMarks } from './results'

const NOW = new Date(2026, 11, 22, 15, 0).getTime()
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime() / 1000
const done = { counts: { MERGED: 2 }, task_count: 2 }

describe('how a run ended', () => {
  it('says what the final review and the checks said, in words', () => {
    expect(reviewOf(runSummary())).toBeNull()
    expect(reviewOf(runSummary({ final_review: 'PASS' }))).toMatchObject({ text: 'Review passed', alert: false })
    expect(reviewOf(runSummary({ final_review: 'PASS', final_review_outdated: true }))).toMatchObject({ text: 'Review outdated' })
    expect(reviewOf(runSummary({ final_review: 'FAIL' }))).toMatchObject({ text: 'Review asks for changes', alert: true })
    expect(reviewOf(runSummary({ final_review: 'ACCEPTED' }))).toMatchObject({ text: 'Review passed', lamp: 'hollow-green', alert: false })
    for (const final_review of ['UNKNOWN', 'INVALIDATED']) expect(reviewOf(runSummary({ final_review }))).toMatchObject({ word: 'No verdict', lamp: 'hollow-amber', alert: false })
    expect(verificationOf(runSummary({ ...done, verification_status: 'PASS' }))).toMatchObject({ text: 'Checks pass', word: 'Passed' })
    // With tasks to come, they are about what is merged so far.
    expect(verificationOf(runSummary({ verification_status: 'PASS' }))).toMatchObject({ text: 'Checks pass so far', word: 'So far' })
    expect(verificationOf(runSummary({ verification_status: 'FAIL' }))).toMatchObject({ alert: true })
    // With none in, they ran on the code as it was before the run: only that they fail there is worth a word.
    const before = { counts: { NEEDS_INPUT: 1, PENDING: 1 }, task_count: 2 }
    expect(verificationOf(runSummary({ ...before, verification_status: 'PASS' }))).toBeNull()
    expect(verificationOf(runSummary({ ...before, verification_status: 'FAIL' }))).toMatchObject({ text: 'Checks fail' })
    expect(verificationOf(runSummary({ verification_status: null }))).toBeNull()
  })

  it('says in the past what was wrong with a run that another one went on from', () => {
    const followed_by = [{ key: 'fix', run_id: null }]
    expect(reviewOf(runSummary({ final_review: 'FAIL', followed_by }))).toEqual({ text: 'Review asked for changes', word: 'Failed', lamp: 'off', alert: false })
    expect(reviewOf(runSummary({ final_review: 'PASS', followed_by }))).toMatchObject({ text: 'Review passed', lamp: 'green' })
    expect(verificationOf(runSummary({ ...done, verification_status: 'FAIL', followed_by }))).toEqual({ text: 'Checks failed', word: 'Failed', lamp: 'off', alert: false })
  })

  it('has the one review of a run of one task in its state', () => {
    expect(reviewOf(soloRun('PASS'))).toMatchObject({ text: 'Review passed', alert: false })
    expect(reviewOf(soloRun('FAIL'))).toMatchObject({ text: 'Review asks for changes', alert: true })
    for (const status of ['RUNNING', 'NOCHANGES', 'UNKNOWN', 'INTERRUPTED']) expect(reviewOf(soloRun(status))).toBeNull()
  })

  it('says how much a run changed, and nothing of what it did not do', () => {
    expect(sizeOf({ files: 12, added: 1340, removed: 25 })).toBe('12 files, 1,340 lines added and 25 removed.')
    expect(sizeOf({ files: 1, added: 1, removed: 0 })).toBe('1 file, 1 line added.')
    expect(sizeOf({ files: 1, added: 0, removed: 2 })).toBe('1 file, 2 lines removed.')
    expect(sizeOf({ files: 1, added: 0, removed: 0 })).toBe('1 file.')
  })

  it('counts what a review confirmed by severity, also what its reviewer gave none', () => {
    expect(bySeverity({ P0: 0, P1: 2, P2: 0, P3: 11, confirmed: 13 })).toEqual([[1, 2], [3, 11]])
    expect(bySeverity({ P0: 1, P1: 0, P2: 0, P3: 0, confirmed: 3 })).toEqual([[0, 1], [null, 2]])
    expect(bySeverity({ P0: 0, P1: 0, P2: 0, P3: 0, confirmed: 0 })).toEqual([])
  })

  it('counts the runs that ended on each day, today last, and none that is at work', () => {
    const runs = [
      runSummary({ key: 'a', ...done, updated: at(22, 1) }),
      runSummary({ key: 'b', ...done, updated: at(20) }),
      runSummary({ key: 'c', counts: { MERGED: 1, FAIL: 1 }, updated: at(20, 23) }),
      runSummary({ key: 'd', counts: { MERGED: 1, INTERRUPTED: 1 }, updated: at(20, 0) }),
      runSummary({ key: 'e', updated: at(22) }), // still at work
      runSummary({ key: 'f', ...done, updated: at(1) }), // before the first day
    ]
    expect(endingOf(runs[4])).toBeNull()
    const days = endedByDay(runs, 7, NOW)
    expect(days.map((d) => d.key)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'])
    expect(days.map((d) => d.total)).toEqual([0, 0, 0, 0, 3, 0, 1])
    expect(days[4].counts).toEqual({ finished: 1, stopped: 1, failed: 1 })
    expect(countWords(sumOf(days))).toBe('2 finished, 1 stopped, 1 failed')
    expect(countWords(days[0].counts)).toBe('none')
  })

  it('counts what the last review of a task found, also when a try after it came to no review', () => {
    const found = (n: number) => ({ P0: 0, P1: n, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed: n, worst: 'P1' as const })
    const tried = (attempt: number, findings: ReturnType<typeof found> | null) => ({ attempt, dwarf: 'sonnet', verdict: findings && 'FAIL', findings, worst: null, reason: 'first', executions: [] })
    expect(foundIn(task({ findings: null, trail: [tried(1, found(3)), tried(2, found(2)), tried(3, null)] }))?.confirmed).toBe(2)
    expect(foundIn(task({ findings: found(1), trail: [] }))?.confirmed).toBe(1)
    expect(foundIn(task({ findings: null, trail: [tried(1, null)] }))).toBeNull()
  })

  it('tells what a review confirmed and, apart, what it only suspects', () => {
    expect(foundWords({ confirmed: 1, plausible: 0, worst: 'P0' })).toBe('confirmed 1 finding, a P0')
    expect(foundWords({ confirmed: 1, plausible: 1, worst: 'P1' })).toBe('confirmed 1 finding, a P1, and suspects 1 more')
    expect(foundWords({ confirmed: 3, plausible: 2, worst: 'P1' })).toBe('confirmed 3 findings, the worst P1, and suspects 2 more')
    expect(foundWords({ confirmed: 2, plausible: 0, worst: null })).toBe('confirmed 2 findings') // none has a severity
    expect(foundWords({ confirmed: 0, plausible: 1, worst: null })).toBe('is not sure of its one finding')
    expect(foundWords({ confirmed: 0, plausible: 2, worst: null })).toBe('is not sure of any of its 2 findings')
    expect(foundWords({ confirmed: 1, plausible: 2, decision: 1, worst: 'P3' })).toBe('confirmed 1 finding, a P3, suspects 2 more, and leaves 1 for you to decide')
    expect(foundWords({ confirmed: 0, plausible: 0, decision: 2, worst: null })).toBe('leaves 2 findings for you to decide')
    expect(foundWords({ confirmed: 0, plausible: 0, worst: null })).toBeUndefined()
    expect(foundWords(null)).toBeUndefined()
  })

  it('words a finding without its head', () => {
    expect(said({ summary: '- [P1][CONFIRMED] ui/reader.py:42 — a missing file raises.', text: '' })).toBe('a missing file raises.')
    expect(said({ summary: 'Plain words.', text: '' })).toBe('Plain words.')
  })

  // As a real reviewer wrote it: longer than the line that forge keeps of it, and with its marks for forge's gate.
  it('has all of a long finding, without the marks that are for forge', () => {
    const text = '- [P3][DECISION] notes.py:9 — a `notes.txt` that is not valid makes `find` crash. You need to decide\n  - by its own exit code? {reach=unusual origin=existing evidence=ran}'
    expect(allSaid({ summary: '- [P3][DECISION] notes.py:9 — a `notes.txt` that is not…', text })).toBe('a `notes.txt` that is not valid makes `find` crash. You need to decide\n  - by its own exit code?')
    expect(said({ summary: '', text: '- [P1][CONFIRMED] a.py:1 — it breaks {reach=main, evidence=ran} {tasks=a,b}' })).toBe('it breaks')
    expect(allSaid({ summary: 'Plain words.', text: '' })).toBe('Plain words.')
    expect(withoutMarks('it answers {} and {a=1}')).toBe('it answers {} and {a=1}')
  })

  it('says in which tasks a review left something to you', () => {
    const counts = { P0: 0, P1: 0, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed: 0, worst: null }
    const of = (id: string, decision: number) => ({ id, trail: [], findings: { ...counts, decision } })
    expect(leftToYou([of('a', 0)])).toBeNull()
    expect(leftToYou([of('a', 1)])).toBe('1 finding is left for you to decide.')
    expect(leftToYou([of('a', 1), of('b', 0), of('c', 2)])).toBe('3 findings are left for you to decide, in a and c.')
    expect(leftToYou(['a', 'b', 'c', 'd', 'e'].map((id) => of(id, 1)))).toBe('5 findings are left for you to decide, in a, b, c and 2 more.')
  })
})
