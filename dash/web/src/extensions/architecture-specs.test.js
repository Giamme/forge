// What a project says it is to do, by its OpenSpec folder: read as any version has it, joined with the code and the tests
// that answer to it, and held against what a comparison brings.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { requirementsAt, specsBetween, standing } from '../../../internal/extensions/builtin/architecture/map/specs.js'
import { codesOf, papersIn, specsOf } from '../../../internal/extensions/builtin/architecture/read/specs.js'
import { Specs } from '../../../internal/extensions/builtin/architecture/view/specs.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

const SPEC = `# orders Specification

## Purpose
Take orders.

## Requirements

### Requirement: Place an order
The shop SHALL take an order.

#### Scenario: SHOP-ORD-001 · A full basket
- **WHEN** it is sent
- **THEN** it is kept

\`\`\`md
### Requirement: Not one
\`\`\`

#### Scenario: An empty basket
- **THEN** it is refused

### Requirement: Cancel an order
The shop SHALL let one go.
`
const PROPOSAL = `# Change: Ship orders

## Why
Nobody gets them.

## What Changes
- \`lib/ship.js\` sends them, called by src/lib/orders.js:4.
- openspec/specs/orders/spec.md says so.
`
const DELTA = `## ADDED Requirements

### Requirement: Ship an order
It SHALL leave.

#### Scenario: SHOP-ORD-009 · Sent
- **THEN** it is gone

## MODIFIED Requirements

### Requirement: Place an order
The shop SHALL take and ship an order.

## RENAMED Requirements
- FROM: \`### Requirement: Cancel an order\`
- TO: \`### Requirement: Let an order go\`
`
const papers = new Map([
  ['openspec/specs/orders/spec.md', SPEC],
  ['openspec/changes/ship/proposal.md', PROPOSAL],
  ['openspec/changes/ship/tasks.md', '## 1. Work\n- [x] 1.1 Write it\n- [ ] 1.2 Test it\n'],
  ['openspec/changes/ship/specs/orders/spec.md', DELTA],
])

describe('the papers', () => {
  it('are found, also in a folder of the project, and of an archive only the names', () => {
    expect(papersIn(['openspec/specs/orders/spec.md', 'api/openspec/changes/ship/tasks.md', 'openspec/changes/archive/2026-01-02-old/proposal.md', 'openspec/coverage/entries.json', 'openspec/config.yaml', 'src/a.js'])).toEqual({
      read: ['api/openspec/changes/ship/tasks.md', 'openspec/coverage/entries.json', 'openspec/specs/orders/spec.md'],
      past: ['2026-01-02-old'],
    })
  })
  it('hold requirements with their scenarios, and what stands in a block of code is none', () => {
    const { caps } = specsOf(papers)
    expect(caps.map(({ id, purpose, requirements }) => [id, purpose, requirements.map(({ id: one, line, end, scenarios }) => [one, line, end, scenarios.map(({ code, name, line: at }) => [code, name, at])])])).toEqual([
      ['orders', 'Take orders.', [['orders/Place an order', 8, 21, [['SHOP-ORD-001', 'A full basket', 11], ['', 'An empty basket', 19]]], ['orders/Cancel an order', 22, 24, []]]],
    ])
  })
  it('of a change say why, what is left to do, what becomes of each requirement and which code it speaks of', () => {
    const [change] = specsOf(papers).changes
    expect([change.id, change.title, change.why, change.names]).toEqual(['ship', 'Ship orders', 'Nobody gets them.', ['lib/ship.js', 'src/lib/orders.js']])
    expect(change.tasks.map(({ text, done, line }) => [text, done, line])).toEqual([['Write it', true, 2], ['Test it', false, 3]])
    expect(change.deltas.map(({ id, delta }) => [id, delta])).toEqual([['orders/Ship an order', 'added'], ['orders/Place an order', 'modified'], ['orders/Let an order go', 'renamed']])
  })
  it('may come with an index of the project’s own, in two forms, and any other file says nothing', () => {
    const lists = (text) => specsOf(new Map([['openspec/specs/orders/spec.md', SPEC], ['openspec/coverage/entries.json', text]])).lists
    expect(lists('[["orders/Place an order","models",["Order"]],["x"],7]')).toEqual([['orders/Place an order', 'models', ['Order']]])
    expect(lists('{"orders/Place an order":["src/a.js"],"version":"1"}')).toEqual([['orders/Place an order', '', ['src/a.js']]])
    expect([lists('{"a":'), lists('null'), lists('"x"')]).toEqual([[], [], []])
    expect([specsOf(new Map()), codesOf(specsOf(papers))]).toEqual([null, ['SHOP']])
  })
})

