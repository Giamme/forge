// @vitest-environment node
// openspec-write.test.js: what the Writer's words become in a change's files (write/).
import { describe, expect, it } from 'vitest'
import { filled, requirementText, withoutRequirement, withPurpose, withRequirement } from '../../../extensions/openspec/write/delta.js'
import { asIn } from '../../../extensions/openspec/write/lines.js'
import { begun, isName, nameFrom, rulesFor, rulesIn } from '../../../extensions/openspec/write/paper.js'
import { deltaOf, specOf } from '../../../extensions/openspec/read/spec.js'

const CODE = { kind: 'added', name: 'Valid codes', text: 'The system SHALL accept a code up to its last day.', scenarios: [{ name: 'In time', when: 'a code is entered on its last day', then: 'it counts' }] }
const ONE = `# Spec Delta

## ADDED Requirements

### Requirement: Valid codes
The system SHALL accept a code up to its last day.

#### Scenario: In time
- **WHEN** a code is entered on its last day
- **THEN** it counts`

const SPEC = specOf(`## Purpose

What an order holds.

## Requirements

### Requirement: Order total
The total SHALL be the sum.

#### Scenario: Without a code
- **WHEN** an order holds 3 shirts
- **THEN** its total is 60.00

#### Scenario: Empty
* when nothing is in it
* then it has no total
`)

describe('a requirement as OpenSpec writes it', () => {
  it('has its words, and a heading with steps for each scenario', () => {
    expect(withRequirement('', CODE)).toBe(ONE)
  })

  it('goes on with AND where a step has several lines, and says no word twice', () => {
    const text = requirementText({ name: 'A', text: 'It MUST.', scenarios: [{ name: 'B', given: 'Given a cart\n- and a code', when: '**WHEN** the person pays', then: 'THEN the cart is empty\nBUT the code stays\nGiven names are kept\n\nand a mail goes out' }] })
    expect(text).toBe(`### Requirement: A
It MUST.

#### Scenario: B
- **GIVEN** a cart
- **AND** a code
- **WHEN** the person pays
- **THEN** the cart is empty
- **BUT** the code stays
- **AND** Given names are kept
- **AND** a mail goes out`)
  })

  it('keeps words that only sound like one of a step', () => {
    const [line] = requirementText({ name: 'A', text: '', scenarios: [{ name: 'B', then: 'Whenever it rains, and only then' }] }).split('\n').slice(-1)
    expect(line).toBe('- **THEN** Whenever it rains, and only then')
  })
})

