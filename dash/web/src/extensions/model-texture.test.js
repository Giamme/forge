// @vitest-environment node
// The Texture workspace's own: layers in groups, hidden, named and held to some channels; masks and layers painted by hand,
// stroke over stroke; the list of layers as somebody works on it; and parameters, which turn some of their fields.
import { describe, expect, it, vi } from 'vitest'
import { write } from '../../../extensions/model/doc/format.js'
import { MATERIAL } from '../../../extensions/model/doc/looks.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { Coats } from '../../../extensions/model/paint/coats.js'
import { readPaint } from '../../../extensions/model/paint/fields.js'
import { parametersOf, sound, turned, withParameter } from '../../../extensions/model/paint/smart.js'
import * as stack from '../../../extensions/model/paint/stack.js'
import { thinned } from '../../../extensions/model/paint/strokes.js'
import { built, sceneOf } from './model-kit.js'
import { bodyOf, painted, seenAt } from './model-paint-kit.js'

const KEYS = ['colour', 'normal', 'rough', 'glow']
// off is how far two sets of maps are apart at the most, of 255.
function off(one, other) {
  let most = 0
  for (const key of KEYS) {
    if (!one.maps[key] !== !other.maps[key]) return Infinity
    one.maps[key]?.forEach((n, i) => (most = Math.max(most, Math.abs(n - other.maps[key][i]))))
  }
  return most
}
const BOX = () => bodyOf('box')
// Spots at the rim of a piece are counted as well: shares are right to about a hundredth.
const near = (n, wanted) => expect(Math.abs(n - wanted), `${n} against ${wanted}`).toBeLessThan(0.012)
const RED = { kind: 'fill', color: '#ff0000' }
const SOME = [{ kind: 'wood' }, { kind: 'rust', mask: { by: 'noise' } }, { kind: 'fill', color: '#224466', mask: { by: 'facing' }, height: 0.01 }, { kind: 'scratches' }]

describe('a group of layers', () => {
  it('that shows everywhere looks as its layers do without it, and has its own part of the body told before theirs', () => {
    const [plain, grouped] = [painted(BOX(), SOME), painted(BOX(), [{ kind: 'group', layers: SOME.slice(0, 3) }, SOME[3]])]
    expect(off(plain, grouped)).toBeLessThan(2)
    expect(grouped.maps.covers[0]).toHaveLength(5)
    expect(grouped.maps.covers[0][0]).toBeCloseTo(1, 5)
    grouped.maps.covers[0].slice(1).forEach((n, i) => expect(n).toBeCloseTo(plain.maps.covers[0][i], 5))
  })

  it('goes on as one: its mask, opacity and channels are of all that is in it', () => {
    const top = painted(BOX(), [{ kind: 'fill', color: '#0000ff', roughness: 0.2 }, { kind: 'group', only: ['color'], opacity: 0.5, mask: { by: 'facing', ragged: 0 }, layers: [{ ...RED, roughness: 1 }] }])
    const at = (key, p, look) => seenAt(top, key, p, look).slice(0, 3)
    at('colour', [0, 0.5, 0], [0, 1, 0]).forEach((n, k) => expect(n).toBeCloseTo([0.5, 0, 0.5][k], 1))
    at('colour', [0.5, 0, 0], [1, 0, 0]).forEach((n, k) => expect(n).toBeCloseTo([0, 0, 1][k], 2))
    expect(top.maps.plain.rough[1]).toBeCloseTo(0.2, 2)
    // What is in it counts for as much as there is of the group.
    expect(top.maps.covers[0][2]).toBeCloseTo(0.5 / 6, 2)
  })

  it('mixes its colour by itself: a group that multiplies does so once, and only where it has a colour', () => {
    const under = { kind: 'fill', color: '#8080ff' }
    const mixed = painted(BOX(), [under, { kind: 'group', blend: 'multiply', layers: [{ kind: 'fill', color: '#ffffff' }, { ...RED, mask: { by: 'facing', ragged: 0 } }] }])
    seenAt(mixed, 'colour', [0, 0.5, 0], [0, 1, 0]).slice(0, 3).forEach((n, k) => expect(n).toBeCloseTo([0.5, 0, 0][k], 1))
    seenAt(mixed, 'colour', [0.5, 0, 0], [1, 0, 0]).slice(0, 3).forEach((n, k) => expect(n).toBeCloseTo([0.5, 0.5, 1][k], 1))
  })

  it('is read with all in it, four deep and no deeper, and says what of a layer it has no use for', () => {
    const deep = (n) => ({ kind: 'group', layers: [n ? deep(n - 1) : RED] })
    expect(readPaint([deep(3)]).layers[0].layers[0].layers[0].layers[0].layers[0]).toEqual(RED)
    expect(() => readPaint([deep(4)])).toThrow('groups 4 deep at most')
    expect(() => readPaint([{ kind: 'group', layers: [{ kind: 'velvet' }] }])).toThrow(/group: layers takes .*and not velvet/)
    expect(() => readPaint([{ kind: 'group', color: 'red', layers: [] }])).toThrow(/and no color/)
    expect(() => readPaint([{ kind: 'group', layers: Array.from({ length: 40 }, () => ({ kind: 'group', layers: [RED, RED, RED, RED, RED] })) }])).toThrow('200 layers at most')
  })
})

