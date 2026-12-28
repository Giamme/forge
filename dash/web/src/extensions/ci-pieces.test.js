// CI in the app's own pages: the sections on a run and on a project, the failed checks that go with a message, and the
// tab on the page of one of forge's runs.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, drawn, emit, forge, key, press, quiet, stage, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
// The one app of this file, though each test begins with modules of its own.
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  get forge() {
    return forge
  },
}))

let shop
const picked = vi.fn(async () => {})
const begin = async (piece, context = {}, options = {}) => {
  app.shop = shop = shopBridge('ci', options)
  shop.bridge.pieces.pick = picked
  Object.assign(app, { heard: {}, hello: { piece, context, settings: {} } })
  document.body.innerHTML = '<div id="app"></div>'
  vi.resetModules()
  await import('../../../internal/extensions/builtin/ci/view/pieces.js')
}
afterEach(() => vi.clearAllTimers())

describe('on a run', () => {
  const section = { slot: 'run.sections', kind: 'section' }
  it('is the checks of its branch, with why one failed and what mends it', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'feat/search' })
    expect(words($('header'))).toBe('feat/search89e6b28Search as the person types')
    await until(() => expect($$('li').map(words)).toEqual(['TestsA test failed: the arrow keys move over what was found1 min 50 s6 h ago']))
    press('Mend it in a run')
    await until(() => expect(shop.bridge.ui.startRun).toHaveBeenCalled())
    const [{ goal, branch, commit }] = shop.bridge.ui.startRun.mock.calls[0]
    expect([branch, commit]).toEqual(['feat/search', '89e6b28a840e6067bc444b4b6ec160d4f24592c8'])
    expect(goal).toMatch(/^Mend the jobs "unit \(ubuntu\)" and "unit \(macos\)" of the workflow Tests\./)
    expect(goal).toContain('It last passed before this commit:\n- 89e6b28 Search as the person types')
    press('Ask why')
    expect(forge.chat.open).toHaveBeenLastCalledWith({ chat: 'mechanic', text: expect.stringContaining('(run 9010, job 90101)') })
    press('Show it in the log')
    expect(shop.bridge.ui.open).toHaveBeenLastCalledWith({ panel: 'ci', context: { run: '9010', job: '90101', step: 5, line: 69 } })
    press($('li button'))
    expect(shop.bridge.ui.open).toHaveBeenLastCalledWith({ panel: 'ci', context: { run: '9010' } })
    press('Open it on GitHub')
    expect(shop.bridge.ui.openUrl).toHaveBeenCalledWith({ url: 'https://github.com/lantern/shop/actions/runs/9010' })
    expect(shop.asked).toEqual([])
  })

  it('says how far one is that runs, and follows the run that is picked', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'chore/deps' })
    expect(words($('li'))).toMatch(/^Testsrunning.*for 4 min/)
    expect($('li .bar').getAttribute('aria-label')).toMatch(/% of its usual time$/)
    await emit('context.changed', { context: { run: 'b', branch: 'forge/b-integration', base: 'feat/checkout' } })
    expect(words($('header'))).toContain('feat/checkout')
    expect(button('Mend it')).toBeUndefined()
    press('Open them')
    expect(shop.bridge.ui.open).toHaveBeenLastCalledWith({ panel: 'ci', context: { branch: 'feat/checkout' } })
    await emit('context.changed', { context: { run: 'c', branch: '', base: 'never/pushed' } })
    expect(words($('#app'))).toBe('Nothing ran on its branch.')
  })

  it('keeps to the run that is picked, also when the answer about the one before comes later', async () => {
    await begin(section, { run: 'a', branch: '', base: 'feat/search' })
    const { act } = shop.bridge
    const does = act.getMockImplementation()
    let go
    const later = new Promise((done) => (go = done))
    act.mockImplementation(async (...args) => {
      const answer = await does(...args)
      if (args[1].branch === 'perf/none') await later
      return answer
    })
    const before = emit('context.changed', { context: { run: 'c', branch: '', base: 'perf/none' } })
    await until(() => expect(act.mock.calls.some(([, fields]) => fields.branch === 'perf/none')).toBe(true))
    await emit('context.changed', { context: { run: 'b', branch: '', base: 'feat/checkout' } })
    go()
    await before
    expect(words($('header'))).toContain('feat/checkout')
  })

  it('reads anew once something was started or cancelled in CI or by an AI', async () => {
    await begin(section, { run: 'a', branch: '', base: 'feat/checkout' })
    shop.world.run('gh', ['run', 'rerun', '9011'])
    await emit('action.ended', { action: 'rerun', fields: { run: '9011' }, project: shop.project.root, code: 0, tool: 'ci__rerun' })
    expect(words($('li'))).toMatch(/^Tests(running|waiting)/)
  })

  it('says why GitHub cannot be asked', async () => {
    await begin(section, { run: 'a', branch: '', base: 'feat/search' }, { mode: 'signed-out' })
    expect(words($('.trouble'))).toMatch(/signed in/)
  })
})

