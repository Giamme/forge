// What an AI does with a project's models, through Model's tools: what each answers, what it leaves in the files as one
// step in the AI's name, and what it refuses. How a model looks to it is for the pass in a browser.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { CRAFT, skillOf, toolsOf } from '../../../extensions/model/ai/tools.js'
import { TOPICS } from '../../../extensions/model/ai/words.js'
import { check } from '../../../extensions/model/doc/check.js'
import { write } from '../../../extensions/model/doc/format.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { starterOf } from '../../../extensions/model/starter/list.js'
import { built, project, serve, slow, worker } from './model-kit.js'
import { pngOf } from './model-picture-kit.js'

const HERE = join(import.meta.dirname, '../../../extensions/model')
const manifest = JSON.parse(readFileSync(join(HERE, 'forge-extension.json'), 'utf8'))
const model = (objects, more = {}) => `${JSON.stringify({ forge_model: 1, objects, ...more }, null, 2)}\n`
const LAMP = [
  { name: 'Foot', shape: 'cylinder', radius: 0.08, height: 0.02, origin: 'bottom', material: 'Red' },
  { name: 'Arm', position: [0, 0.02, 0], children: [
    { name: 'Rod', shape: 'capsule', radius: 0.006, height: 0.2, origin: 'bottom', material: 'steel' },
    { name: 'Head', position: [0, 0.2, 0], children: [{ name: 'Shade', shape: 'cylinder', radius: 0.06, top: 0.02, height: 0.06, material: 'Red' }] },
  ] },
] // prettier-ignore
const LOOKS = { Red: { color: '#b3261e', roughness: 0.4 }, steel: { color: '#c3c7cb', metalness: 1, roughness: 0.32 } }
const NOD = { nod: { length: 1, tracks: { Head: { rotation: [[0, [0, 0, 0]], [0.5, [20, 0, 0]], [1, [0, 0, 0]]] } } } } // prettier-ignore
const ONE = { 'models/desk-lamp/scene.json': model(LAMP, { title: 'The harbour’s lamp', materials: LOOKS, clips: NOD }) }

// cart is a .glb that others made: a cart that rolls, under the ground.
async function cart(objects = CART, more = { clips: { roll: { length: 1, tracks: { Axle: { rotation: [[0, [0, 0, 0], 'linear'], [1, [0, 0, -360]]] } } } } }) {
  const { scene } = readScene(model(objects, more))
  return glbOf(scene, await built(scene))
}
const CART = [
  { name: 'Bed', shape: 'box', size: [2, 0.2, 1], position: [0, -2, 0] },
  { name: 'Axle', position: [0.7, -2.2, 0], children: [{ name: 'Wheel', shape: 'cylinder', radius: 0.3, height: 0.1, rotation: [90, 0, 0] }] },
] // prettier-ignore
const outline = (objects) => objects.map((one) => (one.children ? { [one.name]: outline(one.children) } : one.name))

function desk(files = ONE, { open = false } = {}) {
  const lab = project(files)
  serve(lab)
  const shown = async (_call, data) => (lab.told.push({ topic: 'show', data }), open)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: starterOf, shown })
  // Without a picture: this page draws none. The app hands on no call with a field that the tool does not have.
  const call = async (name, input = {}, as = 'Claude Code') => {
    const { properties = {} } = manifest.tools[name].input ?? {}
    for (const field of Object.keys(input)) if (!properties[field]) throw new Error(`${name} has no field ${field}`)
    return tools[name]({ ...(properties.look ? { look: false } : {}), ...input }, { ...lab.bridge, by: as })
  }
  const has = (value) => lab.bridge.store.set({ key: 'picked', scope: 'project', value })
  const steps = async () => (await lab.bridge.store.get({ key: 'steps', scope: 'project' })).value.list
  return { ...lab, tools, call, has, steps, done: () => lab.told.filter((one) => one.topic === 'done').map((one) => one.data) }
}
afterEach(() => vi.unstubAllGlobals())

describe('the tools', () => {
  it('are those of the manifest, and the background page answers each of them', () => {
    const { tools } = desk()
    const names = Object.keys(manifest.tools).sort()
    expect(Object.keys(tools).sort()).toEqual(names)
    const [, listed] = readFileSync(join(HERE, 'background.js'), 'utf8').match(/const TOOLS = '([^']+)'/)
    expect(listed.split(' ').sort()).toEqual(names)
  })

  it('the guide has something to say of each of its topics, how it is done well among them', async () => {
    const { call } = desk()
    const { enum: topics } = manifest.tools.guide.input.properties.about
    expect(topics.toSorted()).toEqual([...Object.keys(TOPICS), ...CRAFT].toSorted())
    for (const about of topics) expect((await call('guide', { about })).length, about).toBeGreaterThan(200)
    expect(await call('guide')).toBe(await call('guide', { about: 'objects' }))
    expect(await call('guide', { about: 'build' })).toMatch(/^# Building a model\n/)
  })
})

