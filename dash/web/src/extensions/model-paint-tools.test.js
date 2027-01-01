// The tools that give a model textures and paint and write them down as files, as an AI calls them: what they answer, what
// is in the scene and beside it afterwards, as one step each, and what they refuse.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { pngOf, readPicture } from '../../../extensions/model/paint/png.js'
import { project, serve, worker } from './model-kit.js'

const PICTURE = await pngOf(Uint8Array.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : 200)), 4)
const model = (objects, more = {}) => JSON.stringify({ forge_model: 1, objects, ...more })
const CRATE = [
  { name: 'Crate', shape: 'box', size: [0.6, 0.6, 0.6], position: [1, 0.3, 0], rotation: [0, 90, 0] },
  { name: 'Ball', shape: 'sphere', radius: 0.3, position: [3, 0.3, 0] },
  { name: 'Things', position: [0, 0, 2], children: [{ name: 'Peg', shape: 'cylinder', radius: 0.05, height: 0.4 }] },
]

function desk(objects = CRATE, more = {}) {
  const lab = project({ 'models/box/scene.json': model(objects, more), 'art/label.png': PICTURE })
  serve(lab)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: null, shown: null })
  const call = (name, input) => tools[name]({ look: false, ...(name === 'models' ? {} : { model: 'box' }), ...input }, { ...lab.bridge, by: 'Claude Code' })
  const scene = () => lab.scene('box')
  const steps = async () => (await lab.bridge.store.get({ key: 'steps', scope: 'project' })).value.list
  const has = async (path) => (await lab.bridge.files.list({ folder: 'models', deep: true })).entries.some((one) => `models/${one.path}` === path)
  return { ...lab, call, scene, steps, has }
}
afterEach(() => vi.unstubAllGlobals())

