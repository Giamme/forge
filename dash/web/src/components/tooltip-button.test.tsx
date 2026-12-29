import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Tip } from './tooltip-button'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuTrigger } from './ui/dropdown-menu'
import { TooltipProvider } from './ui/tooltip'

// A key that is off is told of no pointer, so no tooltip of its own would ever open: its title shows (lib/tips.ts).
it('a key that is off says why in its title', () => {
  const keys = (off: boolean) => (
    <TooltipProvider>
      <Tip label={off ? 'Read-only: no run starts' : 'Start a run'}>
        <Button disabled={off}>Run</Button>
      </Tip>
      <DropdownMenu>
        <Tip label={off ? 'Read-only: no terminal opens' : 'Open a terminal'}>
          <DropdownMenuTrigger render={<Button disabled={off} />}>Terminal</DropdownMenuTrigger>
        </Tip>
      </DropdownMenu>
    </TooltipProvider>
  )
  const { rerender } = render(keys(true))
  const titles = () => screen.getAllByRole('button').map((key) => key.getAttribute('title'))
  expect(titles()).toEqual(['Read-only: no run starts', 'Read-only: no terminal opens'])
  rerender(keys(false))
  expect(titles()).toEqual([null, null]) // its tooltip says it
})

it('a tip shows nothing that its key says already', () => {
  vi.useFakeTimers()
  const tipOf = (words: string) => {
    const { unmount } = render(
      <TooltipProvider>
        <Tip label="Search or go to" shortcut="Ctrl K">
          <Button>{words}</Button>
        </Tip>
      </TooltipProvider>,
    )
    const key = screen.getByRole('button')
    act(() => {
      fireEvent.mouseEnter(key)
      fireEvent.mouseMove(key)
      vi.advanceTimersByTime(600)
    })
    const said = document.querySelector('[data-slot=tooltip-content]')?.textContent
    unmount()
    return said
  }
  expect(tipOf('Search')).toBe('Search or go toCtrl K')
  expect(tipOf('Search or go to')).toBe('Search or go toCtrl K') // not what it is short for
  expect(tipOf('Search or go to Ctrl K')).toBe(undefined)
  vi.useRealTimers()
})