describe('an AI finds its way', () => {
  it('to the project’s models and its other 3D files', async () => {
    const empty = desk({})
    expect(await empty.call('models')).toBe('This project has no models yet. create makes one, in models/.\nA new one can begin as lamp, robot, rocket, cup, island, crate, or empty.')
    await expect(empty.call('read')).rejects.toThrow('The project has no models yet: create makes one.')
    const { call, has } = desk({ ...ONE, 'models/desk-lamp/desk-lamp.glb': new Uint8Array(3000), 'models/odd/scene.json': '{', 'assets/chair.obj': 'v 0 0 0\n' })
    await has({ open: 'models/desk-lamp' })
    const told = await call('models')
    expect(told).toContain('2 models:')
    expect(told).toContain('- desk-lamp "The harbour’s lamp": 5 objects; clip nod; models/desk-lamp/desk-lamp.glb, 3 KB; the user has it open')
    expect(told).toMatch(/- odd: does not read, .*not JSON/)
    expect(told).toContain('1 3D file beside them, which look and read take by their path, and bring puts into a model: assets/chair.obj (8 B)')
  })

  it('to a 3D file by its path where the project takes too long to list them all', async () => {
    const lab = desk({ ...ONE, 'assets/chair.obj': 'o Seat\nv 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 3 2\n' })
    slow(lab)
    expect(await lab.call('models')).toContain('some of its 3D files may be missing here. Those are taken by their path as well.')
    expect(await lab.call('read', { model: 'assets/chair.obj' })).toContain('Seat')
    await expect(lab.call('read', { model: 'assets/table.obj' })).rejects.toThrow('assets/table.obj')
  })

  it('to one of them, by its name, its title or its path, and to what is in it', async () => {
    const { call } = desk({ ...ONE, 'models/table/scene.json': model([{ name: 'Top', shape: 'box' }]) })
    for (const said of ['desk-lamp', 'Desk lamp', 'models/desk-lamp', './models/desk-lamp/scene.json']) expect(await call('read', { model: said }), said).toMatch(/^desk-lamp "The harbour’s lamp": 5 objects; 0\.16 x 0\.25 x 0\.16 m; x -0\.08 to 0\.08, y 0 to 0\.25,/)
    const told = await call('read', { model: 'desk-lamp' })
    expect(told).toContain('- Foot: cylinder, radius 0.08, height 0.02, material Red, origin bottom; in the scene x -0.08 to 0.08, y 0 to 0.02, z -0.08 to 0.08')
    expect(told).toContain('  - Head: group, position [0,0.2,0]; in the scene x -0.06 to 0.06, y 0.19 to 0.25, z -0.06 to 0.06; turns about [0, 0.22, 0]')
    expect(told).toContain('Clip nod: 1 s, over and over; moves Head (rotation, 3 keys)')
    expect(await call('read', { model: 'desk-lamp', depth: 0 })).toContain('… 2 objects in it')
    expect(JSON.parse(`[${await call('read', { model: 'desk-lamp', objects: ['Head'], as: 'json' })}]`)).toEqual([LAMP[1].children[1]])
    expect(await call('read', { model: 'desk-lamp', as: 'materials' })).toContain('- Red: color #b3261e, roughness 0.4; on Foot, Shade')
    expect(await call('read', { model: 'desk-lamp', as: 'clips' })).toContain('{"Head":{"rotation":[[0,[0,0,0]],[0.5,[20,0,0]],[1,[0,0,0]]]}}')
    expect(JSON.parse(await call('read', { model: 'desk-lamp', as: 'file' }))).toMatchObject({ title: 'The harbour’s lamp' })
    await expect(call('read', { model: 'desk' })).rejects.toThrow('There is no model desk. There is desk-lamp.')
    await expect(call('read', { model: 'desk-lamp', objects: ['Hed'] })).rejects.toThrow('there is no object called Hed')
  })

  it('to what the user has before them, which is meant where nothing is said', async () => {
    const { call, has } = desk({ ...ONE, 'models/table/scene.json': model([{ name: 'Top', shape: 'box' }]) })
    expect(await call('selection')).toBe('The user has no model open and none marked.')
    await expect(call('read')).rejects.toThrow('Say which model: there are')
    await has({ place: 'edit', open: 'models/desk-lamp', picked: ['Head'], many: 1, look: 'Red', clip: 'nod', time: 0.5, view: { turn: 34, lift: 22 } })
    const told = await call('selection')
    expect(told).toContain('The user has a model open. desk-lamp "The harbour’s lamp"')
    expect(told).toContain('Picked in it:\n- Head: group')
    expect(told).toContain('"name": "Shade"')
    expect(told).toContain('The material Red is open: Red: color #b3261e')
    expect(told).toContain('is open at 0.5 s.')
    expect(told).toContain('They look at it from turn 34, lift 22')
    expect(await call('read')).toContain('desk-lamp "The harbour’s lamp"')
    // One that it works on itself, beside another that the user has open, has to be said.
    await call('change', { model: 'table', objects: [{ name: 'Top', bevel: 0.1 }] })
    await expect(call('change', { objects: [{ name: 'Top', bevel: 0.2 }] })).rejects.toThrow('Say which model: the user has desk-lamp open, and you worked on table last.')
    await has({ place: 'wall', marked: ['models/table'], many: 1 })
    expect(await call('selection')).toBe('No model is open. Marked among the models: table')
    expect(await call('change', { objects: [{ name: 'Top', bevel: 0.2 }] })).toContain('table')
  })

  it('and changes no model that nobody named, though it may read the only one there is', async () => {
    const { call, scene } = desk()
    expect(await call('read')).toContain('desk-lamp')
    await expect(call('world', { title: 'Another' })).rejects.toThrow('Say which model: there is desk-lamp.')
    expect(scene('desk-lamp').title).toBe('The harbour’s lamp')
  })

  it('to how large things are and how far apart', async () => {
    const { call } = desk({ 'models/two/scene.json': model([{ name: 'A', shape: 'box' }, { name: 'B', shape: 'box', position: [2, 0, 0] }, { name: 'C', shape: 'sphere', radius: 0.1 }, { name: 'D', shape: 'box', position: [2.5, 0.5, 0] }, { name: 'L', light: 'point', position: [0, 3, 0] }]) })
    const told = await call('measure', { objects: ['A', 'B', 'C', 'D', 'L'] })
    expect(told).toContain('A: 1 x 1 x 1 m, x -0.5 to 0.5, y -0.5 to 0.5, z -0.5 to 0.5, its middle at [0, 0, 0], it turns about [0, 0, 0]')
    expect(told).toMatch(/A and B are 1 m apart, between \[0\.5, .*\] and \[1\.5, .*\]; from the middle of A to that of B it is \[2, 0, 0\]/)
    expect(told).toContain('C lies inside A, 0.4 m below its surface')
    expect(told).toContain('B and D touch or run into one another')
    expect(told).toContain('A and L: 3 m from place to place')
  })

  it('and is told in words when it cannot be shown anything', async () => {
    const { call } = desk()
    expect(await call('look')).toBe('There is no picture: this window has no WebGL.')
  })
})

