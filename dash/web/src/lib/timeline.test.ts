// The run on the clock: each task's bars and what they say, a wait for a slot, the run's own lanes, and the
// round times of the scale.
import { describe, expect, it } from 'vitest'
import { execution, runDetail, task } from '@/test/runs'
import { lanesOf, laneWords, spanOf, tickWords, ticksOf } from './timeline'

const T = 1_765_900_000
const step = (id: string, from: number, to: number | null, over = {}) =>
  execution({ id, started: T + from, ended: to === null ? null : T + to, duration_s: to === null ? null : to - from, state: to === null ? 'running' : 'done', ...over })

const run = () =>
  runDetail({
    tasks: [
      task({ id: 'later', deps: ['first'], executions: [step('later-1', 500, null)], status: 'RUNNING' }),
      task({
        id: 'first',
        merged_at: T + 300,
        executions: [
          step('wrapper', 0, 290, { role: 'task' }),
          step('d1', 10, 100),
          step('q1', 100, 120, { role: 'qa', verdict: 'FAIL' }),
          step('d2', 130, 200, { attempt: 2, exit_code: 2 }),
          step('q2', 210, 290, { role: 'qa', attempt: 2, verdict: 'PASS' }),
          step('shadow', 210, 280, { role: 'qa', shadow: true }),
        ],
      }),
      task({ id: 'never', deps: ['later'], executions: [], status: 'PENDING', merged_at: null }),
    ],
    timeline: { started: T, ended: null, runs: [], verifications: [step('v', 600, 640, { role: 'verify' })] },
  })

describe('lanesOf', () => {
  it('has the tasks by when they started, each with a bar a step, and the verification', () => {
    const lanes = lanesOf(run(), T + 700)
    expect(lanes.map((lane) => lane.name)).toEqual(['first', 'later', 'never', 'Verification'])
    expect(lanes[0].bars.map((bar) => bar.kind)).toEqual(['work', 'failed', 'failed', 'passed']) // the second dwarf exited 2
    expect(lanes[1].bars).toEqual([{ id: 'later-1', kind: 'now', start: T + 500, end: T + 700, words: 'try 1, work by sonnet:high, at work' }])
    expect(lanes[2].bars).toEqual([])
    expect(lanes[3].bars[0].kind).toBe('passed')
    expect(laneWords(lanes[0])).toMatch(/^try 1, work by sonnet:high, 1m30s; try 1, review by sonnet:high, asks for changes, 20s; try 2, work by sonnet:high, stopped with an error, 1m10s; /)
  })

  it('says when a task could have started, once all it waits on had merged', () => {
    const lanes = lanesOf(run(), T + 700)
    expect(lanes[1].ready).toBe(T + 300)
    expect(lanes[2].ready).toBeNull()
  })

  it('shows a moment of a replay: what had ended, and what ran then as at work', () => {
    const [first, later] = lanesOf(run(), T + 700, T + 110)
    expect(first.bars.map((bar) => [bar.kind, bar.end - T])).toEqual([['work', 100], ['now', 110]])
    expect(later.bars).toEqual([])
  })

  it('has a lane for the final review', () => {
    const review = { name: 'r', source: 'run', at: T, published: true, verdict: 'PASS', state: 'done', spec: 'opus', threshold: null, outdated: false, merged_since: [], findings: null, execution: null, started: T + 650, ended: T + 690, duration_s: 40 }
    const lanes = lanesOf(runDetail({ final_reviews: [review] }), T + 700)
    expect(lanes[lanes.length - 1]).toMatchObject({ name: 'Final review', bars: [{ kind: 'passed', words: 'final review by opus, passed' }] })
    const stopped = lanesOf(runDetail({ final_reviews: [{ ...review, verdict: null, state: 'orphaned' }] }), T + 700)
    expect(stopped[stopped.length - 1].bars).toMatchObject([{ kind: 'stopped', end: T + 690, words: 'final review by opus, cut off' }])
    const ends = lanesOf(runDetail({ final_reviews: ['ACCEPTED', 'FAIL', 'UNKNOWN'].map((verdict) => ({ ...review, verdict })) }), T + 700)
    expect(ends[ends.length - 1].bars.map((bar) => [bar.kind, bar.words.split(', ')[1]])).toEqual([['passed', 'passed with findings'], ['failed', 'asks for changes'], ['stopped', 'no clear verdict']])
  })
})

describe('the scale', () => {
  it('goes from the first bar to the end of the last', () => {
    expect(spanOf(lanesOf(run(), T + 700))).toEqual({ start: T + 10, end: T + 700 })
    expect(spanOf(lanesOf(runDetail({ tasks: [] }), T))).toBeNull()
  })

  it('has round times, a few of them', () => {
    expect(ticksOf(50 * 60)).toEqual([0, 600, 1200, 1800, 2400, 3000])
    expect(ticksOf(9)).toEqual([0, 2, 4, 6, 8])
    expect(ticksOf(400 * 86400).length).toBeLessThanOrEqual(9)
    expect([0, 45, 600, 3600, 5400, 86400 * 2].map(tickWords)).toEqual(['0', '45s', '10m', '1h', '1h30m', '2d'])
  })
})