describe('texture', () => {
  it('begins from a ready material, puts it on objects, and tells each layer with how much of the body it is on', async () => {
    const { call, scene, steps } = desk()
    const said = await call('texture', { material: 'worn painted metal', set: { size: 256 }, objects: ['Crate'] })
    expect(said).toContain('Material worn painted metal: color #a7a9ab, metalness 1')
    expect(said).toMatch(/ {2}5\. "Paint", fill: .*on \d+ %/)
    expect(scene().objects[0].material).toBe('worn painted metal')
    expect(scene().materials['worn painted metal']).toMatchObject({ size: 256, metalness: 1 })
    expect((await steps()).map((one) => one.title)).toEqual(['Texture worn painted metal on Crate'])
  })

  it('begins from a ready one with base and nothing else, and says what its parameters are', async () => {
    const { call, scene } = desk()
    // Its layers have one mask each, which the ready ones write without a list.
    expect(await call('texture', { material: 'Steel', base: 'scratched metal', objects: ['Peg'] })).toMatch(/5\. fill: .*on \d+ %/)
    expect(scene().materials.Steel.layers[4].mask).toEqual([{ by: 'edges' }])
    const said = await call('texture', { material: 'Old', base: 'verdigris brass', turn: { Green: 0.3 }, objects: ['Peg'] })
    expect(said).toContain('turns Green 0.3, Green colour #86b8a2, Tarnish 0.6, Polish 0.75; on Peg')
    expect(said).not.toContain('broken')
  })

  it('adds, changes and drops layers by their numbers, which are those from before', async () => {
    const { call, scene } = desk()
    const kinds = () => scene().materials.Mine.layers.map((one) => one.kind)
    await call('texture', { material: 'Mine', layers: ['wood', { kind: 'speckle' }, 'rust'], set: { size: 256 }, objects: ['Crate'] })
    expect(kinds()).toEqual(['wood', 'speckle', 'rust'])
    await call('texture', { material: 'mine', change: [{ at: 1, set: { color: '#aa7744', knots: 0.4 } }], drop: [2], add: [{ kind: 'scratches' }], at: 1 })
    expect(kinds()).toEqual(['scratches', 'wood', 'rust'])
    expect(scene().materials.Mine.layers[1]).toEqual({ kind: 'wood', knots: 0.4, color: '#aa7744' })
    await call('texture', { material: 'Mine', change: [{ at: 2, set: { knots: null } }], set: { scale: 0.5 } })
    expect(scene().materials.Mine.layers[1]).toEqual({ kind: 'wood', color: '#aa7744' })
    await expect(call('texture', { material: 'Mine', drop: [7] })).rejects.toThrow('Mine: there is no layer 7: there are 1 Scratches, 2 Wood, 3 Rust, 1 being the lowest')
    await call('texture', { material: 'Mine', layers: [] })
    expect(scene().materials.Mine.layers).toBeUndefined()
  })

  it('puts a whole material over another where a mask says', async () => {
    const { call, scene } = desk()
    await call('texture', { material: 'Mine', add: ['wood', { from: 'rusty iron', opacity: 0.5, mask: { by: 'facing' } }], set: { size: 256 }, objects: ['Crate'] })
    const { layers } = scene().materials.Mine
    expect(layers.map((one) => one.kind)).toEqual(['wood', 'group'])
    expect(layers[1]).toMatchObject({ name: 'rusty iron', from: 'rusty iron', opacity: 0.5, mask: [{ by: 'facing' }] })
    expect(layers[1].layers.map((one) => one.kind)).toEqual(['fill', 'noise', 'noise', 'noise', 'speckle'])
    expect(layers[1].layers[0]).toMatchObject({ name: 'Base', metalness: 1 })
    await expect(call('texture', { material: 'Mine', add: ['nonsense'] })).rejects.toThrow(/nonsense is no kind of layer and no material\. The shelf has no material called nonsense.*Kinds of layers: fill, noise/)
  })

  it('puts a ready material without layers over another, tells what no layer can say of one, and finds the one to begin from by any capitals', async () => {
    const { call, scene } = desk()
    const said = await call('texture', { material: 'Mine', add: ['wood', { from: 'gold', mask: 'facing' }, { from: 'Glass', opacity: 0.5 }], set: { size: 256 }, objects: ['Crate'] })
    expect(scene().materials.Mine.layers.slice(1)).toMatchObject([{ name: 'gold', mask: [{ by: 'facing' }], layers: [{ color: '#f6cd7c', metalness: 1 }] }, { name: 'glass' }])
    expect(said).toContain('Not in the group glass, as it is of a whole material: transmission, thickness.')
    await call('texture', { material: 'Other', base: 'mine' })
    expect(scene().materials.Other.layers).toEqual(scene().materials.Mine.layers)
    await expect(call('texture', { material: 'Other', base: 'steel case' })).rejects.toThrow('there is no material called steel case to begin from: do you mean steel?')
    await expect(call('texture', { material: 'Mine', add: ['group'] })).rejects.toThrow('a group has layers')
  })

  it('takes a mask of the shelf by its name wherever a layer has one, and tells it so', async () => {
    const { call, scene } = desk()
    const add = [{ kind: 'group', name: 'Dirt', layers: [{ kind: 'fill', mask: { from: 'rain streaks', turn: { Amount: 0.9 } } }] }]
    expect(await call('texture', { material: 'Mine', add, set: { size: 256 }, objects: ['Crate'] })).toMatch(/1\.1\. fill: mask:\[\{from:rain streaks,turn:\{Amount:0\.9,From the top:0\.6,Size:0\.306\}\}\]; on \d+ %/)
    expect(scene().materials.Mine.layers[0].layers[0].mask).toMatchObject([{ by: 'group', from: 'rain streaks', masks: [{ by: 'formula', a: 0.9 }] }])
    await call('texture', { material: 'Mine', change: [{ at: 'Dirt', set: { mask: 'worn by hands' } }] })
    expect(scene().materials.Mine.layers[0].mask).toMatchObject([{ from: 'worn by hands' }])
    expect(await call('paint', { object: 'Crate', size: 256, add: [{ kind: 'fill', mask: 'water line' }] })).toContain('{from:water line,turn:{Level:0.474,Stain:0.4}}')
    await expect(call('texture', { material: 'Mine', add: [{ kind: 'fill', mask: 'worn edgse' }] })).rejects.toThrow('no mask called worn edgse. Near to that: worn edges')
    // A ball has no edges: what turns that mask is said, and not numbers that whoever took it never saw.
    await expect(call('texture', { material: 'Round', layers: ['wood', { kind: 'fill', mask: 'worn edges' }], set: { size: 256 }, objects: ['Ball'] })).rejects.toThrow('its mask by edges finds none that is sharp enough: turn may take more: Amount, Ragged of worn edges')
  })

  it('refuses a layer that would show nowhere, says why, and leaves all as it was', async () => {
    const { call, scene } = desk()
    const before = JSON.stringify(scene())
    await expect(call('texture', { material: 'Mine', layers: ['wood', { kind: 'fill', mask: { by: 'edges' } }], set: { size: 256 }, objects: ['Ball'] })).rejects.toThrow(/layer 2 \(fill\) would show nowhere on Ball: its mask by edges finds none that is sharp enough/)
    await expect(call('texture', { material: 'Mine', layers: [{ kind: 'fill', mask: { by: 'edges' } }], set: { tile: 1, size: 256 }, objects: ['Ball'] })).rejects.toThrow(/a mask by edges is about the form of a body/)
    await expect(call('texture', { material: 'Mine', layers: [{ kind: 'picture', file: 'art/none.png' }], objects: ['Ball'] })).rejects.toThrow('art/none.png is not there')
    expect(JSON.stringify(scene())).toBe(before)
  })

  it('tells of a layer that shows nowhere once it was changed along with others that do', async () => {
    const { call } = desk()
    await call('texture', { material: 'Mine', layers: ['wood', { kind: 'fill', color: '#ff0000' }], set: { size: 256 }, objects: ['Ball'] })
    await expect(call('texture', { material: 'Mine', change: [{ at: 2, set: { mask: { by: 'edges' } } }] })).rejects.toThrow('layer 2 (fill) would show nowhere on Ball')
    expect(await call('texture', { material: 'Mine', change: [{ at: 1, set: { opacity: 0.5 } }, { at: 2, set: { mask: { by: 'edges' } } }] })).toContain('Layer 2 (fill) shows nowhere on Ball: its mask by edges finds none')
  })

  it('says of patterns that are too large or too fine for the body', async () => {
    const { call } = desk()
    expect(await call('texture', { material: 'cobblestones', set: { size: 256 }, objects: ['Peg'] })).not.toContain('larger than')
    expect(await call('texture', { material: 'Mine', layers: [{ kind: 'checker', scale: 3 }, 'denim'], set: { size: 256 }, objects: ['Crate'] })).toMatch(/Layer 1 \(checker\) is 3 m from one to the next, larger than Crate.*\n?.*Layer 2 \(denim\) is 0.0012 m from one to the next, finer than the texture of Crate can show/s)
  })
})