describe('an AI builds', () => {
  it('a new model in one go, as one step in its name', async () => {
    const { call, scene, steps, done } = desk({})
    const told = await call('create', { name: 'Desk lamp', title: 'The lamp that nods', about: 'It nods', objects: LAMP, materials: { Red: LOOKS.Red }, clips: NOD, world: { ground: 'floor', strength: 0.4 } })
    expect(told).toMatch(/^models\/desk-lamp\/scene\.json is there now\.\ndesk-lamp "The lamp that nods": 5 objects; .*; clip nod$/)
    expect(scene('desk-lamp')).toMatchObject({ forge_model: 1, title: 'The lamp that nods', about: 'It nods', world: { ground: 'floor', strength: 0.4 }, clips: NOD, materials: { Red: LOOKS.Red } })
    expect(scene('desk-lamp').objects).toEqual(LAMP)
    expect(await steps()).toMatchObject([{ title: 'New model: Desk lamp', by: 'Claude Code' }])
    expect(done()).toMatchObject([{ project: 'shop', by: 'Claude Code', title: 'New model: desk-lamp', path: 'models/desk-lamp', show: true }])
    expect(await call('create', { name: 'desk lamp' })).toContain('models/desk-lamp-2/scene.json is there now. There was a model of that name: this one is desk-lamp-2.')
  })

  it('and hears of all that is wrong at once, with nothing made', async () => {
    const { call, paths } = desk({})
    const wrong = [{ name: 'Lid', shape: 'box', sise: [1, 1, 1] }, { name: 'Row', shape: 'blob' }, { name: 'Dot', shape: 'sphere', radius: 'big' }, { name: 'Eye', camera: true, look: 'Nobody' }]
    await expect(call('create', { name: 'x', objects: wrong })).rejects.toThrow(/Lid: a box has no sise \(that is size.*; Row: there is no shape "blob".*; Dot: /)
    await expect(call('create', { name: 'x', objects: wrong.slice(3) })).rejects.toThrow('Eye looks at Nobody, and there is no object of that name')
    await expect(call('create', { name: 'x', objects: [], clips: { go: { length: 1, tracks: { Nobody: { position: [[0, [0, 0, 0]]] } } } } })).rejects.toThrow('the clip go moves Nobody, and there is no object of that name')
    await expect(call('create', { name: 'x', world: { colour: 'red' } })).rejects.toThrow(/has no colour/)
    expect(paths()).toEqual([])
  })

  it('and is not sent back for a name twice, or a material nobody described', async () => {
    const { call, scene } = desk({})
    const told = await call('create', { name: 'pair', objects: [{ name: 'Ball', shape: 'sphere', material: 'Sugar' }, { name: 'Ball', shape: 'cone', material: 'Sugar' }, { name: 'Pot', shape: 'cylinder', material: 'terracotta' }] })
    expect(told).toContain('There are two objects called Ball: this one is Ball 2 now.')
    expect(told).toContain('Nobody said what the material Sugar looks like, and it is no ready one: it is plain until you do.')
    expect(scene('pair').objects.map((one) => [one.name, one.shape, one.material])).toEqual([['Ball', 'sphere', 'Sugar'], ['Ball 2', 'cylinder', 'Sugar'], ['Pot', 'cylinder', 'clay']])
    expect(Object.keys(scene('pair').materials)).toEqual(['Sugar', 'clay'])
  })

  it('from a starter, from another model, from a 3D file, or over one that is there', async () => {
    const { call, scene, has, put } = desk({ ...ONE, 'assets/Chair.obj': 'o Seat\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n' })
    expect(await call('create', { name: 'robot', from: 'robot' })).toContain('models/robot/scene.json is there now.')
    expect(scene('robot').title).toBeUndefined() // the folder says it
    await call('create', { name: 'second', from: 'desk-lamp', objects: [{ name: 'Foot', shape: 'box' }] })
    expect(scene('second').objects.map((one) => one.name)).toEqual(['Foot', 'Arm', 'Foot 2'])
    await call('create', { name: 'chair', from: 'chair.obj' })
    expect(scene('chair').objects).toEqual([{ name: 'Seat', shape: 'file', file: 'assets/Chair.obj', part: 'Seat' }])
    const before = scene('second')
    expect(await call('create', { name: 'second', objects: [{ name: 'Only', shape: 'box', origin: 'bottom' }], replace: true })).toContain('second is written anew. undo brings back what was there.')
    expect(scene('second').objects.map((one) => one.name)).toEqual(['Only'])
    await call('undo', { model: 'second' })
    expect(scene('second')).toEqual(before)
    // One whose file is broken as well.
    put('models/second/scene.json', '{ "objects": [')
    await has({ open: 'models/second' })
    await expect(call('add', { objects: [{ shape: 'box' }] })).rejects.toThrow(/does not read: [^]* have create write it anew with replace true/)
    await call('create', { name: 'second', objects: [{ name: 'Only', shape: 'box' }], replace: true })
    expect(scene('second').objects).toEqual([{ name: 'Only', shape: 'box' }])
    await expect(call('create', { name: 'y', from: 'nothing.glb' })).rejects.toThrow('There is no file nothing.glb that Model reads.')
  })

  it('more objects into a group, or beside one, with what they bring', async () => {
    const { call, scene, steps } = desk()
    const told = await call('add', { model: 'desk-lamp', into: 'Head', objects: [{ name: 'Bulb', shape: 'sphere', radius: 0.02, material: 'Glow' }], materials: { Glow: { base: 'warm light', emissiveIntensity: 6 } } })
    expect(told).toContain('- Bulb: sphere, radius 0.02, material Glow; in the scene x -0.02 to 0.02, y 0.2 to 0.24')
    expect(scene('desk-lamp').materials.Glow).toEqual({ color: '#ffe2b0', emissive: '#ffcf85', emissiveIntensity: 6 })
    await call('add', { model: 'desk-lamp', before: 'Arm', objects: [{ name: 'Switch', shape: 'cylinder', radius: 0.005, height: 0.01, position: [0.05, 0.02, 0] }] })
    expect(scene('desk-lamp').objects.map((one) => one.name)).toEqual(['Foot', 'Switch', 'Arm'])
    await call('add', { model: 'desk-lamp', objects: [{ name: 'Light', light: 'point' }], look: false })
    await expect(call('add', { model: 'desk-lamp', into: 'Light', objects: [{ shape: 'box' }] })).rejects.toThrow('Light is a point light: nothing can lie in it')
    expect((await steps()).map((one) => one.title)).toEqual(['Add Bulb', 'Add Switch', 'Add Light'])
  })

  it('and tells what the check newly finds, not what it found before', async () => {
    const { call } = desk()
    expect(await call('add', { model: 'desk-lamp', objects: [{ name: 'Mote', shape: 'sphere', radius: 0.01, position: [1, 1, 1] }] })).toMatch(/The check says:\n- Mote touches nothing else: .* m are between Mote and Shade, which is nearest\./)
    const told = await call('add', { model: 'desk-lamp', objects: [{ name: 'Pen', shape: 'capsule', radius: 0.004, height: 0.14, rotation: [0, 0, 90], position: [0.2, 0.004, 0] }] })
    expect(told).not.toContain('The check says')
    expect(told).toContain('The check still finds 1 thing from before: "Mote touches nothing else')
  })
})

describe('an AI changes what is there', () => {
  it('fields of objects, back to nothing with null, and refuses all when one is wrong', async () => {
    const { call, scene, steps } = desk()
    const told = await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', radius: 0.1, bevel: 0.004 }, { name: 'Shade', material: null, height: 0.08 }] })
    expect(told).toContain('- Foot: cylinder, radius 0.1, height 0.02, bevel 0.004')
    expect(scene('desk-lamp').objects[1].children[1].children[0]).toEqual({ name: 'Shade', shape: 'cylinder', radius: 0.06, top: 0.02, height: 0.08 })
    const before = scene('desk-lamp')
    await expect(call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', radius: 0.2 }, { name: 'Rod', size: [1, 1, 1] }] })).rejects.toThrow('Nothing was changed. Rod: a capsule has no size')
    expect(scene('desk-lamp')).toEqual(before)
    expect(await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', radius: 0.1 }] })).toBe('Nothing changed: it was so already.')
    expect(await steps()).toHaveLength(1)
  })

  it('keeps what is not said of a form, as its strokes when only its value is, and takes one away that is null', async () => {
    const { call, scene } = desk()
    const forms = () => scene('desk-lamp').objects[0].forms
    const bend = [{ kind: 'bend', angle: 20 }]
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', forms: { smile: { modifiers: bend }, blink: { value: 0.5, modifiers: bend } } }] })
    const before = forms()
    expect(before.smile.modifiers).toHaveLength(1)
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', forms: { smile: { value: 1 } } }] })
    expect(forms()).toEqual({ ...before, smile: { ...before.smile, value: 1 } })
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', forms: { blink: null } }] })
    expect(Object.keys(forms())).toEqual(['smile'])
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', forms: null }] })
    expect(forms()).toBeUndefined()
  })

  it('and the keys of what moves go along with its place', async () => {
    const { call, scene } = desk()
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Head', rotation: [30, 0, 0] }] })
    expect(scene('desk-lamp').clips.nod.tracks.Head.rotation.map(([, value]) => value[0])).toEqual([30, 50, 30])
  })

  const TABLE = [{ name: 'Top', shape: 'box', size: [1, 0.04, 0.6], position: [0, 0.72, 0] }, { name: 'Ball', shape: 'sphere', radius: 0.05, position: [3, 3, 3] }, { name: 'Tray', position: [1, 0, 0], rotation: [0, 90, 0], children: [{ name: 'Cup', shape: 'cylinder', radius: 0.04, height: 0.1 }] }]
  const at = (told, name) => told.match(new RegExp(`- ${name}: .*in the scene x (.*) to (.*), y (.*) to (.*), z (.*) to ([^;\\n]*)`)).slice(1).map(Number)

  it('where things stand: up against one another, on the ground, at a point, by some way', async () => {
    const { call } = desk({ 'models/t/scene.json': model(TABLE) })
    expect(at(await call('place', { model: 't', objects: ['Ball'], beside: 'Top' }), 'Ball')).toEqual([-0.05, 0.05, 0.74, 0.84, -0.05, 0.05])
    // In a group that is turned, by the directions of the scene.
    expect(at(await call('place', { objects: ['Cup'], beside: 'Ball', side: 'right', gap: 0.01, align: 'bottom' }), 'Cup')).toEqual([expect.closeTo(0.06, 2), expect.closeTo(0.14, 2), 0.74, 0.84, -0.04, 0.04])
    expect(at(await call('place', { objects: ['Cup'], by: [0, 0, 0.1] }), 'Cup').slice(4)).toEqual([0.06, 0.14])
    expect(at(await call('place', { objects: ['Cup', 'Ball'], ground: true }), 'Cup').slice(2, 4)).toEqual([0, 0.1])
    expect(at(await call('place', { objects: ['Ball'], to: [2, 1, 0], point: 'top' }), 'Ball')).toEqual([1.95, 2.05, 0.9, 1, -0.05, 0.05])
    expect(await call('place', { objects: ['Ball'], beside: 'Top', align: 'keep' })).toContain('Nothing of Top is on their way there, so they do not touch it: they stand level with its top.')
    await expect(call('place', { objects: ['Cup'], beside: 'Tray' })).rejects.toThrow('lie in one another')
    await expect(call('place', { objects: ['Cup'], beside: 'Top', align: 'middle' })).rejects.toThrow('align takes center, keep, or sides')
    await expect(call('place', { objects: ['Cup'] })).rejects.toThrow('Say how they go: by, to, beside, turn or ground.')
  })

  it('and how they are turned, about their middle, a point, or another’s pivot', async () => {
    const { call } = desk({ 'models/t/scene.json': model(TABLE) })
    expect(at(await call('place', { model: 't', objects: ['Top'], turn: [0, 90, 0] }), 'Top')).toEqual([-0.3, 0.3, 0.7, 0.74, -0.5, 0.5])
    expect(at(await call('place', { objects: ['Ball'], turn: [0, 180, 0], about: [0, 0, 0] }), 'Ball')).toEqual([-3.05, -2.95, 2.95, 3.05, -3.05, -2.95])
    expect(at(await call('place', { objects: ['Top'], turn: [0, 90, 0], about: 'Tray' }), 'Top').slice(0, 2)).toEqual([0.5, 1.5])
  })

  it('what lies in a group, which is one body with a join', async () => {
    const { call, scene } = desk({ 'models/m/scene.json': model([{ name: 'Outside', shape: 'cylinder', radius: 0.04, height: 0.09, origin: 'bottom' }, { name: 'Inside', shape: 'cylinder', radius: 0.036, height: 0.1, position: [0, 0.05, 0] }, { name: 'Handle', shape: 'torus', radius: 0.02, tube: 0.004, rotation: [90, 0, 0], position: [0.045, 0.045, 0] }]) })
    const told = await call('group', { model: 'm', objects: ['Outside', 'Inside'], name: 'Cup', join: 'subtract', material: 'ceramic' })
    expect(told).toContain('- Cup: join (subtract), material ceramic, position [0,0.05,0]; in the scene x -0.04 to 0.04, y 0 to 0.09')
    expect(scene('m').objects.map((one) => one.name)).toEqual(['Cup', 'Handle'])
    // A group alone: another join, another pivot, its parts where they were.
    await call('group', { objects: ['Cup'], join: 'none' })
    expect(scene('m').objects[0].join).toBeUndefined()
    expect(await call('group', { objects: ['Cup'], pivot: 'top' })).toContain('turns about [0, 0.1, 0]')
    expect(await call('read', { objects: ['Outside'] })).toContain('y 0 to 0.09')
    expect(await call('ungroup', { object: 'Cup' })).toContain('Cup is taken apart: Outside, Inside.')
    expect(await call('read')).toContain('- Outside: cylinder, radius 0.04, height 0.09')
  })

  it('live copies into objects of their own, and objects from one group to another', async () => {
    const { call, scene } = desk({ 'models/s/scene.json': model([{ name: 'Leg', shape: 'box', size: [0.1, 1, 0.1], position: [0.4, 0.5, 0.4], mirror: ['x', 'z'] }, { name: 'Seat', position: [0, 1, 0], rotation: [0, 45, 0], children: [{ name: 'Board', shape: 'box', size: [1, 0.1, 1], position: [0, 0.05, 0] }] }]) })
    await call('ungroup', { model: 's', object: 'Leg' })
    expect(scene('s').objects[0].children.map((one) => one.name)).toEqual(['Leg', 'Leg 2', 'Leg 3', 'Leg 4'])
    expect(await call('reparent', { objects: ['Leg 2'], into: 'Seat' })).toMatch(/- Leg 2: .*in the scene x -0\.45 to -0\.35, y 0 to 1, z 0\.35 to 0\.45/)
    expect(scene('s').objects[1].children.map((one) => one.name)).toEqual(['Board', 'Leg 2'])
    await call('reparent', { objects: ['Leg 2'], before: 'Seat' })
    expect(scene('s').objects.map((one) => one.name)).toEqual(['Legs', 'Leg 2', 'Seat'])
  })

  it('copies in a row, or into another model with their materials', async () => {
    const { call, scene } = desk({ ...ONE, 'models/shelf/scene.json': model([{ name: 'Foot', shape: 'box' }]) })
    const told = await call('copy', { model: 'desk-lamp', objects: ['Foot'], by: [0.3, 0, 0], count: 2 })
    expect(told).toContain('- Foot 2: cylinder')
    expect(scene('desk-lamp').objects.map((one) => [one.name, one.position?.[0] ?? 0])).toEqual([['Foot', 0], ['Foot 2', 0.3], ['Foot 3', 0.6], ['Arm', 0]])
    expect(await call('copy', { model: 'desk-lamp', objects: ['Foot'], to_model: 'shelf', by: [0, 1, 0] })).toContain('Of another name now, as theirs was taken: Foot is Foot 2.')
    expect(scene('shelf')).toMatchObject({ objects: [{ name: 'Foot' }, { name: 'Foot 2', shape: 'cylinder', position: [0, 1, 0], material: 'Red' }], materials: { Red: LOOKS.Red } })
  })

  it('materials: a new one, another look for one, on objects and all that lies in them', async () => {
    const { call, scene } = desk()
    expect(await call('material', { model: 'desk-lamp', name: 'Red', set: { color: 'gold', clearcoat: 1, roughness: null } })).toContain('Material Red: color #d9a83a, clearcoat 1; on Foot, Shade')
    await call('material', { name: 'Dark oak', base: 'oak', set: { color: '#5a3a20' }, objects: ['Arm'] })
    expect(scene('desk-lamp').materials['Dark oak']).toEqual({ color: '#5a3a20', roughness: 0.66 })
    expect(JSON.stringify(scene('desk-lamp').objects[1]).match(/"material":"[^"]*"/g)).toEqual(['"material":"Dark oak"'])
    await call('material', { name: 'brass', objects: ['Rod'] })
    expect(scene('desk-lamp').materials.brass).toMatchObject({ metalness: 1 })
    await expect(call('material', { name: 'Red', set: { shine: 1 } })).rejects.toThrow('a material has no shine (that is ')
  })

  it('a picture on a material, and hears when it is not there', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2, close() {} }))
    const { call, put } = desk()
    expect(await call('material', { model: 'desk-lamp', name: 'Red', set: { map: 'art/oak.png' } })).toContain('The check says:\n- The material Red shows without its picture: art/oak.png is not there.')
    expect(await call('check')).toContain('The material Red shows without its picture: art/oak.png is not there.')
    put('art/oak.png', 'x')
    expect(await call('check')).not.toContain('picture')
  })

  it('names, wherever they are said, and the model’s own with its files', async () => {
    const { call, scene, has: _, paths, steps } = desk({ ...ONE, 'models/desk-lamp/desk-lamp.glb': 'glTF', 'models/desk-lamp/parts/chair.glb': 'x', 'models/table/scene.json': model([]) })
    await call('add', { model: 'desk-lamp', objects: [{ name: 'Chair', shape: 'file', file: 'models/desk-lamp/parts/chair.glb' }, { name: 'View', camera: true, look: 'Head' }] })
    expect(await call('rename', { from: 'Head', to: 'Lamp head' })).toBe('Head is Lamp head now, wherever it was named.')
    await call('rename', { what: 'material', from: 'Red', to: 'Enamel' })
    await call('rename', { what: 'clip', from: 'NOD', to: 'yes' })
    expect(scene('desk-lamp')).toMatchObject({ clips: { yes: { tracks: { 'Lamp head': {} } } }, materials: { Enamel: LOOKS.Red } })
    expect(scene('desk-lamp').objects.at(-1).look).toBe('Lamp head')
    expect(await call('rename', { what: 'model', to: 'Reading lamp' })).toBe('desk-lamp is reading-lamp now: models/reading-lamp/scene.json.')
    expect(paths()).toEqual(['models/reading-lamp/parts/chair.glb', 'models/reading-lamp/reading-lamp.glb', 'models/reading-lamp/scene.json', 'models/table/scene.json'])
    expect(scene('reading-lamp').objects.at(-2).file).toBe('models/reading-lamp/parts/chair.glb')
    await expect(call('rename', { model: 'reading-lamp', what: 'model', to: 'Table' })).rejects.toThrow('there is a model called table already')
    expect((await steps()).at(-1).title).toBe('Rename desk-lamp to reading-lamp')
    await call('undo')
    expect(paths()).toContain('models/desk-lamp/desk-lamp.glb')
    expect(scene('desk-lamp').objects.at(-2).file).toBe('models/desk-lamp/parts/chair.glb')
  })

  it('what goes, and what comes back: its own steps, never the user’s', async () => {
    const { call, scene, has: _, paths, bridge } = desk()
    const before = scene('desk-lamp')
    expect(await call('remove', { model: 'desk-lamp', objects: ['Head'] })).toContain('Gone: Head. undo brings it back.')
    expect(scene('desk-lamp').clips.nod?.tracks ?? {}).toEqual({})
    await call('remove', { materials: ['Red'], clips: ['nod'] })
    expect(scene('desk-lamp').materials.Red).toBeUndefined()
    expect(await call('undo', { steps: 2 })).toBe('Undone: "Delete Red and nod", "Delete Head".')
    expect(scene('desk-lamp')).toEqual(before)
    expect(await call('remove', { model: 'desk-lamp', whole: true })).toBe('desk-lamp is deleted, with all in its folder. undo brings it back.')
    expect(paths()).toEqual([])
    await call('undo')
    expect(scene('desk-lamp')).toEqual(before)
    await expect(call('undo')).rejects.toThrow('There is nothing to undo.')
    // Another one's step stays.
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Foot', radius: 0.2 }] }, 'Codex')
    await expect(call('undo')).rejects.toThrow('You have no step to undo here. What the user did, only they take back.')
    await expect(call('remove', { model: 'desk-lamp' })).rejects.toThrow('Say what goes')
    expect(bridge).toBeDefined()
  })

  it('light and ground, and the words about it', async () => {
    const { call, scene } = desk()
    expect(await call('world', { model: 'desk-lamp', set: { light: 'night', ground: 'floor' }, about: 'By night' })).toContain('The world: light night, turn 0, strength 1, exposure 1, ground floor, background plain')
    expect(scene('desk-lamp')).toMatchObject({ about: 'By night', world: { light: 'night', ground: 'floor' } })
    await expect(call('world', { set: { light: 'moon' } })).rejects.toThrow(/light/)
  })
})

