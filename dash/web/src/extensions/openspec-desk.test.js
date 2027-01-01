// A whole project as the OpenSpec extension's pages see it: a made-up shop on the disk, with the branches that forge's runs
// left in it, read by the extension's own actions. No page.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { archivedIn, faultsIn } from '../../../extensions/openspec/desk/command.js'
import { Desk } from '../../../extensions/openspec/desk/desk.js'
import { Folder } from '../../../extensions/openspec/desk/folder.js'
import { linesFor, testsIn } from '../../../extensions/openspec/desk/tests.js'
import { scenariosOf } from '../../../extensions/openspec/desk/work.js'
import { fits, lacksOf, settingsOf, SPEC_DRIVEN, wayFor, wayOf } from '../../../extensions/openspec/read/ways.js'
import { shopWorld } from './openspec-world.js'

let world
beforeAll(() => {
  world = shopWorld()
})
afterAll(() => world.end())

const opened = async (one = world) => {
  const desk = new Desk(one.bridge)
  await desk.begin(one.project)
  return desk
}
const settled = async (read) => {
  for (let entry = read(); ; entry = read()) {
    await entry.work
    if (read() === entry) return entry
  }
}

describe('the folder', () => {
  it('has the changes, the specs and the archive, each with its files', async () => {
    const found = await new Folder(world.bridge).look()
    expect([...found.open.keys()]).toEqual(['add-discount-codes', 'add-gift-cards', 'keep-cart-on-failed-payment', 'save-several-addresses', 'search-while-typing', 'show-prices-with-tax'])
    expect([...found.open.get('add-gift-cards').files.keys()]).toEqual(['proposal.md', 'specs/orders/spec.md'])
    expect([...found.past.keys()]).toEqual(['2026-11-02-first-version', '2026-12-03-cancel-an-order'])
    expect(found.specs.get('orders')).toBe('specs/orders/spec.md')
    expect([found.config, found.schemas, found.whole]).toEqual(['config.yaml', [], true])
  })

  it('is there or is not', async () => {
    world.move('openspec', 'elsewhere')
    expect(await new Folder(world.bridge).look()).toEqual({ missing: true })
    const desk = await opened()
    expect([desk.missing, desk.ready, desk.changes.size]).toEqual([true, true, 0])
    world.move('elsewhere', 'openspec')
    await desk.look()
    expect([desk.missing, desk.changes.size]).toEqual([false, 6])
  })

  it('is listed in parts where it has more than one listing holds', async () => {
    world.most = 20
    const found = await new Folder(world.bridge).look()
    expect([found.open.size, found.past.size, found.whole]).toEqual([6, 2, false])
    expect([...found.open.get('add-discount-codes').files.keys()]).toContain('specs/discounts/spec.md')
    const desk = await opened()
    expect((await settled(() => desk.old('2026-12-03-cancel-an-order'))).value.specs.map(({ spec }) => spec)).toEqual(['orders'])
    expect((await settled(() => desk.history('orders'))).value.map(({ name }) => name)).toEqual(['cancel-an-order', 'first-version'])
    world.most = 2000
  })

  it('reads a file once for each time that somebody wrote it', async () => {
    const desk = await opened()
    const before = desk.changes.get('save-several-addresses')
    world.read.length = 0
    await desk.look()
    expect(world.read).toEqual([])
    expect(desk.changes.get('save-several-addresses')).toBe(before)
    const text = world.text('openspec/changes/add-gift-cards/proposal.md')
    world.put('openspec/changes/add-gift-cards/proposal.md', `${text}\nMore.\n`)
    await desk.look()
    expect(world.read).toEqual(['changes/add-gift-cards/proposal.md'])
    expect(desk.changes.get('save-several-addresses')).toBe(before)
    world.put('openspec/changes/add-gift-cards/proposal.md', text)
  })

  // A project with a hundred changes has hundreds of files, and a call for each takes a second.
  it('reads many files in one go where git has them as they are here, and the others one by one', async () => {
    const mine = shopWorld()
    const pathOf = (name) => `changes/${name}/proposal.md`
    const textOf = (name) => `# ${name}\n\n## Why\nSomebody asked for it: “${name}”.\n\n- [ ] One\n`
    const names = Array.from({ length: 60 }, (_, i) => `plan-${i}`)
    for (const name of names) mine.put(`openspec/${pathOf(name)}`, textOf(name))
    mine.git('add', 'openspec/changes')
    mine.git('commit', '-q', '-m', 'Many plans')
    mine.git('config', 'core.autocrlf', 'true')
    mine.put(`openspec/${pathOf('plan-1')}`, textOf('plan-1').replace('[ ]', '[x]')) // as long as before
    mine.put(`openspec/${pathOf('plan-2')}`, textOf('plan-2').replaceAll('\n', '\r\n')) // nothing new to git
    mine.put(`openspec/${pathOf('plan-new')}`, textOf('plan-new'))
    mine.git('add', '--renormalize', `openspec/${pathOf('plan-2')}`)
    expect(mine.git('status', '--porcelain', '--', 'openspec/changes/plan-2')).toBe('')
    const desk = await opened(mine)
    expect(mine.read.toSorted()).toEqual([pathOf('plan-1'), pathOf('plan-2'), pathOf('plan-new')])
    const wrong = [...names, 'plan-new'].filter((name) => desk.folder.text(pathOf(name)) !== mine.text(`openspec/${pathOf(name)}`))
    expect(wrong).toEqual([])
    expect(desk.changes.size).toBe(67)
    // The next look asks for none of them again.
    mine.read.length = mine.asked.length = 0
    await desk.look()
    expect([mine.read, mine.asked.filter(([action]) => action === 'texts')]).toEqual([[], []])
    // Without git it reads them all the same.
    mine.bridge.act = async () => {
      throw Object.assign(new Error('there is no git'), { kind: 'unavailable' })
    }
    const other = await opened(mine)
    expect([other.changes.size, mine.read.length > 90]).toEqual([67, true])
    mine.end()
  })
})

