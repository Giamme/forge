// The CI extension's page on a repository that is large, slow or odd: what lies behind the newest hundred of anything,
// runs of hundreds of jobs, logs that are more than the app takes, and runs nobody thought of. The page itself is tested
// in ci-page.test.js.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { add, ago, around, bad, crowd, flows, good, hex, HOUR, isoAt, many, own, RED, step } from './ci-runs.js'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, drawn, emit, forge, item, last, press, quiet, stage, type, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

let shop
let n = 0
// open is the page of another project. before changes its repository first.
async function open(before = () => {}, options = {}) {
  Object.assign(window.page.kept, { folded: {}, times: false, wrap: true })
  window.page.narrow({ only: null, mine: false })
  window.desk.section = 'branches'
  window.page.words = { branches: '', runs: '', flows: '' }
  window.page.sought = ''
  app.shop = shop = shopBridge('ci', { project: { id: `large${++n}`, name: 'shop', root: '/work/shop' }, ...options })
  before(shop.world.data)
  await emit('project.changed', shop.project)
  await quiet()
}
const show = async (one, how) => {
  window.page.open(one, how)
  await drawn()
  await quiet()
}
const run = (id, how) => show({ kind: 'run', id: String(id) }, how)
const list = async (section) => {
  window.page.show(section)
  await quiet()
}
// later has time pass, here and in the invented repository.
const later = (ms) => {
  vi.setSystemTime(NOW + ms)
  shop.world.now = (text = true) => (text ? isoAt(NOW + ms) : NOW + ms)
}
const search = async (value) => {
  await type($('#find input'), value)
  await quiet()
}
const names = () => $$('#rows .row').map((el) => words($('b', el)))
const under = (title) => $$('#rows [role=group]').filter((el) => el.getAttribute('aria-label') === title).flatMap((el) => $$('.row b', el).map(words))
const part = (title) => $$('section').find((el) => $('h2, h3', el) && words($('h2, h3', el)).startsWith(title))
const stands = () => words($('.stand [role=heading]'))
const ran = (action) => shop.bridge.act.mock.calls.filter(([name]) => name === action).map(([, fields]) => fields)

beforeAll(async () => {
  stage('ci')
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(app, { hello: { panel: 'ci', settings: { every: 'only when I refresh', tell: 'mine that fail' } }, openers: [{ extension: 'github' }] })
  app.shop = shop = shopBridge('ci', { project: null })
  await import('../../../internal/extensions/builtin/ci/main.js')
})
beforeEach(() => {
  vi.setSystemTime(NOW)
  app.menu = null
  forge.chat.open.mockClear()
  document.activeElement?.blur()
})

// ---- what lies behind the newest hundred

describe('the main branch', () => {
  it('is judged by its own runs, however many others there are, with the first few that fail', async () => {
    await open((data) => {
      crowd(data)
      flows(data, 12)
      add(data, ...many(12, (i) => ({ flow: `Part ${i}`, at: ago(20 + i), jobs: i < 9 ? RED : own(['build', 1, good]) })))
    })
    expect(stands()).toBe('10 workflows fail on main') // with Prices, which fails in the usual ones
    expect($$('.stand-why .todo')).toHaveLength(3)
    // One of them has the key that counts.
    expect($$('.stand-why [data-variant=primary]').map(words)).toEqual(['Mend it in a run'])
    press('Show the other 7')
    await until(() => expect($$('.stand-why .todo')).toHaveLength(10))
  })

  it('is not said to be well before its own runs were read', async () => {
    await open((data) => crowd(data))
    let go
    const { act } = shop.bridge
    const does = act.getMockImplementation()
    const waits = new Promise((done) => (go = done))
    act.mockImplementation(async (action, fields) => {
      const answer = await does(action, fields)
      if (action === 'runs-branch') await waits
      return answer
    })
    emit('project.changed', { ...shop.project, id: `large${++n}` })
    await until(() => expect(window.desk.runs.length).toBeGreaterThan(90))
    await drawn()
    expect([!!$('.stand .wait'), !!$('.stand [role=heading]')]).toEqual([true, false])
    go()
    await quiet()
    expect(stands()).toBe('Prices fails on main')
  })

  it('is not said to pass where its last runs were cancelled or left out', async () => {
    const says = async (...ends) => {
      await open((data) => {
        flows(data, ends.length)
        data.runs = []
        add(data, ...ends.map((ended, i) => ({ flow: `Part ${i}`, at: ago(2 + i), ...(ended && { ended }) })))
      })
      return [stands(), words($('.stand-title span span'))]
    }
    expect(await says(null, null, null)).toEqual(['main passes', 'All 3 workflows passed, the last 2 h ago.'])
    expect(await says('cancelled', null, null)).toEqual(['main passes', '2 of 3 workflows passed, the last 3 h ago. Part 0 has no result.'])
    expect(await says(null, 'skipped', 'cancelled', null, null)).toEqual(['main passes', '3 of 5 workflows passed, the last 2 h ago. The other 2 have no result.'])
    expect(await says('cancelled')).toEqual(['main has no result', 'Part 0 ended without one.'])
    expect(await says('cancelled', 'skipped')).toEqual(['main has no result', 'Part 0 and Part 1 ended without one.'])
  })
})

