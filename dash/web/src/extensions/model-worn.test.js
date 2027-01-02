// Model's worn textures: where paint comes off, what belongs to the border of a layer, what runs down from it, dents, and the
// ready materials that are made of these.
import { describe, expect, it } from 'vitest'
import { adriftIn, check } from '../../../extensions/model/doc/check.js'
import { relayered } from '../../../extensions/model/doc/edit.js'
import { MATERIAL } from '../../../extensions/model/doc/looks.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { linked, readPaint, relinked, unlinked } from '../../../extensions/model/paint/fields.js'
import { LAYERS } from '../../../extensions/model/paint/patterns.js'
import { parametersOf, withParameter } from '../../../extensions/model/paint/smart.js'
import { duplicate } from '../../../extensions/model/paint/stack.js'
import { WORN } from '../../../extensions/model/paint/worn.js'
import { built, sceneOf } from './model-kit.js'
import { bodyOf, painted, seenAt } from './model-paint-kit.js'

const WHITE = { kind: 'fill', color: '#ffffff', height: 0 }
const BLACK = { kind: 'fill', color: '#000000', height: 0 }
const light = (of, p, look) => seenAt(of, 'colour', p, look)[0]
// shareOf is how much of a texture is lighter than half.
const shareOf = ({ maps: { colour, size, plain } }) => {
  if (!colour) return Number(plain.colour[0] > 0.5) // it is the same everywhere
  let [sum, all] = [0, 0]
  for (let i = 0; i < size * size; i++) if (colour[i * 4 + 3]) (all++, (sum += colour[i * 4] > 127))
  return sum / all
}
const along = (from, to, n) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 0.5)) / n)

describe('where a coat has worn off', () => {
  // A case with a broad round edge above, and a shallow recess in front.
  const box = bodyOf('box', { size: [1, 0.6, 0.6] }, ['bevel', { select: { sharp: 30 }, width: 0.03, steps: 6 }], ['inset', { select: { near: [0, 0, 0.3] }, by: 0.08 }], ['extrude', { select: { tag: 'new' }, by: -0.012, size: 0.98 }])
  const brush = new Brush()
  const worn = (more = {}) => painted(box, [BLACK, { ...WHITE, mask: { by: 'wear', ...more } }], { size: 512, brush })

  it('is the more of it the more it is told, from nothing to nearly all', () => {
    const shares = [0, 0.2, 0.4, 0.7, 1].map((amount) => shareOf(worn({ amount })))
    expect(shares[0]).toBe(0)
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThan(shares[i - 1])
    expect(shares[2]).toBeGreaterThan(0.02)
    expect(shares[2]).toBeLessThan(0.3)
    expect(shares[4]).toBeGreaterThan(0.45)
  })

  it('is on what sticks out, also where that is broadly rounded, less on an edge that lies lower, and seldom on open faces', () => {
    const of = worn({ amount: 0.45, patchy: 0.5 })
    const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
    const c = 0.3 - 0.03 * (1 - Math.SQRT1_2)
    const outer = mean(along(-0.4, 0.4, 60).map((x) => light(of, [x, c, c])))
    const inner = mean(along(-0.38, 0.38, 60).map((x) => light(of, [x, 0.2205, 0.3], [0, 0, 1])))
    const open = mean(along(-0.35, 0.35, 60).map((x) => light(of, [x, 0, 0.288], [0, 0, 1])))
    expect(outer).toBeGreaterThan(0.6)
    expect(inner).toBeLessThan(outer - 0.2)
    expect(open).toBeLessThan(0.1)
  })

  it('leaves long stretches of an edge whole where it is patchy, and has others off: no line from end to end', () => {
    // How much of the upper edges before and behind, and of the ones at the sides, is bare.
    const c = 0.3 - 0.03 * (1 - Math.SQRT1_2)
    const bare = (of) => {
      const seen = [-c, c].flatMap((z) => along(-0.45, 0.45, 80).map((x) => light(of, [x, c, z]) > 0.5)).concat([-0.2, 0.2].flatMap((side) => along(-0.25, 0.25, 40).map((z) => light(of, [Math.sign(side) * (c + 0.2), c, z]) > 0.5)))
      return seen.filter(Boolean).length / seen.length
    }
    const some = bare(worn({ amount: 0.5, patchy: 0.9, size: 0.02 }))
    expect(some).toBeGreaterThan(0.4)
    expect(some).toBeLessThan(0.75)
    expect(bare(worn({ amount: 0.5, patchy: 0, size: 0.02 }))).toBeGreaterThan(some + 0.2)
  })

  it('has hard borders, is the same every time, and elsewhere with another number', () => {
    const [one, again, other] = [{}, {}, { seed: 2 }].map((more) => worn({ amount: 0.5, size: 0.05, ...more }))
    expect(again.maps.colour).toEqual(one.maps.colour)
    expect(other.maps.colour).not.toEqual(one.maps.colour)
    const seen = along(-0.45, 0.45, 40).flatMap((x) => along(0.24, 0.27, 6).map((y) => light(one, [x, y, 0.3], [0, 0, 1])))
    const sure = seen.filter((n) => n < 0.1 || n > 0.9).length / seen.length
    expect(seen.some((n) => n > 0.9) && seen.some((n) => n < 0.1)).toBe(true)
    expect(sure).toBeGreaterThan(0.8)
  })
})

