// The picture of a material: it comes from the project, and where other extensions are there, one makes it from words and
// others open it. The menu is the app's, so a stand-in keeps what it was asked to show.
import { afterEach, expect, it, vi } from 'vitest'
import { AboutLook } from '../../../extensions/model/view/about-look.js'
import { Balls } from '../../../extensions/model/view/balls.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { project, serve } from './model-kit.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { menuItems } from '../lib/extension-menu'
import { Texture } from '../../../extensions/model/vendor/three.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const IMAGINE = { id: 'imagine', title: 'Imagine', icon: 'image' }
const STUDIO = { id: 'svg', title: 'SVG Studio', icon: 'pen-tool' }
const CRATE = { forge_model: 1, objects: [{ name: 'Crate', shape: 'box', material: 'Old oak' }, { name: 'Lid', shape: 'box' }], materials: { 'Old oak': { color: '#8a5a33' } } }

afterEach(() => vi.unstubAllGlobals())

// opened is the pane of a material, or of an object that has none; lines() presses on its picture and gives the menu.
async function opened({ there = () => [], object = null, pictures = ['art/oak.png'] } = {}) {
  const lab = project({ 'models/crate/scene.json': JSON.stringify(CRATE), ...Object.fromEntries(pictures.map((path) => [path, 'a picture'])) })
  serve(lab)
  const [menus, went, said] = [[], [], []]
  Object.assign(lab.bridge.ui, { openers: async (who) => ({ openers: await there(who) }), open: async (to) => void went.push(to), toast: async ({ title }) => void said.push(title) })
  lab.bridge.menu = async (at, items) => void menus.push(items)
  const el = document.createElement('div')
  const studio = new Studio(lab.bridge, { draw: () => render(object ? looks.ofObjects(studio.scene.objects.filter((one) => one.name === object)) : looks.page('Old oak'), el) })
  const looks = new AboutLook(studio, { of: () => null })
  Object.assign(studio, { stage: { begin() {}, end() {}, update() {}, changed() {}, bring() {} } })
  await studio.start(SHOP)
  await studio.open('models/crate')
  const lines = async () => {
    studio.now()
    el.querySelector('[aria-haspopup=menu].wide-key').click()
    const count = menus.length
    await vi.waitFor(() => expect(menus.length).toBe(count + 1))
    return menus.at(-1)
  }
  return { ...lab, studio, el, lines, went, said }
}
const titles = (items) => items.map((one) => one && `${one.checked ? '✓ ' : ''}${one.title}`)

it('is one of the project’s, or none', async () => {
  const { lines, scene } = await opened()
  const items = await lines()
  expect(titles(items)).toEqual(['✓ None', null, 'art/oak.png'])
  await items[2].run()
  await vi.waitFor(() => expect(scene('crate').materials['Old oak'].map).toBe('art/oak.png'))
  expect(titles(await lines())).toEqual(['None', null, '✓ art/oak.png'])
  const bare = await opened({ pictures: [] })
  expect(titles(await bare.lines())).toEqual(['✓ None', null, 'No .png, .jpg or .webp in the project'])
})

it('takes the colour that a hand drags for a thing without a material, and keeps what shows as the hand leaves it', async () => {
  const { el, studio, scene } = await opened({ object: 'Lid' })
  studio.now()
  const to = (kind, value) => el.querySelector('fd-color').dispatchEvent(new CustomEvent(kind, { detail: { value } }))
  for (const color of ['#223344', '#556677', '#8899aa']) {
    to('input', color)
    studio.now()
    expect(studio.scene.materials['Lid material']).toEqual({ color })
  }
  expect(Object.keys(scene('crate').materials)).toEqual(['Old oak'])
  to('change', '#8899aa')
  await vi.waitFor(() => expect(scene('crate').materials).toEqual({ ...CRATE.materials, 'Lid material': { color: '#8899aa' } }))
  expect(scene('crate').objects[1].material).toBe('Lid material')
  expect(studio.doc.undoes.title).toBe('Material of Lid')
})

