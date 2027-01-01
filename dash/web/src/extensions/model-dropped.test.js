// What a brush that sculpts presses in, as a person chooses it in Model's own page: off the shelf by its name, and by letting go of a
// picture file over the body.
import { expect, it, vi } from 'vitest'
import { openPage, SHOP } from './folder-away.js'
import { project, worker } from './model-kit.js'
import { letter, pngOf } from './model-picture-kit.js'
import { until } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

it('has the brush stamp a picture of the shelf, picked by its name, and one that is let go of over the body', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}) // three.js, where there is no WebGL
  const lab = project({
    'models/cup/scene.json': '{"forge_model": 1, "objects": [{"name": "Body", "shape": "sphere", "radius": 0.5, "modifiers": [{"kind": "remesh", "edge": 0.05}]}]}\n',
    'models/shelf/tips/old-scar.json': JSON.stringify({ forge_shelf: 1, name: 'Old scar', tip: { file: 'textures/scar.png' } }),
    'textures/scar.png': pngOf(16, 16, letter),
  })
  await openPage({ kit, id: 'model', page: '../extensions/model/index.html', load: () => import('../../../extensions/model/main.js'), lab, project: SHOP, more: { worker } })
  const { studio } = window.model
  await until(() => expect(studio.library?.models).toHaveLength(1))
  await studio.open('models/cup')
  await studio.builder.ready(studio.scene)
  studio.pick(['Body'])
  studio.ways.go('sculpt')
  studio.ways.change({ brush: 'stamp' })
  const menu = vi.fn()
  Object.assign(studio.bridge, { menu })
  const key = await vi.waitFor(() => {
    const found = document.querySelector('#tray .tip-key')
    expect(found?.textContent).toContain('Choose a picture')
    return found
  })
  await until(() => expect(studio.stock.list('tips').some(({ name }) => name === 'Old scar')).toBe(true))
  const opened = async () => {
    menu.mockClear()
    key.click()
    await until(() => expect(menu).toHaveBeenCalled())
    return menu.mock.lastCall[1]
  }
  ;(await opened()).find((one) => one?.title === 'Old scar').run()
  const own = studio.ways.set.sculpt
  expect([own.brush, own.file]).toEqual(['stamp', 'textures/scar.png'])

  // One that comes into the project while the page is open can be chosen too, before the app has told of it, and one that went no more.
  const titles = async () => (await opened()).map((one) => one?.title)
  expect(await titles()).not.toContain('textures/ring.png')
  lab.put('textures/ring.png', pngOf(16, 16, letter))
  expect(await titles()).toContain('textures/ring.png')
  await lab.bridge.files.remove({ folder: '.', path: 'textures/ring.png' })
  expect(await titles()).not.toContain('textures/ring.png')
  // Once the app tells of one, all that lists pictures has it.
  lab.put('textures/dot.png', pngOf(16, 16, letter))
  await lab.emit('files.changed', { folder: '.', paths: ['textures/dot.png'] })
  await until(() => expect(studio.images).toContain('textures/dot.png'))

  // Let go of over the view while another brush is in the hand.
  studio.ways.change({ brush: 'clay' })
  const file = new File([pngOf(16, 16, letter)], 'rivet.png', { type: 'image/png' })
  const carried = (type) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clientX: 5, clientY: 5, dataTransfer: { types: ['Files'], files: [file], items: [{ type: 'image/png', webkitGetAsEntry: () => null }] } })
  const view = document.getElementById('view')
  view.dispatchEvent(carried('dragover'))
  view.dispatchEvent(carried('drop'))
  await until(() => expect(own.file).toMatch(/^models\/cup\/.*rivet\.png$/))
  expect([own.brush, studio.ways.told]).toEqual(['stamp', 'Press where it shall be, and drag to turn and size it'])
  expect(lab.has(own.file)).toBe(true)
  expect(studio.scene.objects).toHaveLength(1) // no sheet with it on, as it is while whole objects are worked on
})
