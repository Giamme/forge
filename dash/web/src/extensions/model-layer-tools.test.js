// The tools that work on a texture as a person does in the Texture workspace, as an AI calls them: the layers as a stack, masks,
// the brush, and the shelf; and what the others say of it: selection, show, probe, bake and export for a program.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { project, serve, worker } from './model-kit.js'

const OBJECTS = [
  { name: 'Crate', shape: 'box', size: [0.6, 0.6, 0.6], position: [1, 0.3, 0], material: 'Hull', paint: { size: 256 } },
  { name: 'Ball', shape: 'sphere', radius: 0.3, position: [3, 0.3, 0], material: 'Hull' },
  { name: 'Post', shape: 'cylinder', radius: 0.05, height: 0.4, position: [0, 0, 2] },
]
const HULL = {
  size: 256,
  layers: [
    { kind: 'fill', name: 'Paint', color: '#336699' },
    { kind: 'group', name: 'Wear', layers: [{ kind: 'fill', name: 'Bare', color: '#999999', metalness: 1, mask: [{ by: 'edges', from: 0.3 }] }, { kind: 'rust', name: 'Rust', mask: [{ by: 'facing' }] }] },
  ],
  parameters: { Wear: { sets: 'Bare/opacity' } },
}
function desk({ objects = OBJECTS, materials = { Hull: HULL }, clips, files = {}, shown = null } = {}) {
  const lab = project({ 'models/box/scene.json': JSON.stringify({ forge_model: 1, objects, materials, clips }), ...files })
  serve(lab)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: null, shown })
  const call = (name, input) => tools[name]({ look: false, ...(['models', 'selection'].includes(name) ? {} : { model: 'box' }), ...input }, { ...lab.bridge, by: 'Claude Code' })
  const picks = (texture, more = {}) => lab.bridge.store.set({ key: 'picked', scope: 'project', value: { place: 'edit', open: 'models/box', picked: ['Crate'], many: 1, texture, ...more } })
  const paths = async () => (await lab.bridge.files.list({ folder: 'models', deep: true })).entries.filter((one) => !one.dir).map((one) => `models/${one.path}`)
  const hull = () => lab.scene('box').materials.Hull
  const crate = () => lab.scene('box').objects[0]
  const read = async (path) => JSON.parse((await lab.bridge.files.read({ folder: 'models', path: path.slice(7) })).text)
  return { ...lab, call, picks, paths, hull, crate, read, scene: () => lab.scene('box') }
}
afterEach(() => vi.unstubAllGlobals())
const names = (layers) => layers.map((one) => (one.layers ? [one.name, ...names(one.layers)] : (one.name ?? one.kind)))