describe('a layer', () => {
  it('that is hidden is not there, and one held to a channel leaves the others as they are', () => {
    expect(off(painted(BOX(), [SOME[0], { ...SOME[1], hidden: true }]), painted(BOX(), [SOME[0]]))).toBe(0)
    const rust = painted(BOX(), [{ kind: 'fill', color: '#0000ff', roughness: 0.2, metalness: 1 }, { kind: 'rust', only: ['roughness'] }])
    expect(rust.maps.colour).toBeNull()
    expect(rust.maps.normal).toBeNull()
    expect(rust.maps.rough).not.toBeNull()
    expect(seenAt(rust, 'rough', [0, 0, 0.5])[2]).toBe(1)
  })

  it('painted by many strokes is the one that a single stroke makes, and each goes over those before it', () => {
    const line = { points: [[-0.2, 0, 0.5], [0.2, 0.1, 0.5]], radius: 0.1, mirror: ['z'] }
    expect(off(painted(BOX(), [{ kind: 'stroke', ...line, color: '#00ff00', height: 0.01 }]), painted(BOX(), [{ kind: 'strokes', strokes: [line], color: '#00ff00', height: 0.01 }]))).toBeLessThan(2)
    const spot = (more) => ({ points: [[0, 0, 0.5]], radius: 0.2, soft: 0, ...more })
    const green = (strokes) => 1 - seenAt(painted(BOX(), [{ kind: 'strokes', strokes, color: '#ff0000' }]), 'colour', [0.02, 0.02, 0.5], [0, 0, 1])[1] / 0.8
    expect(green([spot()])).toBeCloseTo(1, 1)
    expect(green([spot({ strength: 0.5 }), spot({ strength: 0.5 })])).toBeCloseTo(0.75, 1)
    expect(green([spot(), spot({ erase: true })])).toBeCloseTo(0, 1)
    expect(green([spot(), spot({ erase: true }), spot({ strength: 0.3 })])).toBeCloseTo(0.3, 1)
  })

  it('has a mask that is painted: alone from nothing or from all of it, after others from what those leave', () => {
    const up = { by: 'facing', ragged: 0 }
    const share = (mask) => painted(BOX(), [{ ...RED, mask }]).maps.covers[0][0]
    const front = { points: [[0, 0, 0.5]], radius: 0.4, soft: 0 }
    const spot = share({ by: 'strokes', strokes: [front] })
    near(spot, (Math.PI * 0.16) / 6)
    expect(share({ by: 'strokes', strokes: [] })).toBe(0)
    expect(share({ by: 'strokes', full: true, strokes: [{ ...front, erase: true }] })).toBeCloseTo(1 - spot, 2)
    expect(share([up, { by: 'strokes', strokes: [front] }])).toBeCloseTo(share(up) + spot, 2)
    expect(share([up, { by: 'strokes', strokes: [{ points: [[0, 0.5, 0]], radius: 0.4, soft: 0, erase: true }] }])).toBeCloseTo(share(up) - spot, 2)
    expect(share([up, { by: 'strokes', how: 'times', strokes: [front] }])).toBeCloseTo(0, 3)
  })

  it('has several masks that work as one, also turned round', () => {
    const both = { by: 'group', masks: [{ by: 'facing', ragged: 0 }, { by: 'facing', way: 'front', how: 'plus', ragged: 0 }] }
    const share = (mask) => painted(BOX(), [{ ...RED, mask }]).maps.covers[0][0]
    near(share(both), 2 / 6)
    near(share({ ...both, invert: true }), 4 / 6)
    near(share([{ by: 'facing', way: 'right', ragged: 0 }, { ...both, how: 'plus' }]), 3 / 6)
  })
})

