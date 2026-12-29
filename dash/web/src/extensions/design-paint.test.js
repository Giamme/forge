// What a box is painted with in Design: gradients, pictures over each other, shadows and blurs, read and written again.
import { describe, expect, it } from 'vitest'
import * as paint from '../../../internal/extensions/builtin/design/doc/paint.js'

const { readGradient, writeGradient } = paint
const stopsOf = (text) => readGradient(text)?.stops.map(({ color, at }) => [color, Math.round(at * 1000) / 1000])

describe('a gradient', () => {
  it('is written again as it was, while nobody changes its places', () => {
    for (const text of [
      'linear-gradient(red, blue)',
      'linear-gradient(to right, #fff 0%, var(--ink) 40%, rgb(0 0 0 / 40%))',
      'linear-gradient(135deg in oklch, hsl(200 50% 50%), hsl(20 50% 50%) 80%)',
      'repeating-linear-gradient(45deg, #000 0%, #fff 10%)',
      'radial-gradient(circle farthest-side at 20% 30%, white, black)',
      'radial-gradient(closest-side, white, black 70%)',
      'radial-gradient(white, black)',
      'conic-gradient(from 45deg at 50% 100%, red, 90deg, blue)'.replace('90deg, ', ''),
      'conic-gradient(red 0deg, blue 90deg, red 360deg)',
    ]) {
      expect(writeGradient(readGradient(text))).toBe(text)
    }
  })

  it('has a place for each of its colours, as a browser gives them one', () => {
    expect(stopsOf('linear-gradient(red, lime, blue)')).toEqual([['red', 0], ['lime', 0.5], ['blue', 1]])
    expect(stopsOf('linear-gradient(red 20%, lime, blue, black 80%)')).toEqual([['red', 0.2], ['lime', 0.4], ['blue', 0.6], ['black', 0.8]])
    expect(stopsOf('linear-gradient(red 60%, lime 20%, blue)')).toEqual([['red', 0.6], ['lime', 0.6], ['blue', 1]])
    expect(stopsOf('linear-gradient(red 0% 50%, blue 50%)')).toEqual([['red', 0], ['red', 0.5], ['blue', 0.5]])
    expect(stopsOf('conic-gradient(red 90deg, blue 0.5turn)')).toEqual([['red', 0.25], ['blue', 0.5]])
    expect(stopsOf('linear-gradient(20% red, blue)')).toEqual([['red', 0.2], ['blue', 1]])
  })

  it('is left as it is written when it says more than stops at shares of its length', () => {
    for (const text of [
      'repeating-linear-gradient(45deg, #000 0 10px, #fff 10px 20px)',
      'linear-gradient(red, 30%, blue)',
      'linear-gradient(red var(--mid), blue)',
      'linear-gradient(red calc(50% - 4px), blue)',
      '-webkit-linear-gradient(top, red, blue)',
      'linear-gradient(red, blue), linear-gradient(blue, red)',
      'url(a.png)',
      'red',
      '',
      undefined,
    ]) {
      expect(readGradient(text), text).toBeNull()
    }
  })

  it('may take its angle from a token', () => {
    const text = 'linear-gradient(var(--way), red, blue)'
    expect(readGradient(text, (word) => (word === 'var(--way)' ? '30deg' : word))).toMatchObject({ line: 'var(--way)', stops: [{ color: 'red' }, { color: 'blue' }] })
    expect(readGradient(text).stops).toHaveLength(3)
  })

  it('writes all its places once one is another, and none where each has its share', () => {
    const gradient = readGradient('linear-gradient(90deg, red, blue)')
    const [red, blue] = paint.placed(gradient.stops)
    const write = (stops) => writeGradient({ ...gradient, stops })
    expect(write([red, { ...blue, at: 0.8 }])).toBe('linear-gradient(90deg, red 0%, blue 80%)')
    expect(write([red, blue, { color: 'lime', at: 0.5 }])).toBe('linear-gradient(90deg, red, lime, blue)')
    expect(write([red, blue, { color: 'lime', at: 1 / 3 }])).toBe('linear-gradient(90deg, red 0%, lime 33.33%, blue 100%)')
    // One pulled past another changes places with it.
    expect(write([{ ...red, at: 1 }, { ...blue, at: 0 }])).toBe('linear-gradient(90deg, blue, red)')
    const round = readGradient('conic-gradient(red 0deg, blue 90deg)')
    expect(writeGradient({ ...round, stops: paint.placed(round.stops) })).toBe('conic-gradient(red 0deg, blue 90deg)')
  })

  it('goes to a side, a corner or by an angle', () => {
    const angle = (line, box) => Math.round(paint.angleOf(readGradient(`linear-gradient(${line ? `${line}, ` : ''}red, blue)`), box))
    expect(['', 'to top', 'to right', '45deg', '0.25turn', '-90deg', '100grad'].map((line) => angle(line))).toEqual([180, 0, 90, 45, 90, 270, 90])
    expect(angle('to right top', { width: 100, height: 100 })).toBe(45)
    // In a wide box the line to the corner is steeper, so that the middle colour goes through the two others.
    expect(angle('to top right', { width: 200, height: 100 })).toBe(27)
    expect(angle('to bottom left', { width: 200, height: 100 })).toBe(207)
    expect(writeGradient(paint.turned(readGradient('linear-gradient(to right, red, blue)'), -45))).toBe('linear-gradient(315deg, red, blue)')
    expect(paint.angleOf(readGradient('conic-gradient(red, blue)'))).toBe(0)
  })

  it('has a middle that is moved, and becomes one of another kind with the same colours', () => {
    const middle = (at) => paint.middleOf({ at })
    expect(['', 'top', 'left', 'top left', '20% bottom', '30%', '0 0', '10px 20%', 'right 10px top 5px'].map(middle)).toEqual([[0.5, 0.5], [0.5, 0], [0, 0.5], [0, 0], [0.2, 1], [0.3, 0.5], [0, 0], null, null])
    const radial = readGradient('radial-gradient(circle at top, red, blue 80%)')
    expect(paint.isCircle(radial)).toBe(true)
    expect(writeGradient(paint.moved(radial, [0.25, 0.5]))).toBe('radial-gradient(circle at 25% 50%, red, blue 80%)')
    expect(writeGradient(paint.moved(radial, [0.5, 0.5]))).toBe('radial-gradient(circle, red, blue 80%)')
    expect(writeGradient(paint.rounded(radial, false))).toBe('radial-gradient(at top, red, blue 80%)')
    expect(writeGradient(paint.madeInto(radial, 'linear'))).toBe('linear-gradient(red, blue 80%)')
    expect(writeGradient(paint.madeInto(readGradient('conic-gradient(red 0deg, blue 90deg)'), 'radial'))).toBe('radial-gradient(red 0%, blue 25%)')
  })
})