describe('a mask by where another layer is', () => {
  const plate = bodyOf('box', { size: [1, 1, 0.1] })
  const brush = new Brush()
  // A disc of 0.2 m radius in the middle of the front.
  const disc = { kind: 'fill', name: 'Disc', color: '#000000', height: 0, mask: { by: 'near', at: [0, 0, 0.05], radius: 0.2, soft: 0 } }
  const beside = (mask, more = {}) => painted(plate, [{ ...WHITE, color: '#808080' }, disc, { ...WHITE, mask: { by: 'layer', name: 'Disc', ...mask }, ...more }], { size: 512, brush })
  const white = (of, x, y = 0) => light(of, [x, y, 0.05], [0, 0, 1]) > 0.9

  it('is where that layer is, goes beyond its border or keeps within it, and is a strip along it', () => {
    const on = beside({})
    expect([0, 0.19, 0.21, 0.4].map((x) => white(on, x))).toEqual([true, true, false, false])
    const wider = beside({ grow: 0.05 })
    expect([0.24, 0.26].map((x) => white(wider, x))).toEqual([true, false])
    const less = beside({ grow: -0.05 })
    expect([0.14, 0.16].map((x) => white(less, x))).toEqual([true, false])
    const strip = beside({ grow: -0.01, band: 0.03 })
    expect([0.1, 0.18, 0.2, 0.215, 0.235].map((x) => white(strip, x))).toEqual([false, false, true, true, false])
    const out = beside({ invert: true })
    expect([0, 0.25].map((x) => white(out, x))).toEqual([false, true])
  })

  it('goes on over the cuts of the square, also round the corner of the body', () => {
    const edge = { ...disc, mask: { by: 'near', at: [0.5, 0, 0.05], radius: 0.1, soft: 0 } }
    const of = painted(plate, [BLACK, { ...edge, color: '#000000' }, { ...WHITE, mask: { by: 'layer', name: 'Disc', grow: 0.05 } }], { size: 512, brush })
    // The disc ends 0.1 m from that corner on the front; the wall beside it is 0.1 m deep, and all of that is within reach.
    expect(light(of, [0.37, 0, 0.05], [0, 0, 1])).toBeGreaterThan(0.9)
    expect(light(of, [0.33, 0, 0.05], [0, 0, 1])).toBeLessThan(0.1)
    expect(light(of, [0.5, 0.12, 0], [1, 0, 0])).toBeGreaterThan(0.9)
    expect(light(of, [0.5, 0.2, 0], [1, 0, 0])).toBeLessThan(0.1)
  })

  it('runs down from its lower border, and nowhere up', () => {
    const of = beside({ down: 0.25, thin: 0.01, amount: 0.8 })
    const below = along(-0.15, 0.15, 90).filter((x) => light(of, [x, -Math.sqrt(0.04 - x * x) - 0.03, 0.05], [0, 0, 1]) > 0.55).length
    const above = along(-0.15, 0.15, 90).filter((x) => light(of, [x, Math.sqrt(0.04 - x * x) + 0.03, 0.05], [0, 0, 1]) > 0.55).length
    expect(below).toBeGreaterThan(5)
    expect(below).toBeLessThan(75)
    expect(above).toBe(0)
    expect(along(-0.15, 0.15, 90).some((x) => light(of, [x, -0.47, 0.05], [0, 0, 1]) > 0.55)).toBe(false) // no run is longer than it says
  })

  it('goes by the nearest layer of that name further down, whatever its capitals, and by one in a group', () => {
    const list = readPaint([{ ...WHITE, name: 'A' }, { kind: 'group', name: 'B', layers: [{ ...WHITE, name: 'a' }, { ...BLACK, name: 'C', mask: { by: 'layer', name: 'A' } }] }, { ...BLACK, mask: [{ by: 'noise' }, { by: 'group', masks: [{ by: 'layer', name: 'B' }] }] }]).layers
    const [first, group, last] = linked(list)
    expect(first.mark).toBeUndefined()
    expect(group.layers[0].mark).toBe(group.layers[1].mask[0].of)
    expect(last.mask[1].masks[0].of).toBe(group.mark)
    // A name is not part of what makes the texture: another one makes none anew.
    const renamed = JSON.parse(JSON.stringify(list).replaceAll('"B"', '"Other"'))
    expect(JSON.stringify(linked(renamed))).toBe(JSON.stringify(linked(list)))
  })

  it('counts how much of the body each layer is on, also of those that lie before one that waits', () => {
    const { maps } = beside({ grow: 0.05 })
    const [all, own, wide] = maps.covers[0]
    expect(all).toBeCloseTo(1, 2)
    expect(own).toBeGreaterThan(0.03)
    expect(wide).toBeGreaterThan(own * 1.3)
  })

  it('works on a square that goes on into itself', () => {
    const coat = { under: { color: [0, 0, 0], roughness: 0.5, metalness: 0, glow: [0, 0, 0], opacity: 1 }, occlusion: 0, layers: linked(readPaint([{ ...BLACK, kind: 'dots', name: 'Dots', scale: 0.25, width: 0.4, height: 0 }, { ...WHITE, mask: { by: 'layer', name: 'Dots', grow: 0.02 } }]).layers) }
    const { maps } = new Brush().make({ square: 1, coat, size: 256 })
    const at = (x, y) => maps.colour[(((y + 256) % 256) * 256 + ((x + 256) % 256)) * 4]
    for (let i = 0; i < 64; i++) for (const y of [0, 17, 40]) expect(Math.abs(at(i, y) - at(i + 64, y))).toBeLessThan(3) // each of its rows is the same again
    expect(shareOf({ maps })).toBeGreaterThan(0.15)
  })
})