describe('a branch', () => {
  it('counts as gone only where GitHub has none of its name, however many there are', async () => {
    await open((data) => {
      data.branches.push(...many(150, (i) => ({ name: `a/${String(i).padStart(3, '0')}`, sha: hex(i), at: ago(900), title: `Old ${i}`, by: 'june' })), { name: 'zeta', sha: hex(999), at: ago(2), title: 'Far down the alphabet', by: 'okan' })
      add(data, { branch: 'zeta', sha: hex(999), at: ago(2), jobs: RED }, { branch: 'was/there', sha: hex(998), at: ago(3) })
    })
    expect(under('Failed')).toContain('zeta')
    press($$('.group').find((el) => words(el).startsWith('Tags, and branches that are gone')))
    await drawn()
    expect(under('Tags, and branches that are gone')).toContain('was/there')
    expect(under('Tags, and branches that are gone')).not.toContain('zeta')
    // One that is not among those that were read is found by a part of its name, or by the words of its newest commit.
    await search('a/149')
    await until(() => expect(names()).toEqual(['a/149']))
    await search('down the alphabet')
    expect(words($('#rows .row'))).toMatch(/^zeta.*Far down the alphabet/)
  })

  it('stands as its newest runs say, not as an old one that somebody opened by its number', async () => {
    let old
    await open((data) => {
      crowd(data)
      flows(data, 1)
      ;[, , old] = add(data, { branch: 'feat/old', sha: hex(77), at: ago(0.04) }, { flow: 'Part 0', branch: 'feat/old', sha: hex(77), at: ago(500) }, { flow: 'Part 0', branch: 'feat/old', sha: hex(77), at: ago(900), jobs: RED })
    })
    await run(old)
    expect(words($('.top .pill'))).toBe('Failed')
    expect(window.desk.branch('feat/old').state.word).toBe('passed')
    await show({ kind: 'branch', name: 'feat/old' }) // where all of its runs are read
    expect(window.desk.branch('feat/old').state.word).toBe('passed')
  })

  it('of a fork is read further back by its own name', async () => {
    await open((data) => {
      crowd(data)
      add(data, ...many(130, (i) => ({ branch: 'patch-1', fork: 'june/shop', by: 'june', event: 'pull_request', sha: hex(500 + i), at: ago(10 + i), title: `Try ${i}` })))
    })
    await show({ kind: 'branch', name: 'june:patch-1' })
    await until(() => expect($$('.commit')).toHaveLength(100))
    expect(words($('#reading .foot'))).toBe('Read further back') // GitHub counts those of every branch of this name
    press('Read further back')
    await until(() => expect($$('.commit')).toHaveLength(130))
    await quiet()
    expect($('#reading .foot')).toBeNull()
  })

  it('says it when the runs before those of late could not be read', async () => {
    await open((data) => {
      crowd(data)
      add(data, { branch: 'feat/old', sha: hex(77), at: ago(0.04), title: 'The newest' }, { branch: 'feat/old', sha: hex(78), at: ago(900), title: 'Long ago' })
    })
    shop.world.data.mode = 'offline'
    await show({ kind: 'branch', name: 'feat/old' })
    expect($$('.commit')).toHaveLength(1)
    await until(() => expect(words($('#reading'))).toContain('GitHub cannot be reached'))
    shop.world.data.mode = null
    press('Try again', $('#reading'))
    await until(() => expect($$('.commit')).toHaveLength(2))
    await quiet()
    expect(words($('#reading'))).not.toMatch(/reached|Read further/)
  })
})

