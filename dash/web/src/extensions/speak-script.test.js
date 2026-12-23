// Speak's scripts: a text in Markdown that a person, an AI and git can all work with.
import { describe, expect, it } from 'vitest'
import { block, call, giveVoice, people, sayBy, someone } from '../../../extensions/speak/doc/cast.js'
import { follow, lines, read, spoken, write } from '../../../extensions/speak/doc/script.js'
import { listen, spokenLines } from '../../../extensions/speak/doc/text.js'
import { plain } from '../../../extensions/speak/engine/words.js'

const TEXT = `---
cast: Host = Kenzie, Guest = Owen
file: assets/voice/welcome.ogg
captions: vtt
mood: calm
---
# Welcome

Host: Welcome to the shop.
Ask for a feature.

This is said by the host too.

[pause 1.5]

Guest: And who does the work?

## The second part

<!-- nobody hears

this -->

Guest: Note: nobody is called Note.
`

describe('a script', () => {
  it('is read as it is written by hand, and written the same way', () => {
    const script = read(TEXT)
    expect(script).toMatchObject({ title: 'Welcome', cast: { Host: 'Kenzie', Guest: 'Owen' }, file: { to: 'assets/voice/welcome.ogg', captions: 'vtt' }, extra: ['mood: calm'] })
    expect(script.items.map(({ kind, who, text, pause }) => [kind, who, text, pause])).toEqual([
      ['line', 'Host', 'Welcome to the shop.\nAsk for a feature.', null],
      ['line', 'Host', 'This is said by the host too.', 1.5],
      ['line', 'Guest', 'And who does the work?', null],
      ['part', undefined, 'The second part', undefined],
      ['note', undefined, 'nobody hears\n\nthis', undefined],
      ['line', 'Guest', 'Note: nobody is called Note.', null],
    ])
    expect(write(script)).toBe(TEXT.replace('\nGuest: Note', '\nNote'))
    expect(spoken(script, script.items[2])).toEqual({ voice: 'm3', text: 'And who does the work?' })
  })

  it('begins with the first voice where nobody is named, and takes a voice by its name', () => {
    const script = read('Hello.\n\nmagnus: In a world.\n\nToby\n')
    expect(lines(script).map(({ who, text }) => `${who}: ${text}`)).toEqual(['Kenzie: Hello.', 'Magnus: In a world.', 'Magnus: Toby'])
    expect(write(script)).toBe('Kenzie: Hello.\n\nMagnus: In a world.\n\nToby\n')
  })

  it('keeps a line a line, whatever it begins with', () => {
    const script = read('')
    const texts = ['# not a title', '[pause 3]', '<!-- heard -->', '\\ a backslash', 'Kenzie: is my name', '---']
    script.items = texts.map((text, i) => ({ id: `x${i}`, kind: 'line', text, who: 'Amy', pause: null }))
    const again = read(write(script))
    expect(lines(again).map(({ who, text }) => [who, text])).toEqual(texts.map((text) => ['Amy', text]))
    expect(write(again)).toBe(write(script))
  })

  it('has no empty row inside a line, and leaves an empty line out', () => {
    const script = read('')
    script.items = [{ id: 'a', kind: 'line', text: 'One.\n\n\nTwo. ', who: 'Amy', pause: 0.4 }, { id: 'b', kind: 'line', text: '  ', who: 'Jack', pause: 2 }]
    expect(write(script)).toBe('Amy: One.\nTwo.\n')
  })

  it('keeps the ids of its lines when somebody else changes the file', () => {
    const before = read('Amy: One.\n\nTwo.\n\nThree.\n\nJack: Four.\n')
    const [one, two, three, four] = before.items.map(({ id }) => id)
    const after = follow(before, 'Amy: One.\n\nTwo and a half.\n\nNew.\n\nThree.\n\nJack: Four.\n')
    expect(after.items.map(({ id, text }) => [id, text])).toEqual([[one, 'One.'], [two, 'Two and a half.'], [expect.not.stringMatching(`^(${one}|${two}|${three}|${four})$`), 'New.'], [three, 'Three.'], [four, 'Four.']])
  })

  it('keeps a line that was just begun when somebody else changes the file', () => {
    const before = read('Amy: One.\n\nTwo.\n')
    before.items.splice(1, 0, { id: 'new', kind: 'line', text: '', who: 'Amy', pause: null })
    expect(follow(before, 'Amy: One.\n\nTwo and a half.\n').items.map(({ id, text }) => [id, text])).toEqual([[before.items[0].id, 'One.'], ['new', ''], [before.items[2].id, 'Two and a half.']])
  })
})

