// Speak's scripts: a text in Markdown that a person, an AI and git can all work with.
import { describe, expect, it } from 'vitest'
import { block, call, giveVoice, people, sayBy, someone, understand } from '../../../extensions/speak/doc/cast.js'
import { check, sentences } from '../../../extensions/speak/doc/check.js'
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

  it('begins with the first of its cast where a line has no name yet', () => {
    const script = read('---\ncast: Narrator = Simone, Guest = Owen\n---\n\nOpen the shop.\n\nGuest: Why?\n')
    expect(lines(script).map((item) => [item.who, spoken(script, item).voice])).toEqual([['Narrator', 'f06'], ['Guest', 'm3']])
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

  it('takes a row for a line of its own where somebody else begins to speak in it, and for a part or a silence', () => {
    const script = read('---\ncast: Host = Amy\n---\nHost: One,\nstill one.\n**Toby:** Two.\n[pause 2]\n## A part\nHost:\nThree.\n<!-- a note -->\nFour.\n')
    expect(script.items.map(({ kind, who, text, pause }) => [kind, who, text, pause])).toEqual([
      ['line', 'Host', 'One,\nstill one.', null],
      ['line', 'Toby', 'Two.', 2],
      ['part', undefined, 'A part', undefined],
      ['line', 'Host', 'Three.', null],
      ['note', undefined, 'a note', undefined],
      ['line', 'Host', 'Four.', null],
    ])
    expect(read(write(script)).items.map(({ id, ...item }) => item)).toEqual(script.items.map(({ id, ...item }) => item))
  })

  it('comes back from its file as it was, whatever stands in its lines', () => {
    const rows = ['Amy: said', '\\Amy: said', '\\', '# one', '## two', '[pause 3]', '<!-- a -->', '<!--', '-->', '---', 'Host: x', 'host:', '**Host:** y', 'plain', '  far in', 'a: b']
    let seed = 7
    const next = (n) => {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5) >>> 0
      return seed % n
    }
    for (let round = 0; round < 400; round++) {
      const script = { ...read('---\ncast: Host = Amy\n---\n'), title: 'Any' }
      script.items = Array.from({ length: 1 + next(4) }, (_, i) => ({ id: `x${i}`, kind: 'line', text: Array.from({ length: 1 + next(4) }, () => rows[next(rows.length)]).join('\n').trim(), who: ['Host', 'Amy', 'Toby'][next(3)], pause: next(3) ? null : 2 }))
      const file = write(script)
      expect(lines(read(file)).map(({ who, text, pause }) => [who, text, pause])).toEqual(script.items.map(({ who, text, pause }) => [who, text, pause]))
      expect(write(read(file))).toBe(file)
    }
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

describe('a script that an AI hands over', () => {
  const said = ({ script }) => lines(script).map(({ who, text }) => `${who}: ${text}`)

  it('has people whom nobody named before, each with a voice of their own', () => {
    const one = understand('**Host:** Is it done?\n\n**Ada (laughs):** It is.\n**Bob Ray**: Nearly.', { cast: { Host: 'Simone' }, taken: ['Kenzie'] })
    expect(said(one)).toEqual(['Host: Is it done?', 'Ada: It is.', 'Bob Ray: Nearly.'])
    expect([one.came, one.script.cast]).toEqual([['Ada', 'Bob Ray'], { Host: 'Simone', Ada: 'Owen', 'Bob Ray': 'Amy' }])
  })

  it('has none for what only looks like a name', () => {
    const text = 'Host: Two things matter.\n\nStep 1: Open it.\n\nStep 2: Press the key.\n\nNote: It is quick.\n\nRemember this: It is free.'
    const { came, script } = understand(text)
    expect([came, people(script)]).toEqual([[], ['Kenzie']])
    expect(understand('Ada: Hello.').came).toEqual([])
    // A text that somebody pastes may be anything.
    expect(understand('Ada: Hello.\n\nOne.\n\nTwo.\n\nThree.\n\nBob: Bye.', { half: true }).came).toEqual([])
  })
})

describe('what is hard to follow by ear', () => {
  const found = (text) => check(read(text)).map(({ n, say }) => `${n}: ${say}`)

  it('is a long sentence, a long line, code, an address and a stage direction', () => {
    const long = `Say ${'what they see and '.repeat(9)}stop.`
    expect(found(`${long} Short.\n\nRun npm test --watch.\n\nSee https://example.invalid/a.\n\n(laughs) Yes.\n\n${'It is so. '.repeat(80)}\n\n…\n\nIt costs 20% (or less) and/or 3/4.`)).toEqual([
      '1: “Say what they see and what they see and…” is one sentence of 38 words: make two or three of it',
      '2: it has code in it, which nobody follows by ear: say what it does',
      '3: the address https://example.invalid/a is read out sign by sign: say what is there instead',
      '4: (laughs) is read out as it stands: no voice can do it. Take it out, or make it a note: <!-- … -->',
      '5: it goes on for 57 seconds without a stop: make several lines of it',
      '6: nothing of it can be heard',
    ])
  })

  it('is two people with one voice, in the script as a whole', () => {
    const script = read('---\ncast: Ada = Amy, Bob = Amy\n---\nAda: Yes.\n\nBob: No.\n')
    expect(check(script)).toEqual([{ n: null, say: 'Ada and Bob both have Amy’s voice: one cannot tell who speaks' }])
    expect(check(script, [script.items[0].id])).toEqual([])
  })

  it('knows where a sentence ends', () => {
    expect(sentences('It is v2.5.1 now. Is it?  Yes! It costs 3.50 euros… Done')).toEqual(['It is v2.5.1 now.', 'Is it?', 'Yes!', 'It costs 3.50 euros…', 'Done'])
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
      ['line', 'step', '2: Ship'],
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