describe('the lists', () => {
  it('have every workflow, and find one by its name', async () => {
    await open((data) => flows(data, 130))
    expect($$('.home h2').map(words).at(-1)).toBe('Workflows134')
    press('Show all 134')
    await until(() => expect($$('.home .flow')).toHaveLength(134))
    await list('flows')
    await search('part 129')
    expect(names()).toEqual(['Part 129'])
  })

  it('narrow to what failed, or to the person’s own, among all there is and not only the newest', async () => {
    await open((data) => {
      crowd(data, 250)
      add(data, { title: 'Red since long', branch: 'feat/long', sha: hex(5), at: ago(1000), jobs: RED }, { title: 'Mine from last month', branch: 'feat/mine', sha: hex(6), by: 'mira', at: ago(800) })
    })
    await list('runs')
    expect(words($('.foot'))).toMatch(/^100 of 3\d\d runsRead further back$/)
    press('Narrow the list')
    item('Failed').run()
    await until(() => expect(names()).toContain('Red since long'))
    expect(names()).not.toContain('Mine from last month')
    expect(shop.ran.filter((line) => /actions\/runs\?.*status=failure/.test(line))).toHaveLength(1)
    press('Narrow the list')
    item('Mine').run()
    press('Without failed')
    await until(() => expect(names()).toContain('Mine from last month'))
    expect(names().some((name) => /^One of many/.test(name))).toBe(false)
    press('Without mine')
    await drawn()
    press('Read further back')
    await until(() => expect(words($('.foot'))).toMatch(/^200 of/))
  })

  it('know a run, a job, a workflow or a branch that somebody pasted, and say where a link is about another place', async () => {
    await open()
    const { url } = shop.world
    await search(`${url}/actions/runs/9009`)
    expect([names(), $$('.foot').length]).toEqual([['Open the run 9009'], 0])
    press($('#rows .row'))
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'run', id: '9009' })
    const job = window.desk.jobs(window.desk.run('9009')).value.find(({ state }) => state.bad)
    await search(`${job.url}#step:5:3`)
    expect(words($('#rows .row'))).toBe(`Open the run 9009at its job ${job.id}`)
    press($('#rows .row'))
    await until(() => expect([window.desk.tab, window.page.log.job]).toEqual(['log', job.id]))
    await search(`${url}/actions/workflows/browser.yml`)
    press($('#rows .row'))
    await until(() => expect(words($('.top h1'))).toBe('Browser'))
    await search('')
    await list('runs')
    await search('feat/checkout')
    expect(names()[0]).toBe('Show the branch feat/checkout')
    await search('9009000')
    expect(names()).toEqual([])
    await search('#90090001')
    expect(names()).toEqual(['Open the run 90090001'])
    await search('https://github.com/else/where/actions/runs/12345678')
    expect([$('#left fd-empty').getAttribute('heading'), $('#left fd-empty').getAttribute('description')]).toEqual(['That is another repository', 'The link is about else/where.'])
  })
})

