// @vitest-environment node
// openspec-hand.test.js: what somebody changes by hand, and what becomes of the file: a requirement in fields and back
// (write/hand.js), a draft of it while others write in the same file (write/draft.js), the box of a task, the file line by
// line, and where the drafts are kept (desk/drafts.js).
import { describe, expect, it, vi } from 'vitest'
import { Drafts } from '../../../extensions/openspec/desk/drafts.js'
import { changedAt, hintIn, wordsIn } from '../../../extensions/openspec/view/caret.js'
import { rowsIn } from '../../../extensions/openspec/read/rows.js'
import { deltaOf, partsOf, specOf } from '../../../extensions/openspec/read/spec.js'
import { withRequirement, withoutRequirement } from '../../../extensions/openspec/write/delta.js'
import { becomes, calledIn, draftOf, isTouched, newDraft, onto, paperDraft, purposeDraft } from '../../../extensions/openspec/write/draft.js'
import { canMove, fieldsOf, moved, withBack, withCase, withField, without, withStep, written } from '../../../extensions/openspec/write/hand.js'
import { ticked } from '../../../extensions/openspec/write/tick.js'

// A file as people write them: each of these ways is in one of OpenSpec's own.
const ODD = `# Codes

What the change says first.

## ADDED Requirements

### Requirement: Valid codes
The system SHALL accept a code up to its last day:

| Code | Last day |
|------|----------|
| A    | today    |

\`\`\`md
#### Scenario: This one stands in code
- **WHEN** nobody reads it
\`\`\`

#### Scenario: In time
It goes by the clock of the shop.

- **GIVEN** a code that ends today
- **WHEN** it is entered
  in small letters
- **THEN** it counts

Nothing is said of leap seconds.

#### Scenario: Too late

* WHEN it is entered tomorrow
* **Then** it is refused


### Requirement: One code per order

The system SHALL keep at most one.

#### Scenario: A second one
**When** another is entered
**Then** it takes the place of the first
### Notes
These are in no field.
## MODIFIED Requirements

### Requirement: Order total
The total SHALL be the sum less its code.
#### Scenario: With a code
- **WHEN** an order holds 3 shirts
- **THEN** its total is 54.00   `
const WAYS = [['as it is', ODD], ['with the line ends of Windows', ODD.replace(/\n/g, '\r\n')], ['with a mark at its beginning', `\ufeff${ODD}\n`], ['with both line ends', ODD.replace(/day\n/g, 'day\r\n')]]
const oneIn = (text, name) => partsOf(text).deltas.find((one) => one.name === name)
// changes are the lines of a file that say something else than before.
const changes = (was, now) => rowsIn(now, was).filter((row) => row.was !== row.text).map(({ was: before, text }) => [before === null ? '+' : text === null ? '-' : '~', text ?? before].join(' '))
// by is a requirement of the file with other fields: what it was, and the lines that are others by then.
function by(name, does, text = ODD) {
  const one = oneIn(text, name)
  return changes(text, written(text, one, does(fieldsOf(one))))
}

