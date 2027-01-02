// What Model's page does with a project's models and 3D files: a file is looked at without a word being written, and
// taken apart on request; a model that gets another name stays before the person; and what comes late leaves them where
// they went.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { create, remove, rename } from '../../../extensions/model/doc/acts.js'
import { change, resized } from '../../../extensions/model/doc/edit.js'
import { Library } from '../../../extensions/model/doc/library.js'
import { find, readScene } from '../../../extensions/model/doc/scene.js'
import { Steps } from '../../../extensions/model/doc/steps.js'
import { boxAround, placed } from '../../../extensions/model/geo/build.js'
import { boxSize } from '../../../extensions/model/geo/vec.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { canUnpack, command, lined, unpackPicked } from '../../../extensions/model/view/commands.js'
import { listed } from '../../../extensions/model/view/carried.js'
import { bring, dropped, exportInto, exportTo, fileIn, folderLine, fresh, modelOf, projectMenu, removeModels } from '../../../extensions/model/view/files.js'
import { Inspector } from '../../../extensions/model/view/inspector.js'
import { Studio, YOU } from '../../../extensions/model/view/studio.js'
import { viewFile } from '../../../extensions/model/view/viewed.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { opened as openedInView } from './model-hand-kit.js'
import { built, project, serve, slow, worker } from './model-kit.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const text = (objects, more = {}) => `${JSON.stringify({ forge_model: 1, objects, ...more }, null, 2)}\n`
const cart = (more) => [
  { name: 'Bed', shape: 'box', size: [2, 0.2, 1], position: [0, 0.5, 0], material: 'Wood' },
  { name: 'Axle', position: [0.7, 0.3, 0], children: [{ name: 'Wheel', shape: 'cylinder', radius: 0.3, height: 0.1, rotation: [90, 0, 0], material: 'steel' }], ...more },
] // prettier-ignore
const LOOKS = { Wood: { color: '#8a5a33' }, steel: { color: '#c3c7cb', metalness: 1 } }
const ROLL = { roll: { length: 1, tracks: { Axle: { rotation: [[0, [0, 0, 0], 'linear'], [1, [0, 0, -360]]] } } } } // prettier-ignore
const file = async (objects, more = { materials: LOOKS, clips: ROLL }) => {
  const { scene } = readScene(text(objects, more))
  return glbOf(scene, await built(scene))
}
const LAMP = 'models/desk-lamp/scene.json'
const CART = 'assets/cart.glb'

let CARTED // the .glb of a cart that rolls
beforeAll(async () => {
  CARTED = await file(cart())
})
afterEach(() => vi.unstubAllGlobals())

// view stands in for the stage, which needs WebGL: it looks at the middle, and all in it is on the ground.
const view = () => {
  const calls = Object.fromEntries(['begin', 'end', 'update', 'changed', 'bring', 'meet', 'fit', 'lookThrough'].map((name) => [name, vi.fn()]))
  return { ...calls, step: 0.1, goal: { turn: 34, lift: 22, fov: 35, far: 4, target: [0, 0, 0] }, told: { turn: 34, lift: 22 }, world: { under: () => null }, middle: () => [0, 0, 0] }
}

async function opened(has = {}) {
  const lab = project({ [LAMP]: text([{ name: 'Foot', shape: 'box' }]), [CART]: CARTED, ...has })
  serve(lab)
  const toasts = []
  Object.assign(lab.bridge, { worker })
  lab.bridge.ui.toast = async ({ title, description }) => void toasts.push([title, description].filter(Boolean).join('. '))
  const studio = Object.assign(new Studio(lab.bridge), { stage: view() })
  await studio.start(SHOP)
  const picked = async () => {
    studio.sayPicked()
    return (await lab.bridge.store.get({ key: 'picked', scope: 'project' })).value
  }
  // other is another window on the project, or an AI's desk.
  const other = async () => {
    const [library, steps] = [new Library(lab.bridge), new Steps(lab.bridge)]
    await library.load()
    return { library, steps }
  }
  const boxed = async () => (await studio.builder.ready(studio.scene), boxAround(placed(studio.scene, studio.builder)))
  return { ...lab, studio, toasts, picked, other, boxed, wrote: () => lab.log.filter((one) => !one.startsWith('read ')) }
}
const names = (objects) => objects.map((one) => (one.children ? { [one.name]: names(one.children) } : one.name))
const close = (box, other) => ['min', 'max'].forEach((side) => box[side].forEach((n, i) => expect(n).toBeCloseTo(other[side][i], 4)))

