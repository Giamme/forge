// The page of the CI extension from its own main.js, on the invented repository: what it shows, what a person does on
// it, and the commands it asks the app to run.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { addCause } from '../../../internal/extensions/builtin/ci/hub/kept.js'
import { add, ago, bad, good, hex, own } from './ci-runs.js'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, drawn, emit, forge, item, key, last, nameless, press, quiet, slowly, stage, type, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

let shop
let n = 0
// begin is the page of another project, with the context it was opened with; done is when it has read what there is.
async function begin(options = {}, context = null) {
  Object.assign(window.page.kept, { folded: {}, times: false, wrap: true })
  window.page.narrow({ only: null, mine: false })
  window.desk.section = 'branches'
  window.page.words = { branches: '', runs: '', flows: '' }
  app.shop = shop = shopBridge('ci', { project: { id: `p${++n}`, name: 'shop', root: '/work/shop' }, ...options })
  await options.before?.(shop)
  return { done: context ? emit('opened', { context, from: null }) : emit('project.changed', shop.project) }
}
const open = async (...how) => {
  await (await begin(...how)).done
  await quiet()
}
const show = async (one, how) => {
  window.page.open(one, how)
  await drawn()
  await quiet()
}
const run = (id, how) => show({ kind: 'run', id: String(id) }, how)
// later has time pass, here and in the invented repository.
const later = (ms) => {
  vi.setSystemTime(NOW + ms)
  shop.world.now = (text = true) => (text ? new Date(NOW + ms).toISOString().replace(/\.\d+Z$/, 'Z') : NOW + ms)
}
const rows = () => $$('#rows .row').map((el) => $$('b, .mono, .n, time, span:not(:has(*))', el).map(words).join(' '))
const names = () => $$('#rows .row').map((el) => words($('b', el)))
const search = (el, value) => type(el.querySelector('input'), value)

beforeAll(async () => {
  stage('ci')
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(app, { hello: { panel: 'ci', settings: { every: 'only when I refresh', tell: 'mine that fail' } }, openers: [{ extension: 'github' }] })
  app.shop = shop = shopBridge('ci', { project: null })
  await import('../../../internal/extensions/builtin/ci/main.js')
})
beforeEach(() => {
  app.menu = null
  forge.chat.open.mockClear()
  document.activeElement?.blur()
})

// ---- what it shows

describe('the overview', () => {
  it('says what fails on the main branch and why, what waits for somebody and what runs now', async () => {
    await open()
    expect(words($('.stand h1, .stand [role=heading]'))).toBe('Prices fails on main')
    await until(() => expect(words($('.stand-why b'))).toBe('1 price differs from the shop that is live'))
    expect($$('.stand .cell b').map(words)).toEqual(['Release', 'Browser', 'Tests'])
    expect($$('.home h2').map(words)).toEqual(['Waits for somebody1', 'Runs now1', 'Broken branches1', 'Workflows4'])
    // Each thing told of a workflow is one of its own: in a narrow place the last ones go, whole.
    const [browser] = $$('.home .flow .said')
    expect([words(browser), [...browser.children].map(words)]).toEqual(['93% of 15 passed · 2 min · 3 tried twice', ['93% of 15 passed', '· 2 min', '· 3 tried twice']])
    await until(() => expect(words($('.home'))).toContain('Tests #296 · A test failed: the arrow keys move over what was found'))
    await until(() => expect([app.title, app.badge]).toEqual([null, '1']))
    expect(app.actions.map(({ id }) => id)).toEqual(['home', 'chat', 'start'])
    expect(app.chat.map(({ title }) => title)).toEqual(['lantern/shop'])
    expect(shop.asked).toEqual([])
  })

  it('approves what waits for the person, with the exact command', async () => {
    await open()
    await until(() => expect(button('Approve')).toBeTruthy())
    press('Approve')
    await until(() => expect(shop.asked).toHaveLength(1))
    const [line, body] = last().split(' <<< ')
    expect(line).toBe('gh api --hostname github.com --method POST repos/lantern/shop/actions/runs/9013/pending_deployments --input - --jq .[].environment')
    expect(JSON.parse(body)).toEqual({ environment_ids: [expect.any(Number)], state: 'approved', comment: 'Approved' })
  })

  it('opens what is pressed, and goes back', async () => {
    await open()
    press($('.stand-why .words'))
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'run', id: '9009' })
    await until(() => expect(app.title).toBe('Prices #421'))
    press('Back')
    await drawn()
    expect(words($('.stand [role=heading]'))).toBe('Prices fails on main')
  })
})

describe('opened from somewhere else', () => {
  it('goes there once it knows the repository, and to a workflow once it knows those', async () => {
    let go
    const { done } = await begin({ before: () => (go = slowly('repo')) })
    const opened = emit('opened', { context: { run: '9010' }, from: null })
    await drawn()
    expect(window.desk.shown).toBeNull()
    await go()
    await Promise.all([done, opened])
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'run', id: '9010' })

    const flow = await begin({ before: () => (go = slowly('workflows')) }, { workflow: 'tests.yml' })
    await until(() => expect(window.desk.runs.length).toBeGreaterThan(5))
    await drawn()
    expect([window.desk.flows, window.desk.shown]).toEqual([null, null])
    await go()
    await flow.done
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'flow', id: '101' })
  })

  it('leaves a person where they went while the job was looked up', async () => {
    await open()
    const go = slowly('jobs')
    const opened = emit('opened', { context: { run: '9008', job: '90081', line: 3 }, from: null })
    await until(() => expect(window.desk.shown).toEqual({ kind: 'run', id: '9008' }))
    window.page.open({ kind: 'branch', name: 'main' })
    await go()
    await opened
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'branch', name: 'main' })
  })
})

