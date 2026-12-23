// The menu over Model's view: what was copied comes in with the app's own Paste, which alone has the clipboard's text.
import { expect, it, vi } from 'vitest'
import { copied } from '../../../extensions/model/view/commands.js'
import { paste } from '../../../extensions/model/view/files.js'
import { objectMenu } from '../../../extensions/model/view/menu.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { project, serve } from './model-kit.js'

const LAMP = JSON.stringify({ forge_model: 1, objects: [{ name: 'Foot', shape: 'box' }, { name: 'Bulb', shape: 'sphere' }] })

it('gives a part of a model again, over what is picked and over nothing', async () => {
  const lab = project({ 'models/lamp/scene.json': LAMP })
  serve(lab)
  const stage = Object.fromEntries(['begin', 'end', 'update', 'changed', 'bring', 'fit'].map((name) => [name, vi.fn()]))
  const studio = Object.assign(new Studio(lab.bridge), { stage: { ...stage, eye: { state: {} } } })
  await studio.start({ id: 'shop', name: 'Shop', root: '/' })
  await studio.open('models/lamp')
  const on = { ask() {}, rename() {}, paste: (text) => paste(studio, text) }
  studio.pick(['Bulb'])
  const part = copied(studio)
  for (const picked of [['Bulb'], []]) {
    studio.pick(picked)
    const entries = objectMenu(studio, on).filter((one) => one?.paste)
    expect(entries).toEqual([{ paste: true, disabled: false, run: expect.any(Function) }])
    await entries[0].run(part)
  }
  expect(studio.scene.objects.map((one) => one.name)).toEqual(['Foot', 'Bulb', 'Bulb 2', 'Bulb 3'])
})