describe('a 3D file of the project', () => {
  it('is looked at with its parts and its movements, and nothing is written', async () => {
    const { studio, wrote, picked, boxed } = await opened()
    await viewFile(studio, CART)
    expect([studio.place, studio.readOnly, studio.doc.path]).toEqual(['edit', true, CART])
    expect(names(studio.scene.objects)).toEqual(['Bed', { Axle: ['Wheel'] }])
    expect(Object.keys(studio.scene.clips)).toEqual(['roll'])
    expect((await boxed()).max[0]).toBeCloseTo(1, 5)
    studio.show({ objects: ['Axle', 'Nobody'], clip: 'roll' })
    expect([studio.picked, studio.clip, !!studio.playing]).toEqual([['Axle'], 'roll', true])
    expect(await picked()).toMatchObject({ place: 'file', file: CART, picked: ['Axle'], many: 1, clip: 'roll' })
    expect(studio.doc.looks(studio).map(({ name, objects }) => [name, objects])).toEqual([['Wood', ['Bed']], ['steel', ['Wheel']]])
    // What would change it says what to do instead; what is made beside it is.
    expect(() => studio.edit('Paint it', (scene) => ({ ...scene, objects: [] }))).toThrow('This is the file as it is: make a model of it to change something')
    await expect(bring(studio, listed([new File(['x'], 'x.glb')]))).rejects.toThrow('make a model of it')
    expect(wrote()).toEqual([])
    await fresh(studio, 'Untitled')
    expect(studio.doc.folder).toBe('models/untitled')
  })

  it('is followed while somebody works on it, and stays as it was while it does not read', async () => {
    const { studio, put, toasts } = await opened()
    await viewFile(studio, CART)
    put(CART, await file(cart().slice(0, 1), { materials: LOOKS }))
    await studio.reload()
    expect(names(studio.scene.objects)).toEqual(['Bed'])
    put(CART, CARTED.slice(0, 900))
    await studio.reload()
    expect(names(studio.scene.objects)).toEqual(['Bed'])
    expect(studio.doc.problems).toEqual([{ where: 'the file', message: expect.stringMatching(/^assets\/cart\.glb does not read: .*\. This is how it was before$/) }])
    put(CART, CARTED)
    await studio.reload()
    expect([names(studio.scene.objects), studio.doc.problems]).toEqual([['Bed', { Axle: ['Wheel'] }], []])
    expect(toasts).toEqual([])
    await studio.bridge.files.remove({ folder: '.', path: CART })
    await studio.reload()
    expect([studio.place, studio.doc, toasts]).toEqual(['wall', null, ['cart is not there any more']])
  })

  it('stays open while the app is too slow to list it, and is let go of once it is gone', async () => {
    const lab = await opened()
    const { studio, toasts, bridge } = lab
    await viewFile(studio, CART)
    const ends = slow(lab)
    await studio.reload()
    expect([studio.place, studio.doc?.path ?? studio.doc?.folder, toasts]).toEqual(['edit', CART, []])
    ends()
    await studio.reload()
    expect(studio.place).toBe('edit')
    await bridge.files.remove({ folder: '.', path: CART })
    await studio.reload()
    expect(studio.place).toBe('wall')
  })

  it('says in its pane why there is nothing to see, and names a file as it is written', async () => {
    const { studio, toasts } = await opened()
    vi.spyOn(studio.shelf, 'load').mockRejectedValue(new Error('the file has 8,640,000 points: 3,000,000 at most'))
    await viewFile(studio, CART)
    await studio.builder.ready(studio.scene)
    Object.assign(studio.stage.world, { nodes: new Map([['Bed', {}]]), count: () => ({ objects: 2, triangles: 0, points: 0 }), boxOf: () => ({ min: [1, 1, 1], max: [0, 0, 0] }) })
    Element.prototype.scrollTo = () => {} // jsdom has none
    const pane = document.createElement('div')
    new Inspector(studio, pane, {}, { more: vi.fn() }).draw()
    expect(pane.textContent).toContain('What is wrong')
    expect(pane.textContent).toContain('the file has 8,640,000 points: 3,000,000 at most')
    studio.fail(new Error('assets/cut.glb does not read: it is no 3D file'))
    studio.fail(new Error('there is no body in the file'))
    expect(toasts).toEqual(['assets/cut.glb does not read: it is no 3D file', 'There is no body in the file'])
  })

  it('says of a model in the same place which of its materials show without their pictures, and leads to them', async () => {
    const { studio } = await opened({ 'models/crate/scene.json': text([{ name: 'Lid', shape: 'box', material: 'Oak' }], { materials: { Oak: { map: 'art/oak.png' }, Ash: { map: 'art/ash.png' } } }), 'art/ash.png': 'x' })
    vi.stubGlobal('createImageBitmap', async () => { throw new Error('The source image could not be decoded.') }) // prettier-ignore
    await studio.open('models/crate')
    await studio.pictures.ready(studio.scene)
    Object.assign(studio.stage.world, { nodes: new Map([['Lid', {}]]), count: () => ({ objects: 1, triangles: 0, points: 0 }), boxOf: () => ({ min: [1, 1, 1], max: [0, 0, 0] }) })
    const pane = document.createElement('div')
    new Inspector(studio, pane, { of: () => null }, { more: vi.fn() }).draw()
    const wrong = [...pane.querySelectorAll('.wrongs li')]
    expect(wrong.map((one) => one.textContent)).toEqual(['OakIt shows without its picture: art/oak.png is not there', 'AshIt shows without its picture: art/ash.png cannot be read as a picture'])
    wrong[0].querySelector('button').click()
    expect([studio.pane, studio.look, studio.picked]).toEqual(['materials', 'Oak', []])
  })

  it('says on its card that it is on its way when it takes a while, and no more once it is there or somebody went elsewhere', async () => {
    const { studio } = await opened()
    const { bytesOf } = studio.shelf
    for (const [goes, open] of [[() => {}, CART], [() => fresh(studio, 'Untitled'), 'models/untitled']]) { // prettier-ignore
      studio.go('wall')
      studio.shelf.forget([CART])
      let come
      studio.shelf.bytesOf = (path) => new Promise((done) => (come = () => done(bytesOf(path))))
      const shown = viewFile(studio, CART)
      expect(studio.coming).toBeNull()
      await vi.waitFor(() => expect(studio.coming).toBe(CART))
      await goes()
      come()
      await shown
      expect([studio.coming, studio.doc.folder]).toEqual([null, open])
    }
  })

  it('becomes a model of its parts, on the ground and of a size that a thing has', async () => {
    const { studio, scene, steps, boxed } = await opened({ 'assets/deep.glb': await file(cart().map((one) => ({ ...one, position: [0, -400, 0], scale: [1000, 1000, 1000] }))) })
    await modelOf(studio, CART)
    expect([studio.doc.folder, studio.readOnly]).toEqual(['models/cart', false])
    // What it is made of comes along: one change of it is on all that have it.
    expect(scene('cart').objects[0]).toEqual({ name: 'Bed', position: [0, 0.5, 0], shape: 'file', file: CART, part: 'Bed', material: 'Wood' })
    expect(scene('cart').materials.Wood).toEqual(LOOKS.Wood)
    expect(scene('cart').clips.roll.tracks.Axle.rotation.at(-1)).toEqual([1, [0, 0, -360]])
    expect(studio.steps.list.map((one) => one.title)).toEqual(['New model: Cart'])
    await modelOf(studio, 'assets/deep.glb')
    expect(names(scene('deep').objects)).toEqual([{ Deep: ['Bed', { Axle: ['Wheel'] }] }])
    const { min, max } = await boxed()
    expect(min[1]).toBeCloseTo(0, 4)
    expect(Math.max(...boxSize({ min, max }))).toBeCloseTo(1, 4)
  })
})

