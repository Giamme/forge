// What the OpenSpec extension reads in a project's openspec/ folder, by itself: its read/, with no page. What OpenSpec's own
// command says of the same files was held against it over the 122 changes of its own repository (see the pull request).
import { describe, expect, it } from 'vitest'
import { saysOf } from '../../../extensions/openspec/desk/words.js'
import { against, shared } from '../../../extensions/openspec/read/against.js'
import { changeOf, deltasOf, placesIn } from '../../../extensions/openspec/read/change.js'
import { isRefused, ofChange } from '../../../extensions/openspec/read/check.js'
import { deltaOf, specOf, titleOf } from '../../../extensions/openspec/read/spec.js'
import { doneOf, tasksOf } from '../../../extensions/openspec/read/tasks.js'
import { alike, differences } from '../../../extensions/openspec/read/words.js'
import { CHANGES, changeFiles, SPECS, specText, tasksText } from '../../e2e/fixtures/openspec/shop.mjs'
import { settingsOf } from '../../../extensions/openspec/read/ways.js'
import { yamlOf } from '../../../extensions/openspec/read/yaml.js'

const specs = Object.fromEntries(Object.entries(SPECS).map(([name, [purpose, all]]) => [name, specOf(specText(purpose, all))]))
const change = (name, done) => changeOf(name, new Map(Object.entries(changeFiles(CHANGES[name], done))))
const specNow = (id) => specs[id] ?? null
const delta = (text) => changeOf('one', new Map([['specs/orders/spec.md', text]]))
const faults = (text) => ofChange(delta(text), specNow).map(({ level, says, line }) => `${level} ${line}: ${says}`)
const added = (body) => `## ADDED Requirements\n\n### Requirement: Order notes\n${body}`

describe('a spec', () => {
  it('has a purpose and requirements, each with its scenarios and their steps', () => {
    const { purpose, requirements } = specs.orders
    expect(purpose).toBe('What an order holds, what it costs, and what becomes of it.')
    expect(requirements.map(({ name }) => name)).toEqual(['Order total', 'Placing an order', 'Cancelling an order', 'Order number'])
    expect(requirements[0]).toMatchObject({ text: 'The total of an order SHALL be the sum of price times count over its items.', scenarios: [{ name: 'Order without a code', steps: [{ word: 'when', text: 'an order holds 3 shirts of 20.00' }, { word: 'then', text: 'its total is 60.00' }] }] })
  })

  it('is read with the line ends of Windows, and nothing in a block of code counts', () => {
    const text = '## Requirements\n\n### Requirement: Real\nIt SHALL be.\n\n```md\n### Requirement: Shown\n#### Scenario: Shown\n```\n\n#### Scenario: One\n- **WHEN** a\n- **THEN** b\n  in two lines\n'
    for (const one of [text, text.replaceAll('\n', '\r\n')]) {
      const [only, ...more] = specOf(one).requirements
      expect(more).toEqual([])
      expect(only.scenarios.map(({ name, steps }) => [name, steps.at(-1).text])).toEqual([['One', 'b\nin two lines']])
      expect(only.text).toContain('### Requirement: Shown')
    }
  })
})

describe('what a change does to a spec', () => {
  it('is told by section, also one that gets another name', () => {
    const { deltas, purpose, sections } = deltaOf('## Purpose\n\nNew.\n\n## ADDED Requirements\n### Requirement: A\n\n## modified requirements\n### requirement: B2\nx\n\n## REMOVED Requirements\n- `### Requirement: C`\n\n## RENAMED Requirements\n- FROM: `### Requirement: B`\n- TO: `### Requirement: B2`\n- FROM: `### Requirement: D`\n- TO: `### Requirement: D2`\n')
    expect(deltas.map((one) => [one.kind, one.name, one.was, titleOf(one)])).toEqual([['added', 'A', null, 'New'], ['modified', 'B2', 'B', 'Renamed and changed'], ['removed', 'C', null, 'Removed'], ['renamed', 'D2', 'D', 'Renamed']])
    expect([purpose, sections]).toEqual(['New.', 4])
  })

  it('is held against what the spec says now: new, other, the same or gone', () => {
    const [total] = deltasOf(change('add-discount-codes'))
    expect(total).toMatchObject({ spec: 'discounts', name: 'Valid codes' })
    const order = deltasOf(change('add-discount-codes')).find(({ spec }) => spec === 'orders')
    const { old, scenarios } = against(order, specs.orders)
    expect(old.name).toBe('Order total')
    expect(scenarios.map(({ name, how }) => [name, how])).toEqual([['Order without a code', 'same'], ['Order with a code', 'new']])
    const tax = against(deltasOf(change('show-prices-with-tax'))[0], specs.prices).scenarios
    expect(tax.map(({ name, how }) => [name, how])).toEqual([['A shirt in the list', 'other'], ['No address yet', 'new']])
    // A scenario that only got another name is the same one.
    const [moved] = deltasOf(delta('## MODIFIED Requirements\n### Requirement: Order number\nIt SHALL be.\n#### Scenario: At once\n- **WHEN** two orders come in at the same moment\n- **THEN** their numbers differ\n'))
    expect(against(moved, specs.orders).scenarios).toMatchObject([{ name: 'At once', how: 'other', old: { name: 'Two at once' } }])
  })

  it('touches what another open change touches too', () => {
    const all = Object.keys(CHANGES).map((name) => change(name))
    const [codes] = all
    expect(shared(codes, all).map(({ change: { name }, requirements }) => [name, requirements])).toEqual([['add-gift-cards', [{ spec: 'orders', name: 'Order total' }]]])
  })
})

