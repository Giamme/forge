// A talk that opens at a place in it, and stays where one reads as more comes above it. jsdom has no layout: a message is 20 px
// high, and the box has the height that a test gives it, none behind another tab.
import { act, fireEvent, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOpensAt, useStaysPut } from './opens-at'

let height = 0
const watching = new Set<() => void>()
const came = vi.fn()

beforeEach(() => {
  height = 100
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(readonly tell: () => void) {}
      observe = () => watching.add(this.tell)
      disconnect = () => watching.delete(this.tell)
    },
  )
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return this.role === 'log' ? height : this.childElementCount * 20
  })
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return [...this.parentElement!.children].indexOf(this) * 20
  })
  Element.prototype.scrollIntoView = function (this: HTMLElement) {
    came(this.dataset.n)
  }
})

afterEach(() => {
  watching.clear()
  came.mockReset()
  delete (Element.prototype as Partial<Element>).scrollIntoView
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// sized tells of new sizes, as the browser does: of the box as its tab is opened, of the talk as more comes.
const sized = (to = height) => {
  height = to
  act(() => [...watching].forEach((tell) => tell()))
}

function Chat({ name = 'k1', at, inside, from = 1, to = 9 }: { name?: string; at?: number; inside?: string; from?: number; to?: number }) {
  const box = useRef<HTMLDivElement>(null)
  useOpensAt(box, name, at !== undefined && at >= from && at <= to, `[data-n="${at}"]`, inside)
  useStaysPut(box, from)
  return (
    <div ref={box} role="log">
      <div>
        {Array.from({ length: to - from + 1 }, (_, i) => (
          <p key={from + i} data-n={from + i}>
            {i === 4 && <b data-n="in the fifth" />}
          </p>
        ))}
      </div>
    </div>
  )
}

describe('a talk that opens at a place in it', () => {
  it('brings that into view, and again as more comes, until the person moves on', () => {
    const { rerender } = render(<Chat at={5} />)
    expect(came.mock.calls).toEqual([['5']])
    rerender(<Chat at={5} to={12} />)
    sized()
    expect(came.mock.calls).toEqual([['5'], ['5']])
    fireEvent.wheel(document.body)
    rerender(<Chat at={5} to={20} />)
    sized()
    expect(came).toHaveBeenCalledTimes(2)
  })

  it('opens at a place inside the message, where that is there', () => {
    render(<Chat at={5} inside="b" />)
    render(<Chat at={6} inside="b" name="k2" />)
    expect(came.mock.calls).toEqual([['in the fifth'], ['6']])
  })

  it('waits for its tab to be opened: behind another it has no size, and does not scroll', () => {
    height = 0
    render(<Chat at={5} />)
    expect(came).not.toHaveBeenCalled()
    sized(100)
    expect(came.mock.calls).toEqual([['5']])
  })

  it('waits for the message to be there', () => {
    const { rerender } = render(<Chat at={15} />)
    expect(came).not.toHaveBeenCalled()
    rerender(<Chat at={15} to={20} />)
    expect(came.mock.calls).toEqual([['15']])
  })

  it('does so once: the next time it is where one left it', () => {
    render(<Chat at={5} />).unmount()
    render(<Chat at={5} />)
    expect(came).toHaveBeenCalledTimes(1)
    render(<Chat at={5} name="k2" />) // the page of another run
    expect(came).toHaveBeenCalledTimes(2)
  })
})

describe('a talk that more comes above', () => {
  it('stays where one reads', () => {
    const { rerender, getByRole } = render(<Chat from={301} to={320} />)
    const box = getByRole('log')
    box.scrollTop = 60
    rerender(<Chat from={301} to={340} />) // below: nothing moves
    expect(box.scrollTop).toBe(60)
    rerender(<Chat from={251} to={340} />) // fifty above, of 20 px each
    expect(box.scrollTop).toBe(1060)
  })
})
