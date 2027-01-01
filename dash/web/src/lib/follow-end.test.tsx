// A log that shows its newest line. jsdom has no layout: the box is 100 px high once it shows, a line 20.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFollowEnd } from './follow-end'

let height = 100
let observers: { sized: () => void; on: Set<Element> }[] = []

beforeEach(() => {
  height = 100
  observers = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      own = { sized: () => {}, on: new Set<Element>() }
      constructor(sized: () => void) {
        this.own.sized = sized
        observers.push(this.own)
      }
      observe(el: Element) {
        this.own.on.add(el)
      }
      disconnect() {
        this.own.on.clear()
      }
    },
  )
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => height)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return height && Math.max(height, this.childElementCount * 20)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// resize gives the log a size, as the browser says it: hidden behind another tab it is 0.
function resize(to: number) {
  height = to
  act(() => observers.filter((o) => o.on.size).forEach((o) => o.sized()))
}

function Log({ name = 'a', lines, on, first }: { name?: string; lines: number; on?: boolean; first?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const { follow, setFollow, log } = useFollowEnd(box, name, lines, on, first)
  return (
    <>
      <div ref={box} role="log" {...log}>
        {Array.from({ length: lines }, (_, i) => (
          <p key={i} />
        ))}
      </div>
      <output>{String(follow)}</output>
      <button onClick={() => setFollow(true)}>Follow</button>
    </>
  )
}

const box = () => screen.getByRole('log')
const scroll = (top: number) => {
  box().scrollTop = top
  fireEvent.scroll(box())
}

describe('useFollowEnd', () => {
  it('stays at the end until the user scrolls up, and goes back to it with Follow', () => {
    const { rerender } = render(<Log lines={10} />)
    expect(box().scrollTop).toBe(200)
    rerender(<Log lines={20} />)
    expect(box().scrollTop).toBe(400)
    scroll(100)
    expect(screen.getByRole('status')).toHaveTextContent('false')
    rerender(<Log lines={30} />)
    expect(box().scrollTop).toBe(100)
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    expect(box().scrollTop).toBe(600)
  })

  it('shows its end when its tab comes to the front, first drawn behind another one', () => {
    height = 0
    render(<Log lines={10} />)
    expect(box().scrollTop).toBe(0)
    resize(100)
    expect(box().scrollTop).toBe(200)
  })

  it('keeps whether it follows when its panel is built again, each log its own', () => {
    const { unmount } = render(<Log lines={10} />)
    scroll(40)
    unmount()
    const again = render(<Log lines={10} />)
    expect(box().scrollTop).toBe(0) // its place is its panel's to put back
    expect(box()).not.toHaveAttribute('data-follows')
    again.rerender(<Log name="b" lines={10} />)
    expect(box().scrollTop).toBe(200)
    expect(box()).toHaveAttribute('data-follows')
  })

  it('leaves a log that does not follow at its top', () => {
    render(<Log lines={10} on={false} />)
    expect(box().scrollTop).toBe(0)
    scroll(200)
    expect(screen.getByRole('status')).toHaveTextContent('false')
  })

  it('follows one that opens at another place only from when one goes to its end', () => {
    const { rerender } = render(<Log name="b" lines={10} first={false} />)
    expect([box().scrollTop, screen.getByRole('status').textContent]).toEqual([0, 'false'])
    scroll(100)
    expect(screen.getByRole('status')).toHaveTextContent('true')
    rerender(<Log name="b" lines={12} first={false} />)
    expect(box().scrollTop).toBe(240)
  })
})