describe('an AI has it move', () => {
  it('with a ready movement, about the joint, as long as it says', async () => {
    const { call, scene } = desk({ 'models/desk-lamp/scene.json': model(LAMP, { materials: LOOKS }) })
    const told = await call('motion', { model: 'desk-lamp', objects: ['Head'], kind: 'nod', length: 1.5 })
    expect(told).toMatch(/^Clip nod: 1\.5 s, over and over; moves Head \(rotation, \d keys\)\nHead turns about \[0, 0\.22, 0\]/)
    const { nod } = scene('desk-lamp').clips
    expect(nod.length).toBe(1.5)
    expect(nod.tracks.Head.rotation.at(-1)[1]).toEqual(nod.tracks.Head.rotation[0][1])
    // Another object into the same clip, later, and only for a while.
    await call('motion', { objects: ['Foot'], kind: 'bob', clip: 'nod', from: 0.5, lasts: 0.5 })
    const keys = scene('desk-lamp').clips.nod.tracks.Foot.position
    expect([keys[0][0], keys.at(-1)[0]]).toEqual([0.5, 1])
    await expect(call('motion', { objects: ['Foot'], kind: 'bob', clip: 'nod', from: 2 })).rejects.toThrow('the clip nod ends at 1.5 s: say from before that, or a length')
  })

  it('by keys of its own, and faster with all of them', async () => {
    const { call, scene } = desk()
    await call('animate', { model: 'desk-lamp', clip: 'nod', length: 2, stretch: true })
    expect(scene('desk-lamp').clips.nod.tracks.Head.rotation.map(([time]) => time)).toEqual([0, 1, 2])
    await call('animate', { clip: 'Lift', length: 1, play: 'swing', tracks: { Arm: { position: [[0, [0, 0.02, 0]], [1, [0, 0.12, 0], 'ease-out']] } } })
    expect(scene('desk-lamp').clips.Lift).toMatchObject({ length: 1, play: 'swing' })
    expect(await call('animate', { clip: 'Lift', tracks: { Arm: null } })).toContain('Clip Lift: 1 s, there and back; moves nothing')
    await expect(call('animate', { clip: 'nod', tracks: { Head: { colour: [] } } })).rejects.toThrow(/colour/)
    await expect(call('animate', { clip: 'nod', tracks: { Hat: { position: [] } } })).rejects.toThrow('there is no object called Hat')
  })
})