describe('the name that a mask goes by', () => {
  const layers = readPaint([{ ...WHITE, name: 'Paint', mask: { by: 'wear', invert: true } }, { kind: 'rust', name: 'Rust', mask: [{ by: 'layer', name: 'Paint', invert: true }, { by: 'noise' }] }]).layers
  const scene = (more = {}) => sceneOf([{ name: 'Box', shape: 'box', material: 'Steel', paint: { layers: [{ ...WHITE, name: 'Mark', mask: { by: 'layer', name: 'Paint' } }] } }], { materials: { Steel: { color: '#888888', layers } }, ...more })

  it('follows the layer when that is called otherwise, also in the paint on one object', () => {
    const next = relayered(scene(), 'Steel', layers.map((one) => (one.name === 'Paint' ? { ...one, name: 'Lacquer' } : one)), { Paint: 'Lacquer' })
    expect(next.materials.Steel.layers[1].mask[0]).toMatchObject({ by: 'layer', name: 'Lacquer' })
    expect(next.objects[0].paint.layers[0].mask).toMatchObject([{ name: 'Lacquer' }])
    expect(adriftIn(next)).toEqual([])
    expect(relinked(layers, {})).toBe(layers)
    expect(relinked(layers, { Other: 'X' })).toBe(layers)
  })

  it('is that of the copy in a copy of a whole group', () => {
    const { layers: out } = duplicate([{ kind: 'group', name: 'Coat', layers }], 'Coat')
    expect(out[1].layers.map(({ name }) => name)).toEqual(['Paint 2', 'Rust 2'])
    expect(out[1].layers[1].mask[0].name).toBe('Paint 2')
    expect(out[0].layers[1].mask[0].name).toBe('Paint')
  })

  it('is told of when no layer further down has it, and the rest is there', async () => {
    const upside = scene({ materials: { Steel: { color: '#888888', layers: layers.toReversed() } } })
    expect(unlinked(upside.materials.Steel.layers)).toMatchObject([{ name: 'Paint', layer: { name: 'Rust' } }])
    const found = check(upside, await built(upside)).filter(({ kind }) => kind === 'broken')
    expect(found).toHaveLength(1)
    expect(found[0].say).toContain('The material Steel: the mask of Rust goes by the layer Paint, and none that lies further down is called that')
    expect(painted(bodyOf('box'), upside.materials.Steel.layers, { size: 64 }).maps.colour).toBeTruthy()
  })
})

