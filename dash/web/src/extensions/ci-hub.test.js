// The CI extension's own reading of what gh, git and the logs say: its hub/, with no page.
import { describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/ci/hub/desk.js'
import { cronNext, cronWords, fileOf, jobIn, linesOfJob } from '../../../internal/extensions/builtin/ci/hub/flows.js'
import { Gh, troubleOf } from '../../../internal/extensions/builtin/ci/hub/gh.js'
import { aboutLines, carried, evidence, goalOf, goalOfFile, questionOf, questionOfFile } from '../../../internal/extensions/builtin/ci/hub/goals.js'
import { Heads } from '../../../internal/extensions/builtin/ci/hub/heads.js'
import { addCause, causesOf, dropCause } from '../../../internal/extensions/builtin/ci/hub/kept.js'
import { commandOf, find, finderOf, groupsOf, linesOf, paint, partsOf, placesOf } from '../../../internal/extensions/builtin/ci/hub/log.js'
import { branchesOf, commitsOf, groupOf, rateOf, share, sinceOf, standing, usual } from '../../../internal/extensions/builtin/ci/hub/past.js'
import { brokeAt, jobOf, placeOf, runOf, stateOf, workOn, worst } from '../../../internal/extensions/builtin/ci/hub/shapes.js'
import { inShort, reasonOf, stepIn, together, whyOf } from '../../../internal/extensions/builtin/ci/hub/why.js'
import { about, ago, clip, dayOf, inBytes, into, lasted } from '../../../internal/extensions/builtin/ci/hub/words.js'
import { parseYaml } from '../../../internal/extensions/builtin/ci/hub/yaml.js'
import { many } from './ci-runs.js'
import { NOW, shopBridge } from './github-world.js'

vi.setSystemTime(NOW)

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe('times and sizes', () => {
  it('and days go by the clock of the person, also around the night that has an hour more or less', () => {
    vi.stubEnv('TZ', 'Europe/London')
    const day = (at, now) => dayOf(new Date(at).getTime(), new Date(now).getTime())
    expect(new Date('2026-07-01T00:00').toISOString()).toBe('2026-06-30T23:00:00.000Z')
    expect([day('2026-10-26T00:10', '2026-10-26T09:00'), day('2026-10-25T09:00', '2026-10-26T09:00'), day('2026-10-24T12:00', '2026-10-26T09:00')]).toEqual(['Today', 'Yesterday', '24 Oct'])
    expect([day('2026-03-29T23:50', '2026-03-30T00:10'), day('2026-03-28T12:00', '2026-03-30T00:10')]).toEqual(['Yesterday', '28 Mar'])
    vi.unstubAllEnvs()
  })

  it('are said as a person would', () => {
    expect([20_000, 40 * MIN, 9 * HOUR, 4 * DAY, 49 * DAY, 414 * DAY].map((ms) => ago(NOW - ms, NOW))).toEqual(['now', '40 min ago', '9 h ago', '4 days ago', '3 Nov', '3 Nov 2025'])
    expect([8000, 125_000, 60_000, 3_840_000, 7_200_000].map(lasted)).toEqual(['8 s', '2 min 5 s', '1 min', '1 h 4 min', '2 h'])
    expect([8000, 125_000, 3_840_000].map(about)).toEqual(['8 s', '2 min', '1 h 4 min'])
    expect([7000, 760_000, 3_723_000].map(into)).toEqual(['0:07', '12:40', '1:02:03'])
    expect([1, 940, 48_300, 2_350_000, 3_100_000_000].map(inBytes)).toEqual(['1 byte', '940 bytes', '48 KB', '2.4 MB', '3.1 GB'])
  })

  it('and long words are cut between two letters, never inside one', () => {
    expect([clip('ab\u{1f680}cd', 4), clip('ab\u{1f680}cd', 5), clip('abcd', 4)]).toEqual(['ab…', 'ab\u{1f680}…', 'abcd'])
  })
})

// ---- what gh answers

describe('what gh answers', () => {
  it('has the reason of a refusal beside its answer', () => {
    const refused = (errors) => troubleOf({ code: 1, stderr: 'gh: Unprocessable Entity (HTTP 422)\n', stdout: JSON.stringify({ message: 'Unprocessable Entity', errors, status: '422' }) }).detail
    expect(refused(['There are no waiting environments to approve'])).toBe('There are no waiting environments to approve (HTTP 422)')
    expect(refused([{ resource: 'Run', code: 'not_allowed', field: 'attempt' }])).toBe('attempt not allowed (HTTP 422)')
    expect(refused([])).toBe('Unprocessable Entity (HTTP 422)')
  })

  it('may not come though the change was made: then all is read again too', async () => {
    const late = Object.assign(new Error('the action took longer than 30 s'), { kind: 'timeout' })
    const gh = new Gh({ act: async (action) => (action === 'cancel' ? Promise.reject(late) : { code: 0, stdout: '1', stderr: '' }) })
    await gh.read('run', {}, { age: HOUR })
    expect(gh.kept.size).toBe(1)
    await expect(gh.change('cancel', {})).rejects.toMatchObject({ kind: 'slow' })
    expect(gh.kept.size).toBe(0)
  })
})

// ---- a job's log

const stamp = (ms) => new Date(ms).toISOString().replace('Z', '1234Z')
const T = Date.parse('2026-12-22T10:00:00Z')
// logOf makes the text GitHub gives: rows are [seconds, words].
const logOf = (...rows) => `\uFEFF${rows.map(([s, words]) => `${stamp(T + s * 1000)} ${words}`).join('\r\n')}\r\n`
const step = (number, name, from, to, conclusion = 'success') => ({ number, name, from: from === null ? null : T + from * 1000, to: T + to * 1000, state: stateOf({ status: 'completed', conclusion }), skipped: conclusion === 'skipped' })

describe('a log', () => {
  it('becomes lines with their time and what kind they are', () => {
    const lines = linesOf(logOf([0.1, 'Current runner version'], [0.2, '##[group]Run npm test'], [0.3, '\u001b[36;1mnpm test\u001b[0m'], [0.4, '##[endgroup]'], [1, '[command]/usr/bin/git version'], [2, '10%\r50%\r100%'], [3, '##[error]No'], [4, '##[made-up]x']))
    expect(lines.map(({ kind, text }) => [kind, text])).toEqual([['', 'Current runner version'], ['group', 'Run npm test'], ['', 'npm test'], ['end', ''], ['command', '/usr/bin/git version'], ['', '100%'], ['error', 'No'], ['', '##[made-up]x']])
    expect(lines[1].at).toBe(T + 200)
    expect(linesOf('no time\nat all').map(({ at, text }) => [at, text])).toEqual([[null, 'no time'], [null, 'at all']])
  })

  it('is cut into the steps that wrote it, though GitHub knows their begin only to the second', () => {
    const steps = [step(1, 'Set up job', 0, 1), step(2, 'Run ada/setup@v2', 1, 3), step(3, 'Lint', 3, 3), step(4, 'Run npm test', 3, 9, 'failure'), step(5, 'Only when it passes', 9, 9, 'skipped'), step(12, 'Post Run ada/setup@v2', 9, 9), step(13, 'Complete job', 9, 9)]
    const lines = linesOf(
      logOf([0.5, 'Current runner version'], [1.2, 'still setting up'], [1.4, '##[group]Run ada/setup@v2'], [1.4, '##[endgroup]'], [2.9, '##[group]Run inner one'], [3.05, '##[group]Run inner two'], [3.1, 'inside the action'], [3.3, '##[group]Run npm run lint'], [3.4, 'clean'], [3.6, '##[group]Run npm test'], [3.7, 'npm test'], [3.8, 'shell: /usr/bin/bash -e {0}'], [3.8, '##[endgroup]'], [8.9, '##[error]Process completed with exit code 1.'], [9.1, 'Post job cleanup.'], [9.2, 'Cleaning up orphan processes']),
    )
    const parts = partsOf(lines, steps)
    expect(parts.map(({ step: { number }, from, to }) => [number, from, to])).toEqual([[1, 0, 2], [2, 2, 7], [3, 7, 9], [4, 9, 14], [5, null, null], [12, 14, 15], [13, 15, 16]])
    expect(commandOf(lines, parts[3])).toBe('npm test')
    expect(commandOf(lines, parts[1])).toBe('')
    expect([...groupsOf(lines, 9)]).toEqual([[9, 13]])
  })

  it('has no lines for the steps that come after its end', () => {
    const parts = partsOf(linesOf(logOf([0, 'Current runner version'], [5, '##[group]Run a'])), [step(1, 'Set up job', 0, 5), step(2, 'Run a', 5, 7), step(3, 'Run b', 7, 9)])
    expect(parts.map(({ from, to }) => [from, to])).toEqual([[0, 1], [1, 2], [null, null]])
    expect(partsOf([], [step(1, 'Set up job', 0, 5)])).toMatchObject([{ from: null }])
  })

  it('is searched as it is typed', () => {
    const lines = linesOf('An Error here\nan error there\nfine\n##[endgroup]')
    expect(find(lines, finderOf('error'))).toEqual([0, 1])
    expect(find(lines, finderOf('Error'))).toEqual([0])
    expect(find(lines, finderOf('/^an? err/i'))).toEqual([0, 1])
    expect(find(lines, finderOf('here.'))).toEqual([])
    expect([finderOf(' '), finderOf('/(/')]).toEqual([null, null])
  })

  it('names places in the code, as the repository has them', () => {
    const places = (text) => placesOf(text).map(({ path, line, col }) => [path, line, col])
    expect(places('  at Object.<anonymous> (src/x.test.ts:12:5)')).toEqual([['src/x.test.ts', 12, 5]])
    expect(places('/home/runner/work/shop/shop/src/a.ts(12,3): error TS2322')).toEqual([['src/a.ts', 12, 3]])
    expect(places('D:\\a\\shop\\shop\\cmd\\main.go:7:2: undefined: x')).toEqual([['cmd/main.go', 7, 2]])
    expect(places('  File "/home/runner/work/shop/shop/tools/x.py", line 41, in f')).toEqual([['tools/x.py', 41, null]])
    expect(places('see node_modules/vite/dist/x.js:3:1, node:internal/x.js:9 and http://a.b/c.js:80 at 10:20:30')).toEqual([])
  })

  it('keeps the colours of the program, in the sixteen of the theme', () => {
    expect(paint('plain')).toEqual([['plain', null]])
    expect(paint('\u001b[31m\u001b[1mBad\u001b[22m: x\u001b[39m ok').map(([text, look]) => [text, look?.fg ?? null, !!look?.bold])).toEqual([['Bad', 'red', true], [': x', 'red', false], [' ok', null, false]])
    expect(paint('\u001b[38;5;196mred\u001b[48;2;10;200;30mgreen\u001b[0m\u001b]8;;https://x\u0007link\u001b]8;;\u0007').map(([text, look]) => [text, look?.fg ?? null, look?.bg ?? null])).toEqual([['red', 'red', null], ['green', 'red', 'green'], ['link', null, null]])
  })
})

// ---- why it failed

const why = (text) => {
  const lines = linesOf(`##[group]Run it\nshell: bash\n##[endgroup]\n${text}\n##[error]Process completed with exit code 1.`)
  const { kind, title, again, n, finds, from, to } = whyOf(lines, { from: 0, to: lines.length })
  return { kind, title, again, n, finds: finds.map(({ title: what, says, path, line }) => [what, says, path && `${path}${line ? `:${line}` : ''}`]), shows: lines.slice(from, to).map((one) => one.text) }
}

describe('why a step failed', () => {
  it('is read from vitest and jest', () => {
    expect(why(' FAIL  src/box.test.ts > the box > closes\nTypeError: Cannot read x\n ❯ Box.shut src/box.ts:24:86\n    22|\n ❯ src/box.test.ts:41:7\n\n⎯⎯⎯[1/1]⎯\n Test Files  1 failed')).toMatchObject({ kind: 'tests', title: 'A test failed: the box > closes', n: 1, finds: [['the box > closes', 'TypeError: Cannot read x', 'src/box.ts:24']] })
    const jest = 'FAIL src/sum.test.js\n  ● adds › two and two\n\n    expect(received).toBe(expected)\n\n      at Object.toBe (src/sum.test.js:5:20)\n\n  ● Console\n\nSummary of all failing tests\nFAIL src/sum.test.js\n  ● adds › two and two\n\n    expect(received).toBe(expected)\n\n      at Object.toBe (src/sum.test.js:5:20)\n\nTest Suites: 1 failed'
    expect(why(jest)).toMatchObject({ kind: 'tests', n: 1, finds: [['adds > two and two', 'expect(received).toBe(expected)', 'src/sum.test.js:5']] })
  })

  it('is read from Playwright, once for a test that was tried twice', () => {
    const one = '  1) [firefox] › e2e/pay.spec.ts:12:5 › pays › by card ─────\n\n    Error: expect(locator).toBeVisible() failed\n\n        at /home/runner/work/shop/shop/e2e/pay.spec.ts:20:31\n'
    expect(why(`${one}\n    Retry #1 ───\n\n${one}  1 failed`)).toMatchObject({ kind: 'tests', n: 1, finds: [['pays > by card (firefox)', 'Error: expect(locator).toBeVisible() failed', 'e2e/pay.spec.ts:20']] })
  })

  it('is read from Go, Python and Rust', () => {
    expect(why('--- FAIL: TestAdd (0.00s)\n    --- FAIL: TestAdd/two (0.00s)\n        add_test.go:42: got 3, want 4\nFAIL\nFAIL\texample.com/add\t0.01s')).toMatchObject({ kind: 'tests', n: 1, finds: [['TestAdd/two', 'got 3, want 4 (add_test.go:42)', null]] })
    expect(why('____ test_add[1] ____\n\n>   assert add(1) == 2\nE   assert 3 == 2\n\ntests/test_add.py:9: AssertionError\n=== short test summary info ===\nFAILED tests/test_add.py::TestAdd::test_add[1] - assert 3 == 2')).toMatchObject({ kind: 'tests', finds: [['TestAdd > test_add[1]', 'assert 3 == 2', 'tests/test_add.py:9']] })
    expect(why('======================================================================\nFAIL: test_add (tests.test_add.Adds.test_add)\n----------------------------------------------------------------------\nTraceback (most recent call last):\n  File "/home/runner/work/shop/shop/tests/test_add.py", line 7, in test_add\n    self.assertEqual(3, 4)\nAssertionError: 3 != 4\n\n----------------------------------------------------------------------\nRan 3 tests in 0.1s')).toMatchObject({ kind: 'tests', finds: [['test_add', 'AssertionError: 3 != 4', 'tests/test_add.py:7']] })
    expect(why("---- adds::two stdout ----\nthread 'adds::two' panicked at src/lib.rs:12:5:\nassertion failed: 3 == 4\nnote: run with RUST_BACKTRACE=1\n\nfailures:\n    adds::two")).toMatchObject({ kind: 'tests', finds: [['adds::two', 'assertion failed: 3 == 4', 'src/lib.rs:12']] })
    expect(why('error[E0382]: borrow of moved value: `row`\n  --> src/table.rs:41:22\n   |\nerror: could not compile `prices` due to 1 previous error')).toMatchObject({ kind: 'code', title: 'Rust found 1 error', again: 'no', finds: [['borrow of moved value: `row`', 'E0382', 'src/table.rs:41']] })
  })

  it('is read from pytest under the head of the test itself, however many failed', () => {
    const long = 'test_that_the_price_of_every_lamp_is_the_one_that_the_shop_shows_to_whoever_looks_at_it'
    expect(why(`____ ERROR at setup of test_a[1-x y] ____\n\ntests/test_a.py:3: KeyError\n____ TestLamps.test_b ____\n\n    def test_b(self):\n_ _ _ _ _ _\ntests/test_a.py:9: AssertionError\n_ ${long} _\ntests/test_a.py:12: AssertionError\n____ test_b ____\ntests/test_b.py:21: AssertionError\n=== short test summary info ===\nFAILED tests/test_a.py::TestLamps::test_b - assert 1 == 2\nFAILED tests/test_a.py::${long} - assert 3 == 4\nFAILED tests/test_b.py::test_b - assert 5 == 6\nERROR tests/test_a.py::test_a[1-x y] - KeyError: 'dusk'`)).toMatchObject({ n: 4, finds: [['TestLamps > test_b', 'assert 1 == 2', 'tests/test_a.py:9'], [long, 'assert 3 == 4', 'tests/test_a.py:12'], ['test_b', 'assert 5 == 6', 'tests/test_b.py:21'], ['test_a[1-x y]', "KeyError: 'dusk'", 'tests/test_a.py:3']] })
    // test_1 is not test_10, and a thousand of them are read in a moment.
    const all = many(1000, (i) => i)
    const lines = linesOf([...all.flatMap((i) => [`____ test_${i} ____`, '', ...many(56, (at) => `    line ${at} of the test`), `tests/test_many.py:${i + 5}: AssertionError`, '']), '=== short test summary info ===', ...all.map((i) => `FAILED tests/test_many.py::test_${i} - assert ${i} == 0`)].join('\n'))
    const began = performance.now()
    const { title, n, finds } = whyOf(lines, { from: 0, to: lines.length })
    expect(performance.now() - began).toBeLessThan(1500)
    expect([title, n, finds.slice(0, 40).every(({ line }, i) => line === i + 5)]).toEqual(['1,000 tests failed', 1000, true])
  })

  it('is read from compilers and linters, which say the same again', () => {
    expect(why("src/a.ts(12,3): error TS2322: Type 'x' is not assignable\nsrc/b.ts:4:1 - error TS1005: ';' expected.")).toMatchObject({ kind: 'code', title: 'TypeScript found 2 errors', again: 'no', finds: [["Type 'x' is not assignable", 'TS2322', 'src/a.ts:12'], ["';' expected.", 'TS1005', 'src/b.ts:4']] })
    expect(why("/home/runner/work/shop/shop/src/pay.ts\n##[error]  14:9  error  'order' is never used  no-unused-vars\n\n✖ 1 problem (1 error, 0 warnings)")).toMatchObject({ kind: 'code', title: 'The linter found 1 problem', finds: [["'order' is never used", 'no-unused-vars', 'src/pay.ts:14']] })
    expect(why('src/main.c:7:12: error: expected ‘;’ before ‘}’ token\nmake: *** [all] Error 1')).toMatchObject({ kind: 'code', title: 'expected ‘;’ before ‘}’ token', finds: [['expected ‘;’ before ‘}’ token', '', 'src/main.c:7']] })
    expect(why('# example.com/shop\n./cart.go:12:3: undefined: total')).toMatchObject({ kind: 'code', title: 'undefined: total', finds: [['undefined: total', '', 'cart.go:12']] })
  })

  it('may lie outside the code, and then trying again may help', () => {
    expect(why('##[error]FetchError: request to https://x failed, reason: connect ETIMEDOUT 203.0.113.7:443')).toMatchObject({ kind: 'network', title: 'Something on the network did not answer', again: 'may' })
    expect(why('tar: write error: No space left on device')).toMatchObject({ kind: 'disk', title: 'The disk was full', again: 'may' })
    expect(why('FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory')).toMatchObject({ kind: 'memory', title: 'It ran out of memory' })
    expect(why("##[error]The action 'Run npm test' has timed out after 10 minutes.")).toMatchObject({ kind: 'time', title: 'It took longer than it may' })
    expect(why('/home/runner/work/_temp/x.sh: line 1: jqq: command not found')).toMatchObject({ kind: 'missing', title: 'The program jqq is not on the machine', again: 'no' })
    expect(why('##[error]Input required and not supplied: token')).toMatchObject({ kind: 'secret', title: 'It lacks a permission or a secret' })
    expect(why('npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree\nnpm error\nnpm error Found: vite@6.0.0')).toMatchObject({ kind: 'packages', title: 'npm: ERESOLVE unable to resolve dependency tree' })
    expect(why(' FAIL  src/api.test.ts > asks\nError: connect ECONNREFUSED 127.0.0.1:80')).toMatchObject({ kind: 'tests', again: 'may' })
  })

  it('is what GitHub marks as an error, or the last words, where no tool is known', () => {
    expect(why('Reading\nlamp-3 differs\n##[error]1 price differs')).toMatchObject({ kind: 'other', title: '1 price differs', shows: ['Reading', 'lamp-3 differs', '1 price differs'] })
    expect(why('ok one\n  FAIL the second thing\nok three\n1 failure(s)')).toMatchObject({ title: 'the second thing', n: 1 })
    expect(why('a\nb\nThe upload was denied by the server\nbye')).toMatchObject({ kind: 'other', title: 'The upload was denied by the server' })
    expect(why('nothing much')).toMatchObject({ title: 'It ended with exit code 1', n: 0, shows: ['nothing much'] })
  })

  // Before its log is read, the page says "Run npm run check failed". It must not say less once it is read.
  it('is told by what ran, where the step does not say why', () => {
    const failed = (name, script, step = 'Check', after = '') => {
      const own = { number: 4, name: step, state: stateOf({ status: 'completed', conclusion: 'failure' }) }
      const lines = linesOf(`##[group]Run ${script}\n${script}\nshell: bash\n##[endgroup]\nThree boats, two lamps\n${after}##[error]Process completed with exit code 1.`)
      const job = { ...placeOf(name), name, state: own.state, steps: [own] }
      return { job, why: reasonOf(job, { lines, parts: [{ step: own, from: 0, to: lines.length }] }) }
    }
    const title = ({ why: { title: said } }) => said
    expect(title(failed('check', 'npm run check'))).toBe('npm run check ended with exit code 1')
    expect(title(failed('check', 'npm ci\nnpm run check'))).toBe('Check ended with exit code 1') // either of them
    // Nor do npm, pnpm and yarn say why a script failed.
    for (const after of [
      'npm error Lifecycle script `check` failed with error:\nnpm error code 1\nnpm error path /home/runner/work/shop/shop/web\nnpm error workspace web@1.0.0\nnpm error command failed\nnpm error command sh -c node check.mjs\n',
      '\u2009ELIFECYCLE\u2009 Command failed with exit code 1.\n',
      'error Command failed with exit code 1.\ninfo Visit https://yarnpkg.com/en/docs/cli/run for documentation about this command.\n',
    ]) {
      const one = failed('check', 'npm run check', 'Check', after)
      expect(title(one)).toBe('npm run check ended with exit code 1')
      expect(one.why.to).toBe(5) // the lines that show end where the script's own words do
    }
    // The jobs of a matrix ran a command each, and that is still one thing that failed.
    const shard = (n) => failed(`unit (${n})`, `npm test -- --shard ${n}/3`, `Run npm test -- --shard ${n}/3`)
    const groups = together([shard(1), shard(2), shard(3), failed('lint', 'npm run lint', 'Run npm run lint')])
    expect(groups.map(({ jobs, title: said }) => [jobs.length, said])).toEqual([[3, 'Run npm test -- --shard … ended with exit code 1'], [1, 'npm run lint ended with exit code 1']])
  })
})

// ---- workflow files

describe('the file of a workflow', () => {
  it('is read as YAML', () => {
    const text = 'a: "b \\"c\\" \\u00e9" # remark\n\'on\':\n  push: { branches: [main, \'x/**\'], n: 1.5 }\n  schedule:\n  - cron: "0 3 * * *"\nenv: &own\n  C: a#b\n  D: x # y\none:\n  env: *own\n  needs: [two,\n    three]\n  steps:\n    - run: |\n        a: b\n          deep\n\n        last\n    - run: >-\n        one\n        two\n\n        three\n    - words that\n      go on\n    - - 1\n      - null\nempty:\n'
    expect(parseYaml(text)).toEqual({ a: 'b "c" é', on: { push: { branches: ['main', 'x/**'], n: 1.5 }, schedule: [{ cron: '0 3 * * *' }] }, env: { C: 'a#b', D: 'x' }, one: { env: { C: 'a#b', D: 'x' }, needs: ['two', 'three'], steps: [{ run: 'a: b\n  deep\n\nlast\n' }, { run: 'one two\nthree' }, 'words that go on', [1, null]] }, empty: null })
    expect(() => parseYaml('a:\n\tb: 1')).toThrow('line 2: a tab')
    expect(() => parseYaml('a: 1\n  b: 2')).toThrow('line 2: its indent fits nothing above it')
    expect(() => parseYaml('a: "x')).toThrow('a quote is not closed')
  })

  it('says when it runs, what it asks for and what waits for what', () => {
    const file = fileOf("name: Release\non:\n  push:\n    branches: [main]\n    tags: ['v*']\n    paths: [src/**]\n  pull_request:\n    types: [opened, ready_for_review]\n  schedule:\n    - cron: '30 1 * * 1-5'\n  workflow_dispatch:\n    inputs:\n      version: { description: Which one, required: true }\n      where: { type: choice, options: [stable, beta], default: beta }\n      dry: { type: boolean }\njobs:\n  build:\n    name: build (${{ matrix.os }})\n    strategy: { matrix: { os: [a, b], node: [20, 22], exclude: [{ os: a, node: 20 }] } }\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n  online:\n    needs: build\n    environment: { name: production }\n    timeout-minutes: 5\n")
    expect(file.on.map(({ title }) => title)).toEqual(['A push to main, or of the tag v*, when it changes src/**', 'A pull request (opened and ready for review)', 'Monday to Friday at 01:30 UTC', 'A start by hand'])
    expect(file.inputs).toEqual([{ id: 'version', title: 'Which one', type: 'string', options: [], value: '', needed: true }, { id: 'where', title: 'where', type: 'choice', options: ['stable', 'beta'], value: 'beta', needed: false }, { id: 'dry', title: 'dry', type: 'boolean', options: [], value: false, needed: false }])
    expect(file.jobs.map(({ id, size, needs, depth, gate, most }) => ({ id, size, needs, depth, gate, most }))).toEqual([{ id: 'build', size: 3, needs: [], depth: 0, gate: null, most: null }, { id: 'online', size: 1, needs: ['build'], depth: 1, gate: 'production', most: 5 }])
    expect(jobIn(file.jobs, 'build (a)').id).toBe('build')
    expect(jobIn(file.jobs, 'other')).toBeNull()
    expect(fileOf('on: push').inputs).toBeNull()
    expect(fileOf('on: [push, workflow_dispatch]').inputs).toEqual([])
    expect(fileOf('a: [1')).toMatchObject({ problem: 'line 1: a bracket is not closed', jobs: [] })
    const text = 'on: push\njobs:\n  lint:\n    steps:\n\n      - run: a\n\n  "unit":\n    steps: []\nenv: {}\n'
    expect([linesOfJob(text, 'lint'), linesOfJob(text, 'unit'), linesOfJob(text, 'on')]).toEqual([[3, 6], [8, 9], null])
  })

  it('says the clock in words, and when it is next', () => {
    expect(['0 3 * * *', '*/15 * * * *', '5 * * * *', '0 */6 * * *', '0 0 1 * *', '0 6,18 * * 0,6', '0 0 1 1,7 *', '0 4 1 * 1', '0 8-17 * * *', 'x'].map((line) => cronWords(line))).toEqual(['Every day at 03:00 UTC', 'Every 15 minutes', 'Every hour, 5 min past', 'Every 6 hours', 'On day 1 of the month at 00:00 UTC', 'Every Saturday and Sunday at 06:00 and 18:00 UTC', 'On day 1 of January and July at 00:00 UTC', 'On day 1 of the month, or every Monday, at 04:00 UTC', 'By the clock: 0 8-17 * * *', 'By the clock: x'])
    const next = (line) => cronNext(line, NOW) && new Date(cronNext(line, NOW)).toISOString()
    expect(['0 3 * * *', '30 1 * * MON', '0 0 31 2 *'].map(next)).toEqual(['2026-12-23T03:00:00.000Z', '2026-12-28T01:30:00.000Z', null])
  })

  it('goes by the clocks of the place that the file names, summer time too', () => {
    const [clock] = fileOf("on:\n  schedule:\n    - cron: '30 5 * * 1-5'\n      timezone: America/New_York\njobs: {}\n").on
    expect(clock).toMatchObject({ title: 'Monday to Friday at 05:30 America/New_York', zone: 'America/New_York' })
    const next = (line, zone, now = NOW) => new Date(cronNext(line, now, zone)).toISOString()
    expect(next(clock.cron, clock.zone)).toBe('2026-12-23T10:30:00.000Z')
    expect(next('0 3 * * *', 'Asia/Kolkata')).toBe('2026-12-22T21:30:00.000Z')
    expect(next('0 22 * * 5', 'America/New_York')).toBe('2026-12-26T03:00:00.000Z') // Friday there, Saturday in UTC
    expect(next('0 12 1 7 *', 'Europe/Rome')).toBe('2027-07-01T10:00:00.000Z')
    // In the night the clocks go forward there is no 2:30: GitHub begins at 3:00 then.
    expect(next('30 2 * * *', 'America/New_York', Date.parse('2027-03-14T06:10:00Z'))).toBe('2027-03-14T07:00:00.000Z')
    expect(next('30 1 * * *', 'America/New_York', Date.parse('2027-11-07T05:10:00Z'))).toBe('2027-11-07T05:30:00.000Z')
    expect(cronNext('0 3 * * *', NOW, 'Mars/Olympus')).toBeUndefined()
  })

  it('is read though the clock was not written yet, and says so', () => {
    const file = fileOf('on:\n  schedule:\n    -\njobs:\n  a:\n    runs-on: x\n    steps:\n      - run: a\n')
    expect(file.on).toMatchObject([{ event: 'schedule', title: 'By the clock, but it does not say when' }])
    expect(file.faults).toEqual([{ line: null, says: 'schedule does not say when: cron is missing' }])
  })
})

// ---- runs

let nextId = 1000
const run = (more) => runOf({ id: nextId--, name: 'Tests', flow: 1, path: '.github/workflows/tests.yml', title: 'A change', n: 1, event: 'push', status: 'completed', conclusion: 'success', branch: 'main', sha: 'a'.repeat(40), made: '2026-12-22T10:00:00Z', to: '2026-12-22T10:05:00Z', attempt: 1, by: 'mira', pulls: [], fork: false, said: 'A change', url: '#', ...more })
const sha = (c) => c.repeat(40)

describe('runs, jobs and steps', () => {
  it('have a state with a lamp and a word', () => {
    expect([['in_progress', null], ['queued', null], ['waiting', null], ['completed', 'success'], ['completed', 'timed_out'], ['completed', 'skipped'], ['completed', 'action_required'], ['new_word', null], ['completed', 'new_word']].map(([status, conclusion]) => Object.values(stateOf({ status, conclusion })).join(' '))).toEqual(['amber running true false', 'hollow-amber waiting for a machine true false', 'hollow-amber waiting for approval true false', 'green passed false false', 'red ran out of time false true', 'off left out false false', 'hollow-amber waiting to be let in false false', 'hollow-amber waiting its turn true false', 'off ended false false'])
    expect(worst(['success', 'failure', 'skipped'].map((conclusion) => stateOf({ conclusion }))).word).toBe('failed')
    expect([placeOf('unit (macos, 22)'), placeOf('deploy / build'), placeOf('lint')]).toEqual([{ group: 'unit', leaf: 'macos, 22' }, { group: 'deploy', leaf: 'build' }, { group: 'lint', leaf: '' }])
  })

  it('know the branch that would have to be checked out to mend them, where there is one', () => {
    const heads = new Heads({ list: [{ name: 'feat', sha: sha('b') }], whole: true })
    expect([{ branch: 'feat' }, { branch: 'feat', fork: true }, { branch: 'v1.0' }, { branch: `gh-readonly-queue/main/pr-7-${sha('d')}` }, { branch: '' }].map((one) => workOn(run(one), { heads }))).toEqual([{ branch: 'feat', commit: sha('b') }, {}, {}, {}, {}])
    expect(workOn(run({ branch: 'feat' }), { heads, newest: run({ sha: sha('c') }) })).toEqual({ branch: 'feat', commit: sha('c') }) // not that of the run, which may be an old one
    expect(workOn(run({ branch: 'feat/new' }))).toEqual({ branch: 'feat/new', commit: undefined })
  })

  it('know the job that was not run again, and the step it broke at', () => {
    const again = run({ attempt: 2, made: '2026-12-22T10:00:00Z', from: '2026-12-22T11:00:00Z' })
    const raw = { id: 5, name: 'unit', status: 'completed', conclusion: 'failure', from: '2026-12-22T10:00:10Z', to: '2026-12-22T10:01:00Z', steps: [{ name: 'a', number: 1, status: 'completed', conclusion: 'success' }, { name: 'b', number: 2, status: 'completed', conclusion: 'failure' }] }
    expect(jobOf(raw, again)).toMatchObject({ id: '5', kept: true })
    expect(brokeAt(jobOf(raw, again)).name).toBe('b')
    expect(jobOf({ ...raw, from: '2026-12-22T11:00:05Z' }, again).kept).toBe(false)
  })

  it('stand under their branches, a fork apart, and the main one by the newest of each workflow', () => {
    const runs = [run({ made: '2026-12-22T11:00:00Z', branch: 'feat', sha: sha('b'), conclusion: 'failure' }), run({ made: '2026-12-22T10:30:00Z', name: 'Prices', flow: 2, conclusion: 'failure' }), run({ made: '2026-12-22T10:00:00Z' }), run({ made: '2026-12-22T09:00:00Z', branch: 'feat', sha: sha('c'), name: 'Lint', flow: 3, conclusion: 'failure' }), run({ made: '2026-12-22T08:00:00Z', fork: true, by: 'eve', conclusion: 'action_required' }), run({ made: '2026-12-22T07:00:00Z', branch: 'v1.0' })]
    const heads = [{ name: 'main', at: 0 }, { name: 'feat', at: 0 }, { name: 'quiet', at: Date.parse('2026-12-20T10:00:00Z') }]
    const all = branchesOf(runs, new Heads({ list: heads, whole: true }), { main: 'main', here: 'feat' })
    expect(all.map((one) => [one.name, one.state?.word ?? null, one.last.length, groupOf(one)])).toEqual([['feat', 'failed', 1, 'first'], ['main', 'failed', 2, 'first'], ['eve:main', 'waiting to be let in', 1, 'waits'], ['v1.0', 'passed', 1, 'gone'], ['quiet', null, 0, 'none']])
    expect(standing([], false)).toMatchObject({ state: null, last: [] })
    expect(commitsOf(runs.filter(({ branch }) => branch === 'feat')).map(({ sha: one, runs: own, state }) => [one[0], own.length, state.word])).toEqual([['b', 1, 'failed'], ['c', 1, 'failed']])
    // The clock runs a workflow on a commit, but makes none.
    expect(commitsOf([run({ event: 'schedule', by: 'mira' }), run({ by: 'okan' })])[0].by).toBe('okan')
    expect(commitsOf([run({ event: 'schedule', by: 'mira' })])[0].by).toBe('')
  })

  it('say since when it fails, and whether the same code passed', () => {
    const at = (hour) => `2026-12-22T${String(hour).padStart(2, '0')}:00:00Z`
    const red = run({ made: at(11), sha: sha('d'), conclusion: 'failure', n: 5 })
    const runs = [run({ made: at(12), sha: sha('e'), n: 6 }), red, run({ made: at(10), sha: sha('c'), conclusion: 'cancelled', n: 4 }), run({ made: at(9), sha: sha('c'), conclusion: 'failure', n: 3 }), run({ made: at(8), sha: sha('d'), n: 2 }), run({ made: at(7), sha: sha('a'), conclusion: 'failure', n: 1 })]
    const since = sinceOf(red, runs, 'main')
    expect([since.same?.n, since.green?.n, since.first?.n, since.n, since.later?.n, since.base]).toEqual([2, 2, 3, 2, 6, null])
    const onBranch = run({ made: at(11), branch: 'feat', sha: sha('f'), conclusion: 'failure' })
    expect(sinceOf(onBranch, runs, 'main')).toMatchObject({ green: null, first: null, n: 1, same: null, base: { n: 6 } })
    expect(rateOf(runs)).toEqual({ all: 5, good: 2, again: 0 })
    expect(usual(runs)).toBe(Date.parse('2026-12-22T10:05:00Z') - Date.parse(at(8)))
  })

  it('are as far as their usual time says, and never quite done before they are', () => {
    const live = { from: NOW - 5 * MIN, state: { lamp: 'amber' } }
    expect(share(live, 10 * MIN, NOW)).toBeCloseTo(0.5)
    expect(share(live, 5 * MIN, NOW)).toBeGreaterThan(0.9)
    expect(share(live, MIN, NOW)).toBeLessThan(1)
    expect(share(live, null, NOW)).toBeNull()
    expect(share({ ...live, state: { lamp: 'green' } }, 10 * MIN, NOW)).toBeNull()
  })
})

// ---- a failure in words

describe('a failure, for those it is handed to', () => {
  const failed = run({ name: 'Tests', n: 296, branch: 'feat/search', sha: sha('8'), conclusion: 'failure', said: 'Search as the person types' })
  const step_ = { number: 5, name: 'Run npm test' }
  const jobs = ['ubuntu', 'macos'].map((os, i) => ({ id: `${i + 1}`, name: `unit (${os})`, state: { word: 'failed' }, steps: [{ ...step_, state: { bad: true } }] }))
  const lines = linesOf(['', ' FAIL  a.test.ts > one', 'TypeError: x', '', 'between', ' FAIL  b.test.ts > two', '```', 'the end', ''].join('\n'))
  const why_ = { title: '2 tests failed: one, two', step: step_, command: 'npm test', from: 0, to: 9, finds: [{ at: 1, to: 4, path: 'src/a.ts', line: 7 }, { at: 5, to: 8, path: 'src/b.ts', line: null }] }

  it('shows the lines of each find, and never one of them twice', () => {
    expect(evidence(lines, why_)).toBe(' FAIL  a.test.ts > one\nTypeError: x\n\n…\n FAIL  b.test.ts > two\n```\nthe end')
    expect(evidence(lines, { ...why_, finds: [] })).toBe(' FAIL  a.test.ts > one\nTypeError: x\n\nbetween\n FAIL  b.test.ts > two\n```\nthe end')
    expect(evidence(lines, { ...why_, finds: [why_.finds[0], { at: 2, to: 5 }] }).match(/TypeError/g)).toHaveLength(1)
    expect(evidence(lines, why_, 2)).toBe(' FAIL  a.test.ts > one\nTypeError: x')
  })

  it('is a question to the Mechanic, with the numbers its tools take', () => {
    const question = questionOf(failed, jobs, why_, lines)
    expect(question).toMatch(new RegExp(`^The jobs "unit \\(ubuntu\\)" and "unit \\(macos\\)" of Tests #296 failed on feat/search, in the step "Run npm test": 2 tests failed: one, two\\. Why, and what would mend it\\? \\(run ${failed.id}, job 1\\)\\n\\n`))
    expect(question.match(/```/g)).toHaveLength(2) // the block of the log does not end at the one that the log wrote
    expect(questionOf(failed, jobs.slice(1), null, null)).toBe(`The job "unit (macos)" of Tests #296 failed on feat/search. Why, and what would mend it? (run ${failed.id}, job 2)`)
    expect(aboutLines(failed, jobs[0], { from: 3, to: 5 }, lines)).toMatch(/^About lines 4 to 6 in the log of "unit \(ubuntu\)", Tests #296 on feat\/search \(run \d+, job 1\):\n\n```\n\nbetween\n FAIL {2}b\.test\.ts > two\n```\n\n$/)
  })

  it('says of picked lines how many are missing where not all of them fit', () => {
    const text = aboutLines(failed, jobs[0], { from: 3, to: 2002 }, linesOf(many(2100, (i) => `line ${i + 1}`).join('\n')))
    const [, n, from] = /These are the first ([\d,]+) of them: the rest begins at line ([\d,]+)\./.exec(text).map((one) => Number(one.replaceAll(',', '')))
    expect(text).toContain(`\nline ${from - 1}\n\`\`\``)
    expect([from - n, text.length < 7000, text.match(/```/g).length]).toEqual([4, true, 2])
    expect(aboutLines(failed, jobs[0], { from: 0, to: 0 }, linesOf('x'.repeat(9000)))).toMatch(/\n\nOf a long line only the first 6,000 letters are here\.\n\n$/)
  })

  it('fits where it goes, and leaves out lines of the log before anything else', () => {
    const wide = linesOf(many(80, (i) => `line ${i} ${'x'.repeat(380)}`).join('\n'))
    const all = { ...why_, finds: [{ at: 0, to: 80, path: 'src/a.ts', line: 7 }], from: 0, to: 80 }
    const goal = goalOf(failed, jobs, all, wide, { cause: { cause: 'The list is not there yet.', goal: 'Wait for it.' }, url: 'https://x/1' })
    expect(goal.length).toBeLessThanOrEqual(10_000)
    for (const part of ['line 0 ', 'What was found out: The list is not there yet.', 'Places it names: src/a.ts:7', 'which should pass in the end:']) expect(goal).toContain(part)
    expect([goal.endsWith('The run: https://x/1'), goal.match(/```/g).length]).toEqual([true, 4])
    const question = questionOf(failed, jobs, all, wide)
    expect([question.length <= 7800, question.includes('line 0 '), question.endsWith('\n```')]).toEqual([true, true, true])
    // A file with a mistake in every job.
    const faults = many(400, (i) => ({ line: i + 1, says: `the job number-${i} does not say on which machine it runs: runs-on is missing` }))
    const [mend, ask] = [goalOfFile(failed, faults), questionOfFile(failed, faults)]
    expect([mend.length < 10_000, ask.length < 7800, mend.endsWith(`The run: ${failed.url}`)]).toEqual([true, true, true])
    for (const text of [mend, ask]) expect(text).toMatch(/- line 1: the job number-0 .*\n[^]*\n- and 3\d\d more/)
  })

  it('is the goal of a run that mends it, with what is known of it', () => {
    const goal = goalOf(failed, jobs.slice(0, 1), why_, lines, { cause: { cause: 'The list is not there yet.', goal: 'Wait for it.' }, since: { n: 1, commits: [{ sha: sha('9'), title: 'Rank them' }] }, url: 'https://x/1' })
    expect(goal.split('\n\n').filter((part) => !part.includes('```'))).toEqual(['Mend the job "unit (ubuntu)" of the workflow Tests.', 'It failed on the branch feat/search, at the commit 8888888 (Search as the person types), in the step "Run npm test":', '…\n FAIL  b.test.ts > two\n\'\'\'\nthe end\n```'.slice(0, 0) || 'What was found out: The list is not there yet.', 'Wait for it.', 'Places it names: src/a.ts:7, src/b.ts', 'It last passed before this commit:\n- 9999999 Rank them', 'The step runs this, which should pass in the end:', 'The run: https://x/1'])
  })

  it('leaves the letters behind that nobody sees', () => {
    const odd = { ...failed, title: 'Search as the person types\u200b\u202e', said: '' }
    const secret = linesOf(many(3, (i) => `line ${i}\u2066\u{e0041}`).join('\n'))
    const all = { ...why_, finds: [], from: 0, to: 3, says: '' }
    const texts = [goalOf(odd, jobs, all, secret), questionOf(odd, jobs, all, secret), carried(odd, [{ jobs, title: null, why: all, log: { lines: secret } }]), aboutLines(odd, jobs[0], { from: 0, to: 2 }, secret), goalOfFile(odd, []), questionOfFile(odd, [{ line: 1, says: 'a\u200bb' }])]
    for (const text of texts) expect(text).not.toMatch(/[\u200b\u202e\u2066]|\u{e0041}/u)
    for (const text of texts.slice(0, 4)) expect(text).toContain('line 2\n')
  })

  it('goes with a message, as much of it as there is room for', () => {
    const long = linesOf(Array.from({ length: 80 }, (_, i) => `line ${i} ${'x'.repeat(80)}`).join('\n'))
    const groups = [{ jobs, title: 'It broke', why: { ...why_, finds: [], from: 0, to: 80 }, log: { lines: long } }, { jobs: jobs.slice(1), title: null, why: null, log: null }]
    const all = carried(failed, groups)
    expect(all).toMatch(/^The check Tests #296 failed on feat\/search, at the commit 8888888 \(Search as the person types\): #\n\nThe jobs "unit \(ubuntu\)" and "unit \(macos\)" failed in the step "Run npm test": It broke\n\n```\nline 0 /)
    expect(all.endsWith('The job "unit (macos)" failed')).toBe(true)
    expect(carried(failed, groups, 2000).length).toBeLessThanOrEqual(2000)
    expect(carried(failed, groups, 2000)).toContain('line 5')
    expect(carried(failed, groups, 300)).not.toContain('line 0')
  })

  it('counts once for all the jobs that failed of the same', () => {
    const job = (name, n = 5) => ({ job: { ...placeOf(name), name, state: { word: 'failed' } }, why: { title: `It broke (${name.slice(6, -1)})`, step: { number: n, name: `Run ${n}` } } })
    const groups = together([job('unit (a)'), job('unit (b)'), job('unit (c)', 6), { job: { name: 'lint', group: 'lint', leaf: '', state: { word: 'failed' } }, why: { none: true, step: null } }, { job: { name: 'size', group: 'size', leaf: '', state: { word: 'failed' } }, why: null }])
    expect(groups.map(({ jobs: own, title }) => [own.map(({ name }) => name), title])).toEqual([[['unit (a)', 'unit (b)'], 'It broke'], [['unit (c)'], 'It broke'], [['lint'], null], [['size'], null]])
    expect(inShort({ name: 'lint', state: { word: 'failed' }, steps: [] }, null)).toBe('lint failed')
    expect(inShort({ name: 'lint', state: { word: 'failed' }, steps: [] }, { title: 'It broke' })).toBe('It broke')
  })

  it('names the step of several jobs as far as it is the same for all', () => {
    const at = (...names) => names.map((name) => ({ state: { word: 'failed' }, steps: [{ name: 'Set up job', state: {} }, { name, state: { bad: true } }] }))
    const step = (jobs) => stepIn(jobs, { step: jobs[0].steps[1] })
    expect(step(at('Run npm test'))).toBe('Run npm test')
    expect(step(at('Run npm test', 'Run npm test'))).toBe('Run npm test')
    expect(step(at('Run npx playwright test --project firefox', 'Run npx playwright test --project webkit'))).toBe('Run npx playwright test --project …')
    expect(step(at('Run npm test', 'Run npm test -- slow'))).toBe('Run npm test …')
    expect(step(at('Run make', 'Run ninja'))).toBe('Run make')
    expect(stepIn(at('Run make'), null)).toBe('')
  })
})

// ---- all of it, from the invented repository

const deskOf = async (options) => {
  const fake = shopBridge('ci', options)
  const desk = new Desk(fake.bridge)
  await desk.begin(fake.project)
  return { ...fake, desk, fake }
}
// later has time pass in the invented repository.
const later = (world, ms) => (world.now = (text = true) => (text ? new Date(NOW + ms).toISOString().replace(/\.\d+Z$/, 'Z') : NOW + ms))
const read = async (ask) => {
  ask()
  await vi.waitFor(() => expect(ask().busy).toBe(false))
  return ask()
}

describe('the desk', () => {
  it('says why a job never began: what GitHub noted on it, where nobody refused it', async () => {
    const { desk, fake } = await deskOf()
    const { act } = fake.bridge
    const does = act.getMockImplementation()
    const noted = 'The job was not started because recent account payments have failed.'
    act.mockImplementation(async (id, ...more) => (id === 'notes' ? { stdout: JSON.stringify([{ path: '.github', start_line: 1, annotation_level: 'warning', message: 'Old.' }, { path: '.github', start_line: 1, annotation_level: 'failure', message: noted }]), stderr: '', code: 0 } : does(id, ...more)))
    const job = { id: '7', run: '9010', name: 'build', from: null, steps: [], state: { word: 'failed', bad: true } }
    expect((await read(() => desk.why(job))).value).toEqual({ unbegun: true, title: 'build never began', says: noted, finds: [] })
    expect(desk.why(job).log).toBeNull()
    expect(questionOf(desk.run(9010), [job], desk.why(job).value)).toContain(`build never began. Why, and what would mend it? (run 9010, job 7)\n\n\`\`\`\n${noted}\n\`\`\``)
  })

  it('lets go of runs that somebody deleted, but not of those further back or just begun', async () => {
    const { desk, world } = await deskOf()
    const old = { ...desk.run(9010), id: '1', made: 0 }
    const fresh = { ...desk.run(9010), id: '2', made: Date.now() - 1000 }
    desk.learn([old, fresh])
    desk.total = 500
    world.run('gh', ['run', 'delete', '9008'])
    expect(desk.run(9008)).toBeTruthy()
    const list = desk.runs.filter(({ id }) => !['1', '2', '9008'].includes(id))
    desk.weed(list, 500)
    expect([desk.run(9008), desk.run(1), desk.run(2)].map(Boolean)).toEqual([false, true, true])
    desk.weed(list, list.length)
    expect([desk.run(1), desk.run(2), desk.run(9010)].map(Boolean)).toEqual([false, true, true])
    await desk.look()
    expect(desk.run(9010)).toBeTruthy()
  })

  it('reads the repository, its branches, its workflows and its newest runs in five commands', async () => {
    const { desk, ran } = await deskOf()
    expect(desk.trouble).toBeNull()
    expect(desk.repo).toMatchObject({ slug: 'lantern/shop', base: 'main', writes: true, host: 'github.com' })
    expect(desk.me).toBe('mira')
    expect(ran.length).toBeLessThanOrEqual(5)
    expect(desk.flows.map(({ name, on }) => [name, on])).toEqual([['Browser', true], ['Old checkout', false], ['Prices', true], ['Release', true], ['Tests', true]])
    expect(desk.branch('main')).toMatchObject({ main: true, state: { word: 'failed' } })
    expect(desk.branch('main').bad.map(({ name }) => name)).toEqual(['Prices'])
    expect(desk.branch('feat/search')).toMatchObject({ state: { word: 'failed' } })
    expect(desk.runs.length).toBeGreaterThan(50)
  })

  it('finds why a job failed, when it last passed and what came since', async () => {
    const { desk } = await deskOf()
    const failed = desk.branch('feat/search').last[0]
    const jobs = (await read(() => desk.jobs(failed))).value
    const bad = jobs.filter(({ state }) => state.bad)
    expect(bad.map(({ name }) => name)).toEqual(['unit (ubuntu)', 'unit (macos)'])
    const why_ = await read(() => desk.why(bad[0]))
    expect(why_.value).toMatchObject({ kind: 'tests', title: 'A test failed: the arrow keys move over what was found', command: 'npm test', step: { name: 'Run npm test' }, finds: [{ path: 'src/search/box.ts', line: 24 }] })
    const { green } = sinceOf(failed, desk.runs, 'main')
    const between = (await read(() => desk.between(green.sha, failed.sha))).value
    expect(between.commits.length).toBeGreaterThan(0)
    expect(between.commits[0].sha).toBe(failed.sha)
  })

  it('finds it with a gh from before 2.97 too, which prints a log with colours without being told to', async () => {
    const { desk } = await deskOf({ mode: 'old' })
    const [bad] = (await read(() => desk.jobs(desk.branch('feat/search').last[0]))).value.filter(({ state }) => state.bad)
    expect((await read(() => desk.why(bad))).value).toMatchObject({ title: 'A test failed: the arrow keys move over what was found' })
    expect(desk.log(bad).value.lines.some(({ raw }) => raw.includes('\u001b[31m'))).toBe(true)
  })

  it('reads a run again once it has gone on, and keeps what was read until then', async () => {
    const { desk, fake } = await deskOf()
    const live = desk.runs.find(({ state }) => state.word === 'running')
    desk.open({ kind: 'run', id: live.id })
    const before = (await read(() => desk.jobs(live))).value
    expect(before.some(({ state }) => state.live)).toBe(true)
    later(fake.world, 30 * MIN)
    desk.watch()
    await vi.waitFor(() => expect(desk.run(live.id).state.live).toBe(false))
    expect(desk.jobs(desk.run(live.id)).value).not.toBeNull()
    await vi.waitFor(() => expect(desk.jobs(desk.run(live.id)).value.some(({ state }) => state.live)).toBe(false))
  })

  it('finds a job that was not run again in the attempt it ran in, and the jobs that come and go', async () => {
    const { desk, world } = await deskOf()
    world.run('gh', ['run', 'rerun', '9010', '--failed'])
    later(world, 30 * MIN)
    await desk.refresh()
    const again = desk.run('9010')
    expect(again).toMatchObject({ attempt: 2, state: { word: 'passed' } })
    const jobs = (await read(() => desk.jobs(again))).value
    expect(jobs.map(({ name, kept }) => [name, kept])).toEqual([['lint', true], ['unit (ubuntu)', false], ['unit (macos)', false], ['build', true]])
    const first = (await read(() => desk.first(again, jobs[0]))).value
    expect(first).toMatchObject({ id: '90100', name: 'lint', kept: false })
    expect(jobs[0].id).not.toBe('90100')
    const flaky = (await read(() => desk.flaky('105'))).value
    expect(flaky.map(({ name, runs }) => [name, runs.length > 1])).toEqual([['browser (firefox)', true]])
  })

  it('reads again what GitHub refused to change: it is not as the page shows it any more', async () => {
    const { desk, world, fake } = await deskOf()
    later(world, 30 * MIN)
    expect(desk.run(9012).state.word).toBe('running')
    expect(await desk.act('cancel', { run: '9012' })).toBeNull()
    expect(fake.bridge.ui.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'It did not work', description: expect.stringContaining('completed') }))
    await vi.waitFor(() => expect(desk.run(9012).state.word).toBe('passed'))
  })

  it('says nothing of a call that ended because its page was left, as when a run is started from it', async () => {
    const { desk, fake } = await deskOf()
    desk.fail(Object.assign(new Error('the call was cancelled'), { kind: 'cancelled' }))
    expect(fake.bridge.ui.toast).not.toHaveBeenCalled()
    desk.fail(new Error('no'))
    expect(fake.bridge.ui.toast).toHaveBeenCalledTimes(1)
  })

  it('goes back by the way somebody came, over the overview, and not to a run that was deleted', async () => {
    const { desk } = await deskOf()
    const [a, b] = ['9010', '9011'].map((id) => ({ kind: 'run', id }))
    const back = () => {
      desk.back()
      return desk.shown?.id ?? null
    }
    for (const one of [a, null, b]) desk.open(one)
    expect([back(), back(), back(), back()]).toEqual([null, '9010', null, null])
    for (const one of [a, null, b]) desk.open(one)
    desk.lose(desk.run(9010))
    expect([desk.shown.id, back()]).toEqual(['9011', null])
    expect(desk.trail).toEqual([])
    for (const one of [b, { kind: 'branch', name: 'main' }, b]) desk.open(one)
    desk.lose(desk.run(9011))
    expect(desk.shown).toMatchObject({ kind: 'branch', name: 'main' })
    expect(back()).toBeNull()
  })

  it('reads a workflow’s file on a branch again on Refresh, and hands out the same one while it says the same', async () => {
    const { desk, world, ran } = await deskOf()
    const files = () => ran.filter((line) => line.includes('/contents/')).length
    const file = (ref = 'main') => desk.file('.github/workflows/release.yml', ref)
    const { sha: commit } = desk.run(9013)
    const [first, there] = [(await read(file)).value, (await read(() => file(commit))).value]
    expect(files()).toBe(2)
    await desk.refresh()
    expect((await read(file)).value).toBe(first)
    expect((await read(() => file(commit))).value).toBe(there)
    expect(files()).toBe(3) // at a commit it stays as it was
    world.data.flows = { ...world.data.flows, release: 'on: push\njobs: {}\n' }
    world.data.environments = ['production']
    expect((await read(desk.environments)).value).toEqual(['production'])
    world.data.environments = ['production', 'staging']
    await desk.refresh()
    expect((await read(file)).value.inputs).toBeNull()
    expect((await read(desk.environments)).value).toEqual(['production', 'staging'])
  })

  it('has the bell follow a run beside those that another page of it follows', async () => {
    const { bridge, project } = shopBridge('ci')
    const [one, other] = [new Desk(bridge), new Desk(bridge)]
    await Promise.all([one.begin(project), other.begin(project)])
    const kept = async () => Object.keys((await bridge.store.get({ key: 'followed', scope: 'project' })).value)
    await one.follow(one.run(9012))
    await other.follow(other.run(9013))
    expect(await kept()).toEqual(['9012', '9013'])
    await one.follow(one.run(9012)) // and lets go of it
    expect(await kept()).toEqual(['9013'])
    // In the same moment, and the one shows what the other has too.
    await Promise.all([one.follow(one.run(9012)), other.follow(other.run(9011))])
    expect([await kept(), Object.keys({ ...one.followed, ...other.followed }).sort()]).toEqual([['9011', '9012', '9013'], ['9011', '9012', '9013']])
  })

  it('reads the branches again only when they may have changed', async () => {
    const { desk, ran, world } = await deskOf()
    const heads = () => ran.filter((line) => line.includes('graphql')).length
    expect(heads()).toBe(1)
    ran.length = 0
    vi.setSystemTime(NOW + 30_000)
    await desk.look()
    expect(ran.filter((line) => line.startsWith('gh '))).toHaveLength(1) // the newest runs, and nothing else
    const [sample] = world.data.runs
    world.data.runs.unshift({ ...sample, id: 9999, branch: 'feat/new', at: new Date(NOW + 20_000).toISOString() })
    await desk.look()
    expect(heads()).toBe(1)
    await desk.refresh()
    expect(heads()).toBeGreaterThan(1)
    vi.setSystemTime(NOW)
  })

  it('says what stands in the way', async () => {
    const kinds = {}
    for (const mode of ['signed-out', 'no-repo', 'no-git', 'offline', 'limit']) kinds[mode] = (await deskOf({ mode })).desk.trouble?.kind
    expect(kinds).toEqual({ 'signed-out': 'signed-out', 'no-repo': 'no-repo', 'no-git': 'no-git', offline: 'offline', limit: 'limit' })
    expect((await deskOf({ project: null })).desk.trouble.kind).toBe('unpicked')
    expect((await deskOf({ project: { id: 'x', name: 'x', root: '/gone', missing: true } })).desk.trouble.kind).toBe('folder')
  })

  it('shows at once what it had last time', async () => {
    const { bridge, project } = await deskOf()
    const again = new Desk({ ...bridge, act: () => new Promise(() => {}) })
    again.begin(project)
    await vi.waitFor(() => expect(again.repo?.slug).toBe('lantern/shop'))
    expect(again.branch('feat/search').state.word).toBe('failed')
    expect(again.busy).toBe(true)
  })

  it('keeps what an AI found out about a job, for sixty of them', async () => {
    const { bridge } = shopBridge('ci')
    for (let i = 0; i < 62; i++) await addCause(bridge.store, String(i), { cause: 'x', at: i })
    expect(Object.keys(await causesOf(bridge.store))).toHaveLength(60)
    await dropCause(bridge.store, '61')
    expect((await causesOf(bridge.store))['61']).toBeUndefined()
    // Two AIs and the person in the same moment.
    await Promise.all([addCause(bridge.store, 'a', { cause: 'x', at: 90 }), addCause(bridge.store, 'b', { cause: 'y', at: 91 }), dropCause(bridge.store, '60')])
    const all = await causesOf(bridge.store)
    expect([all.a?.cause, all.b?.cause, all['60']]).toEqual(['x', 'y', undefined])
  })
})
