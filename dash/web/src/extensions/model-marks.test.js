// What is written on a model: words in typefaces that need no font of the computer, labels that set themselves from rows,
// barcodes, signs, drawings; how they lie on worn paint; and words that are bodies.
import { describe, expect, it } from 'vitest'
import { adriftIn } from '../../../extensions/model/doc/check.js'
import { readStrictly } from '../../../extensions/model/doc/fields.js'
import { finish } from '../../../extensions/model/geo/body.js'
import { boxOf } from '../../../extensions/model/geo/vec.js'
import { barsOf, squareOf } from '../../../extensions/model/paint/codes.js'
import { EMBLEMS, FRAMES } from '../../../extensions/model/paint/emblems.js'
import { PAINTED, PAINTS, coatedWith, readPaint, relinked, stacked } from '../../../extensions/model/paint/fields.js'
import { Print } from '../../../extensions/model/paint/fill.js'
import { labelled, shapeOf } from '../../../extensions/model/paint/label.js'
import { letteredBy, without } from '../../../extensions/model/paint/letters.js'
import { alongWith } from '../../../extensions/model/paint/stack.js'
import { FONTS, lacking, typeset } from '../../../extensions/model/paint/type.js'
import { FACES } from '../../../extensions/model/vendor/faces.js'
import { sceneOf } from './model-kit.js'
import { bodyOf, painted, seenAt } from './model-paint-kit.js'

const inkOf = ({ data }) => data.reduce((sum, one, i) => sum + (i % 4 === 3 ? one / 255 : 0), 0)
const spotOf = ({ width, height, data }, u, v) => [...data.subarray((Math.floor(v * height) * width + Math.floor(u * width)) * 4).subarray(0, 4)]
const PRINTED = Object.keys(FONTS).filter((font) => font !== 'round')
const label = (more) => coatedWith(readPaint([{ kind: 'label', at: [0, 0, 0], ...more }]).layers[0])
const isInk = (spot) => spot[3] > 200 && spot[0] < 90

describe('outlines on a sheet', () => {
  const circle = (x, y, r, way = 1) => Array.from({ length: 300 }, (_, i) => [x + r * Math.cos((way * i * Math.PI) / 150), y + r * Math.sin((way * i * Math.PI) / 150)])

  it('cover exactly as much as they are large, also where they run out of it', () => {
    expect(inkOf(new Print(10, 10).fill([[[2.5, 2.5], [6.5, 2.5], [6.5, 6.5], [2.5, 6.5]]], [0, 0, 0]))).toBeCloseTo(16, 0)
    expect(Math.abs(inkOf(new Print(100, 100).fill([circle(50, 50, 30)], [0, 0, 0])) - Math.PI * 900)).toBeLessThan(2)
    expect(Math.abs(inkOf(new Print(100, 100).fill([circle(0, 50, 30)], [0, 0, 0])) - Math.PI * 450)).toBeLessThan(2)
    expect(Math.abs(inkOf(new Print(100, 100).fill([circle(50, 50, 30), circle(50, 50, 20, -1)], [0, 0, 0])) - Math.PI * 500)).toBeLessThan(2) // one that runs the other way is a hole
  })

  it('lie over one another, and without a colour they take away', () => {
    const print = new Print(20, 20).fill([circle(10, 10, 9)], [200, 0, 0]).fill([circle(10, 10, 6)], [0, 0, 200]).fill([circle(10, 10, 3)], null)
    expect(spotOf(print, 0.5, 0.12)).toEqual([200, 0, 0, 255])
    expect(spotOf(print, 0.5, 0.28)).toEqual([0, 0, 200, 255])
    expect(spotOf(print, 0.5, 0.5)[3]).toBe(0)
  })
})

