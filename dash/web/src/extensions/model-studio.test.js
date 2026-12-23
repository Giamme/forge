// What Model's page does with a project's models and 3D files: a file is looked at without a word being written, and
// taken apart on request; a model that gets another name stays before the person; and what comes late leaves them where
// they went.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { create, remove, rename } from '../../../extensions/model/doc/acts.js'
import { Library } from '../../../extensions/model/doc/library.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Steps } from '../../../extensions/model/doc/steps.js'
import { boxAround, placed } from '../../../extensions/model/geo/build.js'
import { boxSize } from '../../../extensions/model/geo/vec.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { canUnpack, unpackPicked } from '../../../extensions/model/view/commands.js'
import { bring, dropped, fileIn, fresh, modelOf, projectMenu } from '../../../extensions/model/view/files.js'
import { Inspector } from '../../../extensions/model/view/inspector.js'
import { Studio, YOU } from '../../../extensions/model/view/studio.js'
import { viewFile } from '../../../extensions/model/view/viewed.js'
import { built, project, serve, worker } from './model-kit.js'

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
    await expect(bring(studio, [new File(['x'], 'x.glb')])).rejects.toThrow('make a model of it')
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

  it('says on its card that it is on its way when it takes a while, and no more once it is there or somebody went elsewhere', async () => {
    const { studio } = await opened()
    const { bytesOf } = studio.shelf
    for (const [goes, open] of [[() => {}, CART], [() => fresh(studio, 'Untitled'), 'models/untitled']]) { // prettier-ignore
      studio.go('wall')
      studio.shelf.forget(CART)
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

  it('but one that somebody deletes is let go of, with a word; and what the person takes back themselves, without one', async () => {
    const lab = await opened()
    const { studio, other } = lab
    await studio.open('models/desk-lamp')
    await remove(await other(), ['models/desk-lamp'], 'Claude')
    await studio.reload()
    expect(at(lab)).toEqual(['wall', undefined, [], ['desk-lamp is not there any more']])
    await fresh(studio, 'Box')
    await studio.back()
    expect(at(lab)).toEqual(['wall', undefined, [], ['desk-lamp is not there any more']])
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
    ['lets one go over a model', (studio) => bring(studio, [new File([CARTED], 'cart.glb')]), 0],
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

  it('lets several files go over the wall, and leaves', async () => {
    const lab = await opened()
    const { studio, paths } = lab
    const go = late(lab)
    const did = dropped(studio, [new File([CARTED], 'one.glb'), new File([CARTED], 'two.glb')])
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
