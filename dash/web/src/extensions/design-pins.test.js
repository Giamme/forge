// What a free thing of Design holds on to when its box gets wider: read from its page, changed by hand, and kept by all that
// moves and sizes it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hold, loose, pinOf, resize, roomOf, setPin, setSizing, shift, sizing } from '../../../internal/extensions/builtin/design/doc/box.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { linesOf } from '../../../internal/extensions/builtin/design/view/pins.js'
import { nothing, render } from '../../../internal/extensions/kit/html.js'
import { handsOn, studioOf } from './drawn-frame.js'

const free = { position: 'absolute', display: 'block' }
// Each thing with what its page says of it, what a browser makes of that in a box of 400 by 800, and where it stands.
const THINGS = {
  near: ['left: 20px; top: 10px; width: 100px; height: 40px', { left: '20px', right: '280px', top: '10px', bottom: '750px', width: '100px', height: '40px' }, [20, 10, 100, 40]],
  far: ['right: 24px; bottom: 16px; width: 100px', { left: '276px', right: '24px', top: '744px', bottom: '16px', width: '100px', height: '40px' }, [276, 744, 100, 40]],
  both: ['left: 20px; right: 40px; top: 0; bottom: 0', { left: '20px', right: '40px', top: '0px', bottom: '0px', width: '340px', height: '800px' }, [20, 0, 340, 800]],
  whole: ['inset: 0', { left: '0px', right: '0px', top: '0px', bottom: '0px', width: '400px', height: '800px' }, [0, 0, 400, 800]],
  middle: ['left: calc(50% - 50px); top: 50%; width: 100px', { left: '150px', right: '150px', top: '400px', bottom: '360px', width: '100px', height: '40px' }, [150, 400, 100, 40]],
  pulled: ['left: 50%; top: 50%; transform: translate(-50%, -50%); width: 200px', { left: '200px', right: '0px', top: '400px', bottom: '360px', width: '200px', height: '40px', transform: 'matrix(1, 0, 0, 1, -100, -20)' }, [100, 380, 200, 40]],
  margins: ['left: 0; right: 0; margin: 0 auto; width: 300px', { left: '0px', right: '0px', marginLeft: '50px', marginRight: '50px', width: '300px', height: '40px' }, [50, 0, 300, 40]],
  tenth: ['left: 10%; top: 5px; width: 100px', { left: '40px', right: '260px', top: '5px', width: '100px', height: '40px' }, [40, 5, 100, 40]],
  photo: ['left: 20px; right: 40px; width: calc(100% - 60px)', { left: '20px', right: '40px', width: '340px', height: '50px' }, [20, 0, 340, 50]],
}
const body = Object.entries(THINGS).map(([id, [style]]) => (id === 'photo' ? `<img id="${id}" src="a.png" style="position: absolute; ${style}">` : `<div id="${id}" style="position: absolute; ${style}">A</div>`)).join('\n    ')
const said = () => ({
  home: {
    styles: Object.fromEntries(Object.entries(THINGS).map(([id, [, style]]) => [id, { ...free, ...style }])),
    boxes: { body: [0, 0, 400, 800], ...Object.fromEntries(Object.entries(THINGS).map(([id, [, , box]]) => [id, box])) },
  },
})

let on
const view = () => on.studio.canvas.viewOf('home')
const held = (id) => hold(view(), on.key(id))
const pins = (id) => ['x', 'y'].map((axis) => pinOf(held(id), axis))
const styleOf = async (id) => new RegExp(` id="${id}"[^>]*? style="position: absolute; ([^"]*?);?"`).exec(await on.text())?.[1]
// after is what a thing says once something was done to it, on a board as it was.
async function after(id, work) {
  await on.board.change('Change', 'person', (draft) => work(draft, held(id)))
  const style = await styleOf(id)
  on.studio.undo()
  await on.board.busy
  return style
}

