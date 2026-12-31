// The small pictures of components among the assets: a component is drawn as wide as it needs to be, and one that is a long
// strip, such as the header of a page, asks for a row of its own.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { boardOf } from './drawn-frame.js'

const BAR = '<!doctype html><html lang="en"><head></head><body><header id="bar">Tea</header></body></html>'
const NEEDS = 700 // px that what is in the header takes

let drawn // the widths it was drawn at
beforeEach(async () => {
  drawn = []
  // Everything is in view at once, and a header is as wide as its page and 60 px high.
  vi.stubGlobal('IntersectionObserver', class {
    constructor(says) {
      this.says = says
    }
    observe(target) {
      this.says([{ target, isIntersecting: true }])
    }
    unobserve() {}
  })
  const draw = FrameView.prototype.draw
  vi.spyOn(FrameView.prototype, 'draw').mockImplementation(function (board, file, env) {
    drawn.push(env.width)
    draw.call(this, board, file, env)
  })
  vi.spyOn(FrameView.prototype, 'box').mockImplementation(function () {
    return { x: 0, y: 0, width: this.width, height: 60 }
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => drawn.at(-1))
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => Math.max(NEEDS, drawn.at(-1)))
  await import('../../../internal/extensions/builtin/design/view/preview.js')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('is drawn wider until what is in it has room, once, and is a strip then', async () => {
  const { board } = await boardOf({ home: ['<p>Tea</p>'] }, { 'shop/components/bar.html': BAR })
  const [bar] = board.page('components/bar.html').body.children
  const what = { board, file: 'components/bar.html', width: 390, height: 600, scheme: 'light', key: bar.key }
  const el = document.createElement('design-view')
  el.what = { ...what, wider: [768, 1280] }
  document.body.append(el)
  expect(drawn).toEqual([390, 768])
  expect(el.hasAttribute('data-strip')).toBe(true)
  // As long as the component says the same, there is no need to look for it again.
  el.what = { ...what, wider: [768, 1280], scheme: 'dark' }
  expect(drawn).toEqual([390, 768, 768])
  // Where it stands on a page, it is as wide as there.
  el.what = { ...what, width: 300 }
  expect(drawn.at(-1)).toBe(300)
  expect(el.hasAttribute('data-strip')).toBe(false)
})

it('is a picture: a screen reader finds none of the links and keys that are drawn in it', async () => {
  const { board } = await boardOf({ home: ['<button>Buy</button>'] })
  const el = document.createElement('design-view')
  el.what = { board, file: 'screens/home.html', width: 390, height: 600, scheme: 'light' }
  document.body.append(el)
  expect(drawn).toEqual([390])
  expect(el.inert).toBe(true)
})

it('is as wide as where a tile shows it largest, and as the next of its sizes on the board where it has no room there', async () => {
  const [{ render }, { looks }] = await Promise.all([
    import('../../../internal/extensions/kit/html.js'),
    import('../../../internal/extensions/builtin/design/view/tiles.js'),
  ])
  const copy = ['<header data-component="bar">Tea</header>']
  const { board } = await boardOf({ home: copy, tablet: copy, phone: copy }, { 'shop/components/bar.html': BAR })
  const page = board.page('components/bar.html')
  const wide = { home: 1280, tablet: 800, phone: 390 }
  const studio = { board, scheme: 'light', canvas: { viewOf: (id) => ({ box: () => ({ width: wide[id], height: 60 }) }) } }
  render(looks(studio, { name: 'bar', file: 'components/bar.html', page, node: page.body.children[0] }), document.body)
  expect(drawn).toEqual([390, 800])
})

it('is placed anew once a picture in it has come', async () => {
  const { board } = await boardOf({ home: ['<p>Tea</p>'] }, { 'shop/components/photo.html': BAR.replace(/<header.*header>/, '<img src="../assets/a.png" alt="Tea">') })
  const [photo] = board.page('components/photo.html').body.children
  let size = { width: 0, height: 0 }
  FrameView.prototype.box.mockImplementation(() => ({ x: 0, y: 0, ...size }))
  const el = document.createElement('design-view')
  el.what = { board, file: 'components/photo.html', width: 390, height: 600, scheme: 'light', key: photo.key }
  document.body.append(el)
  expect(el.firstChild.style.transform).toBe('')
  size = { width: 780, height: 100 }
  const image = el.view.root.querySelector('img')
  Object.defineProperty(image, 'offsetHeight', { value: 100 })
  image.dispatchEvent(new Event('load'))
  expect(el.firstChild.style.transform).toMatch(/translate\(.*\) scale\(/)
})

it('breaks no words of a thing in a line because its page is narrow, be that its own page or that of a copy alone', async () => {
  const key = '<button data-component="buy">Add to basket</button>'
  const { board } = await boardOf({ copy: [key], home: [`<main>${key}</main>`] }, { 'shop/components/buy.html': BAR.replace(/<header.*header>/, key) })
  const isFree = (file, more) => {
    const el = document.createElement('design-view')
    el.what = { board, file, width: 70, height: 600, scheme: 'light', ...more }
    document.body.append(el)
    return el.view.body.matches('[data-design~="hugs"]')
  }
  expect([isFree('components/buy.html'), isFree('frames/copy.html', { copy: true }), isFree('frames/home.html')]).toEqual([true, true, false])
})
