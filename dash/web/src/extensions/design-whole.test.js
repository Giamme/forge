// A frame that shows all of its page goes on doing so as the page gets longer, and the page of one is seen whole at another
// size, too. jsdom lays nothing out: here every paragraph is as high as its letters need, one below the other.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { contentHeight } from '../../../internal/extensions/builtin/design/doc/box.js'
import { longer } from '../../../internal/extensions/builtin/design/doc/framing.js'
import { insertHtml } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { elements, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { Canvas } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { atSize } from '../../../internal/extensions/builtin/design/view/commands.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { drawsInJsdom } from './design-desk.js'
import { fakeBridge } from './fake-bridge.js'

const words = (n) => `<p>${'word '.repeat(n)}</p>`
const pageOf = (body) => `<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="../tokens.css" /></head>\n  <body>\n    ${body}\n  </body>\n</html>\n`

let studio
let board
async function open(body, frames = [{ id: 'home', width: 1000, height: 400 }], files = {}) {
  const { bridge } = fakeBridge({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: frames.map((frame, i) => ({ title: frame.id, file: 'frames/home.html', x: i * 2000, y: 0, ...frame })) }),
    'shop/tokens.css': ':root { --ink: #222 }\n',
    'shop/frames/home.html': pageOf(body),
    ...files,
  })
  board = await Board.open(bridge, 'shop')
  studio = new Studio(bridge)
  Object.assign(studio, { board, scheme: 'light' })
  studio.canvas = Object.assign(Object.create(Canvas.prototype), { studio, el: document.createElement('div'), show: vi.fn(), draw: vi.fn(), drawOver: vi.fn(), shown: new Map() })
  studio.draw = () => {
    for (const { id } of board.frames) if (!studio.canvas.shown.has(id)) studio.canvas.shown.set(id, { view: new FrameView(document.body.appendChild(document.createElement('div'))) })
  }
  studio.draw()
}
const heights = () => board.frames.map(({ height }) => height)
const add = (html) => studio.act('Add', (draft) => insertHtml(draft, 'frames/home.html', board.page('frames/home.html').body.key, Infinity, html))
const cut = (n) => studio.act('Cut', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace(words(n), '')))

beforeEach(() => {
  drawsInJsdom()
  // A letter is 10 px wide and a line 20 px high; what is free stands where its style says, and takes no room.
  vi.spyOn(FrameView.prototype, 'box').mockImplementation(function (key) {
    const { body } = this.page
    if (key === body.key) return { x: 0, y: 0, width: this.width, height: this.height }
    const node = this.page.node(key)
    const high = (one) => {
      const own = parseFloat(/(?:^|[ ;])height: ([\d.]+)px/.exec(value(one, 'style') ?? '')?.[1])
      return own || (elements(one).length ? elements(one).reduce((sum, kid) => sum + high(kid), 0) : Math.ceil((this.page.text.slice(one.open, one.close).trim().length * 10) / this.width) * 20)
    }
    if (/absolute/.test(value(node, 'style') ?? '')) return { x: 0, y: parseFloat(/top: ([\d.]+)px/.exec(value(node, 'style'))[1]), width: 10, height: 50 }
    let y = 0
    for (let one = node; one !== body; one = one.parent) for (const other of elements(one.parent)) if (other === one) break
      else if (!/absolute/.test(value(other, 'style') ?? '')) y += high(other)
    return { x: 0, y, width: this.width, height: high(node) }
  })
  vi.spyOn(FrameView.prototype, 'style').mockImplementation(function (key) {
    const style = (key && value(this.page.node(key), 'style')) ?? ''
    return { position: /absolute/.test(style) ? 'absolute' : 'static', overflowY: /overflow: hidden/.test(style) ? 'hidden' : 'visible', paddingBottom: '0px' }
  })
})
afterEach(() => vi.restoreAllMocks())

