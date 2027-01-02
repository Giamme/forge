// A formula is what somebody else wrote, and it is asked for every spot of a texture: what it comes to, what it cannot do, and
// how long it may take.
import { describe, expect, it } from 'vitest'
import { MATERIAL } from '../../../extensions/model/doc/looks.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { readPaint } from '../../../extensions/model/paint/fields.js'
import { formulaOf } from '../../../extensions/model/paint/formula.js'
import { withParameter } from '../../../extensions/model/paint/smart.js'
import { UNDER, bodyOf, painted, seenAt } from './model-paint-kit.js'

const NAMES = ['x', 'y', 'z', 'across', 'up', 'bx', 'by', 'bz', 'nx', 'ny', 'nz', 'u', 'v', 'edge', 'hollow', 'light', 'relief', 'rough', 'metal', 'bright', 'a', 'b', 'c', 'd', 'seed']
const asked = (text, spot = {}, seed) => formulaOf(text, seed).at(Float64Array.from(NAMES, (name) => spot[name] ?? 0))
const fails = (text) => {
  try {
    formulaOf(text)
  } catch (error) {
    return error.message
  }
  return null
}

describe('what a formula comes to', () => {
  it.each([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['2 ^ 3 ^ 2', 512],
    ['-2 ^ 2', -4],
    ['2 ^ -1', 0.5],
    ['7 % 3 + -1 % 3', 3],
    ['1 / 0', 0],
    ['0 ? 1 / 0 : 4', 4],
    ['0 * log(0) + (2 > 1 || 0) + (0 && 5) + (3 && 2) + 2 * 0.5', 3],
    ['1 < 2 && 3 >= 3 || 0', 1],
    ['!(1 == 1) ? 5 : 1 != 1 ? 6 : 7', 7],
    ['x * 2 + y', 11, { x: 4, y: 3 }],
    ['r = length(x, z)\nr * 2', 10, { x: 3, z: 4 }],
    ['r = 1; r = r + 1; r', 2],
    ['d = x * 2; x = d + 1; x + d', 9, { x: 2, d: 100 }],
    ['clamp(3) + clamp(-3, -2, 5) + min(4, 2, 3)', 1],
    ['smooth(0, 1, 0.5) + step(2, 3) + mix(10, 20, 0.5)', 16.5],
    ['fract(-0.25) + mod(-1, 4) + wave(0.5) + tri(0.25)', 5.25],
    ['max(1,\n  2)  // the larger one\n  + 1', 3],
    ['r = 2\n// so far\n\nr\n  * 3', 6],
    ['.5 + 1e1 + 2.5E-1', 10.75],
    ['log(-1) + sqrt(-1) + pow(-2, 0.5) + asin(9) - pi / 2', 0],
    ['x ^ 1000 - x ^ 1000', 0, { x: 10 }],
  ])('%s', (text, value, spot) => {
    expect(asked(text, spot)).toBeCloseTo(value, 9)
  })

  it('has chance that goes by the place and the seed alone, so that two layers can go by the same', () => {
    const at = { x: 3.3, y: 1.7, z: 0.4 }
    for (const name of ['noise(x, y, z)', 'ridges(x, y)', 'cell(x, y, z)', 'dots(x)', 'cracks(x, y, z)', 'random(x, y)']) {
      const v = asked(name, at)
      expect(v).toBe(asked(name, at))
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1.2)
    }
    expect(asked('noise(x, y, z)', at, 1)).not.toBe(asked('noise(x, y, z)', at, 2))
    expect(asked('noise(x, y, z) - noise(x, y, z)', at)).toBe(0)
    expect(asked('noise(x + 9, y, z) - noise(x, y, z)', at)).not.toBe(0)
    expect(asked('random(5, 1) + random(1, 2, 7)')).toBe(asked('b = random(1, 2, 7); b + random(5, 1)'))
    expect(asked('n = noise(x, y, z); n - n', at)).toBe(0)
  })
})

