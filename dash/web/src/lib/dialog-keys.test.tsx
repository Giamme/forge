// A dialog takes the keys as it opens and gives them back as it closes, there and then: here no frame is ever drawn, as
// on a computer that is busy, so nothing that waits for one happens.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { keysHome } from './keys-home'

let leave: (() => void) | undefined
let page = 'one'
beforeEach(() => {
  page = 'one'
  leave = keysHome({ give: () => {}, page: () => page, holds: () => true })
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  Element.prototype.getAnimations = () => [] // jsdom has none, and Base UI then waits for no frame as a dialog fades
})
afterEach(() => {
  leave?.()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, 'getAnimations')
})

const soon = () => act(async () => {}) // what waits for no frame and no timer

// Desk is a page with a terminal, a field and a dialog, which a key in the terminal opens and Esc closes.
function Desk({ children, asks, done }: { children?: ReactNode; asks?: boolean; done?(): void }) {
  const [open, setOpen] = useState(false)
  const change = (now: boolean) => {
    setOpen(now)
    if (!now) done?.()
  }
  const content = (
    <>
      <button>First</button>
      <input aria-label="Second" />
    </>
  )
  return (
    <>
      <textarea aria-label="Terminal" onKeyDown={(event) => event.key === 'k' && setOpen(true)} />
      <input aria-label="Field" />
      {children}
      {asks ? (
        <AlertDialog open={open} onOpenChange={change}>
          <AlertDialogContent>
            <AlertDialogTitle>Question</AlertDialogTitle>
            {content}
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        <Dialog open={open} onOpenChange={change}>
          <DialogContent>
            <DialogTitle>Sheet</DialogTitle>
            {content}
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

async function opened(desk: ReactNode) {
  render(desk)
  const terminal = screen.getByRole('textbox', { name: 'Terminal' })
  terminal.focus()
  fireEvent.keyDown(terminal, { key: 'k' })
  await soon()
  return terminal
}
const escape = async () => {
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await soon()
}

describe('a dialog', () => {
  it('takes the keys as it opens, for its first control', async () => {
    await opened(<Desk />)
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
  })

  it('that asks takes them too', async () => {
    await opened(<Desk asks />)
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
  })

  it('that comes up by itself has them on none of its controls', async () => {
    render(
      <AlertDialog open>
        <AlertDialogContent guarded>
          <AlertDialogTitle>Question</AlertDialogTitle>
          <button>Yes</button>
        </AlertDialogContent>
      </AlertDialog>,
    )
    await soon()
    expect(screen.getByRole('alertdialog')).toHaveFocus()
  })

  it('gives them back as it closes, while it still fades', async () => {
    const terminal = await opened(<Desk />)
    await escape()
    expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-closed')
    expect(terminal).toHaveFocus()
  })

  it('leaves them to what took them as it closed', async () => {
    const field = () => screen.getByRole('textbox', { name: 'Field', hidden: true })
    await opened(<Desk done={() => field().focus()} />)
    await escape()
    expect(field()).toHaveFocus()
  })

  it('leaves them to the page that was gone to', async () => {
    const terminal = await opened(<Desk done={() => (page = 'two')} />)
    await escape()
    expect(terminal).not.toHaveFocus()
  })

  it('gives an extension’s frame its keys through its window, however often it opened before', async () => {
    const terminal = await opened(
      <Desk>
        <iframe title="Board" />
      </Desk>,
    )
    await escape()
    const frame = screen.getByTitle<HTMLIFrameElement>('Board')
    const focus = vi.spyOn(frame.contentWindow!, 'focus')
    const elementFocus = vi.spyOn(frame, 'focus')
    frame.tabIndex = 0
    frame.focus()
    elementFocus.mockClear()
    fireEvent.keyDown(terminal, { key: 'k' })
    await soon()
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
    await escape()
    expect(focus).toHaveBeenCalled()
    expect(elementFocus).not.toHaveBeenCalled()
  })
})

describe('a card', () => {
  it('takes the keys as it opens: what one types finds a panel to add', async () => {
    render(
      <Popover open>
        <PopoverContent aria-label="Add a panel">
          <input aria-label="Find a panel" />
        </PopoverContent>
      </Popover>,
    )
    await soon()
    expect(screen.getByRole('textbox', { name: 'Find a panel' })).toHaveFocus()
  })
})