describe('how long a page is', () => {
  it('leaves out what is cut off, and, where one asks, what stands free', async () => {
    await open(`<div style="height: 100px; overflow: hidden">${words(900)}</div><b style="position: absolute; top: 600px">x</b>`)
    const view = studio.canvas.viewOf('home', null)
    expect([contentHeight(view), contentHeight(view, { loose: false })]).toEqual([650, 100])
  })
})

describe('a frame', () => {
  it('gets longer with its page when it showed all of it', async () => {
    await open(words(100))
    add(words(300))
    expect(heights()).toEqual([400])
    add(words(900))
    expect(heights()).toEqual([1300])
    await studio.undo()
    expect(heights()).toEqual([400])
  })

  it('that ended with its page goes on to, but is no shorter than a screen of its width', async () => {
    expect(longer({ width: 390, height: 1300 }, 1300, 1200)).toBe(1200)
    expect(longer({ width: 390, height: 1300 }, 1300, 200)).toBe(844)
    expect(longer({ width: 333, height: 1300 }, 1300, 200)).toBe(200)
    // One with room left keeps it, and one that was cut off on purpose stays so.
    expect([longer({ width: 390, height: 1300 }, 900, 200), longer({ width: 390, height: 844 }, 1300, 1600)]).toEqual([null, null])
    await open(words(100))
    add(words(900))
    expect(heights()).toEqual([1000])
    cut(900)
    expect(heights()).toEqual([100])
  })

  it('stays as it is by what stands free, by a height that is said, and as a slide', async () => {
    await open(words(100))
    add('<i style="position: absolute; top: 900px">x</i>')
    expect(heights()).toEqual([400])
    studio.act('Both', (draft) => (draft.set('home', { height: 500 }), insertHtml(draft, 'frames/home.html', board.page('frames/home.html').body.key, Infinity, words(900))))
    expect(heights()).toEqual([500])
    await open(words(100), [{ id: 'home', width: 1280, height: 720 }])
    add(words(2000))
    expect(heights()).toEqual([720])
  })

  it('goes with its page at every width, and as it gets narrower', async () => {
    await open(words(100), [{ id: 'home', width: 1000, height: 400 }, { id: 'phone', width: 500, height: 400 }])
    add(words(300))
    expect(heights()).toEqual([400, 800])
    studio.act('Narrower', (draft) => draft.set('home', { width: 250 }))
    expect(heights()).toEqual([1600, 800])
  })

  // A board of 200 screens draws those out of sight one after the other, and the first change used to draw all that were left.
  it('is not drawn for what another page says or for another colour, and is for all else in a stylesheet', async () => {
    const tokens = (ink, gap) => `:root { --ink: ${ink}; --gap: ${gap} }\n`
    await open(words(100), [{ id: 'home', width: 1000, height: 400 }, { id: 'cart', file: 'frames/cart.html', width: 1000, height: 400 }], { 'shop/frames/cart.html': pageOf(words(300)), 'shop/tokens.css': tokens('#222', '8px') })
    const { view } = studio.canvas.shown.get('cart')
    add(words(900))
    expect([heights(), !!view.drawn]).toEqual([[1000, 400], false])
    studio.act('Lighter', (draft) => draft.write('tokens.css', tokens('rgb(68 68 68 / 90%)', '8px')))
    expect(!!view.drawn).toBe(false)
    studio.act('Wider', (draft) => draft.write('tokens.css', tokens('rgb(68 68 68 / 90%)', '9px')))
    expect(!!view.drawn).toBe(true)
  })

  it('shows all of the page at another size', async () => {
    await open(words(300))
    atSize(studio, board.frame('home'), { title: 'Phone', width: 250, height: 844 })
    expect(heights()).toEqual([400, 1200])
    atSize(studio, board.frame('home'), { title: 'Desktop', width: 1500, height: 1024 })
    expect(heights()).toEqual([400, 1024, 1200])
    atSize(studio, board.frame('home'), { title: 'Slide', width: 1280, height: 720 })
    expect(heights()).toEqual([400, 720, 1024, 1200])
  })
})
