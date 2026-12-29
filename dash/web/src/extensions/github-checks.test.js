// The GitHub extension on checks that failed: what they wrote, read from the log of their own job at any size, and a page
// that stays short when hundreds of them ran. The page itself is tested in github-page.test.js.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { gistOf, readFailed, toldIn } from '../../../internal/extensions/builtin/github/hub/failed.js'
import { Gh } from '../../../internal/extensions/builtin/github/hub/gh.js'
import { add, ago, around, bad, good, many, own, step } from './ci-runs.js'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, drawn, emit, forge, press, quiet, stage, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

const EXIT = 'Error: Process completed with exit code 1.'
const LINT = around(['Set the machine up', 3, ['##[group]Run ./setup', '##[endgroup]', '##[error]nothing to worry about'], {}], ['Run eslint .', 9, ['##[group]Run eslint .', 'eslint .', '##[endgroup]', '', '/home/runner/work/shop/shop/src/pay.ts', "##[error]  14:9  error  'order' is never used", '', '##[error]Process completed with exit code 1.'], { out: 'failure' }])
const REPO = { host: 'github.com', slug: 'lantern/shop' }

describe('where a log says what went wrong', () => {
  const told = (...lines) => toldIn([...lines, EXIT], 40)

  it('is found past what went well', () => {
    const vitest = [' ❯ src/box.test.ts (6 tests | 1 failed) 188ms', '   × the arrow keys move over what was found 31ms']
    expect(told('> vitest run', ' ✓ src/pay.test.ts (9 tests) 41ms', ' ✓ a payment that failed keeps the cart 3ms', ...vitest)).toEqual([...vitest, EXIT])
    const go = ['--- FAIL: TestPay (0.00s)', '    pay_test.go:14: got 2, want 3']
    expect(told('ok  \tshop/cart\t0.012s', '=== RUN   TestPay', ...go)).toEqual([...go, EXIT])
    const cargo = ['error[E0382]: borrow of moved value: `row`', '  --> src/table.rs:41:22']
    expect(told('test result: ok. 12 passed; 0 failed; 0 ignored', '   Compiling prices v0.1.0', ...cargo)).toEqual([...cargo, EXIT])
  })

  it('is found far up, where a program begins to say it', () => {
    const passed = many(3000, (i) => ` ✓ src/part-${i}.test.ts (2 tests) 4ms`)
    const failed = [' FAIL  src/pay.test.ts > pays with a card', 'AssertionError: expected 1 to be 2', ...many(200, (i) => `   at line ${i}`)]
    expect(told(...passed, '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯', '', ...failed).slice(0, 2)).toEqual(failed.slice(0, 2))
    expect(told(...passed, '=================== FAILURES ===================', '____________ test_pay ____________', ...many(200, String))[0]).toBe('____________ test_pay ____________')
    expect(told(...passed, '  1) [chromium] › pay.spec.ts:9:3 › pays with a card', ...many(200, String))[0]).toMatch(/^ {2}1\) \[chromium\]/)
  })

  it('has the file above it where that stands on a line of its own', () => {
    const eslint = ['/home/runner/work/shop/shop/src/pay.ts', "Error:   14:9  error  'order' is never used  no-unused-vars"]
    expect(told('> eslint .', '', ...eslint)).toEqual([...eslint, EXIT])
  })

  it('is its end where nothing in it says so, and a line has an end too', () => {
    expect(toldIn(['one', 'two', 'three', EXIT], 2)).toEqual(['three', EXIT])
    expect(toldIn([], 2)).toEqual([])
    expect(toldIn([`error: ${'x'.repeat(400_000)}`], 2)[0]).toMatch(/^error: x{993} … and 399,007 letters more$/)
  })

  it('reads the same from one machine to the next', () => {
    const on = (place, ms) => gistOf([`${place}src/pay.ts:14:9`, `  × pays with a card ${ms}ms`])
    expect(on('/Users/runner/work/shop/shop/', 12)).toBe(on('/home/runner/work/shop/shop/', 188))
    expect(on('D:\\a\\shop\\shop\\', 3.5)).toBe(on('/home/runner/work/shop/shop/', 188))
    expect(gistOf(['src/pay.ts:14:9'])).not.toBe(gistOf(['src/pay.ts:15:9']))
  })
})