describe('the project', () => {
  it('says where each change stands, by its files, the runs and git', async () => {
    const desk = await opened()
    expect(Object.fromEntries([...desk.changes.values()].map((one) => [one.name, [desk.stand(one).group, desk.stand(one).word]]))).toEqual({
      'add-discount-codes': ['ready', 'Ready to build'],
      'add-gift-cards': ['written', 'Being written'],
      'keep-cart-on-failed-payment': ['waits', 'In main'],
      'save-several-addresses': ['ready', 'Ready to build'],
      'search-while-typing': ['built', 'Being built'],
      'show-prices-with-tax': ['waits', 'Built'],
    })
    expect(desk.tree.branch).toBe('main')
    expect([...desk.tree.left].filter((path) => !path.startsWith('changes/add-discount-codes/'))).toEqual([])
    expect(desk.tree.left.has('changes/add-discount-codes/tasks.md')).toBe(true)
    expect(desk.runsOf('show-prices-with-tax').map(({ key }) => key)).toEqual(['run-show-prices-with-tax'])
  })

  it('has the work of a run from its branch, with nothing checked out', async () => {
    const desk = await opened()
    const change = desk.changes.get('show-prices-with-tax')
    const [run] = desk.runsOf(change.name)
    expect(change.count).toEqual({ all: 8, done: 0 })
    const { value } = await settled(() => desk.work(change, { run }))
    expect([value.where, value.change.count]).toEqual(['branch', { all: 8, done: 8 }])
    const names = scenariosOf(value.change, desk.spec).map(({ scenario }) => [scenario.name, value.tests.get(scenario.name).map(({ path }) => path)])
    expect(Object.fromEntries(names)).toMatchObject({ 'No address yet': ['tests/tax.test.ts'], 'Two rates': ['tests/tax.test.ts'] })
    expect(names.filter(([, places]) => !places.length)).toEqual([])
    // One that is at work has a part of it: what is brought together already.
    const search = desk.changes.get('search-while-typing')
    const begun = (await settled(() => desk.work(search, { run: desk.runsOf(search.name)[0] }))).value
    expect(begun.change.count).toEqual({ all: 9, done: 5 })
    expect(scenariosOf(begun.change, desk.spec).map(({ scenario }) => scenario.name).filter((name) => !begun.tests.get(name).length)).toEqual(['A typing mistake'])
    expect(world.git('status', '--porcelain', '--', 'src', 'tests')).toBe('')
  })

  it('has the work of a change that landed from the files here', async () => {
    const desk = await opened()
    const change = desk.changes.get('keep-cart-on-failed-payment')
    const { value } = await settled(() => desk.work(change, { run: desk.stand(change).run }))
    expect([value.where, value.commits]).toEqual(['here', []])
    expect([...value.tests.values()].filter((places) => places.length).length).toBeGreaterThan(0)
  })

  it('knows what the archive did to a spec, and the files that a change speaks of', async () => {
    const desk = await opened()
    const { value } = await settled(() => desk.history('orders'))
    expect(value.map(({ name, deltas }) => [name, deltas.map((one) => one.name)])).toEqual([['cancel-an-order', ['Cancelling an order']], ['first-version', ['Order total', 'Order number']]])
    const { places } = desk.changes.get('add-discount-codes')
    expect(places).toEqual(['src/discounts.ts', 'src/checkout.tsx', 'src/orders.ts'])
    desk.there(places)
    await settled(() => desk.works.get(`there ${places.join('\n')}`))
    expect([...desk.there(places)]).toEqual(['src/checkout.tsx', 'src/orders.ts'])
  })

  it('draws again for what is new, and for nothing else', async () => {
    let drawn = 0
    const desk = new Desk(world.bridge, { draw: () => drawn++ })
    await desk.begin(world.project)
    const change = desk.changes.get('show-prices-with-tax')
    const work = () => desk.work(change, { run: desk.runsOf(change.name)[0] })
    await settled(work)
    drawn = 0
    work()
    await new Promise((done) => setTimeout(done, 20))
    expect(drawn).toBe(0)
  })
})

