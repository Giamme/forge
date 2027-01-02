// What the OpenSpec extension shows in the app's own pages, each part from its own module, on the made-up shop: the tab on a
// run's page, the sections on a run and on a project, and what goes with a message.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { shopWorld } from './openspec-world.js'
import { $, $$, app, button, drawn, emit, forge, key, nameless, press, stage, type, until, words } from './page-app.js'

vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ get forge() { return window.forgeOfTests } }))

let world
const asked = (name) => world.bridge.ui[name].mock.calls.map(([what]) => what)
const settled = () => until(() => {
  if ($$('.wait').length) throw new Error('still reading')
})
window.forgeOfTests = forge
let n = 0
// begin is a shop of its own, changed by before.
function begin(before) {
  world?.end()
  app.shop = world = shopWorld()
  world.project = { ...world.project, id: `shop-${++n}` }
  before?.(world)
}
beforeEach(() => document.activeElement?.blur())
afterAll(() => world?.end())

describe('the tab on a run’s page', () => {
  const figures = () => $$('.figure').map((el) => `${words($('b', el))} ${words($('span', el))}`)
  const foot = () => words($('#reading > .fd-caption:last-child'))
  async function open(run, before) {
    begin(before)
    app.scope = { scope: 'run', run }
    if (n === 1) {
      stage('openspec', '<body></body>')
      await import('../../../extensions/openspec/run.js')
    } else await emit('project.changed', world.project)
    await settled()
  }
  const turn = async (run) => {
    app.scope = { scope: 'run', run }
    await emit('scope.changed', app.scope)
    await settled()
  }

  it('says which scenarios have a test, which tasks are ticked, and how its own checks went', async () => {
    await open('run-show-prices-with-tax')
    expect(figures()).toEqual(['3 of 3 scenarios with a test', '8 of 8 tasks ticked', 'Passed the run’s own checks'])
    expect($$('tbody tr').map(words)).toEqual(['A shirt in the listtests/tax.test.ts:4', 'No address yettests/tax.test.ts:8', 'Two ratestests/tax.test.ts:12'])
    expect([$$('aside li').length, $$('aside li[data-done]').length]).toEqual([8, 8])
    expect(foot()).toBe('The specs stay as they are for now. Once this run is in main, archiving the change writes them.')
    press('Open the change')
    expect(asked('open')).toEqual([{ panel: 'openspec', context: { change: 'show-prices-with-tax' } }])
    expect(nameless()).toEqual([])
  })

  it('follows a run that is at work, and goes along to another run', async () => {
    await turn('run-search-while-typing')
    expect(figures()).toEqual(['2 of 3 scenarios with a test', '5 of 9 tasks ticked'])
    expect([words($('.lacks')), foot()]).toEqual(['No test has this name', expect.stringMatching(/^The run is at work, so what is lacking may still come/)])
    // What the run brings together next is on its branch with the next news of it.
    world.git('switch', '-q', `forge/${world.runs.find(({ key: id }) => id === 'run-search-while-typing').run_id}-integration`)
    world.put('tests/typing.test.ts', "it('A typing mistake', () => {})\n")
    world.git('add', 'tests')
    world.git('commit', '-qm', 'more')
    world.git('switch', '-q', 'main')
    await emit('runs.changed', { runs: world.runs })
    await until(() => expect(figures()[0]).toBe('3 of 3 scenarios with a test'))

    await turn('run-cancel-an-order')
    expect([figures()[0], foot()]).toEqual(['1 of 1 scenario with a test', expect.stringMatching(/^The change was archived on .*What it says is in the specs/)])
  })

  it('has the same once the work is in the branch and the run’s own branches are gone', async () => {
    await open('run-keep-cart-on-failed-payment')
    const before = figures()
    for (const branch of world.git('branch', '--list', 'forge/*', '--format=%(refname:short)').split('\n')) world.git('branch', '-qD', branch)
    await emit('runs.changed', { runs: world.runs })
    await drawn()
    await settled()
    expect([figures(), foot()]).toEqual([before, 'The work is in main. The specs stay as they are until the change is archived.'])
  })

  it('asks for a test that a run left out once it is done, and never where the page only reads', async () => {
    const isDone = ({ runs }) => runs.forEach((run) => run.key === 'run-search-while-typing' && Object.assign(run, { at_work: null, counts: { MERGED: 3 }, task_statuses: run.task_statuses.map(({ id }) => ({ id, status: 'MERGED' })), verification_status: 'FAIL', final_review: 'PASS' }))
    await open('run-search-while-typing', isDone)
    expect([figures()[2], button('Ask for one')]).toEqual(['Failed the run’s own checks', undefined])
    await open('run-search-while-typing', (one) => {
      isDone(one)
      one.runs.forEach((run) => run.verification_status === 'FAIL' && (run.verification_status = 'PASS'))
    })
    press('Ask for one')
    expect(asked('startRun')).toEqual([{ goal: expect.stringContaining('A typing mistake'), after: 'run-search-while-typing' }])
  })

  it('says so where there is no change, where it is gone, and where there are no specs', async () => {
    await open('run-show-prices-with-tax', ({ runs }) => runs.push({ ...runs[1], key: 'run-other', run_id: 'other', goal: 'Mend the footer', request: 'Mend the footer' }))
    await turn('run-other')
    expect(words($('h1'))).toBe('This run builds no change')
    press('See the open changes')
    expect(asked('open')).toEqual([{ panel: 'openspec', context: { show: 'changes' } }])
    await turn('run-nobody-knows')
    expect(words($('h1'))).toBe('The run is not there')

    world.remove('openspec/changes/show-prices-with-tax')
    await emit('files.changed', {})
    await turn('run-show-prices-with-tax')
    await until(() => expect(foot()).toBe('This is how the change stood on the branch of the run. It is not in openspec/ any more.'))
    expect([figures()[0], button('Open the change')]).toEqual(['3 of 3 scenarios with a test', undefined])

    await open('run-show-prices-with-tax', ({ move }) => move('openspec', 'away'))
    expect(words($('h1'))).toBe('This project has no specs')
  })
})

