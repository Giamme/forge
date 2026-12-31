// A colour in Design, as CSS says it: read in every form, compared, mixed, and said again in the form that one has.
import { describe, expect, it } from 'vitest'
import { alikeOf, hexOf, inForm, inSpace, isInside, readShade, seenBy, shadeOf } from '../../../internal/extensions/builtin/design/doc/shade.js'

const near = (parts, wanted, by) => parts.forEach((part, i) => expect(Math.abs(part - wanted[i])).toBeLessThan(by))

describe('a colour written out', () => {
  // The numbers are those of css-color-4 and of the design tokens' colour module, for #ff00ff.
  it.each([
    ['hsl', [300, 100, 50], 0.01], ['hwb', [300, 0, 0], 0.01], ['lab', [60.17, 93.54, -60.5], 0.02], ['lch', [60.17, 111.4, 327.11], 0.02],
    ['oklab', [0.7017, 0.2746, -0.1691], 0.0005], ['oklch', [0.7016, 0.3225, 328.363], 0.02], ['xyz-d65', [0.5929, 0.2848, 0.9699], 0.0005], ['xyz-d50', [0.5791, 0.2831, 0.728], 0.0005],
    ['srgb-linear', [1, 0, 1], 0.0001], ['display-p3', [0.9175, 0.2003, 0.9675], 0.0005],
  ])('is the same colour in %s, there and back', (space, parts, by) => {
    const told = inSpace(readShade('#ff00ff'), space)
    near(told.parts, parts, by)
    expect(hexOf(told)).toBe('#ff00ff')
  })
  it.each(['a98-rgb', 'prophoto-rgb', 'rec2020'])('comes back from %s as it was', (space) => {
    for (const hex of ['#ff00ff', '#2f5fd0', '#0a0b0c']) expect(hexOf(inSpace(readShade(hex), space))).toBe(hex)
  })
  it('is read in every way that CSS has for it', () => {
    const blue = ['#2f5fd0', '#2F5FD0', '#2f5fd0ff', 'rgb(47, 95, 208)', 'rgb(47 95 208)', 'rgba(47, 95, 208, 1)', 'rgb(18.43% 37.25% 81.57% / 100%)', 'hsl(222.11 63.14% 50%)', 'hsl(222.11deg, 63.14%, 50%)', 'hsl(0.61697turn 63.14 50)', 'oklch(0.51960 0.18276 263.81)', 'color(srgb 0.18431 0.37255 0.81569)']
    expect(blue.map(alikeOf)).toEqual(blue.map(() => '#2f5fd0'))
    expect(['#fff', '#FFFFFF', 'white', 'WHITE', 'hsl(none 0% 100%)', 'oklch(100% 0 0)', 'hwb(0 100% 0%)', 'lab(100 0 0)'].map(alikeOf)).toEqual(Array(8).fill('#ffffff'))
    expect(['#0008', 'rgb(0 0 0 / 53.3%)', 'transparent'].map(alikeOf)).toEqual(['#00000088', '#00000088', '#00000000'])
  })
  it('is none where it is made of something else', () => {
    for (const text of ['var(--ink)', 'hsl(var(--ink))', 'currentcolor', 'rgb(from red r g b)', 'rgb(1 2)', '#12345', 'color(nothing 1 1 1)', 'hsl(10% 10% 10%)', 'none', '', null]) expect(readShade(text)).toBeNull()
  })
  it('is known by its words where sRGB does not hold it', () => {
    expect(isInside(readShade('oklch(0.7 0.4 150)'))).toBe(false)
    expect(alikeOf('OKLCH(0.7  0.4 150)')).toBe('oklch(0.7 0.4 150)')
  })
})

