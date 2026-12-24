// The goal a fix is planned from: what failed in the run, in words a planner can work with.
import { describe, expect, it } from 'vitest'
import { finding, runDetail } from '@/test/runs'
import { checksGoal, reviewGoal, reviewToFix } from './fix-goal'
import type { RunDetail } from './forge'

type Checks = NonNullable<RunDetail['verification']>
const checks = (over: Partial<Checks>): Checks => ({ status: 'FAIL', command: 'npm test', state: 'done', mode: 'single', ...over })
const run = (verification: Checks | null, over: Partial<RunDetail> = {}) => runDetail({ goal: 'Carts that remember', run_id: 'shop-1', verification, ...over })

describe('the goal of a fix for failed checks', () => {
  it('has what ran and how it ended, with the paths of the repository', () => {
    const log_tail = 'one\n\nFile "/src/.forge-worktrees/shop-1/_integration/tests/test_cart.py", line 9\nC:\\forge\\shop-1\\_integration\\a.py\nAssertionError: 1900 != 1899\n\n'
    expect(checksGoal(run(checks({ log_tail })))).toBe(
      [
        'Make the checks pass after "Carts that remember"',
        'The checks fail on the work of that run, which this plan starts from. Find out why, and put it right without weakening or skipping a test.',
        'What ran:',
        '```\nnpm test\n```',
        'How it ended:',
        '```\none\n\nFile "tests/test_cart.py", line 9\na.py\nAssertionError: 1900 != 1899\n```',
      ].join('\n\n'),
    )
  })

  it('has the end of a long log, in a fence that holds it', () => {
    const goal = checksGoal(run(checks({ log_tail: Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n') + '\n```\nend' })))
    expect(goal).not.toContain('line 19\n')
    expect(goal).toContain('````\nline 22\n')
    expect(goal).toContain('```\nend\n````')
  })

  it('names the tests that fail in place of a log, not those that failed before', () => {
    const failing = (name: string, over = {}) => ({ name, suite: null, file: 'tests/test_cart.py', message: 'AssertionError: 1900 != 1899\nmore', excerpt: null, known: false, log_line: null, lane: 'unit', ...over })
    const lane = (name: string, state: string, command: string) => ({ name, state, command }) as NonNullable<Checks['lanes']>[number]
    const goal = checksGoal(
      run(
        checks({
          mode: 'lanes',
          command: null,
          log_tail: 'not told',
          lanes: [lane('unit', 'fail', 'pytest tests'), lane('lint', 'pass', 'ruff .')],
          failing: [failing('test_total'), failing('test_old', { known: true }), failing('test_two', { file: null, message: null, excerpt: '  boom\n' })],
        }),
      ),
    )
    expect(goal).toContain('What ran:\n\n```\npytest tests\n```')
    expect(goal).toContain('What fails:\n\n- `test_total` in `tests/test_cart.py`: AssertionError: 1900 != 1899\n- `test_two`: boom')
    expect(goal).not.toContain('test_old')
    expect(goal).not.toContain('not told')
    const many = checksGoal(run(checks({ failing: Array.from({ length: 15 }, (_, i) => failing(`test_${i}`)) })))
    expect(many).toContain('`test_11`')
    expect(many).toMatch(/\n- and 3 more$/)
  })

  it('says what to do also when nothing is known of them', () => {
    expect(checksGoal(run(null)).split('\n\n')).toHaveLength(2)
  })
})

describe('the goal of a fix for a final review', () => {
  it('has its findings, the worst first, and apart what it only holds possible', () => {
    const say = (severity: string, location: string | null, text: string, over = {}) =>
      finding({ severity: severity as 'P1', location, summary: `- [${severity}][CONFIRMED] ${location ?? 'x'} — ${text}`, text, facts: null, status: 'CONFIRMED', ...over })
    const goal = reviewGoal(run(null), [
      say('P2', 'src/cart.py:12', 'A line of nothing is kept'),
      say('P1', null, 'Totals are rounded twice'),
      say('P3', 'src/mail.py:3', 'The mail may go out twice', { status: 'PLAUSIBLE' }),
    ])
    expect(goal).toBe(
      [
        'Fix what the final review found in "Carts that remember"',
        'A reviewer read all the work of that run, which this plan starts from, and asks for changes before it is taken in.',
        'What it found:',
        '- **P1**: Totals are rounded twice\n- **P2** in `src/cart.py:12`: A line of nothing is kept',
        'What it holds possible, to look into:',
        '- **P3** in `src/mail.py:3`: The mail may go out twice',
      ].join('\n\n'),
    )
    expect(reviewGoal(run(null), []).split('\n\n')).toHaveLength(2)
  })

  it('is about the review that asks for them', () => {
    const integration = (state: string, at: number) => ({ base: null, accepted: null, integrations: [{ name: 'integrate-9-1', at, ended: at, state, branch: 'main', commit: null, conflicts: [] }] })
    const final_review = { name: 'final-review-5-1', at: 5 } as RunDetail['final_review']
    expect(reviewToFix(run(null, { final_review }))).toBe('final-review-5-1')
    expect(reviewToFix(run(null, { final_review, integration: integration('review', 9) }))).toBe('integrate-9-1')
    expect(reviewToFix(run(null, { final_review, integration: integration('review', 4) }))).toBe('final-review-5-1')
    expect(reviewToFix(run(null, { final_review, integration: integration('conflict', 9) }))).toBe('final-review-5-1')
    expect(reviewToFix(run(null, { final_review: null }))).toBeNull()
  })
})
