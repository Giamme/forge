// What is picked on the canvas of Design gets another size, by a pull of its sides and by the keys: one thing, several, and
// frames.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { hug, press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { handsOn, studioOf } from './drawn-frame.js'

const pages = {
  home: [
    [
      '<h1 id="title">Tea</h1>',
      '<div id="row"><a id="go">Go</a><a id="read">Read</a></div>',
      '<i id="near" style="position: absolute; left: 20px; top: 300px; width: 60px"></i>',
      '<i id="far" style="position: absolute; right: 200px; top: 300px; width: 10px"></i>',
      '<i id="wide" style="position: absolute; left: 190px; right: 208px; top: 340px"></i>',
      '<img id="photo" src="a.png"><img id="other" src="b.png">',
    ].join(''),
    '      #title { color: var(--ink); }\n',
  ],
  tea: ['<p id="words">Words</p>'],
}
const free = { position: 'absolute', display: 'block' }
const said = () => ({
  home: {
    styles: {
      row: { display: 'flex', columnGap: '12px', rowGap: '12px' },
      near: { ...free, left: '20px', top: '300px', right: '320px' },
      far: { ...free, right: '200px', top: '300px', left: '190px' },
      wide: { ...free, left: '190px', right: '208px', top: '340px' },
    },
    boxes: {
      body: [0, 0, 400, 800],
      title: [20, 20, 181.84, 30.53], row: [20, 80, 360, 40], go: [20, 80, 100, 40], read: [132, 80, 200, 40],
      near: [20, 300, 60, 20], far: [190, 300, 10, 20], wide: [190, 340, 2, 20],
      photo: [20, 400, 100, 50], other: [140, 400, 100, 50],
    },
  },
})

