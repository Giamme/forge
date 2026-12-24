// The keys are somewhere, whatever goes away with them: a menu's opener, the row of a terminal that ended, the page
// that a dialog opened on.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { byKey, keysHome, useKeysHome } from './keys-home'

const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))

let leave: (() => void) | undefined
let page = 'one'
afterEach(() => leave?.())
function home() {
  const give = vi.fn()
  page = 'one'
  leave = keysHome({ give, page: () => page, holds: (at) => !!at.closest('main') })
  return give
}

function Row({ name }: { name: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  useKeysHome(ref)
  return <button ref={ref}>{name}</button>
}

describe('an element that goes while it has the keys', () => {
  it('sends them home', async () => {
    const give = home()
    const { rerender } = render(<Row key="a" name="one" />)
    screen.getByRole('button', { name: 'one' }).focus()
    rerender(<></>)
    await settled()
    expect(give).toHaveBeenCalledOnce()
  })

  it('and one that had none sends nothing', async () => {
    const give = home()
    const rows = (one: boolean) => (
      <>
        {one && <Row key="a" name="one" />}
        <Row key="b" name="two" />
      </>
    )
    const { rerender } = render(rows(true))
    screen.getByRole('button', { name: 'two' }).focus()
    rerender(rows(false))
    await settled()
    expect(give).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'two' })).toHaveFocus()
  })

  it('leaves them to what has taken them since', async () => {
    const give = home()
    const { rerender } = render(<Row key="a" name="one" />)
    screen.getByRole('button', { name: 'one' }).focus()
    rerender(<Row key="b" name="two" />)
    screen.getByRole('button', { name: 'two' }).focus()
    await settled()
    expect(give).not.toHaveBeenCalled()
  })
})

describe('a key that goes to another page', () => {
  it('takes them there from the bar too, which stays', async () => {
    const give = home()
    render(<button>Runs</button>)
    screen.getByRole('button', { name: 'Runs' }).focus()
    byKey(() => {}) // to the page that shows already
    await settled()
    expect(give).not.toHaveBeenCalled()
    byKey(() => void (page = 'two'))
    await settled()
    expect(give).toHaveBeenCalledOnce()
  })
})

describe('a menu', () => {
  const menu = (open: boolean, opener: boolean) => (
    <DropdownMenu open={open}>
      {opener && <DropdownMenuTrigger>More</DropdownMenuTrigger>}
      <DropdownMenuContent>
        <DropdownMenuItem>End it</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  it('sends them home when what opened it is gone', async () => {
    const give = home()
    const { rerender } = render(menu(false, true))
    screen.getByRole('button', { name: 'More' }).focus()
    rerender(menu(true, true))
    await screen.findByRole('menu')
    await settled()
    rerender(menu(false, false))
    await settled()
    expect(give).toHaveBeenCalledOnce()
  })

  it('sends them to the page that the person went to by it, not back to its opener', async () => {
    const give = home()
    const { rerender } = render(menu(false, true))
    screen.getByRole('button', { name: 'More' }).focus()
    rerender(menu(true, true))
    await screen.findByRole('menu')
    await settled()
    page = 'two'
    rerender(menu(false, true))
    await settled()
    expect(give).toHaveBeenCalledOnce()
  })

  it('gives them back to what opened it when that is there', async () => {
    const give = home()
    const { rerender } = render(menu(false, true))
    const opener = screen.getByRole('button', { name: 'More' })
    opener.focus()
    rerender(menu(true, true))
    await screen.findByRole('menu')
    await settled()
    rerender(menu(false, true))
    await settled()
    expect(opener).toHaveFocus()
    expect(give).not.toHaveBeenCalled()
  })
})

describe('a dialog', () => {
  const dialog = (open: boolean) => (
    <>
      <button>New view</button>
      <main>
        <button>New terminal</button>
      </main>
      <Dialog open={open}>
        <DialogContent>
          <DialogTitle>New view</DialogTitle>
          <button>Make it</button>
        </DialogContent>
      </Dialog>
    </>
  )
  const opened = async () => {
    const { rerender } = render(dialog(false))
    screen.getByRole('button', { name: 'New view' }).focus()
    rerender(dialog(true))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make it' })).toHaveFocus())
    return async () => {
      rerender(dialog(false))
      await settled()
    }
  }

  it('gives them back to what had them', async () => {
    const give = home()
    const close = await opened()
    await close()
    expect(screen.getByRole('button', { name: 'New view' })).toHaveFocus()
    expect(give).not.toHaveBeenCalled()
  })

  it('leaves them to what was given them meanwhile, on this page or another', async () => {
    const give = home()
    let close = await opened()
    screen.getByRole('button', { name: 'New terminal', hidden: true }).focus()
    await close()
    expect(screen.getByRole('button', { name: 'New terminal' })).toHaveFocus()
    cleanup()
    close = await opened()
    page = 'two'
    screen.getByRole('button', { name: 'New terminal', hidden: true }).focus()
    await close()
    expect(screen.getByRole('button', { name: 'New terminal' })).toHaveFocus()
    expect(give).not.toHaveBeenCalled()
  })

  it('leaves them to the question that the page gone to asks while it still fades', async () => {
    const give = home()
    const both = (open: boolean, asks: boolean) => (
      <>
        {dialog(open)}
        <Dialog open={asks}>
          <DialogContent>
            <DialogTitle>New note</DialogTitle>
            <input aria-label="Its name" />
          </DialogContent>
        </Dialog>
      </>
    )
    const { rerender } = render(both(true, false))
    await settled()
    page = 'two'
    rerender(both(true, true))
    const name = screen.getByRole('textbox', { name: 'Its name' })
    await waitFor(() => expect(name).toHaveFocus())
    rerender(both(false, true))
    await settled()
    expect(name).toHaveFocus()
    expect(give).not.toHaveBeenCalled()
  })

  it('sends them to the page that was gone to', async () => {
    const give = home()
    const close = await opened()
    page = 'two'
    await close()
    expect(give).toHaveBeenCalledOnce()
  })
})
