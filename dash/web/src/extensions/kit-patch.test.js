// @vitest-environment node
// What a change did to a text, done again and taken back (the kit's patch.js): also where its parts lie close together, as
// when a file that another program wrote is laid out anew, and where others changed the lines beside it meanwhile. And
// what comes of two changes of the same text.
import { describe, expect, it } from 'vitest'
import { Changes, diff, merge, patch } from '../../../internal/extensions/kit/patch.js'

// seeded gives the same numbers in every run.
const seeded = (n) => () => {
  n = (Math.imul(n ^ (n >>> 15), 1 | n) + 0x6d2b79f5) | 0
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296
}

describe('a change of a text', () => {
  it('goes there and back when its parts are a line from one another', () => {
    const [before, after] = ['Foot\nArm\nHead\n', 'Arm\n']
    const change = diff(before, after)
    expect(patch(before, change)).toBe(after)
    expect(patch(after, change, true)).toBe(before)
  })

  it('goes there and back however close its parts lie, also in a text that is longer by now', () => {
    const WORDS = ['{', '}', '  },', '  "name": "Foot",', '  0.6,', '  0,', '  "size": [', '  ],', '', 'one two three four five six seven eight nine ten', '  "material": "steel"']
    const more = 'somebody else wrote this line meanwhile, which is long enough to be far from all others\nand this one\n'
    for (let seed = 1; seed <= 600; seed++) {
      const random = seeded(seed * 7919)
      const pick = (list) => list[Math.floor(random() * list.length)]
      const lines = Array.from({ length: 8 + Math.floor(random() * 40) }, (_, i) => (seed % 2 ? `line ${i} ${pick(WORDS)}` : pick(WORDS)))
      const changed = lines.flatMap((line, i) => {
        const how = i < 4 ? 1 : random()
        if (how < 0.2) return []
        if (how < 0.4) return [line.slice(0, line.length >> 1) + pick(['x', ' 12', '", "']) + line.slice(line.length >> 1)]
        return how < 0.6 ? [line, `${pick(WORDS)} new`] : [line]
      })
      const [before, after] = [lines, changed].map((all) => `${all.join('\n')}\n`)
      const change = diff(before, after)
      expect(patch(before, change), `there, ${seed}`).toBe(after)
      expect(patch(after, change, true), `back, ${seed}`).toBe(before)
      expect(patch(more + before, change), `there in a longer one, ${seed}`).toBe(more + after)
      expect(patch(more + after, change, true), `back in a longer one, ${seed}`).toBe(more + before)
    }
  })

  it('is taken back beside a line that somebody else changed since, and not where they changed the same', () => {
    const line = (name, radius) => `    { "name": "${name}", "radius": ${radius} },\n`
    const before = line('Foot', 1) + line('Arm', 2) + line('Head', 3) + line('Bulb', 4) + line('Cord', 5)
    const change = diff(before, before.replace(line('Head', 3), ''))
    const since = before.replace(line('Head', 3), '').replace(line('Bulb', 4), line('Bulb', 44))
    expect(patch(since, change, true)).toBe(before.replace(line('Bulb', 4), line('Bulb', 44)))
    const larger = diff(before, before.replace('"radius": 3', '"radius": 3.25'))
    expect(patch(before.replace('"radius": 3', '"radius": 9'), larger, true)).toBeNull()
  })

  it('is as small as it can be in a text that is all on one line, so that another one of it stays', () => {
    const tag = (id, x, more = '') => `<rect id="${id}" x="${x}" width="4"${more}/>`
    const page = (...tags) => `<svg viewBox="0 0 24 24">${tags.join('')}</svg>`
    const before = page(tag('a', 1), tag('b', 2), tag('c', 3), tag('d', 4))
    // One moves the first and the last, another colours the one between them.
    const moved = diff(before, page(tag('a', 11), tag('b', 2), tag('c', 3), tag('d', 14)))
    expect(moved.map((one) => [one.old, one.now])).toEqual([['1', '11'], ['4', '14']])
    const coloured = page(tag('a', 1), tag('b', 2, ' fill="red"'), tag('c', 3), tag('d', 4))
    const both = page(tag('a', 11), tag('b', 2, ' fill="red"'), tag('c', 3), tag('d', 14))
    expect(patch(coloured, moved)).toBe(both)
    expect(patch(both, moved, true)).toBe(coloured)
    const rules = '.a{color:red;margin:0}.b{color:red;margin:0}.c{color:red;margin:0}'
    const spaced = diff(rules, rules.replace('.a{color:red;margin:0}', '.a{color:red;margin:8px}').replace('.c{color:red', '.c{color:blue'))
    expect(patch(rules.replace('.b{color:red', '.b{color:green'), spaced)).toBe('.a{color:red;margin:8px}.b{color:green;margin:0}.c{color:blue;margin:0}')
  })
})