describe('the file of what a change does to a spec', () => {
  it('gets a second requirement after the first, and sections in the order that OpenSpec has', () => {
    let text = withRequirement(ONE, { ...CODE, name: 'One code', scenarios: [] })
    text = withRequirement(text, { kind: 'renamed', name: 'Number', was: 'Order number' })
    text = withRequirement(text, { kind: 'modified', name: 'Order total', text: 'Less the code.', scenarios: [] })
    text = withRequirement(text, { kind: 'removed', name: 'By mail', reason: 'Nobody uses it', migration: 'They use the page' })
    expect(text.split('\n').filter((line) => /^[#*-]/.test(line) && !/WHEN|THEN/.test(line))).toEqual([
      '# Spec Delta', '## ADDED Requirements', '### Requirement: Valid codes', '#### Scenario: In time', '### Requirement: One code',
      '## MODIFIED Requirements', '### Requirement: Order total', '## REMOVED Requirements', '### Requirement: By mail', '**Reason**: Nobody uses it', '**Migration**: They use the page',
      '## RENAMED Requirements', '- FROM: `### Requirement: Order number`', '- TO: `### Requirement: Number`',
    ])
    expect(text).not.toMatch(/\n\n\n/)
    expect(deltaOf(text).deltas.map(({ kind, name }) => `${kind} ${name}`)).toEqual(['added Valid codes', 'added One code', 'modified Order total', 'removed By mail', 'renamed Number'])
  })

  it('says a requirement once: what it said before gives way, wherever that stood', () => {
    const again = withRequirement(ONE, { ...CODE, text: 'The system SHALL accept it.' })
    expect(deltaOf(again).deltas).toMatchObject([{ kind: 'added', text: 'The system SHALL accept it.' }])
    const other = withRequirement(again, { ...CODE, kind: 'modified', name: 'Codes that count', was: 'Valid codes' })
    expect(other).not.toContain('ADDED')
    expect(deltaOf(other)).toMatchObject({ deltas: [{ kind: 'modified', name: 'Codes that count', was: 'Valid codes' }], wrong: [] })
    const third = withRequirement(other, { ...CODE, kind: 'modified', name: 'Codes', was: 'Valid codes' })
    expect(deltaOf(third)).toMatchObject({ deltas: [{ kind: 'modified', name: 'Codes', was: 'Valid codes' }] })
    expect(third.match(/Requirement:/g)).toHaveLength(3)
    // One that stands there twice is one from then on.
    expect(deltaOf(withRequirement(`${ONE}\n\n${ONE.split('\n\n').slice(2).join('\n\n')}`, CODE)).deltas).toHaveLength(1)
  })

  it('leaves everything else in the file alone', () => {
    const own = `# My own title\n\nA word before.\n\n## ADDED Requirements\n### Requirement: First\n* It SHALL.\n\n\`\`\`\n### Requirement: in code\n\`\`\`\n\n## Notes\n\nKept.   \n`
    const text = withRequirement(own, CODE)
    for (const part of ['# My own title\n\nA word before.', '### Requirement: First\n* It SHALL.\n\n```\n### Requirement: in code\n```\n\n### Requirement: Valid codes', '## Notes\n\nKept.   ']) expect(text).toContain(part)
    expect(withoutRequirement(text, 'Valid codes')).toBe(own)
  })

  it('has nothing left where its last requirement goes, and its section goes with it', () => {
    expect(withoutRequirement(ONE, 'Valid codes')).toBe('')
    const both = withRequirement(ONE, { kind: 'modified', name: 'New', was: 'Old', text: 'It SHALL.', scenarios: [] })
    expect(withoutRequirement(both, 'New')).toBe(`${ONE}`)
    expect(withoutRequirement(both, 'Old')).toBe(`${ONE}`)
    expect(withoutRequirement(ONE, 'Another')).toBe(ONE)
  })

  it('says first what a new spec is for', () => {
    const text = withPurpose(ONE, 'Which codes count.')
    expect(text.startsWith('# Spec Delta\n\n## Purpose\n\nWhich codes count.\n\n## ADDED Requirements')).toBe(true)
    expect(withPurpose(text, 'Another.')).toBe(text.replace('Which codes count.', 'Another.'))
    expect(withPurpose('', 'Alone.')).toBe('# Spec Delta\n\n## Purpose\n\nAlone.')
  })

  it('keeps the line ends of the file', () => {
    expect(asIn('a\r\nb\r\n', 'a\nc')).toBe('a\r\nc\r\n')
    expect(asIn('\ufeffa\n', 'b\r\n\n\n')).toBe('\ufeffb\n')
    expect(asIn(null, 'b')).toBe('b\n')
  })
})

describe('what nobody named', () => {
  const [old] = SPEC.requirements
  it('stays as the spec has it, for a change says all of a requirement', () => {
    const one = filled({ kind: 'modified', name: 'Order total', scenarios: [{ name: 'With a code', when: 'it has one of 10%', then: 'its total is 54.00' }] }, null, old)
    expect(one.text).toBe('The total SHALL be the sum.')
    expect(requirementText(one)).toBe(`${old.raw}\n\n#### Scenario: With a code\n- **WHEN** it has one of 10%\n- **THEN** its total is 54.00`)
  })

  it('or as the change has it so far', () => {
    const own = deltaOf(withRequirement('', filled({ kind: 'modified', name: 'Order total', text: 'Less the code.', scenarios: [{ name: 'Empty', when: 'it is empty', then: 'it is 0.00' }, { name: 'Two', then: 'no' }] }, null, old))).deltas[0]
    const next = filled({ kind: 'modified', name: 'Order total', scenarios: [{ name: 'Two', then: 'yes' }] }, own, old)
    expect(next.text).toBe('Less the code.')
    expect(next.scenarios.map(({ name }) => name)).toEqual(['Without a code', 'Empty', 'Two'])
    expect(requirementText(next)).toContain('it is 0.00')
    expect(requirementText(next)).toContain('- **THEN** yes')
    expect(filled({ kind: 'modified', name: 'Order total', drop: ['Two'] }, own, old).scenarios).toHaveLength(2)
    // What was said of why it goes is no text of a requirement that stays.
    expect(filled({ kind: 'modified', name: 'Order total' }, { kind: 'removed', text: '**Reason**: x', scenarios: [] }, old).text).toBe(old.text)
  })
})

describe('the files of a change', () => {
  it('have rules and a form: the project’s own, or those for OpenSpec’s way', () => {
    expect(rulesFor({ id: 'proposal' }).form).toMatch(/^# Proposal\n\n## Why\n/)
    for (const id of ['proposal', 'specs', 'design', 'tasks']) for (const part of Object.values(rulesFor({ id }))) expect(part.length).toBeGreaterThan(30)
    expect(rulesFor({ id: 'brief', about: 'What and why', says: 'Be brief.\n' }, '# Brief\n')).toEqual({ about: 'What and why', says: 'Be brief.', form: '# Brief\n' })
    expect(rulesFor({ id: 'brief' })).toEqual({ about: '', says: '', form: '' })
  })

  it('or what the command says of them', () => {
    const said = { stdout: `- Generating\n${JSON.stringify({ description: 'd', instruction: 'i\n', template: 't', context: 'c', rules: ['r'] })}` }
    expect(rulesIn(said)).toEqual({ about: 'd', says: 'i', form: 't', context: 'c', rules: ['r'] })
    expect(rulesIn({ stdout: '{"status":[{"code":"change_error"}]}' })).toBe(null)
    expect(rulesIn({ stdout: 'Error' })).toBe(null)
  })

  it('begin with somebody’s words where it asks why', () => {
    const text = begun(rulesFor({ id: 'proposal' }).form, 'People type their address again.\n\nTwice.\n')
    expect(text).toContain('## Why\n\nPeople type their address again.\n\nTwice.\n\n## What Changes\n')
    expect(text.endsWith('-->\n')).toBe(true)
    expect(begun('# Brief\n\n## The problem\n\n## The rest', 'It is old.')).toBe('# Brief\n\n## The problem\n\nIt is old.\n\n## The rest\n')
    expect(begun('No heading', 'Words')).toBe('No heading\n\nWords\n')
    expect(begun('', 'Words')).toBe('Words\n')
    expect(begun('# A\n', ' ')).toBe('# A\n')
  })

  it('lie in a folder whose name comes from those words', () => {
    expect(nameFrom('Let people save several addresses, and offer the last one first')).toBe('save-several-addresses-offer-last')
    expect(nameFrom('Überprüfe die Größe')).toBe('uberprufe-die-grosse')
    expect(nameFrom('We should be able to')).toBe('able')
    expect(nameFrom('a the')).toBe('a-the')
    expect(nameFrom('日本語')).toBe('new-change')
    expect(nameFrom('x'.repeat(90))).toHaveLength(40)
    expect(nameFrom('Add codes', (name) => name === 'add-codes' || name === 'add-codes-2')).toBe('add-codes-3')
    for (const name of ['a', '100-add', 'add-a-b']) expect(isName(name)).toBe(true)
    for (const name of ['', '-a', 'a-', 'a--b', 'A', 'a_b', 'a b', 'a/b', '../a', 'a.b']) expect(isName(name)).toBe(false)
  })
})