describe('a requirement in fields', () => {
  it('has its words, its scenarios and their steps', () => {
    expect(fieldsOf(oneIn(ODD, 'Valid codes'))).toMatchObject({
      name: 'Valid codes',
      text: expect.stringMatching(/^The system SHALL accept a code up to its last day:\n\n\| Code [^]*```$/),
      cases: [
        { id: 's0', name: 'In time', more: 'It goes by the clock of the shop.', steps: [{ id: 's0.0', word: 'given', text: 'a code that ends today' }, { id: 's0.1', word: 'when', text: 'it is entered\nin small letters' }, { id: 's0.2', word: 'then', text: 'it counts\n\nNothing is said of leap seconds.' }] },
        { id: 's1', name: 'Too late', more: '', steps: [{ word: 'when', text: 'it is entered tomorrow' }, { word: 'then', text: 'it is refused' }] },
      ],
    })
  })

  it.each(WAYS)('goes back into a file %s without a change, the same to the byte', (_, text) => {
    const all = partsOf(text).deltas
    expect(all.map(({ name }) => name)).toEqual(['Valid codes', 'One code per order', 'Order total'])
    for (const one of all) expect(written(text, one, fieldsOf(one))).toBe(text)
  })

  it.each(WAYS.slice(0, 3))('changes no other line of a file %s than the one that says something else', (_, text) => {
    const one = oneIn(text, 'Valid codes')
    const now = written(text, one, withField(fieldsOf(one), 's1', { name: 'A day late' }))
    expect(now.replace('#### Scenario: A day late', '#### Scenario: Too late')).toBe(text)
  })

  it('writes a step as the file has its others', () => {
    expect(by('Valid codes', (form) => withField(form, 's1.0', { text: 'it is entered in May' }))).toEqual(['~ * WHEN it is entered in May'])
    expect(by('Valid codes', (form) => withField(form, 's1.1', { word: 'and' }))).toEqual(['~ * **And** it is refused'])
    expect(by('One code per order', (form) => withField(form, 's0.1', { text: 'it takes the place of another', word: 'but' }))).toEqual(['~ **But** it takes the place of another'])
    expect(by('Valid codes', (form) => withField(form, 's0.1', { text: 'it is entered\nin large letters\n\nor in none' }))).toEqual(['~   in large letters', '+ ', '+   or in none'])
    expect(by('Order total', (form) => withField(form, 's0.1', { text: 'its total is 53.97' }))).toEqual(['~ - **THEN** its total is 53.97'])
  })

  it('leaves the empty lines where they are, and what is in no field', () => {
    expect(by('Valid codes', (form) => ({ ...form, text: 'The system SHALL accept a code.' })).slice(-3)).toEqual(['- #### Scenario: This one stands in code', '- - **WHEN** nobody reads it', '- ```'])
    expect(by('Valid codes', (form) => without(form, 's0.0').form)).toEqual(['- - **GIVEN** a code that ends today'])
    expect(by('Valid codes', (form) => without(form, 's1').form)).toEqual(['- #### Scenario: Too late', '- ', '- * WHEN it is entered tomorrow', '- * **Then** it is refused', '- '])
    expect(by('One code per order', (form) => without(form, 's0').form)).toEqual(['- #### Scenario: A second one', '- **When** another is entered', '- **Then** it takes the place of the first'])
  })

  it('has one more step after another, with the word that the scenario lacks', () => {
    const one = fieldsOf(oneIn(ODD, 'Valid codes'))
    const wordAfter = (steps) => {
      const form = { cases: [{ id: 'c', name: 'C', more: '', steps: steps.map((word, i) => ({ id: `s${i}`, word, text: word })) }], n: 0 }
      return withStep(form, 'c').form.cases[0].steps.at(-1).word
    }
    expect([[], ['given'], ['given', 'and'], ['when'], ['given', 'when'], ['when', 'then'], ['when', 'then', 'and']].map(wordAfter)).toEqual(['when', 'when', 'when', 'then', 'then', 'and', 'and'])
    const { form, id } = withStep(one, 's1', 's1.1')
    expect(by('Valid codes', () => withField(form, id, { text: 'the order says so' }))).toEqual(['+ * **And** the order says so'])
    expect(by('Valid codes', () => form)).toEqual([]) // one with nothing in it is not written
  })

  it('has one more scenario, which is written once something is in it', () => {
    const { form, id } = withCase(fieldsOf(oneIn(ODD, 'Valid codes')))
    const [when, then] = form.cases.at(-1).steps.map((step) => step.id)
    expect(by('Valid codes', () => form)).toEqual([])
    const full = withField(withField(withField(form, id, { name: 'Of another shop' }), when, { text: 'it is entered' }), then, { text: 'it is not known' })
    expect(by('Valid codes', () => full)).toEqual(['+ #### Scenario: Of another shop', '+ - **WHEN** it is entered', '+ - **THEN** it is not known', '+ '])
  })

  it('moves a step and a scenario, as far as there is a place', () => {
    const form = fieldsOf(oneIn(ODD, 'Valid codes'))
    expect([canMove(form, 's0', -1), canMove(form, 's0', 1), canMove(form, 's0.2', 1), canMove(form, 's0.2', -1)]).toEqual([false, true, false, true])
    const text = written(ODD, oneIn(ODD, 'Valid codes'), moved(form, 's1', -1).form)
    expect(oneIn(text, 'Valid codes').scenarios.map(({ name }) => name)).toEqual(['Too late', 'In time'])
    expect(text.split('\n').toSorted()).toEqual(ODD.split('\n').toSorted())
    const steps = oneIn(written(ODD, oneIn(ODD, 'Valid codes'), moved(form, 's0.2', -1).form), 'Valid codes').scenarios[0].steps
    expect(steps.map(({ word, text: says }) => `${word} ${says}`)).toEqual(['given a code that ends today', 'then it counts\n\nNothing is said of leap seconds.', 'when it is entered\nin small letters'])
  })

  it('goes on with what stood before what was taken out', () => {
    const form = fieldsOf(oneIn(ODD, 'Valid codes'))
    expect(['s0.1', 's0.0', 's1', 's0'].map((id) => without(form, id).id)).toEqual(['s0.0', 's0.1', 's0', 's1'])
    const only = without(without(form, 's0').form, 's1')
    expect([only.form.cases, only.id]).toEqual([[], 'text'])
  })

  it('has a scenario again that was taken out, in its place', () => {
    const one = oneIn(ODD, 'Valid codes')
    const form = fieldsOf(one)
    const back = withBack(without(form, 's0').form, [one.scenarios[0], { name: 'Of the spec', more: '', steps: [{ word: 'then', text: 'it is so' }] }], form)
    expect(back.cases.map(({ name }) => name)).toEqual(['In time', 'Too late', 'Of the spec'])
    expect(back.cases[0]).toBe(form.cases[0])
  })
})

const SPEC = specOf(`## Purpose

What an order holds.

## Requirements

### Requirement: Order total
The total SHALL be the sum.

#### Scenario: Without a code
- **WHEN** an order holds 3 shirts
- **THEN** its total is 60.00

#### Scenario: Empty
- **WHEN** nothing is in it
- **THEN** it has no total
`)
const [TOTAL] = SPEC.requirements
const DELTA = `## ADDED Requirements

### Requirement: Valid codes
The system SHALL accept a code up to its last day.

#### Scenario: In time
- **WHEN** it is entered on its last day
- **THEN** it counts
`
const codes = (text = DELTA) => draftOf(text, deltaOf(text).deltas.find(({ name }) => name === 'Valid codes'), null)
const withForm = (draft, more) => ({ ...draft, form: { ...draft.form, ...more } })
const inShort = (text) => deltaOf(text).deltas.map(({ kind, name, was, scenarios }) => [kind, was && `${was} >`, name, scenarios.length].filter((one) => one !== null && one !== undefined).join(' '))

describe('a draft of a requirement', () => {
  it('is its file as long as nobody touches it', () => {
    expect([isTouched(codes()), becomes(codes()), isTouched(withForm(codes(), { text: 'It MUST.' }))]).toEqual([false, DELTA, true])
  })

  it('has all of what the spec says for one that the change does not touch yet', () => {
    const draft = draftOf('', null, TOTAL)
    expect([draft.form.name, draft.form.text, draft.form.cases.map(({ name }) => name)]).toEqual(['Order total', 'The total SHALL be the sum.', ['Without a code', 'Empty']])
    expect(inShort(becomes(withForm(draft, { text: 'The total SHALL be the sum less its code.' })))).toEqual(['modified Order total 2'])
    expect(becomes(withForm(draft, { name: 'Total of an order' }))).toBe('# Spec Delta\n\n## RENAMED Requirements\n\n- FROM: `### Requirement: Order total`\n- TO: `### Requirement: Total of an order`\n')
    expect(inShort(becomes(withForm(draft, { name: 'Total', text: 'The total SHALL be less.' })))).toEqual(['modified Order total > Total 2'])
  })

  it('takes one out of the spec with the reason, and lets it stay again', () => {
    const goes = withForm(draftOf('', null, TOTAL), { goes: true, reason: 'Nobody reads it', migration: 'Read the lines' })
    expect([calledIn(goes), becomes(goes)]).toEqual(['Order total', '# Spec Delta\n\n## REMOVED Requirements\n\n### Requirement: Order total\n**Reason**: Nobody reads it\n**Migration**: Read the lines\n'])
    const text = becomes(goes)
    const again = draftOf(text, deltaOf(text).deltas[0], TOTAL)
    expect([again.form.goes, again.form.reason, again.form.migration, again.form.cases.length]).toEqual([true, 'Nobody reads it', 'Read the lines', 2])
    expect(inShort(becomes(withForm(again, { goes: false, text: 'The total SHALL stay.' })))).toEqual(['modified Order total 2'])
  })

  it('writes one that is new in the way of the file, and not what nobody filled in', () => {
    const draft = newDraft(DELTA.replace(/^- \*\*(WHEN|THEN)\*\*/gm, '* $1:'))
    const [first] = draft.form.cases
    const full = { ...draft, form: { ...withField(withField(draft.form, first.id, { name: 'Twice' }), first.steps[0].id, { text: 'it is entered twice' }), name: '  One  code ', text: 'The system SHALL keep one.' } }
    expect(becomes(full)).toMatch(/\n### Requirement: One code\nThe system SHALL keep one\.\n\n#### Scenario: Twice\n\* WHEN: it is entered twice\n$/)
    expect([calledIn(full), calledIn(draft)]).toEqual(['One code', '…'])
  })

  it('says what a new spec is for, in the file with its first requirement', () => {
    const draft = newDraft('', { isSpec: true })
    const text = becomes(withForm(draft, { purpose: 'How gift cards are sold.', name: 'Cards', text: 'The shop SHALL sell cards.' }))
    expect(text).toMatch(/## Purpose\n\nHow gift cards are sold\.\n/)
    expect(inShort(text)).toEqual(['added Cards 0'])
    const other = withForm(purposeDraft(text), { text: 'How cards are sold.' })
    expect(becomes(other)).toBe(text.replace('How gift cards', 'How cards'))
  })
})

const MORE = withRequirement(DELTA, { kind: 'added', name: 'Theirs', text: 'The system SHALL say theirs.', scenarios: [{ name: 'One', when: 'a', then: 'b' }] })

describe('a draft, where somebody else wrote in the file meanwhile', () => {
  const mine = withForm(codes(), { text: 'The shop SHALL accept a code up to its last day.' })
  const putIn = (was, now, text = DELTA) => text.replace(was, now)

  it('goes in beside what they wrote elsewhere', () => {
    const { text, met } = onto(mine, MORE)
    expect([met, inShort(text), text.includes('The shop SHALL accept')]).toEqual(['', ['added Valid codes 1', 'added Theirs 1'], true])
  })

  it('goes together with what they changed in the same requirement', () => {
    const { text, met, row } = onto(mine, putIn('it counts', 'it takes 10% off'))
    expect([met, row.delta.name]).toEqual(['both', 'Valid codes'])
    expect(text).toBe(putIn('The system', 'The shop', putIn('it counts', 'it takes 10% off')))
  })

  it('goes over the same words, and has theirs to show', () => {
    const { text, met, row } = onto(mine, putIn('The system', 'A customer'))
    expect([met, row.delta.text, text]).toEqual(['over', 'A customer SHALL accept a code up to its last day.', putIn('The system', 'The shop')])
  })

  it('puts back what they took out', () => {
    const { text, met } = onto(mine, withoutRequirement(MORE, 'Valid codes'))
    expect([met, inShort(text).toSorted()]).toEqual(['gone', ['added Theirs 1', 'added Valid codes 1']])
    expect(onto(mine, '')).toMatchObject({ met: 'gone' })
  })

  it('does not stand there twice under the name that they gave it', () => {
    const { text } = onto(mine, putIn('The system', 'A customer', putIn('Valid codes', 'Codes in time')))
    expect(inShort(text)).toEqual(['added Valid codes 1'])
  })

  it('goes together with a text, or over it', () => {
    const paper = withForm(paperDraft('# Why\n\nOne.\n\n# What\n\nTwo.\n'), { text: '# Why\n\nOne more.\n\n# What\n\nTwo.\n' })
    expect(onto(paper, '# Why\n\nOne.\n\n# What\n\nThree.\n')).toMatchObject({ met: 'both', text: '# Why\n\nOne more.\n\n# What\n\nThree.\n' })
    expect(onto(paper, '# Why\n\nOne less.\n\n# What\n\nTwo.\n')).toMatchObject({ met: 'over', text: '# Why\n\nOne more.\n\n# What\n\nTwo.\n', row: { now: '# Why\n\nOne less.\n\n# What\n\nTwo.\n' } })
    expect(onto(paper, '')).toMatchObject({ met: 'gone', text: '# Why\n\nOne more.\n\n# What\n\nTwo.\n' })
  })
})

describe('the box of a task', () => {
  const TASKS = '## 1. Codes\r\n\r\n- [ ] 1.1 Read the code\r\n* [X] 1.2 Count it\r\n- [] 1.3 Say so'
  const first = { n: '1.1', text: 'Read the code', done: false, line: 3 }

  it('is turned, and nothing else', () => {
    expect(ticked(TASKS, first)).toBe(TASKS.replace('- [ ] 1.1', '- [x] 1.1'))
    expect(ticked(TASKS, { n: '1.2', text: 'Count it', done: true, line: 4 })).toBe(TASKS.replace('[X]', '[ ]'))
  })

  it('is that of the same task where the lines moved', () => {
    expect(ticked(`# Tasks\n\n${TASKS}`, first)).toBe(`# Tasks\n\n${TASKS.replace('- [ ] 1.1', '- [x] 1.1')}`)
  })

  it('stays when somebody else turned it, and is missed when it is gone', () => {
    expect(ticked(TASKS.replace('- [ ] 1.1', '- [x] 1.1'), first)).toBe(null)
    expect(() => ticked(TASKS.replace('Read', 'Write'), first)).toThrow('This task is not in the file any more')
  })
})

describe('a file line by line', () => {
  const inRows = (now, was) => rowsIn(now, was).map((row) => [row.n ?? '', row.was === undefined || row.was === row.text ? '' : row.was === null ? '+' : row.text === null ? '-' : '~', row.head ? 'H' : '', row.text ?? row.was].filter((one) => one !== '').join(' '))

  it('has its headings, but for those in code', () => {
    expect(inRows('# A\n```\n# B\n```\nC\n')).toEqual(['1 H # A', '2 ```', '3 # B', '4 ```', '5 C'])
  })

  it('says which came, which went, and which say something else', () => {
    expect(inRows('# A\n\nThe shop takes a code.\nE\nF', '# A\n\nThe system takes a code.\nD\nF')).toEqual(['1 H # A', '2', '3 ~ The shop takes a code.', '- D', '4 + E', '5 F'])
    expect([inRows('A\n', ''), inRows('', 'A'), inRows('A\n', 'A')]).toEqual([['1 + A'], ['- A'], ['1 A']])
  })
})

describe('where the keyboard begins', () => {
  const form = fieldsOf(oneIn(ODD, 'Valid codes'))

  it('is at the words that somebody marked, over the end of a line too', () => {
    expect(wordsIn(form, 'entered in small')).toEqual({ id: 's0.1', at: [6, 22] })
    expect(wordsIn(form, 'Too late')).toEqual({ id: 's1', at: [0, 8] })
    expect([wordsIn(form, 'nowhere'), wordsIn(form, ''), wordsIn(form, '(')]).toEqual([null, null, null])
  })

  it('is at what a new file asks for first', () => {
    const text = '# Proposal\n\n## Why\n\n<!-- Why it is\nneeded -->\n'
    expect(text.slice(...hintIn(text))).toBe('<!-- Why it is\nneeded -->')
    expect(hintIn('# Proposal')).toEqual([0, 0])
  })

  it('is where the way back changed something', () => {
    expect(changedAt('text', { text: 'one more three' }, { text: 'one three' })).toEqual([4, 4])
    expect(changedAt('s0', form, { ...form, cases: [] })).toEqual([0, 0])
  })
})

describe('the drafts of a project', () => {
  const storeWith = (value) => {
    const store = { value, get: async () => ({ value: store.value }), update: vi.fn(async (_, does) => void (store.value = does(store.value))) }
    return store
  }
  const draft = codes()

  it('are in the store a moment later, and gone from it at once', async () => {
    vi.useFakeTimers()
    const store = storeWith(null)
    const drafts = new Drafts({ store })
    drafts.put('a', draft)
    drafts.put('a', withForm(draft, { text: 'It MUST.' }))
    expect(store.update).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect([store.update.mock.calls.length, store.value.a.draft.form.text]).toEqual([1, 'It MUST.'])
    drafts.drop('a')
    await vi.advanceTimersByTimeAsync(0)
    expect([store.value, drafts.of('a')]).toEqual([{}, null])
    vi.useRealTimers()
  })

  it('leave those of another window, and take over what it wrote', async () => {
    const store = storeWith({ theirs: { at: 1, draft }, odd: 'no draft', old: { at: 1, draft: {} } })
    const drafts = new Drafts({ store })
    await drafts.read()
    expect([...drafts.all.keys()]).toEqual(['theirs'])
    drafts.put('mine', draft)
    store.value = { ...store.value, more: { at: 2, draft } }
    await drafts.read() // what is not in the store yet stays
    expect([...drafts.all.keys()].toSorted()).toEqual(['mine', 'more', 'theirs'])
    await drafts.save()
    expect(Object.keys(store.value).toSorted()).toEqual(['mine', 'more', 'theirs'])
  })

  it('make room for the newest', async () => {
    const store = storeWith(Object.fromEntries(Array.from({ length: 14 }, (_, at) => [`d${at}`, { at, draft }])))
    const drafts = new Drafts({ store })
    drafts.put('mine', draft)
    await drafts.save()
    expect(Object.keys(store.value)).toEqual(['mine', ...Array.from({ length: 11 }, (_, i) => `d${13 - i}`)])
  })

  it('stay owed to a store that did not take them', async () => {
    const store = storeWith(null)
    store.update.mockRejectedValueOnce(new Error('the store is full'))
    const drafts = new Drafts({ store })
    drafts.put('a', draft)
    await expect(drafts.save()).rejects.toThrow('the store is full')
    await drafts.save()
    expect(Object.keys(store.value)).toEqual(['a'])
  })
})