describe('two changes of the same text', () => {
  const stops = '<stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/>'
  const fade = (id, inside = stops) => `<linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">${inside}</linearGradient>`
  const FADES = fade('one') + fade('two') + fade('three')

  it('are both kept where they were made, also where the same stands three times', () => {
    const mine = fade('one') + fade('two', stops.replace('#f00', '#f09')) + fade('three')
    const theirs = fade('one') + fade('two', '<stop offset="0" stop-color="#f00"/>') + fade('three')
    const both = fade('one') + fade('two', '<stop offset="0" stop-color="#f09"/>') + fade('three')
    expect(merge(FADES, mine, theirs)).toBe(both)
    expect(merge(FADES, theirs, mine)).toBe(both)
    expect(merge(FADES, mine, FADES)).toBe(mine)
    expect(merge(FADES, FADES, theirs)).toBe(theirs)
    expect(merge(FADES, mine, mine)).toBe(mine)
  })

  it('are both kept where each adds something in the same place, and once where they do the same', () => {
    const list = '<ul>\n  <li>one</li>\n  <li>two</li>\n</ul>\n'
    const add = (text, row) => text.replace('</ul>', `  <li>${row}</li>\n</ul>`)
    expect(merge(list, add(list, 'mine'), add(list, 'theirs'))).toBe(add(add(list, 'theirs'), 'mine'))
    const same = add(list, 'three')
    expect(merge(list, same.replace('one', 'eins'), same)).toBe(same.replace('one', 'eins'))
    // Words that are put in between others of one line are at the same place.
    expect(merge('<p>Hi</p>', '<p>Hi, Amy</p>', '<p>Hi, Jack</p>')).toBeUndefined()
  })

  it('do not go together at the same place, unless one is to win there', () => {
    const [mine, theirs] = [FADES.replace('x1="0"', 'x1="0.5"'), FADES.replace('x1="0"', 'x1="0.25"').replace('id="three"', 'id="drei"')]
    expect(merge(FADES, mine, theirs)).toBeUndefined()
    expect(merge(FADES, mine, theirs, { wins: true })).toBe(mine.replace('id="three"', 'id="drei"'))
    // One took away what the other changed.
    expect(merge(FADES, mine, fade('two') + fade('three'))).toBeUndefined()
  })

  it('are both whole, whatever each did to its own lines', () => {
    const WORDS = ['a { margin: 0 }', 'b { margin: 0 }', '<i class="x">1</i>', '<i class="x">1</i><i class="x">1</i>', '}', '', '  "size": 12,']
    const NEW = ['a { margin: 8px }', '<i class="y">1</i>', '<i class="x">12</i><i class="x">1</i>', null, '  "size": 14,\n  "more": 1,']
    for (let seed = 1; seed <= 400; seed++) {
      const random = seeded(seed * 104729)
      const pick = (list) => list[Math.floor(random() * list.length)]
      const lines = Array.from({ length: 12 + Math.floor(random() * 30) }, () => pick(WORDS))
      // Each changes lines of its own, with one between them that both leave alone.
      const [mine, theirs] = [new Map(), new Map()]
      for (let i = 0; i < lines.length; i += 2) if (random() < 0.5) (random() < 0.5 ? mine : theirs).set(i, pick(NEW))
      const text = (...changes) =>
        lines
          .map((line, i) => changes.reduce((now, change) => (change.has(i) ? change.get(i) : now), line))
          .filter((line) => line !== null)
          .map((line) => `${line}\n`)
          .join('')
      const [base, a, b, both] = [text(), text(mine), text(theirs), text(mine, theirs)]
      const made = merge(base, a, b)
      // Where rows that are alike go, it can be told in more than one way which of them went: then it may say no.
      if (made !== undefined) expect(made.split('\n').sort(), `${seed}`).toEqual(both.split('\n').sort())
      if (new Set(lines).size === lines.length) expect(made, `${seed}`).toBe(both)
    }
  })
})