describe('paint', () => {
  it('takes places as they are in the scene, and keeps them in the body’s own place', async () => {
    const { call, scene } = desk()
    // The crate is turned: its own right side looks to the back.
    const said = await call('paint', { object: 'Crate', size: 256, add: [{ kind: 'stroke', points: [[1, 0.3, 0.3], [1.1, 0.3, 0.3]], radius: 0.05 }, { kind: 'text', text: 'A7', at: [1.3, 0.3, 0], size: 0.2 }, { kind: 'fill', color: '#224466', select: { facing: 'up' } }] }) // prettier-ignore
    expect(said).toMatch(/3\. fill: .*; on 1[67] %/)
    const { paint } = scene().objects[0]
    const near = (p, q) => p.forEach((n, k) => expect(n).toBeCloseTo(q[k], 4))
    near(paint.layers[0].points[0], [-0.3, 0, 0])
    near(paint.layers[1].at, [0, 0, 0.3])
    expect(paint.size).toBe(256)
    await call('paint', { object: 'Crate', drop: [1, 2], change: [{ at: 3, set: { color: '#ff0000' } }] })
    expect(scene().objects[0].paint.layers).toEqual([{ kind: 'fill', color: '#ff0000', select: { facing: [0, 1, 0] } }])
    expect(await call('paint', { object: 'Crate', layers: [] })).toContain('There is no paint on Crate.')
    expect(scene().objects[0].paint).toBeUndefined()
  })

  it('says of words that are wider than the side they are on how wide they are, and where they run off', async () => {
    const { call } = desk()
    // The side of the crate that looks right is 0.6 m wide.
    const words = (more) => call('paint', { object: 'Crate', size: 256, layers: [{ kind: 'text', text: 'FRAGILE', font: 'round', at: [1.3, 0.3, 0], size: 0.2, ...more }] })
    expect(await words()).toMatch(/Layer 1, the words "FRAGILE", is 1\.2\d* m wide and 0\.2\d* m high, more than fits there: its left and right run off the side of the body/)
    expect(await words({ size: 0.08 })).not.toContain('more than fits')
    expect(await words({ size: 0.08, at: [1.3, 0.58, 0] })).toMatch(/its top runs off/)
    // Round a ball a word may go as far as it is seen from where it is pressed on.
    const round = (size) => call('paint', { object: 'Ball', size: 256, look: false, layers: [{ kind: 'text', text: 'BALL', at: [3, 0.3, 0.3], facing: 'front', size }] })
    expect(await round(0.1)).not.toContain('more than fits')
    expect(await round(0.25)).toContain('its left and right run off')
    expect(await call('paint', { object: 'Crate', size: 256, look: false, layers: [{ kind: 'label', at: [1.3, 0.3, 0], size: 0.8, rows: [{ text: 'LOT 4471' }] }] })).toMatch(/Layer 1, the label, is 0\.8 m wide and 0\.1\d* m high, more than fits there: its left and right run off/)
  })

  it('has words and labels lie on the coat of a worn material, says so, and tells of letters that no face has', async () => {
    const { call, scene } = desk()
    await call('texture', { material: 'worn painted steel', set: { size: 256 }, objects: ['Crate'] })
    const said = await call('paint', { object: 'Crate', size: 256, add: [{ kind: 'text', text: 'LOT 漢', at: [1.3, 0.3, 0], size: 0.1 }, { kind: 'label', at: [1.3, 0.15, 0], size: 0.3, rows: [{ text: 'NET 42 kg' }] }, { kind: 'stroke', points: [[1.3, 0.45, 0]], radius: 0.03 }] })
    expect(scene().objects[0].paint.layers.map(({ kind, on }) => [kind, on])).toEqual([['text', 'Paint'], ['label', 'Paint'], ['stroke', undefined]])
    expect(said).toContain('It lies on the layer Paint of the material (on), so it chips off along with that')
    expect(said).toContain('Layer 1: nothing here has the letter 漢, and a box stands in its place.')
    expect(said).toMatch(/ {2}1\. text: .*on \d/)
    expect(said).not.toContain('on nothing')
    await call('paint', { object: 'Crate', size: 256, add: [{ kind: 'text', text: '7', at: [1.3, 0.3, 0.1], size: 0.1, on: null }] })
    expect(scene().objects[0].paint.layers.at(-1).on).toBeUndefined()
    // Another name of the layer goes along, and one that is not there is told.
    await call('texture', { material: 'worn painted steel', change: [{ at: 'Paint', set: { name: 'Green' } }] })
    expect(scene().objects[0].paint.layers[0].on).toBe('Green')
    await expect(call('paint', { object: 'Crate', size: 256, change: [{ at: 1, set: { on: 'Blue' } }] })).rejects.toThrow(/would show nowhere on Crate: on names the layer Blue, and the material of Crate has none of that name: it has .*Green/)
  })

  it('refuses what lies beside the body, what finds no face, and an object without a body', async () => {
    const { call, scene } = desk()
    await expect(call('paint', { object: 'Ball', size: 256, add: [{ kind: 'stroke', points: [[3, 0.3, 0.3], [3, 2, 0.3]] }] })).rejects.toThrow(/layer 1 \(stroke\): its 2\. place lies 1\.4\d* m from the body/)
    await expect(call('paint', { object: 'Ball', size: 256, add: [{ kind: 'fill', select: { tag: 'lid' } }] })).rejects.toThrow('no face of the body is called lid')
    await expect(call('paint', { object: 'Things', add: ['rust'] })).rejects.toThrow(/Things is a group, which has no body of its own\. Name one of the bodies in it: /)
    await expect(call('paint', { object: 'Ball', add: [{ kind: 'decal', at: [3, 0.3, 0.3] }] })).rejects.toThrow(/decal: .*file/)
    expect(scene().objects[1].paint).toBeUndefined()
  })
})