describe('a project with an openspec folder', () => {
  let repo
  let desk
  let bridge
  const at = async (ref) => desk.state((await desk.resolve(ref)).commit)
  beforeAll(async () => {
    repo = tinyRepo()
    repo.commit(
      {
        'openspec/specs/orders/spec.md': SPEC,
        'openspec/coverage/entries.json': '[["orders/Cancel an order","actions",["src/lib/cancel.js#cancel","Order"]]]',
        'src/lib/orders.js': "import { cancel } from './cancel.js'\nexport const place = () => cancel\n",
        'src/lib/cancel.js': 'export const cancel = () => 1\n',
        'test/orders.test.js': "import { place } from '../src/lib/orders.js'\ntest('SHOP-ORD-001 keeps it', place)\n",
        'docs/orders.md': 'SHOP-ORD-001 is told here too\n',
      },
      'First',
    )
    repo.git('checkout', '-q', '-b', 'ship')
    repo.commit({ ...Object.fromEntries([...papers].filter(([path]) => path.includes('changes/'))), 'src/lib/ship.js': 'export const ship = () => 2\n', 'src/lib/cancel.js': 'export const cancel = () => 3\n', 'src/lib/more.js': 'export const more = 1\n' }, 'Ship')
    const git = gitBridge(repo.folder, manifest)
    bridge = { ...fakeBridge({}).bridge, act: git.act, project: { get: async () => ({ id: 'p1', name: 'shop', root: repo.folder }) }, by: 'Claude Code', signal: new AbortController().signal }
    desk = new Desk(bridge)
    await desk.open()
  }, 30_000)
  afterAll(() => repo.end())

  it('joins a requirement with code by the index, and with the tests that name its scenarios', async () => {
    const { joined } = await desk.specs(await at('main'))
    const [place, cancel] = ['orders/Place an order', 'orders/Cancel an order'].map((id) => joined.all.get(id))
    expect(standing(joined, place)).toMatchObject({ code: [], tests: [{ path: 'test/orders.test.js', line: 2, how: 'named' }], proved: 1 })
    expect(standing(joined, cancel)).toMatchObject({ code: [{ path: 'src/lib/cancel.js', ref: 'src/lib/cancel.js#cancel', how: 'listed' }], tests: [], proved: 0 })
    expect([...joined.others.get(cancel.id)]).toEqual(['Order'])
    const atlas = desk.atlas({ after: await at('main'), name: 'shop' })
    expect(requirementsAt(atlas, joined, atlas.at('src/lib/cancel.js')).map(({ id }) => id)).toEqual([cancel.id])
  })
  it('says what a branch does to it: what of a proposal is built, and what may no longer hold', async () => {
    const both = await desk.between({ from: 'main', to: 'ship' })
    const { added, changed, gone, silent, proposals } = specsBetween(desk.atlas({ ...both, name: 'shop' }), await desk.specs(both.before), await desk.specs(both.after))
    expect([added.map(({ id }) => id), changed, gone]).toEqual([['orders/Ship an order'], [], []])
    expect(silent.map(({ one, files }) => [one.id, files])).toEqual([['orders/Cancel an order', ['src/lib/cancel.js']]])
    expect(proposals).toMatchObject([{ written: true, both: ['src/lib/ship.js'], missing: ['src/lib/orders.js'], extra: ['src/lib/cancel.js', 'src/lib/more.js'], tasks: { done: 1, all: 2 } }])
  })
  it('is told by the tools, which join a requirement with its code too', async () => {
    const tools = toolsOf(new Desks(), { picture: null, shown: async () => false })
    expect(await tools.specs({}, bridge)).toMatch(/3 requirements in 1 capability: 2 are joined|2 requirements in 1 capability/)
    expect(await tools.specs({ of: 'SHOP-ORD-001' }, bridge)).toContain('Named in test/orders.test.js:2')
    expect(await tools.specs({ of: 'ship' }, bridge)).toContain('Tasks: 1 of 2 done.')
    expect(await tools.specs({ of: 'nothing of the kind' }, bridge)).toContain('Nothing that is specified is called')
    expect(await tools.specs({ path: 'src/lib/cancel.js' }, bridge)).toContain('orders/Cancel an order: code in 1 place, no test names it')
    expect(await tools.specs({ branch: 'ship' }, bridge)).toContain('Named, and not changed:\n- src/lib/orders.js')
    expect(await tools.changes({ branch: 'ship' }, bridge)).toContain('Does each still hold?\n- orders/Cancel an order')
    await expect(tools.link_spec({ requirement: 'orders/Place an order', code: ['src/none.js'] }, bridge)).rejects.toThrow('Not in the project: src/none.js')
    await expect(tools.link_spec({ requirement: 'orders', code: ['src/lib/orders.js'] }, bridge)).rejects.toThrow('is a capability')
    expect(await tools.link_spec({ requirement: 'orders/Place an order', code: ['src/lib/orders.js#place'] }, bridge)).toContain('src/lib/orders.js#place (said on the map)')
    expect(await tools.link_spec({ requirement: 'orders/Place an order', code: ['src/lib/orders.js#place'] }, bridge)).toContain('Nothing changed')
    expect(await tools.link_spec({ requirement: 'orders/Place an order', code: ['src/lib/orders.js#place'], drop: true }, bridge)).toContain('No code is joined with it')
  })
  it('stands in a tab of its own, where one finds a requirement and what answers to it', async () => {
    Element.prototype.scrollIntoView ??= () => {}
    const after = await at('ship')
    const el = document.createElement('div')
    const studio = { atlas: desk.atlas({ after, name: 'shop' }), specced: undefined, film: { on: false }, requirement: null, draw: () => tab.draw(), pickRequirement: vi.fn(), peek: vi.fn(), talk: vi.fn() }
    const tab = new Specs(studio, el)
    const drawn = () => (tab.draw(), el.textContent.replace(/\s+/g, ' '))
    expect(drawn()).toContain('Reading the specs.')
    studio.specced = await desk.specs(after)
    expect(drawn()).toMatch(/2 requirements: 2 joined with code, 1 named by a test.*Proposed\s*Ship orders 1 of 2 tasks.*orders1\/2/)
    const row = [...el.querySelectorAll('.row')].find((one) => one.textContent.includes('Place an order'))
    row.click()
    expect(studio.pickRequirement).toHaveBeenCalledWith('orders/Place an order', { show: true })
    studio.requirement = 'orders/Place an order'
    expect(drawn()).toMatch(/The shop SHALL take an order\..*SHOP-ORD-001.*orders\.test\.js/)
    ;[...el.querySelectorAll('.times')].find((one) => one.textContent === 'SHOP-ORD-001').click()
    expect(studio.peek).toHaveBeenCalledWith({ path: 'test/orders.test.js', line: 2 })
    tab.find = 'empty basket'
    expect([...(drawn(), el).querySelectorAll('.row')].map((one) => one.textContent.trim())).toEqual(['Place an order'])
  })
})
