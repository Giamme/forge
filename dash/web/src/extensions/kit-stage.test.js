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

describe('a glide', () => {
  it('ends where it goes to, and never past it, between two zooms that are a hair apart too', () => {
    const frames = []
    vi.stubGlobal('requestAnimationFrame', (run) => frames.push(run))
    vi.stubGlobal('performance', { now: () => 0 })
    const zoom = 0.4018595041322315
    for (const to of [zoom, 0.4018595041322314, zoom * (1 + 1e-9), 0.8]) {
      s.set({ x: -133, y: 0, zoom })
      s.set({ x: 148, y: 10, zoom: to }, { smooth: true })
      const went = [40, 110, 200, 220].map((now) => (frames.pop()(now), s.at.x))
      expect(went).toEqual(went.toSorted((a, b) => a - b))
      expect(went[0]).toBeGreaterThan(-133)
      expect(s.at).toEqual({ x: 148, y: 10, zoom: to })
    }
    expect(frames).toEqual([])
  })

  it('says of each picture on the way that it glides, and goes where the page sends it from there', () => {
    const steps = []
    vi.stubGlobal('requestAnimationFrame', (step) => steps.push(step))
    vi.stubGlobal('cancelAnimationFrame', (id) => (steps[id - 1] = null))
    const told = []
    const view = document.createElement('div')
    const own = stage(view, view.appendChild(document.createElement('div')), {
      changed: ({ x }, glides) => {
        told.push([Math.round(x), glides])
        if (told.length === 3) own.set({ x: 7 })
      },
    })
    own.set({ x: 10 })
    own.set({ x: 100 }, { smooth: true })
    const start = performance.now()
    for (let i = 0; i < steps.length; i++) steps[i]?.(start + 80 * (i + 1))
    expect(told.map(([, glides]) => glides)).toEqual([false, true, true, false])
    expect(told.at(-1)[0]).toBe(7) // and it stays there
    expect(own.at.x).toBe(7)
  })
})

describe('a step of somebody who pans or zooms', () => {
  it('has what the page draws over the world drawn at once, but not a thousand times a second', () => {
    let now = 0
    vi.stubGlobal('performance', { now: () => now })
    const told = []
    const view = document.createElement('div')
    const own = stage(view, view.appendChild(document.createElement('div')), { changed: ({ y }, atOnce) => told.push([y, atOnce]) })
    for (const at of [100, 103, 107, 120]) {
      now = at
      view.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, cancelable: true }))
    }
    expect(told).toEqual([[-10, true], [-20, false], [-30, true], [-40, true]])
    now = 200
    own.set({ y: 0 }) // the page's own, which draws it itself
    expect(told.at(-1)).toEqual([0, false])
  })
})