describe('a check that failed', () => {
  const read = async (jobs, change = () => {}) => {
    const shop = shopBridge('github')
    shop.world.data.runs.push({ id: 30_000, flow: 'Tests', title: 'x', branch: 'main', sha: 'a'.repeat(40), event: 'push', by: 'okan', at: ago(1), jobs: own(...jobs) })
    change(shop)
    const answer = await readFailed(new Gh(shop.bridge), REPO, '300000').catch((error) => error)
    return { ...answer, trouble: answer.kind, ran: shop.ran.map((line) => /bytes=\S+|jobs\/\d+$/.exec(line)?.[0]) }
  }
  // answers has GitHub say something else to one of the actions.
  const answers = (name, say) => ({ bridge }) => {
    const does = bridge.act.getMockImplementation()
    bridge.act.mockImplementation(async (action, fields) => (action === name ? say(await does(action, fields), fields) : does(action, fields)))
  }

  it('is read as the step that failed wrote it, by the name that step has', async () => {
    const { step: name, lines, told, ran } = await read([['lint', 1, LINT]])
    expect(name).toBe('Run eslint .')
    expect(lines).toEqual(['/home/runner/work/shop/shop/src/pay.ts', "Error:   14:9  error  'order' is never used", '', EXIT])
    expect(told).toEqual(lines)
    expect(ran.sort()).toEqual(['bytes=0-499999', 'jobs/300000'])
  })

  it('is read in colours, by a gh that wants to be told that they may come and by one that does not know the word', async () => {
    const red = [['build', 1, bad('\u001b[31mno member named dusk\u001b[39m in Sky')]]
    for (const mode of ['', 'old']) {
      const { told } = await read(red, ({ world }) => (world.data.mode = mode))
      expect(told).toEqual(['Error: no member named dusk in Sky', 'Error: Process completed with exit code 2.'])
    }
  })

  it('shows while the other jobs of its run still go', async () => {
    const { step: name, told } = await read([['build', 1, bad('no member named dusk in Sky')], ['slow', 1, around(step(9999, ['It is made.']))]])
    expect([name, told]).toEqual(['Run make', ['Error: no member named dusk in Sky', 'Error: Process completed with exit code 2.']])
  })

  it('is read at its end where its log is long, and has a name for the step where GitHub gives none', async () => {
    const long = around(step(900, [...many(90_000, (i) => `Row ${i} of the products is well`), 'error: no price for lamp 7', '##[error]Process completed with exit code 1.'], { out: 'failure' }))
    const { step: name, lines, told, ran } = await read([['prices', 1, long]], answers('check-job', () => ({ code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)', truncated: false })))
    expect(told).toEqual(['error: no price for lamp 7', EXIT])
    expect(name).toBe('') // where the step begins was not read
    expect(lines.length).toBeGreaterThan(20_000)
    expect(ran.filter((line) => /^bytes/.test(line))).toEqual(['bytes=0-499999', expect.stringMatching(/^bytes=\d{7}-\d{7}$/)])
  })

  it('says so where GitHub gives all of a log that is more than the app takes', async () => {
    expect((await read([['lint', 1, LINT]], answers('check-log', (own) => ({ ...own, code: -1, stdout: `HTTP/2.0 200 OK\r\n\r\n${own.stdout}`, truncated: true })))).trouble).toBe('large')
  })

  it('may have written nothing, or have a log that is gone by now', async () => {
    const says = (stderr) => answers('check-log', () => ({ code: 1, stdout: '', stderr, truncated: false }))
    expect(await read([['lint', 1, LINT]], says('gh: HTTP 416'))).toMatchObject({ lines: [], told: [], gist: null })
    expect((await read([['lint', 1, LINT]], says('gh: Gone (HTTP 410)'))).trouble).toBe('gone')
  })
})

describe('the checks of a pull request', () => {
  let shop
  let n = 0
  async function open(...runs) {
    app.shop = shop = shopBridge('github', { project: { id: `checks${++n}`, name: 'shop', root: '/work/shop' } })
    shop.world.data.repo.rules = {} // main needs none of them
    const one = shop.world.data.pulls.find(({ number }) => number === 29)
    for (const run of shop.world.data.runs) if (run.sha === one.commits.at(-1).sha) run.sha = 'f'.repeat(40)
    add(shop.world.data, ...runs.map((run, i) => ({ id: 30_000 * n + 1000 * i, branch: one.head, sha: one.commits.at(-1).sha, event: 'pull_request', ...run })))
    await emit('project.changed', shop.project)
    await quiet()
    await window.page.open({ kind: 'pr', number: 29 }, { tab: 'checks' })
    await quiet()
    await until(() => expect($$('.checks pre').length).toBeGreaterThan(0))
    await quiet()
  }
  const logs = () => shop.ran.filter((line) => /bytes=0-/.test(line)).length
  const row = (name) => $$('.check').find((el) => words(el).startsWith(name))

  beforeAll(async () => {
    stage('github')
    Object.assign(app, { hello: { panel: 'github', settings: { pictures: false, every: 'only when I refresh' } }, openers: [] })
    app.shop = shop = shopBridge('github', { project: null })
    await import('../../../internal/extensions/builtin/github/main.js')
  })
  beforeEach(() => {
    app.menu = null
    document.activeElement?.blur()
  })

  it('that hold a matrix of 200 show a few of each kind, and read three logs', async () => {
    const jobs = many(200, (i) => [`test (ubuntu, shard ${i + 1})`, 1, i % 4 ? good : bad(`Pay number ${i}`)])
    await open({ jobs: own(...jobs) }, { flow: 'Lint', jobs: own(['lint', 1, LINT]) })
    expect(words($('.checks > .sum'))).toBe('51 failed, 150 passed of 201 checks')
    expect($$('.check')).toHaveLength(12 + 6 + 1)
    // One of the matrix and the other workflow's, then one more.
    expect($$('.check[data-open]').map((el) => words($('b', el)))).toEqual(['test (ubuntu, shard 1)', 'test (ubuntu, shard 5)', 'lint'])
    expect(logs()).toBe(3)
    press('and 38 more that failed')
    await drawn()
    expect($$('.check')).toHaveLength(50 + 6 + 1)
    expect(logs()).toBe(3)
    button('Show the log of test (ubuntu, shard 197)').click()
    await until(() => expect(words(row('test (ubuntu, shard 197)'))).toContain('Pay number 196'))
    expect(logs()).toBe(4)
  })

  it('that failed of the same thing say it once, and the run that mends it hears of all of them', async () => {
    await open({ jobs: own(...['ubuntu', 'macos', 'windows'].map((name) => [`unit (${name})`, 1, bad(name === 'windows' ? 'no such file' : 'no member named dusk in Sky')])) })
    expect($$('.checks pre')).toHaveLength(2)
    expect(words(row('unit (macos)'))).toContain('It failed of the same as unit (ubuntu). Show its log')
    press('Start a run that mends it', row('unit (ubuntu)'))
    await until(() => expect(shop.bridge.ui.startRun).toHaveBeenCalled())
    expect(shop.bridge.ui.startRun.mock.calls[0][0]).toEqual({ branch: 'feat/search', commit: '89e6b28a840e6067bc444b4b6ec160d4f24592c8', goal: expect.stringContaining('It is on the branch feat/search. "unit (macos)" failed of the same. It failed in "Run make":') })
    press('Show its log')
    await until(() => expect($$('.checks pre')).toHaveLength(3))
  })

  it('that wrote lines without end can be asked about, and the run that mends it knows whose they are', async () => {
    await open({ jobs: own(['build', 1, around(step(20, many(60, (i) => `##[error]${i} ${'x'.repeat(990)}`), { out: 'failure' }))]) })
    press('Ask why it failed')
    const { text } = forge.chat.open.mock.calls.at(-1)[0]
    expect(text).toMatch(/^The check "build" of #29 [^]*Why, and what would mend it\?\n\n```\nError: 0 x+\n[^]*\n```$/)
    expect(text.length).toBeLessThan(9000)
    press('Start a run that mends it')
    await until(() => expect(shop.bridge.ui.startRun).toHaveBeenCalled())
    const { goal } = shop.bridge.ui.startRun.mock.calls[0][0]
    expect(goal).toMatch(/^Mend the check "build" [^]*\n```\n\nThe pull request: https:\/\/github\.com\/lantern\/shop\/pull\/29$/)
    expect(goal.length).toBeGreaterThan(5000)
  })

  it('keep a log open that a person reads while more of them fail', async () => {
    await open({ jobs: own(['pack', 1, good], ['unit', 1, bad('no member named dusk in Sky')]) })
    expect(words(row('unit'))).toContain('no member named dusk in Sky')
    const one = shop.world.data.pulls.find(({ number }) => number === 29)
    add(shop.world.data, ...many(4, (i) => ({ id: 300_000 * (i + 1), flow: `A${i}`, branch: one.head, sha: one.commits.at(-1).sha, event: 'pull_request', at: ago(2), jobs: own([`first ${i}`, 1, bad(`Another ${i}`)]) })))
    await window.desk.refresh()
    await quiet()
    await until(() => expect($$('.check[data-open]').length).toBeGreaterThan(1))
    expect(words(row('unit'))).toContain('no member named dusk in Sky')
  })
})