describe('what waits or runs', () => {
  const GATE = own(['build', 1, good], ['to production', 1, good, { after: ['build'], gate: 'production' }])

  it('since long shows, though a hundred newer runs came since', async () => {
    let waits
    await open((data) => {
      crowd(data)
      ;[waits] = add(data, { title: 'Waits since last week', branch: 'feat/a', sha: hex(1), at: ago(150), jobs: GATE, gates: { production: { who: ['mira'] } } }, { title: 'Runs since yesterday', branch: 'feat/b', sha: hex(2), at: ago(30), jobs: own(['build', 1, around(step(90 * 3600, ['It is slow.']))]) })
    })
    expect($$('b', part('Waits for somebody')).map(words)).toContain('Waits since last week')
    expect($$('b', part('Runs now')).map(words)).toContain('Runs since yesterday')
    const row = $$('.todo').find((el) => words(el).startsWith('Waits since last week'))
    await until(() => expect(button('Approve', row)).toBeTruthy())
    press('Approve', row)
    await until(() => expect(last()).toContain(`actions/runs/${waits}/pending_deployments`))
  })

  it('is seen to have ended, though no list names it any more', async () => {
    let id
    await open((data) => ([id] = add(data, { title: 'Still goes on', branch: 'feat/b', sha: hex(2), at: ago(0.01), jobs: own(['build', 1, around(step(600, ['It is slow.']))]) })))
    expect(window.desk.run(id).state.word).toBe('running')
    later(HOUR)
    add(shop.world.data, ...many(120, (i) => ({ title: `Newer ${i}`, branch: `new/${i}`, sha: hex(7000 + i), at: isoAt(NOW + HOUR / 2 + i * 1000) })))
    await window.desk.refresh()
    await quiet()
    expect(window.desk.run(id).state.word).toBe('passed')
    expect(words($('.home'))).not.toContain('Still goes on')
  })

  it('since it was tried again says so by that time, and not by when it first ran', async () => {
    await open((data) => add(data, { title: 'Once more', branch: 'feat/a', sha: hex(1), before: [{ at: ago(72), jobs: RED }], at: ago(0.25), jobs: own(['train', 9_000_000, good, { machine: 'gpu-a100' }]) }))
    expect(words($$('.todo').find((el) => words(el).startsWith('Once more')))).toContain('waiting for a machine for 15 min')
  })

  it('at five environments is one part with a row for each, and one key for those the person may open', async () => {
    let id
    await open((data) => {
      const places = ['staging', 'eu', 'us', 'asia', 'production']
      ;[id] = add(data, { title: 'To five places', branch: 'v2', jobs: own(['build', 1, good], ...places.map((name) => [`to ${name}`, 1, good, { after: ['build'], gate: name }])), gates: Object.fromEntries(places.map((name, i) => [name, { who: i % 2 ? ['mira'] : ['tobias'] }])) })
    })
    await run(id)
    await until(() => expect($$('.gate')).toHaveLength(1))
    expect(words($('.gate h2'))).toBe('It waits for 5 environments')
    expect($$('.gate-rows li').map((el) => [words($('b', el)), $$('button', el).length])).toEqual([['staging', 0], ['eu', 2], ['us', 0], ['asia', 2], ['production', 0]])
    press('Approve both')
    await until(() => expect(shop.asked).toHaveLength(1))
    expect(JSON.parse(last().split(' <<< ')[1])).toMatchObject({ environment_ids: [2, 4], state: 'approved' })
  })

  it('to be let in is asked for once, for all that the same commit began', async () => {
    let first
    await open((data) => {
      const held = { branch: 'patch-1', fork: 'newcomer/shop', by: 'newcomer', sha: hex(51), event: 'pull_request', held: true, title: 'Mend a word' }
      ;[first] = add(data, { ...held, at: ago(1) }, { ...held, flow: 'Browser', at: ago(1.0001) }, { ...held, sha: hex(50), at: ago(30) })
    })
    const row = $$('.todo').find((el) => words(el).startsWith('Mend a word'))
    expect(words(row)).toContain('newcomer is new here: 2 workflows wait to be let in · an older one waits too')
    await run(first)
    expect(words($('.gate h2'))).toBe('It waits to be let in')
    // It never ran, so there is nothing to run again, and no time that it took.
    expect([button('Run again'), /took/.test(words($('.top')))]).toEqual([undefined, false])
    press('Let all 2 in')
    await until(() => expect(shop.asked).toHaveLength(2))
    expect(shop.asked.map((line) => /runs\/(\d+)\/approve/.exec(line)[1])).toEqual([String(first), String(first + 1)])
  })
})

describe('a workflow', () => {
  it('whose runs all wait has none that passed or failed yet, and no chart of how long they took', async () => {
    await open((data) => {
      flows(data, 1)
      add(data, ...many(3, (i) => ({ flow: 'Part 0', branch: `wait/${i}`, sha: hex(60 + i), at: ago(0.1 + 0.1 * i), jobs: own(['train', 9_000_000, good, { machine: 'gpu-a100' }]) })))
    })
    await show({ kind: 'flow', id: window.desk.flows.find(({ name }) => name === 'Part 0').id })
    expect(words($('.rate'))).toBe('None of its last 3 runs has passed or failed.')
    expect([$$('#pane .bars').length, $$('.run-rows .todo').length]).toEqual([0, 3])
  })

  it('is not said never to have run when its runs could not be read', async () => {
    await open((data) => {
      crowd(data)
      flows(data, 1)
    })
    shop.world.data.mode = 'offline'
    await show({ kind: 'flow', id: window.desk.flows.find(({ name }) => name === 'Part 0').id })
    await until(() => expect(words($('#reading'))).toContain('GitHub cannot be reached'))
    expect(words($('#reading'))).not.toContain('It has not run yet')
    shop.world.data.mode = null
    press('Try again', $('#reading'))
    await until(() => expect(words($('#reading'))).toContain('It has not run yet.'))
  })

  it('is started on a branch that GitHub is asked for, and it says so when GitHub cannot be', async () => {
    await open((data) => data.branches.push(...many(150, (i) => ({ name: `a/${String(i).padStart(3, '0')}`, sha: hex(i), at: ago(900), title: `Old ${i}`, by: 'june' }))))
    await show({ kind: 'flow', id: '102' })
    press('Start', $('.head-row'))
    await until(() => expect(button('On the branch main')).toBeTruthy())
    press('On the branch main')
    const seek = (value) => type($('#start fd-popover input, #start [popover] input') ?? $$('#start input').at(-1), value)
    await seek('a/149')
    await until(() => expect($$('#start [role=option]').map(words)).toEqual(['a/149']))
    shop.world.data.mode = 'offline'
    await seek('b/7')
    await until(() => expect(words($('#start'))).toContain('GitHub could not be asked for more'))
    expect(words($('#start'))).not.toContain('Nothing has these words')
  })
})