describe('what a formula cannot do', () => {
  it('says where it is wrong, and what there is', () => {
    expect(fails('smooth(0.4, 0.6 noise(x))')).toBe('the formula does not read at "noise(x))" (letter 17): , is missing there')
    expect(fails('fbm(x)')).toContain('there is no function fbm: there are noise, ridges')
    expect(fails('foo + 1')).toContain('there is no foo: there are x, y, z')
    expect(fails('sin(1, 2)')).toContain('sin takes 1, and there are 2')
    expect(fails('noise(x, y, z, x)')).toContain('is a plain number from 1 to 8')
    expect(fails('r = 1')).toContain('what it comes to stands last')
    expect(fails('1; 2')).toContain('there is one thing that it comes to')
    expect(fails('2x')).toContain('an operator, a ; or a new line is missing there')
    expect(fails('noise = 1; noise')).toContain('noise is a function: take another name')
    expect(fails('noise * 2')).toContain('noise is a function: noise(…)')
    for (const text of ['', ' ', ';;', '(', ')', '1 +', '? 1 : 2', '1 ? 2', 'sin(', 'sin(,)', '= 1', 'a b']) expect(fails(text), text).toMatch(/^the formula does not read at /)
  })

  it('reaches nothing of the page or the worker it is reckoned in', () => {
    globalThis.reached = 0
    const tries = ['constructor', 'constructor(1)', '__proto__', '__proto__(1)', 'toString(1)', 'hasOwnProperty(1)', 'globalThis', 'self', 'fetch(1)', 'eval(1)', 'Function(1)', 'import(1)', 'x.constructor', 'x["constructor"]', '"text"', '`a`', '(() => 1)()', 'reached = 1; while (1) {}', 'x => x', 'new Date', '[1]', '{}', '1, 2', 'a\\u0062', '\u2028 1 \u2028 alert(1)', 'postMessage(1)']
    for (const text of tries) expect(fails(text), text).not.toBeNull()
    // A name of one's own that JavaScript knows is no more than a name.
    expect(asked('constructor = 2; __proto__ = 3; constructor * __proto__')).toBe(6)
    expect(globalThis.reached).toBe(0)
    delete globalThis.reached
  })

  it('is refused where it is too long, too deep or takes too long, and quickly', () => {
    const began = performance.now()
    expect(fails('1+'.repeat(1500) + '1')).toContain('3001 letters, and 2000 is the most')
    expect(fails('('.repeat(900) + '1' + ')'.repeat(900))).toContain('more than 60 brackets')
    expect(fails('-'.repeat(1900) + '1')).toContain('too many signs')
    expect(fails('x^'.repeat(900) + '1')).toContain('too many powers')
    expect(fails('x?'.repeat(600) + '1' + ':1'.repeat(300))).toContain('more than 60 brackets')
    expect(fails('noise(x,y,z,8)+'.repeat(100) + '1')).toContain('the formula takes too long')
    expect(fails('x+'.repeat(900) + '1')).toContain('about 27 s for a texture of 1024, and 6 is the most')
    expect(asked('x+'.repeat(190) + '1', { x: 1 })).toBe(191)
    expect(performance.now() - began).toBeLessThan(1000) // some 6 ms on a desk
  })

  it.each([['noise', 'noise(x,y,z,8)+'.repeat(10)], ['sums', 'x*y+'.repeat(95)], ['cells', 'cell(x,y,z)+'.repeat(17)]])('is done soon even where it costs the most that it may: %s', (_, dear) => {
    expect(fails(`${dear.repeat(2)}0`)).toContain('takes too long')
    // A million spots of it are a texture of 1024.
    const { at } = formulaOf(`${dear}0`)
    const spot = new Float64Array(NAMES.length)
    const began = performance.now()
    for (let i = 0; i < 10_000; i++) {
      spot[0] = i * 0.013
      at(spot)
    }
    expect((performance.now() - began) * 100).toBeLessThan(30_000)
  })

  it('gives a number whatever it is asked for', () => {
    for (const text of ['x / 0 + tan(pi / 2) ^ 9', 'exp(x ^ 9)', 'noise(exp(999), x, log(0))', 'random(exp(999), -exp(999))', 'cells = cell(1e30, x, 0); cells', '0 / 0']) expect(Number.isFinite(asked(text, { x: 1e6 })), text).toBe(true)
  })
})