describe('openspec itself', () => {
  it('is asked once for each state of a change, and what it says counts', async () => {
    const desk = await opened()
    const change = desk.changes.get('add-gift-cards')
    world.asked.length = 0
    await Promise.all([desk.ask(change), desk.ask(change)])
    await desk.ask(change)
    expect(world.asked).toEqual([['check', { change: 'add-gift-cards' }]])
    expect(desk.faults(change)).toEqual([])
    const { openspec } = world
    world.openspec = (args) => ({ stdout: JSON.stringify({ items: [{ id: args[1], valid: false, issues: [{ level: 'ERROR', path: 'orders/spec.md', message: 'no good', line: 7 }] }] }), stderr: '', code: 1 })
    world.put('openspec/changes/add-gift-cards/notes.md', 'A note.\n')
    await desk.look()
    await desk.ask(desk.changes.get('add-gift-cards'))
    expect(desk.faults(desk.changes.get('add-gift-cards'))).toEqual([{ level: 'error', says: 'No good', path: 'specs/orders/spec.md', line: 7 }])
    world.openspec = openspec
    world.remove('openspec/changes/add-gift-cards/notes.md')
  })

  it('can be missing: the page goes by the same rules then', async () => {
    const { openspec } = world
    world.openspec = null
    const desk = await opened()
    const change = desk.changes.get('add-discount-codes')
    await desk.ask(change)
    expect([desk.command.missing, desk.faults(change)]).toEqual([true, []])
    world.asked.length = 0
    await desk.ask(change)
    expect(world.asked).toEqual([])
    world.openspec = openspec
  })

  it('archives a change only once the person says so', async () => {
    const own = shopWorld()
    try {
      const desk = await opened(own)
      own.answer = 'no'
      expect(await desk.command.archive('keep-cart-on-failed-payment')).toEqual({ cancelled: true })
      own.answer = 'yes'
      const said = await desk.command.archive('keep-cart-on-failed-payment')
      expect(said.to).toMatch(/^\d{4}-\d\d-\d\d-keep-cart-on-failed-payment$/)
      await desk.look()
      expect(desk.changes.has('keep-cart-on-failed-payment')).toBe(false)
      expect(desk.past[0].name).toBe('keep-cart-on-failed-payment')
      expect([...desk.tree.left].filter((path) => path.startsWith('specs/')).sort()).toEqual(['specs/cart/spec.md', 'specs/payments/spec.md'])
      expect(await desk.command.archive('nothing-here')).toEqual({ refused: 'Change \'nothing-here\' not found.', fix: '' })
    } finally {
      own.end()
    }
  })

  it('is read whatever it prints around its answer', () => {
    expect(faultsIn({ stdout: 'Note: a new version is there\n{"items":[{"issues":[{"level":"WARNING","path":"proposal.md","message":"short\\nmore"}]}]}' })).toEqual([{ level: 'warning', says: 'Short', path: 'proposal.md', line: 0 }])
    expect(faultsIn({ stdout: '', stderr: 'unknown' })).toBe(null)
    expect(archivedIn({ code: 1, stdout: '{"archive":null,"status":[{"message":"It is refused.","fix":"Mend it."}]}' })).toEqual({ refused: 'It is refused.', fix: 'Mend it.' })
    expect(archivedIn({ code: 1, stdout: '', stderr: '✖ Error: no such change\n' })).toEqual({ refused: 'Error: no such change', fix: '' })
    expect(archivedIn({ code: 0, stdout: 'done' }).refused).toBe('done')
  })
})