describe('layers of two colours', () => {
  const RED = '#ff0000'
  it('have the metalness that they say all over, as they have their colours', () => {
    const { maps } = painted(bodyOf('box'), [{ kind: 'noise', color: RED, color2: '#00ff00', metalness: 0 }], { size: 64, under: { metalness: 1 } })
    expect(maps.rough?.some((n, i) => i % 4 === 2 && n > 2) ?? false).toBe(false)
  })

  it('leave free what they do not cover, where they say that themselves: between patches of rust the metal shows', () => {
    const { maps } = painted(bodyOf('box'), [{ kind: 'rust', scale: 0.2, amount: 0.35 }], { size: 256, under: { color: [1, 1, 1], metalness: 1 } })
    const clean = maps.colour.filter((n, i) => i % 4 === 0 && n > 250).length / (maps.size * maps.size)
    expect(clean).toBeGreaterThan(0.3)
  })
})

describe('dents and scratches', () => {
  it('a dent is a pit with a raised rim, and brings no colour', () => {
    const at = LAYERS.dents.make({ scale: 0.1, amount: 1, width: 0.02, vary: 0, deep: 0, seed: 1 }, { px: 0.0005, wraps: [0, 0] })
    const out = [0, 0, 0, 0]
    const highs = Array.from({ length: 40_000 }, (_, i) => (at((i % 200) * 0.001, Math.floor(i / 200) * 0.001, 0, out), out[1]))
    expect(Math.max(...highs.slice(0, 20_000))).toBeGreaterThan(0.45) // the layer's height is below 0, so this is its depth
    expect(Math.min(...highs.slice(0, 20_000))).toBeLessThan(-0.08) // its rim
    const { maps } = painted(bodyOf('box', { size: [0.2, 0.2, 0.2] }), [{ kind: 'dents', amount: 1 }], { size: 256 })
    expect(maps.colour).toBeNull()
    expect(maps.normal).toBeTruthy()
  })

  it('scratches are broken and stand in groups when they are told to', () => {
    const cover = (more) => {
      const at = LAYERS.scratches.make({ scale: 0.05, amount: 0.5, width: 0.001, spread: 1, vary: 0.64, bent: 0.12, broken: 0, patchy: 0, seed: 1, ...more }, { px: 0.0005, wraps: [0, 0] })
      const out = [0, 0, 0, 0]
      let sum = 0
      for (let i = 0; i < 90_000; i++) (at((i % 300) * 0.002, Math.floor(i / 300) * 0.002, 0, out), (sum += out[2] > 0.05))
      return sum / 90_000
    }
    const whole = cover({})
    expect(cover({ broken: 1 })).toBeLessThan(whole * 0.8)
    expect(cover({ patchy: 1 })).not.toBe(whole)
  })
})

describe('the worn materials', () => {
  it('have knobs that go from new to ruined, and every one of them turns something that is there', () => {
    for (const [name, { about, tags, thing }] of Object.entries(WORN)) {
      expect(about.length, name).toBeGreaterThan(40)
      expect(tags.length, name).toBeGreaterThan(3)
      const all = parametersOf(thing, MATERIAL)
      expect(all.length, name).toBeGreaterThan(2)
      expect(all.filter(({ wrong }) => wrong), name).toEqual([])
      expect(unlinked(readPaint(thing.layers).layers), name).toEqual([])
      // A colour is among them, which is the first that somebody turns.
      expect(all[0].field.kind, name).toBe('colour')
    }
  })

  it('a new one shows its coat all over, and a worn one what is under it', () => {
    const { thing } = WORN['worn painted steel']
    const of = bodyOf('box', { size: [0.6, 0.4, 0.4] }, ['bevel', { select: { sharp: 30 }, width: 0.02, steps: 4 }])
    const brush = new Brush()
    const metal = (wear) => {
      const now = ['Rust', 'Dents', 'Scratches', 'Dirt', 'Dust'].reduce((one, key) => withParameter(one, key, 0, MATERIAL), withParameter(thing, 'Wear', wear, MATERIAL))
      const { maps } = painted(of, now.layers, { size: 256, brush, under: { metalness: 1 } })
      return maps.rough.filter((n, i) => i % 4 === 2 && n > 127).length / (maps.size * maps.size)
    }
    const [fresh, used, ruined] = [0, 0.5, 1].map(metal)
    expect(fresh).toBeLessThan(0.0002)
    expect(used).toBeGreaterThan(0.02)
    expect(ruined).toBeGreaterThan(used * 2)
  })
})