describe('typefaces', () => {
  it('have all letters, digits and signs of a keyboard, each with a width', () => {
    for (const font of PRINTED) {
      for (let code = 33; code < 127; code++) {
        const letter = String.fromCharCode(code)
        expect(FACES[font].letters[letter], `${font} ${letter}`).toBeTruthy()
        expect(typeset({ text: letter, font }).width, `${font} ${letter}`).toBeGreaterThan(0)
      }
    }
  })

  it('set a capital 1 tall on its line, and rows below one another', () => {
    for (const font of PRINTED.filter((one) => one !== 'script')) {
      const ys = typeset({ text: 'H', font }).loops.flat().map(([, y]) => y)
      expect(Math.min(...ys), font).toBeCloseTo(0, 1)
      expect(Math.max(...ys), font).toBeCloseTo(1, 1)
    }
    const two = typeset({ text: 'H\\nH', font: 'block' })
    expect(two.rows).toBe(2)
    expect(Math.max(...two.loops.flat().map(([, y]) => y))).toBeCloseTo(2.6, 1)
  })

  it('bring letters nearer that leave a gap, and stand apart as far as is asked', () => {
    const wide = (text, more) => typeset({ text, font: 'block', ...more }).width
    expect(wide('AV')).toBeLessThan(wide('A') + wide('V') - 0.02)
    expect(wide('HHH', { spacing: 0.5 })).toBeCloseTo(wide('HHH') + 1, 3)
    expect(wide('HH', { weight: 1 })).toBeGreaterThan(wide('HH'))
  })

  it('get bolder and thinner, and never vanish', () => {
    for (const font of Object.keys(FONTS)) {
      const ink = [0, 0.4, 1].map((weight) => inkOf(letteredBy({ text: 'Hallam', font, weight })))
      expect(ink[0], font).toBeGreaterThan(100)
      expect(ink[1], font).toBeGreaterThan(ink[0])
      expect(ink[2], font).toBeGreaterThan(ink[1])
    }
  })

  it('take a letter that they lack from another face, and say which nobody has', () => {
    expect(lacking('Čeština № 5 →', 'old stencil')).toEqual([])
    expect(lacking('漢A字', 'block')).toEqual(['漢', '字'])
    expect(without('ł5', 'round')).toEqual(['ł'])
    expect(inkOf(letteredBy({ text: '漢', font: 'block' }))).toBeGreaterThan(0) // a box
  })

  it('are printed as finely as they are asked for, in the same shape', () => {
    const [small, large] = [48, 192].map((em) => letteredBy({ text: 'KX-7', font: 'stencil' }, em))
    expect(large.width / small.width).toBeCloseTo(4, 0)
    expect(inkOf(large) / inkOf(small) / 16).toBeCloseTo(1, 1)
    expect(letteredBy({ text: 'W'.repeat(190), font: 'wide' }, 1024).width).toBeLessThanOrEqual(6001)
  })
})