describe('layers', () => {
  it('lists a stack with paths, and how much of a body each is on', async () => {
    const { call } = desk()
    const said = await call('layers', { material: 'hull' })
    expect(said).toMatch(/^The layers of the material Hull, from the lowest up:\n {2}1\. "Paint", fill: .*on all of it\n {2}2\. "Wear", group of 2; on .*\n {4}2\.1\. "Bare", fill: .*edges.*; on \d+ %\n {4}2\.2\. "Rust", rust/)
    expect(await call('layers', { object: 'Crate' })).toBe('The layers of the paint on Crate, from the lowest up: none yet.')
    await expect(call('layers', {})).rejects.toThrow('say whose layers: material, or object for the paint on one body')
    await expect(call('layers', { material: 'Hull', object: 'Crate' })).rejects.toThrow('two stacks of layers')
  })

  it('does each thing to a stack as one step that undo takes back', async () => {
    const { call, hull } = desk()
    const does = async (input) => (await call('layers', { material: 'Hull', ...input }), names(hull().layers))
    expect(await does({ do: 'move', at: ['Rust'], to: '1' })).toEqual(['Rust', 'Paint', ['Wear', 'Bare']])
    expect(await does({ do: 'move', at: ['Rust'], into: 'Wear' })).toEqual(['Paint', ['Wear', 'Bare', 'Rust']])
    expect(await does({ do: 'move', at: ['2.2'], to: 'top' })).toEqual(['Paint', ['Wear', 'Bare'], 'Rust'])
    expect(await does({ do: 'group', at: [1, 'Rust'], name: 'All' })).toEqual([['Wear', 'Bare'], ['All', 'Paint', 'Rust']])
    expect(await does({ do: 'ungroup', at: ['All'] })).toEqual([['Wear', 'Bare'], 'Paint', 'Rust'])
    expect(await does({ do: 'duplicate', at: ['Rust'] })).toEqual([['Wear', 'Bare'], 'Paint', 'Rust', 'Rust 2'])
    // What a parameter turns goes along with its name.
    expect(await does({ do: 'rename', at: ['Bare'], name: 'Bright metal' })).toEqual([['Wear', 'Bright metal'], 'Paint', 'Rust', 'Rust 2'])
    expect(hull().parameters).toEqual({ Wear: { sets: 'Bright metal/opacity' } })
    expect(await does({ do: 'drop', at: [1, 'Rust 2'] })).toEqual(['Paint', 'Rust'])
    expect(hull().parameters).toBeUndefined()
    await does({ do: 'hide', at: [2] })
    expect(hull().layers[1].hidden).toBe(true)
    expect(await call('layers', { material: 'Hull' })).toMatch(/2\. "Rust".*; hidden$/)
    await does({ do: 'show', at: [2] })
    expect(hull().layers[1].hidden).toBeUndefined()
    expect(await call('layers', { material: 'Hull', do: 'show', at: [2] })).toContain('Nothing changed')
    await call('undo', { steps: 9 })
    expect(names(hull().layers)).toEqual(['Rust', 'Paint', ['Wear', 'Bare']])
    for (const [input, why] of [[{ do: 'move', at: [1] }, 'move goes to a place'], [{ do: 'move', at: [1], into: 'Paint' }, 'Paint is no group'], [{ do: 'drop', at: ['7.1'] }, 'there is no layer 7.1'], [{ do: 'drop' }, 'at says which layers'], [{ do: 'rename', at: [1, 2], name: 'x' }, 'one layer at a time'], [{ do: 'move', at: ['Wear'], into: 'Wear' }, 'cannot go into itself']]) await expect(call('layers', { material: 'Hull', ...input }), JSON.stringify(input)).rejects.toThrow(why)
  })

  it('is about what the user has before them when nothing else is said', async () => {
    const { call, picks, hull } = desk()
    await picks({ object: 'Crate', look: 'Hull', layer: '2.1', name: 'Bare', mask: true }, { map: 'roughness' })
    expect(await call('layers', {})).toContain('The user has the mask of layer 2.1 picked.')
    await call('layers', { do: 'hide' })
    expect(hull().layers[1].layers[0].hidden).toBe(true)
    const said = await call('selection')
    expect(said).toContain('they see one map alone: roughness')
    expect(said).toContain('They are painting on Crate, in the Texture workspace, and have the mask of layer 2.1 (Bare) of the material Hull picked: layers, mask, texture and shelf take material "Hull", layer "2.1"')
    await picks({ object: 'Crate', look: 'Hull' })
    expect(await call('selection')).toContain('They are painting on Crate, in the Texture workspace, and have the whole material Hull picked: layers, mask, texture and shelf take material "Hull".')
  })
})

describe('texture and paint', () => {
  it('reach into groups by paths and names, and turn parameters', async () => {
    const { call, hull } = desk()
    await call('texture', { material: 'Hull', change: [{ at: '2.1', set: { color: '#aaaaaa' } }, { at: 'Rust', set: { name: 'Old rust' } }], add: ['scratches'], at: '2.2' })
    expect(names(hull().layers)).toEqual(['Paint', ['Wear', 'Bare', 'scratches', 'Old rust']])
    expect(hull().layers[1].layers[0].color).toBe('#aaaaaa')
    await call('texture', { material: 'Hull', turn: { wear: 0.4 } })
    expect(hull().layers[1].layers[0].opacity).toBe(0.4)
    await expect(call('texture', { material: 'Hull', turn: { Age: 1 } })).rejects.toThrow('there is no parameter Age: there are Wear')
    await call('texture', { material: 'Hull', set: { parameters: { Colour: { sets: 'Paint/color' } } } })
    await call('texture', { material: 'Hull', turn: { Colour: 'red' }, drop: ['Wear'] })
    expect(hull().layers).toEqual([{ kind: 'fill', name: 'Paint', color: '#d23f31' }])
  })

  it('keeps masks that were painted for a body when its paint is changed', async () => {
    const { call, crate } = desk()
    await call('brush', { object: 'Crate', material: 'Hull', layer: 'Rust', strokes: [[[1, 0.3, 0.3]]], radius: 0.1 })
    await call('paint', { object: 'Crate', add: [{ kind: 'text', text: 'A', at: [1, 0.3, 0.3], size: 0.2 }] })
    await call('paint', { object: 'Crate', layers: [] })
    expect(crate().paint.masks[0]).toMatchObject({ layer: 'Rust' })
  })
})

