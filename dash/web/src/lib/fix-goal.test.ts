// The goal a fix is planned from: what failed in the run, in words a planner can work with.
import { describe, expect, it } from 'vitest'
import { finding, inTwo, runDetail } from '@/test/runs'
import { atOf, checksGoal, reviewGoal, reviewToFix } from './fix-goal'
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

  it('is about your branch and the run together where those are what fails', () => {
    const tried = { name: 'integrate-9-1', at: 9, ended: 9, state: 'checks', branch: 'main', commit: '3c'.repeat(20), conflicts: [], checks: checks({ log_tail: '/src/.forge-worktrees/shop-1/_candidate-4211/tests/test_cart.py:9: 1900 != 1899' }) }
    const goal = checksGoal(run(checks({ status: 'PASS', log_tail: 'not told' })), tried).split('\n\n')
    expect(goal[0]).toBe('Make the checks pass with "Carts that remember" in main')
    expect(goal[1]).toBe('The checks fail on main and the work of that run together, which this plan starts from. Find out why, and put it right without weakening or skipping a test.')
    expect(goal.at(-1)).toBe('```\ntests/test_cart.py:9: 1900 != 1899\n```')
    expect(atOf(tried)).toEqual({ at: '3c'.repeat(20) })
    // One whose merge forge did not write down.
    const older = { ...tried, commit: null, branch: null }
    expect(checksGoal(run(null), older)).toContain('though this plan starts from that work alone: first merge what is new in the branch it goes into.')
    expect([atOf(older), atOf(null)]).toEqual([{}, {}])
  })

  it('says what fails in which repository, where a run works in several', () => {
    const { repos } = inTwo()
    const failing = [{ name: 'test_codes', suite: null, file: 'tests/test_codes.py', message: null, excerpt: null, known: false, log_line: null, lane: 'unit' }]
    const each = repos.map((repo) => ({ ...repo, verification: repo.name === 'api' ? checks({ command: 'pytest', failing }) : checks({ status: 'PASS' }) }))
    const goal = checksGoal(run(checks({ command: null, log_tail: 'not told' }), { repos: each })).split('\n\n')
    expect(goal.slice(2)).toEqual(['What ran in api:', '```\npytest\n```', 'What fails in api:', '- `test_codes` in `tests/test_codes.py`'])
  })

  it('starts from what a try made in each of them, and has the paths of the one that failed', () => {
    const at = (name: string, state: string, over = {}) => ({ name, state, branch: 'main', commit: `${name} merge`, conflicts: [], ...over })
    const log_tail = '/src/.forge-worktrees/shop-1/_repo-api/_candidate-4211/tests/test_codes.py:9: 1900 != 1899'
    const tried = { name: 'integrate-9-1', at: 9, ended: 9, state: 'checks', branch: 'main', commit: null, conflicts: [], repo: 'api', repos: [at('web', 'held'), at('api', 'checks', { checks: checks({ command: 'pytest', log_tail }) })] }
    const goal = checksGoal(run(checks({ status: 'PASS' })), tried).split('\n\n')
    expect(goal[0]).toBe('Make the checks pass with "Carts that remember" in main of api')
    expect(goal[1]).toMatch(/^The checks fail on main of api and the work of that run together, which this plan starts from\./)
    expect(goal.slice(2)).toEqual(['What ran in api:', '```\npytest\n```', 'How it ended in api:', '```\ntests/test_codes.py:9: 1900 != 1899\n```'])
    expect(atOf(tried)).toEqual({ at: ['web=web merge', 'api=api merge'] })
    expect(atOf({ ...tried, repos: [at('web', 'held', { commit: null }), at('api', 'conflict', { commit: null })] })).toEqual({})
    // A fix of that one is counted as any other.
    expect(checksGoal(run(null, { goal: goal[0] }), tried).split('\n\n')[0]).toBe('Make the checks pass with "Carts that remember" in main of api (2)')
  })

  it('of a fix that did not do it is about the same run, counted, and says so', () => {
    const first = (goal: string, tried?: Parameters<typeof checksGoal>[1]) => checksGoal(run(null, { goal }), tried).split('\n\n')
    const [title, why] = first('Make the checks pass after "Carts that remember"')
    expect(title).toBe('Make the checks pass after "Carts that remember" (2)')
    expect(why).toBe(
      'The checks fail on the work of that run, which this plan starts from. A run before this one was to put them right, and they still fail: what it changed is in that work too, right or not. Find out why, and put it right without weakening or skipping a test.',
    )
    expect(first(title)[0]).toBe('Make the checks pass after "Carts that remember" (3)')
    // What fails with your branch is counted with what fails alone; a fix of another kind is not.
    const tried = { name: 'integrate-9-1', at: 9, ended: 9, state: 'checks', branch: 'main', commit: '3c'.repeat(20), conflicts: [], checks: null }
    expect(first('Make the checks pass with "Say "hello" twice" in main (2)', tried)[0]).toBe('Make the checks pass with "Say "hello" twice" in main (3)')
    const [after, plain] = first('Fix what the final review found in "Carts that remember" (2)')
    expect([after, plain.includes('they still fail')]).toEqual(['Make the checks pass after "Carts that remember"', false])
    expect(reviewGoal(run(null, { goal: 'Fix what the final review found in "Carts that remember"' }), []).split('\n\n')[0]).toBe('Fix what the final review found in "Carts that remember" (2)')
  })

  it('has a long name cut, also of a fix whose own title was', () => {
    const long = 'Carts that remember what was in them, for a week, on every device that somebody signs in with, and in every shop'
    const [title] = checksGoal(run(null, { goal: long })).split('\n\n')
    expect(title).toBe('Make the checks pass after "Carts that remember what was in them, for a week, on every device that…"')
    expect(checksGoal(run(null, { goal: title })).split('\n\n')[0]).toBe('Make the checks pass after "Carts that remember what was in them, for a week, on every device that…" (2)')
    expect(checksGoal(run(null, { goal: 'Make the checks pass after "Carts that remember…' })).split('\n\n')[0]).toBe('Make the checks pass after "Carts that remember…" (2)')
    // One that somebody wrote anew is a name like any other.
    expect(checksGoal(run(null, { goal: 'Make the checks pass after "Carts", and faster' })).split('\n\n')[0]).toBe('Make the checks pass after "Make the checks pass after "Carts", and faster"')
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

  it('has a long finding whole, in its entry of the list, and leaves alone what is for a person to decide', () => {
    const text = (head: string, words: string) => `- [P1][${head}] src/cart.py:12 — ${words} {reach=main origin=new evidence=ran}`
    const long = `${'The total is rounded for each line. '.repeat(12)}\n\nIt shows with three lines.`
    const goal = reviewGoal(run(null), [
      finding({ summary: `${text('CONFIRMED', long).slice(0, 239)}…`, text: text('CONFIRMED', long), location: 'src/cart.py:12' }),
      finding({ severity: 'P3', status: 'DECISION', location: null, summary: 'Should an empty cart be kept?', text: '' }),
    ])
    expect(goal).toContain(`- **P1** in \`src/cart.py:12\`: ${'The total is rounded for each line. '.repeat(12)}\n  It shows with three lines.\n\n`)
    expect(goal).not.toContain('reach=')
    expect(goal.endsWith('What it leaves for a person to decide, so leave it as it is:\n\n- **P3**: Should an empty cart be kept?')).toBe(true)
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
