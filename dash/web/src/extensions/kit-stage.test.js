// The kit's surface that pans and zooms: where it goes to show something.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stage } from '../../../internal/extensions/kit/stage.js'

let s
let place // where the view is in the window: [left, top, width, height]
let looks // what the browser calls when the size of the view changed
const at = () => Object.values(s.at).map((n) => Math.round(n * 100) / 100)
const becomes = (...next) => {
  place = next
  looks()
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(run) {
      looks = run
    }
    observe() {}
    disconnect() {}
  })
  place = [200, 40, 600, 400]
  const view = document.createElement('div')
  Object.defineProperties(view, { clientWidth: { get: () => place[2] }, clientHeight: { get: () => place[3] } })
  view.getBoundingClientRect = () => new DOMRect(...place)
  s = stage(view, view.appendChild(document.createElement('div')), { padding: 50 })
  looks() // a first time, as a browser does
})
afterEach(() => vi.unstubAllGlobals())

describe('show', () => {
  const box = (x, y, width = 100, height = 100) => ({ x, y, width, height })
  it('leaves the view alone when the thing is in it', () => {
    s.show(box(480, 290), { smooth: false })
    expect(at()).toEqual([0, 0, 1])
  })
  it('puts what is out of it in the middle, at the same zoom', () => {
    s.show(box(900, 0), { smooth: false })
    expect(at()).toEqual([-650, 150, 1])
  })
  it('with near, goes no further than it must', () => {
    s.show(box(900, 200), { smooth: false, near: true })
    expect(at()).toEqual([-450, 0, 1])
    s.show(box(200, -300), { smooth: false, near: true })
    expect(at()).toEqual([-150, 350, 1])
  })
  it('fits in what is larger than the view', () => {
    s.show(box(0, 0, 1000, 300), { smooth: false, near: true })
    expect(at()).toEqual([50, 125, 0.5])
  })
  it('centres on the one axis on which the thing takes nearly all of the room', () => {
    s.show(box(700, 10, 100, 340), { smooth: false, near: true })
    expect(at()).toEqual([-250, 20, 1])
  })
})

describe('a place that is kept', () => {
  // again is the page opened anew, in a window of another size; what is kept went through a file.
  const again = (kept, ...size) => {
    place = size
    s.set({ x: 0, y: 0, zoom: 1 })
    return s.back(JSON.parse(JSON.stringify(kept)))
  }
  it('has the same thing in the middle, as near, in a view of any size', () => {
    s.set({ x: -1700, y: -200, zoom: 2 }) // in a large window: what is at 1000, 200 is in the middle
    const kept = s.place
    expect(again(kept, 0, 0, 300, 200)).toBe(true)
    expect(at()).toEqual([-1850, -300, 2])
    expect(s.world({ clientX: 150, clientY: 100 })).toEqual({ x: 1000, y: 200 })
  })
  it('is whole again when it was fitted in', () => {
    s.fit({ x: 0, y: 0, width: 1000, height: 300 }, { smooth: false })
    expect(again(s.place, 0, 0, 300, 400)).toBe(true)
    expect(at()).toEqual([50, 170, 0.2])
    expect(s.fitted).toBe(true)
  })
  it('is told from what is none, so that a page can begin as it does the first time', () => {
    s.set({ x: 7, y: 7 })
    for (const kept of [undefined, null, {}, { x: 1, y: 2, zoom: 3 }]) expect(s.back(kept)).toBe(false)
    expect(at()).toEqual([7, 7, 1])
  })
})

describe('when the view gets another size', () => {
  it('keeps things where they are on the screen', () => {
    s.set({ x: 10, y: 20, zoom: 2 })
    becomes(0, 40, 800, 400) // the pane at its left went away
    expect(at()).toEqual([210, 20, 2])
    becomes(0, 0, 0, 0) // not shown
    becomes(200, 60, 500, 380)
    expect(at()).toEqual([10, 0, 2])
  })
  it('keeps whole what was fitted into it, until somebody moves it', () => {
    expect(s.fitted).toBe(false)
    s.fit({ x: 0, y: 0, width: 1000, height: 300 }, { smooth: false })
    expect(at()).toEqual([50, 125, 0.5])
    becomes(0, 40, 800, 400)
    expect(at()).toEqual([50, 95, 0.7])
    expect(s.fitted).toBe(true)
    s.set({ x: 40 })
    expect(s.fitted).toBe(false)
    becomes(200, 40, 600, 400)
    expect(at()).toEqual([-160, 95, 0.7])
  })
  it('keeps clear of what lies over its lower end', () => {
    s.fit({ x: 0, y: 0, width: 200, height: 400 }, { smooth: false, foot: 100 })
    expect(at()).toEqual([250, 50, 0.5]) // in the middle of the upper 300 px
    becomes(200, 40, 600, 700)
    expect(at()).toEqual([200, 100, 1])
  })
})
