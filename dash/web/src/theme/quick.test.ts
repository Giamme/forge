// A theme from a few choices: whatever is picked, on any theme and in both modes, the text reads as it did; what was
// set by hand stays; and taking a choice back leaves nothing behind.
import { describe, expect, it } from 'vitest'
import { hexOf, seen } from './colour'
import { contrast, lowPairs, readable } from './contrast'
import { BUILT_IN, colours, isThemeDef, sharedValue, type ThemeDef } from './palettes'
import { ACCENTS, cornersOf, hueOf, quickColours, roomOf, ROOMS, sameTheme, surprise, TINT_MAX, TINTS, withCorners, withQuick, withRoom, withWords, WORDS, wordsOf } from './quick'

const HASH = '#'
const mine = (base: string): ThemeDef => ({ id: 'my-x', name: 'X', base, dark: {}, light: {} })

describe('colours as people see them', () => {
  it('go there and back', () => {
    for (const hex of ['000000', 'ffffff', '171d1a', 'f4efdf', 'ff5f53', '335dbd']) expect(hexOf(seen(HASH + hex)!)).toBe(HASH + hex)
    expect(seen('red')).toBeNull()
    expect(seen(`${HASH}abc`)).toEqual(seen(`${HASH}aabbcc`))
  })

  it('lose colour, not lightness, where a screen cannot show them', () => {
    const shown = seen(hexOf({ l: 0.97, c: 0.3, h: 250 }))!
    expect(shown.l).toBeCloseTo(0.97, 1)
    expect(shown.c).toBeLessThan(0.05)
  })
})

describe('a theme from a few choices', () => {
  it('reads as well as before, whatever is picked', () => {
    for (const theme of BUILT_IN) {
      for (const mode of ['dark', 'light'] as const) {
        const from = colours(theme, mode)
        const before = lowPairs(from).length
        for (const tint of [undefined, { h: 0, c: 0 }, ...TINTS.map(({ h }) => ({ h, c: TINT_MAX }))]) {
          for (const ground of [-1, 0, 1]) {
            const all = { ...from, ...quickColours(from, mode, { tint, ground, accent: ACCENTS[(tint?.h ?? 3) % ACCENTS.length].hue }) }
            expect(lowPairs(all).length, `${theme.id} ${mode} ${JSON.stringify(tint)} ${ground}`).toBeLessThanOrEqual(before)
          }
        }
      }
    }
  })

  it('has an accent that stands on a panel and carries its own text, in both modes', () => {
    for (const { name, hue } of ACCENTS) {
      for (const mode of ['dark', 'light'] as const) {
        const from = colours(BUILT_IN[0], mode)
        const { route, 'route-ink': ink } = quickColours(from, mode, { accent: hue })
        expect(contrast(route, from.module), `${name} ${mode}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(route, ink), `${name} ${mode}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('changes nothing when nothing is picked', () => {
    for (const theme of BUILT_IN) for (const mode of ['dark', 'light'] as const) expect(quickColours(colours(theme, mode), mode, {})).toEqual({})
  })

  it('keeps what was set by hand, and leaves nothing behind when a choice is taken back', () => {
    const from = mine('slate')
    const tinted = withQuick(from, from, {}, { tint: { h: 15, c: 0.04 } })
    expect(tinted.dark.desk).toBeDefined()
    const byHand = { ...tinted, dark: { ...tinted.dark, desk: `${HASH}101010` } }
    const other = withQuick(byHand, from, { tint: { h: 15, c: 0.04 } }, { tint: { h: 200, c: 0.04 } })
    expect(other.dark.desk).toBe(`${HASH}101010`)
    expect(other.dark.module).not.toBe(tinted.dark.module)
    const back = withQuick(tinted, from, { tint: { h: 15, c: 0.04 } }, {})
    expect(back.dark).toEqual({})
    expect(back.light).toEqual({})
  })

  it('works on a theme that sets every value itself, as an imported one does', () => {
    const full: ThemeDef = { id: 'my-full', name: 'Full', dark: colours(BUILT_IN[2], 'dark'), light: colours(BUILT_IN[2], 'light') }
    const next = withQuick(full, full, {}, { accent: ACCENTS[5].hue })
    expect(next.dark.route).not.toBe(full.dark.route)
    expect(withQuick(next, full, { accent: ACCENTS[5].hue }, {}).dark).toEqual(full.dark)
  })

  it('rounds the corners together, in the shares the theme has', () => {
    const from = mine('forge')
    const round = withCorners(from, from, 12)
    expect(cornersOf(round)).toBe(12)
    expect(parseFloat(sharedValue(round, 'radius-panel'))).toBeGreaterThan(12)
    expect(parseFloat(sharedValue(round, 'radius-small'))).toBeLessThan(12)
    expect(sharedValue(withCorners(from, from, 0), 'radius-panel')).toBe('0px')
    expect(isThemeDef(withCorners(from, from, 16))).toBe(true)
  })

  it('gives rows more or less room, and words another face, and takes both back', () => {
    for (const base of BUILT_IN) {
      const from = mine(base.id)
      for (const room of ROOMS) {
        const next = withRoom(from, from, room.id)
        expect(roomOf(next, from)).toBe(room.id)
        expect(isThemeDef(next)).toBe(true)
      }
      for (const words of WORDS) {
        const next = withWords(from, from, words.id)
        expect(wordsOf(next, from)).toBe(sharedValue(from, 'font-sans') === words.face ? 'own' : words.id)
        expect(isThemeDef(next)).toBe(true)
      }
      expect(withRoom(withRoom(from, from, 'roomy'), from, 'normal').shared).toEqual({})
    }
  })

  it('can surprise, and still be read', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 40; i++) {
      const { quick, corners } = surprise(random)
      const from = mine(BUILT_IN[i % BUILT_IN.length].id)
      const theme = withCorners(withQuick(from, from, {}, quick), from, corners)
      expect(isThemeDef(theme)).toBe(true)
      for (const mode of ['dark', 'light'] as const) expect(lowPairs(colours(theme, mode))).toEqual([])
    }
  })

  it('knows the hue of a colour picked by hand, and a theme that is as it was', () => {
    expect(hueOf(`${HASH}335dbd`)!.h).toBeGreaterThan(240)
    expect(hueOf('blue')).toBeNull()
    expect(sameTheme(mine('ember'), { ...mine('ember'), shared: {} })).toBe(true)
    expect(sameTheme(mine('ember'), { ...mine('ember'), dark: { desk: `${HASH}000000` } })).toBe(false)
  })
})

describe('text made readable', () => {
  it('changes only what does not read, in its own hue', () => {
    const from = { ...colours(BUILT_IN[0], 'dark'), muted: `${HASH}3f4943`, 'alert-ink': `${HASH}5a2320` }
    const fixed = readable(from)
    expect(Object.keys(fixed).sort()).toEqual(['alert-ink', 'muted'])
    expect(lowPairs({ ...from, ...fixed })).toEqual([])
    expect(Math.abs(seen(fixed['alert-ink'])!.h - seen(from['alert-ink'])!.h)).toBeLessThan(8)
  })
})
