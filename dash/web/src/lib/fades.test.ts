import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FADE, fades } from './fades'

// A page that is not laid out has no sizes: the column is given them here, and its observer says so as a browser's does.
let sized: (() => void)[] = []
beforeEach(() => {
  sized = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private says: () => void) {}
      observe() {
        sized.push(this.says)
      }
      disconnect() {
        sized = sized.filter((says) => says !== this.says)
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

function column(high: number, holds: number) {
  const at = document.createElement('div')
  const held = at.appendChild(document.createElement('div'))
  const sizes = { high, holds }
  Object.defineProperties(at, { clientHeight: { get: () => sizes.high }, scrollHeight: { get: () => Math.max(sizes.high, sizes.holds) } })
  const end = fades(held)
  const settle = () => sized.forEach((says) => says())
  settle()
  return {
    at,
    end,
    said: () => [at.hasAttribute('data-goes-past'), at.style.getPropertyValue('--fade-head'), at.style.getPropertyValue('--fade-foot')],
    scroll: (top: number) => {
      at.scrollTop = top
      at.dispatchEvent(new Event('scroll'))
    },
    size: (next: Partial<typeof sizes>) => {
      Object.assign(sizes, next)
      settle()
    },
  }
}

it('leaves a column alone that ends in sight', () => {
  expect(column(400, 400).said()).toEqual([false, '0px', '0px'])
})

it('fades a column at the end where it goes on, and not beyond that end', () => {
  const bar = column(400, 700)
  expect(bar.said()).toEqual([true, '0px', `${FADE}px`])
  bar.scroll(10)
  expect(bar.said()).toEqual([true, '10px', `${FADE}px`])
  bar.scroll(150)
  expect(bar.said()).toEqual([true, `${FADE}px`, `${FADE}px`])
  bar.scroll(300)
  expect(bar.said()).toEqual([true, `${FADE}px`, '0px'])
})

it('follows a window that is made higher, and a column that gets more', () => {
  const bar = column(400, 700)
  bar.size({ high: 800 })
  expect(bar.said()).toEqual([false, '0px', '0px'])
  bar.size({ holds: 810 })
  expect(bar.said()).toEqual([true, '0px', '10px'])
})

it('writes into the page only what is another', () => {
  const bar = column(400, 700)
  const writes = vi.spyOn(bar.at.style, 'setProperty')
  bar.scroll(0)
  bar.size({ holds: 705 })
  expect(writes).not.toHaveBeenCalled()
  bar.end?.()
  bar.scroll(100)
  expect(writes).not.toHaveBeenCalled()
  expect(sized).toEqual([])
})