describe('since when it fails', () => {
  it('is found however long ago it last passed', async () => {
    let ids_
    await open((data) => {
      crowd(data)
      flows(data, 1, () => 'Nightly')
      ids_ = add(data, ...many(61, (i) => ({ flow: 'Nightly', event: 'schedule', sha: hex(600 + i), title: `Night ${i}`, at: ago(24 * (i + 1)), jobs: i < 60 ? RED : own(['build', 1, good]) })))
    })
    await run(ids_[0])
    await until(() => expect(words(part('Since when'))).toContain('It failed 60 times in a row'))
    expect(words(part('Since when'))).toMatch(/It last passed here .*22 Oct/)
    const [link] = $$('button', part('Since when'))
    press(link)
    await quiet()
    expect(window.desk.shown.id).toBe(String(ids_[60]))
  })

  it('says at least how long where the answer does not reach back to the last that passed', async () => {
    let first
    await open((data) => {
      crowd(data)
      flows(data, 1, () => 'Nightly')
      ;[first] = add(data, ...many(130, (i) => ({ flow: 'Nightly', event: 'schedule', sha: hex(600 + i), title: `Night ${i}`, at: ago(24 * (i + 1)), jobs: RED })))
    })
    await run(first)
    await until(() => expect(words(part('Since when'))).toMatch(/It failed all of the last \d+ times, since .* at least/))
  })
})

// ---- runs of hundreds of jobs

describe('a run of 256 jobs', () => {
  const SYSTEMS = ['ubuntu', 'macos', 'windows', 'arm']
  const isRed = (i) => i % 19 === 5
  const matrix = () => own(['lint', 1, good], ...many(256, (i) => [`test (${SYSTEMS[i % 4]}, shard ${(i >> 2) + 1} of 64)`, 1 + (i % 9), isRed(i) ? bad(i % 2 ? 'the arrow keys do not move' : 'a second press makes two orders') : good]))
  const reds = many(256, isRed).filter(Boolean).length

  it('has those of one kind in a line that opens, with the ones that failed first', async () => {
    let id
    await open((data) => ([id] = add(data, { title: 'A large matrix', jobs: matrix() })))
    await run(id)
    await until(() => expect($$('.why h3').map(words)).toEqual(expect.arrayContaining(['the arrow keys do not move', 'a second press makes two orders'])))
    const [family] = $$('.gantt-row[data-family]')
    expect([$$('.gantt-row[data-family]').length, words(family)]).toEqual([1, expect.stringContaining(`test${reds} of 256 failed`)])
    const inside = () => $$('.gantt-row[data-in]')
    expect(inside()).toHaveLength(reds)
    expect(inside().every((el) => $('fd-lamp', el).getAttribute('state') === 'red')).toBe(true)
    press(`Show the other ${256 - reds}`, $('.gantt'))
    await until(() => expect(inside()).toHaveLength(256))
    press($('button', family))
    await until(() => expect(inside()).toHaveLength(0))
  })

  it('that still goes says how many have ended, and keeps in sight that one failed', async () => {
    let id
    await open((data) => ([id] = add(data, { title: 'A large matrix', at: ago(0.25), jobs: own(...many(256, (i) => [`test (${i})`, 1 + i * 10, i === 3 ? bad('It is wrong') : good])) })))
    await run(id)
    await until(() => expect($$('.gantt-row[data-family]')).toHaveLength(1))
    const [family] = $$('.gantt-row[data-family]')
    expect(words(family)).toMatch(/^test ?1 failed, (8\d) of 256 ended/)
    expect([$('fd-lamp', family).getAttribute('state'), $('.ran', family).dataset.lamp]).toEqual(['red', 'amber'])
  })

  it('has a field that finds one of them, beside the log', async () => {
    let id
    await open((data) => ([id] = add(data, { title: 'A large matrix', jobs: matrix() })))
    await run(id, { tab: 'log' })
    await until(() => expect($$('.jobs .job[data-family]')).toHaveLength(1))
    await type($('.jobs fd-search input'), 'windows, shard 64')
    expect($$('.jobs .job').map(words)).toEqual([expect.stringContaining('test (windows, shard 64 of 64)')])
    press($('.jobs .job'))
    await until(() => expect(words($('.job-pick'))).toBe('test (windows, shard 64 of 64)'))
    await type($('.jobs fd-search input'), 'solaris')
    expect(words($('.jobs'))).toBe('No job has these words.')
  })

  it('asks for the notes of all jobs at once, and shows one that many have a single time', async () => {
    let id
    const note = { out: 'failure', notes: [{ path: 'src/sky.ts', line: 41, title: '', message: 'dusk is not defined' }] }
    await open((data) => ([id] = add(data, { title: 'Notes', jobs: own(...many(90, (i) => [`unit (${i})`, 1, around(step(5, ['##[error]dusk is not defined'], note))])) })))
    await run(id)
    await until(() => expect(part('Notes')).toBeTruthy())
    expect($$('.notes li').map((el) => words($('p', el)))).toEqual(['dusk is not defined'])
    expect([ran('notes').length, ran('notes-all').length]).toEqual([0, 1])
  })
})

