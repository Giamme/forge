// A model as a file that several people and AIs have in their hands at once: what is one step and what are two, what
// undo takes back and whose it is, what comes in from outside while somebody works, and what is done with whole models.
import { randomBytes } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as acts from '../../../extensions/model/doc/acts.js'
import { Doc, share } from '../../../extensions/model/doc/doc.js'
import { change, insert, remove } from '../../../extensions/model/doc/edit.js'
import { write } from '../../../extensions/model/doc/format.js'
import { Library } from '../../../extensions/model/doc/library.js'
import { EMPTY, find, readScene } from '../../../extensions/model/doc/scene.js'
import { Steps } from '../../../extensions/model/doc/steps.js'
import { Heights } from '../../../extensions/model/geo/picture.js'
import { chunk, joined, long4 } from '../../../extensions/model/out/film.js'
import { project, serve } from './model-kit.js'

const model = (objects, more = {}) => write({ ...EMPTY, objects, ...more })
const LAMP = [{ name: 'Foot', shape: 'cylinder', radius: 0.08 }, { name: 'Arm', children: [{ name: 'Rod', shape: 'capsule' }, { name: 'Head', shape: 'sphere', radius: 0.1 }] }] // prettier-ignore
const FILE = 'models/lamp/scene.json'

async function lab(files = { [FILE]: model(LAMP, { title: 'Lamp' }) }) {
  const own = project(files)
  serve(own)
  const steps = await Steps.open(own.bridge)
  const library = new Library(own.bridge)
  await library.load()
  return { ...own, steps, library, on: { steps, library }, open: (name = 'lamp') => Doc.open(steps, `models/${name}`) }
}
const set = (name, fields) => (scene) => change(scene, name, fields)
const radius = (doc, name = 'Foot') => find(doc.scene, name).object.radius
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a model that is open', () => {
  it('is written at once, and undo and redo go through what was done to it', async () => {
    const { open, scene, text } = await lab()
    const doc = await open()
    const before = text(FILE)
    await doc.change('Foot: Radius', null, set('Foot', { radius: 0.1 }))
    await doc.change('Delete Rod', null, (now) => remove(now, ['Rod']))
    expect(scene('lamp').objects[1].children.map((one) => one.name)).toEqual(['Head'])
    expect([doc.undoes.title, doc.redoes]).toEqual(['Delete Rod', null])
    await doc.undo()
    await doc.undo()
    expect(text(FILE)).toBe(before)
    expect(await doc.undo()).toBeNull()
    expect(doc.redoes.title).toBe('Foot: Radius')
    await doc.redo()
    expect(radius(doc)).toBe(0.1)
    // Something new on top of what was undone: that cannot be done again.
    await doc.change('Foot: Radius', null, set('Foot', { radius: 0.2 }))
    expect(doc.redoes).toBeNull()
  })

  it('keeps a change that comes while the one before it is being written', async () => {
    const { bridge, open, scene, steps } = await lab()
    const doc = await open()
    const { write: put } = bridge.files
    let answer = null
    // The file has it already, and the page has not heard so yet.
    bridge.files.write = async (...how) => {
      const done = await put(...how)
      await new Promise((next) => (answer = next))
      return done
    }
    const first = doc.change('Foot: Radius', null, set('Foot', { radius: 0.2 }))
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    bridge.files.write = put
    const second = doc.change('Head: Radius', null, set('Head', { radius: 0.3 }))
    answer()
    await Promise.all([first, second])
    expect([scene('lamp').objects[0].radius, scene('lamp').objects[1].children[1].radius]).toEqual([0.2, 0.3])
    expect([radius(doc), radius(doc, 'Head')]).toEqual([0.2, 0.3])
    expect(steps.list.map((one) => one.title)).toEqual(['Foot: Radius', 'Head: Radius'])
  })

  it('keeps what two pages change in it at the same moment', async () => {
    const { bridge, open, scene } = await lab()
    const [doc, other] = [await open(), await Doc.open(await Steps.open(bridge), 'models/lamp')]
    for (let i = 1; i <= 6; i++) {
      await Promise.all([doc.change('Foot: Radius', null, set('Foot', { radius: i / 20 })), other.change('Head: Radius', 'Codex', set('Head', { radius: i / 100 }))])
      expect([scene('lamp').objects[0].radius, scene('lamp').objects[1].children[1].radius]).toEqual([i / 20, i / 100])
    }
    await Promise.all([doc.follow(), other.follow()])
    for (const one of [doc, other]) expect([radius(one), radius(one, 'Head')]).toEqual([0.3, 0.06])
  })

  it('what is changed again and again at the same place is one step, and nothing is none', async () => {
    const { open, steps } = await lab()
    const doc = await open()
    await Promise.all([0.09, 0.1, 0.11].map((size) => doc.change('Foot: Radius', null, set('Foot', { radius: size }), { join: 'Foot radius' })))
    expect(await doc.change('Foot: Radius', null, set('Foot', { radius: 0.11 }))).toBeNull()
    expect(steps.list).toHaveLength(1)
    await doc.change('Head: Radius', null, set('Head', { radius: 0.2 }), { join: 'Head radius' })
    expect(steps.list).toHaveLength(2)
    await doc.undo()
    await doc.undo()
    expect([radius(doc), radius(doc, 'Head')]).toEqual([0.08, 0.1])
  })

  it('keeps what did not change as the very same object, also when it is read anew', async () => {
    const { open, put, text } = await lab()
    const doc = await open()
    const [foot, arm] = doc.scene.objects
    put(FILE, text(FILE).replace('"radius": 0.08', '"radius": 0.3'))
    await doc.follow()
    expect(doc.changed).toBe(true)
    expect(doc.scene.objects[0]).not.toBe(foot)
    expect(doc.scene.objects[1]).toBe(arm)
    await doc.follow()
    expect(doc.changed).toBe(false)
    // One that comes in before the others makes no others of them.
    const next = readScene(write(insert(doc.scene, [{ name: 'New', shape: 'box' }], { at: 0 }))).scene
    expect(share(doc.scene, next).objects[2]).toBe(arm)
  })

  it('takes in what somebody else wrote meanwhile, beside what was changed here', async () => {
    const { open, put, text, scene } = await lab()
    const doc = await open()
    put(FILE, text(FILE).replace('"name": "Head", "shape": "sphere", "radius": 0.1', '"name": "Head", "shape": "sphere", "radius": 0.4'))
    await doc.change('Foot: Radius', null, set('Foot', { radius: 0.1 }))
    expect([scene('lamp').objects[0].radius, scene('lamp').objects[1].children[1].radius]).toEqual([0.1, 0.4])
    // Undo takes back only the own part of it.
    await doc.undo()
    expect([radius(doc), radius(doc, 'Head')]).toEqual([0.08, 0.4])
  })

  it('and at the same place theirs stays, which is said', async () => {
    const { open, put, text } = await lab()
    const doc = await open()
    put(FILE, text(FILE).replace('"radius": 0.08', '"radius": 0.6'))
    await expect(doc.change('Foot: Radius', null, set('Foot', { radius: 0.1 }))).rejects.toThrow('Somebody else changed the same place meanwhile: what they wrote stays')
    expect(radius(doc)).toBe(0.6)
    expect(doc.undoes).toBeNull()
  })

  it('nothing comes in under a hand that holds it', async () => {
    const { open, put, text } = await lab()
    const doc = await open()
    doc.show(set('Foot', { radius: 0.2 })(doc.scene))
    expect([doc.shown === doc.scene, find(doc.shown, 'Foot').object.radius]).toEqual([false, 0.2])
    put(FILE, text(FILE).replace('"radius": 0.1', '"radius": 0.4'))
    let came = false
    const follow = doc.follow().then(() => (came = true))
    await new Promise((done) => setTimeout(done, 120))
    expect([came, radius(doc, 'Head')]).toEqual([false, 0.1])
    doc.show(null)
    await follow
    expect(radius(doc, 'Head')).toBe(0.4)
  })

  it('a file that breaks while it is open leaves the last picture of it, says why, and takes no change', async () => {
    const { open, put, text } = await lab()
    const doc = await open()
    const good = text(FILE)
    put(FILE, good.slice(0, 60))
    await doc.follow()
    expect(doc.problem).toMatch(/JSON/)
    expect(radius(doc)).toBe(0.08)
    expect(() => doc.commit(set('Foot', { radius: 1 })(doc.scene), { title: 'x', by: null })).toThrow('the file does not read')
    put(FILE, good)
    await doc.follow()
    expect(doc.problem).toBeNull()
  })

  it('a change that makes it larger than a file may be is refused, and the model is what its file says', async () => {
    const { open, bridge, steps, text } = await lab()
    const doc = await open()
    const { write: writes } = bridge.files
    bridge.files.write = async (what) => {
      if (what.text.length > 2000) throw Object.assign(new Error('the request is over 1 MB'), { kind: 'too_large' })
      return writes(what)
    }
    const large = Array.from({ length: 40 }, (_, i) => ({ name: `Ball ${i}`, shape: 'sphere', radius: 0.1 }))
    await expect(doc.change('Add balls', 'You', (scene) => ({ ...scene, objects: [...scene.objects, ...large] }))).rejects.toThrow('The model would be over 1 MB, more than its file may hold: it stays as it was')
    expect([doc.text, doc.scene.objects.length, steps.list]).toEqual([text(FILE), 2, []])
    await doc.change('Set radius', 'You', set('Foot', { radius: 0.2 }))
    expect(JSON.parse(text(FILE)).objects.map((one) => one.radius)).toEqual([0.2, undefined])
  })

  it('one that is not there is told as that, and one that goes says so', async () => {
    const { open, bridge } = await lab()
    await expect(open('nothing')).rejects.toMatchObject({ kind: 'unavailable', message: 'models/nothing/scene.json is not there any more' })
    const doc = await open()
    await bridge.files.remove({ folder: 'models', path: 'lamp' })
    expect(await doc.follow()).toBe(false)
    await expect(doc.change('x', null, set('Foot', { radius: 1 }))).rejects.toThrow('models/lamp/scene.json is not there any more')
  })
})