describe('a change', () => {
  it('has why, what, its specs, its tasks and the files of the code it names', () => {
    const one = change('add-discount-codes', 2)
    expect(one.title).toBe('Add discount codes')
    expect(one.why).toMatch(/^Codes already go out by mail/)
    expect(one.what.split('\n')).toHaveLength(3)
    expect(one.specs.map(({ spec, deltas }) => [spec, saysOf(deltas)])).toEqual([['discounts', '2 new requirements'], ['orders', '1 changed requirement']])
    const kinds = (...all) => saysOf(all.map((kind) => ({ kind })))
    expect([kinds('added', 'modified', 'added'), kinds('added', 'removed', 'renamed', 'renamed'), kinds()]).toEqual(['2 new and 1 changed requirement', '1 new, 1 removed and 2 renamed requirements', ''])
    expect(one.count).toEqual({ all: 7, done: 2 })
    expect(one.tasks.map(({ title, tasks }) => [title, tasks.length])).toEqual([['Codes', 3], ['The total', 2], ['The page', 2]])
    expect(one.places).toEqual(['src/discounts.ts', 'src/checkout.tsx', 'src/orders.ts'])
    expect(one.papers).toEqual(['proposal.md', 'design.md', 'tasks.md'])
  })

  it('is called what its proposal says, and by its folder where that says nothing', () => {
    const title = (text) => changeOf('pay-by-card', new Map([['proposal.md', text]])).title
    expect(['# Change: Cards at the till', '# Proposal', '# Change Proposal: pay-by-card', '## Why\nx', ''].map(title)).toEqual(['Cards at the till', 'Pay by card', 'Pay by card', 'Pay by card', 'Pay by card'])
  })

  it('names files with or without marks, and its own folder is none of them', () => {
    expect(placesIn('In `src/a.ts:12`, src/b/c.tsx and `app/[id]/page.tsx`; not `npm run x`, openspec/specs/a/spec.md, https://a.example/b.html or `a.ts`.')).toEqual(['src/a.ts', 'src/b/c.tsx', 'app/[id]/page.tsx'])
  })

  it('has tasks in any list, and only an x says that one is done', () => {
    const groups = tasksOf('- [ ] 0.1 First\n## 1. Work\n- [x] 1.1 One\n  on two lines\n* [X] Two\n1. [-] Three\n- [x](link) none\n### 1.2 Deeper\n- [ ] 1.2.1 Four\n')
    expect(groups.map(({ title, tasks }) => [title, tasks.map(({ n, text, done }) => [n, text, done])])).toEqual([
      ['', [['0.1', 'First', false]]],
      ['Work', [['1.1', 'One on two lines', true], ['', 'Two', true], ['', 'Three', false]]],
      ['Deeper', [['1.2.1', 'Four', false]]],
    ])
    expect(doneOf(tasksOf(tasksText({ A: ['a', 'b'], B: ['c'] }, 2)))).toEqual({ all: 3, done: 2 })
  })
})

