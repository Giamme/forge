// Clamp: a key for the rest of a long text, only when something is cut.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Clamp } from './clamp'

afterEach(() => vi.restoreAllMocks())

const tall = (scroll: number, client: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scroll)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(client)
}

// text is so many lines long, in a box that is as high as the text or as its style lets it be.
const text = (lines: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(lines * 15.5)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return Math.min(lines * 15.5, (parseFloat(this.style.maxHeight) || Infinity) * 10)
  })
}

describe('Clamp', () => {
  it('shows a short text whole, without a key', () => {
    tall(40, 40)
    render(<Clamp>Two lines.</Clamp>)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows a line more than its lines too, where the key would take as much room', () => {
    text(5)
    render(<Clamp lines={4}>Five lines.</Clamp>)
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    text(6)
    render(<Clamp lines={4}>Six lines.</Clamp>)
    expect(screen.getByRole('button', { name: 'Show all' })).toBeInTheDocument()
    expect(screen.getByText('Six lines.').parentElement?.style.maxHeight).toBe('6.2em')
  })

  it('opens what is cut, and closes it again', () => {
    tall(400, 80)
    render(<Clamp>A long story.</Clamp>)
    const key = screen.getByRole('button', { name: 'Show all' })
    expect(key).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(key)
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.getByRole('button', { name: 'Show all' })).toBeInTheDocument()
  })

  it('opens for the keyboard when the focus goes into the cut part', () => {
    tall(400, 80)
    render(
      <Clamp>
        <a href="#there">there</a>
      </Clamp>,
    )
    fireEvent.focus(screen.getByRole('link', { name: 'there' }))
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument()
  })
})