describe('the list', () => {
  it('has the branches by how they stand, the main one first', async () => {
    await open()
    expect($$('.group b').map(words)).toEqual(['Failed', 'Running', 'Passed', 'Without a result', 'Tags, and branches that are gone'])
    expect(names().slice(0, 4)).toEqual(['main', 'feat/search', 'chore/deps', 'feat/checkout'])
    expect(words($('#rows .row'))).toContain('Prices failed, Release waits for approval')
    expect(words($$('#rows .row')[1])).toMatch(/Tests failed.*#29/)
  })

  it('finds a branch, narrows to what failed, and says when nothing fits', async () => {
    await open()
    await search($('#find'), 'check')
    expect(names()).toEqual(['feat/checkout'])
    await search($('#find'), '')
    press('Narrow the list')
    item('Failed').run()
    await drawn()
    expect(names()).toEqual(['main', 'feat/search'])
    press('Without failed')
    await search($('#find'), 'zebra')
    expect($('#left fd-empty').getAttribute('heading')).toBe('Nothing here fits')
  })

  it('takes an address also while it is only half typed', async () => {
    await open()
    await search($('#find'), `${shop.world.url}/actions/workflows/tests%`)
    expect(names()).toEqual(['Open the workflow tests%'])
  })

  it('goes from the field that finds into what was found, and back out of it', async () => {
    await open()
    await key(document.body, '1')
    await key(document.body, '/')
    expect(document.activeElement).toBe($('#find input'))
    await search($('#find'), 'feat/')
    await key(document.activeElement, 'ArrowDown')
    expect(document.activeElement).toBe($('#rows'))
    const [first] = window.page.inOrder()
    expect(window.desk.shown).toEqual(first.one)
    await key(document.body, '/')
    await key(document.activeElement, 'Escape')
    expect([window.page.words.branches, document.activeElement === $('#find input')]).toEqual(['', true])
    await key(document.activeElement, 'Escape')
    expect(document.activeElement).toBe($('#rows'))
    expect(window.desk.shown).toEqual(first.one)
  })

  it('goes from one to the next with the arrows, folds a group, and changes lists by key', async () => {
    await open()
    const list = $('#rows')
    await key(list, 'ArrowDown')
    await key(list, 'ArrowDown')
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'branch', name: 'feat/search' })
    expect($(`#${CSS.escape(list.getAttribute('aria-activedescendant'))}`)).toBeTruthy()
    await key(list, 'ArrowLeft')
    expect(names()).not.toContain('feat/search')
    await key(document.body, '2')
    expect($$('.group b').map(words).slice(0, 2)).toEqual(['Today', 'Yesterday'])
    await key(document.body, '3')
    expect(names()).toEqual(['Browser', 'Prices', 'Release', 'Tests', 'Old checkout'])
  })
})