describe('what a run leaves behind', () => {
  it('is all there, however much it is', async () => {
    let id
    await open((data) => ([id] = add(data, { title: 'Packs it all', leaves: many(140, (i) => [`report-${i}`, 1000 * (i + 1)]) })))
    await run(id)
    await until(() => expect(part('What it left behind')).toBeTruthy())
    expect($$('.files li', part('What it left behind'))).toHaveLength(8)
    press('Show all 140')
    await until(() => expect($$('.files li', part('What it left behind'))).toHaveLength(140))
  })

  it('and the caches: all of them count, and the size is what GitHub says', async () => {
    await open((data) => {
      data.caches = many(230, (i) => ({ id: 9000 + i, key: `npm-${i}`, ref: i % 2 ? 'refs/heads/main' : `refs/pull/${i}/merge`, size: (400 - i) * 200_000, at: ago(i) }))
    })
    await show({ kind: 'caches' })
    expect(words($('#reading h2'))).toMatch(/^230 caches, 1\d(\.\d)? GB$/)
    expect(words($('#reading .sum'))).toContain('There is more than that now, so some will go soon.')
    expect($$('#reading .files li')).toHaveLength(230)
    expect(words($('#reading .files li'))).toContain('pull request #0')
    press('Delete npm-0')
    await until(() => expect(last()).toBe('gh api --hostname github.com --method DELETE repos/lantern/shop/actions/caches/9000'))
  })
})

// ---- logs

