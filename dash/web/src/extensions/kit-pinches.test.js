// Two fingers that pinch, which a browser tells a page of as of a wheel with Ctrl, and the web view on Linux not at all
// (kit/pinches.js). The window here is a stand-in, which keeps who listens to it.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mendPinches, pinchAt } from '../../../internal/extensions/kit/pinches.js'

let heard, wheels, win
beforeEach(() => {
  document.body.innerHTML = '<div id="canvas"><span id="thing"></span></div><p id="text">A text</p><iframe id="frame"></iframe>'
  heard = {}
  wheels = []
  document.getElementById('canvas').addEventListener('wheel', (event) => {
    event.preventDefault()
    wheels.push(event)
  })
  win = {
    document,
    WheelEvent,
    innerWidth: 1000,
    innerHeight: 500,
    addEventListener: (type, hears) => (heard[type] = hears),
    removeEventListener: (type, hears) => heard[type] === hears && delete heard[type],
  }
  win.parent = win
})

const at = (id) => document.getElementById(id)
// nearer is how much nearer a canvas goes for the wheels that it heard, as Chrome and Firefox count them.
const nearer = () => wheels.reduce((all, { deltaY }) => all * Math.exp(-deltaY / 100), 1)

describe('two fingers that pinch, as the window on Linux tells of them', () => {
  // under is what lies at a place of the page.
  const under = (thing) => (document.elementFromPoint = vi.fn(() => thing))

  it('come to what lies under the pointer, in a shadow root too', () => {
    under(at('thing'))
    pinchAt(win, { times: 2, x: 0.25, y: 0.5 })
    expect(document.elementFromPoint).toHaveBeenCalledWith(250, 250)
    expect(nearer()).toBeCloseTo(2)
    expect(wheels[0]).toMatchObject({ ctrlKey: true, clientX: 250, clientY: 250, deltaMode: 0 })
    const inner = at('thing').attachShadow({ mode: 'open' })
    inner.innerHTML = '<b></b>'
    inner.elementFromPoint = () => inner.firstChild
    inner.addEventListener('wheel', (event) => expect(event.target).toBe(inner.firstChild))
    pinchAt(win, { times: 2, x: 0.25, y: 0.5 })
    expect(nearer()).toBeCloseTo(4)
    expect.assertions(5)
  })

  it('go on to the page of a frame, at the same place there', () => {
    const frame = at('frame')
    const says = vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(() => {})
    frame.getBoundingClientRect = () => ({ left: 200, top: 100, width: 400, height: 200 })
    under(frame)
    pinchAt(win, { times: 1.5, x: 0.4, y: 0.4 })
    expect(says).toHaveBeenCalledWith({ forge: 'pinch', times: 1.5, x: 0.5, y: 0.5 }, '*')
    expect(wheels).toEqual([])
  })

  it('are heard there from the page around it alone, until it has no use for them', () => {
    win.parent = {}
    const stop = mendPinches(win)
    under(at('thing'))
    const data = { forge: 'pinch', times: 1.5, x: 0.5, y: 0.5 }
    heard.message({ source: {}, data })
    heard.message({ source: win.parent, data: { forge: 'pressed?' } })
    heard.message({ source: win.parent, data: 'pinch' })
    expect(wheels).toEqual([])
    heard.message({ source: win.parent, data })
    expect(nearer()).toBeCloseTo(1.5)
    // The page itself hears nothing that it says.
    win.parent = win
    heard.message({ source: win, data })
    expect(wheels).toHaveLength(1)
    stop()
    expect(heard).toEqual({})
  })

  it('are nothing where nothing lies, or where they say nothing', () => {
    under(null)
    pinchAt(win, { times: 1.5, x: 2, y: 2 })
    under(at('thing'))
    pinchAt(win, { times: 0, x: 0.5, y: 0.5 })
    pinchAt(win, { times: Number.NaN, x: 0.5, y: 0.5 })
    expect(wheels).toEqual([])
  })
})

it('two fingers that pinch leave the page as large as it is in the app’s own window on Windows, where one of Edge’s would make it larger', () => {
  const text = at('text')
  text.addEventListener('wheel', (event) => event.stopPropagation(), true) // as a terminal does
  const turn = (ctrlKey) => text.dispatchEvent(new WheelEvent('wheel', { deltaY: -20, ctrlKey, bubbles: true, cancelable: true }))
  let stop = mendPinches(window)
  expect(turn(true)).toBe(true) // in a browser it is the browser's
  stop()
  const { style } = document.documentElement
  expect(style.touchAction).toBe('')
  window.chrome = { webview: {} }
  stop = mendPinches(window)
  expect(turn(true)).toBe(false)
  expect(turn(false)).toBe(true)
  expect(style.touchAction).toBe('pan-x pan-y') // fingers on a screen scroll, and do no more
  stop()
  delete window.chrome
  style.touchAction = ''
  expect(turn(true)).toBe(true)
})
