// What a person picks in Design's list of layers.
import { afterEach, expect, it } from 'vitest'
import { Layers } from '../../../internal/extensions/builtin/design/view/layers.js'
import { studioOf } from './drawn-frame.js'

afterEach(() => document.body.replaceChildren())

it('a range goes from the row where it began, whichever was picked first, and from the first one when that is gone', async () => {
  const page = ['<p>Tea</p>', '']
  const { studio } = await studioOf({ home: page, cart: page, pay: page, done: page })
  const layers = new Layers(studio, document.body.appendChild(document.createElement('div')))
  layers.fresh()
  const ids = layers.rows().map((row) => row.id)
  expect(ids).toHaveLength(4)
  const picked = () => studio.picked.map(({ frame }) => frame)
  studio.pick([{ frame: ids[0] }, { frame: ids[2] }])
  layers.pick({ id: ids[3], range: true, from: ids[2] })
  expect(picked()).toEqual(ids.slice(2, 4))
  layers.pick({ id: ids[1], range: true, from: 'one that is gone' })
  expect(picked()).toEqual(ids.slice(1, 3))
})
