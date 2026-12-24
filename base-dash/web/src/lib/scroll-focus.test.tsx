// useScrollFocus: a box is a Tab stop only while it scrolls and holds nothing a Tab reaches anyway.
import { act, render, screen } from '@testing-library/react'
import { useRef, type ReactNode } from 'react'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useScrollFocus } from './scroll-focus'

// jsdom has no layout: each box says how tall it is and how much it holds in data attributes.
const sizes = ['scrollHeight', 'clientHeight'] as const
beforeAll(() => {
  for (const name of sizes) {
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return Number(this.dataset[name === 'scrollHeight' ? 'holds' : 'shows'] ?? 0)
      },
    })
  }
})
afterAll(() => {
  for (const name of sizes) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
})

function Box({ holds, shows = 100, children, seen }: { holds: number; shows?: number; children?: ReactNode; seen?: (box: HTMLDivElement | null) => void }) {
  const also = useRef<HTMLDivElement>(null)
  const ref = useScrollFocus(also)
  return (
    <div ref={ref} role="region" aria-label="Box" data-holds={holds} data-shows={shows} onClick={() => seen?.(also.current)}>
      {children}
    </div>
  )
}

// A change to what the box holds is seen once the page's mutation observers have run.
const settle = () => act(async () => {})

describe('useScrollFocus', () => {
  it('leaves a box that fits out of the Tab order', () => {
    render(<Box holds={80}>Short</Box>)
    expect(screen.getByRole('region')).not.toHaveAttribute('tabindex')
  })

  it('makes a box that scrolls and holds only text a Tab stop', () => {
    render(<Box holds={400}>Long</Box>)
    expect(screen.getByRole('region')).toHaveAttribute('tabindex', '0')
  })

  it('leaves out a box that scrolls when a Tab reaches what it holds', () => {
    render(
      <Box holds={400}>
        <button type="button">Compact</button>
      </Box>,
    )
    expect(screen.getByRole('region')).not.toHaveAttribute('tabindex')
  })

  it('counts a disabled button as nothing to reach', () => {
    render(
      <Box holds={400}>
        <button type="button" disabled>
          Compact
        </button>
      </Box>,
    )
    expect(screen.getByRole('region')).toHaveAttribute('tabindex', '0')
  })

  it('follows what the box holds, and keeps the focus where it is', async () => {
    const { rerender } = render(<Box holds={80}>Short</Box>)
    const box = screen.getByRole('region')
    rerender(<Box holds={400}>Long now</Box>)
    await settle()
    expect(box).toHaveAttribute('tabindex', '0')
    box.focus()
    rerender(<Box holds={80}>Short again</Box>)
    await settle()
    expect(box).toHaveAttribute('tabindex', '0')
    box.blur()
    rerender(<Box holds={80}>Short once more</Box>)
    await settle()
    expect(box).not.toHaveAttribute('tabindex')
  })

  it('fills the ref it is given', () => {
    let seen: HTMLDivElement | null = null
    render(<Box holds={80} seen={(box) => (seen = box)} />)
    act(() => screen.getByRole('region').click())
    expect(seen).toBe(screen.getByRole('region'))
  })
})
