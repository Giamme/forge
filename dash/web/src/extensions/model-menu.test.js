// The menu over Model's view: what was copied comes in with the app's own Paste, which alone has the clipboard's text. And
// the key over it that says from where you look.
import { expect, it } from 'vitest'
import { Bar } from '../../../extensions/model/view/bar.js'
import { copied } from '../../../extensions/model/view/commands.js'
import { paste } from '../../../extensions/model/view/files.js'
import { objectMenu } from '../../../extensions/model/view/menu.js'
import { studioOf } from './model-kit.js'

const lamp = () => studioOf([{ name: 'Foot', shape: 'box' }, { name: 'Bulb', shape: 'sphere' }])

it('gives a part of a model again, over what is picked and over nothing', async () => {
  const studio = await lamp()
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

it('says from where you look, in full in its tip, and marks a long name, which a narrow bar leaves out', async () => {
  const studio = await lamp()
  const bar = new Bar(studio, document.createElement('div'), { opened: () => false, add() {} })
  const look = (stage) => {
    Object.assign(studio.stage, stage)
    bar.draw()
    const key = bar.el.querySelector('button[aria-label^="From where you look"]')
    const name = key.querySelector('span')
    return [key.dataset.tip, name.textContent, name.hasAttribute('data-long')]
  }
  expect(look({ eye: { state: { turn: 34, lift: 22 } } })).toEqual(['From where you look', '', false])
  expect(look({ eye: { state: { turn: 90, lift: 0 } } })).toEqual(['From where you look: Right', 'Right', false])
  expect(look({ through: 'From the boat' })).toEqual(['From where you look: From the boat', 'From the boat', true])
})
