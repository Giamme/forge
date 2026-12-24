// What comes after a page was drawn, a picture or a typeface: it moves what is around it, so whoever measured the page before
// does so again.
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { Canvas } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { Pane } from '../../../internal/extensions/builtin/design/view/pane.js'
import { boardOf, studioOf } from './drawn-frame.js'

// jsdom has no typefaces. The page asks once for word of them.
beforeAll(() => Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() }))
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

// drawn is a frame of a board, and what is told when something of it has come.
function drawn(board, name) {
  const view = new FrameView(document.body.appendChild(document.createElement('div')))
  view.draw(board, `frames/${name}.html`, { width: 390, height: 844, scheme: 'light' })
  view.moves = vi.fn()
  return view
}
// comes has a picture be there, so many pixels high.
function comes(image, high, event = 'load') {
  Object.defineProperty(image, 'offsetHeight', { configurable: true, value: high })
  image.dispatchEvent(new Event(event))
}

it('says that a picture has come where that takes another room than it did without', async () => {
  const { board } = await boardOf({ home: ['<img id="free" src="../assets/a.png" alt="Tea"><img id="held" src="../assets/b.png" alt="Tea" height="20"><img id="gone" src="../assets/c.png" alt="Tea">'] })
  const view = drawn(board, 'home')
  const [free, held, gone] = view.root.querySelectorAll('img')
  comes(held, 0)
  expect([view.came, view.moves.mock.calls.length]).toEqual([0, 0])
  comes(free, 200)
  expect([view.came, view.moves.mock.calls.length]).toEqual([1, 1])
  comes(gone, 16, 'error') // a browser draws a sign for it
  expect([view.came, view.moves.mock.calls.length]).toEqual([2, 2])
  // Nobody looks at it any more.
  view.stop()
  comes(free, 300)
  expect([view.came, view.moves.mock.calls.length]).toEqual([2, 2])
})

it('says that its typefaces have come, to the pages that have some of their own', async () => {
  const { board } = await boardOf({ home: ['<p>Tea</p>', '@font-face { font-family: Wide; src: url(../assets/wide.woff2) }'], cart: ['<p>Bag</p>'] })
  const [home, cart] = ['home', 'cart'].map((name) => drawn(board, name))
  document.fonts.dispatchEvent(new Event('loadingdone'))
  expect([home, cart].map((view) => view.moves.mock.calls.length)).toEqual([1, 0])
})

it('has the canvas draw anew what it has over its frames', async () => {
  const { studio } = await studioOf({ home: ['<p>Tea</p>'] })
  const canvas = (studio.canvas = new Canvas(studio, document.body.appendChild(document.createElement('div'))))
  canvas.draw()
  studio.draw = vi.fn()
  canvas.viewOf('home').arrived()
  expect(studio.draw).toHaveBeenCalledTimes(1)
  canvas.stage.stop()
})

it('has the check look at the page again, also when it comes while that is under way', async () => {
  const asked = []
  vi.stubGlobal('requestIdleCallback', (work) => asked.push(work))
  vi.stubGlobal('cancelIdleCallback', () => {})
  let now = 0
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 20)) // two steps in each bit
  const { studio, board } = await studioOf({ home: ['<img id="photo" src="../assets/a.png" alt="Tea"><p>Tea</p><p>Cakes</p>'] }, {}, { 'shop/assets/a.png': 'PNG' })
  const view = studio.canvas.viewOf('home')
  studio.canvas.viewOf = () => view
  const photo = view.root.querySelector('img')
  const { box } = view
  let wide = 0
  view.box = (key) => (view.el(key) === photo ? { x: 0, y: 0, width: wide, height: wide / 6 } : box(key))
  view.moves = () => studio.draw()
  const pane = new Pane(studio)
  studio.draw = () => studio.board && pane.check()
  const bits = (most = Infinity) => {
    for (let n = 0; asked.length && n < most; n++) asked.shift()()
    return pane.check().found.filter(({ title }) => title === 'Sticks out').map(({ text }) => text)
  }
  pane.check()
  expect(bits()).toEqual([])
  wide = 900
  comes(photo, 150)
  expect(bits(3)).toEqual([])
  wide = 1200
  comes(photo, 200)
  expect(bits()).toEqual([`It goes ${1200 - board.frame('home').width} px past the right edge of a page ${board.frame('home').width} px wide.`])
  clock.mockRestore()
  studio.close()
})