describe('an AI brings things in and out', () => {
  it('a drawing with a thickness, and a 3D file whole or in part', async () => {
    const { call, scene } = desk({ ...ONE, 'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#cc3333"/></svg>', 'assets/set.obj': 'o Seat\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Back\nv 0 0 1\nv 2 0 1\nv 0 2 1\nf 4 5 6\n' })
    expect(await call('bring', { model: 'desk-lamp', file: 'logo.svg', size: 0.1, depth: 0.01, position: [0.2, 0, 0] })).toContain('- Logo: extrude, path')
    expect(scene('desk-lamp').materials.Logo).toEqual({ color: '#cc3333', roughness: 0.5 })
    const told = await call('bring', { file: 'set.obj', name: 'Chair', size: 0.5 })
    expect(told).toContain('Its parts: Seat, Back. part brings one of them by itself, and apart each as an object of its own.')
    expect(scene('desk-lamp').objects.at(-1)).toEqual({ name: 'Chair', shape: 'file', file: 'assets/set.obj', size: 0.5 })
    await expect(call('bring', { file: 'set.obj', part: 'Leg' })).rejects.toThrow('assets/set.obj has no part Leg: it has Seat, Back.')
    await expect(call('bring', { file: 'set.obj', svg: '<svg></svg>' })).rejects.toThrow('Say a file of the project, or give the text of an svg.')
  })

  it('a 3D file as it is: to read, to measure and to look at, but not to change', async () => {
    const { call, has, paths, opened } = desk({ ...ONE, 'assets/cart.glb': await cart() })
    const told = await call('read', { model: 'cart.glb' })
    expect(told).toMatch(/^assets\/cart\.glb: 3 objects; 2 x 0\.6 x 1 m; .*; clip roll\n/)
    expect(told).toContain('This is a 3D file as it is: create makes a model of its parts with from, and bring puts it into one.')
    expect(told).toContain('- Bed: file, file assets/cart.glb, part Bed')
    expect(await call('read', { model: 'cart.glb', as: 'json', objects: ['Bed'] })).toContain('"part": "Bed"')
    expect(await call('measure', { model: 'assets/cart.glb', objects: ['Bed', 'Wheel'] })).toContain('Bed: 2 x 0.2 x 1 m')
    // It stands where it likes: one that lies under the ground has nothing wrong with it.
    expect(await call('check', { model: 'cart.glb' })).toContain('The check finds nothing wrong with assets/cart.glb')
    await expect(call('change', { model: 'cart.glb', objects: [{ name: 'Bed', size: 1 }] })).rejects.toThrow('assets/cart.glb is a 3D file, which is not changed: look, read, measure and check take it as it is, create makes a model of it with from, and bring puts it into one.')
    await expect(call('read', { model: 'boat.glb' })).rejects.toThrow('There is no file boat.glb that Model reads. The project has assets/cart.glb.')

    // What the user looks at is meant where nothing is said, unless it may be another.
    await has({ place: 'file', file: 'assets/cart.glb', picked: ['Wheel'], many: 1, clip: 'roll', time: 0.5, view: { turn: 34, lift: 22 } })
    const seen = await call('selection')
    expect(seen).toContain('The user looks at a 3D file of the project, not at a model. assets/cart.glb: 3 objects')
    expect(seen).toContain('Picked in it:\n- Wheel: file')
    expect(seen).toContain('To change it, make a model of its parts: create, with from.')
    expect(await call('read')).toMatch(/^assets\/cart\.glb/)
    await call('show', { objects: ['Bed'], clip: 'roll' })
    expect(opened.at(-1)).toEqual({ panel: 'studio', document: 'assets/cart.glb', tab: false, context: { file: 'assets/cart.glb', objects: ['Bed'], clip: 'roll' } })
    expect(paths()).toHaveLength(2)
    await call('world', { model: 'desk-lamp', about: 'It nods' })
    await expect(call('read')).rejects.toThrow('Say which one: the user looks at assets/cart.glb, and you worked on desk-lamp last.')
    await has({ place: 'file', file: 'assets/gone.glb' })
    expect(await call('selection')).toBe('The user looked at assets/gone.glb, which is not there any more.')
  })

  it('a 3D file as it is now, whichever of the files that it is made of has changed', async () => {
    const plate = 'mtllib plate.mtl\no Plate\nusemtl Oak\nv 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 3 2\n'
    const { call, put } = desk({ ...ONE, 'assets/plate.obj': plate, 'assets/plate.mtl': 'newmtl Oak\nKd 0.8 0.4 0.2\n' })
    const said = (as) => call('read', { model: 'assets/plate.obj', ...(as ? { as } : {}) })
    expect(await said('materials')).toContain('Oak of assets/plate.obj: color #cc6633')
    put('assets/plate.mtl', 'newmtl Oak\nKd 0.2 0.4 0.8\n')
    expect(await said('materials')).toContain('Oak of assets/plate.obj: color #3366cc')
    expect(await said()).toContain('1 x 0 x 1 m')
    put('assets/plate.obj', plate.replace('v 1 0 0', 'v 4 0 0'))
    expect(await said()).toContain('4 x 0 x 1 m')
  })

  it('and the parts of one, with their movements, to change them', async () => {
    const { call, scene } = desk({ ...ONE, 'assets/cart.glb': await cart(), 'assets/ball.glb': await cart([{ name: 'Ball', shape: 'sphere' }], {}) })
    expect(await call('create', { name: 'cart', from: 'cart.glb' })).toContain('models/cart/scene.json is there now.')
    // It lay under the ground, and stands on it now.
    expect(outline(scene('cart').objects)).toEqual([{ Cart: ['Bed', { Axle: ['Wheel'] }] }])
    expect(scene('cart').objects[0].position).toEqual([0, 2.5, 0])
    expect(scene('cart').clips.roll.tracks).toHaveProperty('Axle')
    expect(await call('change', { objects: [{ name: 'Bed', material: 'oak' }] })).toContain('Bed: file')
    const told = await call('bring', { model: 'desk-lamp', file: 'cart.glb', apart: true, size: 0.4 })
    expect(told).toContain('Cart is a group of its parts now: Cart parts.\nIt brought the clip roll.\n')
    expect(outline(scene('desk-lamp').objects).at(-1)).toEqual({ Cart: [{ 'Cart parts': ['Bed', { Axle: ['Wheel'] }] }] })
    await call('bring', { model: 'desk-lamp', file: 'cart.glb', name: 'Other' })
    expect(await call('ungroup', { model: 'desk-lamp', object: 'Other' })).toMatch(/^Other is taken apart: Bed 2, Axle 2\.\nOther is a group of its parts now/)
    expect(await call('bring', { model: 'desk-lamp', file: 'ball.glb', apart: true })).toContain('ball.glb is all one piece: it is one object.')
    await expect(call('ungroup', { model: 'desk-lamp', object: 'Ball' })).rejects.toThrow('ball.glb is all one piece: there are no parts in it to take apart')
  })

  it('and what they are made of: one change of the paint is on all that have it', async () => {
    const paint = { Paint: { color: '#c23a2b', roughness: 0.5 }, Brass: { color: '#d9ad5c', metalness: 1 } }
    const buoy = [{ name: 'Float', shape: 'sphere', material: 'Paint' }, { name: 'Bell', shape: 'sphere', position: [0, 1, 0], material: 'Brass' }, { name: 'Mark', shape: 'box', position: [0, 2, 0], material: 'Paint' }] // prettier-ignore
    const { call, scene } = desk({ ...ONE, 'assets/buoy.glb': await cart(buoy, { materials: paint }) })
    expect(await call('create', { name: 'green-buoy', from: 'buoy.glb' })).toContain("Its materials are the scene's now, and a change of one is on all that have it: Paint, Brass.")
    expect(scene('green-buoy').materials).toEqual(paint)
    expect(await call('read', { as: 'materials' })).toMatch(/Its materials:\n- Paint: color #c23a2b, roughness 0\.5; on .*Float.*Mark.*\n- Brass: .*on .*Bell/)
    await call('material', { name: 'Paint', set: { color: '#1f8a55' } })
    expect(scene('green-buoy').materials).toEqual({ ...paint, Paint: { color: '#1f8a55', roughness: 0.5 } })
    // In one piece they stay the file's, and what is made of them says so.
    await call('bring', { model: 'desk-lamp', file: 'buoy.glb', name: 'Buoy' })
    const told = await call('read', { model: 'desk-lamp', as: 'materials' })
    expect(told).toContain('From its 3D files, on what has no material of the scene:\n- Paint of assets/buoy.glb: color #c23a2b, roughness 0.5; on Buoy\n- Brass of assets/buoy.glb: color #d9ad5c, metalness 1; on Buoy')
    // One that has a material of the scene gives it to its parts.
    await call('change', { model: 'desk-lamp', objects: [{ name: 'Buoy', material: 'oak' }] })
    await call('ungroup', { model: 'desk-lamp', object: 'Buoy' })
    const parts = scene('desk-lamp').objects.at(-1).children
    expect(parts.map((one) => [one.name, one.material])).toEqual([['Float', 'oak'], ['Bell', 'oak'], ['Mark', 'oak']]) // prettier-ignore
    expect(Object.keys(scene('desk-lamp').materials)).not.toContain('Paint')
  })

  it('a .glb with its movement, an .stl, beside the model or where it says', async () => {
    const { call, bridge, paths, steps } = desk()
    expect(await call('export', { model: 'desk-lamp' })).toMatch(/^models\/desk-lamp\/desk-lamp\.glb is written: \d+ KB, a binary glTF 2\.0 .* with its objects by name and the clip nod\.$/)
    const { data } = await bridge.files.read({ folder: 'models', path: 'desk-lamp/desk-lamp.glb' })
    expect(new TextDecoder().decode(data.slice(0, 4))).toBe('glTF')
    expect(new TextDecoder().decode(data)).toContain('"animations":[{"name":"nod"')
    expect(await call('export', { model: 'desk-lamp', file: 'public/lamp' })).toContain('public/lamp.glb is written')
    await call('export', { model: 'desk-lamp', as: 'stl' })
    expect(paths()).toEqual(['models/desk-lamp/desk-lamp.glb', 'models/desk-lamp/desk-lamp.stl', 'models/desk-lamp/scene.json', 'public/lamp.glb'])
    await expect(call('export', { model: 'desk-lamp', as: 'stl', file: 'public/lamp.stl' })).rejects.toThrow('Only a .glb goes anywhere in the project')
    await expect(call('export', { model: 'desk-lamp', file: '../lamp' })).rejects.toThrow('../lamp is not in the project.')
    await expect(call('export', { model: 'desk-lamp', as: 'png' })).rejects.toThrow('There is no picture: this window has no WebGL.')
    expect((await steps()).map((one) => one.title)).toEqual(['Export desk-lamp.glb', 'Export lamp.glb', 'Export desk-lamp.stl'])
    // Where nothing is said it goes where the project has it, so that what a page shows does not stay old.
    expect(await call('export', { model: 'desk-lamp' })).toMatch(/^models\/desk-lamp\/desk-lamp\.glb, public\/lamp\.glb are written: /)
    expect(await call('models')).toMatch(/desk-lamp.*; models\/desk-lamp\/desk-lamp\.glb, \d+ KB; public\/lamp\.glb, \d+ KB\n/)
    expect(await call('export', { model: 'desk-lamp', file: 'assets/' })).toContain('assets/desk-lamp.glb is written')
  })

  it('which leaves a copy that somebody made as it is, and says so', async () => {
    const { call, put, bridge } = desk()
    await call('export', { model: 'desk-lamp' })
    put('public/hero.glb', (await bridge.files.read({ folder: 'models', path: 'desk-lamp/desk-lamp.glb' })).data)
    expect(await call('models')).toMatch(/; public\/hero\.glb, \d+ KB, a copy that somebody made\n/)
    expect(await call('export', { model: 'desk-lamp' })).toMatch(/^models\/desk-lamp\/desk-lamp\.glb is written: .*\. public\/hero\.glb, a copy that somebody made of it, stays as it was\. With file you write there too\.$/)
    expect(await call('export', { model: 'desk-lamp', file: 'public/hero.glb' })).toMatch(/^public\/hero\.glb is written: /)
    expect(await call('export', { model: 'desk-lamp' })).toMatch(/^models\/desk-lamp\/desk-lamp\.glb, public\/hero\.glb are written: /)
  })

  it('and hears when the .glb beside a model is not what the model is any more, whatever the files’ times say', async () => {
    const { call, text, put } = desk()
    const told = async () => /desk-lamp\.glb, \d+ KB(.*)/.exec(await call('models'))[1]
    await call('export', { model: 'desk-lamp' })
    expect(await told()).toBe('')
    const file = 'models/desk-lamp/scene.json'
    const was = text(file)
    put(file, was.replaceAll('\n', '\r\n')) // as git writes it on Windows
    expect(await told()).toBe('')
    put(file, was.replace('"radius": 0.08', '"radius": 0.09'))
    expect(await told()).toBe(', made before the model was changed')
    put(file, was)
    expect(await told()).toBe('')
    put('models/desk-lamp/desk-lamp.glb', new Uint8Array(3000)) // one that another program wrote says nothing of it
    expect(await told()).toBe('')
  })

  it('before the user: in a page that they look at, or by a key of the app', async () => {
    const open = desk(ONE, { open: true })
    expect(await open.call('show', { objects: ['Head'], clip: 'Nod', view: 'right' })).toBe('The user has Head before them now, and nod plays.')
    expect(open.told).toMatchObject([{ topic: 'show', data: { title: 'shows Head', path: 'models/desk-lamp', names: ['Head'], clip: 'nod', view: { turn: 90, lift: 0 } } }])
    expect(open.opened).toEqual([])
    await open.call('show', { view: 'Below' }) // as people call it too
    expect(open.told.at(-1).data.view).toEqual({ turn: 0, lift: -90 })
    const shut = desk()
    expect(await shut.call('show')).toBe('The user has a key in the app that brings it before them.')
    expect(shut.opened).toEqual([{ panel: 'studio', document: 'models/desk-lamp', tab: false, context: { model: 'models/desk-lamp' } }])
    await expect(shut.call('show', { view: 'inside' })).rejects.toThrow('There is no view inside: there are corner, front')
  })
})

const SCAR = pngOf(128, 64, (u, v) => 0.5 + Math.min(1, 6 * Math.min(u, 1 - u)) * (0.3 * Math.exp(-(((Math.abs(v - 0.5) - 0.16) / 0.07) ** 2)) - 0.45 * Math.exp(-(((v - 0.5) / 0.06) ** 2))))
const skill = (path) => readFileSync(join(HERE, 'skills', path), 'utf8')
const blocks = (text) => [...text.matchAll(/```json\n([\s\S]*?)```/g)].map(([, one]) => JSON.parse(one))

describe('the skills', () => {
  // A part is an object. A recipe is a list of calls, each { tool: what it takes }.
  const taught = CRAFT.flatMap((name) => blocks(skill(`${skillOf(name)}/SKILL.md`)))
  const parts = taught.filter((one) => !Array.isArray(one)).map((one) => [one.name, one])
  const recipes = taught.filter(Array.isArray).map((calls) => [calls.find(({ add }) => add).add.objects[0].name, calls])

  it.each(parts)('teach parts that hold: %s', async (_, object) => {
    const { call } = desk({})
    await call('create', { name: 'part', objects: [object], materials: JSON.stringify(object).includes('"Enamel"') ? { Enamel: { color: '#b3261e', roughness: 0.4 } } : {} })
    expect(await call('check')).toMatch(/^The check finds nothing wrong with part\./)
  })

  // The head that smiles takes longest by far: 105 seconds on a quick computer, and 135 on those of GitHub.
  it.each(recipes)('teach recipes that run as they are written: %s', { timeout: 300_000 }, async (_, calls) => {
    // The picture that one of them presses in is somebody's own.
    const { call } = desk({ 'textures/scar.png': SCAR })
    await call('create', { name: 'part', objects: [] })
    // Its pictures are small ones here: how fine they are changes nothing of what is asked below, and takes a third of a minute.
    const small = JSON.parse(JSON.stringify(calls), (key, value) => (key === 'size' && value === 2048 ? 256 : value))
    for (const [tool, input] of small.flatMap(Object.entries)) {
      const { properties } = manifest.tools[tool].input
      for (const field of Object.keys(input)) expect(Object.keys(properties), `${tool} takes ${field}`).toContain(field)
      const said = await call(tool, { ...input, ...(properties.look ? { look: false } : {}) })
      // Nothing of a recipe is done in vain, or needs mending.
      expect(said, tool).not.toMatch(/met nothing|more than fits|come out torn|comes out ragged|too far off the surface|moved nothing/)
    }
    // Nothing reads a picture where there is no page: of a baked one the check says that, and nothing else.
    // What it still wants, such as a plan, is another matter.
    const found = (await call('check')).split(/\nWhat it still wants|\nIt does not see/)[0].split('\n').slice(1).filter((line) => line && !line.endsWith('cannot be read as a picture.'))
    expect(found).toEqual([])
  })

  it('and so does the readme, whose lamp is a whole file', async () => {
    const [lamp] = blocks(readFileSync(join(HERE, 'README.md'), 'utf8'))
    const { scene, problems } = readScene(JSON.stringify(lamp))
    expect([problems, check(scene, await built(scene)).map((one) => one.say)]).toEqual([[], []])
    expect(Object.keys(scene.clips)).toEqual(['nod'])
  })

  it('name tools that are there, with fields that they take', () => {
    const outside = skill('forge-model/SKILL.md')
    const inside = ['agents/modeller.md', ...CRAFT.map((name) => `skills/${skillOf(name)}/SKILL.md`)].map((path) => readFileSync(join(HERE, path), 'utf8')).join('\n')
    for (const [, name] of outside.matchAll(/model__([a-z_]+)/g)) expect(manifest.tools, name).toHaveProperty(name)
    const fields = (name) => Object.keys(manifest.tools[name].input?.properties ?? {})
    for (const [, name, rest] of outside.matchAll(/^forge dash ext call model__([a-z_]+)(.*)$/gm)) for (const [, field] of rest.matchAll(/ ([a-z_]+)=/g)) expect(fields(name), name).toContain(field)
    const [, name, body] = outside.match(/model__([a-z_]+) --fields - <<'JSON'.*\n([\s\S]*?)\nJSON/)
    for (const field of Object.keys(JSON.parse(body))) expect(fields(name)).toContain(field)
    // The Modeller calls them by their names alone: every word in ticks that is the name of an action is one.
    const words = new Set([...inside.matchAll(/`([a-z]+)`/g)].map(([, one]) => one))
    for (const tool of ['create', 'change', 'place', 'look', 'check', 'motion', 'animate', 'export', 'show', 'undo', 'measure', 'group', 'selection', 'guide']) expect(words).toContain(tool)
  })

  // What an AI in a terminal reads beside its skill is what the guide and the Modeller's skills say, so that both know the
  // same. UPDATE_SKILLS=1 npx vitest run src/extensions/model-ai writes it.
  it('for a terminal say the same as the guide does', async () => {
    const { call } = desk()
    const example = {
      forge_model: 1, title: 'The lamp of the harbour master', about: 'Nods when it is spoken to', world: { light: 'studio', strength: 0.5, ground: 'floor' }, materials: LOOKS, objects: LAMP, clips: NOD,
    } // prettier-ignore
    // The Modeller has each craft as a skill. In a terminal there is one skill, and the others are its files.
    const craftOf = (folder) => CRAFT.find((name) => skillOf(name) === folder)
    const beside = (text) => text.replace(/(?:\b[Ss]kills? )?`model-([a-z]+)`/g, (_, folder) => `\`references/${craftOf(folder)}.md\``)
    const files = Object.fromEntries(await Promise.all(CRAFT.map(async (name) => [`${name}.md`, `${beside(await call('guide', { about: name }))}\n`])))
    files['format.md'] = await format(call, example)
    for (const [name, text] of Object.entries(files)) {
      const path = join(HERE, 'skills/forge-model/references', name)
      if (process.env.UPDATE_SKILLS) writeFileSync(path, text)
      expect(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), `${name}: UPDATE_SKILLS=1 npx vitest run src/extensions/model-ai writes it`).toBe(text)
    }
    const [, scene] = blocks(files['format.md'])
    const read = readScene(JSON.stringify(scene))
    expect(read.problems).toEqual([])
    expect(check(read.scene, await built(read.scene))).toEqual([])
  })
})