describe('on a project', () => {
  it('is how its main branch stands, by the newest run of each workflow', async () => {
    await begin({ slot: 'project.sections', kind: 'section' }, { project: '/work/shop' })
    expect(words($('header'))).toBe('mainPrices failed, Release waits for approval')
    await until(() => expect($$('li b').map(words)).toEqual(['Browser', 'Prices', 'Release', 'Tests']))
    await until(() => expect(words($$('li')[1])).toContain('1 price differs from the shop that is live'))
    expect(button('Mend it in a run')).toBeTruthy()
  })
})

describe('over a message', () => {
  const provider = { slot: 'composer', kind: 'provider' }
  it('are the checks that fail now, those of the own branch first, and a press attaches one with what its log says', async () => {
    await begin(provider)
    await until(() => expect($$('.pick b').map(words)).toEqual(['1 price differs from the shop that is live', 'A test failed: the arrow keys move over what was found']))
    expect($$('h2').map(words)).toEqual(['On your branch', 'On the others'])
    press($$('.face')[1])
    await until(() => expect(picked).toHaveBeenCalled())
    const { items } = picked.mock.calls.at(-1)[0]
    expect(items).toMatchObject([{ id: '9010', title: 'Tests #296 on feat/search', icon: 'workflow' }])
    expect(items[0].text).toMatch(/^The check Tests #296 failed on feat\/search, at the commit 89e6b28 [^]*TypeError: Cannot read[^]*Places it names: src\/search\/box\.ts:24$/)
  })

  it('go several at once by the keyboard, sharing the room there is', async () => {
    await begin(provider)
    $('fd-search input').focus()
    await key(document.activeElement, 'ArrowDown')
    await key(document.activeElement, ' ')
    await key(document.activeElement, 'ArrowDown')
    await key(document.activeElement, ' ')
    expect(words($('footer'))).toBe('ClearAttach 2')
    picked.mockClear()
    press('Attach 2')
    await until(() => expect(picked).toHaveBeenCalled())
    const { items } = picked.mock.calls[0][0]
    expect(items.map(({ id }) => id)).toEqual(['9009', '9010'])
    expect(items.reduce((n, { text }) => n + text.length, 0)).toBeLessThanOrEqual(7600)
    await key(document.activeElement, 'ArrowUp')
    await key(document.activeElement, 'ArrowUp')
    expect(document.activeElement).toBe($('fd-search input'))
  })

  it('are found by a word, and say when none fails or GitHub cannot be asked', async () => {
    await begin(provider)
    await until(() => expect($$('.pick')).toHaveLength(2))
    $('fd-search').dispatchEvent(new CustomEvent('input', { detail: { value: 'price' } }))
    expect($$('.pick .mono').map(words)).toEqual(['main'])
    await begin(provider, {}, { mode: 'signed-out' })
    expect($('fd-empty').getAttribute('heading')).toMatch(/signed in/)
    shop.world.data.mode = ''
    press('Try again')
    await until(() => expect($$('.pick')).toHaveLength(2))
  })

  it('open in CI where the list is a panel of its own', async () => {
    await begin(null)
    await until(() => expect($$('.pick')).toHaveLength(2))
    expect($('.check')).toBeNull()
    press($$('.face')[0])
    expect(shop.bridge.ui.open).toHaveBeenLastCalledWith({ panel: 'ci', context: { run: '9009' } })
  })
})

// ---- the tab on the page of one of forge's runs

describe('the tab on a run’s page', () => {
  const run = (id, more) => ({ key: id, run_id: id, repo_root: '/work/shop', repo_branch: 'main', goal: `Goal ${id}`, updated: NOW / 1000 - 600, ...more })
  it('is about the branch of that run, and goes along when the page shows another', async () => {
    vi.resetModules()
    await import('../../../internal/extensions/kit/controls.js')
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    stage('ci')
    app.shop = shop = shopBridge('ci', { runs: [run('r1', { repo_branch: 'feat/search' }), run('r2'), run('r3')] })
    shop.world.data.runs.unshift({ ...shop.world.data.runs.find(({ id }) => id === 9011), id: 9950, branch: 'forge/r3-integration' })
    Object.assign(app, { heard: {}, hello: { panel: 'runs', settings: { every: 'only when I refresh' } }, scope: { scope: 'run', run: 'r1' } })
    await import('../../../internal/extensions/builtin/ci/main.js')
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'branch', name: 'feat/search' })
    expect(words($('.top-line'))).toContain('the branch this run began on')
    expect($('fd-pane-key').hasAttribute('closed')).toBe(true)
    await until(() => expect([app.title, app.badge]).toEqual([null, '1']))

    app.scope = { scope: 'run', run: 'r3' }
    await emit('scope.changed', app.scope)
    await drawn()
    expect(window.desk.shown).toEqual({ kind: 'branch', name: 'forge/r3-integration' })
    expect(words($('.top-line'))).not.toContain('the branch this run began on')
    expect(words($('.top-line'))).toContain('Goal r3')

    app.scope = { scope: 'run', run: 'r2' }
    await emit('scope.changed', app.scope)
    expect(window.desk.shown).toEqual({ kind: 'branch', name: 'main' })
    // Where the person has gone on from there, what is read anew leaves them.
    window.page.open({ kind: 'run', id: '9009' })
    await emit('project.changed', shop.project)
    expect(window.desk.shown).toEqual({ kind: 'run', id: '9009' })
  })
})