describe('a 3D file in a model', () => {
  it('is taken apart where it stands, as one step', async () => {
    const { studio, text: says, boxed, toasts } = await opened()
    await studio.open('models/desk-lamp')
    const before = says(LAMP)
    await fileIn(studio, CART)
    expect(studio.picked).toEqual(['Cart'])
    expect(canUnpack(studio, studio.objects[0])).toBe(true)
    // Made smaller, on its foot, and moved: its parts are there as well.
    await studio.edit('Smaller', (scene) => ({ ...scene, objects: scene.objects.map((one) => (one.name === 'Cart' ? { ...one, size: 0.5, origin: 'bottom', position: [1, 0, 2], rotation: [0, 30, 0] } : one)) }))
    const was = await boxed()
    await unpackPicked(studio)
    expect(names(studio.scene.objects)).toEqual(['Foot', { Cart: [{ 'Cart parts': ['Bed', { Axle: ['Wheel'] }] }] }])
    expect(Object.keys(studio.scene.clips)).toEqual(['roll'])
    expect([...studio.open_]).toEqual(['Cart', 'Cart parts'])
    expect(toasts).toEqual(['Cart is a group of its parts now. It brought the movement roll and 2 materials.'])
    expect(studio.scene.materials).toMatchObject(LOOKS)
    close(await boxed(), was)
    for (let i = 0; i < 3; i++) await studio.back()
    expect(says(LAMP)).toBe(before)
  })

  it('and is not offered to be where it is all one piece', async () => {
    const { studio } = await opened({ 'assets/rock.glb': await file([{ name: 'Rock', shape: 'sphere' }], {}) })
    await studio.open('models/desk-lamp')
    await fileIn(studio, 'assets/rock.glb')
    expect(canUnpack(studio, studio.objects[0])).toBe(false)
    await expect(unpackPicked(studio)).rejects.toThrow('rock.glb is all one piece: there are no parts in it to take apart')
  })

  it('comes from the menu, as any other model of the project does, with its materials and movements', async () => {
    const { studio, toasts } = await opened({ 'models/cart/scene.json': text(cart(), { materials: LOOKS, clips: ROLL }) })
    await studio.open('models/desk-lamp')
    const menu = projectMenu(studio)
    expect(menu.map((one) => one?.title)).toEqual(['Cart', undefined, CART])
    await menu[0].run()
    await menu[2].run()
    expect(toasts).toEqual([])
    expect(names(studio.scene.objects)).toEqual(['Foot', { Cart: ['Bed', { Axle: ['Wheel'] }] }, 'Cart 2'])
    expect([Object.keys(studio.scene.materials), Object.keys(studio.scene.clips)]).toEqual([['Wood', 'steel'], ['roll']])
  })
})