let hand
beforeEach(async () => {
  hand = handsOn(await studioOf(pages, said()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const show = () => (render(hand.canvas.picks(), hand.canvas.layer), hand.canvas.layer)
const handles = () => [...show().querySelectorAll('.handles i[data-side]')].map((one) => one.dataset.side)
// pull pulls a side of what is picked; with Ctrl nothing snaps, so that a test says where it goes.
const pull = (side, x, y, keys = {}) => hand.pull(show().querySelector(`.handles i[data-side=${side}]`), x, y, { ctrlKey: true, ...keys })
const styleOf = async (id, page = 'home') => new RegExp(` id="${id}"[^>]*? style="([^"]*)"`).exec(await hand.text(page))?.[1] ?? ''
const frames = () => hand.board.frames.map(({ x, y, width, height }) => [x, y, width, height])

describe('the side of one thing', () => {
  it('changes that side, and leaves the other as crooked as it is', async () => {
    hand.pick(['title'])
    await pull('e', -30, 4)
    expect(await hand.text()).toContain('#title { color: var(--ink); width: 152px; }')
  })

  it('is a whole number where it was pulled', async () => {
    hand.pick(['title'])
    await pull('se', -30.4, 9.7)
    expect(await hand.text()).toContain('#title { color: var(--ink); width: 151px; height: 40px; }')
  })

  it('lines up with what is around', async () => {
    hand.pick(['title'])
    await pull('e', 174, 0, { ctrlKey: false })
    // The row ends at 380.
    expect(await hand.text()).toContain('width: 360px')
  })
})

describe('several things of a page', () => {
  it('have the handles of the box around them, and one thing the dot that links it', () => {
    hand.pick(['go', 'read'])
    expect(handles()).toHaveLength(8)
    expect(show().querySelector('.link-from')).toBe(null)
    expect(show().querySelector('.size').textContent).toBe('312 × 40')
  })

  it('have none when they are of two pages, or when one is locked', async () => {
    hand.studio.pick([{ frame: 'home', key: hand.key('go') }, { frame: 'tea', key: hand.key('words', 'tea') }])
    expect(handles()).toEqual([])
    hand.studio.pick([{ frame: 'home', key: hand.key('go') }, { frame: 'tea' }])
    expect(handles()).toEqual([])
    hand.pick(['go'])
    hand.studio.attempt(() => press(hand.studio, new KeyboardEvent('keydown', { key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true })))
    await hand.board.busy
    hand.pick(['go', 'read'])
    expect(handles()).toEqual([])
  })

  it('grow in the flow, and the gap between them stays', async () => {
    hand.pick(['go', 'read'])
    await pull('e', 30, 0)
    expect(await styleOf('go')).toMatch(/^width: 110px/)
    expect(await styleOf('read')).toMatch(/^width: 220px/)
    expect(await styleOf('go')).not.toContain('height')
  })

  it('grow alike both ways with Shift', async () => {
    hand.pick(['go', 'read'])
    await pull('e', 30, 0, { shiftKey: true })
    expect(await styleOf('go')).toMatch(/width: 110px.*height: 44px/)
    expect(await styleOf('read')).toMatch(/width: 220px.*height: 44px/)
  })

  it('keep their part of the box when they stand free, also one that only moves', async () => {
    hand.pick(['near', 'far', 'wide'])
    // The box is 180 wide, from 20 to 200, and gets a tenth more.
    await pull('e', 18, 0)
    expect(await styleOf('near')).toBe('position: absolute; left: 20px; top: 300px; width: 66px')
    // What hangs on the right goes on to: at 207 now, 11 wide.
    expect(await styleOf('far')).toBe('position: absolute; right: 182px; top: 300px; width: 11px')
    // 2 wide is still 2: it is moved only, by both of its ends.
    expect(await styleOf('wide')).toBe('position: absolute; left: 207px; right: 191px; top: 340px')
  })

  it('are pulled from the other side, and from the middle with Alt', async () => {
    hand.pick(['near', 'far'])
    await pull('w', -18, 0)
    expect(await styleOf('near')).toBe('position: absolute; left: 2px; top: 300px; width: 66px')
    await hand.board.undo()
    hand.pick(['near', 'far'])
    await pull('e', 18, 0, { altKey: true })
    expect(await styleOf('near')).toBe('position: absolute; left: 2px; top: 300px; width: 72px')
  })

  it('are one step, that says how many', async () => {
    hand.pick(['go', 'read'])
    await pull('e', 30, 0)
    expect(hand.board.steps.list.map((step) => step.title)).toEqual(['Resize 2 things'])
  })

  it('do not go below a pixel', async () => {
    hand.pick(['go', 'read'])
    await pull('e', -900, 0)
    expect(await styleOf('go')).toMatch(/^width: 1px/)
    expect(await styleOf('read')).toMatch(/^width: 1px/)
  })

  it('that hold each other count as the one that holds', async () => {
    hand.pick(['row', 'go'])
    await pull('e', 36, 0)
    expect(await styleOf('row')).toMatch(/width: 396px/)
    expect(await styleOf('go')).toBe('')
  })

  it('that are pictures keep their proportions by a corner', async () => {
    hand.pick(['photo', 'other'])
    await pull('se', 22, 0)
    expect(await styleOf('photo')).toBe('width: 111px; height: 56px')
    expect(await styleOf('other')).toBe('width: 111px; height: 56px')
  })

  it('fit what they hold after a double press on a side', async () => {
    hand.pick(['go', 'read'])
    await pull('e', 30, 0)
    hand.pick(['go', 'read'])
    hug(hand.studio, 'e')
    await hand.board.busy
    expect([await styleOf('go'), await styleOf('read')]).toEqual(['', ''])
  })
})

describe('several frames', () => {
  it('are sized together, with the room between them', async () => {
    hand.studio.pick([{ frame: 'home' }, { frame: 'tea' }])
    await pull('e', 90, 0)
    expect(frames()).toEqual([[0, 0, 440, 800], [550, 0, 440, 800]])
    await hand.board.undo()
    await pull('nw', 90, 80)
    expect(frames()).toEqual([[90, 80, 360, 720], [540, 80, 360, 720]])
  })

  it('are one frame when one is picked', async () => {
    hand.studio.pick([{ frame: 'tea' }])
    await pull('s', 0, -100)
    expect(frames()).toEqual([[0, 0, 400, 800], [500, 0, 400, 700]])
  })
})

describe('the keys', () => {
  const key = async (name, keys = {}) => {
    const event = new KeyboardEvent('keydown', { key: name, code: name, ctrlKey: true, ...keys })
    const mine = press(hand.studio, event)
    await hand.board.busy
    return mine
  }

  it('size what is picked by a pixel, and by ten with Shift, as one step', async () => {
    hand.pick(['go', 'read'])
    await key('ArrowRight')
    await key('ArrowRight', { shiftKey: true })
    expect(await styleOf('go')).toMatch(/^width: 1\d\dpx/)
    expect(await styleOf('go')).not.toContain('height')
    await key('ArrowUp')
    expect(await styleOf('read')).toMatch(/height: 39px/)
    await hand.board.undo()
    expect(await styleOf('go')).toBe('')
  })

  it('size frames', async () => {
    hand.studio.pick([{ frame: 'home' }, { frame: 'tea' }])
    await key('ArrowDown', { shiftKey: true })
    expect(frames()).toEqual([[0, 0, 400, 810], [500, 0, 400, 810]])
  })

  it('do nothing with nothing picked, and keep the key', async () => {
    const before = await hand.text()
    hand.studio.pick([])
    expect(await key('ArrowLeft')).toBe(true)
    expect(await hand.text()).toBe(before)
  })
})
