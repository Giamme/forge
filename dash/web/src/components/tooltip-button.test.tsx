import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Tip } from './tooltip-button'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuTrigger } from './ui/dropdown-menu'
import { TooltipProvider } from './ui/tooltip'

// The browser tells a key that is off of no pointer, so no tooltip of the app's would ever open over it.
it('a key that is off says why in the browser’s own tooltip', () => {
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
  expect(titles()).toEqual([null, null]) // the app's own says it
})