it('shows on the small ball of its material as soon as it is there, before all others, and so does another one', async () => {
  const drawn = []
  const oak = { color: '#ffffff', map: 'art/oak.png' }
  const pictures = { wrong: new Map(), now: null, texture: () => pictures.now }
  const comes = (name) => (pictures.wrong.set('art/oak.png', name ? null : 'art/oak.png is not there'), (pictures.now = name && Object.assign(new Texture(), { uuid: name })))
  const picture = (world) => {
    const [{ color, map }] = world.looks.values()
    const what = map?.uuid ?? `#${color.getHexString()}`
    return drawn.push(what), { toDataURL: () => what } // prettier-ignore
  }
  const balls = new Balls({ studio: { pictures, builder: {} }, painter: { colours: {}, patch() {}, picture } }, () => {})
  const plain = ['#112233', '#445566'].map((color) => ({ color }))
  const shows = (...looks) => looks.map(balls.of)
  expect(shows(...plain, oak)).toEqual([null, null, null])
  comes('oak 1')
  expect(shows(oak)).toEqual([null])
  await vi.waitFor(() => expect(drawn).toEqual(['oak 1', '#112233', '#445566']))
  expect(shows(oak, ...plain)).toEqual(drawn)
  comes('oak 2')
  expect(shows(oak)).toEqual(['oak 1']) // until the next is drawn
  await vi.waitFor(() => expect(shows(oak)).toEqual(['oak 2']))
  comes(null)
  shows(oak)
  await vi.waitFor(() => expect(shows(oak)).toEqual(['#ffffff']))
  expect(drawn).toHaveLength(5)
})

it('is said to be missing where it is, until it is there', async () => {
  vi.stubGlobal('createImageBitmap', async () => ({}))
  const { studio, el, put } = await opened()
  const said = async () => (await vi.waitFor(() => expect(studio.pictures.wrong.size).toBe(1)), studio.now(), el.querySelector('.wrong')?.textContent)
  await studio.edit('A picture', (one) => ({ ...one, materials: { 'Old oak': { map: 'art/gone.png' } } }))
  studio.pictures.texture('art/gone.png') // as the view does
  expect(await said()).toBe('art/gone.png is not there')
  put('art/gone.png', 'it is back')
  await studio.reload()
  studio.pictures.texture('art/gone.png')
  await vi.waitFor(async () => expect(await said()).toBeUndefined())
})

it('is made in Imagine, or opened elsewhere, where these are there', async () => {
  const there = vi.fn(({ file }) => (file ? [IMAGINE, STUDIO] : [IMAGINE]))
  const { lines, went, studio } = await opened({ there })
  const first = await lines()
  expect(titles(first).slice(3)).toEqual([null, 'Make one in Imagine'])
  await first.at(-1).run()
  expect(went.pop()).toEqual({ extension: 'imagine', panel: 'imagine', context: { words: 'A texture of old oak, seen straight on, in even light' } })
  await studio.edit('A picture', (one) => ({ ...one, materials: { 'Old oak': { map: 'art/oak.png' } } }))
  const then = await lines()
  expect(titles(then).slice(3)).toEqual([null, 'Make one in Imagine', 'Open in Imagine', 'Open in SVG Studio'])
  expect(there).toHaveBeenCalledWith({ file: 'art/oak.png' })
  await then.at(-1).run()
  expect(went.pop()).toEqual({ file: 'art/oak.png', with: 'svg' })
})

it('is for what is picked, where that has no material yet', async () => {
  const { lines, went } = await opened({ there: ({ file }) => (file ? [] : [IMAGINE]), object: 'Lid' })
  await (await lines()).at(-1).run()
  expect(went.pop().context.words).toBe('A texture of lid, seen straight on, in even light')
})

it('is there also in an app that cannot say who else is', async () => {
  const { lines, said } = await opened({ there: () => Promise.reject(new Error('no such method')) })
  expect(titles(await lines())).toEqual(['✓ None', null, 'art/oak.png'])
  expect(said).toEqual([])
})

// The app refuses a menu of more than a hundred entries, those of its submenus counted as well, and nothing opens then.
const sent = (entries) => entries.map((one, i) => (one ? { ...one, id: `${i}`, items: one.items && sent(one.items) } : { separator: true }))

it('has a menu of materials that the app takes, however many a model has, and a way to all of them', async () => {
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`Paint ${i}`, { color: '#8a5a33' }]))
  const { studio, el } = await opened({ object: 'Crate' })
  await studio.edit('More paints', (scene) => ({ ...scene, materials: { ...scene.materials, ...many } }))
  studio.now()
  const menus = []
  studio.bridge.menu = async (at, items) => void menus.push(items)
  studio.shows = vi.fn()
  el.querySelector('.pick-look').click()
  const [items] = menus
  expect(menuItems(sent(items))).toHaveLength(items.length)
  expect(titles(items)).toContain('✓ Old oak')
  await items.find((one) => one?.title === 'All of them, with pictures').run()
  expect(studio.shows).toHaveBeenCalledWith('materials')
  await items.find((one) => one?.title === 'Metal').items.find(({ title }) => title === 'brass').run()
  await vi.waitFor(() => expect(studio.scene.objects[0].material).toBe('brass'))
})