describe('a log', () => {
  const logOf = async (steps) => {
    let id
    await open((data) => ([id] = add(data, { title: 'Writes a lot', jobs: own(['build', 1, around(...steps)]) })))
    await run(id, { tab: 'log' })
    const job = window.desk.jobs(window.desk.run(id)).value[0]
    await until(() => expect(window.desk.log(job).value).toBeTruthy())
    return { id, job, log: () => window.desk.log(job).value }
  }
  const wide = (count) => ({ line: 'It goes on and on and says nothing. ', wide: 28, times: count }) // about 1 KB each

  it('that is more than one answer of the app holds is read in parts, and is whole', async () => {
    const { job, log } = await logOf([step(60, [wide(6000)]), step(5, ['no member named dusk', '##[error]Process completed with exit code 2.'], { out: 'failure' })])
    expect(log().hole).toBeNull()
    expect(log().lines.filter(({ text }) => text.startsWith('It goes on'))).toHaveLength(6000)
    expect(log().lines.at(-1).text).toBe('Cleaning up orphan processes')
    expect(['log', 'log-part'].map((action) => ran(action).filter((fields) => fields.job === job.id).length)).toEqual([1, 1])
    expect($('.log-part')).toBeNull()
  })

  it('that is far too much has its beginning and its end, says so, and reads on', async () => {
    const { log } = await logOf([step(60, [wide(20_000)]), step(5, ['no member named dusk', '##[error]Process completed with exit code 2.'], { out: 'failure' })])
    expect(log().hole).toBeTruthy()
    expect(log().lines.at(-1).text).toBe('Cleaning up orphan processes')
    expect(words($('.log-part'))).toMatch(/^\d+(\.\d)? MB of 2\d(\.\d)? MB$/)
    const before = log().lines.length
    $('ci-log').onward()
    await until(() => expect(log().lines.length).toBeGreaterThan(before))
    for (let i = 0; i < 4 && log().hole; i++) {
      const { length } = log().lines
      $('ci-log').onward()
      await until(() => expect(log().lines.length).not.toBe(length))
    }
    expect([log().hole, log().lines.filter(({ text }) => text.startsWith('It goes on')).length]).toEqual([null, 20_000])
  })

  it('that is far too much has what its failed step wrote in the middle of it, as the step wrote it', async () => {
    const wrote = ['\u001b[31mno member named dusk\u001b[39m in Sky', "grep -c '^[[:space:]]' sky.txt", '##[error]Process completed with exit code 2.']
    const { log } = await logOf([step(60, [wide(9000)]), step(5, wrote, { out: 'failure' }), ['Keep the notes', 60, [wide(9000)], { always: true }]])
    expect(log().hole).toBeTruthy()
    const { from, to } = log().parts.find((part) => part.step.state.bad)
    expect(log().lines.slice(from, to).map(({ raw }) => raw)).toEqual(['Run make', 'make', '', ...wrote.slice(0, 2), 'Process completed with exit code 2.'])
  })

  it('with a line that is thousands of letters long shows its beginning, and copies all of it', async () => {
    const long = `${'x'.repeat(12_000)}.ts:4:2: far to the right`
    let id
    await open((data) => ([id] = add(data, { jobs: own(['build', 1, bad(long)]) })))
    await run(id)
    await until(() => expect($('.why .glass')).toBeTruthy())
    expect(words($('.why .glass')).length).toBeLessThan(1500)
    expect(words($('.why .log-rest'))).toMatch(/^… 11,\d{3} more letters$/)
    press('Show in the log')
    await until(() => expect($('button.log-rest')).toBeTruthy())
    press($('button.log-rest'))
    await until(() => expect(shop.bridge.ui.copy).toHaveBeenCalledWith({ text: expect.stringContaining(long) }))
  })

  it('finds words thousands of times, and says so as a person writes numbers', async () => {
    const { job } = await logOf([step(20, [{ line: 'warning number {i}', times: 3000 }])])
    window.page.seek('warning number')
    await until(() => expect(words($('.log-count'))).toBe('1 of 3,000'))
    expect(words($('.job-pick'))).toBe(job.name)
  })

  it('that GitHub keeps no longer is said to be gone, once and without a key that cannot help', async () => {
    let id
    await open((data) => ([id] = add(data, { at: ago(24 * 95), jobs: RED, forgotten: true })))
    await run(id)
    await until(() => expect(words($('.why'))).toContain('GitHub no longer has its log. It keeps them for 90 days as a rule.'))
    expect(button('Show in the log')).toBeUndefined()
    window.page.tab('log')
    await until(() => expect($('.log-pane fd-empty')?.getAttribute('heading')).toBe('GitHub no longer has this log'))
  })
})

// ---- runs nobody thought of

