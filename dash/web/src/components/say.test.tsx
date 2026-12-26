import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { expect, it } from 'vitest'
import { Reading, Unread } from './say'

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

it('hands the keyboard on once the list is there, and leaves it where the person has gone meanwhile', async () => {
  let come = () => {}
  function List() {
    const [here, setHere] = useState(false)
    const next = useRef<HTMLButtonElement>(null)
    const read = () => new Promise<void>((done) => (come = () => (setHere(true), done())))
    return (
      <>
        <input aria-label="Notes" />
        {here ? <button ref={next}>Read it again</button> : <Unread title="The list could not be read" why="nothing answered" onAgain={read} then={next} />}
      </>
    )
  }
  const tryAgain = () => {
    screen.getByRole('button').focus()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByRole('button', { name: 'Trying…' })).toHaveFocus()
  }
  const { unmount } = render(<List />)
  tryAgain()
  await act(async () => come())
  expect(screen.getByRole('button', { name: 'Read it again' })).toHaveFocus()
  unmount()

  render(<List />)
  tryAgain()
  screen.getByLabelText('Notes').focus()
  await act(async () => come())
  expect(screen.getByRole('button', { name: 'Read it again' })).toBeInTheDocument()
  expect(screen.getByLabelText('Notes')).toHaveFocus()
})
