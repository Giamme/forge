// @vitest-environment node
// The Texture workspace's own: layers in groups, hidden, named and held to some channels; masks and layers painted by hand,
// stroke over stroke; the list of layers as somebody works on it; and parameters, which turn some of their fields.
import { describe, expect, it, vi } from 'vitest'
import { relayered } from '../../../extensions/model/doc/edit.js'
import { write } from '../../../extensions/model/doc/format.js'
import { MATERIAL } from '../../../extensions/model/doc/looks.js'
import { Library } from '../../../extensions/model/doc/library.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Steps } from '../../../extensions/model/doc/steps.js'
import { opened } from '../../../extensions/model/in/pack.js'
import { curveOf } from '../../../extensions/model/paint/adjust.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { Coats, Hands } from '../../../extensions/model/paint/coats.js'
import { flatOf } from '../../../extensions/model/paint/flat.js'
import { readPaint } from '../../../extensions/model/paint/fields.js'
import { parametersOf, sound, turned, withParameter } from '../../../extensions/model/paint/smart.js'
import { pngOf, readPicture } from '../../../extensions/model/paint/png.js'
import * as stack from '../../../extensions/model/paint/stack.js'
import { SmartShelf, layerFrom, maskFrom, materialFrom, stencilFrom, tipFrom } from '../../../extensions/model/paint/shelf.js'
import { thinned } from '../../../extensions/model/paint/strokes.js'
import { Tree } from '../../../extensions/model/paint/tree.js'
import { texturesFor } from '../../../extensions/model/out/textures.js'
import { fakeBridge } from './fake-bridge.js'
import { built, sceneOf } from './model-kit.js'
import { human } from '../../../extensions/model/geo/person.js'
import { UNDER, bodyOf, painted, seenAt } from './model-paint-kit.js'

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

  it('glows in its own colour, as much as there is of it', () => {
    expect(painted(BOX(), [{ kind: 'fill', glow: '#33ffaa' }]).maps.plain.glow.map((n) => Math.round(n * 255))).toEqual([0x33, 0xff, 0xaa, 255])
    const half = painted(BOX(), [{ kind: 'fill', glow: '#33ffaa', mask: { by: 'facing', ragged: 0 }, opacity: 0.5 }])
    seenAt(half, 'glow', [0, 0.5, 0], [0, 1, 0]).slice(0, 3).forEach((n, k) => expect(n).toBeCloseTo([0.1, 0.5, 0.333][k], 1))
    expect(seenAt(half, 'glow', [0.5, 0, 0], [1, 0, 0]).slice(0, 3)).toEqual([0, 0, 0])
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
  const took = (from) => ((used) => used.user + used.system)(process.cpuUsage(from))
  const first = process.cpuUsage()
  painted(of, [{ kind: 'strokes', strokes }], { size: 512, brush })
  const all = took(first)
  const begin = process.cpuUsage()
  const next = painted(of, [{ kind: 'strokes', strokes: [...strokes, { points: [[0, 0, 0.5]], radius: 0.05 }] }], { size: 512, brush })
  expect(took(begin)).toBeLessThan(all / 2)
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

// coatsOf are the textures of a scene, made in this very thread.
async function coatsOf(scene, how = {}) {
  const builder = await built(scene)
  const brush = new Brush()
  const make = vi.fn(async (_, order) => brush.make(order))
  const coats = new Coats(builder, { bytesOf: null, make, ...how })
  await coats.ready(scene)
  return { coats, builder, make }
}

describe('a mask that is painted on a layer of a material, for one object', () => {
  const objects = [{ name: 'A', shape: 'box', material: 'M', paint: { masks: [{ layer: 'Paint', strokes: [{ points: [[0, 0, 0.5]], radius: 0.4, soft: 0, erase: true }] }] } }, { name: 'B', shape: 'box', position: [3, 0, 0], material: 'M' }]
  const materials = { M: { color: '#888888', size: 256, layers: [{ kind: 'fill', name: 'Paint', color: '#ff0000' }, { kind: 'speckle' }] } }
  const coated = async (scene) => (await coatsOf(scene)).coats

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

describe('painting by hand on a texture that shows', () => {
  const materials = { M: { color: '#888888', layers: [{ kind: 'wood' }, { kind: 'fill', name: 'Paint', color: '#ff0000', height: 0.002 }, { kind: 'speckle' }] } }
  const sceneFor = (paint) => sceneOf([{ name: 'A', shape: 'box', material: 'M', paint: { size: 256, ...paint } }], { materials })
  const FRONT = [[-0.3, 0, 0.5], [-0.1, 0.05, 0.5], [0.1, 0, 0.5], [0.3, 0.1, 0.5]]
  // apart says how far what the pad shows is from a texture that is made of the file, on the body itself.
  async function apart(pad, scene) {
    const { coats, builder } = await coatsOf(scene)
    const [object] = scene.objects
    const made = coats.of(object, builder.of(object, scene), 'M', scene)
    const on = (key) => (made.worn[0].look.baked[key] ? made.worn[0].look.baked[key].data : null)
    let most = 0
    for (const key of ['colour', 'normal', 'rough']) {
      const [one, other] = [pad.found.maps[key].data, on(key)]
      expect(other, key).not.toBeNull()
      for (let i = 0; i < one.length; i += 4) if (one[i + 3] === 255 && other[i + 3] === 255) for (let k = 0; k < 3; k++) most = Math.max(most, pad.covered[i / 4] ? Math.abs(one[i + k] - other[i + k]) : 0)
    }
    return most
  }
  // covered are the places on the square that the body itself has.
  function coveredBy(pad, brush) {
    const { spots } = [...brush.pads.values()].at(-1)
    pad.covered = spots.of.map((n) => (n >= 0 ? 1 : 0))
  }

  it('is on it dab by dab, and in the end the same as the file makes it', async () => {
    const scene = sceneFor({ layers: [{ kind: 'dots' }] })
    const builder = await built(scene)
    const brush = new Brush()
    const coats = new Coats(builder, { bytesOf: null, make: async (_, order) => brush.make(order) })
    await coats.ready(scene)
    const [object] = scene.objects
    const of = (at) => coats.of(at.objects[0], builder.of(at.objects[0], at), 'M', at)
    const before = of(scene)
    const pad = await coats.pad(scene, 'A', { path: [1], fresh: { kind: 'strokes', color: '#00ff00', height: 0.01, roughness: 0.1 } })
    coveredBy(pad, brush)
    const shown = of(scene)
    expect(shown).not.toBe(before)
    const green = () => pad.found.maps.colour.data.reduce((sum, n, i) => sum + (i % 4 === 1 && n > 240 && pad.covered[(i - 1) / 4] ? 1 : 0), 0)
    expect(green()).toBe(0)
    const told = []
    pad.patched = (at) => told.push(at)
    pad.begin({ radius: 0.06, soft: 0.2 })
    await pad.lay(FRONT.slice(0, 2))
    const some = green()
    expect(some).toBeGreaterThan(20)
    await pad.lay(FRONT.slice(2))
    expect(green()).toBeGreaterThan(some)
    // What lies beside the pieces is told as well, and nowhere is a hole.
    expect(told.length).toBeGreaterThan(1)
    expect(pad.found.maps.colour.data.every((n, i) => i % 4 !== 3 || n === 255)).toBe(true)
    const { stroke, write } = await pad.end()
    expect(stroke).toMatchObject({ radius: 0.06, soft: 0.2, points: FRONT })
    // Until it is written the object shows what was painted, and from then on as well: nothing is made anew.
    expect(of(scene)).toBe(shown)
    const next = readScene(JSON.stringify({ forge_model: 1, ...write(scene) })).scene
    expect(next.objects[0].paint.layers).toHaveLength(2)
    expect(next.objects[0].paint.layers[1]).toMatchObject({ kind: 'strokes', color: '#00ff00', strokes: [{ points: FRONT, radius: 0.06 }] })
    expect(of(next)).toBe(shown)
    expect(pad.sees).toBe(true)
    expect(await apart(pad, next)).toBeLessThan(2)
    // Taken back it is as before, still by the same pad.
    expect(of(scene)).toBe(shown)
    await vi.waitFor(() => expect(green()).toBe(0))
    expect(object.paint.layers).toHaveLength(1)
    // Something else is no more what is painted on here.
    const other = sceneFor({ layers: [{ kind: 'dots', color: '#0000ff' }] })
    of(other)
    expect(pad.sees).toBe(false)
  })

  it('rubs out a layer of the material for this object alone, which begins with all of it', async () => {
    const scene = sceneFor({ layers: [{ kind: 'dots' }] })
    const builder = await built(scene)
    const brush = new Brush()
    const coats = new Coats(builder, { bytesOf: null, make: async (_, order) => brush.make(order) })
    await coats.ready(scene)
    const pad = await coats.pad(scene, 'A', { look: 'M', path: [1], mask: true })
    coveredBy(pad, brush)
    expect(await apart(pad, scene)).toBeLessThan(2)
    pad.begin({ radius: 0.1, erase: true })
    await pad.lay(FRONT)
    const { write } = await pad.end()
    const next = write(scene)
    expect(next.objects[0].paint.masks).toMatchObject([{ layer: 'Paint', full: true, strokes: [{ erase: true }] }])
    expect(next.materials).toBe(scene.materials)
    expect(await apart(pad, next)).toBeLessThan(2)
    // The first that paints has it be only there.
    coats.of(scene.objects[0], builder.of(scene.objects[0], scene), 'M', scene)
    coats.of(next.objects[0], builder.of(next.objects[0], next), 'M', next)
    coats.of(scene.objects[0], builder.of(scene.objects[0], scene), 'M', scene)
    pad.begin({ radius: 0.1 })
    await pad.lay(FRONT)
    const only = (await pad.end()).write(scene)
    expect(only.objects[0].paint.masks[0]).toMatchObject({ full: false })
    expect(await apart(pad, only)).toBeLessThan(2)
  })

  it('shows what it had until the whole texture is made, once nobody paints any more', async () => {
    const scene = sceneFor({ layers: [{ kind: 'strokes', strokes: [] }] })
    const { coats, builder } = await coatsOf(scene, { quick: true })
    const pad = await coats.pad(scene, 'A', { path: [0] })
    pad.begin({ radius: 0.1 })
    await pad.lay(FRONT)
    const next = (await pad.end()).write(scene)
    const of = () => coats.of(next.objects[0], builder.of(next.objects[0], next), 'M', next)
    const shown = of()
    pad.close()
    expect(of()).toBe(shown)
    await coats.ready(next)
    expect(of()).not.toBe(shown)
  })

  it('says what cannot be painted on', async () => {
    const scene = sceneFor({ layers: [{ kind: 'dots' }] })
    const { coats } = await coatsOf(scene)
    await expect(coats.pad(scene, 'A', { path: [0] })).rejects.toThrow('Dots is no layer of strokes')
    await expect(coats.pad(scene, 'A', { path: [7] })).rejects.toThrow('there is no layer 8')
    await expect(coats.pad(scene, 'B', { path: [0] })).rejects.toThrow('B has no body to paint on')
  })
})

it('two materials with the same layers share a texture, and each keeps what else it is', async () => {
  const layers = [{ kind: 'wood' }]
  const scene = sceneOf([{ name: 'A', shape: 'box', material: 'M' }, { name: 'B', shape: 'box', material: 'N' }, { name: 'C', shape: 'box', material: 'M' }], { materials: { M: { size: 256, layers }, N: { size: 256, clearcoat: 1, layers } } })
  const { coats, builder, make } = await coatsOf(scene)
  const [a, b, c] = scene.objects.map((object) => coats.of(object, builder.of(object, scene), object.material, scene))
  expect(make).toHaveBeenCalledTimes(1)
  expect(c).toBe(a)
  expect([a, b].map(({ worn }) => worn[0].look.clearcoat)).toEqual([undefined, 1])
  expect(b.worn[0].look.baked.colour).toBe(a.worn[0].look.baked.colour)
})

describe('one thing of a texture alone', () => {
  const scene = sceneOf([{ name: 'A', shape: 'box', bevel: 0.04, material: 'M', paint: { size: 256, layers: [{ kind: 'fill', name: 'Up', color: '#ff0000', mask: { by: 'facing', ragged: 0 }, height: 0.01 }] } }, { name: 'B', shape: 'box', position: [3, 0, 0] }], { materials: { M: { roughness: 0.25, metalness: 1, layers: [{ kind: 'fill', color: '#0000ff' }, { kind: 'fill', name: 'Off', hidden: true, color: '#00ff00', mask: { by: 'facing', way: 'front', ragged: 0 } }] } } })
  const seen = ({ size, data, made }, place) => {
    const [u, v] = flatOf(made).to(place)
    const at = (Math.floor(v * size) * size + Math.floor(u * size)) * 4
    return [...data.slice(at, at + 3)]
  }

  it('is a map on the square, whose places are found from the body and back', async () => {
    const { coats } = await coatsOf(scene)
    const TOP = [0.1, 0.5, 0.2]
    const SIDE = [0.5, 0.1, 0.1]
    const colour = await coats.flat(scene, 'A')
    expect(seen(colour, TOP)).toEqual([255, 0, 0])
    expect(seen(colour, SIDE)).toEqual([0, 0, 255])
    const flat = flatOf(colour.made)
    for (const place of [TOP, SIDE, [-0.5, -0.3, 0.2]]) {
      const found = flat.at(...flat.to(place))
      found.at.forEach((n, k) => expect(n).toBeCloseTo(place[k], 4))
    }
    expect(flat.at(...flat.to(TOP)).looks[1]).toBeCloseTo(1, 3)
    expect(flat.at(...flat.to(TOP)).piece).not.toBe(flat.at(...flat.to(SIDE)).piece)
    expect(flat.lines.length).toBeGreaterThan(24)
    expect(seen(await coats.flat(scene, 'A', 'metalness'), SIDE)).toEqual([255, 255, 255])
    expect(seen(await coats.flat(scene, 'A', 'roughness'), SIDE)[0]).toBeCloseTo(64, -1)
    const height = await coats.flat(scene, 'A', 'height')
    expect([seen(height, TOP)[0], seen(height, SIDE)[0]]).toEqual([255, 0])
    const edges = await coats.flat(scene, 'A', 'edges')
    expect(seen(edges, TOP)[0]).toBeLessThan(20)
    expect(seen(edges, [0.488, 0.488, 0])[0]).toBeGreaterThan(60)
    // What has no texture has edges all the same, but no colour.
    expect((await coats.flat(scene, 'B', 'edges')).size).toBe(1024)
    await expect(coats.flat(scene, 'B')).rejects.toThrow('B has no texture of its own: nothing on it has layers')
  })

  it('is a finished picture where the body wears those, as it lies there, of what most of it is made of', async () => {
    // Its left half is red and its right half blue; the one of bumps looks to the right all over.
    const halves = await pngOf(Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => [(i >> 2) % 16 < 8 ? 255 : 0, 0, (i >> 2) % 16 < 8 ? 0 : 255, 255][i % 4]), 16)
    const bumps = await pngOf(Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => [200, 128, 230, 255][i % 4]), 16)
    const looks = { M: { map: 'a.png', normalMap: 'n.png' }, Twice: { map: 'a.png', repeat: [2, 1] }, Round: { map: 'a.png', turn: 180 } }
    const body = (name, more) => ({ name, shape: 'plane', size: [1, 1], ...more })
    const worn = sceneOf([body('A', { material: 'M' }), body('Two', { material: 'Twice' }), body('Turned', { material: 'Round' }), { name: 'Parts', join: 'union', children: [{ ...body('Big'), shape: 'box', size: [2, 2, 2], material: 'M' }, { name: 'Bit', shape: 'box', size: [0.1, 0.1, 0.1], position: [1, 0, 0], material: 'Twice' }] }], { materials: looks })
    const { coats } = await coatsOf(worn, { bytesOf: async (path) => (path === 'a.png' ? halves : bumps) })
    const across = ({ size, data }) => [0.2, 0.4, 0.6, 0.8].map((u) => (data[(Math.floor(size / 2) * size + Math.floor(u * size)) * 4] > 128 ? 'red' : 'blue'))
    const own = await coats.flat(worn, 'A')
    expect([across(own), own.pixels]).toEqual([['red', 'red', 'blue', 'blue'], 16])
    expect(flatOf(own.made).lines.length).toBeGreaterThan(0)
    const { data } = await coats.flat(worn, 'A', 'normal')
    expect([...data.slice(0, 3)].map((n, k) => Math.abs(n - [200, 128, 230][k]) < 6)).toEqual([true, true, true])
    expect(across(await coats.flat(worn, 'Two'))).toEqual(['red', 'blue', 'red', 'blue'])
    expect(across(await coats.flat(worn, 'Turned'))).toEqual(['blue', 'blue', 'red', 'red'])
    expect((await coats.flat(worn, 'Parts')).of).toBe('M')
  })

  it('is a small picture of a layer, or of its mask, also of one that is hidden', async () => {
    const { coats, make } = await coatsOf(scene)
    const count = async (target, is) => {
      const { size, data } = await coats.small(scene, 'A', target)
      expect(size).toBe(48)
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (is(data.slice(i, i + 4))) n++
      return n / (size * size)
    }
    const red = await count({ path: [0] }, ([r, g, b, a]) => r > 200 && g < 60 && b < 60 && a > 200)
    const light = await count({ path: [0], mask: true }, ([r]) => r > 200)
    expect(red).toBeGreaterThan(0.05)
    expect(light).toBeCloseTo(red, 1)
    expect(await count({ look: 'M', path: [1] }, ([r, g, , a]) => g > 200 && r < 60 && a > 200)).toBeCloseTo(red, 1)
    const before = make.mock.calls.length
    await coats.small(scene, 'A', { path: [0] })
    expect(make.mock.calls).toHaveLength(before)
  })

  it('of a layer beneath another is as it is by itself, and one in a group as in the group', async () => {
    const group = sceneOf([{ name: 'A', shape: 'box', paint: { size: 256, layers: [{ kind: 'group', mask: { by: 'facing', ragged: 0 }, layers: [{ kind: 'fill', color: '#ff0000' }] }, { kind: 'fill', color: '#0000ff' }] } }])
    const { coats } = await coatsOf(group)
    const solid = async (target) => (await coats.small(group, 'A', target)).data.reduce((sum, n, i) => sum + (i % 4 === 3 && n > 200 ? 1 : 0), 0)
    expect(await solid({ path: [0, 0] })).toBeGreaterThan((await solid({ path: [0] })) * 3)
  })
})

describe('layers of a material that are called otherwise, or gone', () => {
  const materials = { M: { parameters: { Red: { sets: 'Paint/color' }, Both: { sets: ['Paint/opacity', 'Dust/opacity'] } }, layers: [{ kind: 'fill', name: 'Paint', color: '#ff0000' }, { kind: 'fill', name: 'Dust' }] } }
  const masks = [{ layer: 'Paint', strokes: [{ points: [[0, 0, 0]] }] }, { layer: 'Dust', strokes: [{ points: [[0, 0, 0]] }] }]
  const scene = sceneOf([{ name: 'A', shape: 'box', material: 'M', paint: { masks } }, { name: 'B', shape: 'box', paint: { masks } }, { name: 'G', material: 'M', children: [{ name: 'C', shape: 'box', paint: { masks: [masks[0]] } }] }], { materials })

  it('take the masks of the objects and the parameters along', () => {
    const named = relayered(scene, 'M', stack.rename(materials.M.layers, 'Paint', 'Lack').layers, { Paint: 'Lack' })
    expect(named.objects[0].paint.masks.map(({ layer }) => layer)).toEqual(['Lack', 'Dust'])
    expect(named.objects[1]).toBe(scene.objects[1])
    expect(named.objects[2].children[0].paint.masks[0].layer).toBe('Lack')
    expect(named.materials.M.parameters).toEqual({ Red: { sets: 'Lack/color' }, Both: { sets: ['Lack/opacity', 'Dust/opacity'] } })
    const less = relayered(scene, 'M', stack.drop(materials.M.layers, 'Paint').layers)
    expect(less.objects[0].paint.masks.map(({ layer }) => layer)).toEqual(['Dust'])
    expect(less.objects[2].children[0]).toEqual({ name: 'C', shape: 'box' })
    expect(less.materials.M.parameters).toEqual({ Both: { sets: ['Dust/opacity'] } })
  })
})

describe('the shelf', () => {
  const BRASS = { color: '#b08d3c', metalness: 1, roughness: 0.3, clearcoat: 0.2, parameters: { Green: { about: 'how much', sets: { at: '1/opacity', low: 0, high: 1 } }, Metal: { sets: 'color' } }, layers: [{ kind: 'fill', color: '#4fa08a', roughness: 0.9, opacity: 0.6, mask: { by: 'hollows' } }] }
  async function shelfOf(files = {}) {
    const lab = fakeBridge(files, { rooted: true })
    const steps = await Steps.open(lab.bridge)
    return { ...lab, steps, shelf: await new SmartShelf(lab.bridge, steps).load() }
  }

  it('keeps a material in the project as a file, which is no model, and for one person in the store', async () => {
    const { shelf, text, bridge } = await shelfOf()
    const { one } = await shelf.save('material', { name: 'Old Brass!', about: 'with green in the hollows', tags: ['Metal'], thing: BRASS })
    expect(one).toMatchObject({ id: 'project/materials/old-brass', place: 'project', name: 'Old Brass!', tags: ['metal'] })
    expect(JSON.parse(text('models/shelf/materials/old-brass.json'))).toMatchObject({ forge_shelf: 1, name: 'Old Brass!', material: { color: '#b08d3c', parameters: { Green: { sets: { at: 'All over/opacity' } } }, layers: [{ name: 'All over' }] } })
    await shelf.save('mask', { name: 'Rain', thing: [{ by: 'noise' }, { by: 'facing' }] }, { place: 'mine' })
    expect(shelf.list('mask').map(({ id }) => id).slice(0, 1)).toEqual(['mine/masks/rain'])
    const library = new Library(bridge)
    await library.load()
    expect(library.models).toEqual([])
    expect(library.freshPath('Shelf')).toBe('models/shelf-2')
    // Whoever opens it later finds both.
    const other = await new SmartShelf(bridge, await Steps.open(bridge)).load()
    expect(other.find('old brass').parameters.map(({ name, value }) => [name, value])).toEqual([['Green', 0.6], ['Metal', '#b08d3c']])
    expect(other.find('rain', 'mask').thing.masks).toHaveLength(2)
  })

  it('takes back what was done to it, in the project and in mine', async () => {
    const { shelf, steps, has } = await shelfOf()
    for (const place of ['project', 'mine']) {
      const { one } = await shelf.save('material', { name: 'Brass', thing: BRASS }, { place })
      await expect(shelf.save('material', { name: 'brass', thing: BRASS }, { place })).rejects.toThrow('brass is on the shelf already: say replace')
      await shelf.save('material', { name: 'Brass', thing: { ...BRASS, color: '#ffffff' } }, { place, replace: true })
      expect(shelf.find(one.id).thing.color).toBe('#ffffff')
      const back = async () => (place === 'mine' ? shelf.undo() : (await steps.undo(), shelf.load()))
      await back()
      expect(shelf.find(one.id).thing.color).toBe('#b08d3c')
      await shelf.remove(one.id)
      expect(shelf.own).toEqual([])
      await back()
      expect(shelf.find(one.id).thing.color).toBe('#b08d3c')
      const { one: next } = await shelf.rename(one.id, { name: 'Gold' })
      expect(shelf.own.map(({ name }) => name)).toEqual(['Gold'])
      await shelf.remove(next.id)
    }
    expect(has('models/shelf/materials/brass.json')).toBe(false)
  })

  it('never writes outside of its folder, whatever a thing is called, and leaves the ready ones alone', async () => {
    const { shelf, paths } = await shelfOf()
    await shelf.save('material', { name: '../../../etc/passwd', thing: BRASS })
    expect(paths()).toEqual(['models/shelf/materials/etc-passwd.json'])
    await expect(shelf.save('material', { name: '../..', thing: BRASS })).rejects.toThrow('a name with a letter')
    await expect(shelf.save('material', { name: 'X', thing: BRASS }, { place: 'ready' })).rejects.toThrow('ready ones stay')
    const [ready] = shelf.list('material').filter(({ place }) => place === 'ready')
    await expect(shelf.remove(ready.id)).rejects.toThrow('one of the ready ones')
  })

  it('says what is wrong with a thing, and what there is near to a name', async () => {
    const { shelf } = await shelfOf({ 'models/shelf/materials/bad.json': '{ "name": "Bad", "material": { "layers": [{ "kind": "velvet" }] } }', 'models/shelf/notes.txt': 'x' })
    expect(shelf.own).toMatchObject([{ id: 'project/materials/bad', wrong: expect.stringContaining('velvet') }])
    expect(() => shelf.find('bad')).toThrow('bad on the shelf cannot be used: it does not read')
    expect(() => shelf.find('a rusty thing', 'material')).toThrow(/Near to that: .*rusty iron/)
    await expect(shelf.save('material', { name: 'X', thing: { ...BRASS, parameters: { Red: { sets: 'Lid/color' } } } })).rejects.toThrow('the parameter Red: there is no layer Lid')
    await expect(shelf.save('mask', { name: 'X', thing: { by: 'strokes', strokes: [] } })).rejects.toThrow(/masks takes/)
  })

  it('gives a scene a material, a group of layers or a mask, with what is turned written out', async () => {
    const { shelf } = await shelfOf()
    const { one } = await shelf.save('material', { name: 'Old brass', thing: BRASS })
    const look = materialFrom(one, { green: 1 })
    expect(look).toMatchObject({ from: 'Old brass', layers: [{ opacity: 1 }], parameters: { Green: {} } })
    const { layer, lost } = layerFrom(one, { Metal: '#ffffff' })
    expect(lost).toEqual(['clearcoat'])
    expect(layer).toMatchObject({ kind: 'group', from: 'Old brass', parameters: { Metal: { sets: 'Base/color' } }, layers: [{ name: 'Base', color: '#ffffff', metalness: 1 }, { name: 'All over' }] })
    expect(parametersOf(layer).map(({ name, value }) => [name, value])).toEqual([['Green', 0.6], ['Metal', '#ffffff']])
    // As layers on something else it looks as the material does.
    expect(off(painted(bodyOf('torus'), [layer], { size: 256 }), painted(bodyOf('torus'), look.layers.map((it) => ({ ...it, opacity: 0.6 })), { size: 256, under: { ...UNDER, color: [1, 1, 1], roughness: 0.3, metalness: 1 } }))).toBeLessThan(3)
    const { one: rain } = await shelf.save('mask', { name: 'Rain', thing: { masks: [{ by: 'noise' }], parameters: { Drops: { sets: 'mask/1/scale' } } } })
    expect(maskFrom(rain, { drops: 0.02 })).toMatchObject({ by: 'group', name: 'Rain', from: 'Rain', masks: [{ by: 'noise', scale: 0.02 }] })
    expect(readPaint([layer, { kind: 'fill', mask: maskFrom(rain) }]).layers).toHaveLength(2)
  })

  it('keeps tips and stencils, which a stroke and a layer of strokes take', async () => {
    const { shelf } = await shelfOf()
    const { one: tip } = await shelf.save('tip', { name: 'Splash', thing: { form: 'spatter', scatter: 1 } })
    const { one: stencil } = await shelf.save('stencil', { name: 'Holes', thing: { kind: 'dots', scale: 0.1 } })
    const [layer] = readPaint([{ kind: 'strokes', stencil: stencilFrom(stencil), strokes: [{ points: [[0, 0, 0]], tip: tipFrom(tip) }] }]).layers
    expect(layer).toMatchObject({ stencil: { kind: 'dots', scale: 0.1 }, strokes: [{ tip: { form: 'spatter', scatter: 1, from: 'Splash' } }] })
    await expect(shelf.save('tip', { name: 'X', thing: {} })).rejects.toThrow('a tip says something of')
    await expect(shelf.save('stencil', { name: 'X', thing: { kind: 'fill' } })).rejects.toThrow(/one of noise/)
  })

  // There are many, and each is painted twice for each parameter: so they are seen to in four parts.
  it.each([0, 1, 2, 3])('has ready ones that all read, and whose parameters all turn something that shows: part %i', async (part) => {
    const { shelf } = await shelfOf()
    // A body with edges and hollows, which looks up, down and to all sides.
    const jar = bodyOf('lathe', { profile: [[0, 0], [0.13, 0], [0.13, 0.06], [0.09, 0.07], [0.09, 0.2], [0.13, 0.21], [0.13, 0.27], [0.06, 0.3], [0, 0.3]] })
    // And somebody, as skin goes by the places of a head.
    await human()
    const head = bodyOf('person', { detail: 1 })
    const old = bodyOf('person', { detail: 2, moles: 20 }) // the coarsest that has moles
    const [onJar, onHead, onOld] = [new Brush(), new Brush(), new Brush()] // each finds out once how its body bends and how much light comes to it
    const ofSkin = (thing) => JSON.stringify(thing).includes('"by":"mark"')
    const placed = (thing, name) => (!ofSkin(thing) ? [jar, onJar] : name === 'Moles' ? [old, onOld] : [head, onHead])
    const looks = ({ kind, thing }, [body, brush]) => painted(body, kind === 'material' ? [layerFrom({ name: 'It', kind, thing }).layer] : [{ kind: 'fill', color: '#000000', mask: maskFrom({ name: 'It', kind, thing }) }], { size: 128, brush })
    for (const one of shelf.list().filter((_, i) => i % 4 === part)) {
      expect(one.parameters.filter(({ wrong }) => wrong), one.name).toEqual([])
      for (const { name, field } of one.parameters) {
        const ends = field.kind === 'colour' ? ['#ff0000', '#0000ff'] : [0, 1]
        const [low, high] = ends.map((value) => looks({ ...one, thing: withParameter(one.thing, name, value, one.kind === 'material' ? MATERIAL : undefined) }, placed(one.thing, name)))
        expect(off(low, high), `${one.name}: ${name}`).toBeGreaterThan(12)
      }
    }
  }, 60_000)
})

describe('what a brush leaves', () => {
  const at = (of, x, y) => 1 - seenAt(of, 'colour', [x, y, 0.5], [0, 0, 1])[1] / 0.8
  const line = { points: [[-0.35, 0, 0.5], [0.35, 0, 0.5]], radius: 0.1, soft: 0 }
  const dabbed = (tip, more = {}) => painted(BOX(), [{ kind: 'strokes', color: '#ff0000', strokes: [{ ...line, tip, ...more }] }])
  const share = (of) => of.maps.covers[0][0]

  it('is a line when it is round, and streaks, grains and drops with other tips, each the same every time', () => {
    const plain = share(dabbed(undefined))
    expect(off(dabbed({ form: 'round' }), dabbed(undefined))).toBe(0)
    for (const form of ['square', 'flat', 'bristle', 'chalk', 'sponge', 'spatter']) {
      const own = dabbed(form)
      expect(share(own), form).toBeGreaterThan(plain * 0.04)
      expect(share(own), form).toBeLessThan(plain * 1.12)
      expect(off(own, dabbed({ form })), form).toBe(0)
      if (['bristle', 'chalk', 'sponge', 'spatter'].includes(form)) expect(share(own), form).toBeLessThan(plain * 0.92)
    }
    // A square tip reaches into the corners of a line, and a flat one is thin along it.
    expect(at(dabbed('square'), 0.43, 0.08)).toBeGreaterThan(0.8)
    expect(at(dabbed(undefined), 0.43, 0.08)).toBeLessThan(0.2)
    expect(at(dabbed('flat', { points: [[0, -0.3, 0.5], [0, 0.3, 0.5]] }), 0.08, 0)).toBeGreaterThan(0.8)
  })

  it('is a picture, whose light paints, turned with the stroke or not, and thrown about as it is told', () => {
    // Its right half is light.
    const picture = { width: 2, height: 1, data: Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 255) }
    const print = (tip, points = [[0, 0, 0.5]]) => painted(BOX(), [{ kind: 'strokes', color: '#ff0000', strokes: [{ points, radius: 0.2, soft: 0, tip: { file: 'a.png', ...tip } }] }], { pictures: { 'a.png': picture } })
    expect([at(print(), 0.12, 0), at(print(), -0.12, 0)].map(Math.round)).toEqual([1, 0])
    expect([at(print({ invert: true }), 0.12, 0), at(print({ invert: true }), -0.12, 0)].map(Math.round)).toEqual([0, 1])
    expect([at(print({ turn: 180 }), 0.12, 0), at(print({ turn: 180 }), -0.12, 0)].map(Math.round)).toEqual([0, 1])
    const far = print({ scatter: 3, spacing: 0.3, vary: 0.8 }, line.points)
    expect(off(far, print({ scatter: 3, spacing: 0.3, vary: 0.8, seed: 2 }, line.points))).toBeGreaterThan(100)
    expect(() => readPaint([{ kind: 'strokes', strokes: [{ points: [[0, 0, 0]], tip: 'fluffy' }] }])).toThrow(/one of round, square/)
  })

  it('goes through a stencil, and a mask can be any pattern', () => {
    const dots = { kind: 'checker', scale: 0.25 }
    const through = painted(BOX(), [{ kind: 'strokes', color: '#ff0000', stencil: dots, strokes: [{ points: [[0, 0, 0.5]], radius: 0.7, soft: 0 }] }])
    const masked = painted(BOX(), [{ ...RED, mask: { by: 'pattern', pattern: dots } }])
    const seen = [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [0.3, 0.1]].map(([x, y]) => Math.round(at(masked, x, y)))
    expect(seen.slice().sort()).toEqual([0, 0, 1, 1])
    expect([[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [0.3, 0.1]].map(([x, y]) => Math.round(at(through, x, y)))).toEqual(seen)
    expect(share(painted(BOX(), [{ ...RED, mask: { by: 'pattern', pattern: 'dots', invert: true } }]))).toBeGreaterThan(0.5)
  })
})

describe('a layer that adjusts', () => {
  const on = (layer, under = { kind: 'fill', color: '#ff8000', roughness: 0.5, metalness: 0.2 }) => {
    const { maps } = painted(BOX(), [under, { kind: 'adjust', ...layer }])
    return [...maps.plain.colour.slice(0, 3), ...maps.plain.rough.slice(1, 3)].map((n) => Number(n.toFixed(2)))
  }

  it('changes the colour beneath, or only what it names', () => {
    expect(on({})).toEqual([1, 0.5, 0, 0.5, 0.2])
    expect(on({ hue: 120 })).toEqual([0, 1, 0.5, 0.5, 0.2])
    expect(on({ saturation: 0 })[0]).toBeCloseTo(0.57, 1)
    expect(on({ lightness: -0.5 })).toEqual([0.5, 0.25, 0, 0.5, 0.2])
    expect(on({ invert: true })).toEqual([0, 0.5, 1, 0.5, 0.2])
    expect(on({ darkest: 0.2, lightest: 0.6 })).toEqual([0.6, 0.4, 0.2, 0.5, 0.2])
    expect(on({ only: ['roughness'], darkest: 0.6 })).toEqual([1, 0.5, 0, 0.8, 0.2])
    expect(on({ only: ['roughness', 'metalness'], invert: true, opacity: 0.5 })).toEqual([1, 0.5, 0, 0.5, 0.5])
    expect(on({ gradient: ['#0000ff', '#00ff00'] }, { kind: 'fill', color: '#ffffff' }).slice(0, 3)).toEqual([0, 1, 0])
    expect(on({ curve: [[0, 0], [0.5, 0.8], [1, 1]] })[1]).toBeCloseTo(0.8, 1)
    expect(() => readPaint([{ kind: 'adjust', color: 'red' }])).toThrow(/and no color/)
  })

  it('has a curve that never turns back between its places', () => {
    const line = curveOf([[0, 0], [0.4, 0.05], [0.6, 0.95], [1, 1]])
    let last = -1
    for (let x = 0; x <= 1; x += 0.01) {
      expect(line(x)).toBeGreaterThanOrEqual(last - 1e-9)
      last = line(x)
    }
    expect(line(0.4)).toBeCloseTo(0.05, 6)
  })
})

describe('layers that take what lies beneath from elsewhere', () => {
  // Left half red, right half blue, across the front and over the top of a box.
  const HALVES = { kind: 'gradient', way: 'right', color: '#ff0000', color2: '#0000ff', from: 0.499, to: 0.501 }
  const halves = [{ kind: 'fill', color: '#0000ff', roughness: 0.2 }, { kind: 'fill', color: '#ff0000', roughness: 0.8, mask: { by: 'height', along: 'x', from: 0.499, to: 0.501 } }]
  const redAt = (of, p, look) => seenAt(of, 'colour', p, look)[0]
  const [F, T] = [[0, 0, 1], [0, 1, 0]]

  it('blur evens out evenly over the cuts of the square, as wide as it says, and only what it names', () => {
    expect(HALVES.kind).toBe('gradient')
    const of = painted(BOX(), [...halves, { kind: 'blur', width: 0.3 }])
    for (const [y, z, look] of [[0, 0.5, F], [0.5, 0, T], [0.48, 0.5, F]]) {
      const at = (x) => redAt(of, [x, y, z], look)
      expect(at(0)).toBeCloseTo(0.5, 1)
      // As a bell curve whose width is twice how far most of it goes.
      expect(at(0.15)).toBeCloseTo(0.84, 1)
      expect(at(-0.15)).toBeCloseTo(0.16, 1)
      expect(at(0.45)).toBeGreaterThan(0.97)
    }
    expect(seenAt(of, 'rough', [0, 0, 0.5], F)[1]).toBeCloseTo(0.5, 1)
    const only = painted(BOX(), [...halves, { kind: 'blur', width: 0.3, only: ['color'] }])
    expect(seenAt(only, 'rough', [0.05, 0, 0.5], F)[1]).toBeCloseTo(0.8, 1)
  })

  it('blur along strokes leaves all else as it was, and one after another layer has that in it', () => {
    const stroke = { points: [[0, 0, 0.5]], radius: 0.2, soft: 0 }
    const of = painted(BOX(), [...halves, { kind: 'blur', width: 0.2, strokes: [stroke] }])
    expect(redAt(of, [0.04, 0, 0.5], F)).toBeLessThan(0.8)
    expect(redAt(of, [0.04, 0.4, 0.5], F)).toBeGreaterThan(0.97)
    expect(of.maps.covers[0][2]).toBeCloseTo((Math.PI * 0.04) / 6, 2)
    // Beneath a layer and in a group it is the same as by itself.
    const over = painted(BOX(), [...halves, { kind: 'group', layers: [{ kind: 'blur', width: 0.2, strokes: [stroke] }] }, { kind: 'fill', color: '#00ff00', mask: { by: 'facing', ragged: 0 } }])
    expect(redAt(over, [0.04, 0, 0.5], F)).toBeCloseTo(redAt(of, [0.04, 0, 0.5], F), 2)
    expect(redAt(over, [0.3, 0.5, 0], T)).toBeLessThan(0.02)
  })

  it('sharpen makes a soft border steeper', () => {
    const soft = { kind: 'blur', width: 0.3 }
    const [one, other] = [[soft], [soft, { kind: 'sharpen', width: 0.2, amount: 1.5 }]].map((more) => painted(BOX(), [...halves, ...more]))
    const lean = (of) => redAt(of, [0.06, 0, 0.5], F) - redAt(of, [-0.06, 0, 0.5], F)
    expect(lean(other)).toBeGreaterThan(lean(one) * 1.15)
  })

  it('clone brings what is somewhere else, also from another side, and turned', () => {
    const spot = { kind: 'strokes', color: '#ff0000', strokes: [{ points: [[0.2, 0.5, 0.2], [0.2, 0.5, -0.1]], radius: 0.05, soft: 0 }] }
    const clone = (more) => painted(BOX(), [{ kind: 'fill', color: '#0000ff' }, spot, { kind: 'clone', strokes: [{ points: [[0, 0, 0.5]], radius: 0.3, soft: 0 }], from: [0.2, 0.5, 0.2], ...more }])
    // On the top the line goes to the back, which is up on the front.
    const of = clone()
    expect(redAt(of, [0, 0.2, 0.5], F)).toBeGreaterThan(0.9)
    expect(redAt(of, [0, -0.2, 0.5], F)).toBeLessThan(0.1)
    expect(redAt(of, [0.2, 0, 0.5], F)).toBeLessThan(0.1)
    const turned = clone({ turn: 90 })
    expect([redAt(turned, [0.2, 0, 0.5], F), redAt(turned, [-0.2, 0, 0.5], F)].map(Math.round).sort()).toEqual([0, 1])
    expect(redAt(turned, [0, 0.2, 0.5], F)).toBeLessThan(0.1)
  })

  it('smudge draws a colour along its way', () => {
    const go = (from, to) => painted(BOX(), [...halves, { kind: 'smudge', length: 0.3, strokes: [{ points: [[from, 0, 0.5], [to, 0, 0.5]], radius: 0.1, soft: 0 }] }])
    // From the red side into the blue one, and the other way.
    expect(redAt(go(0.3, -0.3), [-0.08, 0, 0.5], F)).toBeGreaterThan(0.3)
    expect(redAt(go(0.3, -0.3), [0.08, 0, 0.5], F)).toBeGreaterThan(0.95)
    expect(redAt(go(-0.3, 0.3), [0.08, 0, 0.5], F)).toBeLessThan(0.7)
    expect(redAt(go(0.3, -0.3), [-0.08, 0.2, 0.5], F)).toBeLessThan(0.05)
  })

  it('goes on into itself on a square', () => {
    const brush = new Brush()
    const coat = { under: { ...UNDER, repeat: [1, 1] }, layers: readPaint([{ kind: 'stripes', scale: 0.5 }, { kind: 'blur', width: 0.2 }]).layers, occlusion: 0 }
    const { maps } = brush.make({ key: 's', square: 1, coat, size: 128 })
    const at = (x, y) => maps.colour[(y * 128 + x) * 4]
    for (let y = 0; y < 128; y += 9) expect(Math.abs(at(0, y) - at(127, y))).toBeLessThan(14)
  })

  it.each([['clone', { from: [0.2, 0.5, 0] }], ['smudge', {}], ['blur', { width: 0.1 }], ['sharpen', { width: 0.05 }]])('%s is painted by hand, and in the end the same as the file makes it', async (kind, more) => {
    const scene = sceneOf([{ name: 'A', shape: 'box', material: 'M', paint: { size: 256, layers: [{ kind: 'dots', scale: 0.2 }] } }], { materials: { M: { layers: [{ kind: 'checker', scale: 0.3 }] } } })
    const { coats, builder } = await coatsOf(scene)
    const pad = await coats.pad(scene, 'A', { path: [1], fresh: { kind, ...more } })
    const first = pad.found.maps.colour.data.slice()
    let now = scene
    for (const points of [[[-0.2, 0, 0.5], [0, 0.1, 0.5], [0.2, 0, 0.5]], [[0, -0.2, 0.5], [0, 0.2, 0.5]]]) {
      pad.begin({ radius: 0.1 })
      await pad.lay(points.slice(0, 2))
      await pad.lay(points.slice(2))
      const { write } = await pad.end()
      now = write(now)
      coats.of(now.objects[0], builder.of(now.objects[0], now), 'M', now)
      expect(pad.sees).toBe(true)
    }
    const { coats: fresh, builder: other } = await coatsOf(now)
    const own = fresh.of(now.objects[0], other.of(now.objects[0], now), 'M', now).worn[0].look.baked.colour.data
    const apart = (a, b) => a.reduce((most, n, i) => Math.max(most, Math.abs(n - b[i])), 0)
    expect(apart(own, first)).toBeGreaterThan(20)
    const shown = pad.found.maps.colour.data
    expect(own.reduce((many, n, i) => many + (Math.abs(n - shown[i]) > 3 ? 1 : 0), 0) / own.length).toBeLessThan(0.002)
    // Both strokes taken back.
    coats.of(scene.objects[0], builder.of(scene.objects[0], scene), 'M', scene)
    await vi.waitFor(() => expect(apart(pad.found.maps.colour.data, first)).toBeLessThan(3))
  })
})

describe('pictures for other programs', () => {
  const scene = () =>
    sceneOf(
      [
        { name: 'Big crate', shape: 'box', material: 'Steel', paint: { size: 256, layers: [{ kind: 'strokes', color: '#ffffff', roughness: 1, metalness: 0, strokes: [{ points: [[0, 0, 0.5]], radius: 0.2, soft: 0 }] }] } },
        { name: 'Lamp', shape: 'sphere', position: [2, 0, 0], material: 'Lit' },
      ],
      { materials: { Steel: { color: '#336699', metalness: 1, roughness: 0.25, clearcoat: 0.5, layers: [{ kind: 'brick', color: '#336699', height: 0.01, metalness: 1, roughness: 0.25 }] }, Lit: { color: '#ffeecc', emissive: '#ffaa00', emissiveIntensity: 4 } } },
    )
  const given = async (whom, more = {}) => {
    const it = scene()
    const { coats, builder } = await coatsOf(it)
    const out = await texturesFor(coats, builder, it, more.names, { for: whom, size: 256, ...more })
    const at = async (part) => {
      const file = out.files.find(({ name }) => name.includes(part))
      return file && readPicture({ bytes: file.bytes, mime: 'image/png' })
    }
    return { ...out, it, coats, builder, names: out.files.map(({ name }) => name), at }
  }
  // Where on the picture the middle of the front of the box lies.
  const middle = async ({ files }, { width, height, data }) => {
    const { bytes } = files.find(({ name }) => name.endsWith('.glb'))
    const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)
    const doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + long)))
    const list = (n) => {
      const { bufferView, componentType, count, type } = doc.accessors[n]
      const at = bytes.byteOffset + 28 + long + doc.bufferViews[bufferView].byteOffset
      return new { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[componentType](bytes.slice(at - bytes.byteOffset).buffer, 0, count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[type])
    }
    const [{ attributes, indices }] = doc.meshes[doc.nodes.find(({ name }) => name === 'Big crate').mesh].primitives
    const [positions, uvs, index] = [attributes.POSITION, attributes.TEXCOORD_0, indices].map(list)
    const tree = new Tree(positions, index)
    const t = tree.nearest(0.02, 0.01, 0.5)
    const [u, v] = [0, 1].map((k) => uvs[index[t * 3] * 2 + k] * (1 - tree.hitU - tree.hitV) + uvs[index[t * 3 + 1] * 2 + k] * tree.hitU + uvs[index[t * 3 + 2] * 2 + k] * tree.hitV)
    const i = (Math.min(height - 1, Math.floor(v * height)) * width + Math.min(width - 1, Math.floor(u * width))) * 4
    return [...data.subarray(i, i + 4)]
  }

  it.each([
    ['unity', ['BigCrate_BaseMap.png', 'BigCrate_Normal.png', 'BigCrate_MaskMap.png', 'Lamp_BaseMap.png', 'Lamp_MaskMap.png', 'Lamp_Emission.png', 'it.glb'], 'MaskMap', ([metal, shade, detail, smooth]) => [metal, detail, smooth, shade > 200]],
    ['unreal', ['T_BigCrate_BaseColor.png', 'T_BigCrate_Normal.png', 'T_BigCrate_ORM.png', 'T_Lamp_BaseColor.png', 'T_Lamp_ORM.png', 'T_Lamp_Emissive.png', 'it.glb'], 'ORM', null],
    ['godot', ['big_crate_albedo.png', 'big_crate_normal.png', 'big_crate_orm.png', 'lamp_albedo.png', 'lamp_orm.png', 'lamp_emission.png', 'it.glb'], 'orm.png', null],
    ['gltf', ['big-crate_baseColor.png', 'big-crate_normal.png', 'big-crate_occlusionRoughnessMetallic.png', 'lamp_baseColor.png', 'lamp_occlusionRoughnessMetallic.png', 'lamp_emissive.png', 'it.glb'], 'occlusion', null],
    ['web', ['big-crate-color.png', 'big-crate-normal.png', 'big-crate-orm.png', 'lamp-color.png', 'lamp-orm.png', 'lamp-emissive.png', 'it.glb'], 'orm.png', null],
  ])('%s has its names, its channels and a .glb that goes with them', async (whom, names, surface, unpacked) => {
    const out = await given(whom, { glb: 'it' })
    expect(out.names).toEqual(names)
    // The dab is white, rough and no metal.
    expect((await middle(out, await out.at(names[0]))).slice(0, 3)).toEqual([255, 255, 255])
    const [r, g, b, a] = await middle(out, await out.at(surface))
    if (unpacked) expect(unpacked([r, g, b, a])).toEqual([0, 0, 0, true])
    else expect([r > 200, g, b, a]).toEqual([true, 255, 0, 255])
    expect(out.notes.join()).toContain('clearcoat 0.5')
    expect(out.notes.join()).toContain('Lamp: what no picture has is for the material itself: its glow 4 times as bright')
    expect(out.use.length).toBeGreaterThan(40)
    // The model is as it was.
    expect(write(out.it)).toBe(write(scene()))
  })

  it('has a .glb of those bodies alone when it is asked for some, with what they lie in and the bones that bend them', async () => {
    const box = (name, more) => ({ name, shape: 'box', size: [0.2, 0.2, 0.2], ...more })
    const it = sceneOf([
      { name: 'Hip', bone: [0, 1, 0], children: [{ name: 'Chest', bone: [0, 1, 0], position: [0, 1, 0] }] },
      box('Table', { position: [1, 0, 0], children: [box('Cup', { position: [0, 0.2, 0] }), box('Plate', { position: [0.3, 0.2, 0] }), { name: 'Lamp', light: 'point' }] }),
      box('Coat', { size: [0.3, 2, 0.3], position: [0, 1, 0], skin: { bones: ['Hip', 'Chest'] } }),
      { name: 'View', camera: true },
    ], { clips: { nod: { length: 1, tracks: { Chest: { rotation: [[0, [0, 0, 0]], [1, [20, 0, 0]]] }, Plate: { position: [[0, [0, 0, 0]], [1, [0, 1, 0]]] } } } } }) // prettier-ignore
    const { coats, builder } = await coatsOf(it)
    const made = async (names) => {
      const { files } = await texturesFor(coats, builder, it, names, { for: 'godot', size: 256, glb: 'it' })
      const { name, bytes, about } = files.at(-1)
      const { nodes, meshes, skins, cameras, extensions, animations } = opened(bytes)
      return { name, about, nodes: nodes.map((node) => node.name).sort(), meshes: meshes.length, skins: skins?.length ?? 0, seen: Boolean(cameras || extensions), moves: animations?.[0].channels.length ?? 0, table: nodes.find((node) => node.name === 'Table') }
    }
    const cup = await made(['Cup'])
    expect(cup).toMatchObject({ name: 'it-cup.glb', about: 'Cup alone, with the places that the pictures go by', nodes: ['Cup', 'Table'], meshes: 1, skins: 0, seen: false, moves: 0 })
    expect([cup.table.mesh, cup.table.translation]).toEqual([undefined, [1, 0, 0]])
    expect(await made(['Coat'])).toMatchObject({ name: 'it-coat.glb', nodes: ['Chest', 'Coat', 'Hip'], meshes: 1, skins: 1, seen: false, moves: 1 })
    expect(await made(['Cup', 'Table'])).toMatchObject({ name: 'it-cup-table.glb', nodes: ['Cup', 'Table'], meshes: 2 })
    expect(await made(['Coat', 'Table', 'Cup', 'Plate'])).toMatchObject({ name: 'it.glb', meshes: 4, seen: true, moves: 2 })
    // One in what is hidden has a body, but none that goes into a file.
    const hid = sceneOf([{ name: 'Set', hidden: true, children: [box('Knife')] }, box('Fork')])
    const { coats: its, builder: own } = await coatsOf(hid)
    await expect(texturesFor(its, own, hid, ['Knife'], { for: 'web', size: 256 })).rejects.toThrow('Knife is hidden in the model, and nothing hidden goes into a file: show it first, with hidden false')
  })

  it('has green of the bumps look the way that each program takes it', async () => {
    const [up, down] = await Promise.all(['unity', 'unreal'].map(async (whom) => (await given(whom, { names: ['Big crate'] })).at('Normal')))
    let most = 0
    for (let i = 0; i < up.data.length; i += 4) {
      expect(up.data[i + 1] + down.data[i + 1]).toBe(255)
      most = Math.max(most, Math.abs(up.data[i + 1] - 128))
    }
    expect(most).toBeGreaterThan(40)
  })

  it('makes no larger pictures for the web than it says, and says what is wrong', async () => {
    const it = sceneOf([{ name: 'A', shape: 'box', material: 'M', paint: { size: 2048, layers: [{ kind: 'dots' }] } }], { materials: { M: {} } })
    const { coats, builder } = await coatsOf(it)
    const { files } = await texturesFor(coats, builder, it, null, { for: 'web' })
    expect((await readPicture({ bytes: files[0].bytes, mime: 'image/png' })).width).toBe(1024)
    await expect(texturesFor(coats, builder, it, ['B'], { for: 'web' })).rejects.toThrow('B has no body of its own to make pictures of: there are A')
    await expect(texturesFor(coats, builder, it, null, { for: 'blender' })).rejects.toThrow('there is no preset blender: it is for unity, unreal, godot, gltf, web')
  }, 60_000)
})

