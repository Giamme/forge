// What one was brought to on a page stays in view while the parts above it come, and is let go of with the first thing one does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bringIntoView } from './stays-in-view'

const brought = vi.fn()
const watched = new Set<() => void>()
let column: HTMLElement
let section: HTMLElement
let height = 900

// The page's parts come or go: it is that high from now on.
const grows = (to: number) => {
  height = to
  for (const tell of watched) tell()
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly told: () => void
      constructor(told: () => void) {
        this.told = told
      }
      observe = () => {
        watched.add(this.told)
        this.told() // as a browser tells of the size that is there
      }
      disconnect = () => watched.delete(this.told)
    },
  )
  document.body.innerHTML = '<div><section>Themes</section><section>About</section></div>'
  column = document.querySelector('div')!
  section = document.querySelector<HTMLElement>('section:last-child')!
  height = 900
  Object.defineProperty(column, 'clientHeight', { configurable: true, get: () => height })
  section.scrollIntoView = brought
})
afterEach(() => {
  watched.clear()
  brought.mockReset()
  vi.unstubAllGlobals()
})

describe('what one was brought to', () => {
  it('is brought into view again as the page above it grows, and each time told of', () => {
    const moved = vi.fn()
    bringIntoView(section, column, 'start', moved)
    expect(brought).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    grows(1500)
    grows(1500)
    expect(brought).toHaveBeenCalledTimes(2)
    expect(moved).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['a press', new Event('pointerdown', { bubbles: true })],
    ['a turn of the wheel', new Event('wheel', { bubbles: true })],
    ['a key', new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })],
  ])('is let go of with %s: the page is the person’s then', (_, act) => {
    bringIntoView(section, column, 'center')
    document.body.dispatchEvent(act)
    grows(1500)
    expect(brought).toHaveBeenCalledOnce()
    expect(watched.size).toBe(0)
  })

  it('is let go of by who brought it, and once it is gone', () => {
    bringIntoView(section, column, 'start')()
    expect(watched.size).toBe(0)
    bringIntoView(section, column, 'start')
    section.remove()
    grows(1500)
    expect(watched.size).toBe(0)
    expect(brought).toHaveBeenCalledTimes(2)
  })
})
