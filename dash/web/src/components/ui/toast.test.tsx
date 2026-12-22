// The app's notices: what one offers is done once, and the notice goes with it.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { toast, Toaster } from './toast'

it('goes once what it offers is pressed', async () => {
  const undo = vi.fn()
  render(<Toaster />)
  act(() => {
    toast.add({ title: 'Hid the key', actionProps: { children: 'Undo', onClick: undo } })
    toast.add({ title: 'Saved' })
  })
  await userEvent.click(await screen.findByRole('button', { name: 'Undo', hidden: true }))
  expect(undo).toHaveBeenCalledOnce()
  await waitFor(() => expect(screen.queryByText('Hid the key')).toBeNull())
  expect(screen.getByText('Saved')).toBeInTheDocument()
})