it('a list with one stroke more is not reckoned anew: two thousand strokes, then one in a moment', () => {
  const brush = new Brush()
  const of = BOX()
  const strokes = Array.from({ length: 1999 }, (_, i) => ({ points: [[((i * 37) % 100) / 100 - 0.5, ((i * 61) % 100) / 100 - 0.5, 0.5]], radius: 0.02, erase: i % 5 === 4 }))
  painted(of, [{ kind: 'strokes', strokes }], { size: 512, brush })
  const begin = process.cpuUsage()
  const next = painted(of, [{ kind: 'strokes', strokes: [...strokes, { points: [[0, 0, 0.5]], radius: 0.05 }] }], { size: 512, brush })
  const { user, system } = process.cpuUsage(begin)
  expect((user + system) / 1000).toBeLessThan(1500)
  expect(off(next, painted(of, [{ kind: 'strokes', strokes: [...strokes, { points: [[0, 0, 0.5]], radius: 0.05 }] }], { size: 512 }))).toBe(0)
  expect(() => readPaint([{ kind: 'strokes', strokes: Array.from({ length: 2001 }, () => strokes[0]) }])).toThrow('a list of 2000 at most')
})

it('a stroke of a hand keeps the places that tell its way', () => {
  const line = Array.from({ length: 200 }, (_, i) => [i / 100, i < 100 ? 0 : (i - 100) / 100, Math.sin(i) * 1e-4])
  const less = thinned(line, 0.001)
  expect(less.length).toBeLessThan(8)
  expect(less[0]).toBe(line[0])
  expect(less.at(-1)).toBe(line.at(-1))
})