describe('mask', () => {
  it('gives a layer a rule, one of the shelf, several of them, and none', async () => {
    const { call, hull } = desk()
    const mask = () => hull().layers[0].mask
    const said = await call('mask', { material: 'Hull', layer: 'Paint', mask: { by: 'facing', ragged: 0 } })
    expect(said).toMatch(/Layer 1 \(Paint\) of the material Hull has 1 mask:\n {2}1\. facing: .*\nIt is on 1\d % of Crate\./)
    await call('mask', { material: 'Hull', layer: 1, mask: { by: 'formula', formula: 'x > 0' }, how: 'plus' })
    expect(mask().map(({ by, how }) => [by, how])).toEqual([['facing', undefined], ['formula', 'plus']])
    await call('mask', { material: 'Hull', layer: 1, change: [{ at: 1, set: { invert: true } }], drop: [2] })
    expect(mask()).toEqual([{ by: 'facing', ragged: 0, invert: true }])
    const smart = await call('mask', { material: 'Hull', layer: 1, mask: 'worn edges', turn: { Amount: 1 } })
    expect(smart).toContain('1. group "worn edges", turns Amount 1, Ragged 0.7')
    expect(mask()[0]).toMatchObject({ by: 'group', from: 'worn edges', masks: [{ by: 'edges', from: 0.05 }] })
    await call('mask', { material: 'Hull', layer: 1, mask: null })
    expect(mask()).toBeUndefined()
    // Asked for nothing it only tells.
    expect(await call('mask', { material: 'Hull', layer: 'Bare' })).toContain('Layer 2.1 (Bare) of the material Hull has 1 mask')
    for (const [input, why] of [[{ layer: 1, mask: 'moonlight' }, 'The shelf has no mask called moonlight'], [{ layer: 1, mask: { by: 'mark', name: 'none' } }, /none/], [{ layer: 'Bare', turn: { Amount: 1 } }, 'no mask of Bare has a parameter Amount'], [{ layer: 'Bare', drop: [3] }, 'the layer Bare has 1 mask, 1 being the first, and no 3'], [{ mask: 'worn edges' }, 'say which layer'], [{ layer: 1, mask: { by: 'formula', formula: 'evil()' } }, 'there is no function evil'], [{ layer: 1, mask: { by: 'noise', from: 0.999, to: 1 } }, 'would show nowhere']]) await expect(call('mask', { material: 'Hull', ...input }), JSON.stringify(input)).rejects.toThrow(why)
  })

  it('takes places in the scene for the paint of one body', async () => {
    const { call, crate } = desk()
    await call('paint', { object: 'Crate', add: [{ kind: 'fill', name: 'Spot', color: '#ff0000' }] })
    await call('mask', { object: 'Crate', layer: 'Spot', mask: { by: 'near', at: [1, 0.3, 0.3], radius: 0.1 } })
    expect(crate().paint.layers[0].mask[0]).toMatchObject({ by: 'near', at: [0, 0, 0.3] })
  })
})