describe('files that belong together', () => {
  const PLATE = { 'plate.obj': 'mtllib plate.mtl\no Plate\nusemtl Oak\nv 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 3 2\n', 'plate.mtl': 'newmtl Oak\nKd 0.8 0.4 0.2\nmap_Ke gone.png\n' }
  const some = (files, folder) => listed(Object.entries(files).map(([path, text]) => Object.assign(new File([text], path.split('/').pop()), folder ? { webkitRelativePath: `${folder}/${path}` } : {})))

  it('are one model with one .glb of it all, when they are let go of over the first page', async () => {
    const lab = await opened()
    const { studio, toasts, paths } = lab
    await dropped(studio, some(PLATE))
    expect([studio.doc.folder, studio.scene.objects.map(({ name, file }) => [name, file])]).toEqual(['models/plate', [['Plate', 'models/plate/parts/plate.glb']]])
    expect(paths().filter((path) => path.startsWith('models/plate/'))).toEqual(['models/plate/parts/plate.glb', 'models/plate/scene.json'])
    expect((await studio.shelf.load('models/plate/parts/plate.glb')).looks.Oak.color).toBe('#cc6633')
    expect(toasts).toEqual(['Not all of it came along. Left out: the picture gone.png.'])
  })

  it('come into the open model as one thing, which one undo takes away again', async () => {
    const { studio, paths } = await opened()
    await studio.open('models/desk-lamp')
    await bring(studio, some(PLATE), { at: [2, 0, 1] })
    expect(names(studio.scene.objects)).toEqual(['Foot', 'Plate'])
    await studio.back()
    expect([names(studio.scene.objects), paths().includes('models/desk-lamp/scene.json')]).toEqual([['Foot'], true])
  })

  it('lie beside one another when two are called the same, also where the first came in long ago', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 3, height: 2, close() {} }))
    const { studio, paths } = await opened({ 'models/desk-lamp/parts/poster.png': 'an old one' })
    await studio.open('models/desk-lamp')
    for (const text of ['a poster', 'another']) await bring(studio, listed([new File([text], 'poster.png')]))
    expect(paths().filter((path) => path.includes('/parts/'))).toEqual(['poster-2.png', 'poster-3.png', 'poster.png'].map((name) => `models/desk-lamp/parts/${name}`))
    expect(Object.values(studio.scene.materials).map(({ map }) => map)).toEqual(['models/desk-lamp/parts/poster-2.png', 'models/desk-lamp/parts/poster-3.png'])
  })

  it('come out of a folder alone, whatever else is in it', async () => {
    const { studio, scene, paths } = await opened()
    await dropped(studio, some({ ...PLATE, 'license.txt': 'yours', 'preview.png': 'x', 'more/cup.obj': PLATE['plate.obj'].replace('mtllib plate.mtl\n', '') }, 'old_plate'))
    expect(paths().filter((path) => /^models\/(?!desk-lamp)/.test(path))).toEqual(['cup/parts/cup.obj', 'cup/scene.json', 'plate/parts/plate.glb', 'plate/scene.json'].map((path) => `models/${path}`))
    await vi.waitFor(() => expect(names(scene('cup').objects)).toEqual(['Cup']))
    await expect(dropped(studio, some({ 'license.txt': 'yours' }, 'old_plate'))).rejects.toThrow('There is no 3D file, drawing or picture in it')
    await expect(dropped(studio, some({ 'license.txt': 'yours' }))).rejects.toThrow('license.txt is no 3D file')
  })

  it('are asked for in a line over the view, until the person chooses their folder or goes elsewhere', async () => {
    const { studio } = await opened()
    const line = document.createElement('div')
    const [choose, wrong] = [vi.fn(), await dropped(studio, some({ 'plate.mtl': '' })).catch((error) => error)]
    const wanted = () => (render(folderLine(studio), line), line.textContent.replace(/\s+/g, ' ').trim())
    expect([wrong.folder, wanted()]).toEqual([true, ''])
    studio.wanted = { why: wrong.message, went: studio.went, choose }
    expect(wanted()).toBe('plate.mtl is a part of a model: take it together with the .obj that names it, or the folder that they are in Choose the folder')
    await studio.open('models/desk-lamp')
    expect(wanted()).toBe('')
    studio.wanted.went = studio.went
    wanted()
    line.querySelector('.fd-key').click()
    expect([choose.mock.calls.length, studio.wanted, wanted()]).toEqual([1, null, ''])
  })
})