describe('a world that takes long to draw', () => {
  it('moves as a picture of itself, and is drawn where it rests, or where it gets too near or too far for its picture', () => {
    vi.useFakeTimers()
    const view = document.createElement('div')
    const world = view.appendChild(document.createElement('div'))
    const own = stage(view, world, { heavy: true })
    const lens = world.parentElement
    expect(lens.parentElement).toBe(view)
    const now = () => [world.style.transform, lens.style.transform, lens.style.willChange]
    own.set({ x: 10, y: 20, zoom: 1 })
    expect(now()).toEqual(['translate(10px, 20px) scale(1)', '', ''])
    own.set({ x: 15, y: 26 })
    expect(now()).toEqual(['translate(10px, 20px) scale(1)', 'translate(5px, 6px)', 'transform'])
    own.set({ x: 10, y: 20, zoom: 2 })
    expect(now()).toEqual(['translate(10px, 20px) scale(1)', 'translate(-10px, -20px) scale(2)', 'transform'])
    vi.advanceTimersByTime(160)
    expect(now()).toEqual(['translate(10px, 20px) scale(2)', '', 'transform'])
    vi.advanceTimersByTime(1040)
    expect(now()).toEqual(['translate(10px, 20px) scale(2)', '', ''])
    own.set({ zoom: 0.5 })
    expect(now()).toEqual(['translate(10px, 20px) scale(0.5)', '', ''])
    vi.useRealTimers()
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
  it('is as near again as it was fitted in, whatever the page fits in with else', () => {
    s.fit({ x: 0, y: 0, width: 100, height: 50 }, { smooth: false, most: 2 })
    expect(again(s.place, 0, 0, 600, 400)).toBe(true)
    expect(at()).toEqual([200, 150, 2])
    expect(s.back({ fitted: { x: 0, y: 0, width: 100, height: 50 }, most: null }, { most: 3 })).toBe(true) // no end of it, in a file
    expect(at()).toEqual([150, 125, 3])
  })
  it('is told from what is none, so that a page can begin as it does the first time', () => {
    s.set({ x: 7, y: 7 })
    for (const kept of [undefined, null, {}, { x: 1, y: 2, zoom: 3 }, { middle: { x: null, y: null }, zoom: 1 }, { middle: { x: 1, y: 2 } }]) expect(s.back(kept)).toBe(false)
    expect(at()).toEqual([7, 7, 1])
  })
  it('is all that there is to see, when it would show none of it', () => {
    const all = { x: 0, y: 0, width: 1000, height: 300 }
    expect(s.back({ middle: { x: 9000, y: 0 }, zoom: 1 }, { all })).toBe(true)
    expect(at()).toEqual([50, 125, 0.5])
    s.back({ middle: { x: 1290, y: 200 }, zoom: 1 }, { all }) // 10 px of it at the left
    expect(at()).toEqual([50, 125, 0.5])
    s.back({ middle: { x: 1200, y: 200 }, zoom: 1 }, { all })
    expect(at()).toEqual([-900, 0, 1])
  })
  it('waits for a view that is not shown yet, unless somebody goes elsewhere', () => {
    const all = { x: 0, y: 0, width: 1000, height: 300 }
    becomes(0, 0, 0, 0)
    expect(s.place).toEqual({ middle: { x: 300, y: 200 }, zoom: 1 }) // as it was when it was last seen
    expect(s.back({ middle: { x: 100, y: 100 }, zoom: 2 }, { all })).toBe(true)
    becomes(200, 40, 600, 400)
    expect(at()).toEqual([100, 0, 2])
    becomes(0, 0, 0, 0)
    s.fit(all)
    becomes(200, 40, 600, 400)
    expect(at()).toEqual([50, 125, 0.5])
    becomes(0, 0, 0, 0)
    s.fit(all)
    s.set({ x: 1, y: 2, zoom: 3 })
    becomes(200, 40, 600, 400)
    expect(at()).toEqual([1, 2, 3])
  })
})

describe('a page that has just opened', () => {
  // Its first drawing may come before its panes have their width.
  const open = (options) => {
    place = [200, 40, 604, 400]
    const view = document.createElement('div')
    Object.defineProperties(view, { clientWidth: { get: () => place[2] }, clientHeight: { get: () => place[3] } })
    view.getBoundingClientRect = () => new DOMRect(...place)
    s = stage(view, view.appendChild(document.createElement('div')), { padding: 50, ...options })
  }
  it('comes to the very place it was left at, once it has its size', () => {
    for (const [kept, there] of [
      [{ fitted: { x: 0, y: 0, width: 1000, height: 300 } }, [50, 125, 0.5]],
      [{ middle: { x: 100, y: 100 }, zoom: 2 }, [100, 0, 2]],
    ]) {
      open()
      s.back(kept)
      becomes(200, 40, 600, 400)
      expect(at()).toEqual(there)
      becomes(200, 40, 800, 400) // from then on it is a window that changes
      expect(at()).toEqual(kept.fitted ? [50, 95, 0.7] : there)
    }
  })
  it('stays where somebody has gone by then', () => {
    open()
    s.back({ middle: { x: 100, y: 100 }, zoom: 2 })
    s.set({ x: 1, y: 2, zoom: 3 })
    becomes(200, 40, 600, 400)
    expect(at()).toEqual([1, 2, 3])
  })
  it('glides on when it has the size that it had', () => {
    open()
    s.set({ x: 0, y: 0, zoom: 1 })
    s.fit({ x: 0, y: 0, width: 1000, height: 300 })
    becomes(200, 40, 604, 400)
    expect(at()).toEqual([0, 0, 1])
    s.stop()
  })
})

describe('the name of what is fitted in', () => {
  it('has its room over it, from wherever one comes', () => {
    const view = document.createElement('div')
    Object.defineProperties(view, { clientWidth: { get: () => 600 }, clientHeight: { get: () => 400 } })
    s = stage(view, view.appendChild(document.createElement('div')), { padding: 50, head: 20 })
    for (const zoom of [0.1, 1, 8]) {
      s.set({ zoom })
      s.fit({ x: 0, y: 0, width: 200, height: 560 }, { smooth: false })
      expect(at()).toEqual([250, 70, 0.5])
    }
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

describe('the keys that zoom', () => {
  let box
  beforeEach(() => {
    const view = document.createElement('div')
    Object.defineProperties(view, { clientWidth: { value: 600 }, clientHeight: { value: 400 } })
    view.getBoundingClientRect = () => new DOMRect(...place)
    s = stage(view, view.appendChild(document.createElement('div')), { padding: 50, about: () => box })
  })
  it('go in on what is picked, which comes to the middle, and out around it', () => {
    box = { x: 100, y: 100, width: 100, height: 100 }
    s.zoomTo(2, { smooth: false })
    expect(at()).toEqual([-75, -125, 2])
    s.zoomTo(1, { smooth: false })
    expect(at()).toEqual([75, 25, 1])
  })
  it('go in on the middle of the view when nothing is picked, or it is out of sight', () => {
    box = null
    s.zoomTo(2, { smooth: false })
    expect(at()).toEqual([-300, -200, 2])
    s.set({ x: 0, y: 0, zoom: 1 })
    box = { x: 2000, y: 100, width: 100, height: 100 }
    s.zoomTo(2, { smooth: false })
    expect(at()).toEqual([-300, -200, 2])
  })
})

describe('the space bar', () => {
  const key = (target, type, code, more = {}) => target.dispatchEvent(Object.assign(new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true }), more))
  const button = () => document.body.appendChild(document.createElement('button'))
  it('is the button’s that the keyboard went to, and the view’s after a press with the pointer', () => {
    const one = button()
    key(one, 'keydown', 'Tab')
    key(one, 'keydown', 'Space')
    expect(s.panning).toBe(false)
    key(one, 'keyup', 'Space')
    one.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    key(one, 'keydown', 'Space')
    expect(s.panning).toBe(true)
    key(one, 'keyup', 'Space')
    expect(s.panning).toBe(false)
    key(one, 'keydown', 'Tab')
    key(one, 'keydown', 'Space')
    expect(s.panning).toBe(false)
  })
})