describe('whose steps they are', () => {
  it('undo can be asked for the steps of one of them, below those of another', async () => {
    const { open } = await lab()
    const doc = await open()
    await doc.change('Foot', 'Claude Code', set('Foot', { radius: 0.2 }))
    await doc.change('Head', null, set('Head', { radius: 0.3 }))
    const step = await doc.undo((one) => one.by === 'Claude Code')
    expect(step.title).toBe('Foot')
    expect([radius(doc), radius(doc, 'Head')]).toEqual([0.08, 0.3])
  })

  it('one that no longer fits is said and left out, so that those below it can be reached', async () => {
    const { open, put, text } = await lab()
    const doc = await open()
    await doc.change('Head: Radius', null, set('Head', { radius: 0.3 }))
    await doc.change('Foot: Radius', null, set('Foot', { radius: 0.2 }))
    put(FILE, text(FILE).replace('"radius": 0.2', '"radius": 0.7'))
    await doc.follow()
    await expect(doc.undo()).rejects.toThrow('“Foot: Radius” cannot be undone: models/lamp/scene.json was changed since at the same place')
    await doc.undo()
    expect([radius(doc), radius(doc, 'Head')]).toEqual([0.7, 0.1])
  })

  it('two pages at once both add to the one list', async () => {
    const { bridge, open } = await lab({ [FILE]: model(LAMP), 'models/b/scene.json': model(LAMP) })
    const doc = await open()
    const other = await Doc.open(await Steps.open(bridge), 'models/b')
    await doc.change('In lamp', null, set('Foot', { radius: 0.2 }))
    await other.change('In b', 'Codex', set('Foot', { radius: 0.3 }))
    await doc.change('In lamp again', null, set('Foot', { radius: 0.4 }))
    expect((await Steps.open(bridge)).list.map((one) => one.title)).toEqual(['In lamp', 'In b', 'In lamp again'])
    // Each model has its own.
    expect([doc.undoes.title, other.undoes.title]).toEqual(['In lamp again', 'In b'])
  })
})