describe('a run', () => {
  const opened = async (more, before = () => {}) => {
    let id
    await open((data) => {
      before(data)
      ;[id] = add(data, more)
    })
    await run(id)
    return id
  }
  const menu = () => {
    press('More', $('.head-row'))
    return app.menu.filter(Boolean).map(({ title }) => title)
  }

  it('without a branch says its commit in place of one', async () => {
    await opened({ branch: null, event: 'workflow_run', sha: hex(0xabc), title: 'After the others' })
    expect($('.top-line .branch')).toBeNull()
    expect(menu().some((title) => title.startsWith('Show the branch'))).toBe(false)
    await list('runs')
    await search('After the others')
    expect(words($('#rows .row'))).toMatch(/commit 0000000/)
  })

  it('of the merge queue says which pull request it tried', async () => {
    await opened({ branch: `gh-readonly-queue/main/pr-31-${hex(9)}`, event: 'merge_group', title: 'Merge pull request #31', jobs: RED })
    expect(words($('.top-line .branch'))).toBe('#31 in the merge queue')
    expect($$('.facts h3').map(words)).toContain('Pull request')
    await until(() => expect($('.why footer')).toBeTruthy())
    expect($$('button').map(words).some((name) => name.startsWith('Switch to'))).toBe(false) // there is no such branch to go to
    press($('.top-line .branch'))
    await quiet()
    expect(words($('.top h1'))).toBe('Pull request #31 in the merge queue')
  })

  it('of a workflow without a name is called by the file', async () => {
    const path = '.github/workflows/no-name.yml'
    await opened({ flow: path, title: 'Says nothing' }, (data) => data.workflows.push({ id: 2001, name: path, path, state: 'active' }))
    expect(words($('.head-row .what'))).toMatch(/^no-name\.yml ?#/)
    await list('flows')
    expect(names()).toContain('no-name.yml')
  })

  it('that GitHub could not begin names the mistake with its line, and what mends it', async () => {
    const path = '.github/workflows/broken.yml'
    await opened({ flow: 'Broken', title: path, ended: 'startup_failure', jobs: undefined }, (data) => {
      data.workflows.push({ id: 2002, name: 'Broken', path, state: 'active' })
      data.flows.broken = 'name: Broken\non:\n  push\njobs:\n  build:\n    runs-on: ubuntu-latest\n   steps:\n      - run: npm ci\n'
    })
    await until(() => expect(words($('.why'))).toContain(`There is a mistake in ${path}`))
    expect(words($('.why'))).toMatch(/7.*its indent fits nothing above it/)
    press('Mend it in a run')
    await until(() => expect(shop.bridge.ui.startRun).toHaveBeenCalled())
    const [{ goal }] = shop.bridge.ui.startRun.mock.calls.at(-1)
    expect(goal).toContain(path)
    expect(goal).toMatch(/[Ll]ine 7/)
    // The list of runs calls it by the words of its commit, for its own title is only the file.
    expect(words($('.top h1'))).not.toContain('.github')
  })

  it('that waits for days says so in days, and what machine it asks for', async () => {
    await opened({ at: ago(72), jobs: own(['train', 9_000_000, good, { machine: 'gpu-a100' }]) })
    expect(words($('.notice'))).toBe('No machine took train for 3 days. It asks for one called gpu-a100.')
  })

  // The app refuses what is longer than it takes, so each menu, question, notice and file here has to cut its words.
  it('with names as long as GitHub lets them be has each menu, question and notice', async () => {
    const branch = `feat/${'long-'.repeat(48)}end`
    const [flow, job] = [`Flow ${'f'.repeat(190)}`, `unit ${'j'.repeat(190)}`]
    const places = ['one', 'two'].map((name) => `${name}-${'p'.repeat(190)}`)
    const title = 'T'.repeat(250)
    let [failed, waits] = []
    await open((data) => {
      data.branches.push({ name: branch, sha: hex(70), at: ago(1), title, by: 'mira' })
      data.workflows.push({ id: 2005, name: flow, path: '.github/workflows/long.yml', state: 'active' })
      ;[failed, waits] = add(data, { flow, branch, sha: hex(70), title, jobs: own([job, 1, bad('no such lamp')]) }, { flow, branch: 'v2', sha: hex(71), title, jobs: own(['build', 1, good], ...places.map((name, i) => [`put ${i}`, 1, good, { after: ['build'], gate: name }])), gates: Object.fromEntries(places.map((name) => [name, { who: ['mira'] }])) })
    })
    const menus = (...all) => all.forEach(([name, from]) => press(name, from))
    await run(failed)
    menus(['Run again'], ['More', $('.head-row')], [$('.repo')], ['Narrow the list'])
    press('Switch to its branch')
    expect(forge.terminal.open).toHaveBeenLastCalledWith({ line: `git fetch origin; git switch ${branch}`, title: expect.stringMatching(/^Switch to feat\/long-.*…$/) })
    window.page.tab('log')
    await until(() => expect($('ci-log')).toBeTruthy())
    $('.jobs .job').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    press('More for this log')
    item('Save it as a file').run()
    expect(shop.bridge.ui.save).toHaveBeenLastCalledWith({ name: expect.stringMatching(/^flow-f+\.log$/), data: expect.any(Blob) })
    await show({ kind: 'branch', name: branch })
    menus(['More', $('.head-row')])
    await show({ kind: 'flow', id: '2005' })
    menus(['More', $('.head-row')])

    await run(waits)
    await until(() => expect(button('Refuse')).toBeTruthy())
    press('Tell me when it ends')
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenCalled())
    shop.bridge.ui.prompt.mockResolvedValueOnce({ value: null })
    await window.page.answer(window.desk.run(waits), window.desk.waits(window.desk.run(waits)).value, false)
    expect(shop.bridge.ui.prompt).toHaveBeenCalledTimes(1)
    shop.bridge.ui.toast.mockClear()
    press('Approve both')
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenLastCalledWith({ title: expect.stringMatching(/^It goes on to one-p+/), lamp: 'green' }))
  })

  it('of a workflow whose file is gone still leads to the other runs of it', async () => {
    await opened({ flow: 'Long gone', title: 'The last of its kind' }, (data) => add(data, { flow: 'Long gone', title: 'The one before', at: ago(30) }))
    press('Long gone', $('.head-row'))
    await quiet()
    expect(words($('.top'))).toContain('Its file is gone')
    expect($$('.run-rows .todo b').map(words)).toEqual(['The last of its kind', 'The one before'])
  })
})