beforeEach(async () => {
  on = handsOn(await studioOf({ home: [body] }, said()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('what holds a free thing', () => {
  it('is read from what its page says', () => {
    expect(Object.fromEntries(Object.keys(THINGS).map((id) => [id, pins(id).join(' ')]))).toEqual({
      near: 'near near',
      far: 'far far',
      both: 'both both',
      whole: 'both both',
      middle: 'middle middle',
      pulled: 'middle middle',
      margins: 'middle near',
      tenth: 'near near',
      photo: 'both near',
    })
    expect(sizing(held('both'), 'x')).toEqual({ mode: 'fill', value: null })
    expect(sizing(held('photo'), 'x')).toEqual({ mode: 'fill', value: 'calc(100% - 60px)' })
  })
  it('is the box around it that holds such, inside its border, or the frame', async () => {
    on = await studioOf({ home: ['<main id="main"><section id="in"><i id="a" style="position: absolute; left: 1px"></i><i id="b" style="position: fixed; left: 1px"></i></section></main>'] }, {
      home: { styles: { main: { position: 'relative', borderLeftWidth: '4px', borderTopWidth: '2px' }, a: free, b: { ...free, position: 'fixed' } }, boxes: { main: [10, 20, 200, 100] } },
    })
    expect(roomOf(view(), on.key('a'))).toEqual({ x: 14, y: 22, width: 196, height: 98 })
    expect(roomOf(view(), on.key('b'))).toEqual({ x: 0, y: 0, width: 400, height: 800 })
  })
  it('is changed, and the thing stays where it is and as large as it is', async () => {
    const to = (axis, pin) => (draft, one) => setPin(draft, one, axis, pin)
    expect(await after('near', to('x', 'far'))).toBe('top: 10px; width: 100px; height: 40px; right: 280px')
    expect(await after('near', to('x', 'both'))).toBe('left: 20px; top: 10px; height: 40px; right: 280px')
    expect(await after('near', to('x', 'middle'))).toBe('left: calc(50% - 180px); top: 10px; width: 100px; height: 40px')
    expect(await after('near', to('y', 'far'))).toBe('left: 20px; width: 100px; height: 40px; bottom: 750px')
    expect(await after('far', to('x', 'near'))).toBe('bottom: 16px; width: 100px; left: 276px')
    expect(await after('both', to('x', 'near'))).toBe('left: 20px; top: 0; bottom: 0; width: 340px')
    expect(await after('both', to('x', 'far'))).toBe('right: 40px; top: 0; bottom: 0; width: 340px')
    expect(await after('middle', to('y', 'far'))).toBe('left: calc(50% - 50px); width: 100px; bottom: 360px')
  })
  it('takes what moved it by a part of itself along, where that would no longer be right', async () => {
    const to = (axis, pin) => (draft, one) => setPin(draft, one, axis, pin)
    expect(await after('pulled', to('x', 'near'))).toBe('left: 100px; top: 50%; transform: translate(0, -50%); width: 200px')
    expect(await after('pulled', to('x', 'both'))).toBe('left: 100px; top: 50%; transform: translate(0, -50%); right: 100px')
    expect(await after('pulled', (draft, one) => (setPin(draft, one, 'x', 'middle'), setPin(draft, one, 'y', 'middle')))).toBe('left: 50%; top: 50%; transform: translate(-50%, -50%); width: 200px')
    expect(await after('margins', to('x', 'near'))).toBe('left: 50px; margin: 0 auto; width: 300px')
    expect(await after('margins', to('x', 'both'))).toBe('left: 50px; right: 50px; margin: 0 auto')
  })
  it('has a picture say how wide it is between two sides', async () => {
    expect(await after('photo', (draft, one) => setPin(draft, one, 'x', 'near'))).toBe('left: 20px; width: 340px')
    await on.board.change('Change', 'person', (draft) => setPin(draft, held('photo'), 'x', 'near'))
    on.said.home.styles.photo = { ...free, left: '20px', right: '40px', width: '340px' }
    expect(await after('photo', (draft, one) => setPin(draft, one, 'x', 'both'))).toBe('left: 20px; width: calc(100% - 60px); right: 40px')
  })
})

describe('all that moves and sizes it', () => {
  it('keeps what holds it when it is moved', async () => {
    const by = (x, y) => (draft, one) => shift(draft, one, { x, y })
    expect(await after('middle', by(5, -3))).toBe('left: calc(50% - 45px); top: calc(50% - 3px); width: 100px')
    expect(await after('middle', by(50, 0))).toBe('left: 50%; top: 50%; width: 100px')
    expect(await after('tenth', by(5, 0))).toBe('left: calc(10% + 5px); top: 5px; width: 100px')
    expect(await after('far', by(4, 4))).toBe('right: 20px; bottom: 12px; width: 100px')
    expect(await after('margins', by(10, 0))).toBe('left: 10px; right: -10px; margin: 0 auto; width: 300px')
  })
  it('keeps it when a side is pulled, and the other side where it was', async () => {
    const to = (x, y, width, height) => (draft, one) => resize(draft, one, { x, y, width, height })
    expect(await after('both', to(20, 0, 300, 800))).toBe('left: 20px; right: 80px; top: 0; bottom: 0')
    expect(await after('both', to(50, 0, 310, 800))).toBe('left: 50px; right: 40px; top: 0; bottom: 0')
    expect(await after('far', to(256, 744, 120, 40))).toBe('right: 24px; bottom: 16px; width: 120px')
    expect(await after('far', to(276, 744, 110, 40))).toBe('right: 14px; bottom: 16px; width: 110px')
    // What is moved back by a half of itself, or stands between two margins, grows to both sides by itself.
    expect(await after('pulled', to(100, 380, 260, 40))).toBe('left: calc(50% + 30px); top: 50%; transform: translate(-50%, -50%); width: 260px')
    expect(await after('margins', to(50, 0, 340, 40))).toBe('left: 20px; right: -20px; margin: 0 auto; width: 340px')
    expect(await after('photo', to(20, 0, 300, 50))).toBe('left: 20px; right: 80px; width: calc(100% - 100px)')
  })
  it('keeps it when a length is typed, and holds it at one side once it has a size of its own', async () => {
    expect(await after('both', (draft, one) => setSizing(draft, one, 'x', 'fixed', 200))).toBe('left: 20px; right: 180px; top: 0; bottom: 0')
    expect(await after('both', (draft, one) => setSizing(draft, one, 'x', 'fixed'))).toBe('left: 20px; top: 0; bottom: 0; width: 340px')
    expect(await after('both', (draft, one) => setSizing(draft, one, 'x', 'hug'))).toBe('left: 20px; top: 0; bottom: 0; width: fit-content')
    expect(await after('both', (draft, one) => setSizing(draft, one, 'y', 'hug'))).toBe('left: 20px; right: 40px; top: 0')
    expect(await after('near', (draft, one) => setSizing(draft, one, 'x', 'fill'))).toBe('left: 0; top: 10px; height: 40px; right: 0')
    expect(await after('pulled', (draft, one) => setSizing(draft, one, 'x', 'fill'))).toBe('left: 0; top: 50%; transform: translate(0, -50%); right: 0')
  })
  it('leaves nothing of it behind in the flow', () => {
    expect(loose(held('pulled'))).toMatchObject({ transform: null, position: null, left: null })
  })
})

describe('the right pane and the canvas', () => {
  let el
  const list = (axis) => el.querySelector(`fd-select[label^="What holds it when its box gets ${axis}"]`)
  const show = () => (render(on.canvas.picks(), on.canvas.layer), [...on.canvas.layer.querySelectorAll('.tie')].map((one) => `${one.dataset.axis} ${/translate\(([^)]*)\)/.exec(one.style.cssText)?.[1]} ${one.style.width || one.style.height}`))
  beforeEach(() => {
    el = document.body.appendChild(document.createElement('div'))
    const inspector = new Inspector(on.studio, el, { components: () => nothing, board: () => '' })
    on.studio.paint = () => inspector.draw()
  })
  const pick = (...ids) => (on.pick(ids), on.studio.now())

  it('says what holds it, one thing or several, and changes that', async () => {
    pick('far')
    expect([list('wider').value, list('higher').value]).toEqual(['far', 'far'])
    expect(list('wider').options.map(({ title }) => title)).toEqual(['Left', 'Right', 'Left & right', 'Centre'])
    pick('far', 'near')
    expect(list('wider').value).toBe('')
    list('wider').dispatchEvent(new CustomEvent('change', { detail: { value: 'middle' } }))
    await on.board.busy
    expect(await styleOf('far')).toBe('bottom: 16px; width: 100px; left: calc(50% + 76px)')
    expect(await styleOf('near')).toBe('left: calc(50% - 180px); top: 10px; width: 100px; height: 40px')
    expect(on.board.undoes.title).toBe('Hold it at the centre')
  })
  it('draws a line to what holds it, once that is not its left and its top', () => {
    pick('near')
    expect(show()).toEqual([])
    pick('far')
    expect(show()).toEqual(['x 376px, 764px 24px', 'y 326px, 784px 16px'])
    pick('both')
    expect(show()).toEqual(['x 0px, 400px 20px', 'x 360px, 400px 40px'])
    pick('far', 'near')
    expect(show()).toEqual([])
    // A middle is a line through it.
    expect(linesOf('middle', 'x', { x: 150, y: 400, width: 100, height: 40 }, { x: 0, y: 0, width: 400, height: 800 }, 10)).toEqual([{ axis: 'y', at: 200, from: 390, to: 450 }])
  })
})
