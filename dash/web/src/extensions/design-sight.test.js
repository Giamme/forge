// What the browser scrolls to on the canvas because it has the focus: a note, or the name of a frame, that was out of sight.
import { expect, it } from 'vitest'
import { Canvas } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'

it('has the whole canvas go there, and not what lies over the frames alone', async () => {
  drawsInJsdom()
  const { studio } = await studioOf({ home: ['<p>Tea</p>'] })
  const canvas = (studio.canvas = new Canvas(studio, document.body.appendChild(document.createElement('div'))))
  canvas.stage.set({ x: 10, y: 20 })
  for (const el of [canvas.layer, canvas.el]) {
    el.scrollTo = (x, y) => Object.assign(el, { scrollLeft: x, scrollTop: y })
    el.scrollTo(100, 5)
    el.dispatchEvent(new Event('scroll'))
    expect([el.scrollLeft, el.scrollTop]).toEqual([0, 0])
  }
  expect(canvas.stage.at).toMatchObject({ x: -190, y: 10 })
  canvas.stage.stop()
})