describe('whole models', () => {
  it('are made, copied with their own files, renamed and thrown away, and each of it is taken back', async () => {
    const files = { [FILE]: model([...LAMP, { name: 'Chair', shape: 'file', file: 'models/lamp/parts/chair.glb' }], { title: 'The harbour’s lamp' }), 'models/lamp/parts/chair.glb': new Uint8Array([1, 2]), 'models/lamp/lamp.glb': 'old' }
    const { on, steps, library, paths, scene, text } = await lab(files)
    const all = paths()
    expect(await acts.create(on, 'A chair!', EMPTY, null)).toBe('models/a-chair')
    expect(scene('a-chair').title).toBeUndefined() // the folder says it
    const copy = await acts.duplicate(on, 'models/lamp', null)
    expect(copy).toBe('models/lamp-copy')
    expect([scene('lamp-copy').title, scene('lamp-copy').objects.at(-1).file]).toEqual(['The harbour’s lamp, a copy', 'models/lamp-copy/parts/chair.glb'])
    expect(paths()).toContain('models/lamp-copy/parts/chair.glb')
    const to = await acts.rename(on, 'models/lamp', 'Big Lamp', null)
    expect([to, scene('big-lamp').title, text('models/big-lamp/big-lamp.glb'), scene('big-lamp').objects.at(-1).file]).toEqual(['models/big-lamp', 'The harbour’s lamp', 'old', 'models/big-lamp/parts/chair.glb'])
    await expect(acts.rename(on, to, '!!', null)).rejects.toThrow('A name needs letters or numbers')
    await acts.remove(on, [to, copy], null)
    expect(library.models.map((one) => one.name)).toEqual(['a-chair'])
    expect(steps.list.map((one) => one.title)).toEqual(['New model: A chair!', 'Copy lamp', 'Rename lamp to big-lamp', 'Delete 2 models'])
    for (let i = 0; i < 4; i++) await steps.undo()
    expect(paths()).toEqual(all)
    expect(scene('lamp').objects.at(-1).file).toBe('models/lamp/parts/chair.glb')
    for (let i = 0; i < 4; i++) await steps.redo()
    expect(paths()).toEqual(['models/a-chair/scene.json'])
  })

  it('get the next name on the second of two quick presses, before the library has looked at the project again', async () => {
    const { on, scene, paths } = await lab({ [FILE]: model([...LAMP, { name: 'Chair', shape: 'file', file: 'models/lamp/chair.glb' }]), 'models/lamp/chair.glb': new Uint8Array([1]) })
    const twice = (press) => Promise.all([press(), press()])
    expect(await twice(() => acts.create(on, 'Boat', EMPTY, null))).toEqual(['models/boat', 'models/boat-2'])
    expect(await twice(() => acts.duplicate(on, 'models/lamp', null))).toEqual(['models/lamp-copy', 'models/lamp-copy-2'])
    expect(scene('lamp-copy-2').objects.at(-1).file).toBe('models/lamp-copy-2/chair.glb')
    expect(paths()).toContain('models/lamp-copy-2/chair.glb')
  })

  it('one that another program laid out is as it was again, to the byte, once what changed it is taken back', async () => {
    const crane = [
      { name: 'Foot', shape: 'box', size: [0.6, 0.12, 0.6], bevel: 0.02, position: [0, 0.06, 0], material: 'steel' },
      { name: 'Tower', shape: 'box', size: [0.16, 1.6, 0.16], position: [0, 0.92, 0], material: 'paint' },
      { name: 'Head', position: [0, 1.72, 0], children: [{ name: 'Hook', shape: 'torus', radius: 0.05, tube: 0.012, position: [1.2, -0.5, 0], rotation: [90, 0, 0], material: 'steel' }] },
    ]
    const looks = { paint: { color: '#d9862b', roughness: 0.4 }, steel: { color: '#8a9099', metalness: 1, roughness: 0.35 } }
    const clips = { turn: { length: 4, play: 'swing', tracks: { Head: { rotation: [[0, [0, -40, 0]], [4, [0, 40, 0]]] } } } }
    const was = `${JSON.stringify({ forge_model: 1, title: 'Crane', objects: crane, materials: looks, clips }, null, 2)}\n`
    const { on, open, text } = await lab({ [FILE]: was })
    const doc = await open()
    await doc.change('Add Lantern', null, (scene) => ({ ...scene, materials: { ...scene.materials, glow: { emissive: '#ffcf85' } }, objects: [...scene.objects, { name: 'Lantern', shape: 'cylinder', radius: 0.08, material: 'glow' }] }))
    await doc.change('Hook: Radius', null, set('Hook', { radius: 0.06 }))
    const last = text(FILE)
    await Promise.all([doc.undo(), doc.undo()])
    expect(text(FILE)).toBe(was)
    await Promise.all([doc.redo(), doc.redo()])
    expect(text(FILE)).toBe(last)
    expect(on.steps.list.every((one) => !one.undone)).toBe(true)
  })

  it('a step in a model that has another name since still finds it', async () => {
    const { on, open, scene } = await lab()
    const doc = await open()
    await doc.change('Foot: Radius', null, set('Foot', { radius: 0.2 }))
    await acts.rename(on, 'models/lamp', 'torch', null)
    const now = await open('torch')
    expect(now.undoes.title).toBe('Rename lamp to torch')
    await on.steps.undo((step) => step.title === 'Foot: Radius')
    expect(scene('torch').objects[0].radius).toBe(0.08)
  })

  it('say a title only where it is another than their folder’s name, which would be wrong once that is another', async () => {
    const { on, scene } = await lab({ [FILE]: model(LAMP, { title: 'Lamp' }) })
    const made = async (name, title) => scene((await acts.create(on, name, { ...EMPTY, title }, null)).slice('models/'.length)).title
    expect([await made('Desk lamp', 'Desk lamp'), await made('desk lamp', 'Desk Lamp!'), await made('Desk lamp', 'A lamp that nods')]).toEqual([undefined, undefined, 'A lamp that nods'])
    expect(scene(await acts.duplicate(on, 'models/lamp', null).then((path) => path.slice('models/'.length))).title).toBeUndefined()
  })

  it('are found by the folder they lie in, and the 3D files beside them that are not theirs', async () => {
    const { library } = await lab({ [FILE]: model(LAMP), 'models/lamp/lamp.glb': 'x', 'models/readme.txt': 'x', 'models/old/notes.json': '{}', 'public/car.glb': 'x', 'public/car.png': 'x' })
    expect(library.models.map((one) => one.path)).toEqual(['models/lamp'])
    expect(library.others.map((one) => one.path)).toEqual(['public/car.glb'])
    expect(library.exports(library.models[0]).map(({ path }) => path)).toEqual(['models/lamp/lamp.glb'])
    expect(library.freshPath('Lamp')).toBe('models/lamp-2')
  })
})

