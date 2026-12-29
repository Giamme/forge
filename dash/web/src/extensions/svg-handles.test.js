// The handles around what is picked in SVG Studio: of a shape that is a few pixels high they stand around it.
import { expect, test } from 'vitest'
import { render, svg } from '../../../internal/extensions/kit/html.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { frameOf } from '../../../internal/extensions/builtin/svg/view/frame.js'
import { Over } from '../../../internal/extensions/builtin/svg/view/over.js'

// handlesOf draws them for the shape a of a drawing, and answers the sides one can press and the corners.
function handlesOf(inner, zoom = 1) {
  const drawing = new Drawing(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${inner}</svg>`)
  const node = drawing.byId('a')
  const canvas = { studio: { tool: 'select', doc: { drawing } }, stage: { at: { zoom }, view: (x, y) => ({ x: x * zoom, y: y * zoom }) } }
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  render(svg`${new Over(canvas, el).handles(frameOf(drawing, [node]), [node])}`, el)
  const n = (one, name) => Math.round(Number(one.getAttribute(name)) * 10) / 10
  return {
    sides: [...el.querySelectorAll('.side')].map((one) => ['x1', 'y1', 'x2', 'y2'].map((name) => n(one, name))),
    corners: [...el.querySelectorAll('.corner')].map((one) => /translate\(([\d.-]+)[ ,]+([\d.-]+)/.exec(one.getAttribute('transform')).slice(1).map((v) => Math.round(Number(v) * 10) / 10)),
  }
}

test('a shape with room has them on its frame', () => {
  const { sides, corners } = handlesOf('<rect id="a" x="20" y="30" width="100" height="60"/>')
  expect(sides).toHaveLength(4)
  expect(corners).toEqual([[20, 30], [120, 30], [120, 90], [20, 90]])
})

test('a low one, and a narrow one, have them outside', () => {
  expect(handlesOf('<rect id="a" x="20" y="30" width="100" height="4"/>')).toEqual({
    sides: [[20, 24, 120, 24], [120, 40, 20, 40]],
    corners: [[20, 24], [120, 24], [120, 40], [20, 40]],
  })
  expect(handlesOf('<rect id="a" x="20" y="30" width="4" height="100"/>').corners).toEqual([[14, 30], [30, 30], [30, 130], [14, 130]])
  // Seen from near it has room.
  expect(handlesOf('<rect id="a" x="2" y="3" width="10" height="4"/>', 10).corners[0]).toEqual([20, 30])
})

test('they go with a shape that is turned', () => {
  const { corners } = handlesOf('<rect id="a" x="20" y="30" width="100" height="4" transform="rotate(90 20 30)"/>')
  expect(corners).toEqual([[26, 30], [26, 130], [10, 130], [10, 30]])
})
