// What the OpenSpec extension makes of a change before and after: which requirement is which under another name, what of a
// paper or a task is different, where the words of a comment stand in their file, and how comments are handed on.
import { describe, expect, it } from 'vitest'
import { changeOf } from '../../../extensions/openspec/read/change.js'
import { pairsOf } from '../../../extensions/openspec/read/pairs.js'
import { sinceOf } from '../../../extensions/openspec/read/since.js'
import { specOf } from '../../../extensions/openspec/read/spec.js'
import { SPEC_DRIVEN } from '../../../extensions/openspec/read/ways.js'
import { forAnyone, forWriter, itemText } from '../../../extensions/openspec/desk/handing.js'
import { Sent } from '../../../extensions/openspec/desk/sent.js'
import { whereIs } from '../../../extensions/openspec/desk/where.js'
import { fakeBridge } from './fake-bridge.js'

const requirement = (name, text, ...cases) => [`### Requirement: ${name}\n${text}`, ...cases.map(([title, when, then]) => `#### Scenario: ${title}\n- **WHEN** ${when}\n- **THEN** ${then}`)].join('\n\n')
const delta = (kind, ...all) => `## ${kind} Requirements\n\n${all.join('\n\n')}\n`
const VALID = requirement('Valid codes', 'The system SHALL take a code up to the end of its last day.', ['In time', 'a code is entered on its last day', 'it counts'], ['Too late', 'a code is entered the day after', 'it is refused'])
const ONE = requirement('One code', 'The system SHALL keep at most one code on an order.', ['A second code', 'an order with a code gets another', 'the new one takes its place'])
const FILES = {
  'proposal.md': '# Proposal\n\n## Why\n\nCodes go out by mail.\n\n## What Changes\n\n- A field for a code.\n- The total takes it into account.\n',
  'tasks.md': '# Tasks\n\n## 1. Codes\n\n- [ ] 1.1 Take a code\n- [ ] 1.2 Refuse a late one\n\n## 2. Page\n\n- [ ] 2.1 A field for it\n',
  'specs/discounts/spec.md': delta('ADDED', VALID, ONE),
}
const made = (files) => {
  const texts = new Map(Object.entries(files))
  return { ...changeOf('add-codes', texts, SPEC_DRIVEN), way: SPEC_DRIVEN, texts }
}
const since = (after, before = FILES) => sinceOf(made({ ...before, ...after }), new Map(Object.entries(before)))
const rows = ({ specs }) => specs.flatMap((one) => one.rows.map(({ how, delta: { name }, old }) => [how, name, old?.name].filter(Boolean).join(' ')))

describe('two rows of texts', () => {
  const pairs = (before, after) => pairsOf(before.map((text) => ({ text })), after.map((text) => ({ text }))).map((pair) => pair.map((one) => one?.text ?? null))

  it('are laid side by side: the same, one with other words, one that came, one that went', () => {
    expect(pairs(['Take a code', 'Refuse a late one', 'Show it'], ['Take a code', 'Refuse a late one, and say why', 'Keep it', 'Show it'])).toEqual([['Take a code', 'Take a code'], ['Refuse a late one', 'Refuse a late one, and say why'], [null, 'Keep it'], ['Show it', 'Show it']])
    expect(pairs(['Take a code', 'Refuse a late one'], ['Refuse  a late\none'])).toEqual([['Take a code', null], ['Refuse a late one', 'Refuse  a late\none']])
    expect(pairs([], ['A'])).toEqual([[null, 'A']])
  })
})

describe('a change since its comments were sent', () => {
  it('is as it was, also where only its line breaks are others', () => {
    expect(since({})).toMatchObject({ n: 0, isTasks: false, papers: [] })
    expect(since({ 'proposal.md': FILES['proposal.md'].replace('Codes go out', 'Codes go\nout'), 'specs/discounts/spec.md': FILES['specs/discounts/spec.md'].replace('The system SHALL take', 'The system\nSHALL take') })).toMatchObject({ n: 0 })
  })

  it('has requirements that say something else, came, went, or got another name', () => {
    const other = since({ 'specs/discounts/spec.md': delta('ADDED', VALID.replace('up to the end of its last day', 'until midnight of its last day'), requirement('No gifts', 'The system SHALL take no code for a gift card.', ['A card', 'a card is bought', 'no code counts'])) })
    expect([rows(other), other.n]).toEqual([['other Valid codes Valid codes', 'new No gifts', 'gone One code'], 3])
    expect(rows(since({ 'specs/discounts/spec.md': delta('ADDED', VALID.replace('Valid codes', 'Codes in time'), ONE) }))).toEqual(['other Codes in time Valid codes', 'same One code'])
  })

  it('says of each scenario what became of it', () => {
    const [{ rows: [{ scenarios, old }] }] = since({ 'specs/discounts/spec.md': delta('ADDED', requirement('Valid codes', 'The system SHALL take a code up to the end of its last day.', ['In time', 'a code is entered on its last day', 'the order takes it'], ['At midnight', 'a code is entered as the day ends', 'it counts']), ONE) }).specs
    expect(scenarios.map(({ how, name }) => `${how} ${name}`)).toEqual(['other In time', 'new At midnight', 'gone Too late'])
    expect(old.name).toBe('Valid codes')
  })

  it('has files of specs that came and went, and a purpose that is different', () => {
    const { 'specs/discounts/spec.md': _gone, ...left } = FILES
    const moved = since({ 'specs/codes/spec.md': `## Purpose\n\nWhich codes count.\n\n${delta('ADDED', VALID)}` }, FILES)
    expect(moved.specs.map(({ spec, isNew, isGone, purpose }) => [spec, isNew, isGone, purpose])).toEqual([['codes', true, false, { before: '', after: 'Which codes count.' }], ['discounts', false, false, null]])
    expect(sinceOf(made(left), new Map(Object.entries(FILES))).specs).toMatchObject([{ spec: 'discounts', isGone: true }])
  })

  it('has papers and tasks that are different, and what each task said', () => {
    const other = since({ 'proposal.md': `${FILES['proposal.md']}- It is shown in the mail.\n`, 'tasks.md': FILES['tasks.md'].replace('Refuse a late one', 'Refuse a late one, and say why').replace('- [ ] 2.1 A field for it\n', '- [x] 2.1 A field for it\n- [ ] 2.2 Show why\n') })
    expect([other.papers, other.isTasks, other.n]).toEqual([['proposal.md'], true, 2])
    expect(other.tasks.flatMap(({ tasks }) => tasks.map(({ how, text, was }) => [how, text, was]))).toEqual([['same', 'Take a code', 'Take a code'], ['other', 'Refuse a late one, and say why', 'Refuse a late one'], ['same', 'A field for it', 'A field for it'], ['new', 'Show why', undefined]])
  })
})