describe('labels', () => {
  it('are as tall as their rows need, each of which has its place below the one before', () => {
    const one = shapeOf(label({ rows: [{ text: 'LOT 4471' }] })).high
    const two = shapeOf(label({ rows: [{ text: 'LOT 4471' }, { code: 'KX7' }] })).high
    expect(two).toBeGreaterThan(one + 0.13)
    const { width, height } = labelled(label({ rows: [{ text: 'LOT 4471' }, { code: 'KX7' }] }), 400)
    expect(height / width).toBeCloseTo(two, 2)
  })

  it('make words that are too long for them smaller, and never run over the side', () => {
    const long = labelled(label({ clear: true, rows: [{ text: 'A very long line of small print that nobody could ever set on one line of this label', high: 0.1 }] }), 800)
    const rim = [0.001, 0.999].flatMap((u) => Array.from({ length: 40 }, (_, i) => spotOf(long, u, (i + 0.5) / 40)[3]))
    expect(Math.max(...rim)).toBe(0)
    expect(inkOf(long)).toBeGreaterThan(500)
  })

  it('have bands from side to side with letters that can be read on them, and columns', () => {
    const of = labelled(label({ round: 0, rows: [{ text: 'WARNING', band: '#c81e1e', high: 0.1 }, { text: 'MODEL | KX-7\nWEIGHT | 42 kg' }] }), 600)
    expect(spotOf(of, 0.004, 0.05)).toEqual([200, 30, 30, 255])
    expect(spotOf(of, 0.995, 0.05)).toEqual([200, 30, 30, 255])
    const row = Array.from({ length: 600 }, (_, x) => spotOf(of, (x + 0.5) / 600, 0.1 / shapeOf(label({ rows: [{ text: 'WARNING', band: '#c81e1e', high: 0.1 }, { text: 'MODEL | KX-7\nWEIGHT | 42 kg' }] })).high))
    expect(row.some(([r, g, b]) => r > 230 && g > 230 && b > 220)).toBe(true) // light letters on the dark band
    const below = [...Array(600).keys()].filter((x) => Array.from({ length: 60 }, (_, i) => spotOf(of, (x + 0.5) / 600, 0.5 + i * 0.008)).some(isInk))
    expect(Math.min(...below) / 600).toBeLessThan(0.08)
    expect(below.some((x) => x / 600 > 0.5 && x / 600 < 0.56)).toBe(true) // the second column begins at the middle
  })

  it('are as tall as somebody says: with more room between the rows, or smaller rows', () => {
    const rows = [{ text: 'A' }, { text: 'B' }, { text: 'C' }]
    const own = shapeOf(label({ rows, size: 0.1 })).high
    expect(shapeOf(label({ rows, size: 0.1, tall: 0.08 }))).toMatchObject({ high: expect.closeTo(0.8, 6), scale: 1 })
    const less = shapeOf(label({ rows, size: 0.1, tall: own * 0.05 }))
    expect(less.high).toBeCloseTo(own / 2, 5)
    expect(less.scale).toBeLessThan(0.6)
  })

  it('are only ink where they are clear, have round corners, a border and a sign', () => {
    const clear = labelled(label({ clear: true, rows: [{ signs: ['up', 'fragile', 'dry'] }] }), 400)
    expect(inkOf(clear) / (clear.width * clear.height)).toBeLessThan(0.5)
    const plate = labelled(label({ round: 0.1, border: 0.02, sign: 'electric', rows: [{ text: 'DANGER', band: '#c81e1e' }, { text: 'High voltage.\nKeep off.', high: 0.08 }] }), 600)
    expect(spotOf(plate, 0.005, 0.005)[3]).toBe(0)
    expect(isInk(spotOf(plate, 0.008, 0.5))).toBe(true)
    const yellow = [...Array(plate.width * plate.height).keys()].filter((i) => plate.data[i * 4] > 230 && plate.data[i * 4 + 1] > 160 && plate.data[i * 4 + 2] < 60)
    expect(yellow.length).toBeGreaterThan(400) // the triangle
    expect(Math.max(...yellow.map((i) => i % plate.width)) / plate.width).toBeLessThan(0.45)
  })

  it('draw every sign in every frame', () => {
    for (const name of Object.keys(EMBLEMS)) {
      for (const frame of Object.keys(FRAMES)) {
        const of = labelled(label({ clear: true, rows: [{ signs: [name], frame, high: 0.5 }] }), 128)
        expect(inkOf(of) / 64 ** 2, `${name} ${frame}`).toBeGreaterThan(0.08)
        expect(of.data.every(Number.isFinite), `${name} ${frame}`).toBe(true)
      }
    }
  })

  it('say what is wrong with a row', () => {
    const read = (rows) => () => readStrictly({ rows: PAINTS.label.fields.rows }, { rows })
    expect(read([{ high: 0.1 }])).toThrow('whose 1. has a fault: a row says what it is by one of text, code, square, signs, line, stripes')
    expect(read([{ text: 'A' }, { text: 'B', code: 'C' }])).toThrow('whose 2. has a fault: a row is one thing, and this has text and code: give each a row of its own')
    expect(read([{ signs: ['dragon'] }])).toThrow('warning, electric')
    expect(read([{ text: 'A', colour: '#ffffff' }])).toThrow('and no colour')
  })
})

