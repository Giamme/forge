// How runs ended: the words of a review and a verification, and the count of each day.
import { describe, expect, it } from 'vitest'
import { runSummary } from '@/test/runs'
import { countWords, endedByDay, endingOf, reviewOf, sumOf, verificationOf } from './results'

const NOW = new Date(2026, 11, 22, 15, 0).getTime()
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime() / 1000
const done = { counts: { MERGED: 2 }, task_count: 2 }

describe('how a run ended', () => {
  it('says what the final review and the checks said, in words', () => {
    expect(reviewOf(runSummary())).toBeNull()
    expect(reviewOf(runSummary({ final_review: 'PASS' }))).toMatchObject({ text: 'Review passed', alert: false })
    expect(reviewOf(runSummary({ final_review: 'PASS', final_review_outdated: true }))).toMatchObject({ text: 'Review outdated' })
    expect(reviewOf(runSummary({ final_review: 'FAIL' }))).toMatchObject({ text: 'Review asks for changes', alert: true })
    expect(verificationOf(runSummary({ ...done, verification_status: 'PASS' }))).toMatchObject({ text: 'Checks pass', word: 'Passed' })
    // With tasks to come, they are about what is merged so far.
    expect(verificationOf(runSummary({ verification_status: 'PASS' }))).toMatchObject({ text: 'Checks pass so far', word: 'So far' })
    expect(verificationOf(runSummary({ verification_status: 'FAIL' }))).toMatchObject({ alert: true })
    expect(verificationOf(runSummary({ verification_status: null }))).toBeNull()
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
})