describe('a pad and what else has to be made', () => {
  const layers = [{ kind: 'dots', scale: 0.2 }, { kind: 'strokes', strokes: [{ points: [[0, 0, 0.5]], radius: 0.1 }] }]
  const scene = () => sceneOf([{ name: 'A', shape: 'box', material: 'M', paint: { size: 256, layers } }], { materials: { M: { layers: [{ kind: 'checker', scale: 0.3 }] } } })

  it('the whole texture is not made once more between one pad and the next, but is for a file', async () => {
    const it = scene()
    const { coats, builder, make } = await coatsOf(it)
    const of = (one) => coats.of(one.objects[0], builder.of(one.objects[0], one), 'M', one)
    const first = await coats.pad(it, 'A', { path: [1] })
    first.begin({ radius: 0.05 })
    await first.lay([[0.2, 0, 0.5]])
    const next = (await first.end()).write(it)
    of(next)
    const whole = () => make.mock.calls.filter(([, order]) => !order.pad && !order.peek).length
    const before = whole()
    first.close()
    const coming = coats.pad(next, 'A', { path: [], fresh: { kind: 'blur', width: 0.05 } })
    expect(of(next).worn === first.worn.worn).toBe(true)
    const second = await coming
    expect(of(next).worn === second.worn.worn).toBe(true)
    expect(whole()).toBe(before)
    await coats.packed(next)
    expect(whole()).toBe(before + 1)
  })

  it('a small texture goes before whole ones that have not begun, and nothing else changes its place', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 1 }) // one thread
    const told = []
    const worker = { postMessage: (one) => told.push(one), terminate() {} }
    const hands = new Hands(() => worker)
    const whole = (key, size) => ({ key, coats: [{}], size })
    const orders = [['A', whole('a', 1024)], ['B', whole('b', 1024)], ['pad', { key: 'b', pad: 1, does: 'lay' }], ['B soon', whole('b', 256)], ['C', whole('c', 2048)], ['peek', { ...whole('c', 256), peek: {} }], ['C soon', whole('c', 256)]]
    const done = []
    const all = orders.map(([name, order]) => hands.make(name, { ...order, name }).then(() => done.push(name)))
    for (let i = 0; i < orders.length; i++) {
      worker.onmessage({ data: { id: told[i].id, made: {} } })
      await Promise.resolve()
    }
    await Promise.all(all)
    expect(done).toEqual(['A', 'B soon', 'C soon', 'B', 'pad', 'C', 'peek'])
    vi.unstubAllGlobals()
  })

  it('a thread keeps no more of bodies than it has room for, and gives up what is painted on a large one once no object has it', async () => {
    const balls = sceneOf([0.3, 0.4, 0.5].map((radius, i) => ({ name: 'ABC'[i], shape: 'sphere', radius, material: 'M' })), { materials: { M: { size: 256, layers: [{ kind: 'dots' }] } } })
    const builder = await built(balls)
    for (const [room, kept] of [[1, 1], [1e6, 3]]) {
      const brush = new Brush({ room })
      await new Coats(builder, { bytesOf: null, make: async (_, order) => brush.make(order) }).ready(balls)
      expect(brush.grounds.size).toBe(kept)
      expect(brush.stand).not.toBeNull()
      for (const key of [...brush.grounds.keys()]) brush.leave(key.slice(0, key.lastIndexOf(' ')))
      expect([brush.grounds.size, brush.stand]).toEqual([0, null])
    }

    vi.stubGlobal('navigator', { hardwareConcurrency: 1 }) // one thread
    const workers = []
    const hands = new Hands(() => workers[workers.push({ told: [], postMessage: (one) => workers.at(-1).told.push(one), terminate: vi.fn() }) - 1])
    const body = (key) => ({ key, mesh: { index: new Uint32Array(300_000), positions: new Float32Array(9), normals: new Float32Array(9), uvs: new Float32Array(6), runs: [{ start: 0, count: 300_000 }] } })
    const scene = sceneOf([{ name: 'Rock', shape: 'box', material: 'M' }], { materials: { M: { size: 1024, layers: [{ kind: 'dots' }] } } })
    let now
    const painting = () => new Coats({ of: () => now }, { bytesOf: null, hands })
    const [coats, other] = [painting(), painting()]
    const shows = async (key, by = coats) => {
      if (now?.key !== key) now = body(key)
      by.of(scene.objects[0], now, 'M', scene)
      await new Promise((done) => setTimeout(done))
    }
    const keys = () => workers.map(({ told, terminate }) => `${told.map(({ order, leave }) => order?.key ?? `no ${leave}`).join()}${terminate.mock.calls.length ? ', ended' : ''}`)
    await shows('one')
    await shows('two')
    expect(keys()).toEqual(['one, ended', 'two'])
    // Somebody else has it too, and then it is waited for.
    await shows('two', other)
    const waited = coats.ready(scene)
    await shows('three', other)
    await shows('three')
    expect(keys()).toEqual(['one, ended', 'two'])
    for (let i = 0; i < workers.at(-1).told.length; i++) {
      workers.at(-1).onmessage({ data: { id: workers.at(-1).told[i].id, made: { maps: null } } })
      await new Promise((done) => setTimeout(done))
    }
    await waited
    expect(keys().at(-1)).toBe('two,three,no two')
    // A thread that rests goes with the ground that it has.
    other.clear()
    await shows('four')
    expect(keys().at(-2)).toBe('two,three,no two, ended')
    coats.clear()
    expect(keys().at(-1)).toBe('four, ended')
    expect([hands.held.size, coats.held.size]).toEqual([0, 0])
    vi.unstubAllGlobals()
  })

  it('small pictures wait for one another, and for the stroke that is under way', async () => {
    const it = scene()
    const { coats, make } = await coatsOf(it)
    const pad = await coats.pad(it, 'A', { path: [1] })
    const small = () => make.mock.calls.filter(([, order]) => order.peek).length
    pad.begin({ radius: 0.05 })
    const pictures = [0, 1].map((n) => coats.small(it, 'A', { path: [n] }))
    await pad.lay([[0.2, 0, 0.5]])
    expect(small()).toBe(0)
    await pad.cancel()
    expect((await Promise.all(pictures)).map(({ size }) => size)).toEqual([48, 48])
    expect(small()).toBe(2)
  })
})
