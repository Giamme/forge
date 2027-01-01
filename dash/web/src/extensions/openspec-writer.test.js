// openspec-writer.test.js: what the Writer does with its tools, on the made-up shop: a change from its first file on, one
// requirement after the other, what it asks, and what is refused (extensions/openspec/ai/writing.js, desk/writer.js).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Desks } from '../../../extensions/openspec/ai/desks.js'
import { writingOf } from '../../../extensions/openspec/ai/writing.js'
import { Writer } from '../../../extensions/openspec/desk/writer.js'
import { Steps, touches } from '../../../internal/extensions/kit/steps.js'
import { shopWorld } from './openspec-world.js'

let world
let tools
let n = 0
beforeEach(() => {
  world = shopWorld()
  world.project = { ...world.project, id: `shop-${++n}` }
  tools = writingOf(new Desks())
})
afterEach(() => world.end())

const as = (talk, by = 'Writer') => ({ ...world.bridge, by, talk })
const use = (tool, input, call = as('t1')) => tools[tool](input, call)
const delta = (change, spec) => world.text(`openspec/changes/${change}/specs/${spec}/spec.md`)
const kept = async () => {
  const writer = new Writer(world.bridge)
  await writer.read()
  return writer
}
const WHY = '# Proposal\n\n## Why\n\nPeople wait for a mail that never comes.\n\n## What Changes\n\n- A mail goes out once an order is sent.\n'
const MAIL = { spec: 'mails', name: 'Mail when sent', text: 'The system SHALL send a mail once an order is on its way.', scenarios: [{ name: 'Sent today', when: 'an order is handed to the carrier', then: 'the person gets a mail with its number' }], purpose: 'Which mails go out to the person who ordered, and when they do.' }

