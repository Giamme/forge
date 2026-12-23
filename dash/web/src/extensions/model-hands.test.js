// The wheel over Model's view: a mouse's comes nearer, fingers on a touchpad turn the eye, and a pinch comes nearer too,
// each with the numbers that browsers really send for it.
import { beforeEach, describe, expect, it } from 'vitest'
import { Hands } from '../../../extensions/model/view/hands.js'

let now
beforeEach(() => (now = 0))

// over is a view under the pointer. said() is what it was told since it was asked last, as far as a hand can tell.
function over() {
  const el = document.createElement('div')
  const said = []
  const stage = { el, zoom: (by) => said.push(by < 1 ? 'nearer' : by > 1 ? 'further' : 'nothing'), turn: () => said.push('turned'), pan: () => said.push('slid') }
  let by = []
  const zoom = stage.zoom
  stage.zoom = (factor) => (by.push(factor), zoom(factor))
  const hands = new Hands(stage, { place: 'edit', doc: {} })
  // turns sends steps [deltaX, deltaY], so many ms apart.
  const turns = (steps, more = {}, ms = 16) => {
    for (const [deltaX, deltaY] of steps) hands.wheel({ deltaMode: 0, shiftKey: false, ctrlKey: false, metaKey: false, clientX: 5, clientY: 5, preventDefault() {}, ...more, deltaX, deltaY, timeStamp: (now += ms) })
    return [...new Set(said.splice(0))]
  }
  const zoomed = () => by.splice(0).reduce((all, one) => all * one, 1)
  return { turns, zoomed, rest: () => (now += 2000) }
}
const down = (...steps) => steps.map((step) => [0, step])
const TENTH = Math.round(0.1 * 65536) / 65536 // of a line, as macOS counts it
const mac = (...tenths) => down(...tenths.map((n) => Math.round(n * 0.1 * 65536) * (40 / 65536)))

describe('a wheel', () => {
  it('comes nearer and goes away, on every system', () => {
    const { turns, zoomed, rest } = over()
    expect(TENTH * 40).toBeCloseTo(4.000244, 5)
    for (const steps of [down(100, 100), down(120), down(53, 106), mac(1), mac(1, 1, 3, 7, 5, 10, 24, 5, 1), mac(2, 5, 5, 5)]) {
      expect(turns(steps)).toEqual(['further'])
      rest()
      expect(turns(steps.map(([x, y]) => [x, -y]))).toEqual(['nearer'])
      rest()
      expect(zoomed()).toBeCloseTo(1, 9)
    }
    expect(turns(down(3, 3), { deltaMode: 1 })).toEqual(['further']) // Firefox counts lines
  })

  it('can be seen to do something at every notch, and never too much', () => {
    const { turns, zoomed } = over()
    turns(mac(1))
    expect(zoomed()).toBeGreaterThan(1.05)
    turns(down(100))
    expect(zoomed()).toBeCloseTo(1.17, 2)
    turns(down(9000))
    expect(zoomed()).toBeLessThan(1.5)
    turns(down(120), { ctrlKey: true })
    expect(zoomed()).toBeLessThan(1.4)
  })
})

describe('a touchpad', () => {
  it('turns the eye from its first step to its last, however quick', () => {
    const { turns, rest } = over()
    expect(turns([[0, 1], [0, 3], [0, 18], [0, 64], [0, 40], [2, 20], [0, 12], [0, 1]])).toEqual(['turned'])
    rest()
    expect(turns([[-1, 0], [-30, 2], [-44, 0]])).toEqual(['turned'])
    rest()
    expect(turns(down(0.5, 1.5, 21.333, 2.75))).toEqual(['turned'])
  })

  it('is told from a mouse beside it, whichever is used', () => {
    const { turns, rest } = over()
    expect(turns(mac(1, 5, 5))).toEqual(['further'])
    rest()
    expect(turns(down(-2, -20, -40))).toEqual(['turned'])
    rest()
    expect(turns(down(-100))).toEqual(['nearer'])
    expect(turns([[1, 4]])).toEqual(['turned'])
  })

  it('comes nearer with a pinch, by as much as the fingers go apart', () => {
    const { turns, zoomed } = over()
    // Browsers send -100 times the logarithm of how much wider the fingers are.
    expect(turns(down(...Array(20).fill(-100 * Math.log(2 ** 0.05))), { ctrlKey: true })).toEqual(['nearer'])
    expect(zoomed()).toBeCloseTo(0.5, 6)
  })
})

it('slides the view with Shift, by wheel and by fingers', () => {
  const { turns, rest } = over()
  expect(turns([[3, 2], [9, 1]], { shiftKey: true })).toEqual(['slid'])
  expect(turns([[100, 0]], { shiftKey: true })).toEqual(['slid'])
  expect(turns(down(100), { shiftKey: true })).toEqual(['slid'])
  expect(turns(down(100))).toEqual(['further']) // and what follows is no finger because of it
  rest()
  expect(turns(down(2))).toEqual(['turned'])
})