describe('in the app’s own pages', () => {
  // Each of them is a page of its own, whose modules begin anew.
  async function open(hello, before) {
    vi.resetModules()
    begin(before)
    Object.assign(app, { heard: {}, hello, scope: { scope: null } })
    stage('openspec', '<body><div id="app"></div></body>')
    await import('../../../extensions/openspec/pieces.js')
    await settled()
  }

  it('a run has its change, with the tests and the tasks, and leads to both', async () => {
    await open({ piece: { id: 'run-section', slot: 'run.sections', kind: 'section' }, context: { run: 'run-search-while-typing' } })
    expect([words($('header')), $$('.about p').map(words)]).toEqual(['Search while typingBeing built', ['2 of 3 scenarios have a test', '5 of 9 tasks ticked']])
    press('See which')
    press('Search while typing')
    expect(asked('open')).toEqual([{ panel: 'of-run', context: { run: 'run-search-while-typing' } }, { panel: 'openspec', context: { change: 'search-while-typing' } }])
    await emit('context.changed', { context: { run: 'run-cancel-an-order' } })
    await settled()
    expect(words($('header'))).toBe('Cancel an orderArchived')
  })

  it('a project has its changes, what waits for somebody first', async () => {
    await open({ piece: { id: 'project-section', slot: 'project.sections', kind: 'section' }, context: { project: 'shop' } })
    expect($$('.change-row').map(words)).toEqual(['Show prices with taxBuilt, to take in', 'Keep cart on failed paymentIn main, to archive', expect.stringMatching(/^Search while typingBeing built, /), 'Add discount codesReady to build', 'Save several addressesReady to build', 'Add gift cardsBeing written'])
    expect(words($('footer small'))).toBe('6 specs, 2 archived')
    press($('.change-row'))
    press('Open OpenSpec')
    expect(asked('open').map(({ context }) => context)).toEqual([{ change: 'show-prices-with-tax' }, { show: 'changes' }])
  })

  const provider = { piece: { id: 'attach', slot: 'composer', kind: 'provider' }, context: null }
  const picks = () => world.bridge.pieces.pick.mock.calls.map(([{ items }]) => items)
  const faces = () => $$('.face b').map(words)
  const find = async (text) => {
    await type($('fd-search input'), text)
    await drawn()
  }

  it('a message takes a requirement with the letter of its file', async () => {
    await open(provider)
    expect($$('h2').map(words)).toEqual(['Open changes', 'Requirements'])
    await find('order total')
    expect(faces()).toEqual(['Add discount codes', 'Add gift cards', 'Order total'])
    press($$('.face')[2])
    expect(picks()).toEqual([[{ id: 'requirement orders Order total', title: 'Order total', icon: 'book-open', text: expect.stringMatching(/^From openspec\/specs\/orders\/spec\.md:\n\n### Requirement: Order total\n/) }]])
    expect(nameless()).toEqual([])
  })

  it('and several with one key, each as long as there is room for', async () => {
    await find('')
    for (const name of ['Add discount codes', 'Show prices with tax']) press($$('.pick').find((el) => words($('b', el)) === name).querySelector('.check'))
    await drawn()
    press('Attach 2')
    const items = picks().at(-1)
    expect(items.map(({ id }) => id)).toEqual(['change add-discount-codes', 'change show-prices-with-tax'])
    expect(items.reduce((all, { text }) => all + text.length, 0)).toBeLessThanOrEqual(7600)
    expect(items[0].text).toMatch(/^The OpenSpec change “Add discount codes”, in openspec\/changes\/add-discount-codes\. Ready to build\./)
    press('Clear', $('footer'))
    await drawn()
    expect($('footer')).toBeNull()
  })

  it('goes from the field into what it found and back with the arrows, and Space takes one of several', async () => {
    const field = $('fd-search input')
    field.focus()
    await key(field, 'ArrowDown')
    expect(document.activeElement).toBe($('.face'))
    await key(document.activeElement, ' ')
    expect($$('.pick[data-on]')).toHaveLength(1)
    await key(document.activeElement, 'ArrowUp')
    expect(document.activeElement).toBe(field)
  })

  it('a long one is cut, and says where the rest is', async () => {
    await open(provider, ({ put }) => put('openspec/changes/add-gift-cards/proposal.md', `# Change: Add gift cards\n\n## Why\n${'People ask for them. '.repeat(600)}\n`))
    await find('gift')
    press($('.face'))
    const [[{ text }]] = picks()
    expect([text.length <= 7600, text.endsWith('\n… The rest is in openspec/changes/add-gift-cards.')]).toEqual([true, true])
  })

  it('a project without specs says so', async () => {
    await open(provider, ({ remove }) => remove('openspec'))
    expect($('fd-empty').getAttribute('heading')).toBe('This project has no specs')
  })
})
