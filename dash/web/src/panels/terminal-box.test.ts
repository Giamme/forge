// A terminal's box: what the app is told of how the page shows it, and when it takes a new size.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Sight } from '@/lib/terminals'
import { followBox, hasRoom, noteDrawn, sizeIn, watchSight } from './terminal-box'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('how the page shows a terminal', () => {
  let intersect: (on: boolean) => void
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(told: (entries: { isIntersecting: boolean }[]) => void) {
          intersect = (on) => told([{ isIntersecting: on }])
        }
        observe() {}
        disconnect() {}
      },
    )
  })
  const settled = () => new Promise<void>((done) => queueMicrotask(done))

  it('says whether the person sees it, and whether their keys are in it', async () => {
    const front = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const box = document.body.appendChild(document.createElement('div'))
    const field = box.appendChild(document.createElement('textarea'))
    const other = document.body.appendChild(document.createElement('button'))
    const told: Sight[] = []
    const stop = watchSight(box, (sight) => told.push(sight))
    expect(told.at(-1)).toEqual({ hidden: true, looked: false, held: false }) // not on screen yet
    intersect(true)
    expect(told.at(-1)).toEqual({ hidden: false, looked: true, held: false })
    field.focus()
    await settled()
    expect(told.at(-1)).toEqual({ hidden: false, looked: true, held: true })
    other.focus()
    await settled()
    expect(told.at(-1)).toEqual({ hidden: false, looked: true, held: false })
    // Another window is in front: the program still runs at the page's speed, but nobody sees it.
    field.focus()
    front.mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    expect(told.at(-1)).toEqual({ hidden: false, looked: false, held: false })
    front.mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    expect(told.at(-1)).toEqual({ hidden: false, looked: true, held: true })
    intersect(false)
    expect(told.at(-1)).toEqual({ hidden: true, looked: false, held: false })
    stop()
    const before = told.length
    window.dispatchEvent(new Event('focus'))
    other.focus()
    await settled()
    expect(told.length).toBe(before)
  })

  // Its tile was covered and came back at once: no browser says that what was in it lost the keys.
  it('says that the keys are gone once another element has them, when it was taken out of the page with them', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const box = document.body.appendChild(document.createElement('div'))
    const field = box.appendChild(document.createElement('textarea'))
    const other = document.body.appendChild(document.createElement('button'))
    let held: boolean | undefined
    const stop = watchSight(box, (sight) => (held = sight.held))
    intersect(true)
    field.focus()
    await settled()
    expect(held).toBe(true)
    box.addEventListener('focusout', (event) => event.stopImmediatePropagation(), true)
    other.focus()
    await settled()
    expect(held).toBe(false)
    stop()
  })
})

describe('the size a terminal takes', () => {
  let resized: () => void
  let frames: (() => void)[]
  const frame = () => {
    const now = frames
    frames = []
    now.forEach((run) => run())
  }
  const box = (width: number, height: number) => {
    const element = document.createElement('div')
    const to = (w: number, h: number) => {
      Object.defineProperty(element, 'clientWidth', { value: w, configurable: true })
      Object.defineProperty(element, 'clientHeight', { value: h, configurable: true })
    }
    to(width, height)
    return { element, to: (w: number, h: number) => (to(w, h), resized()) }
  }
  beforeEach(() => {
    vi.useFakeTimers()
    frames = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(told: () => void) {
          resized = told
        }
        observe() {}
        disconnect() {}
      },
    )
  })

  it('is its box at once the first time, and after that the size the box comes to rest at', () => {
    const { element, to } = box(800, 400)
    const fits: string[] = []
    const stop = followBox(element, () => fits.push(`${element.clientWidth}x${element.clientHeight}`))
    frame()
    expect(fits).toEqual(['800x400'])
    to(77, 30) // a tile that floats: one frame of a size nobody asked for
    frame()
    to(600, 300)
    frame()
    expect(fits).toEqual(['800x400'])
    frame()
    expect(fits).toEqual(['800x400', '600x300'])
    // Hidden, and shown again as it was: nothing to do.
    to(0, 0)
    frame()
    to(600, 300)
    frame()
    frame()
    expect(fits).toHaveLength(2)
    // The panel of a drawer that closes is as wide as before, and has no height.
    to(600, 0)
    frame()
    frame()
    expect(hasRoom(element)).toBe(false)
    expect(fits).toHaveLength(2)
    stop()
  })

  it('follows a box that goes on changing, a few times a second', () => {
    const { element, to } = box(800, 400)
    const fits: number[] = []
    followBox(element, () => fits.push(element.clientWidth))
    frame()
    for (let width = 799; width > 779; width--) {
      to(width, 400)
      vi.advanceTimersByTime(16)
      frame()
    }
    expect(fits.length).toBeGreaterThanOrEqual(3)
    expect(fits.length).toBeLessThanOrEqual(4)
    frame()
    frame()
    expect(fits.at(-1)).toBe(780)
  })
})

describe('the size a terminal starts at', () => {
  const sized = (element: Element, width: number, height: number) => vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, height))

  it('is what a panel of that size has room for, by the terminal drawn last', () => {
    expect(sizeIn(800, 600)).toBeUndefined() // none was drawn: the app has a size for that
    const panel = document.body.appendChild(document.createElement('div'))
    panel.className = 'dv-groupview'
    const box = panel.appendChild(document.createElement('div'))
    const screen = box.appendChild(document.createElement('div'))
    screen.className = 'xterm-screen'
    sized(panel, 720, 440)
    sized(screen, 700, 400)
    noteDrawn(box, 100, 25) // 7 by 16 pixels a character, 20 beside them and 40 above
    expect(sizeIn(720, 440)).toEqual({ cols: 100, rows: 25 })
    expect(sizeIn(360, 440)).toEqual({ cols: 48, rows: 25 })
    expect(sizeIn(25, 25)).toBeUndefined()
    sized(screen, 0, 0) // hidden: it says nothing
    noteDrawn(box, 100, 25)
    expect(sizeIn(720, 440)).toEqual({ cols: 100, rows: 25 })
  })
})
