// The picture of a material: it comes from the project, and where other extensions are there, one makes it from words and
// others open it. The menu is the app's, so a stand-in keeps what it was asked to show.
import { afterEach, expect, it, vi } from 'vitest'
import { AboutLook } from '../../../extensions/model/view/about-look.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { project, serve } from './model-kit.js'
import { render } from '../../../internal/extensions/kit/html.js'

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