describe('codes', () => {
  // Both were read by zxing when this was written.
  it('are bars as Code 128 has them', () => {
    const bars = barsOf('0471')
    expect(bars.join('')).toBe('2112141231222212313121311232214121212331112')
    expect(bars.reduce((sum, n) => sum + n, 0)).toBe(11 * 6 + 13) // the start, four signs, the check, the stop
  })

  it('are squares as a QR code has them, larger for more', () => {
    expect(squareOf('A').map((row) => parseInt(row.map(Number).join(''), 2).toString(16))).toEqual(['1fd27f', '105f41', '17455d', '175b5d', '174e5d', '104b41', '1fd57f', '1b00', '16e74b', 'b2bc8', '19da0d', '16827c', '13c924', '1649', '1fd328', '105836', '174df1', '175e7e', '175560', '1044a5', '1fd090'])
    expect(squareOf('x'.repeat(106))).toHaveLength(41)
  })
})

describe('on a body', () => {
  const box = bodyOf('box', { size: [1, 1, 0.2] })
  const white = { kind: 'fill', color: '#ffffff', height: 0 }
  const red = (of, p) => {
    const [r, g] = seenAt(of, 'colour', p, [0, 0, 1])
    return r > 0.6 && g < 0.4
  }

  it('lie in their place, as large as they are told to', () => {
    const of = painted(box, [white], { size: 512, paint: [{ kind: 'label', at: [0, 0, 0.1], size: 0.5, paper: '#d01010', rows: [{ line: 0.01 }], tall: 0.25 }] })
    expect([[0, 0.08, 0.1], [0.23, 0.08, 0.1], [-0.23, -0.1, 0.1]].every((p) => red(of, p))).toBe(true)
    expect([[0.27, 0, 0.1], [0, 0.14, 0.1], [0, -0.14, 0.1]].some((p) => red(of, p))).toBe(false)
  })

  it('lose flakes where they are worn, the more the more', () => {
    const left = (worn) => {
      const of = painted(box, [white], { size: 512, paint: [{ kind: 'label', at: [0, 0, 0.1], size: 0.8, tall: 0.8, paper: '#d01010', rows: [{ line: 0.01 }], worn }] })
      return Array.from({ length: 400 }, (_, i) => red(of, [((i % 20) / 20) * 0.76 - 0.36, (Math.floor(i / 20) / 20) * 0.76 - 0.36, 0.1])).filter(Boolean).length / 400
    }
    const [none, some, most] = [0, 0.3, 0.8].map(left)
    expect(none).toBeGreaterThan(0.93)
    expect(some).toBeLessThan(none - 0.02)
    expect(most).toBeLessThan(0.4)
  })

  it('lie right on a layer of the material: only where that is, and beneath what comes after it', () => {
    const layers = [
      { kind: 'fill', color: '#808080', height: 0 },
      { kind: 'fill', name: 'Paint', color: '#ffffff', height: 0, mask: { by: 'formula', formula: 'step(x, 0.25)' } },
      { kind: 'fill', color: '#0000ff', height: 0, mask: { by: 'formula', formula: 'step(0.2, y)' } },
    ]
    const plate = { kind: 'label', at: [0, 0, 0.1], size: 0.9, tall: 0.9, paper: '#d01010', rows: [{ line: 0.002 }] }
    const over = painted(box, layers, { size: 256, paint: [plate] })
    expect([[0, 0.3, 0.1], [0, 0, 0.1]].every((p) => red(over, p))).toBe(true)
    const on = painted(box, layers, { size: 256, paint: [{ ...plate, on: 'paint' }] })
    expect(red(on, [0, 0, 0.1])).toBe(true)
    expect(red(on, [0.35, 0, 0.1])).toBe(false) // there is no paint there
    expect(red(on, [0, 0.3, 0.1])).toBe(false) // the blue of the material goes over it
  })

  it('keep their number among the layers, wherever they lie', () => {
    const [own, paint] = [[{ kind: 'noise', name: 'Steel' }, { kind: 'group', name: 'Coat', layers: [{ kind: 'fill', name: 'Paint' }] }, { kind: 'dust' }], [{ kind: 'stroke' }, { kind: 'text', text: 'A', on: 'Paint' }, { kind: 'label', on: 'Steel' }]]
    const { layers, order } = stacked(own, paint)
    expect(layers.map(({ kind }) => kind)).toEqual(['noise', 'label', 'group', 'text', 'dust', 'stroke'])
    expect(order).toEqual([0, 2, 3, 5, 6, 4, 1])
    expect(layers[3]).toEqual({ kind: 'text', text: 'A', mask: [{ by: 'layer', name: 'Paint' }] })
    expect(stacked(own, [{ kind: 'stroke' }]).order).toBe(null)
  })

  it('go by themselves onto a coat that chips off', () => {
    const worn = [{ kind: 'noise', name: 'Steel' }, { kind: 'fill', name: 'Paint', mask: [{ by: 'wear', invert: true }] }, { kind: 'dust', name: 'Dust' }]
    expect(alongWith({ kind: 'text', text: 'A' }, worn)).toEqual({ kind: 'text', text: 'A', on: 'Paint' })
    expect(alongWith({ kind: 'text', text: 'A', on: null }, worn)).toEqual({ kind: 'text', text: 'A', on: null })
    expect(alongWith({ kind: 'stroke' }, worn)).toEqual({ kind: 'stroke' })
    expect(alongWith({ kind: 'text', text: 'A' }, [{ kind: 'fill', name: 'Paint' }])).toEqual({ kind: 'text', text: 'A' })
  })

  it('follow a layer that is called otherwise, and the check tells of one that is not there', () => {
    expect(relinked([{ kind: 'text', text: 'A', on: 'Paint' }], { Paint: 'Old paint' })).toEqual([{ kind: 'text', text: 'A', on: 'Old paint' }])
    const scene = (on) => sceneOf([{ name: 'Box', shape: 'box', material: 'Green', paint: { layers: [{ kind: 'text', text: 'A', at: [0, 0, 0.5], on }] } }], { materials: { Green: { layers: [{ kind: 'fill', name: 'Paint', color: '#00aa00' }] } } })
    expect(adriftIn(scene('Paint'))).toEqual([])
    expect(adriftIn(scene('Enamel'))[0].say).toContain('Enamel')
  })

  it('takes on as a field of every paint', () => {
    expect(PAINTED.on.about).toContain('scratches')
    expect(readPaint([{ kind: 'text', text: 'A', at: [0, 0, 0], on: 'Paint' }]).layers[0]).toMatchObject({ on: 'Paint' })
  })
})

describe('words as bodies', () => {
  it('are closed in every face, as tall as they are told to be, and stand about their middle', () => {
    for (const font of PRINTED) {
      const of = bodyOf('text', { text: 'HALLAM & Sons\nEst. 1911', font, size: 0.2, depth: 0.03, bevel: 0.003 })
      expect(finish(of).open ?? 0, font).toBe(0)
      const { min, max } = boxOf(bodyOf('text', { text: 'HIH', font, size: 0.2, depth: 0.03 }).points)
      expect(max[1] - min[1], font).toBeCloseTo(0.2, 1)
      expect(max[2] - min[2], font).toBeCloseTo(0.03, 5)
      expect(Math.abs(max[0] + min[0]), font).toBeLessThan(0.04)
    }
  })

  it('say so when there is nothing to write', () => {
    expect(() => bodyOf('text', { text: '  ' })).toThrow('it has no letters')
  })
})
