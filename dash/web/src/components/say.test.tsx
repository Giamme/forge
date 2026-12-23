import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Reading } from './say'

it('says what is being read, and in its place what went wrong with it', () => {
  const { rerender } = render(<Reading what="the run" note="It can take a while." />)
  expect(screen.getByText('Reading the run. It can take a while.')).toHaveAttribute('aria-busy', 'true')
  rerender(<Reading what="the run" error="the file is gone" />)
  expect(screen.getByRole('alert')).toHaveTextContent('forge could not read the run: the file is gone.')
  expect(screen.queryByText(/Reading/)).toBeNull()
})

it('has a key for a part of the app that did not come', () => {
  render(<Reading what="the run" failure="the app was updated while this page was open" />)
  expect(screen.getByRole('alert')).toHaveTextContent('A part of the app did not load: the app was updated while this page was open.')
  expect(screen.getByRole('button', { name: 'Load the page again' })).toBeInTheDocument()
})