describe('what lies over each other', () => {
  const of = (all) => (part) => all[part] ?? null

  it('is read with the lists beside it, which begin again where they are shorter', () => {
    const layers = paint.readLayers(of({ image: 'linear-gradient(red, blue), url("a b.png"), none, url(../c.svg)', size: 'auto, cover', repeat: 'no-repeat' }))
    expect(layers.map(({ address, size, repeat, position, gradient }) => [address, size, repeat, position, !!gradient])).toEqual([
      [null, 'auto', 'no-repeat', '0% 0%', true],
      ['a b.png', 'cover', 'no-repeat', '0% 0%', false],
      ['../c.svg', 'cover', 'no-repeat', '0% 0%', false],
    ])
    expect(paint.readLayers(of({ image: 'none' }))).toEqual([])
    expect(paint.readLayers(of({}))).toEqual([])
  })

  it('is written with no more lists than say something', () => {
    const layers = paint.readLayers(of({ image: 'linear-gradient(red, blue)' }))
    const values = (list) => Object.fromEntries(Object.entries(paint.writeLayers(list)).filter(([, value]) => value !== null))
    expect(values(layers)).toEqual({ 'background-image': 'linear-gradient(red, blue)' })
    expect(values([...layers, paint.pictureLayer('../assets/cup.png')])).toEqual({
      'background-image': 'linear-gradient(red, blue), url("../assets/cup.png")',
      'background-size': 'auto, cover',
      'background-position': '0% 0%, center',
      'background-repeat': 'repeat, no-repeat',
    })
    expect(values([])).toEqual({})
    expect(paint.writeLayers([])).toHaveProperty('background-size', null)
  })

  it('has pictures that cover their box, lie whole in it, are stretched or repeated', () => {
    const picture = paint.pictureLayer('a.png')
    expect(paint.fitOf(picture)).toBe('cover')
    for (const fit of ['contain', 'stretch', 'tile', 'cover']) expect(paint.fitOf(paint.fitted(picture, fit))).toBe(fit)
    expect(paint.fitOf({ size: 'auto', repeat: 'no-repeat' })).toBeNull()
    expect(paint.spotOf(picture)).toEqual([0.5, 0.5])
    expect(paint.stood(picture, [1, 0]).position).toBe('100% 0%')
    expect(paint.spotOf(paint.stood(picture, [1, 0]))).toEqual([1, 0])
  })
})