describe('the list of layers', () => {
  const L = [{ kind: 'fill', name: 'Paint' }, { kind: 'wood' }, { kind: 'group', name: 'Dirt', opacity: 0.5, mask: [{ by: 'hollows' }], layers: [{ kind: 'rust' }, { kind: 'fill', name: 'Dust', mask: [{ by: 'facing' }] }] }, { kind: 'noise', hidden: true }]
  const names = (layers) => stack.rowsOf(layers, { up: true }).map(({ said, layer }) => `${said} ${stack.titleOf(layer)}`).join(', ')
  const before = JSON.stringify(L)

  it('is shown with the uppermost first, and finds a layer by its path, its number and its name', () => {
    expect(stack.rowsOf(L).map(({ path, depth, group, hidden }) => [path, depth, group, hidden])).toEqual([[[3], 0, false, true], [[2], 0, true, false], [[2, 1], 1, false, false], [[2, 0], 1, false, false], [[1], 0, false, false], [[0], 0, false, false]])
    for (const said of [[2, 1], '3.2', 'dust', 'Dust']) expect(stack.pathOf(L, said)).toEqual([2, 1])
    expect(stack.pathOf(L, 'wood')).toEqual([1])
    expect(() => stack.pathOf(L, '9')).toThrow('there is no layer 9: there are 1 Paint, 2 Wood, 3 Dirt, 3.1 Rust, 3.2 Dust, 4 Clouds, 1 being the lowest')
    expect(() => stack.pathOf([{ kind: 'fill' }, { kind: 'fill' }], 'fill')).toThrow('2 layers are called fill, 1, 2')
  })

  it('is given anew with layers put in, moved, grouped, taken out of their group, copied and dropped', () => {
    const after = ({ layers, paths }) => [names(layers), JSON.stringify(paths)]
    expect(after(stack.put(L, { kind: 'dots' }))).toEqual(['1 Paint, 2 Wood, 3 Dirt, 3.1 Rust, 3.2 Dust, 4 Clouds, 5 Dots', '[[4]]'])
    expect(after(stack.put(L, { kind: 'dots' }, { into: 'Dirt', at: 0 }))[0]).toContain('3.1 Dots, 3.2 Rust')
    expect(after(stack.move(L, 'Paint', [2, 1]))).toEqual(['1 Wood, 2 Dirt, 2.1 Rust, 2.2 Paint, 2.3 Dust, 3 Clouds', '[[1,1]]'])
    expect(after(stack.move(L, [2, 0], [4]))).toEqual(['1 Paint, 2 Wood, 3 Dirt, 3.1 Dust, 4 Clouds, 5 Rust', '[[4]]'])
    expect(after(stack.move(L, 'noise', [0]))[0]).toBe('1 Clouds, 2 Paint, 3 Wood, 4 Dirt, 4.1 Rust, 4.2 Dust')
    expect(after(stack.group(L, [[0], [1]], { name: 'Boards' }))).toEqual(['1 Boards, 1.1 Paint, 1.2 Wood, 2 Dirt, 2.1 Rust, 2.2 Dust, 3 Clouds', '[[0]]'])
    expect(after(stack.duplicate(L, [[2], [0]]))).toEqual(['1 Paint, 2 Paint 2, 3 Wood, 4 Dirt, 4.1 Rust, 4.2 Dust, 5 Dirt 2, 5.1 Rust, 5.2 Dust 2, 6 Clouds', '[[1],[4]]'])
    expect(after(stack.drop(L, ['Paint', '3.1']))[0]).toBe('1 Wood, 2 Dirt, 2.1 Dust, 3 Clouds')
    expect(stack.hide(L, ['Paint', 'noise']).layers.map((one) => one.hidden)).toEqual([true, undefined, undefined, true])
    expect(stack.hide(L, 'noise', false).layers[3]).toEqual({ kind: 'noise' })
    expect(stack.rename(L, 'wood', ' Oak  board ').layers[1]).toEqual({ kind: 'wood', name: 'Oak board' })
    expect(JSON.stringify(L)).toBe(before)
  })

  it('looks the same when a group is taken apart', () => {
    const loose = stack.ungroup(L.slice(0, 3), 'Dirt').layers
    expect(loose[3]).toMatchObject({ name: 'Dust', opacity: 0.5, mask: [{ by: 'facing' }, { by: 'hollows', how: 'times' }] })
    const [one, other] = [L.slice(0, 3), loose].map((layers) => painted(bodyOf('torus'), layers))
    // Half of two over one another is a little more than the half of both together: only there they are not alike.
    expect(off(one, other)).toBeLessThan(60)
    const full = L.slice(0, 3).with(2, { ...L[2], opacity: 1, mask: undefined })
    expect(off(painted(BOX(), full), painted(BOX(), stack.ungroup(full, 'Dirt').layers))).toBeLessThan(2)
    expect(() => stack.ungroup([{ ...L[2], blend: 'multiply' }], [0])).toThrow('blend multiply')
  })

  it('says in a sentence why something cannot go somewhere', () => {
    expect(() => stack.move(L, 'Dirt', [2, 0])).toThrow('Dirt cannot go into itself')
    expect(() => stack.move(L, 'Paint', [9])).toThrow('there is no place 10 to go to')
    expect(() => stack.put(L, { kind: 'fill' }, { into: 'Paint' })).toThrow('Paint is no group')
    const deep = (n) => ({ kind: 'group', layers: n ? [deep(n - 1)] : [] })
    expect(() => stack.group([deep(3)], [0])).toThrow('groups 4 deep at most')
    expect(() => stack.put(Array(40).fill({ kind: 'fill' }), { kind: 'fill' })).toThrow('40 layers side by side at most')
  })
})

