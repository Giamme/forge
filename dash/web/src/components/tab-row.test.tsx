// A row of tabs with more of them than it has room for.
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bringIntoRow, useTabRow } from './tab-row'

afterEach(() => vi.restoreAllMocks())

const TAB = 100
function Row({ tabs, chosen }: { tabs: number; chosen: number }) {
  const row = useTabRow<HTMLDivElement>(`${chosen} ${tabs}`)
  return (
    <div {...row} role="tablist">
      {Array.from({ length: tabs }, (_, i) => (
        <span key={i} role="tab" data-chosen={i === chosen || undefined} data-at={i}>
          {i}
        </span>
      ))}
    </div>
  )
}

// The page has no layout here: a tab is 100 wide, the row 250, and it scrolls no further than its tabs reach.
function laidOut() {
  let left = 0
  vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(() => left)
  vi.spyOn(Element.prototype, 'scrollLeft', 'set').mockImplementation(function (this: Element, to: number) {
    left = Math.max(0, Math.min(to, this.scrollWidth - 250))
  })
  const at = (element: HTMLElement) => Number(element.dataset.at ?? 0)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return at(this) * TAB
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(TAB)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(250)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return this.children.length * TAB
  })
}

const box = (sizes: object) => Object.assign(Object.create(null) as object, sizes) as HTMLElement
const after = (row: { clientWidth: number; scrollLeft: number }, tab: { offsetLeft: number; offsetWidth: number }) => {
  const own = box(row)
  bringIntoRow(own, box(tab))
  return own.scrollLeft
}

describe('a row of tabs', () => {
  it('scrolls just far enough to show a tab whole and clear of where it fades, or its start when it is wider', () => {
    expect(after({ clientWidth: 300, scrollLeft: 0 }, { offsetLeft: 100, offsetWidth: 120 })).toBe(0) // in sight already
    expect(after({ clientWidth: 300, scrollLeft: 0 }, { offsetLeft: 400, offsetWidth: 120 })).toBe(248)
    expect(after({ clientWidth: 300, scrollLeft: 500 }, { offsetLeft: 400, offsetWidth: 120 })).toBe(372)
    expect(after({ clientWidth: 300, scrollLeft: 500 }, { offsetLeft: 10, offsetWidth: 120 })).toBe(0)
    expect(after({ clientWidth: 80, scrollLeft: 0 }, { offsetLeft: 400, offsetWidth: 120 })).toBe(372)
  })

  it('keeps the chosen tab in sight, and says where it goes on', () => {
    laidOut()
    const { rerender } = render(<Row tabs={6} chosen={0} />)
    const row = screen.getByRole('tablist')
    expect(row).toHaveAttribute('data-more', 'end')
    rerender(<Row tabs={6} chosen={3} />)
    expect(row.scrollLeft).toBe(178) // the tab ends at 400, clear of the 28 that fade
    expect(row).toHaveAttribute('data-more', 'both')
    rerender(<Row tabs={6} chosen={5} />)
    expect(row.scrollLeft).toBe(350) // the end
    expect(row).toHaveAttribute('data-more', 'start')
    rerender(<Row tabs={2} chosen={0} />)
    expect(row).toHaveAttribute('data-more', '')
  })

  it('scrolls with the wheel, and leaves the wheel to the page when all its tabs show', () => {
    laidOut()
    const { rerender } = render(<Row tabs={6} chosen={0} />)
    const row = screen.getByRole('tablist')
    expect(fireEvent.wheel(row, { deltaY: 80 })).toBe(false)
    expect(row.scrollLeft).toBe(80)
    expect(fireEvent.wheel(row, { deltaX: 30, deltaY: 5 })).toBe(true) // the browser scrolls it by itself
    expect(fireEvent.wheel(row, { deltaY: 80, ctrlKey: true })).toBe(true) // two fingers that pinch
    expect(row.scrollLeft).toBe(80)
    rerender(<Row tabs={2} chosen={0} />)
    expect(fireEvent.wheel(row, { deltaY: 80 })).toBe(true)
  })
})