describe('how the files were', () => {
  it('is kept for a project until nobody needs it, the newest first where there is no room for all', async () => {
    const { bridge } = fakeBridge()
    const sent = new Sent(bridge)
    await sent.note('a', new Map([['proposal.md', 'x'.repeat(500_000)]]), 1)
    await sent.note('b', new Map([['proposal.md', 'y'.repeat(400_000)]]), 2)
    expect([sent.of('a'), sent.of('b').texts.get('proposal.md').length]).toEqual([null, 400_000])
    const other = new Sent(bridge)
    await other.read()
    expect([...other.of('b').texts.keys()]).toEqual(['proposal.md'])
    await other.forget('b')
    await sent.read()
    expect(sent.of('b')).toBe(null)
  })

  it('is nothing where the store has something else there', async () => {
    const { bridge } = fakeBridge()
    await bridge.store.set({ key: 'sent', scope: 'project', value: { a: { at: 1 }, b: { at: 1, texts: { 'x.md': 7 } }, c: { at: 3, texts: { 'x.md': 'x' } } } })
    const sent = new Sent(bridge)
    await sent.read()
    expect([...sent.all.keys()]).toEqual(['c'])
  })
})

describe('a comment that is handed on', () => {
  const change = made(FILES)
  const on = (more) => ({ n: 1, file: 'specs/discounts/spec.md', requirement: 'Valid codes', words: 'the end of its last day', before: 'up to ', after: '.', by: 'Ada', text: 'Until which hour?', answers: [], ...more })
  const I = { who: () => 'I' }

  it('says its number, its words and where they stand', () => {
    expect(itemText(on(), change, I)).toBe('1. On “the end of its last day” (“Valid codes”, openspec/changes/add-codes/specs/discounts/spec.md:4)\n   Until which hour?')
    expect(itemText(on({ words: '', requirement: undefined, file: 'proposal.md', text: 'Why now?\n\nIt can wait.' }), change, I)).toBe('1. On this file (openspec/changes/add-codes/proposal.md:1)\n   Why now?\n\n   It can wait.')
  })

  it('says what was said under it, and by whom where that is somebody else', () => {
    const answers = [{ by: 'Writer', agent: true, text: 'Midnight.' }, { by: 'Ada', text: 'Put it in' }]
    expect(itemText(on({ answers }), change, { who: ({ by }) => by })).toBe('1. On “the end of its last day” (“Valid codes”, openspec/changes/add-codes/specs/discounts/spec.md:4, said by Ada)\n   Until which hour?\n   Writer answered:\n   Midnight.\n   Then Ada said:\n   Put it in')
  })

  it('goes with the others in one message, which has room for a part of very many', () => {
    expect(forWriter(change, [on()], I)).toMatch(/^Here is a comment on “Add codes”\. Change what it asks for, and answer it by its number\.\n\n1\. On/)
    const many = Array.from({ length: 60 }, (_, i) => on({ n: i + 1, text: 'x'.repeat(900) }))
    const text = forWriter(change, many, I)
    expect(text.length).toBeLessThan(32_000)
    expect(text).toMatch(/^Here are 60 comments on[\s\S]*And \d+ more, which the change’s comments\.json has\.$/)
    expect(forAnyone(change, [on(), on({ n: 2 })], I)).toContain('answer each of them in openspec/changes/add-codes/comments.json')
  })

  it('finds its words where they went: in another requirement, in the spec, or nowhere', () => {
    const where = (comment, files = FILES, spec = null) => whereIs(comment, made(files), () => spec)
    expect(where(on())).toMatchObject({ line: 4, how: 'same' })
    const moved = { ...FILES, 'specs/discounts/spec.md': delta('ADDED', VALID.replace(' up to the end of its last day', ''), ONE.replace('on an order', 'on an order up to the end of its last day')) }
    expect(where(on(), moved)).toMatchObject({ how: 'same', line: 15 })
    const spec = { ...specOf(`# discounts\n\n## Requirements\n\n${VALID}\n`), path: 'specs/discounts/spec.md' }
    const changes = { ...FILES, 'specs/discounts/spec.md': delta('MODIFIED', VALID.replace('up to the end of its last day', 'as long as it lasts')) }
    expect(where(on(), changes, spec)).toMatchObject({ how: 'before', path: 'openspec/specs/discounts/spec.md', line: 6 })
    expect(where(on({ requirement: 'Not there', words: 'nothing like it', before: '', after: '' }))).toMatchObject({ how: 'lost' })
    expect(where(on({ file: 'design.md' }))).toMatchObject({ how: 'lost', line: 0 })
  })
})
