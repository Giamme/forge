// The pointer over Model's view. The wheel: a mouse's comes nearer, fingers on a touchpad turn the eye, and a pinch comes
// nearer too, each with the numbers that browsers really send for it. And Ctrl, which on a Mac is the right button.
import { beforeEach, describe, expect, it } from 'vitest'
import { change } from '../../../extensions/model/doc/edit.js'
import { Gesture } from '../../../extensions/model/view/gesture.js'
import { Hands } from '../../../extensions/model/view/hands.js'
import { opened } from './model-hand-kit.js'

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

describe('a press with Ctrl', () => {
  // press presses and lets go in one place, and tells what came of it.
  const press = (mac, keys, by = 0) => {
    const said = []
    const el = Object.assign(document.createElement('div'), { setPointerCapture() {} })
    const stage = { el, focus() {}, hit: () => ({ name: 'Lamp' }), pan: () => said.push('slid'), turn: () => said.push('turned'), over: { draw() {} } }
    const studio = { place: 'edit', doc: {}, tool: 'select', picked: [], scene: { objects: [{ name: 'Table', children: [{ name: 'Lamp' }] }] }, pick: (names) => said.push(`picked ${names}`) }
    const hands = new Hands(stage, studio, mac)
    hands.boxed = () => said.push('boxed')
    hands.onmenu = () => said.push('menu')
    const event = (x, more) => ({ pointerId: 1, button: 0, target: el, clientX: x, clientY: 5, preventDefault() {}, ...keys, ...more })
    hands.press(event(5))
    if (by) for (const far of [5, by]) hands.move(event(5 + far))
    hands.release(event(5 + by))
    return said.join()
  }

  it('picks what lies deepest, and with a drag what is in a box; on a Mac Cmd does that', () => {
    expect([press(false, {}), press(false, { ctrlKey: true }), press(true, { metaKey: true })]).toEqual(['picked Table', 'picked Lamp', 'picked Lamp'])
    expect([press(false, { ctrlKey: true }, 40), press(true, { metaKey: true }, 40)]).toEqual(['boxed', 'boxed'])
  })

  it('is one with the right button on a Mac: the menu, and with a drag the view slides', () => {
    expect([press(true, { ctrlKey: true }), press(false, { button: 2 })]).toEqual(['picked Table,menu', 'picked Table,menu'])
    expect([press(true, { ctrlKey: true }, 40), press(false, { button: 2 }, 40)]).toEqual(['slid,slid', 'slid,slid'])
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

describe('the handles', () => {
  const at = (x) => ({ shape: 'box', size: [0.2, 0.2, 0.2], position: [x, 0.3, 0] })
  const open = async () => {
    const it_ = await opened([{ name: 'Left', ...at(-0.4) }, { name: 'Right', ...at(0.4) }, { name: 'Group', children: [{ name: 'Inner', ...at(0) }] }])
    it_.studio.tool = 'move'
    const hide = async (name, hidden = true) => {
      it_.studio.edit('Hide', (scene) => change(scene, name, { hidden }))
      await it_.rest()
    }
    const pick = async (...names) => {
      it_.studio.pick(names)
      await it_.rest()
      return it_.stage.over.el.querySelectorAll('[data-handle]').length
    }
    return { ...it_, hide, pick }
  }

  it('are not there for what nobody sees: a body that is hidden, or one in a group that is', async () => {
    const { hide, pick } = await open()
    expect(await pick('Left')).toBeGreaterThan(3)
    await hide('Left')
    expect(await pick('Left')).toBe(0)
    await hide('Group')
    expect(await pick('Inner')).toBe(0)
    await hide('Left', false)
    expect(await pick('Left')).toBeGreaterThan(3)
  })

  it('stand at what is seen of several, and move only that', async () => {
    const { hide, pick, stage, studio, toasts } = await open()
    await hide('Left')
    expect(await pick('Left', 'Right')).toBeGreaterThan(3)
    expect(stage.over.pivot[0]).toBeCloseTo(0.4, 6)
    expect(new Gesture(stage, studio, 'move', { x: 400, y: 300 }).names).toEqual(['Right'])
    await pick('Left')
    new Hands(stage, studio).grab('move')
    expect(studio.gesture).toBeFalsy()
    expect(toasts.at(-1)).toMatch(/^Left is hidden/)
  })
})
