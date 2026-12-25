// A press on the canvas of Design: what it picks, alone or with Shift and Ctrl, as designers know it from Figma.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nameOf } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { setGuides } from '../../../internal/extensions/builtin/design/doc/guides.js'
import { bring, link } from '../../../internal/extensions/builtin/design/view/gestures.js'
import { guides } from '../../../internal/extensions/builtin/design/view/rulers.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { handsOn, studioOf } from './drawn-frame.js'

const HOME = `<main>
      <h1 id="name">Shop</h1>
      <p id="words">Open all day.</p>
      <div id="card"><h2 id="tea">Tea</h2></div>
    </main>`
const boxes = { main: [0, 0, 400, 400], name: [20, 20, 200, 40], words: [20, 80, 200, 24], card: [20, 140, 200, 100], tea: [40, 160, 100, 24] }

let on
beforeEach(async () => {
  on = handsOn(await studioOf({ home: [HOME] }, { home: { boxes } }))
  const frame = on.board.frame('home')
  // What is under the pointer, from the innermost out: jsdom lays nothing out, so the boxes say it.
  on.canvas.at = ({ clientX: x, clientY: y }) => {
    const view = on.studio.canvas.viewOf('home')
    const keys = ['tea', 'card', 'words', 'name', 'main'].filter((id) => {
      const [left, top, width, height] = boxes[id]
      return x >= left && y >= top && x <= left + width && y <= top + height
    })
    return { p: { x, y }, frame, view, keys: keys.map((id) => on.key(id)) }
  }
  on.canvas.isSmall = () => false
  on.canvas.hostOf = () => document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const picked = () => on.studio.items.map(({ page, node }) => nameOf(page, node))
const middle = (id) => [boxes[id][0] + boxes[id][2] / 2, boxes[id][1] + boxes[id][3] / 2]
// press puts a button down on something and lets it go again, or lets it go somewhere else.
const press = (id, keys = {}, to = middle(id)) => {
  const { canvas, event } = on
  canvas.down(event('pointerdown', ...middle(id), keys))
  canvas.el.dispatchEvent(event('pointermove', ...to, keys))
  canvas.el.dispatchEvent(event('pointerup', ...to, keys))
}

describe('a press', () => {
  it('picks what is under it, and with Shift one more or one less', () => {
    press('name')
    expect(picked()).toEqual(['Shop'])
    press('words', { shiftKey: true })
    expect(picked()).toEqual(['Shop', 'Open all day.'])
    press('name', { shiftKey: true })
    expect(picked()).toEqual(['Open all day.'])
  })

  it('with Ctrl, or Cmd, picks the thing itself and nothing else', () => {
    press('name')
    press('tea', { ctrlKey: true })
    expect(picked()).toEqual(['Tea'])
    press('words', { metaKey: true })
    expect(picked()).toEqual(['Open all day.'])
    press('name', { ctrlKey: true, shiftKey: true })
    expect(picked()).toEqual(['Open all day.', 'Shop'])
  })

  it('and a pull draws a box over things, which Shift adds to what is picked', () => {
    press('words')
    press('name', { ctrlKey: true }, [10, 10])
    expect(picked()).toEqual(['Shop'])
    press('words', { ctrlKey: true, shiftKey: true }, [10, 110])
    expect(picked()).toEqual(['Shop', 'Open all day.'])
  })

  it('with Shift on what is picked begins a straight move, and anywhere else a box that adds to it', () => {
    press('name')
    const { canvas, event } = on
    const drag = vi.spyOn(canvas, 'drag').mockImplementation(() => {})
    const begins = (id, keys) => {
      canvas.down(event('pointerdown', ...middle(id), { shiftKey: true, ...keys }))
      return drag.mock.lastCall[1]
    }
    // Only a move has something to do before the pointer goes anywhere: the page shows what goes along.
    expect([begins('name'), begins('words'), begins('name', { ctrlKey: true })].map((how) => !!how.begin)).toEqual([true, false, false])
    // Without a pull both are a press, which adds one or takes it away.
    begins('name').click()
    expect(picked()).toEqual([])
    drag.mockRestore()
    press('name')
    press('words', { shiftKey: true }, [10, 110])
    expect(picked()).toEqual(['Shop', 'Open all day.'])
  })

  it('of the right button leaves alone what is picked, when it is one of that', () => {
    press('name')
    press('words', { shiftKey: true })
    press('name', { button: 2 })
    expect(picked()).toEqual(['Shop', 'Open all day.'])
    press('tea', { button: 2 })
    expect(picked()).toEqual(['Tea'])
  })
})

describe('a double click', () => {
  // twice presses two times in one place, as a quick hand does. The canvas has the pointer by then, so it is told of the double
  // click wherever that was.
  const twice = (at, begin) => {
    const { canvas, event } = on
    for (const n of [1, 2]) {
      begin(event('pointerdown', ...at, { detail: n }))
      canvas.el.dispatchEvent(event('pointerup', ...at))
    }
    canvas.el.dispatchEvent(event('dblclick', ...at))
  }

  it('goes into what is picked, but from a tile of the assets, a guide or the handle of a link it is two presses', () => {
    const { canvas, studio } = on
    canvas.el.addEventListener('dblclick', (event) => canvas.twice(event))
    const into = vi.spyOn(canvas, 'into').mockImplementation(() => {})
    twice(middle('words'), (event) => canvas.down(event))
    expect(into.mock.calls.map(([item]) => nameOf(item.page, item.node))).toEqual(['Open all day.'])

    const put = vi.fn()
    twice([5, 5], (event) => bring(canvas, event, { title: 'Text' }, put))
    expect(put).toHaveBeenCalledTimes(2)
    twice([220, 92], (event) => link(canvas, event, studio.one))
    studio.act('Set a guide', (draft) => setGuides(draft, 'home', { x: [24], y: [] }))
    const layer = document.body.appendChild(document.createElement('div'))
    render(guides(canvas, [on.board.frame('home')]), layer)
    twice([24, 300], (event) => layer.querySelector('.rule').dispatchEvent(event))
    expect(into).toHaveBeenCalledTimes(1)

    // The next one on the canvas is one of its own again.
    twice(middle('name'), (event) => canvas.down(event))
    expect(into).toHaveBeenCalledTimes(2)
  })
})