describe('who speaks', () => {
  const script = () => read('---\ncast: Host = Kenzie\n---\nHost: One.\n\nTwo.\n\nOwen: Three.\n\nHost: Four.\n')

  it('has a voice, which is theirs everywhere in the script', () => {
    const own = script()
    expect(people(own)).toEqual(['Host', 'Owen'])
    expect(giveVoice(own, 'Host', { name: 'Simone' })).toBe('Host')
    expect(giveVoice(own, 'Owen', { name: 'Earl' })).toBe('Earl')
    expect(write(own)).toBe('---\ncast: Host = Simone\n---\nHost: One.\n\nTwo.\n\nEarl: Three.\n\nHost: Four.\n')
    // Two may speak with one voice: then one of them needs a name.
    sayBy(own, [own.items[1].id], 'Jack')
    expect(giveVoice(own, 'Jack', { name: 'Earl' })).toBe('Earl 2')
    expect(write(own)).toContain('cast: Host = Simone, Earl 2 = Earl\n')
  })

  it('has a name, which nobody else has', () => {
    const own = script()
    expect(call(own, 'Owen', ' Guest: ')).toBe('Guest')
    expect(call(own, 'Host', 'The host')).toBe('The host')
    expect(own.cast).toEqual({ 'The host': 'Kenzie', Guest: 'Owen' })
    expect(() => call(own, 'Guest', 'the Host')).toThrow('another one')
    expect(() => call(own, 'Guest', 'Magnus')).toThrow('another one')
    expect(call(own, 'Guest', '  ')).toBe('Guest')
    expect(people(own)).toEqual(['The host', 'Guest'])
  })

  it('may be somebody new, for one line or a block of them', () => {
    const own = script()
    expect(someone(own)).toBe('Amy')
    const [one, two, three] = own.items.map(({ id }) => id)
    expect([block(own, two), block(own, three)]).toEqual([[one, two], [three]])
    sayBy(own, block(own, one), 'amy')
    expect(people(own)).toEqual(['Amy', 'Owen', 'Host'])
  })
})

describe('a text that was no script', () => {
  it('is a line for each paragraph, or for each row where there are none', () => {
    expect(spokenLines('One.\nTwo.', { who: 'Earl' }).lines.map(({ who, text }) => [who, text])).toEqual([['Earl', 'One.'], ['Earl', 'Two.']])
    expect(spokenLines('One,\ntwo.\n\nThree.', { who: 'Earl' }).lines.map(({ text }) => text)).toEqual(['One,\ntwo.', 'Three.'])
  })

  it('is a dialogue where names stand before the lines: each has a voice of its own', () => {
    const { lines: all, cast } = spokenLines('Ada: Is it done?\n\n**Bob:** Almost.\n\nAda: And now?\n\nKenzie: Now it is.', { who: 'Earl' })
    expect(all.map(({ who, text }) => `${who}: ${text}`)).toEqual(['Ada: Is it done?', 'Bob: Almost.', 'Ada: And now?', 'Kenzie: Now it is.'])
    expect(cast).toEqual({ Ada: 'Owen', Bob: 'Amy' })
  })

  it('has no cast for a note among its paragraphs', () => {
    const { lines: all, cast } = spokenLines('It is done.\n\nNote: it took a day.\n\nThat is all.', { who: 'Earl' })
    expect(cast).toEqual({})
    expect(all[1]).toMatchObject({ who: 'Earl', text: 'Note: it took a day.' })
  })
})

describe('a document to listen to', () => {
  it('says its headings, paragraphs and lists, and names what cannot be said', () => {
    const script = listen(['---', 'draft: true', '---', '# The **plan**', '', 'It has [two parts](docs/a.md) and `one` goal,', 'as *agreed*.', '', '## What to do', '', '- [x] Read it', '- Write', '  it down', '2. Ship', '', '```js', 'let a = 1', 'let b', '```', '', '| a | b |', '| - | - |', '| 1 | 2 |', '| 3 | 4 |', '', '> [!NOTE]', '> Nobody waits.', '', '![A cat](cat.png)', '---', 'End'].join('\n'))
    expect(script.title).toBe('The plan')
    expect(script.items.map(({ kind, text, look }) => [kind, look, text])).toEqual([
      ['line', 'title', 'The plan.'],
      ['line', undefined, 'It has two parts and one goal, as agreed.'],
      ['line', 'head', 'What to do.'],
      ['line', 'item', 'Read it'],
      ['line', 'item', 'Write it down'],
      ['line', 'item', '2: Ship'],
      ['note', undefined, 'Code in js, 2 rows'],
      ['note', undefined, 'A table, 2 rows'],
      ['line', undefined, 'Nobody waits.'],
      ['line', undefined, 'A cat'],
      ['line', undefined, 'End'],
    ])
  })

  it('takes the signs away and leaves what only looks like one', () => {
    expect(plain('**Bold**, *it*, __so__ and snake_case_name, 2 * 3 * 4, ~~gone~~, `a_b`')).toBe('Bold, it, so and snake_case_name, 2 * 3 * 4, gone, a_b')
    expect(plain('See <https://a.example/x> &amp; [the docs][1]<br>')).toBe('See https://a.example/x & the docs')
  })
})