describe('brush', () => {
  it('paints, goes on in the layer that it says, rubs out, and says what came of it', async () => {
    const { call, crate } = desk()
    const said = await call('brush', { object: 'Crate', strokes: [[[0.9, 0.3, 0.3], [1.1, 0.3, 0.3]]], radius: 0.05, color: '#ff0000', height: 0.002, tip: 'stitches', name: 'Seam' })
    expect(said).toMatch(/^1 stroke on layer 1 \(Seam\) of the paint on Crate, which is on 0\.\d+ % of Crate now\. To go on in it, say "layer":"1"\./)
    expect(crate().paint.layers[0]).toMatchObject({ kind: 'strokes', name: 'Seam', color: '#ff0000', height: 0.002, strokes: [{ points: [[-0.1, 0, 0.3], [0.1, 0, 0.3]], radius: 0.05, tip: { form: 'flat', follow: true, from: 'stitches' } }] })
    await call('brush', { object: 'Crate', layer: 1, strokes: [{ points: [[1, 0.4, 0.3]], radius: 0.1, soft: 0 }], strength: 0.8 })
    await call('brush', { object: 'Crate', layer: 'Seam', does: 'erase', strokes: [[[1, 0.4, 0.3]]], radius: 0.03 })
    expect(crate().paint.layers[0].strokes.map((one) => [one.strength, one.erase])).toEqual([[undefined, undefined], [0.8, undefined], [undefined, true]])
    await expect(call('brush', { object: 'Crate', layer: 1, does: 'erase', strokes: [[[1, 0.6, 0]]], radius: 0.03 })).rejects.toThrow('there is nothing of layer 1 to rub out there')
    await expect(call('brush', { object: 'Crate', strokes: [[[1, 0.9, 0.3]]] })).rejects.toThrow(/its place lies 0\.3 m from the body/)
    await expect(call('brush', { object: 'Crate', does: 'erase', strokes: [[[1, 0.3, 0.3]]] })).rejects.toThrow('erase rubs out on a layer that is there')
    await expect(call('brush', { object: 'Crate', tip: 'feather', strokes: [[[1, 0.3, 0.3]]] })).rejects.toThrow('The shelf has no tip called feather')
  })

  it('clones, smudges and blurs in layers of their own', async () => {
    const { call, crate } = desk()
    await call('paint', { object: 'Crate', add: [{ kind: 'checker', scale: 0.1 }] })
    await call('brush', { object: 'Crate', does: 'clone', from: [1.1, 0.3, 0.3], strokes: [[[0.9, 0.3, 0.3]]] })
    await call('brush', { object: 'Crate', does: 'smudge', length: 0.1, strokes: [[[0.9, 0.3, 0.3], [1, 0.3, 0.3]]] })
    await call('brush', { object: 'Crate', does: 'blur', width: 0.02, only: ['color'], strokes: [[[1, 0.6, 0]]] })
    expect(crate().paint.layers.slice(1).map(({ strokes, ...one }) => one)).toEqual([{ kind: 'clone', from: [0.1, 0, 0.3] }, { kind: 'smudge', length: 0.1 }, { kind: 'blur', width: 0.02, only: ['color'] }])
    await expect(call('brush', { object: 'Crate', does: 'clone', strokes: [[[0.9, 0.3, 0.3]]] })).rejects.toThrow('from')
    await expect(call('brush', { object: 'Crate', does: 'clone', layer: 4, from: [1, 0.3, 0.3], strokes: [[[0.9, 0.3, 0.3]]] })).rejects.toThrow('is of the kind blur')
    await expect(call('brush', { object: 'Crate', layer: 1, strokes: [[[0.9, 0.3, 0.3]]] })).rejects.toThrow('is no layer of strokes')
  })

  it('paints where a layer is: of the paint of a body, and of its material for this body alone', async () => {
    const { call, crate, hull } = desk()
    const said = await call('brush', { object: 'Crate', material: 'hull', layer: '2.2', does: 'paint', strokes: [[[1, 0.3, 0.3]]], radius: 0.15 })
    expect(said).toContain('on the mask of layer 2.2 (Rust) of the material Hull')
    expect(crate().paint.masks).toMatchObject([{ layer: 'Rust', strokes: [{ points: [[0, 0, 0.3]], radius: 0.15 }] }])
    expect(hull().layers).toHaveLength(2)
    await call('paint', { object: 'Crate', add: [{ kind: 'fill', color: '#00ff00' }] })
    await call('brush', { object: 'Crate', layer: 1, mask: true, strokes: [[[1, 0.6, 0]]], radius: 0.1 })
    expect(crate().paint.layers[0].mask[0]).toMatchObject({ by: 'strokes', strokes: [{ points: [[0, 0.3, 0]] }] })
    await expect(call('brush', { object: 'Crate', layer: 1, mask: true, does: 'blur', strokes: [[[1, 0.6, 0]]] })).rejects.toThrow('a mask is only there or not')
  })
})