describe('a layer and a mask of a formula', () => {
  const [F, T] = [[0, 0, 1], [0, 1, 0]]

  it('is laid by what it comes to, with its colours, its height and its scale', () => {
    const of = painted(bodyOf('box'), [{ kind: 'formula', formula: 'x > 0', color: '#ff0000', color2: '#0000ff' }])
    expect(seenAt(of, 'colour', [0.2, 0, 0.5], F).slice(0, 3)).toEqual([1, 0, 0])
    expect(seenAt(of, 'colour', [-0.2, 0, 0.5], F).slice(0, 3)).toEqual([0, 0, 1])
    // Without a second colour it is only where it says so.
    const alone = painted(bodyOf('box'), [{ kind: 'fill', color: '#00ff00' }, { kind: 'formula', formula: 'fract(x) < 0.5', scale: 0.4, color: '#ff0000' }])
    expect(seenAt(alone, 'colour', [0.1, 0, 0.5], F).slice(0, 3)).toEqual([1, 0, 0])
    expect(seenAt(alone, 'colour', [0.3, 0, 0.5], F).slice(0, 3)).toEqual([0, 1, 0])
    // there and high are its own.
    const parts = painted(bodyOf('box'), [{ kind: 'fill', color: '#00ff00' }, { kind: 'formula', formula: 'there = y > 0; high = 0; 1', color: '#ff0000', height: 0.01 }])
    expect(seenAt(parts, 'colour', [0, -0.2, 0.5], F).slice(0, 3)).toEqual([0, 1, 0])
    expect(parts.maps.normal).toBeNull()
  })

  it('knows the form of the body and what lies beneath', () => {
    const layers = [{ kind: 'fill', color: '#ffffff', roughness: 0.9, mask: { by: 'height', from: 0.499, to: 0.501 } }, { kind: 'fill', color: '#ff0000', mask: { by: 'formula', formula: 'ny > 0.5 || rough > 0.8 && nx > 0.5' } }]
    const of = painted(bodyOf('box'), layers)
    const red = (p, look) => seenAt(of, 'colour', p, look)[1] < 0.1
    expect([red([0, 0.5, 0], T), red([0.5, 0.2, 0], [1, 0, 0]), red([0.5, -0.2, 0], [1, 0, 0]), red([0, 0.2, 0.5], F)]).toEqual([true, true, false, false])
    const edges = painted(bodyOf('box'), [{ kind: 'fill', color: '#000000' }, { kind: 'fill', color: '#ffffff', mask: { by: 'formula', formula: 'edge > a', a: 0.3 } }])
    expect(seenAt(edges, 'colour', [0, 0, 0.5], F)[0]).toBe(0)
    expect(seenAt(edges, 'colour', [0.496, 0, 0.5], F)[0]).toBe(1)
  })

  it('has a place on the side of the body that a spot looks to, which reads from left to right on each', () => {
    const at = (name, p, look) => seenAt(painted(bodyOf('box'), [{ kind: 'formula', formula: `${name} + 0.5`, color: '#ffffff', color2: '#000000' }]), 'colour', p, look)[0]
    for (const [name, p, look] of [['across', [0.3, 0.1, 0.5], F], ['up', [0.1, 0.3, 0.5], F], ['across', [-0.3, 0.1, -0.5], [0, 0, -1]], ['across', [0.5, 0.1, -0.3], [1, 0, 0]], ['across', [-0.5, 0.1, 0.3], [-1, 0, 0]], ['across', [0.3, 0.5, 0.1], T], ['up', [0.1, 0.5, -0.3], T]]) expect(at(name, p, look), `${name} ${look}`).toBeCloseTo(0.8, 1)
  })

  it('goes on into itself on a square, whatever it says', () => {
    const make = (formula, more = {}) => {
      const { maps } = new Brush().make({ key: formula, square: 1, coat: { under: { ...UNDER, repeat: [1, 1] }, layers: readPaint([{ kind: 'formula', formula, color: '#ffffff', color2: '#000000', ...more }]).layers, occlusion: 0 }, size: 128 })
      return (x, y) => maps.colour[(y * 128 + x) * 4]
    }
    const at = make('x * 0.7 + y * 0.3')
    for (let n = 0; n < 128; n += 7) for (const [p, q] of [[at(0, n), at(127, n)], [at(n, 0), at(n, 127)]]) expect(Math.abs(p - q)).toBeLessThan(8)
    // What goes on by itself is left as it is.
    const wave = make('wave(x * 4)')
    for (let n = 0; n < 128; n += 5) expect(wave(n, 60)).toBeCloseTo(255 * (0.5 - 0.5 * Math.cos(((n + 0.5) / 32) * 2 * Math.PI)), -0.5)
    expect(() => make('edge')).toThrow('a formula with edge is about the form of a body, and a texture with tile lies on none')
  })

  it('has numbers that a parameter turns, and is refused in the file with where it is wrong', () => {
    const look = { layers: [{ kind: 'fill', name: 'Rain', mask: [{ by: 'formula', formula: 'wave(x * a)', a: 10 }] }], parameters: { Streaks: { sets: { at: 'Rain/mask/1/a', low: 5, high: 50 } } } }
    expect(withParameter(look, 'Streaks', 1, MATERIAL).layers[0].mask[0].a).toBe(50)
    const { problems } = readScene(JSON.stringify({ forge_model: 1, objects: [], materials: { M: { layers: [{ kind: 'formula', formula: 'sin(' }] } } }))
    expect(problems.map(({ message }) => message).join()).toContain('something is missing there')
  })
})