describe('parameters', () => {
  const look = {
    color: '#888888', from: 'chipped paint',
    parameters: { Wear: { about: 'how much paint is gone', sets: { at: 'Paint/mask/1/to', low: 0.95, high: 0.35 } }, Paint: { sets: 'Paint/color' }, 'All dirt': { sets: ['Dirt/opacity', { at: 'Dirt/mask/1/mask/2/from', low: 0.5, high: 0 }] }, Metal: { sets: 'color' } },
    layers: [{ kind: 'fill', name: 'Paint', color: '#b3261e', mask: [{ by: 'edges', to: 0.65, invert: true }] }, { kind: 'group', name: 'Dirt', opacity: 0.4, mask: [{ by: 'group', masks: [{ by: 'hollows' }, { by: 'noise' }] }], layers: [{ kind: 'rust' }] }],
  } // prettier-ignore

  it('are read out of the layers, and turn them', () => {
    expect(parametersOf(look, MATERIAL).map(({ name, field, value }) => [name, field.kind, value])).toEqual([['Wear', 'part', 0.5], ['Paint', 'colour', '#b3261e'], ['All dirt', 'part', 0.4], ['Metal', 'colour', '#888888']])
    const next = turned(look, { wear: 1, paint: 'blue', 'All dirt': 1 }, MATERIAL)
    expect(next.layers[0]).toMatchObject({ color: '#2f6fde', mask: [{ by: 'edges', to: 0.35, invert: true }] })
    expect(next.layers[1]).toMatchObject({ opacity: 1, mask: [{ masks: [{ by: 'hollows' }, { by: 'noise', from: 0 }] }] })
    expect(look.layers[0].color).toBe('#b3261e')
    expect(parametersOf(next, MATERIAL)[0].value).toBe(1)
  })

  it('say what they do not take, and which one there is not', () => {
    expect(() => withParameter(look, 'Rust', 1, MATERIAL)).toThrow('there is no parameter Rust: there are Wear, Paint, All dirt, Metal')
    expect(() => withParameter(look, 'Wear', 3, MATERIAL)).toThrow('Wear takes a number from 0 to 1')
    expect(() => withParameter(look, 'Paint', 'nice', MATERIAL)).toThrow('Paint takes a colour')
    expect(sound(look, MATERIAL)).toBe(look)
    const bad = (sets) => () => sound({ ...look, parameters: { X: { sets } } }, MATERIAL)
    expect(bad('Lid/color')).toThrow(/the parameter X: there is no layer Lid: there are 1 Paint, 2 Dirt/)
    expect(bad('Paint/size')).toThrow(/there is no field size/)
    expect(bad('Paint/mask/2/to')).toThrow(/number of a mask, from 1 to 1/)
    expect(bad({ at: 'Paint/color', low: 0, high: 1 })).toThrow('Paint/color is no number')
  })

  it('are kept in the file with the layers, and stay as they are when it is read and written', () => {
    const text = JSON.stringify({ forge_model: 1, objects: [], materials: { Hull: look } })
    const { scene, problems } = readScene(text)
    expect(problems).toEqual([])
    expect(scene.materials.Hull).toMatchObject({ from: 'chipped paint', parameters: look.parameters })
    expect(readScene(write(scene)).scene).toEqual(scene)
  })
})

describe('a mask that is painted on a layer of a material, for one object', () => {
  const objects = [{ name: 'A', shape: 'box', material: 'M', paint: { masks: [{ layer: 'Paint', strokes: [{ points: [[0, 0, 0.5]], radius: 0.4, soft: 0, erase: true }] }] } }, { name: 'B', shape: 'box', position: [3, 0, 0], material: 'M' }]
  const materials = { M: { color: '#888888', size: 256, layers: [{ kind: 'fill', name: 'Paint', color: '#ff0000' }, { kind: 'speckle' }] } }
  async function coated(scene) {
    const builder = await built(scene)
    const brush = new Brush()
    const coats = new Coats(builder, { bytesOf: null, make: vi.fn(async (_, order) => brush.make(order)) })
    await coats.ready(scene)
    return coats
  }

  it('is on that one alone', async () => {
    const scene = sceneOf(objects, { materials })
    const coats = await coated(scene)
    near(coats.coversOf(scene.objects[0]).materials.M[0], 1 - (Math.PI * 0.16) / 6)
    near(coats.coversOf(scene.objects[1]).materials.M[0], 1)
    expect(coats.missing(scene)).toEqual([])
  })

  it('says so when its layer is gone, and the rest is there', async () => {
    const scene = sceneOf(objects, { materials: { M: { ...materials.M, layers: materials.M.layers.slice(1) } } })
    const coats = await coated(scene)
    expect(coats.missing(scene)).toEqual([{ name: 'A', why: 'a mask was painted on Paint, and its material has no such layer any more', part: true }])
    expect(coats.coversOf(scene.objects[0]).materials.M).toHaveLength(1)
  })
})
