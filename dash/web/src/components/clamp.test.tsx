// Clamp: a key for the rest of a long text, only when something is cut.
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Clamp } from './clamp'

afterEach(() => vi.restoreAllMocks())

const tall = (scroll: number, client: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scroll)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(client)
}

describe('Clamp', () => {
  it('shows a short text whole, without a key', () => {
    tall(40, 40)
    render(<Clamp>Two lines.</Clamp>)
    expect(screen.queryByRole('button')).toBeNull()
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