// format is the guide's topics as a page.
async function format(call, example) {
  const line = (text) => {
    const [, lead, name, rest] = /^( *)(?:([a-z][A-Za-z-]*)(?= \(|:))?(.*)$/.exec(text)
    if (lead) return `${lead.slice(2)}- ${name ? `\`${name}\`` : ''}${rest}`
    return `\n${name ? `**${name}**` : ''}${rest}\n`
  }
  const topics = await Promise.all(Object.keys(TOPICS).map(async (about) => `## ${about[0].toUpperCase()}${about.slice(1)}\n${(await call('guide', { about })).split('\n').map(line).join('\n')}`))
  const text = `# The format of a model

A model is \`models/<name>/scene.json\`, a text file of the project. What the file does not say is as it is when left out, so say only
what is different. \`title\` is what people call the model, where that is another name than its folder's; \`about\` says what it is for.
Fields that Model does not know stay in the file. A name of a ready material, a colour or a look may stand where an
object says its material.

\`\`\`json
{ "forge_model": 1, "title": "…", "about": "…", "world": {}, "materials": { "Name": {} }, "objects": [], "clips": { "name": {} } }
\`\`\`

A small one, whole:

\`\`\`json
${write(example).trim()}
\`\`\`

${topics.join('\n\n')}
`
  return text.replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '\n')
}
