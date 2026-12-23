// The app's notices: what one offers is done once, and the notice goes with it.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { messageBox } from '@/lib/message-boxes'
import { toast, Toaster } from './toast'

afterEach(() => vi.restoreAllMocks())

it('stands above a message box in its corner, also one that comes later, and in the corner when there is none', async () => {
  const boxes: Record<string, [left: number, top: number, width: number, height: number]> = {
    'toast-viewport': [1260, 860, 324, 100],
    composer: [1320, 880, 270, 88],
  }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(...(boxes[this.dataset.slot ?? ''] ?? [0, 0, 0, 0]))
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(360)
  vi.stubGlobal('innerHeight', 1000)
  const { rerender } = render(<Toaster />)
  act(() => void toast.add({ title: 'A run finished' }))
  const notices = (await screen.findByText('A run finished')).closest<HTMLElement>('[data-slot=toast-viewport]')!
  expect(notices.style.bottom).toBe('')
  // A chat opens beside the page while the notice is up.
  rerender(<Toaster>{<div ref={messageBox} data-slot="composer" />}</Toaster>)
  expect(parseFloat(notices.style.bottom)).toBeCloseTo((1000 - 880 + 8) / 0.9)
  act(() => void toast.add({ title: 'Another finished' }))
  expect(parseFloat(notices.style.bottom)).toBeCloseTo((1000 - 880 + 8) / 0.9)
  rerender(<Toaster />)
  expect(notices.style.bottom).toBe('')
  vi.unstubAllGlobals()
})

it('shows the newest three at once: one before them could not be pressed', async () => {
  render(<Toaster />)
  act(() => {
    for (const title of ['One', 'Two', 'Three', 'Four']) toast.add({ title })
  })
  await screen.findByText('Four')
  const hidden = [...document.querySelectorAll<HTMLElement>('[data-slot=toast]')].filter((one) => one.inert || one.hasAttribute('inert'))
  expect(hidden.map((one) => one.textContent)).toEqual(['One'])
  expect(hidden[0]).toHaveAttribute('data-limited')
  expect(hidden[0]).toHaveClass('data-limited:hidden')
})

it('goes by itself while the user works in an extension’s page, and waits for one who is in another program', () => {
  vi.useFakeTimers()
  const front = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  render(
    <Toaster>
      <iframe title="Speak" />
    </Toaster>,
  )
  // into has the keyboard go into the frame: all that the page hears of it is that its window has lost it. (jsdom's own
  // window is not the one that the tests have, so the event says whose it is.)
  const into = () => {
    act(() => void toast.add({ title: 'Kept' }))
    screen.getByTitle('Speak').focus()
    act(() => void window.dispatchEvent(Object.assign(new FocusEvent('blur'), { composedPath: () => [window] })))
  }
  into()
  act(() => vi.advanceTimersByTime(4000))
  expect(screen.getByText('Kept')).toBeInTheDocument()
  act(() => vi.advanceTimersByTime(3000))
  expect(screen.queryByText('Kept')).toBeNull()
  front.mockReturnValue(false)
  into()
  act(() => vi.advanceTimersByTime(60_000))
  expect(screen.getByText('Kept')).toBeInTheDocument()
  // Back again, and the keyboard is still in the frame: the page hears nothing.
  front.mockReturnValue(true)
  act(() => vi.advanceTimersByTime(7000))
  expect(screen.queryByText('Kept')).toBeNull()
  vi.useRealTimers()
})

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
