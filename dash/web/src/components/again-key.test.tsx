// The key that reads again: it asks once for each press, and its arrow goes round once more.
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AgainKey } from './again-key'

it('says that it was pressed, though what is read may be the same: its arrow goes round', () => {
  const again = vi.fn()
  render(<AgainKey label="Read the agents again" onAgain={again} />)
  const key = screen.getByRole('button', { name: 'Read the agents again' })
  const arrow = () => (key.querySelector('svg') as SVGElement).style.rotate
  expect(arrow()).toBe('0deg')
  fireEvent.click(key)
  expect(arrow()).toBe('360deg')
  fireEvent.click(key)
  expect(arrow()).toBe('720deg')
  expect(again).toHaveBeenCalledTimes(2)
})