describe('a change that the Writer begins', () => {
  it('comes with its proposal, goes on one requirement at a time, and is whole with its tasks', async () => {
    expect(await use('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY })).toBe('A new change began: openspec/changes/mail-when-sent, with its proposal.md.\nStill to come: what it does to the specs and its tasks.')
    expect(world.text('openspec/changes/mail-when-sent/proposal.md')).toBe(WHY)
    expect(await use('requirement', { change: 'mail-when-sent', ...MAIL })).toBe('“Mail when sent” is in specs/mails/spec.md, as new.\nStill to come: its tasks.')
    expect(delta('mail-when-sent', 'mails')).toBe(`# Spec Delta

## Purpose

Which mails go out to the person who ordered, and when they do.

## ADDED Requirements

### Requirement: Mail when sent
The system SHALL send a mail once an order is on its way.

#### Scenario: Sent today
- **WHEN** an order is handed to the carrier
- **THEN** the person gets a mail with its number
`)
    expect(await use('write', { change: 'mail-when-sent', file: 'tasks', text: '# Tasks\n\n## 1. Mail\n\n- [ ] 1.1 Send it, with a test for “Sent today”\n' })).toBe('tasks.md is written.\nNothing is lacking in it.')
    expect((await kept()).talks).toEqual({ 'mail-when-sent': { talk: 't1', sure: true } })
  })

  it('has a name that OpenSpec takes, and its first file first', async () => {
    await expect(use('write', { change: 'Mail When Sent', file: 'proposal.md', text: WHY })).rejects.toThrow('small letters with dashes')
    await expect(use('write', { change: 'mail-when-sent', file: 'tasks.md', text: '- [ ] Send it' })).rejects.toThrow(/There is no open change mail-when-sent\. The open ones: .*A new one begins with its proposal\.md/)
    await expect(use('requirement', { change: 'mail-when-sent', ...MAIL })).rejects.toThrow('There is no open change mail-when-sent.')
    await expect(use('write', { change: 'mail-when-sent', file: 'proposal.md', text: ' ' })).rejects.toThrow('give its text')
    await expect(use('write', { change: 'cancel-an-order', file: 'tasks.md', text: '- [ ] x' })).rejects.toThrow('cancel-an-order is archived, and what was archived stays as it is.')
    expect(world.wrote).toEqual([])
  })
})

describe('where it may write', () => {
  it('is the folder of an open change, and the files of it that OpenSpec reads', async () => {
    const change = 'add-gift-cards'
    for (const file of ['../../specs/orders/spec.md', '../add-discount-codes/tasks.md', 'specs/../../../../src/orders.ts', '/etc/passwd', '.openspec.yaml', 'specs/orders/.spec.md', 'notes.txt', 'src/orders.ts', 'specs/orders.md', 'specs/spec.md', 'specs/orders/notes.md', 'openspec/specs/orders/spec.md', 'C:\\x.md', 'README.md', ''])
      await expect(use('write', { change, file, text: 'x' }), file).rejects.toThrow(/is no file of a change/)
    for (const spec of ['../orders', 'Orders', 'a b', '.x', 'x/../../y', '']) await expect(use('requirement', { change, ...MAIL, spec }), spec).rejects.toThrow('There is no spec')
    expect(world.wrote).toEqual([])
    // However it is said, it is the same file.
    for (const file of ['proposal', './proposal.md', 'openspec/changes/add-gift-cards/proposal.md', 'changes/add-gift-cards/proposal.md']) await use('write', { change, file, text: `${WHY}${file}` })
    expect(new Set(world.wrote)).toEqual(new Set(['changes/add-gift-cards/proposal.md']))
    await use('write', { change, file: 'specs/orders/spec.md', text: world.text('openspec/changes/add-gift-cards/specs/orders/spec.md').replace('25.00', '20.00') })
    expect(delta(change, 'orders')).toContain('20.00')
  })

  it('takes a file away where nothing is to be in it', async () => {
    await use('write', { change: 'add-discount-codes', file: 'design.md', text: WHY })
    expect(await use('write', { change: 'add-discount-codes', file: 'design.md', text: '' })).toMatch(/^design\.md is gone\./)
    expect(world.text('openspec/changes/add-discount-codes/design.md')).toBe(null)
  })
})

describe('one requirement', () => {
  const change = 'add-gift-cards'
  it('that changes keeps each scenario of the spec that nobody named', async () => {
    const said = await use('requirement', { change, spec: 'orders', name: 'Placing an order', text: 'The system SHALL place an order once it is paid in full.', scenarios: [{ name: 'A card and money', when: 'a card pays a part and the bank the rest', then: 'the order is placed\nand both are on the invoice' }] })
    expect(said).toMatch(/^“Placing an order” is in specs\/orders\/spec\.md, as changed\. It keeps the scenario “Payment declined” as it was\.\n/)
    expect(delta(change, 'orders')).toContain(`### Requirement: Placing an order
The system SHALL place an order once it is paid in full.

#### Scenario: Payment declined
- **WHEN** the bank declines a payment
- **THEN** no order is placed

#### Scenario: A card and money
- **WHEN** a card pays a part and the bank the rest
- **THEN** the order is placed
- **AND** both are on the invoice
`)
    await expect(use('requirement', { change, spec: 'orders', name: 'Placing an order', drop: ['Payment declined'] })).rejects.toThrow('OpenSpec lets no change drop a scenario that way')
    await use('requirement', { change, spec: 'orders', name: 'Placing an order', drop: ['A card and money'] })
    expect(delta(change, 'orders')).not.toContain('A card and money')
  })

  it('gets another name, goes, and is left out again', async () => {
    await use('requirement', { change, spec: 'orders', kind: 'renamed', was: 'Order number', name: 'Number of an order' })
    expect(delta(change, 'orders')).toContain('## RENAMED Requirements\n\n- FROM: `### Requirement: Order number`\n- TO: `### Requirement: Number of an order`')
    expect(await use('requirement', { change, spec: 'orders', name: 'Number of an order', text: 'The system SHALL give every order a number that is easy to read out.' })).toMatch(/^“Number of an order” is in specs\/orders\/spec\.md, as changed: it was “Order number”\. It keeps the scenario “Two at once” as it was\./)
    await use('requirement', { change, spec: 'orders', kind: 'removed', name: 'Cancelling an order', reason: 'Nobody cancels', migration: 'They send it back' })
    expect(delta(change, 'orders')).toContain('### Requirement: Cancelling an order\n**Reason**: Nobody cancels\n**Migration**: They send it back')
    await expect(use('requirement', { change, spec: 'orders', kind: 'removed', name: 'Placing an order', reason: 'So' })).rejects.toThrow('(migration)')
    expect(await use('requirement', { change, spec: 'orders', kind: 'none', name: 'Cancelling an order' })).toMatch(/^The change says nothing of “Cancelling an order” any more\./)
    await use('requirement', { change, spec: 'orders', kind: 'none', name: 'Order number' })
    expect(delta(change, 'orders')).not.toMatch(/RENAMED|REMOVED|Number of an order/)
    // With nothing left in it the file goes.
    await use('requirement', { change, spec: 'orders', kind: 'none', name: 'Order total' })
    expect(delta(change, 'orders')).toBe(null)
    await expect(use('requirement', { change, spec: 'orders', kind: 'none', name: 'Order total' })).rejects.toThrow('The change says nothing of “Order total” in orders.')
  })

  it('is refused where the change could not say that', async () => {
    const all = { change, spec: 'orders', scenarios: [] }
    await expect(use('requirement', { ...all, kind: 'modified', name: 'Order totals' })).rejects.toThrow('The spec orders has no requirement “Order totals”, so it cannot be modified. It has: “Order total”, “Placing an order”')
    await expect(use('requirement', { ...all, kind: 'added', name: 'Order number', text: 'x' })).rejects.toThrow('has “Order number” already. Give kind modified')
    await expect(use('requirement', { ...all, kind: 'renamed', name: 'Order number' })).rejects.toThrow('Say what it is called now in was')
    await expect(use('requirement', { ...all, name: 'New', text: 'It SHALL.\n\n#### Scenario: A\n- **WHEN** x' })).rejects.toThrow('has no heading in it')
    await expect(use('requirement', { ...all, name: 'New', text: 'It SHALL.', scenarios: [{ name: 'A', when: 'x', then: 'y' }, { name: 'Scenario: A', when: 'x', then: 'z' }] })).rejects.toThrow('Two scenarios are called “A”')
    await expect(use('requirement', { ...all, spec: 'mails', kind: 'modified', name: 'New' })).rejects.toThrow('It is a new spec: give kind added.')
    expect(world.wrote).toEqual([])
  })

  it('says at once what OpenSpec has against it', async () => {
    expect(await use('requirement', { change, spec: 'gifts', name: 'Cards', text: 'Cards are sold.' })).toBe('“Cards” is in specs/gifts/spec.md, as new.\ngifts is a new spec: say in purpose what it is for, in one or two sentences.\nOpenSpec would say of it:\n- warning: It has no SHALL or MUST in it (specs/gifts/spec.md:5)\n- error: It has no scenario (specs/gifts/spec.md:5)\nMend that before you go on.\nStill to come: its tasks.')
    expect(await use('requirement', { change, spec: 'orders', name: 'Order number', purpose: 'Orders.', scenarios: [{ name: 'Read out', when: 'x', then: 'y' }] })).toContain('orders has a purpose already')
    expect(await use('requirement', { change, spec: 'gifts', name: 'Gift cards', was: 'Cards', text: 'The system SHALL sell cards.' })).toMatch(/^“Gift cards” is in specs\/gifts\/spec\.md, as new: it was “Cards”\./)
    expect(delta(change, 'gifts')).not.toMatch(/Requirement: Cards|RENAMED/)
  })

  it('may be one that another open change brings', async () => {
    expect(await use('requirement', { change, spec: 'discounts', kind: 'modified', name: 'One code per order', text: 'The system SHALL keep two codes at most.' })).toContain('the archive would refuse it: There is no spec discounts yet')
  })
})

describe('two hands on one file', () => {
  const change = 'add-discount-codes'
  const at = `openspec/changes/${change}/proposal.md`
  it('keep what the other wrote, wherever that is another place', async () => {
    await use('write', { change, file: 'proposal.md', text: WHY })
    world.put(at, WHY.replace('- A mail', '- By hand.\n- A mail'))
    await use('write', { change, file: 'proposal.md', text: WHY.replace('never comes', 'comes late') })
    expect(world.text(at)).toBe(WHY.replace('never comes', 'comes late').replace('- A mail', '- By hand.\n- A mail'))
  })

  it('say so where it is the same place, and the Writer writes it again', async () => {
    await use('write', { change, file: 'proposal.md', text: WHY })
    world.put(at, WHY.replace('never comes', 'is lost'))
    await expect(use('write', { change, file: 'proposal.md', text: WHY.replace('never comes', 'comes late') })).rejects.toThrow(/^Somebody else changed proposal\.md since you wrote it[^]*It says now:[^]*is lost/)
    expect(world.text(at)).toContain('is lost')
    await use('write', { change, file: 'proposal.md', text: WHY.replace('never comes', 'is lost or late') })
    expect(world.text(at)).toContain('is lost or late')
    // One who read it by itself, and has it in its text, knows of it.
    world.put(at, WHY.replace('never comes', 'is lost for good'))
    await use('write', { change, file: 'proposal.md', text: `${WHY.replace('never comes', 'is lost for good')}- And more.\n` })
    expect(world.text(at)).toContain('- And more.')
  })

  it('change a passage of it, and say which one where there are several', async () => {
    await use('write', { change, file: 'proposal.md', text: WHY })
    await use('write', { change, file: 'proposal.md', old: 'People wait', text: 'Everybody waits $& $1' })
    expect(world.text(at)).toContain('Everybody waits $& $1 for a mail')
    await expect(use('write', { change, file: 'proposal.md', old: 'mail', text: 'letter' })).rejects.toThrow('has that passage 2 times')
    await expect(use('write', { change, file: 'proposal.md', old: 'no such', text: 'x' })).rejects.toThrow('has no such passage. It says:')
    expect(await use('write', { change, file: 'proposal.md', text: world.text(at) })).toMatch(/^proposal\.md says that already\./)
  })

  it('keep the line ends of a file', async () => {
    world.put(at, WHY.replace(/\n/g, '\r\n'))
    await use('write', { change, file: 'proposal.md', old: 'never comes', text: 'comes late' })
    expect(world.text(at)).toBe(WHY.replace('never comes', 'comes late').replace(/\n/g, '\r\n'))
  })
})

describe('what it wrote', () => {
  it('is taken back step by step, and done again', async () => {
    const before = delta('add-gift-cards', 'orders')
    await use('requirement', { change: 'add-gift-cards', spec: 'orders', name: 'Order number', text: 'The system SHALL number them.' })
    await use('requirement', { change: 'add-gift-cards', ...MAIL })
    await use('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY }, as('t2'))
    const steps = await Steps.open(world.bridge, { folder: 'openspec' })
    const own = touches('changes/add-gift-cards')
    expect(steps.list.map(({ title, by, join }) => [title, by, join])).toEqual([['Change “Order number”', 'Writer', 't1'], ['Add “Mail when sent”', 'Writer', 't1'], ['Begin “Mail when sent”', 'Writer', 't2']])
    await steps.undo(own)
    expect(delta('add-gift-cards', 'mails')).toBe(null)
    await steps.undo(own)
    expect(delta('add-gift-cards', 'orders')).toBe(before)
    expect(steps.undoes(own)).toBe(null)
    await steps.redo(own)
    await steps.redo(own)
    expect(delta('add-gift-cards', 'mails')).toContain('Mail when sent')
  })
})

describe('the rules for a file', () => {
  it('come from the command, for the change or for any that goes the same way', async () => {
    const said = await use('rules', { file: 'specs' })
    expect(said).toMatch(/^specs\/<the spec>\/spec\.md: .*Write it with the tool requirement, one requirement at a time/)
    expect(said).toContain('Prices are in cents')
    expect(world.asked.filter(([name]) => name === 'instructions')).toEqual([['instructions', { paper: 'specs', change: [...new Set(Object.keys(world.changes ?? {}))][0] ?? expect.any(String) }]])
    expect(await use('rules', {})).toMatch(/^A change here is a folder openspec\/changes\/<name>\/[^]*- proposal: proposal\.md\.[^]*- tasks: tasks\.md\. .* After specs and design\.\nA run can build it once there is: tasks\./)
    await expect(use('rules', { file: 'brief' })).rejects.toThrow('It has: proposal, specs, design and tasks.')
  })

  it('or from the project and from this page, where there is no command', async () => {
    world.openspec = null
    world.put('openspec/config.yaml', 'schema: small\ncontext: A shop.\nrules:\n  brief:\n    - In Italian\n')
    world.put('openspec/schemas/small/schema.yaml', 'artifacts:\n  - id: brief\n    generates: brief.md\n    description: What and why\n    template: brief.md\n    instruction: Be brief.\n')
    world.put('openspec/schemas/small/templates/brief.md', '# Brief\n')
    expect(await use('rules', { file: 'brief' })).toBe('brief.md: What and why. Write it with the tool write. What is said below of commands and of other ways to write is for agents in a terminal.\n\nBe brief.\n\nWhat this project wants of it besides:\n- In Italian\n\nWhat config.yaml says of this project:\nA shop.\n\nIt begins as:\n# Brief')
    expect(await use('write', { change: 'new-look', file: 'brief', text: 'It is old.' })).toMatch(/^A new change began: openspec\/changes\/new-look, with its brief\.md\./)
    expect(await use('rules', { file: 'proposal', change: 'add-gift-cards' })).toContain('One page at most: why, and what.')
  })
})

describe('a check', () => {
  it('is that of the command, or by its rules', async () => {
    expect(await use('check', { change: 'add-discount-codes' })).toBe('Nothing is wrong with it.\nNothing is lacking in it.')
    expect(world.asked.filter(([name]) => name === 'check')).toHaveLength(1)
    await use('requirement', { change: 'add-gift-cards', spec: 'gifts', name: 'Cards', text: 'Cards are sold.' })
    expect(await use('check', { change: 'add-gift-cards' })).toMatch(/^OpenSpec says: 1 thing to mend, 1 hint\.\n- /)
    world.openspec = null
    tools = writingOf(new Desks())
    expect(await use('check', { change: 'add-discount-codes' })).toMatch(/^By the rules of OpenSpec as this page knows them, .* nothing is wrong with it\./)
  })
})

describe('a question', () => {
  const ASK = { questions: [{ question: 'Does a card expire? ', spec: 'orders', options: [{ title: 'Never' }, { title: 'After two years', about: 'As the law has it here.' }] }] }
  it('waits with the change until the Writer goes on in that talk', async () => {
    await use('write', { change: 'add-gift-cards', file: 'proposal.md', text: WHY })
    expect(await use('ask', ASK)).toContain('End your turn here')
    const writer = await kept()
    expect(writer.on('add-gift-cards')).toMatchObject({ talk: 't1', works: false, asks: [{ change: 'add-gift-cards', questions: [{ question: 'Does a card expire?', about: '', spec: 'orders', options: [{ title: 'Never', about: '' }, { title: 'After two years', about: 'As the law has it here.' }] }] }] })
    const { at } = writer.asks[0]
    await writer.heard({ talk: 't1', running: true, at: at - 9000 }) // the turn that asked, as a page hears that opens then
    expect(writer.on('add-gift-cards')).toMatchObject({ works: true, asks: [{}] })
    await writer.heard({ talk: 't2', running: true, at: at + 9000 })
    expect(writer.asksOf('add-gift-cards')).toHaveLength(1)
    await writer.heard({ talk: 't1', running: false, at: at + 1000 })
    expect(writer.on('add-gift-cards')).toMatchObject({ works: false, asks: [{}] })
    await writer.heard({ talk: 't1', running: true, at: at - 500 }) // answered within the same second
    expect(writer.on('add-gift-cards')).toMatchObject({ works: true, asks: [] })
    expect((await kept()).answeredOf('add-gift-cards')).toMatchObject({ questions: [{}] })
    await writer.again(writer.asks[0].id)
    expect((await kept()).asksOf('add-gift-cards')).toHaveLength(1)
    await writer.leave(writer.asks[0].id)
    expect((await kept()).asksOf('add-gift-cards')).toHaveLength(0)
  })

  it('comes before the change has a name, and is about it from then on', async () => {
    const writer = await kept()
    await writer.begin('t1', ' A mail when an order is sent ')
    expect(writer.open).toEqual([])
    await use('ask', ASK)
    await writer.read()
    expect(writer.open).toMatchObject([{ talk: 't1', words: 'A mail when an order is sent', works: false, asks: [{ change: null }] }])
    await writer.heard({ talk: 't1', running: true, at: Date.now() + 1000 })
    expect(writer.open).toMatchObject([{ works: true, asks: [] }])
    await use('ask', ASK)
    await use('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY })
    await writer.read()
    expect(writer.open).toEqual([])
    expect(writer.on('mail-when-sent')).toMatchObject({ talk: 't1', works: true, asks: [{ change: 'mail-when-sent' }] })
  })

  it('is for the chat of the page alone', async () => {
    await expect(use('ask', ASK, as('', 'Claude Code'))).rejects.toThrow('Ask the person in your own words.')
    expect(await use('write', { change: 'add-gift-cards', file: 'proposal.md', text: WHY }, as('', 'Claude Code'))).toMatch(/^proposal\.md is written\./)
    expect((await kept()).talks).toEqual({})
  })
})

describe('which talk belongs to which change', () => {
  it('and its questions are forgotten once a change of the same name begins anew', async () => {
    const writer = new Writer(world.bridge)
    await writer.tie('mail-when-sent', 't1')
    await writer.ask({ talk: 't1', change: 'mail-when-sent', questions: [{ question: 'To whom?', options: [] }] })
    expect(writer.asksOf('mail-when-sent')).toHaveLength(1)
    await use('write', { change: 'mail-when-sent', file: 'proposal.md', text: '## Why\n\nPeople ask where their order is.\n' }, as('t2'))
    await writer.read()
    expect([writer.talkOf('mail-when-sent'), writer.asksOf('mail-when-sent')]).toEqual(['t2', []])
  })

  it('is the one where the Writer wrote to it last, and not what was only taken for it', async () => {
    const writer = await kept()
    await writer.tie('add-gift-cards', 't1', { sure: false })
    expect(writer.talkOf('add-gift-cards')).toBe('t1')
    await writer.tie('mail-when-sent', 't1')
    expect([writer.talkOf('add-gift-cards'), writer.talkOf('mail-when-sent'), writer.changeOf('t1')]).toEqual([null, 't1', 'mail-when-sent'])
    await writer.tie('another', 't1') // one talk can write two
    await writer.tie('mail-when-sent', 't2', { sure: false })
    expect([writer.talkOf('another'), writer.talkOf('mail-when-sent')]).toEqual(['t1', 't2'])
    await world.bridge.store.set({ key: 'writer', scope: 'project', value: { talks: [], asks: [null, { talk: 'x' }], begun: 'x' } })
    await writer.read()
    expect([writer.talks, writer.asks, writer.begun]).toEqual([{}, [], {}])
  })
})