describe('the name of a scenario in a test', () => {
  const found = (name, text) => testsIn(text.split('\n').map((line, i) => `a.test\0${i + 1}\0${line}`).join('\n'), [name]).get(name).map(({ line }) => line)

  it('is found as each language writes it', () => {
    for (const line of ["test('Code in time', () => {", 'def test_code_in_time(self):', 'func TestCodeInTime(t *testing.T) {', 'void codeInTime() {', 'fn code_in_time() {', '  it "Code in time" do', 'Scenario: Code in time', 'class CodeInTimeTest {']) expect([line, found('Code in time', line)]).toEqual([line, [1]])
    expect(found('Code in time', "test(\n  'Code in\\\n   time',")).toEqual([2])
    expect(found('Code in time', 'decode in time')).toEqual([])
    expect(found('Code in time', 'encodeInTimes')).toEqual([])
  })

  it('has to be all of what a test is called where it is short', () => {
    expect(found('Too many', "test('Too many', () => {")).toEqual([1])
    expect(found('Too many', 'test_too_many():')).toEqual([1])
    expect(found('Too many', '// there are too many of them')).toEqual([])
    expect(found('Too many', "test('says it has too many things', () => {")).toEqual([])
  })

  it('can be a code that stands for it', () => {
    expect(found('SHOP-ORD-001 The total is rounded once', "test('SHOP-ORD-001: rounds', () => {")).toEqual([1])
    expect(found('SHOP-ORD-001 The total is rounded once', "test('SHOP-ORD-0012: other', () => {")).toEqual([])
  })

  it('goes to git in a way that git takes', () => {
    expect(linesFor(['What does it cost? (10%)', '…'])).toBe('What[^[:alnum:]]*does[^[:alnum:]]*it[^[:alnum:]]*cost[^[:alnum:]]*10')
    expect(linesFor([])).toBe('')
  })
})

describe('a way of working of a project’s own', () => {
  const text = `name: small
version: 1
description: >
  artifacts: are not here
artifacts:
  - id: brief
    generates: brief.md
    description: What and why
    instruction: |
      - id: not-this
        generates: nor-this.md
  - id: steps
    generates: "steps/*.md" # several
    requires:
      - brief
apply:
  requires: [steps]
  tracks: steps/*.md
`
  it('is read from its schema', () => {
    const way = wayOf(text, 'small')
    expect(way).toMatchObject({ name: 'small', papers: [{ id: 'brief', file: 'brief.md', after: [], about: 'What and why', says: '- id: not-this\n  generates: nor-this.md' }, { id: 'steps', file: 'steps/*.md', after: ['brief'], says: '' }], needs: ['steps'], tracks: 'steps/*.md' })
    expect(lacksOf(way, ['brief.md']).map(({ id }) => id)).toEqual(['steps'])
    expect(lacksOf(way, ['steps/one.md'])).toEqual([])
    expect(fits('specs/**/*.md', 'specs/a/b/spec.md') && fits('specs/**/*.md', 'specs/a.md') && !fits('*.md', 'a/b.md')).toBe(true)
    expect(settingsOf('# ours\nschema: "small" # since May\n').way).toBe('small')
    expect(wayFor(['steps/one.md'], [SPEC_DRIVEN, way])).toBe(way)
    expect(wayFor(['proposal.md'], [SPEC_DRIVEN, way])).toBe(SPEC_DRIVEN)
    expect(wayOf('name: nothing\n', 'nothing')).toBe(null)
  })

  it('says when a change is whole, and where its tasks are', async () => {
    const own = shopWorld()
    try {
      own.put('openspec/schemas/small/schema.yaml', text)
      own.put('openspec/config.yaml', 'schema: small\n')
      own.put('openspec/changes/new-look/brief.md', '# A new look\n\nIt is old.\n')
      const desk = await opened(own)
      expect(desk.stand(desk.changes.get('new-look'))).toMatchObject({ group: 'written', says: 'Still to come: steps/*.md.' })
      own.put('openspec/changes/new-look/steps/one.md', '- [x] Colours\n- [ ] Faces\n')
      await desk.look()
      expect(desk.changes.get('new-look')).toMatchObject({ count: { all: 2, done: 1 }, tracks: ['steps/one.md'], papers: ['brief.md', 'steps/one.md'] })
      expect(desk.stand(desk.changes.get('new-look')).word).toBe('Begun')
      // One that OpenSpec's own way fits goes by that.
      expect(desk.stand(desk.changes.get('save-several-addresses')).word).toBe('Ready to build')
    } finally {
      own.end()
    }
  })
})
