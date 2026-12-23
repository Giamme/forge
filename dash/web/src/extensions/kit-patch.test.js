// @vitest-environment node
// What a change did to a text, done again and taken back (the kit's patch.js): also where its parts lie close together, as
// when a file that another program wrote is laid out anew, and where others changed the lines beside it meanwhile.
import { describe, expect, it } from 'vitest'
import { diff, patch } from '../../../internal/extensions/kit/patch.js'

// seeded gives the same numbers in every run.
const seeded = (n) => () => {
  n = (Math.imul(n ^ (n >>> 15), 1 | n) + 0x6d2b79f5) | 0
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296
}

describe('a change of a text', () => {
  it.each([
    ['a line from one another', 'the foot\nthe arm of the lamp\nthe head\n', 'the arm of the lamp\n', 2],
    ['next to one another, which makes them one', 'Foot\nArm\nHead\n', 'Arm\n', 1],
  ])('goes there and back when its parts are %s', (_, before, after, parts) => {
    const change = diff(before, after)
    expect(change).toHaveLength(parts)
    expect(patch(before, change)).toBe(after)
    expect(patch(after, change, true)).toBe(before)
  })

  it('goes there and back as an older Forge kept it: with what was around each part before', () => {
    const before = 'the foot\nthe arm of the lamp\nthe head\n'
    const kept = [
      { at: 0, old: 'the foot\n', now: '', pre: '', post: 'the arm of the lamp\nthe head\n' },
      { at: 29, old: 'the head\n', now: '', pre: 'the foot\nthe arm of the lamp\n', post: '' },
    ]
    expect(patch(before, kept)).toBe('the arm of the lamp\n')
    expect(patch('the arm of the lamp\n', kept, true)).toBe(before)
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
})