describe('files that change while they are open', () => {
  // A triangle of so many metres, as another program writes it: a .gltf, and its numbers beside it.
  const numbers = (size) => new Uint8Array(Float32Array.from([0, 0, 0, size, 0, 0, 0, size, 0]).buffer)
  const SIDE = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Side', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ uri: 'side.bin', byteLength: 36 }],
  })
  const FILE = 'assets/side.gltf'
  // sided is a model with it open. made waits for its body: what is wrong with it, or how wide it is.
  async function sided(has) {
    const lab = await opened({ [LAMP]: text([{ name: 'Side', shape: 'file', file: FILE }]), [FILE]: SIDE, ...has })
    const { studio } = lab
    const made = async () => {
      await studio.builder.ready(studio.scene)
      const { error, box } = studio.builder.of(studio.scene.objects[0], studio.scene)
      return error ?? boxSize(box)[0]
    }
    return { ...lab, made, comes: async (path, content) => (lab.put(path, content), await studio.reload()) }
  }

  it('have a body come once they are all there, and be another with each of them', async () => {
    const { studio, made, comes } = await sided()
    await studio.open('models/desk-lamp')
    expect(await made()).toBe('Side: assets/side.gltf needs side.bin, which is not there: add it, or save the model as one .glb file')
    const { update } = studio.stage
    for (const [path, content, wide] of [['assets/side.bin', numbers(1), 1], ['assets/side.bin', numbers(3), 3], [FILE, SIDE.replace('side.bin', 'gone.bin'), expect.stringContaining('needs gone.bin')], [FILE, SIDE, 3]]) {
      update.mockClear()
      await comes(path, content)
      expect([await made(), update.mock.calls.length > 0]).toEqual([wide, true])
    }
    update.mockClear()
    await comes('assets/other.bin', numbers(9)) // nothing here is made of it
    expect(update).not.toHaveBeenCalled()
  })

  it('have it come as well when one is written while the others are read', async () => {
    const { studio, made, comes } = await sided()
    const { bytesOf } = studio.shelf
    let late = null
    studio.shelf.bytesOf = async (path) => {
      const bytes = await bytesOf(path).catch((error) => error)
      if (path.endsWith('.bin') && !late) await (late = comes(path, numbers(2)))
      if (bytes instanceof Error) throw bytes
      return bytes
    }
    await studio.open('models/desk-lamp')
    expect(await made()).toBe(2)
  })

  it('are listed as they are now, also where an answer from before comes last', async () => {
    const { studio, bridge, comes } = await sided()
    const { list } = bridge.files
    let go
    const late = new Promise((done) => (go = done))
    bridge.files.list = async (what) => {
      const got = await list(what)
      await late
      return got
    }
    const first = studio.reload()
    bridge.files.list = list
    await comes('assets/new.glb', numbers(1))
    go()
    await first
    expect(studio.library.file('assets/new.glb')).toMatchObject({ kind: 'glb' })
  })

  it('are looked at as they are now, each with its materials', async () => {
    const { studio, comes } = await sided({ 'assets/plate.obj': 'mtllib plate.mtl\no Plate\nusemtl Oak\nv 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 3 2\n' })
    await viewFile(studio, 'assets/plate.obj')
    const colour = async () => (await studio.builder.ready(studio.scene), studio.doc.looks(studio).map(({ name, look }) => [name, look.color]))
    expect(studio.doc.left).toEqual(['the colours of plate.mtl'])
    for (const [said, is] of [['0.8 0.4 0.2', '#cc6633'], ['0.2 0.4 0.8', '#3366cc']]) {
      await comes('assets/plate.mtl', `newmtl Oak\nKd ${said}\n`)
      expect([await colour(), studio.doc.left]).toEqual([[['Oak', is]], []])
    }
  })
})