describe('shadows', () => {
  it('are read one by one and written as short as they go', () => {
    const text = '0 1px 2px rgba(0, 0, 0, 0.12), inset 0 0 0 1px var(--line), 0 0.5rem 1rem -4px #0003'
    const list = paint.readShadows(text)
    expect(list.map(({ shadow }) => shadow)).toEqual([
      { inset: false, x: 0, y: 1, blur: 2, spread: 0, color: 'rgba(0, 0, 0, 0.12)' },
      { inset: true, x: 0, y: 0, blur: 0, spread: 1, color: 'var(--line)' },
      { inset: false, x: 0, y: '0.5rem', blur: '1rem', spread: -4, color: '#0003' },
    ])
    expect(list.map(({ shadow }) => paint.writeShadow(shadow)).join(', ')).toBe(text)
    expect(paint.writeShadows(list)).toBe(text)
    // As the browser says what it computed.
    const again = (said) => paint.writeShadow(paint.readShadow(said))
    expect(again('rgba(0, 0, 0, 0.2) 0px 4px 12px 0px')).toBe('0 4px 12px rgba(0, 0, 0, 0.2)')
    expect(again('red 1px 1px inset')).toBe('inset 1px 1px red')
    expect(paint.readShadow('2px 2px')).toEqual({ inset: false, x: 2, y: 2, blur: 0, spread: 0, color: 'currentcolor' })
  })

  it('are none, or stay as they are written, also beside others', () => {
    expect([paint.readShadows('none'), paint.readShadows(null), paint.writeShadows([])]).toEqual([[], [], null])
    const list = paint.readShadows('var(--shadow-1), 0 1px var(--blur) red, 0 1px red')
    expect(list.map(({ text, shadow }) => [text, shadow?.y ?? null])).toEqual([['var(--shadow-1)', null], ['0 1px var(--blur) red', null], ['0 1px red', 1]])
  })
})

describe('a blur', () => {
  it('stands in a filter among others, which stay', () => {
    expect([null, 'none', 'blur(8px)', 'saturate(1.2) blur(0.5rem)', 'blur()', 'brightness(0.9)'].map(paint.readBlur)).toEqual([null, null, 8, '0.5rem', 0, null])
    expect(paint.writeBlur('none', 4)).toBe('blur(4px)')
    expect(paint.writeBlur('saturate(1.2) blur(8px) brightness(0.9)', 12)).toBe('saturate(1.2) blur(12px) brightness(0.9)')
    expect(paint.writeBlur('saturate(1.2) blur(8px)', null)).toBe('saturate(1.2)')
    expect(paint.writeBlur('blur(8px)', null)).toBeNull()
    expect(paint.writeBlur('drop-shadow(0 1px 2px red)', 3)).toBe('drop-shadow(0 1px 2px red) blur(3px)')
  })
})
