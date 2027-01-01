// The page of the OpenSpec extension that runs while nobody has it open, on the made-up shop: which runs and projects show
// something of it, what it answers an AI, and what the bell tells.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { manifest, shopWorld } from './openspec-world.js'
import { app, emit, forge, until } from './page-app.js'

vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

let world
let pieces
let tools
const told = () => world.bridge.ui.notify.mock.calls.map(([what]) => what)
const run = (name) => `run-${name}`
// A call of the app or of an AI has a bridge of its own, which ends with its answer.
const lent = async (does) => {
  let isOver = false
  const call = new Proxy(forge, {
    get(all, name) {
      if (isOver) throw new Error(`${String(name)} was asked for after the answer`)
      return all[name]
    },
  })
  const answer = await does(call)
  isOver = true
  return answer
}
const ask = (tool, input = {}) => lent((call) => tools[tool](input, call))
const states = (piece, rows) => lent((call) => pieces[piece](rows, call))
let n = 0
// begin has the page go over to a shop of its own.
async function begin(before) {
  world?.end()
  app.shop = world = shopWorld()
  world.project = { ...world.project, id: `shop-${++n}` }
  before?.(world)
  await emit('project.changed', world.project)
  await emit('runs.changed', { runs: world.runs.map(({ request: _request, ...row }) => row) })
}

beforeAll(async () => {
  app.shop = world = shopWorld()
  app.hello = { settings: { tell: true } }
  Object.assign(forge, { tools: { handle: (all) => (tools = all) }, pieces: { ...forge.pieces, handle: (all) => (pieces = all), changed: async () => {} } })
  await import('../../../extensions/openspec/background.js')
})
afterAll(() => world.end())

describe('the bell', () => {
  const quiet = () => new Promise((done) => setTimeout(done, 1800))

  it('tells once that a change can be archived, and not of one whose work came in long ago', async () => {
    await begin()
    await until(() => expect(told()).toHaveLength(1))
    expect(told()).toEqual([{ key: 'archive keep-cart-on-failed-payment run-keep-cart-on-failed-payment', title: 'Keep cart on failed payment can be archived', meta: expect.stringMatching(/^Its work is in main\. Archiving it writes /), panel: 'openspec', context: { change: 'keep-cart-on-failed-payment' } }])
    await emit('runs.changed', { runs: world.runs })
    await quiet()
    expect(told()).toHaveLength(1)
  })

  it('tells nothing where somebody turned it off', async () => {
    await emit('settings.changed', { settings: { tell: false } })
    await begin(({ runs }) => runs.forEach((run) => (run.key += '-2')))
    await quiet()
    expect([told(), world.asked]).toEqual([[], []])
    await emit('settings.changed', { settings: { tell: true } })
    await until(() => expect(told()).toHaveLength(1))
  })
})

describe('the app’s own pages', () => {
  it('show something on a run that builds a change, and nothing on any other', async () => {
    await begin(({ runs }) => runs.push({ ...runs[1], key: 'run-footer', run_id: 'footer', goal: 'Mend the footer', request: 'Mend the footer' }))
    const rows = ['search-while-typing', 'cancel-an-order', 'footer'].map((name) => ({ run: run(name) }))
    expect(await states('of-run', rows)).toEqual([{ text: 'Its change', title: 'Open Search while typing in OpenSpec' }, { text: 'Its change', title: 'Open cancel-an-order in OpenSpec' }, null])
    expect(await states('run-section', rows)).toEqual([{}, {}, null])
    expect(await states('project-section', [{ project: 'shop' }])).toEqual([{}])
  })

  it('show nothing in a project without OpenSpec, and no git is asked there', async () => {
    await begin(({ remove }) => remove('openspec'))
    expect(await states('of-run', [{ run: run('search-while-typing') }])).toEqual([null])
    expect(await states('project-section', [{ project: 'shop' }])).toEqual([null])
    expect(world.asked).toEqual([])
  })
})

describe('the Writer’s questions', () => {
  it('are answered once it goes on in that talk, also while nobody has the page open', async () => {
    await begin()
    const questions = [{ question: 'Who gets a mail for a gift?', options: [{ title: 'Who ordered it' }, { title: 'Who gets it' }] }]
    for (const [talk, change] of [['t1', 'add-gift-cards'], ['t2', 'save-several-addresses']]) await tools.ask({ change, questions }, { ...world.bridge, talk, by: 'Writer' })
    const waits = async () => (await world.bridge.store.get({ key: 'writer', scope: 'project' })).value.asks.filter(({ done }) => !done).map(({ change }) => change)
    const began = { chat: 'writer', talk: 't1', running: true, at: Date.now() + 1000 }
    await emit('chat.changed', { ...began, project: '/home/ada/another' })
    expect(await waits()).toEqual(['add-gift-cards', 'save-several-addresses'])
    await emit('chat.changed', { ...began, project: world.root })
    expect(await waits()).toEqual(['save-several-addresses'])
  })
})