describe('a model that gets another name', () => {
  const at = ({ studio, toasts }) => [studio.place, studio.doc?.folder, studio.picked, toasts]

  it('stays before the person, and so it does when they take that back', async () => {
    const lab = await opened()
    const { studio, paths } = lab
    await studio.open('models/desk-lamp')
    studio.pick(['Foot'])
    const { doc } = studio
    await studio.act((on) => rename(on, 'models/desk-lamp', 'Reading lamp', YOU))
    expect(at(lab)).toEqual(['edit', 'models/reading-lamp', ['Foot'], []])
    expect([studio.doc === doc, [...studio.marked]]).toEqual([true, ['models/reading-lamp']])
    await studio.edit('Larger', (scene) => ({ ...scene, title: 'It' }))
    expect(lab.scene('reading-lamp').title).toBe('It')
    await studio.back()
    await studio.back()
    expect(at(lab)).toEqual(['edit', 'models/desk-lamp', ['Foot'], []])
    await studio.back(false)
    expect(at(lab)).toEqual(['edit', 'models/reading-lamp', ['Foot'], []])
    expect(paths()).toEqual([CART, 'models/reading-lamp/scene.json'])
  })

  it('from an AI too, whose note of it comes a moment later', async () => {
    const lab = await opened()
    const { studio, bridge, other } = lab
    await studio.open('models/desk-lamp')
    studio.pick(['Foot'])
    const { set } = bridge.store
    bridge.store.set = async (what) => (await new Promise((done) => setTimeout(done, 100)), set(what))
    const named = rename(await other(), 'models/desk-lamp', 'lamp', 'Claude')
    await vi.waitFor(() => expect(lab.has(LAMP)).toBe(false))
    await studio.reload()
    await named
    expect(at(lab)).toEqual(['edit', 'models/lamp', ['Foot'], []])
  })

  it('but one that somebody deletes is let go of, with a word; and what the person takes back or deletes themselves, without one', async () => {
    const lab = await opened()
    const { studio, other, toasts } = lab
    await studio.open('models/desk-lamp')
    await remove(await other(), ['models/desk-lamp'], 'Claude')
    await studio.reload()
    expect(at(lab)).toEqual(['wall', undefined, [], ['desk-lamp is not there any more']])
    await fresh(studio, 'Box')
    await studio.back()
    expect(at(lab)).toEqual(['wall', undefined, [], ['desk-lamp is not there any more']])
    toasts.length = 0
    await fresh(studio, 'Box')
    // The app tells of the file at any moment, also while the deletion is still on its way.
    await Promise.all([removeModels(studio, [studio.library.model('models/box')]), studio.reload()])
    await studio.reload()
    expect(at(lab)).toEqual(['wall', undefined, [], ['Box is gone. Undo brings back what was there.']])
    await studio.back()
    expect([studio.place, [...studio.marked]]).toEqual(['wall', ['models/box']])
  })
})

describe('a model that a page or a game shows', () => {
  const GAME = 'assets/models/desk-lamp.glb'
  const where = ({ library }) => library.exports({ path: 'models/desk-lamp' }).map(({ path }) => path)

  it('is written where the project has its models, and there again each time after that', async () => {
    const { studio, toasts, bridge } = await opened()
    await studio.open('models/desk-lamp')
    const asked = []
    bridge.ui.prompt = async (question) => (asked.push(question.value), { value: 'assets/models' })
    await exportTo(studio)
    // What it asks with is the folder of a 3D file that the project has.
    expect([asked, where(studio), studio.library.others.map(({ path }) => path)]).toEqual([['assets/desk-lamp.glb'], [GAME], [CART]])
    expect(toasts.at(-1)).toMatch(/^desk-lamp\.glb is in the project\. assets\/models\/desk-lamp\.glb, \d+ KB$/)
    const older = () => studio.library.exports({ path: 'models/desk-lamp' }).filter((file) => studio.library.isOlder(file, studio.doc.text)).map(({ path }) => path)
    expect(older()).toEqual([])
    await studio.doc.change('Foot: Size', null, (scene) => change(scene, 'Foot', { size: [2, 1, 1] }))
    expect(older()).toEqual([GAME])
    await exportInto(studio)
    expect([older(), where(studio)]).toEqual([[], [GAME]])
  })

  it('is known by its file wherever somebody moves that, and with another name too', async () => {
    const { studio, bridge, put } = await opened()
    await studio.open('models/desk-lamp')
    await exportInto(studio)
    expect(where(studio)).toEqual(['models/desk-lamp/desk-lamp.glb'])
    const own = { folder: 'models', path: 'desk-lamp/desk-lamp.glb' }
    put('public/lamp.glb', (await bridge.files.read(own)).data)
    await bridge.files.remove(own)
    await studio.reload()
    expect(where(studio)).toEqual(['public/lamp.glb'])
    const to = await studio.act((on) => rename(on, 'models/desk-lamp', 'torch', YOU))
    const [file, ...others] = studio.library.exports({ path: to })
    expect([file.path, others, studio.library.isOlder(file, studio.doc.text)]).toEqual(['public/lamp.glb', [], false])
    await studio.back()
    expect(where(studio)).toEqual(['public/lamp.glb'])
  })

  it('goes over no copy that somebody made, and says so', async () => {
    const { studio, bridge, put, toasts } = await opened()
    await studio.open('models/desk-lamp')
    await exportInto(studio)
    const own = 'models/desk-lamp/desk-lamp.glb'
    const copies = ['archive/{old}/desk-lamp.glb', 'models/desk-lamp/desk-lamp-old.glb']
    const read = async (path) => (await bridge.files.read({ folder: path.split('/')[0], path: path.split('/').slice(1).join('/') })).data
    const first = await read(own)
    for (const path of copies) put(path, first)
    await studio.reload()
    expect([where(studio), studio.library.copiesOf({ path: 'models/desk-lamp' }), studio.library.others.map(({ path }) => path)]).toEqual([[copies[0], copies[1], own], copies, [CART]])
    await studio.doc.change('Foot: Size', null, (scene) => change(scene, 'Foot', { size: [2, 1, 1] }))
    await exportInto(studio)
    expect(toasts.at(-1)).toMatch(/^desk-lamp\.glb is in the project\. models\/desk-lamp\/desk-lamp\.glb, \d+ KB\. archive\/\{old\}\/desk-lamp\.glb, models\/desk-lamp\/desk-lamp-old\.glb, copies that somebody made of it, stay as they were\.$/)
    expect([await read(own), await read(copies[0]), await read(copies[1])].map((bytes) => String(bytes) === String(first))).toEqual([false, true, true])
    // They are still told from it once it has another name, and one that the person says is written from then on.
    const to = await studio.act((on) => rename(on, 'models/desk-lamp', 'torch', YOU))
    expect(studio.library.copiesOf({ path: to })).toEqual([copies[0]])
    bridge.ui.prompt = async () => ({ value: copies[0] })
    await exportTo(studio)
    expect([studio.library.copiesOf({ path: to }), studio.library.goesTo({ path: to, name: 'torch' })]).toEqual([[], [copies[0], 'models/torch/torch.glb']])
  })

  it('goes over no other file without a word', async () => {
    const { studio, bridge } = await opened()
    await studio.open('models/desk-lamp')
    const asked = []
    bridge.ui.prompt = async () => ({ value: CART })
    bridge.ui.confirm = async ({ title }) => (asked.push(title), { confirmed: false })
    expect([await exportTo(studio), asked, where(studio)]).toEqual([null, ['Write over cart.glb?'], []])
    bridge.ui.prompt = async () => ({ value: '../cart.glb' })
    await expect(exportTo(studio)).rejects.toThrow('../cart.glb is not in the project.')
  })
})