describe('shelf', () => {
  const PARAMETERS = { Wear: { about: 'how far the paint is gone', sets: { at: 'Bare/mask/1/from', low: 0.8, high: 0.1 } }, Paint: { sets: 'Paint/color' } }

  it('keeps a material with parameters, which any model can use by its name', async () => {
    const { call, paths, read, scene } = desk({ files: { 'models/other/scene.json': JSON.stringify({ forge_model: 1, objects: [{ name: 'Can', shape: 'cylinder' }, { name: 'Lid', shape: 'box' }] }) } })
    const said = await call('shelf', { do: 'save', kind: 'material', name: 'Blue hull', material: 'Hull', parameters: PARAMETERS, about: 'chipped blue', tags: ['ship'] })
    expect(said).toContain('Blue hull is on the shelf, of this project: material "Blue hull" gives it to any object, in any model.')
    expect(said).toContain('turns Wear 0.714, Paint #336699')
    // What it was made from is that one now, and can be turned as well.
    expect(said).toContain('The material Hull of the model is that one from now on, with its parameters.')
    expect(scene().materials.Hull).toMatchObject({ from: 'Blue hull', parameters: PARAMETERS })
    expect(await paths()).toContain('models/shelf/materials/blue-hull.json')
    expect(await read('models/shelf/materials/blue-hull.json')).toMatchObject({ forge_shelf: 1, name: 'Blue hull', about: 'chipped blue', tags: ['ship'], material: { parameters: PARAMETERS } })
    expect(await call('shelf', { find: 'ship' })).toContain('- Blue hull (of this project): chipped blue; turns Wear 0.714')
    // In another model: by put with other values, and wherever a material is named.
    await call('shelf', { do: 'put', model: 'other', name: 'blue hull', objects: ['Can'], turn: { Wear: 1, Paint: '#ff0000' } })
    await call('change', { model: 'other', changes: [{ name: 'Lid', set: { material: 'Blue hull' } }] }).catch(() => call('material', { model: 'other', name: 'blue hull', objects: ['Lid'] }))
    const other = await read('models/other/scene.json')
    expect(other.materials['Blue hull']).toMatchObject({ from: 'Blue hull', layers: [{ color: '#ff0000' }, { layers: [{ mask: [{ from: 0.1 }] }, {}] }] })
    expect(other.objects[1].material).toBe('Blue hull')
    await call('create', { model: undefined, name: 'third', objects: [{ name: 'A', shape: 'box', material: 'Blue hull' }] })
    expect((await read('models/third/scene.json')).materials['Blue hull'].from).toBe('Blue hull')
    await call('texture', { material: 'Mine', add: [{ from: 'Blue hull', turn: { Paint: '#00ff00' }, mask: { by: 'facing' } }], objects: ['Post'] })
    expect(scene().materials.Mine.layers[0]).toMatchObject({ kind: 'group', from: 'Blue hull', mask: [{ by: 'facing' }], parameters: { Wear: {}, Paint: { sets: 'Paint/color' } }, layers: [{ name: 'Base' }, { name: 'Paint', color: '#00ff00' }, { name: 'Wear' }] })
  })

  it('has the ready materials without layers as well, as the page does', async () => {
    const { call, scene, hull } = desk()
    expect(await call('shelf', { find: 'gold' })).toBe('Plain materials, of one look all over, with nothing to turn:\n  gold')
    expect(await call('shelf', { do: 'put', name: 'Gold', objects: ['Post'] })).toContain('Material gold: color #f6cd7c')
    expect(scene().objects[2].material).toBe('gold')
    await call('shelf', { do: 'put', name: 'gold', material: 'Hull' })
    expect(hull().layers[2]).toMatchObject({ kind: 'group', from: 'gold', layers: [{ name: 'Base', metalness: 1 }] })
    await expect(call('shelf', { do: 'look', name: 'unobtainium' })).rejects.toThrow(/It has: worn painted steel, .* oak wood, .* and \d+ more$/)
    // A mask that no body shows is given, and said to be seen nowhere.
    await call('texture', { material: 'Idle', layers: ['wood'] })
    expect(await call('mask', { material: 'Idle', layer: 1, mask: 'edges' })).toContain('Nothing is made of it yet, so there is nothing to see it on.')
  })

  it('turns the parameters of what a model has, and lets it go', async () => {
    const { call, hull, crate } = desk()
    expect(await call('shelf', { do: 'turn', material: 'Hull', turn: { Wear: 0.25 } })).toContain('Its parameters: Wear 0.25.')
    expect(hull().layers[1].layers[0].opacity).toBe(0.25)
    expect(await call('shelf', { do: 'turn', material: 'Hull', turn: { Wear: 0.25 } })).toContain('Nothing changed')
    await call('shelf', { do: 'put', name: 'rusty iron', object: 'Crate' })
    expect(crate().paint.layers[0]).toMatchObject({ kind: 'group', from: 'rusty iron' })
    await call('shelf', { do: 'free', object: 'Crate', layer: 1 })
    expect(crate().paint.layers[0].from).toBeUndefined()
    await call('shelf', { do: 'free', material: 'Hull' })
    expect(hull().parameters).toBeUndefined()
    await expect(call('shelf', { do: 'turn', material: 'Hull', layer: 'Paint', turn: { Wear: 1 } })).rejects.toThrow('has no parameters')
  })

  it('keeps masks, stencils and tips, also for all projects, and undo takes each back', async () => {
    const { call, paths, bridge } = desk()
    const mine = async () => (await bridge.store.keys({ scope: 'global', prefix: 'shelf/' })).keys
    expect(await call('shelf', { do: 'save', kind: 'mask', name: 'Edge wear', material: 'Hull', layer: 'Bare', place: 'mine' })).toContain('It turns nothing yet')
    expect(await mine()).toEqual(['shelf/masks/edge-wear.json'])
    await call('shelf', { do: 'save', kind: 'mask', name: 'Rain', thing: [{ by: 'formula', formula: 'wave(x * 20 + noise(x, y, z)) > a' }], parameters: { Dense: { sets: { at: 'mask/1/a', low: 0.95, high: 0.2 } } } })
    await call('shelf', { do: 'save', kind: 'tip', name: 'Mud', thing: { form: 'spatter', scatter: 1 } })
    await call('shelf', { do: 'save', kind: 'stencil', name: 'Grille', thing: { kind: 'formula', formula: 'fract(x * 20) < 0.5' } })
    expect((await paths()).filter((path) => path.includes('/shelf/')).sort()).toEqual(['models/shelf/masks/rain.json', 'models/shelf/stencils/grille.json', 'models/shelf/tips/mud.json'])
    await call('brush', { object: 'Crate', tip: 'Mud', stencil: 'Grille', strokes: [[[1, 0.3, 0.3]]], radius: 0.2 })
    await call('mask', { material: 'Hull', layer: 'Rust', mask: 'rain', turn: { Dense: 1 } })
    await call('undo', { model: undefined, steps: 2 })
    expect(await call('undo', { model: undefined })).toBe('Undone: "Keep Grille".')
    expect(await call('undo', { model: undefined, steps: 4 })).toContain('Keep Edge wear')
    expect(await mine()).toEqual([])
    expect((await paths()).filter((path) => path.includes('/shelf/'))).toEqual([])
  })

  it('refuses what cannot be used, and leaves the ready ones as they are', async () => {
    const { call } = desk()
    const save = (more) => call('shelf', { do: 'save', kind: 'material', name: 'X', material: 'Hull', ...more })
    await expect(save({ parameters: { Age: { sets: 'Dirt/opacity' } } })).rejects.toThrow('the parameter Age: there is no layer Dirt')
    await expect(save({ parameters: { Age: { sets: { at: 'Paint/color', low: 0, high: 1 } } } })).rejects.toThrow('is no number')
    await save()
    await expect(save()).rejects.toThrow('X is on the shelf already: say replace')
    expect(await save({ replace: true, about: 'better' })).toContain('better')
    await expect(call('shelf', { do: 'remove', name: 'rusty iron' })).rejects.toThrow('one of the ready ones')
    await expect(call('shelf', { do: 'put', name: 'worn edges', objects: ['Crate'] })).rejects.toThrow('a mask goes on a layer: the tool mask')
    await expect(call('shelf', { do: 'save', kind: 'mask', name: '../../evil', thing: { by: 'edges' } })).resolves.toContain('../../evil')
    const { paths } = desk()
    expect(await paths()).toEqual(['models/box/scene.json'])
    await call('shelf', { do: 'rename', name: 'X', kind: 'material', to: 'Y', tags: ['blue'] })
    expect(await call('shelf', { do: 'list', kind: 'material', find: 'blue' })).toContain('- Y (of this project): better')
  })
})