describe('what OpenSpec says of a change', () => {
  it('is nothing for those of the shop', () => {
    for (const name of Object.keys(CHANGES)) expect(ofChange(change(name), specNow).filter(isRefused), name).toEqual([])
  })

  it('is what is wrong with a requirement, with the line', () => {
    expect(faults(added('The system SHALL keep notes.\n\n#### Scenario: A note\n- **WHEN** one is written\n- **THEN** it is kept\n'))).toEqual([])
    expect(faults(added('**Priority**: high\n\nIt keeps notes.\n'))).toEqual(['warning 3: It has no SHALL or MUST in it', 'error 3: It has no scenario'])
    expect(faults(added('\n#### Scenario: A note\n- **WHEN** one is written\n\n#### Scenario: None\n'))).toEqual(['error 3: It says nothing yet', 'warning 5: The scenario “A note” has no THEN', 'warning 8: The scenario “None” says nothing'])
    expect(faults(added(`It SHALL ${'keep notes and '.repeat(40)}.\n\n#### Scenario: A note\n- **WHEN** a\n- **THEN** b\n`))).toEqual(['warning 3: It is longer than 500 letters: say one thing in it, and the rest in scenarios'])
  })

  it('is that a changed requirement may drop no scenario of the spec', () => {
    const [said] = faults('## MODIFIED Requirements\n### Requirement: Order number\nIt SHALL be.\n#### Scenario: Another\n- **WHEN** a\n- **THEN** b\n')
    expect(said).toMatch(/^error 2: It leaves out the scenario “Two at once” of the spec/)
  })

  it('is what would go into no spec as that is now, which another open change may mend', () => {
    const body = 'It SHALL be.\n#### Scenario: One\n- **WHEN** a\n- **THEN** b\n'
    const one = (kind, name) => faults(`## ${kind} Requirements\n### Requirement: ${name}\n${body}`)
    expect(one('ADDED', 'Order total')).toEqual(['blocks 2: The spec has “Order total” already, and says something else there'])
    expect(one('ADDED', 'order  total')).toEqual(['blocks 2: The spec has “Order total” already, which is the same name'])
    expect(one('MODIFIED', 'Order sum')).toEqual(['blocks 2: The spec has no requirement “Order sum”.'])
    expect(one('REMOVED', 'Gone long ago')).toEqual([])
    expect(ofChange(changeOf('one', new Map([['specs/new/spec.md', `## MODIFIED Requirements\n### Requirement: A\n${body}`]])), specNow)).toMatchObject([{ level: 'blocks', says: 'There is no spec new yet, so nothing in it can be modified' }])
  })

  it('is what stands where it does not look', () => {
    expect(faults('### Requirement: Above\nx\n\n## Notes\n### Requirement: Beside\n')).toEqual([
      'warning 1: “Above” stands above the first section, where OpenSpec does not look for it',
      'warning 5: “Beside” stands under “Notes”, where OpenSpec does not look for it',
      'error 1: It has no section that says what becomes of a requirement, such as “## ADDED Requirements”',
    ])
    expect(faults('## RENAMED Requirements\n- FROM: `### Requirement: Order total`\n')).toEqual(['error 2: “Order total” is to be renamed, and no TO says into what', 'error 1: Its sections name no requirement'])
    expect(ofChange(changeOf('one', new Map([['specs/orders.md', '## ADDED Requirements\n### Requirement: A\n']])), specNow)).toMatchObject([{ level: 'error', path: 'specs/orders.md' }])
  })
})

describe('what is different between two texts', () => {
  const marked = (a, b) => differences(a, b).map(({ same, gone, come }) => (same !== undefined ? same : `[${gone}>${come}]`)).join('')
  it('is told word by word, and two changes with little between them are one', () => {
    expect(marked('The cart is empty.', 'The cart is empty.')).toBe('The cart is empty.')
    expect(marked('over its items.', 'over its items less the percentage of its code.')).toBe('over its items[> less the percentage of its code].')
    expect(marked('show prices without tax.', 'show prices with the tax of the country.')).toBe('show prices [without tax>with the tax of the country].')
    expect(alike(differences('a b c d', 'a b c e'))).toBeGreaterThan(0.5)
    expect(alike(differences('one two three', 'four five six'))).toBe(0)
  })
  it('and a very long text is not weighed word against word', () => {
    const long = (word) => Array.from({ length: 4000 }, (_, i) => `${word}${i}`).join(' ')
    const began = performance.now()
    expect(differences(long('a'), long('b'))).toHaveLength(1)
    expect(performance.now() - began).toBeLessThan(1500)
  })
})

describe('the YAML of OpenSpec’s files', () => {
  it('is keys, lists and texts by their depth', () => {
    expect(yamlOf(`# ours
schema: "small" # since May
context: |
  A shop.

    Prices are in cents. # no comment
  - and this is text

rules:
  proposal:
  - Keep it short
  - 'It''s in "English": always'
  specs: [one, "two, no", three] # several
  none:
version: 1
fold: >-
  one
  two

  three
long: goes on
  in the next line
"a key": "line\\nbreak"
list:
  -
    deep: yes
  - id: a
    after:
      - b
      - c
  - plain: 1
bad line
after: ~
`)).toEqual({
      schema: 'small',
      context: 'A shop.\n\n  Prices are in cents. # no comment\n- and this is text',
      rules: { proposal: ['Keep it short', 'It\'s in "English": always'], specs: ['one', '"two', 'no"', 'three'], none: null },
      version: '1',
      fold: 'one two\n\nthree',
      long: 'goes on in the next line',
      'a key': 'line\nbreak',
      list: [{ deep: 'yes' }, { id: 'a', after: ['b', 'c'] }, { plain: '1' }],
      after: null,
    })
  })

  it('comes to an end whatever stands there', () => {
    for (const text of ['', '#', '---\n', '- a\n- b\n', 'a', ':\n:', '-\n-\n -\n', '  deep: 1\nflat: 2\n', 'a:\n\t- b\n', '[a]: {b', 'x: |\n', 'x:\n- y: |\n    z\n  w: 1', '- - a\n  - b\n']) expect(() => yamlOf(text)).not.toThrow()
    expect(yamlOf('- a\n- b: 1\n  c: |\n    x\n  d: 2\n')).toEqual(['a', { b: '1', c: 'x', d: '2' }])
    expect(settingsOf('rules: none\ncontext:\n  - no text\n')).toMatchObject({ way: '', context: '' })
    expect(settingsOf('rules:\n  specs:\n    - One thing\n').rules('specs')).toEqual(['One thing'])
    expect(settingsOf(null).rules('__proto__')).toEqual([])
  })
})