describe('a person who goes on before the answer comes', () => {
  // late holds what is read of 3D files back until it is let go.
  const late = ({ studio }) => {
    let go
    const held = new Promise((done) => (go = done))
    const { bytes } = studio.library
    studio.library.bytes = async (...of) => (await held, bytes.apply(studio.library, of))
    return go
  }

  it.each([
    ['looks at a file', (studio) => viewFile(studio, CART), 0],
    ['makes a model of one', (studio) => modelOf(studio, CART), 1],
    ['puts one into a model', (studio) => fileIn(studio, CART), 0],
    ['lets one go over a model', (studio) => bring(studio, listed([new File([CARTED], 'cart.glb')])), 0],
  ])('%s, and stays where they went', async (_, does, made) => {
    const lab = await opened({ 'models/box/scene.json': text([{ name: 'Box', shape: 'box' }]) })
    const { studio, scene, paths } = lab
    await studio.open('models/desk-lamp')
    const go = late(lab)
    const did = does(studio)
    await studio.open('models/box')
    go()
    await did
    expect(studio.doc.folder).toBe('models/box')
    expect([names(scene('box').objects), names(scene('desk-lamp').objects)]).toEqual([['Box'], ['Foot']])
    expect(paths().filter((path) => path.endsWith('scene.json'))).toHaveLength(2 + made)
  })

  it('marks a model while an undo is still written, and that one stays marked', async () => {
    const lab = await opened({ 'models/box/scene.json': text([{ name: 'Box', shape: 'box' }]) })
    const { studio } = lab
    const gone = async () => {
      for (const path of ['models/box', 'models/desk-lamp']) await studio.act((on) => remove(on, [path], YOU))
      studio.mark([])
    }
    await gone()
    await studio.back()
    const did = studio.back()
    studio.mark(['models/desk-lamp'])
    await did
    expect([studio.library.models.length, [...studio.marked]]).toEqual([2, ['models/desk-lamp']])
    // Two presses one after the other are no marking: what the last one brought back is marked.
    await gone()
    await Promise.all([studio.back(), studio.back()])
    expect([studio.library.models.length, [...studio.marked]]).toEqual([2, ['models/box']])
  })

  it('takes a name back while the model still gets it, and has the one with the old name marked', async () => {
    const { studio, bridge, paths } = await opened({ 'models/box/scene.json': text([{ name: 'Box', shape: 'box' }]) })
    const { list } = bridge.files
    const named = () => studio.act((on) => rename(on, 'models/box', 'Crate', YOU), (to) => [to])
    await Promise.all([named(), studio.back()])
    expect([...studio.marked]).toEqual(['models/box'])
    // The page reads which models there are after each of the two. Here what it reads after the first comes last.
    let go
    const late = new Promise((done) => (go = done))
    bridge.files.list = async (what) => (await late, list(what))
    const did = named()
    await vi.waitFor(() => expect(paths()).toContain('models/crate/scene.json'))
    bridge.files.list = list
    await studio.back()
    expect([...studio.marked]).toEqual(['models/box'])
    go()
    await did
    expect([paths().includes('models/box/scene.json'), [...studio.marked]]).toEqual([true, ['models/box']])
  })

  it('lets several files go over the wall, and leaves', async () => {
    const lab = await opened()
    const { studio, paths } = lab
    const go = late(lab)
    const did = dropped(studio, listed([new File([CARTED], 'one.glb'), new File([CARTED], 'two.glb')]))
    await vi.waitFor(() => expect(studio.doc?.folder).toBe('models/one'))
    studio.go('wall')
    go()
    await did
    expect([studio.place, paths().includes('models/two/scene.json')]).toEqual(['wall', false])
  })
})