describe('changes that a file does not have yet', () => {
  const TEXT = 'one\ntwo\nthree\nfour\n'
  const did = ({ before, now }) => diff(before, now).map((hunk) => [hunk.old, hunk.now])

  it('go on top of what somebody else writes, and each says what it did itself', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1') })
    const second = changes.add({ from: first.now, now: first.now.replace('two', '2') })
    const there = TEXT.replace('four', 'four\nfive')
    expect(changes.onto(TEXT, second.now, there)).toBe('1\n2\nthree\nfour\nfive\n')
    expect([did(first), did(second)]).toEqual([[['one', '1']], [['two', '2']]])
    // The file has the first by now, and then somebody writes again.
    changes.written(first)
    const [is, next] = [first.now, first.now.replace('three', 'drei')]
    expect(changes.onto(is, second.now, next)).toBe('1\n2\ndrei\nfour\nfive\n')
    expect([second.from, second.now, second.lost]).toEqual([next, '1\n2\ndrei\nfour\nfive\n', false])
  })

  it('are lost one by one, where theirs is at the same place', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1') })
    const second = changes.add({ from: first.now, now: first.now.replace('two', '2') })
    expect(changes.onto(TEXT, second.now, TEXT.replace('one', 'eins'))).toBe('eins\n2\nthree\nfour\n')
    expect([first.lost, second.lost]).toEqual([true, false])
    expect([did(first), did(second)]).toEqual([[], [['two', '2']]])
  })

  it('each stand on those before them, also where theirs is at the place of a later one', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1') })
    const second = changes.add({ from: first.now, now: first.now.replace('three', '3') })
    const text = changes.onto(TEXT, second.now, TEXT.replace('three', 'drei'))
    expect(text).toBe('1\ntwo\ndrei\nfour\n')
    expect([first.lost, second.lost, second.now]).toEqual([false, true, text])
    expect(changes.undone()).toBe(text) // without the second, the first is there still
  })

  it('go on with the last one, as long as nobody changed that', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1') })
    changes.written(first)
    const there = first.now.replace('four', '4')
    expect(changes.onto(first.now, first.now, there)).toBe(there)
    expect(changes.last.before).toBe(TEXT.replace('four', '4'))
    changes.onto(there, there, there.replace('1', 'eins'))
    expect(changes.last).toBeNull()
  })

  it('go on without one that the file does not get', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1') })
    const second = changes.add({ from: first.now, now: first.now.replace('two', '2') })
    const third = changes.add({ from: second.now, now: second.now.replace('1', '1 and a half') })
    // What the third made of the first is nothing without it. The second is.
    expect(changes.dropped(first, third.now)).toBe('one\n2\nthree\nfour\n')
    expect([second, third].map((one) => [did(one), one.lost])).toEqual([[[['two', '2']], false], [[], true]])
    expect(changes.dropped(second, second.now)).toBe(TEXT)
    // A file that was to come does not, nor does one go.
    const made = new Changes()
    expect(made.dropped(made.add({ from: null, now: TEXT }), TEXT)).toBeNull()
    expect(made.dropped(made.add({ from: TEXT, now: null }), null)).toBe(TEXT)
    expect([made.list, made.last]).toEqual([[], null])
  })

  it('go to the file together, once it takes them again', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1'), before: 'what its step began with' })
    expect(changes.written(first)).toEqual({ from: 'what its step began with', lost: false })
    const second = changes.add({ from: first.now, now: first.now.replace('two', '2'), before: 'what its step began with' })
    const third = changes.add({ from: second.now, now: second.now.replace('four', '4') })
    // The file did not get the second. The step that it was to go on with is written, and the next one holds both.
    expect(changes.written(third)).toEqual({ from: first.now, lost: false })
    expect(changes.list).toEqual([])
    // One of those that went along was lost to somebody else.
    const [fourth, fifth] = ['three', 'four'].map((word, i) => changes.add({ from: TEXT, now: TEXT.replace(word, `${i}`) }))
    fourth.lost = true
    expect(changes.written(fifth)).toEqual({ from: TEXT, lost: true })
  })

  it('are taken back from the last one on, with those that it went on with', () => {
    const changes = new Changes()
    const first = changes.add({ from: TEXT, now: TEXT.replace('one', '1') })
    const second = changes.add({ from: first.now, now: first.now.replace('two', '2') })
    changes.add({ from: second.now, now: second.now.replace('two', '2 and a half'), joined: second })
    expect(changes.undone()).toBe(first.now)
    expect([changes.list, changes.last]).toEqual([[first], null])
    expect(changes.undone()).toBe(TEXT)
    // What it went on with is in the file by now: that stays.
    changes.add({ from: first.now, now: TEXT, joined: first })
    expect([changes.undone(), changes.list]).toEqual([first.now, []])
  })

  it('may be of a file that comes, or goes', () => {
    const changes = new Changes()
    const made = changes.add({ from: null, now: TEXT })
    expect(changes.onto(null, TEXT, 'theirs\n')).toBe('theirs\n')
    expect(made.lost).toBe(true)
    changes.written(made)
    const edited = changes.add({ from: 'theirs\n', now: 'mine\n' })
    expect(changes.onto('theirs\n', 'mine\n', null)).toBeNull()
    expect(edited.lost).toBe(true)
  })
})