describe('what the other tools say of textures', () => {
  it('probe tells how it looks at a place, and which layers lie there', async () => {
    const { call } = desk({ objects: [{ ...OBJECTS[0], paint: { size: 256, layers: [{ kind: 'strokes', name: 'Red', color: '#ff0000', roughness: 0.3, strokes: [{ points: [[0, 0, 0.3]], radius: 0.1, soft: 0 }] }] } }] })
    const said = await call('probe', { asks: [{ at: [1, 0.3, 0.3] }] })
    expect(said).toMatch(/its texture there: colour #ff0000, roughness 0\.3, metalness 0/)
    expect(said).toMatch(/what lies there, from the lowest up: of the material Hull: 1 Paint 100 %; of its paint: 1 Red 100 %/)
    const beside = await call('probe', { asks: [{ at: [1.2, 0.3, 0.3] }] })
    expect(beside).toContain('colour #336699')
    expect(beside).not.toContain('Red')
  })

  it('probe tells what a posed body wears at a place by where that place is at rest', async () => {
    const red = { kind: 'strokes', name: 'Red', color: '#ff0000', roughness: 0.3, strokes: [{ points: [[0, 0.1, 0.3]], radius: 0.1, soft: 0 }] }
    const crate = { ...OBJECTS[0], position: [0, 0.3, 0], paint: { size: 256, layers: [red] }, skin: { bones: ['Lift'] } }
    const { call } = desk({ objects: [{ name: 'Lift', bone: [0, 0.4, 0] }, crate], clips: { up: { length: 2, tracks: { Lift: { position: [[0, [0, 0, 0]], [1, [0, 0.2, 0]]] } } } } })
    const at = async (y) => call('probe', { clip: 'up', time: 1, asks: [{ at: [0, y, 0.3] }] })
    // The paint went up with the box by 0.2: where it was at rest there is none now.
    const painted = await at(0.6)
    expect(painted).toContain('it is bent now')
    expect(painted).toContain('its texture there: colour #ff0000')
    expect(painted).toContain('of its paint: 1 Red 100 %')
    const bare = await at(0.4)
    expect(bare).toContain('its texture there: colour #336699')
    expect(bare).not.toContain('Red')
  })

  it('show brings a layer, its mask and a map before the user', async () => {
    const shown = vi.fn(async () => true)
    const { call } = desk({ shown })
    await call('show', { material: 'hull', layer: 'Rust', mask: true, map: 'roughness' })
    expect(shown.mock.calls[0][1]).toMatchObject({ path: 'models/box', names: ['Crate'], show: false, texture: { object: 'Crate', look: 'Hull', layer: '2.2', mask: true }, map: 'roughness' })
    await expect(call('show', { layer: 1 })).rejects.toThrow('say on which body')
    await call('show', { objects: ['Ball'] })
    expect(shown.mock.calls[1][1].texture).toBeUndefined()
  })

  it('export and bake write textures for a program beside the model, as one step, and leave the model as it is', async () => {
    const { call, paths, texts } = desk()
    const before = JSON.stringify(texts?.()['models/box/scene.json'])
    const said = await call('export', { for: 'unreal', size: 256, objects: ['Crate'] })
    expect(said).toContain('For Unreal, in models/box/textures/unreal/, and box itself stays as it is:')
    expect(said).toMatch(/- T_Crate_ORM\.png, 256 by 256, \d+ KB, of Crate: Ambient Occlusion in red, Roughness in green, Metallic in blue; sRGB off/)
    expect(await paths()).toEqual(expect.arrayContaining(['models/box/textures/unreal/T_Crate_BaseColor.png', 'models/box/textures/unreal/box-crate.glb']))
    expect(await call('models', {})).not.toContain('textures/unreal')
    await call('bake', { object: 'Ball', for: 'godot', size: 256 })
    expect(await paths()).toContain('models/box/textures/godot/ball_orm.png')
    expect(JSON.stringify(texts?.()['models/box/scene.json'])).toBe(before)
    await call('undo', { model: undefined, steps: 2 })
    expect((await paths()).filter((path) => path.includes('textures'))).toEqual([])
    await expect(call('export', { for: 'unity', as: 'stl' })).rejects.toThrow('leave out as and file')
    await expect(call('export', { size: 512 })).rejects.toThrow('say for which program, by for')
    await expect(call('bake', { object: 'Ball', for: 'unity', what: 'form' })).rejects.toThrow('leaves the model alone')
  })
})