describe('the pictures of a project', () => {
  // noise is a picture in colours that no packing makes smaller, as light and bake write them.
  const noise = (size) => {
    const row = randomBytes(size * 4 * size)
    const lines = joined(Array.from({ length: size }, (_, y) => joined([Uint8Array.of(0), row.subarray(y * size * 4, (y + 1) * size * 4)])))
    return joined([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', [...long4(size), ...long4(size), 8, 6, 0, 0, 0]), chunk('IDAT', new Uint8Array(deflateSync(lines))), chunk('IEND', [])])
  }

  it('are read whole also above the 2 MB that the app reads at once, wherever they lie and as soon as they are written', async () => {
    const large = noise(800)
    expect(large.length).toBeGreaterThan(2.4 * 1024 * 1024)
    const many = Object.fromEntries(Array.from({ length: 2100 }, (_, i) => [`art/a ${String(i).padStart(4, '0')}.png`, 'x']))
    const { library, bridge, put } = await lab({ ...many, [FILE]: model(LAMP), 'art/wide sky.png': large })
    await bridge.files.put({ folder: 'models', path: 'lamp/textures/lamp #1.png', data: large })
    put('models/lamp/textures/small.png', noise(8))
    for (const [path, whole] of [['art/wide sky.png', large], ['models/lamp/textures/lamp #1.png', large]]) expect((await library.bytes(path)).length, path).toBe(whole.length)
    expect((await library.bytes('models/lamp/textures/small.png')).length).toBeGreaterThan(256)
    await expect(library.bytes('models/lamp/textures/none.png')).rejects.toMatchObject({ kind: 'unavailable' })
    const heights = new Heights((path) => library.bytes(path))
    expect(await heights.bring('art/wide sky.png')).toMatchObject({ width: 800, height: 800 })
  })
})