describe('bake', () => {
  it('writes the texture as pictures beside the scene, has a plain material use them, and undo takes all of it back at once', async () => {
    const { call, scene, steps, has, bridge } = desk()
    await call('texture', { material: 'mossy stone', objects: ['Ball'], set: { size: 256 } })
    await call('paint', { object: 'Ball', add: [{ kind: 'text', text: '7', at: [3, 0.3, 0.3], size: 0.2 }] })
    const before = scene()
    const said = await call('bake', { object: 'Ball', size: 256, occlusion: 0.5 })
    expect(said).toContain('Ball is made of Ball baked now.')
    expect(said).toContain('3 pictures of 256 by 256: models/box/textures/ball-colour.png')
    const ball = scene().objects[1]
    expect(ball).toMatchObject({ material: 'Ball baked' })
    expect(ball.paint).toBeUndefined()
    const look = scene().materials['Ball baked']
    expect(look).toEqual({ metalness: 1, roughness: 1, map: 'models/box/textures/ball-colour.png', normalMap: 'models/box/textures/ball-bumps.png', roughnessMap: 'models/box/textures/ball-surface.png', metalnessMap: 'models/box/textures/ball-surface.png', occlusionMap: 'models/box/textures/ball-surface.png' })
    const { data } = await bridge.files.read({ folder: 'models', path: 'box/textures/ball-colour.png' })
    expect((await readPicture({ bytes: new Uint8Array(data) })).width).toBe(256)
    expect((await steps()).at(-1).title).toBe('Bake the texture of Ball')
    await call('undo', {})
    expect(scene()).toEqual(before)
    expect(await has('models/box/textures/ball-colour.png')).toBe(false)
  })

  it('gives a body places for its pictures where it has none, and takes the looks of a fine body', async () => {
    const rock = (name, detail, more) => ({ name, shape: 'icosphere', radius: 0.5, detail, position: [0, 0.5, 0], modifiers: [{ kind: 'noise', amount: 0.05, size: 0.4 }], ...more })
    const { call, scene } = desk([rock('Fine', 4, { material: 'Red' }), rock('Coarse', 1), { name: 'Far', shape: 'box', position: [9, 0, 0] }], { materials: { Red: { color: '#ff0000', roughness: 0.3 } } })
    const said = await call('bake', { object: 'Coarse', from: ['Fine'], size: 256, material: 'Rock' })
    expect(said).toContain('Coarse got places for a picture, by an unwrap')
    expect(scene().objects[1].modifiers.at(-1)).toEqual({ kind: 'unwrap' })
    // One colour is no picture; the bumps are.
    expect(scene().materials.Rock).toEqual({ color: '#ff0000', roughness: 0.3, normalMap: 'models/box/textures/coarse-bumps.png' })
    // What glows does so as brightly as before.
    await call('texture', { material: 'Lit', look: false, set: { color: '#101010', emissive: '#ff8800', emissiveIntensity: 3 }, layers: [], objects: ['Far'] })
    await call('add', { objects: [{ name: 'Again', shape: 'box', position: [9, 0, 0], material: 'Red' }] })
    await call('paint', { object: 'Again', size: 256, layers: [{ kind: 'fill', color: '#00ff00', select: { facing: 'up' } }] })
    await call('bake', { object: 'Again', from: ['Far', 'Fine'], size: 256, reach: 0.1, material: 'Both' })
    expect(scene().materials.Both).toMatchObject({ emissive: '#ff8800', emissiveIntensity: 3 })
    // With a picture of where it glows as well.
    await call('add', { look: false, objects: [{ name: 'Half', shape: 'box', size: [0.2, 0.2, 0.2], position: [0, 5, 0], material: 'Red' }, { name: 'Lamp', shape: 'box', size: [0.1, 0.1, 0.1], position: [0, 5, 0.052], material: 'Lit' }, { name: 'Case', shape: 'box', size: [0.2, 0.2, 0.2], position: [0, 5, 0] }] })
    await call('bake', { object: 'Case', from: ['Half', 'Lamp'], size: 256, material: 'Cased', look: false })
    expect(scene().materials.Cased).toMatchObject({ emissiveMap: 'models/box/textures/case-glow.png', emissiveIntensity: 3 })
    await expect(call('bake', { object: 'Coarse', from: ['Far'], size: 256 })).rejects.toThrow('Far does not lie over Coarse')
    await expect(call('bake', { object: 'Far' })).rejects.toThrow('Far looks the same everywhere, so there is nothing to put on a picture')
    await expect(call('bake', { object: 'Coarse', from: ['Coarse'] })).rejects.toThrow('cannot be baked from itself')
  })

  it('freezes a body as a file that no model of its own is made of, with all that it says besides', async () => {
    const worked = { name: 'Worked', shape: 'box', origin: 'bottom', position: [0, 1, 0], material: 'A', modifiers: [{ kind: 'tag', select: { facing: 'up' }, name: 'lid' }, { kind: 'dress', select: { facing: 'up' }, material: 'B' }], paint: { size: 256, layers: [{ kind: 'stroke', points: [[0, 0, 0.5]], radius: 0.1 }] } }
    const { call, scene, has } = desk([worked], { materials: { A: { color: '#ff0000' }, B: { color: '#00ff00' } }, clips: { spin: { length: 1, tracks: { Worked: { rotation: [[0, [0, 0, 0]], [1, [0, 360, 0], 'linear']] } } } } })
    const box = (await call('measure', { objects: ['Worked'] })).match(/x .*?z [^;\n]*/)[0]
    const said = await call('bake', { object: 'Worked', what: 'form' })
    expect(said).toContain('Worked stands for models/box/baked/worked.glb now')
    const [object] = scene().objects
    // The body stands where its origin put it, and so do the places of its paint.
    expect(object).toEqual({ name: 'Worked', shape: 'file', file: 'models/box/baked/worked.glb', modifiers: [{ kind: 'dress', select: { tag: 'made of B' }, material: 'B' }], paint: { size: 256, layers: [{ kind: 'stroke', points: [[0, 0.5, 0.5]], radius: 0.1 }] }, position: [0, 1, 0], material: 'A' })
    expect((await call('measure', { objects: ['Worked'] })).match(/x .*?z [^;\n]*/)[0]).toBe(box)
    expect(scene().clips.spin.tracks.Worked).toBeDefined()
    expect(await call('models', {})).not.toContain('worked.glb')
    expect(await call('check', {})).not.toContain('made of the material B')
    expect(await call('read', { as: 'materials' })).not.toContain('From its 3D files')
    await call('undo', {})
    expect(scene().objects[0].shape).toBe('box')
    expect(await has('models/box/baked/worked.glb')).toBe(false)
    await expect(call('bake', { object: 'Worked', what: 'form', size: 512 })).rejects.toThrow('are for what maps')
  })

  it('does not freeze a join while something else needs a part of it', async () => {
    const mug = { name: 'Mug', join: 'subtract', children: [{ name: 'Outside', shape: 'cylinder' }, { name: 'Inside', shape: 'cylinder', radius: 0.3 }] }
    const { call } = desk([mug, { name: 'Eye', camera: true, position: [2, 1, 2], look: 'Inside' }])
    await expect(call('bake', { object: 'Mug', what: 'form' })).rejects.toThrow('Eye needs Outside, Inside, which are gone once Mug is one file')
  })
})
