import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// A browser is told apart by how wide the page of a frame finds itself in half the size. jsdom lays nothing out, so the
// width is given here; each test reads the module anew, which asks once.
function browser(width: number) {
  vi.spyOn(HTMLIFrameElement.prototype, 'contentDocument', 'get').mockReturnValue({ documentElement: { clientWidth: width } } as Document)
}

beforeEach(() => vi.resetModules())
afterEach(() => vi.restoreAllMocks())

it('leaves a frame to a browser that hands the interface size on to its page', async () => {
  browser(100)
  const { framesFollowZoom, frameThatFills, frameOfItsSize } = await import('./frame-size')
  expect(framesFollowZoom()).toBe(true)
  expect(frameThatFills()).toBe('h-full w-full')
  expect(frameOfItsSize()).toBe('')
})

it('knows such a browser on a screen at 125% too, where half of the frame does not end at a whole dot', async () => {
  browser(101)
  expect((await import('./frame-size')).framesFollowZoom()).toBe(true)
  vi.resetModules()
  browser(99)
  expect((await import('./frame-size')).framesFollowZoom()).toBe(true)
  vi.resetModules()
  browser(51)
  expect((await import('./frame-size')).framesFollowZoom()).toBe(false)
})

it('scales a frame itself where its page is laid out too small, and asks once', async () => {
  browser(50)
  const make = vi.spyOn(document, 'createElement')
  const { framesFollowZoom, frameThatFills, frameOfItsSize } = await import('./frame-size')
  expect(framesFollowZoom()).toBe(false)
  expect(frameThatFills()).toBe('frame-scaled')
  expect(frameOfItsSize()).toBe('frame-unzoomed')
  expect(make.mock.calls.filter(([name]) => name === 'iframe')).toHaveLength(1)
  expect(document.querySelector('iframe')).toBeNull()
})

it('changes nothing where nothing is laid out', async () => {
  browser(0)
  expect((await import('./frame-size')).framesFollowZoom()).toBe(true)
})

it('asks WebKit again that has not laid the frame out yet, as while the app starts, and goes by its name until then', async () => {
  browser(0)
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/60.5 Safari/605.1.15')
  const { framesFollowZoom } = await import('./frame-size')
  expect(framesFollowZoom()).toBe(false)
  browser(100) // a later one that hands the size on
  expect(framesFollowZoom()).toBe(true)
  browser(50)
  expect(framesFollowZoom()).toBe(true)
})