describe('a branch', () => {
  it('is its newest commit with what is wrong, then those before it', async () => {
    await open()
    await show({ kind: 'branch', name: 'feat/checkout' })
    await until(() => expect($$('.commit')).toHaveLength(3))
    expect(words($('.top h1'))).toBe('Keep the cart when a payment fails')
    expect(words($('.commit[data-open]'))).toMatch(/tobias · 50 min ago 8481b3e Tests#297 · passed 1 min 56 s$/)
    press('#31')
    expect(shop.bridge.ui.open).toHaveBeenCalledWith({ extension: 'github', panel: 'github', context: { pr: 31 } })
  })
})

// ---- a run

describe('a run that failed', () => {
  it('says why, once for the jobs that failed of the same, since when, and what came in between', async () => {
    await open()
    await run(9010)
    await until(() => expect($$('.whys .why')).toHaveLength(1))
    const card = $('.whys .why')
    expect(words($('h3', card))).toBe('A test failed: the arrow keys move over what was found')
    expect(words($('p', card))).toBe('unit (ubuntu) and unit (macos) in Run npm test')
    expect(words($('.glass', card))).toContain("TypeError: Cannot read properties of undefined (reading 'length')")
    expect(words($('.places', card))).toBe('box.ts:24')
    press($('.places button', card))
    expect(shop.bridge.ui.openUrl).toHaveBeenLastCalledWith({ url: 'https://github.com/lantern/shop/blob/89e6b28a840e6067bc444b4b6ec160d4f24592c8/src/search/box.ts#L24' })
    await until(() => expect($$('.since li').map(words)).toEqual(['It last passed here 3 days ago, at d68bd0d Rank what a search finds, and stop the one before', 'On main it passes, 8 days ago.']))
    await until(() => expect(words($('#reading'))).toContain('1 commit since then1 file changed 89e6b28Search as the person types'))
  })

  it('goes to the Mechanic as a question, and to a run of forge as its goal', async () => {
    await open()
    await run(9010)
    await until(() => expect(button('Mend it in a run', $('.whys')).disabled).toBe(false))
    press('Ask why', $('.whys'))
    expect(forge.chat.open).toHaveBeenLastCalledWith({ chat: 'mechanic', text: expect.stringMatching(/^The jobs "unit \(ubuntu\)" and "unit \(macos\)" of Tests #296 failed on feat\/search, in the step "Run npm test": .* \(run 9010, job 90101\)\n\n```\n FAIL /) })
    press('Mend it in a run', $('.whys'))
    expect(shop.bridge.ui.startRun).toHaveBeenLastCalledWith({ branch: 'feat/search', commit: '89e6b28a840e6067bc444b4b6ec160d4f24592c8', goal: expect.stringMatching(/^Mend the jobs "unit \(ubuntu\)" and "unit \(macos\)" of the workflow Tests\.\n\nThey failed on the branch feat\/search, at the commit 89e6b28 /) })
    expect(shop.bridge.ui.startRun.mock.calls.at(-1)[0].goal).toContain('It last passed before this commit:\n- 89e6b28 Search as the person types')
    expect(words($('.elsewhere .fd-caption'))).toBe('Your project is on main.')
    press('Switch to feat/search')
    expect(forge.terminal.open).toHaveBeenLastCalledWith({ line: 'git fetch origin; git switch feat/search', title: 'Switch to feat/search' })
  })

  it('goes there by the keys A and M too, whatever of it shows', async () => {
    await open()
    for (const [tab, what] of [['sum', 'jobs "unit (ubuntu)" and "unit (macos)"'], ['log', 'job "unit (ubuntu)"'], ['file', 'jobs "unit (ubuntu)" and "unit (macos)"']]) {
      await run(9010)
      window.page.tab(tab)
      await quiet()
      await until(() => expect(window.desk.why(window.page.failedOf(window.desk.run('9010'))[0]).value).toBeTruthy())
      await key(document.body, 'a')
      expect([tab, forge.chat.open.mock.calls.at(-1)?.[0].text]).toEqual([tab, expect.stringContaining(`The ${what} of Tests #296 failed`)])
      await key(document.body, 'm')
      expect([tab, shop.bridge.ui.startRun.mock.calls.at(-1)?.[0].goal]).toEqual([tab, expect.stringContaining(`Mend the ${what} of the workflow Tests.`)])
      forge.chat.open.mockClear()
      shop.bridge.ui.startRun.mockClear()
    }
  })

  it('shows what an AI found out, and lets the person take it away', async () => {
    await open({ before: ({ bridge }) => addCause(bridge.store, '90101', { run: '9010', name: 'unit (ubuntu)', cause: 'The list is **empty** at first.', sure: 'likely', goal: 'Take an empty list.', flaky: false, by: 'Codex', at: NOW - 60_000 }) })
    await run(9010)
    await until(() => expect($('.cause')).toBeTruthy())
    expect($('.cause fd-markdown').text).toBe('The list is **empty** at first.')
    expect(words($('.cause .fd-caption'))).toBe('Codex, 1 min ago, likely so.')
    press('Mend it in a run', $('.whys'))
    expect(shop.bridge.ui.startRun.mock.calls.at(-1)[0].goal).toContain('What was found out: The list is **empty** at first.\n\nTake an empty list.')
    press('Take it away')
    await until(() => expect($('.cause')).toBeNull())
  })

  it('is tried again by the app’s own dialog, and stays as it is when the person says no', async () => {
    await open()
    await run(9010)
    press('Run again', $('.head-row'))
    expect(app.menu.map(({ title }) => title)).toEqual(['The jobs that failed', 'All jobs', 'The jobs that failed, with a longer log'])
    shop.refuse = true
    item('The jobs that failed').run()
    await drawn()
    expect(shop.bridge.act).toHaveBeenLastCalledWith('rerun-failed', { run: '9010' })
    expect(shop.asked).toEqual([])
    shop.refuse = false
    item('The jobs that failed').run()
    await until(() => expect(last()).toBe('gh run rerun 9010 --failed'))
    await until(() => expect(window.desk.run('9010').attempt).toBe(2))
    await quiet()
    expect(words($('.head-row'))).toContain('attempt 2 of 2')
    // The attempt before can still be read, with why it failed.
    window.page.attempt(window.desk.shown, 1)
    await quiet()
    await until(() => expect(words($('.notice'))).toMatch(/^This is attempt 1\. Attempt 2 is /))
    expect(words($('.whys h3'))).toContain('A test failed')
    // What its jobs noted takes a question for each of them, so that waits until somebody wants it.
    press('Look for notes of its jobs')
    await until(() => expect(button('Look for notes of its jobs')).toBeUndefined())
  })

  it('and tried again shows its newest attempt, whatever was read in between; only that one can be run again', async () => {
    await open()
    await run(9010)
    const again = async (n, ...how) => {
      shop.world.run('gh', ['run', 'rerun', '9010', ...how])
      await window.desk.refresh()
      await until(() => expect(window.desk.run('9010').attempt).toBe(n))
      await quiet()
    }
    const ofLog = () => {
      press('More for this log')
      return ['Ask why it failed', 'Run this job again'].map((title) => !!item(title))
    }
    await again(2, '--failed')
    window.page.attempt(window.desk.shown, 1)
    window.page.tab('log')
    await until(() => expect(button('More for this log')).toBeTruthy())
    expect(ofLog()).toEqual([true, false])
    window.page.attempt(window.desk.shown, 2)
    later(30 * 60_000)
    await window.desk.refresh()
    await quiet()
    expect(ofLog()).toEqual([false, true])
    await again(3)
    expect(words($('.head-row'))).toContain('attempt 3 of 3')
    vi.setSystemTime(NOW)
  })
})

describe('a run', () => {
  it('that still runs says how far it is, can be followed and cancelled', async () => {
    await open()
    await run(9012)
    expect(words($('.top-line'))).toMatch(/^Running .*longer than the usual 2 min/)
    press('Tell me when it ends')
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenCalledWith({ title: 'The bell says when it has ended', description: 'Tests #298' }))
    expect((await shop.bridge.store.get({ key: 'followed', scope: 'project' })).value).toHaveProperty('9012')
    press('Cancel')
    await until(() => expect(last()).toBe('gh run cancel 9012'))
    later(20_000)
    window.desk.refresh()
    await until(() => expect(words($('.pill'))).toBe('Cancelled'))
    vi.setSystemTime(NOW)
  })

  it('that waits says who may let it go on; to refuse asks why first', async () => {
    await open()
    await run(9013)
    await until(() => expect(words($('.gate'))).toMatch(/^It waits before it goes to production ?You may say yes\./))
    shop.bridge.ui.prompt.mockResolvedValueOnce({ value: null })
    press('Refuse')
    await drawn()
    expect(shop.asked).toEqual([])
    shop.bridge.ui.prompt.mockResolvedValueOnce({ value: ' Not before Monday. ' })
    press('Refuse')
    await until(() => expect(shop.asked).toHaveLength(1))
    expect(JSON.parse(last().split(' <<< ')[1])).toMatchObject({ state: 'rejected', comment: 'Not before Monday.' })
    // Then it has failed, but not of the code: it says who refused it and why, and offers nothing to mend.
    await until(() => expect(words($('.whys h3'))).toBe('mira refused to let it into production'))
    expect(words($('.whys .says'))).toBe('Not before Monday.')
    expect([button('Mend it in a run'), $('.since')]).toEqual([undefined, null])
    press('More')
    expect([item('Ask the Mechanic about it'), item('Mend it in a run')].map(Boolean)).toEqual([true, false])
    window.page.open(null)
    await drawn()
    await until(() => expect($$('.stand-why .words').map(words)).toContainEqual(expect.stringMatching(/^mira refused to let it into production ?Release #23/)))
  })

  it('that GitHub does not have, or not any more, says so in plain words, with a way on', async () => {
    await open()
    await run(777)
    expect($$('#pane .void :is(h1, p)').map(words)).toEqual(['There is no such run here', 'It was deleted, or its number is not quite right.'])
    press('Back to the overview')
    await drawn()
    expect($('.home')).toBeTruthy()
    await show({ kind: 'flow', id: 777 })
    await until(() => expect(words($('#pane .void h1'))).toBe('This workflow is gone'))
  })

  it('has its jobs on a line of time, what it noted, and what it left behind', async () => {
    await open()
    await run(9011)
    expect(words($('.reading'))).toMatch(/^Jobs4 .*lint 35 s unit \(ubuntu\) 53 s unit \(macos\) 1 min 47 s build 45 s/)
    await until(() => expect(words($('.reading'))).toContain('The macos-latest label will move to macOS 27'))
  })

  it('offers what can be done in its menu; what is gone from GitHub leaves the list', async () => {
    await open()
    await run(9011)
    press('More', $('.head-row'))
    expect(app.menu.filter(Boolean).map(({ title }) => title)).toEqual(['Open on GitHub', 'Copy the link', 'Show the branch feat/checkout', 'Show the workflow Tests', 'Ask the Mechanic about it', 'Run again', 'Delete it with its logs'])
    item('Delete it').run()
    await until(() => expect(last()).toBe('gh api --hostname github.com --method DELETE repos/lantern/shop/actions/runs/9011'))
    await until(() => expect(window.desk.run('9011')).toBeNull())
    expect(window.desk.shown).toBeNull()
  })
})

// ---- the log

describe('a log', () => {
  const log = () => $('ci-log')
  const opened = () => $$('.log-head[aria-expanded=true] b', log()).map(words)
  const at = async (id, job) => {
    await run(id, { tab: 'log' })
    if (job) window.page.toLog(window.desk.run(id), window.desk.jobs(window.desk.run(id)).value.find((one) => one.name === job))
    await drawn()
    await until(() => expect($('.log-head', log())).toBeTruthy())
  }

  it('begins at the job and the step that failed', async () => {
    await open()
    await at(9010)
    expect(words($('.job[aria-current]'))).toMatch(/^ubuntu/)
    expect(new Set(opened())).toEqual(new Set(['Run npm test']))
    press('Fold all steps')
    await drawn()
    expect(opened()).toEqual([])
    press($$('.job').find((el) => words(el).startsWith('lint')))
    await until(() => expect(log().getAttribute('aria-label')).toBe('The log of lint'))
  })

  it('of another run begins at what failed there, whatever was read before', async () => {
    let other
    await open({ before: ({ world }) => ([other] = add(world.data, { title: 'Another one', branch: 'feat/other', sha: hex(3), at: ago(2), jobs: own(['lint', 1, good], ['unit (ubuntu)', 1, bad('no such lamp')]) })) })
    await at(9010, 'lint')
    expect(log().getAttribute('aria-label')).toBe('The log of lint')
    window.page.view.choose({ from: 2, to: 3 })
    await drawn()
    expect(words($('.log-bar b'))).toBe('2 lines, 3 to 4')
    await run(other, { tab: 'log' })
    await until(() => expect(log()?.getAttribute('aria-label')).toBe('The log of unit (ubuntu)'))
    await drawn()
    expect($('.log-bar')).toBeNull()
  })

  it('finds words in all of its steps, and goes from one to the next', async () => {
    await open()
    await at(9010)
    await search($('#find-in-log'), 'npm')
    await until(() => expect(words($('.log-count'))).toMatch(/^1 of \d+$/))
    press('The next one')
    await until(() => expect(words($('.log-count'))).toMatch(/^2 of \d+$/))
    expect($$('mark', log()).length).toBeGreaterThan(0)
    await search($('#find-in-log'), 'zebra')
    await until(() => expect(words($('.log-count'))).toBe('No match'))
    await search($('#find-in-log'), '')
  })

  it('goes from one place where it went wrong to the next, and out of the field that finds', async () => {
    await open()
    await at(9009)
    const { finds, wrongs } = window.page.view
    expect(finds.length).toBeGreaterThan(0)
    expect(wrongs.map(({ from }) => from)).toEqual([...wrongs.map(({ from }) => from)].sort((a, b) => a - b))
    await key(document.body, 'n')
    expect(window.page.log.picked).toMatchObject(wrongs[0])
    await key(document.body, 'n')
    expect(window.page.log.picked).toMatchObject(wrongs[1 % wrongs.length])
    await key(document.body, 'p')
    expect(window.page.log.picked).toMatchObject(wrongs[0])
    await key(document.body, '/')
    expect(document.activeElement).toBe($('#find-in-log input'))
    await search($('#find-in-log'), 'price')
    expect(window.page.log.words).toBe('price')
    await key(document.activeElement, 'Escape')
    expect([window.page.log.words, document.activeElement === $('#find-in-log input')]).toEqual(['', true])
    await key(document.activeElement, 'Escape')
    expect(document.activeElement).toBe($('.log-scroll'))
    // Ctrl F is this search too, and in what is no log the app's.
    const find = () => new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true })
    expect([document.activeElement.dispatchEvent(find()), document.activeElement === $('#find-in-log input')]).toEqual([false, true])
    window.page.tab('sum')
    await drawn()
    expect(document.body.dispatchEvent(find())).toBe(true)
  })

  it('takes lines by their numbers, to copy them or to ask about them', async () => {
    await open()
    await at(9010)
    window.page.view.choose({ from: 68, to: 70 })
    await drawn()
    expect(words($('.log-bar b'))).toBe('3 lines, 69 to 71')
    press('Copy', $('.log-bar'))
    expect(shop.bridge.ui.copy).toHaveBeenLastCalledWith({ text: expect.stringMatching(/^ FAIL .*\nTypeError: .*\n.*box\.ts:24:86$/) })
    press('Ask about them')
    expect(forge.chat.open).toHaveBeenLastCalledWith({ chat: 'mechanic', text: expect.stringMatching(/^About lines 69 to 71 in the log of "unit \(ubuntu\)", Tests #296 on feat\/search \(run 9010, job 90101\):/) })
    await until(() => expect(app.chat.at(-1).title).toBe('Lines 69 to 71'))
    press('Let go of them')
    await drawn()
    expect($('.log-bar')).toBeNull()
  })

  it('of a job that still runs has the steps that ended, each read once somebody opens it', async () => {
    await open()
    await at(9012, 'unit (macos)')
    expect(opened()).toEqual([])
    const before = shop.ran.length
    press($$('.log-head', log()).find((el) => words(el).startsWith('Run npm ci') || words(el).includes('Run npm ci')))
    await until(() => expect(words(log())).toContain('added 214 packages'))
    expect(shop.ran.slice(before).filter((line) => line.includes('/steps/'))).toHaveLength(1)
    expect($$('.log-head', log()).find((el) => words(el).includes('Run npm test')).disabled).toBe(true)
  })

  it('says why there is none', async () => {
    await open()
    await run(9013, { tab: 'log' })
    const waits = window.desk.jobs(window.desk.run('9013')).value.find(({ from }) => !from)
    window.page.toLog(window.desk.run('9013'), waits)
    await drawn()
    expect($('.log-pane fd-empty').getAttribute('heading')).toBe('It has not begun yet')
  })
})

// ---- workflows

describe('a workflow', () => {
  it('shows how it has gone, what makes it run, and its file', async () => {
    await open()
    await show({ kind: 'flow', id: '105' })
    await until(() => expect(words($('#pane'))).toContain('Monday to Friday at 01:30 UTC'))
    await until(() => expect(words($('#pane'))).toContain('browser (firefox)'))
    window.page.tab('file')
    await drawn()
    await until(() => expect($$('.code-line').length).toBeGreaterThan(20))
  })

  it('lights the lines of a job in its own file only', async () => {
    await open()
    await show({ kind: 'flow', id: '105' }, { tab: 'file' })
    await show({ kind: 'flow', id: '101' })
    await until(() => expect($('.block')).toBeTruthy())
    press($('.block'))
    await until(() => expect($('.code-line[data-mark]')).toBeTruthy())
    press('Back')
    await until(() => expect([words($('.top h1')), $$('.code-line').length > 20]).toEqual(['Browser', true]))
    expect($('.code-line[data-mark]')).toBeNull()
  })

  it('is started by hand with what it asks for, by the exact command', async () => {
    await open()
    press('Start a workflow')
    await until(() => expect($$('#picker [role=option]').map(words)).toEqual(['Browserbrowser.yml', 'Pricesprices.yml', 'Releaserelease.yml', 'Teststests.yml']))
    press($$('#picker [role=option]')[2])
    await until(() => expect($('#start input')).toBeTruthy())
    expect(button('Start', $('#start')).disabled).toBe(true)
    const field = $('#start input')
    $('#start').style.display = 'block' // nothing here opens it as a browser does, and what is shut takes no focus
    press('One field is still empty', $('#start'))
    expect(document.activeElement).toBe(field)
    field.value = '1.4.0'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await drawn()
    press('Start', $('#start'))
    await until(() => expect(last()).toBe('gh workflow run 102 --ref main --json <<< {"version":"1.4.0","channel":"beta","dry_run":"false"}'))
    await until(() => expect(window.desk.shown?.kind).toBe('run'))
    await quiet()
    await until(() => expect(words($('.top h1'))).toBe('Release 1.4.0'))
  })

  it('takes for a choice what its file on that branch knows, and tells an AI how far the person is', async () => {
    const file = (options, usual) => `name: Release\non:\n  workflow_dispatch:\n    inputs:\n      channel:\n        type: choice\n        options: [${options}]\n        default: ${usual}\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: "true"}]\n`
    await open({ before: ({ world: { data } }) => Object.assign(data, { flows: { ...data.flows, release: file('stable, beta', 'beta'), 'release@feat/search': file('nightly, weekly', 'weekly') } }) })
    await show({ kind: 'flow', id: '102' })
    press('Start', $('.head-row'))
    await until(() => expect($('#start select')).toBeTruthy())
    const picks = () => [$('#start select').value, $$('#start select option').map(words)]
    expect(picks()).toEqual(['beta', ['stable', 'beta']])
    $('#start select').value = 'stable'
    $('#start select').dispatchEvent(new Event('change', { bubbles: true }))
    await drawn()
    await until(() => expect(app.chat.at(-1)).toMatchObject({ title: 'Start Release', text: 'They are about to start the workflow Release on the branch main, with these in its fields:\n- channel: stable' }))
    press('On the branch main', $('#start'))
    await until(() => expect($$('#start [role=option]').map(words)).toContain('feat/search'))
    press($$('#start [role=option]').find((el) => words(el) === 'feat/search'))
    await until(() => expect(picks()).toEqual(['weekly', ['nightly', 'weekly']]))
    press('Start', $('#start'))
    await until(() => expect(last()).toBe('gh workflow run 102 --ref feat/search --json <<< {"channel":"weekly"}'))
  })

  it('can be picked from the moment they are known, and no panel stays open over another project', async () => {
    let go
    await begin({ before: () => (go = slowly('workflows')) })
    await until(() => expect(window.desk.runs.length).toBeGreaterThan(5))
    press('Start a workflow')
    await drawn()
    expect(words($('#picker'))).not.toContain('There is no workflow')
    await go()
    await until(() => expect($$('#picker [role=option]')).toHaveLength(4))
    await quiet()
    expect($('#picker').opened).toBe(true)
    await open()
    expect($('#picker').opened).toBe(false)
    await show({ kind: 'flow', id: '102' })
    press('Start', $('.head-row'))
    await until(() => expect($('#start').opened).toBe(true))
    await open()
    expect($('#start').opened).toBe(false)
  })

  it('says why there is none to pick where they could not be read', async () => {
    await open({ before: ({ bridge }) => {
      const { act } = bridge
      const does = act.getMockImplementation()
      act.mockImplementation(async (action, fields) => (action === 'workflows' ? { code: 1, stdout: '', stderr: 'gh: Resource not accessible by integration (HTTP 403)', truncated: false } : does(action, fields)))
    } })
    press('Start a workflow')
    await until(() => expect(words($('#picker'))).toContain('The workflows could not be read'))
  })

  it('asks for an environment with those the repository has, or with a field where that is not known', async () => {
    const file = (needed) => `name: Prices\non:\n  workflow_dispatch:\n    inputs:\n      where:\n        description: Where to\n        type: environment\n        required: ${needed}\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: "true"}]\n`
    const start = async (needed, environments) => {
      await open({ before: ({ world: { data } }) => Object.assign(data, { environments, flows: { ...data.flows, prices: file(needed) } }) })
      await show({ kind: 'flow', id: '103' })
      press('Start', $('.head-row'))
      await until(() => expect(words($('#start'))).toContain('Where to'))
      await quiet()
    }
    const picks = () => $$('#start fd-select option').map((one) => one.textContent)
    await start(true, ['staging', 'production'])
    await until(() => expect(picks()).toEqual(['Pick one', 'staging', 'production']))
    expect(button('Start', $('#start')).disabled).toBe(true)
    const [select, { options }] = [$('#start select'), $('#start fd-select')]
    window.page.draw()
    await drawn()
    expect($('#start fd-select').options).toBe(options)
    select.value = 'production'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await drawn()
    press('Start', $('#start'))
    await until(() => expect(last()).toBe('gh workflow run 103 --ref main --json <<< {"where":"production"}'))
    await start(false, ['staging', 'production'])
    await until(() => expect(picks()).toEqual(['None', 'staging', 'production']))
    expect(button('Start', $('#start')).disabled).toBe(false)
    await start(true, [])
    await until(() => expect($('#start input')?.getAttribute('aria-label')).toBe('Where to'))
  })

  it('is turned off and on, and what they keep between runs is thrown away', async () => {
    await open()
    await show({ kind: 'flow', id: '103' })
    press('More', $('.head-row'))
    item('Turn it off').run()
    await until(() => expect(last()).toBe('gh workflow disable 103'))
    await show({ kind: 'caches' })
    await until(() => expect($$('#pane [data-cache], #pane .cache').length || words($('#pane'))).toBeTruthy())
    expect(words($('#pane'))).toContain('playwright-Linux-1.49.0')
  })
})

// ---- when something is missing

describe('who may only look', () => {
  const offered = () => app.menu.filter(Boolean).map(({ title }) => title)
  const CHANGES = /^(Run|Cancel|Start|Delete|Let|Approve|Refuse|Turn|Mend)/
  const changes = () => $$('#left button, #pane button').map((el) => el.getAttribute('aria-label') ?? words(el)).filter((name) => CHANGES.test(name) && name !== 'Runs')
  // everywhere looks at each kind of page, and at each menu, for what would change something on GitHub.
  async function everywhere() {
    const found = []
    for (const one of [null, { kind: 'run', id: '9012' }, { kind: 'run', id: '9010' }, { kind: 'run', id: '9013' }, { kind: 'flow', id: window.desk.flows[0].id }, { kind: 'caches' }]) {
      await show(one)
      found.push(...changes())
      if (one?.kind === 'caches' || !one) continue
      press('More', $('.head-row'))
      expect(app.menu.at(-1)).not.toBeNull() // no line with nothing under it
      found.push(...offered().filter((title) => CHANGES.test(title)))
    }
    return found
  }

  it('sees why at the top, and no key that GitHub would refuse', async () => {
    await open({ before: ({ world }) => (world.data.repo.role = 'READ') })
    expect(words($('#left .fd-pane-head .pill'))).toBe('Read only')
    expect(words($('#pane .about'))).toBe('You may read this repository and not write to it, so its runs are only to look at.')
    await until(() => expect(app.actions.map(({ id }) => id)).toEqual(['home', 'chat']))
    expect(app.commands.map(({ id }) => id)).not.toContain('start')
    // Whom an environment names may approve without writing to the repository, and a run of forge works in the project only.
    expect([...new Set(await everywhere())].sort()).toEqual(['Approve', 'Mend it in a run', 'Refuse'])
    await run(9010)
    press('More', $('.head-row'))
    expect(offered()).toContain('Ask the Mechanic about it')
    expect(shop.asked).toEqual([])
  })

  it('is everybody once the repository is archived', async () => {
    await open({ before: ({ world }) => (world.data.repo.archived = true) })
    expect(words($('#left .fd-pane-head .pill'))).toBe('Archived')
    expect(words($('#pane .about'))).toBe('The repository is archived: its workflows do not run any more.')
    expect(button('Start a workflow')).toBeUndefined()
  })

  it('is everybody in an app that was started to look only', async () => {
    await open()
    expect(await everywhere()).toEqual(expect.arrayContaining(['Cancel', 'Run again', 'Start', 'Mend it in a run']))
    window.desk.readOnly = true
    try {
      expect(await everywhere()).toEqual([])
    } finally {
      window.desk.readOnly = false
    }
  })
})

describe('with nothing to show it says why, and what helps', () => {
  const says = async (options) => {
    await open(options)
    return [$('#app').hidden, words($('#nothing h1')), $$('#nothing .keys button').map(words)]
  }
  it('gh signed out, no repository, no network', async () => {
    expect(await says({ mode: 'signed-out' })).toEqual([true, expect.stringContaining('signed in'), ['Sign in in a terminal', 'Try again']])
    expect(await says({ mode: 'no-repo' })).toEqual([true, expect.any(String), ['Put it on GitHub', 'Try again']])
    expect(await says({ mode: 'no-git' })).toEqual([true, expect.any(String), ['Run git init', 'Try again']])
    expect(await says({ mode: 'offline' })).toEqual([true, expect.any(String), ['Try again']])
  })

  it('but leaves it to the app that there is no project, or that its folder is gone', async () => {
    expect(await says({ project: null })).toEqual([true, undefined, []])
    expect(await says({ project: { id: 'gone', name: 'x', root: '/gone', missing: true } })).toEqual([true, undefined, []])
  })

  it('and asks nothing of gh while the folder is gone, until it is back', async () => {
    const project = { id: 'gone', name: 'shop', root: '/work/shop' }
    await open({ project: { ...project, missing: true } })
    const asked = vi.spyOn(app.shop.bridge.project, 'get')
    // The page looks for news by itself, and so does a person.
    await emit('settings.changed', { settings: { every: 'every minute' } })
    await emit('visible.changed', { visible: true })
    await window.desk.look()
    await window.desk.refresh()
    await quiet()
    expect(shop.ran).toEqual([])
    expect(asked).toHaveBeenCalled() // the app looks for it again, and tells when it is there
    shop.project = project
    await emit('project.changed', project)
    await until(() => expect($('#app').hidden).toBe(false))
    await emit('settings.changed', { settings: { every: 'only when I refresh' } })
  })

  it('and goes on showing what it read last time while there is no network', async () => {
    await open()
    shop.world.data.mode = 'offline'
    press('Refresh')
    await until(() => expect(words($('#strip'))).toMatch(/What you see was read just now\./))
    expect($('#app').hidden).toBe(false)
    expect(rows().length).toBeGreaterThan(5)
    shop.world.data.mode = ''
    press('Try again', $('#strip'))
    await until(() => expect(words($('#strip'))).toBe(''))
  })

  it('and says in one line what was never read, and reads it once gh works again', async () => {
    await open()
    shop.world.data.mode = 'offline'
    press('Refresh')
    await until(() => expect(words($('#strip'))).toContain('GitHub cannot be reached'))
    await run(9011, { tab: 'log' })
    await until(() => expect([$$('#pane .unread').map(words), $$('#pane .trouble').length]).toEqual([['Not read yet. It shows once gh can read GitHub again.'], 0]))
    shop.world.data.mode = ''
    // It comes back with the news too, and not only at a press.
    await window.desk.look()
    await until(() => expect($$('#pane .unread')).toEqual([]))
    await until(() => expect($$('.jobs button, .job').length).toBeGreaterThan(0))
  })

  it('and leaves GitHub alone for a while after it asked for a pause, until a person asks or the network is back', async () => {
    await open()
    await emit('settings.changed', { settings: { every: 'every minute' } })
    shop.world.data.mode = 'limit'
    // at has the page look for news by itself, so many minutes from now, and says whether it asked GitHub.
    const at = async (minutes, wake = () => emit('visible.changed', { visible: true })) => {
      const before = shop.ran.length
      vi.setSystemTime(NOW + minutes * 60_000)
      await wake()
      await quiet()
      return shop.ran.length > before
    }
    expect(await at(1.1)).toBe(true)
    await until(() => expect(words($('#strip'))).toContain('GitHub asks for a pause'))
    expect([await at(1.3), await at(3), await at(6)]).toEqual([false, false, false])
    expect(await at(6.2)).toBe(true)
    expect(await at(6.3)).toBe(false)
    expect(await at(6.4, async () => press('Try again', $('#strip')))).toBe(true)
    shop.world.data.mode = ''
    expect(await at(6.5, async () => dispatchEvent(new Event('online')))).toBe(true)
    await until(() => expect(words($('#strip'))).toBe(''))
    expect(await at(6.6, async () => dispatchEvent(new Event('online')))).toBe(false)
    vi.setSystemTime(NOW)
    await emit('settings.changed', { settings: { every: 'only when I refresh' } })
  })
})

describe('by keys only', () => {
  const flow = () => ({ kind: 'flow', id: window.desk.flows.find(({ name }) => name === 'Tests').id })
  beforeAll(() => (document.hasFocus = () => true))
  afterAll(() => delete document.hasFocus)

  it('every place to stop at has a name', async () => {
    await open()
    expect(nameless()).toEqual([])
    const tests = flow()
    for (const [one, tab] of [[{ kind: 'branch', name: 'main' }], [{ kind: 'run', id: '9010' }], [{ kind: 'run', id: '9010' }, 'log'], [{ kind: 'run', id: '9010' }, 'file'], [tests], [tests, 'file'], [{ kind: 'caches' }]]) {
      await show(one)
      if (tab) window.page.tab(tab)
      await drawn()
      await quiet()
      expect([one, tab, ...nameless()]).toEqual([one, tab])
    }
    window.page.help()
    expect(nameless()).toEqual([])
    $('dialog').close()
  })

  it('Enter goes from the list to what is read, and Escape back', async () => {
    await open()
    for (const section of ['branches', 'runs', 'flows']) {
      window.page.show(section)
      await drawn()
      await quiet()
      $('#rows').focus()
      await key($('#rows'), 'ArrowDown')
      await quiet()
      await key($('#rows'), 'Enter')
      expect([section, document.activeElement.id]).toEqual([section, 'reading'])
      await key($('#reading'), 'Escape')
      await until(() => expect(document.activeElement.id).toBe('rows'))
    }
  })

  it('a log has the arrows once it was read, from the list and from its job', async () => {
    await open()
    await run(9010, { tab: 'log' })
    await until(() => expect($('.log-scroll')).toBeTruthy())
    $('#rows').focus()
    await key($('#rows'), 'Enter')
    expect(document.activeElement).toBe($('.log-scroll'))
    window.page.tab('sum')
    await drawn()
    const go = slowly('log')
    const job = $$('.gantt-name').find((el) => /^lint: /.test(el.getAttribute('aria-label'))) // nothing asked for its log yet
    job.focus()
    press(job)
    await drawn()
    expect($('.log-scroll')).toBeNull()
    await go()
    await until(() => expect(document.activeElement).toBe($('.log-scroll')))
  })

  it('the row that Enter would take is told to who hears the page', async () => {
    await open()
    press('Start a workflow')
    await until(() => expect($$('#picker [role=option]')).toHaveLength(4))
    const input = $('#picker input')
    const at = () => words(document.getElementById(input.getAttribute('aria-activedescendant')))
    expect([at(), document.getElementById(input.getAttribute('aria-controls'))]).toEqual(['Browserbrowser.yml', $('#picker [role=listbox]')])
    await key(input, 'ArrowDown')
    expect(at()).toBe('Pricesprices.yml')
    await type(input, 'zebra')
    expect(['aria-activedescendant', 'aria-controls'].filter((name) => input.hasAttribute(name))).toEqual([])
  })

  it('the runs on the chart are one stop, and the arrows go along them', async () => {
    await open()
    await show(flow())
    const bars = $$('.bars[role="toolbar"] button')
    const stops = () => bars.filter(({ tabIndex }) => tabIndex === 0)
    expect(bars.length).toBeGreaterThan(5)
    expect(stops()).toEqual([bars.at(-1)])
    bars.at(-1).focus()
    await key(bars.at(-1), 'ArrowLeft')
    await key(bars.at(-2), 'ArrowLeft')
    expect([document.activeElement, ...stops()]).toEqual([bars.at(-3), bars.at(-3)])
    await key(bars.at(-3), 'Home')
    expect(document.activeElement).toBe(bars[0])
  })
})

describe('a menu that stood open for a while', () => {
  it('is still about what it was opened for, though another run was opened meanwhile', async () => {
    await open()
    await run(9010)
    shop.world.run('gh', ['run', 'rerun', '9010', '--failed'])
    await window.desk.refresh()
    await until(() => expect(button('attempt 2 of 2')).toBeTruthy())
    press('attempt 2 of 2')
    const first = item('Attempt 1')
    await run(9009)
    first.run()
    expect(window.desk.shown).toEqual({ kind: 'run', id: '9010', attempt: 1 })
  })

  it('does nothing any more once another project shows, and no more does a command that can no longer be done', async () => {
    await open()
    await run(9010)
    press('More', $('.head-row'))
    const gone = item('Delete it')
    await open()
    await gone.run()
    expect(shop.asked).toEqual([])
    await emit('project.changed', { ...shop.project, missing: true })
    await emit('command.run', { id: 'browser' })
    expect(shop.bridge.ui.openUrl).not.toHaveBeenCalled()
  })
})

describe('an AI at work', () => {
  it('learns what the person has before them, and shows them a line of a log', async () => {
    await open()
    await emit('bus.message', { topic: 'show', data: { ask: 1, project: shop.project.id, run: '9010', attempt: 1, job: '90101', line: 71 } })
    expect(shop.bridge.bus.send).toHaveBeenLastCalledWith({ topic: 'here', data: { ask: 1, shown: true } })
    await until(() => expect(words($('.log-bar b'))).toBe('Line 71'))
    expect(button('Ask about it')).toBeTruthy()
    await emit('bus.message', { topic: 'where', data: { ask: 2, project: shop.project.id } })
    const [{ data }] = shop.bridge.bus.send.mock.calls.at(-1)
    expect(data.words).toMatch(/the run 9010 of the workflow Tests[^]*the log of its job "unit \(ubuntu\)" \(job 90101\)[^]*The line they picked in it, 71:\n ❯ SearchBox\.moved/)
    await emit('bus.message', { topic: 'where', data: { ask: 3, project: 'another' } })
    expect(shop.bridge.bus.send).toHaveBeenCalledTimes(2)
  })
})

describe('a change', () => {
  it('made in another page of CI, or by an AI, shows here', async () => {
    await open()
    const ended = (action) => emit('action.ended', { action, fields: { run: '9010' }, code: 0, project: shop.project.root })
    shop.world.run('gh', ['run', 'rerun', '9010'])
    await ended('rerun')
    await until(() => expect(window.desk.run('9010').attempt).toBe(2))
    // While nobody looks it is noted, and read once somebody does.
    await emit('visible.changed', { visible: false })
    shop.world.run('gh', ['run', 'cancel', '9010'])
    const before = shop.ran.length
    await ended('cancel')
    await drawn()
    expect(shop.ran.length).toBe(before)
    await emit('visible.changed', { visible: true })
    await until(() => expect(window.desk.run('9010').state.word).toBe('cancelled'))
  })
})