it('a mix comes to a colour, round the nearer way between two hues, and a grey takes the other hue', () => {
  const hex = (text) => hexOf(shadeOf(text))
  expect(hex('color-mix(in srgb, red, blue)')).toBe('#800080')
  expect(hex('color-mix(in srgb, #000 40%, transparent)')).toBe('#00000066')
  expect(hex('color-mix(in srgb, white 20%, black)')).toBe('#333333')
  expect(hex('color-mix(in srgb, red 25%, color-mix(in srgb, white, black))')).toBe('#9f6060')
  expect(shadeOf('color-mix(in hsl, hsl(350 50% 50%), hsl(10 50% 50%))').parts[0]).toBeCloseTo(0)
  expect(shadeOf('color-mix(in hsl, white, hsl(120 50% 50%))').parts[0]).toBeCloseTo(120)
  expect(shadeOf('color-mix(in srgb, var(--a), red)')).toBeNull()
})

describe('a colour in the form of another one', () => {
  it.each([
    ['oklch(0.7 0.1 20)', 'oklch(0.514 0.181 264)'], ['oklch(70% 0.1 20)', 'oklch(51.4% 0.181 264)'], ['hsl(210, 40%, 50%)', 'hsl(222, 63%, 50%)'], ['hsl(210 40% 50%)', 'hsl(222 63% 50%)'],
    ['rgb(1, 2, 3)', 'rgb(47, 95, 208)'], ['rgb(1 2 3)', 'rgb(47 95 208)'], ['#fff', '#2f5fd0'], ['white', '#2f5fd0'], ['color-mix(in srgb, red, blue)', '#2f5fd0'],
  ])('was %s', (was, now) => {
    expect(alikeOf(inForm('#2f5fd0', was))).toBe('#2f5fd0')
    expect(inForm('#2f5fd0', was).replace(/[\d.]+/g, '0')).toBe(now.replace(/[\d.]+/g, '0'))
  })
  it('says how much of it shows as the other one does', () => {
    expect(inForm('#2f5fd080', 'rgb(1, 2, 3)')).toBe('rgba(47, 95, 208, 0.502)')
    expect(inForm('#2f5fd080', 'rgb(1 2 3 / 10%)')).toBe('rgb(47 95 208 / 50.2%)')
  })
  it('stays as somebody wrote it, unless it is the hex of a picker', () => {
    expect(inForm('red', 'oklch(1 0 0)')).toBe('red')
    expect(inForm('hsl(1 2% 3%)', '#fff')).toBe('hsl(1 2% 3%)')
    expect(inForm('var(--ink)', 'oklch(1 0 0)')).toBe('var(--ink)')
  })
  it('is without the function where the token stands in one', () => {
    expect(inForm('#ffffff', '222 84% 5%', 'hsl')).toBe('222 0% 100%')
    expect(inForm('red', '0 0% 100%', 'hsl')).toBe('0 100% 50%')
    expect(inForm('#2f5fd0', '255 255 255', 'rgb')).toBe('47 95 208')
    expect(inForm('#ffffff80', '0 0% 0%', 'hsl')).toBe('0 0% 100% / 0.502')
  })
  it('is the very colour, whatever the form', () => {
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647)
    for (let i = 0; i < 300; i++) {
      const hex = `#${(next() % 0xffffff).toString(16).padStart(6, '0')}`
      for (const form of ['oklch(0.5 0.1 20)', 'oklch(50% 0.1 20)', 'hsl(1 1% 1%)', 'lab(1 1 1)', 'lch(1 1 1)', 'oklab(1 1 1)', 'hwb(1 1% 1%)', 'color(display-p3 1 1 1)']) expect(`${form} ${alikeOf(inForm(hex, form))}`).toBe(`${form} ${hex}`)
    }
  })
})

it('a part of a colour shows, also of one that lets something through already', () => {
  expect(seenBy('#ffffff', 0.5)).toBe('#ffffff80')
  expect(seenBy('oklch(0.5 0.1 20 / 0.5)', 0.5)).toBe('oklch(0.5 0.1 20 / 0.25)')
  expect(seenBy('var(--ink)', 0.5)).toBe('color-mix(in srgb, var(--ink) 50%, transparent)')
})