describe('the tools for an AI', () => {
  it('are those of the manifest', () => expect(Object.keys(tools).sort()).toEqual(Object.keys(manifest.tools).sort()))

  it('say where each change stands, with what its run has ticked', async () => {
    await begin()
    const said = await ask('changes')
    expect(said).toMatch(/^Shop is on main: 6 open changes, 6 specs, 2 archived changes\.\n\nWaits for the person\n- keep-cart-on-failed-payment: In main, to archive\. 5 of 5 tasks done\. It changes cart and payments\.\n- show-prices-with-tax: Built, to take in\. 8 of 8 tasks done\./)
    expect(said).toMatch(/- search-while-typing: Being built, \d+m\d\ds\. 5 of 9 tasks done\./)
    expect(said).toContain('- add-gift-cards: Being written, no tasks yet. It changes orders.')
    expect(said).toMatch(/Archived, the newest first\n- \d{4}-\d\d-\d\d-cancel-an-order\n/)
  })

  it('give a change by its name or by words of it, to the letter', async () => {
    const said = await ask('change', { change: 'discount' })
    expect(said).toMatch(/^add-discount-codes, in openspec\/changes\/add-discount-codes\nReady to build\. 3 requirements in 2 specs, 7 tasks\. Nobody committed 5 files of it yet\./)
    expect(said).toContain('MODIFIED:\n### Requirement: Order total\nThe total of an order SHALL be')
    expect(said).toContain('- add-gift-cards: Order total')
    expect(said).toContain('- [ ] 1.1 Accept a code with its percentage and last day')
    await expect(ask('change', { change: 'add-' })).rejects.toThrow('Several open changes are called like add-. The open ones: add-discount-codes, add-gift-cards')
    await expect(ask('change', { change: 'nothing' })).rejects.toThrow('There is no open change nothing.')
    await expect(ask('change', { change: 'cancel-an-order' })).rejects.toThrow(/^cancel-an-order is archived: its files are in openspec\/changes\/archive\//)
  })

  it('say what a run did of its change, also of one that is archived', async () => {
    const said = await ask('run', { change: 'search-while-typing' })
    expect(said).toContain('Tests, by the scenarios’ names, on the branch of its run: 2 of 3')
    expect(said).toContain('A typing mistake: NO TEST HAS THIS NAME')
    expect(said).toContain('Its tasks, 5 of 9 ticked')
    expect(await ask('run', { run: run('cancel-an-order') })).toMatch(/and its work is in main\. Its own checks passed\. The change is archived, in openspec\/changes\/archive\//)
    await expect(ask('run', { run: 'no-such' })).rejects.toThrow('Forge has no run no-such in this project. The newest: ')
    await expect(ask('run', {})).rejects.toThrow('Say which')
    await expect(ask('run', { change: 'add-gift-cards' })).rejects.toThrow('No run of forge was about add-gift-cards yet.')
  })

  it('ask the page that the person has before them, and leave them a notice where there is none', async () => {
    const { send } = world.bridge.bus
    expect(await ask('selection')).toBe('The person does not have the OpenSpec page of this project before them.')
    expect(await ask('show', { spec: 'orders' })).toBe('The person has a notice with a key that opens it.')
    expect(world.bridge.ui.open.mock.calls).toEqual([[{ panel: 'openspec', context: { spec: 'orders' } }]])
    send.mockImplementation(async ({ topic, data }) => void setTimeout(() => emit('bus.message', { topic: 'here', data: { ask: data.ask, ...(topic === 'where' ? { words: 'Before the person is the spec orders.' } : { shown: true }) } })))
    expect(await ask('selection')).toBe('Before the person is the spec orders.')
    expect(await ask('show', { change: 'discount', requirement: 'Valid codes' })).toBe('It is before the person now.')
    expect(send.mock.calls.at(-1)[0].data.what).toEqual({ change: 'add-discount-codes', requirement: 'Valid codes' })
    await expect(ask('show', { spec: 'nothing' })).rejects.toThrow('There is no spec nothing. There are: accounts, cart')
    await expect(ask('show', {})).rejects.toThrow('Say one of the two')
  })

  it('read again what somebody wrote since', async () => {
    world.put('openspec/changes/send-a-receipt/proposal.md', '# Change: Send a receipt by mail\n\n## Why\nPeople ask for it.\n')
    await emit('files.changed', {})
    expect(await ask('changes')).toContain('- send-a-receipt (“Send a receipt by mail”): Being written, no tasks yet.')
  })

  it('say so in a project that has no specs, and never run openspec', async () => {
    expect(world.asked.filter(([name]) => name === 'check' || name === 'archive')).toEqual([])
    await begin(({ remove }) => remove('openspec'))
    await expect(ask('changes')).rejects.toThrow('Shop does not use OpenSpec')
    world.project = null
    await expect(ask('changes')).rejects.toThrow('No project is picked')
  })
})