it('what somebody wishes to have shown is looked up, and passed over where it is not there', async () => {
  const { studio } = await opened({ 'models/view/scene.json': text([{ name: 'Foot', shape: 'box' }, { name: 'Eye', camera: true }]) })
  await studio.open('models/view')
  const { stage } = studio
  studio.show({ objects: 'Foot', clip: 'constructor', view: { turn: 400, lift: 'x' } })
  expect([studio.picked, studio.clip]).toEqual([['Foot'], null])
  expect(stage.fit).toHaveBeenLastCalledWith(['Foot'], { turn: 40 })
  studio.show({ objects: [null, 7], view: 'Foot' })
  studio.show({ view: 'constructor' })
  expect(stage.lookThrough).not.toHaveBeenCalled()
  studio.show({ view: 'Eye' })
  expect(stage.lookThrough).toHaveBeenCalledWith('Eye')
  expect(stage.fit).toHaveBeenCalledTimes(1)
})

describe('a thing that is worked on by its handles', () => {
  it('has the size that it is given, whatever its form says its size with, beside what bones and forms call a strength', async () => {
    const { studio } = await opened({
      'models/mast/scene.json': text([
        { name: 'Mast', shape: 'cylinder', radius: 0.1, height: 2 },
        { name: 'Face', shape: 'sphere', forms: { smile: { value: 0.2, moves: [] } } },
      ]),
    })
    await studio.open('models/mast')
    const mast = (scene) => find(scene, 'Mast').object
    const taller = studio.placed(studio.scene, 'Mast', { position: [0, 1, 0], ...resized(mast(studio.scene), [1, 1.5, 1]) })
    expect(mast(taller)).toMatchObject({ height: 3, radius: 0.1, position: [0, 1, 0] })
    expect(find(studio.placed(taller, 'Face', { 'form smile': 0.7 }), 'Face').object.forms.smile.value).toBe(0.7)
  })

  it('stands on the ground with its lowest point, and lies in line by where it ends, however it is turned', async () => {
    const leant = { shape: 'cylinder', radius: 0.5, height: 0.1, rotation: [0, 0, 45] } // the corners of its box reach lower than it does
    const { studio, rest } = await openedInView([{ name: 'Coin', ...leant, position: [0, 2, 0] }, { name: 'Ball', shape: 'icosphere', detail: 5, radius: 0.25, rotation: [30, 40, 50], position: [1, 1, 0] }])
    const end = async (name, side, axis) => (await studio.builder.ready(studio.scene), boxAround(placed(studio.scene, studio.builder).filter(({ object }) => object.name === name))[side][axis])
    studio.pick(['Coin', 'Ball'])
    await command('ground').run(studio)
    await rest()
    expect([await end('Coin', 'min', 1), await end('Ball', 'min', 1)]).toEqual([expect.closeTo(0, 4), expect.closeTo(0, 4)])
    lined(studio, 0, -1)
    expect(await end('Coin', 'min', 0)).toBeCloseTo(await end('Ball', 'min', 0), 4)
  })

  it('keeps the materials of its parts when it becomes one body, and takes that of the first when it is cut from it', async () => {
    const wood = { wood: { color: '#aa7744' }, iron: { color: '#777777' } }
    const { studio } = await openedInView([{ name: 'Plate', shape: 'box', material: 'wood' }, { name: 'Boss', shape: 'sphere', material: 'iron' }, { name: 'Peg', shape: 'box', material: 'wood' }], { materials: wood })
    const joined = (names, how) => {
      studio.pick(names)
      command(how).run(studio)
      return find(studio.scene, studio.picked[0]).object
    }
    const all = joined(['Plate', 'Boss'], 'union')
    expect([all.join, all.material, ...all.children.map(({ material }) => material)]).toEqual(['union', undefined, 'wood', 'iron'])
    await studio.back()
    expect(joined(['Plate', 'Peg'], 'union').material).toBe('wood')
    await studio.back()
    expect(joined(['Plate', 'Boss'], 'subtract').material).toBe('wood')
  })
})
