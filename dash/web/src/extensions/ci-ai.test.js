// What the CI extension does while its page is closed: the tools it gives an AI, the marks on the app's own panels, and
// what the bell tells. All of it reads the invented repository.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Readers } from '../../../internal/extensions/builtin/ci/ai/reader.js'
import { Screen } from '../../../internal/extensions/builtin/ci/ai/screen.js'
import { toolsOf } from '../../../internal/extensions/builtin/ci/ai/tools.js'
import { Bell, IDLE } from '../../../internal/extensions/builtin/ci/hub/bell.js'
import { causesOf } from '../../../internal/extensions/builtin/ci/hub/kept.js'
import { checksOf, mainOf, markOf } from '../../../internal/extensions/builtin/ci/hub/marks.js'
import { add, ago, around, bad, crowd, flows, good, hex, many, own, RED, step } from './ci-runs.js'
import { manifestOf, NOW, shopBridge } from './github-world.js'

vi.setSystemTime(NOW)

const [SEC, MIN, HOUR, DAY] = [1000, 60_000, 3_600_000, 86_400_000]

let shop
let page // what the open page answers over the bus, or null while it is closed
let tools
let readers
const start = (options) => {
  vi.setSystemTime(NOW)
  shop = shopBridge('ci', options)
  page = null
  let hear
  const host = { on: (_event, does) => (hear = does), bus: { send: async ({ topic, data }) => page && hear({ topic: 'here', data: { ask: data.ask, ...(await page(topic, data)) } }) } }
  readers = new Readers()
  tools = toolsOf(readers, new Screen(host))
}
const call = (name, input = {}, more = {}) => tools[name](input, { ...shop.bridge, by: 'Codex', ...more })
// at has the clock stand at a moment, here and in the invented repository.
const at = (ms) => {
  vi.setSystemTime(ms)
  shop.world.now = (text = true) => (text ? new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z') : ms)
}
const gh = (...args) => shop.world.run('gh', args.map(String))
beforeEach(() => start())

describe('reading', () => {
  it('begins with what is broken, what waits and what runs', async () => {
    const text = await call('overview')
    expect(text).toContain('The person is signed in as mira and may run, cancel and start them. The main branch is main.')
    expect(text).toMatch(/## The main branch, main\n\n(- .*\n)*- Prices #421 \(run 9009\): failed.*1 price differs from the shop that is live/)
    expect(text).toMatch(/## Other branches that are broken\n\n- Tests #296 \(run 9010\): failed, on feat\/search.*A test failed: the arrow keys move over what was found/)
    expect(text).toMatch(/## Waits for somebody\n\n- Release #23 .*\n.*It goes on to production once somebody approves it: the person may, in the CI page/)
    expect(text).toContain('Tests #298 (run 9012): running')
    expect(shop.asked).toEqual([])
  })

  it('lists runs, narrowed', async () => {
    const rows = async (input) => (await call('runs', input)).split('\n')
    expect(await rows({ branch: 'feat/search' })).toHaveLength(2)
    expect((await rows({ state: 'failed' }))[0]).toMatch(/^- Tests #296 \(run 9010\): failed, on feat\/search at 89e6b28, "Search as the person types", by mira, 6 h ago, took 1 min 50 s\.$/)
    expect(await rows({ workflow: 'tests.yml', branch: 'main', most: 2 })).toHaveLength(4)
    expect((await rows({ mine: true, find: 'lamp arrives' })).every((row) => !/by (okan|tobias)/.test(row))).toBe(true)
    expect(await call('runs', { branch: 'nope' })).toBe('Nothing ran on the branch nope yet.')
    expect(await call('runs', { branch: 'feat/search', state: 'cancelled' })).toBe('None of the 2 newest runs on feat/search fits.')
    await expect(call('runs', { workflow: 'nope' })).rejects.toThrow('There is no workflow nope. The workflows: Browser (105, browser.yml)')
  })

  it('reads a run with its jobs, their steps and who it waits for', async () => {
    const run = await call('run', { run: 9010 })
    expect(run).toContain('# Tests #296: Search as the person types')
    expect(run).toMatch(/- unit \(ubuntu\) \(job 90101\): failed in step 5, "Run npm test", 51 s, on ubuntu-latest\n( {4}\d .*\n)* {4}5 Run npm test: failed, 25 s/)
    expect(await call('run', { run: 9013 })).toContain('It goes on to production once somebody approves it')
    expect(await call('run', { branch: 'main' })).toContain('Run 9009 has failed.') // the one that counts, not the newest
    await expect(call('run', {})).rejects.toThrow('Say which: a run by its number, or a branch')
    await expect(call('run', { run: 77 })).rejects.toThrow('GitHub has no run 77 here')
    await expect(call('run', { run: 9010, attempt: 3 })).rejects.toThrow('Run 9010 has no attempt 3: it ran once')
  })

  it('says who refused to let a run go on, and that no code is wrong', async () => {
    const release = shop.world.data.runs.find(({ id }) => id === 9013)
    Object.assign(release.gates.production, { no: new Date(NOW - 60_000).toISOString(), by: 'okan', says: 'The prices are wrong.' })
    const text = await call('why', { run: 9013 })
    expect(text).toContain('## okan refused to let it into production\n\nonline (job 90131).\n\nThey said: The prices are wrong.\n\nNothing in the code is wrong as far as this says.')
    expect(text).not.toContain('## Since when')
    expect(await call('overview')).toMatch(/- Release #23 \(run 9013\): failed.*okan refused to let it into production\./)
  })

  it('says why a run failed, once for all the jobs that failed of the same, and since when', async () => {
    const text = await call('why', { branch: 'feat/search' })
    expect(text).toContain('## A test failed: the arrow keys move over what was found\n\nunit (ubuntu) (job 90101) and unit (macos) (job 90102), in step 5, "Run npm test".')
    expect(text).toContain("TypeError: Cannot read properties of undefined (reading 'length')")
    expect(text).toContain('Places it names, as they were at that commit: src/search/box.ts:24.')
    expect(text).toMatch(/It last passed on feat\/search in Tests #\d+ .*at d68bd0d/)
    expect(text).toContain('- 89e6b28 Search as the person types (mira)')
    expect(await call('why', { run: 9009 })).toContain('The same commit passed in Prices #420 (run 9007), 1 day ago. So it comes and goes, or something outside the code changed.')
    expect(await call('why', { run: 9011 })).toMatch(/^Tests #297 \(run 9011\) has passed: none of its jobs failed\./)
  })

  it('reads a log: the step that broke, some lines, what is found, another step', async () => {
    expect(await call('log', { job: 90101 })).toMatch(/^Lines 48 to 80 of the 90 of the log of unit \(ubuntu\).*They are of step 5 "Run npm test" \(lines 48 to 80, failed\)\.\n\n48 {2}Run npm test\n/)
    expect((await call('log', { job: 90101, from: 60, lines: 2 })).split('\n').slice(2).map((line) => line.slice(0, 2))).toEqual(['60', '61'])
    expect(await call('log', { job: 90101, find: 'TypeError' })).toMatch(/^1 line of the log of .* has "TypeError":/)
    expect(await call('log', { job: 90101, find: 'zebra' })).toMatch(/^No line of the log of .* has "zebra"\.$/)
    expect(await call('log', { job: 90101, step: 'npm ci' })).toMatch(/They are of step 4 "Run npm ci"/)
    await expect(call('log', { job: 90101, step: 'paint' })).rejects.toThrow(/has no step paint\. Its steps: 1 Set up job \(passed\);/)
    await expect(call('log', { job: 90101, from: 900 })).rejects.toThrow('has 90 lines')
    await expect(call('log', { job: 1 })).rejects.toThrow('GitHub has no job 1 here')
  })

  it('reads the steps that have ended of a job that still runs', async () => {
    expect(await call('log', { job: 90122 })).toMatch(/still runs, and GitHub gives the whole log only once it has ended\. With step, .* 5 Run npm test \(running\)/)
    expect(await call('log', { job: 90122, step: '4' })).toMatch(/^The step 4, "Run npm ci", of unit \(macos\).*which still runs\. Lines 1 to \d+ of the \d+ of this step:\n\n *1 {2}Run npm ci/)
    expect(await call('log', { job: 90122, step: 'npm test' })).toMatch(/has not ended yet\. wait waits for the run\.$/)
  })

  it('knows the workflows, when they run and what they ask for', async () => {
    const all = await call('workflows')
    expect(all.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(5)
    const one = await call('workflow', { workflow: 'release' })
    for (const part of ['# Release', 'version', 'stable', 'start_workflow takes workflow 102', 'run-name: Release']) expect(one).toContain(part)
    expect(await call('workflow', { workflow: 'browser.yml' })).toMatch(/- browser \(firefox\), 3 times of late: Browser #/)
  })

  it('names the environments a workflow may go to', async () => {
    shop.world.data.environments = ['staging', 'production']
    shop.world.data.flows.prices = 'name: Prices\non:\n  workflow_dispatch:\n    inputs:\n      where:\n        type: environment\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: "true"}]\n'
    expect(await call('workflow', { workflow: 'prices' })).toContain('- where: environment, one of staging, production')
  })
})

describe('reading a repository of any size', () => {
  it('says how the main branch stands by its own runs, and what waits or runs since long', async () => {
    const { data } = shop.world
    crowd(data)
    flows(data, 3)
    add(data, ...many(3, (i) => ({ flow: `Part ${i}`, at: ago(20 + i), jobs: i ? RED : own(['build', 1, good]) })))
    add(data, { title: 'Runs since yesterday', branch: 'feat/b', sha: hex(2), at: ago(30), jobs: own(['build', 1, around(step(90 * 3600, ['It is slow.']))]) })
    const text = await call('overview')
    const part = (title) => text.split('\n## ').find((one) => one.startsWith(title))
    expect(part('The main branch')).toMatch(/- Part 1 #1 .*failed.*no member named dusk in Sky(.*\n)+- Part 0 #1 \(run \d+\): passed/)
    expect(part('The main branch')).toContain('Prices #421 (run 9009): failed')
    expect(part('Waits for somebody')).toContain('Release #23')
    expect(part('Runs now')).toContain('Runs since yesterday')
    expect(part('Workflows')).toMatch(/How they went is from \d+ of the \d+ runs, the newest\./)
  })

  it('says of dozens of workflows which fail, first, and only names those that are well', async () => {
    const { data } = shop.world
    flows(data, 40)
    add(data, ...many(40, (i) => ({ flow: `Part ${i}`, at: ago(2 + i), jobs: i === 30 ? RED : own(['build', 1, good]) })))
    add(data, { flow: 'Tests', at: ago(1), ended: 'startup_failure', jobs: own() })
    const text = await call('overview')
    const part = (title) => text.split('\n## ').find((one) => one.startsWith(title))
    expect(part('The main branch').split('\n').slice(2, 5).every((row) => /: (failed|could not start), on main/.test(row))).toBe(true)
    expect(part('The main branch')).toMatch(/- Part 30 #1 .*failed.*no member named dusk in Sky/)
    expect(part('The main branch')).toMatch(/- \d\d others passed: .*Part 0 #1 \(run \d+\).*\.$/m)
    expect(part('The main branch')).toMatch(/: could not start, on main at \w+, "[^"]*", by \w+, 1 h ago\.$/m)
    expect(part('Workflows')).toMatch(/- Part 30 \(workflow \d+\): 0 of the last 1 passed\./)
    expect(part('Workflows')).toMatch(/- \d\d more, of which none failed of late: workflows lists them\./)
    expect(part('Workflows')).not.toContain('Part 1 (')
  })

  it.each([['cancelled', 'was cancelled'], ['timed_out', 'ran out of time'], ['startup_failure', 'could not start'], ['action_required', 'is waiting to be let in'], ['success', 'has passed']])('says in plain words that a run ended as %s', async (ended, says) => {
    const [id] = add(shop.world.data, { ended, jobs: own() })
    expect(await call('run', { run: id })).toContain(`Run ${id} ${says}.`)
  })

  it('finds runs of a kind however far back they are', async () => {
    const { data } = shop.world
    crowd(data)
    const [id] = add(data, { title: 'Red since long', branch: 'feat/long', sha: hex(5), at: ago(1000), jobs: RED })
    expect(await call('runs', { state: 'failed' })).toContain(`(run ${id}): failed, on feat/long`)
    expect(await call('runs', { state: 'waiting' })).toContain('Release #23')
  })

  it('says of hundreds of jobs how many there are of a kind, and names those that failed', async () => {
    const [id] = add(shop.world.data, { title: 'A large matrix', jobs: own(['lint', 1, good], ...many(200, (i) => [`test (${i})`, 1, i % 50 === 7 ? bad('It is wrong') : good])) })
    const text = await call('run', { run: id })
    expect(text).toContain('201 of them, by kind:\n- lint: 1 job, 1 passed\n- test: 200 jobs, 196 passed, 4 failed')
    expect(text.match(/^- test \(\d+\) \(job \d+\): failed in step 2, "Run make"/gm)).toHaveLength(4)
    expect(await call('why', { run: id })).toMatch(/## It is wrong\n\ntest \(7\) \(job \d+\), test \(57\).* and test \(157\)/)
  })

  it('names the mistake in the file of a run that could not start', async () => {
    const path = '.github/workflows/broken.yml'
    shop.world.data.workflows.push({ id: 2002, name: 'Broken', path, state: 'active' })
    shop.world.data.flows.broken = 'name: Broken\non:\n  push\njobs:\n  build:\n    runs-on: ubuntu-latest\n   steps:\n      - run: npm ci\n'
    const [id] = add(shop.world.data, { flow: 'Broken', title: path, ended: 'startup_failure', jobs: undefined })
    const text = await call('why', { run: id })
    expect(text).toContain(`GitHub found a mistake in ${path}`)
    expect(text).toContain('- line 7: its indent fits nothing above it')
    expect(text).toContain('      - run: npm ci')
  })

  it('says what is missing of a log that is far too long, and where all of it is', async () => {
    const [id] = add(shop.world.data, { jobs: own(['build', 1, around(step(60, [{ line: 'It goes on and on and says nothing. ', wide: 28, times: 20_000 }]), step(5, ['no member named dusk', '##[error]Process completed with exit code 2.'], { out: 'failure' }))]) })
    const job = id * 10
    const text = await call('log', { job, lines: 5 })
    expect(text).toMatch(/The log is too long to be read whole here: \d+(\.\d)? MB of its 2\d(\.\d)? MB are left out in the middle, where line \d+ says so/)
    expect(text).toContain(`\`gh api repos/lantern/shop/actions/jobs/${job}/logs\` writes, with --allow-escape-sequences from gh 2.97 on.`)
    expect(text).toContain('no member named dusk')
  })
})

describe('waiting', () => {
  it('ends when the run has, with why where it failed', async () => {
    const pass = vi.spyOn(globalThis, 'setTimeout').mockImplementation((does, ms) => {
      at(Date.now() + ms)
      queueMicrotask(does)
      return 0
    })
    expect(await call('wait', { branch: 'chore/deps' })).toMatch(/^It has ended\.\n\n- Tests #298 \(run 9012\): passed, /)
    expect(Date.now() - NOW).toBeLessThan(9 * MIN)
    expect(await call('wait', { run: 9010 })).toMatch(/failed.*A test failed: the arrow keys[^\n]*\n\nwhy says more: with run 9010\.$/)
    pass.mockRestore()
  })

  it('ends at once where only somebody’s yes is missing, and says whose', async () => {
    const text = await call('wait', { run: 9013 })
    expect(text).toMatch(/^It waits for somebody, not for a machine\./)
    expect(text).toContain('It goes on to production once somebody approves it: the person may, in the CI page.')
  })

  it('ends when nobody waits for it any more', async () => {
    const stop = new AbortController()
    stop.abort()
    expect(await call('wait', { run: 9012 }, { signal: stop.signal })).toMatch(/^It still runs/)
    await expect(call('wait')).rejects.toThrow('Say what to wait for: a run by its number, or a branch')
  })

  it('takes a commit that was just pushed to have runs in a moment', async () => {
    const branch = shop.world.data.pulls.find(({ head }) => head === 'feat/checkout')
    branch.commits.push({ ...branch.commits.at(-1), sha: 'e'.repeat(40), title: 'Say it in German too' })
    let n = 0
    const pass = vi.spyOn(globalThis, 'setTimeout').mockImplementation((does, ms) => {
      at(Date.now() + ms)
      if (++n === 3) shop.world.data.runs.unshift({ ...shop.world.data.runs.find(({ id }) => id === 9011), id: 9900, sha: 'e'.repeat(40), title: 'Say it in German too', at: shop.world.now() })
      queueMicrotask(does)
      return 0
    })
    expect(await call('wait', { branch: 'feat/checkout' })).toMatch(/^It has ended\.\n\n- Tests #\d+ \(run 9900\): passed, on feat\/checkout at eeeeeee/)
    pass.mockRestore()
  })
})

describe('the person', () => {
  it('is asked for what they have before them, and shown a place', async () => {
    expect(await call('selection')).toBe('The person does not have the CI page of this project before them.')
    page = async (topic, data) => (topic === 'where' ? { words: 'Tests #296, line 71' } : ((shop.shown = data), { shown: true }))
    expect(await call('selection')).toBe('Tests #296, line 71')
    expect(await call('show', { job: 90101, line: 71 })).toBe('The person has it before them.')
    expect(shop.shown).toMatchObject({ project: 'p1', run: '9010', attempt: 1, job: '90101', line: 71 })
    await call('show', { workflow: 'prices' })
    expect(shop.shown).toMatchObject({ workflow: '103' })
    await expect(call('show')).rejects.toThrow('Say what to show: a run, a job, a branch or a workflow')
  })

  it('gets a notice where the page is closed, or they write in it', async () => {
    expect(await call('show', { branch: 'main' })).toBe('The person is elsewhere in the app, or writes in the page: a notice offers to show it to them.')
    expect(shop.bridge.ui.open).toHaveBeenCalledWith({ panel: 'ci', context: { branch: 'main' } })
  })

  it('finds the cause that an AI wrote down on the job, with who wrote it', async () => {
    const cause = 'The list is empty while the first search is on its way.'
    expect(await call('write_cause', { job: 90101, cause: ` ${cause} `, sure: 'sure', goal: 'Take an empty list.' })).toBe('It stands on "unit (ubuntu)" of Tests #296 in the CI page. The person can start a run of forge from it there.')
    expect((await causesOf(shop.bridge.store))['90101']).toMatchObject({ run: '9010', name: 'unit (ubuntu)', cause, sure: 'sure', goal: 'Take an empty list.', flaky: false, by: 'Codex' })
    expect(await call('write_cause', { job: 90101, cause: 'x', sure: 'guess' }, { by: 'Claude Code' })).toBe('It stands on "unit (ubuntu)" of Tests #296 in the CI page, in place of what Codex wrote.')
    expect(await call('why', { run: 9010 })).toContain('Claude Code wrote this down')
    await expect(call('write_cause', { job: 90100, cause: 'x', sure: 'sure' })).rejects.toThrow('lint (job 90100) has passed: there is no failure to explain')
    expect(shop.asked).toEqual([])
  })
})

describe('what is wrong is said in words, with what helps', () => {
  const said = async (options) => {
    start(options)
    return call('overview').then(() => 'nothing', (error) => error.message)
  }
  it('signed out, no repository, no network, no project, its folder gone', async () => {
    expect(await said({ mode: 'signed-out' })).toMatch(/The person signs in with `gh auth login` in a terminal\.$/)
    expect(await said({ mode: 'no-repo' })).toMatch(/`gh repo create --source \. --push` puts the project there: ask the person first\.$/)
    expect(await said({ mode: 'offline' })).toMatch(/GitHub/)
    expect(await said({ project: null })).toMatch(/The app knows no project here/)
    expect(await said({ project: { id: 'p', name: 'x', root: '/gone', missing: true } })).toMatch(/folder is gone: \/gone/)
  })
})

describe('the manifest', () => {
  it('has the tools that are written here, and no tool changes GitHub without an action that asks', () => {
    const { tools: declared, actions } = manifestOf('ci')
    const own = Object.entries(declared).filter(([, tool]) => tool.handler === 'page').map(([name]) => name)
    expect(own.sort()).toEqual(Object.keys(tools).sort())
    for (const [name, tool] of Object.entries(declared)) if (tool.action) expect(actions[tool.action], name).toMatchObject({ changes: true })
  })
})

// ---- the marks

describe('the marks on the app’s own panels', () => {
  const rows = [{ branch: 'forge/r1-integration', base: 'feat/search' }, { branch: '', base: 'feat/checkout' }, { branch: 'forge/r2-integration', base: 'main' }, { branch: '', base: 'never/pushed' }]
  const of = async (all) => checksOf(await readers.of(shop.bridge), all)

  it('are of the branch a run’s work is on, or of the one it began on, unless that is everybody’s', async () => {
    expect((await of(rows)).map(markOf)).toEqual([{ lamp: 'red', text: 'checks failed', title: 'feat/search: Tests failed' }, { lamp: 'green', text: 'checks passed', title: 'feat/checkout: Tests passed' }, null, null])
    shop.world.data.runs.unshift({ ...shop.world.data.runs.find(({ id }) => id === 9011), id: 9901, branch: 'forge/r2-integration', at: shop.world.now() })
    readers.forget()
    expect((await of(rows))[2]).toMatchObject({ name: 'forge/r2-integration', state: { live: true } })
  })

  it('ask GitHub once for all rows, and look further back for a single one', async () => {
    await of(rows)
    const before = shop.ran.length
    await of(rows)
    expect(shop.ran.length).toBe(before)
    await of(rows.slice(3))
    expect(shop.ran.slice(before).filter((line) => line.includes('never/pushed') || line.includes('never%2Fpushed'))).toHaveLength(1)
  })

  it('know the main branch by its own runs where hundreds of others are newer', async () => {
    crowd(shop.world.data)
    expect((await mainOf(await readers.of(shop.bridge))).last.map(({ name, state }) => [name, state.word])).toContainEqual(['Prices', 'failed'])
  })

  it('know the main branch by the newest of each workflow, and nothing where GitHub does not answer', async () => {
    const main = await mainOf(await readers.of(shop.bridge))
    expect(main.last.map(({ name, state }) => [name, state.word])).toEqual([['Browser', 'passed'], ['Prices', 'failed'], ['Release', 'waiting for approval'], ['Tests', 'passed']])
    expect(markOf(main)).toMatchObject({ lamp: 'red', text: 'checks failed' })
    expect(markOf({ name: 'x', state: { lamp: 'off' }, last: [] })).toBeNull()
    start({ mode: 'offline' })
    expect(await of(rows)).toEqual([null, null, null, null])
    const asked = shop.ran.length
    expect(await mainOf(await readers.of(shop.bridge))).toBeNull()
    expect(shop.ran.length).toBe(asked) // and does not ask again at once
  })
})

// ---- the bell

describe('the bell', () => {
  let told
  let bell
  let changed
  const look = async (tell = 'mine that fail') => bell.look(await readers.of(shop.bridge), tell, Date.now())
  // pushed is a run of somebody's that begins now, on a branch of its own.
  const pushed = (id, by, jobs = { unit: 'broken' }, more = {}) => shop.world.data.runs.unshift({ id, flow: 'Tests', title: `Change ${id}`, branch: `feat/${id}`, sha: String(id % 10).repeat(40), event: 'push', by, at: shop.world.now(), jobs: { of: 'tests', ...jobs }, ...more })
  beforeEach(() => {
    told = []
    changed = vi.fn()
    bell = new Bell({ notify: async (one) => told.push(one), changed })
  })

  it('takes what was there before it looked first as known, but for what waits for the person', async () => {
    expect(await look()).toBe(IDLE)
    expect(told).toEqual([{ key: 'waits 9013 1 1', title: 'Release #23 waits for your approval', meta: 'Release 1.4.0-beta.1 · goes to production', panel: 'ci', context: { run: '9013' } }])
    await look()
    expect(told).toHaveLength(1)
    expect(changed).not.toHaveBeenCalled()
  })

  it('tells of a run of the person’s that failed, with why, and looks more often while one goes on', async () => {
    await look()
    told.length = 0
    pushed(9902, 'mira')
    pushed(9903, 'tobias')
    pushed(9904, 'mira', {})
    pushed(9905, 'mira', { unit: 'broken' }, { event: 'schedule' })
    expect(await look()).toBeLessThan(IDLE)
    expect(told).toEqual([])
    at(NOW + 30 * MIN)
    expect(await look()).toBe(IDLE)
    expect(told).toEqual([{ key: 'run 9902 1', title: 'Tests failed on feat/9902', meta: 'A test failed: the arrow keys move over what was found', panel: 'ci', context: { run: '9902' } }])
    expect(changed).toHaveBeenCalled()
    await look()
    expect(told).toHaveLength(1)
  })

  it('tells of what ended while the app was closed, but not of what is old or was tried again since', async () => {
    await look()
    told.length = 0
    pushed(9906, 'mira')
    pushed(9907, 'mira')
    at(NOW + HOUR)
    pushed(9908, 'mira', {}, { branch: 'feat/9907' })
    at(NOW + 2 * HOUR)
    bell = new Bell({ notify: async (one) => told.push(one), changed })
    await look()
    expect(told.map(({ key }) => key)).toEqual(['run 9906 1'])
    pushed(9909, 'mira')
    at(NOW + 6 * DAY)
    await look()
    expect(told).toHaveLength(1)
  })

  it('tells all of theirs where they want it: a commit once, when all that ran on it passed', async () => {
    await look('all of mine')
    told.length = 0
    pushed(9910, 'mira', {})
    shop.world.data.runs.unshift({ id: 9911, flow: 'Prices', title: 'Change 9910', branch: 'feat/9910', sha: '0'.repeat(40), event: 'push', by: 'mira', at: shop.world.now(), jobs: { of: 'prices' } })
    await look('all of mine')
    at(NOW + 30 * MIN)
    await look('all of mine')
    expect(told).toMatchObject([{ title: 'Prices and Tests passed on feat/9910', meta: 'Change 9910', panel: 'ci', context: { branch: 'feat/9910' } }])
  })

  it('tells of a commit that passed also where the last of its workflows was cancelled, but not where nothing passed', async () => {
    await look('all of mine')
    told.length = 0
    const slow = (id, more) => shop.world.data.runs.unshift({ id, flow: 'Browser', title: `Change ${id}`, branch: `feat/${id}`, sha: '0'.repeat(40), event: 'push', by: 'mira', at: shop.world.now(), jobs: own(['all', 1, around(step(3600, ['It is slow.']))]), ...more })
    pushed(9910, 'mira', {})
    slow(9911, { branch: 'feat/9910' })
    slow(9912)
    at(NOW + 10 * MIN)
    await look('all of mine')
    expect(told).toEqual([]) // it goes on
    gh('run', 'cancel', 9911)
    gh('run', 'cancel', 9912)
    at(NOW + 20 * MIN)
    await look('all of mine')
    expect(told).toMatchObject([{ title: 'Tests passed on feat/9910', panel: 'ci', context: { branch: 'feat/9910' } }])
    await look('all of mine')
    expect(told).toHaveLength(1)
  })

  it('asks once more for whom a run waits where GitHub did not say', async () => {
    const { act } = shop.bridge
    const does = act.getMockImplementation()
    act.mockImplementation(async (action, fields) => (action === 'waits' ? { code: 1, stdout: '', stderr: 'gh: HTTP 502', truncated: false } : does(action, fields)))
    await look()
    expect(told).toEqual([])
    act.mockImplementation(does)
    await look()
    expect(told.map(({ title }) => title)).toEqual(['Release #23 waits for your approval'])
  })

  it('tells of the next environment too, once a run was let into the first', async () => {
    await look()
    told.length = 0
    const gates = { staging: { who: ['mira'] }, production: { who: ['mira'] } }
    shop.world.data.runs.unshift({ id: 9921, flow: 'Release', title: 'Release 1.5.0', branch: 'main', sha: '7'.repeat(40), event: 'workflow_dispatch', by: 'tobias', at: shop.world.now(), gates, jobs: own(['build', 1, good], ['to staging', 1, good, { after: ['build'], gate: 'staging' }], ['to production', 1, good, { after: ['to staging'], gate: 'production' }]) })
    at(NOW + 2 * MIN)
    await look()
    expect(told.map(({ meta }) => meta)).toEqual(['Release 1.5.0 · goes to staging'])
    gates.staging.let = shop.world.now()
    at(NOW + 7 * MIN)
    await look()
    await look()
    expect(told.map(({ meta }) => meta)).toEqual(['Release 1.5.0 · goes to staging', 'Release 1.5.0 · goes to production'])
  })

  it('reads why for as many as it tells of in one go, and not for a crowd', async () => {
    await look()
    told.length = 0
    many(12, (i) => pushed(9940 + i, 'mira'))
    at(NOW + 30 * MIN)
    const before = shop.ran.length
    await look()
    expect(told).toHaveLength(5)
    expect(new Set(shop.ran.slice(before).map((line) => /runs\/(\d+)\/attempts\/1\/jobs/.exec(line)?.[1]).filter(Boolean)).size).toBe(5)
  })

  it('tells how a run ended that somebody follows, whoever began it, and then forgets it', async () => {
    await shop.bridge.store.set({ key: 'followed', scope: 'project', value: { 9012: { name: 'Tests' }, 77: { name: 'gone' } } })
    expect(await look('only those I follow')).toBeLessThan(IDLE)
    expect(told).toEqual([])
    at(NOW + 30 * MIN)
    await look('only those I follow')
    expect(told).toEqual([{ key: 'run 9012 1', title: 'Tests passed on chore/deps', meta: '#298 · Bump the build tools', panel: 'ci', context: { run: '9012' } }])
    expect((await shop.bridge.store.get({ key: 'followed', scope: 'project' })).value).toEqual({})
  })

  it('leaves GitHub alone for a while where it does not answer', async () => {
    start({ mode: 'signed-out' })
    expect(await look()).toBeGreaterThan(IDLE)
    const asked = shop.ran.length
    vi.setSystemTime(NOW + 10 * SEC)
    expect(await look()).toBeGreaterThan(IDLE)
    expect(shop.ran.length).toBe(asked)
    expect(told).toEqual([])
  })

  it('tells of a run again once it was tried again', async () => {
    await look()
    told.length = 0
    gh('run', 'rerun', 9010, '--failed')
    shop.world.data.runs.find(({ id }) => id === 9010).jobs = { of: 'tests', unit: 'broken' }
    readers.forget()
    await look()
    at(NOW + 30 * MIN)
    await look()
    expect(told.map(({ key }) => key)).toEqual(['run 9010 2'])
  })
})
